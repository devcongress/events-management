import { z } from 'zod';

const amount = z.number().int().nonnegative();
const count = z.number().int().positive();
const timestamp = z.string().datetime({ offset: true });

export const CUSTOM_REFERRAL_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,63}$/;
const GENERATED_REFERRAL_CODE_PATTERN = /^(?:[0-9A-F]{6}-){3}[0-9A-F]{6}$/;

export function normalizeCustomReferralCode(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidCustomReferralCode(value: string): boolean {
  const normalized = normalizeCustomReferralCode(value);

  return CUSTOM_REFERRAL_CODE_PATTERN.test(normalized)
    && normalized.replaceAll('-', '').length >= 3;
}

export const referralBatchInput = z.object({
  referrer: z.string().trim().min(1).max(120),
  discount_percent: count.max(100),
  seats_per_code: count.max(100),
  code_count: count.max(500),
  max_uses_per_code: count.max(500).optional().default(1),
  custom_codes: z.array(
    z.string().trim().min(3).max(64).transform(normalizeCustomReferralCode)
      .refine(isValidCustomReferralCode, 'Use 3 to 64 letters, numbers, or hyphens for every custom coupon code.'),
  ).min(1).max(500).nullable().optional(),
  expires_at: timestamp.nullable(),
  request_key: z.uuid(),
}).strict().superRefine((value, context) => {
  if (value.max_uses_per_code > 1 && value.code_count !== 1) {
    context.addIssue({
      code: 'custom',
      path: ['max_uses_per_code'],
      message: 'Shared multi-use batches use 1 code with up to 500 uses.',
    });
  }

  if (!value.custom_codes) return;

  if (value.custom_codes.length !== value.code_count) {
    context.addIssue({
      code: 'custom',
      path: ['custom_codes'],
      message: 'Enter one custom coupon code for each code in the batch.',
    });
  }

  const seen = new Set<string>();

  for (const code of value.custom_codes) {
    const key = code.replaceAll('-', '');

    if (seen.has(key)) {
      context.addIssue({
        code: 'custom',
        path: ['custom_codes'],
        message: 'Each custom coupon code in the batch must be unique.',
      });
      break;
    }

    seen.add(key);
  }
});

const referralCodeString = z.string().refine(
  (code) => GENERATED_REFERRAL_CODE_PATTERN.test(code) || isValidCustomReferralCode(code),
  'Invalid referral code format.',
);

const referralRedemptionState = z.enum(['pending', 'paid', 'issued_free', 'expired', 'failed', 'refund_required', 'refunded']);

export const referralCodeRedemption = z.object({
  id: z.uuid(),
  buyer_name: z.string(),
  buyer_email: z.string(),
  attendees: z.array(z.object({ name: z.string(), email: z.string() })),
  state: referralRedemptionState,
  ticket_amount_minor: amount,
  created_at: timestamp,
});

export const referralBatchCodes = z.object({
  id: z.uuid(),
  max_uses_per_code: count.optional().default(1),
  codes: z.array(referralCodeString).min(1).max(500),
  items: z.array(z.object({
    code: referralCodeString,
    position: count,
    max_uses: count,
    redeemed_count: amount,
    pending_count: amount,
    redemptions: z.array(referralCodeRedemption),
  })).optional(),
});

export const referralBatchList = z.object({
  total: amount,
  batches: z.array(z.object({
    id: z.uuid(),
    referrer: z.string(),
    discount_percent: count,
    code_count: count,
    max_uses_per_code: count.optional().default(1),
    seats_per_code: count,
    expires_at: timestamp.nullable(),
    created_at: timestamp,
    paused: z.boolean().default(false),
    redeemed_codes: amount,
    tickets_issued: amount,
    revenue_minor: amount,
  })),
});

export const referralBatchPauseInput = z.object({
  paused: z.boolean(),
}).strict();

export const referralBatchPauseResult = z.object({
  id: z.uuid(),
  paused: z.boolean(),
});

export const referralBatchRemoveResult = z.object({
  id: z.uuid(),
  deleted_at: timestamp,
});

export const referralBatchReport = z.object({
  total: amount,
  redemptions: z.array(z.object({
    id: z.uuid(),
    buyer_name: z.string(),
    buyer_email: z.string(),
    code_hint: z.string(),
    attendees: z.array(z.object({ name: z.string(), email: z.string() })),
    state: z.enum(['pending', 'paid', 'issued_free', 'expired', 'failed', 'refund_required', 'refunded']),
    ticket_amount_minor: amount,
    created_at: timestamp,
  })),
});

export type ReferralBatchInput = z.infer<typeof referralBatchInput>;
export type ReferralBatchCodes = z.infer<typeof referralBatchCodes>;
export type ReferralBatchList = z.infer<typeof referralBatchList>;
export type ReferralBatchReport = z.infer<typeof referralBatchReport>;
