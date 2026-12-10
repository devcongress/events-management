<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router';
import {
  SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS,
  SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS,
} from '@/lib/speaker-intake-limits';
import AppDropdown from '@/src/components/AppDropdown.vue';
import SpeakerBadgeEditor from '@/src/components/SpeakerBadgeEditor.vue';
import SpeakerMaterialsUpload from '@/src/components/SpeakerMaterialsUpload.vue';
import SpeakerHeadshotEditor from '@/src/components/SpeakerHeadshotEditor.vue';
import BoneyardPageSkeleton from '@/src/components/ui/BoneyardPageSkeleton.vue';
import type { ArchiveItemKind, ArchiveMaterialField, Event, SpeakerIntakeLinkPurpose } from '@/types';

type IntakeEvent = Pick<Event, 'id' | 'name' | 'event_date' | 'end_date' | 'status' | 'timezone'>;
type IntakePrefill = {
  speaker_name?: string;
  speaker_email?: string;
  title?: string;
  topic?: string;
  abstract?: string;
  bio?: string;
  slides_url?: string;
  session_type?: string;
  learning_outcomes?: string[];
  availability_confirmed?: boolean | null;
  technical_requirements?: string;
  accessibility_requirements?: string;
  social_handle?: string;
  workshop_prerequisites?: string;
  required_software_equipment?: string;
  participants_need_laptops?: boolean | null;
  preferred_workshop_capacity?: number | null;
  logistics_updated_at?: string | null;
};

const route = useRoute();
const isConferenceIntake = computed(() => typeof route.params.year === 'string');
const event = ref<IntakeEvent | null>(null);
const linkPurpose = ref<SpeakerIntakeLinkPurpose | 'conference_speaker_workspace'>('archive_backfill');
const archiveItemKind = ref<ArchiveItemKind>('talk');
const requestedFields = ref<ArchiveMaterialField[]>([]);
const loading = ref(true);
const submitting = ref(false);
const submitted = ref(false);
const unavailableMessage = ref<string | null>(null);
const error = ref<string | null>(null);
const savedMessage = ref<string | null>(null);
const slidesUpdateMode = ref(false);
const badgeExpanded = ref(false);
const headshotEditor = ref<{ hasUnsavedChanges: boolean; refresh: () => Promise<boolean> } | null>(null);
const badgeEditor = ref<{ hasUnsavedChanges: boolean; refresh: () => Promise<void> } | null>(null);
const materialsUpload = ref<{ hasUnsavedChanges: boolean } | null>(null);
const savedForm = ref<string | null>(null);
const hasUnsavedChanges = computed(() => (
  submitting.value
  || (savedForm.value !== null && JSON.stringify(form) !== savedForm.value)
  || Boolean(headshotEditor.value?.hasUnsavedChanges)
  || Boolean(badgeEditor.value?.hasUnsavedChanges)
  || Boolean(materialsUpload.value?.hasUnsavedChanges)
));

function warnBeforeBrowserExit(event: BeforeUnloadEvent) {
  if (!hasUnsavedChanges.value) return;

  event.preventDefault();
  event.returnValue = '';
}

function confirmLeaving() {
  return !hasUnsavedChanges.value || window.confirm('You have unsaved changes. Leave without saving?');
}

onBeforeRouteLeave(confirmLeaving);
onBeforeRouteUpdate(confirmLeaving);
onMounted(() => window.addEventListener('beforeunload', warnBeforeBrowserExit));
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeBrowserExit));
const popularTopics = [
  'Frontend Engineering',
  'Backend Engineering',
  'Cloud Infrastructure',
  'DevOps',
  'AI/ML',
  'Data Engineering',
  'Security',
  'Open Source',
  'Product Engineering',
  'Career Growth',
];
const form = reactive({
  speaker_name: '',
  speaker_email: '',
  title: '',
  topic: '',
  abstract: '',
  bio: '',
  slides_url: '',
  session_type: '',
  learning_outcomes: [] as string[],
  availability_confirmed: '' as '' | 'yes' | 'not_yet',
  technical_requirements: '',
  accessibility_requirements: '',
  social_handle: '',
  workshop_prerequisites: '',
  required_software_equipment: '',
  participants_need_laptops: '' as '' | 'yes' | 'no',
  preferred_workshop_capacity: null as number | null,
});
const topicOptions = computed(() => {
  const baseOptions = [
    { value: '', label: 'General' },
    ...popularTopics.map((topic) => ({ value: topic, label: topic })),
  ];
  const currentTopic = form.topic.trim();

  if (currentTopic && !popularTopics.includes(currentTopic)) {
    return [
      ...baseOptions,
      { value: currentTopic, label: currentTopic },
    ];
  }

  return baseOptions;
});

function isSelectedSpeakerLink() {
  return linkPurpose.value === 'selected_speaker_confirmation';
}

function isMaterialsFollowUpLink() {
  return linkPurpose.value === 'archive_materials_follow_up';
}

function isSlidesUpdateMode() {
  return slidesUpdateMode.value;
}

function requestsField(field: ArchiveMaterialField) {
  return requestedFields.value.includes(field);
}

function isProductDemo() {
  return archiveItemKind.value === 'product_demo';
}

function archiveItemLabel() {
  return isProductDemo() ? 'Product demo' : 'Talk';
}

function presenterLabel() {
  return isProductDemo() ? 'Presenter' : 'Speaker';
}

function resourceLabel() {
  return isProductDemo() ? 'Demo or product URL' : 'Slides URL';
}

function archiveHeading() {
  if (isConferenceIntake.value) return 'Your speaker workspace';
  if (isSlidesUpdateMode()) return 'Update Your Slides Link';
  if (isSelectedSpeakerLink()) {
    return 'Complete Your Speaker Details';
  }

  if (isMaterialsFollowUpLink()) return 'Complete Your Archive Details';

  return isProductDemo() ? 'Share Product Demo Details' : 'Share Talk Details';
}

function archiveDescription() {
  if (isConferenceIntake.value) return 'Share your publicity details and confirm what you need for your session. You can return to update them.';
  if (isSlidesUpdateMode()) return 'Your talk details are already saved. You can update only your slides link until the end of the event day.';
  if (isSelectedSpeakerLink()) {
    return 'Add a short bio and any resource link you have. You can leave the resource link blank if it is not ready yet.';
  }

  if (isMaterialsFollowUpLink()) {
    return 'Share the details requested below so we can complete the archive record for your presentation.';
  }

  return isProductDemo()
    ? 'Your demo title is set. Add the remaining details to the DevCongress archive.'
    : 'Your talk title is set. Add the remaining details to the DevCongress archive.';
}

function displayEventName() {
  const fullName = event.value?.name.trim() ?? '';

  return fullName || 'this event';
}

function displayEventDate() {
  if (!event.value?.event_date) return '';

  return new Intl.DateTimeFormat('en', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(event.value.event_date));
}

async function submitTalkDetails() {
  submitting.value = true;
  error.value = null;
  savedMessage.value = null;
  const payload = isConferenceIntake.value
    ? {
      slides_url: form.slides_url,
      availability_confirmed: form.availability_confirmed === '' ? null : form.availability_confirmed === 'yes',
      technical_requirements: form.technical_requirements,
      accessibility_requirements: form.accessibility_requirements,
      social_handle: form.social_handle,
      bio: form.bio,
      workshop_prerequisites: form.workshop_prerequisites,
      required_software_equipment: form.required_software_equipment,
      participants_need_laptops: form.participants_need_laptops === '' ? null : form.participants_need_laptops === 'yes',
      preferred_workshop_capacity: form.session_type === '60-minute workshop' ? form.preferred_workshop_capacity : null,
    }
    : isSlidesUpdateMode()
      ? { slides_url: form.slides_url }
      : isSelectedSpeakerLink()
    ? { topic: form.topic, bio: form.bio, slides_url: form.slides_url }
    : isMaterialsFollowUpLink()
      ? Object.fromEntries(requestedFields.value.map((field) => [field, form[field]]))
    : {
      topic: form.topic,
      abstract: form.abstract,
      bio: form.bio,
      slides_url: form.slides_url,
    };

  const submittedForm = JSON.stringify(form);

  try {
    const response = await fetch(isConferenceIntake.value
      ? `/api/conferences/${route.params.year}/speaker-intake/${route.params.token}`
      : `/api/events/${route.params.eventId}/speaker-intake/${route.params.token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      savedForm.value = submittedForm;
      if (isConferenceIntake.value) savedMessage.value = JSON.stringify(form) === submittedForm
        ? 'Draft saved. You can return through the same private link to make more changes.'
        : 'Draft saved. You have newer changes to save.';
      else if (isSlidesUpdateMode()) savedMessage.value = 'Slides link saved. You can update it again until the end of the event day.';
      else submitted.value = true;
    } else {
      const data = await response.json();

      error.value = data.error || `The ${archiveItemLabel().toLowerCase()} details could not be submitted.`;
    }
  } catch {
    error.value = `The ${archiveItemLabel().toLowerCase()} details could not be submitted. Check your connection and try again.`;
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  try {
    const response = await fetch(isConferenceIntake.value
      ? `/api/conferences/${route.params.year}/speaker-intake/${route.params.token}`
      : `/api/events/${route.params.eventId}/speaker-intake/${route.params.token}`);
    const data = await response.json().catch(() => ({}));

    if (response.ok) {
      event.value = data.event;
      linkPurpose.value = data.link?.purpose ?? 'archive_backfill';
      slidesUpdateMode.value = data.link?.mode === 'slides_update';
      archiveItemKind.value = data.link?.kind === 'product_demo' ? 'product_demo' : 'talk';
      requestedFields.value = Array.isArray(data.link?.requested_fields)
        ? data.link.requested_fields.filter((field: unknown): field is ArchiveMaterialField => (
          field === 'abstract' || field === 'bio' || field === 'slides_url'
        ))
        : [];
      applyPrefill(data.prefill ?? {});
      savedForm.value = JSON.stringify(form);
    } else {
      unavailableMessage.value = data.error || 'This archive form link is no longer available.';
    }
  } finally {
    loading.value = false;
  }
});

function applyPrefill(prefill: IntakePrefill) {
  form.speaker_name = prefill.speaker_name || form.speaker_name;
  form.speaker_email = prefill.speaker_email || form.speaker_email;
  form.title = prefill.title || form.title;
  form.topic = prefill.topic || form.topic;
  form.abstract = prefill.abstract || form.abstract;
  form.bio = prefill.bio || form.bio;
  form.slides_url = prefill.slides_url || form.slides_url;
  form.session_type = prefill.session_type || form.session_type;
  form.learning_outcomes = prefill.learning_outcomes ?? form.learning_outcomes;
  form.availability_confirmed = prefill.availability_confirmed === true ? 'yes' : prefill.availability_confirmed === false ? 'not_yet' : '';
  form.technical_requirements = prefill.technical_requirements || '';
  form.accessibility_requirements = prefill.accessibility_requirements || '';
  form.social_handle = prefill.social_handle || '';
  form.workshop_prerequisites = prefill.workshop_prerequisites || '';
  form.required_software_equipment = prefill.required_software_equipment || '';
  form.participants_need_laptops = prefill.participants_need_laptops === true ? 'yes' : prefill.participants_need_laptops === false ? 'no' : '';
  form.preferred_workshop_capacity = prefill.preferred_workshop_capacity ?? null;
}

function formatEventDay(): string {
  if (!event.value?.event_date) return 'the event day';

  return new Intl.DateTimeFormat('en-GH', {
    dateStyle: 'long',
    timeZone: event.value.timezone || 'Africa/Accra',
  }).format(new Date(event.value.end_date || event.value.event_date));
}
</script>

<template>
  <div class="min-h-full bg-dc-cream text-dc-ink">
    <div v-if="loading" class="mx-auto w-full px-4 py-6 sm:px-6 lg:px-8" :class="{ 'max-w-6xl': !isConferenceIntake }">
      <BoneyardPageSkeleton :name="isConferenceIntake ? 'speaker-talk-intake-conference' : 'speaker-talk-intake'" label="talk details form" layout="form" />
    </div>

    <div v-else-if="unavailableMessage" class="flex min-h-full items-center justify-center p-4">
      <div class="w-full max-w-md rounded-lg border-2 border-dc-ink bg-dc-paper p-8 text-center shadow-[3px_3px_0_#111111]">
        <h2 class="mb-3 text-2xl font-bold text-dc-ink">Link closed</h2>
        <p class="text-dc-gray">{{ unavailableMessage }}</p>
        <p v-if="isConferenceIntake" class="mt-4 text-sm leading-6 text-dc-gray">Reply to your acceptance email or contact the DevCongress team to request a replacement link.</p>
        <p class="mt-4 text-sm text-dc-gray">You can close this tab.</p>
      </div>
    </div>

    <div v-else-if="!event" class="flex min-h-full items-center justify-center p-4 text-center">
      <p class="font-mono text-dc-ink">EVENT NOT FOUND</p>
    </div>

    <div v-else-if="submitted && !isConferenceIntake" class="flex min-h-full items-center justify-center p-4">
      <div class="w-full max-w-md rounded-lg border-2 border-dc-ink bg-dc-paper p-8 text-center shadow-[3px_3px_0_#111111]">
        <div class="mb-6 font-mono text-6xl font-bold text-dc-pink">OK</div>
        <h2 class="mb-4 text-3xl font-bold text-dc-ink">Received</h2>
        <p class="mb-6 text-dc-gray">
          {{
            isSelectedSpeakerLink()
              ? isProductDemo()
                ? 'Your demo link has been sent to the organizers. This link is now closed.'
                : 'Your slides link has been sent to the organizers. This link is now closed.'
              : isMaterialsFollowUpLink()
                ? 'Your archive details have been updated. This link is now closed.'
              : isProductDemo()
                ? 'Your product demo details have been sent to the organizers. This link is now closed.'
                : 'Your talk details have been sent to the organizers. This link is now closed.'
          }}
        </p>
        <p class="text-sm text-dc-gray">You can close this tab.</p>
      </div>
    </div>

    <div v-else class="mx-auto w-full px-4 py-5 sm:px-6 sm:py-6 lg:px-8" :class="{ 'max-w-6xl': !isConferenceIntake }">
      <header class="mb-5 sm:mb-6">
        <img
          src="/brand/dev-con-logo.png"
          alt="DevCongress"
          class="mb-5 h-auto w-40 max-w-[56vw] sm:w-48"
        >
        <h1 class="max-w-3xl text-3xl font-bold leading-none tracking-tight text-dc-ink sm:text-4xl">
          {{ archiveHeading() }}
        </h1>
        <p class="mt-2 max-w-3xl text-sm font-medium leading-5 text-dc-gray sm:text-base">
          {{ displayEventName() }}<span v-if="displayEventDate()"> · {{ displayEventDate() }}</span>
        </p>
        <p class="mt-3 max-w-xl text-sm leading-5 text-dc-gray sm:text-base">
          {{ archiveDescription() }}
        </p>
      </header>

      <form class="speaker-intake-form space-y-6 border-t border-dc-border pt-6" @submit.prevent="submitTalkDetails">
        <div v-if="error" class="rounded-md border-2 border-red-700 bg-red-100 p-4 font-mono text-sm text-red-800">{{ error }}</div>

        <template v-if="isConferenceIntake">
          <div v-if="savedMessage" class="rounded-md border border-[#15803d] bg-[#effcf3] p-4 text-sm font-semibold text-[#15803d]" role="status">{{ savedMessage }}</div>
          <section class="rounded-lg border border-dc-border bg-dc-paper-warm p-4">
            <p class="editorial-label">Accepted proposal</p>
            <h2 class="text-xl font-bold text-dc-ink">{{ form.title }}</h2>
            <p class="mt-1 text-sm text-dc-gray">{{ form.session_type }} · {{ form.topic }}</p>
            <details class="mt-2 text-sm text-dc-gray">
              <summary class="cursor-pointer font-semibold text-dc-ink">View proposal</summary>
              <p class="mt-3 whitespace-pre-line leading-6">{{ form.abstract }}</p>
              <ol class="mt-3 list-decimal space-y-1 pl-5"><li v-for="outcome in form.learning_outcomes" :key="outcome">{{ outcome }}</li></ol>
            </details>
          </section>

          <section class="app-form-section space-y-5">
            <div>
              <p class="editorial-label text-dc-pink">Publicity details<span v-if="String(route.params.year) === '2026'"> · due November 12, 2026</span></p>
              <h2 class="app-form-section-title">Help us introduce you</h2>
              <p class="mt-2 text-sm text-dc-gray">Share a headshot and your social handles for speaker publicity.</p>
            </div>
            <div class="grid min-w-0 gap-6 lg:grid-cols-2">
              <SpeakerHeadshotEditor ref="headshotEditor" :year="Number(route.params.year)" :token="String(route.params.token)" @changed="badgeEditor?.refresh()" />
              <div class="min-w-0 space-y-5">
                <label class="block min-w-0">
                  <span class="editorial-label">Speaker bio</span>
                  <textarea v-model="form.bio" maxlength="4000" rows="4" class="editorial-input resize-y" placeholder="A short bio for speaker publicity and the website." />
                </label>
                <label class="block min-w-0">
                  <span class="editorial-label">Social handles</span>
                  <textarea v-model="form.social_handle" maxlength="200" rows="3" class="editorial-input resize-y" placeholder="e.g. LinkedIn: yourname, X: @yourname" />
                  <span class="mt-2 block text-sm text-dc-gray">Add your platforms and handles. Save them with Save Details below.</span>
                </label>
              </div>
            </div>
          </section>

          <section class="app-form-section speaker-logistics">
          <h2 class="app-form-section-title speaker-logistics__title">Session logistics</h2>
          <div class="speaker-logistics__fields">
          <div class="grid gap-4 sm:grid-cols-2">
            <AppDropdown v-model="form.availability_confirmed" label="Availability confirmation" :options="[{ value: '', label: 'Choose an answer' }, { value: 'yes', label: 'I confirm I am available' }, { value: 'not_yet', label: 'Not confirmed yet' }]" />
            <AppDropdown v-model="form.participants_need_laptops" label="Do participants need laptops?" :options="[{ value: '', label: 'Choose an answer' }, { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]" />
          </div>

          <label class="block">
            <span class="editorial-label">Technical and setup requirements</span>
            <textarea v-model="form.technical_requirements" rows="4" class="editorial-input resize-none" placeholder="Microphones, display adapters, internet access, room setup, or other needs." />
          </label>
          <label class="block">
            <span class="editorial-label">Accessibility support (optional)</span>
            <textarea v-model="form.accessibility_requirements" maxlength="2000" rows="4" class="editorial-input resize-none" placeholder="Tell the organizers about any support you need." />
          </label>
          <p class="speaker-logistics__note text-sm text-dc-gray">These details are shared privately with organizers and are not published automatically.</p>
          <label class="block">
            <span class="editorial-label">Required software or equipment</span>
            <textarea v-model="form.required_software_equipment" rows="3" class="editorial-input resize-none" placeholder="Software, accounts, devices, adapters, or equipment needed." />
          </label>
          </div>
          </section>
          <section v-if="form.session_type === '60-minute workshop'" class="app-form-section space-y-5">
            <h2 class="app-form-section-title">Workshop preparation</h2>
            <label class="block">
              <span class="editorial-label">Workshop prerequisites</span>
              <textarea v-model="form.workshop_prerequisites" rows="3" class="editorial-input resize-none" placeholder="What should participants know or prepare beforehand?" />
            </label>
            <label class="block max-w-xs">
              <span class="editorial-label">Preferred workshop capacity</span>
              <input v-model.number="form.preferred_workshop_capacity" type="number" min="1" max="1000" class="editorial-input" />
            </label>
          </section>
          <div class="flex justify-end">
            <button type="submit" :disabled="submitting" class="speaker-intake-submit motion-press w-full rounded-lg bg-dc-pink px-5 py-3 font-mono text-sm font-semibold uppercase tracking-wide text-white disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-56">{{ submitting ? 'SAVING…' : 'SAVE DETAILS' }}</button>
          </div>
          <section v-if="String(route.params.year) === '2026'" class="rounded-lg border border-dc-border bg-dc-paper p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div><h2 class="font-bold">Speaker badge <span class="font-normal text-dc-gray">(optional)</span></h2><p class="text-sm text-dc-gray">Customize and download your badge when you are ready.</p></div>
              <button type="button" class="workspace-secondary" :aria-expanded="badgeExpanded" aria-controls="badge-editor" @click="badgeExpanded = !badgeExpanded">{{ badgeExpanded ? 'Close badge editor' : 'Customize badge' }}</button>
            </div>
            <div id="badge-editor" v-show="badgeExpanded" class="mt-4">
              <SpeakerBadgeEditor ref="badgeEditor" :year="Number(route.params.year)" :token="String(route.params.token)" @photo-changed="headshotEditor?.refresh()" />
            </div>
          </section>
          <details class="rounded-lg border border-dc-border bg-dc-paper p-4">
            <summary class="cursor-pointer font-bold">Session materials <span class="font-normal text-dc-gray">(optional, not needed now)</span></summary>
            <div class="mt-4 space-y-4">
              <label class="block">
                <span class="editorial-label">Slides or supporting-resource link</span>
                <input v-model="form.slides_url" type="url" inputmode="url" placeholder="https://…" class="editorial-input font-mono" />
              </label>
              <SpeakerMaterialsUpload ref="materialsUpload" :year="String(route.params.year)" :token="String(route.params.token)" />
            </div>
          </details>
        </template>

        <template v-else>

        <div v-if="!isSlidesUpdateMode() && (isSelectedSpeakerLink() || isMaterialsFollowUpLink())" class="border-l-4 border-dc-yellow pl-4">
          <p class="editorial-label">{{ isMaterialsFollowUpLink() ? 'Archive follow-up' : `Selected ${archiveItemLabel()}` }}</p>
          <h2 class="text-xl font-bold tracking-tight text-dc-ink">{{ form.title }}</h2>
          <p class="mt-2 font-mono text-xs font-semibold uppercase tracking-wide text-dc-gray">
            {{ form.speaker_name }} <span class="mx-2 text-dc-pink">/</span> {{ form.topic || 'General' }}
          </p>
          <p v-if="form.abstract" class="mt-4 text-sm leading-6 text-dc-gray">{{ form.abstract }}</p>
        </div>

        <template v-if="isSlidesUpdateMode()">
          <div class="border-l-4 border-dc-yellow pl-4">
            <p class="editorial-label">Saved {{ archiveItemLabel() }}</p>
            <h2 class="text-xl font-bold tracking-tight text-dc-ink">{{ form.title }}</h2>
            <p class="mt-2 text-sm leading-6 text-dc-gray">Only the slides link can be changed through the end of {{ formatEventDay() }}.</p>
          </div>
          <div v-if="savedMessage" class="rounded-md border border-[#15803d] bg-[#effcf3] p-4 text-sm font-semibold text-[#15803d]" role="status">{{ savedMessage }}</div>
          <div class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <label class="block min-w-0">
              <span class="editorial-label">{{ resourceLabel() }}</span>
              <input v-model="form.slides_url" required type="url" placeholder="https://..." class="editorial-input font-mono" />
            </label>
            <button type="submit" :disabled="submitting" class="speaker-intake-submit motion-press w-full rounded-lg border border-dc-ink bg-dc-pink px-5 py-3 font-mono text-sm font-semibold uppercase tracking-wide text-white shadow-[2px_2px_0_#111111] disabled:cursor-not-allowed disabled:opacity-50 lg:min-w-56">
              {{ submitting ? 'SAVING...' : 'SAVE SLIDES LINK' }}
            </button>
          </div>
        </template>

        <template v-else-if="!isMaterialsFollowUpLink()">
          <div class="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(12rem,1fr)]">
            <label v-if="!isSelectedSpeakerLink()" class="block">
              <span class="mb-2 flex items-center justify-between gap-3">
                <span class="editorial-label !mb-0">{{ archiveItemLabel() }} title</span>
                <span class="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-dc-gray">Locked</span>
              </span>
              <input
                v-model="form.title"
                readonly
                aria-readonly="true"
                class="speaker-intake-readonly editorial-input"
              />
            </label>
            <AppDropdown
              v-model="form.topic"
              label="Topic"
              :options="topicOptions"
              menu-class="speaker-intake-topic-menu"
            />
          </div>

          <div class="grid min-w-0 gap-4 lg:grid-cols-2">
            <label class="block min-w-0">
              <span class="mb-2 flex items-end justify-between gap-3">
                <span class="editorial-label !mb-0">{{ isProductDemo() ? 'Demo summary' : 'Abstract' }}</span>
                <span id="speaker-archive-abstract-count" class="font-mono text-[11px] font-semibold tabular-nums text-dc-gray">
                  {{ form.abstract.length }} / {{ SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS }}
                  <span class="sr-only">characters</span>
                </span>
              </span>
              <textarea
                v-model="form.abstract"
                rows="4"
                :maxlength="SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS"
                aria-describedby="speaker-archive-abstract-count"
                class="editorial-input h-28 resize-none overflow-y-auto"
              />
            </label>

            <label class="block min-w-0">
              <span class="mb-2 flex items-end justify-between gap-3">
                <span class="editorial-label !mb-0">{{ presenterLabel() }} bio<span v-if="isSelectedSpeakerLink()"> *</span></span>
                <span id="speaker-archive-bio-count" class="font-mono text-[11px] font-semibold tabular-nums text-dc-gray">
                  {{ form.bio.length }} / {{ SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS }}
                  <span class="sr-only">characters</span>
                </span>
              </span>
              <textarea
                v-model="form.bio"
                :required="isSelectedSpeakerLink()"
                rows="4"
                :maxlength="SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS"
                aria-describedby="speaker-archive-bio-count"
                class="editorial-input h-28 resize-none overflow-y-auto"
              />
            </label>
          </div>
        </template>

        <template v-if="isMaterialsFollowUpLink()">
          <div v-if="requestsField('abstract')" class="block min-w-0">
            <span class="mb-2 flex items-end justify-between gap-3">
              <span class="editorial-label !mb-0">{{ isProductDemo() ? 'Demo summary' : 'Abstract' }} *</span>
              <span id="speaker-archive-abstract-count" class="font-mono text-[11px] font-semibold tabular-nums text-dc-gray">{{ form.abstract.length }} / {{ SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS }}<span class="sr-only">characters</span></span>
            </span>
            <textarea v-model="form.abstract" required rows="4" :maxlength="SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS" aria-describedby="speaker-archive-abstract-count" class="editorial-input h-28 resize-none overflow-y-auto" />
          </div>
          <div v-if="requestsField('bio')" class="block min-w-0">
            <span class="mb-2 flex items-end justify-between gap-3">
              <span class="editorial-label !mb-0">{{ presenterLabel() }} bio *</span>
              <span id="speaker-archive-bio-count" class="font-mono text-[11px] font-semibold tabular-nums text-dc-gray">{{ form.bio.length }} / {{ SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS }}<span class="sr-only">characters</span></span>
            </span>
            <textarea v-model="form.bio" required rows="4" :maxlength="SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS" aria-describedby="speaker-archive-bio-count" class="editorial-input h-28 resize-none overflow-y-auto" />
          </div>
        </template>

        <div v-if="!isSlidesUpdateMode() && (!isMaterialsFollowUpLink() || requestsField('slides_url'))" class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <label class="block min-w-0">
            <span class="editorial-label">{{ resourceLabel() }}<span v-if="isMaterialsFollowUpLink()"> *</span></span>
            <input v-model="form.slides_url" :required="isMaterialsFollowUpLink()" type="url" placeholder="https://..." class="editorial-input font-mono" />
          </label>

          <button type="submit" :disabled="submitting" class="speaker-intake-submit motion-press w-full rounded-lg border border-dc-ink bg-dc-pink px-5 py-3 font-mono text-sm font-semibold uppercase tracking-wide text-white shadow-[2px_2px_0_#111111] disabled:cursor-not-allowed disabled:opacity-50 lg:min-w-56">
            {{
              submitting
                ? 'SUBMITTING...'
                : isMaterialsFollowUpLink()
                  ? 'SEND ARCHIVE DETAILS'
                  : isSelectedSpeakerLink()
                  ? 'SEND DETAILS'
                  : isProductDemo()
                    ? 'SEND PRODUCT DEMO DETAILS'
                    : 'SEND TALK DETAILS'
            }}
          </button>
        </div>
        <div v-else-if="!isSlidesUpdateMode()" class="flex justify-end">
          <button type="submit" :disabled="submitting" class="speaker-intake-submit motion-press w-full rounded-lg border border-dc-ink bg-dc-pink px-5 py-3 font-mono text-sm font-semibold uppercase tracking-wide text-white shadow-[2px_2px_0_#111111] disabled:cursor-not-allowed disabled:opacity-50 lg:min-w-56 lg:w-auto">
            {{ submitting ? 'SUBMITTING...' : 'SEND ARCHIVE DETAILS' }}
          </button>
        </div>
        </template>
      </form>
    </div>
  </div>
</template>

<style scoped>
.workspace-secondary {
  min-height: 44px;
  padding: 0.5rem 1rem;
  border: 1px solid #bcb8ae;
  border-radius: 6px;
  background: white;
  font-weight: 600;
  white-space: nowrap;
}

.workspace-secondary:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.speaker-logistics__fields {
  display: grid;
  min-width: 0;
  gap: 1.25rem;
  margin-top: 1.25rem;
}

.speaker-logistics__fields > * {
  min-width: 0;
}

.speaker-logistics__fields > .grid,
.speaker-logistics__note {
  grid-column: 1 / -1;
}

@media (min-width: 64rem) {
  .speaker-logistics__fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 1.5rem;
  }
}

.speaker-intake-form :deep(.editorial-label) {
  color: #555555;
  font-size: 0.68rem;
  letter-spacing: 0.12em;
}

.speaker-intake-form :deep(.speaker-intake-topic-menu .app-dropdown-scroll) {
  max-height: min(16rem, calc(100svh - 12rem));
}

.speaker-intake-form :deep(.speaker-intake-topic-menu [role='option'][aria-selected='true']) {
  background: rgba(232, 17, 127, 0.08);
  color: #111111;
}

.speaker-intake-form :deep(.speaker-intake-topic-menu [role='option'][aria-selected='true'] svg) {
  color: #e8117f;
}

.speaker-intake-form :deep(.speaker-intake-readonly) {
  cursor: default;
  background: #f8f5ed;
  color: #333333;
}

.speaker-intake-form :deep(.speaker-intake-readonly:focus) {
  border-color: #c9c5bc;
  box-shadow: 0 1px 0 rgba(17, 17, 17, 0.06);
}

.speaker-intake-submit {
  min-height: 3rem;
}
</style>
