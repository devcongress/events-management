import type { Context } from 'hono';
import {
  accraDateKey,
  ANNUAL_CONFERENCE_FINANCE_CURRENCY,
  emptyLiveTicketFinance,
  type AnnualConferenceFinanceLiveTickets,
  type AnnualConferenceFinanceTicketDailyPoint,
  type AnnualConferenceFinanceTicketSale,
} from '@/lib/annual-conference-finance';
import {
  defaultAnnualConferenceTicketingSettings,
  summarizeAnnualConferenceTicketingInventory,
  ticketTiersForPrices,
  type AnnualConferenceTicketingSettings,
} from '@/lib/annual-conference-ticketing';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { devcon26CartAllocationsForStorage, type Devcon26TicketCart } from '@/lib/devcon26-ticket-cart';

const INVENTORY_PAGE_SIZE = 1_000;
const REFUND_LOOKUP_CHUNK_SIZE = 100;

interface LivePaidTicketOrderRow {
  id?: string | null;
  quantity: number;
  ticket_amount_minor?: number | null;
  amount_minor?: number | null;
}

interface FlexibleTicketRefundRow {
  order_id: string;
  amount_minor: number;
}

async function sumTicketingQuantities(input: {
  fetchPage: (from: number, to: number) => Promise<{ data: Array<{ quantity: number }> | null; error: { message: string } | null }>;
}): Promise<number> {
  let from = 0;
  let total = 0;

  while (true) {
    const page = await input.fetchPage(from, from + INVENTORY_PAGE_SIZE - 1);

    if (page.error) throw new Error(page.error.message);
    const rows = page.data ?? [];

    total += rows.reduce((sum, row) => sum + row.quantity, 0);
    if (rows.length < INVENTORY_PAGE_SIZE) return total;

    from += INVENTORY_PAGE_SIZE;
  }
}

async function summarizeLivePaidTicketOrders(
  client: ReturnType<typeof getSupabaseAdminClient>,
  editionId: string,
): Promise<{ paidSeats: number; paidTicketAmountMinor: number }> {
  let from = 0;
  let paidSeats = 0;
  let unindexedAmountMinor = 0;
  const orderAmounts = new Map<string, number>();

  while (true) {
    const page = await client.from('annual_conference_ticket_orders')
      .select('id, quantity, ticket_amount_minor, amount_minor')
      .eq('edition_id', editionId)
      .eq('status', 'paid')
      .eq('payment_mode', 'live')
      .range(from, from + INVENTORY_PAGE_SIZE - 1);

    if (page.error) throw new Error(page.error.message);
    const rows = (page.data ?? []) as unknown as LivePaidTicketOrderRow[];

    for (const row of rows) {
      const amountMinor = Math.max(
        0,
        typeof row.ticket_amount_minor === 'number'
          ? row.ticket_amount_minor
          : typeof row.amount_minor === 'number'
            ? row.amount_minor
            : 0,
      );

      paidSeats += row.quantity;
      if (typeof row.id === 'string' && row.id.length > 0) {
        orderAmounts.set(row.id, amountMinor);
      } else {
        unindexedAmountMinor += amountMinor;
      }
    }

    if (rows.length < INVENTORY_PAGE_SIZE) break;
    from += INVENTORY_PAGE_SIZE;
  }

  const orderIds = Array.from(orderAmounts.keys());
  const refundedByOrder = new Map<string, number>();

  for (let start = 0; start < orderIds.length; start += REFUND_LOOKUP_CHUNK_SIZE) {
    const chunk = orderIds.slice(start, start + REFUND_LOOKUP_CHUNK_SIZE);
    let refundFrom = 0;

    while (true) {
      const refundPage = await client.from('annual_conference_flexible_ticket_refunds')
        .select('order_id, amount_minor')
        .in('order_id', chunk)
        .eq('status', 'refunded')
        .range(refundFrom, refundFrom + INVENTORY_PAGE_SIZE - 1);

      if (refundPage.error) throw new Error(refundPage.error.message);
      const refundRows = (refundPage.data ?? []) as unknown as FlexibleTicketRefundRow[];

      for (const refund of refundRows) {
        const current = refundedByOrder.get(refund.order_id) ?? 0;

        refundedByOrder.set(refund.order_id, current + Math.max(0, refund.amount_minor));
      }

      if (refundRows.length < INVENTORY_PAGE_SIZE) break;
      refundFrom += INVENTORY_PAGE_SIZE;
    }
  }

  let paidTicketAmountMinor = unindexedAmountMinor;

  for (const [orderId, ticketAmountMinor] of orderAmounts.entries()) {
    paidTicketAmountMinor += Math.max(0, ticketAmountMinor - (refundedByOrder.get(orderId) ?? 0));
  }

  return { paidSeats, paidTicketAmountMinor };
}

export async function getSupabaseAnnualConferenceTicketing(year: number, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const client = getSupabaseAdminClient(c);
  const editionResult = await client.from('annual_conference_editions').select('id').eq('year', year).maybeSingle();

  if (editionResult.error) throw new Error(editionResult.error.message);
  if (!editionResult.data) return undefined;
  const editionId = editionResult.data.id;

  const settingsResult = await client
    .from('annual_conference_ticketing_settings')
    .select('*')
    .eq('edition_id', editionId)
    .maybeSingle();

  if (settingsResult.error) throw new Error(settingsResult.error.message);

  const defaultSettings = defaultAnnualConferenceTicketingSettings(editionId);
  const settings = settingsResult.data
    ? {
      edition_id: settingsResult.data.edition_id,
      public_capacity: settingsResult.data.public_capacity,
      ticket_sales_status: settingsResult.data.sales_status,
      public_mode: (settingsResult.data as typeof settingsResult.data & { public_mode: 'free' | 'paid' }).public_mode,
      currency: settingsResult.data.currency,
      ticket_tiers: ticketTiersForPrices({
        regular: settingsResult.data.regular_price_minor,
        team_3: settingsResult.data.team_3_price_minor,
        team_5: settingsResult.data.team_5_price_minor,
      }).filter((tier) => year !== 2026 || tier.key === 'regular'),
      updated_at: settingsResult.data.updated_at,
    } satisfies AnnualConferenceTicketingSettings
    : {
      ...defaultSettings,
      ticket_tiers: defaultSettings.ticket_tiers
        .filter((tier) => year !== 2026 || tier.key === 'regular'),
    };

  const [paidSummary, sponsorSeatsHeld, checkoutSeatsHeld] = await Promise.all([
    summarizeLivePaidTicketOrders(client, editionId),
    sumTicketingQuantities({
      fetchPage: async (from, to) => client.from('annual_conference_sponsor_ticket_allocations')
        .select('quantity')
        .eq('edition_id', editionId)
        .range(from, to),
    }),
    sumTicketingQuantities({
      fetchPage: async (from, to) => client.from('annual_conference_ticket_orders')
        .select('quantity')
        .eq('edition_id', editionId)
        .eq('status', 'pending_payment')
        .eq('payment_mode', 'live')
        .gt('expires_at', new Date().toISOString())
        .range(from, to),
    }),
  ]);

  const overview = await client.rpc('get_annual_conference_registration_overview' as never, { p_year: year } as never);

  if (overview.error) throw new Error('Registration inventory unavailable.');
  const confirmedRegistrations = (overview.data as { confirmed?: number } | null)?.confirmed ?? 0;

  return {
    settings,
    inventory: summarizeAnnualConferenceTicketingInventory({
      settings,
      paidSeats: paidSummary.paidSeats,
      paidTicketAmountMinor: paidSummary.paidTicketAmountMinor,
      sponsorSeatsHeld,
      checkoutSeatsHeld,
      confirmedRegistrations,
    }),
  };
}

export async function getSupabaseAnnualConferencePublicTicketPrices(
  year: number,
  c?: Context,
  availability: 'public' | 'sandbox' = 'public',
) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const client = getSupabaseAdminClient(c);
  const editionResult = await client.from('annual_conference_editions').select('id').eq('year', year).maybeSingle();

  if (editionResult.error) throw new Error(editionResult.error.message);
  if (!editionResult.data) return undefined;

  const settingsResult = await client.from('annual_conference_ticketing_settings')
    .select('currency,regular_price_minor,team_3_price_minor,team_5_price_minor,public_mode,sales_status')
    .eq('edition_id', editionResult.data.id)
    .maybeSingle();

  if (settingsResult.error) throw new Error(settingsResult.error.message);
  if (!settingsResult.data || settingsResult.data.currency !== 'GHS') return undefined;
  if (availability === 'public' && ((settingsResult.data as unknown as { public_mode: string }).public_mode !== 'paid'
    || settingsResult.data.sales_status !== 'open')) return undefined;

  const prices = {
    regular: settingsResult.data.regular_price_minor,
    team_3: settingsResult.data.team_3_price_minor,
    team_5: settingsResult.data.team_5_price_minor,
  };

  if (!Number.isSafeInteger(prices.regular) || prices.regular <= 0) return undefined;
  if (availability === 'sandbox' && prices.regular !== 15_000) return undefined;

  return {
    currency: settingsResult.data.currency,
    tiers: ticketTiersForPrices(prices)
      .filter((tier) => tier.key === 'regular')
      .map((tier) => ({ tier_key: tier.key, quantity: tier.quantity, amount_minor: tier.price_minor })),
  };
}

export async function getSupabaseAnnualConferenceFlexibleCheckoutState(editionId: string, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c)
    .from('annual_conference_ticketing_settings' as never)
    .select('flexible_checkout_state,flexible_checkout_max_amount_minor,regular_price_minor')
    .eq('edition_id', editionId)
    .maybeSingle() as unknown as {
      data: {
        flexible_checkout_state: 'foundation' | 'internal' | 'public';
        flexible_checkout_max_amount_minor: number | null;
        regular_price_minor: number;
      } | null;
      error: { message: string } | null;
    };

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export async function createSupabaseAnnualConferenceCheckoutHold(input: {
  editionId: string;
  purchaserName: string;
  purchaserEmail: string;
  tierKey: string;
  checkoutRequestKey: string;
}, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'create_annual_conference_checkout_hold',
    {
      p_edition_id: input.editionId,
      p_purchaser_name: input.purchaserName,
      p_purchaser_email: input.purchaserEmail,
      p_tier_key: input.tierKey,
      p_checkout_request_key: input.checkoutRequestKey,
    },
  );

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export async function createSupabaseAnnualConferenceFlexibleCheckoutHold(input: {
  editionId: string;
  purchaserName: string;
  purchaserEmail: string;
  checkoutRequestKey: string;
  cart: Devcon26TicketCart;
}, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'create_annual_conference_flexible_checkout_hold' as never,
    {
      p_edition_id: input.editionId,
      p_purchaser_name: input.purchaserName,
      p_purchaser_email: input.purchaserEmail,
      p_quantity: input.cart.quantity,
      p_allocations: devcon26CartAllocationsForStorage(input.cart, {
        name: input.purchaserName,
        email: input.purchaserEmail,
      }),
      p_checkout_request_key: input.checkoutRequestKey,
    } as never,
  ) as unknown as { data: unknown; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export async function prepareSupabaseAnnualConferenceTicketPaymentAttempt(orderId: string, paymentReference: string, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;
  const result = await getSupabaseAdminClient(c).rpc('prepare_annual_conference_ticket_payment_attempt' as never, {
    p_order_id: orderId,
    p_provider: 'paystack',
    p_payment_reference: paymentReference,
  } as never) as unknown as { data: unknown; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export async function confirmSupabaseAnnualConferenceTicketPayment(input: {
  orderId: string;
  provider: string;
  providerEventId: string;
  eventType: string;
  paymentReference: string;
  amountMinor: number;
  currency: string;
  payloadSha256: string;
  paymentFacts: Record<string, string | number>;
}, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'confirm_annual_conference_ticket_payment' as never,
    {
      p_order_id: input.orderId,
      p_provider: input.provider,
      p_provider_event_id: input.providerEventId,
      p_event_type: input.eventType,
      p_payment_reference: input.paymentReference,
      p_amount_minor: input.amountMinor,
      p_currency: input.currency,
      p_payload_sha256: input.payloadSha256,
      p_payment_facts: input.paymentFacts,
    } as never,
  );

  if (result.error) throw new Error(result.error.message);

  return result.data as unknown as {
    id: string;
    status: 'pending_payment' | 'paid' | 'refunded' | 'expired' | 'cancelled';
    quantity: number;
    amount_minor: number;
    amount_paid_minor: number | null;
    payment_reference: string | null;
    currency: string;
  };
}

export async function getSupabaseAnnualConferenceTicketPaymentAttempt(paymentReference: string, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c)
    .from('annual_conference_ticket_payment_attempts')
    .select('order_id, provider, payment_reference')
    .eq('payment_reference', paymentReference)
    .maybeSingle();

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export async function hasSupabaseAnnualConferenceTicketRefund(orderId: string, c?: Context): Promise<boolean | null> {
  if (!isSupabaseRuntimeEnabled(c)) return null;
  const result = await getSupabaseAdminClient(c).from('annual_conference_ticket_refunds')
    .select('id')
    .eq('order_id', orderId)
    .maybeSingle();

  if (result.error) throw new Error(result.error.message);

  return Boolean(result.data);
}

export async function getSupabaseAnnualConferencePaidOrderSummary(orderId: string, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;
  const result = await getSupabaseAdminClient(c).from('annual_conference_ticket_orders' as never)
    .select('status,tier_key,quantity,ticket_amount_minor,amount_paid_minor,currency')
    .eq('id', orderId)
    .maybeSingle() as unknown as { data: {
      status: string;
      tier_key: string;
      quantity: number;
      ticket_amount_minor: number;
      amount_paid_minor: number | null;
      currency: string;
    } | null; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export async function updateSupabaseAnnualConferenceTicketingCapacity(
  editionId: string,
  publicCapacity: number,
  actorEmail: string,
  c?: Context,
) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'set_annual_conference_ticketing_capacity' as never,
    {
      p_edition_id: editionId,
      p_public_capacity: publicCapacity,
      p_actor_email: actorEmail,
    } as never,
  );

  if (result.error) throw new Error(result.error.message);

  return result.data as unknown as {
    public_capacity: number;
    updated_at: string;
  };
}

export async function updateSupabaseAnnualConferenceTicketPrices(
  editionId: string,
  prices: { regular: number; team_3: number; team_5: number },
  actorEmail: string,
  c?: Context,
) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'set_annual_conference_ticket_prices',
    {
      p_edition_id: editionId,
      p_regular_price_minor: prices.regular,
      p_team_3_price_minor: prices.team_3,
      p_team_5_price_minor: prices.team_5,
      p_actor_email: actorEmail,
    },
  );

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export async function createSupabaseAnnualConferenceSponsorAllocation(input: {
  editionId: string;
  sponsorName: string;
  contactName: string;
  contactEmail: string;
  quantity: number;
  actorEmail: string;
}, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'allocate_annual_conference_sponsor_tickets' as never,
    {
      p_edition_id: input.editionId,
      p_sponsor_name: input.sponsorName,
      p_contact_name: input.contactName,
      p_contact_email: input.contactEmail,
      p_quantity: input.quantity,
      p_actor_email: input.actorEmail,
    } as never,
  );

  if (result.error) throw new Error(result.error.message);

  return result.data as unknown as {
    id: string;
    quantity: number;
  };
}

export async function listSupabaseAnnualConferenceSponsorAllocations(editionId: string, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c)
    .from('annual_conference_sponsor_ticket_allocations')
    .select('*')
    .eq('edition_id', editionId)
    .order('created_at', { ascending: false });

  if (result.error) throw new Error(result.error.message);

  return result.data;
}

export type AnnualConferenceTicketEmailDeliveryStatus = 'queued' | 'sending' | 'accepted' | 'delivered' | 'failed';

export interface AnnualConferenceTicketEmailDelivery {
  id: string;
  order_id: string | null;
  kind: 'payment_receipt' | 'ticket_delivery' | 'ticket_bundle_delivery' | 'waitlist_notice' | 'complimentary_admission_delivery';
  recipient_name: string;
  recipient_email: string;
  status: AnnualConferenceTicketEmailDeliveryStatus;
  attempt_count: number;
  provider_email_id: string | null;
  last_error: string | null;
  next_attempt_at: string;
  failure_kind?: string | null;
  first_attempt_at?: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnnualConferenceTicketEmailDeliverySummary {
  queued: number;
  sending: number;
  accepted: number;
  delivered: number;
  failed: number;
}

export type AnnualConferenceTicketOrderStatus = 'pending_payment' | 'paid' | 'refunded' | 'expired' | 'cancelled';
export type AnnualConferenceTicketStatus = 'pending' | 'issued' | 'cancelled' | 'checked_in';

export interface AnnualConferenceTicketOrderSeat {
  id: string;
  order_seat_number: number | null;
  status: AnnualConferenceTicketStatus;
  issued_at: string | null;
  checked_in_at: string | null;
}

export interface PaystackOrderObservation {
  status: string | null;
  reason: string | null;
  checked_at: string | null;
  check_failed: boolean;
  initialization: 'rejected' | 'uncertain' | null;
}

export interface AnnualConferenceTicketOrderOverview {
  paystack_observation?: PaystackOrderObservation | null;
  payment_mode?: 'live' | 'test';
  id: string;
  purchaser_name: string;
  purchaser_email: string;
  tier_key: string;
  quantity: number;
  amount_minor: number;
  quoted_gross_amount_minor: number | null;
  amount_paid_minor: number | null;
  currency: string;
  status: AnnualConferenceTicketOrderStatus;
  payment_reference: string | null;
  paid_at: string | null;
  expires_at?: string | null;
  created_at: string;
  seats: AnnualConferenceTicketOrderSeat[];
  delivery_status: AnnualConferenceTicketEmailDeliveryStatus | null;
  refund_status: 'required' | 'processing' | 'refunded' | 'failed' | 'needs_attention' | null;
  refunded_seat_count: number;
}

type AnnualConferenceTicketOrderRow = Omit<AnnualConferenceTicketOrderOverview, 'seats' | 'delivery_status' | 'refund_status' | 'refunded_seat_count' | 'paystack_observation'>;

/**
 * Operator order reads deliberately omit QR hashes, email payloads, provider
 * metadata, and outbox leases. The drawer receives only what staff need to
 * resolve a purchase or understand its admission state.
 */
export async function listSupabaseAnnualConferenceTicketOrders(input: {
  editionId: string;
  page: number;
  pageSize: number;
  view?: 'paid' | 'attempts' | 'test' | 'all';
}, c?: Context): Promise<{ orders: AnnualConferenceTicketOrderOverview[]; total: number } | null> {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const from = (input.page - 1) * input.pageSize;
  const to = from + input.pageSize - 1;
  const client = getSupabaseAdminClient(c);
  let orderQuery = client
    .from('annual_conference_ticket_orders')
    .select('id, purchaser_name, purchaser_email, tier_key, quantity, amount_minor, quoted_gross_amount_minor, amount_paid_minor, currency, status, payment_reference, paid_at, expires_at, created_at, payment_mode', { count: 'exact' })
    .eq('edition_id', input.editionId);

  if (input.view === 'paid') {
    orderQuery = orderQuery.eq('payment_mode', 'live').or('status.in.(paid,refunded),paid_at.not.is.null');
  } else if (input.view === 'attempts') {
    orderQuery = orderQuery.eq('payment_mode', 'live').is('paid_at', null).not('status', 'in', '(paid,refunded)');
  } else if (input.view === 'test') {
    orderQuery = orderQuery.eq('payment_mode', 'test');
  }

  const orderResult = await orderQuery
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to);

  if (orderResult.error) throw new Error(orderResult.error.message);

  const orderRows = (orderResult.data ?? []) as unknown as AnnualConferenceTicketOrderRow[];
  const orderIds = orderRows.map((order) => order.id);

  if (!orderIds.length) return { orders: [], total: orderResult.count ?? 0 };

  const [seatsResult, deliveriesResult, refundsResult, attemptsResult, flexibleRefundsResult] = await Promise.all([
    client
      .from('annual_conference_tickets')
      .select('id, order_id, order_seat_number, status, issued_at, checked_in_at')
      .in('order_id', orderIds)
      .order('order_seat_number', { ascending: true }),
    client
      .from('annual_conference_ticket_email_outbox')
      .select('order_id, status, created_at')
      .in('order_id', orderIds)
      .order('created_at', { ascending: false }),
    client
      .from('annual_conference_ticket_refunds')
      .select('order_id, status')
      .in('order_id', orderIds),
    client
      .from('annual_conference_ticket_payment_attempts')
      .select('order_id, provider, initialization_failure, paystack_status, paystack_reason, paystack_checked_at, paystack_check_failed')
      .in('order_id', orderIds),
    client
      .from('annual_conference_flexible_ticket_refunds')
      .select('order_id')
      .in('order_id', orderIds)
      .eq('status', 'refunded'),
  ]);

  if (seatsResult.error) throw new Error(seatsResult.error.message);
  if (deliveriesResult.error) throw new Error(deliveriesResult.error.message);
  if (refundsResult.error) throw new Error(refundsResult.error.message);
  if (attemptsResult.error) throw new Error(attemptsResult.error.message);
  if (flexibleRefundsResult.error) throw new Error(flexibleRefundsResult.error.message);

  const seatsByOrder = new Map<string, AnnualConferenceTicketOrderSeat[]>();

  for (const seat of seatsResult.data ?? []) {
    const orderId = String(seat.order_id);
    const current = seatsByOrder.get(orderId) ?? [];

    current.push({
      id: String(seat.id),
      order_seat_number: typeof seat.order_seat_number === 'number' ? seat.order_seat_number : null,
      status: seat.status as AnnualConferenceTicketStatus,
      issued_at: seat.issued_at,
      checked_in_at: seat.checked_in_at,
    });
    seatsByOrder.set(orderId, current);
  }

  const deliveryStatusByOrder = new Map<string, AnnualConferenceTicketEmailDeliveryStatus>();

  for (const delivery of deliveriesResult.data ?? []) {
    const orderId = String(delivery.order_id);

    if (!deliveryStatusByOrder.has(orderId)) {
      deliveryStatusByOrder.set(orderId, delivery.status as AnnualConferenceTicketEmailDeliveryStatus);
    }
  }

  const refundStatusByOrder = new Map((refundsResult.data ?? []).map((refund) => [
    String(refund.order_id), refund.status as AnnualConferenceTicketOrderOverview['refund_status'],
  ]));

  const refundedSeatCounts = new Map<string, number>();

  for (const refund of (flexibleRefundsResult.data ?? []) as unknown as Array<{ order_id: string }>) {
    const orderId = String(refund.order_id);

    refundedSeatCounts.set(orderId, (refundedSeatCounts.get(orderId) ?? 0) + 1);
  }

  const attempts = (attemptsResult.data ?? []) as unknown as Array<{ order_id: string; provider: string; initialization_failure: 'rejected' | 'uncertain' | null; paystack_status: string | null; paystack_reason: string | null; paystack_checked_at: string | null; paystack_check_failed: boolean }>;
  const attemptsByOrder = new Map(attempts.filter((attempt) => attempt.provider === 'paystack').map((attempt) => [attempt.order_id, {
    status: attempt.paystack_status, reason: attempt.paystack_reason, checked_at: attempt.paystack_checked_at, check_failed: attempt.paystack_check_failed,
    initialization: attempt.initialization_failure,
  }]));

  return {
    orders: orderRows.map((order) => ({
      ...order,
      paystack_observation: attemptsByOrder.get(order.id) ?? null,
      seats: seatsByOrder.get(order.id) ?? [],
      delivery_status: deliveryStatusByOrder.get(order.id) ?? null,
      refund_status: refundStatusByOrder.get(order.id) ?? null,
      refunded_seat_count: refundedSeatCounts.get(order.id) ?? 0,
    })),
    total: orderResult.count ?? 0,
  };
}

export type AnnualConferenceBearerTicketCheckInOutcome = 'checked_in' | 'already_checked_in' | 'invalid';

export async function checkInSupabaseAnnualConferenceBearerTicket(input: {
  editionId: string;
  qrToken: string;
  checkedInByEmail: string;
}, c?: Context): Promise<{
  outcome: AnnualConferenceBearerTicketCheckInOutcome;
  ticket_id: string | null;
  order_id: string | null;
  order_seat_number: number | null;
} | null> {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'check_in_annual_conference_bearer_ticket' as never,
    {
      p_edition_id: input.editionId,
      p_qr_token: input.qrToken,
      p_checked_in_by_email: input.checkedInByEmail,
    } as never,
  );

  if (result.error) throw new Error(result.error.message);

  const row = Array.isArray(result.data) ? result.data[0] : null;

  if (!row) throw new Error('Ticket check-in did not return an outcome.');

  return row as {
    outcome: AnnualConferenceBearerTicketCheckInOutcome;
    ticket_id: string | null;
    order_id: string | null;
    order_seat_number: number | null;
  };
}

type AnnualConferenceTicketEmailDeliveryRow = AnnualConferenceTicketEmailDelivery & {
  payload?: unknown;
  idempotency_key?: unknown;
  claim_token?: unknown;
  claimed_until?: unknown;
  qr_token?: unknown;
  qr_token_hash?: unknown;
};

/**
 * The outbox can contain capabilities needed by the sender. Operator reads
 * must cross this boundary through an allowlist, including after an RPC call.
 */
export function ticketEmailDeliveryForOperator(row: AnnualConferenceTicketEmailDeliveryRow): AnnualConferenceTicketEmailDelivery {
  return {
    id: row.id,
    order_id: row.order_id,
    kind: row.kind,
    recipient_name: row.recipient_name,
    recipient_email: row.recipient_email,
    status: row.status,
    attempt_count: row.attempt_count,
    provider_email_id: row.provider_email_id,
    last_error: row.last_error,
    next_attempt_at: row.next_attempt_at,
    failure_kind: row.failure_kind,
    first_attempt_at: row.first_attempt_at,
    accepted_at: row.accepted_at,
    delivered_at: row.delivered_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function listSupabaseAnnualConferenceTicketEmailDeliveries(input: {
  editionId: string;
  page: number;
  pageSize: number;
  status?: AnnualConferenceTicketEmailDeliveryStatus;
  registrationId?: string;
  recipient?: string;
  excludeComplimentary?: boolean;
}, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const from = (input.page - 1) * input.pageSize;
  const to = from + input.pageSize - 1;
  let query = getSupabaseAdminClient(c)
    .from('annual_conference_ticket_email_outbox')
    // Never expose the email payload, idempotency key, QR capability, or claim lease.
    .select('id, order_id, kind, recipient_name, recipient_email, status, attempt_count, provider_email_id, last_error, next_attempt_at, failure_kind, first_attempt_at, accepted_at, delivered_at, created_at, updated_at', { count: 'exact' })
    .eq('edition_id', input.editionId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (input.excludeComplimentary) query = query.neq('kind', 'complimentary_admission_delivery');
  if (input.status) query = query.eq('status', input.status);
  if (input.registrationId) query = query.eq('registration_id', input.registrationId);
  if (input.recipient) query = query.ilike('recipient_email', input.recipient.replace(/[\\%_]/g, '\\$&'));

  const result = await query;

  if (result.error) throw new Error(result.error.message);

  return {
    deliveries: (result.data ?? []).map((delivery) => ticketEmailDeliveryForOperator(delivery as unknown as AnnualConferenceTicketEmailDeliveryRow)),
    total: result.count ?? 0,
  };
}

export async function getSupabaseAnnualConferenceTicketEmailDeliverySummary(
  editionId: string,
  c?: Context,
  excludeComplimentary = false,
): Promise<AnnualConferenceTicketEmailDeliverySummary | null> {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const client = getSupabaseAdminClient(c);
  const statuses: AnnualConferenceTicketEmailDeliveryStatus[] = ['queued', 'sending', 'accepted', 'delivered', 'failed'];
  const results = await Promise.all(statuses.map((status) => {
    let query = client.from('annual_conference_ticket_email_outbox')
      .select('id', { count: 'exact', head: true })
      .eq('edition_id', editionId)
      .eq('status', status);

    if (excludeComplimentary) query = query.neq('kind', 'complimentary_admission_delivery');

    return query;
  }));

  for (const result of results) {
    if (result.error) throw new Error(result.error.message);
  }

  return {
    queued: results[0]?.count ?? 0,
    sending: results[1]?.count ?? 0,
    accepted: results[2]?.count ?? 0,
    delivered: results[3]?.count ?? 0,
    failed: results[4]?.count ?? 0,
  };
}

export async function retrySupabaseAnnualConferenceTicketEmailDelivery(input: {
  editionId: string;
  deliveryId: string;
}, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const result = await getSupabaseAdminClient(c).rpc(
    'retry_annual_conference_ticket_email_outbox' as never,
    {
      p_edition_id: input.editionId,
      p_outbox_id: input.deliveryId,
    } as never,
  ) as unknown as {
    data: AnnualConferenceTicketEmailDeliveryRow | null;
    error: { message: string } | null;
  };

  if (result.error) throw new Error(result.error.message);

  if (!result.data) throw new Error('Ticket email retry did not return a delivery.');

  return ticketEmailDeliveryForOperator(result.data as unknown as AnnualConferenceTicketEmailDeliveryRow);
}

interface LivePaidTicketFinanceOrderRow {
  id: string;
  purchaser_name: string | null;
  quantity: number;
  ticket_amount_minor?: number | null;
  amount_minor?: number | null;
  currency?: string | null;
  payment_reference?: string | null;
  paid_at?: string | null;
  created_at: string;
  provider?: string | null;
}

export async function getSupabaseAnnualConferenceLiveTicketFinance(
  editionId: string,
  c?: Context,
): Promise<AnnualConferenceFinanceLiveTickets | null> {
  if (!isSupabaseRuntimeEnabled(c)) return null;

  const client = getSupabaseAdminClient(c);
  const rawOrders: LivePaidTicketFinanceOrderRow[] = [];
  let from = 0;

  while (true) {
    const page = await client.from('annual_conference_ticket_orders')
      .select('id, purchaser_name, quantity, ticket_amount_minor, amount_minor, currency, payment_reference, paid_at, created_at, provider')
      .eq('edition_id', editionId)
      .eq('status', 'paid')
      .eq('payment_mode', 'live')
      .order('paid_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .range(from, from + INVENTORY_PAGE_SIZE - 1);

    if (page.error) throw new Error(page.error.message);
    const rows = (page.data ?? []) as unknown as LivePaidTicketFinanceOrderRow[];

    rawOrders.push(...rows);
    if (rows.length < INVENTORY_PAGE_SIZE) break;
    from += INVENTORY_PAGE_SIZE;
  }

  const paidOrders = rawOrders.filter((row) => {
    const baseAmount = typeof row.ticket_amount_minor === 'number'
      ? row.ticket_amount_minor
      : typeof row.amount_minor === 'number'
        ? row.amount_minor
        : 0;
    const providerOk = !row.provider || row.provider.toLowerCase() === 'paystack';

    return providerOk && baseAmount > 0;
  });

  if (paidOrders.length === 0) return emptyLiveTicketFinance();

  const orderIds = paidOrders.map((row) => row.id);
  const refundedByOrder = new Map<string, number>();

  for (let start = 0; start < orderIds.length; start += REFUND_LOOKUP_CHUNK_SIZE) {
    const chunk = orderIds.slice(start, start + REFUND_LOOKUP_CHUNK_SIZE);
    let refundFrom = 0;

    while (true) {
      const refundPage = await client.from('annual_conference_flexible_ticket_refunds')
        .select('order_id, amount_minor')
        .in('order_id', chunk)
        .eq('status', 'refunded')
        .range(refundFrom, refundFrom + INVENTORY_PAGE_SIZE - 1);

      if (refundPage.error) throw new Error(refundPage.error.message);
      const refundRows = (refundPage.data ?? []) as unknown as FlexibleTicketRefundRow[];

      for (const refund of refundRows) {
        const current = refundedByOrder.get(refund.order_id) ?? 0;

        refundedByOrder.set(refund.order_id, current + Math.max(0, refund.amount_minor));
      }

      if (refundRows.length < INVENTORY_PAGE_SIZE) break;
      refundFrom += INVENTORY_PAGE_SIZE;
    }
  }

  const sales: AnnualConferenceFinanceTicketSale[] = [];
  const dailyMap = new Map<string, { orders_count: number; tickets_count: number; amount_minor: number }>();
  let paidOrdersCount = 0;
  let paidTicketsCount = 0;
  let ticketProceedsMinor = 0;
  let refundedMinorTotal = 0;
  let lastPaidAt: string | null = null;

  for (const row of paidOrders) {
    const ticketAmountMinor = Math.max(
      0,
      typeof row.ticket_amount_minor === 'number'
        ? row.ticket_amount_minor
        : typeof row.amount_minor === 'number'
          ? row.amount_minor
          : 0,
    );
    const refundedMinor = Math.min(ticketAmountMinor, refundedByOrder.get(row.id) ?? 0);
    const netAmountMinor = Math.max(0, ticketAmountMinor - refundedMinor);
    const paidAt = row.paid_at ?? row.created_at;

    refundedMinorTotal += refundedMinor;
    if (netAmountMinor <= 0) continue;

    paidOrdersCount += 1;
    paidTicketsCount += Math.max(0, Number(row.quantity) || 0);
    ticketProceedsMinor += netAmountMinor;
    if (!lastPaidAt || paidAt > lastPaidAt) lastPaidAt = paidAt;

    const dateKey = accraDateKey(paidAt);
    const bucket = dailyMap.get(dateKey) ?? { orders_count: 0, tickets_count: 0, amount_minor: 0 };

    bucket.orders_count += 1;
    bucket.tickets_count += Math.max(0, Number(row.quantity) || 0);
    bucket.amount_minor += netAmountMinor;
    dailyMap.set(dateKey, bucket);

    sales.push({
      id: row.id,
      purchaser_name: row.purchaser_name?.trim() || 'Website buyer',
      quantity: Math.max(0, Number(row.quantity) || 0),
      ticket_amount_minor: ticketAmountMinor,
      refunded_minor: refundedMinor,
      net_amount_minor: netAmountMinor,
      currency: ANNUAL_CONFERENCE_FINANCE_CURRENCY,
      payment_reference: row.payment_reference ?? null,
      paid_at: paidAt,
    });
  }

  sales.sort((a, b) => b.paid_at.localeCompare(a.paid_at));

  let runningCumulative = 0;
  const dailySeries: AnnualConferenceFinanceTicketDailyPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, point]) => {
      runningCumulative += point.amount_minor;

      return {
        date,
        orders_count: point.orders_count,
        tickets_count: point.tickets_count,
        amount_minor: point.amount_minor,
        cumulative_amount_minor: runningCumulative,
      };
    });

  return {
    paid_orders_count: paidOrdersCount,
    paid_tickets_count: paidTicketsCount,
    ticket_proceeds_minor: ticketProceedsMinor,
    refunded_minor: refundedMinorTotal,
    average_order_minor: paidOrdersCount > 0 ? Math.round(ticketProceedsMinor / paidOrdersCount) : 0,
    last_paid_at: lastPaidAt,
    daily_series: dailySeries,
    recent_orders: sales.slice(0, 50),
  };
}
