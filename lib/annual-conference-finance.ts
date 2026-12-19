export const ANNUAL_CONFERENCE_FINANCE_CURRENCY = 'GHS' as const;

export const ANNUAL_CONFERENCE_FINANCE_ENTRY_KINDS = ['expense', 'income'] as const;
export type AnnualConferenceFinanceEntryKind = typeof ANNUAL_CONFERENCE_FINANCE_ENTRY_KINDS[number];

export const ANNUAL_CONFERENCE_FINANCE_EXPENSE_STATUSES = [
  'draft',
  'committed',
  'partially_paid',
  'paid',
  'cancelled',
] as const;
export type AnnualConferenceFinanceExpenseStatus = typeof ANNUAL_CONFERENCE_FINANCE_EXPENSE_STATUSES[number];

export const ANNUAL_CONFERENCE_FINANCE_INCOME_STATUSES = ['expected', 'received', 'cancelled'] as const;
export type AnnualConferenceFinanceIncomeStatus = typeof ANNUAL_CONFERENCE_FINANCE_INCOME_STATUSES[number];

export const ANNUAL_CONFERENCE_FINANCE_INCOME_LIFECYCLE_STATUSES = [
  'expected',
  'partially_received',
  'received',
  'cancelled',
] as const;
export type AnnualConferenceFinanceIncomeLifecycleStatus = typeof ANNUAL_CONFERENCE_FINANCE_INCOME_LIFECYCLE_STATUSES[number];

export const ANNUAL_CONFERENCE_FINANCE_INCOME_SOURCES = ['manual', 'sponsor', 'ticket'] as const;
export type AnnualConferenceFinanceIncomeSource = typeof ANNUAL_CONFERENCE_FINANCE_INCOME_SOURCES[number];

export type AnnualConferenceFinanceEntryStatus =
  | AnnualConferenceFinanceExpenseStatus
  | AnnualConferenceFinanceIncomeLifecycleStatus;

export const ANNUAL_CONFERENCE_FINANCE_CATEGORIES = [
  'venue',
  'catering',
  'av_connectivity',
  'creative_printing',
  'media',
  'badges',
  'signage',
  'swag',
  'transport',
  'speaker_support',
  'contingency',
  'other',
] as const;
export type AnnualConferenceFinanceCategory = typeof ANNUAL_CONFERENCE_FINANCE_CATEGORIES[number];

export const ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS: Record<AnnualConferenceFinanceCategory, string> = {
  venue: 'Venue',
  catering: 'Food & drinks',
  av_connectivity: 'Stage, AV & DJ',
  creative_printing: 'Printables & branding',
  media: 'Media & coverage',
  badges: 'Badges',
  signage: 'Signage',
  swag: 'Swag',
  transport: 'Transport & rentals',
  speaker_support: 'Speaker support',
  contingency: 'Contingency',
  other: 'Operations & other',
};

export interface AnnualConferenceFinanceBudgetLine {
  id: string;
  edition_id: string;
  category: AnnualConferenceFinanceCategory;
  label: string;
  amount_minor: number;
  currency: typeof ANNUAL_CONFERENCE_FINANCE_CURRENCY;
  created_by_email: string | null;
  updated_by_email: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnnualConferenceFinanceBudgetLineInput {
  category: AnnualConferenceFinanceCategory;
  label: string;
  amount_minor: number;
}

export interface AnnualConferenceFinanceEntry {
  id: string;
  edition_id: string;
  kind: AnnualConferenceFinanceEntryKind;
  category: AnnualConferenceFinanceCategory;
  description: string;
  amount_minor: number;
  original_amount_minor: number;
  paid_amount_minor: number;
  display_order: number;
  currency: typeof ANNUAL_CONFERENCE_FINANCE_CURRENCY;
  status: AnnualConferenceFinanceEntryStatus;
  source_type: AnnualConferenceFinanceIncomeSource;
  source_reference: string | null;
  received_amount_minor: number;
  outstanding_amount_minor: number;
  vendor: string | null;
  entry_date: string | null;
  notes: string | null;
  created_by_email: string | null;
  updated_by_email: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnnualConferenceFinanceEntryInput {
  kind: AnnualConferenceFinanceEntryKind;
  category: AnnualConferenceFinanceCategory;
  description: string;
  amount_minor: number;
  paid_amount_minor?: number;
  display_order?: number;
  status: AnnualConferenceFinanceEntryStatus;
  vendor?: string | null;
  entry_date?: string | null;
  notes?: string | null;
}

export interface AnnualConferenceFinanceIncomeAmendment {
  id: string;
  entry_id: string;
  previous_amount_minor: number;
  next_amount_minor: number;
  action: 'amend' | 'cancel';
  reason: string;
  created_by_email: string | null;
  created_at: string;
}

export interface AnnualConferenceFinanceIncomeReceipt {
  id: string;
  entry_id: string;
  amount_minor: number;
  received_date: string;
  payment_reference: string | null;
  notes: string | null;
  created_by_email: string | null;
  created_at: string;
}

export interface AnnualConferenceFinanceIncomeExpectationAmendmentInput {
  amount_minor: number;
  reason: string;
}

export interface AnnualConferenceFinanceIncomeReceiptInput {
  amount_minor: number;
  received_date: string;
  payment_reference?: string | null;
  notes?: string | null;
  idempotency_key: string;
}

export interface AnnualConferenceFinanceIncomeCancellationInput {
  reason: string;
}

export interface AnnualConferenceFinanceTicketSale {
  id: string;
  purchaser_name: string;
  quantity: number;
  ticket_amount_minor: number;
  refunded_minor: number;
  net_amount_minor: number;
  currency: typeof ANNUAL_CONFERENCE_FINANCE_CURRENCY;
  payment_reference: string | null;
  paid_at: string;
}

export interface AnnualConferenceFinanceTicketDailyPoint {
  date: string;
  orders_count: number;
  tickets_count: number;
  amount_minor: number;
  cumulative_amount_minor: number;
}

export interface AnnualConferenceFinanceLiveTickets {
  paid_orders_count: number;
  paid_tickets_count: number;
  ticket_proceeds_minor: number;
  refunded_minor: number;
  average_order_minor: number;
  last_paid_at: string | null;
  daily_series: AnnualConferenceFinanceTicketDailyPoint[];
  recent_orders: AnnualConferenceFinanceTicketSale[];
}

export interface AnnualConferenceFinanceSnapshot {
  edition_id: string;
  budgets: AnnualConferenceFinanceBudgetLine[];
  entries: AnnualConferenceFinanceEntry[];
  income_amendments: AnnualConferenceFinanceIncomeAmendment[];
  income_receipts: AnnualConferenceFinanceIncomeReceipt[];
  live_tickets: AnnualConferenceFinanceLiveTickets;
}

export interface AnnualConferenceFinanceCategorySummary {
  category: AnnualConferenceFinanceCategory;
  label: string;
  planned_budget_minor: number;
  budgeted_cost_minor: number;
  actual_paid_minor: number;
  unpaid_balance_minor: number;
  expense_count: number;
  paid_percent: number;
  share_percent: number;
}

export interface AnnualConferenceFinanceSummary {
  currency: typeof ANNUAL_CONFERENCE_FINANCE_CURRENCY;
  planned_budget_minor: number;
  total_budgeted_cost_minor: number;
  total_actual_paid_minor: number;
  total_unpaid_expense_minor: number;
  expense_paid_percent: number;
  manual_income_received_minor: number;
  manual_income_expected_minor: number;
  live_ticket_revenue_minor: number;
  live_ticket_orders_count: number;
  live_tickets_sold_count: number;
  total_income_received_minor: number;
  total_projected_income_minor: number;
  net_balance_minor: number;
  cash_on_hand_minor: number;
  active_expense_count: number;
  paid_expense_count: number;
  partial_expense_count: number;
  unpaid_expense_count: number;
  active_manual_income_count: number;
  categories: AnnualConferenceFinanceCategorySummary[];
}

export function emptyLiveTicketFinance(): AnnualConferenceFinanceLiveTickets {
  return {
    paid_orders_count: 0,
    paid_tickets_count: 0,
    ticket_proceeds_minor: 0,
    refunded_minor: 0,
    average_order_minor: 0,
    last_paid_at: null,
    daily_series: [],
    recent_orders: [],
  };
}

export function normalizeExpensePaymentState(input: {
  amount_minor: number;
  paid_amount_minor?: number | null;
  status: AnnualConferenceFinanceExpenseStatus;
}): { paid_amount_minor: number; status: AnnualConferenceFinanceExpenseStatus } {
  const budget = Math.max(0, Math.round(input.amount_minor));

  if (input.status === 'cancelled') {
    return { paid_amount_minor: 0, status: 'cancelled' };
  }

  let paid = typeof input.paid_amount_minor === 'number' && Number.isFinite(input.paid_amount_minor)
    ? Math.max(0, Math.round(input.paid_amount_minor))
    : input.status === 'paid'
      ? budget
      : 0;

  if (input.status === 'paid' && paid === 0 && input.paid_amount_minor === undefined) {
    paid = budget;
  }

  if (paid > 0) {
    const status: AnnualConferenceFinanceExpenseStatus = paid >= budget && budget > 0 ? 'paid' : 'partially_paid';

    return { paid_amount_minor: paid, status };
  }

  const status: AnnualConferenceFinanceExpenseStatus = input.status === 'draft' ? 'draft' : 'committed';

  return { paid_amount_minor: 0, status };
}

export function hydrateAnnualConferenceFinanceEntries(
  entries: AnnualConferenceFinanceEntry[],
  receipts: AnnualConferenceFinanceIncomeReceipt[],
): AnnualConferenceFinanceEntry[] {
  const receivedByEntry = new Map<string, number>();

  for (const receipt of receipts) {
    const current = receivedByEntry.get(receipt.entry_id) ?? 0;

    receivedByEntry.set(receipt.entry_id, current + Math.max(0, Number(receipt.amount_minor) || 0));
  }

  return entries.map((entry) => {
    const amountMinor = Math.max(0, Number(entry.amount_minor) || 0);
    const originalMinor = Math.max(0, Number(entry.original_amount_minor) || amountMinor);

    if (entry.kind === 'income') {
      const receiptTotal = receivedByEntry.get(entry.id) ?? 0;
      const received = entry.status === 'cancelled'
        ? 0
        : entry.status === 'received' && receiptTotal === 0
          ? amountMinor
          : Math.min(amountMinor, receiptTotal);
      const outstanding = entry.status === 'cancelled' ? 0 : Math.max(0, amountMinor - received);

      return {
        ...entry,
        amount_minor: amountMinor,
        original_amount_minor: originalMinor,
        paid_amount_minor: received,
        received_amount_minor: received,
        outstanding_amount_minor: outstanding,
      };
    }

    const normalized = normalizeExpensePaymentState({
      amount_minor: amountMinor,
      paid_amount_minor: Number(entry.paid_amount_minor) || 0,
      status: entry.status as AnnualConferenceFinanceExpenseStatus,
    });
    const outstanding = normalized.status === 'cancelled'
      ? 0
      : Math.max(0, amountMinor - normalized.paid_amount_minor);

    return {
      ...entry,
      amount_minor: amountMinor,
      original_amount_minor: originalMinor,
      paid_amount_minor: normalized.paid_amount_minor,
      status: normalized.status,
      received_amount_minor: 0,
      outstanding_amount_minor: outstanding,
    };
  });
}

export function sortFinanceEntriesForDisplay(
  entries: AnnualConferenceFinanceEntry[],
): AnnualConferenceFinanceEntry[] {
  return [...entries].sort((a, b) => {
    const orderA = a.display_order > 0 ? a.display_order : Number.MAX_SAFE_INTEGER;
    const orderB = b.display_order > 0 ? b.display_order : Number.MAX_SAFE_INTEGER;

    if (orderA !== orderB) return orderA - orderB;

    return a.created_at.localeCompare(b.created_at);
  });
}

export function summarizeAnnualConferenceFinance(
  budgets: AnnualConferenceFinanceBudgetLine[],
  entries: AnnualConferenceFinanceEntry[],
  liveTickets: AnnualConferenceFinanceLiveTickets = emptyLiveTicketFinance(),
): AnnualConferenceFinanceSummary {
  const categoryMap = new Map<AnnualConferenceFinanceCategory, AnnualConferenceFinanceCategorySummary>();

  for (const category of ANNUAL_CONFERENCE_FINANCE_CATEGORIES) {
    categoryMap.set(category, {
      category,
      label: ANNUAL_CONFERENCE_FINANCE_CATEGORY_LABELS[category],
      planned_budget_minor: 0,
      budgeted_cost_minor: 0,
      actual_paid_minor: 0,
      unpaid_balance_minor: 0,
      expense_count: 0,
      paid_percent: 0,
      share_percent: 0,
    });
  }

  let plannedBudgetMinor = 0;

  for (const budget of budgets) {
    const amount = Math.max(0, Number(budget.amount_minor) || 0);

    plannedBudgetMinor += amount;
    const bucket = categoryMap.get(budget.category);

    if (bucket) bucket.planned_budget_minor += amount;
  }

  let totalBudgetedCostMinor = 0;
  let totalActualPaidMinor = 0;
  let manualIncomeReceivedMinor = 0;
  let manualIncomeExpectedMinor = 0;
  let activeExpenseCount = 0;
  let paidExpenseCount = 0;
  let partialExpenseCount = 0;
  let unpaidExpenseCount = 0;
  let activeManualIncomeCount = 0;

  for (const entry of entries) {
    if (entry.status === 'cancelled') continue;

    if (entry.kind === 'expense') {
      const budgeted = Math.max(0, entry.amount_minor);
      const paid = Math.max(0, entry.paid_amount_minor);

      activeExpenseCount += 1;
      totalBudgetedCostMinor += budgeted;
      totalActualPaidMinor += paid;

      if (paid >= budgeted && budgeted > 0) {
        paidExpenseCount += 1;
      } else if (paid > 0) {
        partialExpenseCount += 1;
      } else {
        unpaidExpenseCount += 1;
      }

      const bucket = categoryMap.get(entry.category);

      if (bucket) {
        bucket.budgeted_cost_minor += budgeted;
        bucket.actual_paid_minor += paid;
        bucket.unpaid_balance_minor += Math.max(0, budgeted - paid);
        bucket.expense_count += 1;
      }
    } else if (entry.kind === 'income' && entry.source_type !== 'ticket') {
      activeManualIncomeCount += 1;
      manualIncomeReceivedMinor += Math.max(0, entry.received_amount_minor);
      manualIncomeExpectedMinor += Math.max(0, entry.outstanding_amount_minor);
    }
  }

  const liveTicketRevenueMinor = Math.max(0, liveTickets.ticket_proceeds_minor);
  const totalIncomeReceivedMinor = manualIncomeReceivedMinor + liveTicketRevenueMinor;
  const totalProjectedIncomeMinor = totalIncomeReceivedMinor + manualIncomeExpectedMinor;
  const totalUnpaidExpenseMinor = Math.max(0, totalBudgetedCostMinor - totalActualPaidMinor);
  const expensePaidPercent = totalBudgetedCostMinor > 0
    ? Math.min(100, Math.round((totalActualPaidMinor / totalBudgetedCostMinor) * 100))
    : 0;
  const netBalanceMinor = totalIncomeReceivedMinor - totalBudgetedCostMinor;
  const cashOnHandMinor = totalIncomeReceivedMinor - totalActualPaidMinor;

  const categories = Array.from(categoryMap.values())
    .filter((item) => item.budgeted_cost_minor > 0 || item.planned_budget_minor > 0)
    .map((item) => ({
      ...item,
      paid_percent: item.budgeted_cost_minor > 0
        ? Math.min(100, Math.round((item.actual_paid_minor / item.budgeted_cost_minor) * 100))
        : 0,
      share_percent: totalBudgetedCostMinor > 0
        ? Math.round((item.budgeted_cost_minor / totalBudgetedCostMinor) * 100)
        : 0,
    }))
    .sort((a, b) => b.budgeted_cost_minor - a.budgeted_cost_minor || b.planned_budget_minor - a.planned_budget_minor);

  return {
    currency: ANNUAL_CONFERENCE_FINANCE_CURRENCY,
    planned_budget_minor: plannedBudgetMinor,
    total_budgeted_cost_minor: totalBudgetedCostMinor,
    total_actual_paid_minor: totalActualPaidMinor,
    total_unpaid_expense_minor: totalUnpaidExpenseMinor,
    expense_paid_percent: expensePaidPercent,
    manual_income_received_minor: manualIncomeReceivedMinor,
    manual_income_expected_minor: manualIncomeExpectedMinor,
    live_ticket_revenue_minor: liveTicketRevenueMinor,
    live_ticket_orders_count: liveTickets.paid_orders_count,
    live_tickets_sold_count: liveTickets.paid_tickets_count,
    total_income_received_minor: totalIncomeReceivedMinor,
    total_projected_income_minor: totalProjectedIncomeMinor,
    net_balance_minor: netBalanceMinor,
    cash_on_hand_minor: cashOnHandMinor,
    active_expense_count: activeExpenseCount,
    paid_expense_count: paidExpenseCount,
    partial_expense_count: partialExpenseCount,
    unpaid_expense_count: unpaidExpenseCount,
    active_manual_income_count: activeManualIncomeCount,
    categories,
  };
}

export function projectAnnualConferenceFinanceSummary(
  summary: AnnualConferenceFinanceSummary,
  includePaystack: boolean,
): AnnualConferenceFinanceSummary {
  const includedTicketMinor = includePaystack ? summary.live_ticket_revenue_minor : 0;
  const totalIncomeReceivedMinor = summary.manual_income_received_minor + includedTicketMinor;
  const totalProjectedIncomeMinor = totalIncomeReceivedMinor + summary.manual_income_expected_minor;
  const netBalanceMinor = totalIncomeReceivedMinor - summary.total_budgeted_cost_minor;
  const cashOnHandMinor = totalIncomeReceivedMinor - summary.total_actual_paid_minor;

  return {
    ...summary,
    total_income_received_minor: totalIncomeReceivedMinor,
    total_projected_income_minor: totalProjectedIncomeMinor,
    net_balance_minor: netBalanceMinor,
    cash_on_hand_minor: cashOnHandMinor,
  };
}

export function formatFinanceMoney(amountMinor: number, options?: { compact?: boolean; signed?: boolean }): string {
  const value = amountMinor / 100;
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : options?.signed && value > 0 ? '+' : '';

  if (options?.compact && abs >= 1_000) {
    const formatted = abs >= 100_000
      ? `${(abs / 1_000).toFixed(0)}k`
      : `${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}k`;

    return `${sign}GHS ${formatted}`;
  }

  return `${sign}GHS ${abs.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function parseGhsInputToMinor(raw: string | number): number | null {
  const normalized = String(raw).replace(/,/g, '').replace(/GHS/gi, '').replace(/GH₵/gi, '').trim();

  if (!normalized || !/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const parsed = Math.round(Number(normalized) * 100);

  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function formatEntryNumber(index: number): string {
  return `#${String(index).padStart(2, '0')}`;
}

export function formatAccraDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Unknown time';
  const parsed = new Date(iso);

  if (Number.isNaN(parsed.getTime())) return 'Unknown time';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
}

export function formatAccraShortDate(dateIso: string): string {
  const parsed = new Date(`${dateIso}T12:00:00Z`);

  if (Number.isNaN(parsed.getTime())) return dateIso;

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    day: 'numeric',
    month: 'short',
  }).format(parsed);
}

export function accraDateKey(iso: string): string {
  const parsed = new Date(iso);

  if (Number.isNaN(parsed.getTime())) return '1970-01-01';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(parsed);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';

  return `${year}-${month}-${day}`;
}

export function buildDevCon26WorkbookSeedEntries(editionId: string): AnnualConferenceFinanceEntry[] {
  const now = '2026-12-18T12:00:00.000Z';
  const makeEntry = (
    id: string,
    kind: AnnualConferenceFinanceEntryKind,
    displayOrder: number,
    category: AnnualConferenceFinanceCategory,
    description: string,
    amountMinor: number,
    paidMinor: number,
    status: AnnualConferenceFinanceEntryStatus,
    sourceRef: string,
    vendor: string | null,
    notes: string | null,
  ): AnnualConferenceFinanceEntry => ({
    id,
    edition_id: editionId,
    kind,
    category,
    description,
    amount_minor: amountMinor,
    original_amount_minor: amountMinor,
    paid_amount_minor: paidMinor,
    display_order: displayOrder,
    currency: ANNUAL_CONFERENCE_FINANCE_CURRENCY,
    status,
    source_type: 'manual',
    source_reference: sourceRef,
    received_amount_minor: kind === 'income' ? amountMinor : 0,
    outstanding_amount_minor: kind === 'expense' ? Math.max(0, amountMinor - paidMinor) : 0,
    vendor,
    entry_date: '2026-12-18',
    notes,
    created_by_email: 'system@devcongress.org',
    updated_by_email: 'system@devcongress.org',
    created_at: now,
    updated_at: now,
  });

  return [
    makeEntry('seed-inc-01', 'income', 1, 'other', 'Quame Jnr', 600000, 600000, 'received', 'devcon26-xlsx-income-01', 'Quame Jnr', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-02', 'income', 2, 'other', 'Anonymous 1', 500000, 500000, 'received', 'devcon26-xlsx-income-02', 'Anonymous 1', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-03', 'income', 3, 'other', 'Joojo', 235800, 235800, 'received', 'devcon26-xlsx-income-03', 'Joojo', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-04', 'income', 4, 'other', 'Anonymous', 100000, 100000, 'received', 'devcon26-xlsx-income-04', 'Anonymous', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-05', 'income', 5, 'catering', 'Wewire + water and soda', 661000, 661000, 'received', 'devcon26-xlsx-income-05', 'Wewire', 'Imported from DEVCON 26 Finance workbook (wewire + soda and soda)'),
    makeEntry('seed-inc-06', 'income', 6, 'other', 'Edem Fundraise (US)', 2195000, 2195000, 'received', 'devcon26-xlsx-income-06', 'Edem Fundraise (US)', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-07', 'income', 7, 'other', 'Yaw', 200000, 200000, 'received', 'devcon26-xlsx-income-07', 'Yaw', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-08', 'income', 8, 'other', 'Claeus', 100000, 100000, 'received', 'devcon26-xlsx-income-08', 'Claeus', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-09', 'income', 9, 'other', 'Joel', 200000, 200000, 'received', 'devcon26-xlsx-income-09', 'Joel', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-10', 'income', 10, 'other', 'Essilfie and co.', 300000, 300000, 'received', 'devcon26-xlsx-income-10', 'Essilfie and co.', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-11', 'income', 11, 'other', 'Edem', 400000, 400000, 'received', 'devcon26-xlsx-income-11', 'Edem', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-12', 'income', 12, 'other', 'Wade', 100000, 100000, 'received', 'devcon26-xlsx-income-12', 'Wade', 'Imported from DEVCON 26 Finance workbook'),
    makeEntry('seed-inc-13', 'income', 13, 'other', 'Norbert (Giftpal)', 200000, 200000, 'received', 'devcon26-xlsx-income-13', 'Norbert (Giftpal)', 'Imported from DEVCON 26 Finance workbook'),

    makeEntry('seed-exp-01', 'expense', 1, 'av_connectivity', 'Stage setup', 1710600, 1195400, 'partially_paid', 'devcon26-xlsx-expense-01', null, 'Paid 70% deposit (GHS 11,974.20 quoted, GHS 11,954.00 paid)'),
    makeEntry('seed-exp-02', 'expense', 2, 'av_connectivity', 'DJ', 200000, 0, 'committed', 'devcon26-xlsx-expense-02', null, 'Unpaid'),
    makeEntry('seed-exp-03', 'expense', 3, 'catering', 'Food, pastries for 200 people', 1200000, 840000, 'partially_paid', 'devcon26-xlsx-expense-03', null, 'Paid 70% of total'),
    makeEntry('seed-exp-04', 'expense', 4, 'media', 'Kweku Tech - coverage + social media', 400000, 0, 'committed', 'devcon26-xlsx-expense-04', 'Kweku Tech', 'Unpaid'),
    makeEntry('seed-exp-05', 'expense', 5, 'venue', 'Venue', 1485000, 1485000, 'paid', 'devcon26-xlsx-expense-05', null, 'Paid in full'),
    makeEntry('seed-exp-06', 'expense', 6, 'catering', 'Water and soda', 661000, 661000, 'paid', 'devcon26-xlsx-expense-06', null, 'Paid in full'),
    makeEntry('seed-exp-07', 'expense', 7, 'creative_printing', 'Printables', 1004200, 702940, 'partially_paid', 'devcon26-xlsx-expense-07', null, 'Paid 70% of total'),
    makeEntry('seed-exp-08', 'expense', 8, 'transport', 'Chairs, canopy, transportation', 139000, 104000, 'partially_paid', 'devcon26-xlsx-expense-08', null, 'GHS 1,040.00 paid; GHS 350.00 remaining'),
    makeEntry('seed-exp-09', 'expense', 9, 'catering', 'Water for volunteers (setup)', 8600, 0, 'committed', 'devcon26-xlsx-expense-09', null, null),
    makeEntry('seed-exp-10', 'expense', 10, 'other', 'Emails for devcon26 (Elvis)', 30500, 0, 'committed', 'devcon26-xlsx-expense-10', 'Elvis', null),
    makeEntry('seed-exp-11', 'expense', 11, 'catering', 'Pizza for volunteers (setup)', 56000, 56000, 'paid', 'devcon26-xlsx-expense-11', null, 'Paid in full'),
    makeEntry('seed-exp-12', 'expense', 12, 'transport', 'Delivery for pizza', 8000, 8000, 'paid', 'devcon26-xlsx-expense-12', null, 'Paid in full'),
    makeEntry('seed-exp-13', 'expense', 13, 'transport', 'Delivery for printables', 7600, 7600, 'paid', 'devcon26-xlsx-expense-13', null, 'Paid in full'),
    makeEntry('seed-exp-14', 'expense', 14, 'other', 'Per diem for 12 volunteers', 180000, 0, 'committed', 'devcon26-xlsx-expense-14', null, '12 volunteers x GHS 150'),
    makeEntry('seed-exp-15', 'expense', 15, 'creative_printing', 'Fabric', 26000, 0, 'committed', 'devcon26-xlsx-expense-15', null, null),
  ];
}
