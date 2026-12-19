import crypto from 'node:crypto';
import { readData, writeData } from '@/lib/mock-db';
import {
  ANNUAL_CONFERENCE_FINANCE_CURRENCY,
  buildDevCon26WorkbookSeedEntries,
  emptyLiveTicketFinance,
  hydrateAnnualConferenceFinanceEntries,
  normalizeExpensePaymentState,
  sortFinanceEntriesForDisplay,
  type AnnualConferenceFinanceBudgetLine,
  type AnnualConferenceFinanceBudgetLineInput,
  type AnnualConferenceFinanceEntry,
  type AnnualConferenceFinanceEntryInput,
  type AnnualConferenceFinanceExpenseStatus,
  type AnnualConferenceFinanceIncomeAmendment,
  type AnnualConferenceFinanceIncomeCancellationInput,
  type AnnualConferenceFinanceIncomeExpectationAmendmentInput,
  type AnnualConferenceFinanceIncomeReceipt,
  type AnnualConferenceFinanceIncomeReceiptInput,
  type AnnualConferenceFinanceSnapshot,
} from '@/lib/annual-conference-finance';

const FINANCE_FILE = 'annual-conference-finance.json';

function defaultEditionSnapshot(editionId: string, year: number): AnnualConferenceFinanceSnapshot {
  if (year === 2026) {
    return {
      edition_id: editionId,
      budgets: [],
      entries: buildDevCon26WorkbookSeedEntries(editionId),
      income_amendments: [],
      income_receipts: [],
      live_tickets: emptyLiveTicketFinance(),
    };
  }

  return {
    edition_id: editionId,
    budgets: [],
    entries: [],
    income_amendments: [],
    income_receipts: [],
    live_tickets: emptyLiveTicketFinance(),
  };
}

async function readStore(): Promise<AnnualConferenceFinanceSnapshot[]> {
  try {
    const rows = await readData<AnnualConferenceFinanceSnapshot>(FINANCE_FILE);

    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function writeStore(rows: AnnualConferenceFinanceSnapshot[]): Promise<void> {
  await writeData(FINANCE_FILE, rows);
}

function findOrCreateEdition(
  rows: AnnualConferenceFinanceSnapshot[],
  editionId: string,
  year: number,
): { snapshot: AnnualConferenceFinanceSnapshot; created: boolean } {
  const existing = rows.find((item) => item.edition_id === editionId);

  if (existing) return { snapshot: existing, created: false };
  const snapshot = defaultEditionSnapshot(editionId, year);

  rows.push(snapshot);

  return { snapshot, created: true };
}

export async function getMockAnnualConferenceFinance(
  editionId: string,
  year: number,
): Promise<AnnualConferenceFinanceSnapshot> {
  const rows = await readStore();
  const { snapshot, created } = findOrCreateEdition(rows, editionId, year);

  if (created && year === 2026) {
    await writeStore(rows);
  }

  return {
    edition_id: editionId,
    budgets: [...snapshot.budgets],
    entries: sortFinanceEntriesForDisplay(
      hydrateAnnualConferenceFinanceEntries(snapshot.entries, snapshot.income_receipts ?? []),
    ),
    income_amendments: [...(snapshot.income_amendments ?? [])],
    income_receipts: [...(snapshot.income_receipts ?? [])],
    live_tickets: snapshot.live_tickets ?? emptyLiveTicketFinance(),
  };
}

export async function createMockAnnualConferenceFinanceBudget(
  editionId: string,
  year: number,
  input: AnnualConferenceFinanceBudgetLineInput,
  actorEmail: string,
): Promise<AnnualConferenceFinanceBudgetLine> {
  const rows = await readStore();
  const { snapshot } = findOrCreateEdition(rows, editionId, year);
  const now = new Date().toISOString();
  const budget: AnnualConferenceFinanceBudgetLine = {
    id: crypto.randomUUID(),
    edition_id: editionId,
    category: input.category,
    label: input.label,
    amount_minor: input.amount_minor,
    currency: ANNUAL_CONFERENCE_FINANCE_CURRENCY,
    created_by_email: actorEmail,
    updated_by_email: actorEmail,
    created_at: now,
    updated_at: now,
  };

  snapshot.budgets.push(budget);
  await writeStore(rows);

  return budget;
}

export async function updateMockAnnualConferenceFinanceBudget(
  editionId: string,
  budgetId: string,
  input: AnnualConferenceFinanceBudgetLineInput,
  actorEmail: string,
): Promise<AnnualConferenceFinanceBudgetLine | undefined> {
  const rows = await readStore();
  const snapshot = rows.find((item) => item.edition_id === editionId);

  if (!snapshot) return undefined;
  const index = snapshot.budgets.findIndex((budget) => budget.id === budgetId);

  if (index === -1) return undefined;
  const updated: AnnualConferenceFinanceBudgetLine = {
    ...snapshot.budgets[index],
    category: input.category,
    label: input.label,
    amount_minor: input.amount_minor,
    updated_by_email: actorEmail,
    updated_at: new Date().toISOString(),
  };

  snapshot.budgets[index] = updated;
  await writeStore(rows);

  return updated;
}

export async function createMockAnnualConferenceFinanceEntry(
  editionId: string,
  year: number,
  input: AnnualConferenceFinanceEntryInput,
  actorEmail: string,
): Promise<AnnualConferenceFinanceEntry> {
  const rows = await readStore();
  const { snapshot } = findOrCreateEdition(rows, editionId, year);
  const now = new Date().toISOString();
  const maxOrder = snapshot.entries
    .filter((entry) => entry.kind === input.kind)
    .reduce((max, entry) => Math.max(max, entry.display_order || 0), 0);
  const expenseState = input.kind === 'expense'
    ? normalizeExpensePaymentState({
      amount_minor: input.amount_minor,
      paid_amount_minor: input.paid_amount_minor,
      status: input.status as AnnualConferenceFinanceExpenseStatus,
    })
    : null;
  const entry: AnnualConferenceFinanceEntry = {
    id: crypto.randomUUID(),
    edition_id: editionId,
    kind: input.kind,
    category: input.category,
    description: input.description,
    amount_minor: input.amount_minor,
    original_amount_minor: input.amount_minor,
    paid_amount_minor: expenseState ? expenseState.paid_amount_minor : 0,
    display_order: input.display_order ?? (maxOrder + 1),
    currency: ANNUAL_CONFERENCE_FINANCE_CURRENCY,
    status: expenseState ? expenseState.status : input.status,
    source_type: 'manual',
    source_reference: null,
    received_amount_minor: 0,
    outstanding_amount_minor: 0,
    vendor: input.vendor ?? null,
    entry_date: input.entry_date ?? null,
    notes: input.notes ?? null,
    created_by_email: actorEmail,
    updated_by_email: actorEmail,
    created_at: now,
    updated_at: now,
  };

  snapshot.entries.push(entry);
  await writeStore(rows);

  return hydrateAnnualConferenceFinanceEntries([entry], snapshot.income_receipts)[0];
}

export async function updateMockAnnualConferenceFinanceEntry(
  editionId: string,
  entryId: string,
  input: AnnualConferenceFinanceEntryInput,
  actorEmail: string,
): Promise<AnnualConferenceFinanceEntry | undefined> {
  const rows = await readStore();
  const snapshot = rows.find((item) => item.edition_id === editionId);

  if (!snapshot) return undefined;
  const index = snapshot.entries.findIndex((entry) => entry.id === entryId && entry.source_type === 'manual');

  if (index === -1) return undefined;
  const current = snapshot.entries[index];
  const expenseState = current.kind === 'expense'
    ? normalizeExpensePaymentState({
      amount_minor: input.amount_minor,
      paid_amount_minor: input.paid_amount_minor,
      status: input.status as AnnualConferenceFinanceExpenseStatus,
    })
    : null;
  const updated: AnnualConferenceFinanceEntry = {
    ...current,
    category: input.category,
    description: input.description,
    amount_minor: input.amount_minor,
    paid_amount_minor: expenseState ? expenseState.paid_amount_minor : current.paid_amount_minor,
    status: expenseState ? expenseState.status : input.status,
    vendor: input.vendor ?? null,
    entry_date: input.entry_date ?? null,
    notes: input.notes ?? null,
    updated_by_email: actorEmail,
    updated_at: new Date().toISOString(),
  };

  snapshot.entries[index] = updated;
  await writeStore(rows);

  return hydrateAnnualConferenceFinanceEntries([updated], snapshot.income_receipts)[0];
}

export async function amendMockAnnualConferenceIncomeExpectation(
  editionId: string,
  entryId: string,
  input: AnnualConferenceFinanceIncomeExpectationAmendmentInput,
  actorEmail: string,
): Promise<AnnualConferenceFinanceEntry | undefined> {
  const rows = await readStore();
  const snapshot = rows.find((item) => item.edition_id === editionId);

  if (!snapshot) return undefined;
  const index = snapshot.entries.findIndex((entry) => entry.id === entryId && entry.kind === 'income' && entry.source_type === 'manual');

  if (index === -1) return undefined;
  const hydrated = hydrateAnnualConferenceFinanceEntries([snapshot.entries[index]], snapshot.income_receipts)[0];

  if (hydrated.status === 'cancelled') throw new Error('A cancelled expectation cannot be amended.');
  if (input.amount_minor < hydrated.received_amount_minor) {
    throw new Error('The revised expected amount cannot be lower than money already received.');
  }

  const now = new Date().toISOString();
  const amendment: AnnualConferenceFinanceIncomeAmendment = {
    id: crypto.randomUUID(),
    entry_id: entryId,
    previous_amount_minor: hydrated.amount_minor,
    next_amount_minor: input.amount_minor,
    action: 'amend',
    reason: input.reason,
    created_by_email: actorEmail,
    created_at: now,
  };

  snapshot.income_amendments.push(amendment);
  const nextStatus = hydrated.received_amount_minor === 0
    ? 'expected'
    : hydrated.received_amount_minor < input.amount_minor
      ? 'partially_received'
      : 'received';

  snapshot.entries[index] = {
    ...snapshot.entries[index],
    amount_minor: input.amount_minor,
    status: nextStatus,
    updated_by_email: actorEmail,
    updated_at: now,
  };
  await writeStore(rows);

  return hydrateAnnualConferenceFinanceEntries([snapshot.entries[index]], snapshot.income_receipts)[0];
}

export async function recordMockAnnualConferenceIncomeReceipt(
  editionId: string,
  entryId: string,
  input: AnnualConferenceFinanceIncomeReceiptInput,
  actorEmail: string,
): Promise<AnnualConferenceFinanceEntry | undefined> {
  const rows = await readStore();
  const snapshot = rows.find((item) => item.edition_id === editionId);

  if (!snapshot) return undefined;
  const index = snapshot.entries.findIndex((entry) => entry.id === entryId && entry.kind === 'income' && entry.source_type === 'manual');

  if (index === -1) return undefined;
  const hydrated = hydrateAnnualConferenceFinanceEntries([snapshot.entries[index]], snapshot.income_receipts)[0];

  if (hydrated.status === 'cancelled') throw new Error('A cancelled expectation cannot receive a payment.');
  if (hydrated.received_amount_minor + input.amount_minor > hydrated.amount_minor) {
    throw new Error('This payment is higher than the outstanding expected amount.');
  }

  const now = new Date().toISOString();
  const receipt: AnnualConferenceFinanceIncomeReceipt = {
    id: crypto.randomUUID(),
    entry_id: entryId,
    amount_minor: input.amount_minor,
    received_date: input.received_date,
    payment_reference: input.payment_reference ?? null,
    notes: input.notes ?? null,
    created_by_email: actorEmail,
    created_at: now,
  };

  snapshot.income_receipts.push(receipt);
  const nextReceived = hydrated.received_amount_minor + input.amount_minor;

  snapshot.entries[index] = {
    ...snapshot.entries[index],
    status: nextReceived < hydrated.amount_minor ? 'partially_received' : 'received',
    updated_by_email: actorEmail,
    updated_at: now,
  };
  await writeStore(rows);

  return hydrateAnnualConferenceFinanceEntries([snapshot.entries[index]], snapshot.income_receipts)[0];
}

export async function cancelMockAnnualConferenceIncomeExpectation(
  editionId: string,
  entryId: string,
  input: AnnualConferenceFinanceIncomeCancellationInput,
  actorEmail: string,
): Promise<AnnualConferenceFinanceEntry | undefined> {
  const rows = await readStore();
  const snapshot = rows.find((item) => item.edition_id === editionId);

  if (!snapshot) return undefined;
  const index = snapshot.entries.findIndex((entry) => entry.id === entryId && entry.kind === 'income' && entry.source_type === 'manual');

  if (index === -1) return undefined;
  const hydrated = hydrateAnnualConferenceFinanceEntries([snapshot.entries[index]], snapshot.income_receipts)[0];

  if (hydrated.received_amount_minor > 0) {
    throw new Error('An expectation with money received cannot be cancelled.');
  }

  const now = new Date().toISOString();

  snapshot.income_amendments.push({
    id: crypto.randomUUID(),
    entry_id: entryId,
    previous_amount_minor: hydrated.amount_minor,
    next_amount_minor: 0,
    action: 'cancel',
    reason: input.reason,
    created_by_email: actorEmail,
    created_at: now,
  });
  snapshot.entries[index] = {
    ...snapshot.entries[index],
    status: 'cancelled',
    updated_by_email: actorEmail,
    updated_at: now,
  };
  await writeStore(rows);

  return hydrateAnnualConferenceFinanceEntries([snapshot.entries[index]], snapshot.income_receipts)[0];
}
