<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import SpeakerBadgePreview from '@/src/components/SpeakerBadgePreview.vue';
import {
  annualConferenceParticipantCategoryLabels,
  type AnnualConferenceParticipantCategory,
} from '@/lib/annual-conference-participant-categories';
import { fetchJson } from '@/src/lib/api';
import {
  compressMeetupImageForUpload,
  HEADSHOT_DIRECT_UPLOAD_MAX_BYTES,
  HEADSHOT_MAX_EDGE,
  HEADSHOT_TARGET_MAX_BYTES,
  SOURCE_IMAGE_MAX_BYTES,
  validateMeetupImageFile,
} from '@/src/lib/meetup-media-client';
import { notify } from '@/src/lib/notify';
import { uploadMultipart } from '@/src/lib/upload-multipart';

export type DirectConferenceSpeakerRecord = {
  id: string;
  selected_session_id: string | null;
  speaker_name: string;
  speaker_email: string;
  participant_category?: AnnualConferenceParticipantCategory;
  profile_url?: string | null;
  logistics?: {
    headshot_url: string | null;
    headshot_photo_available: boolean;
    headshot_revision?: number;
  } | null;
  website_lineup?: {
    featured: boolean;
    role: string | null;
    organization?: string | null;
    bio?: string | null;
  } | null;
};

const props = defineProps<{
  open: boolean;
  year: string | number;
  speaker: DirectConferenceSpeakerRecord | null;
  canManage: boolean;
  canManageWebsiteLineup: boolean;
}>();

const emit = defineEmits<{
  close: [];
  saved: [speakerId: string];
  deleted: [speakerId: string];
}>();

const categoryOptions = [
  { value: 'speaker', label: 'Speaker' },
  { value: 'moderator', label: 'Moderator' },
  { value: 'panelist', label: 'Panelist' },
];

const panelRef = ref<HTMLElement | null>(null);
const closeButtonRef = ref<HTMLButtonElement | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);

const saving = ref(false);
const deleting = ref(false);
const confirmDeleteOpen = ref(false);
const formError = ref('');
const deleteReferencingSessions = ref<string[]>([]);
const pendingFile = ref<File | null>(null);
const pendingFilePreviewUrl = ref<string | null>(null);
const removeExistingHeadshot = ref(false);
const localRevisionOverride = ref<number | null>(null);
const createdSpeaker = ref<DirectConferenceSpeakerRecord | null>(null);

const form = reactive({
  name: '',
  category: 'panelist' as AnnualConferenceParticipantCategory,
  role: '',
  organization: '',
  bio: '',
  profileUrl: '',
  email: '',
  websiteFeatured: false,
});

const activeSpeaker = computed(() => createdSpeaker.value ?? props.speaker);
const isEditMode = computed(() => Boolean(activeSpeaker.value));
const hasBadgeColumn = computed(() => Boolean(isEditMode.value && activeSpeaker.value?.selected_session_id && String(props.year) === '2026'));
const categoryLabel = computed(() => annualConferenceParticipantCategoryLabels[form.category]);

const existingPhotoUrl = computed(() => {
  const target = activeSpeaker.value;

  if (!target?.selected_session_id || removeExistingHeadshot.value) return null;
  if (target.logistics?.headshot_photo_available) {
    const rev = localRevisionOverride.value ?? target.logistics.headshot_revision ?? 0;

    return `/api/annual-conference/${encodeURIComponent(String(props.year))}/speaker-headshots/${encodeURIComponent(target.selected_session_id)}/photo?inline=1&r=${rev}`;
  }

  return target.logistics?.headshot_url?.trim() || null;
});

const previewPhotoUrl = computed(() => pendingFilePreviewUrl.value ?? existingPhotoUrl.value);
const hasStoredOrPendingPhoto = computed(() => Boolean(pendingFile.value || existingPhotoUrl.value));

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();

  return `${parts[0]![0] ?? ''}${parts.at(-1)![0] ?? ''}`.toUpperCase();
}

function revokePendingPreview() {
  if (pendingFilePreviewUrl.value) {
    URL.revokeObjectURL(pendingFilePreviewUrl.value);
    pendingFilePreviewUrl.value = null;
  }
}

function resetForm(target: DirectConferenceSpeakerRecord | null) {
  revokePendingPreview();
  pendingFile.value = null;
  removeExistingHeadshot.value = false;
  localRevisionOverride.value = null;
  createdSpeaker.value = null;
  confirmDeleteOpen.value = false;
  formError.value = '';
  deleteReferencingSessions.value = [];
  if (fileInputRef.value) fileInputRef.value.value = '';

  if (target) {
    form.name = target.speaker_name;
    form.category = target.participant_category ?? 'speaker';
    form.role = target.website_lineup?.role ?? '';
    form.organization = target.website_lineup?.organization ?? '';
    form.bio = target.website_lineup?.bio ?? '';
    form.profileUrl = target.profile_url ?? '';
    form.email = target.speaker_email ?? '';
    form.websiteFeatured = Boolean(target.website_lineup?.featured);
  } else {
    form.name = '';
    form.category = 'panelist';
    form.role = '';
    form.organization = '';
    form.bio = '';
    form.profileUrl = '';
    form.email = '';
    form.websiteFeatured = false;
  }
}

watch(
  () => [props.open, props.speaker?.id] as const,
  ([open]) => {
    if (open) resetForm(props.speaker);
  },
  { immediate: true },
);

function onCategoryChange(value: string | number) {
  if (value === 'speaker' || value === 'moderator' || value === 'panelist') {
    form.category = value;
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];

  if (!file) return;
  const validationError = file.size === 0
    ? 'Choose a JPEG, PNG, WebP, or AVIF photo.'
    : validateMeetupImageFile(file);

  if (validationError) {
    formError.value = file.size > SOURCE_IMAGE_MAX_BYTES
      ? 'Choose a JPEG, PNG, WebP, or AVIF photo up to 15 MB.'
      : validationError;
    input.value = '';

    return;
  }
  revokePendingPreview();
  pendingFile.value = file;
  pendingFilePreviewUrl.value = URL.createObjectURL(file);
  removeExistingHeadshot.value = false;
  formError.value = '';
}

function clearPhotoSelection() {
  revokePendingPreview();
  pendingFile.value = null;
  if (fileInputRef.value) fileInputRef.value.value = '';
  if (activeSpeaker.value?.logistics?.headshot_photo_available || activeSpeaker.value?.logistics?.headshot_url) {
    removeExistingHeadshot.value = true;
  }
}

async function syncHeadshot(sessionId: string, initialRevision: number): Promise<number> {
  const basePath = `/api/annual-conference/${encodeURIComponent(String(props.year))}/speaker-headshots/${encodeURIComponent(sessionId)}`;

  if (pendingFile.value) {
    let uploadFile = pendingFile.value;

    if (uploadFile.size > HEADSHOT_DIRECT_UPLOAD_MAX_BYTES) {
      const compressed = await compressMeetupImageForUpload(uploadFile, {
        maxEdge: HEADSHOT_MAX_EDGE,
        targetMaxBytes: HEADSHOT_TARGET_MAX_BYTES,
      });

      if (compressed.size < uploadFile.size || uploadFile.size > 5 * 1024 * 1024) {
        uploadFile = compressed;
      }
    }
    const body = new FormData();

    body.set('file', uploadFile);
    const uploaded = await uploadMultipart<{ headshot: { revision: number } }>(`${basePath}/photo`, body, {
      headers: { 'X-Headshot-Revision': String(initialRevision) },
    });

    return uploaded.headshot.revision;
  }
  if (removeExistingHeadshot.value) {
    const cleared = await fetchJson<{ headshot: { revision: number } }>(basePath, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'X-Headshot-Revision': String(initialRevision) },
    });

    return cleared.headshot.revision;
  }

  return initialRevision;
}

async function saveSpeaker() {
  if (!props.canManage || saving.value || deleting.value) return;
  const trimmedName = form.name.trim();

  if (!trimmedName) {
    formError.value = 'Enter a name.';

    return;
  }
  saving.value = true;
  formError.value = '';
  deleteReferencingSessions.value = [];

  try {
    const existing = activeSpeaker.value;
    const payload: Record<string, unknown> = {
      name: trimmedName,
      category: form.category,
      role: form.role.trim() || null,
      organization: form.organization.trim() || null,
      bio: form.bio.trim() || null,
      profile_url: form.profileUrl.trim() || null,
      email: form.email.trim() || null,
      ...(props.canManageWebsiteLineup ? { website_featured: form.websiteFeatured } : {}),
    };

    const endpoint = existing?.selected_session_id
      ? `/api/annual-conference/${encodeURIComponent(String(props.year))}/speakers/direct/${encodeURIComponent(existing.selected_session_id)}`
      : `/api/annual-conference/${encodeURIComponent(String(props.year))}/speakers/direct`;
    const response = await fetchJson<{ speaker: DirectConferenceSpeakerRecord }>(endpoint, {
      method: existing ? 'PATCH' : 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const saved = response.speaker;
    const sessionId = saved.selected_session_id ?? saved.id;
    const baseRevision = localRevisionOverride.value ?? saved.logistics?.headshot_revision ?? 0;

    if (pendingFile.value || removeExistingHeadshot.value) {
      try {
        const nextRevision = await syncHeadshot(sessionId, baseRevision);

        localRevisionOverride.value = nextRevision;
        revokePendingPreview();
        pendingFile.value = null;
        removeExistingHeadshot.value = false;
        if (fileInputRef.value) fileInputRef.value.value = '';
      } catch (photoReason) {
        createdSpeaker.value = saved;
        emit('saved', saved.id);
        formError.value = photoReason instanceof Error
          ? `${saved.speaker_name} was saved, but the headshot could not be updated: ${photoReason.message}`
          : `${saved.speaker_name} was saved, but the headshot could not be updated. Try uploading the photo again.`;

        return;
      }
    }

    notify.success(existing ? 'Speaker details updated.' : `${saved.speaker_name} added to confirmed lineup.`);
    emit('saved', saved.id);
    emit('close');
  } catch (reason) {
    formError.value = reason instanceof Error ? reason.message : 'Unable to save speaker details.';
  } finally {
    saving.value = false;
  }
}

async function confirmRemoveSpeaker() {
  const existing = activeSpeaker.value;
  const sessionId = existing?.selected_session_id ?? existing?.id;

  if (!sessionId || !props.canManage || saving.value || deleting.value) return;
  deleting.value = true;
  formError.value = '';
  deleteReferencingSessions.value = [];

  try {
    const response = await fetch(`/api/annual-conference/${encodeURIComponent(String(props.year))}/speakers/direct/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    const body = await response.json().catch(() => ({})) as { error?: string; referencingSessions?: string[] };

    if (!response.ok) {
      if (Array.isArray(body.referencingSessions) && body.referencingSessions.length) {
        deleteReferencingSessions.value = body.referencingSessions;
      }

      throw new Error(body.error || 'Unable to remove speaker.');
    }
    notify.success(`${existing?.speaker_name ?? 'Speaker'} removed.`);
    emit('deleted', sessionId);
    emit('close');
  } catch (reason) {
    confirmDeleteOpen.value = false;
    formError.value = reason instanceof Error ? reason.message : 'Unable to remove speaker.';
  } finally {
    deleting.value = false;
  }
}

let previouslyFocused: HTMLElement | null = null;
let previousBodyOverflow = '';
let previousDocumentOverflow = '';
let appWasInert = false;

function requestClose() {
  if (!saving.value && !deleting.value) emit('close');
}

function handleKeydown(event: KeyboardEvent) {
  if (!props.open) return;
  if (event.key === 'Escape') {
    const openDropdown = panelRef.value?.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"][aria-expanded="true"]');

    if (openDropdown) {
      openDropdown.click();
      openDropdown.focus();
    } else {
      event.preventDefault();
      requestClose();
    }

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
  const first = focusable[0]!;
  const last = focusable.at(-1)!;

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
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

watch(() => props.open, async (open, wasOpen) => {
  if (open && !wasOpen) {
    lockPage();
    await nextTick();
    closeButtonRef.value?.focus();
  } else if (!open && wasOpen) {
    unlockPage();
    revokePendingPreview();
  }
});

onUnmounted(() => {
  if (props.open) unlockPage();
  revokePendingPreview();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="direct-speaker-drawer">
      <div v-if="open" class="fixed inset-0 z-[130] flex justify-end bg-black/30" role="presentation" @click.self="requestClose">
        <section
          ref="panelRef"
          class="flex h-full w-full flex-col border-l border-dc-border bg-dc-cream text-dc-ink shadow-xl"
          :class="hasBadgeColumn ? 'max-w-[var(--organizer-detail-drawer-width)]' : 'max-w-xl'"
          role="dialog"
          aria-modal="true"
          aria-labelledby="direct-speaker-drawer-eyebrow direct-speaker-drawer-title"
          tabindex="-1"
        >
          <header class="flex shrink-0 items-start justify-between gap-4 border-b border-dc-border bg-dc-paper-warm px-5 py-4 sm:px-6">
            <div class="min-w-0">
              <p id="direct-speaker-drawer-eyebrow" class="editorial-eyebrow">{{ isEditMode ? `Invited ${categoryLabel}` : 'Add to lineup' }}</p>
              <h2 id="direct-speaker-drawer-title" class="mt-1 break-words text-2xl font-bold leading-tight tracking-tight text-dc-ink">
                {{ isEditMode ? (form.name.trim() || activeSpeaker?.speaker_name || 'Edit speaker') : 'Add speaker, moderator, or panelist' }}
              </h2>
              <p class="mt-1 text-sm text-dc-gray">
                Available in Programme outline sessions and panel discussions without sending CFP decision emails.
              </p>
            </div>
            <button
              ref="closeButtonRef"
              type="button"
              class="motion-press grid min-h-11 min-w-11 shrink-0 place-items-center rounded-md text-2xl font-semibold text-dc-pink hover:bg-dc-pink/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-dc-pink disabled:opacity-50"
              :disabled="saving || deleting"
              aria-label="Close speaker editor"
              @click="requestClose"
            >
              ×
            </button>
          </header>

          <form class="flex min-h-0 flex-1 flex-col" novalidate @submit.prevent="saveSpeaker">
            <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6">
              <div class="grid gap-6" :class="hasBadgeColumn ? 'lg:grid-cols-2' : ''">
                <div class="min-w-0 space-y-5">
                  <div class="flex flex-wrap items-center gap-4 rounded-lg border border-dc-border bg-dc-paper p-4">
                    <div class="grid size-16 shrink-0 place-items-center overflow-hidden rounded-full border border-dc-border bg-dc-paper-warm font-bold text-dc-ink">
                      <img
                        v-if="previewPhotoUrl"
                        :src="previewPhotoUrl"
                        :alt="form.name.trim() ? `Headshot preview for ${form.name.trim()}` : 'Headshot preview'"
                        class="size-full object-cover"
                      >
                      <span v-else aria-hidden="true" class="text-base tracking-wide text-dc-gray">{{ initialsFor(form.name) }}</span>
                    </div>
                    <div class="min-w-0 flex-1 space-y-1.5">
                      <p class="text-sm font-semibold text-dc-ink">Headshot</p>
                      <p class="text-xs text-dc-gray">JPEG, PNG, WebP, or AVIF. Large images are resized automatically.</p>
                      <div v-if="canManage" class="flex flex-wrap items-center gap-3 pt-1">
                        <label class="motion-press inline-flex min-h-10 cursor-pointer items-center rounded-md border border-dc-ink bg-dc-paper px-3.5 text-xs font-semibold text-dc-ink hover:bg-dc-paper-warm">
                          {{ hasStoredOrPendingPhoto ? 'Replace photo' : 'Upload photo' }}
                          <input
                            ref="fileInputRef"
                            type="file"
                            accept="image/avif,image/jpeg,image/png,image/webp"
                            :disabled="saving || deleting"
                            class="sr-only"
                            @change="onFileChange"
                          >
                        </label>
                        <button
                          v-if="hasStoredOrPendingPhoto"
                          type="button"
                          :disabled="saving || deleting"
                          class="text-action min-h-10 px-1 text-xs font-semibold text-red-700 underline"
                          @click="clearPhotoSelection"
                        >
                          Remove photo
                        </button>
                      </div>
                    </div>
                  </div>

                  <div class="grid gap-4 sm:grid-cols-2">
                    <label class="block text-xs font-semibold text-dc-gray">
                      Full name
                      <input
                        v-model="form.name"
                        type="text"
                        maxlength="120"
                        required
                        placeholder="e.g. Ama Mensah"
                        :disabled="!canManage || saving || deleting"
                        class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                        @input="formError = ''"
                      >
                    </label>

                    <div>
                      <AppDropdown
                        :model-value="form.category"
                        :options="categoryOptions"
                        label="Category"
                        :disabled="!canManage || saving || deleting"
                        teleport
                        @update:model-value="onCategoryChange"
                      />
                    </div>
                  </div>

                  <div class="grid gap-4 sm:grid-cols-2">
                    <label class="block text-xs font-semibold text-dc-gray">
                      Role / title
                      <input
                        v-model="form.role"
                        type="text"
                        maxlength="120"
                        placeholder="e.g. Principal Engineer or Fintech Journalist"
                        :disabled="!canManage || saving || deleting"
                        class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                        @input="formError = ''"
                      >
                    </label>

                    <label class="block text-xs font-semibold text-dc-gray">
                      Organization (optional)
                      <input
                        v-model="form.organization"
                        type="text"
                        maxlength="120"
                        placeholder="e.g. Paystack"
                        :disabled="!canManage || saving || deleting"
                        class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                        @input="formError = ''"
                      >
                    </label>
                  </div>

                  <label class="block text-xs font-semibold text-dc-gray">
                    Bio (optional)
                    <textarea
                      v-model="form.bio"
                      rows="4"
                      maxlength="4000"
                      placeholder="Short biography for the website lineup"
                      :disabled="!canManage || saving || deleting"
                      class="app-form-control mt-1 w-full px-3 py-2 text-base sm:text-sm"
                      @input="formError = ''"
                    />
                  </label>

                  <div class="grid gap-4 sm:grid-cols-2">
                    <label class="block text-xs font-semibold text-dc-gray">
                      Profile link (optional)
                      <input
                        v-model="form.profileUrl"
                        type="url"
                        maxlength="2048"
                        spellcheck="false"
                        placeholder="https://linkedin.com/in/…"
                        :disabled="!canManage || saving || deleting"
                        class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                        @input="formError = ''"
                      >
                    </label>

                    <label class="block text-xs font-semibold text-dc-gray">
                      Email (optional)
                      <input
                        v-model="form.email"
                        type="email"
                        maxlength="254"
                        autocomplete="off"
                        placeholder="name@example.com"
                        :disabled="!canManage || saving || deleting"
                        class="app-form-control mt-1 min-h-11 w-full px-3 text-base sm:text-sm"
                        @input="formError = ''"
                      >
                    </label>
                  </div>

                  <section v-if="String(year) === '2026'" class="space-y-2.5 border-t border-dc-border pt-5">
                    <div>
                      <h3 class="font-bold text-dc-ink">DevCon26 website</h3>
                      <p class="mt-1 text-sm leading-6 text-dc-gray">Show or hide this person in the public /devcon26 lineup.</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      :aria-checked="form.websiteFeatured ? 'true' : 'false'"
                      :disabled="!canManageWebsiteLineup || saving || deleting"
                      class="flex min-h-11 w-full items-center justify-between gap-4 rounded-md border border-dc-border bg-dc-paper px-4 py-2.5 text-left text-sm font-semibold text-dc-ink transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dc-pink disabled:opacity-50"
                      @click="canManageWebsiteLineup && (form.websiteFeatured = !form.websiteFeatured)"
                    >
                      <span>Show on /devcon26 website</span>
                      <span class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors" :class="form.websiteFeatured ? 'bg-dc-pink' : 'bg-dc-border'">
                        <span class="inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform" :class="form.websiteFeatured ? 'translate-x-6' : 'translate-x-1'" />
                      </span>
                    </button>
                    <p v-if="!canManageWebsiteLineup" class="text-xs text-dc-gray">Only an Owner can toggle Show on /devcon26 website. Organizers can add and update speaker details above.</p>
                  </section>

                  <div v-if="formError" role="alert" class="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
                    <p class="font-semibold">{{ formError }}</p>
                    <ul v-if="deleteReferencingSessions.length" class="mt-2 list-disc space-y-1 pl-5 text-xs">
                      <li v-for="sessionTitle in deleteReferencingSessions" :key="sessionTitle">{{ sessionTitle }}</li>
                    </ul>
                  </div>

                  <section v-if="isEditMode && canManage" class="border-t border-dc-border pt-5">
                    <div v-if="!confirmDeleteOpen" class="flex items-center justify-between gap-3">
                      <span class="text-xs text-dc-gray">Remove this invited entry if they are no longer participating.</span>
                      <button
                        type="button"
                        :disabled="saving || deleting"
                        class="text-action min-h-11 shrink-0 px-2 text-sm font-semibold text-red-700 underline"
                        @click="confirmDeleteOpen = true"
                      >
                        Remove from lineup
                      </button>
                    </div>
                    <div v-else class="rounded-md border border-red-300 bg-dc-paper p-4">
                      <p class="text-sm font-semibold text-dc-ink">Remove {{ activeSpeaker?.speaker_name }} from the lineup?</p>
                      <p class="mt-1 text-xs leading-5 text-dc-gray">This permanently deletes their invited roster entry and uploaded headshot.</p>
                      <div class="mt-3 flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          :disabled="deleting"
                          class="motion-press min-h-10 rounded-md border border-dc-border bg-dc-paper px-3.5 text-xs font-semibold text-dc-ink"
                          @click="confirmDeleteOpen = false"
                        >
                          Keep entry
                        </button>
                        <button
                          type="button"
                          :disabled="deleting"
                          class="motion-press min-h-10 rounded-md bg-red-700 px-3.5 text-xs font-semibold text-white"
                          @click="confirmRemoveSpeaker"
                        >
                          {{ deleting ? 'Removing…' : 'Remove entry' }}
                        </button>
                      </div>
                    </div>
                  </section>
                </div>

                <section
                  v-if="isEditMode && activeSpeaker?.selected_session_id && String(year) === '2026'"
                  class="min-w-0 space-y-4 border-t border-dc-border pt-5 lg:border-t-0 lg:pt-0"
                >
                  <h3 class="text-base font-bold">Speaker badge</h3>
                  <SpeakerBadgePreview :key="`${activeSpeaker.selected_session_id}:${localRevisionOverride ?? ''}`" :year="Number(year)" :session-id="activeSpeaker.selected_session_id" />
                </section>
              </div>
            </div>

            <footer v-if="canManage" class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-dc-border bg-dc-paper px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
              <button
                type="button"
                class="motion-press min-h-11 rounded-md border border-dc-border bg-dc-paper px-4 text-sm font-semibold text-dc-ink hover:bg-dc-paper-warm"
                :disabled="saving || deleting"
                @click="requestClose"
              >
                Cancel
              </button>
              <button
                type="submit"
                class="motion-press min-h-11 rounded-md border-2 border-dc-ink bg-dc-yellow px-5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-dc-ink shadow-[2px_2px_0_#111111] disabled:opacity-50"
                :disabled="saving || deleting"
              >
                {{ saving ? 'Saving…' : isEditMode ? 'Save changes' : 'Add to lineup' }}
              </button>
            </footer>
          </form>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.direct-speaker-drawer-enter-active,
.direct-speaker-drawer-leave-active {
  transition: opacity 180ms cubic-bezier(0.4, 0, 0.2, 1);
}

.direct-speaker-drawer-enter-active > section,
.direct-speaker-drawer-leave-active > section {
  transition: transform 260ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform;
}

.direct-speaker-drawer-enter-from,
.direct-speaker-drawer-leave-to {
  opacity: 0;
}

.direct-speaker-drawer-enter-from > section,
.direct-speaker-drawer-leave-to > section {
  transform: translate3d(100%, 0, 0);
}

@media (prefers-reduced-motion: reduce) {
  .direct-speaker-drawer-enter-active,
  .direct-speaker-drawer-leave-active,
  .direct-speaker-drawer-enter-active > section,
  .direct-speaker-drawer-leave-active > section {
    transition-duration: 0.01ms;
  }

  .direct-speaker-drawer-enter-from > section,
  .direct-speaker-drawer-leave-to > section {
    transform: none;
  }
}
</style>
