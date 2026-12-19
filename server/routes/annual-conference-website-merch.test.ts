import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { AppBindings } from '@/server/http/app-bindings';

const PNG_1X1 = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10,
  0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  0, 0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180,
  0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

const mocks = vi.hoisted(() => ({
  role: 'owner',
  editionExists: true,
  store: new Map<string, unknown[]>(),
  turnstileResponse: null as Response | null,
  paystackInitCalls: 0,
  paystackVerifyResult: {
    status: 'verified' as 'verified' | 'pending' | 'failed',
    providerEventId: 'charge:999111',
    amountMinor: 0,
    currency: 'GHS',
  },
  emailCalls: 0,
  emailShouldFail: false,
}));

vi.mock('@/lib/supabase/server', () => ({
  isSupabaseRuntimeEnabled: () => false,
  getSupabaseAdminClient: () => {
    throw new Error('Supabase disabled in unit test');
  },
}));

vi.mock('@/lib/mock-db', () => ({
  readData: async <T>(file: string): Promise<T[]> => structuredClone((mocks.store.get(file) ?? []) as T[]),
  updateData: async <T, R>(
    file: string,
    updater: (items: T[]) => { data: T[]; result: R },
  ): Promise<R> => {
    const current = structuredClone((mocks.store.get(file) ?? []) as T[]);
    const { data, result } = updater(current);

    mocks.store.set(file, structuredClone(data) as unknown[]);

    return result;
  },
}));

vi.mock('@/lib/supabase/admin-auth', () => ({
  requireAdmin: async (c: { json: (value: object, status: number) => Response }, roles: string[]) => {
    if (mocks.role === 'anonymous') return c.json({ error: 'Unauthenticated' }, 401);

    return roles.includes(mocks.role) ? null : c.json({ error: 'Forbidden' }, 403);
  },
  getAdminSession: async () => ({
    authenticated: mocks.role !== 'anonymous',
    email: 'owner@devcongress.org',
    role: mocks.role,
  }),
}));

vi.mock('@/server/annual-conference-request', () => ({
  getAnnualConferenceEditionByYear: async (year: number) => (
    mocks.editionExists && year === 2026
      ? { id: '2026-edition-uuid', year: 2026 }
      : null
  ),
}));

vi.mock('@/server/protected-mutation', () => ({
  recordProtectedMutationAudit: async () => {},
}));

vi.mock('@/server/http/public-intake-protection', () => ({
  enforcePublicRateLimit: async () => null,
  publicClientKey: () => '127.0.0.1',
  requirePublicTurnstile: async () => mocks.turnstileResponse,
  assessPublicSubmissionEmail: async () => ({ status: 'deliverable' }),
}));

vi.mock('@/lib/annual-conference-ticket-payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/annual-conference-ticket-payments')>();

  return {
    ...actual,
    createPaystackHostedCheckout: async (input: { paymentReference?: string; amountMinor: number }) => {
      mocks.paystackInitCalls += 1;
      mocks.paystackVerifyResult.amountMinor = input.amountMinor;

      return {
        authorizationUrl: `https://checkout.paystack.com/${input.paymentReference ?? 'mock'}`,
        paymentReference: input.paymentReference ?? 'mock',
      };
    },
    readPaystackTestTransaction: async (input: { paymentReference: string }) => ({
      status: mocks.paystackVerifyResult.status,
      providerEventId: mocks.paystackVerifyResult.providerEventId,
      paymentReference: input.paymentReference,
      amountMinor: mocks.paystackVerifyResult.amountMinor,
      currency: mocks.paystackVerifyResult.currency,
    }),
    inspectPaystackLiveTransaction: async (input: { paymentReference: string }) => {
      if (mocks.paystackVerifyResult.status !== 'verified') {
        return { status: mocks.paystackVerifyResult.status === 'failed' ? 'failed' as const : 'pending' as const };
      }

      return {
        status: 'success' as const,
        charge: {
          provider: 'paystack' as const,
          providerEventId: mocks.paystackVerifyResult.providerEventId,
          eventType: 'charge.success' as const,
          paymentReference: input.paymentReference,
          amountMinor: mocks.paystackVerifyResult.amountMinor,
          providerFeeMinor: 0,
          requestedAmountMinor: mocks.paystackVerifyResult.amountMinor,
          currency: mocks.paystackVerifyResult.currency,
          facts: { id: '999111' },
        },
      };
    },
  };
});

vi.mock('@/lib/email/resend', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/email/resend')>();

  return {
    ...actual,
    sendResendAttachedEmail: async () => {
      mocks.emailCalls += 1;
      if (mocks.emailShouldFail) throw new Error('Resend unavailable');

      return 'email_123';
    },
  };
});

import { registerAnnualConferenceWebsiteMerchRoutes } from './annual-conference-website-merch';
import { registerManagedConferenceCheckout } from './managed-conference-checkout';

function buildApp() {
  const app = new Hono<AppBindings>();

  registerAnnualConferenceWebsiteMerchRoutes(app);
  registerManagedConferenceCheckout(app);

  return app;
}

describe('annual conference website merch routes', () => {
  beforeEach(() => {
    mocks.role = 'owner';
    mocks.editionExists = true;
    mocks.store.clear();
    mocks.turnstileResponse = null;
    mocks.paystackInitCalls = 0;
    mocks.paystackVerifyResult = {
      status: 'verified',
      providerEventId: 'charge:999111',
      amountMinor: 0,
      currency: 'GHS',
    };
    mocks.emailCalls = 0;
    mocks.emailShouldFail = false;
    vi.stubEnv('PAYSTACK_TEST_SECRET_KEY', 'sk_test_1234567890abcdef');
    vi.stubEnv('PAYSTACK_SECRET_KEY', '');
    vi.stubEnv('RESEND_API_KEY', 're_test_1234567890');
    vi.stubEnv('PUBLIC_WEBSITE_ORIGIN', 'https://devcongress.org');
  });

  it('defaults public merch visibility to false with 3 ordered items, sizes, and checkoutReady=false', async () => {
    const app = buildApp();
    const res = await app.request('http://localhost/api/public/annual-conference/2026/merch');

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const body = await res.json() as {
      year: number;
      visible: boolean;
      updatedAt: string | null;
      paymentMode: string;
      processingFeeRateBasisPoints: number;
      checkoutReady: boolean;
      items: Array<{
        id: string;
        kind: string;
        imageUrl: string | null;
        priceMinor: number | null;
        availableForSale: boolean;
        availableSizes: string[];
      }>;
    };

    expect(body.year).toBe(2026);
    expect(body.visible).toBe(false);
    expect(body.updatedAt).toBeNull();
    expect(body.paymentMode).toBe('test');
    expect(body.processingFeeRateBasisPoints).toBe(195);
    expect(body.checkoutReady).toBe(false);
    expect(body.items.map((item) => item.id)).toEqual(['shirt-1', 'tote-bag', 'shirt-2']);
    expect(body.items.map((item) => item.kind)).toEqual(['shirt', 'tote', 'shirt']);
    expect(body.items.every((item) => item.imageUrl === null)).toBe(true);
    expect(body.items[0]!.availableSizes).toEqual(['S', 'M', 'L', 'XL', '2XL']);
    expect(body.items[1]!.availableSizes).toEqual([]);
  });

  it('enforces owner access for organizer endpoints including pricing, orders, fulfillment, and images', async () => {
    const app = buildApp();
    const fakeOrderId = '00000000-0000-4000-8000-000000000001';

    mocks.role = 'anonymous';
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch')).status).toBe(401);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch/items/shirt-1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMinor: 15000, availableForSale: true }),
    })).status).toBe(401);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch/orders')).status).toBe(401);
    expect((await app.request(`http://localhost/api/annual-conference/2026/website-merch/orders/${fakeOrderId}/fulfill`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fulfilled: true }),
    })).status).toBe(401);

    mocks.role = 'organizer';
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch')).status).toBe(403);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch/items/shirt-1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMinor: 15000, availableForSale: true }),
    })).status).toBe(403);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch/orders')).status).toBe(403);
    expect((await app.request(`http://localhost/api/annual-conference/2026/website-merch/orders/${fakeOrderId}/fulfill`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fulfilled: true }),
    })).status).toBe(403);
  });

  it('uploads, serves, and removes a merch item image cleanly', async () => {
    const app = buildApp();
    const form = new FormData();

    form.append('image', new File([PNG_1X1], 'tote.png', { type: 'image/png' }));

    const uploadRes = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'POST',
      body: form,
    });

    expect(uploadRes.status).toBe(200);
    const uploadBody = await uploadRes.json() as {
      item: { id: string; imageUrl: string | null; imageVersion: string | null };
    };

    expect(uploadBody.item.id).toBe('tote-bag');
    expect(uploadBody.item.imageVersion).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(uploadBody.item.imageUrl).toContain('/api/public/annual-conference/2026/merch/tote-bag/image?v=');

    const imageRes = await app.request(uploadBody.item.imageUrl!);

    expect(imageRes.status).toBe(200);
    expect(imageRes.headers.get('content-type')).toBe('image/png');
    expect((await imageRes.arrayBuffer()).byteLength).toBe(PNG_1X1.byteLength);

    const clearRes = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'DELETE',
    });

    expect(clearRes.status).toBe(200);
    const clearBody = await clearRes.json() as { item: { imageUrl: string | null } };

    expect(clearBody.item.imageUrl).toBeNull();
    expect((await app.request(uploadBody.item.imageUrl!)).status).toBe(404);
  });

  it('updates item pricing, computes server-side totals, enforces idempotency, verifies payment, and fulfills order', async () => {
    const app = buildApp();

    // Update shirt-1 and tote-bag pricing
    const shirtPatch = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/shirt-1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMinor: 15000, availableForSale: true }),
    });

    expect(shirtPatch.status).toBe(200);

    const totePatch = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMinor: 8000, availableForSale: true }),
    });

    expect(totePatch.status).toBe(200);

    // Public listing should now be checkoutReady=true
    const publicRes = await app.request('http://localhost/api/public/annual-conference/2026/merch');
    const publicBody = await publicRes.json() as { checkoutReady: boolean };

    expect(publicBody.checkoutReady).toBe(true);

    // Initialize checkout
    const requestKey = '11111111-1111-4111-8111-111111111111';
    const initPayload = {
      checkout_request_key: requestKey,
      expected_mode: 'test',
      turnstile_token: 'valid-token',
      turnstile_action: 'devcon26_merch_checkout',
      buyer_name: 'Ama Mensah',
      buyer_email: 'ama@example.com',
      buyer_phone: '+233241234567',
      items: [
        { item_id: 'shirt-1', size: 'L', quantity: 2 },
        { item_id: 'tote-bag', size: null, quantity: 1 },
      ],
    };

    const initRes = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://devcongress.org' },
      body: JSON.stringify(initPayload),
    });

    expect(initRes.status).toBe(200);
    const initBody = await initRes.json() as {
      reference: string;
      authorization_url: string;
      payment_mode: string;
      subtotal_minor: number;
      processing_fee_minor: number;
      total_minor: number;
      currency: string;
    };

    expect(initBody.reference).toMatch(/^devcon26-merch-test-[a-f0-9]{32}$/);
    expect(initBody.authorization_url).toContain('https://checkout.paystack.com/');
    expect(initBody.payment_mode).toBe('test');
    // 2 * 15000 + 1 * 8000 = 38000
    expect(initBody.subtotal_minor).toBe(38000);
    expect(initBody.processing_fee_minor).toBe(Math.ceil(38000 * 10_000 / (10_000 - 195)) - 38000);
    expect(initBody.total_minor).toBe(initBody.subtotal_minor + initBody.processing_fee_minor);
    expect(initBody.currency).toBe('GHS');
    expect(mocks.paystackInitCalls).toBe(1);

    // Idempotent retry returns the same reference and authorization_url without calling Paystack again
    const retryRes = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://devcongress.org' },
      body: JSON.stringify(initPayload),
    });

    expect(retryRes.status).toBe(200);
    const retryBody = await retryRes.json() as { reference: string; authorization_url: string };

    expect(retryBody.reference).toBe(initBody.reference);
    expect(retryBody.authorization_url).toBe(initBody.authorization_url);
    expect(mocks.paystackInitCalls).toBe(1);

    // Verify checkout marks order paid and sends confirmation email once
    const verifyRes = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: initBody.reference }),
    });

    expect(verifyRes.status).toBe(200);
    const receipt = await verifyRes.json() as {
      status: string;
      pickup_code: string;
      total_minor: number;
      email_sent: boolean;
      items: Array<{ item_id: string; size: string | null; quantity: number; line_total_minor: number }>;
    };

    expect(receipt.status).toBe('paid');
    expect(receipt.pickup_code).toMatch(/^DC26-M-[A-Z0-9]{6}$/);
    expect(receipt.total_minor).toBe(initBody.total_minor);
    expect(receipt.email_sent).toBe(true);
    expect(receipt.items).toHaveLength(2);
    expect(mocks.emailCalls).toBe(1);

    // Second verify returns cached paid receipt without re-sending email
    const verifyAgainRes = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: initBody.reference }),
    });

    expect(verifyAgainRes.status).toBe(200);
    expect(mocks.emailCalls).toBe(1);

    // Organizer lists orders and marks order picked up
    const ordersRes = await app.request('http://localhost/api/annual-conference/2026/website-merch/orders');

    expect(ordersRes.status).toBe(200);
    const ordersBody = await ordersRes.json() as {
      orders: Array<{ id: string; status: string; pickupCode: string; fulfilledAt: string | null }>;
    };

    expect(ordersBody.orders).toHaveLength(1);
    expect(ordersBody.orders[0]!.status).toBe('paid');
    expect(ordersBody.orders[0]!.fulfilledAt).toBeNull();

    const fulfillRes = await app.request(
      `http://localhost/api/annual-conference/2026/website-merch/orders/${ordersBody.orders[0]!.id}/fulfill`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fulfilled: true }),
      },
    );

    expect(fulfillRes.status).toBe(200);
    const fulfillBody = await fulfillRes.json() as { order: { fulfilledAt: string | null; fulfilledBy: string | null } };

    expect(fulfillBody.order.fulfilledAt).not.toBeNull();
    expect(fulfillBody.order.fulfilledBy).toBe('owner@devcongress.org');
  });

  it('rejects invalid item IDs, unavailable items, missing shirt size, and non-null tote size', async () => {
    const app = buildApp();

    await app.request('http://localhost/api/annual-conference/2026/website-merch/items/shirt-1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMinor: 15000, availableForSale: true }),
    });
    await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMinor: 8000, availableForSale: true }),
    });

    const base = {
      expected_mode: 'test',
      turnstile_token: 'valid-token',
      turnstile_action: 'devcon26_merch_checkout',
      buyer_name: 'Kofi Boateng',
      buyer_email: 'kofi@example.com',
      buyer_phone: '+233201234567',
    };

    // Shirt with null size
    const missingShirtSize = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...base,
        checkout_request_key: '22222222-2222-4222-8222-222222222221',
        items: [{ item_id: 'shirt-1', size: null, quantity: 1 }],
      }),
    });

    expect(missingShirtSize.status).toBe(400);

    // Tote with size
    const toteWithSize = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...base,
        checkout_request_key: '22222222-2222-4222-8222-222222222222',
        items: [{ item_id: 'tote-bag', size: 'M', quantity: 1 }],
      }),
    });

    expect(toteWithSize.status).toBe(400);

    // Unavailable item (shirt-2 has not been enabled)
    const unavailableItem = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...base,
        checkout_request_key: '22222222-2222-4222-8222-222222222223',
        items: [{ item_id: 'shirt-2', size: 'L', quantity: 1 }],
      }),
    });

    expect(unavailableItem.status).toBe(400);

    // Unknown item
    const unknownItem = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...base,
        checkout_request_key: '22222222-2222-4222-8222-222222222224',
        items: [{ item_id: 'hoodie-99', size: 'L', quantity: 1 }],
      }),
    });

    expect(unknownItem.status).toBe(400);
  });

  it('confirms merch orders via Paystack webhook routing and ignores email failures', async () => {
    const app = buildApp();

    mocks.emailShouldFail = true;

    await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceMinor: 10000, availableForSale: true }),
    });

    const initRes = await app.request('http://localhost/api/public/annual-conference/2026/merch/checkout/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        checkout_request_key: '33333333-3333-4333-8333-333333333333',
        expected_mode: 'test',
        turnstile_token: 'valid-token',
        turnstile_action: 'devcon26_merch_checkout',
        buyer_name: 'Esi Owusu',
        buyer_email: 'esi@example.com',
        buyer_phone: '+233551234567',
        items: [{ item_id: 'tote-bag', size: null, quantity: 1 }],
      }),
    });
    const initBody = await initRes.json() as { reference: string };
    const webhookPayload = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: initBody.reference,
        status: 'success',
      },
    });
    const signature = crypto
      .createHmac('sha512', 'sk_test_1234567890abcdef')
      .update(webhookPayload)
      .digest('hex');

    const webhookRes = await app.request('http://localhost/api/webhooks/paystack/devcon26-managed', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-paystack-signature': signature,
      },
      body: webhookPayload,
    });

    expect(webhookRes.status).toBe(200);
    expect(await webhookRes.json()).toEqual({ received: true });

    const ordersRes = await app.request('http://localhost/api/annual-conference/2026/website-merch/orders');
    const ordersBody = await ordersRes.json() as {
      orders: Array<{ reference: string; status: string; confirmationEmailSentAt: string | null }>;
    };

    expect(ordersBody.orders[0]!.reference).toBe(initBody.reference);
    expect(ordersBody.orders[0]!.status).toBe('paid');
    expect(ordersBody.orders[0]!.confirmationEmailSentAt).toBeNull();
  });

  it('rejects non-image uploads and malformed payloads', async () => {
    const app = buildApp();
    const form = new FormData();

    form.append('image', new File(['<svg></svg>'], 'bad.svg', { type: 'image/svg+xml' }));

    const badUpload = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'POST',
      body: form,
    });

    expect(badUpload.status).toBe(400);

    const badPayload = await app.request('http://localhost/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: 'yes' }),
    });

    expect(badPayload.status).toBe(400);
  });
});
