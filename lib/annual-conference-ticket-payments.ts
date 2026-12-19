import { PaystackInitializationError } from './paystack-initialization-error';
import crypto from 'node:crypto';
import { z } from 'zod';

export type AnnualConferencePaymentProvider = 'paystack';
export type AnnualConferencePaymentFeeMode = 'merchant_absorbs' | 'paystack_pass_fees';

export type AnnualConferencePaymentConfiguration = {
  enabled: boolean;
  provider: AnnualConferencePaymentProvider | null;
  secretKey: string | null;
  feeMode: AnnualConferencePaymentFeeMode;
};

const paystackWebhookSchema = z.object({
  event: z.string().trim().min(1).max(120),
  data: z.object({
    id: z.union([z.string(), z.number().int().nonnegative()]),
    reference: z.string().trim().min(1).max(200),
    amount: z.number().int().nonnegative(),
    fees: z.number().int().nonnegative().nullable().optional(),
    requested_amount: z.number().int().nonnegative().nullable().optional(),
    currency: z.string().trim().length(3),
    status: z.string().trim().min(1).max(80),
    domain: z.enum(['test', 'live']).optional(),
    gateway_response: z.unknown().optional(),
    gateway_response_code: z.unknown().optional(),
    metadata: z.object({ order_id: z.string().uuid().optional() }).passthrough().optional(),
  }).passthrough(),
}).passthrough();

const paystackTransactionSchema = paystackWebhookSchema.extend({
  data: paystackWebhookSchema.shape.data.omit({ metadata: true }),
});

const paystackInitializationSchema = z.object({
  status: z.literal(true),
  data: z.object({ authorization_url: z.string().url(), reference: z.string() }),
});

function enabledFlag(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

function paymentFeeMode(value: string | undefined): AnnualConferencePaymentFeeMode | null {
  const normalized = value?.trim().toLowerCase() || 'merchant_absorbs';

  return normalized === 'merchant_absorbs' || normalized === 'paystack_pass_fees' ? normalized : null;
}

export function annualConferencePaymentConfiguration(env: Record<string, string | undefined>): AnnualConferencePaymentConfiguration {
  const provider = env.DEVCON26_PAYMENT_PROVIDER?.trim().toLowerCase();
  const secretKey = env.PAYSTACK_SECRET_KEY?.trim() || null;
  const feeMode = paymentFeeMode(env.DEVCON26_PAYSTACK_FEE_MODE);

  if (provider !== 'paystack' || !enabledFlag(env.DEVCON26_PAYMENTS_ENABLED)
    || !secretKey?.startsWith('sk_live_') || secretKey.length <= 8 || !feeMode) {
    return { enabled: false, provider: null, secretKey: null, feeMode: 'merchant_absorbs' };
  }

  return { enabled: true, provider: 'paystack', secretKey, feeMode };
}

function signatureMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;

  const providedBytes = Buffer.from(provided.trim(), 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');

  return providedBytes.length === expectedBytes.length && crypto.timingSafeEqual(providedBytes, expectedBytes);
}

export function verifyPaystackWebhookSignature(rawBody: string, signature: string | null, secretKey: string): boolean {
  const expected = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');

  return signatureMatches(signature, expected);
}

export type VerifiedPaystackCharge = {
  provider: 'paystack';
  paymentReference: string;
};

export type VerifiedPaystackTransaction = {
  provider: 'paystack';
  providerEventId: string;
  eventType: 'charge.success';
  paymentReference: string;
  amountMinor: number;
  providerFeeMinor: number | null;
  requestedAmountMinor: number | null;
  currency: string;
  facts: Record<string, string | number>;
};

export type PaystackLiveTransactionStatus =
  | { status: 'success'; charge: VerifiedPaystackTransaction }
  | { status: 'pending' | 'failed' };

export function parseVerifiedPaystackCharge(rawBody: string): VerifiedPaystackCharge | null {
  const parsed = (() => {
    try {
      return JSON.parse(rawBody);
    } catch {
      return null;
    }
  })();
  const payload = paystackWebhookSchema.safeParse(parsed);

  if (!payload.success || payload.data.event !== 'charge.success' || payload.data.data.status !== 'success') return null;

  return {
    provider: 'paystack',
    paymentReference: payload.data.data.reference,
  };
}

export type PaystackObservation = { status: string; reason: string | null };

function paystackObservation(transaction: z.infer<typeof paystackTransactionSchema>['data']): PaystackObservation {
  const allowedStatuses = ['success', 'failed', 'abandoned', 'reversed', 'pending', 'ongoing', 'processing', 'queued'];
  const allowedReasons = ['Successful', 'Approved', 'Declined', 'Insufficient Funds', 'Insufficient funds', 'Transaction declined', 'Transaction failed', 'Pending'];
  const reasonsByCode: Record<string, string> = {
    cvv_verification_failed: 'Card security code verification failed', invalid_merchant: 'Merchant configuration issue',
    processing_error: 'Payment processing error', expired_card: 'Card expired', insufficient_funds: 'Insufficient funds',
    do_not_honor: 'Bank declined the payment', transaction_timeout: 'Payment timed out',
    bank_unavailable: 'Bank unavailable', customer_cancellation: 'Customer cancelled payment',
  };
  const code = transaction.gateway_response_code;
  const codeReason = typeof code === 'string' && Object.hasOwn(reasonsByCode, code) ? reasonsByCode[code] : undefined;
  const reason = typeof transaction.gateway_response === 'string' && allowedReasons.includes(transaction.gateway_response.trim())
    ? transaction.gateway_response.trim() : null;

  return { status: allowedStatuses.includes(transaction.status) ? transaction.status : 'other', reason: codeReason ?? reason };
}

async function readPaystackTransaction(input: {
  secretKey: string;
  paymentReference: string;
  fetcher?: typeof fetch;
}) {
  const response = await (input.fetcher ?? fetch)(`https://api.paystack.co/transaction/verify/${encodeURIComponent(input.paymentReference)}`, {
    headers: { Authorization: `Bearer ${input.secretKey}` },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const responsePayload = response ? await response.json().catch(() => null) : null;
  const parsed = paystackTransactionSchema.safeParse({ event: 'charge.success', data: responsePayload?.data });

  if (!response?.ok || responsePayload?.status !== true || !parsed.success || parsed.data.data.reference !== input.paymentReference) {
    throw new Error('Paystack could not verify payment.');
  }

  return parsed.data.data;
}

export async function inspectPaystackLiveTransaction(input: {
  secretKey: string;
  paymentReference: string;
  fetcher?: typeof fetch;
  onObservation?: (observation: PaystackObservation) => Promise<void>;
}): Promise<PaystackLiveTransactionStatus> {
  if (!input.secretKey.startsWith('sk_live_') || input.secretKey.length <= 8) {
    throw new Error('Live payment configuration is invalid.');
  }

  const transaction = await readPaystackTransaction(input);

  if (transaction.domain !== 'live') {
    throw new Error('Paystack could not verify payment.');
  }

  await input.onObservation?.(paystackObservation(transaction));

  if (transaction.status !== 'success') {
    return { status: ['failed', 'abandoned', 'reversed'].includes(transaction.status) ? 'failed' : 'pending' };
  }

  return { status: 'success', charge: {
    provider: 'paystack',
    providerEventId: `charge:${transaction.id}`,
    eventType: 'charge.success',
    paymentReference: transaction.reference,
    amountMinor: transaction.amount,
    providerFeeMinor: transaction.fees ?? null,
    requestedAmountMinor: transaction.requested_amount ?? null,
    currency: transaction.currency.toUpperCase(),
    facts: {
      id: String(transaction.id),
      amount: transaction.amount,
      ...(transaction.fees === null || transaction.fees === undefined ? {} : { fees: transaction.fees }),
      ...(transaction.requested_amount === null || transaction.requested_amount === undefined ? {} : { requested_amount: transaction.requested_amount }),
      currency: transaction.currency.toUpperCase(),
      status: transaction.status,
      domain: transaction.domain,
    },
  } };
}

export async function verifyPaystackTransaction(input: {
  secretKey: string;
  paymentReference: string;
  fetcher?: typeof fetch;
}): Promise<VerifiedPaystackTransaction> {
  const result = await inspectPaystackLiveTransaction(input);

  if (result.status !== 'success') throw new Error('Paystack could not verify payment.');

  return result.charge;
}

export async function readPaystackTestTransaction(input: {
  secretKey: string;
  paymentReference: string;
  fetcher?: typeof fetch;
  onObservation?: (observation: PaystackObservation) => Promise<void>;
}) {
  if (!input.secretKey.startsWith('sk_test_')) throw new Error('Test payment configuration is invalid.');
  const transaction = await readPaystackTransaction(input);

  if (transaction.domain !== 'test') throw new Error('Test payment verification is invalid.');
  await input.onObservation?.(paystackObservation(transaction));

  return {
    status: transaction.status === 'success' ? 'verified' as const
      : ['failed', 'abandoned'].includes(transaction.status) ? 'failed' as const : 'pending' as const,
    providerEventId: `charge:${transaction.id}`,
    paymentReference: transaction.reference,
    amountMinor: transaction.amount,
    currency: transaction.currency.toUpperCase(),
  };
}

export function isPaystackCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);

    return url.protocol === 'https:' && url.hostname === 'checkout.paystack.com'
      && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

export function paystackReferenceForTicketOrder(orderId: string): string {
  return `devcon26_${orderId.replaceAll('-', '')}`;
}

export async function createPaystackHostedCheckout(input: {
  secretKey: string;
  orderId: string;
  purchaserEmail: string;
  amountMinor: number;
  callbackUrl: string;
  paymentReference?: string;
  metadata?: Record<string, unknown>;
  fetcher?: typeof fetch;
}): Promise<{ authorizationUrl: string; paymentReference: string }> {
  const reference = input.paymentReference ?? paystackReferenceForTicketOrder(input.orderId);
  const response = await (input.fetcher ?? fetch)('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: input.purchaserEmail,
      amount: input.amountMinor,
      currency: 'GHS',
      reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata ?? { order_id: input.orderId },
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);

  const payload = response ? await response.json().catch(() => null) : null;
  const parsed = payload ? paystackInitializationSchema.safeParse(payload) : null;
  const definitelyRejected = Boolean(response && [400, 401, 403, 422].includes(response.status)
    && payload?.status === false && ['invalid_email', 'invalid_amount', 'invalid_key'].includes(payload?.code));

  if (!response?.ok || !parsed?.success || parsed.data.data.reference !== reference || !isPaystackCheckoutUrl(parsed.data.data.authorization_url)) {
    throw new PaystackInitializationError(definitelyRejected);
  }

  return { authorizationUrl: parsed.data.data.authorization_url, paymentReference: reference };
}
