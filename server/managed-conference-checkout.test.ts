import crypto from 'node:crypto';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MANAGED_CHECKOUT_PATH as path, MANAGED_PAYMENT_WEBHOOK_PATH, managedPaymentReference } from '@/lib/managed-conference-checkout';
import { createDevcon26FlexibleCheckoutGrant, verifyDevcon26FlexibleCheckoutGrant } from '@/lib/devcon26-flexible-checkout-grant';
import { registerManagedConferenceCheckout } from './routes/managed-conference-checkout';
import { registerManagedConferencePaymentSettings } from './routes/managed-conference-payment-settings';
import type { AppBindings } from './http/app-bindings';

const mocks = vi.hoisted(() => ({
  env: {} as Record<string, string>,
  settings: vi.fn(), readiness: vi.fn(), rpc: vi.fn(), order: vi.fn(), confirm: vi.fn(),
  outcome: vi.fn(), testers: vi.fn(), initialize: vi.fn(), summary: vi.fn(), from: vi.fn(), card: vi.fn(),
  challenge: vi.fn(), limit: vi.fn(), assess: vi.fn(), dispatch: vi.fn(),
  admin: vi.fn(), session: vi.fn(), audit: vi.fn(),
  cachedUrl: null as string | null,
}));

vi.mock('@/server/managed-conference-checkout', () => ({
  managedPaymentEnvironment: () => mocks.env,
  managedCheckoutSettings: mocks.settings,
  managedCheckoutReadiness: mocks.readiness,
  managedCheckoutRpc: mocks.rpc,
  managedCheckoutOrder: mocks.order,
  confirmManagedCheckout: mocks.confirm,
}));
vi.mock('@/server/managed-checkout-outcome', () => ({ managedCheckoutOutcome: mocks.outcome }));
vi.mock('@/lib/annual-conference-ticket-payments', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/annual-conference-ticket-payments')>(),
  createPaystackHostedCheckout: mocks.initialize,
}));
vi.mock('@/lib/supabase/annual-conference-ticketing', () => ({ getSupabaseAnnualConferencePaidOrderSummary: mocks.summary }));
vi.mock('@/lib/supabase/annual-conference-social-cards', () => ({ getSupabaseAnnualConferenceSocialCardByOrderSeat: mocks.card }));
vi.mock('@/lib/supabase/server', () => ({ getSupabaseAdminClient: () => ({ from: mocks.from }) }));
vi.mock('@/server/annual-conference-registration-testing', () => ({ registrationTesting: mocks.testers }));
vi.mock('@/server/complete-test-immediate-emails', () => ({ dispatchManagedConferenceEmails: mocks.dispatch }));
vi.mock('@/server/http/public-intake-protection', () => ({
  enforcePublicRateLimit: mocks.limit,
  publicClientKey: () => 'fixture-ip',
  requirePublicTurnstile: mocks.challenge,
  assessPublicSubmissionEmail: mocks.assess,
}));
vi.mock('@/lib/supabase/admin-auth', () => ({ requireAdmin: mocks.admin, getAdminSession: mocks.session }));
vi.mock('@/server/annual-conference-request', () => ({ requireAnnualConferenceCapability: vi.fn(async () => null) }));
vi.mock('@/server/protected-mutation', () => ({ recordProtectedMutationAudit: mocks.audit }));

const origin = 'https://devcongress.org';
const orderId = '10000000-0000-4000-8000-000000000001';
const editionId = '20000000-0000-4000-8000-000000000001';
const authorizationUrl = 'https://checkout.paystack.com/fixture';
const catalogSettings = {
  edition_id: editionId, payment_mode: 'test' as 'test' | 'live', settings_version: 7,
  public_mode: 'paid', sales_status: 'open', flexible_checkout_state: 'internal', regular_price_minor: 15000, flexible_checkout_max_amount_minor: 10000000,
  processing_fee_rate_basis_points: 195,
};
const storedOrder = {
  id: orderId, edition_id: editionId, payment_mode: 'test' as 'test' | 'live',
  checkout_origin: origin, checkout_settings_version: 7, quoted_processing_fee_policy: 'buyer_pays_processing' as const,
};
const input = {
  checkout_request_key: '30000000-0000-4000-8000-000000000001',
  purchaser_name: 'Tester', purchaser_email: 'tester@example.test',
  expected_mode: 'test', settings_version: 7,
  cart: { quantity: 2, payment_provider: 'paystack', allocations: [{ kind: 'self' }, { kind: 'gift', recipient_email: 'gift@example.test' }] },
  turnstile_token: 'challenge-token', turnstile_action: 'devcon26_checkout',
};
const app = new Hono<AppBindings>();

registerManagedConferenceCheckout(app);
registerManagedConferencePaymentSettings(app);

const historicalWebhookPaths = ['/api/webhooks/paystack', '/api/webhooks/paystack/devcon26-complete-test', '/api/webhooks/paystack/devcon26-test'];

for (const historicalPath of historicalWebhookPaths) {
  app.post(historicalPath, (c) => c.json({ legacy: true }));
}

const request = (route: string, body?: unknown, method = body ? 'POST' : 'GET', requestOrigin = origin) => app.request(route, {
  method,
  headers: { Origin: requestOrigin, ...(body ? { 'Content-Type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const initialize = (body: unknown = input) => request(`${path}/initialize`, body);
const modePath = '/api/annual-conference/2026/registrations/payment-mode';
const modeInput = { payment_mode: 'live', settings_version: 7, tester_emails: ['tester@example.test', 'gift@example.test'], confirmed: true };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.cachedUrl = null;
  mocks.env = {
    NODE_ENV: 'production', PUBLIC_WEBSITE_ORIGIN: origin,
    PAYSTACK_TEST_SECRET_KEY: 'sk_test_fixture', PAYSTACK_SECRET_KEY: 'sk_live_fixture',
    TURNSTILE_SECRET_KEY: 'turnstile-fixture',
  };
  mocks.settings.mockResolvedValue({ ...catalogSettings });
  mocks.readiness.mockReturnValue({ ready: true, reasons: [] });
  mocks.testers.mockResolvedValue({ enabled: true, tester_emails: ['tester@example.test', 'gift@example.test'] });
  mocks.limit.mockResolvedValue(null);
  mocks.challenge.mockResolvedValue(null);
  mocks.assess.mockResolvedValue({ status: 'deliverable' });
  mocks.order.mockResolvedValue({ ...storedOrder });
  mocks.confirm.mockResolvedValue({ status: 'verified' });
  mocks.outcome.mockResolvedValue({ checkout_hold: { status: 'active', expires_at: '2026-12-01T00:00:00Z' }, payment_observation: null, refund_status: null });
  mocks.summary.mockResolvedValue({ status: 'paid', tier_key: 'regular_flexible', quantity: 2, ticket_amount_minor: 30000, amount_paid_minor: 30000, currency: 'GHS' });
  mocks.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }));
  mocks.card.mockResolvedValue(null);
  mocks.dispatch.mockResolvedValue(undefined);
  mocks.admin.mockResolvedValue(null);
  mocks.session.mockResolvedValue({ authenticated: true, role: 'owner', email: 'owner@example.test' });
  mocks.audit.mockResolvedValue(undefined);
  mocks.rpc.mockImplementation(async (_context, name: string, args: Record<string, unknown>) => {
    if (name === 'create_managed_conference_checkout_hold') return { id: orderId, payment_mode: args.p_expected_mode, amount_minor: 30000, quoted_processing_fee_minor: 597, quoted_gross_amount_minor: 30597, currency: 'GHS' };
    if (name === 'claim_managed_conference_checkout_initialization') return { authorization_url: mocks.cachedUrl, initialization_claim: args.p_claim_token };
    if (name === 'finalize_managed_conference_checkout_initialization') return { authorization_url: args.p_authorization_url, initialization_claim: args.p_claim_token };
    if (name === 'configure_managed_conference_payment_mode') return { ...catalogSettings, payment_mode: args.p_mode, settings_version: 8 };

    throw new Error(`Unexpected RPC: ${name}`);
  });
  mocks.initialize.mockImplementation(async (value: { paymentReference: string }) => ({ authorizationUrl, paymentReference: value.paymentReference }));
});

describe('EMS-managed public checkout', () => {
  const couponInput = {
    checkout_request_key: input.checkout_request_key, purchaser_name: 'Tester', purchaser_email: 'tester@example.test',
    expected_mode: 'live', settings_version: 7, coupon_code: 'abc123',
    attendees: [{ name: 'First', email: 'first@example.test' }, { name: 'Second', email: 'second@example.test' }],
    turnstile_token: 'challenge-token', turnstile_action: 'devcon26_checkout',
  };
  const couponQuote = { quantity: 2, discount_percent: 50, base_amount_minor: 30000, discount_amount_minor: 15000,
    ticket_amount_minor: 15000, processing_fee_minor: 299, amount_minor: 15299, currency: 'GHS' };

  it('advertises coupon support only for live checkout on upgraded databases', async () => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live' });
    expect(await (await request(path)).json()).toMatchObject({ accepts_coupon: false });
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live', accepts_coupon: true });
    expect(await (await request(path)).json()).toMatchObject({ accepts_coupon: true });
    mocks.settings.mockResolvedValue({ ...catalogSettings, accepts_coupon: true });
    expect(await (await request(path)).json()).toMatchObject({ accepts_coupon: false });
  });

  it('quotes only a validated live coupon snapshot without exposing internal fields', async () => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live', accepts_coupon: true });
    mocks.rpc.mockResolvedValue({ ...couponQuote, private_field: 'hidden' });
    const response = await request(`${path}/coupon/quote`, { coupon_code: ' abc123 ', expected_mode: 'live', settings_version: 7 });

    expect(await response.json()).toEqual(couponQuote);
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'get_conference_referral_coupon_quote', {
      p_edition_id: editionId, p_code: 'ABC123', p_settings_version: 7,
    });
    mocks.rpc.mockResolvedValue({ ...couponQuote, amount_minor: 1 });
    expect((await request(`${path}/coupon/quote`, { coupon_code: 'abc123', expected_mode: 'live', settings_version: 7 })).status).toBe(503);
    expect((await request(`${path}/coupon/quote`, { coupon_code: 'abc123', expected_mode: 'test', settings_version: 7 })).status).toBe(400);
  });

  it.each([false, true])('validates and initializes coupon checkout (free: %s)', async (free) => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live', accepts_coupon: true });
    const original = mocks.rpc.getMockImplementation()!;
    const net = free ? 0 : 15000;
    const gross = free ? 0 : 15299;

    mocks.rpc.mockImplementation(async (...args) => {
      if (args[1] === 'create_conference_referral_checkout') return {
        state: free ? 'issued_free' : 'pending', quantity: 2, discount_percent: free ? 100 : 50,
        base_amount_minor: 30000, discount_amount_minor: free ? 30000 : 15000, net_amount_minor: net,
        processing_fee_minor: gross - net, gross_amount_minor: gross, currency: 'GHS',
        ...(!free ? { order: { id: orderId, payment_mode: 'live', amount_minor: net, quoted_processing_fee_minor: gross - net, quoted_gross_amount_minor: gross, currency: 'GHS' } } : {}),
      };

      return original(...args);
    });
    const response = await initialize(couponInput);

    expect(response.status).toBe(200);
    expect(mocks.assess).toHaveBeenCalledWith(expect.anything(), 'first@example.test');
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'create_conference_referral_checkout', expect.objectContaining({ p_attendees: couponInput.attendees }));
    if (free) {
      expect(await response.json()).toEqual({ outcome: 'issued', mode: 'live', quantity: 2, currency: 'GHS', ticket_amount_minor: 0, processing_fee_minor: 0, amount_minor: 0 });
      expect(mocks.initialize).not.toHaveBeenCalled();
      expect(mocks.dispatch).toHaveBeenCalledOnce();
    } else {
      expect(await response.json()).toMatchObject({ quantity: 2, ticket_amount_minor: net, amount_minor: gross });
      expect(mocks.initialize).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: gross }));
    }
  });

  it('rejects a tampered stored coupon amount before contacting Paystack', async () => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live', accepts_coupon: true });
    mocks.rpc.mockResolvedValue({ state: 'pending', quantity: 2, discount_percent: 50, base_amount_minor: 30000,
      discount_amount_minor: 1, net_amount_minor: 29999, processing_fee_minor: 597, gross_amount_minor: 30596, currency: 'GHS' });
    expect((await initialize(couponInput)).status).toBe(503);
    expect(mocks.initialize).not.toHaveBeenCalled();
  });

  it('uses the server-selected catalog mode and never publishes approved addresses', async () => {
    const response = await request(path);
    const catalog = await response.json();

    expect(catalog).toMatchObject({ mode: 'test', settings_version: 7, currency: 'GHS', flexible_checkout: { mode: 'test', unit_amount_minor: 15000, fee_rate_basis_points: 195, fee_policy: 'buyer_pays_processing', fee_rounding: 'ceil_minor' } });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    expect(JSON.stringify(catalog)).not.toMatch(/tester_emails|tester@example|gift@example|sk_test|sk_live/);
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live' });
    expect(await (await request(path)).json()).toMatchObject({ mode: 'live', flexible_checkout: { mode: 'live' } });
  });

  it.each(['test', 'live'] as const)('keeps a foundation-only %s checkout unavailable before taking purchaser details', async (mode) => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: mode, flexible_checkout_state: 'foundation' });

    expect(await (await request(path)).json()).toEqual({ mode: 'unavailable' });
    expect(mocks.initialize).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(['internal', 'public'])('allows an activated %s lifecycle in the managed catalog', async (state) => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, flexible_checkout_state: state });

    expect(await (await request(path)).json()).toMatchObject({ mode: 'test', flexible_checkout: { mode: 'test' } });
  });

  it('holds an allocated cart only after the shared challenge and recipient policy pass', async () => {
    const response = await initialize();
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result).toMatchObject({ mode: 'test', reference: managedPaymentReference(orderId, 'test'), ticket_amount_minor: 30000, processing_fee_minor: 597, amount_minor: 30597, authorization_url: authorizationUrl });
    expect(mocks.challenge).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      token: 'challenge-token', expectedAction: 'devcon26_checkout', expectedHostname: 'devcongress.org',
    }));
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'create_managed_conference_checkout_hold', expect.objectContaining({
      p_expected_mode: 'test', p_settings_version: 7, p_origin: origin,
      p_allocations: [{ seat_index: 1, kind: 'self', recipient_name: 'Tester', recipient_email: 'tester@example.test' }, { seat_index: 2, kind: 'gift', recipient_email: 'gift@example.test' }],
    }));
    expect(mocks.initialize).toHaveBeenCalledWith(expect.objectContaining({ secretKey: 'sk_test_fixture', amountMinor: 30597, callbackUrl: `${origin}/devcon26/payment-confirmation/` }));
    expect(verifyDevcon26FlexibleCheckoutGrant({ grant: result.checkout_grant, verifier: result.checkout_verifier, origin, secretKey: 'sk_test_fixture' })?.order_id).toBe(orderId);
  });

  it('selects the live key only when Live was selected by EMS', async () => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live' });
    const response = await initialize({ ...input, expected_mode: 'live' });

    expect(response.status).toBe(200);
    expect(mocks.initialize).toHaveBeenCalledWith(expect.objectContaining({ secretKey: 'sk_live_fixture', paymentReference: managedPaymentReference(orderId, 'live') }));
  });

  it.each([{ expected_mode: 'live' }, { settings_version: 6 }])('rejects a stale browser catalog before creating a provider checkout: %j', async (changes) => {
    const response = await initialize({ ...input, ...changes });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'checkout_settings_changed' });
    expect(mocks.initialize).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('returns a durable authorization URL without calling Paystack again', async () => {
    mocks.cachedUrl = authorizationUrl;
    const response = await initialize();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ authorization_url: authorizationUrl });
    expect(mocks.initialize).not.toHaveBeenCalled();
  });

  it.each(['checkout_initialization_in_progress', 'checkout_initialization_uncertain'])('keeps %s initialization closed without another provider call', async (error) => {
    mocks.rpc.mockImplementation(async (_context, name: string) => {
      if (name === 'create_managed_conference_checkout_hold') return { id: orderId, payment_mode: 'test', amount_minor: 30000, quoted_processing_fee_minor: 597, quoted_gross_amount_minor: 30597, currency: 'GHS' };

      throw new Error(error);
    });
    const response = await initialize();

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: error });
    expect(mocks.initialize).not.toHaveBeenCalled();
  });

  it('rejects unapproved testing buyers and gifts, including an empty approved list', async () => {
    for (const emails of [[], ['tester@example.test'], ['gift@example.test']]) {
      mocks.testers.mockResolvedValue({ enabled: true, tester_emails: emails });
      expect((await initialize()).status).toBe(409);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.initialize).not.toHaveBeenCalled();
  });

  it('applies distributed rate and challenge failures before reserving or charging', async () => {
    mocks.limit.mockResolvedValue(new Response(JSON.stringify({ error: 'Slow down.' }), { status: 429 }));
    expect((await initialize()).status).toBe(429);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.limit.mockResolvedValue(null);
    mocks.challenge.mockResolvedValue(new Response(JSON.stringify({ error: 'Challenge failed.' }), { status: 400 }));
    expect((await initialize()).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.initialize).not.toHaveBeenCalled();
  });

  it('rejects an unapproved origin before reserving or contacting the provider', async () => {
    const response = await request(`${path}/initialize`, input, 'POST', 'https://unapproved.example.test');

    expect(response.status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.initialize).not.toHaveBeenCalled();
  });

  it('rejects a settings change committed after the initial catalog read', async () => {
    mocks.rpc.mockRejectedValue(new Error('checkout_settings_changed'));
    const response = await initialize();

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'checkout_settings_changed' });
    expect(mocks.initialize).not.toHaveBeenCalled();
  });

  it('uses recipient and shared daily budgets for approved testing checkout', async () => {
    expect((await initialize()).status).toBe(200);
    const policies = mocks.limit.mock.calls.map((call) => call[1]);

    expect(policies).toContainEqual(expect.objectContaining({ clientKey: 'tester@example.test', windowSeconds: 86400 }));
    expect(policies).toContainEqual(expect.objectContaining({ clientKey: 'gift@example.test', windowSeconds: 86400 }));
    expect(policies).toContainEqual(expect.objectContaining({ clientKey: 'fixture-ip', maxAttempts: 100, windowSeconds: 86400 }));
    expect(policies).toContainEqual(expect.objectContaining({ clientKey: 'all', maxAttempts: 500, windowSeconds: 86400 }));
  });

  it('verifies an existing test order after new purchases switch to Live', async () => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live', settings_version: 8 });
    mocks.testers.mockResolvedValue({ enabled: false, tester_emails: ['tester@example.test', 'gift@example.test'] });
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'test');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_test_fixture' });
    const response = await request(`${path}/verify`, { reference, checkout_grant: grant, checkout_verifier: verifier });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ mode: 'test', status: 'verified', quantity: 2 });
    expect(mocks.confirm).toHaveBeenCalledWith(expect.anything(), storedOrder, reference);
    expect(mocks.settings).not.toHaveBeenCalled();
  });

  it('does not create a buyer badge grant when named referral seats have no self allocation', async () => {
    mocks.order.mockResolvedValue({ ...storedOrder, payment_mode: 'live' });
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'live');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_live_fixture' });
    const response = await request(`${path}/verify`, { reference, checkout_grant: grant, checkout_verifier: verifier });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ status: 'verified', card_quantity: 0 });
    expect(body.buyer_grant).toBeUndefined();
    expect(mocks.card).not.toHaveBeenCalled();
  });

  it('rejects an invalid grant without confirming a transaction', async () => {
    const response = await request(`${path}/verify`, {
      reference: managedPaymentReference(orderId, 'test'), checkout_grant: 'forged-long-grant-value', checkout_verifier: 'a'.repeat(43),
    });

    expect(response.status).toBe(404);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.outcome).not.toHaveBeenCalled();
  });

  it.each([
    ['pending', 'pending'],
    ['failed', 'failed'],
    ['expired', 'failed'],
  ])('keeps legacy %s verification mapped to %s', async (result, expected) => {
    mocks.confirm.mockResolvedValue({ status: result });
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'test');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_test_fixture' });
    const response = await request(`${path}/verify`, { reference, checkout_grant: grant, checkout_verifier: verifier });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: expected, mode: 'test' });
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('returns separate buyer-safe hold and provider observation without changing the legacy status', async () => {
    const outcome = { checkout_hold: { status: 'expired', expires_at: '2026-11-01T00:00:00Z' }, payment_observation: { status: 'abandoned', reason: 'customer_cancelled', checked_at: '2026-11-01T00:00:00Z', check_failed: false }, refund_status: null };

    mocks.outcome.mockResolvedValue(outcome);
    mocks.confirm.mockResolvedValue({ status: 'failed' });
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'test');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_test_fixture' });
    const response = await request(`${path}/verify`, { reference, checkout_grant: grant, checkout_verifier: verifier });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ mode: 'test', status: 'failed', ...outcome });
    expect(mocks.confirm).toHaveBeenCalledOnce();
  });

  it.each(['required', 'processing', 'refunded', 'failed', 'needs_attention'])('preserves durable full-order refund status %s without provider verification', async (refundStatus) => {
    mocks.outcome.mockResolvedValue({ checkout_hold: { status: 'expired', expires_at: null }, payment_observation: null, refund_status: refundStatus });
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'test');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_test_fixture' });
    const response = await request(`${path}/verify`, { reference, checkout_grant: grant, checkout_verifier: verifier });

    expect(await response.json()).toMatchObject({ status: 'refund_required', refund_status: refundStatus });
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('returns durable paid status despite stale provider failure', async () => {
    mocks.outcome.mockResolvedValue({ checkout_hold: { status: 'paid', expires_at: null }, payment_observation: { status: 'failed', reason: 'declined', checked_at: '2026-11-01T00:00:00Z', check_failed: true }, refund_status: null });
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'test');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_test_fixture' });
    const response = await request(`${path}/verify`, { reference, checkout_grant: grant, checkout_verifier: verifier });

    expect(await response.json()).toMatchObject({ status: 'verified' });
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('prefers a concurrent full-order refund to a pending provider result', async () => {
    const pending = { checkout_hold: { status: 'active', expires_at: '2026-12-01T00:00:00Z' }, payment_observation: null, refund_status: null };
    const refund = { ...pending, checkout_hold: { status: 'expired', expires_at: null }, refund_status: 'required' };

    mocks.outcome.mockResolvedValueOnce(pending).mockResolvedValue(refund);
    mocks.confirm.mockResolvedValue({ status: 'pending' });
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'test');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_test_fixture' });
    const response = await request(`${path}/verify`, { reference, checkout_grant: grant, checkout_verifier: verifier });

    expect(await response.json()).toMatchObject({ status: 'refund_required', refund_status: 'required' });
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('rechecks durable state after provider failure and leaves unresolved errors as 503', async () => {
    const pending = { checkout_hold: { status: 'active', expires_at: '2026-12-01T00:00:00Z' }, payment_observation: null, refund_status: null };
    const paid = { ...pending, checkout_hold: { status: 'paid', expires_at: null } };

    mocks.outcome.mockResolvedValueOnce(pending).mockResolvedValue(paid);
    mocks.confirm.mockRejectedValue(new Error('Provider unavailable'));
    const verifier = 'a'.repeat(43);
    const reference = managedPaymentReference(orderId, 'test');
    const grant = createDevcon26FlexibleCheckoutGrant({ orderId, verifier, origin, secretKey: 'sk_test_fixture' });
    const body = { reference, checkout_grant: grant, checkout_verifier: verifier };

    expect(await (await request(`${path}/verify`, body)).json()).toMatchObject({ status: 'verified' });
    mocks.outcome.mockResolvedValue(pending);
    const unresolved = await request(`${path}/verify`, body);

    expect(unresolved.status).toBe(503);
    expect(await unresolved.json()).toMatchObject(pending);
  });
});

function webhook(mode: 'test' | 'live', signingKey: string, route = MANAGED_PAYMENT_WEBHOOK_PATH) {
  const body = JSON.stringify({ event: 'charge.success', data: {
    id: 123, reference: managedPaymentReference(orderId, mode), amount: 30000, currency: 'GHS', status: 'success', domain: mode,
  } });

  return app.request(route, {
    method: 'POST', body, headers: { 'x-paystack-signature': crypto.createHmac('sha512', signingKey).update(body).digest('hex') },
  });
}

describe('managed Paystack webhook mode binding', () => {
  it('accepts an old test callback with its original key independently of current mode', async () => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live' });
    expect((await webhook('test', 'sk_test_fixture')).status).toBe(200);
    expect(mocks.confirm).toHaveBeenCalledWith(expect.anything(), storedOrder, managedPaymentReference(orderId, 'test'));
    expect(mocks.settings).not.toHaveBeenCalled();
  });

  it.each(['pending', 'failed'])('retries an unconfirmed %s result without dispatching', async (status) => {
    mocks.confirm.mockResolvedValue({ status });

    expect((await webhook('test', 'sk_test_fixture')).status).toBe(503);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it.each(['refund_required', 'expired'])('acknowledges a durable %s result without dispatching', async (status) => {
    mocks.confirm.mockResolvedValue({ status });

    expect((await webhook('test', 'sk_test_fixture')).status).toBe(200);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('acknowledges a signed unrelated event without confirmation', async () => {
    const body = JSON.stringify({ event: 'transfer.success', data: { reference: 'other' } });
    const signature = crypto.createHmac('sha512', 'sk_test_fixture').update(body).digest('hex');
    const response = await app.request(MANAGED_PAYMENT_WEBHOOK_PATH, { method: 'POST', body, headers: { 'x-paystack-signature': signature } });

    expect(response.status).toBe(200);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('retries a missing managed order', async () => {
    mocks.order.mockResolvedValue(null);

    expect((await webhook('test', 'sk_test_fixture')).status).toBe(503);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('retries provider or database errors without dispatching', async () => {
    mocks.confirm.mockRejectedValue(new Error('unavailable'));

    expect((await webhook('test', 'sk_test_fixture')).status).toBe(503);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('does not let the test key confirm a live order', async () => {
    mocks.order.mockResolvedValue({ ...storedOrder, payment_mode: 'live', checkout_origin: null });
    const response = await webhook('live', 'sk_test_fixture');

    expect(response.status).toBe(401);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it.each([MANAGED_PAYMENT_WEBHOOK_PATH, ...historicalWebhookPaths])('routes minimal signed managed charge envelopes through %s', async (route) => {
    const reference = managedPaymentReference(orderId, 'test');
    const body = JSON.stringify({ event: 'charge.success', data: { reference, metadata: null } });
    const signature = crypto.createHmac('sha512', 'sk_test_fixture').update(body).digest('hex');
    const response = await app.request(route, { method: 'POST', body, headers: { 'x-paystack-signature': signature } });

    expect(response.status).toBe(200);
    expect(mocks.confirm).toHaveBeenCalledWith(expect.anything(), storedOrder, reference);
  });

  it('rejects a forged signature before order reconciliation', async () => {
    expect((await webhook('test', 'unrelated-secret')).status).toBe(401);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it('does not let the live key confirm a test order', async () => {
    const response = await webhook('test', 'sk_live_fixture');

    expect(response.status).toBe(401);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it.each(historicalWebhookPaths)('reconciles managed payments through the existing Paystack URL %s', async (route) => {
    expect((await webhook('test', 'sk_test_fixture', route)).status).toBe(200);
    expect(mocks.confirm).toHaveBeenCalledWith(expect.anything(), storedOrder, managedPaymentReference(orderId, 'test'));
  });

  it.each(historicalWebhookPaths)('leaves historical nonmanaged events with their existing handler at %s', async (route) => {
    const body = JSON.stringify({ event: 'charge.success', data: {
      id: 123, reference: `devcon26-test-${orderId.replaceAll('-', '')}`, amount: 30000, currency: 'GHS', status: 'success', domain: 'test',
    } });
    const response = await app.request(route, { method: 'POST', body });

    expect(await response.json()).toEqual({ legacy: true });
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});

describe('Owner payment settings', () => {
  it('returns tester addresses only through the Owner-protected settings endpoint', async () => {
    const response = await request(modePath);

    expect(response.status).toBe(200);
    expect(mocks.admin).toHaveBeenCalledWith(expect.anything(), ['owner', 'organizer', 'volunteer', 'member']);
    expect(await response.json()).toMatchObject({ payment_mode: 'test', settings_version: 7, tester_emails: ['tester@example.test', 'gift@example.test'] });
  });

  it('requires Owner access before reading or saving payment settings', async () => {
    mocks.admin.mockResolvedValue(new Response(JSON.stringify({ error: 'Owner required.' }), { status: 403 }));
    expect((await request(modePath)).status).toBe(403);
    expect((await request(modePath, modeInput, 'PATCH')).status).toBe(403);
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('saves the environment and approved recipients atomically with expected version and confirmation', async () => {
    const response = await request(modePath, modeInput, 'PATCH');

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'configure_managed_conference_payment_mode', {
      p_edition_id: editionId, p_mode: 'live', p_settings_version: 7,
      p_actor: 'owner@example.test', p_tester_emails: modeInput.tester_emails.slice().sort(),
    });
    expect(mocks.audit).toHaveBeenCalled();
  });

  it('rejects an unconfirmed change and stale database revision without saving', async () => {
    expect((await request(modePath, { ...modeInput, confirmed: false }, 'PATCH')).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockRejectedValue(new Error('checkout_settings_changed'));
    expect((await request(modePath, modeInput, 'PATCH')).status).toBe(409);
  });

  it('normalizes approved addresses atomically and rejects wildcard entries', async () => {
    const response = await request(modePath, { ...modeInput, tester_emails: [' TESTER@EXAMPLE.TEST ', 'tester@example.test'] }, 'PATCH');

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'configure_managed_conference_payment_mode', expect.objectContaining({ p_tester_emails: ['tester@example.test'] }));
    mocks.rpc.mockClear();
    expect((await request(modePath, { ...modeInput, tester_emails: ['*@example.test'] }, 'PATCH')).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('allows an empty Testing list to be saved while purchases remain separately restricted', async () => {
    const response = await request(modePath, { ...modeInput, payment_mode: 'test', tester_emails: [] }, 'PATCH');

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'configure_managed_conference_payment_mode', expect.objectContaining({ p_mode: 'test', p_tester_emails: [] }));
  });

  it('can stop Live checkout by selecting Testing even during credential and delivery outages', async () => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live' });
    mocks.readiness.mockReturnValue({ ready: false, reasons: ['Payment and delivery services are unavailable.'] });
    const response = await request(modePath, { ...modeInput, payment_mode: 'test' }, 'PATCH');

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'configure_managed_conference_payment_mode', expect.objectContaining({ p_mode: 'test' }));
    expect(mocks.readiness).not.toHaveBeenCalled();
  });

  it.each(['test', 'live'] as const)('can revoke approved recipients in existing %s mode during an outage', async (mode) => {
    mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: mode });
    mocks.readiness.mockReturnValue({ ready: false, reasons: ['Payment services are unavailable.'] });
    const response = await request(modePath, { ...modeInput, payment_mode: mode, tester_emails: [] }, 'PATCH');

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(), 'configure_managed_conference_payment_mode', expect.objectContaining({ p_mode: mode, p_tester_emails: [] }));
    expect(mocks.readiness).not.toHaveBeenCalled();
  });

  it('keeps Live disabled when its server credential or delivery readiness fails', async () => {
    mocks.readiness.mockImplementation((_context, mode) => ({ ready: mode === 'test', reasons: mode === 'test' ? [] : ['The Paystack live key is missing or invalid.'] }));
    const response = await request(modePath, modeInput, 'PATCH');

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'payment_mode_not_ready' });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

it('permits 200 distinct buyers on one IP while stopping repeated-buyer abuse', async () => {
  mocks.settings.mockResolvedValue({ ...catalogSettings, payment_mode: 'live' });
  const buckets = new Map<string, number>();

  mocks.limit.mockImplementation(async (c, limit) => {
    const key = limit.action + ':' + limit.clientKey;
    const count = (buckets.get(key) ?? 0) + 1;

    buckets.set(key, count);

    return count > limit.maxAttempts ? c.json({ error: 'Please wait', retry_after_seconds: 300 }, 429) : null;
  });
  for (let i = 0; i < 200; i += 1) {
    const response = await initialize({ ...input, expected_mode: 'live', purchaser_email: `buyer-${i}@example.test`,
      cart: { ...input.cart, allocations: [{ kind: 'self' }, { kind: 'gift', recipient_email: `gift-${i}@example.test` }] } });

    expect(response.status).toBe(200);
  }
  for (let i = 0; i < 11; i += 1) {
    const response = await initialize({ ...input, expected_mode: 'live' });

    expect(response.status).toBe(i < 10 ? 200 : 429);
  }
});

it('does not authorize a fresh payment when the existing order is not payable', async () => {
  const original = mocks.rpc.getMockImplementation()!;

  mocks.rpc.mockImplementation(async (...args) => {
    if (args[1] === 'claim_managed_conference_checkout_initialization') throw new Error('not_payable');

    return original(...args);
  });
  const response = await initialize();
  const body = await response.json();

  expect(response.status).toBe(409);
  expect(body.code).toBeUndefined();
  expect(body.error).toContain('Check your ticket email');
  expect(mocks.initialize).not.toHaveBeenCalled();
});
