import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono, type Context } from 'hono';
import type { AppBindings } from '@/server/http/app-bindings';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  readResendEmailQuota: vi.fn(),
  sendResendEmailBatch: vi.fn(),
  getEmailDeliveryHealth: vi.fn(),
  getEmailOutboxSummary: vi.fn(),
  recordResendEmailHealth: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseAdminClient: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
vi.mock('@/lib/email/resend', () => ({
  readResendEmailQuota: mocks.readResendEmailQuota,
  sendResendEmailBatch: mocks.sendResendEmailBatch,
}));
vi.mock('@/lib/email/delivery-health', () => ({
  getEmailDeliveryHealth: mocks.getEmailDeliveryHealth,
  getEmailOutboxSummary: mocks.getEmailOutboxSummary,
  recordResendEmailHealth: mocks.recordResendEmailHealth,
}));

import { retryAnnualConferenceAttendeeUpdates } from './annual-conference-attendee-updates';
import { registerAnnualConferenceRegistrationRoutes } from './routes/annual-conference-registration';

const baseEnv: Record<string, string> = {
  RESEND_API_KEY: 're_test_key',
  RESEND_BROADCASTS_API_KEY: 're_broadcast_key',
  DEVCON26_ADMISSION_EMAIL_FROM: 'DevCongress <hello@updates.devcongress.org>',
  DEVCON26_ADMISSION_EMAIL_REPLY_TO: 'hello@updates.devcongress.org',
  DEVCON26_ADMISSION_EMAILS_ENABLED: 'true',
  RESEND_DAILY_EMAIL_QUOTA: '50000',
  RESEND_MONTHLY_EMAIL_QUOTA: '50000',
};

const makeContext = (overrides: Record<string, string | undefined> = {}) => ({
  env: { ...baseEnv, ...overrides },
}) as unknown as Context;

const futureIso = () => new Date(Date.now() + 600_000).toISOString();
const nowIso = () => new Date().toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readResendEmailQuota.mockResolvedValue(null);
  mocks.getEmailDeliveryHealth.mockResolvedValue(null);
  mocks.getEmailOutboxSummary.mockResolvedValue({ pending: 0, failed: 0 });
  mocks.recordResendEmailHealth.mockResolvedValue(undefined);
  mocks.sendResendEmailBatch.mockResolvedValue({
    ids: ['email-1'],
    quota: { dailyUsed: null, monthlyUsed: 12 },
  });

  const admissionQuery = {
    select: vi.fn(),
    in: vi.fn(),
    neq: vi.fn(),
  };

  admissionQuery.select.mockReturnValue(admissionQuery);
  admissionQuery.in.mockReturnValue(admissionQuery);
  admissionQuery.neq.mockResolvedValue({ count: 0, error: null });
  mocks.from.mockReturnValue(admissionQuery);

  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === 'claim_annual_conference_attendee_updates') {
      return {
        data: [{
          id: '10000000-0000-4000-8000-000000000001',
          recipient_name: 'Ada',
          recipient_email: 'ada@example.test',
          subject: 'Today is DevCon26!',
          body: 'See you there.',
          first_attempt_at: nowIso(),
          claimed_until: futureIso(),
          audience_scope: 'all_community',
        }],
        error: null,
      };
    }

    return { data: null, error: null };
  });
});

describe('retryAnnualConferenceAttendeeUpdates', () => {
  it('sends using DEVCON26_ADMISSION_EMAILS_ENABLED when Resend /usage is unavailable', async () => {
    const result = await retryAnnualConferenceAttendeeUpdates(makeContext());

    expect(result).toEqual({ configured: true, accepted: 1 });
    expect(mocks.sendResendEmailBatch).toHaveBeenCalledTimes(1);
    expect(mocks.recordResendEmailHealth).toHaveBeenCalledWith(expect.anything(), { dailyUsed: null, monthlyUsed: 12 });
  });

  it('skips sending when DEVCON26_ADMISSION_EMAILS_ENABLED is not true', async () => {
    const result = await retryAnnualConferenceAttendeeUpdates(makeContext({ DEVCON26_ADMISSION_EMAILS_ENABLED: 'false' }));

    expect(result).toEqual({ configured: false, accepted: 0 });
    expect(mocks.sendResendEmailBatch).not.toHaveBeenCalled();
  });

  it('uses recorded delivery health to protect transactional capacity when Resend /usage returns null', async () => {
    mocks.getEmailDeliveryHealth.mockResolvedValue({
      daily_quota_used: 49_990,
      monthly_quota_used: 49_990,
    });

    const result = await retryAnnualConferenceAttendeeUpdates(makeContext());

    expect(result).toEqual({ configured: true, accepted: 0, blocked: 'protect_transactional_email' });
    expect(mocks.sendResendEmailBatch).not.toHaveBeenCalled();
  });
});

describe('scheduled attendee updates route', () => {
  const app = new Hono<AppBindings>();

  registerAnnualConferenceRegistrationRoutes(app);

  const previewEnv = {
    ...baseEnv,
    SLACK_EVENTS_RETRY_SECRET: 'test-scheduled-secret-1234567890',
    DEVCON26_COMPLETE_TEST_ENABLED: 'true',
    DEVCON26_COMPLETE_TEST_ORIGIN: 'https://preview.account.workers.dev',
    PAYSTACK_TEST_SECRET_KEY: 'sk_test_fixture_key',
  };

  it('skips attendee updates on preview workers without canonical recovery ownership', async () => {
    const response = await app.request('/api/internal/annual-conference-attendee-updates/retry', {
      method: 'POST',
      headers: { 'x-scheduled-job-secret': previewEnv.SLACK_EVENTS_RETRY_SECRET },
    }, previewEnv as unknown as AppBindings['Bindings']);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ configured: false });
    expect(mocks.sendResendEmailBatch).not.toHaveBeenCalled();
  });

  it('runs attendee updates on the canonical production worker even when preview test checkout vars exist', async () => {
    const response = await app.request('/api/internal/annual-conference-attendee-updates/retry', {
      method: 'POST',
      headers: { 'x-scheduled-job-secret': previewEnv.SLACK_EVENTS_RETRY_SECRET },
    }, { ...previewEnv, MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED: 'true' } as unknown as AppBindings['Bindings']);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ configured: true, accepted: 1 });
    expect(mocks.sendResendEmailBatch).toHaveBeenCalledTimes(1);
  });
});
