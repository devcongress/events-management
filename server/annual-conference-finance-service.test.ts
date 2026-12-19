import { describe, expect, it, vi } from 'vitest';
import {
  buildDevCon26WorkbookSeedEntries,
  emptyLiveTicketFinance,
  type AnnualConferenceFinanceEntry,
  type AnnualConferenceFinanceSnapshot,
} from '@/lib/annual-conference-finance';
import type { AnnualConferenceFinanceRepository } from '@/server/annual-conference-finance-repository';
import {
  AnnualConferenceFinanceServiceError,
  createAnnualConferenceFinanceService,
} from '@/server/annual-conference-finance-service';

function makeRepository(entries: AnnualConferenceFinanceEntry[]): AnnualConferenceFinanceRepository {
  const snapshot: AnnualConferenceFinanceSnapshot = {
    edition_id: 'edition-2026',
    budgets: [],
    entries,
    income_amendments: [],
    income_receipts: [],
    live_tickets: {
      ...emptyLiveTicketFinance(),
      paid_orders_count: 2,
      paid_tickets_count: 3,
      ticket_proceeds_minor: 45_000,
      average_order_minor: 22_500,
    },
  };

  return {
    getFinance: vi.fn(async (year: number) => (year === 2026 ? snapshot : undefined)),
    createBudgetLine: vi.fn(),
    updateBudgetLine: vi.fn(),
    createEntry: vi.fn(async (_editionId, _year, input, actorEmail) => ({
      id: 'new-entry-1',
      edition_id: 'edition-2026',
      kind: input.kind,
      category: input.category,
      description: input.description,
      amount_minor: input.amount_minor,
      original_amount_minor: input.amount_minor,
      paid_amount_minor: input.paid_amount_minor ?? 0,
      display_order: 16,
      currency: 'GHS' as const,
      status: input.status,
      source_type: 'manual' as const,
      source_reference: null,
      received_amount_minor: input.kind === 'income' ? input.amount_minor : 0,
      outstanding_amount_minor: input.kind === 'expense' ? Math.max(0, input.amount_minor - (input.paid_amount_minor ?? 0)) : 0,
      vendor: input.vendor ?? null,
      entry_date: input.entry_date ?? null,
      notes: input.notes ?? null,
      created_by_email: actorEmail,
      updated_by_email: actorEmail,
      created_at: '2026-12-19T00:00:00.000Z',
      updated_at: '2026-12-19T00:00:00.000Z',
    })),
    updateEntry: vi.fn(async (_editionId, entryId, input, actorEmail) => {
      const base = entries.find((item) => item.id === entryId);

      if (!base) return undefined;

      return {
        ...base,
        category: input.category,
        description: input.description,
        amount_minor: input.amount_minor,
        paid_amount_minor: input.paid_amount_minor ?? 0,
        status: input.status,
        updated_by_email: actorEmail,
      };
    }),
    amendIncomeExpectation: vi.fn(),
    recordIncomeReceipt: vi.fn(),
    cancelIncomeExpectation: vi.fn(),
  };
}

describe('annual conference finance service', () => {
  it('allows view-only organizers to read live ticket totals but rejects mutations', async () => {
    const repository = makeRepository(buildDevCon26WorkbookSeedEntries('edition-2026'));
    const audit = vi.fn(async () => undefined);
    const service = createAnnualConferenceFinanceService({
      repository,
      actor: { email: 'viewer@devcongress.org', role: 'organizer', canManage: false },
      audit,
    });

    const data = await service.getFinance(2026);

    expect(data.permissions.can_manage).toBe(false);
    expect(data.summary.live_ticket_revenue_minor).toBe(45_000);
    expect(data.summary.total_budgeted_cost_minor).toBe(7_116_500);

    await expect(service.createEntry(2026, {
      kind: 'expense',
      category: 'venue',
      description: 'Extra chairs',
      amount_minor: 50_000,
      paid_amount_minor: 0,
      status: 'committed',
    })).rejects.toMatchObject({ code: 'forbidden' } satisfies Partial<AnnualConferenceFinanceServiceError>);
    expect(audit).not.toHaveBeenCalled();
  });

  it('allows delegated finance managers to create and update expenses with audit events', async () => {
    const entries = buildDevCon26WorkbookSeedEntries('edition-2026');
    const repository = makeRepository(entries);
    const audit = vi.fn(async () => undefined);
    const service = createAnnualConferenceFinanceService({
      repository,
      actor: { email: 'treasurer@devcongress.org', role: 'organizer', canManage: true },
      audit,
    });

    const created = await service.createEntry(2026, {
      kind: 'expense',
      category: 'catering',
      description: 'Extra drinks',
      amount_minor: 100_000,
      paid_amount_minor: 50_000,
      status: 'partially_paid',
    });

    expect(created.paid_amount_minor).toBe(50_000);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'annual_conference.finance.entry_create',
      targetId: 'new-entry-1',
    }));

    const updated = await service.updateEntry(2026, entries[13].id, {
      kind: 'expense',
      category: 'av_connectivity',
      description: 'Stage setup',
      amount_minor: 1_710_600,
      paid_amount_minor: 1_710_600,
      status: 'paid',
    });

    expect(updated.status).toBe('paid');
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'annual_conference.finance.entry_update',
    }));
  });
});
