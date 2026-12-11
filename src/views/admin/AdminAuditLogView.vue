<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { resolveAuditLogSection, type AuditLogSection } from '@/src/lib/organizer-workspace-sections';
import AppDropdown from '@/src/components/AppDropdown.vue';
import MobileSectionPicker from '@/src/components/MobileSectionPicker.vue';
import AppPagination from '@/src/components/AppPagination.vue';
import AppCopyButton from '@/src/components/ui/AppCopyButton.vue';
import BoneyardPageSkeleton from '@/src/components/ui/BoneyardPageSkeleton.vue';
import AdminEmailPreviewsView from '@/src/views/admin/AdminEmailPreviewsView.vue';
import AdminShortLinksState from '@/src/components/admin/AdminShortLinksState.vue';
import { deleteEventById, fetchAdminArchivedEvents, fetchAdminAuditLog, fetchAdminShortLinks, queryKeys, regenerateAdminShortLink, restoreArchivedEvent, revokeAdminShortLink, type AdminAuditLogEntry, type ArchivedEvent, type EmailHealthLevel, type RecentEmailDelivery, type RecentEventBlast } from '@/src/lib/api';
import { copyTextToClipboard } from '@/src/lib/clipboard';
import { notify } from '@/src/lib/notify';

const AUDIT_LOG_LIMIT = 80;
const AUDIT_LOG_PAGE_SIZE = 4;
const DELIVERY_LOG_PAGE_SIZE = 5;

interface AuditLogGroup {
  key: string;
  actorLabel: string;
  count: number;
  logs: AdminAuditLogEntry[];
}

type DeliveryActivityView = 'messages' | 'blasts';
type ShortLinkStatusFilter = 'active' | 'revoked';
interface ShortLinkMenuPosition {
  left: number;
  top: number;
}

const route = useRoute();
const router = useRouter();
const filters = reactive({
  action: '',
  target_type: '',
});
const groupByActorEmail = ref(false);
const page = ref(1);
const deliveryPage = ref(1);
const blastDeliveryPage = ref(1);
const deliveryActivityView = ref<DeliveryActivityView>('messages');
const activeSection = computed(() => resolveAuditLogSection(route.query.section));
const auditSectionOptions = [
  { value: 'activity', label: 'Activity' },
  { value: 'email-delivery', label: 'Email delivery' },
  { value: 'email-previews', label: 'Email previews' },
  { value: 'short-links', label: 'Short links' },
  { value: 'archived-events', label: 'Archived events' },
];
const shortLinkMessage = ref('');
const copiedShortLinkId = ref<string | null>(null);
const copyingShortLinkId = ref<string | null>(null);
const shortLinkStatusFilter = ref<ShortLinkStatusFilter>('active');
const openShortLinkMenuId = ref<string | null>(null);
const shortLinkMenuPosition = ref<ShortLinkMenuPosition | null>(null);
const queryClient = useQueryClient();
const selectedAuditLogId = ref<string | null>(null);
const auditFiltersExpanded = ref(false);
const auditFiltersShell = ref<HTMLElement | null>(null);
const auditActivitySummary = ref<HTMLElement | null>(null);
const auditDrawerCloseButton = ref<HTMLButtonElement | null>(null);
const auditDrawerPanel = ref<HTMLElement | null>(null);
const auditFiltersHeight = ref(0);
const auditActivitySummaryHeight = ref(0);
let auditStickyResizeObserver: ResizeObserver | undefined;
let auditDrawerTrigger: HTMLElement | null = null;
let copiedShortLinkResetTimer: number | undefined;

const auditFilters = computed(() => ({
  action: filters.action.trim(),
  target_type: filters.target_type.trim(),
  limit: String(AUDIT_LOG_LIMIT),
}));

const auditQuery = useQuery({
  queryKey: computed(() => queryKeys.adminAuditLog(auditFilters.value)),
  queryFn: () => fetchAdminAuditLog(auditFilters.value),
});
const shortLinksQuery = useQuery({ queryKey: queryKeys.adminShortLinks, queryFn: fetchAdminShortLinks });
const archivedEventsQuery = useQuery({ queryKey: queryKeys.adminArchivedEvents, queryFn: fetchAdminArchivedEvents });
const revokeShortLinkMutation = useMutation({
  mutationFn: revokeAdminShortLink,
  onSuccess: async () => {
    shortLinkMessage.value = 'Short link revoked.';
    await queryClient.invalidateQueries({ queryKey: queryKeys.adminShortLinks });
    await queryClient.invalidateQueries({ queryKey: queryKeys.adminAuditLog() });
  },
  onError: (error) => { shortLinkMessage.value = error instanceof Error ? error.message : 'Unable to revoke the short link.'; },
});
const regenerateShortLinkMutation = useMutation({
  mutationFn: regenerateAdminShortLink,
  onSuccess: async (link) => {
    shortLinkMessage.value = `${link.url} is ready to share.`;
    await queryClient.invalidateQueries({ queryKey: queryKeys.adminShortLinks });
    await queryClient.invalidateQueries({ queryKey: queryKeys.adminAuditLog() });
  },
  onError: (error) => { shortLinkMessage.value = error instanceof Error ? error.message : 'Unable to regenerate the short link.'; },
});
const restoreArchivedEventMutation = useMutation({
  mutationFn: restoreArchivedEvent,
  onSuccess: async () => {
    notify.success('Event restored.');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.adminArchivedEvents }),
      queryClient.invalidateQueries({ queryKey: queryKeys.events }),
      queryClient.invalidateQueries({ queryKey: queryKeys.publicMeetups }),
      queryClient.invalidateQueries({ queryKey: queryKeys.adminShortLinks }),
      queryClient.invalidateQueries({ queryKey: ['admin-audit-log'] }),
    ]);
  },
  onError: (error) => notify.error(error instanceof Error ? error.message : 'Unable to restore the event.'),
});
const hardDeleteArchivedEventMutation = useMutation({
  mutationFn: (eventId: string) => deleteEventById(eventId, 'hard'),
  onSuccess: async () => {
    notify.success('Archived event permanently deleted.');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.adminArchivedEvents }),
      queryClient.invalidateQueries({ queryKey: queryKeys.events }),
      queryClient.invalidateQueries({ queryKey: queryKeys.adminShortLinks }),
      queryClient.invalidateQueries({ queryKey: ['admin-audit-log'] }),
    ]);
  },
  onError: (error) => notify.error(error instanceof Error ? error.message : 'Unable to delete the archived event.'),
});

const logs = computed(() => auditQuery.data.value?.logs ?? []);
const allShortLinks = computed(() => shortLinksQuery.data.value?.links ?? []);
const shortLinksError = computed(() => shortLinksQuery.error.value?.message ?? '');
const archivedEvents = computed(() => archivedEventsQuery.data.value?.events ?? []);
const visibleShortLinks = computed(() => allShortLinks.value.filter((link) => link.status === shortLinkStatusFilter.value));
const activeShortLinkCount = computed(() => allShortLinks.value.filter((link) => link.status === 'active').length);
const revokedShortLinkCount = computed(() => allShortLinks.value.filter((link) => link.status === 'revoked').length);
const emailHealth = computed(() => auditQuery.data.value?.email_health ?? null);
const emailOutbox = computed(() => auditQuery.data.value?.email_outbox ?? null);
const blastCapacity = computed(() => auditQuery.data.value?.blast_capacity ?? null);
const recentEmailDeliveries = computed(() => auditQuery.data.value?.recent_email_deliveries ?? []);
const recentEventBlasts = computed(() => auditQuery.data.value?.recent_event_blasts ?? []);
const selectedAuditLog = computed(() => logs.value.find((log) => log.id === selectedAuditLogId.value) ?? null);
const loading = computed(() => auditQuery.isPending.value);
const error = computed(() => auditQuery.error.value?.message ?? '');
const actionOptions = computed(() => [...new Set(logs.value.map((log) => log.action))].sort());
const targetTypeOptions = computed(() => [...new Set(logs.value.map((log) => log.target_type).filter((value): value is string => Boolean(value)))].sort());
const actionDropdownOptions = computed(() => [
  { value: '', label: 'All actions' },
  ...actionOptions.value.map((action) => ({ value: action, label: actionLabel(action) })),
]);
const targetTypeDropdownOptions = computed(() => [
  { value: '', label: 'All targets' },
  ...targetTypeOptions.value.map((targetType) => ({ value: targetType, label: targetType })),
]);
const orderedLogs = computed(() => {
  const nextLogs = [...logs.value];

  if (!groupByActorEmail.value) return nextLogs;

  return nextLogs.sort((first, second) => {
    const actorComparison = actorLabel(first).localeCompare(actorLabel(second), undefined, { sensitivity: 'base' });

    if (actorComparison !== 0) return actorComparison;

    return new Date(second.created_at).getTime() - new Date(first.created_at).getTime();
  });
});
const pageCount = computed(() => Math.max(1, Math.ceil(orderedLogs.value.length / AUDIT_LOG_PAGE_SIZE)));
const pageStart = computed(() => (orderedLogs.value.length === 0 ? 0 : (page.value - 1) * AUDIT_LOG_PAGE_SIZE + 1));
const pageEnd = computed(() => Math.min(orderedLogs.value.length, page.value * AUDIT_LOG_PAGE_SIZE));
const deliveryPageCount = computed(() => Math.max(1, Math.ceil(recentEmailDeliveries.value.length / DELIVERY_LOG_PAGE_SIZE)));
const deliveryPageStart = computed(() => (
  recentEmailDeliveries.value.length === 0 ? 0 : (deliveryPage.value - 1) * DELIVERY_LOG_PAGE_SIZE + 1
));
const deliveryPageEnd = computed(() => Math.min(recentEmailDeliveries.value.length, deliveryPage.value * DELIVERY_LOG_PAGE_SIZE));
const paginatedRecentEmailDeliveries = computed(() => {
  const start = (deliveryPage.value - 1) * DELIVERY_LOG_PAGE_SIZE;

  return recentEmailDeliveries.value.slice(start, start + DELIVERY_LOG_PAGE_SIZE);
});
const blastDeliveryPageCount = computed(() => Math.max(1, Math.ceil(recentEventBlasts.value.length / DELIVERY_LOG_PAGE_SIZE)));
const blastDeliveryPageStart = computed(() => (
  recentEventBlasts.value.length === 0 ? 0 : (blastDeliveryPage.value - 1) * DELIVERY_LOG_PAGE_SIZE + 1
));
const blastDeliveryPageEnd = computed(() => Math.min(recentEventBlasts.value.length, blastDeliveryPage.value * DELIVERY_LOG_PAGE_SIZE));
const paginatedRecentEventBlasts = computed(() => {
  const start = (blastDeliveryPage.value - 1) * DELIVERY_LOG_PAGE_SIZE;

  return recentEventBlasts.value.slice(start, start + DELIVERY_LOG_PAGE_SIZE);
});
const paginatedLogs = computed(() => {
  const start = (page.value - 1) * AUDIT_LOG_PAGE_SIZE;

  return orderedLogs.value.slice(start, start + AUDIT_LOG_PAGE_SIZE);
});
const actorLogCounts = computed(() => orderedLogs.value.reduce((counts, log) => {
  const key = actorKey(log);

  counts.set(key, (counts.get(key) ?? 0) + 1);

  return counts;
}, new Map<string, number>()));
const visibleLogGroups = computed<AuditLogGroup[]>(() => {
  if (!groupByActorEmail.value) {
    return [{ key: 'all', actorLabel: '', count: paginatedLogs.value.length, logs: paginatedLogs.value }];
  }

  return paginatedLogs.value.reduce<AuditLogGroup[]>((groups, log) => {
    const key = actorKey(log);
    let group = groups.find((item) => item.key === key);

    if (!group) {
      group = {
        key,
        actorLabel: actorLabel(log),
        count: actorLogCounts.value.get(key) ?? 0,
        logs: [],
      };
      groups.push(group);
    }
    group.logs.push(log);

    return groups;
  }, []);
});
const hasActiveAuditControls = computed(() => Boolean(filters.action || filters.target_type || groupByActorEmail.value));
const auditStickyStyle = computed(() => ({
  '--audit-log-filters-height': `${auditFiltersHeight.value}px`,
  '--audit-log-activity-summary-height': `${auditActivitySummaryHeight.value}px`,
}));
const auditActivitySummaryStyle = computed(() => ({
  top: 'var(--audit-log-filters-height)',
}));
const auditTableHeaderStyle = computed(() => ({
  top: 'calc(var(--audit-log-filters-height) + var(--audit-log-activity-summary-height))',
}));
const activeSectionTransition = ref<'forward' | 'backward'>('forward');

function updateAuditStickyHeights() {
  auditFiltersHeight.value = auditFiltersShell.value?.offsetHeight ?? 0;
  auditActivitySummaryHeight.value = auditActivitySummary.value?.offsetHeight ?? 0;
}

function syncAuditStickyObserver() {
  auditStickyResizeObserver?.disconnect();

  if (auditFiltersShell.value) {
    auditStickyResizeObserver?.observe(auditFiltersShell.value);
  }

  if (auditActivitySummary.value) {
    auditStickyResizeObserver?.observe(auditActivitySummary.value);
  }

  updateAuditStickyHeights();
}

watch(pageCount, (nextPageCount) => {
  if (page.value > nextPageCount) {
    page.value = nextPageCount;
  }
});

watch(deliveryPageCount, (nextPageCount) => {
  if (deliveryPage.value > nextPageCount) {
    deliveryPage.value = nextPageCount;
  }
});

watch(blastDeliveryPageCount, (nextPageCount) => {
  if (blastDeliveryPage.value > nextPageCount) {
    blastDeliveryPage.value = nextPageCount;
  }
});

watch(recentEmailDeliveries, () => {
  deliveryPage.value = 1;
});

watch(recentEventBlasts, () => {
  blastDeliveryPage.value = 1;
});

watch(logs, (nextLogs) => {
  if (selectedAuditLogId.value && !nextLogs.some((log) => log.id === selectedAuditLogId.value)) {
    closeAuditDrawer();
  }
});

watch([() => filters.action, () => filters.target_type, groupByActorEmail], () => {
  page.value = 1;
});

watch(loading, () => {
  void nextTick(syncAuditStickyObserver);
});

watch(activeSection, () => {
  closeShortLinkMenu();
  if (selectedAuditLogId.value) closeAuditDrawer();
  void nextTick(syncAuditStickyObserver);
});

function formatDateTime(value: string): string {
  const date = new Date(value);
  const includeYear = date.getFullYear() !== new Date().getFullYear();
  const dateLabel = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);

  return `${dateLabel} · ${timeLabel}`;
}

function actorRoleLabel(role: string | null): string {
  if (role === 'owner') return 'Owner';
  if (role === 'organizer') return 'Organizer';
  if (role === 'volunteer') return 'Volunteer';

  return 'System';
}

function quotaMetric(used: number | null, limit: number): string {
  return used === null ? `Awaiting first send / ${limit.toLocaleString()}` : `${used.toLocaleString()} / ${limit.toLocaleString()}`;
}

function healthLabel(level: EmailHealthLevel): string {
  if (level === 'warning') return 'Watch';
  if (level === 'high') return 'Near limit';
  if (level === 'exhausted') return 'Limit reached';

  return 'Healthy';
}

function healthTone(level: EmailHealthLevel): string {
  if (level === 'warning') return 'border-dc-yellow bg-dc-yellow/15 text-dc-ink';
  if (level === 'high') return 'border-dc-pink bg-dc-pink/10 text-dc-pink';
  if (level === 'exhausted') return 'border-red-600 bg-red-50 text-red-700';

  return 'border-emerald-500 bg-emerald-50 text-emerald-700';
}

function deliverySourceLabel(source: RecentEmailDelivery['source']): string {
  if (source === 'community_submission') return 'Community listing';
  if (source === 'speaker_archive') return 'Speaker archive';
  if (source === 'speaker_proposal') return 'Speaker proposal';

  return 'Registration';
}

function deliveryStatusLabel(status: RecentEmailDelivery['status']): string {
  if (status === 'accepted') return 'Accepted';
  if (status === 'failed') return 'Failed';

  return 'Queued';
}

function deliveryDetail(delivery: RecentEmailDelivery): string {
  if (delivery.status === 'accepted') return 'Accepted by Resend';
  if (delivery.status === 'failed') return delivery.last_error ?? 'Provider did not accept the request';

  return 'Awaiting delivery attempt';
}

function blastStatusLabel(status: RecentEventBlast['status']): string {
  if (status === 'sent') return 'Sent to provider';
  if (status === 'scheduled') return 'Scheduled';
  if (status === 'needs_capacity') return 'Needs capacity';
  if (status === 'failed') return 'Failed';

  return 'Preparing';
}

function blastStatusTone(status: RecentEventBlast['status']): string {
  if (status === 'sent') return 'audit-log-broadcast-status--sent';
  if (status === 'scheduled') return 'audit-log-broadcast-status--scheduled';
  if (status === 'needs_capacity') return 'audit-log-broadcast-status--needs-capacity';
  if (status === 'failed') return 'audit-log-broadcast-status--failed';

  return 'audit-log-broadcast-status--preparing';
}

function archivedEventRestoreLabel(event: ArchivedEvent): string {
  if (event.can_restore) return 'Restorable';
  if (event.restore_blocker === 'expired') return 'Expired';
  if (event.restore_blocker === 'event_ended') return 'Event ended';

  return 'Locked';
}

function archivedEventRestoreDetail(event: ArchivedEvent): string {
  if (event.can_restore && event.restore_until) return `Can restore until ${formatDateTime(event.restore_until)}.`;
  if (event.restore_blocker === 'expired') return 'The restore window has expired.';
  if (event.restore_blocker === 'event_ended') return 'The event has ended, so restoring it would serve stale public links.';

  return 'This archived event cannot be restored.';
}

function actionLabel(value: string): string {
  return value.replace(/\./g, ' / ');
}

function activityActionSummary(value: string): string {
  return value
    .split('.')
    .filter(Boolean)
    .map((segment) => segment
      .split(/[_-]+/)
      .filter(Boolean)
      .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`)
      .join(' '))
    .join(' · ');
}

function metadataEntries(log: AdminAuditLogEntry): Array<[string, unknown]> {
  return Object.entries(log.metadata ?? {})
    .filter(([, value]) => value !== null && value !== undefined && value !== '');
}

function metadataKeyLabel(key: string): string {
  return key
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}

function metadataValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  return JSON.stringify(value);
}

function actorLabel(log: AdminAuditLogEntry): string {
  return log.actor_email?.trim() || 'System';
}

function actorKey(log: AdminAuditLogEntry): string {
  return actorLabel(log).toLowerCase();
}

function toggleGroupByActorEmail() {
  groupByActorEmail.value = !groupByActorEmail.value;
}

function clearFilters() {
  filters.action = '';
  filters.target_type = '';
  groupByActorEmail.value = false;
  page.value = 1;
}

function selectSection(section: AuditLogSection) {
  if (activeSection.value === section) return;
  const order: AuditLogSection[] = ['activity', 'email-delivery', 'email-previews', 'short-links', 'archived-events'];

  activeSectionTransition.value = order.indexOf(section) > order.indexOf(activeSection.value) ? 'forward' : 'backward';
  void router.push({ path: route.path, query: { ...route.query, section } });
}

function shortLinkDestinationLabel(destination: 'monthly_cfp' | 'event_registration' | 'event_feedback' | 'conference_cfp' | 'conference_ticket_purchase' | 'volunteer_intake' | 'volunteer_follow_up_test'): string {
  if (destination === 'volunteer_intake') return 'Volunteer form';
  if (destination === 'volunteer_follow_up_test') return 'Volunteer test form';
  if (destination === 'conference_cfp') return 'Conference CFP';
  if (destination === 'conference_ticket_purchase') return 'Ticket purchase';
  if (destination === 'monthly_cfp') return 'Monthly CFP';
  if (destination === 'event_feedback') return 'Event feedback';

  return 'Registration';
}

function toggleShortLinkMenu(linkId: string, event: MouseEvent) {
  if (openShortLinkMenuId.value === linkId) {
    closeShortLinkMenu();

    return;
  }

  const trigger = event.currentTarget;

  if (!(trigger instanceof HTMLElement)) return;

  const rect = trigger.getBoundingClientRect();
  const menuWidth = 160;
  const menuHeight = 128;
  const gutter = 8;
  const openAbove = rect.bottom + gutter + menuHeight > window.innerHeight;

  shortLinkMenuPosition.value = {
    left: Math.min(Math.max(gutter, rect.right - menuWidth), window.innerWidth - menuWidth - gutter),
    top: openAbove
      ? Math.max(gutter, rect.top - gutter - menuHeight)
      : Math.min(rect.bottom + gutter, window.innerHeight - menuHeight - gutter),
  };
  openShortLinkMenuId.value = linkId;
}

function closeShortLinkMenu() {
  openShortLinkMenuId.value = null;
  shortLinkMenuPosition.value = null;
}

function manageShortLink(action: 'regenerate' | 'revoke') {
  const linkId = openShortLinkMenuId.value;

  if (!linkId) return;
  closeShortLinkMenu();
  if (action === 'regenerate') regenerateShortLinkMutation.mutate(linkId);
  else revokeShortLinkMutation.mutate(linkId);
}

async function copyShortLink(linkId: string, value: string) {
  copyingShortLinkId.value = linkId;
  try {
    await copyTextToClipboard(value);
    copyingShortLinkId.value = null;
    copiedShortLinkId.value = linkId;
    if (copiedShortLinkResetTimer !== undefined) window.clearTimeout(copiedShortLinkResetTimer);
    copiedShortLinkResetTimer = window.setTimeout(() => {
      copiedShortLinkId.value = null;
      copiedShortLinkResetTimer = undefined;
    }, 1600);
    closeShortLinkMenu();
  } catch {
    copyingShortLinkId.value = null;
    shortLinkMessage.value = 'Copy failed. Select the link and copy it manually.';
  }
}

function handleDocumentPointerDown(event: PointerEvent) {
  const target = event.target;

  if (target instanceof Element && target.closest('[data-short-link-menu]')) return;
  closeShortLinkMenu();
}

function openAuditDrawer(log: AdminAuditLogEntry, event?: Event) {
  auditDrawerTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  selectedAuditLogId.value = log.id;
  void nextTick(() => auditDrawerCloseButton.value?.focus());
}

function closeAuditDrawer() {
  if (!selectedAuditLogId.value) return;
  selectedAuditLogId.value = null;
  const trigger = auditDrawerTrigger;

  auditDrawerTrigger = null;
  void nextTick(() => trigger?.focus());
}

function handleAuditDrawerKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && openShortLinkMenuId.value) {
    closeShortLinkMenu();

    return;
  }
  if (event.key === 'Escape' && selectedAuditLog.value) {
    closeAuditDrawer();

    return;
  }

  if (event.key !== 'Tab' || !selectedAuditLog.value || !auditDrawerPanel.value) return;
  const focusable = Array.from(auditDrawerPanel.value.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
  ));
  const first = focusable[0];
  const last = focusable.at(-1);

  if (!first || !last) return;

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') {
    auditStickyResizeObserver = new ResizeObserver(updateAuditStickyHeights);
  }

  window.addEventListener('resize', updateAuditStickyHeights);
  window.addEventListener('keydown', handleAuditDrawerKeydown);
  document.addEventListener('pointerdown', handleDocumentPointerDown);
  void nextTick(syncAuditStickyObserver);
});

onUnmounted(() => {
  auditStickyResizeObserver?.disconnect();
  window.removeEventListener('resize', updateAuditStickyHeights);
  window.removeEventListener('keydown', handleAuditDrawerKeydown);
  document.removeEventListener('pointerdown', handleDocumentPointerDown);
  if (copiedShortLinkResetTimer !== undefined) window.clearTimeout(copiedShortLinkResetTimer);
});
</script>

<template>
  <div class="editorial-page flex h-full min-h-0 flex-col">
    <div class="editorial-wrap flex w-full flex-1 min-h-0 flex-col">
      <div class="editorial-header audit-log-header">
        <p class="editorial-eyebrow">security ledger</p>
        <h1 class="editorial-title">Audit Log</h1>
        <p class="editorial-copy max-w-3xl">
          Review organizer actions alongside the health of essential delivery systems.
        </p>
      </div>

      <div v-if="error" class="mb-6 rounded-md border-2 border-red-700 bg-red-50 p-4 text-sm font-semibold text-red-800">
        {{ error }}
      </div>

      <BoneyardPageSkeleton v-if="loading" name="admin-audit-log" label="audit log" layout="table" />

      <div v-else class="flex w-full flex-1 min-h-0 flex-col" :style="auditStickyStyle">
        <MobileSectionPicker
          class="mb-5 md:hidden"
          :model-value="activeSection"
          label="Audit section"
          :options="auditSectionOptions"
          @update:model-value="selectSection(resolveAuditLogSection($event))"
        />
        <nav class="audit-log-tabs underline-section-nav mb-5 hidden md:flex" role="tablist" aria-label="Audit Log sections">
          <button
            id="audit-log-tab-activity"
            type="button"
            role="tab"
            class="audit-log-tab underline-section-tab"
            :aria-selected="activeSection === 'activity'"
            aria-controls="audit-log-panel-activity"
            @click="selectSection('activity')"
          >
            <span class="underline-section-tab__content">
              <svg class="audit-log-tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <rect x="3" y="3" width="5.5" height="5.5" rx="1" />
                <rect x="11.5" y="3" width="5.5" height="5.5" rx="1" />
                <rect x="3" y="11.5" width="5.5" height="5.5" rx="1" />
                <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1" />
              </svg>
              <span>Activity</span>
            </span>
          </button>
          <button
            id="audit-log-tab-email-delivery"
            type="button"
            role="tab"
            class="audit-log-tab underline-section-tab"
            :aria-selected="activeSection === 'email-delivery'"
            aria-controls="audit-log-panel-email-delivery"
            @click="selectSection('email-delivery')"
          >
            <span class="underline-section-tab__content">
              <svg class="audit-log-tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <rect x="2.75" y="4.25" width="14.5" height="11.5" rx="1.5" />
                <path d="m3.75 5.5 6.25 5 6.25-5" />
              </svg>
              <span>Email delivery</span>
            </span>
          </button>
          <button
            id="audit-log-tab-email-previews"
            type="button"
            role="tab"
            class="audit-log-tab underline-section-tab"
            :aria-selected="activeSection === 'email-previews'"
            aria-controls="audit-log-panel-email-previews"
            @click="selectSection('email-previews')"
          >
            <span class="underline-section-tab__content">
              <svg class="audit-log-tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <rect x="2.75" y="3.25" width="14.5" height="10.5" rx="1.5" />
                <path d="m3.75 4.75 6.25 4.75 6.25-4.75" />
                <path d="M7 16.5h6" />
              </svg>
              <span>Email previews</span>
            </span>
          </button>
          <button
            id="audit-log-tab-short-links"
            type="button"
            role="tab"
            class="audit-log-tab underline-section-tab"
            :aria-selected="activeSection === 'short-links'"
            aria-controls="audit-log-panel-short-links"
            @click="selectSection('short-links')"
          >
            <span class="underline-section-tab__content">
              <svg class="audit-log-tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M7.25 12.75 5.5 14.5a3 3 0 0 1-4.25-4.25L4 7.5" />
                <path d="m12.75 7.25 1.75-1.75a3 3 0 0 1 4.25 4.25L16 12.5" />
                <path d="m6.75 13.25 6.5-6.5" />
              </svg>
              <span>Short links</span>
            </span>
          </button>
          <button
            id="audit-log-tab-archived-events"
            type="button"
            role="tab"
            class="audit-log-tab underline-section-tab"
            :aria-selected="activeSection === 'archived-events'"
            aria-controls="audit-log-panel-archived-events"
            @click="selectSection('archived-events')"
          >
            <span class="underline-section-tab__content">
              <svg class="audit-log-tab-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M3.5 6.5h13" />
                <path d="M6.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 13.5 5v1.5" />
                <path d="m5 6.5.75 9.5h8.5L15 6.5" />
                <path d="M8 10h4" />
              </svg>
              <span>Archived events</span>
            </span>
          </button>
        </nav>

        <Transition :name="`audit-log-panel-${activeSectionTransition}`" mode="out-in">
          <div v-if="activeSection === 'activity'" id="audit-log-panel-activity" key="activity" role="tabpanel" aria-labelledby="audit-log-tab-activity" class="flex flex-1 min-h-0 flex-col">
            <section ref="auditFiltersShell" data-audit-filters class="sticky top-0 z-30 mb-5 bg-dc-cream/95 pb-3 pt-1 backdrop-blur">
          <button
            type="button"
            class="audit-mobile-filter-toggle md:hidden"
            :aria-expanded="auditFiltersExpanded"
            aria-controls="audit-filter-fields"
            @click="auditFiltersExpanded = !auditFiltersExpanded"
          >
            {{ auditFiltersExpanded ? 'Hide filters' : 'Filter activity' }}<span v-if="hasActiveAuditControls"> · Active</span>
          </button>
          <div id="audit-filter-fields" class="rounded-md border border-dc-border bg-dc-paper p-4" :class="{ 'hidden md:block': !auditFiltersExpanded }">
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,16rem)_minmax(0,16rem)_auto_auto] lg:items-end">
              <AppDropdown
                v-model="filters.action"
                label="Action"
                :options="actionDropdownOptions"
                menu-class="lg:w-72"
              />
              <AppDropdown
                v-model="filters.target_type"
                label="Target"
                :options="targetTypeDropdownOptions"
                menu-class="lg:w-64"
              />
              <button
                type="button"
                class="motion-press min-h-[50px] rounded-md border-2 border-dc-ink px-4 py-3 font-mono text-sm font-semibold uppercase tracking-wide text-dc-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dc-ink/25"
                :class="groupByActorEmail ? 'bg-dc-yellow' : 'bg-dc-paper hover:bg-dc-paper-warm'"
                :aria-pressed="groupByActorEmail"
                @click="toggleGroupByActorEmail"
              >
                {{ groupByActorEmail ? 'Grouped by email' : 'Group by email' }}
              </button>
              <button
                type="button"
                class="editorial-secondary-action min-h-[50px] justify-center px-4"
                :disabled="!hasActiveAuditControls"
                @click="clearFilters"
              >
                Clear
              </button>
            </div>
          </div>
            </section>

            <section class="flex flex-col rounded-md border border-dc-border bg-dc-paper">
          <div
            ref="auditActivitySummary"
            data-audit-activity-summary
            class="sticky z-20 shrink-0 flex flex-col gap-2 rounded-t-md border-b border-dc-border bg-dc-paper-warm px-4 py-3 sm:flex-row sm:items-end sm:justify-between"
            :style="auditActivitySummaryStyle"
          >
            <div>
              <p class="editorial-eyebrow mb-1">activity</p>
              <h2 class="text-xl font-bold tracking-tight text-dc-ink">{{ orderedLogs.length }} recent item{{ orderedLogs.length === 1 ? '' : 's' }}</h2>
            </div>
            <p class="font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-gray">
              Owner only
            </p>
          </div>

          <div v-if="logs.length === 0" class="flex-1 px-4 py-10 text-sm text-dc-gray">
            No audit rows match these filters.
          </div>
          <template v-else>
            <div
              data-audit-table-header
              class="sticky z-10 hidden overflow-hidden border-b border-dc-border bg-dc-paper-warm md:block"
              :style="auditTableHeaderStyle"
            >
              <table class="w-full table-fixed text-left">
                <colgroup>
                  <col class="w-[13%]">
                  <col class="w-[6%]">
                  <col class="w-[28%]">
                  <col class="w-[47%]">
                  <col class="w-[6%]">
                </colgroup>
                <thead class="font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-gray">
                  <tr>
                    <th class="px-4 py-2">When</th>
                    <th class="px-2 py-2 text-center"><span class="sr-only">Role</span></th>
                    <th class="px-3 py-2">Email</th>
                    <th class="px-3 py-2">Activity</th>
                    <th class="px-3 py-2"><span class="sr-only">Open details</span></th>
                  </tr>
                </thead>
              </table>
            </div>
            <div class="md:hidden">
              <div v-for="group in visibleLogGroups" :key="group.key">
                <p v-if="groupByActorEmail" class="bg-dc-cream/70 px-4 py-2 text-sm font-semibold">{{ group.actorLabel }} · {{ group.count }} items</p>
                <ul class="audit-mobile-list" aria-label="Audit activity">
                  <li v-for="log in group.logs" :key="log.id">
                    <button
                      type="button"
                      class="audit-mobile-record"
                      :aria-label="`Open details for ${activityActionSummary(log.action)}`"
                      @click="openAuditDrawer(log, $event)"
                    >
                      <strong>{{ activityActionSummary(log.action) }}</strong>
                      <span class="audit-mobile-muted">{{ actorLabel(log) }} · {{ actorRoleLabel(log.actor_role) }}</span>
                      <span class="audit-mobile-muted">{{ formatDateTime(log.created_at) }}</span>
                    </button>
                  </li>
                </ul>
              </div>
            </div>
            <div class="hidden overflow-hidden md:block">
              <table class="w-full table-fixed text-left">
                <colgroup>
                  <col class="w-[13%]">
                  <col class="w-[6%]">
                  <col class="w-[28%]">
                  <col class="w-[47%]">
                  <col class="w-[6%]">
                </colgroup>
                <tbody class="divide-y divide-dc-border">
                  <template v-for="group in visibleLogGroups" :key="group.key">
                    <tr v-if="groupByActorEmail" class="bg-dc-cream/70">
                      <td colspan="5" class="px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-gray">
                        <span class="text-dc-ink">{{ group.actorLabel }}</span>
                        <span class="ml-2">{{ group.count }} item{{ group.count === 1 ? '' : 's' }}</span>
                      </td>
                    </tr>
                    <tr
                      v-for="log in group.logs"
                      :key="log.id"
                      class="audit-log-activity-row"
                      tabindex="0"
                      role="button"
                      :aria-label="`Open details for ${activityActionSummary(log.action)}`"
                      @click="openAuditDrawer(log, $event)"
                      @keydown.enter.prevent="openAuditDrawer(log, $event)"
                      @keydown.space.prevent="openAuditDrawer(log, $event)"
                    >
                      <td class="whitespace-nowrap px-4 py-2 align-middle font-mono text-[11px] font-semibold leading-none text-dc-gray">{{ formatDateTime(log.created_at) }}</td>
                      <td class="px-2 py-2 align-middle text-center">
                        <span class="audit-log-role-icon" :class="`audit-log-role-icon--${log.actor_role ?? 'system'}`" :title="actorRoleLabel(log.actor_role)">
                          <svg v-if="log.actor_role === 'owner'" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m3.5 6.75 3.6 3.1L10 4l2.9 5.85 3.6-3.1-1.35 7.5h-10.3L3.5 6.75Z" /><path d="M5 16h10" /></svg>
                          <svg v-else-if="log.actor_role === 'organizer'" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="7.25" cy="6.75" r="2.25" /><path d="M3.25 15.5c.45-2.25 2-3.5 4-3.5s3.55 1.25 4 3.5M13.5 5.25a2 2 0 0 1 0 4M14.25 11.75c1.35.3 2.25 1.2 2.55 2.8" /></svg>
                          <svg v-else-if="log.actor_role === 'volunteer'" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 16s-5-3.1-5-7.05c0-1.5 1.05-2.7 2.5-2.7 1.05 0 1.95.6 2.5 1.5.55-.9 1.45-1.5 2.5-1.5 1.45 0 2.5 1.2 2.5 2.7C15 12.9 10 16 10 16Z" /></svg>
                          <svg v-else viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="2" /><path d="M7 10h6M10 7v6" /></svg>
                          <span class="sr-only">{{ actorRoleLabel(log.actor_role) }}</span>
                        </span>
                      </td>
                      <td class="px-3 py-2 align-middle">
                        <p class="truncate text-sm font-semibold leading-none text-dc-ink">{{ log.actor_email ?? 'System' }}</p>
                      </td>
                      <td class="px-3 py-2 align-middle text-sm font-semibold text-dc-ink">
                        <span class="block truncate">{{ activityActionSummary(log.action) }}</span>
                      </td>
                      <td class="audit-log-activity-row__open px-3 py-2 align-middle" aria-hidden="true">
                        <svg viewBox="0 0 20 20" fill="none"><path d="m7.5 4.5 5.5 5.5-5.5 5.5" /></svg>
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </div>
          </template>
          <AppPagination v-model:page="page" :page-count="pageCount" :total="orderedLogs.length" :range-start="pageStart" :range-end="pageEnd" item-label="audit records" aria-label="Audit activity pagination" />
            </section>
          </div>

          <section v-else-if="activeSection === 'email-delivery'" id="audit-log-panel-email-delivery" key="email-delivery" role="tabpanel" aria-labelledby="audit-log-tab-email-delivery" class="audit-log-email-delivery w-full">
            <div class="audit-log-email-delivery__heading">
              <div>
                <p class="editorial-eyebrow mb-1">provider observation</p>
                <h2 class="text-xl font-bold tracking-tight text-dc-ink">Email delivery</h2>
              </div>
              <p class="font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-gray">
                Resend · {{ emailHealth?.last_provider_response_at ? `observed ${formatDateTime(emailHealth.last_provider_response_at)}` : 'awaiting provider response' }}
              </p>
            </div>

            <section class="audit-log-delivery-overview" aria-label="Email capacity overview">
              <article class="audit-log-delivery-overview__capacity">
                <div class="audit-log-delivery-overview__lead">
                  <svg class="audit-log-delivery-row__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M4 19V5" />
                    <path d="M4 19h16" />
                    <path d="m7 15 4-4 3 2 5-6" />
                  </svg>
                  <div>
                    <p>Resend allowance</p>
                    <span>Live provider quota observation. Daily quota resets at 00:00 UTC.</span>
                  </div>
                </div>
                <dl class="audit-log-delivery-overview__quotas">
                  <div>
                    <dt>Today</dt>
                    <dd>{{ quotaMetric(emailHealth?.daily_quota_used ?? null, emailHealth?.daily_quota_limit ?? 100) }}</dd>
                    <span :class="healthTone(emailHealth?.daily_level ?? 'healthy')">{{ healthLabel(emailHealth?.daily_level ?? 'healthy') }}</span>
                  </div>
                  <div>
                    <dt>This month</dt>
                    <dd>{{ quotaMetric(emailHealth?.monthly_quota_used ?? null, emailHealth?.monthly_quota_limit ?? 3000) }}</dd>
                    <span :class="healthTone(emailHealth?.monthly_level ?? 'healthy')">{{ healthLabel(emailHealth?.monthly_level ?? 'healthy') }}</span>
                  </div>
                </dl>
              </article>

              <article class="audit-log-delivery-overview__recovery">
                <div class="audit-log-delivery-overview__lead">
                  <svg class="audit-log-delivery-row__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 3a9 9 0 1 0 9 9" />
                    <path d="M12 7v5l3 2" />
                    <path d="M19 3v4h-4" />
                  </svg>
                  <div>
                    <p>Recovery queue</p>
                    <span>Transactional messages awaiting action.</span>
                  </div>
                </div>
                <div class="audit-log-delivery-overview__recovery-values">
                  <strong>{{ emailOutbox?.pending ?? 0 }} <small>queued</small></strong>
                  <strong :class="(emailOutbox?.failed ?? 0) > 0 ? 'text-red-700' : 'text-dc-ink'">{{ emailOutbox?.failed ?? 0 }} <small>failed</small></strong>
                </div>
              </article>

              <article class="audit-log-delivery-overview__guardrail">
                <div class="audit-log-delivery-overview__lead">
                  <svg class="audit-log-delivery-row__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M4 18V6" />
                    <path d="M4 18h16" />
                    <path d="M8 14h2v-3h2v3h2V8h2v6" />
                  </svg>
                  <div>
                    <p>Blast guardrail</p>
                    <span v-if="blastCapacity?.known">{{ blastCapacity.protected_reserve }} sends protected for transactional delivery.</span>
                    <span v-else>Awaiting a fresh quota observation.</span>
                  </div>
                </div>
                <div class="audit-log-delivery-overview__guardrail-value">
                  <strong>{{ blastCapacity?.safe_recipients_today ?? '—' }}</strong>
                  <span>safe to send today</span>
                </div>
                <p v-if="blastCapacity?.known" class="audit-log-delivery-overview__formula">
                  {{ blastCapacity.daily_limit }} limit · {{ blastCapacity.daily_used }} used · {{ blastCapacity.queued_transactional }} queued · {{ blastCapacity.protected_reserve }} protected
                </p>
              </article>
            </section>

            <p class="audit-log-email-delivery__note">
              Accepted means Resend accepted the message. Inbox delivery and bounce outcomes will appear here once outbound delivery webhooks are enabled.
            </p>

            <div class="audit-log-delivery-history">
              <div class="audit-log-delivery-history__heading">
                <div>
                  <p class="editorial-eyebrow mb-1">delivery activity</p>
                  <h3>Recent email activity</h3>
                </div>
                <div class="audit-log-delivery-history__context" aria-live="polite">
                  <div v-if="deliveryActivityView === 'messages'" class="audit-log-delivery-history__legend" aria-label="Delivery status legend">
                    <span class="audit-log-delivery-history__legend-item audit-log-delivery-history__legend-item--accepted">
                      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m6.75 10 2.1 2.1 4.35-4.35" /></svg>
                      Accepted
                    </span>
                    <span class="audit-log-delivery-history__legend-item audit-log-delivery-history__legend-item--queued">
                      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 6.25v4.1l2.75 1.6" /></svg>
                      Queued
                    </span>
                    <span class="audit-log-delivery-history__legend-item audit-log-delivery-history__legend-item--failed">
                      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m7.75 7.75 4.5 4.5m0-4.5-4.5 4.5" /></svg>
                      Failed
                    </span>
                  </div>
                  <p v-else class="audit-log-delivery-history__caption">Provider acceptance is not inbox delivery.</p>
                </div>
                <div class="audit-log-delivery-history__controls">
                  <div class="audit-log-delivery-history__switch" role="tablist" aria-label="Delivery activity type">
                    <button
                      id="delivery-activity-tab-messages"
                      type="button"
                      role="tab"
                      :aria-selected="deliveryActivityView === 'messages'"
                      aria-controls="delivery-activity-panel-messages"
                      :class="{ 'is-active': deliveryActivityView === 'messages' }"
                      @click="deliveryActivityView = 'messages'"
                    >
                      Messages
                    </button>
                    <button
                      id="delivery-activity-tab-blasts"
                      type="button"
                      role="tab"
                      :aria-selected="deliveryActivityView === 'blasts'"
                      aria-controls="delivery-activity-panel-blasts"
                      :class="{ 'is-active': deliveryActivityView === 'blasts' }"
                      @click="deliveryActivityView = 'blasts'"
                    >
                      Event blasts
                    </button>
                  </div>
                </div>
              </div>

              <div v-if="deliveryActivityView === 'messages'" id="delivery-activity-panel-messages" role="tabpanel" aria-labelledby="delivery-activity-tab-messages">
                  <div v-if="recentEmailDeliveries.length === 0" class="audit-log-delivery-history__empty">
                    No transactional delivery records yet. New registration, listing, and speaker messages will appear here.
                  </div>
                  <div v-else>
                    <ul class="audit-mobile-list md:hidden" aria-label="Email delivery history">
                      <li v-for="delivery in paginatedRecentEmailDeliveries" :key="delivery.id" class="audit-mobile-card">
                        <strong>{{ delivery.label }}</strong>
                        <span class="audit-mobile-muted">{{ deliverySourceLabel(delivery.source) }} · {{ formatDateTime(delivery.occurred_at) }}</span>
                        <dl class="audit-mobile-facts">
                          <div>
                            <dt>Status</dt>
                            <dd>{{ deliveryStatusLabel(delivery.status) }}</dd>
                          </div>
                          <div>
                            <dt>Attempts</dt>
                            <dd>{{ delivery.attempts }}</dd>
                          </div>
                          <div class="audit-mobile-facts__wide">
                            <dt>Detail</dt>
                            <dd>{{ deliveryDetail(delivery) }}</dd>
                          </div>
                        </dl>
                      </li>
                    </ul>
                    <div class="hidden overflow-x-auto md:block">
                      <table class="audit-log-delivery-history__table">
                        <thead>
                          <tr>
                            <th>When</th>
                            <th>Source</th>
                            <th>Message</th>
                            <th>Status</th>
                            <th>Detail</th>
                            <th>Attempts</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr v-for="delivery in paginatedRecentEmailDeliveries" :key="delivery.id">
                            <td>{{ formatDateTime(delivery.occurred_at) }}</td>
                            <td>{{ deliverySourceLabel(delivery.source) }}</td>
                            <td><strong>{{ delivery.label }}</strong></td>
                            <td>
                              <span class="audit-log-delivery-history__status" :class="`audit-log-delivery-history__status--${delivery.status}`" :aria-label="deliveryStatusLabel(delivery.status)" role="img" :title="deliveryStatusLabel(delivery.status)">
                                <svg v-if="delivery.status === 'accepted'" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m6.75 10 2.1 2.1 4.35-4.35" /></svg>
                                <svg v-else-if="delivery.status === 'pending'" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 6.25v4.1l2.75 1.6" /></svg>
                                <svg v-else viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m7.75 7.75 4.5 4.5m0-4.5-4.5 4.5" /></svg>
                              </span>
                            </td>
                            <td><span :title="deliveryDetail(delivery)">{{ deliveryDetail(delivery) }}</span></td>
                            <td>{{ delivery.attempts }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <AppPagination v-model:page="deliveryPage" :page-count="deliveryPageCount" :total="recentEmailDeliveries.length" :range-start="deliveryPageStart" :range-end="deliveryPageEnd" item-label="deliveries" aria-label="Email delivery pagination" />
                </div>

                <div v-else id="delivery-activity-panel-blasts" role="tabpanel" aria-labelledby="delivery-activity-tab-blasts">
                  <div v-if="recentEventBlasts.length === 0" class="audit-log-delivery-history__empty">
                    No event broadcasts have been created yet.
                  </div>
                  <div v-else>
                    <ul class="audit-mobile-list md:hidden" aria-label="Event broadcasts">
                      <li v-for="blast in paginatedRecentEventBlasts" :key="blast.id" class="audit-mobile-card">
                        <strong>{{ blast.subject }}</strong>
                        <span class="audit-mobile-muted">{{ formatDateTime(blast.updated_at) }} · {{ blast.recipient_count }} recipients</span>
                        <span class="audit-log-broadcast-status" :class="blastStatusTone(blast.status)">{{ blastStatusLabel(blast.status) }}</span>
                      </li>
                    </ul>
                    <div class="hidden overflow-x-auto md:block">
                      <table class="audit-log-delivery-history__table audit-log-broadcast-history__table">
                        <thead>
                          <tr>
                            <th>When</th>
                            <th>Broadcast</th>
                            <th>Audience</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr v-for="blast in paginatedRecentEventBlasts" :key="blast.id">
                            <td>{{ formatDateTime(blast.updated_at) }}</td>
                            <td><strong>{{ blast.subject }}</strong></td>
                            <td>{{ blast.recipient_count }} recipients</td>
                            <td><span class="audit-log-broadcast-status" :class="blastStatusTone(blast.status)">{{ blastStatusLabel(blast.status) }}</span></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <AppPagination v-model:page="blastDeliveryPage" :page-count="blastDeliveryPageCount" :total="recentEventBlasts.length" :range-start="blastDeliveryPageStart" :range-end="blastDeliveryPageEnd" item-label="blasts" aria-label="Event blast pagination" />
                </div>
            </div>
          </section>
          <section v-else-if="activeSection === 'email-previews'" id="audit-log-panel-email-previews" key="email-previews" role="tabpanel" aria-labelledby="audit-log-tab-email-previews" class="w-full">
            <AdminEmailPreviewsView />
          </section>
          <section v-else-if="activeSection === 'short-links'" id="audit-log-panel-short-links" key="short-links" role="tabpanel" aria-labelledby="audit-log-tab-short-links" class="audit-log-email-delivery w-full">
            <div class="audit-log-short-links__toolbar">
              <div class="audit-log-short-links__heading">
                <p class="editorial-eyebrow">marketing links</p>
                <h2>Short links</h2>
                <p class="audit-log-short-links__description">Every open public CFP and registration form has one flyer link. Copy the current code here; manage rare changes without leaving the registry.</p>
              </div>
              <div class="audit-log-short-links__filters" role="group" aria-label="Filter short links by status">
                <button type="button" class="motion-press" :class="{ 'audit-log-short-links__filter--active': shortLinkStatusFilter === 'active' }" :aria-pressed="shortLinkStatusFilter === 'active'" @click="shortLinkStatusFilter = 'active'">Active <strong>{{ activeShortLinkCount }}</strong></button>
                <button type="button" class="motion-press" :class="{ 'audit-log-short-links__filter--active': shortLinkStatusFilter === 'revoked' }" :aria-pressed="shortLinkStatusFilter === 'revoked'" @click="shortLinkStatusFilter = 'revoked'">Revoked <strong>{{ revokedShortLinkCount }}</strong></button>
              </div>
              <p v-if="shortLinkMessage" class="audit-log-short-links__message">{{ shortLinkMessage }}</p>
            </div>
            <AdminShortLinksState
              :pending="shortLinksQuery.isPending.value"
              :error="shortLinksQuery.isError.value ? (shortLinksError || 'Unable to load short links.') : ''"
              :total-count="allShortLinks.length"
              :visible-count="visibleShortLinks.length"
              :status-filter="shortLinkStatusFilter"
            >
              <ul class="audit-mobile-list md:hidden" aria-label="Short links">
                <li v-for="link in visibleShortLinks" :key="link.id" class="audit-mobile-card">
                  <strong>{{ link.label }}</strong>
                  <span class="audit-mobile-muted">{{ shortLinkDestinationLabel(link.destination) }}</span>
                  <span class="break-all">{{ link.url.replace('https://', '') }}</span>
                  <dl class="audit-mobile-facts">
                    <div>
                      <dt>Visits</dt>
                      <dd>{{ link.redirect_count.toLocaleString() }}</dd>
                    </div>
                    <div>
                      <dt>Last visited</dt>
                      <dd>{{ link.last_redirected_at ? formatDateTime(link.last_redirected_at) : 'N/A' }}</dd>
                    </div>
                  </dl>
                  <div v-if="link.status === 'active'" class="flex flex-wrap gap-2">
                    <AppCopyButton
                      :state="copyingShortLinkId === link.id ? 'copying' : copiedShortLinkId === link.id ? 'copied' : 'idle'"
                      label="Copy"
                      class="audit-mobile-action"
                      @click="copyShortLink(link.id, link.url)"
                    />
                    <div data-short-link-menu>
                      <button
                        type="button"
                        class="audit-mobile-action"
                        aria-haspopup="menu"
                        :aria-expanded="openShortLinkMenuId === link.id"
                        :aria-label="`Manage ${link.url}`"
                        @click.stop="toggleShortLinkMenu(link.id, $event)"
                      >
                        Manage
                      </button>
                    </div>
                  </div>
                  <a v-else :href="link.url" target="_blank" rel="noopener noreferrer" class="audit-mobile-action">Open link ↗</a>
                </li>
              </ul>
              <div class="hidden overflow-x-auto md:block">
                <table class="audit-log-short-links__table w-full table-fixed text-left">
                  <colgroup>
                    <col class="w-[24%]">
                    <col class="w-[13%]">
                    <col class="w-[22%]">
                    <col class="w-[8%]">
                    <col class="w-[14%]">
                    <col class="w-[15%]">
                  </colgroup>
                  <thead class="font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-gray"><tr><th class="px-4 py-2">Destination</th><th class="px-3 py-2">Form</th><th class="px-3 py-2">Link</th><th class="px-3 py-2">Visits</th><th class="px-3 py-2">Last visited</th><th class="px-3 py-2">Actions</th></tr></thead>
                  <tbody class="divide-y divide-dc-border">
                    <tr v-for="link in visibleShortLinks" :key="link.id">
                      <td class="px-4 py-2 align-middle"><div class="audit-log-short-links__destination"><strong>{{ link.label }}</strong></div></td>
                      <td class="px-3 py-2 align-middle"><span class="audit-log-short-links__type" :class="`audit-log-short-links__type--${link.destination}`">{{ shortLinkDestinationLabel(link.destination) }}</span></td>
                      <td class="px-3 py-2 align-middle"><span class="audit-log-short-links__url">{{ link.url.replace('https://', '') }}</span></td>
                      <td class="px-3 py-2 align-middle text-sm font-semibold text-dc-gray">{{ link.redirect_count.toLocaleString() }}</td><td class="px-3 py-2 align-middle text-sm text-dc-gray">{{ link.last_redirected_at ? formatDateTime(link.last_redirected_at) : 'N/A' }}</td>
                      <td class="px-3 py-2 align-middle">
                        <div v-if="link.status === 'active'" class="audit-log-short-links__actions">
                          <AppCopyButton
                            :state="copyingShortLinkId === link.id ? 'copying' : copiedShortLinkId === link.id ? 'copied' : 'idle'"
                            label="Copy"
                            class="min-h-9 rounded-md border border-dc-ink bg-white px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-dc-ink hover:bg-dc-paper-warm"
                            @click="copyShortLink(link.id, link.url)"
                          />
                          <div data-short-link-menu class="audit-log-short-links__menu"><button type="button" class="motion-press audit-log-short-links__manage-button" aria-haspopup="menu" :aria-expanded="openShortLinkMenuId === link.id" :aria-label="`Manage ${link.url}`" @click.stop="toggleShortLinkMenu(link.id, $event)"><svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="10" cy="4.5" r="1.35" /><circle cx="10" cy="10" r="1.35" /><circle cx="10" cy="15.5" r="1.35" /></svg></button></div>
                        </div>
                        <a v-else :href="link.url" target="_blank" rel="noopener noreferrer" class="audit-log-short-links__open-history">Open link ↗</a>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </AdminShortLinksState>
          </section>

          <section v-else id="audit-log-panel-archived-events" key="archived-events" role="tabpanel" aria-labelledby="audit-log-tab-archived-events" class="audit-log-email-delivery w-full">
            <div class="audit-log-short-links__toolbar">
              <div class="audit-log-short-links__heading">
                <p class="editorial-eyebrow">recovery shelf</p>
                <h2>Archived events</h2>
                <p class="audit-log-short-links__description">Soft-deleted events are hidden from the organizer console and public surfaces. Owners can restore viable events or permanently delete old test records.</p>
              </div>
              <p class="font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-gray">
                {{ archivedEvents.length }} archived
              </p>
            </div>

            <div class="audit-log-delivery-history audit-log-archived-events__history">
              <BoneyardPageSkeleton v-if="archivedEventsQuery.isPending.value" name="admin-archived-events" label="admin archived events" :show-header="false" />
              <div v-else-if="archivedEvents.length === 0" class="audit-log-delivery-history__empty">
                No archived events. Soft-deleted events will appear here during their restore window.
              </div>
              <div v-else>
                <ul class="audit-mobile-list md:hidden" aria-label="Archived events">
                  <li v-for="event in archivedEvents" :key="event.id" class="audit-mobile-card">
                    <strong>{{ event.name }}</strong>
                    <span class="audit-mobile-muted">{{ event.deleted_by_email ?? 'Unknown owner' }}</span>
                    <dl class="audit-mobile-facts">
                      <div>
                        <dt>Archived</dt>
                        <dd>{{ formatDateTime(event.deleted_at) }}</dd>
                      </div>
                      <div>
                        <dt>Restore window</dt>
                        <dd>{{ event.restore_until ? formatDateTime(event.restore_until) : 'No window' }}</dd>
                      </div>
                      <div class="audit-mobile-facts__wide">
                        <dt>State</dt>
                        <dd>{{ archivedEventRestoreLabel(event) }} · {{ archivedEventRestoreDetail(event) }}</dd>
                      </div>
                    </dl>
                    <div class="flex flex-wrap gap-2">
                      <button
                        type="button"
                        class="audit-mobile-action"
                        :disabled="!event.can_restore || restoreArchivedEventMutation.isPending.value || hardDeleteArchivedEventMutation.isPending.value"
                        @click="restoreArchivedEventMutation.mutate(event.id)"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        class="audit-mobile-action text-red-700"
                        :disabled="restoreArchivedEventMutation.isPending.value || hardDeleteArchivedEventMutation.isPending.value"
                        @click="hardDeleteArchivedEventMutation.mutate(event.id)"
                      >
                        Delete forever
                      </button>
                    </div>
                  </li>
                </ul>
                <div class="hidden overflow-x-auto md:block">
                  <table class="audit-log-archived-events__table w-full table-fixed text-left">
                    <colgroup>
                      <col class="w-[34%]">
                      <col class="w-[18%]">
                      <col class="w-[18%]">
                      <col class="w-[12%]">
                      <col class="w-[18%]">
                    </colgroup>
                    <thead class="font-mono text-[11px] font-semibold uppercase tracking-wide text-dc-gray">
                      <tr>
                        <th class="px-4 py-2">Event</th>
                        <th class="px-3 py-2">Archived</th>
                        <th class="px-3 py-2">Restore window</th>
                        <th class="px-3 py-2">State</th>
                        <th class="px-3 py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-dc-border">
                      <tr v-for="event in archivedEvents" :key="event.id" class="audit-log-archived-events__row">
                        <td class="px-4 py-3 align-middle">
                          <strong class="block truncate text-sm text-dc-ink" :title="event.name">{{ event.name }}</strong>
                          <span class="mt-1 block truncate text-xs font-semibold text-dc-gray">{{ event.deleted_by_email ?? 'Unknown owner' }}</span>
                        </td>
                        <td class="px-3 py-3 align-middle text-sm font-semibold text-dc-gray">{{ formatDateTime(event.deleted_at) }}</td>
                        <td class="px-3 py-3 align-middle text-sm font-semibold text-dc-gray">{{ event.restore_until ? formatDateTime(event.restore_until) : 'No window' }}</td>
                        <td class="px-3 py-3 align-middle">
                          <span
                            class="audit-log-archived-events__state"
                            :class="{ 'audit-log-archived-events__state--restorable': event.can_restore }"
                            :title="archivedEventRestoreDetail(event)"
                          >
                            {{ archivedEventRestoreLabel(event) }}
                          </span>
                        </td>
                        <td class="px-3 py-3 align-middle">
                          <div class="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              class="motion-press inline-flex min-h-9 items-center rounded-md border border-dc-ink bg-white px-3 font-mono text-[10px] font-semibold uppercase tracking-wide text-dc-ink disabled:cursor-not-allowed disabled:opacity-50"
                              :disabled="!event.can_restore || restoreArchivedEventMutation.isPending.value || hardDeleteArchivedEventMutation.isPending.value"
                              @click="restoreArchivedEventMutation.mutate(event.id)"
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              class="motion-press inline-flex min-h-9 items-center rounded-md border border-red-600 bg-red-50 px-3 font-mono text-[10px] font-semibold uppercase tracking-wide text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                              :disabled="restoreArchivedEventMutation.isPending.value || hardDeleteArchivedEventMutation.isPending.value"
                              @click="hardDeleteArchivedEventMutation.mutate(event.id)"
                            >
                              Delete forever
                            </button>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>
        </Transition>
      </div>
    </div>

    <Teleport to="body">
      <Transition name="short-link-menu">
        <div v-if="openShortLinkMenuId && shortLinkMenuPosition" data-short-link-menu class="audit-log-short-links__menu-popover" :style="{ left: `${shortLinkMenuPosition.left}px`, top: `${shortLinkMenuPosition.top}px` }" role="menu">
          <a :href="allShortLinks.find((link) => link.id === openShortLinkMenuId)?.url" target="_blank" rel="noopener noreferrer" role="menuitem" @click="closeShortLinkMenu">Open link <span aria-hidden="true">↗</span></a>
          <button type="button" role="menuitem" :disabled="regenerateShortLinkMutation.isPending.value" @click="manageShortLink('regenerate')">Regenerate</button>
          <button type="button" role="menuitem" class="audit-log-short-links__menu-danger" :disabled="revokeShortLinkMutation.isPending.value" @click="manageShortLink('revoke')">Revoke</button>
        </div>
      </Transition>
    </Teleport>

    <Teleport to="body">
      <Transition name="audit-log-drawer">
        <div v-if="selectedAuditLog" class="audit-log-drawer-shell">
          <button type="button" class="audit-log-drawer-backdrop" aria-label="Close audit record details" @click="closeAuditDrawer" />
          <aside ref="auditDrawerPanel" class="audit-log-drawer" role="dialog" aria-modal="true" aria-labelledby="audit-log-drawer-title">
            <header class="audit-log-drawer__header">
              <div class="min-w-0">
                <p class="editorial-eyebrow mb-2">Audit record</p>
                <h2 id="audit-log-drawer-title">{{ activityActionSummary(selectedAuditLog.action) }}</h2>
                <p>{{ formatDateTime(selectedAuditLog.created_at) }}</p>
              </div>
              <button ref="auditDrawerCloseButton" type="button" class="audit-log-drawer__close motion-press" aria-label="Close audit record details" @click="closeAuditDrawer">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </header>

            <div class="audit-log-drawer__body">
              <section class="audit-log-drawer__section" aria-labelledby="audit-log-drawer-activity">
                <h3 id="audit-log-drawer-activity">Activity</h3>
                <dl class="audit-log-drawer__facts">
                  <div>
                    <dt>Actor</dt>
                    <dd>{{ actorLabel(selectedAuditLog) }}</dd>
                  </div>
                  <div>
                    <dt>Role</dt>
                    <dd>{{ selectedAuditLog.actor_role ?? 'System' }}</dd>
                  </div>
                  <div class="audit-log-drawer__fact--wide">
                    <dt>Action key</dt>
                    <dd>{{ selectedAuditLog.action }}</dd>
                  </div>
                </dl>
              </section>

              <section v-if="selectedAuditLog.target_type || selectedAuditLog.target_id" class="audit-log-drawer__section" aria-labelledby="audit-log-drawer-target">
                <h3 id="audit-log-drawer-target">Target</h3>
                <dl class="audit-log-drawer__facts">
                  <div>
                    <dt>Type</dt>
                    <dd>{{ selectedAuditLog.target_type ?? '—' }}</dd>
                  </div>
                  <div class="audit-log-drawer__fact--wide">
                    <dt>Record ID</dt>
                    <dd>{{ selectedAuditLog.target_id ?? '—' }}</dd>
                  </div>
                </dl>
              </section>

              <section v-if="metadataEntries(selectedAuditLog).length > 0" class="audit-log-drawer__section" aria-labelledby="audit-log-drawer-metadata">
                <h3 id="audit-log-drawer-metadata">Record details</h3>
                <dl class="audit-log-drawer__facts">
                  <div v-for="[key, value] in metadataEntries(selectedAuditLog)" :key="key" class="audit-log-drawer__fact--wide">
                    <dt>{{ metadataKeyLabel(key) }}</dt>
                    <dd>{{ metadataValue(value) }}</dd>
                  </div>
                </dl>
              </section>

              <section class="audit-log-drawer__section" aria-labelledby="audit-log-drawer-request">
                <h3 id="audit-log-drawer-request">Request</h3>
                <dl class="audit-log-drawer__facts">
                  <div class="audit-log-drawer__fact--wide">
                    <dt>IP address</dt>
                    <dd>{{ selectedAuditLog.ip_address ?? 'Not recorded' }}</dd>
                  </div>
                </dl>
              </section>
            </div>
          </aside>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped src="@/src/styles/underline-section-nav.css"></style>

<style scoped>
.audit-mobile-list > li + li {
  border-top: 1px solid #e4e0d8;
}

.audit-mobile-card,
.audit-mobile-record {
  display: grid;
  min-width: 0;
  gap: 0.5rem;
  padding: 1rem;
  text-align: left;
  overflow-wrap: anywhere;
}

.audit-mobile-record {
  width: 100%;
  min-height: 44px;
}

.audit-mobile-record:focus-visible,
.audit-mobile-action:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.audit-mobile-muted,
.audit-mobile-facts dt {
  color: #555;
  font-size: 0.875rem;
}

.audit-mobile-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
  font-size: 0.875rem;
}

.audit-mobile-facts dd {
  overflow-wrap: anywhere;
  font-weight: 600;
}

.audit-mobile-facts__wide {
  grid-column: 1 / -1;
}

.audit-mobile-action {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  border: 1px solid #bcb8ae;
  border-radius: 6px;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  font-weight: 600;
}

.audit-mobile-action:disabled {
  opacity: 0.5;
}

.audit-log-header {
  margin-bottom: 1.75rem;
  padding-bottom: 1.25rem;
}

.audit-log-header .editorial-eyebrow {
  margin-bottom: 0.5rem;
}

.audit-log-header .editorial-copy {
  margin-top: 0.5rem;
  color: #4f4c46;
  font-size: 0.9375rem;
  line-height: 1.45;
}

.audit-log-tabs {
  display: flex;
  gap: 1.5rem;
  overflow-x: auto;
  padding: 0 0.125rem;
  scrollbar-width: none;
}

.audit-log-tabs::-webkit-scrollbar {
  display: none;
}

.audit-log-activity-row {
  cursor: pointer;
  outline: none;
  transition: background-color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.audit-log-activity-row:focus-visible {
  outline: 2px solid rgba(232, 17, 127, 0.5);
  outline-offset: -2px;
}

.audit-log-activity-row__open {
  color: #8b877f;
}

.audit-log-activity-row__open svg {
  width: 1rem;
  height: 1rem;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

.audit-log-role-icon {
  display: inline-flex;
  width: 1.5rem;
  height: 1.5rem;
  align-items: center;
  justify-content: center;
  border: 1px solid #d6d2c8;
  border-radius: 999px;
  background: #fcfbf7;
  color: #6f6c65;
}

.audit-log-role-icon svg {
  width: 0.8rem;
  height: 0.8rem;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.7;
}

.audit-log-role-icon--owner {
  border-color: #d5b700;
  background: #fff8c7;
  color: #715f00;
}

.audit-log-role-icon--organizer {
  border-color: #e7bfd4;
  background: #fff7fb;
  color: #c40a68;
}

.audit-log-role-icon--volunteer {
  border-color: #b8dfc8;
  background: #f1fbf4;
  color: #197343;
}

.audit-log-tab-icon,
.audit-log-delivery-row__icon {
  flex: 0 0 auto;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.7;
}

.audit-log-tab-icon {
  width: 0.9rem;
  height: 0.9rem;
}

.audit-log-email-delivery {
  width: 100%;
  overflow: hidden;
  border: 1px solid #d6d2c8;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 0 rgba(17, 17, 17, 0.06);
}

.audit-log-email-delivery__heading {
  display: flex;
  gap: 1rem;
  align-items: end;
  justify-content: space-between;
  border-bottom: 1px solid #d6d2c8;
  background: #fcfbf7;
  padding: 1.25rem 1.5rem;
}

.audit-log-delivery-rows {
  margin: 0;
}

.audit-log-delivery-row {
  display: flex;
  gap: 1.5rem;
  align-items: center;
  justify-content: space-between;
  padding: 1.125rem 1.5rem;
}

.audit-log-delivery-row + .audit-log-delivery-row {
  border-top: 1px solid #e4e0d8;
}

.audit-log-delivery-row__label {
  display: flex;
  min-width: 0;
  gap: 0.75rem;
  align-items: flex-start;
}

.audit-log-delivery-row__icon {
  width: 1.125rem;
  height: 1.125rem;
  margin-top: 0.15rem;
  color: #e8117f;
}

.audit-log-delivery-row dt {
  color: #111111;
  font-size: 0.9375rem;
  font-weight: 700;
}

.audit-log-delivery-row dd {
  margin: 0.25rem 0 0;
  color: #6f6c65;
  font-size: 0.8125rem;
  line-height: 1.45;
}

.audit-log-delivery-row__value {
  display: flex;
  flex: 0 0 auto;
  gap: 0.75rem;
  align-items: center;
}

.audit-log-delivery-row__value > strong {
  color: #111111;
  font-size: 1rem;
  line-height: 1.2;
  white-space: nowrap;
}

.audit-log-delivery-row__value > span {
  border-width: 1px;
  border-radius: 999px;
  padding: 0.25rem 0.5rem;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1;
  text-transform: uppercase;
}

.audit-log-delivery-row__value small {
  color: #6f6c65;
  font-size: 0.8125rem;
  font-weight: 600;
}

.audit-log-delivery-row__value--allocation {
  gap: 0.55rem;
}

.audit-log-delivery-row__value--allocation > span {
  border: 1px solid #d6d2c8;
  border-radius: 999px;
  background: #fcfbf7;
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1;
  padding: 0.25rem 0.5rem;
  text-transform: uppercase;
}

.audit-log-delivery-overview {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(14rem, 1fr) minmax(14rem, 1fr);
  gap: 0.75rem;
  padding: 1rem 1.5rem;
}

.audit-log-delivery-overview > article {
  min-width: 0;
  border: 1px solid #e4e0d8;
  border-radius: 8px;
  background: #ffffff;
  padding: 1rem;
}

.audit-log-delivery-overview__guardrail {
  border-color: #d5b700 !important;
  background: #fffdf0 !important;
}

.audit-log-delivery-overview__lead {
  display: flex;
  min-width: 0;
  gap: 0.625rem;
  align-items: flex-start;
}

.audit-log-delivery-overview__lead p {
  margin: 0;
  color: #111111;
  font-size: 0.9375rem;
  font-weight: 700;
}

.audit-log-delivery-overview__lead span {
  display: block;
  margin-top: 0.25rem;
  color: #6f6c65;
  font-size: 0.75rem;
  line-height: 1.45;
}

.audit-log-delivery-overview__quotas {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.875rem;
  margin: 1.25rem 0 0;
}

.audit-log-delivery-overview__quotas > div + div {
  border-left: 1px solid #e4e0d8;
  padding-left: 0.875rem;
}

.audit-log-delivery-overview__quotas dt,
.audit-log-delivery-overview__formula {
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.audit-log-delivery-overview__quotas dd {
  margin: 0.4rem 0 0.55rem;
  color: #111111;
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.1;
  white-space: nowrap;
}

.audit-log-delivery-overview__quotas span {
  display: inline-flex;
  border-width: 1px;
  border-radius: 999px;
  padding: 0.25rem 0.5rem;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1;
  text-transform: uppercase;
}

.audit-log-delivery-overview__recovery-values {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  align-items: baseline;
  margin-top: 1.25rem;
}

.audit-log-delivery-overview__recovery-values strong {
  color: #111111;
  font-size: 1.25rem;
  letter-spacing: -0.025em;
  line-height: 1.1;
  white-space: nowrap;
}

.audit-log-delivery-overview__recovery-values small,
.audit-log-delivery-overview__guardrail-value span {
  color: #6f6c65;
  font-size: 0.75rem;
  font-weight: 600;
}

.audit-log-delivery-overview__guardrail-value {
  display: flex;
  gap: 0.4rem;
  align-items: baseline;
  margin-top: 1.25rem;
}

.audit-log-delivery-overview__guardrail-value strong {
  color: #111111;
  font-size: 1.75rem;
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1;
}

.audit-log-delivery-overview__formula {
  margin: 0.875rem 0 0;
  line-height: 1.5;
}

.audit-log-email-delivery__note {
  margin: 0;
  border-top: 1px solid #d6d2c8;
  background: #fcfbf7;
  padding: 0.875rem 1.5rem;
  color: #6f6c65;
  font-size: 0.75rem;
  line-height: 1.5;
}

.audit-log-delivery-history {
  border-top: 1px solid #d6d2c8;
}

.audit-log-delivery-history__heading {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.5rem 0.75rem;
}

.audit-log-delivery-history__heading h3 {
  margin: 0;
  color: #111111;
  font-size: 1.125rem;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.audit-log-delivery-history__meta {
  display: flex;
  gap: 1rem;
  align-items: center;
}

.audit-log-delivery-history__controls {
  display: flex;
  gap: 1rem;
  align-items: center;
}

.audit-log-delivery-history__switch {
  display: inline-flex;
  gap: 1.25rem;
  border-bottom: 1px solid #d6d2c8;
}

.audit-log-delivery-history__switch button {
  min-height: 44px;
  border: 0;
  background: transparent;
  padding: 0 0.125rem;
  color: #716d65;
  font-family: var(--font-sans), sans-serif;
  font-size: 0.875rem;
  font-weight: 600;
  transition: transform 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.audit-log-delivery-history__switch button:first-child {
  border-left: 0;
}

.audit-log-delivery-history__switch button.is-active {
  color: #111111;
  box-shadow: inset 0 -2px 0 #ed1685;
}

.audit-log-delivery-history__switch button:active {
  transform: scale(0.97);
}

.audit-log-delivery-history__caption {
  margin: 0;
  color: #6f6c65;
  font-size: 0.75rem;
  line-height: 1.4;
  text-align: left;
}

.audit-log-delivery-history__context {
  display: flex;
  min-height: 2.75rem;
  align-items: center;
  padding: 0;
}

.audit-log-broadcast-history__table {
  min-width: 42rem;
}

.audit-log-broadcast-history__table th:nth-child(1) { width: 20%; }
.audit-log-broadcast-history__table th:nth-child(2) { width: 44%; }
.audit-log-broadcast-history__table th:nth-child(3) { width: 18%; }
.audit-log-broadcast-history__table th:nth-child(4) { width: 18%; }

.audit-log-broadcast-status {
  display: inline-flex;
  border: 1px solid #d6d2c8;
  border-radius: 999px;
  padding: 0.25rem 0.5rem;
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1;
  text-transform: uppercase;
  white-space: nowrap;
}

.audit-log-broadcast-status--sent {
  border-color: #86cfb2;
  background: #effbf4;
  color: #047857;
}

.audit-log-broadcast-status--scheduled {
  border-color: #d5b700;
  background: #fff8c7;
  color: #715f00;
}

.audit-log-broadcast-status--needs-capacity,
.audit-log-broadcast-status--failed {
  border-color: #f2b2bd;
  background: #fff5f6;
  color: #b91c1c;
}

.audit-log-archived-events__table {
  min-width: 58rem;
}

.audit-log-archived-events__row {
  background: #ffffff;
}

.audit-log-archived-events__state {
  display: inline-flex;
  border: 1px solid #f2b2bd;
  border-radius: 999px;
  background: #fff5f6;
  padding: 0.25rem 0.5rem;
  color: #b91c1c;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1;
  text-transform: uppercase;
  white-space: nowrap;
}

.audit-log-archived-events__state--restorable {
  border-color: #d5b700;
  background: #fff8c7;
  color: #715f00;
}

.audit-log-delivery-history__legend {
  display: flex;
  gap: 0.75rem;
  align-items: center;
}

.audit-log-delivery-history__legend-item {
  display: inline-flex;
  gap: 0.3rem;
  align-items: center;
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.audit-log-delivery-history__legend-item svg,
.audit-log-delivery-history__status svg {
  width: 1rem;
  height: 1rem;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

.audit-log-delivery-history__legend-item--accepted,
.audit-log-delivery-history__status--accepted {
  color: #047857;
}

.audit-log-delivery-history__legend-item--queued,
.audit-log-delivery-history__status--pending {
  color: #8a6500;
}

.audit-log-delivery-history__legend-item--failed,
.audit-log-delivery-history__status--failed {
  color: #b91c1c;
}

.audit-log-delivery-history__empty {
  border-top: 1px solid #e4e0d8;
  padding: 1.5rem;
  color: #6f6c65;
  font-size: 0.875rem;
  line-height: 1.55;
}

.audit-log-delivery-history__table {
  width: 100%;
  min-width: 52rem;
  border-top: 1px solid #e4e0d8;
  border-collapse: collapse;
  table-layout: fixed;
  text-align: left;
}

.audit-log-delivery-history__table th {
  padding: 0.625rem 1.5rem;
  background: #fcfbf7;
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.audit-log-delivery-history__table th:nth-child(1) { width: 14%; }
.audit-log-delivery-history__table th:nth-child(2) { width: 16%; }
.audit-log-delivery-history__table th:nth-child(3) { width: 18%; }
.audit-log-delivery-history__table th:nth-child(4) { width: 12%; }
.audit-log-delivery-history__table th:nth-child(5) { width: 30%; }
.audit-log-delivery-history__table th:nth-child(6) { width: 10%; }

.audit-log-delivery-history__table td {
  padding: 0.625rem 1.5rem;
  border-top: 1px solid #e4e0d8;
  color: #6f6c65;
  font-size: 0.8125rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
  vertical-align: middle;
}

.audit-log-delivery-history__table td:first-child,
.audit-log-delivery-history__table td:nth-child(2),
.audit-log-delivery-history__table td:last-child {
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.audit-log-delivery-history__table td:first-child {
  white-space: nowrap;
}

.audit-log-delivery-history__table th:nth-child(4),
.audit-log-delivery-history__table td:nth-child(4) {
  text-align: center;
}

.audit-log-delivery-history__table td strong {
  color: #111111;
  font-weight: 700;
}

.audit-log-delivery-history__table td:nth-child(5) > span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.audit-log-delivery-history__status {
  display: inline-flex;
  width: 1.25rem;
  height: 1.25rem;
  align-items: center;
  justify-content: center;
}

.audit-log-short-links__toolbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 1.5rem;
  align-items: start;
  padding: 1.125rem 1.5rem;
  border-bottom: 1px solid #e4e0d8;
  background: #fcfbf7;
}

.audit-log-short-links__heading {
  min-width: 0;
}

.audit-log-short-links__heading .editorial-eyebrow {
  margin: 0 0 0.25rem;
}

.audit-log-short-links__toolbar h2 {
  margin: 0;
  color: #111111;
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  white-space: nowrap;
}

.audit-log-short-links__description {
  margin: 0.25rem 0 0;
  color: #6f6c65;
  font-size: 0.8125rem;
  line-height: 1.4;
}

.audit-log-short-links__filters {
  display: inline-flex;
  align-self: center;
  overflow: hidden;
  border: 1px solid #d3cec4;
  border-radius: 0.5rem;
  background: #fffdf8;
  box-shadow: 0 1px 2px rgba(17, 17, 17, 0.04);
}

.audit-log-short-links__filters button {
  min-height: 2.25rem;
  padding: 0 0.8rem;
  border: 0;
  border-left: 1px solid #e2ded6;
  color: #716d65;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.audit-log-short-links__filters button:first-child {
  border-left: 0;
}

.audit-log-short-links__filters button strong {
  margin-left: 0.25rem;
  color: inherit;
  font-size: 0.75rem;
}

.audit-log-short-links__filters .audit-log-short-links__filter--active {
  background: #fff09a;
  color: #111111;
}

.audit-log-short-links__message {
  grid-column: 1 / -1;
  margin: -0.25rem 0 0;
  color: #6f6c65;
  font-size: 0.8125rem;
  font-weight: 600;
}

@media (max-width: 1120px) {
  .audit-log-short-links__toolbar {
    gap: 1rem;
  }
}

.audit-log-short-links__history {
  margin-top: 0;
}

.audit-log-short-links__table {
  min-width: 62rem;
  border-top: 1px solid #e4e0d8;
  border-collapse: collapse;
}

.audit-log-short-links__table thead {
  background: #fffdf0;
}

.audit-log-short-links__url {
  color: #625d55;
  font-family: var(--font-sans), system-ui, sans-serif;
  font-size: 0.8125rem;
  font-style: italic;
  font-weight: 500;
  letter-spacing: 0;
  white-space: nowrap;
}

.audit-log-short-links__destination {
  display: flex;
  min-width: 0;
  align-items: center;
}

.audit-log-short-links__table .audit-log-short-links__destination strong {
  overflow: hidden;
  color: #3f3a33;
  font-family: var(--font-sans), system-ui, sans-serif;
  font-size: 0.8125rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.audit-log-short-links__type {
  display: inline-flex;
  align-items: center;
  gap: 0.38rem;
  color: #716d65;
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;
}

.audit-log-short-links__type::before {
  width: 0.4rem;
  height: 0.4rem;
  flex: 0 0 auto;
  border-radius: 999px;
  background: #8b877f;
  content: '';
}

.audit-log-short-links__type--conference_cfp::before {
  background: #be0c62;
}

.audit-log-short-links__type--monthly_cfp::before {
  background: #715f00;
}

.audit-log-short-links__type--event_registration::before {
  background: #197343;
}

.audit-log-short-links__type--volunteer_intake::before {
  background: #e8117f;
}

.audit-log-short-links__type--event_feedback::before {
  background: #6b3df3;
}

.audit-log-short-links__actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  white-space: nowrap;
}

.audit-log-short-links__actions button {
  overflow-wrap: normal;
  white-space: nowrap;
}

.audit-log-short-links__menu {
  display: contents;
}

.audit-log-short-links__manage-button {
  display: grid;
  width: 2.25rem;
  min-height: 2.25rem;
  place-items: center;
  border: 1px solid #d8d3ca;
  border-radius: 0.375rem;
  background: #fffdf8;
  color: #57534e;
}

.audit-log-short-links__manage-button svg {
  width: 1rem;
  height: 1rem;
}

.audit-log-short-links__menu-popover {
  position: fixed;
  z-index: 70;
  display: grid;
  width: 10.5rem;
  overflow: hidden;
  border: 1px solid #d6d2c8;
  border-radius: 0.5rem;
  background: #ffffff;
  box-shadow: 0 14px 30px rgba(17, 17, 17, 0.14);
}

.audit-log-short-links__menu-popover a,
.audit-log-short-links__menu-popover button {
  display: flex;
  min-height: 2.35rem;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.75rem;
  border: 0;
  border-top: 1px solid #ebe8e1;
  background: transparent;
  color: #2d2924;
  font-family: var(--font-sans), system-ui, sans-serif;
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: 0;
  text-align: left;
}

.audit-log-short-links__menu-popover > :first-child {
  border-top: 0;
}

.audit-log-short-links__menu-popover a:hover,
.audit-log-short-links__menu-popover button:hover {
  background: #fffbe1;
}

.audit-log-short-links__menu-popover .audit-log-short-links__menu-danger {
  color: #b42318;
}

.audit-log-short-links__open-history {
  color: #57534e;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

@media (hover: hover) and (pointer: fine) {
  .audit-log-delivery-history__switch button:not(.is-active):hover {
    background: #ebe8de;
    color: #111111;
  }

  .audit-log-short-links__table tbody tr:hover {
    background: #fcfbf7;
  }

  .audit-log-short-links__manage-button:hover {
    border-color: #a9a39a;
    background: #f8f5ee;
    color: #111111;
  }
}

.short-link-menu-enter-active,
.short-link-menu-leave-active {
  transform-origin: bottom right;
  transition: opacity 160ms cubic-bezier(0.16, 1, 0.3, 1), transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
}

.short-link-menu-enter-from,
.short-link-menu-leave-to {
  opacity: 0;
  transform: translateY(4px) scale(0.98);
}

.audit-log-drawer-shell {
  position: fixed;
  inset: 0;
  z-index: 130;
  display: flex;
  justify-content: flex-end;
}

.audit-log-drawer-backdrop {
  position: absolute;
  inset: 0;
  border: 0;
  background: rgba(17, 17, 17, 0.32);
}

.audit-log-drawer {
  position: relative;
  z-index: 1;
  display: flex;
  width: min(100%, var(--organizer-detail-drawer-width));
  height: 100%;
  flex-direction: column;
  border-left: 1px solid #d6d2c8;
  background: #ffffff;
  box-shadow: -10px 0 24px rgba(17, 17, 17, 0.16);
}

.audit-log-drawer__header {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  justify-content: space-between;
  border-bottom: 1px solid #d6d2c8;
  background: #fcfbf7;
  padding: 1.5rem;
}

.audit-log-drawer__header h2 {
  margin: 0;
  color: #111111;
  font-size: 1.5rem;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.15;
}

.audit-log-drawer__header > div > p:last-child {
  margin: 0.5rem 0 0;
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.6875rem;
  font-weight: 600;
}

.audit-log-drawer__close {
  display: inline-flex;
  width: 2.25rem;
  height: 2.25rem;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  border: 1px solid #d6d2c8;
  border-radius: 6px;
  background: #ffffff;
  color: #111111;
}

.audit-log-drawer__close svg {
  width: 1.125rem;
  height: 1.125rem;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-width: 2;
}

.audit-log-drawer__body {
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 1.5rem;
}

.audit-log-drawer__section + .audit-log-drawer__section {
  margin-top: 1.5rem;
  border-top: 1px solid #e4e0d8;
  padding-top: 1.5rem;
}

.audit-log-drawer__section h3 {
  margin: 0 0 0.875rem;
  color: #111111;
  font-family: var(--font-mono), monospace;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.audit-log-drawer__facts {
  display: grid;
  gap: 0.875rem;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 0;
}

.audit-log-drawer__facts > div {
  min-width: 0;
}

.audit-log-drawer__fact--wide {
  grid-column: 1 / -1;
}

.audit-log-drawer__facts dt {
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.audit-log-drawer__facts dd {
  margin: 0.3rem 0 0;
  overflow-wrap: anywhere;
  color: #111111;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.45;
}

.audit-log-drawer-enter-active,
.audit-log-drawer-leave-active,
.audit-log-drawer-enter-active .audit-log-drawer-backdrop,
.audit-log-drawer-leave-active .audit-log-drawer-backdrop,
.audit-log-drawer-enter-active .audit-log-drawer,
.audit-log-drawer-leave-active .audit-log-drawer {
  transition:
    opacity 220ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.audit-log-drawer-enter-from .audit-log-drawer-backdrop,
.audit-log-drawer-leave-to .audit-log-drawer-backdrop {
  opacity: 0;
}

.audit-log-drawer-enter-from .audit-log-drawer,
.audit-log-drawer-leave-to .audit-log-drawer {
  opacity: 0;
  transform: translate3d(1.25rem, 0, 0);
}

.audit-log-delivery-history__pagination {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid #e4e0d8;
  background: #fcfbf7;
  padding: 0.75rem 1.5rem;
}

.audit-log-delivery-history__pagination > p {
  margin: 0;
  color: #6f6c65;
  font-family: var(--font-mono), monospace;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.audit-log-delivery-history__page-button {
  display: inline-flex;
  min-height: 2rem;
  align-items: center;
  gap: 0.35rem;
  border: 1px solid #d6d2c8;
  border-radius: 6px;
  background: #ffffff;
  padding: 0.35rem 0.6rem;
  color: #111111;
  font-family: var(--font-mono), monospace;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  transition:
    background-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
    border-color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}

.audit-log-delivery-history__page-button:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.audit-log-panel-forward-enter-active,
.audit-log-panel-forward-leave-active,
.audit-log-panel-backward-enter-active,
.audit-log-panel-backward-leave-active {
  transition:
    opacity 180ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 220ms cubic-bezier(0.16, 1, 0.3, 1);
}

.audit-log-panel-forward-enter-from,
.audit-log-panel-backward-leave-to {
  opacity: 0;
  transform: translate3d(0.5rem, 0, 0);
}

.audit-log-panel-forward-leave-to,
.audit-log-panel-backward-enter-from {
  opacity: 0;
  transform: translate3d(-0.5rem, 0, 0);
}

@media (hover: hover) and (pointer: fine) {
  .audit-log-tab:hover {
    color: #111111;
  }

  .audit-log-activity-row:hover {
    background: #fcfbf7;
  }

  .audit-log-activity-row:hover .audit-log-activity-row__open {
    color: #111111;
  }

  .audit-log-delivery-history__page-button:not(:disabled):hover {
    border-color: #bdb8ad;
    background: #f5f3ec;
  }
}

@media (max-width: 1023px) {
  .audit-log-delivery-overview {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .audit-log-delivery-overview__capacity {
    grid-column: 1 / -1;
  }
}

@media (max-width: 767px) {
  .audit-log-tabs {
    display: none;
  }

  [data-audit-filters],
  [data-audit-activity-summary] {
    position: static;
    top: auto !important;
  }

  .audit-mobile-filter-toggle {
    min-height: 44px;
    width: 100%;
    border: 1px solid #d6d2c8;
    border-radius: 6px;
    background: white;
    padding: 0.5rem 0.75rem;
    text-align: left;
    font-weight: 600;
  }

  .audit-mobile-filter-toggle:focus-visible {
    outline: 2px solid #e8117f;
    outline-offset: 2px;
  }

  .audit-log-delivery-history__page-button {
    min-height: 44px;
  }
}

@media (max-width: 639px) {
  .audit-log-header {
    margin-bottom: 1.25rem;
    padding-bottom: 0.875rem;
  }

  .audit-log-tabs {
    gap: 1.125rem;
  }

  .audit-log-email-delivery__heading,
  .audit-log-delivery-row {
    align-items: flex-start;
    flex-direction: column;
  }

  .audit-log-delivery-overview {
    grid-template-columns: 1fr;
    padding: 0.75rem 1rem;
  }

  .audit-log-delivery-overview__capacity {
    grid-column: auto;
  }

  .audit-log-delivery-overview__quotas {
    gap: 0.75rem;
  }

  .audit-log-email-delivery__heading,
  .audit-log-delivery-row,
  .audit-log-email-delivery__note {
    padding-right: 1rem;
    padding-left: 1rem;
  }

  .audit-log-delivery-history__heading {
    align-items: flex-start;
    flex-direction: column;
    padding-right: 1rem;
    padding-left: 1rem;
  }

  .audit-log-delivery-history__meta {
    align-items: flex-start;
    flex-direction: column;
    gap: 0.5rem;
  }

  .audit-log-delivery-history__controls {
    align-items: flex-start;
    flex-direction: column;
    gap: 0.625rem;
  }

  .audit-log-delivery-history__switch {
    max-width: 100%;
  }

  .audit-log-delivery-history__switch button {
    width: auto;
  }

  .audit-log-delivery-history__context {
    padding: 0;
  }

  .audit-log-delivery-history__legend {
    gap: 0.625rem;
  }

  .audit-log-delivery-history__pagination {
    padding-right: 1rem;
    padding-left: 1rem;
  }

  .audit-log-short-links__toolbar {
    grid-template-columns: 1fr;
    padding-right: 1rem;
    padding-left: 1rem;
  }

  .audit-log-short-links__filters {
    justify-self: start;
  }

  .audit-log-drawer__header,
  .audit-log-drawer__body {
    padding-right: 1rem;
    padding-left: 1rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .audit-log-delivery-history__switch button,
  .audit-log-delivery-history__page-button,
  .audit-log-activity-row,
  .audit-log-drawer-enter-active,
  .audit-log-drawer-leave-active,
  .audit-log-drawer-enter-active .audit-log-drawer-backdrop,
  .audit-log-drawer-leave-active .audit-log-drawer-backdrop,
  .audit-log-drawer-enter-active .audit-log-drawer,
  .audit-log-drawer-leave-active .audit-log-drawer,
  .audit-log-panel-forward-enter-active,
  .audit-log-panel-forward-leave-active,
  .audit-log-panel-backward-enter-active,
  .audit-log-panel-backward-leave-active {
    transition: none;
  }

  .audit-log-delivery-history__switch button:active,
  .audit-log-panel-forward-enter-from,
  .audit-log-panel-forward-leave-to,
  .audit-log-panel-backward-enter-from,
  .audit-log-panel-backward-leave-to,
  .audit-log-drawer-enter-from .audit-log-drawer,
  .audit-log-drawer-leave-to .audit-log-drawer {
    transform: none;
  }
}
</style>
