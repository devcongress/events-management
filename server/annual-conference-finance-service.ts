import {
  summarizeAnnualConferenceFinance,
  type AnnualConferenceFinanceBudgetLineInput,
  type AnnualConferenceFinanceEntryInput,
  type AnnualConferenceFinanceIncomeCancellationInput,
  type AnnualConferenceFinanceIncomeExpectationAmendmentInput,
  type AnnualConferenceFinanceIncomeReceiptInput,
} from '@/lib/annual-conference-finance';
import type { AdminRole } from '@/types/supabase';
import type { AnnualConferenceFinanceRepository } from '@/server/annual-conference-finance-repository';

export type AnnualConferenceFinanceErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'invalid'
  | 'dependency_unavailable';

export class AnnualConferenceFinanceServiceError extends Error {
  constructor(readonly code: AnnualConferenceFinanceErrorCode, message: string) {
    super(message);
    this.name = 'AnnualConferenceFinanceServiceError';
  }
}

export function annualConferenceFinanceErrorStatus(
  error: AnnualConferenceFinanceServiceError,
): 400 | 403 | 404 | 500 {
  if (error.code === 'invalid') return 400;
  if (error.code === 'forbidden') return 403;
  if (error.code === 'not_found') return 404;

  return 500;
}

export interface AnnualConferenceFinanceServiceDependencies {
  repository: AnnualConferenceFinanceRepository;
  actor: {
    email: string | null;
    role: AdminRole;
    canManage: boolean;
  };
  audit(event: {
    action: string;
    targetType: string;
    targetId: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
}

export function createAnnualConferenceFinanceService(
  dependencies: AnnualConferenceFinanceServiceDependencies,
) {
  const { repository, actor } = dependencies;

  async function finance(year: number) {
    const snapshot = await repository.getFinance(year);

    if (!snapshot) {
      throw new AnnualConferenceFinanceServiceError(
        'not_found',
        `Annual conference ${year} was not found.`,
      );
    }

    return snapshot;
  }

  function requireManager(): string {
    if (!actor.canManage || !actor.email) {
      throw new AnnualConferenceFinanceServiceError(
        'forbidden',
        'You need finance management access to change conference finance records.',
      );
    }

    return actor.email;
  }

  function requireManualEntry(snapshot: Awaited<ReturnType<typeof finance>>, entryId: string) {
    const entry = snapshot.entries.find((candidate) => candidate.id === entryId);

    if (!entry) {
      throw new AnnualConferenceFinanceServiceError('not_found', 'Finance record was not found.');
    }
    if (entry.source_type !== 'manual') {
      throw new AnnualConferenceFinanceServiceError(
        'forbidden',
        'Live synced records cannot be edited manually.',
      );
    }

    return entry;
  }

  return {
    async getFinance(year: number) {
      const snapshot = await finance(year);

      return {
        ...snapshot,
        summary: summarizeAnnualConferenceFinance(
          snapshot.budgets,
          snapshot.entries,
          snapshot.live_tickets,
        ),
        permissions: {
          can_manage: actor.canManage,
        },
      };
    },

    async createBudgetLine(year: number, input: AnnualConferenceFinanceBudgetLineInput) {
      const actorEmail = requireManager();
      const snapshot = await finance(year);
      const budget = await repository.createBudgetLine(snapshot.edition_id, year, input, actorEmail);

      await dependencies.audit({
        action: 'annual_conference.finance.budget_create',
        targetType: 'annual_conference_finance_budget',
        targetId: budget.id,
        metadata: {
          edition_year: year,
          category: budget.category,
          amount_minor: budget.amount_minor,
          currency: budget.currency,
        },
      });

      return budget;
    },

    async updateBudgetLine(year: number, budgetId: string, input: AnnualConferenceFinanceBudgetLineInput) {
      const actorEmail = requireManager();
      const snapshot = await finance(year);
      const budget = await repository.updateBudgetLine(snapshot.edition_id, budgetId, input, actorEmail);

      if (!budget) {
        throw new AnnualConferenceFinanceServiceError('not_found', 'Budget line was not found.');
      }

      await dependencies.audit({
        action: 'annual_conference.finance.budget_update',
        targetType: 'annual_conference_finance_budget',
        targetId: budget.id,
        metadata: {
          edition_year: year,
          category: budget.category,
          amount_minor: budget.amount_minor,
          currency: budget.currency,
        },
      });

      return budget;
    },

    async createEntry(year: number, input: AnnualConferenceFinanceEntryInput) {
      const actorEmail = requireManager();
      const snapshot = await finance(year);
      const entry = await repository.createEntry(snapshot.edition_id, year, input, actorEmail);

      await dependencies.audit({
        action: 'annual_conference.finance.entry_create',
        targetType: 'annual_conference_finance_entry',
        targetId: entry.id,
        metadata: {
          edition_year: year,
          kind: entry.kind,
          category: entry.category,
          amount_minor: entry.amount_minor,
          paid_amount_minor: entry.paid_amount_minor,
          status: entry.status,
          currency: entry.currency,
        },
      });

      return entry;
    },

    async updateEntry(year: number, entryId: string, input: AnnualConferenceFinanceEntryInput) {
      const actorEmail = requireManager();
      const snapshot = await finance(year);
      const existing = requireManualEntry(snapshot, entryId);

      if (existing.kind !== input.kind) {
        throw new AnnualConferenceFinanceServiceError(
          'invalid',
          'Cannot switch a record between income and expense.',
        );
      }

      const entry = await repository.updateEntry(snapshot.edition_id, entryId, input, actorEmail);

      if (!entry) {
        throw new AnnualConferenceFinanceServiceError('not_found', 'Finance record was not found.');
      }

      await dependencies.audit({
        action: 'annual_conference.finance.entry_update',
        targetType: 'annual_conference_finance_entry',
        targetId: entry.id,
        metadata: {
          edition_year: year,
          kind: entry.kind,
          category: entry.category,
          amount_minor: entry.amount_minor,
          paid_amount_minor: entry.paid_amount_minor,
          status: entry.status,
          currency: entry.currency,
        },
      });

      return entry;
    },

    async amendIncomeExpectation(
      year: number,
      entryId: string,
      input: AnnualConferenceFinanceIncomeExpectationAmendmentInput,
    ) {
      const actorEmail = requireManager();
      const snapshot = await finance(year);
      const existing = requireManualEntry(snapshot, entryId);

      if (existing.kind !== 'income') {
        throw new AnnualConferenceFinanceServiceError(
          'invalid',
          'Only manual income records can be amended here.',
        );
      }

      try {
        const entry = await repository.amendIncomeExpectation(snapshot.edition_id, entryId, input, actorEmail);

        if (!entry) {
          throw new AnnualConferenceFinanceServiceError('not_found', 'Finance income record was not found.');
        }

        await dependencies.audit({
          action: 'annual_conference.finance.income_amend',
          targetType: 'annual_conference_finance_entry',
          targetId: entry.id,
          metadata: {
            edition_year: year,
            previous_amount_minor: existing.amount_minor,
            next_amount_minor: entry.amount_minor,
          },
        });

        return entry;
      } catch (error) {
        if (error instanceof AnnualConferenceFinanceServiceError) throw error;

        throw new AnnualConferenceFinanceServiceError(
          'invalid',
          error instanceof Error ? error.message : 'Unable to amend expected income.',
        );
      }
    },

    async recordIncomeReceipt(
      year: number,
      entryId: string,
      input: AnnualConferenceFinanceIncomeReceiptInput,
    ) {
      const actorEmail = requireManager();
      const snapshot = await finance(year);
      const existing = requireManualEntry(snapshot, entryId);

      if (existing.kind !== 'income') {
        throw new AnnualConferenceFinanceServiceError(
          'invalid',
          'Only manual income records can accept receipts.',
        );
      }

      try {
        const entry = await repository.recordIncomeReceipt(snapshot.edition_id, entryId, input, actorEmail);

        if (!entry) {
          throw new AnnualConferenceFinanceServiceError('not_found', 'Finance income record was not found.');
        }

        await dependencies.audit({
          action: 'annual_conference.finance.income_receipt',
          targetType: 'annual_conference_finance_entry',
          targetId: entry.id,
          metadata: {
            edition_year: year,
            receipt_amount_minor: input.amount_minor,
            received_date: input.received_date,
          },
        });

        return entry;
      } catch (error) {
        if (error instanceof AnnualConferenceFinanceServiceError) throw error;

        throw new AnnualConferenceFinanceServiceError(
          'invalid',
          error instanceof Error ? error.message : 'Unable to record payment receipt.',
        );
      }
    },

    async cancelIncomeExpectation(
      year: number,
      entryId: string,
      input: AnnualConferenceFinanceIncomeCancellationInput,
    ) {
      const actorEmail = requireManager();
      const snapshot = await finance(year);
      const existing = requireManualEntry(snapshot, entryId);

      if (existing.kind !== 'income') {
        throw new AnnualConferenceFinanceServiceError(
          'invalid',
          'Only manual income expectations can be cancelled here.',
        );
      }

      try {
        const entry = await repository.cancelIncomeExpectation(snapshot.edition_id, entryId, input, actorEmail);

        if (!entry) {
          throw new AnnualConferenceFinanceServiceError('not_found', 'Finance income record was not found.');
        }

        await dependencies.audit({
          action: 'annual_conference.finance.income_cancel',
          targetType: 'annual_conference_finance_entry',
          targetId: entry.id,
          metadata: {
            edition_year: year,
            previous_amount_minor: existing.amount_minor,
          },
        });

        return entry;
      } catch (error) {
        if (error instanceof AnnualConferenceFinanceServiceError) throw error;

        throw new AnnualConferenceFinanceServiceError(
          'invalid',
          error instanceof Error ? error.message : 'Unable to cancel expected income.',
        );
      }
    },
  };
}
