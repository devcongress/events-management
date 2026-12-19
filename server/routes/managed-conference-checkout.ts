import { PaystackInitializationError } from '@/lib/paystack-initialization-error';
import crypto from 'node:crypto';
import type { Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { MANAGED_CHECKOUT_PATH as path, MANAGED_PAYMENT_WEBHOOK_PATH, MANAGED_PROCESSING_FEE_POLICY, MANAGED_PROCESSING_FEE_ROUNDING, managedCheckoutInitializeSchema, managedCouponQuoteSchema, managedCheckoutMaximumQuantity, managedCheckoutOrigin, managedCheckoutProcessingFeeQuote, managedCheckoutVerifySchema, managedPaymentReference, managedPaymentSecret } from '@/lib/managed-conference-checkout';
import { createPaystackHostedCheckout, isPaystackCheckoutUrl, verifyPaystackWebhookSignature } from '@/lib/annual-conference-ticket-payments';
import { managedCheckoutOutcome } from '@/server/managed-checkout-outcome';
import { devcon26CartAllocationsForStorage, devcon26AvailablePaymentProviders, PAYSTACK_MAX_TRANSACTION_MINOR } from '@/lib/devcon26-ticket-cart';
import { createDevcon26FlexibleCheckoutGrant, verifyDevcon26FlexibleCheckoutGrant } from '@/lib/devcon26-flexible-checkout-grant';
import { createAnnualConferenceSocialCardBuyerGrant } from '@/lib/annual-conference-social-card-buyer-grant';
import { getSupabaseAnnualConferencePaidOrderSummary } from '@/lib/supabase/annual-conference-ticketing';
import { getSupabaseAnnualConferenceSocialCardByOrderSeat } from '@/lib/supabase/annual-conference-social-cards';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { managedCheckoutOrder, managedCheckoutReadiness, managedCheckoutRpc, managedCheckoutSettings, managedPaymentEnvironment, confirmManagedCheckout } from '@/server/managed-conference-checkout';
import { confirmMerchOrderPayment } from '@/server/annual-conference-merch-checkout';
import { MERCH_PAYMENT_REFERENCE_PATTERN } from '@/lib/annual-conference-website-merch';
import { registrationTesting } from '@/server/annual-conference-registration-testing';
import { dispatchManagedConferenceEmails } from '@/server/complete-test-immediate-emails';
import { dispatchTelegramPurchasesInBackground } from '@/server/telegram-purchase-notifications';
import { assessPublicSubmissionEmail, enforcePublicRateLimit, publicClientKey, requirePublicTurnstile } from '@/server/http/public-intake-protection';
import type { AppBindings } from '@/server/http/app-bindings';

const managedWebhookEnvelope = z.object({
  event: z.literal('charge.success'),
  data: z.object({ reference: z.string().regex(/^devcon26-managed-(test|live)-[a-f0-9]{32}$/) }),
});

const merchWebhookEnvelope = z.object({
  event: z.literal('charge.success'),
  data: z.object({ reference: z.string().regex(MERCH_PAYMENT_REFERENCE_PATTERN) }),
});

function managedWebhookReference(body: string): string | null {
  try {
    const event = managedWebhookEnvelope.safeParse(JSON.parse(body));

    return event.success ? event.data.data.reference : null;
  } catch {
    return null;
  }
}

function merchWebhookReference(body: string): string | null {
  try {
    const event = merchWebhookEnvelope.safeParse(JSON.parse(body));

    return event.success ? event.data.data.reference : null;
  } catch {
    return null;
  }
}

const holdSchema = z.object({
  id: z.string().uuid(), payment_mode: z.enum(['test', 'live']), amount_minor: z.number().int().nonnegative().safe(),
  quoted_processing_fee_minor: z.number().int().nonnegative().safe(), quoted_gross_amount_minor: z.number().int().nonnegative().safe(),
  currency: z.literal('GHS'), expires_at: z.string().optional(),
});
const couponQuoteResultSchema = z.object({
  discount_percent: z.number().int().min(1).max(100),
  quantity: z.number().int().min(1).max(100),
  base_amount_minor: z.number().int().positive().safe(),
  discount_amount_minor: z.number().int().nonnegative().safe(),
  ticket_amount_minor: z.number().int().nonnegative().safe(),
  processing_fee_minor: z.number().int().nonnegative().safe(),
  amount_minor: z.number().int().nonnegative().safe(),
  currency: z.literal('GHS'),
});
const initializationSchema = z.object({ authorization_url: z.string().nullable(), initialization_claim: z.string().uuid().nullable() });

export function managedCheckoutFailure(c: Context, error: unknown) {
  const message = error instanceof Error ? error.message : '';

  if (message.includes('checkout_settings_changed')) return c.json({ error: 'Checkout settings changed. Review the updated checkout before continuing.', code: 'checkout_settings_changed' }, 409);
  if (message.includes('initialization_in_progress')) return c.json({ error: 'Your checkout is being prepared. Please try again shortly.', code: 'checkout_initialization_in_progress' }, 409);
  if (message.includes('initialization_uncertain')) return c.json({ error: 'This checkout needs confirmation. Check your email or contact the organizer before starting another payment.', code: 'checkout_initialization_uncertain' }, 409);
  if (message.includes('capacity_exhausted')) return c.json({ error: 'There are not enough tickets left.' }, 409);
  if (message.includes('recipient_not_allowed') || message.includes('tester_not_allowed')) return c.json({ error: 'One or more addresses are not approved for testing.' }, 409);
  if (message.includes('not_payable')) return c.json({ error: 'This checkout cannot accept another payment. Check your ticket email or contact the organizer before starting again.' }, 409);
  if (message.includes('request_conflict')) return c.json({ error: 'This checkout has expired or was already used. Check your email before starting again.' }, 409);
  if (message.includes('coupon_')) return c.json({ error: 'This coupon is unavailable.' }, 409);

  return c.json({ error: 'Checkout is temporarily unavailable. No new payment was confirmed.' }, 503);
}

export function registerManagedConferenceCheckout(app: Hono<AppBindings>): void {
  for (const legacyPath of ['/api/public/annual-conference/2026/checkout/initialize', '/api/public/annual-conference/2026/checkout/flexible/initialize']) {
    app.post(legacyPath, (c) => c.json({ error: 'Refresh the website to use the current checkout.', code: 'checkout_moved' }, 410));
  }

  const publicCors = cors({
    origin: (origin, c) => managedCheckoutOrigin(managedPaymentEnvironment(c), origin) ?? undefined,
    allowMethods: ['GET', 'POST', 'OPTIONS'], allowHeaders: ['Content-Type'], maxAge: 600,
  });

  app.use(path, publicCors);
  app.use(`${path}/*`, publicCors);
  app.use(`${path}/*`, async (c, next) => {
    c.header('Cache-Control', 'no-store');

    if (!managedCheckoutOrigin(managedPaymentEnvironment(c), c.req.header('Origin'))) return c.json({ error: 'Checkout unavailable.' }, 403);
    if (c.req.method === 'POST' && c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return c.json({ error: 'Use a JSON checkout request.' }, 415);

    await next();
  });

  app.get(path, async (c) => {
    c.header('Cache-Control', 'no-store');

    if (!managedCheckoutOrigin(managedPaymentEnvironment(c), c.req.header('Origin'))) return c.json({ mode: 'unavailable' });

    try {
      const settings = await managedCheckoutSettings(c);

      if (!settings || settings.public_mode !== 'paid' || settings.sales_status !== 'open'
        || !['internal', 'public'].includes(settings.flexible_checkout_state)
        || settings.regular_price_minor !== 15000 || !managedCheckoutReadiness(c, settings.payment_mode).ready) return c.json({ mode: 'unavailable' });
      if (settings.payment_mode === 'test' && !(await registrationTesting(c, settings.edition_id)).tester_emails.length) return c.json({ mode: 'unavailable' });

      return c.json({
        mode: settings.payment_mode, settings_version: settings.settings_version,
        accepts_coupon: settings.payment_mode === 'live' && settings.accepts_coupon === true, currency: 'GHS', payment_providers: devcon26AvailablePaymentProviders(),
        flexible_checkout: {
          mode: settings.payment_mode, unit_amount_minor: 15000,
          fee_rate_basis_points: settings.processing_fee_rate_basis_points,
          fee_policy: MANAGED_PROCESSING_FEE_POLICY, fee_rounding: MANAGED_PROCESSING_FEE_ROUNDING,
          max_per_payment: managedCheckoutMaximumQuantity(15000, settings.processing_fee_rate_basis_points,
            Math.min(settings.flexible_checkout_max_amount_minor, PAYSTACK_MAX_TRANSACTION_MINOR)),
        },
        tiers: [{ tier_key: 'regular', quantity: 1, amount_minor: 15000, currency: 'GHS' }],
      });
    } catch {
      return c.json({ mode: 'unavailable' });
    }
  });

  app.post(`${path}/coupon/quote`, async (c) => {
    const input = managedCouponQuoteSchema.safeParse(await c.req.json().catch(() => null));

    if (!input.success) return c.json({ error: 'Review your coupon details.' }, 400);
    const limited = await enforcePublicRateLimit(c, { action: 'managed-coupon-quote', clientKey: publicClientKey(c), maxAttempts: 30, windowSeconds: 300 }, 'Please wait before checking another coupon.');

    if (limited) return limited;
    try {
      const settings = await managedCheckoutSettings(c);

      if (!settings || settings.payment_mode !== input.data.expected_mode || settings.settings_version !== input.data.settings_version) throw new Error('checkout_settings_changed');
      if (!settings.accepts_coupon || !managedCheckoutReadiness(c, 'live').ready) throw new Error('checkout_not_ready');
      const quote = couponQuoteResultSchema.parse(await managedCheckoutRpc(c, 'get_conference_referral_coupon_quote', {
        p_edition_id: settings.edition_id, p_code: input.data.coupon_code,
        p_settings_version: input.data.settings_version,
      }));
      const base = quote.quantity * settings.regular_price_minor;
      const fee = quote.ticket_amount_minor === 0 ? { processing_fee_minor: 0, amount_minor: 0 }
        : managedCheckoutProcessingFeeQuote(quote.ticket_amount_minor, settings.processing_fee_rate_basis_points);

      if (!Number.isSafeInteger(base) || quote.base_amount_minor !== base
        || quote.discount_amount_minor !== Math.floor(base * quote.discount_percent / 100)
        || quote.ticket_amount_minor !== base - quote.discount_amount_minor
        || quote.processing_fee_minor !== fee.processing_fee_minor
        || quote.amount_minor !== fee.amount_minor || quote.amount_minor > PAYSTACK_MAX_TRANSACTION_MINOR) throw new Error('checkout_amount_invalid');

      return c.json(quote);
    } catch (error) {
      return managedCheckoutFailure(c, error);
    }
  });

  app.post(`${path}/initialize`, async (c) => {
    const input = managedCheckoutInitializeSchema.safeParse(await c.req.json().catch(() => null));

    if (!input.success) return c.json({ error: 'Review your ticket details and human verification.' }, 400);
    const limited = await enforcePublicRateLimit(c, { action: 'managed-checkout-initialize', clientKey: publicClientKey(c), maxAttempts: 1200, windowSeconds: 300 }, 'Please wait before starting another checkout.');

    if (limited) return limited;

    try {
      const settings = await managedCheckoutSettings(c);
      const environment = managedPaymentEnvironment(c);
      const origin = managedCheckoutOrigin(environment, c.req.header('Origin'))!;

      if (!settings || settings.payment_mode !== input.data.expected_mode || settings.settings_version !== input.data.settings_version) throw new Error('checkout_settings_changed');
      if (!managedCheckoutReadiness(c, settings.payment_mode).ready) throw new Error('checkout_not_ready');
      const challenge = await requirePublicTurnstile(c, { token: input.data.turnstile_token, submittedAction: input.data.turnstile_action, expectedAction: 'devcon26_checkout', expectedHostname: new URL(origin).hostname });

      if (challenge) return challenge;
      const buyerLimit = await enforcePublicRateLimit(c, { action: 'managed-checkout-buyer', clientKey: input.data.purchaser_email, maxAttempts: 10, windowSeconds: 300 }, 'Please wait before starting another checkout.');

      if (buyerLimit) return buyerLimit;
      const couponInput = 'coupon_code' in input.data ? input.data : null;

      if (couponInput && !settings.accepts_coupon) throw new Error('checkout_not_ready');
      const allocations = 'cart' in input.data ? devcon26CartAllocationsForStorage(input.data.cart, { name: input.data.purchaser_name, email: input.data.purchaser_email }) : [];
      const recipients = new Set([input.data.purchaser_email, ...allocations.flatMap((allocation) => allocation.recipient_email ? [allocation.recipient_email] : []), ...(couponInput?.attendees.map((attendee) => attendee.email) ?? [])]);

      if (settings.payment_mode === 'test') {
        const testing = await registrationTesting(c, settings.edition_id);

        if ([...recipients].some((email) => !testing.tester_emails.includes(email))) throw new Error('tester_not_allowed');

        for (const limit of [
          { action: 'managed-checkout-ip-day', clientKey: publicClientKey(c), maxAttempts: 100 },
          { action: 'managed-checkout-shared-day', clientKey: 'all', maxAttempts: 500 },
        ]) {
          const budget = await enforcePublicRateLimit(c, { ...limit, windowSeconds: 86400 }, 'The testing checkout limit has been reached. Please try again later.');

          if (budget) return budget;
        }
      }

      for (const email of recipients) {
        const assessment = await assessPublicSubmissionEmail(c, email);

        if (assessment.status !== 'deliverable') return c.json({ error: assessment.status === 'invalid' ? assessment.message : 'Email verification is temporarily unavailable.' }, assessment.status === 'invalid' ? 400 : 503);
        const recipientLimit = await enforcePublicRateLimit(c, { action: 'managed-checkout-recipient-day', clientKey: email, maxAttempts: settings.payment_mode === 'test' ? 50 : 20, windowSeconds: 86400 }, 'Please wait before starting another checkout.');

        if (recipientLimit) return recipientLimit;
      }

      let quantity: number;
      let order: z.infer<typeof holdSchema>;
      let ticketAmount: number;

      if (couponInput) {
        const result = z.object({
          state: z.enum(['issued_free', 'pending']), quantity: z.number().int().positive().max(100),
          discount_percent: z.number().int().min(1).max(100), base_amount_minor: z.number().int().positive().safe(),
          discount_amount_minor: z.number().int().nonnegative().safe(), net_amount_minor: z.number().int().nonnegative().safe(),
          processing_fee_minor: z.number().int().nonnegative().safe(), gross_amount_minor: z.number().int().nonnegative().safe(),
          currency: z.literal('GHS'), order: holdSchema.optional(),
        }).parse(await managedCheckoutRpc(c, 'create_conference_referral_checkout', {
          p_edition_id: settings.edition_id, p_code: couponInput.coupon_code,
          p_purchaser_name: couponInput.purchaser_name, p_purchaser_email: couponInput.purchaser_email,
          p_attendees: couponInput.attendees, p_checkout_request_key: couponInput.checkout_request_key,
          p_expected_mode: couponInput.expected_mode, p_settings_version: couponInput.settings_version, p_origin: origin,
        }));

        quantity = result.quantity;
        ticketAmount = result.net_amount_minor;
        const fee = ticketAmount === 0 ? { processing_fee_minor: 0, amount_minor: 0 }
          : managedCheckoutProcessingFeeQuote(ticketAmount, settings.processing_fee_rate_basis_points);

        if (quantity !== couponInput.attendees.length || result.base_amount_minor !== quantity * settings.regular_price_minor
          || result.discount_amount_minor !== Math.floor(result.base_amount_minor * result.discount_percent / 100)
          || ticketAmount !== result.base_amount_minor - result.discount_amount_minor
          || result.processing_fee_minor !== fee.processing_fee_minor || result.gross_amount_minor !== fee.amount_minor
          || result.gross_amount_minor > PAYSTACK_MAX_TRANSACTION_MINOR) throw new Error('checkout_amount_invalid');
        if (result.state === 'issued_free') {
          if (ticketAmount !== 0) throw new Error('checkout_amount_invalid');
          await dispatchManagedConferenceEmails(c);

          return c.json({ outcome: 'issued', mode: 'live', quantity, currency: 'GHS', ticket_amount_minor: 0, processing_fee_minor: 0, amount_minor: 0 });
        }
        if (!result.order || ticketAmount === 0 || result.order.amount_minor !== ticketAmount
          || result.order.quoted_processing_fee_minor !== result.processing_fee_minor
          || result.order.quoted_gross_amount_minor !== result.gross_amount_minor) throw new Error('checkout_amount_invalid');
        order = result.order;
      } else {
        if (!('cart' in input.data)) throw new Error('checkout_invalid');
        quantity = input.data.cart.quantity;
        ticketAmount = quantity * 15000;
        order = holdSchema.parse(await managedCheckoutRpc(c, 'create_managed_conference_checkout_hold', {
          p_edition_id: settings.edition_id, p_purchaser_name: input.data.purchaser_name,
          p_purchaser_email: input.data.purchaser_email, p_quantity: quantity,
          p_allocations: allocations, p_checkout_request_key: input.data.checkout_request_key,
          p_expected_mode: input.data.expected_mode, p_settings_version: input.data.settings_version, p_origin: origin,
        }));
      }

      const quote = managedCheckoutProcessingFeeQuote(ticketAmount, settings.processing_fee_rate_basis_points);

      if (order.payment_mode !== settings.payment_mode || order.amount_minor !== quote.ticket_amount_minor
        || order.quoted_processing_fee_minor !== quote.processing_fee_minor || order.quoted_gross_amount_minor !== quote.amount_minor
        || order.quoted_gross_amount_minor > PAYSTACK_MAX_TRANSACTION_MINOR) throw new Error('checkout_amount_invalid');
      const reference = managedPaymentReference(order.id, order.payment_mode);
      const claim = crypto.randomUUID();
      const initialized = initializationSchema.parse(await managedCheckoutRpc(c, 'claim_managed_conference_checkout_initialization', {
        p_order_id: order.id, p_reference: reference, p_claim_token: claim,
      }));
      const secretKey = managedPaymentSecret(environment, order.payment_mode)!;
      let authorizationUrl = initialized.authorization_url;

      if (!authorizationUrl) {
        if (initialized.initialization_claim !== claim) throw new Error('checkout_initialization_in_progress');
        const checkout = await createPaystackHostedCheckout({
          secretKey, orderId: order.id, purchaserEmail: input.data.purchaser_email, amountMinor: order.quoted_gross_amount_minor,
          callbackUrl: `${origin}/devcon26/payment-confirmation/`, paymentReference: reference,
        }).catch(async (error) => {
          await managedCheckoutRpc(c, 'record_managed_initialization_failure', {
            p_order: order.id, p_claim: claim,
            p_rejected: error instanceof PaystackInitializationError && error.definitelyRejected,
          });

          throw error;
        });
        const saved = initializationSchema.parse(await managedCheckoutRpc(c, 'finalize_managed_conference_checkout_initialization', {
          p_order_id: order.id, p_claim_token: claim, p_authorization_url: checkout.authorizationUrl,
        }));

        authorizationUrl = saved.authorization_url;
      }

      if (!authorizationUrl || !isPaystackCheckoutUrl(authorizationUrl)) throw new Error('checkout_destination_invalid');
      const verifier = crypto.randomBytes(32).toString('base64url');

      return c.json({ mode: order.payment_mode, reference, expires_at: order.expires_at, authorization_url: authorizationUrl,
        checkout_grant: createDevcon26FlexibleCheckoutGrant({ orderId: order.id, verifier, origin, secretKey }),
        checkout_verifier: verifier, quantity, ticket_amount_minor: order.amount_minor,
        processing_fee_minor: order.quoted_processing_fee_minor, amount_minor: order.quoted_gross_amount_minor, currency: order.currency });
    } catch (error) {
      return managedCheckoutFailure(c, error);
    }
  });

  // Verification follows immutable order provenance, not the current sales mode.
  app.post(`${path}/verify`, async (c) => {
    const input = managedCheckoutVerifySchema.safeParse(await c.req.json().catch(() => null));

    if (!input.success) return c.json({ error: 'Invalid checkout.' }, 400);
    const limited = await enforcePublicRateLimit(c, { action: 'managed-checkout-verify', clientKey: publicClientKey(c), maxAttempts: 1200, windowSeconds: 300 }, 'Please wait before checking this payment again.');

    if (limited) return limited;

    try {
      const order = await managedCheckoutOrder(c, input.data.reference);
      const environment = managedPaymentEnvironment(c);
      const origin = managedCheckoutOrigin(environment, c.req.header('Origin'))!;
      const secretKey = order && managedPaymentSecret(environment, order.payment_mode);
      const claims = secretKey && verifyDevcon26FlexibleCheckoutGrant({ grant: input.data.checkout_grant, verifier: input.data.checkout_verifier, origin, secretKey });

      if (!order || !secretKey || !claims || claims.order_id !== order.id
        || managedPaymentReference(order.id, order.payment_mode) !== input.data.reference
        || (order.payment_mode === 'test' && order.checkout_origin !== origin)) return c.json({ error: 'Invalid checkout.' }, 404);
      const orderLimit = await enforcePublicRateLimit(c, { action: 'managed-checkout-order-verify', clientKey: order.id, maxAttempts: 20, windowSeconds: 300 }, 'Please wait before checking this payment again.');

      if (orderLimit) return orderLimit;
      let outcome = await managedCheckoutOutcome(c, order.id);
      let confirmation: { status: string };
      let notificationDispatched = false;

      if (outcome.refund_status) confirmation = { status: 'refund_required' };
      else if (outcome.checkout_hold.status === 'paid') confirmation = { status: 'verified' };
      else {
        try {
          confirmation = await confirmManagedCheckout(c, order, input.data.reference);
          notificationDispatched = order.payment_mode === 'live' && confirmation.status === 'verified';
        } catch {
          outcome = await managedCheckoutOutcome(c, order.id);
          if (outcome.refund_status) confirmation = { status: 'refund_required' };
          else if (outcome.checkout_hold.status === 'paid') confirmation = { status: 'verified' };
          else return c.json({ error: 'Checkout is temporarily unavailable. No new payment was confirmed.', ...outcome }, 503);
        }
        outcome = await managedCheckoutOutcome(c, order.id);
        if (outcome.refund_status) confirmation = { status: 'refund_required' };
        else if (outcome.checkout_hold.status === 'paid') confirmation = { status: 'verified' };
      }

      if (confirmation.status !== 'verified') return c.json({ mode: order.payment_mode, status: confirmation.status === 'expired' ? 'failed' : confirmation.status, ...outcome });
      if (order.payment_mode === 'live' && !notificationDispatched) await dispatchTelegramPurchasesInBackground(c);
      await dispatchManagedConferenceEmails(c);
      const summary = await getSupabaseAnnualConferencePaidOrderSummary(order.id, c);

      if (!summary || summary.status !== 'paid') throw new Error('Payment summary unavailable.');
      const allocation = await getSupabaseAdminClient(c).from('annual_conference_flexible_ticket_allocations' as never)
        .select('seat_index').eq('order_id', order.id).eq('allocation_kind', 'self').maybeSingle() as unknown as { data: { seat_index: number } | null; error: unknown };

      if (allocation.error) throw new Error('Buyer badge unavailable.');
      const seat = allocation.data?.seat_index;
      const card = seat ? await getSupabaseAnnualConferenceSocialCardByOrderSeat(order.id, seat, c) : null;
      const badge = card && Boolean(card.is_test) === (order.payment_mode === 'test') && seat
        ? { card_quantity: 1, can_return_later: true, buyer_grant: createAnnualConferenceSocialCardBuyerGrant({ orderId: order.id, verifier: input.data.checkout_verifier, origin, secretKey, seatNumbers: [seat] }) }
        : { card_quantity: 0 };

      return c.json({ ...summary, ...badge, mode: order.payment_mode, status: 'verified', ...outcome });
    } catch (error) {
      return managedCheckoutFailure(c, error);
    }
  });

  async function processWebhook(c: Context<AppBindings>) {
    const body = await c.req.text();
    const environment = managedPaymentEnvironment(c);
    const signature = c.req.header('x-paystack-signature') ?? null;
    const signedModes = (['test', 'live'] as const).filter((mode) => {
      const key = managedPaymentSecret(environment, mode);

      return key && verifyPaystackWebhookSignature(body, signature, key);
    });

    if (!signedModes.length) return c.json({ error: 'Invalid signature.' }, 401);

    const merchReference = merchWebhookReference(body);

    if (merchReference) {
      const expectedMode = merchReference.startsWith('devcon26-merch-test-') ? 'test' : 'live';

      if (!signedModes.includes(expectedMode)) return c.json({ error: 'Invalid payment domain.' }, 401);

      try {
        await confirmMerchOrderPayment(c, merchReference);

        return c.json({ received: true }, 200);
      } catch {
        return c.json({ error: 'Payment confirmation is temporarily unavailable.' }, 503);
      }
    }

    const reference = managedWebhookReference(body);

    if (!reference) return c.body(null, 200);

    try {
      const order = await managedCheckoutOrder(c, reference);

      if (!order) return c.json({ error: 'Payment confirmation is temporarily unavailable.' }, 503);
      if (!signedModes.includes(order.payment_mode) || managedPaymentReference(order.id, order.payment_mode) !== reference) return c.json({ error: 'Invalid payment domain.' }, 401);
      const confirmation = await confirmManagedCheckout(c, order, reference);

      if (confirmation.status === 'verified') {
        await dispatchManagedConferenceEmails(c);
      } else if (confirmation.status !== 'refund_required' && confirmation.status !== 'expired') {
        return c.json({ error: 'Payment confirmation is temporarily unavailable.' }, 503);
      }

      return c.body(null, 200);
    } catch {
      return c.json({ error: 'Payment confirmation is temporarily unavailable.' }, 503);
    }
  }

  app.post(MANAGED_PAYMENT_WEBHOOK_PATH, processWebhook);

  // Existing Paystack dashboards can keep their webhook URL during rollout.
  for (const historicalPath of ['/api/webhooks/paystack', '/api/webhooks/paystack/devcon26-complete-test', '/api/webhooks/paystack/devcon26-test']) {
    app.post(historicalPath, async (c, next) => {
      const bodyText = await c.req.text();
      const reference = managedWebhookReference(bodyText) ?? merchWebhookReference(bodyText);

      if (reference) return processWebhook(c);

      await next();
    });
  }
}
