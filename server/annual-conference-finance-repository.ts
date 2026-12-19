import type { Context } from 'hono';
import {
  amendMockAnnualConferenceIncomeExpectation,
  cancelMockAnnualConferenceIncomeExpectation,
  createMockAnnualConferenceFinanceBudget,
  createMockAnnualConferenceFinanceEntry,
  getMockAnnualConferenceFinance,
  recordMockAnnualConferenceIncomeReceipt,
  updateMockAnnualConferenceFinanceBudget,
  updateMockAnnualConferenceFinanceEntry,
} from '@/lib/mock-db/annual-conference-finance';
import {
  amendSupabaseAnnualConferenceIncomeExpectation,
  cancelSupabaseAnnualConferenceIncomeExpectation,
  createSupabaseAnnualConferenceFinanceBudget,
  createSupabaseAnnualConferenceFinanceEntry,
  getSupabaseAnnualConferenceFinance,
  recordSupabaseAnnualConferenceIncomeReceipt,
  updateSupabaseAnnualConferenceFinanceBudget,
  updateSupabaseAnnualConferenceFinanceEntry,
} from '@/lib/supabase/annual-conference-finance';
import type {
  AnnualConferenceFinanceBudgetLine,
  AnnualConferenceFinanceBudgetLineInput,
  AnnualConferenceFinanceEntry,
  AnnualConferenceFinanceEntryInput,
  AnnualConferenceFinanceIncomeCancellationInput,
  AnnualConferenceFinanceIncomeExpectationAmendmentInput,
  AnnualConferenceFinanceIncomeReceiptInput,
  AnnualConferenceFinanceSnapshot,
} from '@/lib/annual-conference-finance';
import { isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { getAnnualConferenceEditionByYear } from '@/server/annual-conference-request';

export interface AnnualConferenceFinanceRepository {
  getFinance(year: number): Promise<AnnualConferenceFinanceSnapshot | undefined>;
  createBudgetLine(
    editionId: string,
    year: number,
    input: AnnualConferenceFinanceBudgetLineInput,
    actorEmail: string,
  ): Promise<AnnualConferenceFinanceBudgetLine>;
  updateBudgetLine(
    editionId: string,
    budgetId: string,
    input: AnnualConferenceFinanceBudgetLineInput,
    actorEmail: string,
  ): Promise<AnnualConferenceFinanceBudgetLine | undefined>;
  createEntry(
    editionId: string,
    year: number,
    input: AnnualConferenceFinanceEntryInput,
    actorEmail: string,
  ): Promise<AnnualConferenceFinanceEntry>;
  updateEntry(
    editionId: string,
    entryId: string,
    input: AnnualConferenceFinanceEntryInput,
    actorEmail: string,
  ): Promise<AnnualConferenceFinanceEntry | undefined>;
  amendIncomeExpectation(
    editionId: string,
    entryId: string,
    input: AnnualConferenceFinanceIncomeExpectationAmendmentInput,
    actorEmail: string,
  ): Promise<AnnualConferenceFinanceEntry | undefined>;
  recordIncomeReceipt(
    editionId: string,
    entryId: string,
    input: AnnualConferenceFinanceIncomeReceiptInput,
    actorEmail: string,
  ): Promise<AnnualConferenceFinanceEntry | undefined>;
  cancelIncomeExpectation(
    editionId: string,
    entryId: string,
    input: AnnualConferenceFinanceIncomeCancellationInput,
    actorEmail: string,
  ): Promise<AnnualConferenceFinanceEntry | undefined>;
}

export function createAnnualConferenceFinanceRepository(c?: Context): AnnualConferenceFinanceRepository {
  return {
    async getFinance(year) {
      if (isSupabaseRuntimeEnabled(c)) {
        const snapshot = await getSupabaseAnnualConferenceFinance(year, c);

        if (snapshot !== null) return snapshot;
      }

      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return undefined;

      return getMockAnnualConferenceFinance(edition.id, year);
    },

    async createBudgetLine(editionId, year, input, actorEmail) {
      if (isSupabaseRuntimeEnabled(c)) {
        const budget = await createSupabaseAnnualConferenceFinanceBudget(editionId, input, actorEmail, c);

        if (budget) return budget;
      }

      return createMockAnnualConferenceFinanceBudget(editionId, year, input, actorEmail);
    },

    async updateBudgetLine(editionId, budgetId, input, actorEmail) {
      if (isSupabaseRuntimeEnabled(c)) {
        const budget = await updateSupabaseAnnualConferenceFinanceBudget(editionId, budgetId, input, actorEmail, c);

        if (budget !== null) return budget;
      }

      return updateMockAnnualConferenceFinanceBudget(editionId, budgetId, input, actorEmail);
    },

    async createEntry(editionId, year, input, actorEmail) {
      if (isSupabaseRuntimeEnabled(c)) {
        const entry = await createSupabaseAnnualConferenceFinanceEntry(editionId, input, actorEmail, c);

        if (entry) return entry;
      }

      return createMockAnnualConferenceFinanceEntry(editionId, year, input, actorEmail);
    },

    async updateEntry(editionId, entryId, input, actorEmail) {
      if (isSupabaseRuntimeEnabled(c)) {
        const entry = await updateSupabaseAnnualConferenceFinanceEntry(editionId, entryId, input, actorEmail, c);

        if (entry !== null) return entry;
      }

      return updateMockAnnualConferenceFinanceEntry(editionId, entryId, input, actorEmail);
    },

    async amendIncomeExpectation(editionId, entryId, input, actorEmail) {
      if (isSupabaseRuntimeEnabled(c)) {
        const entry = await amendSupabaseAnnualConferenceIncomeExpectation(entryId, input, actorEmail, c);

        if (entry) return entry;
      }

      return amendMockAnnualConferenceIncomeExpectation(editionId, entryId, input, actorEmail);
    },

    async recordIncomeReceipt(editionId, entryId, input, actorEmail) {
      if (isSupabaseRuntimeEnabled(c)) {
        const entry = await recordSupabaseAnnualConferenceIncomeReceipt(entryId, input, actorEmail, c);

        if (entry) return entry;
      }

      return recordMockAnnualConferenceIncomeReceipt(editionId, entryId, input, actorEmail);
    },

    async cancelIncomeExpectation(editionId, entryId, input, actorEmail) {
      if (isSupabaseRuntimeEnabled(c)) {
        const entry = await cancelSupabaseAnnualConferenceIncomeExpectation(entryId, input, actorEmail, c);

        if (entry) return entry;
      }

      return cancelMockAnnualConferenceIncomeExpectation(editionId, entryId, input, actorEmail);
    },
  };
}
