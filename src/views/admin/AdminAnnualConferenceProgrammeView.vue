<script setup lang="ts">
import { protectedFetch } from '@/src/lib/admin-session-signal';
import { useQuery } from '@tanstack/vue-query';
import { z } from 'zod';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type ComponentPublicInstance } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import AppMultiSelectDropdown from '@/src/components/AppMultiSelectDropdown.vue';
import ProgrammeEditorActions from '@/src/components/ProgrammeEditorActions.vue';
import ConfirmDialog from '@/src/components/ui/ConfirmDialog.vue';
import ProgrammeTimePicker from '@/src/components/ui/ProgrammeTimePicker.vue';
import { fetchAdminSession, queryKeys } from '@/src/lib/api';
import {
  compressMeetupImageForUpload,
  HEADSHOT_DIRECT_UPLOAD_MAX_BYTES,
  HEADSHOT_MAX_EDGE,
  HEADSHOT_TARGET_MAX_BYTES,
  validateMeetupImageFile,
} from '@/src/lib/meetup-media-client';
import { pendingDraftMatches, pendingMatches, pendingServerMatches, readOutlineDraft, removeOutlineDraft, writeOutlineDraft } from '@/src/lib/outline-draft';
import { notify } from '@/src/lib/notify';
import { suggestProgrammeSummary } from '@/src/lib/programme-summary';
import { TRACK_ROOMS, buildProgrammeTableSlots, parseProgrammeTable, programmeRoomTracks, reorderProgrammeSlots, rowsFromProgrammeSlots, roomConflictsWithSlot, roomLabel, rowRoom, type ProgrammeTableSlot, type TrackRoom } from '@/src/lib/programme-schedule';
import {
  isPanelProgrammeType,
  isSponsorProgrammeType,
  orderPanelParticipants,
  panelParticipantRoleLabels,
  panelParticipantRoles,
  programmePartners,
  programmeRoomLabels,
  programmeRooms,
  programmeSaveSchema,
  programmeSponsorIdSchema,
  programmeTypes,
  type PanelParticipant,
  type PanelParticipantRole,
  type ProgrammePartnerId,
  type ProgrammeRoom,
  type ProgrammeRow,
  type ProgrammeSnapshot,
} from '@/lib/annual-conference-programme';

const options = [
  { value: 'keynote', label: 'Keynote' },
  { value: 'talk', label: 'Talk' },
  { value: 'product_demo', label: 'Product demo' },
  { value: 'system_design', label: 'System design' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'panel', label: 'Panel' },
  { value: 'open_discussion', label: 'Open discussion' },
  { value: 'sponsor_spotlight', label: 'Sponsor' },
  { value: 'networking', label: 'Networking' },
  { value: 'break', label: 'Break' },
];

const panelRoleOptions = [
  { value: 'moderator', label: 'Moderator' },
  { value: 'panelist', label: 'Panelist' },
];

type SpeakerProposal = {
  id: string;
  speakerId: string;
  source?: 'cfp' | 'direct';
  category?: 'speaker' | 'moderator' | 'panelist';
  name: string;
  title: string;
  description: string;
  photoUrl: string | null;
};
type ProgrammePartnerOption = { id: string; name: string; category: string };
type State = {
  canManagePhotos: boolean;
  proposals: SpeakerProposal[];
  sponsors: ProgrammePartnerOption[];
  sponsorsLoaded: boolean;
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

const draftPanelParticipantSchema = z.object({
  id: z.string(),
  role: z.enum(panelParticipantRoles),
  name: z.string(),
  proposalId: z.string(),
}).strict();

const rowSchema = z.object({
  id: z.string(),
  time: z.string(),
  slotId: z.string().uuid().optional(),
  room: z.enum(programmeRooms).optional(),
  speaker: z.string().optional(),
  title: z.string(),
  type: z.enum(programmeTypes),
  lead: z.string(),
  description: z.string(),
  resourceTitle: z.string(),
  resourceUrl: z.string(),
  speakerProposalIds: z.array(z.string()),
  sponsorIds: z.array(programmeSponsorIdSchema).optional(),
  panelParticipants: z.array(draftPanelParticipantSchema).optional(),
}).strict();
const draftSchema = z.array(rowSchema).max(100);
const lastPersisted = new Map<string, string>();
const visits = new Map<string, number>();
const states = reactive(new Map<string, State>());
const activeDetailRowId = ref<string | null>(null);
const detailsPanel = ref<HTMLElement | null>(null);
let detailsTrigger: HTMLElement | null = null;
const mobileEditingRows = reactive(new Map<string, string>());
const editor = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const annualConferenceNav = ref<ComponentPublicInstance | null>(null);
const navHeight = ref(0);
const headingHeight = ref(0);
let headingObserver: ResizeObserver | undefined;
let navObserver: ResizeObserver | undefined;
let photoVersion = 0;
let active = true;

function measureNavigation() {
  const element = annualConferenceNav.value?.$el;

  navHeight.value = element instanceof HTMLElement && getComputedStyle(element).position === 'sticky'
    ? element.getBoundingClientRect().height
    : 0;
}

function syncTitleHeights() {
  if (!editor.value) return;
  for (const field of editor.value.querySelectorAll<HTMLTextAreaElement>('textarea.programme-inline-title')) {
    field.style.height = 'auto';
    field.style.height = `${Math.max(28, field.scrollHeight)}px`;
  }
}

onMounted(() => {
  const element = annualConferenceNav.value?.$el;

  if (element instanceof HTMLElement) {
    navObserver = new ResizeObserver(measureNavigation);
    navObserver.observe(element);
    measureNavigation();
  }
  if (heading.value) {
    headingObserver = new ResizeObserver(() => {
      headingHeight.value = heading.value?.getBoundingClientRect().height ?? 0;
    });
    headingObserver.observe(heading.value);
    headingHeight.value = heading.value.getBoundingClientRect().height;
  }
  window.addEventListener('resize', measureNavigation);
  window.addEventListener('resize', syncTitleHeights);
});

onBeforeUnmount(() => {
  active = false;
  navObserver?.disconnect();
  headingObserver?.disconnect();
  window.removeEventListener('resize', measureNavigation);
  window.removeEventListener('resize', syncTitleHeights);
});

const pendingDeletion = ref<{ year: string; rowId: string } | null>(null);
const pendingSlotDeletion = ref<{ year: string; rowIds: string[]; displayTime: string } | null>(null);
const pendingCopy = ref<{ year: string; row: ProgrammeRow; proposal: SpeakerProposal; title: string; description: string } | null>(null);
const pendingPhotoRemoval = ref<{ year: string; row: ProgrammeRow; proposal: SpeakerProposal; photoUrl: string } | null>(null);
const importOpen = ref(false);
const importText = ref('');
const importPreview = computed(() => parseProgrammeTable(importText.value));

function clearPendingActions() {
  pendingDeletion.value = null;
  pendingSlotDeletion.value = null;
  pendingCopy.value = null;
  pendingPhotoRemoval.value = null;
  activeDetailRowId.value = null;
}

const route = useRoute();
const year = computed(() => String(route.params.year));
const state = computed(() => states.get(year.value));
const readSlots = computed(() => buildProgrammeTableSlots(state.value?.snapshot?.rows ?? []));
const editSlots = computed(() => buildProgrammeTableSlots(state.value?.draft ?? []));
const activeDetailRow = computed(() => {
  const id = activeDetailRowId.value;
  const current = state.value;

  if (!id || !current?.editing) return null;

  return current.draft.find((row) => row.id === id) ?? null;
});
const roomOptions = computed(() => {
  const row = activeDetailRow.value;
  const slot = row && editSlots.value.find((item) => item.rows.some((itemRow) => itemRow.id === row.id));

  return programmeRooms.map((value) => ({
    value,
    label: programmeRoomLabels[value],
    disabled: Boolean(row && slot && roomConflictsWithSlot(value, row, slot)),
  }));
});
const typeLabel = (type: ProgrammeRow['type']) => options.find((option) => option.value === type)?.label ?? type;
const activePartners = computed<ProgrammePartnerOption[]>(() => state.value?.sponsorsLoaded ? state.value.sponsors : [...programmePartners]);
const partnerOptions = computed(() => activePartners.value.map((partner) => ({ value: partner.id, label: `${partner.name} · ${partner.category}` })));
const isSponsorRow = (row: ProgrammeRow) => isSponsorProgrammeType(row.type);
const isPanelRow = (row: ProgrammeRow) => isPanelProgrammeType(row.type);
const sessionSponsors = (row: ProgrammeRow) => isSponsorRow(row) ? (row.sponsorIds ?? []).map((id) => activePartners.value.find((item) => item.id === id) ?? programmePartners.find((item) => item.id === id) ?? { id, name: id, category: 'Partner' }) : [];
const sessionProposals = (row: ProgrammeRow) => (row.speakerProposalIds ?? []).map((id) => ({ id, proposal: state.value?.proposals.find((item) => item.id === id) }));

function participantInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => /[a-z0-9]/i.test(part));

  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function proposalCategoryLabel(proposal: SpeakerProposal): string {
  if (proposal.category === 'moderator') return 'Moderator';
  if (proposal.category === 'panelist') return 'Panelist';

  return proposal.source === 'direct' ? 'Invited speaker' : 'Speaker';
}

function proposalOptionLabel(proposal: SpeakerProposal): string {
  const category = proposalCategoryLabel(proposal);
  const title = proposal.title.trim();

  if (!title || title.toLowerCase() === category.toLowerCase()) {
    return `${proposal.name} · ${category}`;
  }

  return `${proposal.name} · ${category} · ${title}`;
}

function panelProposalOptionLabel(proposal: SpeakerProposal): string {
  return `${proposal.name} · ${proposalCategoryLabel(proposal)}`;
}

function panelParticipantPreviewPhotoUrl(participant: PanelParticipant): string | null {
  return state.value?.proposals.find((item) => item.id === participant.proposalId)?.photoUrl ?? null;
}

type ResolvedPanelParticipant = {
  id: string;
  role: PanelParticipantRole;
  roleLabel: string;
  name: string;
  photoUrl: string | null;
  profileUrl: string;
  proposal?: SpeakerProposal;
  unavailableProposal: boolean;
};

function sessionPanelParticipants(row: ProgrammeRow): ResolvedPanelParticipant[] {
  if (!isPanelRow(row)) return [];

  if (row.panelParticipants?.length) {
    return orderPanelParticipants(row.panelParticipants).map((item) => {
      const proposal = state.value?.proposals.find((candidate) => candidate.id === item.proposalId);

      return {
        id: item.id,
        role: item.role,
        roleLabel: panelParticipantRoleLabels[item.role],
        name: proposal?.name ?? item.name,
        photoUrl: panelParticipantPreviewPhotoUrl(item),
        profileUrl: '',
        proposal,
        unavailableProposal: !proposal,
      };
    });
  }

  if (row.speakerProposalIds?.length) {
    return sessionProposals(row).map((entry) => ({
      id: entry.id,
      role: 'panelist',
      roleLabel: panelParticipantRoleLabels.panelist,
      name: entry.proposal?.name ?? 'Unavailable speaker',
      photoUrl: entry.proposal?.photoUrl ?? null,
      profileUrl: '',
      proposal: entry.proposal,
      unavailableProposal: !entry.proposal,
    }));
  }

  return [];
}

const availablePanelProposalOptions = computed(() => {
  const row = activeDetailRow.value;
  const current = state.value;

  if (!row || !current) return [];
  const usedProposalIds = new Set((row.panelParticipants ?? []).map((item) => item.proposalId));
  const usedSpeakerIds = new Set(
    (row.panelParticipants ?? [])
      .map((item) => current.proposals.find((proposal) => proposal.id === item.proposalId)?.speakerId)
      .filter((speakerId): speakerId is string => Boolean(speakerId)),
  );
  const seenSpeakerIds = new Set<string>();
  const optionsList: Array<{ value: string; label: string; disabled: boolean }> = [];

  for (const proposal of current.proposals) {
    if (seenSpeakerIds.has(proposal.speakerId) && !usedProposalIds.has(proposal.id)) continue;
    seenSpeakerIds.add(proposal.speakerId);
    optionsList.push({
      value: proposal.id,
      label: panelProposalOptionLabel(proposal),
      disabled: usedProposalIds.has(proposal.id) || usedSpeakerIds.has(proposal.speakerId),
    });
  }

  return optionsList;
});

const hasDetails = (row: ProgrammeRow) => Boolean(
  row.description.trim()
  || row.resourceUrl.trim()
  || row.speakerProposalIds.length
  || (isPanelRow(row) && row.panelParticipants?.length)
  || (isSponsorRow(row) && row.sponsorIds?.length),
);
const parallelCount = (slot: ProgrammeTableSlot) => slot.rows.length;
const hasTwoRoomSpan = (slot: ProgrammeTableSlot) => slot.cells.main_hall?.room === 'main_hall_room_2';
const visibleRooms = (slot: ProgrammeTableSlot) => TRACK_ROOMS.filter((room) => room !== 'room_2' || !hasTwoRoomSpan(slot));
const cellRoomLabel = (slot: ProgrammeTableSlot, room: TrackRoom) => roomLabel(slot.cells[room]?.room ?? room);
const slotMobileActive = (slot: ProgrammeTableSlot) => {
  const activeId = mobileEditingRows.get(year.value);

  return Boolean(activeId && slot.rows.some((row) => row.id === activeId));
};

const slotRemovalMessage = computed(() => {
  const slot = pendingSlotDeletion.value;

  if (!slot) return '';
  const count = slot.rowIds.length;

  return `Remove the ${slot.displayTime} time slot and its ${count} ${count === 1 ? 'session' : 'sessions'} from the draft? Save outline to apply this change.`;
});

const pendingTitle = computed(() => {
  const pending = pendingDeletion.value;
  const title = pending && states.get(pending.year)?.draft.find((row) => row.id === pending.rowId)?.title.trim();

  return title || 'Untitled session';
});
const copy = (rows: ProgrammeRow[]) => rows.map((row) => ({
  ...row,
  speakerProposalIds: [...(row.speakerProposalIds ?? [])],
  sponsorIds: [...(row.sponsorIds ?? [])],
  ...(row.panelParticipants ? { panelParticipants: row.panelParticipants.map((item) => ({ ...item })) } : {}),
}));
const suggestions = reactive(new Map<string, string>());
const suggestionKey = (rowId: string) => `${year.value}:${rowId}`;

watch(() => [state.value?.editing, state.value?.draft.length], () => {
  if (state.value?.editing) void nextTick(syncTitleHeights);
});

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
    for (const draftRow of current.draft) {
      if (!draftRow.panelParticipants?.length) continue;

      for (const participant of draftRow.panelParticipants) {
        if (!participant.proposalId) continue;
        const matched = current.proposals.find((item) => item.id === participant.proposalId);

        if (matched && participant.name !== matched.name) participant.name = matched.name;
      }
    }
    if (Array.isArray(result.sponsors)) {
      current.sponsors = result.sponsors;
      current.sponsorsLoaded = true;
    }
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
  if (!row.speaker?.trim()) row.speaker = proposal.name;
  suggestions.delete(suggestionKey(row.id));
  void nextTick(syncTitleHeights);
}

function copyProposal(row: ProgrammeRow, proposal: SpeakerProposal) {
  if (row.title.trim() || row.description.trim()) {
    pendingCopy.value = { year: year.value, row, proposal, title: row.title, description: row.description };

    return;
  }
  applyProposal(row, proposal);
}

const rowHasProposal = (row: ProgrammeRow, proposalId: string) =>
  row.speakerProposalIds.includes(proposalId)
  || Boolean(row.panelParticipants?.some((item) => item.proposalId === proposalId));

function pendingActionIsValid(target: string, row: ProgrammeRow, proposal: SpeakerProposal) {
  const current = states.get(target);

  return target === year.value && !!current && current.editing && !current.loading && !current.saving
    && current.draft.includes(row) && current.proposals.includes(proposal) && rowHasProposal(row, proposal.id);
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

function ensurePanelParticipantsSeeded(row: ProgrammeRow) {
  if (!isPanelRow(row)) return;
  if (!row.panelParticipants) row.panelParticipants = [];
  if (!row.speakerProposalIds.length) return;

  const existingProposals = new Set(row.panelParticipants.flatMap((item) => item.proposalId ? [item.proposalId] : []));

  for (const proposalId of row.speakerProposalIds) {
    if (existingProposals.has(proposalId) || row.panelParticipants.length >= 16) continue;
    const proposal = state.value?.proposals.find((item) => item.id === proposalId);

    row.panelParticipants.push({
      id: crypto.randomUUID(),
      role: proposal?.category === 'moderator' ? 'moderator' : 'panelist',
      name: proposal?.name ?? 'Selected speaker',
      proposalId,
    });
    existingProposals.add(proposalId);
  }
  row.speakerProposalIds = [];
}

function onRowTypeChange(row: ProgrammeRow, value: string | number) {
  const nextType = value as ProgrammeRow['type'];
  const wasPanel = isPanelRow(row);

  row.type = nextType;
  if (isPanelProgrammeType(nextType)) {
    ensurePanelParticipantsSeeded(row);
  } else if (wasPanel && !row.speakerProposalIds.length && row.panelParticipants?.length) {
    const proposalIds = row.panelParticipants.flatMap((item) => item.proposalId ? [item.proposalId] : []);

    if (proposalIds.length) row.speakerProposalIds = [...new Set(proposalIds)];
  }
}

function addProposalPanelParticipant(row: ProgrammeRow, proposalIdValue: string | number) {
  const proposalId = String(proposalIdValue);
  const current = state.value;

  if (!proposalId || !current?.canManagePhotos) return;
  const proposal = current.proposals.find((item) => item.id === proposalId);

  if (!proposal) return;
  if (!row.panelParticipants) row.panelParticipants = [];
  if (row.panelParticipants.length >= 16) return;
  if (row.panelParticipants.some((item) => item.proposalId === proposal.id)) return;

  row.panelParticipants.push({
    id: crypto.randomUUID(),
    role: proposal.category === 'moderator' ? 'moderator' : 'panelist',
    name: proposal.name,
    proposalId: proposal.id,
  });
}

function removePanelParticipant(row: ProgrammeRow, participantId: string) {
  if (!row.panelParticipants) return;
  row.panelParticipants = row.panelParticipants.filter((item) => item.id !== participantId);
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
    let uploadFile = file;

    if (file) {
      const validation = validateMeetupImageFile(file);

      if (validation) throw new Error(validation);
      if (file.size > HEADSHOT_DIRECT_UPLOAD_MAX_BYTES) {
        const compressed = await compressMeetupImageForUpload(file, {
          maxEdge: HEADSHOT_MAX_EDGE,
          targetMaxBytes: HEADSHOT_TARGET_MAX_BYTES,
        });

        if (compressed.size < file.size || file.size > 5 * 1024 * 1024) {
          uploadFile = compressed;
        }
      }
    }
    const body = uploadFile ? new FormData() : undefined;

    if (uploadFile) body?.append('file', uploadFile);
    const response = await protectedFetch(`/api/annual-conference/${target}/programme/speakers/${proposal.speakerId}/photo`, { method: file ? 'PUT' : 'DELETE', credentials: 'include', body });
    const result = await response.json();

    if (!response.ok) throw new Error(result.error ?? 'Unable to update photo.');
    for (const item of current.proposals) {
      if (item.speakerId === proposal.speakerId) {
        if (!result.photoUrl) {
          item.photoUrl = null;
        } else {
          const nextUrl = new URL(result.photoUrl, window.location.origin);

          nextUrl.searchParams.set('updated', String(++photoVersion));
          item.photoUrl = result.photoUrl.startsWith('/')
            ? `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
            : nextUrl.toString();
        }
      }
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
    states.set(target, { canManagePhotos: false, proposals: [], sponsors: [...programmePartners], sponsorsLoaded: false, speakersLoading: false, speakersError: '', photoBusy: '', photoError: '', snapshot: null, draft: [], editing: false, loading: false, saving: false, error: '', conflict: false, latestReady: false, baseline: '', pending: null, localStatus: '', restoredFor: '', token: null });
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
  void nextTick(syncTitleHeights);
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

async function add(focus = true, initial?: Partial<ProgrammeRow>, insertAfterId?: string) {
  const current = state.value;

  if (!current || current.draft.length >= 100) return;
  const id = crypto.randomUUID();
  const nextRow: ProgrammeRow = {
    id,
    time: initial?.time ?? '',
    ...(initial?.slotId ? { slotId: initial.slotId } : {}),
    room: initial?.room ?? 'main_hall',
    ...(initial?.speaker ? { speaker: initial.speaker } : {}),
    title: initial?.title ?? '',
    type: initial?.type ?? 'talk',
    lead: initial?.lead ?? '',
    description: initial?.description ?? '',
    resourceTitle: initial?.resourceTitle ?? '',
    resourceUrl: initial?.resourceUrl ?? '',
    speakerProposalIds: initial?.speakerProposalIds ?? [],
    sponsorIds: initial?.sponsorIds ?? [],
  };

  mobileEditingRows.set(year.value, id);
  const afterIndex = insertAfterId ? current.draft.findIndex((item) => item.id === insertAfterId) : -1;

  if (afterIndex >= 0) {
    current.draft.splice(afterIndex + 1, 0, nextRow);
  } else {
    current.draft.push(nextRow);
  }
  await nextTick();
  syncTitleHeights();
  if (focus) focusEditorField(`[data-row-title="${id}"]`);
}

function addSessionInCell(slot: ProgrammeTableSlot, room: TrackRoom) {
  const anchor = slot.rows.at(-1)?.id;
  const slotId = slot.rows[0].slotId ?? crypto.randomUUID();

  for (const row of slot.rows) row.slotId = slotId;
  void add(true, { time: slot.time, room, type: 'talk', slotId }, anchor);
}

function addAllRoomsBreak() {
  void add(true, { time: '', room: 'all_rooms', type: 'break', title: '' });
}

async function addBreakoutSlot() {
  const current = state.value;

  if (!current || current.draft.length + 3 > 100) return;
  const rows = TRACK_ROOMS.map((room) => ({
    id: crypto.randomUUID(),
    time: '',
    room,
    title: '',
    type: 'talk' as const,
    lead: '',
    description: '',
    resourceTitle: '',
    resourceUrl: '',
    speakerProposalIds: [],
    sponsorIds: [],
  }));

  mobileEditingRows.set(year.value, rows[0].id);
  current.draft.push(...rows);
  await nextTick();
  syncTitleHeights();
  focusEditorField(`[data-row-title="${rows[0].id}"]`);
}

function updateSlotTime(slot: ProgrammeTableSlot, nextTime: string) {
  const time = nextTime.trim();
  const tracks = slot.rows.flatMap((row) => programmeRoomTracks(rowRoom(row)));
  const target = time && time.toUpperCase() !== 'TBD' && !slot.isAllRooms
    ? editSlots.value.find((other) => other.key !== slot.key && !other.isAllRooms && other.time.trim() === time &&
      other.rows.every((row) => programmeRoomTracks(rowRoom(row)).every((track) => !tracks.includes(track))))
    : undefined;
  const slotId = target?.rows[0].slotId ?? crypto.randomUUID();

  if (target) for (const row of target.rows) row.slotId = slotId;
  for (const row of slot.rows) {
    row.time = nextTime;
    row.slotId = slotId;
  }
}

function toggleAllRooms(slot: ProgrammeTableSlot) {
  const only = slot.rows[0];

  if (!only || slot.rows.length !== 1) return;
  only.room = rowRoom(only) === 'all_rooms' ? 'main_hall' : 'all_rooms';
  void nextTick(syncTitleHeights);
}

function toggleTwoRoomSpan(slot: ProgrammeTableSlot) {
  const row = slot.cells.main_hall;

  if (!row || (slot.cells.room_2 && !hasTwoRoomSpan(slot))) return;
  row.room = hasTwoRoomSpan(slot) ? 'main_hall' : 'main_hall_room_2';
  void nextTick(syncTitleHeights);
}

type SlotDrag = {
  pointerId: number;
  sourceKey: string;
  handle: HTMLElement;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  targetKey: string | null;
  after: boolean;
};

const slotDrag = ref<SlotDrag | null>(null);
let dragFrame = 0;

function cancelSlotDrag() {
  const drag = slotDrag.value;

  slotDrag.value = null;
  cancelAnimationFrame(dragFrame);
  if (drag?.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
}

function moveSlotTo(from: number, to: number) {
  const current = state.value;

  if (!current || from === to) return;
  const rows = reorderProgrammeSlots(editSlots.value, from, to);

  if (!rows) return;
  current.draft = rows;
}

function moveSlot(slotIndex: number, offset: number) {
  moveSlotTo(slotIndex, slotIndex + offset);
}

function updateDragTarget() {
  const drag = slotDrag.value;
  const table = editor.value?.querySelector<HTMLElement>('.programme-table--editing');

  if (!drag || !table || !drag.active) return;
  const hit = document.elementFromPoint(drag.x, drag.y)?.closest<HTMLElement>('[data-slot-key]');
  const validHit = hit && table.contains(hit) ? hit : null;

  drag.targetKey = validHit?.dataset.slotKey ?? null;
  if (validHit) {
    const rect = validHit.getBoundingClientRect();

    drag.after = drag.y >= rect.top + rect.height / 2;
  }
}

function dragScroll() {
  const drag = slotDrag.value;

  if (!drag?.active) return;
  const main = editor.value?.closest<HTMLElement>('.app-main');
  const useMain = main && getComputedStyle(main).overflowY !== 'visible' && main.scrollHeight > main.clientHeight;
  const rect = useMain ? main.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const headingBottom = heading.value?.getBoundingClientRect().bottom ?? rect.top;
  const tableHead = editor.value?.querySelector<HTMLElement>('.programme-table-head');
  const tableHeadRect = tableHead?.getBoundingClientRect();
  const pinnedHeadBottom = tableHead && tableHeadRect && getComputedStyle(tableHead).position === 'sticky' && tableHeadRect.top <= headingBottom + 1
    ? tableHeadRect.bottom : headingBottom;
  const visibleTop = Math.max(rect.top, pinnedHeadBottom);
  const delta = drag.y < visibleTop + 65 ? -12 : drag.y > rect.bottom - 65 ? 12 : 0;

  if (delta) {
    if (useMain) main.scrollBy({ top: delta, behavior: 'auto' });
    else window.scrollBy({ top: delta, behavior: 'auto' });
    updateDragTarget();
  }
  dragFrame = requestAnimationFrame(dragScroll);
}

function startSlotDrag(event: PointerEvent, slot: ProgrammeTableSlot) {
  if (event.button !== 0 || !state.value?.editing || state.value.saving || state.value.loading) return;
  const handle = event.currentTarget as HTMLElement;

  cancelSlotDrag();
  handle.setPointerCapture(event.pointerId);
  slotDrag.value = { pointerId: event.pointerId, sourceKey: slot.key, handle, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, active: false, targetKey: null, after: false };
}

function moveSlotDrag(event: PointerEvent) {
  const drag = slotDrag.value;

  if (!drag || event.pointerId !== drag.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.active && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) >= 5) {
    drag.active = true;
    dragFrame = requestAnimationFrame(dragScroll);
  }
  updateDragTarget();
}

function finishSlotDrag(event: PointerEvent) {
  const drag = slotDrag.value;

  if (!drag || event.pointerId !== drag.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  updateDragTarget();
  const slots = editSlots.value;
  const from = slots.findIndex((slot) => slot.key === drag.sourceKey);
  const target = slots.findIndex((slot) => slot.key === drag.targetKey);
  let to = target + (drag.after ? 1 : 0);

  if (from < to) to -= 1;
  const valid = drag.active && from >= 0 && target >= 0;

  const hadFocus = document.activeElement === drag.handle;

  cancelSlotDrag();
  if (valid) {
    moveSlotTo(from, to);
    if (hadFocus) {
      void nextTick(() => {
        if (!drag.handle.isConnected || document.activeElement === document.body) {
          const handle = editor.value?.querySelector<HTMLElement>(`[data-slot-key="${CSS.escape(drag.sourceKey)}"] .programme-drag-handle`);

          handle?.focus({ preventScroll: true });
        }
      });
    }
  }
}

function onDragKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && slotDrag.value) cancelSlotDrag();
}

watch(() => [year.value, state.value?.editing, state.value?.saving, state.value?.loading], cancelSlotDrag);
onMounted(() => window.addEventListener('keydown', onDragKeydown));
onBeforeUnmount(() => {
  cancelSlotDrag();
  window.removeEventListener('keydown', onDragKeydown);
});

function onTitleInput(row: ProgrammeRow, event: Event) {
  const target = event.target as HTMLTextAreaElement;
  const cleaned = target.value.replace(/\r?\n/g, ' ');

  if (target.value !== cleaned) target.value = cleaned;
  row.title = cleaned;
  target.style.height = 'auto';
  target.style.height = `${Math.max(28, target.scrollHeight)}px`;
}

function openImport() {
  const current = state.value;

  if (!current || !current.canManagePhotos) return;
  if (!current.editing) edit();
  importText.value = '';
  importOpen.value = true;
}

function applyImport(mode: 'replace' | 'append') {
  const current = state.value;
  const parsed = importPreview.value;

  if (!current || !parsed.length) return;
  const merged = mode === 'replace' ? parsed : [...current.draft, ...parsed];

  current.draft = merged.slice(0, 100);
  importOpen.value = false;
  importText.value = '';
  void nextTick(syncTitleHeights);
  if (merged.length > 100) {
    notify.info('Imported the first 100 sessions (maximum outline size).');
  } else {
    notify.success(`Loaded ${parsed.length} session${parsed.length === 1 ? '' : 's'} into your draft.`);
  }
}

function ensureEditorFocusVisible(field: HTMLElement) {
  const scrollContainer = field.closest<HTMLElement>('.app-main');
  let visibleTop = heading.value?.getBoundingClientRect().bottom ?? 0;
  const tableHead = editor.value?.querySelector<HTMLElement>('.programme-table-head');
  const headRect = tableHead?.getBoundingClientRect();

  if (tableHead && headRect && getComputedStyle(tableHead).position === 'sticky' && headRect.top <= visibleTop + 1 && headRect.bottom > visibleTop) {
    visibleTop = headRect.bottom;
  }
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
  const field = detailsPanel.value?.querySelector<HTMLElement>(selector)
    ?? editor.value?.querySelector<HTMLElement>(selector);

  if (!field) return;
  field.focus();
  if (editor.value?.contains(field)) ensureEditorFocusVisible(field);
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
  activeDetailRowId.value = null;
  current.editing = true;
  current.error = '';
  if (!current.draft.length) void add(false);
  else void nextTick(syncTitleHeights);
}

function cancel() {
  const current = state.value;

  if (!current) return;
  clearPendingActions();
  current.editing = false;
  activeDetailRowId.value = null;
  lastPersisted.delete(year.value);
  if (userId.value) removeOwnedDraft(userId.value, year.value, current.token);
  current.localStatus = '';
  for (const row of current.draft) suggestions.delete(`${year.value}:${row.id}`);
  current.conflict = false;
  current.error = '';
}

function toggleMobileRow(id: string) {
  if (mobileEditingRows.get(year.value) === id) mobileEditingRows.delete(year.value);
  else {
    mobileEditingRows.set(year.value, id);
    void nextTick(syncTitleHeights);
  }
}

async function toggleDetails(id: string) {
  if (activeDetailRowId.value === id) {
    closeDetails();

    return;
  }
  const targetRow = state.value?.draft.find((row) => row.id === id);

  if (targetRow && isPanelRow(targetRow)) ensurePanelParticipantsSeeded(targetRow);
  detailsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  activeDetailRowId.value = id;
  await nextTick();
  detailsPanel.value?.querySelector<HTMLElement>('button, input, textarea')?.focus();
}

function closeDetails(restoreFocus = true) {
  activeDetailRowId.value = null;
  if (restoreFocus) {
    const trigger = detailsTrigger;

    detailsTrigger = null;
    void nextTick(() => trigger?.focus());
  }
}

function isExpanded(id: string) {
  return activeDetailRowId.value === id;
}

function requestRemoval(rowId: string) {
  const current = state.value;

  if (!current || !current.editing || current.loading || current.saving || current.conflict) return;
  pendingDeletion.value = { year: year.value, rowId };
}

function requestSlotRemoval(slot: ProgrammeTableSlot) {
  const current = state.value;

  if (!current || !current.editing || current.loading || current.saving || current.conflict) return;
  cancelSlotDrag();
  pendingSlotDeletion.value = { year: year.value, rowIds: slot.rows.map((row) => row.id), displayTime: slot.displayTime };
}

async function confirmSlotRemoval() {
  const pending = pendingSlotDeletion.value;
  const current = pending ? states.get(pending.year) : undefined;

  if (!pending || !current || pending.year !== year.value || !current.editing || current.loading || current.saving || current.conflict) {
    pendingSlotDeletion.value = null;

    return;
  }
  const slots = editSlots.value;
  const ids = new Set(pending.rowIds);
  const index = slots.findIndex((slot) => slot.rows.length === ids.size && slot.rows.every((row) => ids.has(row.id)));

  if (index < 0) {
    pendingSlotDeletion.value = null;

    return;
  }
  const focusId = slots[index + 1]?.rows[0]?.id ?? slots[index - 1]?.rows[0]?.id;
  const survivingSlots = slots.filter((_, slotIndex) => slotIndex !== index);

  cancelSlotDrag();
  for (const id of ids) suggestions.delete(`${pending.year}:${id}`);
  if (activeDetailRowId.value && ids.has(activeDetailRowId.value)) closeDetails(false);
  if (ids.has(mobileEditingRows.get(pending.year) ?? '')) mobileEditingRows.delete(pending.year);
  current.draft = rowsFromProgrammeSlots(survivingSlots);
  pendingSlotDeletion.value = null;
  await nextTick();
  syncTitleHeights();
  if (year.value !== pending.year || !current.editing) return;
  const nextSlot = focusId && editSlots.value.find((slot) => slot.rows.some((row) => row.id === focusId));
  const focusTarget = nextSlot
    ? editor.value?.querySelector<HTMLElement>(`[data-slot-key="${CSS.escape(nextSlot.key)}"] .programme-drag-handle`)
    : heading.value?.querySelector<HTMLElement>('[aria-label="Outline actions"] button');

  focusTarget?.focus();
  if (nextSlot && focusTarget) ensureEditorFocusVisible(focusTarget);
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
  if (activeDetailRowId.value === pending.rowId) activeDetailRowId.value = null;
  const nextId = current.draft[Math.min(index, current.draft.length - 1)]?.id;

  pendingDeletion.value = null;
  await nextTick();
  syncTitleHeights();
  if (year.value !== pending.year) return;
  if (nextId) {
    mobileEditingRows.set(pending.year, nextId);
    await nextTick();
    focusEditorField(`[data-row-title="${nextId}"]`);
  } else {
    heading.value?.querySelector<HTMLButtonElement>('[aria-label="Outline actions"] button')?.focus();
  }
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
  const normalizedDraft = current.draft.map((row) => {
    const base: ProgrammeRow = isSponsorRow(row) ? { ...row } : { ...row, sponsorIds: undefined };

    if (!isPanelRow(base)) {
      delete base.panelParticipants;

      return base;
    }

    if (!base.panelParticipants?.length) {
      delete base.panelParticipants;

      return base;
    }

    return {
      ...base,
      speakerProposalIds: [],
      panelParticipants: orderPanelParticipants(base.panelParticipants.map((item) => {
        const proposal = current.proposals.find((candidate) => candidate.id === item.proposalId);

        return {
          id: item.id,
          role: item.role,
          name: proposal ? proposal.name : item.name.trim(),
          proposalId: item.proposalId,
        };
      })),
    };
  });
  const parsed = programmeSaveSchema.safeParse({ revision: current.snapshot?.revision, rows: normalizedDraft });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const index = typeof issue?.path[1] === 'number' ? issue.path[1] : -1;
    const field = String(issue?.path[2] ?? 'title');
    const invalidRow = current.draft[index];

    current.error = issue?.message ?? 'Check the programme rows.';
    if (invalidRow) {
      mobileEditingRows.set(target, invalidRow.id);
      if (['description', 'resourceTitle', 'resourceUrl', 'speakerProposalIds', 'sponsorIds', 'panelParticipants', 'room'].includes(field)) {
        activeDetailRowId.value = invalidRow.id;
      }
      if (year.value === target) {
        await nextTick();
        if (field === 'time') {
          const slot = editSlots.value.find((item) => item.rows.some((row) => row.id === invalidRow.id));

          if (slot) focusEditorField(`[data-slot-key="${slot.key}"] .programme-time-trigger`);
        } else if (field === 'panelParticipants') {
          focusEditorField('[data-panel-roster-picker] button');
        } else {
          const selectors: Record<string, string> = {
            type: '.programme-type-field button',
            description: '[data-programme-description]',
            resourceTitle: '[data-programme-resource-title]',
            resourceUrl: '[data-resource-url]',
          };
          const selector = selectors[field] ?? '[data-row-title]';

          if (['description', 'resourceTitle', 'resourceUrl'].includes(field)) focusEditorField(selector);
          else focusEditorField(`[data-programme-row="${invalidRow.id}"] ${selector}`);
        }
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
    activeDetailRowId.value = null;
    lastPersisted.delete(target);
    if (identity) removeOwnedDraft(identity, target, savedToken);
    current.localStatus = 'Saved to server.';
    for (const row of current.draft) suggestions.delete(`${target}:${row.id}`);
    current.draft = copy(current.snapshot.rows);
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
      <section v-if="state" class="programme" :style="{ '--programme-nav-height': `${navHeight}px`, '--programme-heading-height': `${headingHeight}px` }">
        <div ref="heading" class="programme-heading">
          <div>
            <p class="editorial-eyebrow">{{ year }} conference</p>
            <h1>Programme outline</h1>
            <p>Plan and preview the conference schedule across rooms.</p>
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

        <div v-if="state.localStatus || (state.editing && state.canManagePhotos)" class="programme-meta-bar">
          <p v-if="state.localStatus" role="status" class="programme-status">
            {{ state.localStatus }}
            <button v-if="state.canManagePhotos && state.localStatus === localDraftConflict" type="button" @click="replaceOtherLocalDraft(year)">Replace the other local draft with this one</button>
          </p>
          <span v-else class="programme-status-hint">Click any cell to edit in place, or add parallel sessions in Room 2 and Room 3.</span>
          <button
            v-if="state.editing && state.canManagePhotos"
            type="button"
            class="programme-paste-trigger"
            :disabled="state.saving || state.loading || state.conflict"
            @click="openImport"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6v3H9zM6 6h3M15 6h3v14H6V6" /></svg>
            Paste schedule table
          </button>
        </div>

        <div v-if="state.loading && !state.snapshot" class="programme-skeleton" role="status" aria-busy="true" aria-label="Loading programme">
          <span class="sr-only">Loading programme…</span>
          <div class="programme-table" aria-hidden="true">
            <div class="programme-table-head">
              <span>Time</span><span>Main Hall</span><span>Room 2</span><span>Room 3</span>
            </div>
            <div class="programme-slot">
              <div class="programme-slot-time"><span class="programme-skeleton-bone programme-skeleton-time" /></div>
              <div class="programme-slot-col programme-slot-col--two-room">
                <span class="programme-mobile-room-tag">Main Hall + Room 2</span>
                <div class="programme-skeleton-cell">
                  <span class="programme-skeleton-bone programme-skeleton-type" />
                  <span class="programme-skeleton-bone programme-skeleton-title" />
                  <span class="programme-skeleton-bone programme-skeleton-detail" />
                </div>
              </div>
              <div class="programme-slot-col">
                <span class="programme-mobile-room-tag">Room 3</span>
                <div class="programme-skeleton-cell">
                  <span class="programme-skeleton-bone programme-skeleton-type" />
                  <span class="programme-skeleton-bone programme-skeleton-title" />
                  <span class="programme-skeleton-bone programme-skeleton-detail" />
                </div>
              </div>
            </div>
            <div class="programme-slot programme-slot--all programme-skeleton-second">
              <div class="programme-slot-time"><span class="programme-skeleton-bone programme-skeleton-time" /></div>
              <div class="programme-slot-span">
                <span class="programme-mobile-room-tag">All rooms</span>
                <div class="programme-skeleton-cell">
                  <span class="programme-skeleton-bone programme-skeleton-type" />
                  <span class="programme-skeleton-bone programme-skeleton-title" />
                  <span class="programme-skeleton-bone programme-skeleton-detail" />
                </div>
              </div>
            </div>
          </div>
        </div>
        <div v-if="state.error" role="alert" class="programme-error">
          {{ state.error }}
          <button v-if="!state.snapshot" @click="load(year)">Try again</button>
        </div>

        <template v-if="state.snapshot">
          <!-- INLINE WYSIWYG SCHEDULE TABLE EDITOR -->
          <div v-if="state.editing && state.canManagePhotos" ref="editor" class="programme-editor" @focusin="onEditorFocus">
            <div class="programme-table programme-table--editing" role="region" aria-label="Editable conference schedule">
              <div class="programme-table-head" aria-hidden="true">
                <span>Time</span>
                <span>Main Hall</span>
                <span>Room 2</span>
                <span>Room 3</span>
              </div>

              <div
                v-for="(slot, slotIndex) in editSlots"
                :key="slot.key"
                :data-slot-key="slot.key"
                class="programme-slot"
                :class="{
                  'programme-slot--all': slot.isAllRooms,
                  'programme-slot--break': slot.isAllRooms && slot.allRow?.type === 'break',
                  'programme-slot--parallel': !slot.isAllRooms && parallelCount(slot) >= 2,
                  'programme-slot--mobile-open': slotMobileActive(slot),
                  'programme-slot--dragging': slotDrag?.active && slotDrag.sourceKey === slot.key,
                  'programme-slot--drop-before': slotDrag?.active && slotDrag.targetKey === slot.key && !slotDrag.after,
                  'programme-slot--drop-after': slotDrag?.active && slotDrag.targetKey === slot.key && slotDrag.after,
                }"
              >
                <div class="programme-slot-time">
                  <div class="programme-time-field">
                    <span class="sr-only">Time</span>
                    <ProgrammeTimePicker
                      :model-value="slot.time"
                      :previous-time="editSlots[slotIndex - 1]?.time"
                      :disabled="state.saving || state.loading"
                      @update:model-value="updateSlotTime(slot, $event)"
                    />
                  </div>
                  <span v-if="!slot.isAllRooms && parallelCount(slot) >= 2" class="programme-parallel-pill">{{ parallelCount(slot) }} parallel</span>
                  <div class="programme-slot-tools" role="group" :aria-label="`Session ${slotIndex + 1} actions`">
                    <button
                      type="button"
                      class="programme-drag-handle"
                      :disabled="state.saving || state.loading"
                      :aria-label="`Drag ${slot.rows[0]?.title || `session ${slotIndex + 1}`} time slot`"
                      title="Drag to rearrange time slot"
                      @pointerdown="startSlotDrag($event, slot)"
                      @pointermove="moveSlotDrag"
                      @pointerup="finishSlotDrag"
                      @pointercancel="cancelSlotDrag"
                      @lostpointercapture="cancelSlotDrag"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="4" /></svg>
                    </button>
                    <button
                      type="button"
                      :disabled="slotIndex === 0 || state.saving || state.loading"
                      :aria-label="`Move ${slot.rows[0]?.title || `session ${slotIndex + 1}`} up`"
                      title="Move time slot up"
                      @click="moveSlot(slotIndex, -1)"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
                    </button>
                    <button
                      type="button"
                      :disabled="slotIndex === editSlots.length - 1 || state.saving || state.loading"
                      :aria-label="`Move ${slot.rows[0]?.title || `session ${slotIndex + 1}`} down`"
                      title="Move time slot down"
                      @click="moveSlot(slotIndex, 1)"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
                    </button>
                    <button
                      type="button"
                      class="programme-slot-remove"
                      aria-label="Remove time slot"
                      title="Remove time slot"
                      :disabled="state.saving || state.loading || state.conflict"
                      @click="requestSlotRemoval(slot)"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" /></svg>
                    </button>
                    <button
                      v-if="!slot.isAllRooms && slot.cells.main_hall && (!slot.cells.room_2 || hasTwoRoomSpan(slot))"
                      type="button"
                      class="programme-span-toggle"
                      :class="{ 'is-active': hasTwoRoomSpan(slot) }"
                      :aria-pressed="hasTwoRoomSpan(slot)"
                      :disabled="state.saving || state.loading"
                      title="Span Main Hall and Room 2"
                      @click="toggleTwoRoomSpan(slot)"
                    >{{ hasTwoRoomSpan(slot) ? 'Main Hall + Room 2' : 'Span Main Hall + Room 2' }}</button>
                    <button
                      v-if="slot.rows.length === 1"
                      type="button"
                      class="programme-span-toggle"
                      :class="{ 'is-active': slot.isAllRooms }"
                      :aria-pressed="slot.isAllRooms"
                      :disabled="state.saving || state.loading"
                      :title="slot.isAllRooms ? 'Use single room column' : 'Span across all rooms'"
                      @click="toggleAllRooms(slot)"
                    >{{ slot.isAllRooms ? 'All rooms' : 'Span all' }}</button>
                  </div>
                </div>

                <!-- ALL-ROOMS SPANNING BAND (EDIT) -->
                <div v-if="slot.isAllRooms && slot.allRow" class="programme-slot-span">
                  <fieldset
                    class="programme-row programme-cell-editor programme-cell-editor--all"
                    :data-programme-row="slot.allRow.id"
                    :class="{ 'programme-row--mobile-collapsed': mobileEditingRows.get(year) !== slot.allRow.id }"
                    :disabled="state.saving || state.loading"
                  >
                    <legend class="sr-only">All rooms session</legend>
                    <button
                      type="button"
                      class="programme-mobile-toggle"
                      :aria-expanded="mobileEditingRows.get(year) === slot.allRow.id"
                      :aria-controls="`programme-mobile-body-${year}-${slot.allRow.id}`"
                      @click="toggleMobileRow(slot.allRow.id)"
                    >
                      <span>
                        <strong>{{ slot.allRow.title || 'Untitled session' }}</strong>
                        <small>{{ slot.displayTime }} · All rooms</small>
                      </span>
                      <span>{{ mobileEditingRows.get(year) === slot.allRow.id ? 'Done' : 'Edit' }}</span>
                    </button>
                    <div :id="`programme-mobile-body-${year}-${slot.allRow.id}`" class="programme-mobile-body">
                      <div class="programme-span-editor-row">
                        <div class="programme-span-inputs">
                          <textarea
                            :value="slot.allRow.title"
                            :data-row-title="slot.allRow.id"
                            aria-label="Title"
                            class="app-form-control programme-inline-title"
                            rows="1"
                            maxlength="200"
                            placeholder="Shared session, break, or transition…"
                            required
                            @keydown.enter.prevent="($event.target as HTMLTextAreaElement).blur()"
                            @input="onTitleInput(slot.allRow, $event)"
                          />
                          <input
                            :value="slot.allRow.speaker ?? ''"
                            aria-label="Speaker"
                            class="app-form-control programme-inline-speaker"
                            maxlength="200"
                            placeholder="Host or note (optional)"
                            @input="slot.allRow.speaker = ($event.target as HTMLInputElement).value || undefined"
                          />
                        </div>
                        <div class="programme-cell-bar">
                          <span class="programme-all-pill">All rooms</span>
                          <div class="programme-type-field">
                            <span class="sr-only">Type</span>
                            <AppDropdown
                              :model-value="slot.allRow.type"
                              aria-label="Type"
                              :options="options"
                              :disabled="state.saving || state.loading"
                              trigger-class="programme-type-trigger"
                              @update:model-value="onRowTypeChange(slot.allRow, $event)"
                            />
                          </div>
                          <div class="programme-cell-actions">
                            <button
                              type="button"
                              class="programme-details-toggle"
                              :class="{ 'has-data': hasDetails(slot.allRow), 'is-open': isExpanded(slot.allRow.id) }"
                              :aria-expanded="isExpanded(slot.allRow.id)"
                              aria-controls="programme-details-drawer"
                              :title="isExpanded(slot.allRow.id) ? 'Hide details' : 'Description, speakers and resource'"
                              @click="toggleDetails(slot.allRow.id)"
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10" /></svg>
                              <span class="sr-only">{{ isExpanded(slot.allRow.id) ? 'Hide details' : 'Description and resource' }}</span>
                            </button>
                            <button
                              type="button"
                              class="programme-remove"
                              :disabled="state.conflict"
                              :aria-label="`Remove ${slot.allRow.title || 'session'}`"
                              title="Remove session"
                              @click="requestRemoval(slot.allRow.id)"
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                            </button>
                          </div>
                        </div>
                      </div>
                      <div
                        v-if="(isPanelRow(slot.allRow) && sessionPanelParticipants(slot.allRow).length) || (!isPanelRow(slot.allRow) && slot.allRow.speakerProposalIds.length) || (slot.allRow.description && slot.allRow.type !== 'break')"
                        class="programme-cell-live-meta"
                      >
                        <div v-if="isPanelRow(slot.allRow) && sessionPanelParticipants(slot.allRow).length" class="programme-display-speakers">
                          <span
                            v-for="person in sessionPanelParticipants(slot.allRow)"
                            :key="person.id"
                            class="programme-display-speaker"
                          >
                            <img v-if="person.photoUrl" :src="person.photoUrl" alt="" />
                            <span v-else class="programme-display-initials" aria-hidden="true">{{ participantInitials(person.name) }}</span>
                            <span>{{ person.name || 'Unnamed participant' }}</span>
                            <span class="programme-role-tag" :class="{ 'programme-role-tag--moderator': person.role === 'moderator' }">{{ person.roleLabel }}</span>
                          </span>
                        </div>
                        <div v-else-if="slot.allRow.speakerProposalIds.length" class="programme-display-speakers">
                          <template v-for="item in sessionProposals(slot.allRow)" :key="item.id">
                            <span v-if="item.proposal" class="programme-display-speaker">
                              <img v-if="item.proposal.photoUrl" :src="item.proposal.photoUrl" alt="" />
                              {{ item.proposal.name }}
                            </span>
                          </template>
                        </div>
                        <p v-if="slot.allRow.description && slot.allRow.type !== 'break'" class="programme-cell-snippet">{{ slot.allRow.description }}</p>
                      </div>
                    </div>
                  </fieldset>
                </div>

                <!-- THREE ROOM COLUMNS (EDIT) -->
                <template v-else>
                  <div
                    v-for="room in visibleRooms(slot)"
                    :key="room"
                    class="programme-slot-col"
                    :class="{
                      'programme-slot-col--last': room === 'room_3',
                      'programme-slot-col--two-room': room === 'main_hall' && hasTwoRoomSpan(slot),
                      'programme-slot-col--vacant': !slot.cells[room],
                    }"
                  >
                    <span class="programme-mobile-room-tag">{{ cellRoomLabel(slot, room) }}</span>

                    <fieldset
                      v-if="slot.cells[room]"
                      class="programme-row programme-cell-editor"
                      :data-programme-row="slot.cells[room]!.id"
                      :class="{
                        'programme-row--mobile-collapsed': mobileEditingRows.get(year) !== slot.cells[room]!.id,
                        'is-inspecting': isExpanded(slot.cells[room]!.id),
                      }"
                      :disabled="state.saving || state.loading"
                    >
                      <legend class="sr-only">{{ cellRoomLabel(slot, room) }} session</legend>
                      <button
                        type="button"
                        class="programme-mobile-toggle"
                        :aria-expanded="mobileEditingRows.get(year) === slot.cells[room]!.id"
                        :aria-controls="`programme-mobile-body-${year}-${slot.cells[room]!.id}`"
                        @click="toggleMobileRow(slot.cells[room]!.id)"
                      >
                        <span>
                          <strong>{{ slot.cells[room]!.title || 'Untitled session' }}</strong>
                          <small>{{ slot.displayTime }} · {{ cellRoomLabel(slot, room) }}</small>
                        </span>
                        <span>{{ mobileEditingRows.get(year) === slot.cells[room]!.id ? 'Done' : 'Edit' }}</span>
                      </button>

                      <div :id="`programme-mobile-body-${year}-${slot.cells[room]!.id}`" class="programme-mobile-body">
                        <div class="programme-cell-bar">
                          <div class="programme-type-field">
                            <span class="sr-only">Type</span>
                            <AppDropdown
                              :model-value="slot.cells[room]!.type"
                              aria-label="Type"
                              :options="options"
                              :disabled="state.saving || state.loading"
                              trigger-class="programme-type-trigger"
                              @update:model-value="onRowTypeChange(slot.cells[room]!, $event)"
                            />
                          </div>
                          <div class="programme-cell-actions">
                            <button
                              type="button"
                              class="programme-details-toggle"
                              :class="{ 'has-data': hasDetails(slot.cells[room]!), 'is-open': isExpanded(slot.cells[room]!.id) }"
                              :aria-expanded="isExpanded(slot.cells[room]!.id)"
                              aria-controls="programme-details-drawer"
                              :title="isExpanded(slot.cells[room]!.id) ? 'Hide details' : 'Description, speakers and resource'"
                              @click="toggleDetails(slot.cells[room]!.id)"
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10" /></svg>
                              <span class="sr-only">{{ isExpanded(slot.cells[room]!.id) ? 'Hide details' : 'Description and resource' }}</span>
                            </button>
                            <button
                              type="button"
                              class="programme-remove"
                              :disabled="state.conflict"
                              :aria-label="`Remove ${slot.cells[room]!.title || 'session'}`"
                              title="Remove session"
                              @click="requestRemoval(slot.cells[room]!.id)"
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                            </button>
                          </div>
                        </div>

                        <input
                          :value="slot.cells[room]!.speaker ?? ''"
                          aria-label="Speaker"
                          class="app-form-control programme-inline-speaker"
                          maxlength="200"
                          placeholder="Speaker (optional)"
                          @input="slot.cells[room]!.speaker = ($event.target as HTMLInputElement).value || undefined"
                        />

                        <textarea
                          :value="slot.cells[room]!.title"
                          :data-row-title="slot.cells[room]!.id"
                          aria-label="Title"
                          class="app-form-control programme-inline-title"
                          rows="1"
                          maxlength="200"
                          placeholder="Session title…"
                          required
                          @keydown.enter.prevent="($event.target as HTMLTextAreaElement).blur()"
                          @input="onTitleInput(slot.cells[room]!, $event)"
                        />

                        <div
                          v-if="(isPanelRow(slot.cells[room]!) && sessionPanelParticipants(slot.cells[room]!).length) || (!isPanelRow(slot.cells[room]!) && slot.cells[room]!.speakerProposalIds.length) || (slot.cells[room]!.description && slot.cells[room]!.type !== 'break') || slot.cells[room]!.resourceUrl"
                          class="programme-cell-live-meta"
                        >
                          <div v-if="isPanelRow(slot.cells[room]!) && sessionPanelParticipants(slot.cells[room]!).length" class="programme-display-speakers">
                            <span
                              v-for="person in sessionPanelParticipants(slot.cells[room]!)"
                              :key="person.id"
                              class="programme-display-speaker"
                            >
                              <img v-if="person.photoUrl" :src="person.photoUrl" alt="" />
                              <span v-else class="programme-display-initials" aria-hidden="true">{{ participantInitials(person.name) }}</span>
                              <span>{{ person.name || 'Unnamed participant' }}</span>
                              <span class="programme-role-tag" :class="{ 'programme-role-tag--moderator': person.role === 'moderator' }">{{ person.roleLabel }}</span>
                            </span>
                          </div>
                          <div v-else-if="slot.cells[room]!.speakerProposalIds.length" class="programme-display-speakers">
                            <template v-for="item in sessionProposals(slot.cells[room]!)" :key="item.id">
                              <span v-if="item.proposal" class="programme-display-speaker">
                                <img v-if="item.proposal.photoUrl" :src="item.proposal.photoUrl" alt="" />
                                {{ item.proposal.name }}
                              </span>
                            </template>
                          </div>
                          <p v-if="slot.cells[room]!.description && slot.cells[room]!.type !== 'break'" class="programme-cell-snippet">{{ slot.cells[room]!.description }}</p>
                        </div>
                      </div>
                    </fieldset>

                    <!-- EMPTY CELL: DASH AT REST, + ADD ON HOVER/FOCUS -->
                    <button
                      v-else
                      type="button"
                      class="programme-cell-add"
                      :disabled="state.saving || state.loading || state.draft.length >= 100"
                      :aria-label="`Add session in ${roomLabel(room)} at ${slot.displayTime}`"
                      @click="addSessionInCell(slot, room)"
                    >
                      <span class="programme-cell-dash" aria-hidden="true">—</span>
                      <span class="programme-cell-add-label">+ {{ cellRoomLabel(slot, room) }}</span>
                    </button>
                  </div>
                </template>
              </div>

              <div class="programme-table-foot">
                <button type="button" class="programme-foot-btn" :disabled="state.saving || state.loading || state.draft.length >= 100" @click="add()">
                  + Add time slot
                </button>
                <button type="button" class="programme-foot-btn" :disabled="state.saving || state.loading || state.draft.length + 3 > 100" @click="addBreakoutSlot">
                  + Add breakout (3 rooms)
                </button>
                <button type="button" class="programme-foot-btn" :disabled="state.saving || state.loading || state.draft.length >= 100" @click="addAllRoomsBreak">
                  + Add break or all-rooms slot
                </button>
              </div>
            </div>

            <p v-if="state.error" class="programme-error">{{ state.error }}</p>
            <div v-if="state.conflict" class="programme-conflict">
              <p>The server version changed since this draft started. Your draft is above; review the latest version below before choosing.</p>
              <button v-if="!state.latestReady" class="programme-button" :disabled="state.loading" @click="load(year)">Retry loading server outline</button>
              <div v-for="row in state.latestReady ? state.snapshot.rows : []" :key="row.id">
                <strong>{{ row.time }} · {{ roomLabel(rowRoom(row)) }} · {{ row.title }}</strong>
                <p v-if="row.description">{{ row.description }}</p>
              </div>
              <div class="programme-conflict-actions">
                <button class="programme-button" :disabled="state.loading || state.saving || !state.latestReady" @click="keepDraft(year)">Keep my draft and overwrite on save</button>
                <button class="programme-button" :disabled="state.loading || state.saving || !state.latestReady" @click="useLatest(year)">Discard draft and use server outline</button>
              </div>
            </div>
          </div>

          <!-- READ-ONLY HIGH-LEVEL SCHEDULE TABLE (IDENTICAL STRUCTURE) -->
          <div v-else-if="state.snapshot.rows.length" class="programme-table">
            <div class="programme-table-head" aria-hidden="true">
              <span>Time</span>
              <span>Main Hall</span>
              <span>Room 2</span>
              <span>Room 3</span>
            </div>

            <div
              v-for="slot in readSlots"
              :key="slot.key"
              class="programme-slot"
              :class="{
                'programme-slot--all': slot.isAllRooms,
                'programme-slot--break': slot.isAllRooms && slot.allRow?.type === 'break',
                'programme-slot--parallel': !slot.isAllRooms && parallelCount(slot) >= 2,
              }"
            >
              <div class="programme-slot-time">
                <span class="programme-time">{{ slot.displayTime }}</span>
                <span v-if="!slot.isAllRooms && parallelCount(slot) >= 2" class="programme-parallel-pill">{{ parallelCount(slot) }} parallel</span>
              </div>

              <div v-if="slot.isAllRooms && slot.allRow" class="programme-slot-span">
                <article class="programme-cell programme-cell--all">
                  <div class="programme-span-read-row">
                    <div class="programme-copy">
                      <p v-if="slot.allRow.speaker" class="programme-cell-speaker">{{ slot.allRow.speaker }}</p>
                      <h2>{{ slot.allRow.title }}</h2>
                      <p v-if="slot.allRow.description && slot.allRow.type !== 'break'" class="programme-cell-desc">{{ slot.allRow.description }}</p>
                      <div v-if="isPanelRow(slot.allRow) && sessionPanelParticipants(slot.allRow).length" class="programme-display-speakers">
                        <template v-for="person in sessionPanelParticipants(slot.allRow)" :key="person.id">
                          <span v-if="!person.unavailableProposal" class="programme-display-speaker">
                            <img v-if="person.photoUrl" :src="person.photoUrl" alt="" />
                            <span v-else class="programme-display-initials" aria-hidden="true">{{ participantInitials(person.name) }}</span>
                            <a
                              v-if="person.profileUrl"
                              :href="person.profileUrl"
                              target="_blank"
                              rel="noopener noreferrer"
                              class="programme-display-person-link"
                            >{{ person.name }}</a>
                            <span v-else>{{ person.name }}</span>
                            <span class="programme-role-tag" :class="{ 'programme-role-tag--moderator': person.role === 'moderator' }">{{ person.roleLabel }}</span>
                          </span>
                          <span v-else-if="!state.speakersLoading" class="programme-display-speaker">{{ state.speakersError ? 'Speakers unavailable' : 'Unavailable proposal' }}</span>
                        </template>
                      </div>
                      <div v-else-if="slot.allRow.speakerProposalIds?.length" class="programme-display-speakers">
                        <template v-for="item in sessionProposals(slot.allRow)" :key="item.id">
                          <span v-if="item.proposal" class="programme-display-speaker">
                            <img v-if="item.proposal.photoUrl" :src="item.proposal.photoUrl" alt="" />
                            {{ item.proposal.name }}
                          </span>
                          <span v-else-if="!state.speakersLoading" class="programme-display-speaker">{{ state.speakersError ? 'Speakers unavailable' : 'Unavailable proposal' }}</span>
                        </template>
                      </div>
                      <a v-if="slot.allRow.resourceUrl" :href="slot.allRow.resourceUrl" target="_blank" rel="noopener noreferrer">{{ slot.allRow.resourceTitle || 'Open resource' }}</a>
                      <div v-if="slot.allRow.sponsorIds?.length" class="programme-display-speakers">
                        <span v-for="sponsor in sessionSponsors(slot.allRow)" :key="sponsor.id" class="programme-display-speaker">Supported by {{ sponsor.name }}</span>
                      </div>
                    </div>
                    <div class="programme-span-badges">
                      <span class="programme-all-pill">All rooms</span>
                      <span class="programme-type">{{ typeLabel(slot.allRow.type) }}</span>
                    </div>
                  </div>
                </article>
              </div>

              <template v-else>
                <div
                  v-for="room in visibleRooms(slot)"
                  :key="room"
                  class="programme-slot-col"
                  :class="{ 'programme-slot-col--empty': !slot.cells[room], 'programme-slot-col--two-room': room === 'main_hall' && hasTwoRoomSpan(slot) }"
                >
                  <span v-if="slot.cells[room]" class="programme-mobile-room-tag">{{ cellRoomLabel(slot, room) }}</span>
                  <article v-if="slot.cells[room]" class="programme-cell">
                    <span class="programme-type">{{ typeLabel(slot.cells[room]!.type) }}</span>
                    <p v-if="slot.cells[room]!.speaker" class="programme-cell-speaker">{{ slot.cells[room]!.speaker }}</p>
                    <h2>{{ slot.cells[room]!.title }}</h2>
                    <p v-if="slot.cells[room]!.description && slot.cells[room]!.type !== 'break'" class="programme-cell-desc">{{ slot.cells[room]!.description }}</p>
                    <div v-if="isPanelRow(slot.cells[room]!) && sessionPanelParticipants(slot.cells[room]!).length" class="programme-display-speakers">
                      <template v-for="person in sessionPanelParticipants(slot.cells[room]!)" :key="person.id">
                        <span v-if="!person.unavailableProposal" class="programme-display-speaker">
                          <img v-if="person.photoUrl" :src="person.photoUrl" alt="" />
                          <span v-else class="programme-display-initials" aria-hidden="true">{{ participantInitials(person.name) }}</span>
                          <a
                            v-if="person.profileUrl"
                            :href="person.profileUrl"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="programme-display-person-link"
                          >{{ person.name }}</a>
                          <span v-else>{{ person.name }}</span>
                          <span class="programme-role-tag" :class="{ 'programme-role-tag--moderator': person.role === 'moderator' }">{{ person.roleLabel }}</span>
                        </span>
                        <span v-else-if="!state.speakersLoading" class="programme-display-speaker">{{ state.speakersError ? 'Speakers unavailable' : 'Unavailable proposal' }}</span>
                      </template>
                    </div>
                    <div v-else-if="slot.cells[room]!.speakerProposalIds?.length" class="programme-display-speakers">
                      <template v-for="item in sessionProposals(slot.cells[room]!)" :key="item.id">
                        <span v-if="item.proposal" class="programme-display-speaker">
                          <img v-if="item.proposal.photoUrl" :src="item.proposal.photoUrl" alt="" />
                          {{ item.proposal.name }}
                        </span>
                        <span v-else-if="!state.speakersLoading" class="programme-display-speaker">{{ state.speakersError ? 'Speakers unavailable' : 'Unavailable proposal' }}</span>
                      </template>
                    </div>
                    <div v-if="slot.cells[room]!.sponsorIds?.length" class="programme-display-speakers">
                      <span v-for="sponsor in sessionSponsors(slot.cells[room]!)" :key="sponsor.id" class="programme-display-speaker">Supported by {{ sponsor.name }}</span>
                    </div>
                    <a v-if="slot.cells[room]!.resourceUrl" :href="slot.cells[room]!.resourceUrl" target="_blank" rel="noopener noreferrer">{{ slot.cells[room]!.resourceTitle || 'Open resource' }}</a>
                  </article>
                  <span v-else class="programme-cell-empty" aria-label="No session scheduled">—</span>
                </div>
              </template>
            </div>
          </div>

          <div v-else class="programme-empty">
            <p>No programme outline yet.</p>
            <button v-if="state.canManagePhotos" type="button" class="programme-button" @click="openImport">Paste schedule table</button>
          </div>
        </template>
      </section>

      <!-- PASTE SCHEDULE TABLE DIALOG -->
      <div v-if="importOpen" class="programme-import-backdrop" role="presentation" @click.self="importOpen = false" @keydown.escape="importOpen = false">
        <div class="programme-import-dialog" role="dialog" aria-modal="true" aria-labelledby="programme-import-title">
          <h2 id="programme-import-title">Paste schedule table</h2>
          <p class="programme-help">Paste rows from Google Docs or Sheets with Time, Main Hall, Room 2, and Room 3 columns. Shared breaks across all rooms are merged automatically.</p>
          <textarea
            v-model="importText"
            class="app-form-control programme-import-textarea"
            rows="8"
            placeholder="Time&#10;Main Hall&#10;Room 2&#10;Room 3&#10;9:00 – 9:10&#10;Opening Remarks&#10;—&#10;—"
          />
          <div v-if="importPreview.length" class="programme-import-preview">
            <p class="programme-import-count">Ready to import {{ importPreview.length }} session{{ importPreview.length === 1 ? '' : 's' }}:</p>
            <ul>
              <li v-for="item in importPreview.slice(0, 6)" :key="item.id">
                <strong>{{ item.time }}</strong> · {{ roomLabel(rowRoom(item)) }} — <span v-if="item.speaker">{{ item.speaker }}: </span>{{ item.title }}
              </li>
              <li v-if="importPreview.length > 6" class="programme-import-more">and {{ importPreview.length - 6 }} more…</li>
            </ul>
          </div>
          <div class="programme-import-actions">
            <button type="button" class="programme-button" :disabled="!importPreview.length" @click="applyImport('replace')">Replace outline</button>
            <button type="button" class="programme-button" :disabled="!importPreview.length" @click="applyImport('append')">Append to outline</button>
            <button type="button" class="programme-button programme-button--ghost" @click="importOpen = false">Cancel</button>
          </div>
        </div>
      </div>

      <!-- SESSION DETAILS DRAWER (RIGHT ON DESKTOP, BOTTOM SHEET ON MOBILE) -->
      <Teleport to="body">
        <Transition name="programme-drawer">
          <div
            v-if="activeDetailRow && state"
            class="programme-drawer-backdrop"
            role="presentation"
            @click.self="closeDetails()"
            @keydown.escape="closeDetails()"
          >
            <section
              id="programme-details-drawer"
              ref="detailsPanel"
              class="programme-drawer-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="programme-details-drawer-title"
            >
              <div class="programme-drawer-handle" aria-hidden="true" />
              <header class="programme-drawer-header">
                <div class="programme-drawer-heading">
                  <p class="programme-drawer-eyebrow">{{ activeDetailRow.time || 'TBD' }} · {{ roomLabel(rowRoom(activeDetailRow)) }}</p>
                  <h2 id="programme-details-drawer-title">{{ activeDetailRow.title || 'Untitled session' }}</h2>
                </div>
                <button type="button" class="programme-drawer-close" aria-label="Hide details" @click="closeDetails()">Done</button>
              </header>
              <div class="programme-drawer-body">
                <div class="programme-room-field">
                  <span>Room</span>
                  <AppDropdown
                    :model-value="rowRoom(activeDetailRow)"
                    aria-label="Room"
                    :options="roomOptions"
                    :disabled="state.saving || state.loading"
                    teleport
                    @update:model-value="activeDetailRow.room = $event as ProgrammeRoom"
                  />
                </div>
                <div v-if="isPanelRow(activeDetailRow)" class="programme-panel-section">
                  <div class="programme-panel-header">
                    <span class="programme-panel-title">Moderator &amp; panelists</span>
                    <RouterLink
                      :to="{ path: `/admin/c/${year}/speakers`, query: { section: 'participation' } }"
                      class="text-action text-xs font-semibold text-dc-pink underline"
                    >
                      Manage in Speakers ↗
                    </RouterLink>
                  </div>
                  <p class="programme-help">
                    {{ state.canManagePhotos
                      ? 'Pick moderators and panelists from the confirmed Speakers Participation lineup.'
                      : 'Panel assignments require programme management access.' }}
                  </p>

                  <div v-if="state.proposals.length" data-panel-roster-picker class="programme-panel-proposal-picker">
                    <AppDropdown
                      :model-value="''"
                      aria-label="Add confirmed speaker, moderator, or panelist to panel"
                      placeholder="Add from confirmed lineup…"
                      density="compact"
                      :options="availablePanelProposalOptions"
                      :disabled="state.speakersLoading || !!state.speakersError || !state.canManagePhotos || state.saving || state.loading || (activeDetailRow.panelParticipants?.length ?? 0) >= 16 || !availablePanelProposalOptions.some((option) => !option.disabled)"
                      teleport
                      @update:model-value="addProposalPanelParticipant(activeDetailRow, $event)"
                    />
                  </div>
                  <p v-else-if="!state.speakersLoading && !state.speakersError" class="programme-help">
                    No confirmed speakers, moderators, or panelists yet. Add them in Speakers → Participation first.
                  </p>
                  <p v-if="state.speakersLoading" class="programme-help">Loading confirmed lineup…</p>
                  <p v-else-if="state.speakersError" role="alert" class="programme-error">{{ state.speakersError }} <button type="button" @click="loadSpeakers(year)">Try again</button></p>

                  <div v-if="activeDetailRow.panelParticipants?.length" class="programme-panel-list">
                    <div
                      v-for="participant in activeDetailRow.panelParticipants"
                      :key="participant.id"
                      :data-panel-participant="participant.id"
                      class="programme-panel-card"
                      :class="{ 'programme-panel-card--moderator': participant.role === 'moderator' }"
                    >
                      <div class="programme-panel-card-top">
                        <img
                          v-if="panelParticipantPreviewPhotoUrl(participant)"
                          :src="panelParticipantPreviewPhotoUrl(participant)!"
                          :alt="participant.name ? `Photo of ${participant.name}` : 'Participant photo'"
                          class="programme-photo"
                        />
                        <span v-else class="programme-photo programme-photo--initials" aria-hidden="true">
                          {{ participantInitials(state.proposals.find((item) => item.id === participant.proposalId)?.name ?? participant.name) }}
                        </span>

                        <div class="programme-panel-identity">
                          <strong>{{ state.proposals.find((item) => item.id === participant.proposalId)?.name ?? participant.name }}</strong>
                          <span v-if="state.proposals.find((item) => item.id === participant.proposalId)" class="programme-panel-proposal-meta">
                            {{ panelParticipantRoleLabels[participant.role] }}
                          </span>
                          <span v-else-if="!state.speakersLoading" class="programme-panel-unavailable">
                            Person is no longer in the confirmed lineup and is hidden publicly.
                          </span>
                        </div>

                        <div class="programme-panel-card-controls">
                          <AppDropdown
                            v-model="participant.role"
                            aria-label="Participant role"
                            density="slim"
                            menu-align="right"
                            :options="panelRoleOptions"
                            :disabled="!state.canManagePhotos || state.saving || state.loading"
                            teleport
                            trigger-class="programme-panel-role-trigger"
                          />
                          <button
                            type="button"
                            class="programme-panel-remove"
                            :disabled="!state.canManagePhotos || state.saving || state.loading"
                            :aria-label="`Remove ${participant.name || 'participant'}`"
                            title="Remove from panel"
                            @click="removePanelParticipant(activeDetailRow, participant.id)"
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                  <p v-else class="programme-panel-empty">No moderator or panelists selected yet.</p>
                </div>
                <div v-else class="programme-speakers">
                  <AppMultiSelectDropdown
                    :model-value="activeDetailRow.speakerProposalIds"
                    :options="[...state.proposals.map((proposal) => ({ value: proposal.id, label: proposalOptionLabel(proposal) })), ...activeDetailRow.speakerProposalIds.filter((id) => !state?.proposals.some((proposal) => proposal.id === id)).map((id) => ({ value: id, label: `Unavailable speaker (${id})` }))]"
                    label="Confirmed speakers"
                    placeholder="No speakers selected"
                    :disabled="state.speakersLoading || !!state.speakersError || !state.canManagePhotos"
                    teleport
                    @update:model-value="activeDetailRow.speakerProposalIds = $event.map(String)"
                  />
                  <p class="programme-help">{{ state.canManagePhotos ? 'Select one or more proposals, or leave empty.' : 'Speaker links require programme management access.' }}</p>
                  <p v-if="state.speakersLoading" class="programme-help">Loading accepted proposals…</p>
                  <p v-else-if="state.speakersError" role="alert" class="programme-error">{{ state.speakersError }} <button type="button" @click="loadSpeakers(year)">Try again</button></p>
                  <p v-if="!state.speakersLoading && !state.speakersError && activeDetailRow.speakerProposalIds.some((id) => !state?.proposals.some((proposal) => proposal.id === id))" class="programme-error">A linked proposal is no longer available and is hidden publicly.</p>
                  <div v-for="proposal in state.proposals.filter((item) => activeDetailRow?.speakerProposalIds.includes(item.id))" :key="proposal.id" class="programme-speaker">
                    <img v-if="proposal.photoUrl" :src="proposal.photoUrl" :alt="`Photo of ${proposal.name}`" class="programme-photo" />
                    <div class="programme-speaker-copy">
                      <strong>{{ proposal.name }}</strong>
                      <span>{{ proposal.title }}</span>
                      <div class="programme-speaker-actions">
                        <button type="button" @click="copyProposal(activeDetailRow, proposal)">Copy title and description</button>
                        <label v-if="state.canManagePhotos" class="programme-photo-action">{{ proposal.photoUrl ? 'Replace photo' : 'Upload photo' }}<input type="file" accept="image/avif,image/jpeg,image/png,image/webp" :disabled="!!state.photoBusy" @change="updatePhoto(proposal, $event)" /></label>
                        <button v-if="proposal.photoUrl && state.canManagePhotos" type="button" :disabled="!!state.photoBusy" @click="requestPhotoRemoval(activeDetailRow, proposal)">Remove photo</button>
                      </div>
                    </div>
                  </div>
                  <p v-if="state.photoBusy" class="programme-help">Updating photo…</p>
                  <p v-if="state.photoError" role="alert" class="programme-error">{{ state.photoError }}</p>
                </div>
                <div v-if="isSponsorRow(activeDetailRow)" class="programme-speakers">
                  <AppMultiSelectDropdown
                    :model-value="activeDetailRow.sponsorIds ?? []"
                    :options="partnerOptions"
                    label="Sponsors and partners"
                    placeholder="No sponsors selected"
                    :disabled="state.saving || state.loading"
                    teleport
                    @update:model-value="activeDetailRow.sponsorIds = $event.map(String) as ProgrammePartnerId[]"
                  />
                  <p class="programme-help">Select sponsors or partners from DevCon26 to show on this break, demo, or spotlight session.</p>
                </div>
                <label class="programme-description">
                  Description
                  <textarea v-model="activeDetailRow.description" data-programme-description class="app-form-control" maxlength="2000" rows="3" @input="suggestions.delete(suggestionKey(activeDetailRow.id))" />
                </label>
                <div class="programme-summary">
                  <button type="button" :disabled="!activeDetailRow.description.trim()" @click="suggestions.set(suggestionKey(activeDetailRow.id), suggestProgrammeSummary(activeDetailRow.description))">Suggest summary</button>
                  <template v-if="suggestions.has(suggestionKey(activeDetailRow.id))">
                    <label>Suggested summary
                      <textarea :value="suggestions.get(suggestionKey(activeDetailRow.id))" class="app-form-control" rows="3" maxlength="2000" @input="suggestions.set(suggestionKey(activeDetailRow.id), ($event.target as HTMLTextAreaElement).value)" />
                    </label>
                    <button type="button" @click="activeDetailRow.description = suggestions.get(suggestionKey(activeDetailRow.id)) || ''; suggestions.delete(suggestionKey(activeDetailRow.id))">Use summary</button>
                    <button type="button" @click="suggestions.delete(suggestionKey(activeDetailRow.id))">Dismiss</button>
                  </template>
                </div>
                <label>
                  Resource title
                  <input v-model="activeDetailRow.resourceTitle" data-programme-resource-title class="app-form-control" maxlength="200" />
                </label>
                <label>
                  Resource URL
                  <input v-model="activeDetailRow.resourceUrl" :data-resource-url="activeDetailRow.id" class="app-form-control" type="url" maxlength="2048" placeholder="https://" />
                </label>
              </div>
            </section>
          </div>
        </Transition>
      </Teleport>

      <ConfirmDialog
        :open="pendingCopy !== null"
        title="Replace session text?"
        message="Replace this session title and description with the proposal? Your current draft text will be lost."
        confirm-label="Replace text"
        mobile-sheet
        above-drawer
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
        above-drawer
        @cancel="pendingPhotoRemoval = null"
        @confirm="confirmPhotoRemoval"
      />
      <ConfirmDialog
        :open="pendingSlotDeletion !== null"
        title="Remove time slot?"
        :message="slotRemovalMessage"
        confirm-label="Remove time slot"
        danger
        mobile-sheet
        above-drawer
        @cancel="pendingSlotDeletion = null"
        @confirm="confirmSlotRemoval"
      />
      <ConfirmDialog
        :open="pendingDeletion !== null"
        title="Remove session?"
        :message="`Remove “${pendingTitle}” from the draft? Save outline to apply this change.`"
        confirm-label="Remove session"
        danger
        mobile-sheet
        above-drawer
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
  margin-bottom: 14px;
}

.programme-heading h1 {
  font-size: 2rem;
  font-weight: 800;
}

.programme-heading p {
  color: #555;
}

.programme-meta-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px 16px;
  margin-bottom: 12px;
  font-size: 14px;
}

.programme-status,
.programme-status-hint {
  color: #555;
}

.programme-status button {
  margin-left: 6px;
  color: #b10d62;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: .18em;
}

.programme-paste-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid #d5d1c7;
  border-radius: 6px;
  background: #fff;
  color: #333;
  font-size: 13.5px;
  font-weight: 600;
}

.programme-paste-trigger svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) and (pointer: fine) {
  .programme-paste-trigger:enabled:hover {
    background: #faf8f2;
  }
}

.programme-editor {
  display: grid;
  gap: 16px;
}

/* UNIFIED HIGH-LEVEL SCHEDULE TABLE */
.programme-table {
  max-width: 100%;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #fff;
}

.programme-table-head {
  display: grid;
  grid-template-columns: 196px repeat(3, minmax(0, 1fr));
  border-bottom: 1px solid #e0ddd4;
  border-radius: 8px 8px 0 0;
  background: #faf8f2;
}

.programme-table-head span {
  padding: 10px 14px;
  color: #555;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .05em;
  text-transform: uppercase;
}

.programme-table-head span + span {
  border-left: 1px solid #ece9e1;
}

.programme-slot {
  display: grid;
  grid-template-columns: 196px repeat(3, minmax(0, 1fr));
  border-bottom: 1px solid #ece9e1;
  align-items: stretch;
}

.programme-slot--dragging {
  opacity: .55;
}

.programme-slot--drop-before {
  box-shadow: inset 0 3px 0 #e8117f;
}

.programme-slot--drop-after {
  box-shadow: inset 0 -3px 0 #e8117f;
}

.programme-drag-handle {
  cursor: grab;
  touch-action: none;
}

.programme-drag-handle:active {
  cursor: grabbing;
}

.programme-slot:last-child {
  border-bottom: 0;
}

.programme-slot--all {
  background: #fefce8;
}

.programme-slot--break {
  background: #faf8f2;
}

.programme-slot--parallel {
  box-shadow: inset 3px 0 0 #e8117f;
}

.programme-slot--parallel.programme-slot--drop-before {
  box-shadow: inset 3px 0 0 #e8117f, inset 0 3px 0 #e8117f;
}

.programme-slot--parallel.programme-slot--drop-after {
  box-shadow: inset 3px 0 0 #e8117f, inset 0 -3px 0 #e8117f;
}

.programme-parallel-pill {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  padding: 2px 7px;
  border: 1px solid #d8c92b;
  border-radius: 5px;
  background: #fefce8;
  color: #111;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: .01em;
}

.programme-slot-time {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 6px;
  padding: 12px 14px;
  min-width: 0;
}

.programme-time {
  color: #555;
  font-size: 14px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.programme-time-field {
  min-width: 0;
  max-width: 100%;
}

.programme-time-field :deep(.programme-time-trigger) {
  width: 100%;
  max-width: 100%;
  min-height: 34px;
  padding: 4px 8px;
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  background: #faf8f2;
  border-color: #dfdacf;
}

.programme-slot-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.programme-slot-tools button {
  display: inline-grid;
  place-items: center;
  min-width: 26px;
  height: 26px;
  padding: 0 4px;
  border: 1px solid #e4e0d6;
  border-radius: 5px;
  background: #fff;
  color: #555;
  font-size: 11.5px;
  font-weight: 600;
}

.programme-slot-tools svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.programme-slot-tools .programme-span-toggle {
  padding: 0 7px;
}

.programme-slot-tools .programme-span-toggle.is-active {
  background: #f5e642;
  border-color: #d8c92b;
  color: #111;
}

.programme-slot-tools button:disabled {
  opacity: .35;
}

.programme-slot-col {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-left: 1px solid #ece9e1;
}

.programme-slot-col--two-room {
  grid-column: span 2;
}

.programme-slot-span {
  grid-column: 2 / -1;
  min-width: 0;
  border-left: 1px solid #ece9e1;
}

.programme-mobile-room-tag,
.programme-mobile-toggle {
  display: none;
}

/* READ CELLS */
.programme-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 12px 14px;
  min-width: 0;
}

.programme-cell--all {
  width: 100%;
  padding: 10px 14px;
}

.programme-span-read-row {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.programme-span-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  flex: none;
}

.programme-cell h2 {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
  color: #111;
  overflow-wrap: anywhere;
}

.programme-cell-speaker {
  color: #555;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.programme-cell-desc {
  color: #555;
  font-size: 13.5px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.programme-cell a {
  color: #c80d68;
  font-size: 13.5px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.programme-type,
.programme-all-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 5px;
  background: #f5f2e8;
  color: #555;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: .01em;
}

.programme-all-pill {
  background: #fff;
  border: 1px solid #e0ddd4;
  color: #333;
}

.programme-cell-empty {
  display: flex;
  align-items: center;
  height: 100%;
  padding: 12px 14px;
  color: #a39e93;
  font-size: 14px;
}

/* INLINE EDITABLE CELLS */
.programme-cell-editor {
  position: relative;
  min-width: 0;
  height: 100%;
  padding: 10px 12px;
  border: 0;
  margin: 0;
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1);
}

.programme-cell-editor:focus-within,
.programme-cell-editor.is-inspecting {
  background: #fffef9;
}

.programme-mobile-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.programme-span-editor-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.programme-span-inputs {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
}

.programme-cell-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.programme-type-field {
  min-width: 0;
}

.programme-type-field :deep(.programme-type-trigger) {
  min-height: 28px !important;
  height: 28px !important;
  padding: 2px 5px 2px 8px !important;
  border-radius: 6px !important;
  border-color: #e4e0d6 !important;
  background: #f5f2e8 !important;
  color: #444 !important;
  font-size: 12px !important;
  font-weight: 700 !important;
  gap: 5px !important;
}

.programme-type-field :deep(.programme-type-trigger .motion-icon) {
  width: 16px !important;
  height: 16px !important;
}

.programme-type-field :deep(.programme-type-trigger .motion-icon svg) {
  width: 10px !important;
  height: 10px !important;
}

.programme-cell-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

.programme-details-toggle,
.programme-remove {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid transparent;
  border-radius: 5px;
  color: #666;
}

.programme-details-toggle svg,
.programme-remove svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.programme-details-toggle.has-data::after {
  content: '';
  position: absolute;
  top: 4px;
  right: 4px;
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: #e8117f;
}

.programme-details-toggle.is-open {
  background: #f5e642;
  border-color: #d8c92b;
  color: #111;
}

.programme-slot-tools .programme-slot-remove,
.programme-remove {
  color: hsl(var(--destructive) / .8);
}

@media (hover: hover) and (pointer: fine) {
  .programme-details-toggle:enabled:hover {
    background: #f5f2e8;
    color: #111;
  }

  .programme-slot-tools .programme-slot-remove:enabled:hover,
  .programme-remove:enabled:hover {
    background: hsl(var(--destructive) / .08);
    color: hsl(var(--destructive));
  }
}

.programme-inline-speaker.app-form-control,
.programme-inline-title.app-form-control {
  width: 100%;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  box-shadow: none;
}

.programme-inline-speaker.app-form-control {
  min-height: 24px;
  height: 24px;
  padding: 1px 5px;
  margin: 0 -5px;
  color: #555;
  font-size: 13px;
  font-weight: 600;
}

.programme-inline-speaker.app-form-control::placeholder {
  color: #a8a397;
  font-weight: 400;
  opacity: 0;
  transition: opacity 150ms cubic-bezier(.4, 0, .2, 1);
}

.programme-cell-editor:hover .programme-inline-speaker.app-form-control::placeholder,
.programme-cell-editor:focus-within .programme-inline-speaker.app-form-control::placeholder {
  opacity: 1;
}

.programme-inline-title.app-form-control {
  min-height: 28px;
  padding: 3px 5px;
  margin: 0 -5px;
  color: #111;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
  overflow-y: hidden;
  resize: none;
}

.programme-inline-title.app-form-control::placeholder {
  color: #a39e93;
  font-weight: 500;
}

@media (hover: hover) and (pointer: fine) {
  .programme-inline-speaker.app-form-control:hover:not(:focus),
  .programme-inline-title.app-form-control:hover:not(:focus) {
    background: rgb(245 242 232 / .65);
  }
}

.programme-inline-speaker.app-form-control:focus,
.programme-inline-title.app-form-control:focus {
  background: #fff;
  border-color: #e8117f;
  outline: none;
}

.programme-cell-live-meta {
  display: grid;
  gap: 4px;
  margin-top: 2px;
}

.programme-cell-snippet {
  color: #666;
  font-size: 12.5px;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* EMPTY CELL ADD BUTTON */
.programme-cell-add {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
  min-height: 64px;
  padding: 12px 14px;
  text-align: left;
  color: #a39e93;
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1), color 150ms cubic-bezier(.4, 0, .2, 1);
}

.programme-cell-add-label {
  display: none;
  font-size: 13px;
  font-weight: 600;
  color: #8a1450;
}

@media (hover: hover) and (pointer: fine) {
  .programme-cell-add:enabled:hover {
    background: #faf8f2;
  }

  .programme-cell-add:enabled:hover .programme-cell-dash {
    display: none;
  }

  .programme-cell-add:enabled:hover .programme-cell-add-label {
    display: inline;
  }
}

.programme-cell-add:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: -2px;
  background: #faf8f2;
}

.programme-cell-add:focus-visible .programme-cell-dash {
  display: none;
}

.programme-cell-add:focus-visible .programme-cell-add-label {
  display: inline;
}

/* DETAILS DRAWER (RIGHT ON DESKTOP, BOTTOM SHEET ON MOBILE) */
.programme-drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 130;
  display: flex;
  justify-content: flex-end;
  align-items: stretch;
  background: rgb(17 17 17 / .32);
}

.programme-drawer-panel {
  display: flex;
  flex-direction: column;
  width: min(var(--organizer-detail-drawer-width, 460px), 100vw);
  height: 100dvh;
  background: #fff;
  border-left: 2px solid #111;
  box-shadow: -12px 0 32px rgb(17 17 17 / .12);
}

.programme-drawer-handle {
  display: none;
}

.programme-drawer-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 14px;
  border-bottom: 1px solid #e0ddd4;
  background: #faf8f2;
}

.programme-drawer-heading {
  min-width: 0;
}

.programme-drawer-eyebrow {
  color: #555;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: .03em;
  text-transform: uppercase;
}

.programme-drawer-header h2 {
  margin-top: 4px;
  font-size: 1.2rem;
  font-weight: 700;
  line-height: 1.3;
  color: #111;
  overflow-wrap: anywhere;
}

.programme-drawer-close {
  flex: none;
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid #d5d1c7;
  border-radius: 6px;
  background: #fff;
  color: #111;
  font-size: 13.5px;
  font-weight: 700;
}

.programme-drawer-close:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .programme-drawer-close:hover {
    background: #f5f2e8;
  }
}

.programme-drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: grid;
  align-content: start;
  gap: 14px;
  padding: 18px 20px 28px;
}

.programme-drawer-body label,
.programme-room-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 700;
}

.programme-drawer-enter-active,
.programme-drawer-leave-active {
  transition: opacity 200ms cubic-bezier(.16, 1, .3, 1);
}

.programme-drawer-enter-active .programme-drawer-panel,
.programme-drawer-leave-active .programme-drawer-panel {
  transition: transform 220ms cubic-bezier(.16, 1, .3, 1);
}

.programme-drawer-enter-from,
.programme-drawer-leave-to {
  opacity: 0;
}

.programme-drawer-enter-from .programme-drawer-panel,
.programme-drawer-leave-to .programme-drawer-panel {
  transform: translateX(100%);
}

.programme-speakers,
.programme-summary {
  min-width: 0;
}

.programme-help {
  margin: 4px 0;
  color: #555;
  font-size: 13px;
  font-weight: 400;
}

.programme-speaker {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 0;
  border-top: 1px solid #e0ddd4;
}

.programme-photo {
  width: 38px;
  height: 38px;
  border-radius: 6px;
  object-fit: cover;
  flex: none;
}

.programme-speaker-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
  font-size: 13px;
}

.programme-speaker-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-top: 2px;
}

.programme-speaker-actions button,
.programme-photo-action,
.programme-summary button {
  position: relative;
  min-height: 32px;
  padding: 2px 0;
  color: #b10d62;
  font-size: 13px;
  font-weight: 700;
}

.programme-speaker-actions .programme-photo-action {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
}

.programme-photo-action input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.programme-summary button + button {
  margin-left: 12px;
}

/* TABLE FOOTER */
.programme-table-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid #e0ddd4;
  border-radius: 0 0 8px 8px;
  background: #faf8f2;
}

.programme-foot-btn {
  min-height: 34px;
  padding: 5px 12px;
  border: 1px solid #d8d4c9;
  border-radius: 6px;
  background: #fff;
  color: #333;
  font-size: 13.5px;
  font-weight: 600;
}

@media (hover: hover) and (pointer: fine) {
  .programme-foot-btn:enabled:hover {
    background: #f5f2e8;
    color: #111;
  }
}

.programme-display-speakers {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 4px;
}

.programme-display-speaker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #555;
  font-size: 13px;
}

.programme-display-speaker img {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  object-fit: cover;
}

.programme-display-initials {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: #f5f2e8;
  border: 1px solid #e0ddd4;
  color: #444;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: .02em;
  flex: none;
}

.programme-display-person-link {
  color: #b10d62;
  font-size: 13px;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: .16em;
}

.programme-role-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid #e0ddd4;
  background: #faf8f2;
  color: #555;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.3;
}

.programme-role-tag--moderator {
  border-color: #d8c92b;
  background: #fefce8;
  color: #111;
}

/* PANEL PARTICIPANTS SECTION IN DRAWER */
.programme-panel-section {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.programme-panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.programme-panel-title {
  color: #111;
  font-size: 13.5px;
  font-weight: 700;
}

.programme-panel-quick-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.programme-panel-add-btn {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid #d5d1c7;
  border-radius: 6px;
  background: #fff;
  color: #111;
  font-size: 12.5px;
  font-weight: 700;
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1), border-color 150ms cubic-bezier(.4, 0, .2, 1);
}

.programme-panel-add-btn:disabled {
  opacity: .45;
}

@media (hover: hover) and (pointer: fine) {
  .programme-panel-add-btn:enabled:hover {
    background: #faf8f2;
    border-color: #bfb9ac;
  }
}

.programme-panel-proposal-picker {
  min-width: 0;
}

.programme-panel-list {
  display: grid;
  gap: 8px;
  margin-top: 2px;
}

.programme-panel-card {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #faf8f2;
}

.programme-panel-card--moderator {
  border-color: #dfd367;
  background: #fefef5;
}

.programme-panel-card-top {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.programme-photo--initials {
  display: inline-grid;
  place-items: center;
  background: #ede9dd;
  border: 1px solid #dcd7c9;
  color: #333;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: .02em;
}

.programme-panel-identity {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
  font-size: 13.5px;
}

.programme-panel-identity strong {
  color: #111;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.programme-panel-proposal-meta {
  color: #555;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.programme-panel-unavailable {
  color: #a00035;
  font-size: 12px;
  font-weight: 500;
}

.programme-panel-card-controls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.programme-panel-card-controls :deep(.programme-panel-role-trigger) {
  min-height: 32px !important;
  padding: 3px 8px !important;
  border-radius: 6px !important;
  border-color: #d8d4c9 !important;
  background: #fff !important;
  font-size: 12.5px !important;
  font-weight: 700 !important;
}

.programme-panel-card--moderator .programme-panel-card-controls :deep(.programme-panel-role-trigger) {
  border-color: #d8c92b !important;
  background: #fefce8 !important;
}

.programme-panel-remove {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid transparent;
  border-radius: 6px;
  color: hsl(var(--destructive) / .8);
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1), color 150ms cubic-bezier(.4, 0, .2, 1);
}

.programme-panel-remove svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) and (pointer: fine) {
  .programme-panel-remove:enabled:hover {
    background: hsl(var(--destructive) / .08);
    color: hsl(var(--destructive));
  }
}

.programme-panel-card-bottom {
  display: grid;
  gap: 4px;
}

.programme-panel-input.app-form-control {
  min-height: 36px;
  height: 36px;
  padding: 6px 10px;
  border-radius: 6px;
  background: #fff;
  font-size: 13.5px;
  font-weight: 500;
}

.programme-panel-input--url.app-form-control {
  font-size: 13px;
  font-weight: 400;
}

.programme-panel-empty {
  padding: 10px 12px;
  border: 1px dashed #d8d4c9;
  border-radius: 6px;
  background: #faf8f2;
  color: #666;
  font-size: 13px;
  font-weight: 400;
}

.programme-edit-button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 14px;
  border: 1px solid #d5d1c7;
  border-radius: 6px;
  background: #f5e642;
  color: #111;
  font-weight: 600;
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1), transform 120ms cubic-bezier(.4, 0, .2, 1);
}

.programme-edit-button svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) and (pointer: fine) {
  .programme-edit-button:hover {
    background: #ebd935;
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
  min-height: 38px;
  padding: 8px 14px;
  border: 1px solid #d5d1c7;
  border-radius: 6px;
  background: #f5e642;
  color: #111;
  font-size: 14px;
  font-weight: 600;
}

.programme-button--ghost {
  background: #fff;
}

.programme-empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 20px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #fff;
  color: #555;
}

.programme-error {
  color: #a00035;
  margin-bottom: 12px;
}

.programme-conflict {
  display: grid;
  gap: 10px;
  padding: 16px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #fff;
}

.programme-conflict-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* IMPORT MODAL */
.programme-import-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(17 17 17 / .35);
}

.programme-import-dialog {
  width: min(640px, 100%);
  max-height: 90vh;
  overflow-y: auto;
  display: grid;
  gap: 12px;
  padding: 20px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #fff;
}

.programme-import-dialog h2 {
  font-size: 1.25rem;
  font-weight: 700;
}

.programme-import-textarea {
  font-size: 15px;
  line-height: 1.45;
}

.programme-import-preview {
  padding: 10px 12px;
  border: 1px solid #e0ddd4;
  border-radius: 6px;
  background: #faf8f2;
  font-size: 14px;
}

.programme-import-count {
  font-weight: 700;
  margin-bottom: 6px;
}

.programme-import-preview ul {
  display: grid;
  gap: 4px;
  padding-left: 18px;
}

.programme-import-more {
  color: #555;
}

.programme-import-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

@media (min-width: 768px) {
  .programme-heading {
    top: calc(var(--organizer-breadcrumb-height, 0px) + var(--programme-nav-height, 0px));
  }

  .programme-table-head {
    position: sticky;
    top: calc(var(--organizer-breadcrumb-height, 0px) + var(--programme-nav-height, 0px) + var(--programme-heading-height, 0px));
    z-index: 20;
  }
}

.programme-skeleton-cell {
  display: grid;
  align-content: start;
  gap: 10px;
  padding: 14px;
  min-height: 120px;
}

.programme-skeleton-bone {
  display: block;
  height: 12px;
  max-width: 100%;
  border-radius: 6px;
  background: #e5e1d8;
}

.programme-skeleton-time { width: 110px; }
.programme-skeleton-type { width: 68px; height: 18px; }
.programme-skeleton-title { width: 78%; height: 16px; }
.programme-skeleton-detail { width: 52%; }

/* MOBILE STACKED TABLE (< 768px) */
@media (max-width: 767px) {
  .programme-table {
    overflow-x: clip;
  }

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

  .programme-table-head,
  .programme-skeleton-second {
    display: none;
  }

  .programme-skeleton-cell {
    min-height: 92px;
  }

  .programme-slot {
    grid-template-columns: minmax(0, 1fr);
  }

  .programme-slot-time {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    padding: 10px 12px;
    background: #faf8f2;
    border-bottom: 1px solid #f0ede4;
  }

  .programme-slot-tools button {
    min-width: 40px;
    height: 40px;
  }

  .programme-slot-col--two-room {
    grid-column: auto;
  }

  .programme-slot-col,
  .programme-slot-span {
    grid-column: 1;
    border-left: 0;
  }

  .programme-slot-col + .programme-slot-col {
    border-top: 1px solid #f0ede4;
  }

  .programme-slot-col--empty {
    display: none;
  }

  .programme-slot:not(.programme-slot--mobile-open) .programme-slot-col--vacant {
    display: none;
  }

  .programme-inline-speaker.app-form-control,
  .programme-inline-title.app-form-control {
    margin: 0;
    font-size: 16px;
  }

  .programme-inline-speaker.app-form-control::placeholder {
    opacity: 1;
  }

  .programme-mobile-room-tag {
    display: block;
    padding: 8px 12px 0;
    color: #666;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: .05em;
    text-transform: uppercase;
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
    font-size: 12.5px;
  }

  .programme-mobile-toggle > span:last-child {
    color: #b10d62;
    font-weight: 700;
    flex: none;
  }

  .programme-row--mobile-collapsed .programme-mobile-body {
    display: none;
  }

  .programme-mobile-body {
    padding-top: 8px;
    gap: 8px;
  }

  .programme-span-editor-row,
  .programme-span-read-row {
    flex-direction: column;
    align-items: stretch;
  }

  .programme-details-toggle,
  .programme-remove {
    width: 44px;
    height: 44px;
  }

  .programme-cell-add {
    min-height: 44px;
    padding: 8px 12px;
  }

  .programme-cell-dash {
    display: none;
  }

  .programme-cell-add-label {
    display: inline;
  }

  .programme-drawer-backdrop {
    justify-content: center;
    align-items: flex-end;
  }

  .programme-drawer-panel {
    width: 100%;
    height: auto;
    max-height: 88dvh;
    border-left: 0;
    border-top: 2px solid #111;
    border-radius: 14px 14px 0 0;
    box-shadow: 0 -12px 32px rgb(17 17 17 / .14);
  }

  .programme-drawer-handle {
    display: block;
    width: 40px;
    height: 4px;
    margin: 10px auto 2px;
    border-radius: 999px;
    background: #d5d1c7;
  }

  .programme-drawer-header {
    padding: 12px 16px;
  }

  .programme-drawer-close {
    min-height: 44px;
    padding: 8px 14px;
  }

  .programme-drawer-body {
    padding: 16px 16px max(24px, env(safe-area-inset-bottom));
  }

  .programme-drawer-enter-from .programme-drawer-panel,
  .programme-drawer-leave-to .programme-drawer-panel {
    transform: translateY(100%);
  }

  .programme-paste-trigger,
  .programme-foot-btn,
  .programme-panel-add-btn {
    min-height: 44px;
  }

  .programme-panel-card-top {
    flex-wrap: wrap;
  }

  .programme-panel-card-controls {
    width: 100%;
    justify-content: space-between;
  }

  .programme-panel-remove {
    width: 44px;
    height: 44px;
  }

  .programme-panel-input.app-form-control {
    min-height: 44px;
    height: 44px;
    font-size: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .programme-cell-editor,
  .programme-cell-add,
  .programme-edit-button,
  .programme-panel-add-btn,
  .programme-panel-remove,
  .programme-inline-speaker.app-form-control::placeholder,
  .programme-drawer-enter-active,
  .programme-drawer-leave-active,
  .programme-drawer-enter-active .programme-drawer-panel,
  .programme-drawer-leave-active .programme-drawer-panel {
    transition: none;
  }
}
</style>
