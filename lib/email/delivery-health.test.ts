import { describe, expect, it } from 'vitest';
import {
  configuredResendQuotaLimits,
  emailHealthLevel,
  parseResendQuotaUsage,
  sortRecentEmailDeliveries,
  toEmailDeliveryHealth,
} from './delivery-health';

describe('email delivery health', () => {
  it('defaults configured Resend quota limits to the free plan (100/day, 3,000/month)', () => {
    expect(configuredResendQuotaLimits()).toEqual({
      dailyLimit: 100,
      monthlyLimit: 3_000,
    });
  });

  it('applies current configured limits and recomputes health levels over stale stored limits', () => {
    const health = toEmailDeliveryHealth({
      provider: 'resend',
      daily_quota_used: 85,
      daily_quota_limit: 50_000,
      monthly_quota_used: 55,
      monthly_quota_limit: 50_000,
      daily_level: 'healthy',
      monthly_level: 'healthy',
      last_provider_response_at: '2026-12-11T12:00:00.000Z',
      created_at: '2026-08-08T00:00:00.000Z',
      updated_at: '2026-12-11T12:00:00.000Z',
    }, { dailyLimit: 100, monthlyLimit: 3_000 });

    expect(health).toMatchObject({
      daily_quota_limit: 100,
      monthly_quota_limit: 3_000,
      daily_level: 'high',
      monthly_level: 'healthy',
    });
  });
  it('parses the numeric usage component from Resend quota headers', () => {
    expect(parseResendQuotaUsage('83')).toBe(83);
    expect(parseResendQuotaUsage('83 / 100')).toBe(83);
    expect(parseResendQuotaUsage(null)).toBeNull();
    expect(parseResendQuotaUsage('unknown')).toBeNull();
  });

  it('uses calm, escalating quota states', () => {
    expect(emailHealthLevel(69, 100)).toBe('healthy');
    expect(emailHealthLevel(70, 100)).toBe('warning');
    expect(emailHealthLevel(85, 100)).toBe('high');
    expect(emailHealthLevel(100, 100)).toBe('exhausted');
  });

  it('keeps the delivery history ordered by its most recent provider activity', () => {
    const ordered = sortRecentEmailDeliveries([
      {
        id: 'older',
        source: 'registration',
        label: 'Registration confirmation',
        status: 'accepted',
        attempts: 1,
        occurred_at: '2026-08-08T09:00:00.000Z',
        last_error: null,
      },
      {
        id: 'newer',
        source: 'speaker_archive',
        label: 'Archive request',
        status: 'failed',
        attempts: 2,
        occurred_at: '2026-08-08T10:00:00.000Z',
        last_error: 'Provider unavailable',
      },
    ]);

    expect(ordered.map((delivery) => delivery.id)).toEqual(['newer', 'older']);
  });
});
