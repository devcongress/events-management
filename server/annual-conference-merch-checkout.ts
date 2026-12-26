import crypto from 'node:crypto';
import type { Context } from 'hono';
import {
  type MerchOrderItemResponse,
  type MerchPaymentMode,
  type OrganizerMerchOrderResponse,
  type PublicMerchOrderReceiptResponse,
  type StoredMerchOrder,
  type StoredMerchOrderItem,
} from '@/lib/annual-conference-website-merch';
import {
  inspectPaystackLiveTransaction,
  readPaystackTestTransaction,
} from '@/lib/annual-conference-ticket-payments';
import { sendResendAttachedEmail } from '@/lib/email/resend';
import { EMAIL_SENDERS } from '@/lib/email/scenarios';
import { managedPaymentSecret } from '@/lib/managed-conference-checkout';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { createAnnualConferenceWebsiteMerchRepository } from '@/server/annual-conference-website-merch-repository';
import { envValue } from '@/server/env';
import type { AppBindings } from '@/server/http/app-bindings';
import { managedPaymentEnvironment } from '@/server/managed-conference-checkout';
import { dispatchTelegramMerchPaidInBackground } from '@/server/telegram-purchase-notifications';

const DEFAULT_PROCESSING_FEE_RATE_BASIS_POINTS = 195;
const PICKUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatGhsFromMinor(minor: number): string {
  return `GHS ${(minor / 100).toFixed(2)}`;
}

export function generateMerchPaymentReference(mode: MerchPaymentMode): string {
  return `devcon26-merch-${mode}-${crypto.randomBytes(16).toString('hex')}`;
}

export function generateMerchPickupCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';

  for (let i = 0; i < 6; i += 1) {
    code += PICKUP_CODE_ALPHABET[bytes[i]! % PICKUP_CODE_ALPHABET.length];
  }

  return `DC26-M-${code}`;
}

export async function resolveMerchPaymentSettings(
  c: Context<AppBindings>,
  editionId: string,
): Promise<{
  paymentMode: MerchPaymentMode;
  processingFeeRateBasisPoints: number;
  secretKey: string | null;
}> {
  const environment = managedPaymentEnvironment(c);
  const liveSecret = managedPaymentSecret(environment, 'live');
  let paymentMode: MerchPaymentMode = liveSecret ? 'live' : 'test';
  let processingFeeRateBasisPoints = DEFAULT_PROCESSING_FEE_RATE_BASIS_POINTS;

  if (isSupabaseRuntimeEnabled(c)) {
    try {
      const supabase = getSupabaseAdminClient(c);
      const { data } = await supabase
        .from('annual_conference_ticketing_settings')
        .select('payment_mode, processing_fee_rate_basis_points')
        .eq('edition_id', editionId)
        .maybeSingle() as {
          data: {
            payment_mode?: string | null;
            processing_fee_rate_basis_points?: number | null;
          } | null;
        };

      if (data?.payment_mode === 'live' || data?.payment_mode === 'test') {
        paymentMode = data.payment_mode;
      }
      if (
        typeof data?.processing_fee_rate_basis_points === 'number'
        && Number.isInteger(data.processing_fee_rate_basis_points)
        && data.processing_fee_rate_basis_points >= 1
        && data.processing_fee_rate_basis_points < 10_000
      ) {
        processingFeeRateBasisPoints = data.processing_fee_rate_basis_points;
      }
    } catch {
      // Fall back to environment-derived mode and default fee rate when settings table is unavailable.
    }
  }

  const secretKey = managedPaymentSecret(environment, paymentMode);

  return {
    paymentMode,
    processingFeeRateBasisPoints,
    secretKey,
  };
}

export function projectMerchOrderItems(items: StoredMerchOrderItem[]): MerchOrderItemResponse[] {
  return items.map((item) => ({
    item_id: item.item_id,
    item_name: item.item_name,
    kind: item.kind,
    size: item.size,
    quantity: item.quantity,
    unit_price_minor: item.unit_price_minor,
    line_total_minor: item.line_total_minor,
  }));
}

export function projectPublicMerchReceipt(
  order: StoredMerchOrder,
  items: StoredMerchOrderItem[],
): PublicMerchOrderReceiptResponse {
  return {
    status: order.status,
    reference: order.reference,
    pickup_code: order.pickup_code,
    payment_mode: order.payment_mode,
    fulfillment_method: order.fulfillment_method === 'courier' ? 'courier' : 'pickup',
    buyer_name: order.buyer_name,
    buyer_email: order.buyer_email,
    buyer_phone: order.buyer_phone,
    subtotal_minor: order.subtotal_minor,
    processing_fee_minor: order.processing_fee_minor,
    total_minor: order.total_minor,
    currency: order.currency,
    paid_at: order.paid_at,
    email_sent: Boolean(order.confirmation_email_sent_at),
    items: projectMerchOrderItems(items),
  };
}

export function projectOrganizerMerchOrder(
  order: StoredMerchOrder,
  items: StoredMerchOrderItem[],
): OrganizerMerchOrderResponse {
  return {
    id: order.id,
    reference: order.reference,
    pickupCode: order.pickup_code,
    paymentMode: order.payment_mode,
    status: order.status,
    fulfillmentMethod: order.fulfillment_method === 'courier' ? 'courier' : 'pickup',
    buyerName: order.buyer_name,
    buyerEmail: order.buyer_email,
    buyerPhone: order.buyer_phone,
    subtotalMinor: order.subtotal_minor,
    processingFeeMinor: order.processing_fee_minor,
    totalMinor: order.total_minor,
    currency: order.currency,
    paidAt: order.paid_at,
    confirmationEmailSentAt: order.confirmation_email_sent_at,
    fulfilledAt: order.fulfilled_at,
    fulfilledBy: order.fulfilled_by,
    createdAt: order.created_at,
    items: projectMerchOrderItems(items),
  };
}

function buildMerchConfirmationEmail(order: StoredMerchOrder, items: StoredMerchOrderItem[]) {
  const modePrefix = order.payment_mode === 'test' ? '[TEST] ' : '';
  const subject = `${modePrefix}Your DevCon26 merch order (${order.pickup_code})`;
  const itemLinesHtml = items
    .map((item) => {
      const sizeLabel = item.size ? ` · Size ${escapeHtml(item.size)}` : '';

      return `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #e6e2d8;color:#1f2428;font-size:14px;">
          <strong>${escapeHtml(item.item_name)}</strong>${sizeLabel} &times; ${item.quantity}
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #e6e2d8;color:#1f2428;font-size:14px;text-align:right;white-space:nowrap;">
          ${formatGhsFromMinor(item.line_total_minor)}
        </td>
      </tr>`;
    })
    .join('');

  const itemLinesText = items
    .map((item) => {
      const sizeLabel = item.size ? ` (Size ${item.size})` : '';

      return `- ${item.item_name}${sizeLabel} x${item.quantity}: ${formatGhsFromMinor(item.line_total_minor)}`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f7f5f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f2428;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e6e2d8;border-radius:12px;padding:28px;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#667782;">DevCon26 Accra · Merch Order</p>
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.25;color:#1f2428;">Payment confirmed</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#3d4850;">
        Hi ${escapeHtml(order.buyer_name)}, thank you for ordering DevCon26 merch. Bring your pickup code below to the merch desk at DevCon26 Accra to collect your items.
      </p>

      <div style="margin:0 0 22px;padding:16px;background:#f5f3ee;border:1px solid #dfd9cc;border-radius:8px;text-align:center;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#667782;margin-bottom:6px;">Pickup Code</div>
        <div style="font-size:24px;font-weight:800;letter-spacing:0.08em;color:#1f2428;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(order.pickup_code)}</div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
        <tbody>
          ${itemLinesHtml}
          <tr>
            <td style="padding:10px 0 4px;color:#53626c;font-size:13px;">Subtotal</td>
            <td style="padding:10px 0 4px;color:#53626c;font-size:13px;text-align:right;">${formatGhsFromMinor(order.subtotal_minor)}</td>
          </tr>
          <tr>
            <td style="padding:4px 0;color:#53626c;font-size:13px;">Processing fee</td>
            <td style="padding:4px 0;color:#53626c;font-size:13px;text-align:right;">${formatGhsFromMinor(order.processing_fee_minor)}</td>
          </tr>
          <tr>
            <td style="padding:10px 0 0;color:#1f2428;font-size:15px;font-weight:700;">Total paid</td>
            <td style="padding:10px 0 0;color:#1f2428;font-size:15px;font-weight:700;text-align:right;">${formatGhsFromMinor(order.total_minor)}</td>
          </tr>
        </tbody>
      </table>

      <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#667782;">
        Reference: ${escapeHtml(order.reference)}<br />
        Phone on order: ${escapeHtml(order.buyer_phone)}
      </p>
    </div>
  </body>
</html>`;

  const text = [
    `DevCon26 Accra — Merch Order Confirmed`,
    ``,
    `Hi ${order.buyer_name},`,
    `Thank you for ordering DevCon26 merch. Show your pickup code at the DevCon26 merch desk to collect your items.`,
    ``,
    `Pickup Code: ${order.pickup_code}`,
    ``,
    `Items:`,
    itemLinesText,
    ``,
    `Subtotal: ${formatGhsFromMinor(order.subtotal_minor)}`,
    `Processing fee: ${formatGhsFromMinor(order.processing_fee_minor)}`,
    `Total paid: ${formatGhsFromMinor(order.total_minor)}`,
    ``,
    `Reference: ${order.reference}`,
    `Phone: ${order.buyer_phone}`,
  ].join('\n');

  return { subject, html, text };
}

async function sendMerchConfirmationEmailBestEffort(
  c: Context<AppBindings>,
  order: StoredMerchOrder,
  items: StoredMerchOrderItem[],
): Promise<boolean> {
  if (order.confirmation_email_sent_at) return true;

  const apiKey = envValue('RESEND_API_KEY', c)?.trim();

  if (!apiKey) return false;

  try {
    const content = buildMerchConfirmationEmail(order, items);

    await sendResendAttachedEmail({
      apiKey,
      idempotencyKey: `devcon26-merch-order-${order.id}`,
      email: {
        from: EMAIL_SENDERS.events.from,
        to: [order.buyer_email],
        subject: content.subject,
        html: content.html,
        text: content.text,
      },
    });

    const sentAt = new Date().toISOString();
    const repository = createAnnualConferenceWebsiteMerchRepository(c);

    await repository.markConfirmationEmailSent(order.id, sentAt);

    return true;
  } catch (error) {
    console.error(JSON.stringify({
      event: 'devcon26_merch_confirmation_email_failed',
      order_id: order.id,
      error: error instanceof Error ? error.message : 'unknown',
    }));

    return false;
  }
}

export async function confirmMerchOrderPayment(
  c: Context<AppBindings>,
  reference: string,
): Promise<PublicMerchOrderReceiptResponse | null> {
  const repository = createAnnualConferenceWebsiteMerchRepository(c);
  const found = await repository.getOrderByReference(reference);

  if (!found) return null;

  if (found.order.status === 'paid') {
    if (!found.order.confirmation_email_sent_at) {
      const sent = await sendMerchConfirmationEmailBestEffort(c, found.order, found.items);

      if (sent) {
        const reloaded = await repository.getOrderByReference(reference);

        if (reloaded) return projectPublicMerchReceipt(reloaded.order, reloaded.items);
      }
    }

    return projectPublicMerchReceipt(found.order, found.items);
  }

  const secretKey = managedPaymentSecret(managedPaymentEnvironment(c), found.order.payment_mode);

  if (!secretKey) {
    throw new Error('Payment credentials unavailable.');
  }

  let verifiedStatus: 'success' | 'pending' | 'failed' = 'pending';
  let transactionId: string | null = null;
  let amountMinor = 0;
  let currency = '';

  if (found.order.payment_mode === 'test') {
    const payment = await readPaystackTestTransaction({
      secretKey,
      paymentReference: reference,
    });

    if (payment.status === 'verified') {
      verifiedStatus = 'success';
      transactionId = payment.providerEventId;
      amountMinor = payment.amountMinor;
      currency = payment.currency;
    } else if (payment.status === 'failed') {
      verifiedStatus = 'failed';
    }
  } else {
    const payment = await inspectPaystackLiveTransaction({
      secretKey,
      paymentReference: reference,
    });

    if (payment.status === 'success') {
      verifiedStatus = 'success';
      transactionId = payment.charge.providerEventId;
      amountMinor = payment.charge.amountMinor;
      currency = payment.charge.currency;
    } else if (payment.status === 'failed') {
      verifiedStatus = 'failed';
    }
  }

  if (verifiedStatus === 'failed') {
    const failedOrder = await repository.markOrderFailed(found.order.id);

    return projectPublicMerchReceipt(failedOrder, found.items);
  }

  if (verifiedStatus !== 'success') {
    return projectPublicMerchReceipt(found.order, found.items);
  }

  if (currency !== 'GHS' || amountMinor !== found.order.total_minor) {
    throw new Error('Payment amount or currency mismatch.');
  }

  const paidAt = new Date().toISOString();
  const { order: paidOrder, newlyPaid } = await repository.markOrderPaid(
    found.order.id,
    transactionId ?? `charge:${reference}`,
    paidAt,
  );

  if (newlyPaid) {
    await dispatchTelegramMerchPaidInBackground(c, {
      pickupCode: paidOrder.pickup_code,
      paymentMode: paidOrder.payment_mode,
      fulfillmentMethod: paidOrder.fulfillment_method === 'courier' ? 'courier' : 'pickup',
      subtotalMinor: paidOrder.subtotal_minor,
      totalMinor: paidOrder.total_minor,
      occurredAt: paidOrder.paid_at ?? paidAt,
      items: found.items,
    });
  }

  const emailSent = await sendMerchConfirmationEmailBestEffort(c, paidOrder, found.items);
  const finalOrder: StoredMerchOrder = emailSent && !paidOrder.confirmation_email_sent_at
    ? { ...paidOrder, confirmation_email_sent_at: new Date().toISOString() }
    : paidOrder;

  return projectPublicMerchReceipt(finalOrder, found.items);
}
