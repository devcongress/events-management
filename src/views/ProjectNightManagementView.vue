<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import AppDatePicker from '@/src/components/ui/AppDatePicker.vue';
import BoneyardPageSkeleton from '@/src/components/ui/BoneyardPageSkeleton.vue';
import UploadProgressBar from '@/src/components/UploadProgressBar.vue';
import { EVENT_ANNOUNCEMENT_FALLBACK_COVER } from '@/lib/event-cover';
import { isProjectNightEvent } from '@/lib/project-night-contact';
import { dateTimeInputInTimeZoneToIso, isoToDateTimeInputInTimeZone } from '@/src/lib/event-submission-amendment';

type ManagedEvent = {
  id: string;
  slug: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  location_type: 'in_person' | 'online' | 'hybrid';
  venue_name: string | null;
  venue_address: string | null;
  online_url: string | null;
  registration_url: string | null;
  cover_url: string;
  publication_status: string;
};

type ProjectNightManagement = {
  recurrence: {
    enabled: boolean;
    next_date: string;
    cover_url: string;
  };
  source_event: ManagedEvent;
  active_event: ManagedEvent;
  upcoming_occurrences: Array<{
    id: string;
    slug: string;
    occurrence_date: string;
    starts_at: string;
    ends_at: string;
    publication_status: string;
  }>;
};

const SERIES_TIMEZONE = 'Africa/Accra';
const loading = ref(true);
const saving = ref(false);
const coverUploadProgress = ref<number | null>(null);
const error = ref('');
const savedMessage = ref('');
const unavailable = ref('');
const management = ref<ProjectNightManagement | null>(null);
const loadedSchedule = ref({ starts_at: '', ends_at: '' });
const coverFile = ref<File | null>(null);
const coverPreviewUrl = ref('');
let coverObjectUrl: string | null = null;

const form = reactive({
  title: '',
  description: '',
  starts_at: '',
  ends_at: '',
  location_type: 'online' as ManagedEvent['location_type'],
  venue_name: '',
  venue_address: '',
  online_url: '',
  registration_url: '',
});

const capability = String(new URLSearchParams(window.location.hash.slice(1)).get('capability') ?? '').trim();

const locationOptions = [
  { value: 'in_person', label: 'In person' },
  { value: 'online', label: 'Online' },
  { value: 'hybrid', label: 'Hybrid' },
];

const currentCover = computed(() => {
  return coverPreviewUrl.value
    || management.value?.active_event.cover_url
    || management.value?.recurrence.cover_url
    || EVENT_ANNOUNCEMENT_FALLBACK_COVER;
});

const nextOccurrenceSummary = computed(() => {
  const active = management.value?.active_event;

  if (!active) return '';
  const dateLabel = new Intl.DateTimeFormat('en-GH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: SERIES_TIMEZONE,
  }).format(new Date(active.starts_at));
  const statusLabel = active.publication_status === 'draft' ? 'Draft' : 'Published';

  return `${dateLabel} · ${statusLabel}`;
});

function managementHeaders(headers: Record<string, string> = {}) {
  return { ...headers, Authorization: `Bearer ${capability}` };
}

function payload() {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    starts_at: dateTimeInputInTimeZoneToIso(form.starts_at, SERIES_TIMEZONE, loadedSchedule.value.starts_at),
    ends_at: dateTimeInputInTimeZoneToIso(form.ends_at, SERIES_TIMEZONE, loadedSchedule.value.ends_at),
    location_type: form.location_type,
    venue_name: form.location_type === 'online' ? '' : form.venue_name.trim(),
    venue_address: form.location_type === 'online' ? '' : form.venue_address.trim(),
    online_url: form.location_type === 'in_person' ? '' : form.online_url.trim(),
    registration_url: form.registration_url.trim(),
  };
}

function revokeCoverPreview() {
  if (coverObjectUrl) URL.revokeObjectURL(coverObjectUrl);
  coverObjectUrl = null;
}

function chooseCover(event: Event) {
  if (saving.value) return;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;

  if (!file) return;
  if (!['image/avif', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    error.value = 'Use an AVIF, JPEG, PNG, or WebP cover that is 5MB or smaller.';
    input.value = '';

    return;
  }

  revokeCoverPreview();
  coverFile.value = file;
  coverObjectUrl = URL.createObjectURL(file);
  coverPreviewUrl.value = coverObjectUrl;
  savedMessage.value = '';
  error.value = '';
}

function hydrateFromManagement(data: ProjectNightManagement) {
  management.value = data;
  const active = data.active_event;

  loadedSchedule.value = { starts_at: active.starts_at, ends_at: active.ends_at };
  Object.assign(form, {
    title: active.title,
    description: active.description,
    starts_at: isoToDateTimeInputInTimeZone(active.starts_at, SERIES_TIMEZONE),
    ends_at: isoToDateTimeInputInTimeZone(active.ends_at, SERIES_TIMEZONE),
    location_type: active.location_type,
    venue_name: active.location_type === 'online' ? '' : (active.venue_name || ''),
    venue_address: active.location_type === 'online' ? '' : (active.venue_address || ''),
    online_url: active.online_url || '',
    registration_url: active.registration_url || '',
  });
}

function payloadFormData() {
  const data = new FormData();

  Object.entries(payload()).forEach(([key, value]) => data.set(key, String(value ?? '')));
  if (coverFile.value) data.set('cover', coverFile.value);

  return data;
}

function saveWithCoverProgress() {
  return new Promise<{ management: ProjectNightManagement }>((resolve, reject) => {
    const request = new XMLHttpRequest();

    request.open('PUT', '/api/public/project-night/management/with-cover');
    request.setRequestHeader('Authorization', `Bearer ${capability}`);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) coverUploadProgress.value = Math.round((event.loaded / event.total) * 100);
    };
    request.upload.onload = () => { coverUploadProgress.value = 100; };
    request.onerror = () => reject(new Error('Network error while uploading cover.'));
    request.onload = () => {
      const parsed = request.responseText ? JSON.parse(request.responseText) : {};

      if (request.status >= 200 && request.status < 300) resolve(parsed as { management: ProjectNightManagement });
      else reject(new Error(parsed.error || 'Changes could not be saved.'));
    };
    request.send(payloadFormData());
  });
}

async function load() {
  loading.value = true;
  try {
    if (!capability) {
      unavailable.value = 'This Project Night link is no longer available.';

      return;
    }

    const response = await fetch('/api/public/project-night/management', { headers: managementHeaders() });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      unavailable.value = data.error || 'This Project Night link is no longer available.';

      return;
    }

    hydrateFromManagement(data.management);
  } catch {
    unavailable.value = 'This Project Night link could not be opened. Please try again later.';
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (saving.value) return;
  error.value = '';
  savedMessage.value = '';

  if (!isProjectNightEvent(form.title)) {
    error.value = 'Keep "Project Night" in the event title.';

    return;
  }

  let bodyPayload: ReturnType<typeof payload>;

  try {
    bodyPayload = payload();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Check the event time.';

    return;
  }

  saving.value = true;
  try {
    const withCover = Boolean(coverFile.value);

    coverUploadProgress.value = withCover ? 0 : null;
    const result = withCover
      ? await saveWithCoverProgress()
      : await fetch('/api/public/project-night/management', {
          method: 'PUT',
          headers: managementHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(bodyPayload),
        }).then(async (response) => {
          const parsed = await response.json().catch(() => ({}));

          if (!response.ok) throw new Error(parsed.error || 'Changes could not be saved.');

          return parsed as { management: ProjectNightManagement };
        });

    hydrateFromManagement(result.management);
    coverFile.value = null;
    revokeCoverPreview();
    coverPreviewUrl.value = '';
    savedMessage.value = 'Saved. Changes apply immediately to the Project Night series and upcoming occurrences.';
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Changes could not be saved.';
  } finally {
    saving.value = false;
    coverUploadProgress.value = null;
  }
}

onMounted(() => { void load(); });
onBeforeUnmount(revokeCoverPreview);
</script>

<template>
  <main class="min-h-full bg-dc-cream px-4 py-8 text-dc-ink sm:px-6 sm:py-12">
    <BoneyardPageSkeleton v-if="loading" name="event-amendment" label="project night management" layout="form" :show-header="false" />
    <section v-else-if="unavailable" class="mx-auto max-w-lg rounded-lg border-2 border-dc-ink bg-dc-paper p-8 shadow-[3px_3px_0_#111111]">
      <p class="font-mono text-xs font-bold tracking-[0.16em] text-dc-pink">PROJECT NIGHT LINK CLOSED</p>
      <h1 class="mt-3 text-3xl font-bold">This link is unavailable.</h1>
      <p class="mt-3 text-dc-gray">{{ unavailable }}</p>
    </section>
    <section v-else class="mx-auto max-w-4xl">
      <p class="font-mono text-xs font-bold tracking-[0.16em] text-dc-pink">WEEKLY PROJECT NIGHT</p>
      <h1 class="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">Update recurring event</h1>
      <p class="mt-3 max-w-2xl text-dc-gray">
        Changes save immediately to the Project Night template and upcoming Thursday occurrences.
        <span v-if="nextOccurrenceSummary">Next session: {{ nextOccurrenceSummary }}.</span>
      </p>

      <form class="mt-8 overflow-hidden rounded-lg border-2 border-dc-ink bg-dc-paper shadow-[3px_3px_0_#111111]" @submit.prevent="save">
        <div class="border-b border-dc-line bg-dc-paper-warm px-5 py-5 sm:px-8">
          <p class="font-mono text-xs font-bold tracking-[0.16em] text-dc-pink">SERIES DETAILS &amp; COVER</p>
          <p class="mt-1 text-sm text-dc-gray">Keep the listing, cover image, and links current for weekly attendees.</p>
        </div>
        <div class="space-y-7 p-5 sm:p-8">
          <label class="grid gap-2 text-sm font-semibold">
            <span>Event title</span>
            <input v-model="form.title" class="app-form-control min-h-[50px] rounded border border-dc-line bg-white px-4 text-base outline-none focus:border-dc-pink focus:ring-2 focus:ring-dc-pink/15" maxlength="200" required>
            <span class="text-xs font-normal text-dc-gray">Keep "Project Night" in the title so weekly recurrence continues tracking the series.</span>
          </label>
          <label class="grid gap-2 text-sm font-semibold">
            <span>Description</span>
            <textarea v-model="form.description" rows="6" class="app-form-control project-night-description rounded border border-dc-line bg-white px-4 py-3 text-base outline-none focus:border-dc-pink focus:ring-2 focus:ring-dc-pink/15" maxlength="5000" required />
          </label>
          <section class="grid gap-5 sm:grid-cols-2">
            <AppDatePicker v-model="form.starts_at" label="Starts (Accra time, Thursday)" mode="datetime" density="field" required />
            <AppDatePicker v-model="form.ends_at" label="Ends (Accra time)" mode="datetime" density="field" required />
          </section>
          <p class="-mt-3 text-sm text-dc-gray">Start must be on a Thursday in Africa/Accra. Time of day and duration apply to future weekly drafts.</p>
          <AppDropdown v-model="form.location_type" :options="locationOptions" label="Event location" />
          <section v-if="form.location_type !== 'online'" class="grid gap-5 sm:grid-cols-2">
            <label class="grid gap-2 text-sm font-semibold">
              <span>Venue name</span>
              <input v-model="form.venue_name" class="app-form-control min-h-[50px] rounded border border-dc-line bg-white px-4 text-base outline-none focus:border-dc-pink focus:ring-2 focus:ring-dc-pink/15" maxlength="200" required>
            </label>
            <label class="grid gap-2 text-sm font-semibold">
              <span>Venue address <span class="font-normal text-dc-gray">Optional</span></span>
              <input v-model="form.venue_address" class="app-form-control min-h-[50px] rounded border border-dc-line bg-white px-4 text-base outline-none focus:border-dc-pink focus:ring-2 focus:ring-dc-pink/15" maxlength="300">
            </label>
          </section>
          <label v-if="form.location_type !== 'in_person'" class="grid gap-2 text-sm font-semibold">
            <span>Online event link</span>
            <input v-model="form.online_url" class="app-form-control min-h-[50px] rounded border border-dc-line bg-white px-4 text-base outline-none focus:border-dc-pink focus:ring-2 focus:ring-dc-pink/15" type="url" required>
          </label>
          <label class="grid gap-2 text-sm font-semibold">
            <span>Registration link <span class="font-normal text-dc-gray">Optional</span></span>
            <input v-model="form.registration_url" class="app-form-control min-h-[50px] rounded border border-dc-line bg-white px-4 text-base outline-none focus:border-dc-pink focus:ring-2 focus:ring-dc-pink/15" type="url">
          </label>
          <section>
            <div class="flex items-baseline justify-between gap-3">
              <label class="text-sm font-semibold" for="project-night-cover">Cover image <span class="font-normal text-dc-gray">Optional</span></label>
              <span class="font-mono text-[11px] font-bold uppercase tracking-wide text-dc-gray">AVIF · JPG · PNG · WEBP · 5MB</span>
            </div>
            <div class="mt-2 overflow-hidden rounded border border-dc-line bg-dc-paper-warm">
              <img :src="currentCover" alt="Current Project Night cover" class="h-44 w-full object-cover sm:h-56">
              <UploadProgressBar v-if="saving && coverFile" :percent="coverUploadProgress" :label="coverUploadProgress === null ? 'Preparing cover' : 'Uploading cover'" />
              <label for="project-night-cover" class="motion-press flex cursor-pointer items-center justify-between gap-3 border-t border-dc-line bg-white px-4 py-3 text-sm font-semibold" :class="{ 'cursor-not-allowed opacity-60': saving }">
                <span>{{ coverFile ? coverFile.name : 'Choose a replacement cover' }}</span>
                <span class="font-mono text-xs font-bold tracking-[0.08em] text-dc-pink">BROWSE →</span>
              </label>
              <input id="project-night-cover" class="sr-only" type="file" accept="image/avif,image/jpeg,image/png,image/webp" :disabled="saving" @change="chooseCover">
            </div>
          </section>
        </div>
        <div class="border-t border-dc-line bg-dc-paper-warm px-5 py-5 sm:px-8">
          <div class="flex flex-wrap items-center gap-3">
            <button class="motion-press min-h-11 rounded border-2 border-dc-ink bg-dc-yellow px-5 py-3 font-mono text-xs font-bold tracking-[0.08em] disabled:cursor-not-allowed disabled:opacity-60" :disabled="saving" type="submit">
              {{ saving ? 'SAVING…' : 'SAVE CHANGES →' }}
            </button>
          </div>
          <p v-if="error" role="alert" class="mt-3 text-sm text-red-700">{{ error }}</p>
          <p v-else-if="savedMessage" role="status" class="mt-3 text-sm text-green-700">{{ savedMessage }}</p>
        </div>
      </form>
    </section>
  </main>
</template>

<style scoped>
textarea.project-night-description.app-form-control {
  min-height: 11rem;
  max-height: min(20rem, 45dvh);
  field-sizing: content;
}
</style>
