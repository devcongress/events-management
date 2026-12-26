import crypto from 'node:crypto';
import type { Context, Hono } from 'hono';
import {
  ORGANIZER_WEBSITE_MERCH_ITEM_IMAGE_PATH,
  ORGANIZER_WEBSITE_MERCH_ITEM_PATH,
  ORGANIZER_WEBSITE_MERCH_ORDER_FULFILL_PATH,
  ORGANIZER_WEBSITE_MERCH_ORDERS_PATH,
  ORGANIZER_WEBSITE_MERCH_PATH,
  PUBLIC_WEBSITE_MERCH_CHECKOUT_INITIALIZE_PATH,
  PUBLIC_WEBSITE_MERCH_CHECKOUT_VERIFY_PATH,
  PUBLIC_WEBSITE_MERCH_YEAR_IMAGE_PATH,
  PUBLIC_WEBSITE_MERCH_YEAR_PATH,
  WEBSITE_MERCH_ITEM_ID_PATTERN,
  merchCheckoutInitializeSchema,
  merchCheckoutVerifySchema,
  websiteMerchItemUpdateSchema,
  websiteMerchOrderFulfillSchema,
  websiteMerchVisibilitySchema,
  type OrganizerWebsiteMerchResponse,
  type PublicWebsiteMerchResponse,
  type StoredMerchOrder,
  type StoredMerchOrderItem,
} from '@/lib/annual-conference-website-merch';
import { createPaystackHostedCheckout, isPaystackCheckoutUrl } from '@/lib/annual-conference-ticket-payments';
import {
  managedCheckoutOrigin,
  managedCheckoutProcessingFeeQuote,
} from '@/lib/managed-conference-checkout';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import {
  confirmMerchOrderPayment,
  generateMerchPaymentReference,
  generateMerchPickupCode,
  projectOrganizerMerchOrder,
  resolveMerchPaymentSettings,
} from '@/server/annual-conference-merch-checkout';
import { getAnnualConferenceEditionByYear } from '@/server/annual-conference-request';
import {
  WebsiteMerchError,
  createAnnualConferenceWebsiteMerchRepository,
  projectPublicWebsiteMerchItem,
  websiteMerchImageVersion,
} from '@/server/annual-conference-website-merch-repository';
import { envValue } from '@/server/env';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { publicAppOrigin } from '@/server/http/public-app-origin';
import {
  enforcePublicRateLimit,
  publicClientKey,
  requirePublicTurnstile,
} from '@/server/http/public-intake-protection';
import { managedPaymentEnvironment } from '@/server/managed-conference-checkout';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseYear(raw: string): number | null {
  return /^\d{4}$/.test(raw) ? Number(raw) : null;
}

function publicApiOriginFor(c: Context<AppBindings>): string {
  if (envValue('NODE_ENV', c) !== 'production') return publicAppOrigin(c);
  const configured = envValue('PUBLIC_APP_URL', c);

  if (!configured) throw new Error('PUBLIC_APP_URL is required for public merch listings.');
  const url = new URL(configured);

  if (url.protocol !== 'https:' || url.origin !== configured || url.username || url.password) {
    throw new Error('PUBLIC_APP_URL must be an HTTPS origin.');
  }

  return url.origin;
}

async function sessionActorEmail(c: Context<AppBindings>): Promise<string> {
  const session = c.get('adminSession') ?? await getAdminSession(c);

  return session.authenticated && session.email ? session.email : 'owner';
}

export function registerAnnualConferenceWebsiteMerchRoutes(app: Hono<AppBindings>): void {
  app.get(PUBLIC_WEBSITE_MERCH_YEAR_PATH, async (c) => {
    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const [state, paymentSettings] = await Promise.all([
        repository.get(edition.id, year),
        resolveMerchPaymentSettings(c, edition.id),
      ]);
      const rawItems = year === 2026 || state.visible ? await repository.listItems(edition.id) : [];
      const origin = publicApiOriginFor(c);
      const items = rawItems.map((row) => projectPublicWebsiteMerchItem(row, origin, year));
      const hasSellableItem = items.some((item) => item.availableForSale && item.priceMinor !== null && item.priceMinor > 0);
      const payload: PublicWebsiteMerchResponse = {
        year,
        visible: state.visible,
        pickupLocation: state.pickupLocation,
        updatedAt: state.updatedAt,
        paymentMode: paymentSettings.paymentMode,
        processingFeeRateBasisPoints: paymentSettings.processingFeeRateBasisPoints,
        checkoutReady: Boolean(paymentSettings.secretKey) && hasSellableItem,
        items,
      };

      c.header('Cache-Control', 'no-store');
      c.header('X-Content-Type-Options', 'nosniff');

      return c.json(payload);
    } catch (error) {
      return internalErrorResponse(
        c,
        'public_annual_conference_merch_failed',
        error,
        'Unable to load conference merch visibility.',
      );
    }
  });

  app.post(PUBLIC_WEBSITE_MERCH_CHECKOUT_INITIALIZE_PATH, async (c) => {
    c.header('Cache-Control', 'no-store');

    const rawBody = await c.req.json().catch(() => null);
    const parsed = merchCheckoutInitializeSchema.safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Review your merch order details.' }, 400);
    }

    const limited = await enforcePublicRateLimit(
      c,
      { action: 'devcon26-merch-initialize', clientKey: publicClientKey(c), maxAttempts: 60, windowSeconds: 300 },
      'Please wait before starting another merch checkout.',
    );

    if (limited) return limited;

    try {
      const edition = await getAnnualConferenceEditionByYear(2026, c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);

      const paymentSettings = await resolveMerchPaymentSettings(c, edition.id);

      if (paymentSettings.paymentMode !== parsed.data.expected_mode) {
        return c.json({ error: 'Payment settings changed. Refresh and try again.', code: 'checkout_settings_changed' }, 409);
      }

      if (!paymentSettings.secretKey) {
        return c.json({ error: 'Merch checkout is not configured yet.' }, 503);
      }

      const environment = managedPaymentEnvironment(c);
      const callbackOrigin = managedCheckoutOrigin(environment, c.req.header('Origin')) ?? 'https://devcongress.org';
      const challenge = await requirePublicTurnstile(c, {
        token: parsed.data.turnstile_token,
        submittedAction: parsed.data.turnstile_action,
        expectedAction: 'devcon26_merch_checkout',
        expectedHostname: new URL(callbackOrigin).hostname,
      });

      if (challenge) return challenge;

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const existing = await repository.getOrderByCheckoutRequestKey(edition.id, parsed.data.checkout_request_key);

      if (existing) {
        if (existing.order.status === 'pending' && existing.order.paystack_authorization_url) {
          return c.json({
            reference: existing.order.reference,
            authorization_url: existing.order.paystack_authorization_url,
            payment_mode: existing.order.payment_mode,
            subtotal_minor: existing.order.subtotal_minor,
            processing_fee_minor: existing.order.processing_fee_minor,
            total_minor: existing.order.total_minor,
            currency: existing.order.currency,
          });
        }

        return c.json({ error: 'This checkout request was already used. Start a new order.' }, 409);
      }

      const catalogItems = await repository.listItems(edition.id);
      const catalogById = new Map(catalogItems.map((item) => [item.id, item]));
      const now = new Date().toISOString();
      const orderId = crypto.randomUUID();
      const orderItems: StoredMerchOrderItem[] = [];
      let subtotalMinor = 0;

      for (const requested of parsed.data.items) {
        const catalogItem = catalogById.get(requested.item_id);

        if (!catalogItem) {
          return c.json({ error: `Merch item "${requested.item_id}" was not found.` }, 400);
        }
        if (!catalogItem.available_for_sale || catalogItem.price_minor === null || catalogItem.price_minor <= 0) {
          return c.json({ error: `${catalogItem.name} is not currently available for sale.` }, 400);
        }
        if (catalogItem.kind === 'shirt' && !requested.size) {
          return c.json({ error: `Select a size for ${catalogItem.name}.` }, 400);
        }
        if (catalogItem.kind === 'tote' && requested.size !== null) {
          return c.json({ error: `${catalogItem.name} does not use a size.` }, 400);
        }

        const lineTotalMinor = catalogItem.price_minor * requested.quantity;

        subtotalMinor += lineTotalMinor;
        orderItems.push({
          id: crypto.randomUUID(),
          order_id: orderId,
          item_id: catalogItem.id,
          item_name: catalogItem.name,
          kind: catalogItem.kind,
          size: requested.size,
          quantity: requested.quantity,
          unit_price_minor: catalogItem.price_minor,
          line_total_minor: lineTotalMinor,
          created_at: now,
        });
      }

      const quote = managedCheckoutProcessingFeeQuote(subtotalMinor, paymentSettings.processingFeeRateBasisPoints);
      const reference = generateMerchPaymentReference(paymentSettings.paymentMode);
      const pickupCode = generateMerchPickupCode();
      const whatsappDifferent = Boolean(
        parsed.data.buyer_whatsapp
        && parsed.data.buyer_whatsapp.replace(/\s+/g, '') !== parsed.data.buyer_phone.replace(/\s+/g, ''),
      );
      const formattedBuyerPhone = whatsappDifferent
        ? `${parsed.data.buyer_phone} (WhatsApp: ${parsed.data.buyer_whatsapp})`
        : parsed.data.buyer_phone;
      const pendingOrder: StoredMerchOrder = {
        id: orderId,
        edition_id: edition.id,
        checkout_request_key: parsed.data.checkout_request_key,
        reference,
        pickup_code: pickupCode,
        payment_mode: paymentSettings.paymentMode,
        status: 'pending',
        fulfillment_method: parsed.data.fulfillment_method,
        buyer_name: parsed.data.buyer_name,
        buyer_email: parsed.data.buyer_email,
        buyer_phone: formattedBuyerPhone,
        subtotal_minor: subtotalMinor,
        processing_fee_minor: quote.processing_fee_minor,
        total_minor: quote.amount_minor,
        currency: 'GHS',
        paystack_authorization_url: null,
        paystack_transaction_id: null,
        paid_at: null,
        confirmation_email_sent_at: null,
        fulfilled_at: null,
        fulfilled_by: null,
        created_at: now,
        updated_at: now,
      };

      await repository.createOrder(pendingOrder, orderItems);

      const checkout = await createPaystackHostedCheckout({
        secretKey: paymentSettings.secretKey,
        orderId,
        purchaserEmail: parsed.data.buyer_email,
        amountMinor: quote.amount_minor,
        paymentReference: reference,
        callbackUrl: `${callbackOrigin}/devcon26/merch/confirmation/`,
        metadata: {
          kind: 'devcon26_merch',
          pickup_code: pickupCode,
          fulfillment_method: parsed.data.fulfillment_method,
          buyer_name: parsed.data.buyer_name,
          buyer_email: parsed.data.buyer_email,
          buyer_phone: parsed.data.buyer_phone,
          buyer_whatsapp: parsed.data.buyer_whatsapp ?? parsed.data.buyer_phone,
          items: orderItems.map((item) => ({
            item_id: item.item_id,
            item_name: item.item_name,
            kind: item.kind,
            size: item.size,
            quantity: item.quantity,
            unit_price_minor: item.unit_price_minor,
            line_total_minor: item.line_total_minor,
          })),
        },
      });

      if (!isPaystackCheckoutUrl(checkout.authorizationUrl)) {
        return c.json({ error: 'Unable to prepare payment link.' }, 503);
      }

      await repository.setOrderAuthorizationUrl(orderId, checkout.authorizationUrl);

      return c.json({
        reference,
        authorization_url: checkout.authorizationUrl,
        payment_mode: paymentSettings.paymentMode,
        subtotal_minor: subtotalMinor,
        processing_fee_minor: quote.processing_fee_minor,
        total_minor: quote.amount_minor,
        currency: 'GHS',
      });
    } catch (error) {
      return internalErrorResponse(
        c,
        'public_annual_conference_merch_checkout_initialize_failed',
        error,
        'Unable to initialize merch checkout.',
      );
    }
  });

  app.post(PUBLIC_WEBSITE_MERCH_CHECKOUT_VERIFY_PATH, async (c) => {
    c.header('Cache-Control', 'no-store');

    const rawBody = await c.req.json().catch(() => null);
    const parsed = merchCheckoutVerifySchema.safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: 'Provide a valid merch payment reference.' }, 400);
    }

    const limited = await enforcePublicRateLimit(
      c,
      { action: 'devcon26-merch-verify', clientKey: publicClientKey(c), maxAttempts: 120, windowSeconds: 300 },
      'Please wait before checking this merch payment again.',
    );

    if (limited) return limited;

    try {
      const receipt = await confirmMerchOrderPayment(c, parsed.data.reference);

      if (!receipt) {
        return c.json({ error: 'Merch order not found.' }, 404);
      }

      return c.json(receipt);
    } catch (error) {
      return internalErrorResponse(
        c,
        'public_annual_conference_merch_checkout_verify_failed',
        error,
        'Unable to verify merch payment.',
      );
    }
  });

  app.get(PUBLIC_WEBSITE_MERCH_YEAR_IMAGE_PATH, async (c) => {
    const year = parseYear(c.req.param('year') ?? '');
    const itemId = c.req.param('itemId') ?? '';

    if (!year || !WEBSITE_MERCH_ITEM_ID_PATTERN.test(itemId)) {
      return c.json({ error: 'Merch image not found.' }, 404);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: 'Merch image not found.' }, 404);

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const item = await repository.getItemById(edition.id, itemId);

      if (!item || !item.image_storage_path) {
        return c.json({ error: 'Merch image not found.' }, 404);
      }

      const image = await repository.readItemImageBytes(item);

      if (!image) return c.json({ error: 'Merch image not found.' }, 404);

      const requestedVersion = c.req.query('v')?.trim() ?? '';
      const currentVersion = websiteMerchImageVersion(item) ?? '';
      const cacheControl = requestedVersion && requestedVersion === currentVersion
        ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
        : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600';

      c.header('Content-Type', image.contentType);
      c.header('Cache-Control', cacheControl);
      c.header('X-Content-Type-Options', 'nosniff');

      return c.body(new Uint8Array(image.bytes));
    } catch (error) {
      return internalErrorResponse(
        c,
        'public_annual_conference_merch_image_failed',
        error,
        'Unable to load merch image.',
      );
    }
  });

  app.get(ORGANIZER_WEBSITE_MERCH_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const [state, rawItems] = await Promise.all([
        repository.get(edition.id, year),
        repository.listItems(edition.id),
      ]);
      const origin = publicApiOriginFor(c);
      const items = rawItems.map((row) => projectPublicWebsiteMerchItem(row, origin));
      const payload: OrganizerWebsiteMerchResponse = {
        year,
        visible: state.visible,
        pickupLocation: state.pickupLocation,
        updatedAt: state.updatedAt,
        updatedBy: state.updatedBy,
        items,
      };

      c.header('Cache-Control', 'private, no-store');

      return c.json(payload);
    } catch (error) {
      return internalErrorResponse(
        c,
        'annual_conference_website_merch_get_failed',
        error,
        'Unable to load website merch settings.',
      );
    }
  });

  app.put(ORGANIZER_WEBSITE_MERCH_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const rawBody = await c.req.json().catch(() => null);
    const parsed = websiteMerchVisibilitySchema.safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Provide visible or pickupLocation.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const actor = await sessionActorEmail(c);
      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const existingState = await repository.get(edition.id, year);
      const nextVisible = parsed.data.visible ?? existingState.visible;
      const nextPickupLocation = parsed.data.pickupLocation ?? existingState.pickupLocation;
      const state = await repository.setVisibility(
        edition.id,
        year,
        nextVisible,
        actor,
        nextPickupLocation,
      );
      const rawItems = await repository.listItems(edition.id);
      const origin = publicApiOriginFor(c);
      const items = rawItems.map((row) => projectPublicWebsiteMerchItem(row, origin));

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_merch.visibility_updated',
        targetType: 'annual_conference_edition',
        targetId: edition.id,
        metadata: {
          edition_year: year,
          visible: state.visible,
          pickup_location: state.pickupLocation,
        },
      }).catch(() => undefined);

      const payload: OrganizerWebsiteMerchResponse = {
        year,
        visible: state.visible,
        pickupLocation: state.pickupLocation,
        updatedAt: state.updatedAt,
        updatedBy: state.updatedBy,
        items,
      };

      c.header('Cache-Control', 'private, no-store');

      return c.json(payload);
    } catch (error) {
      return internalErrorResponse(
        c,
        'annual_conference_website_merch_update_failed',
        error,
        'Unable to update website merch visibility.',
      );
    }
  });

  app.patch(ORGANIZER_WEBSITE_MERCH_ITEM_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const itemId = c.req.param('itemId') ?? '';

    if (!WEBSITE_MERCH_ITEM_ID_PATTERN.test(itemId)) {
      return c.json({ error: 'Merch item not found.' }, 404);
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = websiteMerchItemUpdateSchema.safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Provide valid priceMinor and availableForSale fields.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const actor = await sessionActorEmail(c);
      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const updated = await repository.updateItemPricing(edition.id, itemId, parsed.data, actor);
      const origin = publicApiOriginFor(c);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_merch.item_pricing_updated',
        targetType: 'annual_conference_website_merch_item',
        targetId: `${edition.id}:${itemId}`,
        metadata: {
          edition_year: year,
          item_id: itemId,
          price_minor: updated.price_minor,
          available_for_sale: updated.available_for_sale,
        },
      }).catch(() => undefined);

      c.header('Cache-Control', 'private, no-store');

      return c.json({ item: projectPublicWebsiteMerchItem(updated, origin) });
    } catch (error) {
      if (error instanceof WebsiteMerchError) {
        return c.json({ error: error.message }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_merch_item_update_failed',
        error,
        'Unable to update merch item pricing.',
      );
    }
  });

  app.get(ORGANIZER_WEBSITE_MERCH_ORDERS_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const rows = await repository.listOrders(edition.id);

      c.header('Cache-Control', 'private, no-store');

      return c.json({
        year,
        orders: rows.map(({ order, items }) => projectOrganizerMerchOrder(order, items)),
      });
    } catch (error) {
      return internalErrorResponse(
        c,
        'annual_conference_website_merch_orders_list_failed',
        error,
        'Unable to load merch orders.',
      );
    }
  });

  app.patch(ORGANIZER_WEBSITE_MERCH_ORDER_FULFILL_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const orderId = c.req.param('orderId') ?? '';

    if (!UUID_PATTERN.test(orderId)) {
      return c.json({ error: 'Merch order not found.' }, 404);
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = websiteMerchOrderFulfillSchema.safeParse(rawBody);

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Provide a boolean fulfilled field.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const actor = await sessionActorEmail(c);
      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const updated = await repository.setOrderFulfilled(edition.id, orderId, parsed.data.fulfilled, actor);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_merch.order_fulfillment_updated',
        targetType: 'annual_conference_merch_order',
        targetId: orderId,
        metadata: {
          edition_year: year,
          fulfilled: parsed.data.fulfilled,
        },
      }).catch(() => undefined);

      c.header('Cache-Control', 'private, no-store');

      return c.json({ order: projectOrganizerMerchOrder(updated.order, updated.items) });
    } catch (error) {
      if (error instanceof WebsiteMerchError) {
        return c.json({ error: error.message }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_merch_order_fulfill_failed',
        error,
        'Unable to update merch order fulfillment.',
      );
    }
  });

  app.post(ORGANIZER_WEBSITE_MERCH_ITEM_IMAGE_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const itemId = c.req.param('itemId') ?? '';

    if (!WEBSITE_MERCH_ITEM_ID_PATTERN.test(itemId)) {
      return c.json({ error: 'Merch item not found.' }, 404);
    }

    const form = await c.req.formData().catch(() => null);

    if (!form) return c.json({ error: 'Invalid image upload form.' }, 400);
    const uploaded = form.get('image');

    if (!(uploaded instanceof File)) {
      return c.json({ error: 'Attach an image file under the image field.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const actor = await sessionActorEmail(c);
      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const updated = await repository.uploadItemImage(edition.id, year, itemId, uploaded, actor);
      const origin = publicApiOriginFor(c);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_merch.image_uploaded',
        targetType: 'annual_conference_website_merch_item',
        targetId: `${edition.id}:${itemId}`,
        metadata: {
          edition_year: year,
          item_id: itemId,
          image_revision: updated.image_revision,
        },
      }).catch(() => undefined);

      c.header('Cache-Control', 'private, no-store');

      return c.json({ item: projectPublicWebsiteMerchItem(updated, origin) });
    } catch (error) {
      if (error instanceof WebsiteMerchError) {
        return c.json({ error: error.message }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_merch_image_upload_failed',
        error,
        'Unable to upload merch image.',
      );
    }
  });

  app.delete(ORGANIZER_WEBSITE_MERCH_ITEM_IMAGE_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const itemId = c.req.param('itemId') ?? '';

    if (!WEBSITE_MERCH_ITEM_ID_PATTERN.test(itemId)) {
      return c.json({ error: 'Merch item not found.' }, 404);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const actor = await sessionActorEmail(c);
      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const updated = await repository.clearItemImage(edition.id, itemId, actor);
      const origin = publicApiOriginFor(c);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_merch.image_cleared',
        targetType: 'annual_conference_website_merch_item',
        targetId: `${edition.id}:${itemId}`,
        metadata: {
          edition_year: year,
          item_id: itemId,
        },
      }).catch(() => undefined);

      c.header('Cache-Control', 'private, no-store');

      return c.json({ item: projectPublicWebsiteMerchItem(updated, origin) });
    } catch (error) {
      if (error instanceof WebsiteMerchError) {
        return c.json({ error: error.message }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_merch_image_clear_failed',
        error,
        'Unable to remove merch image.',
      );
    }
  });
}
