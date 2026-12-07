import { describe, expect, it } from 'vitest';
import { selectOrganizerJourneys } from './select-organizer-journeys.mjs';

describe('selectOrganizerJourneys', () => {
  it('selects targeted journeys for isolated ticketing changes', () => {
    expect(selectOrganizerJourneys([
      'src/components/AnnualConferenceReferralCoupons.vue',
      'docs/changelog.md',
    ])).toEqual({
      run: true,
      filter: 'annual-ticketing-sections,annual-paid-payment-mode',
    });
  });

  it('skips browser journeys when only docs, tests, or server files change', () => {
    expect(selectOrganizerJourneys([
      'docs/changelog.md',
      'supabase/migrations/20261207120000_referral_coupon_batch_controls.sql',
      'server/routes/conference-referral-batches.ts',
      'src/admin-annual-conference-referral-ui.test.ts',
    ])).toEqual({
      run: false,
      filter: '',
    });
  });

  it('falls back to all journeys when shared UI or unmapped files change', () => {
    expect(selectOrganizerJourneys([
      'src/components/AnnualConferenceReferralCoupons.vue',
      'src/components/AppPagination.vue',
    ])).toEqual({
      run: true,
      filter: '',
    });
  });

  it('falls back to all journeys when the changed file list is empty', () => {
    expect(selectOrganizerJourneys([])).toEqual({
      run: true,
      filter: '',
    });
  });
});
