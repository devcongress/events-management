import { describe, expect, it } from 'vitest';
import {
  buildDevCon26WorkbookSeedEntries,
  formatEntryNumber,
  formatFinanceMoney,
  hydrateAnnualConferenceFinanceEntries,
  normalizeExpensePaymentState,
  parseGhsInputToMinor,
  projectAnnualConferenceFinanceSummary,
  summarizeAnnualConferenceFinance,
  type AnnualConferenceFinanceLiveTickets,
} from './annual-conference-finance';

describe('annual conference finance domain', () => {
  it('matches DEVCON 26 Finance workbook totals when combined with live Paystack ticket revenue', () => {
    const entries = hydrateAnnualConferenceFinanceEntries(
      buildDevCon26WorkbookSeedEntries('edition-2026'),
      [],
    );
    const liveTickets: AnnualConferenceFinanceLiveTickets = {
      paid_orders_count: 120,
      paid_tickets_count: 128,
      ticket_proceeds_minor: 1_932_000, // GHS 19,320.00
      refunded_minor: 0,
      average_order_minor: 16_100,
      last_paid_at: '2026-12-18T14:30:00.000Z',
      daily_series: [],
      recent_orders: [],
    };

    const summary = summarizeAnnualConferenceFinance([], entries, liveTickets);

    expect(summary.active_manual_income_count).toBe(13);
    expect(summary.manual_income_received_minor).toBe(5_791_800); // GHS 57,918.00
    expect(summary.live_ticket_revenue_minor).toBe(1_932_000); // GHS 19,320.00
    expect(summary.total_income_received_minor).toBe(7_723_800); // GHS 77,238.00

    expect(summary.active_expense_count).toBe(15);
    expect(summary.total_budgeted_cost_minor).toBe(7_116_500); // GHS 71,165.00
    expect(summary.total_actual_paid_minor).toBe(5_059_940); // GHS 50,599.40
    expect(summary.total_unpaid_expense_minor).toBe(2_056_560); // GHS 20,565.60
    expect(summary.expense_paid_percent).toBe(71);

    expect(summary.net_balance_minor).toBe(607_300); // GHS 6,073.00
    expect(summary.cash_on_hand_minor).toBe(2_663_860); // GHS 26,638.60

    const withoutPaystack = projectAnnualConferenceFinanceSummary(summary, false);

    expect(withoutPaystack.live_ticket_revenue_minor).toBe(1_932_000);
    expect(withoutPaystack.total_income_received_minor).toBe(5_791_800); // GHS 57,918.00
    expect(withoutPaystack.net_balance_minor).toBe(-1_324_700); // -GHS 13,247.00
    expect(withoutPaystack.cash_on_hand_minor).toBe(731_860); // GHS 7,318.60

    const withPaystack = projectAnnualConferenceFinanceSummary(summary, true);

    expect(withPaystack.total_income_received_minor).toBe(7_723_800);
    expect(withPaystack.net_balance_minor).toBe(607_300);
    expect(withPaystack.cash_on_hand_minor).toBe(2_663_860);
  });

  it('normalizes partial, paid, unpaid, and cancelled expense payment states cleanly', () => {
    expect(normalizeExpensePaymentState({
      amount_minor: 1_000_000,
      paid_amount_minor: 700_000,
      status: 'committed',
    })).toEqual({ paid_amount_minor: 700_000, status: 'partially_paid' });

    expect(normalizeExpensePaymentState({
      amount_minor: 1_000_000,
      paid_amount_minor: 1_000_000,
      status: 'partially_paid',
    })).toEqual({ paid_amount_minor: 1_000_000, status: 'paid' });

    expect(normalizeExpensePaymentState({
      amount_minor: 1_000_000,
      paid_amount_minor: 0,
      status: 'committed',
    })).toEqual({ paid_amount_minor: 0, status: 'committed' });

    expect(normalizeExpensePaymentState({
      amount_minor: 1_000_000,
      paid_amount_minor: 500_000,
      status: 'cancelled',
    })).toEqual({ paid_amount_minor: 0, status: 'cancelled' });
  });

  it('formats money, entry numbers, and parses GHS inputs safely', () => {
    expect(formatEntryNumber(1)).toBe('#01');
    expect(formatEntryNumber(15)).toBe('#15');
    expect(formatFinanceMoney(5_059_940)).toBe('GHS 50,599.40');
    expect(formatFinanceMoney(-25_000, { signed: true })).toBe('-GHS 250.00');
    expect(formatFinanceMoney(607_300, { signed: true })).toBe('+GHS 6,073.00');
    expect(parseGhsInputToMinor('7,029.40')).toBe(702_940);
    expect(parseGhsInputToMinor('GHS 150')).toBe(15_000);
    expect(parseGhsInputToMinor('-50')).toBeNull();
    expect(parseGhsInputToMinor('12.345')).toBeNull();
  });
});
