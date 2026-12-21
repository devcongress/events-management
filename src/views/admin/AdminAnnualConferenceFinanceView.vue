<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { useRoute, useRouter } from 'vue-router';
import AnnualConferenceNav from '@/src/components/AnnualConferenceNav.vue';
import AppDropdown from '@/src/components/AppDropdown.vue';
import AppPagination from '@/src/components/AppPagination.vue';
import ConfirmDialog from '@/src/components/ui/ConfirmDialog.vue';
import WorkspaceSectionNav from '@/src/components/WorkspaceSectionNav.vue';
import FinanceBreakdownChart from '@/src/components/finance/FinanceBreakdownChart.vue';
import FinanceEntryDrawer from '@/src/components/finance/FinanceEntryDrawer.vue';
import FinanceReceiptUploader from '@/src/components/finance/FinanceReceiptUploader.vue';
import FinanceSpendGauge from '@/src/components/finance/FinanceSpendGauge.vue';
import FinanceTicketTrendChart from '@/src/components/finance/FinanceTicketTrendChart.vue';
import { ACTIVE_ANNUAL_CONFERENCE_EDITION, annualConferencePath } from '@/src/annual-conference';
import {
  annualConferenceFinanceReceiptFileUrl,
  createAnnualConferenceFinanceEntry,
  deleteAnnualConferenceFinanceReceipt,
  fetchAnnualConferenceFinance,
  fetchAnnualConferenceFinanceReceipts,
  queryKeys,
  updateAnnualConferenceFinanceEntry,
  updateAnnualConferenceFinanceReceipt,
} from '@/src/lib/api';
import { notify } from '@/src/lib/notify';
import {
  financeReceiptTypeBadge,
  formatFinanceReceiptSize,
  isFinanceReceiptImageType,
  type AnnualConferenceFinanceReceipt,
} from '@/lib/annual-conference-finance-receipts';
import {
  ANNUAL_CONFERENCE_FINANCE_CATEGORIES,
  ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS,
  emptyLiveTicketFinance,
  formatAccraDateTime,
  formatEntryNumber,
  formatFinanceMoney,
  projectAnnualConferenceFinanceSummary,
  type AnnualConferenceFinanceCategory,
  type AnnualConferenceFinanceEntry,
  type AnnualConferenceFinanceEntryInput,
  type AnnualConferenceFinanceEntryKind,
} from '@/lib/annual-conference-finance';

type FinanceSection = 'overview' | 'expenses' | 'income' | 'receipts' | 'tickets';
type ExpenseFilter = 'all' | 'unpaid' | 'partially_paid' | 'paid' | 'cancelled';
type IncomeFilter = 'all' | 'received' | 'expected' | 'cancelled';
type ReceiptFilter = 'all' | 'unlinked' | 'linked';

const PAGE_SIZE = 15;
const LIVE_POLL_INTERVAL_MS = 15_000;

const route = useRoute();
const router = useRouter();
const queryClient = useQueryClient();

const year = computed(() => String(route.params.year ?? ACTIVE_ANNUAL_CONFERENCE_EDITION.year));

const activeSection = computed<FinanceSection>(() => {
  const raw = typeof route.query.section === 'string' ? route.query.section : '';

  if (raw === 'expenses' || raw === 'income' || raw === 'receipts' || raw === 'tickets') return raw;

  return 'overview';
});

const sectionItems = computed(() => [
  { key: 'overview', label: 'Overview', to: { path: annualConferencePath('finance', year.value), query: { section: 'overview' } } },
  { key: 'expenses', label: 'Expenses', to: { path: annualConferencePath('finance', year.value), query: { section: 'expenses' } } },
  { key: 'income', label: 'Income', to: { path: annualConferencePath('finance', year.value), query: { section: 'income' } } },
  { key: 'receipts', label: 'Receipts', to: { path: annualConferencePath('finance', year.value), query: { section: 'receipts' } } },
  { key: 'tickets', label: 'Live tickets', to: { path: annualConferencePath('finance', year.value), query: { section: 'tickets' } } },
]);

const financeQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceFinance(year.value)),
  queryFn: () => fetchAnnualConferenceFinance(year.value),
  refetchInterval: LIVE_POLL_INTERVAL_MS,
  refetchIntervalInBackground: false,
});

const receiptsQuery = useQuery({
  queryKey: computed(() => queryKeys.annualConferenceFinanceReceipts(year.value)),
  queryFn: () => fetchAnnualConferenceFinanceReceipts(year.value),
});

const nowTick = ref(Date.now());
let tickTimer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  tickTimer = setInterval(() => {
    nowTick.value = Date.now();
  }, 5_000);
});

onUnmounted(() => {
  if (tickTimer) clearInterval(tickTimer);
});

const lastUpdatedLabel = computed(() => {
  const updatedAt = financeQuery.dataUpdatedAt.value;

  if (!updatedAt) return 'Syncing…';
  const elapsedSec = Math.max(0, Math.floor((nowTick.value - updatedAt) / 1000));

  if (elapsedSec < 10) return 'Updated just now';
  if (elapsedSec < 60) return `Updated ${elapsedSec}s ago`;
  const mins = Math.floor(elapsedSec / 60);

  return `Updated ${mins}m ago`;
});

const previousTicketOrderCount = ref<number | null>(null);

watch(() => financeQuery.data.value?.live_tickets.paid_orders_count, (nextCount) => {
  if (typeof nextCount !== 'number') return;
  if (previousTicketOrderCount.value !== null && nextCount > previousTicketOrderCount.value) {
    const diff = nextCount - previousTicketOrderCount.value;
    const latest = financeQuery.data.value?.live_tickets.recent_orders[0];

    notify.success(
      latest
        ? `New website ticket purchase: ${latest.purchaser_name} (${formatFinanceMoney(latest.net_amount_minor)})`
        : `${diff} new website ticket ${diff === 1 ? 'order' : 'orders'} confirmed.`,
    );
  }
  previousTicketOrderCount.value = nextCount;
});

const summary = computed(() => financeQuery.data.value?.summary ?? null);
const includePaystack = ref(false);
const displaySummary = computed(() => (
  summary.value ? projectAnnualConferenceFinanceSummary(summary.value, includePaystack.value) : null
));
const liveTickets = computed(() => financeQuery.data.value?.live_tickets ?? emptyLiveTicketFinance());
const canManage = computed(() => financeQuery.data.value?.permissions.can_manage === true);

const allExpenses = computed(() => (
  (financeQuery.data.value?.entries ?? []).filter((entry) => entry.kind === 'expense')
));

const allManualIncome = computed(() => (
  (financeQuery.data.value?.entries ?? []).filter((entry) => entry.kind === 'income' && entry.source_type !== 'ticket')
));

const numberedExpenses = computed(() => allExpenses.value.map((entry, idx) => ({
  entry,
  numberLabel: formatEntryNumber(idx + 1),
  paidPercent: entry.amount_minor > 0
    ? Math.min(100, Math.round((entry.paid_amount_minor / entry.amount_minor) * 100))
    : 0,
})));

const numberedIncome = computed(() => allManualIncome.value.map((entry, idx) => ({
  entry,
  numberLabel: formatEntryNumber(idx + 1),
})));

// Filters & pagination
const expenseSearch = ref('');
const expenseStatusFilter = ref<ExpenseFilter>('all');
const expenseCategoryFilter = ref<string>('all');
const expensePage = ref(1);

const incomeSearch = ref('');
const incomeStatusFilter = ref<IncomeFilter>('all');
const incomePage = ref(1);

const ticketSearch = ref('');
const ticketPage = ref(1);

const categoryFilterOptions = [
  { value: 'all', label: 'All categories' },
  ...ANNUAL_CONFERENCE_FINANCE_CATEGORIES.map((category) => ({
    value: category,
    label: ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[category],
  })),
];

const filteredExpenses = computed(() => {
  const query = expenseSearch.value.trim().toLowerCase();

  return numberedExpenses.value.filter(({ entry, numberLabel }) => {
    if (expenseCategoryFilter.value !== 'all' && entry.category !== expenseCategoryFilter.value) return false;
    if (expenseStatusFilter.value === 'unpaid' && !(entry.status === 'committed' || entry.status === 'draft')) return false;
    if (expenseStatusFilter.value === 'partially_paid' && entry.status !== 'partially_paid') return false;
    if (expenseStatusFilter.value === 'paid' && entry.status !== 'paid') return false;
    if (expenseStatusFilter.value === 'cancelled' && entry.status !== 'cancelled') return false;
    if (!query) return true;

    return entry.description.toLowerCase().includes(query)
      || (entry.vendor ?? '').toLowerCase().includes(query)
      || (entry.notes ?? '').toLowerCase().includes(query)
      || ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[entry.category].toLowerCase().includes(query)
      || numberLabel.toLowerCase().includes(query);
  });
});

const filteredExpenseTotals = computed(() => filteredExpenses.value.reduce((acc, item) => {
  if (item.entry.status !== 'cancelled') {
    acc.budgeted += item.entry.amount_minor;
    acc.paid += item.entry.paid_amount_minor;
    acc.due += item.entry.outstanding_amount_minor;
  }

  return acc;
}, { budgeted: 0, paid: 0, due: 0 }));

const expensePageCount = computed(() => Math.max(1, Math.ceil(filteredExpenses.value.length / PAGE_SIZE)));
const pagedExpenses = computed(() => {
  const start = (expensePage.value - 1) * PAGE_SIZE;

  return filteredExpenses.value.slice(start, start + PAGE_SIZE);
});

watch([expenseSearch, expenseStatusFilter, expenseCategoryFilter], () => {
  expensePage.value = 1;
});

const filteredIncome = computed(() => {
  const query = incomeSearch.value.trim().toLowerCase();

  return numberedIncome.value.filter(({ entry, numberLabel }) => {
    if (incomeStatusFilter.value === 'received' && entry.status !== 'received') return false;
    if (incomeStatusFilter.value === 'expected' && !(entry.status === 'expected' || entry.status === 'partially_received')) return false;
    if (incomeStatusFilter.value === 'cancelled' && entry.status !== 'cancelled') return false;
    if (!query) return true;

    return entry.description.toLowerCase().includes(query)
      || (entry.vendor ?? '').toLowerCase().includes(query)
      || (entry.notes ?? '').toLowerCase().includes(query)
      || numberLabel.toLowerCase().includes(query);
  });
});

const incomePageCount = computed(() => Math.max(1, Math.ceil(filteredIncome.value.length / PAGE_SIZE)));
const pagedIncome = computed(() => {
  const start = (incomePage.value - 1) * PAGE_SIZE;

  return filteredIncome.value.slice(start, start + PAGE_SIZE);
});

watch([incomeSearch, incomeStatusFilter], () => {
  incomePage.value = 1;
});

const filteredTicketOrders = computed(() => {
  const query = ticketSearch.value.trim().toLowerCase();

  return liveTickets.value.recent_orders.map((order, idx) => ({
    order,
    numberLabel: formatEntryNumber(idx + 1),
  })).filter(({ order, numberLabel }) => {
    if (!query) return true;

    return order.purchaser_name.toLowerCase().includes(query)
      || (order.payment_reference ?? '').toLowerCase().includes(query)
      || numberLabel.toLowerCase().includes(query);
  });
});

const ticketPageCount = computed(() => Math.max(1, Math.ceil(filteredTicketOrders.value.length / PAGE_SIZE)));
const pagedTicketOrders = computed(() => {
  const start = (ticketPage.value - 1) * PAGE_SIZE;

  return filteredTicketOrders.value.slice(start, start + PAGE_SIZE);
});

watch(ticketSearch, () => {
  ticketPage.value = 1;
});

// Drawer state
const drawerOpen = ref(false);
const drawerMode = ref<'create' | 'edit'>('create');
const drawerInitialKind = ref<AnnualConferenceFinanceEntryKind>('expense');
const editingEntry = ref<AnnualConferenceFinanceEntry | null>(null);

function openCreateDrawer(kind: AnnualConferenceFinanceEntryKind) {
  drawerMode.value = 'create';
  drawerInitialKind.value = kind;
  editingEntry.value = null;
  drawerOpen.value = true;
}

function openEditDrawer(entry: AnnualConferenceFinanceEntry) {
  drawerMode.value = 'edit';
  drawerInitialKind.value = entry.kind;
  editingEntry.value = entry;
  drawerOpen.value = true;
}

function handleCategoryDrilldown(category: AnnualConferenceFinanceCategory) {
  expenseCategoryFilter.value = category;
  expenseStatusFilter.value = 'all';
  void router.push({ path: annualConferencePath('finance', year.value), query: { section: 'expenses' } });
}

const removingEntryTarget = ref<AnnualConferenceFinanceEntry | null>(null);

const removeEntryMutation = useMutation({
  mutationFn: async (entry: AnnualConferenceFinanceEntry) => updateAnnualConferenceFinanceEntry(
    year.value,
    entry.id,
    {
      kind: entry.kind,
      category: entry.category,
      description: entry.description,
      amount_minor: entry.amount_minor,
      ...(entry.kind === 'expense' ? { paid_amount_minor: 0 } : {}),
      status: 'cancelled',
      vendor: entry.vendor ?? null,
      entry_date: entry.entry_date ?? null,
      notes: entry.notes ?? null,
    },
  ),
  onSuccess: async (_data, entry) => {
    removingEntryTarget.value = null;
    drawerOpen.value = false;
    await queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceFinance(year.value) });
    notify.success(entry.kind === 'expense' ? 'Expense removed from totals.' : 'Income record removed from totals.');
  },
  onError: (error, entry) => {
    const fallback = entry.kind === 'expense' ? 'Unable to remove expense.' : 'Unable to remove income record.';

    notify.error(error instanceof Error ? error.message : fallback);
  },
});

function requestRemoveEntry(entry: AnnualConferenceFinanceEntry) {
  removingEntryTarget.value = entry;
}

function confirmRemoveEntry() {
  if (!removingEntryTarget.value || removeEntryMutation.isPending.value) return;
  removeEntryMutation.mutate(removingEntryTarget.value);
}

const saveEntryMutation = useMutation({
  mutationFn: async (payload: { entryId?: string; input: AnnualConferenceFinanceEntryInput }) => {
    if (payload.entryId) {
      return updateAnnualConferenceFinanceEntry(year.value, payload.entryId, payload.input);
    }

    return createAnnualConferenceFinanceEntry(year.value, payload.input);
  },
  onSuccess: async (_data, variables) => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceFinance(year.value) });
    drawerOpen.value = false;
    notify.success(
      variables.entryId
        ? 'Finance record updated.'
        : variables.input.kind === 'expense'
          ? 'Expense added.'
          : 'Income record added.',
    );
  },
  onError: (error) => {
    notify.error(error instanceof Error ? error.message : 'Unable to save finance record.');
  },
});

function expenseStatusLabel(status: AnnualConferenceFinanceEntry['status']): string {
  if (status === 'paid') return 'Paid';
  if (status === 'partially_paid') return 'Partial';
  if (status === 'draft') return 'Draft';
  if (status === 'cancelled') return 'Cancelled';

  return 'Unpaid';
}

function incomeStatusLabel(status: AnnualConferenceFinanceEntry['status']): string {
  if (status === 'received') return 'Received';
  if (status === 'partially_received') return 'Partial';
  if (status === 'cancelled') return 'Cancelled';

  return 'Expected';
}

function handleRefresh() {
  void financeQuery.refetch();
  void receiptsQuery.refetch();
}

// Payment receipts state & mutations
const allEntries = computed(() => financeQuery.data.value?.entries ?? []);
const allReceipts = computed(() => receiptsQuery.data.value?.receipts ?? []);

const entryLabelById = computed(() => {
  const map = new Map<string, string>();

  for (const entry of allEntries.value) {
    map.set(entry.id, `${entry.kind === 'expense' ? 'Expense' : 'Income'} · ${entry.description}`);
  }

  return map;
});

const receiptsByEntryId = computed(() => {
  const map = new Map<string, AnnualConferenceFinanceReceipt[]>();

  for (const receipt of allReceipts.value) {
    if (!receipt.entry_id) continue;
    const list = map.get(receipt.entry_id) ?? [];

    list.push(receipt);
    map.set(receipt.entry_id, list);
  }

  return map;
});

const editingEntryReceipts = computed(() => (
  editingEntry.value ? (receiptsByEntryId.value.get(editingEntry.value.id) ?? []) : []
));

const receiptLinkOptions = computed(() => [
  { value: '', label: 'Unlinked' },
  ...allEntries.value.map((entry) => ({
    value: entry.id,
    label: `${entry.kind === 'expense' ? 'Expense' : 'Income'} · ${entry.description}`,
  })),
]);

const receiptFilter = ref<ReceiptFilter>('all');
const receiptSearch = ref('');
const receiptPage = ref(1);
const deletingReceiptTarget = ref<AnnualConferenceFinanceReceipt | null>(null);
const updatingReceiptId = ref<string | null>(null);

const filteredReceipts = computed(() => {
  const query = receiptSearch.value.trim().toLowerCase();

  return allReceipts.value.filter((receipt) => {
    if (receiptFilter.value === 'unlinked' && receipt.entry_id !== null) return false;
    if (receiptFilter.value === 'linked' && receipt.entry_id === null) return false;
    if (!query) return true;

    const linkedLabel = receipt.entry_id ? (entryLabelById.value.get(receipt.entry_id) ?? '') : '';

    return receipt.file_name.toLowerCase().includes(query)
      || receipt.uploaded_by_email.toLowerCase().includes(query)
      || (receipt.notes ?? '').toLowerCase().includes(query)
      || linkedLabel.toLowerCase().includes(query);
  });
});

const receiptPageCount = computed(() => Math.max(1, Math.ceil(filteredReceipts.value.length / PAGE_SIZE)));
const pagedReceipts = computed(() => {
  const start = (receiptPage.value - 1) * PAGE_SIZE;

  return filteredReceipts.value.slice(start, start + PAGE_SIZE);
});

watch([receiptFilter, receiptSearch], () => {
  receiptPage.value = 1;
});

function handleReceiptUploaded(receipt: AnnualConferenceFinanceReceipt) {
  queryClient.setQueryData<{ receipts: AnnualConferenceFinanceReceipt[] }>(
    queryKeys.annualConferenceFinanceReceipts(year.value),
    (current) => {
      const existing = current?.receipts ?? [];

      if (existing.some((item) => item.id === receipt.id)) return { receipts: existing };

      return { receipts: [receipt, ...existing] };
    },
  );
}

function handleReceiptBatchComplete(count: number) {
  notify.success(`Uploaded ${count} payment ${count === 1 ? 'receipt' : 'receipts'}.`);
  void queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceFinanceReceipts(year.value) });
}

const linkReceiptMutation = useMutation({
  mutationFn: async (payload: { receiptId: string; entryId: string | null }) => {
    updatingReceiptId.value = payload.receiptId;

    return updateAnnualConferenceFinanceReceipt(year.value, payload.receiptId, {
      entry_id: payload.entryId,
    });
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceFinanceReceipts(year.value) });
    notify.success('Receipt link updated.');
  },
  onError: (error) => {
    notify.error(error instanceof Error ? error.message : 'Unable to update receipt link.');
  },
  onSettled: () => {
    updatingReceiptId.value = null;
  },
});

const deleteReceiptMutation = useMutation({
  mutationFn: (receiptId: string) => deleteAnnualConferenceFinanceReceipt(year.value, receiptId),
  onSuccess: async (_data, receiptId) => {
    deletingReceiptTarget.value = null;
    if (previewingReceipt.value?.id === receiptId) {
      closeReceiptPreview();
    }
    revokeReceiptPreviewUrl(receiptId);
    await queryClient.invalidateQueries({ queryKey: queryKeys.annualConferenceFinanceReceipts(year.value) });
    notify.success('Receipt removed.');
  },
  onError: (error) => {
    notify.error(error instanceof Error ? error.message : 'Unable to remove receipt.');
  },
});

// Session-only in-memory preview cache so viewing the Receipts tab triggers zero eager
// Supabase Storage downloads, and re-opening the same receipt avoids duplicate egress.
const receiptPreviewUrls = ref<Record<string, string>>({});
const previewingReceipt = ref<AnnualConferenceFinanceReceipt | null>(null);
const previewLoading = ref(false);
const previewError = ref('');
let previewAbortController: AbortController | null = null;

function revokeReceiptPreviewUrl(receiptId: string) {
  const existing = receiptPreviewUrls.value[receiptId];

  if (!existing) return;
  URL.revokeObjectURL(existing);
  const next = { ...receiptPreviewUrls.value };

  delete next[receiptId];
  receiptPreviewUrls.value = next;
}

async function loadReceiptPreview(receipt: AnnualConferenceFinanceReceipt) {
  if (receiptPreviewUrls.value[receipt.id]) return;

  previewAbortController?.abort();
  const controller = new AbortController();

  previewAbortController = controller;
  previewLoading.value = true;
  previewError.value = '';

  try {
    const response = await fetch(
      annualConferenceFinanceReceiptFileUrl(year.value, receipt.id, { inline: true }),
      { credentials: 'include', signal: controller.signal },
    );

    if (!response.ok) {
      throw new Error('Unable to load receipt preview.');
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    receiptPreviewUrls.value = {
      ...receiptPreviewUrls.value,
      [receipt.id]: objectUrl,
    };
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') return;
    previewError.value = cause instanceof Error ? cause.message : 'Unable to load receipt preview.';
  } finally {
    if (previewAbortController === controller) {
      previewAbortController = null;
      previewLoading.value = false;
    }
  }
}

function openReceiptPreview(receipt: AnnualConferenceFinanceReceipt) {
  if (!isFinanceReceiptImageType(receipt.content_type)) return;
  previewingReceipt.value = receipt;
  previewError.value = '';
  void loadReceiptPreview(receipt);
}

function closeReceiptPreview() {
  previewAbortController?.abort();
  previewAbortController = null;
  previewLoading.value = false;
  previewError.value = '';
  previewingReceipt.value = null;
}

function handlePreviewKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && previewingReceipt.value) {
    event.preventDefault();
    event.stopPropagation();
    closeReceiptPreview();
  }
}

onMounted(() => {
  window.addEventListener('keydown', handlePreviewKeydown, true);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handlePreviewKeydown, true);
  previewAbortController?.abort();
  Object.values(receiptPreviewUrls.value).forEach((url) => URL.revokeObjectURL(url));
  receiptPreviewUrls.value = {};
});

function handleReceiptEntryChange(receiptId: string, nextValue: string | number) {
  const nextEntryId = String(nextValue) || null;

  linkReceiptMutation.mutate({ receiptId, entryId: nextEntryId });
}

function requestDeleteReceipt(receipt: AnnualConferenceFinanceReceipt) {
  deletingReceiptTarget.value = receipt;
}

function confirmDeleteReceipt() {
  if (!deletingReceiptTarget.value || deleteReceiptMutation.isPending.value) return;
  deleteReceiptMutation.mutate(deletingReceiptTarget.value.id);
}
</script>

<template>
  <div class="editorial-page">
    <div class="editorial-wrap">
      <AnnualConferenceNav :show-page-heading="false" />

      <h1 class="sr-only md:hidden">Finance</h1>
      <header class="finance-header hidden pb-5 md:flex md:flex-wrap md:items-end md:justify-between md:gap-4">
        <div class="min-w-0">
          <div class="finance-eyebrow-row">
            <p class="editorial-eyebrow">DevCon{{ year.slice(-2) }} · budget &amp; live revenue</p>
            <span class="finance-eyebrow-divider" aria-hidden="true" />
            <span class="finance-live-status finance-tabular" aria-live="polite">
              <span class="finance-live-status__dot" aria-hidden="true" />
              <span class="finance-live-status__label">Live</span>
              <span class="finance-live-status__time">{{ lastUpdatedLabel }}</span>
            </span>
          </div>
          <h1 class="mt-2 text-3xl font-semibold tracking-tight text-dc-ink">Finance</h1>
          <p class="mt-2 max-w-2xl text-sm leading-6 text-dc-gray">
            Live Paystack ticket revenue, manual funding, and budgeted versus actual expenses in Ghana cedis.
          </p>
        </div>
        <div class="finance-header-actions">
          <button
            type="button"
            class="finance-action-btn finance-action-btn--neutral"
            :disabled="financeQuery.isFetching.value"
            @click="handleRefresh"
          >
            <svg
              class="finance-btn-icon"
              :class="{ 'is-spinning': financeQuery.isFetching.value }"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path d="M16.25 10a6.25 6.25 0 1 1-1.6-4.18" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
              <path d="M16.25 3.75v3h-3" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span>{{ financeQuery.isFetching.value ? 'Refreshing…' : 'Refresh' }}</span>
          </button>
          <button
            v-if="canManage"
            type="button"
            class="finance-action-btn finance-action-btn--neutral"
            @click="openCreateDrawer('income')"
          >
            <svg class="finance-btn-icon finance-btn-icon--income" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 3.75v9.5m0 0-3.25-3.25M10 13.25l3.25-3.25M4.25 15.75h11.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span>Add income</span>
          </button>
          <button
            v-if="canManage"
            type="button"
            class="finance-action-btn finance-action-btn--primary"
            @click="openCreateDrawer('expense')"
          >
            <svg class="finance-btn-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M5.25 3.25h9.5v13.5l-2.375-1.5-2.375 1.5-2.375-1.5-2.375 1.5V3.25Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
              <path d="M8 7.5h4M8 10.5h2.75" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
            </svg>
            <span>Add expense</span>
          </button>
        </div>
      </header>

      <WorkspaceSectionNav
        class="finance-section-nav mb-6"
        :active="activeSection"
        label="Finance sections"
        :items="sectionItems"
      />

      <div class="finance-page">

    <div v-if="financeQuery.isPending.value && !summary" class="finance-loading" aria-label="Loading finance data">
      <div class="finance-loading-grid">
        <div v-for="n in 4" :key="n" class="finance-skeleton-card" />
      </div>
      <div class="finance-loading-charts">
        <div class="finance-skeleton-panel" />
        <div class="finance-skeleton-panel" />
      </div>
    </div>

    <section v-else-if="financeQuery.isError.value && !summary" class="finance-error-card" role="alert">
      <h2>Unable to load conference finance</h2>
      <p>{{ financeQuery.error.value instanceof Error ? financeQuery.error.value.message : 'Please try again.' }}</p>
      <button type="button" class="finance-action-btn finance-action-btn--primary" @click="handleRefresh">
        Try again
      </button>
    </section>

    <template v-else-if="displaySummary">
      <div class="finance-paystack-bar">
        <button
          type="button"
          role="switch"
          class="finance-paystack-switch"
          :aria-checked="includePaystack"
          @click="includePaystack = !includePaystack"
        >
          <span class="finance-paystack-switch__track" :class="{ 'is-on': includePaystack }" aria-hidden="true">
            <span class="finance-paystack-switch__thumb" />
          </span>
          <span class="finance-paystack-switch__label">Include Paystack in totals</span>
        </button>
        <p class="finance-paystack-bar__note finance-tabular">
          <template v-if="includePaystack">
            Including {{ formatFinanceMoney(displaySummary.live_ticket_revenue_minor) }} website Paystack sales in balance and cash on hand.
          </template>
          <template v-else>
            Totals show manual funds only · {{ formatFinanceMoney(displaySummary.live_ticket_revenue_minor) }} Paystack excluded.
          </template>
        </p>
      </div>

      <!-- Phone hero summary card -->
      <section class="finance-mobile-hero">
        <div class="finance-mobile-hero__top">
          <div>
            <p class="finance-mobile-hero__label">Net balance (Income − Budgeted)</p>
            <strong
              class="finance-mobile-hero__amount finance-tabular"
              :class="{ 'is-negative': displaySummary.net_balance_minor < 0 }"
            >
              {{ formatFinanceMoney(displaySummary.net_balance_minor, { signed: true }) }}
            </strong>
          </div>
          <button
            type="button"
            class="finance-mobile-hero__refresh"
            :aria-label="financeQuery.isFetching.value ? 'Refreshing finance data' : 'Refresh finance data'"
            @click="handleRefresh"
          >
            <svg
              class="finance-btn-icon"
              :class="{ 'is-spinning': financeQuery.isFetching.value }"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path d="M16.25 10a6.25 6.25 0 1 1-1.6-4.18" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
              <path d="M16.25 3.75v3h-3" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>

        <p class="finance-mobile-hero__meta finance-tabular">
          Cash on hand: {{ formatFinanceMoney(displaySummary.cash_on_hand_minor) }} · {{ lastUpdatedLabel }}
        </p>

        <div class="finance-mobile-hero__stats finance-tabular">
          <div>
            <span>{{ includePaystack ? 'Total income' : 'Manual income' }}</span>
            <strong>{{ formatFinanceMoney(displaySummary.total_income_received_minor) }}</strong>
          </div>
          <div>
            <span>Paystack {{ includePaystack ? '(included)' : '(excluded)' }}</span>
            <strong>{{ formatFinanceMoney(displaySummary.live_ticket_revenue_minor) }}</strong>
          </div>
        </div>

        <div v-if="canManage" class="finance-mobile-hero__actions">
          <button
            type="button"
            class="finance-mobile-btn finance-mobile-btn--neutral"
            @click="openCreateDrawer('income')"
          >
            <svg class="finance-btn-icon finance-btn-icon--income" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 3.75v9.5m0 0-3.25-3.25M10 13.25l3.25-3.25M4.25 15.75h11.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span>Add income</span>
          </button>
          <button
            type="button"
            class="finance-mobile-btn finance-mobile-btn--primary"
            @click="openCreateDrawer('expense')"
          >
            <svg class="finance-btn-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M5.25 3.25h9.5v13.5l-2.375-1.5-2.375 1.5-2.375-1.5-2.375 1.5V3.25Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
              <path d="M8 7.5h4M8 10.5h2.75" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
            </svg>
            <span>Add expense</span>
          </button>
        </div>
      </section>

      <!-- Desktop / Tablet top KPI strip -->
      <section class="finance-kpi-grid" aria-label="Finance summary">
        <article class="finance-kpi-card">
          <p class="finance-kpi-card__label">{{ includePaystack ? 'Total income' : 'Manual income' }}</p>
          <strong class="finance-kpi-card__value finance-tabular">
            {{ formatFinanceMoney(displaySummary.total_income_received_minor) }}
          </strong>
          <p class="finance-kpi-card__meta finance-tabular">
            <template v-if="includePaystack">
              {{ formatFinanceMoney(displaySummary.live_ticket_revenue_minor) }} Paystack + {{ formatFinanceMoney(displaySummary.manual_income_received_minor) }} manual
            </template>
            <template v-else>
              {{ displaySummary.active_manual_income_count }} entries · Paystack excluded
            </template>
          </p>
        </article>

        <article class="finance-kpi-card">
          <p class="finance-kpi-card__label">Budgeted cost</p>
          <strong class="finance-kpi-card__value finance-tabular">
            {{ formatFinanceMoney(displaySummary.total_budgeted_cost_minor) }}
          </strong>
          <p class="finance-kpi-card__meta finance-tabular">
            {{ displaySummary.active_expense_count }} active items · {{ displaySummary.unpaid_expense_count }} unpaid
          </p>
        </article>

        <article class="finance-kpi-card">
          <div class="finance-kpi-card__row">
            <div>
              <p class="finance-kpi-card__label">Actual paid</p>
              <strong class="finance-kpi-card__value finance-tabular">
                {{ formatFinanceMoney(displaySummary.total_actual_paid_minor) }}
              </strong>
            </div>
            <svg viewBox="0 0 44 44" class="finance-mini-ring" aria-hidden="true">
              <circle cx="22" cy="22" r="17" fill="none" stroke="#EAE6DC" stroke-width="5" />
              <circle
                cx="22"
                cy="22"
                r="17"
                fill="none"
                stroke="#E8117F"
                stroke-width="5"
                stroke-linecap="round"
                :stroke-dasharray="106.8"
                :stroke-dashoffset="106.8 * (1 - displaySummary.expense_paid_percent / 100)"
                transform="rotate(-90 22 22)"
              />
            </svg>
          </div>
          <p class="finance-kpi-card__meta finance-tabular">
            {{ displaySummary.expense_paid_percent }}% settled · {{ formatFinanceMoney(displaySummary.total_unpaid_expense_minor) }} due
          </p>
        </article>

        <article class="finance-kpi-card">
          <p class="finance-kpi-card__label">Net balance</p>
          <strong
            class="finance-kpi-card__value finance-tabular"
            :class="displaySummary.net_balance_minor >= 0 ? 'finance-positive' : 'finance-negative'"
          >
            {{ formatFinanceMoney(displaySummary.net_balance_minor, { signed: true }) }}
          </strong>
          <p class="finance-kpi-card__meta finance-tabular">
            Cash on hand: {{ formatFinanceMoney(displaySummary.cash_on_hand_minor) }}
          </p>
        </article>
      </section>

      <!-- OVERVIEW SECTION -->
      <section v-if="activeSection === 'overview'" class="finance-stack">
        <div class="finance-analytics-grid">
          <FinanceTicketTrendChart :live-tickets="liveTickets" />
          <FinanceBreakdownChart
            :summary="displaySummary"
            :include-paystack="includePaystack"
            @select-category="handleCategoryDrilldown"
          />
        </div>

        <div class="finance-secondary-grid">
          <FinanceSpendGauge :summary="displaySummary" />

          <section class="finance-panel">
            <header class="finance-panel__header">
              <div>
                <p class="finance-panel__eyebrow">Live activity</p>
                <h2 class="finance-panel__title">Recent website ticket sales</h2>
              </div>
              <button
                type="button"
                class="finance-link-btn"
                @click="router.push({ path: annualConferencePath('finance', year), query: { section: 'tickets' } })"
              >
                View all ({{ liveTickets.paid_orders_count }})
              </button>
            </header>

            <ul v-if="liveTickets.recent_orders.length > 0" class="finance-live-list">
              <li
                v-for="(order, idx) in liveTickets.recent_orders.slice(0, 6)"
                :key="order.id"
                class="finance-live-row"
              >
                <div class="finance-live-row__main">
                  <span class="finance-row-num finance-tabular">{{ formatEntryNumber(idx + 1) }}</span>
                  <div>
                    <strong>{{ order.purchaser_name }}</strong>
                    <p>
                      {{ formatAccraDateTime(order.paid_at) }} · {{ order.quantity }} {{ order.quantity === 1 ? 'ticket' : 'tickets' }}
                    </p>
                  </div>
                </div>
                <strong class="finance-live-row__amount finance-tabular">
                  +{{ formatFinanceMoney(order.net_amount_minor) }}
                </strong>
              </li>
            </ul>

            <div v-else class="finance-empty-box">
              <p>Waiting for live website ticket purchases.</p>
              <span>Confirmed Paystack ticket orders appear here automatically with timestamps.</span>
            </div>
          </section>
        </div>
      </section>

      <!-- EXPENSES SECTION (Budget vs Actuals) -->
      <section v-else-if="activeSection === 'expenses'" class="finance-panel finance-stack">
        <header class="finance-toolbar">
          <div>
            <h2 class="finance-panel__title">Budgeted vs actual expenses</h2>
            <p class="finance-toolbar__sub finance-tabular">
              Showing {{ filteredExpenses.length }} items · Budgeted {{ formatFinanceMoney(filteredExpenseTotals.budgeted) }} · Paid {{ formatFinanceMoney(filteredExpenseTotals.paid) }} · Due {{ formatFinanceMoney(filteredExpenseTotals.due) }}
            </p>
          </div>
        </header>

        <div class="finance-filters">
          <div class="finance-filter-pills" role="group" aria-label="Filter expenses by status">
            <button
              v-for="pill in [
                { key: 'all', label: 'All' },
                { key: 'unpaid', label: 'Unpaid' },
                { key: 'partially_paid', label: 'Partial' },
                { key: 'paid', label: 'Paid' },
                { key: 'cancelled', label: 'Cancelled' },
              ]"
              :key="pill.key"
              type="button"
              class="finance-filter-pill"
              :class="{ 'is-active': expenseStatusFilter === pill.key }"
              :aria-pressed="expenseStatusFilter === pill.key"
              @click="expenseStatusFilter = pill.key as ExpenseFilter"
            >
              {{ pill.label }}
            </button>
          </div>

          <div class="finance-filter-inputs">
            <input
              v-model="expenseSearch"
              type="search"
              class="finance-search-input"
              placeholder="Search expenses, vendors, #01…"
              aria-label="Search expenses"
            >
            <div class="finance-cat-dropdown">
              <AppDropdown
                v-model="expenseCategoryFilter"
                :options="categoryFilterOptions"
                density="compact"
                aria-label="Filter by category"
              />
            </div>
          </div>
        </div>

        <div v-if="pagedExpenses.length === 0" class="finance-empty-box">
          <p>No matching expense items.</p>
          <span>Adjust your filters or add a new conference expense.</span>
        </div>

        <template v-else>
          <!-- Desktop / Tablet table -->
          <div class="finance-table-wrap">
            <table class="finance-table">
              <thead>
                <tr>
                  <th class="w-14">#</th>
                  <th>Expense item</th>
                  <th>Category</th>
                  <th class="text-right">Budgeted cost</th>
                  <th class="text-right">Actual paid</th>
                  <th class="text-right">Balance due</th>
                  <th>Status</th>
                  <th v-if="canManage" class="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in pagedExpenses"
                  :key="row.entry.id"
                  :class="{ 'is-cancelled': row.entry.status === 'cancelled' }"
                >
                  <td class="finance-num-col">
                    <span class="finance-row-num finance-tabular">{{ row.numberLabel }}</span>
                  </td>
                  <td>
                    <div class="finance-cell-title">
                      <span>{{ row.entry.description }}</span>
                      <span
                        v-if="(receiptsByEntryId.get(row.entry.id)?.length ?? 0) > 0"
                        class="finance-receipt-count finance-tabular"
                        :title="`${receiptsByEntryId.get(row.entry.id)?.length} payment receipts attached`"
                      >
                        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path d="M11.2 4.8 6.3 9.7a1.75 1.75 0 0 0 2.48 2.48l4.9-4.9a3.25 3.25 0 0 0-4.6-4.6L4 7.75a4.75 4.75 0 0 0 6.72 6.72l4.2-4.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                        {{ receiptsByEntryId.get(row.entry.id)?.length }}
                      </span>
                    </div>
                    <div v-if="row.entry.vendor || row.entry.notes" class="finance-cell-note">
                      <span v-if="row.entry.vendor">{{ row.entry.vendor }}</span>
                      <span v-if="row.entry.vendor && row.entry.notes"> · </span>
                      <span v-if="row.entry.notes">{{ row.entry.notes }}</span>
                    </div>
                  </td>
                  <td>{{ ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[row.entry.category] }}</td>
                  <td class="text-right finance-tabular finance-strong">
                    {{ formatFinanceMoney(row.entry.amount_minor) }}
                  </td>
                  <td class="text-right finance-tabular">
                    <div>{{ formatFinanceMoney(row.entry.paid_amount_minor) }}</div>
                    <div v-if="row.entry.status !== 'cancelled'" class="finance-inline-bar">
                      <span
                        :class="{ 'is-complete': row.paidPercent >= 100 }"
                        :style="{ width: `${row.paidPercent}%` }"
                      />
                    </div>
                  </td>
                  <td class="text-right finance-tabular" :class="{ 'finance-due-text': row.entry.outstanding_amount_minor > 0 }">
                    {{ formatFinanceMoney(row.entry.outstanding_amount_minor) }}
                  </td>
                  <td>
                    <span class="finance-status-pill" :class="`finance-status-pill--${row.entry.status}`">
                      {{ expenseStatusLabel(row.entry.status) }}
                      <template v-if="row.entry.status === 'partially_paid'"> ({{ row.paidPercent }}%)</template>
                    </span>
                  </td>
                  <td v-if="canManage" class="text-right">
                    <div class="finance-row-actions">
                      <button
                        type="button"
                        class="finance-row-btn"
                        @click="openEditDrawer(row.entry)"
                      >
                        Adjust
                      </button>
                      <button
                        v-if="row.entry.source_type === 'manual' && row.entry.status !== 'cancelled'"
                        type="button"
                        class="finance-row-btn finance-row-btn--danger"
                        :aria-label="`Delete ${row.entry.description}`"
                        @click="requestRemoveEntry(row.entry)"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Mobile stacked cards -->
          <ul class="finance-mobile-cards">
            <li
              v-for="row in pagedExpenses"
              :key="`card-${row.entry.id}`"
              class="finance-mobile-card"
              :class="{ 'is-cancelled': row.entry.status === 'cancelled' }"
            >
              <div class="finance-mobile-card__top">
                <div class="finance-mobile-card__title-wrap">
                  <span class="finance-row-num finance-tabular">{{ row.numberLabel }}</span>
                  <div>
                    <strong>{{ row.entry.description }}</strong>
                    <span class="finance-mobile-card__cat">
                      {{ ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[row.entry.category] }}
                      <template v-if="row.entry.vendor"> · {{ row.entry.vendor }}</template>
                    </span>
                  </div>
                </div>
                <span class="finance-status-pill" :class="`finance-status-pill--${row.entry.status}`">
                  {{ expenseStatusLabel(row.entry.status) }}
                </span>
              </div>

              <div v-if="row.entry.status !== 'cancelled'" class="finance-mobile-card__progress">
                <span
                  :class="{ 'is-complete': row.paidPercent >= 100 }"
                  :style="{ width: `${row.paidPercent}%` }"
                />
              </div>

              <dl class="finance-mobile-card__amounts finance-tabular">
                <div>
                  <dt>Budgeted</dt>
                  <dd>{{ formatFinanceMoney(row.entry.amount_minor) }}</dd>
                </div>
                <div>
                  <dt>Paid ({{ row.paidPercent }}%)</dt>
                  <dd>{{ formatFinanceMoney(row.entry.paid_amount_minor) }}</dd>
                </div>
                <div>
                  <dt>Due</dt>
                  <dd :class="{ 'finance-due-text': row.entry.outstanding_amount_minor > 0 }">
                    {{ formatFinanceMoney(row.entry.outstanding_amount_minor) }}
                  </dd>
                </div>
              </dl>

              <p v-if="row.entry.notes" class="finance-mobile-card__note">{{ row.entry.notes }}</p>

              <div v-if="canManage" class="finance-mobile-card__actions">
                <button
                  type="button"
                  class="finance-row-btn finance-row-btn--mobile"
                  @click="openEditDrawer(row.entry)"
                >
                  Adjust / record payment
                </button>
                <button
                  v-if="row.entry.source_type === 'manual' && row.entry.status !== 'cancelled'"
                  type="button"
                  class="finance-row-btn finance-row-btn--mobile finance-row-btn--danger"
                  :aria-label="`Delete ${row.entry.description}`"
                  @click="requestRemoveEntry(row.entry)"
                >
                  Delete
                </button>
              </div>
            </li>
          </ul>

          <AppPagination
            :page="expensePage"
            :page-count="expensePageCount"
            :total="filteredExpenses.length"
            :range-start="(expensePage - 1) * PAGE_SIZE + 1"
            :range-end="Math.min(expensePage * PAGE_SIZE, filteredExpenses.length)"
            item-label="expenses"
            @update:page="expensePage = $event"
          />
        </template>
      </section>

      <!-- INCOME & DONATIONS SECTION -->
      <section v-else-if="activeSection === 'income'" class="finance-stack">
        <!-- Pinned read-only Live Paystack Ticket Sales card -->
        <article class="finance-ticket-card">
          <div class="finance-ticket-card__top">
            <div class="finance-ticket-card__heading">
              <p class="finance-ticket-card__eyebrow">Paystack · Auto-synced</p>
              <h2 class="finance-ticket-card__title">Live ticket sales</h2>
              <p class="finance-ticket-card__note">Complimentary and test tickets are excluded.</p>
            </div>
            <div class="finance-ticket-card__amount-col">
              <strong class="finance-ticket-card__amount finance-tabular">
                {{ formatFinanceMoney(liveTickets.ticket_proceeds_minor) }}
              </strong>
              <span
                class="finance-ticket-card__scope"
                :class="{ 'is-included': includePaystack }"
              >
                {{ includePaystack ? 'Included in totals' : 'Excluded from totals' }}
              </span>
            </div>
          </div>

          <div class="finance-ticket-card__footer">
            <dl class="finance-ticket-card__stats finance-tabular">
              <div>
                <dt>Paid tickets</dt>
                <dd>{{ liveTickets.paid_tickets_count }}</dd>
              </div>
              <div>
                <dt>Confirmed orders</dt>
                <dd>{{ liveTickets.paid_orders_count }}</dd>
              </div>
              <div v-if="liveTickets.refunded_minor > 0">
                <dt>Refunded</dt>
                <dd>{{ formatFinanceMoney(liveTickets.refunded_minor) }}</dd>
              </div>
            </dl>

            <button
              type="button"
              class="finance-ticket-card__action"
              @click="router.push({ path: annualConferencePath('finance', year), query: { section: 'tickets' } })"
            >
              <span>Inspect live sales</span>
              <svg class="finance-ticket-card__chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>
        </article>

        <section class="finance-panel finance-stack">
          <header class="finance-toolbar">
            <div>
              <h2 class="finance-panel__title">Donations, sponsors &amp; manual funding</h2>
              <p class="finance-toolbar__sub finance-tabular">
                {{ filteredIncome.length }} manual records · Received {{ formatFinanceMoney(displaySummary.manual_income_received_minor) }}
                <template v-if="displaySummary.manual_income_expected_minor > 0">
                  · Expected {{ formatFinanceMoney(displaySummary.manual_income_expected_minor) }}
                </template>
              </p>
            </div>
          </header>

          <div class="finance-filters">
            <div class="finance-filter-pills" role="group" aria-label="Filter income by status">
              <button
                v-for="pill in [
                  { key: 'all', label: 'All' },
                  { key: 'received', label: 'Received' },
                  { key: 'expected', label: 'Expected' },
                  { key: 'cancelled', label: 'Cancelled' },
                ]"
                :key="pill.key"
                type="button"
                class="finance-filter-pill"
                :class="{ 'is-active': incomeStatusFilter === pill.key }"
                :aria-pressed="incomeStatusFilter === pill.key"
                @click="incomeStatusFilter = pill.key as IncomeFilter"
              >
                {{ pill.label }}
              </button>
            </div>

            <input
              v-model="incomeSearch"
              type="search"
              class="finance-search-input"
              placeholder="Search donors, sponsors, #01…"
              aria-label="Search income"
            >
          </div>

          <div v-if="pagedIncome.length === 0" class="finance-empty-box">
            <p>No matching manual income entries.</p>
            <span>Add a donation, sponsor contribution, or offline funding entry.</span>
          </div>

          <template v-else>
            <div class="finance-table-wrap">
              <table class="finance-table">
                <thead>
                  <tr>
                    <th class="w-14">#</th>
                    <th>Donor / source</th>
                    <th>Category</th>
                    <th class="text-right">Amount</th>
                    <th class="text-right">Received</th>
                    <th>Status</th>
                    <th v-if="canManage" class="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in pagedIncome"
                    :key="row.entry.id"
                    :class="{ 'is-cancelled': row.entry.status === 'cancelled' }"
                  >
                    <td class="finance-num-col">
                      <span class="finance-row-num finance-tabular">{{ row.numberLabel }}</span>
                    </td>
                    <td>
                      <div class="finance-cell-title">{{ row.entry.description }}</div>
                      <div v-if="row.entry.notes" class="finance-cell-note">{{ row.entry.notes }}</div>
                    </td>
                    <td>{{ ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[row.entry.category] }}</td>
                    <td class="text-right finance-tabular finance-strong">
                      {{ formatFinanceMoney(row.entry.amount_minor) }}
                    </td>
                    <td class="text-right finance-tabular">
                      {{ formatFinanceMoney(row.entry.received_amount_minor) }}
                    </td>
                    <td>
                      <span class="finance-status-pill" :class="`finance-status-pill--${row.entry.status}`">
                        {{ incomeStatusLabel(row.entry.status) }}
                      </span>
                    </td>
                    <td v-if="canManage" class="text-right">
                      <div class="finance-row-actions">
                        <button
                          type="button"
                          class="finance-row-btn"
                          @click="openEditDrawer(row.entry)"
                        >
                          Adjust
                        </button>
                        <button
                          v-if="row.entry.source_type === 'manual' && row.entry.status !== 'cancelled'"
                          type="button"
                          class="finance-row-btn finance-row-btn--danger"
                          :aria-label="`Delete ${row.entry.description}`"
                          @click="requestRemoveEntry(row.entry)"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <ul class="finance-mobile-cards">
              <li
                v-for="row in pagedIncome"
                :key="`inc-card-${row.entry.id}`"
                class="finance-mobile-card"
                :class="{ 'is-cancelled': row.entry.status === 'cancelled' }"
              >
                <div class="finance-mobile-card__top">
                  <div class="finance-mobile-card__title-wrap">
                    <span class="finance-row-num finance-tabular">{{ row.numberLabel }}</span>
                    <div>
                      <strong>{{ row.entry.description }}</strong>
                      <span class="finance-mobile-card__cat">
                        {{ ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[row.entry.category] }}
                      </span>
                    </div>
                  </div>
                  <span class="finance-status-pill" :class="`finance-status-pill--${row.entry.status}`">
                    {{ incomeStatusLabel(row.entry.status) }}
                  </span>
                </div>

                <dl class="finance-mobile-card__amounts finance-mobile-card__amounts--two finance-tabular">
                  <div>
                    <dt>Amount</dt>
                    <dd>{{ formatFinanceMoney(row.entry.amount_minor) }}</dd>
                  </div>
                  <div>
                    <dt>Received</dt>
                    <dd>{{ formatFinanceMoney(row.entry.received_amount_minor) }}</dd>
                  </div>
                </dl>

                <p v-if="row.entry.notes" class="finance-mobile-card__note">{{ row.entry.notes }}</p>

                <div v-if="canManage" class="finance-mobile-card__actions">
                  <button
                    type="button"
                    class="finance-row-btn finance-row-btn--mobile"
                    @click="openEditDrawer(row.entry)"
                  >
                    Adjust entry
                  </button>
                  <button
                    v-if="row.entry.source_type === 'manual' && row.entry.status !== 'cancelled'"
                    type="button"
                    class="finance-row-btn finance-row-btn--mobile finance-row-btn--danger"
                    :aria-label="`Delete ${row.entry.description}`"
                    @click="requestRemoveEntry(row.entry)"
                  >
                    Delete
                  </button>
                </div>
              </li>
            </ul>

            <AppPagination
              :page="incomePage"
              :page-count="incomePageCount"
              :total="filteredIncome.length"
              :range-start="(incomePage - 1) * PAGE_SIZE + 1"
              :range-end="Math.min(incomePage * PAGE_SIZE, filteredIncome.length)"
              item-label="income records"
              @update:page="incomePage = $event"
            />
          </template>
        </section>
      </section>

      <!-- RECEIPTS SECTION -->
      <section v-else-if="activeSection === 'receipts'" class="finance-stack">
        <section v-if="canManage" class="finance-panel">
          <FinanceReceiptUploader
            :year="year"
            :entries="allEntries"
            @uploaded="handleReceiptUploaded"
            @batch-complete="handleReceiptBatchComplete"
          />
        </section>

        <section class="finance-panel finance-stack">
          <header class="finance-toolbar">
            <div>
              <h2 class="finance-panel__title">Uploaded payment receipts</h2>
              <p class="finance-toolbar__sub finance-tabular">
                {{ allReceipts.length }} {{ allReceipts.length === 1 ? 'receipt' : 'receipts' }} stored privately
                <template v-if="allReceipts.filter((item) => !item.entry_id).length > 0">
                  · {{ allReceipts.filter((item) => !item.entry_id).length }} unlinked
                </template>
              </p>
            </div>
          </header>

          <div class="finance-filters">
            <div class="finance-filter-pills" role="group" aria-label="Filter receipts">
              <button
                v-for="pill in [
                  { key: 'all', label: 'All' },
                  { key: 'unlinked', label: 'Unlinked' },
                  { key: 'linked', label: 'Linked' },
                ]"
                :key="pill.key"
                type="button"
                class="finance-filter-pill"
                :class="{ 'is-active': receiptFilter === pill.key }"
                :aria-pressed="receiptFilter === pill.key"
                @click="receiptFilter = pill.key as ReceiptFilter"
              >
                {{ pill.label }}
              </button>
            </div>

            <input
              v-model="receiptSearch"
              type="search"
              class="finance-search-input"
              placeholder="Search receipt name, uploader, entry…"
              aria-label="Search uploaded receipts"
            >
          </div>

          <div v-if="receiptsQuery.isPending.value && allReceipts.length === 0" class="finance-empty-box">
            <p>Loading uploaded receipts…</p>
          </div>

          <div v-else-if="receiptsQuery.isError.value && allReceipts.length === 0" class="finance-empty-box">
            <p>Unable to load uploaded receipts.</p>
            <span>{{ receiptsQuery.error.value instanceof Error ? receiptsQuery.error.value.message : 'Please refresh and try again.' }}</span>
          </div>

          <div v-else-if="pagedReceipts.length === 0" class="finance-empty-box">
            <p>{{ allReceipts.length === 0 ? 'No payment receipts uploaded yet.' : 'No receipts match your filter.' }}</p>
            <span>{{ allReceipts.length === 0 ? 'Upload up to 7 JPG, PNG, WebP, or PDF receipts at a time above.' : 'Adjust the filter or search query to see other receipts.' }}</span>
          </div>

          <template v-else>
            <ul class="finance-receipt-grid" aria-label="Uploaded payment receipts">
              <li
                v-for="receipt in pagedReceipts"
                :key="receipt.id"
                class="finance-receipt-card"
              >
                <button
                  v-if="isFinanceReceiptImageType(receipt.content_type)"
                  type="button"
                  class="finance-receipt-card__preview finance-receipt-card__preview-btn"
                  :aria-label="`Preview ${receipt.file_name}`"
                  @click="openReceiptPreview(receipt)"
                >
                  <img
                    v-if="receiptPreviewUrls[receipt.id]"
                    :src="receiptPreviewUrls[receipt.id]"
                    :alt="receipt.file_name"
                  >
                  <div v-else class="finance-receipt-card__placeholder">
                    <span class="finance-receipt-card__type-badge">
                      {{ financeReceiptTypeBadge(receipt.content_type) }}
                    </span>
                    <small>Click to preview</small>
                  </div>
                </button>
                <a
                  v-else
                  :href="annualConferenceFinanceReceiptFileUrl(year, receipt.id)"
                  class="finance-receipt-card__preview"
                  target="_blank"
                  rel="noopener noreferrer"
                  :aria-label="`Open ${receipt.file_name}`"
                >
                  <div class="finance-receipt-card__pdf">
                    <span>PDF</span>
                    <small>Open document</small>
                  </div>
                </a>

                <div class="finance-receipt-card__body">
                  <strong class="finance-receipt-card__name" :title="receipt.file_name">{{ receipt.file_name }}</strong>
                  <p class="finance-receipt-card__meta finance-tabular">
                    {{ formatFinanceReceiptSize(receipt.size_bytes) }} · {{ formatAccraDateTime(receipt.created_at) }}
                  </p>
                  <p class="finance-receipt-card__uploader">
                    Uploaded by {{ receipt.uploaded_by_email }}
                  </p>

                  <div v-if="canManage && allEntries.length > 0" class="finance-receipt-card__link-select">
                    <AppDropdown
                      :model-value="receipt.entry_id ?? ''"
                      :options="receiptLinkOptions"
                      :disabled="updatingReceiptId === receipt.id"
                      density="compact"
                      aria-label="Linked finance entry"
                      @update:model-value="handleReceiptEntryChange(receipt.id, $event)"
                    />
                  </div>
                  <p v-else class="finance-receipt-card__linked-text">
                    {{ receipt.entry_id ? (entryLabelById.get(receipt.entry_id) ?? 'Linked entry') : 'Unlinked receipt' }}
                  </p>

                  <div class="finance-receipt-card__actions">
                    <a
                      :href="annualConferenceFinanceReceiptFileUrl(year, receipt.id)"
                      class="finance-row-btn finance-receipt-card__btn"
                      download
                    >
                      Download
                    </a>
                    <button
                      v-if="canManage"
                      type="button"
                      class="finance-row-btn finance-receipt-card__btn finance-receipt-card__btn--danger"
                      @click="requestDeleteReceipt(receipt)"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            </ul>

            <AppPagination
              :page="receiptPage"
              :page-count="receiptPageCount"
              :total="filteredReceipts.length"
              :range-start="(receiptPage - 1) * PAGE_SIZE + 1"
              :range-end="Math.min(receiptPage * PAGE_SIZE, filteredReceipts.length)"
              item-label="receipts"
              @update:page="receiptPage = $event"
            />
          </template>
        </section>
      </section>

      <!-- LIVE TICKETS SECTION -->
      <section v-else class="finance-panel finance-stack">
        <header class="finance-toolbar">
          <div>
            <h2 class="finance-panel__title">Live Paystack website ticket sales</h2>
            <p class="finance-toolbar__sub finance-tabular">
              {{ liveTickets.paid_tickets_count }} paid seats · {{ liveTickets.paid_orders_count }} confirmed orders · Net {{ formatFinanceMoney(liveTickets.ticket_proceeds_minor) }}
              <template v-if="liveTickets.refunded_minor > 0">
                · Refunded {{ formatFinanceMoney(liveTickets.refunded_minor) }}
              </template>
            </p>
          </div>
          <span class="finance-live-status finance-tabular" aria-live="polite">
            <span class="finance-live-status__dot" aria-hidden="true" />
            <span class="finance-live-status__label">Live</span>
            <span class="finance-live-status__time">Auto-updates every 15s</span>
          </span>
        </header>

        <div class="finance-filters">
          <input
            v-model="ticketSearch"
            type="search"
            class="finance-search-input"
            placeholder="Search buyer name or Paystack reference…"
            aria-label="Search live ticket sales"
          >
        </div>

        <div v-if="pagedTicketOrders.length === 0" class="finance-empty-box">
          <p>No confirmed Paystack website ticket orders yet.</p>
          <span>Only live website Paystack payments appear here. Complimentary and test tickets are excluded.</span>
        </div>

        <template v-else>
          <div class="finance-table-wrap">
            <table class="finance-table">
              <thead>
                <tr>
                  <th class="w-14">#</th>
                  <th>Purchased (Accra)</th>
                  <th>Buyer</th>
                  <th class="text-right">Tickets</th>
                  <th class="text-right">Net paid</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in pagedTicketOrders" :key="row.order.id">
                  <td class="finance-num-col">
                    <span class="finance-row-num finance-tabular">{{ row.numberLabel }}</span>
                  </td>
                  <td class="finance-tabular">{{ formatAccraDateTime(row.order.paid_at) }}</td>
                  <td class="finance-strong">{{ row.order.purchaser_name }}</td>
                  <td class="text-right finance-tabular">{{ row.order.quantity }}</td>
                  <td class="text-right finance-tabular finance-strong finance-positive">
                    {{ formatFinanceMoney(row.order.net_amount_minor) }}
                    <div v-if="row.order.refunded_minor > 0" class="finance-cell-note">
                      Refunded {{ formatFinanceMoney(row.order.refunded_minor) }}
                    </div>
                  </td>
                  <td class="finance-mono-cell">{{ row.order.payment_reference ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <ul class="finance-mobile-cards">
            <li
              v-for="row in pagedTicketOrders"
              :key="`tkt-card-${row.order.id}`"
              class="finance-mobile-card"
            >
              <div class="finance-mobile-card__top">
                <div class="finance-mobile-card__title-wrap">
                  <span class="finance-row-num finance-tabular">{{ row.numberLabel }}</span>
                  <div>
                    <strong>{{ row.order.purchaser_name }}</strong>
                    <span class="finance-mobile-card__cat">
                      {{ formatAccraDateTime(row.order.paid_at) }} · {{ row.order.quantity }} {{ row.order.quantity === 1 ? 'ticket' : 'tickets' }}
                    </span>
                  </div>
                </div>
                <strong class="finance-positive finance-tabular">
                  {{ formatFinanceMoney(row.order.net_amount_minor) }}
                </strong>
              </div>
              <p v-if="row.order.payment_reference" class="finance-mono-cell">
                Ref: {{ row.order.payment_reference }}
              </p>
            </li>
          </ul>

          <AppPagination
            :page="ticketPage"
            :page-count="ticketPageCount"
            :total="filteredTicketOrders.length"
            :range-start="(ticketPage - 1) * PAGE_SIZE + 1"
            :range-end="Math.min(ticketPage * PAGE_SIZE, filteredTicketOrders.length)"
            item-label="ticket sales"
            @update:page="ticketPage = $event"
          />
        </template>
      </section>
    </template>

    <FinanceEntryDrawer
      :open="drawerOpen"
      :year="year"
      :mode="drawerMode"
      :initial-kind="drawerInitialKind"
      :entry="editingEntry"
      :receipts="editingEntryReceipts"
      :can-manage-receipts="canManage"
      :saving="saveEntryMutation.isPending.value"
      @close="drawerOpen = false"
      @submit="saveEntryMutation.mutate($event)"
      @receipt-uploaded="handleReceiptUploaded"
      @preview-receipt="openReceiptPreview"
      @delete-receipt="requestDeleteReceipt"
      @delete-entry="requestRemoveEntry"
    />

    <Teleport to="body">
      <Transition name="finance-lightbox">
        <div
          v-if="previewingReceipt"
          class="finance-receipt-lightbox"
          role="dialog"
          aria-modal="true"
          :aria-label="`Receipt preview: ${previewingReceipt.file_name}`"
          @click.self="closeReceiptPreview"
        >
          <div class="finance-receipt-lightbox__panel">
            <header class="finance-receipt-lightbox__head">
              <div class="finance-receipt-lightbox__meta">
                <strong :title="previewingReceipt.file_name">{{ previewingReceipt.file_name }}</strong>
                <span class="finance-tabular">
                  {{ formatFinanceReceiptSize(previewingReceipt.size_bytes) }} · {{ formatAccraDateTime(previewingReceipt.created_at) }}
                </span>
              </div>
              <div class="finance-receipt-lightbox__actions">
                <a
                  :href="annualConferenceFinanceReceiptFileUrl(year, previewingReceipt.id)"
                  class="finance-row-btn finance-receipt-lightbox__download"
                  download
                >
                  Download
                </a>
                <button
                  type="button"
                  class="finance-receipt-lightbox__close"
                  aria-label="Close receipt preview"
                  @click="closeReceiptPreview"
                >
                  ×
                </button>
              </div>
            </header>

            <div class="finance-receipt-lightbox__stage">
              <p v-if="previewLoading" class="finance-receipt-lightbox__state">
                Loading receipt…
              </p>
              <div v-else-if="previewError" class="finance-receipt-lightbox__state">
                <p>{{ previewError }}</p>
                <button
                  type="button"
                  class="finance-row-btn"
                  @click="loadReceiptPreview(previewingReceipt)"
                >
                  Try again
                </button>
              </div>
              <img
                v-else-if="receiptPreviewUrls[previewingReceipt.id]"
                :src="receiptPreviewUrls[previewingReceipt.id]"
                :alt="previewingReceipt.file_name"
                class="finance-receipt-lightbox__img"
              >
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <ConfirmDialog
      :open="deletingReceiptTarget !== null"
      title="Remove payment receipt"
      :message="deletingReceiptTarget ? `Remove ${deletingReceiptTarget.file_name}? This deletes the stored file permanently.` : ''"
      confirm-label="Remove receipt"
      busy-label="Removing…"
      :busy="deleteReceiptMutation.isPending.value"
      danger
      mobile-sheet
      above-drawer
      @cancel="deletingReceiptTarget = null"
      @confirm="confirmDeleteReceipt"
    />

    <ConfirmDialog
      :open="removingEntryTarget !== null"
      :title="removingEntryTarget?.kind === 'expense' ? 'Remove expense' : 'Remove income record'"
      :message="removingEntryTarget
        ? (removingEntryTarget.kind === 'expense'
          ? `Remove ${removingEntryTarget.description} (${formatFinanceMoney(removingEntryTarget.amount_minor)}) from expense totals? It will be marked cancelled and kept only in audit history.`
          : `Remove ${removingEntryTarget.description} (${formatFinanceMoney(removingEntryTarget.amount_minor)}) from income totals? It will be marked cancelled and kept only in audit history.`)
        : ''"
      :confirm-label="removingEntryTarget?.kind === 'expense' ? 'Remove expense' : 'Remove income'"
      busy-label="Removing…"
      :busy="removeEntryMutation.isPending.value"
      danger
      mobile-sheet
      above-drawer
      @cancel="removingEntryTarget = null"
      @confirm="confirmRemoveEntry"
    />
      </div>
    </div>
  </div>
</template>

<style scoped>
.finance-page {
  display: grid;
  gap: 20px;
  padding-bottom: 48px;
}

.finance-header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.finance-eyebrow-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.finance-eyebrow-row .editorial-eyebrow {
  margin-bottom: 0;
}

.finance-eyebrow-divider {
  width: 1px;
  height: 12px;
  background: #d5d0c4;
}

.finance-live-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 1.2;
}

.finance-live-status__dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #15803d;
  box-shadow: 0 0 0 3px rgb(21 128 61 / 16%);
  flex: none;
}

.finance-live-status__label {
  color: #15803d;
  font-weight: 600;
}

.finance-live-status__time {
  color: #6b6860;
  font-weight: 400;
}

.finance-live-status__time::before {
  content: '· ';
  color: #b5afa2;
}

.finance-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 44px;
  border-radius: 6px;
  padding: 0 14px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    color 150ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-btn-icon {
  width: 16px;
  height: 16px;
  flex: none;
}

.finance-btn-icon--income {
  color: #15803d;
}

.finance-btn-icon.is-spinning {
  animation: finance-spin 800ms linear infinite;
}

@keyframes finance-spin {
  to {
    transform: rotate(360deg);
  }
}

.finance-action-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.finance-action-btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-action-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.finance-action-btn--primary {
  border: 0;
  background: #e8117f;
  color: #ffffff;
}

.finance-action-btn--neutral {
  border: 1px solid #d8d4c8;
  background: #ffffff;
  color: #111111;
}

@media (hover: hover) and (pointer: fine) {
  .finance-action-btn--primary:hover:not(:disabled) {
    background: #c80e6d;
  }

  .finance-action-btn--neutral:hover:not(:disabled) {
    border-color: #e8117f;
    background: #fdf2f8;
    color: #111111;
  }

  .finance-row-btn:hover:not(:disabled) {
    border-color: #e8117f;
    background: #fdf2f8;
    color: #111111;
  }

  .finance-row-btn--danger:hover:not(:disabled) {
    border-color: #b42318;
    background: #fef2f2;
    color: #912018;
  }

  .finance-filter-pill:not(.is-active):hover {
    border-color: #e8117f;
    background: #fdf2f8;
    color: #111111;
  }
}

.finance-section-nav {
  position: sticky;
  top: var(--organizer-breadcrumb-height, 0px);
  z-index: 30;
  background: var(--surface-canvas, #f5f2e8);
}

@media (max-width: 767px) {
  .finance-section-nav {
    top: var(--app-header-fixed-offset);
  }
}

@media (min-width: 768px) and (hover: none) and (pointer: coarse) {
  .finance-section-nav {
    top: calc(var(--app-header-fixed-offset) + var(--organizer-breadcrumb-height, 0px));
  }
}

.finance-paystack-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  padding: 6px 14px;
}

.finance-paystack-switch {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  border: 0;
  background: transparent;
  padding: 0;
  color: #111111;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.finance-paystack-switch:focus-visible {
  border-radius: 6px;
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-paystack-switch__track {
  position: relative;
  display: inline-flex;
  width: 40px;
  height: 22px;
  align-items: center;
  border-radius: 999px;
  background: #d4d0c5;
  padding: 2px;
  transition: background-color 160ms cubic-bezier(0.16, 1, 0.3, 1);
  flex: none;
}

.finance-paystack-switch__track.is-on {
  background: #e8117f;
}

.finance-paystack-switch__thumb {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgb(17 17 17 / 22%);
  transform: translateX(0);
  transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
}

.finance-paystack-switch__track.is-on .finance-paystack-switch__thumb {
  transform: translateX(18px);
}

.finance-paystack-bar__note {
  margin: 0;
  color: #555555;
  font-size: 13px;
}

/* Mobile hero */
.finance-mobile-hero {
  display: none;
}

/* Desktop/Tablet KPI grid (Navneet-inspired) */
.finance-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}

@media (max-width: 1120px) {
  .finance-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.finance-kpi-card {
  display: grid;
  gap: 6px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  padding: 16px 18px;
}

.finance-kpi-card__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.finance-kpi-card__label {
  margin: 0;
  color: #555555;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.finance-kpi-card__value {
  display: block;
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.15;
}

.finance-kpi-card__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: #555555;
  font-size: 13px;
}

.finance-mini-ring {
  width: 44px;
  height: 44px;
  flex: none;
}

.finance-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 12px;
  font-weight: 700;
}

.finance-pill--live {
  background: #eefaf0;
  color: #166534;
}

.finance-positive {
  color: #166534;
}

.finance-negative {
  color: #b42318;
}

.finance-stack {
  display: grid;
  gap: 18px;
}

.finance-analytics-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  gap: 16px;
}

.finance-secondary-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
  gap: 16px;
}

@media (max-width: 1024px) {
  .finance-analytics-grid,
  .finance-secondary-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.finance-panel {
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  padding: 20px;
}

.finance-panel__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.finance-panel__eyebrow {
  margin: 0;
  color: #555555;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.finance-panel__title {
  margin: 2px 0 0;
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 20px;
  font-weight: 600;
}

.finance-link-btn {
  min-height: 36px;
  border: 0;
  background: transparent;
  padding: 4px 2px;
  color: #b10d62;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}

@media (hover: hover) and (pointer: fine) {
  .finance-link-btn:hover {
    text-decoration: underline;
  }
}

.finance-link-btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

/* Live list */
.finance-live-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-live-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid #efece3;
  border-radius: 6px;
  background: #faf9f5;
  padding: 10px 12px;
}

.finance-live-row__main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.finance-live-row__main strong {
  display: block;
  color: #111111;
  font-size: 14px;
  font-weight: 700;
}

.finance-live-row__main p {
  margin: 2px 0 0;
  color: #555555;
  font-size: 12px;
}

.finance-live-row__amount {
  color: #166534;
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
}

.finance-num-col {
  width: 68px;
  white-space: nowrap;
}

.finance-row-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  height: 24px;
  border: 1px solid #e6e2d8;
  border-radius: 4px;
  background: #f5f2e8;
  padding: 0 7px;
  color: #555555;
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

/* Live ticket summary card on Income tab */
.finance-ticket-card {
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  overflow: hidden;
}

.finance-ticket-card__top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px 20px;
  padding: 18px 20px;
}

.finance-ticket-card__heading {
  min-width: 0;
}

.finance-ticket-card__eyebrow {
  margin: 0;
  color: #6b6860;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.finance-ticket-card__title {
  margin: 4px 0 0;
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.25;
}

.finance-ticket-card__note {
  margin: 4px 0 0;
  color: #555555;
  font-size: 13px;
}

.finance-ticket-card__amount-col {
  display: grid;
  justify-items: end;
  gap: 3px;
}

.finance-ticket-card__amount {
  color: #111111;
  font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
  font-size: 26px;
  font-weight: 600;
  line-height: 1.15;
}

.finance-ticket-card__scope {
  color: #6b6860;
  font-size: 12px;
  font-weight: 600;
}

.finance-ticket-card__scope.is-included {
  color: #15803d;
}

.finance-ticket-card__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 20px;
  border-top: 1px solid #efece3;
  background: #faf9f5;
  padding: 12px 20px;
}

.finance-ticket-card__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 28px;
  margin: 0;
}

.finance-ticket-card__stats dt {
  color: #6b6860;
  font-size: 12px;
  font-weight: 600;
}

.finance-ticket-card__stats dd {
  margin: 2px 0 0;
  color: #111111;
  font-size: 15px;
  font-weight: 600;
}

.finance-ticket-card__action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 40px;
  border: 1px solid #d8d4c8;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 14px;
  color: #111111;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-ticket-card__chevron {
  width: 15px;
  height: 15px;
  color: #6b6860;
  flex: none;
}

.finance-ticket-card__action:active {
  transform: scale(0.97);
}

.finance-ticket-card__action:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .finance-ticket-card__action:hover {
    border-color: #e8117f;
    background: #fdf2f8;
    color: #111111;
  }

  .finance-ticket-card__action:hover .finance-ticket-card__chevron {
    color: #e8117f;
  }
}

/* Toolbars & filters */
.finance-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.finance-toolbar__sub {
  margin: 4px 0 0;
  color: #555555;
  font-size: 14px;
}

.finance-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.finance-filter-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.finance-filter-pill {
  min-height: 40px;
  border: 1px solid #dcd8cd;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 12px;
  color: #333333;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 140ms cubic-bezier(0.16, 1, 0.3, 1), border-color 140ms cubic-bezier(0.16, 1, 0.3, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-filter-pill.is-active {
  border-color: #d4c42a;
  background: #f5e642;
  color: #111111;
}

.finance-filter-pill:active {
  transform: scale(0.97);
}

.finance-filter-pill:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-filter-inputs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  flex: 1;
  justify-content: flex-end;
}

.finance-search-input {
  min-height: 44px;
  width: min(290px, 100%);
  border: 1px solid #d8d4c8;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 12px;
  color: #111111;
  font-size: 16px;
}

.finance-search-input:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-cat-dropdown {
  min-width: 190px;
}

/* Desktop table */
.finance-table-wrap {
  overflow-x: auto;
  border: 1px solid #e6e2d8;
  border-radius: 8px;
}

.finance-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 14px;
}

.finance-table th {
  border-bottom: 1px solid #e0ddd4;
  background: #faf8f2;
  padding: 11px 14px;
  color: #555555;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  white-space: nowrap;
}

.finance-table td {
  border-bottom: 1px solid #efece3;
  padding: 12px 14px;
  color: #111111;
  vertical-align: middle;
}

.finance-table tbody tr:last-child td {
  border-bottom: 0;
}

.finance-table tbody tr.is-cancelled {
  opacity: 0.58;
}

.finance-cell-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  color: #111111;
}

.finance-receipt-count {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid #e0ddd4;
  border-radius: 999px;
  background: #faf9f5;
  padding: 1px 7px;
  color: #555555;
  font-size: 11px;
  font-weight: 600;
}

.finance-receipt-count svg {
  width: 12px;
  height: 12px;
}

.finance-receipt-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}

@media (max-width: 1024px) {
  .finance-receipt-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.finance-receipt-card {
  display: grid;
  grid-template-rows: auto 1fr;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
  overflow: hidden;
}

.finance-receipt-card__preview {
  display: grid;
  width: 100%;
  height: 140px;
  place-items: center;
  border: 0;
  border-bottom: 1px solid #efece3;
  background: #faf9f5;
  padding: 0;
  overflow: hidden;
  text-decoration: none;
}

.finance-receipt-card__preview-btn {
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(0.16, 1, 0.3, 1);
}

@media (hover: hover) and (pointer: fine) {
  .finance-receipt-card__preview-btn:hover {
    background: #f4f1e8;
  }
}

.finance-receipt-card__preview-btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: -2px;
}

.finance-receipt-card__preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.finance-receipt-card__placeholder,
.finance-receipt-card__pdf {
  display: grid;
  justify-items: center;
  gap: 6px;
}

.finance-receipt-card__type-badge {
  border: 1px solid #dcd7ca;
  border-radius: 6px;
  background: #ffffff;
  padding: 4px 10px;
  color: #111111;
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 13px;
  font-weight: 700;
}

.finance-receipt-card__placeholder small {
  color: #6b6860;
  font-size: 12px;
  font-weight: 500;
}

.finance-receipt-card__pdf span {
  border: 1px solid #f0c9c5;
  border-radius: 6px;
  background: #fff5f5;
  padding: 4px 10px;
  color: #b42318;
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 13px;
  font-weight: 700;
}

.finance-receipt-card__pdf small {
  color: #6b6860;
  font-size: 12px;
}

.finance-receipt-card__body {
  display: grid;
  align-content: start;
  gap: 6px;
  padding: 12px 14px 14px;
}

.finance-receipt-card__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #111111;
  font-size: 14px;
  font-weight: 600;
}

.finance-receipt-card__meta,
.finance-receipt-card__uploader,
.finance-receipt-card__linked-text {
  margin: 0;
  color: #6b6860;
  font-size: 12px;
}

.finance-receipt-card__uploader {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.finance-receipt-card__link-select {
  margin-top: 4px;
}

.finance-receipt-card__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}

.finance-receipt-card__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  text-decoration: none;
}

.finance-receipt-card__btn--danger {
  color: #b42318;
}

.finance-receipt-lightbox {
  position: fixed;
  inset: 0;
  z-index: calc(var(--layer-app-modal, 60) + 10);
  display: grid;
  place-items: center;
  background: rgb(17 17 17 / 64%);
  padding: 16px;
}

.finance-receipt-lightbox__panel {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  width: min(860px, 100%);
  max-height: min(90dvh, 780px);
  border: 1px solid #e0ddd4;
  border-radius: 10px;
  background: #ffffff;
  overflow: hidden;
  box-shadow: 0 20px 50px rgb(17 17 17 / 24%);
}

.finance-receipt-lightbox__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid #e0ddd4;
  padding: 12px 16px;
}

.finance-receipt-lightbox__meta {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.finance-receipt-lightbox__meta strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #111111;
  font-size: 14px;
  font-weight: 600;
}

.finance-receipt-lightbox__meta span {
  color: #6b6860;
  font-size: 12px;
}

.finance-receipt-lightbox__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.finance-receipt-lightbox__download {
  display: inline-flex;
  align-items: center;
  text-decoration: none;
}

.finance-receipt-lightbox__close {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border: 1px solid #d8d4c8;
  border-radius: 6px;
  background: #faf9f5;
  color: #111111;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-receipt-lightbox__close:active {
  transform: scale(0.97);
}

.finance-receipt-lightbox__close:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-receipt-lightbox__stage {
  display: grid;
  place-items: center;
  min-height: 240px;
  overflow: auto;
  background: #f5f2e8;
  padding: 16px;
}

.finance-receipt-lightbox__img {
  display: block;
  max-width: 100%;
  max-height: calc(min(90dvh, 780px) - 100px);
  width: auto;
  height: auto;
  border-radius: 6px;
  object-fit: contain;
}

.finance-receipt-lightbox__state {
  display: grid;
  justify-items: center;
  gap: 10px;
  margin: 0;
  color: #555555;
  font-size: 14px;
  text-align: center;
}

.finance-receipt-lightbox__state p {
  margin: 0;
  color: #b42318;
  font-weight: 600;
}

.finance-lightbox-enter-active,
.finance-lightbox-leave-active {
  transition: opacity 180ms cubic-bezier(0.16, 1, 0.3, 1);
}

.finance-lightbox-enter-active .finance-receipt-lightbox__panel,
.finance-lightbox-leave-active .finance-receipt-lightbox__panel {
  transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1);
}

.finance-lightbox-enter-from,
.finance-lightbox-leave-to {
  opacity: 0;
}

.finance-lightbox-enter-from .finance-receipt-lightbox__panel,
.finance-lightbox-leave-to .finance-receipt-lightbox__panel {
  transform: scale(0.97);
}

.finance-cell-note {
  margin-top: 2px;
  color: #555555;
  font-size: 12px;
}

.finance-strong {
  font-weight: 700;
}

.finance-due-text {
  color: #92400e;
  font-weight: 700;
}

.finance-inline-bar {
  margin-top: 5px;
  margin-left: auto;
  width: 72px;
  height: 4px;
  border-radius: 999px;
  background: #eae6dc;
  overflow: hidden;
}

.finance-inline-bar span {
  display: block;
  height: 100%;
  background: #e8117f;
  border-radius: 999px;
}

.finance-inline-bar span.is-complete {
  background: #15803d;
}

.finance-status-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.finance-status-pill--paid,
.finance-status-pill--received {
  background: #eefaf0;
  color: #166534;
}

.finance-status-pill--partially_paid,
.finance-status-pill--partially_received {
  background: #fefce8;
  color: #854d0e;
  border: 1px solid #e7df9a;
}

.finance-status-pill--committed,
.finance-status-pill--expected,
.finance-status-pill--draft {
  background: #fff4ed;
  color: #9a3412;
}

.finance-status-pill--cancelled {
  background: #f1f0ec;
  color: #555555;
}

.finance-row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.finance-row-btn {
  min-height: 36px;
  border: 1px solid #d8d4c8;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 12px;
  color: #111111;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms cubic-bezier(0.16, 1, 0.3, 1), border-color 140ms cubic-bezier(0.16, 1, 0.3, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
}

.finance-row-btn--danger {
  border-color: #f0c7c7;
  color: #b42318;
}

.finance-row-btn:active {
  transform: scale(0.97);
}

.finance-row-btn:focus-visible {
  outline: 2px solid #e8117f;
  outline-offset: 2px;
}

.finance-mono-cell {
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  font-size: 12px;
  color: #555555;
  word-break: break-all;
}

/* Mobile cards hidden on desktop */
.finance-mobile-cards {
  display: none;
}

.finance-empty-box {
  display: grid;
  place-items: center;
  border: 1px dashed #d8d4c8;
  border-radius: 8px;
  background: #faf9f5;
  padding: 28px 18px;
  text-align: center;
}

.finance-empty-box p {
  margin: 0;
  color: #111111;
  font-size: 15px;
  font-weight: 700;
}

.finance-empty-box span {
  margin-top: 4px;
  color: #555555;
  font-size: 13px;
}

/* Loading & error */
.finance-loading {
  display: grid;
  gap: 16px;
}

.finance-loading-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}

.finance-loading-charts {
  display: grid;
  grid-template-columns: 1.5fr 1fr;
  gap: 16px;
}

.finance-skeleton-card {
  height: 108px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
}

.finance-skeleton-panel {
  height: 290px;
  border: 1px solid #e0ddd4;
  border-radius: 8px;
  background: #ffffff;
}

.finance-error-card {
  display: grid;
  justify-items: start;
  gap: 10px;
  border: 1px solid #f5c2c7;
  border-radius: 8px;
  background: #ffffff;
  padding: 20px;
}

.finance-error-card h2 {
  margin: 0;
  font-size: 18px;
}

.finance-error-card p {
  margin: 0;
  color: #555555;
}

.finance-tabular {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 767px) {
  .finance-page {
    gap: 14px;
    padding-bottom: 88px;
  }

  .finance-kpi-grid {
    display: none;
  }

  .finance-mobile-hero {
    position: relative;
    overflow: hidden;
    display: grid;
    gap: 14px;
    border: 1px solid #e0ddd4;
    border-radius: 10px;
    background: #ffffff;
    padding: 16px;
    color: #111111;
  }

  .finance-mobile-hero::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 0;
    background-image: url('/images/event-fallback.png');
    background-position: right center;
    background-size: cover;
    opacity: 0.15;
    -webkit-mask-image: linear-gradient(235deg, rgb(0 0 0 / 100%) 0%, rgb(0 0 0 / 45%) 42%, transparent 78%);
    mask-image: linear-gradient(235deg, rgb(0 0 0 / 100%) 0%, rgb(0 0 0 / 45%) 42%, transparent 78%);
    pointer-events: none;
  }

  .finance-mobile-hero > * {
    position: relative;
    z-index: 1;
  }

  .finance-mobile-hero__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .finance-mobile-hero__label {
    margin: 0;
    color: #555555;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .finance-mobile-hero__amount {
    display: block;
    margin-top: 4px;
    color: #15803d;
    font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
    font-size: 28px;
    font-weight: 600;
    line-height: 1.1;
  }

  .finance-mobile-hero__amount.is-negative {
    color: #b42318;
  }

  .finance-mobile-hero__refresh {
    display: grid;
    width: 44px;
    height: 44px;
    place-items: center;
    border: 1px solid #e0ddd4;
    border-radius: 8px;
    background: rgb(255 255 255 / 88%);
    color: #111111;
    font-size: 18px;
    cursor: pointer;
  }

  .finance-mobile-hero__meta {
    margin: 0;
    color: #555555;
    font-size: 13px;
  }

  .finance-mobile-hero__stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    border-radius: 8px;
    border: 1px solid #efece3;
    background: rgb(250 248 242 / 86%);
    padding: 10px 12px;
  }

  .finance-mobile-hero__stats span {
    display: block;
    color: #555555;
    font-size: 12px;
  }

  .finance-mobile-hero__stats strong {
    display: block;
    margin-top: 2px;
    color: #111111;
    font-size: 15px;
    font-weight: 600;
  }

  .finance-mobile-hero__actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .finance-mobile-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 44px;
    border-radius: 6px;
    padding: 0 14px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 150ms cubic-bezier(0.16, 1, 0.3, 1), transform 120ms cubic-bezier(0.4, 0, 0.2, 1);
  }

  .finance-mobile-btn:active {
    transform: scale(0.97);
  }

  .finance-mobile-btn--neutral {
    border: 1px solid #d8d4c8;
    background: #ffffff;
    color: #111111;
  }

  .finance-mobile-btn--primary {
    border: 0;
    background: #e8117f;
    color: #ffffff;
  }

  .finance-panel {
    padding: 16px;
  }

  .finance-table-wrap {
    display: none;
  }

  .finance-mobile-cards {
    display: grid;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .finance-mobile-card {
    display: grid;
    gap: 10px;
    border: 1px solid #e4e0d6;
    border-radius: 10px;
    background: #faf9f5;
    padding: 14px;
  }

  .finance-mobile-card.is-cancelled {
    opacity: 0.6;
  }

  .finance-mobile-card__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .finance-mobile-card__title-wrap {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
  }

  .finance-mobile-card__title-wrap strong {
    display: block;
    color: #111111;
    font-size: 15px;
    font-weight: 700;
    line-height: 1.25;
  }

  .finance-mobile-card__cat {
    display: block;
    margin-top: 2px;
    color: #555555;
    font-size: 12px;
  }

  .finance-mobile-card__progress {
    height: 6px;
    border-radius: 999px;
    background: #e6e2d6;
    overflow: hidden;
  }

  .finance-mobile-card__progress span {
    display: block;
    height: 100%;
    background: #e8117f;
    border-radius: 999px;
  }

  .finance-mobile-card__progress span.is-complete {
    background: #15803d;
  }

  .finance-mobile-card__amounts {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin: 0;
    border-top: 1px solid #e9e5db;
    padding-top: 10px;
  }

  .finance-mobile-card__amounts--two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .finance-mobile-card__amounts dt {
    color: #555555;
    font-size: 11px;
    font-weight: 600;
  }

  .finance-mobile-card__amounts dd {
    margin: 2px 0 0;
    color: #111111;
    font-size: 13px;
    font-weight: 700;
  }

  .finance-mobile-card__note {
    margin: 0;
    color: #555555;
    font-size: 12px;
  }

  .finance-mobile-card__actions {
    display: flex;
    align-items: stretch;
    gap: 8px;
  }

  .finance-row-btn--mobile {
    min-height: 44px;
    flex: 1 1 0;
  }

  .finance-filter-inputs,
  .finance-search-input,
  .finance-cat-dropdown {
    width: 100%;
  }

  .finance-ticket-card__top {
    padding: 16px;
  }

  .finance-ticket-card__amount-col {
    justify-items: start;
  }

  .finance-ticket-card__footer {
    padding: 12px 16px 14px;
  }

  .finance-ticket-card__stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    gap: 10px 16px;
  }

  .finance-ticket-card__action {
    min-height: 44px;
    width: 100%;
  }

  .finance-receipt-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .finance-receipt-card__btn {
    min-height: 44px;
  }

  .finance-loading-grid,
  .finance-loading-charts {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  .finance-action-btn,
  .finance-filter-pill,
  .finance-row-btn,
  .finance-mobile-btn,
  .finance-ticket-card__action,
  .finance-paystack-switch__track,
  .finance-paystack-switch__thumb,
  .finance-receipt-card__preview-btn,
  .finance-receipt-lightbox__close,
  .finance-lightbox-enter-active,
  .finance-lightbox-leave-active,
  .finance-lightbox-enter-active .finance-receipt-lightbox__panel,
  .finance-lightbox-leave-active .finance-receipt-lightbox__panel {
    transition: none;
  }

  .finance-btn-icon.is-spinning {
    animation: none;
  }
}
</style>
