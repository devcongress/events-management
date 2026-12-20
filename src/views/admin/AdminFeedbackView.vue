<script setup lang="ts">
import { protectedFetch } from '@/src/lib/admin-session-signal';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import AppCopyButton from '@/src/components/ui/AppCopyButton.vue';
import BoneyardPageSkeleton from '@/src/components/ui/BoneyardPageSkeleton.vue';
import { adminPath } from '@/src/admin-routes';
import { annualConferencePath } from '@/src/annual-conference';
import { buildEventFeedbackCsv } from '@/lib/event-feedback-export';
import { copyTextToClipboard } from '@/src/lib/clipboard';
import { buildEventFeedbackReport } from '@/lib/event-feedback-report';
import { MONTHLY_FEEDBACK_WINDOW_MS } from '@/lib/event-feedback-window';
import { resolveEventSeriesType } from '@/lib/event-series';
import { notify } from '@/src/lib/notify';
import '@/src/styles/underline-section-nav.css';
import type { Event as CommunityEvent, EventFeedbackSubmission, FeedbackCampaign, FeedbackQuestion, FeedbackQuestionType, PublicMeetupScheduleItem, Talk } from '@/types';

interface FeedbackCampaignResponse {
  event: CommunityEvent;
  campaign: FeedbackCampaign;
  submissions: EventFeedbackSubmission[];
  talks: Talk[];
  public_url: string;
  feedback_window: {
    opens_at: string | null;
    closes_at: string | null;
  };
  is_open: boolean;
}

interface FeedbackActivityDraft {
  id: string;
  label: string;
  source: 'schedule' | 'talk' | 'custom';
  enabled: boolean;
}

interface PreviewDraftPayload {
  title: string;
  intro: string | null;
  questions: FeedbackQuestion[];
}

interface SaveCampaignOptions {
  overrideStatus?: FeedbackCampaign['status'];
  overrideOpensAt?: string | null;
  overrideClosesAt?: string | null;
  successMessage?: string;
}

const FEEDBACK_WINDOW_FORMATTER = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const route = useRoute();
const router = useRouter();
const isConferenceFeedback = computed(() => Boolean(route.params.year));
const conferenceYear = computed(() => String(route.params.year ?? ''));
const loading = ref(true);
const saving = ref(false);
const removing = ref(false);
const error = ref('');
const isOpen = ref(false);
const publicUrl = ref('');
const copyState = ref<'idle' | 'copying' | 'copied'>('idle');
const feedbackWindow = ref<FeedbackCampaignResponse['feedback_window']>({ opens_at: null, closes_at: null });
const submissions = ref<EventFeedbackSubmission[]>([]);
const event = ref<CommunityEvent | null>(null);
const talks = ref<Talk[]>([]);
const activities = ref<FeedbackActivityDraft[]>([]);
const activitiesHydrated = ref(false);
const lastGeneratedActivitySignature = ref<string | null>(null);
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;
const form = reactive<FeedbackCampaign>({
  id: '',
  event_id: '',
  title: '',
  intro: '',
  status: 'draft',
  auto_open_on_event_completion: true,
  opens_at: null,
  closes_at: null,
  questions: [],
  created_at: '',
  updated_at: '',
});
const questionTypes: { value: FeedbackQuestionType; label: string }[] = [
  { value: 'rating', label: 'Rating' },
  { value: 'talk_select', label: 'Talk picker' },
  { value: 'text', label: 'Text' },
  { value: 'yes_no', label: 'Yes / No' },
  { value: 'choice', label: 'Choice' },
];
const statusOptions = [
  { value: 'draft', label: 'Draft' },
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
];
const isMonthlyEvent = computed(() => (
  event.value ? resolveEventSeriesType(event.value) === 'monthly' : false
));
const feedbackWindowHasExpired = computed(() => (
  Boolean(
    feedbackWindow.value.closes_at
    && new Date(feedbackWindow.value.closes_at).getTime() < Date.now(),
  )
));
const feedbackWindowHasNotOpened = computed(() => (
  Boolean(
    feedbackWindow.value.opens_at
    && new Date(feedbackWindow.value.opens_at).getTime() > Date.now(),
  )
));
const statusLabel = computed(() => {
  if (isOpen.value) return form.status === 'active' ? 'Open' : 'Open automatically';
  if (form.status === 'closed') return 'Closed';
  if (feedbackWindowHasNotOpened.value) return 'Scheduled';
  if (form.status === 'active' || feedbackWindowHasExpired.value) return 'Auto-closed';

  return form.auto_open_on_event_completion ? 'Scheduled' : 'Draft';
});
const completionRateCopy = computed(() => `${submissions.value.length} response${submissions.value.length === 1 ? '' : 's'}`);
const selectedActivityCount = computed(() => activities.value.filter((activity) => activity.enabled && activity.label.trim()).length);
const currentActivitySignature = computed(() => JSON.stringify(
  activities.value.map((activity) => ({
    label: activity.label.trim(),
    enabled: activity.enabled,
    source: activity.source,
  })),
));
const canGenerateQuestions = computed(() => (
  selectedActivityCount.value > 0
  && currentActivitySignature.value !== lastGeneratedActivitySignature.value
));
const windowCopy = computed(() => {
  if (form.status === 'closed') {
    return 'Closed manually · reopen when needed';
  }

  if (feedbackWindow.value.closes_at) {
    const closeLabel = FEEDBACK_WINDOW_FORMATTER.format(new Date(feedbackWindow.value.closes_at));

    return isOpen.value ? `Closes ${closeLabel}` : `Closed ${closeLabel}`;
  }

  if (feedbackWindow.value.opens_at) {
    return `Opens ${FEEDBACK_WINDOW_FORMATTER.format(new Date(feedbackWindow.value.opens_at))}`;
  }

  return isOpen.value ? 'Open until manually closed' : 'Not open yet';
});
const publishedCampaign = computed(() => form.status === 'active' || form.status === 'closed');
const responsesMode = computed(() => (publishedCampaign.value && route.query.view !== 'form') || route.query.view === 'responses');

type BuilderTab = 'questions' | 'settings' | 'activities';
const activeBuilderTab = ref<BuilderTab>('questions');
const statusToneClass = computed(() => {
  if (isOpen.value) return 'feedback-status-pill--open';
  if (form.status === 'closed') return 'feedback-status-pill--closed';

  return 'feedback-status-pill--draft';
});
const attendeeAccessTitle = computed(() => (
  isOpen.value
    ? 'Share the live form'
    : publishedCampaign.value
      ? 'Feedback window closed'
      : 'Feedback form is not open'
));
const attendeeAccessCopy = computed(() => {
  if (isOpen.value && feedbackWindow.value.closes_at) {
    return `Attendees can submit until ${FEEDBACK_WINDOW_FORMATTER.format(new Date(feedbackWindow.value.closes_at))}. You can close it sooner if needed.`;
  }

  if (isOpen.value) {
    return 'Preview exactly what attendees see, copy the live form link, or open a clean QR screen for a shared display.';
  }

  if (isMonthlyEvent.value) {
    return 'Monthly feedback closes 24 hours after the meetup. Reopen it for one more day when an attendee needs a little extra time.';
  }

  if (isConferenceFeedback.value) {
    return 'Reopen the form whenever conference attendees need more time to respond.';
  }

  return 'Reopen the form for 24 hours when attendees need another chance to respond.';
});
const defaultAccessCopy = computed(() => (
  isMonthlyEvent.value
    ? 'Auto-open at meetup end and close 24 hours later'
    : 'Auto-open when the event is completed'
));
const feedbackReport = computed(() => buildEventFeedbackReport(form.questions, submissions.value));
const primaryBinaryInsight = computed(() => feedbackReport.value.binaryQuestions[0] ?? null);
const ratingDistributionMaxCount = computed(() => Math.max(
  0,
  ...feedbackReport.value.ratingDistribution.map((item) => item.count),
));

function hydrateCampaign(data: FeedbackCampaignResponse) {
  const shouldGenerateFromActivities = !isConferenceFeedback.value && isDefaultCampaignDraft(data.campaign);

  event.value = data.event;
  talks.value = data.talks;
  Object.assign(form, {
    ...data.campaign,
    questions: data.campaign.questions.map((question) => ({
      ...question,
      options: [...question.options],
    })),
  });
  submissions.value = data.submissions;
  publicUrl.value = data.public_url;
  feedbackWindow.value = data.feedback_window;
  isOpen.value = data.is_open;

  if (!isConferenceFeedback.value && !activitiesHydrated.value) {
    activities.value = buildActivityDrafts(data.event, data.talks);
    activitiesHydrated.value = true;
  }

  if (shouldGenerateFromActivities && selectedActivityCount.value > 0) {
    generateQuestionsFromActivities();
  } else {
    lastGeneratedActivitySignature.value = currentActivitySignature.value;
  }
}

function campaignApiPath(): string {
  return isConferenceFeedback.value
    ? `/api/annual-conference/${encodeURIComponent(conferenceYear.value)}/feedback-campaign`
    : `/api/events/${encodeURIComponent(String(route.params.eventId ?? ''))}/feedback-campaign`;
}

async function fetchCampaign() {
  loading.value = true;
  error.value = '';

  try {
    const response = await protectedFetch(campaignApiPath());

    if (response.ok) {
      hydrateCampaign(await response.json());
    } else {
      const payload = await response.json().catch(() => ({}));

      error.value = payload.error ?? `Unable to load feedback campaign (${response.status})`;
    }
  } catch (loadError) {
    error.value = loadError instanceof Error ? loadError.message : 'Unable to load feedback campaign';
  }

  loading.value = false;
}

async function saveCampaign(options: SaveCampaignOptions = {}) {
  saving.value = true;
  error.value = '';

  const action = options.overrideStatus === 'closed' ? 'close feedback' : 'save the feedback form';

  try {
    const response = await protectedFetch(campaignApiPath(), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: form.title,
        intro: form.intro,
        status: options.overrideStatus ?? form.status,
        auto_open_on_event_completion: form.auto_open_on_event_completion,
        opens_at: options.overrideOpensAt !== undefined ? options.overrideOpensAt : form.opens_at,
        closes_at: options.overrideClosesAt !== undefined ? options.overrideClosesAt : form.closes_at,
        questions: form.questions,
      }),
    });

    if (response.ok) {
      const data = await response.json();

      hydrateCampaign({ ...data, submissions: submissions.value });
      notify.success(options.successMessage ?? 'Feedback campaign saved.', { id: 'feedback-campaign-saved' });
    } else {
      const payload = await response.json().catch(() => ({}));

      error.value = response.status >= 500
        ? `Unable to ${action} because of a server error. Reload to check its current status, then try again.`
        : payload.error ?? `Unable to ${action}. Reload and try again.`;
      notify.error(error.value, { id: 'feedback-campaign-saved', duration: 10000 });
    }
  } catch {
    error.value = `Unable to confirm whether we could ${action}. Check your connection and reload before trying again.`;
    notify.error(error.value, { id: 'feedback-campaign-saved', duration: 10000 });
  } finally {
    saving.value = false;
  }
}

function addQuestion(type: FeedbackQuestionType = 'text') {
  form.questions.push({
    id: crypto.randomUUID(),
    type,
    label: '',
    required: false,
    options: type === 'choice' ? [''] : [],
    order_index: form.questions.length,
  });
}

function activityLabelKey(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function scheduleActivityLabel(item: PublicMeetupScheduleItem): string {
  const title = item.title.trim();
  const lead = item.lead?.trim();

  if (!lead || title.toLowerCase().includes(lead.toLowerCase())) {
    return title;
  }

  return `${title} by ${lead}`;
}

function isFeedbackActivity(item: PublicMeetupScheduleItem): boolean {
  const title = item.title.trim();

  if (!title) return false;
  if (item.type === 'break' || item.type === 'networking') return false;
  if (/^welcome\b/i.test(title)) return false;

  return true;
}

function isDefaultCampaignDraft(campaign: FeedbackCampaign): boolean {
  if (campaign.status !== 'draft') return false;
  if (campaign.title !== 'How was the meetup?') return false;
  if (campaign.intro !== 'Tell us what landed, what dragged, and what should change next month.') return false;

  const labels = campaign.questions.map((question) => question.label);

  return labels.length === 4
    && labels.includes('How would you rate today\'s event?')
    && labels.includes('Which talk or session was most useful?')
    && labels.includes('Would you attend the next DevCongress community event?')
    && labels.includes('Other comments');
}

function buildActivityDrafts(sourceEvent: CommunityEvent, sourceTalks: Talk[]): FeedbackActivityDraft[] {
  const drafts: FeedbackActivityDraft[] = [];
  const seen = new Set<string>();

  function addActivity(label: string, source: FeedbackActivityDraft['source']) {
    const normalizedLabel = label.trim();
    const key = activityLabelKey(normalizedLabel);

    if (!normalizedLabel || seen.has(key)) return;
    seen.add(key);
    drafts.push({
      id: crypto.randomUUID(),
      label: normalizedLabel,
      source,
      enabled: true,
    });
  }

  for (const talk of sourceTalks) {
    addActivity(`${talk.title} by ${talk.speaker_name}`, 'talk');
  }

  for (const item of sourceEvent.schedule ?? []) {
    if (isFeedbackActivity(item)) {
      addActivity(scheduleActivityLabel(item), 'schedule');
    }
  }

  return drafts;
}

function addActivityDraft() {
  activities.value.push({
    id: crypto.randomUUID(),
    label: '',
    source: 'custom',
    enabled: true,
  });
}

function generateQuestionsFromActivities() {
  const selectedActivities = activities.value
    .filter((activity) => activity.enabled && activity.label.trim())
    .map((activity) => activity.label.trim());

  if (selectedActivities.length === 0) {
    error.value = 'Add at least one activity before generating questions.';

    return;
  }

  error.value = '';
  form.title = event.value ? `How was ${event.value.name}?` : 'How was the meetup?';
  form.intro = 'For sessions you attended, rate 1 (extremely unsatisfied) to 5 (extremely satisfied). Choose Did not attend for anything you missed.';
  form.questions = [
    ...selectedActivities.map((label, index) => ({
      id: crypto.randomUUID(),
      type: 'rating' as const,
      label,
      required: true,
      options: [],
      order_index: index,
    })),
    {
      id: crypto.randomUUID(),
      type: 'yes_no' as const,
      label: 'Would you attend another DevCongress meetup like this?',
      required: false,
      options: [],
      order_index: selectedActivities.length,
    },
    {
      id: crypto.randomUUID(),
      type: 'text' as const,
      label: 'Other comments',
      required: false,
      options: [],
      order_index: selectedActivities.length + 1,
    },
  ];
  lastGeneratedActivitySignature.value = currentActivitySignature.value;
}

function syncQuestionsToLatestSelection() {
  if (!isConferenceFeedback.value && canGenerateQuestions.value) {
    generateQuestionsFromActivities();
  }
}

function removeQuestion(questionId: string) {
  form.questions = form.questions
    .filter((question) => question.id !== questionId)
    .map((question, index) => ({ ...question, order_index: index }));
}

function addOption(question: FeedbackQuestion) {
  question.options.push('');
}

function removeOption(question: FeedbackQuestion, index: number) {
  question.options.splice(index, 1);
}

function setQuestionType(question: FeedbackQuestion, type: FeedbackQuestionType) {
  question.type = type;
  if (type === 'choice' && question.options.length === 0) {
    question.options = [''];
  }
  if (type !== 'choice') {
    question.options = [];
  }
}

function ratingBarHeight(count: number): string {
  if (count === 0 || ratingDistributionMaxCount.value === 0) return '0%';

  return `${Math.max(8, Math.round((count / ratingDistributionMaxCount.value) * 100))}%`;
}

function ratingBarColor(rating: number): string {
  if (rating >= 4) return '#e8117f';
  if (rating === 3) return '#f4df34';

  return '#111111';
}

function questionRatingWidth(average: number | null): string {
  return average === null ? '0%' : `${Math.round((average / 5) * 100)}%`;
}

function downloadResponsesCsv() {
  if (submissions.value.length === 0) return;

  const csv = buildEventFeedbackCsv(form.questions, submissions.value);
  const blobUrl = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  const eventLabel = (event.value?.name ?? 'event-feedback')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  link.href = blobUrl;
  link.download = `${eventLabel || 'event-feedback'}-responses.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(blobUrl);
  notify.success(`Downloaded ${submissions.value.length} response${submissions.value.length === 1 ? '' : 's'}.`);
}

function previewDraftStorageKey() {
  return isConferenceFeedback.value
    ? `devcon:event-feedback-preview:conference:${conferenceYear.value}`
    : `devcon:event-feedback-preview:${String(route.params.eventId ?? '')}`;
}

function openPreviewPublicForm() {
  syncQuestionsToLatestSelection();

  try {
    const draft: PreviewDraftPayload = {
      title: form.title,
      intro: form.intro,
      questions: form.questions.map((question) => ({
        ...question,
        options: [...question.options],
      })),
    };

    window.localStorage.setItem(previewDraftStorageKey(), JSON.stringify(draft));
  } catch {
    // The saved campaign remains available as the fallback preview.
  }

  const previewPath = isConferenceFeedback.value
    ? `/feedback/c/${encodeURIComponent(conferenceYear.value)}?preview=1`
    : `/feedback/${encodeURIComponent(String(route.params.eventId ?? ''))}?preview=1`;

  window.open(previewPath, '_blank', 'noopener,noreferrer');
}

async function copyPublicUrl() {
  if (!publicUrl.value || !isOpen.value || copyState.value !== 'idle') return;

  copyState.value = 'copying';
  error.value = '';

  try {
    await copyTextToClipboard(publicUrl.value);

    copyState.value = 'copied';
    copyResetTimer = setTimeout(() => {
      copyState.value = 'idle';
      copyResetTimer = null;
    }, 1600);
  } catch {
    copyState.value = 'idle';
    error.value = 'Unable to copy the attendee link. Open the QR display and scan it instead.';
  }
}

function openFeedbackDisplay() {
  if (!isOpen.value) return;
  const displayPath = isConferenceFeedback.value
    ? annualConferencePath('feedback/display', conferenceYear.value)
    : adminPath(`feedback-display/${encodeURIComponent(String(route.params.eventId ?? ''))}`);

  window.open(displayPath, '_blank', 'noopener,noreferrer');
}

async function publishCampaign() {
  syncQuestionsToLatestSelection();
  await saveCampaign({
    overrideStatus: 'active',
    successMessage: 'Feedback form published.',
  });
}

async function reopenCampaignForOneDay() {
  if (isConferenceFeedback.value) {
    await saveCampaign({
      overrideStatus: 'active',
      overrideOpensAt: new Date().toISOString(),
      overrideClosesAt: null,
      successMessage: 'Feedback form reopened.',
    });

    return;
  }

  const opensAt = new Date();
  const closesAt = new Date(opensAt.getTime() + MONTHLY_FEEDBACK_WINDOW_MS);

  await saveCampaign({
    overrideStatus: 'active',
    overrideOpensAt: opensAt.toISOString(),
    overrideClosesAt: closesAt.toISOString(),
    successMessage: 'Feedback form reopened for 24 hours.',
  });
}

async function closeCampaignNow() {
  await saveCampaign({
    overrideStatus: 'closed',
    overrideClosesAt: new Date().toISOString(),
    successMessage: 'Feedback form closed.',
  });
}

async function removeFeedbackForm() {
  if (!event.value || removing.value) return;

  const confirmed = window.confirm(`Remove the feedback form for ${event.value.name}? Existing responses stay in the reports, but this form and its questions will be removed.`);

  if (!confirmed) return;

  removing.value = true;
  error.value = '';

  try {
    const response = await protectedFetch(campaignApiPath(), {
      method: 'DELETE',
      credentials: 'include',
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));

      error.value = payload.error ?? 'Unable to remove feedback form';

      return;
    }

    notify.success('Feedback form removed.', {
      description: 'Existing responses were kept for reporting.',
    });
    if (isConferenceFeedback.value) {
      activitiesHydrated.value = false;
      event.value = null;
      await fetchCampaign();

      return;
    }
    await router.push({ path: adminPath('reports'), query: { section: 'feedback', ...(typeof route.query.month === 'string' ? { month: route.query.month } : {}) } });
  } catch {
    error.value = 'Unable to remove feedback form';
  } finally {
    removing.value = false;
  }
}

function toggleWorkspaceMode() {
  const nextQuery = { ...route.query };

  if (responsesMode.value) {
    nextQuery.view = 'form';
  } else {
    delete nextQuery.view;
  }
  void router.replace({ query: nextQuery });
}

onMounted(fetchCampaign);
watch(() => [route.params.eventId, route.params.year], () => {
  if (isConferenceFeedback.value && activeBuilderTab.value === 'activities') {
    activeBuilderTab.value = 'questions';
  }
  activitiesHydrated.value = false;
  event.value = null;
  void fetchCampaign();
});

onBeforeUnmount(() => {
  if (copyResetTimer) clearTimeout(copyResetTimer);
});

</script>

<template>
  <div class="editorial-page">
    <div class="editorial-wrap">
      <AnnualConferenceNav v-if="isConferenceFeedback" :show-page-heading="false" />
      <BoneyardPageSkeleton v-if="loading && !event" :name="responsesMode ? 'admin-feedback-responses' : 'admin-feedback'" label="feedback campaign" layout="workspace" />

      <template v-else>
        <header class="feedback-topbar" :class="{ 'feedback-topbar--tabbed': !responsesMode }">
          <div class="feedback-topbar__lead">
            <p class="editorial-eyebrow">{{ isConferenceFeedback ? 'conference feedback' : 'event feedback' }}</p>
            <div class="feedback-topbar__title-row">
              <h1 class="feedback-topbar__title">{{ responsesMode ? 'Responses' : 'Feedback form' }}</h1>
              <span class="feedback-status-pill" :class="statusToneClass">
                <span class="feedback-status-pill__dot" aria-hidden="true" />
                {{ statusLabel }}
              </span>
            </div>
            <p class="feedback-topbar__meta">
              <span class="feedback-topbar__metric">{{ completionRateCopy }}</span>
              <span aria-hidden="true">·</span>
              <span>{{ windowCopy }}</span>
              <template v-if="!responsesMode">
                <span aria-hidden="true">·</span>
                <span>{{ form.questions.length }} question{{ form.questions.length === 1 ? '' : 's' }}</span>
              </template>
            </p>
          </div>

          <div class="feedback-topbar__actions">
            <button
              v-if="publishedCampaign"
              type="button"
              class="feedback-toolbar-btn motion-press"
              @click="toggleWorkspaceMode"
            >
              <svg v-if="responsesMode" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M13.5 3.5a2.12 2.12 0 0 1 3 3L7 16l-4 1 1-4 9.5-9.5Z" />
              </svg>
              <svg v-else viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M4 15.5V9.5M10 15.5V4.5M16 15.5v-4" />
              </svg>
              <span>{{ responsesMode ? 'Edit form' : 'View responses' }}</span>
            </button>
            <button
              type="button"
              class="feedback-toolbar-btn motion-press"
              :disabled="saving"
              @click="openPreviewPublicForm"
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M2.5 10s2.75-5 7.5-5 7.5 5 7.5 5-2.75 5-7.5 5-7.5-5-7.5-5Z" />
                <circle cx="10" cy="10" r="2.25" />
              </svg>
              <span>Preview</span>
            </button>
            <button
              v-if="responsesMode && submissions.length > 0"
              type="button"
              class="feedback-toolbar-btn motion-press"
              @click="downloadResponsesCsv"
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M10 3.5v9m0 0-3.25-3.25M10 12.5l3.25-3.25M4 15.5h12" />
              </svg>
              <span>Download CSV</span>
            </button>
            <button
              v-if="!responsesMode"
              type="button"
              class="feedback-toolbar-btn feedback-toolbar-btn--primary motion-press"
              :disabled="saving"
              @click="publishCampaign()"
            >
              <svg v-if="publishedCampaign" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="m4.5 10.5 3.5 3.5 7.5-8" />
              </svg>
              <svg v-else viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M17 3 9.5 10.5M17 3l-4.75 14-2.75-6.5L3 7.75 17 3Z" />
              </svg>
              <span>{{ saving ? 'Publishing...' : (publishedCampaign ? 'Save changes' : 'Publish') }}</span>
            </button>
          </div>
        </header>

        <div v-if="error" role="alert" class="mb-5 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{{ error }}</div>

        <template v-if="responsesMode">
          <section class="space-y-5">
            <div class="feedback-kpi-strip">
              <div class="feedback-kpi-cell">
                <span class="feedback-kpi-label">Responses</span>
                <strong class="feedback-kpi-value">{{ submissions.length }}</strong>
              </div>
              <div class="feedback-kpi-cell">
                <span class="feedback-kpi-label">Avg rating</span>
                <strong class="feedback-kpi-value">{{ feedbackReport.averageRating ?? '—' }}</strong>
              </div>
              <div class="feedback-kpi-cell">
                <span class="feedback-kpi-label">Attend again</span>
                <strong class="feedback-kpi-value">{{ primaryBinaryInsight?.yesPercent === null || primaryBinaryInsight?.yesPercent === undefined ? '—' : `${primaryBinaryInsight.yesPercent}%` }}</strong>
              </div>
              <div class="feedback-kpi-cell">
                <span class="feedback-kpi-label">Comments</span>
                <strong class="feedback-kpi-value">{{ feedbackReport.comments }}</strong>
              </div>
              <div class="feedback-kpi-cell">
                <span class="feedback-kpi-label">Sessions missed</span>
                <strong class="feedback-kpi-value">{{ feedbackReport.notAttended }}</strong>
              </div>
            </div>

            <div class="feedback-access-strip">
              <div class="min-w-0">
                <p class="feedback-access-strip__title">{{ attendeeAccessTitle }}</p>
                <p class="feedback-access-strip__copy">{{ attendeeAccessCopy }}</p>
              </div>
              <div class="feedback-access-strip__actions">
                <AppCopyButton
                  v-if="isOpen"
                  :state="copyState"
                  label="Copy link"
                  class="feedback-toolbar-btn motion-press"
                  :disabled="saving || !isOpen"
                  @click="copyPublicUrl"
                />
                <button
                  v-if="isOpen"
                  type="button"
                  class="feedback-toolbar-btn motion-press"
                  :disabled="saving || !isOpen"
                  @click="openFeedbackDisplay"
                >
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <rect x="3.5" y="3.5" width="5" height="5" rx="0.75" />
                    <rect x="11.5" y="3.5" width="5" height="5" rx="0.75" />
                    <rect x="3.5" y="11.5" width="5" height="5" rx="0.75" />
                    <path d="M11.5 11.5h2v2h-2v-2Zm3.5 0h1.5v1.5M11.5 16.5h2m1.5-1.5h1.5v1.5" />
                  </svg>
                  <span>Show QR</span>
                </button>
                <button
                  v-if="isOpen"
                  type="button"
                  class="feedback-toolbar-btn feedback-toolbar-btn--danger motion-press"
                  :disabled="saving"
                  @click="closeCampaignNow"
                >
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <rect x="4.5" y="9" width="11" height="7.5" rx="1.5" />
                    <path d="M7 9V6.75a3 3 0 0 1 6 0V9" />
                  </svg>
                  <span>{{ saving ? 'Closing...' : 'Close now' }}</span>
                </button>
                <button
                  v-else
                  type="button"
                  class="feedback-toolbar-btn feedback-toolbar-btn--primary motion-press"
                  :disabled="saving"
                  @click="reopenCampaignForOneDay"
                >
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M16 10a6 6 0 1 1-1.75-4.25M16 4v3.5h-3.5" />
                  </svg>
                  <span>{{ saving ? 'Reopening...' : (isConferenceFeedback ? 'Reopen form' : 'Reopen 24h') }}</span>
                </button>
              </div>
            </div>

            <section class="feedback-insights-grid" aria-labelledby="feedback-insights-title">
              <div class="feedback-insight-card feedback-insight-card--ratings">
                <div>
                  <p class="editorial-eyebrow">rating distribution</p>
                  <h2 id="feedback-insights-title" class="feedback-insight-title">How the room scored it</h2>
                  <p class="feedback-insight-copy">{{ feedbackReport.ratingCount }} session rating{{ feedbackReport.ratingCount === 1 ? '' : 's' }} across every response</p>
                </div>

                <div
                  v-if="feedbackReport.ratingCount > 0"
                  class="feedback-rating-chart"
                  role="img"
                  :aria-label="`Rating distribution from ${feedbackReport.ratingCount} ratings`"
                >
                  <div
                    v-for="item in feedbackReport.ratingDistribution"
                    :key="item.rating"
                    class="feedback-rating-column"
                  >
                    <span class="feedback-rating-count">{{ item.count }}</span>
                    <div class="feedback-rating-track" aria-hidden="true">
                      <span
                        class="feedback-rating-bar"
                        :style="{
                          height: ratingBarHeight(item.count),
                          backgroundColor: ratingBarColor(item.rating),
                        }"
                      />
                    </div>
                    <span class="feedback-rating-label">{{ item.rating }} star</span>
                    <span class="feedback-rating-percent">{{ item.percent }}%</span>
                  </div>
                </div>
                <p v-else class="feedback-insight-empty">Ratings will appear here as responses arrive.</p>
              </div>

              <div class="feedback-insight-card feedback-insight-card--return">
                <div>
                  <p class="editorial-eyebrow">return intent</p>
                  <h2 class="feedback-insight-title">Would they come back?</h2>
                  <p class="feedback-insight-copy">{{ primaryBinaryInsight?.label ?? 'No yes/no question configured' }}</p>
                </div>

                <div v-if="primaryBinaryInsight && primaryBinaryInsight.total > 0" class="feedback-return-chart">
                  <div
                    class="feedback-return-donut"
                    role="img"
                    :aria-label="`${primaryBinaryInsight.yesPercent}% yes and ${100 - (primaryBinaryInsight.yesPercent ?? 0)}% no`"
                    :style="{ background: `conic-gradient(#e8117f 0 ${primaryBinaryInsight.yesPercent ?? 0}%, #111111 ${primaryBinaryInsight.yesPercent ?? 0}% 100%)` }"
                  >
                    <div class="feedback-return-donut__center">
                      <strong>{{ primaryBinaryInsight.yesPercent }}%</strong>
                      <span>Yes</span>
                    </div>
                  </div>
                  <dl class="feedback-return-legend">
                    <div>
                      <dt><span class="feedback-return-dot feedback-return-dot--yes" /> Yes</dt>
                      <dd>{{ primaryBinaryInsight.yesCount }}</dd>
                    </div>
                    <div>
                      <dt><span class="feedback-return-dot feedback-return-dot--no" /> No</dt>
                      <dd>{{ primaryBinaryInsight.noCount }}</dd>
                    </div>
                  </dl>
                </div>
                <p v-else class="feedback-insight-empty">Yes/no answers will appear here as responses arrive.</p>
              </div>

              <div class="feedback-insight-card feedback-insight-card--sessions">
                <div>
                  <p class="editorial-eyebrow">session signals</p>
                  <h2 class="feedback-insight-title">What landed—and what did not</h2>
                  <p class="feedback-insight-copy">Average scores exclude attendees who marked a session as missed.</p>
                </div>

                <div v-if="feedbackReport.questionRatings.length > 0" class="feedback-session-chart">
                  <article
                    v-for="insight in feedbackReport.questionRatings"
                    :key="insight.questionId"
                    class="feedback-session-row"
                  >
                    <div class="feedback-session-row__heading">
                      <h3>{{ insight.label }}</h3>
                      <strong>{{ insight.average === null ? 'No score' : `${insight.average}/5` }}</strong>
                    </div>
                    <div class="feedback-session-track" aria-hidden="true">
                      <span :style="{ width: questionRatingWidth(insight.average) }" />
                    </div>
                    <p>
                      {{ insight.ratingCount }} rated
                      <span aria-hidden="true">·</span>
                      {{ insight.positivePercent === null ? 'No positive-rate data' : `${insight.positivePercent}% scored 4–5` }}
                      <span aria-hidden="true">·</span>
                      {{ insight.missedCount }} missed
                    </p>
                  </article>
                </div>
                <p v-else class="feedback-insight-empty">Session-level rating questions will appear here.</p>
              </div>
            </section>
          </section>
        </template>

        <section v-else class="feedback-builder-stack">
          <div class="underline-section-nav feedback-subnav" role="tablist" aria-label="Feedback form sections">
            <button
              type="button"
              role="tab"
              class="underline-section-tab"
              :aria-selected="activeBuilderTab === 'questions'"
              @click="activeBuilderTab = 'questions'"
            >
              <span class="underline-section-tab__content">
                Questions
                <span class="feedback-tab-count">{{ form.questions.length }}</span>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              class="underline-section-tab"
              :aria-selected="activeBuilderTab === 'settings'"
              @click="activeBuilderTab = 'settings'"
            >
              <span class="underline-section-tab__content">Form &amp; access</span>
            </button>
            <button
              v-if="!isConferenceFeedback"
              type="button"
              role="tab"
              class="underline-section-tab"
              :aria-selected="activeBuilderTab === 'activities'"
              @click="activeBuilderTab = 'activities'"
            >
              <span class="underline-section-tab__content">
                Activities
                <span class="feedback-tab-count">{{ selectedActivityCount }}</span>
              </span>
            </button>
          </div>

          <form class="mt-4" @submit.prevent="publishCampaign()">
            <section v-if="activeBuilderTab === 'questions'" class="feedback-surface">
              <div class="feedback-surface__head">
                <div>
                  <h2 class="feedback-surface__title">Questions</h2>
                  <p class="feedback-surface__copy">Edit prompts inline or add new questions.</p>
                </div>
                <button type="button" class="feedback-toolbar-btn motion-press" @click="addQuestion()">
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M10 4.5v11M4.5 10h11" />
                  </svg>
                  <span>Add question</span>
                </button>
              </div>

              <TransitionGroup name="feedback-question-list" tag="div" class="feedback-compact-list">
                <div
                  v-for="(question, index) in form.questions"
                  :key="question.id"
                  class="feedback-compact-row"
                  :style="{ zIndex: form.questions.length - index }"
                >
                  <div class="feedback-compact-row__main">
                    <span class="feedback-row-index">{{ index + 1 }}</span>
                    <input
                      v-model="question.label"
                      required
                      class="editorial-input feedback-compact-input"
                      type="text"
                      aria-label="Question prompt"
                      placeholder="Enter question prompt"
                    />
                    <div class="feedback-compact-row__type">
                      <AppDropdown
                        :model-value="question.type"
                        aria-label="Question type"
                        density="compact"
                        teleport
                        :options="questionTypes"
                        @update:model-value="setQuestionType(question, $event as FeedbackQuestionType)"
                      />
                    </div>
                    <label class="feedback-inline-check motion-press">
                      <input v-model="question.required" type="checkbox" class="size-4 accent-dc-pink" />
                      <span>Req</span>
                    </label>
                    <button
                      type="button"
                      class="feedback-row-remove motion-press"
                      aria-label="Remove question"
                      @click="removeQuestion(question.id)"
                    >
                      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                        <path d="m6 6 8 8M14 6l-8 8" />
                      </svg>
                    </button>
                  </div>

                  <div v-if="question.type === 'choice'" class="feedback-choice-options">
                    <div v-for="(_, optionIndex) in question.options" :key="optionIndex" class="flex items-center gap-2">
                      <input
                        v-model="question.options[optionIndex]"
                        class="editorial-input feedback-compact-input"
                        type="text"
                        :placeholder="`Option ${optionIndex + 1}`"
                      />
                      <button
                        type="button"
                        class="feedback-row-remove motion-press"
                        aria-label="Remove option"
                        @click="removeOption(question, optionIndex)"
                      >
                        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                          <path d="m6 6 8 8M14 6l-8 8" />
                        </svg>
                      </button>
                    </div>
                    <button
                      type="button"
                      class="text-action font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-pink"
                      @click="addOption(question)"
                    >
                      + Add option
                    </button>
                  </div>
                </div>
              </TransitionGroup>

              <div v-if="form.questions.length === 0" class="feedback-empty-state">
                <p>{{ isConferenceFeedback ? 'No questions yet. Add one above.' : 'No questions yet. Add one above or generate them from the Activities tab.' }}</p>
              </div>
            </section>

            <section v-else-if="activeBuilderTab === 'settings'" class="feedback-surface">
              <div class="feedback-surface__head">
                <div>
                  <h2 class="feedback-surface__title">Form &amp; access</h2>
                  <p class="feedback-surface__copy">Title, intro copy, publishing status, and automatic opening.</p>
                </div>
              </div>

              <div class="grid gap-4 p-5 md:grid-cols-2">
                <label class="block md:col-span-2">
                  <span class="editorial-label">Form title</span>
                  <input v-model="form.title" required class="editorial-input" type="text" />
                </label>
                <label class="block md:col-span-2">
                  <span class="editorial-label">Intro</span>
                  <textarea v-model="form.intro" class="editorial-input min-h-20 resize-none" />
                </label>
                <AppDropdown v-model="form.status" label="Status" teleport :options="statusOptions" />
                <div class="block">
                  <span class="editorial-label">Default access</span>
                  <label class="mt-2 flex min-h-[46px] cursor-pointer items-center gap-3 rounded-lg border border-dc-border bg-dc-paper px-3.5 py-2.5">
                    <input v-model="form.auto_open_on_event_completion" type="checkbox" class="size-4 shrink-0 accent-dc-pink" />
                    <span class="min-w-0 text-sm font-medium leading-5 text-dc-ink">{{ defaultAccessCopy }}</span>
                  </label>
                </div>
              </div>
            </section>

            <section v-else class="feedback-surface">
              <div class="feedback-surface__head">
                <div>
                  <h2 class="feedback-surface__title">Session activities</h2>
                  <p class="feedback-surface__copy">Pick which sessions happened, then generate rating questions.</p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <button type="button" class="feedback-toolbar-btn motion-press" @click="addActivityDraft">
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M10 4.5v11M4.5 10h11" />
                    </svg>
                    <span>Add activity</span>
                  </button>
                  <button
                    type="button"
                    class="feedback-toolbar-btn feedback-toolbar-btn--primary motion-press"
                    :disabled="!canGenerateQuestions"
                    @click="generateQuestionsFromActivities(); activeBuilderTab = 'questions'"
                  >
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M10 3.5v2.5M10 14v2.5M3.5 10H6m8 0h2.5M5.4 5.4l1.8 1.8m5.6 5.6 1.8 1.8m0-9.2-1.8 1.8M7.2 12.8l-1.8 1.8" />
                    </svg>
                    <span>Generate questions</span>
                  </button>
                </div>
              </div>

              <div class="feedback-compact-list">
                <div
                  v-for="activity in activities"
                  :key="activity.id"
                  class="feedback-activity-row"
                >
                  <input v-model="activity.enabled" type="checkbox" class="size-4 shrink-0 accent-dc-pink" aria-label="Include activity" />
                  <input v-model="activity.label" class="editorial-input feedback-compact-input" type="text" placeholder="Activity name" />
                  <span class="feedback-source-tag">{{ activity.source }}</span>
                </div>

                <div v-if="activities.length === 0" class="feedback-empty-state">
                  <p>Add the talks, sessions, demos, or discussions before generating questions.</p>
                </div>
              </div>
            </section>
          </form>

          <footer class="feedback-footer-bar">
            <div class="feedback-footer-bar__group">
              <AppCopyButton
                :state="copyState"
                label="Copy attendee link"
                class="feedback-toolbar-btn motion-press"
                :disabled="saving || !isOpen"
                @click="copyPublicUrl"
              />
              <button
                type="button"
                class="feedback-toolbar-btn motion-press"
                :disabled="saving || !isOpen"
                @click="openFeedbackDisplay"
              >
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <rect x="3.5" y="3.5" width="5" height="5" rx="0.75" />
                  <rect x="11.5" y="3.5" width="5" height="5" rx="0.75" />
                  <rect x="3.5" y="11.5" width="5" height="5" rx="0.75" />
                  <path d="M11.5 11.5h2v2h-2v-2Zm3.5 0h1.5v1.5M11.5 16.5h2m1.5-1.5h1.5v1.5" />
                </svg>
                <span>Show QR code</span>
              </button>
              <span v-if="!isOpen" class="feedback-footer-bar__hint">Publish to share link and QR</span>
            </div>

            <button
              type="button"
              class="feedback-toolbar-btn feedback-toolbar-btn--danger motion-press"
              :disabled="removing || saving"
              @click="removeFeedbackForm"
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M4.5 6h11M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6m-6 0 .75 9.5a1.25 1.25 0 0 0 1.25 1.15h4a1.25 1.25 0 0 0 1.25-1.15L14 6" />
              </svg>
              <span>{{ removing ? 'Removing...' : 'Remove form' }}</span>
            </button>
          </footer>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.feedback-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem 1.5rem;
  padding-bottom: 0.9rem;
  margin-bottom: 1.125rem;
  border-bottom: 1px solid var(--dc-border, #d6d2c8);
}

.feedback-topbar--tabbed {
  padding-bottom: 0.15rem;
  margin-bottom: 0;
  border-bottom: 0;
}

.feedback-topbar__lead {
  min-width: 0;
}

.feedback-topbar__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem;
  margin-top: 0.25rem;
}

.feedback-topbar__title {
  margin: 0;
  color: var(--dc-ink, #111111);
  font-size: clamp(1.5rem, 2.4vw, 1.95rem);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

.feedback-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.2;
}

.feedback-status-pill__dot {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 999px;
  background: currentColor;
}

.feedback-status-pill--open {
  background: #e6f6ec;
  color: #166534;
}

.feedback-status-pill--closed {
  background: #f3f1ec;
  color: #52504a;
}

.feedback-status-pill--draft {
  background: #fef3c7;
  color: #92400e;
}

.feedback-topbar__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
  margin-top: 0.4rem;
  color: var(--dc-gray, #66635c);
  font-size: 0.8125rem;
  line-height: 1.35;
}

.feedback-topbar__metric {
  color: var(--dc-pink, #e8117f);
  font-weight: 600;
}

.feedback-topbar__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

:deep(.feedback-toolbar-btn),
.feedback-toolbar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  min-height: 2.4rem;
  padding: 0.45rem 0.95rem;
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 0.5rem;
  background: #ffffff;
  color: var(--dc-ink, #111111);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  transition: transform 120ms cubic-bezier(0.4, 0, 0.2, 1), background-color 140ms ease, border-color 140ms ease;
}

.feedback-toolbar-btn svg {
  width: 0.95rem;
  height: 0.95rem;
  flex: 0 0 auto;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

:deep(.feedback-toolbar-btn:disabled),
.feedback-toolbar-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.feedback-toolbar-btn--primary {
  border-color: var(--dc-pink, #e8117f);
  background: var(--dc-pink, #e8117f);
  color: #ffffff;
}

.feedback-toolbar-btn--danger {
  color: #b91c1c;
}

.feedback-kpi-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 0.75rem;
  background: #ffffff;
  overflow: hidden;
}

.feedback-kpi-cell {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0.9rem 1.1rem;
  border-right: 1px solid rgb(17 17 17 / 8%);
}

.feedback-kpi-cell:last-child {
  border-right: 0;
}

.feedback-kpi-label {
  color: var(--dc-gray, #66635c);
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.feedback-kpi-value {
  color: var(--dc-ink, #111111);
  font-size: 1.55rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}

.feedback-access-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.25rem;
  padding: 0.85rem 1.1rem;
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 0.75rem;
  background: #ffffff;
}

.feedback-access-strip__title {
  color: var(--dc-ink, #111111);
  font-size: 0.875rem;
  font-weight: 700;
}

.feedback-access-strip__copy {
  margin-top: 0.15rem;
  color: var(--dc-gray, #66635c);
  font-size: 0.8125rem;
  line-height: 1.4;
}

.feedback-access-strip__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.feedback-builder-stack {
  display: flex;
  flex-direction: column;
}

.feedback-subnav {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 1.5rem;
  overflow: visible;
}

.feedback-footer-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1rem;
  margin-top: 1rem;
  padding-top: 0.9rem;
  border-top: 1px solid rgb(17 17 17 / 8%);
}

.feedback-footer-bar__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.65rem;
}

.feedback-footer-bar__hint {
  color: var(--dc-gray, #66635c);
  font-size: 0.8rem;
}

.feedback-tab-count {
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: rgb(17 17 17 / 7%);
  color: var(--dc-ink, #111111);
  font-size: 0.7rem;
  font-weight: 700;
  line-height: 1.25;
}

.feedback-surface {
  border: 1px solid var(--dc-border, #d6d2c8);
  border-radius: 0.75rem;
  background: #ffffff;
}

.feedback-surface__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.9rem 1.15rem;
  border-bottom: 1px solid rgb(17 17 17 / 8%);
}

.feedback-surface__head--compact {
  padding: 0.8rem 1rem;
}

.feedback-surface__title {
  margin: 0;
  color: var(--dc-ink, #111111);
  font-size: 0.95rem;
  font-weight: 700;
}

.feedback-surface__copy {
  margin-top: 0.15rem;
  color: var(--dc-gray, #66635c);
  font-size: 0.8rem;
}

.feedback-compact-list {
  display: flex;
  flex-direction: column;
}

.feedback-compact-row {
  position: relative;
  padding: 0.7rem 1.15rem;
  border-bottom: 1px solid rgb(17 17 17 / 8%);
}

.feedback-compact-row:last-child {
  border-bottom: 0;
}

.feedback-compact-row__main {
  display: grid;
  grid-template-columns: 1.5rem minmax(0, 1fr) 9.5rem auto auto;
  align-items: center;
  gap: 0.6rem;
}

.feedback-row-index {
  color: var(--dc-gray, #66635c);
  font-family: var(--font-mono, monospace);
  font-size: 0.75rem;
  font-weight: 600;
  text-align: center;
}

.feedback-compact-input {
  width: 100%;
  min-width: 0;
  min-height: 2.35rem;
  margin-top: 0;
  padding: 0.4rem 0.65rem;
  border-width: 1px;
  border-radius: 0.45rem;
  background: var(--dc-paper, #faf7f0);
  font-size: 0.875rem;
  line-height: 1.3;
}

.feedback-compact-input:focus {
  outline: 2px solid var(--dc-pink, #e8117f);
  outline-offset: 1px;
  background: #ffffff;
}

.feedback-compact-row__type {
  min-width: 0;
}

.feedback-inline-check {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 2.25rem;
  padding: 0 0.45rem;
  border-radius: 0.4rem;
  color: var(--dc-gray, #66635c);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.feedback-row-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border: 1px solid transparent;
  border-radius: 0.4rem;
  color: var(--dc-gray, #66635c);
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.feedback-row-remove svg {
  width: 0.95rem;
  height: 0.95rem;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
}

.feedback-choice-options {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  margin-top: 0.55rem;
  padding-left: 2.1rem;
}

.feedback-activity-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.7rem;
  padding: 0.65rem 1.15rem;
  border-bottom: 1px solid rgb(17 17 17 / 8%);
}

.feedback-activity-row:last-child {
  border-bottom: 0;
}

.feedback-source-tag {
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  background: var(--dc-paper-warm, #f3efe4);
  color: var(--dc-gray, #66635c);
  font-family: var(--font-mono, monospace);
  font-size: 0.65rem;
  font-weight: 600;
  text-transform: uppercase;
}

.feedback-empty-state {
  padding: 1.5rem 1.15rem;
  color: var(--dc-gray, #66635c);
  font-size: 0.85rem;
}

@media (hover: hover) and (pointer: fine) {
  :deep(.feedback-toolbar-btn:not(:disabled):hover),
  .feedback-toolbar-btn:not(:disabled):hover {
    background: var(--dc-canvas, #f5f2e8);
  }

  .feedback-toolbar-btn--primary:not(:disabled):hover {
    border-color: #c80d6d;
    background: #c80d6d;
  }

  .feedback-toolbar-btn--danger:not(:disabled):hover {
    border-color: #fecaca;
    background: #fef2f2;
  }

  .feedback-row-remove:hover {
    border-color: #fecaca;
    background: #fef2f2;
    color: #b91c1c;
  }
}

@media (max-width: 768px) {
  .feedback-kpi-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .feedback-kpi-cell {
    border-bottom: 1px solid rgb(17 17 17 / 8%);
  }

  .feedback-compact-row__main {
    grid-template-columns: 1.25rem minmax(0, 1fr) auto;
  }

  .feedback-compact-row__type {
    grid-column: 2 / 3;
  }
}
</style>
