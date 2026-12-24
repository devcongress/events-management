<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import type { SpeakerSubmission, SpeakerSubmissionStatus } from '@/types';
import type { AnnualConferenceSpeakerSubmission } from '@/lib/annual-conference-speakers';
import { isHeadshotSharePageUrl, safePublicResourceUrl } from '@/lib/safe-url';
import SpeakerMaterialsOrganizer from '@/src/components/SpeakerMaterialsOrganizer.vue';
import SpeakerBadgePreview from '@/src/components/SpeakerBadgePreview.vue';
import {
  compressMeetupImageForUpload,
  HEADSHOT_DIRECT_UPLOAD_MAX_BYTES,
  HEADSHOT_MAX_EDGE,
  HEADSHOT_TARGET_MAX_BYTES,
  SOURCE_IMAGE_MAX_BYTES,
  validateMeetupImageFile,
} from '../lib/meetup-media-client';
import { uploadMultipart } from '../lib/upload-multipart';

type AnnualConferenceSpeakerSubmissionWithLogistics = AnnualConferenceSpeakerSubmission & {
  workspace_access?: 'active' | 'revoked' | 'unavailable';
  decision_email_status?: 'pending' | 'accepted' | 'delivered' | 'delayed' | 'failed' | 'bounced' | 'suppressed' | 'complained' | null;
  decision_email_recipient?: string | null;
  decision_email_last_attempt_at?: string | null;
  decision_email_delivered_at?: string | null;
  decision_email_last_error?: string | null;
  decision_email_attempt_count?: number;
  decision_email_retryable?: boolean;
  decision_email_next_retry_at?: string | null;
  logistics?: {
    slides_url: string | null;
    availability_confirmed: boolean | null;
    technical_requirements: string | null;
    accessibility_requirements: string | null;
    headshot_url: string | null;
    headshot_photo_available: boolean;
    headshot_revision?: number;
    social_handle: string | null;
    workshop_prerequisites: string | null;
    required_software_equipment: string | null;
    participants_need_laptops: boolean | null;
    preferred_workshop_capacity: number | null;
    updated_at: string | null;
  } | null;
  website_lineup?: {
    featured: boolean;
    role: string | null;
    organization: string | null;
    bio?: string | null;
    featured_at: string | null;
  } | null;
};

const props = defineProps<{
  open: boolean;
  mode?: 'proposal' | 'participation' | 'delivery';
  year?: string | number;
  submission: SpeakerSubmission | AnnualConferenceSpeakerSubmissionWithLogistics | null;
  canManage: boolean;
  canManageWebsiteLineup?: boolean;
  canSendEmail?: boolean;
  canManageDelivery?: boolean;
  submitting?: boolean;
  canResendWorkspaceEmail?: boolean;
  approvalBlockedReason?: string | null;
  decisionEmailConfigured?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  openWorkspace: [submission: AnnualConferenceSpeakerSubmissionWithLogistics];
  copyWorkspace: [submission: AnnualConferenceSpeakerSubmissionWithLogistics];
  revokeWorkspace: [submission: AnnualConferenceSpeakerSubmissionWithLogistics];
  approve: [submission: SpeakerSubmission | AnnualConferenceSpeakerSubmissionWithLogistics];
  reject: [submission: SpeakerSubmission | AnnualConferenceSpeakerSubmissionWithLogistics];
  resendWorkspaceEmail: [submission: AnnualConferenceSpeakerSubmissionWithLogistics];
  retryDecisionEmail: [submission: AnnualConferenceSpeakerSubmissionWithLogistics];
  replaceWorkspaceEmail: [submission: AnnualConferenceSpeakerSubmissionWithLogistics];
  correctDecisionEmail: [submission: AnnualConferenceSpeakerSubmissionWithLogistics, email: string];
  updateWebsiteLineup: [submission: AnnualConferenceSpeakerSubmissionWithLogistics, payload: { featured: boolean; role: string | null; organization: string | null; bio: string | null; slides_url: string | null }];
  headshotChanged: [];
}>();

const panelRef = ref<HTMLElement | null>(null);
const closeButtonRef = ref<HTMLButtonElement | null>(null);
const correctedEmail = ref('');
const emailConfirmation = ref<'workspace' | 'decision' | null>(null);
const contentRef = ref<HTMLElement | null>(null);
const websiteFeaturedDraft = ref(false);
const websiteRoleDraft = ref('');
const websiteOrgDraft = ref('');
const websiteBioDraft = ref('');
const websiteSlidesUrlDraft = ref('');

const annualSubmission = computed(() => props.submission && 'proposal_schema_version' in props.submission
  ? props.submission as AnnualConferenceSpeakerSubmissionWithLogistics
  : null);

watch(() => props.submission?.id, () => { emailConfirmation.value = null; headshotError.value = ''; });

watch(
  () => [
    props.submission?.id,
    annualSubmission.value?.website_lineup?.featured,
    annualSubmission.value?.website_lineup?.role,
    annualSubmission.value?.website_lineup?.organization,
    annualSubmission.value?.website_lineup?.bio,
    annualSubmission.value?.bio,
    annualSubmission.value?.logistics?.slides_url,
  ],
  () => {
    const lineup = annualSubmission.value?.website_lineup;

    websiteFeaturedDraft.value = Boolean(lineup?.featured);
    websiteRoleDraft.value = lineup?.role ?? '';
    websiteOrgDraft.value = lineup?.organization ?? '';
    websiteBioDraft.value = lineup && lineup.bio !== undefined ? (lineup.bio ?? '') : (annualSubmission.value?.bio ?? '');
    websiteSlidesUrlDraft.value = annualSubmission.value?.logistics?.slides_url ?? '';
  },
  { immediate: true },
);

const canEditWebsiteLineupDetails = computed(() => Boolean(props.canManage || props.canManageWebsiteLineup));

const websiteLineupDirty = computed(() => {
  const current = annualSubmission.value?.website_lineup;

  if (!current) return false;
  const savedBio = (current.bio !== undefined ? (current.bio ?? '') : (annualSubmission.value?.bio ?? '')).trim();
  const savedSlidesUrl = (annualSubmission.value?.logistics?.slides_url ?? '').trim();

  return (Boolean(props.canManageWebsiteLineup) && websiteFeaturedDraft.value !== Boolean(current.featured))
    || websiteRoleDraft.value.trim() !== (current.role ?? '').trim()
    || websiteOrgDraft.value.trim() !== (current.organization ?? '').trim()
    || websiteBioDraft.value.trim() !== savedBio
    || websiteSlidesUrlDraft.value.trim() !== savedSlidesUrl;
});

function toggleWebsiteFeatured() {
  const submission = annualSubmission.value;

  if (!submission || !props.canManageWebsiteLineup || props.submitting) return;
  websiteFeaturedDraft.value = !websiteFeaturedDraft.value;
  emit('updateWebsiteLineup', submission, {
    featured: websiteFeaturedDraft.value,
    role: websiteRoleDraft.value.trim() || null,
    organization: websiteOrgDraft.value.trim() || null,
    bio: websiteBioDraft.value.trim() || null,
    slides_url: websiteSlidesUrlDraft.value.trim() || null,
  });
}

function saveWebsiteLineup() {
  const submission = annualSubmission.value;

  if (!submission || !canEditWebsiteLineupDetails.value || props.submitting || !websiteLineupDirty.value) return;
  emit('updateWebsiteLineup', submission, {
    featured: props.canManageWebsiteLineup ? websiteFeaturedDraft.value : Boolean(submission.website_lineup?.featured),
    role: websiteRoleDraft.value.trim() || null,
    organization: websiteOrgDraft.value.trim() || null,
    bio: websiteBioDraft.value.trim() || null,
    slides_url: websiteSlidesUrlDraft.value.trim() || null,
  });
}

const headshotError = ref('');
const downloadingHeadshot = ref(false);
const updatingHeadshot = ref(false);

async function uploadOrganizerHeadshot(event: Event) {
  const target = event.target as HTMLInputElement;
  const selectedFile = target.files?.[0];
  const sessionId = annualSubmission.value?.selected_session_id;

  if (!selectedFile || !props.year || !sessionId || !props.canManage || updatingHeadshot.value) return;
  const validationError = selectedFile.size === 0
    ? 'Choose a JPEG, PNG, WebP, or AVIF photo.'
    : validateMeetupImageFile(selectedFile);

  if (validationError) {
    headshotError.value = selectedFile.size > SOURCE_IMAGE_MAX_BYTES
      ? 'Choose a JPEG, PNG, WebP, or AVIF photo up to 15 MB.'
      : validationError;
    target.value = '';

    return;
  }
  updatingHeadshot.value = true;
  headshotError.value = '';
  try {
    let uploadFile = selectedFile;

    if (selectedFile.size > HEADSHOT_DIRECT_UPLOAD_MAX_BYTES) {
      const compressed = await compressMeetupImageForUpload(selectedFile, {
        maxEdge: HEADSHOT_MAX_EDGE,
        targetMaxBytes: HEADSHOT_TARGET_MAX_BYTES,
      });

      if (compressed.size < selectedFile.size || selectedFile.size > 5 * 1024 * 1024) {
        uploadFile = compressed;
      }
    }
    const body = new FormData();

    body.set('file', uploadFile);
    const revision = annualSubmission.value?.logistics?.headshot_revision;

    await uploadMultipart(
      `/api/annual-conference/${encodeURIComponent(String(props.year))}/speaker-headshots/${encodeURIComponent(sessionId)}/photo`,
      body,
      revision === undefined ? undefined : { headers: { 'X-Headshot-Revision': String(revision) } },
    );
    emit('headshotChanged');
  } catch (reason) {
    headshotError.value = reason instanceof Error ? reason.message : 'Unable to upload the headshot.';
  } finally {
    updatingHeadshot.value = false;
    target.value = '';
  }
}

async function removeOrganizerHeadshot() {
  const sessionId = annualSubmission.value?.selected_session_id;

  if (!props.year || !sessionId || !props.canManage || updatingHeadshot.value) return;
  updatingHeadshot.value = true;
  headshotError.value = '';
  try {
    const revision = annualSubmission.value?.logistics?.headshot_revision;
    const response = await fetch(
      `/api/annual-conference/${encodeURIComponent(String(props.year))}/speaker-headshots/${encodeURIComponent(sessionId)}`,
      {
        method: 'DELETE',
        credentials: 'include',
        ...(revision === undefined ? {} : { headers: { 'X-Headshot-Revision': String(revision) } }),
      },
    );
    const body = await response.json().catch(() => ({})) as { error?: string };

    if (!response.ok) throw new Error(body.error || 'Unable to remove the headshot.');
    emit('headshotChanged');
  } catch (reason) {
    headshotError.value = reason instanceof Error ? reason.message : 'Unable to remove the headshot.';
  } finally {
    updatingHeadshot.value = false;
  }
}

async function downloadHeadshot() {
  const sessionId = annualSubmission.value?.selected_session_id;

  if (!props.year || !sessionId || downloadingHeadshot.value) return;
  downloadingHeadshot.value = true;
  headshotError.value = '';
  try {
    const response = await fetch(`/api/annual-conference/${encodeURIComponent(String(props.year))}/speaker-headshots/${encodeURIComponent(sessionId)}/photo`, { credentials: 'include' });

    if (!response.ok) throw new Error('Unable to download the original headshot.');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' } as Record<string, string>)[blob.type] || 'image';
    const link = document.createElement('a');

    link.href = url;
    link.download = `speaker-headshot.${extension}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    headshotError.value = 'Unable to download the original headshot. Please try again.';
  } finally {
    downloadingHeadshot.value = false;
  }
}

function emailStatusLabel() {
  const submission = annualSubmission.value;

  if (submission?.decision_email_status === 'pending' && !submission.decision_email_attempt_count) return submission.decision_email_queued_at ? 'Queued for delivery' : 'Ready to preview';
  if (submission?.decision_email_status === 'accepted') return 'Accepted by provider';

  return submission?.decision_email_status ?? 'Not sent';
}

function emailTime(value: string) {
  return new Intl.DateTimeFormat('en-GH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Accra' }).format(new Date(value));
}

function confirmEmail() {
  const submission = annualSubmission.value;

  if (!submission || !emailConfirmation.value) return;
  if (emailConfirmation.value === 'workspace') emit('resendWorkspaceEmail', submission);
  else emit('retryDecisionEmail', submission);
  emailConfirmation.value = null;
}
let previouslyFocused: HTMLElement | null = null;
let previousBodyOverflow = '';
let previousDocumentOverflow = '';
let appWasInert = false;

const statusLabel = computed(() => {
  if (!props.submission) return '';

  return props.submission.status === 'not_selected' ? 'Not selected' : props.submission.status;
});
const kindLabel = computed(() => props.submission && 'session_type' in props.submission ? props.submission.session_type : props.submission?.kind === 'product_demo' ? 'Product demo' : 'Talk proposal');
const drawerTitle = computed(() => props.submission?.speaker_name ?? 'Speaker proposal');
const closeLabel = computed(() => props.mode === 'participation'
  ? 'Close participation details'
  : props.mode === 'delivery' ? 'Close delivery details' : 'Close speaker proposal');
const isLegacyConferenceProposal = computed(() => props.submission
  && 'proposal_schema_version' in props.submission
  && props.submission.proposal_schema_version !== 2);
const resourceUrl = computed(() => props.submission && 'resource_url' in props.submission
  ? safePublicResourceUrl(props.submission.resource_url)
  : null);
const learningOutcomes = computed(() => props.submission && 'learning_outcomes' in props.submission ? props.submission.learning_outcomes : []);

watch([() => props.submission?.id, () => props.mode, () => props.open], () => {
  emailConfirmation.value = null;
  if (contentRef.value) contentRef.value.scrollTop = 0;
}, { immediate: true });

const canRetryDecisionEmail = computed(() => annualSubmission.value?.decision_email_retryable !== false
  || annualSubmission.value?.decision_email_last_error === 'Automatic email retries were exhausted. Review the recipient and retry manually.');

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-GH', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}

function statusClass(status: SpeakerSubmissionStatus): string {
  if (status === 'selected') return 'border-dc-success bg-dc-success-soft text-dc-success';
  if (status === 'not_selected') return 'border-dc-border bg-dc-paper-warm text-dc-gray';

  return 'border-dc-pink bg-dc-pink/5 text-dc-pink';
}

function lockPage() {
  previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  previousBodyOverflow = document.body.style.overflow;
  previousDocumentOverflow = document.documentElement.style.overflow;
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';

  const app = document.querySelector<HTMLElement>('#app');

  appWasInert = app?.hasAttribute('inert') ?? false;
  if (!appWasInert) app?.setAttribute('inert', '');
  document.addEventListener('keydown', handleKeydown);
}

function unlockPage() {
  document.body.style.overflow = previousBodyOverflow;
  document.documentElement.style.overflow = previousDocumentOverflow;
  const app = document.querySelector<HTMLElement>('#app');

  if (!appWasInert) app?.removeAttribute('inert');
  document.removeEventListener('keydown', handleKeydown);
  previouslyFocused?.focus();
  previouslyFocused = null;
}

function requestClose() {
  if (!props.submitting) emit('close');
}

function handleKeydown(event: KeyboardEvent) {
  if (!props.open) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    requestClose();

    return;
  }
  if (event.key !== 'Tab' || !panelRef.value) return;

  const focusable = [...panelRef.value.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);

  if (!focusable.length) {
    event.preventDefault();
    panelRef.value.focus();

    return;
  }
  const first = focusable[0];
  const last = focusable.at(-1)!;

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

watch(() => props.open, async (open, wasOpen) => {
  if (open && !wasOpen) {
    lockPage();
    await nextTick();
    closeButtonRef.value?.focus();
  } else if (!open && wasOpen) {
    unlockPage();
  }
});

watch(() => props.submission?.id, () => {
  correctedEmail.value = props.submission && 'decision_email_recipient' in props.submission
    ? props.submission.decision_email_recipient ?? props.submission.speaker_email
    : props.submission?.speaker_email ?? '';
}, { immediate: true });

onUnmounted(() => {
  if (props.open) unlockPage();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="annual-speaker-drawer">
      <div v-if="open && submission" class="fixed inset-0 z-[130] flex justify-end bg-black/30" role="presentation" @click.self="requestClose">
        <section ref="panelRef" class="flex h-full w-full max-w-[var(--organizer-detail-drawer-width)] flex-col border-l border-dc-border bg-dc-cream text-dc-ink shadow-xl" role="dialog" aria-modal="true" aria-labelledby="annual-conference-speaker-drawer-mode annual-conference-speaker-drawer-title" tabindex="-1">
          <header class="flex shrink-0 items-start justify-between gap-4 border-b border-dc-border bg-dc-paper-warm px-5 py-4 sm:px-6">
            <div class="min-w-0">
              <p id="annual-conference-speaker-drawer-mode" class="editorial-eyebrow">{{ mode === 'participation' ? 'Participation' : mode === 'delivery' ? 'Delivery' : kindLabel }}</p>
              <h2 id="annual-conference-speaker-drawer-title" class="mt-1 break-words text-2xl font-bold leading-tight tracking-tight text-dc-ink">{{ drawerTitle }}</h2>
              <p class="mt-1 line-clamp-2 break-words text-sm font-medium text-dc-gray">{{ submission.title }}</p>
            </div>
            <button ref="closeButtonRef" type="button" class="motion-press grid min-h-11 min-w-11 shrink-0 place-items-center rounded-md text-2xl font-semibold text-dc-pink hover:bg-dc-pink/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-dc-pink disabled:opacity-50" :disabled="submitting" :aria-label="closeLabel" @click="requestClose">×</button>
          </header>

          <div ref="contentRef" class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6">
            <section v-if="mode !== 'participation' && mode !== 'delivery'" aria-label="Proposal">
              <h3 class="mb-4 break-words text-xl font-bold leading-tight">{{ submission.title }}</h3>
              <div class="flex flex-wrap items-center justify-between gap-3">
                <span class="rounded-md border px-2 py-1 font-mono text-[9px] font-semibold uppercase tracking-[0.08em]" :class="statusClass(submission.status)">{{ statusLabel }}</span>
                <span class="font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-dc-gray">Submitted {{ formatDate(submission.created_at) }}</span>
              </div>

              <section v-if="isLegacyConferenceProposal" class="mt-6 rounded-md border border-amber-600 bg-amber-50 p-4 text-sm leading-6 text-dc-ink">
                This proposal predates the complete conference form and cannot be accepted. Ask the speaker to submit a new proposal with the required track, session type, bio, abstract, and learning outcomes.
              </section>

              <section class="mt-6 border-t border-dc-border pt-5">
                <p class="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-dc-gray">Abstract</p>
                <p class="mt-2 whitespace-pre-line text-base font-medium leading-7" :class="submission.abstract ? 'text-dc-ink' : 'text-dc-gray'">{{ submission.abstract ?? 'No abstract was provided.' }}</p>
              </section>

              <dl class="mt-6 grid gap-5 border-y border-dc-border py-5 sm:grid-cols-2">
                <div>
                  <dt class="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-dc-gray">Speaker</dt>
                  <dd class="mt-1 text-sm font-semibold text-dc-ink">{{ submission.speaker_name }}</dd>
                  <dd class="mt-1 text-sm text-dc-gray"><a class="underline decoration-dc-border underline-offset-4 hover:text-dc-pink" :href="`mailto:${submission.speaker_email}`">{{ submission.speaker_email }}</a></dd>
                </div>
                <div>
                  <dt class="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-dc-gray">Topic</dt>
                  <dd class="mt-1 text-sm font-semibold text-dc-ink">{{ submission.topic }}</dd>
                  <dd v-if="'github_username' in submission && submission.github_username" class="mt-1 text-sm text-dc-gray">@{{ submission.github_username }}</dd>
                </div>
              </dl>

              <section v-if="learningOutcomes.length" class="mt-6">
                <p class="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-dc-gray">Learning outcomes</p>
                <ol class="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-dc-ink">
                  <li v-for="outcome in learningOutcomes" :key="outcome">{{ outcome }}</li>
                </ol>
              </section>

              <section v-if="annualSubmission?.website_lineup ? annualSubmission.website_lineup.bio : submission.bio" class="mt-6 rounded-md border border-dc-border bg-dc-paper p-4">
                <p class="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-dc-gray">Speaker bio</p>
                <p class="mt-2 whitespace-pre-line text-sm leading-6 text-dc-gray">{{ annualSubmission?.website_lineup ? annualSubmission.website_lineup.bio : submission.bio }}</p>
              </section>

              <section v-if="!('session_type' in submission)" class="mt-6 rounded-md border border-dc-border bg-dc-paper p-4">
                <p class="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-dc-gray">{{ submission.kind === 'product_demo' ? 'Demo link' : 'Presentation link' }}</p>
                <a v-if="resourceUrl" :href="resourceUrl" target="_blank" rel="noopener noreferrer nofollow" class="mt-2 inline-block text-sm font-semibold text-dc-pink underline decoration-dc-border underline-offset-4 hover:text-dc-ink">Open submitted resource ↗</a>
                <p v-else class="mt-2 text-sm leading-6 text-dc-gray">No resource link was submitted.</p>
              </section>
            </section>

            <div v-if="mode === 'participation' && submission.status === 'selected'" class="grid gap-6 lg:grid-cols-2">
              <div class="min-w-0 space-y-6">
                <section>
                  <h3 class="text-base font-bold">Logistics</h3>
                  <dl class="mt-3 grid grid-cols-2 gap-4 border-t border-dc-border pt-4 text-sm [overflow-wrap:anywhere] [&>div]:min-w-0">
                    <div><dt class="text-dc-gray">Participation</dt><dd class="font-semibold">{{ annualSubmission?.logistics?.availability_confirmed === true ? 'Confirmed' : annualSubmission?.logistics?.availability_confirmed === false ? 'Not yet confirmed' : 'Awaiting response' }}</dd></div>
                    <div><dt class="text-dc-gray">Social handle</dt><dd class="whitespace-pre-line font-semibold">{{ annualSubmission?.logistics?.social_handle?.trim() || 'Missing' }}</dd></div>
                    <div class="col-span-2"><dt class="text-dc-gray">Technical/setup requirements</dt><dd class="mt-1 whitespace-pre-line">{{ annualSubmission?.logistics?.technical_requirements?.trim() || 'Not provided' }}</dd></div>
                    <div class="col-span-2"><dt class="text-dc-gray">Accessibility support</dt><dd class="mt-1 whitespace-pre-line">{{ annualSubmission?.logistics?.accessibility_requirements?.trim() || 'Not provided' }}</dd></div>
                    <div v-if="annualSubmission?.logistics?.workshop_prerequisites" class="col-span-2"><dt class="text-dc-gray">Workshop prerequisites</dt><dd class="mt-1 whitespace-pre-line">{{ annualSubmission.logistics.workshop_prerequisites }}</dd></div>
                    <div v-if="annualSubmission?.logistics?.required_software_equipment" class="col-span-2"><dt class="text-dc-gray">Software/equipment</dt><dd class="mt-1 whitespace-pre-line">{{ annualSubmission.logistics.required_software_equipment }}</dd></div>
                    <div v-if="annualSubmission?.logistics"><dt class="text-dc-gray">Participant laptops</dt><dd class="font-semibold">{{ annualSubmission.logistics.participants_need_laptops === true ? 'Required' : annualSubmission.logistics.participants_need_laptops === false ? 'Not required' : 'Not answered' }}</dd></div>
                    <div v-if="annualSubmission?.logistics?.preferred_workshop_capacity"><dt class="text-dc-gray">Workshop capacity</dt><dd class="font-semibold">{{ annualSubmission.logistics.preferred_workshop_capacity }}</dd></div>
                    <div v-if="annualSubmission?.logistics?.slides_url"><dt class="text-dc-gray">Slides/resources</dt><dd><a :href="annualSubmission.logistics.slides_url" target="_blank" rel="noopener noreferrer nofollow" class="font-semibold text-dc-pink underline">Open link ↗</a></dd></div>
                  </dl>
                </section>

                <section v-if="annualSubmission?.selected_session_id && year" class="space-y-3 border-t border-dc-border pt-5">
                  <div>
                    <h3 class="font-bold">DevCon{{ String(year).slice(-2) }} website</h3>
                    <p class="mt-1 text-sm leading-6 text-dc-gray">Add or remove this speaker from the public /devcon/{{ year }} Speakers section. Changes reflect within a few minutes.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="websiteFeaturedDraft ? 'true' : 'false'"
                    :disabled="!canManageWebsiteLineup || submitting"
                    class="flex min-h-11 w-full items-center justify-between gap-4 rounded-md border border-dc-border bg-dc-paper px-4 py-2.5 text-left text-sm font-semibold text-dc-ink transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dc-pink disabled:opacity-50"
                    @click="toggleWebsiteFeatured"
                  >
                    <span>Show on /devcon/{{ year }} website</span>
                    <span class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors" :class="websiteFeaturedDraft ? 'bg-dc-pink' : 'bg-dc-border'">
                      <span class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform" :class="websiteFeaturedDraft ? 'translate-x-6' : 'translate-x-1'" />
                    </span>
                  </button>
                  <p v-if="!canManageWebsiteLineup" class="text-xs text-dc-gray">Only an Owner can publish speakers on /devcon/{{ year }}. Organizers can add and update role, organization, bio, and slides link below.</p>
                  <form class="space-y-3" @submit.prevent="saveWebsiteLineup">
                    <div class="grid gap-3 sm:grid-cols-2">
                      <label class="block text-xs font-semibold text-dc-gray">
                        Role / job title
                        <input
                          v-model="websiteRoleDraft"
                          type="text"
                          maxlength="120"
                          placeholder="e.g. Software Architect"
                          :disabled="!canEditWebsiteLineupDetails || submitting"
                          class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                        >
                      </label>
                      <label class="block text-xs font-semibold text-dc-gray">
                        Organization
                        <input
                          v-model="websiteOrgDraft"
                          type="text"
                          maxlength="120"
                          placeholder="e.g. Microsoft"
                          :disabled="!canEditWebsiteLineupDetails || submitting"
                          class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                        >
                      </label>
                    </div>
                    <label class="block text-xs font-semibold text-dc-gray">
                      Speaker bio
                      <textarea
                        v-model="websiteBioDraft"
                        rows="4"
                        maxlength="4000"
                        placeholder="Short speaker bio for the /devcon26 Speakers section"
                        :disabled="!canEditWebsiteLineupDetails || submitting"
                        class="app-form-control mt-1 w-full px-3 py-2 text-base sm:text-sm"
                      />
                    </label>
                    <label class="block text-xs font-semibold text-dc-gray">
                      Slides link (optional)
                      <input
                        v-model="websiteSlidesUrlDraft"
                        type="url"
                        maxlength="2048"
                        placeholder="https://slides.com/... or Google Slides link"
                        :disabled="!canEditWebsiteLineupDetails || submitting"
                        class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                      >
                    </label>
                    <div v-if="canEditWebsiteLineupDetails" class="flex items-center justify-between gap-3">
                      <span class="text-xs text-dc-gray">{{ websiteFeaturedDraft ? `Currently listed on /devcon/${year}` : `Hidden from /devcon/${year}` }}</span>
                      <button
                        type="submit"
                        :disabled="submitting || !websiteLineupDirty"
                        class="motion-press min-h-11 rounded-md border border-dc-border bg-dc-paper px-4 text-sm font-semibold text-dc-ink hover:bg-dc-paper-warm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dc-pink disabled:opacity-50"
                      >
                        {{ submitting ? 'Saving…' : 'Save website details' }}
                      </button>
                    </div>
                  </form>
                </section>

                <section class="space-y-2 border-t border-dc-border pt-5">
                  <h3 class="font-bold">Speaker workspace</h3>
                  <p v-if="annualSubmission && annualSubmission.workspace_access !== 'active'" class="mt-2 text-sm font-semibold text-dc-ink">Workspace access {{ annualSubmission.workspace_access === 'revoked' ? 'revoked' : 'unavailable' }}.</p>
                  <p v-else-if="annualSubmission" class="mt-2 text-sm leading-6 text-dc-gray">The workspace remains available after the logistics due date.</p>
                  <div v-if="annualSubmission && canManage && annualSubmission.workspace_access === 'active'" class="mt-3 flex flex-wrap gap-2">
                    <button type="button" class="motion-press min-h-11 rounded-md bg-dc-pink px-4 text-sm font-semibold text-white hover:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dc-pink" @click="emit('openWorkspace', annualSubmission)">Open workspace</button>
                    <button type="button" class="motion-press min-h-11 rounded-md border border-dc-border bg-dc-paper px-4 text-sm font-semibold text-dc-ink hover:bg-dc-paper-warm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dc-pink" @click="emit('copyWorkspace', annualSubmission)">Copy workspace link</button>
                    <button type="button" class="text-action min-h-11 px-2 text-sm font-semibold text-red-700 underline" @click="emit('revokeWorkspace', annualSubmission)">Revoke workspace access</button>
                  </div>
                </section>
              </div>
              <section v-if="annualSubmission && year" class="min-w-0 space-y-4 border-t border-dc-border pt-5 [overflow-wrap:anywhere] lg:border-t-0 lg:pt-0">
                <h3 class="text-base font-bold">Assets</h3>
                <div v-if="annualSubmission.selected_session_id && String(year) === '2026'">
                  <h3 class="mb-3 font-bold">Speaker badge</h3>
                  <SpeakerBadgePreview :key="annualSubmission.selected_session_id" :year="Number(year)" :session-id="annualSubmission.selected_session_id" />
                </div>
                <div class="space-y-5">
                  <dl class="text-sm">
                    <dt class="text-dc-gray">Headshot</dt>
                    <dd class="font-semibold">{{ annualSubmission?.logistics?.headshot_photo_available ? 'Photo uploaded' : annualSubmission?.logistics?.headshot_url?.trim() ? 'Link provided' : 'Missing' }}</dd>
                    <dd v-if="canManage && annualSubmission.selected_session_id && year" class="mt-2 flex flex-wrap items-center gap-3">
                      <label class="motion-press inline-flex min-h-9 cursor-pointer items-center rounded-md border border-dc-ink bg-dc-paper px-3 text-xs font-semibold text-dc-ink hover:bg-dc-paper-warm">
                        {{ updatingHeadshot ? 'Uploading…' : annualSubmission?.logistics?.headshot_photo_available ? 'Replace photo' : 'Upload photo' }}
                        <input
                          type="file"
                          accept="image/avif,image/jpeg,image/png,image/webp"
                          :disabled="updatingHeadshot || downloadingHeadshot"
                          class="sr-only"
                          @change="uploadOrganizerHeadshot"
                        >
                      </label>
                      <button
                        v-if="annualSubmission?.logistics?.headshot_photo_available || annualSubmission?.logistics?.headshot_url?.trim()"
                        type="button"
                        :disabled="updatingHeadshot || downloadingHeadshot"
                        class="text-action text-xs font-semibold text-red-700 underline"
                        @click="removeOrganizerHeadshot"
                      >
                        Remove photo
                      </button>
                    </dd>
                    <dd v-if="annualSubmission?.logistics?.headshot_photo_available && annualSubmission.selected_session_id && year" class="mt-1"><button type="button" :disabled="downloadingHeadshot || updatingHeadshot" class="text-action font-semibold text-dc-pink underline" @click="downloadHeadshot">{{ downloadingHeadshot ? 'Downloading…' : 'Download original photo' }}</button></dd>
                    <dd v-if="headshotError"><p role="alert" class="mt-1 text-red-700">{{ headshotError }}</p></dd>
                    <dd v-if="annualSubmission?.logistics?.headshot_url?.trim()">
                      <a :href="annualSubmission.logistics.headshot_url" target="_blank" rel="noopener noreferrer nofollow" class="font-semibold text-dc-pink underline">Open submitted link ↗</a>
                      <p v-if="!annualSubmission.logistics.headshot_photo_available && isHeadshotSharePageUrl(annualSubmission.logistics.headshot_url)" class="mt-1 text-xs text-red-700">
                        Cloud drive viewer links cannot render on /devcon26. Upload a photo file above or open the speaker workspace.
                      </p>
                    </dd>
                  </dl>
                  <SpeakerMaterialsOrganizer :year="year" :submission-id="annualSubmission.id" :can-manage="canManage" class="border-t border-dc-border pt-4" />
                </div>
              </section>
            </div>

            <section v-if="mode === 'delivery' && annualSubmission && annualSubmission.status !== 'submitted'">
              <h3 class="mb-3 text-base font-bold">Email</h3>
              <div class="rounded-md border border-dc-border bg-dc-paper p-4">
                <p class="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-dc-pink">{{ annualSubmission.status === 'selected' ? 'Workspace email' : 'Decision email' }}</p>
                <dl class="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                  <div><dt class="text-dc-gray">Status</dt><dd class="font-semibold text-dc-ink">{{ emailStatusLabel() }}</dd></div>
                  <div><dt class="text-dc-gray">Attempts</dt><dd class="font-semibold text-dc-ink">{{ annualSubmission.decision_email_attempt_count ?? 0 }}</dd></div>
                  <div v-if="annualSubmission.decision_email_next_retry_at"><dt class="text-dc-gray">{{ annualSubmission.decision_email_attempt_count ? 'Next automatic retry eligible' : 'Queued since' }}</dt><dd>{{ emailTime(annualSubmission.decision_email_next_retry_at) }}</dd></div>
                  <div v-if="annualSubmission.decision_email_last_attempt_at"><dt class="text-dc-gray">Last attempt</dt><dd>{{ emailTime(annualSubmission.decision_email_last_attempt_at) }}</dd></div>
                  <div v-if="annualSubmission.decision_email_sent_at"><dt class="text-dc-gray">Accepted by provider</dt><dd>{{ emailTime(annualSubmission.decision_email_sent_at) }}</dd></div>
                  <div v-if="annualSubmission.decision_email_delivered_at"><dt class="text-dc-gray">Delivered</dt><dd>{{ emailTime(annualSubmission.decision_email_delivered_at) }}</dd></div>
                  <div class="sm:col-span-2"><dt class="text-dc-gray">Delivery address</dt><dd class="mt-1 font-semibold text-dc-ink">{{ annualSubmission.decision_email_recipient ?? annualSubmission.speaker_email }}</dd></div>
                  <div v-if="annualSubmission.decision_email_last_error" class="sm:col-span-2"><dt class="text-dc-gray">Needs attention</dt><dd class="mt-1 text-red-700">{{ annualSubmission.decision_email_last_error }}</dd></div>
                </dl>
                <p v-if="!decisionEmailConfigured" class="mt-3 text-sm text-red-700">Email sending is not configured. The decision is saved; no email will be sent until configuration is ready and you confirm sending.</p>
                <form v-if="canManageDelivery" class="mt-4 flex flex-col gap-2 border-t border-dc-border pt-4 sm:flex-row" @submit.prevent="emit('correctDecisionEmail', annualSubmission, correctedEmail)">
                  <label class="min-w-0 flex-1">
                    <span class="sr-only">Correct decision email address</span>
                    <input v-model.trim="correctedEmail" type="email" autocomplete="email" required class="app-form-control min-h-11 w-full border-2 border-dc-ink px-3 text-sm" aria-label="Correct decision email address">
                  </label>
                  <button type="submit" class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-paper px-4 py-2 font-mono text-[10px] font-semibold uppercase" :disabled="submitting || correctedEmail === (annualSubmission.decision_email_recipient ?? annualSubmission.speaker_email)">Save address</button>
                </form>
                <section v-if="emailConfirmation && annualSubmission" class="mt-4 w-full rounded-md border border-dc-border p-3" aria-label="Confirm speaker email">
                  <h3 class="font-bold">Send {{ emailConfirmation }} email?</h3>
                  <p class="mt-2 break-words text-sm">{{ annualSubmission.speaker_name }} · {{ annualSubmission.decision_email_recipient ?? annualSubmission.speaker_email }}</p>
                  <p class="mt-2 text-sm text-dc-gray">{{ emailConfirmation === 'workspace' ? 'Includes the acceptance and private speaker workspace link.' : 'Notifies the speaker that this proposal was not selected.' }} Failed attempts may be retried automatically after you send.</p>
                  <div class="mt-3 flex justify-end gap-2"><button type="button" class="editorial-action" @click="emailConfirmation = null">Cancel</button><button type="button" class="editorial-action" :disabled="submitting || !decisionEmailConfigured" @click="confirmEmail">Send email</button></div>
                </section>
                <div v-if="canSendEmail && 'session_type' in submission" class="mt-4 flex flex-wrap gap-2">
                  <button v-if="submission.status === 'not_selected' && submission.decision_email_attempt_count > 0 && submission.decision_email_status === 'failed' && canRetryDecisionEmail" type="button" class="editorial-action" :disabled="submitting || !decisionEmailConfigured" @click="emailConfirmation = 'decision'">{{ submission.decision_email_attempt_count ? 'Retry decision email' : 'Send decision email' }}</button>
                  <button v-if="submission.status === 'selected' && submission.decision_email_attempt_count > 0 && canResendWorkspaceEmail" type="button" class="editorial-action" :disabled="submitting || !decisionEmailConfigured" @click="emailConfirmation = 'workspace'">{{ submission.decision_email_attempt_count ? 'Retry workspace email' : 'Send workspace email' }}</button>
                </div>
                <button v-if="canManageDelivery && submission.status === 'selected' && (annualSubmission?.workspace_access === 'revoked' || ['accepted', 'delivered', 'failed'].includes(annualSubmission.decision_email_status ?? ''))" type="button" class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-paper px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-dc-ink" :disabled="submitting" @click="emit('replaceWorkspaceEmail', annualSubmission)">Replace private link</button>
              </div>
            </section>
          </div>

          <footer v-if="mode !== 'participation' && mode !== 'delivery' && submission.status === 'submitted'" class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-dc-border bg-dc-paper px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
            <template v-if="submission.status === 'submitted' && canManage && !isLegacyConferenceProposal">
              <p v-if="approvalBlockedReason" class="mr-auto w-full text-xs font-semibold leading-5 text-red-700">{{ approvalBlockedReason }}</p>
              <button type="button" class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-paper px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-dc-ink disabled:opacity-50" :disabled="submitting" @click="emit('reject', submission)">Reject</button>
              <button type="button" class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-5 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-dc-ink shadow-[2px_2px_0_#111111] disabled:opacity-50" :disabled="submitting || Boolean(approvalBlockedReason)" @click="emit('approve', submission)">{{ submitting ? 'Saving…' : 'Approve' }}</button>
            </template>
            <button v-else-if="submission.status === 'submitted' && canManage && isLegacyConferenceProposal" type="button" class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-paper px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-dc-ink disabled:opacity-50" :disabled="submitting" @click="emit('reject', submission)">Reject legacy proposal</button>
            <p v-else-if="submission.status === 'submitted'" class="mr-auto text-xs font-semibold leading-5 text-dc-gray">Only organizers with speaker-review access can make a decision.</p>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.annual-speaker-drawer-enter-active,
.annual-speaker-drawer-leave-active {
  transition: opacity 180ms cubic-bezier(0.4, 0, 0.2, 1);
}

.annual-speaker-drawer-enter-active > section,
.annual-speaker-drawer-leave-active > section {
  transition: transform 260ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform;
}

.annual-speaker-drawer-enter-from,
.annual-speaker-drawer-leave-to {
  opacity: 0;
}

.annual-speaker-drawer-enter-from > section,
.annual-speaker-drawer-leave-to > section {
  transform: translate3d(100%, 0, 0);
}

@media (prefers-reduced-motion: reduce) {
  .annual-speaker-drawer-enter-active,
  .annual-speaker-drawer-leave-active,
  .annual-speaker-drawer-enter-active > section,
  .annual-speaker-drawer-leave-active > section {
    transition-duration: 0.01ms;
  }

  .annual-speaker-drawer-enter-from > section,
  .annual-speaker-drawer-leave-to > section {
    transform: none;
  }
}
</style>
