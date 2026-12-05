<script setup lang="ts">
import { protectedFetch } from '@/src/lib/admin-session-signal';
import { useQuery } from '@tanstack/vue-query';
import { z } from 'zod';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type ComponentPublicInstance } from 'vue';
import { useRoute } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import AppMultiSelectDropdown from '@/src/components/AppMultiSelectDropdown.vue';
import ProgrammeEditorActions from '@/src/components/ProgrammeEditorActions.vue';
import ConfirmDialog from '@/src/components/ui/ConfirmDialog.vue';
import ProgrammeTimePicker from '@/src/components/ui/ProgrammeTimePicker.vue';
import { fetchAdminSession, queryKeys } from '@/src/lib/api';
import { pendingDraftMatches, pendingMatches, pendingServerMatches, readOutlineDraft, removeOutlineDraft, writeOutlineDraft } from '@/src/lib/outline-draft';
import { notify } from '@/src/lib/notify';
import { suggestProgrammeSummary } from '@/src/lib/programme-summary';
import { programmeSaveSchema, type ProgrammeRow, type ProgrammeSnapshot } from '@/lib/annual-conference-programme';

const options = [
  { value: 'talk', label: 'Talk' }, { value: 'product_demo', label: 'Product demo' },
  { value: 'system_design', label: 'System design' }, { value: 'workshop', label: 'Workshop' },
  { value: 'panel', label: 'Panel' }, { value: 'open_discussion', label: 'Open discussion' },
  { value: 'networking', label: 'Networking' }, { value: 'break', label: 'Break' },
];

type SpeakerProposal = { id: string; speakerId: string; name: string; title: string; description: string; photoUrl: string | null };
type State = {
  canManagePhotos: boolean;
  proposals: SpeakerProposal[];
  speakersLoading: boolean;
  speakersError: string;
  photoBusy: string;
  photoError: string;
  snapshot: ProgrammeSnapshot | null;
  draft: ProgrammeRow[];
  editing: boolean;
  loading: boolean;
  saving: boolean;
  error: string;
  conflict: boolean;
  latestReady: boolean;
  baseline: string;
  pending: string | null;
  localStatus: string;
  restoredFor: string;
  token: string | null;
};
const localDraftConflict = 'Another tab has a newer local draft. This tab’s changes are not saved on this device.';
const session = useQuery({ queryKey: queryKeys.adminSession, queryFn: fetchAdminSession });
const userId = ref('');
const principal = ref('');
let authEpoch = 0;

watch(() => session.data.value, (value) => {
  if (!value) return;
  const next = value.authenticated ? `${value.user?.id ?? ''}:${value.session_instance_id ?? ''}:${value.user?.role ?? ''}` : '';

  if (next !== principal.value) authEpoch += 1;
  principal.value = next;
  userId.value = value.authenticated ? value.user?.id ?? '' : '';
}, { immediate: true, flush: 'sync' });
const rowSchema = z.object({ id: z.string(), time: z.string(), title: z.string(), type: z.enum(['talk', 'product_demo', 'system_design', 'workshop', 'panel', 'open_discussion', 'networking', 'break']), lead: z.string(), description: z.string(), resourceTitle: z.string(), resourceUrl: z.string(), speakerProposalIds: z.array(z.string()) }).strict();
const draftSchema = z.array(rowSchema).max(100);
const lastPersisted = new Map<string, string>();
const visits = new Map<string, number>();
const states = reactive(new Map<string, State>());
const expandedRows = reactive(new Map<string, Set<string>>());
const mobileEditingRows = reactive(new Map<string, string>());
const editor = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const annualConferenceNav = ref<ComponentPublicInstance | null>(null);
const navHeight = ref(0);
let navObserver: ResizeObserver | undefined;
let photoVersion = 0;
let active = true;

function measureNavigation() {
  const element = annualConferenceNav.value?.$el;

  navHeight.value = element instanceof HTMLElement && getComputedStyle(element).position === 'sticky'
    ? element.getBoundingClientRect().height
    : 0;
}

onMounted(() => {
  const element = annualConferenceNav.value?.$el;

  if (element instanceof HTMLElement) {
    navObserver = new ResizeObserver(measureNavigation);
    navObserver.observe(element);
    measureNavigation();
  }
  window.addEventListener('resize', measureNavigation);
});

onBeforeUnmount(() => {
  active = false;
  navObserver?.disconnect();
  window.removeEventListener('resize', measureNavigation);
});
const pendingDeletion = ref<{ year: string; rowId: string } | null>(null);
const pendingCopy = ref<{ year: string; row: ProgrammeRow; proposal: SpeakerProposal; title: string; description: string } | null>(null);
const pendingPhotoRemoval = ref<{ year: string; row: ProgrammeRow; proposal: SpeakerProposal; photoUrl: string } | null>(null);

function clearPendingActions() {
  pendingDeletion.value = null;
  pendingCopy.value = null;
  pendingPhotoRemoval.value = null;
}
const route = useRoute();
const year = computed(() => String(route.params.year));
const state = computed(() => states.get(year.value));
const pendingTitle = computed(() => {
  const pending = pendingDeletion.value;
  const title = pending && states.get(pending.year)?.draft.find((row) => row.id === pending.rowId)?.title.trim();

  return title || 'Untitled session';
});
const copy = (rows: ProgrammeRow[]) => rows.map((row) => ({ ...row, speakerProposalIds: [...(row.speakerProposalIds ?? [])] }));
const suggestions = reactive(new Map<string, string>());
const suggestionKey = (rowId: string) => `${year.value}:${rowId}`;

async function loadSpeakers(target: string) {
  const current = states.get(target);

  if (!current || !principal.value) return;
  const epoch = authEpoch;
  const visit = visits.get(target);

  current.speakersLoading = true;
  current.speakersError = '';
  try {
    const response = await protectedFetch(`/api/annual-conference/${target}/programme/speakers`, { credentials: 'include' });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error ?? 'Unable to load accepted proposals.');
    if (!active || epoch !== authEpoch || visits.get(target) !== visit) return;
    current.proposals = result.proposals;
    current.canManagePhotos = result.canManagePhotos === true;
    restore(target);
    if (current.canManagePhotos && current.snapshot && current.editing && current.pending) void reconcilePending(target);
  } catch (error) {
    current.speakersError = error instanceof Error ? error.message : 'Unable to load accepted proposals.';
  } finally {
    current.speakersLoading = false;
  }
}

function applyProposal(row: ProgrammeRow, proposal: SpeakerProposal) {
  row.title = proposal.title;
  row.description = proposal.description;
  suggestions.delete(suggestionKey(row.id));
}

function copyProposal(row: ProgrammeRow, proposal: SpeakerProposal) {
  if (row.title.trim() || row.description.trim()) {
    pendingCopy.value = { year: year.value, row, proposal, title: row.title, description: row.description };

    return;
  }
  applyProposal(row, proposal);
}

function pendingActionIsValid(target: string, row: ProgrammeRow, proposal: SpeakerProposal) {
  const current = states.get(target);

  return target === year.value && !!current && current.editing && !current.loading && !current.saving
    && current.draft.includes(row) && current.proposals.includes(proposal) && row.speakerProposalIds.includes(proposal.id);
}

function confirmCopy() {
  const pending = pendingCopy.value;

  pendingCopy.value = null;
  if (!pending || !pendingActionIsValid(pending.year, pending.row, pending.proposal)
    || pending.row.title !== pending.title || pending.row.description !== pending.description) return;
  applyProposal(pending.row, pending.proposal);
}

function requestPhotoRemoval(row: ProgrammeRow, proposal: SpeakerProposal) {
  if (!proposal.photoUrl) return;
  pendingPhotoRemoval.value = { year: year.value, row, proposal, photoUrl: proposal.photoUrl };
}

function confirmPhotoRemoval() {
  const pending = pendingPhotoRemoval.value;

  pendingPhotoRemoval.value = null;
  if (!pending || !pendingActionIsValid(pending.year, pending.row, pending.proposal)
    || pending.proposal.photoUrl !== pending.photoUrl || states.get(pending.year)?.photoBusy) return;
  void updatePhoto(pending.proposal);
}

async function updatePhoto(proposal: SpeakerProposal, event?: Event) {
  const target = year.value;
  const current = states.get(target);
  const input = event?.target as HTMLInputElement | undefined;
  const file = input?.files?.[0];

  if (!current || (input && !file)) return;
  current.photoBusy = proposal.speakerId;
  current.photoError = '';
  try {
    const body = file ? new FormData() : undefined;

    if (file) body?.append('file', file);
    const response = await protectedFetch(`/api/annual-conference/${target}/programme/speakers/${proposal.speakerId}/photo`, { method: file ? 'PUT' : 'DELETE', credentials: 'include', body });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error ?? 'Unable to update photo.');
    for (const item of current.proposals) {
      if (item.speakerId === proposal.speakerId) item.photoUrl = result.photoUrl ? `${result.photoUrl}?updated=${++photoVersion}` : null;
    }
  } catch (error) {
    current.photoError = error instanceof Error ? error.message : 'Unable to update photo.';
  } finally {
    current.photoBusy = '';
    if (input) input.value = '';
  }
}

async function load(target: string, replaceDraft = false) {
  const current = states.get(target);

  if (!current || !principal.value) return;
  const epoch = authEpoch;
  const visit = visits.get(target);

  clearPendingActions();
  current.loading = true;
  current.error = '';
  try {
    const response = await protectedFetch(`/api/annual-conference/${target}/programme`, { credentials: 'include' });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error ?? 'Unable to load programme.');
    if (!active || epoch !== authEpoch || visits.get(target) !== visit) return;
    current.snapshot = result as ProgrammeSnapshot;
    current.latestReady = true;
    if (current.canManagePhotos && current.editing && current.pending && pendingMatches(current.pending, current.snapshot.rows, current.draft)) {
      current.editing = false;
      if (userId.value) removeOwnedDraft(userId.value, target, current.token);
      current.pending = null;
      current.localStatus = 'Saved to server.';
    } else if (current.canManagePhotos && current.editing && current.pending && pendingServerMatches(current.pending, current.snapshot.rows)) {
      current.baseline = String(current.snapshot.revision);
      current.pending = null;
      current.conflict = false;
    } else if (current.editing && current.baseline !== String(current.snapshot.revision)) {
      current.conflict = true;
    }
    if (replaceDraft || !current.editing) {
      for (const row of current.draft) suggestions.delete(`${target}:${row.id}`);
      current.draft = copy(current.snapshot.rows);
    }
    if (replaceDraft) current.conflict = false;
    restore(target);
  } catch (error) {
    current.error = error instanceof Error ? error.message : 'Unable to load programme.';
  } finally {
    current.loading = false;
  }
}

watch(year, (target) => {
  clearPendingActions();
  if (!states.has(target)) {
    states.set(target, { canManagePhotos: false, proposals: [], speakersLoading: false, speakersError: '', photoBusy: '', photoError: '', snapshot: null, draft: [], editing: false, loading: false, saving: false, error: '', conflict: false, latestReady: false, baseline: '', pending: null, localStatus: '', restoredFor: '', token: null });
  }
  const current = states.get(target);

  if (!current) return;
  visits.set(target, (visits.get(target) ?? 0) + 1);
  current.snapshot = null;
  current.canManagePhotos = false;
  current.proposals = [];
  current.speakersError = '';
  void load(target);
  void loadSpeakers(target);
}, { immediate: true });

function removeOwnedDraft(identity: string, target: string, token: string | null) {
  if (!removeOutlineDraft(identity, `conference:${target}`, token)) return;
  const current = states.get(target);

  if (current?.token === token) current.token = null;
  lastPersisted.delete(target);
}

function restore(target: string) {
  const current = states.get(target);
  const identity = userId.value;

  if (!current || !identity || !current.snapshot || !current.canManagePhotos || current.restoredFor === identity) return;
  current.restoredFor = identity;
  const stored = readOutlineDraft(identity, `conference:${target}`, draftSchema);
  const token = stored.token;

  current.token = token;

  if (!stored.available) current.localStatus = 'Local saving is unavailable on this device.';
  if (!stored.draft) return;
  if (pendingMatches(stored.draft.pending, current.snapshot.rows, stored.draft.draft)) {
    removeOwnedDraft(identity, target, token);
    current.localStatus = 'Saved to server.';

    return;
  }
  const committed = pendingServerMatches(stored.draft.pending, current.snapshot.rows);

  current.baseline = committed ? String(current.snapshot.revision) : stored.draft.baseline;
  current.pending = committed ? null : stored.draft.pending;
  current.draft = copy(stored.draft.draft);
  current.editing = true;
  current.conflict = current.baseline !== String(current.snapshot.revision);
  current.localStatus = 'Draft restored from this device.';
}

watch(principal, (identity, previous) => {
  if (identity !== previous) {
    for (const current of states.values()) {
      current.editing = false;
      current.draft = [];
      current.restoredFor = '';
      current.localStatus = '';
      current.snapshot = null;
      current.proposals = [];
      current.canManagePhotos = false;
      current.conflict = false;
    }
  }
  if (identity) queueMicrotask(() => {
    if (principal.value !== identity) return;
    for (const target of states.keys()) { void load(target); void loadSpeakers(target); }
  });
}, { flush: 'sync' });

watch(() => [...states.entries()].map(([target, current]) => [target, current.editing, current.draft, current.pending, current.baseline]), () => {
  const identity = userId.value;

  if (!identity) return;
  for (const [target, current] of states) {
    if (!current.editing || !current.canManagePhotos || current.restoredFor !== identity) continue;
    const record = { version: 1 as const, userId: identity, resource: `conference:${target}`, baseline: current.baseline, draft: copy(current.draft), pending: current.pending };
    const signature = JSON.stringify(record);

    if (lastPersisted.get(target) === signature) continue;
    lastPersisted.set(target, signature);
    const result = writeOutlineDraft(record, current.token);

    if (result.status === 'saved') current.token = result.token;
    current.localStatus = result.status === 'saved' ? 'Draft saved on this device.' : result.status === 'conflict' ? localDraftConflict : 'Local saving is unavailable on this device.';
  }
}, { deep: true, flush: 'sync' });

function replaceOtherLocalDraft(target: string) {
  const current = states.get(target);
  const identity = userId.value;

  if (!current || !identity || !current.canManagePhotos || target !== year.value) return;
  const token = readOutlineDraft(identity, `conference:${target}`, draftSchema).token;
  const result = writeOutlineDraft({ version: 1, userId: identity, resource: `conference:${target}`, baseline: current.baseline, draft: copy(current.draft), pending: current.pending }, token);

  if (result.status === 'saved') current.token = result.token;
  current.localStatus = result.status === 'saved' ? 'Draft saved on this device.' : 'Could not save this draft on this device.';
}

function useLatest(target: string) {
  const current = states.get(target);

  if (!current?.snapshot || !userId.value) return;
  removeOwnedDraft(userId.value, target, current.token);
  current.editing = false;
  lastPersisted.delete(target);
  current.conflict = false;
  current.draft = copy(current.snapshot.rows);
  current.localStatus = 'Latest server outline loaded.';
}

function keepDraft(target: string) {
  const current = states.get(target);

  if (!current?.snapshot) return;
  current.baseline = String(current.snapshot.revision);
  current.pending = null;
  current.conflict = false;
}

async function add(focus = true) {
  const current = state.value;

  if (!current) return;
  const id = crypto.randomUUID();

  mobileEditingRows.set(year.value, id);
  current.draft.push({ id, time: '', title: '', type: 'talk', lead: '', description: '', resourceTitle: '', resourceUrl: '', speakerProposalIds: [] });
  if (focus) {
    await nextTick();
    focusEditorField(`[data-row-title="${id}"]`);
  }
}
function ensureEditorFocusVisible(field: HTMLElement) {
  const scrollContainer = field.closest<HTMLElement>('.app-main');
  const visibleTop = heading.value?.getBoundingClientRect().bottom ?? 0;
  const fieldTop = field.getBoundingClientRect().top;

  if (fieldTop < visibleTop) {
    const offset = fieldTop - visibleTop - 8;

    if (scrollContainer && getComputedStyle(scrollContainer).overflowY !== 'visible') scrollContainer.scrollBy({ top: offset, behavior: 'auto' });
    else window.scrollBy({ top: offset, behavior: 'auto' });
  }
}
function onEditorFocus(event: FocusEvent) {
  if (!(event.target instanceof HTMLElement)) return;
  const field = event.target;

  requestAnimationFrame(() => {
    if (document.activeElement === field) ensureEditorFocusVisible(field);
  });
}
function focusEditorField(selector: string) {
  const field = editor.value?.querySelector<HTMLElement>(selector);

  if (!field) return;
  field.focus();
  ensureEditorFocusVisible(field);
}
function edit() {
  const current = state.value;

  if (!current) return;
  current.baseline = String(current.snapshot?.revision ?? 0);
  current.pending = null;
  current.restoredFor = userId.value;
  if (!userId.value) current.localStatus = 'Local saving is unavailable for this session.';
  current.draft = copy(current.snapshot?.rows ?? []);
  mobileEditingRows.delete(year.value);
  current.editing = true;
  current.error = '';
  if (!current.draft.length) void add(false);
}
function cancel() {
  const current = state.value;

  if (!current) return;
  clearPendingActions();
  current.editing = false;
  lastPersisted.delete(year.value);
  if (userId.value) removeOwnedDraft(userId.value, year.value, current.token);
  current.localStatus = '';
  for (const row of current.draft) suggestions.delete(`${year.value}:${row.id}`);
  current.conflict = false;
  current.error = '';
}
function toggleMobileRow(id: string) {
  if (mobileEditingRows.get(year.value) === id) mobileEditingRows.delete(year.value);
  else mobileEditingRows.set(year.value, id);
}

function toggleDetails(id: string) {
  let expanded = expandedRows.get(year.value);

  if (!expanded) {
    expandedRows.set(year.value, new Set());
    expanded = expandedRows.get(year.value)!;
  }
  if (expanded.has(id)) expanded.delete(id);
  else expanded.add(id);
}
function isExpanded(id: string) {
  return expandedRows.get(year.value)?.has(id) ?? false;
}
function move(index: number, offset: number) {
  const current = state.value;
  const target = index + offset;

  if (!current || target < 0 || target >= current.draft.length) return;
  const [row] = current.draft.splice(index, 1);

  current.draft.splice(target, 0, row);
}
function requestRemoval(rowId: string) {
  const current = state.value;

  if (!current || !current.editing || current.loading || current.saving || current.conflict) return;
  pendingDeletion.value = { year: year.value, rowId };
}
async function confirmRemoval() {
  const pending = pendingDeletion.value;
  const current = pending ? states.get(pending.year) : undefined;

  if (!pending || !current || pending.year !== year.value || !current.editing || current.loading || current.saving || current.conflict) {
    pendingDeletion.value = null;

    return;
  }
  const index = current.draft.findIndex((row) => row.id === pending.rowId);

  if (index < 0) {
    pendingDeletion.value = null;

    return;
  }
  suggestions.delete(`${pending.year}:${pending.rowId}`);
  current.draft.splice(index, 1);
  expandedRows.get(pending.year)?.delete(pending.rowId);
  const nextId = current.draft[Math.min(index, current.draft.length - 1)]?.id;

  pendingDeletion.value = null;
  await nextTick();
  if (year.value !== pending.year) return;
  if (nextId) {
    mobileEditingRows.set(pending.year, nextId);
    await nextTick();
    focusEditorField(`[data-row-title="${nextId}"]`);
  }
  else heading.value?.querySelector<HTMLButtonElement>('[aria-label="Outline actions"] button')?.focus();
}
async function reconcilePending(target: string): Promise<boolean> {
  const current = states.get(target);

  if (!current?.pending) return true;
  const identity = userId.value;
  const epoch = authEpoch;

  try {
    const response = await protectedFetch(`/api/annual-conference/${target}/programme`, { credentials: 'include' });

    if (!response.ok) throw new Error('Unable to check the last save.');
    const latest = await response.json() as ProgrammeSnapshot;

    if (!active || epoch !== authEpoch || states.get(target) !== current) return false;
    current.snapshot = latest;
    current.latestReady = true;
    if (pendingServerMatches(current.pending, latest.rows) && !pendingDraftMatches(current.pending, current.draft)) {
      current.baseline = String(latest.revision);
      current.pending = null;
      current.conflict = false;

      return true;
    }
    if (pendingMatches(current.pending, latest.rows, current.draft)) {
      current.editing = false;
      lastPersisted.delete(target);
      if (identity) removeOwnedDraft(identity, target, current.token);
      current.localStatus = 'Saved to server.';
      current.pending = null;

      return false;
    }
    if (current.baseline !== String(latest.revision)) {
      current.conflict = true;

      return false;
    }

    return true;
  } catch {
    current.error = 'Unable to check the last save. Your draft is still on this device.';

    return false;
  }
}

function reconcileOnline() {
  for (const [target, current] of states) if (current.editing && current.pending && !current.saving) void reconcilePending(target);
}

onMounted(() => window.addEventListener('online', reconcileOnline));
onBeforeUnmount(() => window.removeEventListener('online', reconcileOnline));

async function save() {
  const target = year.value;
  const current = states.get(target);

  if (!current || current.conflict) return;
  if (current.pending) {
    current.saving = true;
    const canSave = await reconcilePending(target);

    current.saving = false;
    if (!canSave || !active) return;
  }
  const identity = userId.value;
  const epoch = authEpoch;
  const submitted = JSON.stringify(current.draft);
  const parsed = programmeSaveSchema.safeParse({ revision: current.snapshot?.revision, rows: current.draft });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const index = typeof issue?.path[1] === 'number' ? issue.path[1] : -1;
    const field = String(issue?.path[2] ?? 'title');
    const invalidRow = current.draft[index];

    current.error = issue?.message ?? 'Check the programme rows.';
    if (invalidRow) {
      mobileEditingRows.set(target, invalidRow.id);
      if (['description', 'resourceTitle', 'resourceUrl', 'speakerProposalIds'].includes(field)) {
        const expanded = expandedRows.get(target) ?? new Set<string>();

        expanded.add(invalidRow.id);
        expandedRows.set(target, expanded);
      }
      if (year.value === target) {
        await nextTick();
        const selectors: Record<string, string> = {
          time: '.programme-time-trigger',
          type: '.programme-type-field button',
          description: '[data-programme-description]',
          resourceTitle: '[data-programme-resource-title]',
          resourceUrl: '[data-resource-url]',
        };
        const selector = selectors[field] ?? '[data-row-title]';

        focusEditorField(`[data-programme-row="${invalidRow.id}"] ${selector}`);
      }
    }

    return;
  }
  current.pending = JSON.stringify({ server: parsed.data.rows, draft: current.draft });
  const savedToken = current.token;

  current.saving = true;
  current.error = '';
  try {
    const response = await protectedFetch(`/api/annual-conference/${target}/programme`, {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.data),
    });
    const result = await response.json();

    if (response.status === 403) {
      current.canManagePhotos = false;
      await loadSpeakers(target);
    }
    if (response.status === 409) {
      current.conflict = true;
      current.latestReady = false;
      await load(target);
    }
    if (!response.ok) throw new Error(result.error ?? 'Unable to save programme.');
    if (!active || epoch !== authEpoch || userId.value !== identity || states.get(target) !== current) return;
    current.snapshot = result as ProgrammeSnapshot;
    if (JSON.stringify(current.draft) !== submitted) {
      current.baseline = String(current.snapshot.revision);
      current.pending = null;

      return;
    }
    current.editing = false;
    lastPersisted.delete(target);
    if (identity) removeOwnedDraft(identity, target, savedToken);
    current.localStatus = 'Saved to server.';
    for (const row of current.draft) suggestions.delete(`${target}:${row.id}`);
    current.draft = copy(current.snapshot.rows);
    current.editing = false;
    current.conflict = false;
    if (year.value === target) notify.success('Programme outline saved.');
  } catch (error) {
    current.error = error instanceof Error ? error.message : 'Unable to save programme.';
  } finally {
    current.saving = false;
  }
}
</script>

<template>
  <div class="editorial-page">
    <div class="editorial-wrap">
      <AnnualConferenceNav ref="annualConferenceNav" :show-page-heading="false" />
      <section v-if="state" class="programme" :style="{ '--programme-nav-height': `${navHeight}px` }">
        <div ref="heading" class="programme-heading">
          <div>
            <p class="editorial-eyebrow">{{ year }} conference</p>
            <h1>Programme outline</h1>
            <p>Plan the order and details of conference sessions.</p>
          </div>
          <ProgrammeEditorActions
            v-if="state.snapshot && state.editing && state.canManagePhotos"
            :busy="state.saving || state.loading"
            :saving="state.saving"
            :conflict="state.conflict"
            :full="state.draft.length >= 100"
            @add="add()"
            @save="save"
            @cancel="cancel"
          />
          <button v-if="state.snapshot && !state.editing && state.canManagePhotos" class="programme-edit-button" @click="edit">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path v-if="state.snapshot.rows.length" d="m4 16-1 5 5-1L19 9l-4-4zM13 7l4 4" />
              <path v-else d="M12 5v14M5 12h14" />
            </svg>
            {{ state.snapshot.rows.length ? 'Edit outline' : 'Add outline' }}
          </button>
        </div>
        <p v-if="state.localStatus" role="status">
          {{ state.localStatus }}
          <button v-if="state.canManagePhotos && state.localStatus === localDraftConflict" type="button" @click="replaceOtherLocalDraft(year)">Replace the other local draft with this one</button>
        </p>
        <p v-if="state.loading && !state.snapshot">Loading programme…</p>
        <div v-if="state.error" role="alert" class="programme-error">
          {{ state.error }}
          <button v-if="!state.snapshot" @click="load(year)">Try again</button>
        </div>
        <template v-if="state.snapshot">
          <div v-if="state.editing && state.canManagePhotos" ref="editor" class="programme-editor" @focusin="onEditorFocus">
            <div class="programme-rows">
              <fieldset v-for="(row, index) in state.draft" :key="`${year}-${row.id}`" class="programme-row" :data-programme-row="row.id" :class="{ 'programme-row--mobile-collapsed': mobileEditingRows.get(year) !== row.id }" :disabled="state.saving || state.loading">
                <legend class="sr-only">Session {{ index + 1 }}</legend>
                <button
                  type="button"
                  class="programme-mobile-toggle"
                  :aria-expanded="mobileEditingRows.get(year) === row.id"
                  :aria-controls="`programme-mobile-body-${year}-${row.id}`"
                  @click="toggleMobileRow(row.id)"
                >
                  <span>
                    <strong>{{ row.title || 'Untitled session' }}</strong>
                    <small>{{ row.time || 'Time not set' }}</small>
                  </span>
                  <span>{{ mobileEditingRows.get(year) === row.id ? 'Done' : 'Edit' }}</span>
                </button>
                <div :id="`programme-mobile-body-${year}-${row.id}`" class="programme-mobile-body">
                  <div class="programme-grid">
                    <div class="programme-time-field">
                      <span>Time</span>
                      <ProgrammeTimePicker v-model="row.time" :previous-time="state.draft[index - 1]?.time" :disabled="state.saving || state.loading" />
                    </div>
                    <label>
                      Title
                      <input v-model="row.title" :data-row-title="row.id" class="app-form-control" maxlength="200" required />
                    </label>
                    <div class="programme-type-field">
                      <span>Type</span>
                      <AppDropdown v-model="row.type" aria-label="Type" :options="options" :disabled="state.saving || state.loading" trigger-class="!px-2" />
                    </div>
                    <div class="programme-row-actions" role="group" :aria-label="`Session ${index + 1} actions`">
                      <button type="button" :disabled="index === 0" :aria-label="`Move ${row.title || `session ${index + 1}`} up`" title="Move up" @click="move(index, -1)">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
                      </button>
                      <button type="button" :disabled="index === state.draft.length - 1" :aria-label="`Move ${row.title || `session ${index + 1}`} down`" title="Move down" @click="move(index, 1)">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
                      </button>
                      <button type="button" class="programme-remove" :disabled="state.conflict" :aria-label="`Remove ${row.title || `session ${index + 1}`}`" title="Remove" @click="requestRemoval(row.id)">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v6M14 11v6" /></svg>
                      </button>
                    </div>
                  </div>
                  <button type="button" class="programme-details-toggle" :aria-expanded="isExpanded(row.id)" :aria-controls="`programme-details-${year}-${row.id}`" @click="toggleDetails(row.id)">
                    <svg viewBox="0 0 24 24" aria-hidden="true" :class="{ 'is-expanded': isExpanded(row.id) }"><path d="m9 6 6 6-6 6" /></svg>
                    <span class="programme-details-label">{{ isExpanded(row.id) ? 'Hide details' : 'Description and resource' }}</span>
                    <span v-if="!isExpanded(row.id) && (row.description || row.resourceUrl)" class="programme-preview">{{ row.description || row.resourceTitle || row.resourceUrl }}</span>
                  </button>
                  <div :id="`programme-details-${year}-${row.id}`" v-show="isExpanded(row.id)" class="programme-details">
                    <div class="programme-speakers">
                      <AppMultiSelectDropdown
                        :model-value="row.speakerProposalIds"
                        :options="[...state.proposals.map((proposal) => ({ value: proposal.id, label: `${proposal.name} · ${proposal.title}` })), ...row.speakerProposalIds.filter((id) => !state?.proposals.some((proposal) => proposal.id === id)).map((id) => ({ value: id, label: `Unavailable proposal (${id})` }))]"
                        label="Accepted speaker proposals"
                        placeholder="No speakers selected"
                        :disabled="state.speakersLoading || !!state.speakersError || !state.canManagePhotos"
                        teleport
                        @update:model-value="row.speakerProposalIds = $event.map(String)"
                      />
                      <p class="programme-help">{{ state.canManagePhotos ? 'Select one or more proposals, or leave empty. Copying proposal text is optional.' : 'Speaker links can be changed by someone with programme management access.' }}</p>
                      <p v-if="state.speakersLoading" class="programme-help">Loading accepted proposals…</p>
                      <p v-else-if="state.speakersError" role="alert" class="programme-error">{{ state.speakersError }} <button type="button" @click="loadSpeakers(year)">Try again</button></p>
                      <p v-else-if="!state.proposals.length" class="programme-help">No accepted proposals for this conference yet.</p>
                      <p v-if="!state.speakersLoading && !state.speakersError && row.speakerProposalIds.some((id) => !state?.proposals.some((proposal) => proposal.id === id))" class="programme-error">A linked proposal is no longer available. This speaker is hidden from the public programme. You can keep editing the schedule.</p>
                      <div v-for="proposal in state.proposals.filter((item) => row.speakerProposalIds.includes(item.id))" :key="proposal.id" class="programme-speaker">
                        <img v-if="proposal.photoUrl" :src="proposal.photoUrl" :alt="`Photo of ${proposal.name}`" class="programme-photo" />
                        <div class="programme-speaker-copy">
                          <strong>{{ proposal.name }}</strong>
                          <span>{{ proposal.title }}</span>
                          <div class="programme-speaker-actions">
                            <button type="button" @click="copyProposal(row, proposal)">Copy title and description</button>
                            <label v-if="state.canManagePhotos" class="programme-photo-action">{{ proposal.photoUrl ? 'Replace photo' : 'Upload photo' }}<input type="file" accept="image/avif,image/jpeg,image/png,image/webp" :disabled="!!state.photoBusy" @change="updatePhoto(proposal, $event)" /></label>
                            <button v-if="proposal.photoUrl && state.canManagePhotos" type="button" :disabled="!!state.photoBusy" @click="requestPhotoRemoval(row, proposal)">Remove photo</button>
                          </div>
                        </div>
                      </div>
                      <p v-if="state.photoBusy" class="programme-help">Updating photo…</p>
                      <p v-if="state.photoError" role="alert" class="programme-error">{{ state.photoError }}</p>
                      <p v-if="row.speakerProposalIds.length" class="programme-help">Photo changes save immediately for this speaker across sessions. Use AVIF, JPEG, PNG or WebP, up to 5 MB.</p>
                    </div>
                    <label class="programme-description">
                      Description
                      <textarea v-model="row.description" data-programme-description class="app-form-control" maxlength="2000" rows="2" @input="suggestions.delete(suggestionKey(row.id))" />
                    </label>
                    <p v-if="row.description.length > 2000" class="programme-error programme-description">Description: {{ row.description.length }} of 2,000 characters. Shorten it or use a suggested summary before saving.</p>
                    <div class="programme-summary">
                      <button type="button" :disabled="!row.description.trim()" @click="suggestions.set(suggestionKey(row.id), suggestProgrammeSummary(row.description))">Suggest summary</button>
                      <p class="programme-help">Drafted from your description on this device. Review the extract before using it.</p>
                      <template v-if="suggestions.has(suggestionKey(row.id))">
                        <label>Suggested summary
                          <textarea :value="suggestions.get(suggestionKey(row.id))" class="app-form-control" rows="3" maxlength="2000" @input="suggestions.set(suggestionKey(row.id), ($event.target as HTMLTextAreaElement).value)" />
                        </label>
                        <button type="button" @click="row.description = suggestions.get(suggestionKey(row.id)) || ''; suggestions.delete(suggestionKey(row.id))">Use summary</button>
                        <button type="button" @click="suggestions.delete(suggestionKey(row.id))">Dismiss</button>
                      </template>
                    </div>
                    <label>
                      Resource title
                      <input v-model="row.resourceTitle" data-programme-resource-title class="app-form-control" maxlength="200" />
                    </label>
                    <label>
                      Resource URL
                      <input v-model="row.resourceUrl" :data-resource-url="row.id" class="app-form-control" type="url" maxlength="2048" placeholder="https://" />
                    </label>
                  </div>
                </div>
              </fieldset>
            </div>
            <p v-if="state.error" class="programme-error">{{ state.error }}</p>
            <div v-if="state.conflict">
              <p>The server version changed since this draft started. Your draft is above; review the latest version below before choosing.</p>
              <button v-if="!state.latestReady" class="programme-button" :disabled="state.loading" @click="load(year)">Retry loading server outline</button>
              <div v-for="row in state.latestReady ? state.snapshot.rows : []" :key="row.id">
                <strong>{{ row.time }} · {{ row.title }}</strong>
                <p>{{ row.description }}</p>
                <p>{{ row.type }} · {{ row.lead }} · {{ row.resourceTitle }} {{ row.resourceUrl }}</p>
                <p v-if="row.speakerProposalIds?.length">Speakers: {{ row.speakerProposalIds.join(', ') }}</p>
              </div>
              <button class="programme-button" :disabled="state.loading || state.saving || !state.latestReady" @click="keepDraft(year)">Keep my draft and overwrite on save</button>
              <button class="programme-button" :disabled="state.loading || state.saving || !state.latestReady" @click="useLatest(year)">Discard draft and use server outline</button>
            </div>
          </div>
          <div v-else-if="state.snapshot.rows.length" class="programme-list">
            <article v-for="row in state.snapshot.rows" :key="row.id" class="programme-display">
              <span class="programme-time">{{ row.time }}</span>
              <div class="programme-copy">
                <h2>{{ row.title }}</h2>
                <p v-if="row.description">{{ row.description }}</p>
                <div v-if="row.speakerProposalIds?.length" class="programme-display-speakers">
                  <template v-for="id in row.speakerProposalIds" :key="id">
                    <span v-if="state.proposals.find((proposal) => proposal.id === id)" class="programme-display-speaker">
                      <img v-if="state.proposals.find((proposal) => proposal.id === id)?.photoUrl" :src="state.proposals.find((proposal) => proposal.id === id)?.photoUrl || undefined" alt="" />
                      {{ state.proposals.find((proposal) => proposal.id === id)?.name }}
                    </span>
                    <span v-else-if="!state.speakersLoading" class="programme-display-speaker">{{ state.speakersError ? 'Speakers unavailable' : 'Unavailable proposal' }}</span>
                  </template>
                </div>
                <a v-if="row.resourceUrl" :href="row.resourceUrl" target="_blank" rel="noopener noreferrer">{{ row.resourceTitle || 'Open resource' }}</a>
              </div>
              <span class="programme-type">{{ options.find((option) => option.value === row.type)?.label }}</span>
            </article>
          </div>
          <p v-else>No programme outline yet.</p>
        </template>
      </section>
      <ConfirmDialog
        :open="pendingCopy !== null"
        title="Replace session text?"
        message="Replace this session title and description with the proposal? Your current draft text will be lost."
        confirm-label="Replace text"
        mobile-sheet
        @cancel="pendingCopy = null"
        @confirm="confirmCopy"
      />
      <ConfirmDialog
        :open="pendingPhotoRemoval !== null"
        title="Remove speaker photo?"
        :message="`Remove the photo for ${pendingPhotoRemoval?.proposal.name ?? 'this speaker'}? This applies wherever the speaker appears.`"
        confirm-label="Remove photo"
        danger
        mobile-sheet
        @cancel="pendingPhotoRemoval = null"
        @confirm="confirmPhotoRemoval"
      />
      <ConfirmDialog
        :open="pendingDeletion !== null"
        title="Remove session?"
        :message="`Remove “${pendingTitle}” from the draft? Save outline to apply this change.`"
        confirm-label="Remove session"
        danger
        mobile-sheet
        @cancel="pendingDeletion = null"
        @confirm="confirmRemoval"
      />
    </div>
  </div>
</template>

<style scoped>
:deep(.annual-conference-nav-shell:has(form)) {
  position: relative;
  top: auto;
}

.programme {
  padding: 24px 0 80px;
}

.programme-heading {
  position: sticky;
  top: var(--app-header-fixed-offset);
  z-index: 30;
  background: #f5f2e8;
  padding: 12px 0;
  display: flex;
  justify-content: space-between;
  align-items: end;
  gap: 16px;
  margin-bottom: 24px;
}

.programme-heading h1 {
  font-size: 2rem;
  font-weight: 800;
}

.programme-heading p {
  color: #555;
}

.programme-editor, .programme-rows, .programme-list {
  display: grid;
  gap: 10px;
}

.programme-editor {
  gap: 18px;
}

.programme-row, .programme-display {
  min-width: 0;
  padding: 12px 16px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #fff;
}

.programme-mobile-toggle { display: none; }

.programme-grid {
  display: grid;
  grid-template-columns: minmax(155px, .8fr) minmax(180px, 2fr) minmax(150px, 1fr) auto;
  align-items: end;
  gap: 10px;
}

.programme-grid label, .programme-time-field, .programme-type-field, .programme-details label {
  display: grid;
  gap: 5px;
  min-width: 0;
  font-size: 14px;
  font-weight: 700;
}

.programme-row-actions {
  display: flex;
  gap: 2px;
}

.programme-row-actions button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 1px solid #e0ddd4;
  border-radius: 6px;
  font-size: 18px;
}

.programme-row-actions svg, .programme-details-toggle svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.programme-row-actions .programme-remove {
  border-color: hsl(var(--destructive) / .35);
  color: hsl(var(--destructive));
}

@media (hover: hover) and (pointer: fine) {
  .programme-row-actions .programme-remove:not(:disabled):hover {
    background: hsl(var(--destructive) / .08);
  }
}

.programme-row-actions button:disabled {
  opacity: .4;
}

.programme-details-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 44px;
  color: #555;
  font-size: 14px;
  font-weight: 700;
  text-align: left;
}

.programme-details-toggle svg {
  flex: none;
  transition: transform 150ms cubic-bezier(.4, 0, .2, 1);
}

.programme-details-toggle svg.is-expanded {
  transform: rotate(90deg);
}

@media (hover: hover) and (pointer: fine) {
  .programme-details-toggle:enabled:hover:not(:focus-visible) .programme-details-label {
    text-decoration: underline;
    text-underline-offset: .2em;
  }
}

.programme-details-label {
  flex: none;
}

.programme-preview {
  min-width: 0;
  overflow: hidden;
  color: #777;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.programme-details {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 4px 0 6px;
}

.programme-speakers, .programme-summary {
  grid-column: 1 / -1;
  min-width: 0;
}

.programme-help {
  margin: 5px 0;
  color: #555;
  font-size: 14px;
  font-weight: 400;
}

.programme-speaker {
  display: flex;
  gap: 12px;
  margin-top: 10px;
  padding: 10px;
  border: 1px solid #e0ddd4;
  border-radius: 6px;
}

.programme-photo {
  width: 56px;
  height: 56px;
  flex: none;
  border-radius: 6px;
  object-fit: cover;
}

.programme-speaker-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
  overflow-wrap: anywhere;
}

.programme-speaker-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
}

.programme-speaker-actions button, .programme-photo-action, .programme-summary button {
  min-height: 44px;
  color: #a00050;
  font-size: 14px;
  font-weight: 700;
  text-underline-offset: 2px;
}

:is(.programme-speaker-actions button, .programme-photo-action, .programme-summary button, .programme-copy a, .programme-error button) {
  border: 0;
  outline: none;
  box-shadow: none;
  text-decoration: none;
  text-underline-offset: 2px;
}

:is(.programme-speaker-actions button, .programme-summary button, .programme-copy a, .programme-error button):focus-visible,
.programme-photo-action:has(input:focus-visible) {
  background: #ffe1ef;
  color: #111;
}

@media (hover: hover) and (pointer: fine) {
  :is(.programme-speaker-actions button, .programme-summary button, .programme-error button):enabled:hover,
  .programme-photo-action:has(input:enabled):hover,
  .programme-copy a:hover {
    outline: none;
    text-decoration: underline;
  }
}

@media (forced-colors: active) {
  :is(.programme-speaker-actions button, .programme-summary button, .programme-copy a, .programme-error button):focus-visible,
  .programme-photo-action:has(input:focus-visible) {
    outline: 2px solid Highlight;
    outline-offset: 2px;
  }
}

.programme-speaker-actions .programme-photo-action {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
}

.programme-photo-action input {
  width: 1px;
  height: 1px;
  overflow: hidden;
  position: absolute;
  clip-path: inset(50%);
}

.programme-summary button + button {
  margin-left: 16px;
}

.programme-description {
  grid-column: 1 / -1;
}

.programme-edit-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 44px;
  padding: 8px 14px;
  border: 1px solid #d8d4ca;
  border-radius: 6px;
  background: #fff;
  font-size: 15px;
  font-weight: 600;
}

.programme-edit-button svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) and (pointer: fine) {
  .programme-edit-button:hover {
    border-color: #aaa59a;
    background: #fefce8;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .programme-edit-button:active {
    transform: scale(.97);
  }
}

.programme-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 14px;
  border: 1px solid #111;
  border-radius: 6px;
  background: #f5e642;
  font-weight: 700;
}

.programme-button svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.programme-display {
  display: grid;
  grid-template-columns: 165px minmax(0, 1fr) auto;
  align-items: start;
  gap: 16px;
}

.programme-time {
  color: #555;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.programme-copy {
  min-width: 0;
}

.programme-copy h2 {
  font-weight: 700;
  overflow-wrap: anywhere;
}

.programme-copy p {
  color: #555;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.programme-display-speakers {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 8px;
}

.programme-display-speaker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #555;
  font-size: 14px;
}

.programme-display-speaker img {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  object-fit: cover;
}

.programme-copy a {
  color: #c80d68;
  overflow-wrap: anywhere;
}

.programme-type {
  padding: 3px 8px;
  border-radius: 6px;
  background: #f5f2e8;
  color: #555;
  font-size: 13px;
  font-weight: 700;
}

.programme-error {
  color: #a00035;
  margin-bottom: 16px;
}

@media (min-width: 768px) {
  .programme-heading {
    top: calc(var(--organizer-breadcrumb-height, 0px) + var(--programme-nav-height, 0px));
  }
}

@media (max-width: 900px) {
  .programme-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}

@media (max-width: 767px) {
  .programme-heading {
    align-items: start;
    flex-direction: column;
    gap: 8px;
  }

  .programme-heading h1 {
    font-size: 1.5rem;
  }

  .programme-heading p:not(.editorial-eyebrow) {
    font-size: 14px;
  }

  .programme-mobile-toggle {
    display: flex;
    width: 100%;
    min-height: 44px;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    text-align: left;
  }
  .programme-mobile-toggle > span:first-child {
    display: grid;
    min-width: 0;
    gap: 2px;
  }
  .programme-mobile-toggle strong {
    overflow-wrap: anywhere;
  }
  .programme-mobile-toggle small {
    color: #555;
    font-size: 13px;
  }
  .programme-mobile-toggle > span:last-child {
    color: #b10d62;
    font-weight: 700;
  }
  .programme-mobile-toggle:focus-visible {
    outline: 2px solid #e8117f;
    outline-offset: 2px;
  }
  .programme-row--mobile-collapsed .programme-mobile-body {
    display: none;
  }
  .programme-mobile-body {
    padding-top: 12px;
  }
  .programme-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .programme-grid > :nth-child(2) {
    order: -1;
  }

  .programme-row-actions {
    grid-column: 1 / -1;
  }

  .programme-preview {
    display: none;
  }

  .programme-details {
    grid-template-columns: minmax(0, 1fr);
  }

  .programme-description {
    grid-column: auto;
  }

  .programme-display {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 12px;
  }

  .programme-time {
    grid-column: 1 / -1;
  }
}

@media (max-width: 360px) {
  .programme-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .programme-grid > :nth-child(1),
  .programme-grid > :nth-child(2),
  .programme-grid > :nth-child(3) {
    grid-column: 1;
    grid-row: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .programme-details-toggle svg {
    transition: none;
  }
}
</style>
