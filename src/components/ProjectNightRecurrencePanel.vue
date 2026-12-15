<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { isProjectNightEvent } from '@/lib/project-night-contact';
import type { ProjectNightRecurrence } from '@/lib/supabase/project-night-recurrence';
import AppCopyButton from '@/src/components/ui/AppCopyButton.vue';
import BoneyardPageSkeleton from '@/src/components/ui/BoneyardPageSkeleton.vue';
import { fetchJson } from '@/src/lib/api';
import { copyTextToClipboard } from '@/src/lib/clipboard';

const props = defineProps<{ eventId: string; eventName: string }>();

const recurrence = ref<ProjectNightRecurrence | null>(null);
const loading = ref(true);
const saving = ref(false);
const error = ref('');
const linkNotice = ref('');
const ready = ref(false);
const confirmSkip = ref(false);
const confirmResetLink = ref(false);
const linkCopyState = ref<'idle' | 'copying' | 'copied'>('idle');
const rotatingLink = ref(false);
let requestVersion = 0;
let copyResetTimer: number | undefined;

async function load() {
  const version = ++requestVersion;

  if (!isProjectNightEvent(props.eventName)) return;

  loading.value = true;
  error.value = '';
  linkNotice.value = '';
  confirmSkip.value = false;
  confirmResetLink.value = false;

  try {
    const result = await fetchJson<{ recurrence: ProjectNightRecurrence | null }>(`/api/events/${encodeURIComponent(props.eventId)}/recurrence`);

    if (version !== requestVersion) return;
    recurrence.value = result.recurrence;
    ready.value = true;
  } catch (cause) {
    if (version === requestVersion) error.value = cause instanceof Error ? cause.message : 'Unable to load recurrence.';
  } finally {
    if (version === requestVersion) loading.value = false;
  }
}

async function save(action: 'enable' | 'pause' | 'skip') {
  if (saving.value) return;
  saving.value = true;
  error.value = '';

  try {
    const result = await fetchJson<{ recurrence: ProjectNightRecurrence }>(`/api/events/${encodeURIComponent(props.eventId)}/recurrence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });

    recurrence.value = result.recurrence;
    confirmSkip.value = false;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to save recurrence.';
  } finally {
    saving.value = false;
  }
}

async function copyOrganizerLink(rotate = false) {
  if (linkCopyState.value === 'copying' || rotatingLink.value) return;
  error.value = '';
  linkNotice.value = '';

  if (rotate) rotatingLink.value = true;
  else linkCopyState.value = 'copying';

  try {
    const endpoint = rotate
      ? `/api/events/${encodeURIComponent(props.eventId)}/recurrence/management-link/rotate`
      : `/api/events/${encodeURIComponent(props.eventId)}/recurrence/management-link`;
    const result = await fetchJson<{ management_url: string }>(endpoint, { method: 'POST' });

    await copyTextToClipboard(result.management_url);
    linkCopyState.value = 'copied';
    confirmResetLink.value = false;
    linkNotice.value = rotate
      ? 'Previous link invalidated and new private organizer link copied.'
      : 'Private organizer link copied.';

    if (copyResetTimer) window.clearTimeout(copyResetTimer);
    copyResetTimer = window.setTimeout(() => {
      linkCopyState.value = 'idle';
      copyResetTimer = undefined;
    }, 1800);
  } catch (cause) {
    linkCopyState.value = 'idle';
    error.value = cause instanceof Error ? cause.message : 'Unable to copy private organizer link.';
  } finally {
    rotatingLink.value = false;
  }
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat('en-GH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Accra' }).format(new Date(`${value}T12:00:00Z`));
}

watch(() => [props.eventId, props.eventName], () => {
  ready.value = false;
  recurrence.value = null;
  void load();
}, { immediate: true });

onBeforeUnmount(() => {
  if (copyResetTimer) window.clearTimeout(copyResetTimer);
});
</script>

<template>
  <section v-if="isProjectNightEvent(eventName)" class="recurrence-panel rounded-lg border border-dc-line bg-white p-5 text-dc-ink" :aria-busy="loading || saving || rotatingLink" aria-label="Project Night recurrence">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="font-mono text-xs font-bold tracking-widest">WEEKLY PROJECT NIGHT</h2>
      <span v-if="ready" class="font-mono text-xs font-bold text-dc-gray">{{ recurrence?.enabled ? 'ENABLED' : recurrence ? 'PAUSED' : 'OFF' }}</span>
    </div>
    <p class="mt-3 text-sm leading-6 text-dc-gray">Every Thursday, at the source event’s configured time. Publish one event each Monday at 9:00 am, Accra time. Slack follows once its website page is ready.</p>
    <BoneyardPageSkeleton v-if="loading && !ready" name="project-night-recurrence" label="project night recurrence" :show-header="false" />
    <template v-else-if="ready">
      <div v-if="recurrence" class="mt-4 border-t border-dc-line pt-4">
        <p class="text-sm text-dc-gray">{{ recurrence.enabled ? 'Next occurrence' : 'Saved next occurrence · recalculated when resumed' }}</p>
        <p class="mt-1 font-semibold">{{ dateLabel(recurrence.next_date) }}</p>
      </div>
      <p class="mt-3 text-sm leading-6 text-dc-gray">Reuse the last Project Night announcement image. Change the cover on the source event or a recurring occurrence to update future drafts. Other published occurrences keep their images.</p>
      <div class="mt-4 flex flex-wrap gap-3">
        <button type="button" class="min-h-11 rounded-md border border-dc-ink bg-dc-yellow px-4 py-2 font-mono text-xs font-bold disabled:opacity-50" :disabled="saving" @click="save(recurrence?.enabled ? 'pause' : 'enable')">
          {{ saving ? 'SAVING…' : recurrence?.enabled ? 'PAUSE RECURRENCE' : recurrence ? 'RESUME RECURRENCE' : 'ENABLE RECURRENCE' }}
        </button>
        <button v-if="recurrence?.enabled && !confirmSkip" type="button" class="min-h-11 rounded-md border border-dc-line px-4 py-2 font-mono text-xs font-bold disabled:opacity-50" :disabled="saving" @click="confirmSkip = true">SKIP NEXT WEEK</button>
      </div>
      <div v-if="confirmSkip && recurrence" class="mt-4 border-t border-dc-line pt-4">
        <p class="text-sm">Skip {{ dateLabel(recurrence.next_date) }}? Its draft will not be automatically published or announced.</p>
        <div class="mt-2 flex gap-3">
          <button type="button" class="text-action min-h-11 px-3 font-semibold text-dc-pink disabled:opacity-50" :disabled="saving" @click="save('skip')">Yes, skip this week</button>
          <button type="button" class="text-action min-h-11 px-3 font-semibold" :disabled="saving" @click="confirmSkip = false">Keep it</button>
        </div>
      </div>
      <div v-if="recurrence" class="mt-4 border-t border-dc-line pt-4">
        <p class="text-sm font-semibold">Private organizer link</p>
        <p class="mt-1 text-sm leading-6 text-dc-gray">Share one permanent link so Project Night organizers can update the cover image, title, description, schedule, and links directly.</p>
        <div class="mt-3 flex flex-wrap items-center gap-3">
          <AppCopyButton
            :state="linkCopyState"
            label="Copy organizer link"
            class="min-h-11 rounded-md border border-dc-ink bg-white px-4 py-2 font-mono text-xs font-bold text-dc-ink"
            @click="copyOrganizerLink(false)"
          />
          <button v-if="!confirmResetLink" type="button" class="min-h-11 rounded-md border border-dc-line px-4 py-2 font-mono text-xs font-bold disabled:opacity-50" :disabled="rotatingLink" @click="confirmResetLink = true">RESET LINK</button>
        </div>
        <div v-if="confirmResetLink" class="mt-3 rounded-md border border-dc-line bg-dc-paper-warm p-3">
          <p class="text-sm">Invalidate the current link and copy a new one?</p>
          <div class="mt-2 flex gap-3">
            <button type="button" class="text-action min-h-11 px-3 font-semibold text-dc-pink disabled:opacity-50" :disabled="rotatingLink" @click="copyOrganizerLink(true)">{{ rotatingLink ? 'Resetting…' : 'Yes, reset link' }}</button>
            <button type="button" class="text-action min-h-11 px-3 font-semibold" :disabled="rotatingLink" @click="confirmResetLink = false">Cancel</button>
          </div>
        </div>
        <p v-if="linkNotice" role="status" class="mt-2 text-sm text-green-700">{{ linkNotice }}</p>
      </div>
    </template>
    <p v-if="error" role="alert" class="mt-3 text-sm text-dc-pink">{{ error }}</p>
    <button v-if="!loading && !ready" type="button" class="text-action mt-2 min-h-11 font-semibold underline" @click="load">Try again</button>
  </section>
</template>

<style scoped>
.recurrence-panel button {
  transition: transform 100ms cubic-bezier(0.4, 0, 0.2, 1);
}
.recurrence-panel button:active:not(:disabled) {
  transform: scale(0.97);
}
.recurrence-panel button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 3px;
}
@media (prefers-reduced-motion: reduce) {
  .recurrence-panel button {
    transition: none;
  }
  .recurrence-panel button:active:not(:disabled) {
    transform: none;
  }
}
</style>
