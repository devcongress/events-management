import { z } from 'zod';

const amount = z.number().int().nonnegative();
const count = z.number().int().positive();
const timestamp = z.string().datetime({ offset: true });

export const referralBatchInput = z.object({
  referrer: z.string().trim().min(1).max(120),
  discount_percent: count.max(100),
  seats_per_code: count.max(100),
  code_count: count.max(500),
  expires_at: timestamp.nullable(),
  request_key: z.uuid(),
}).strict();

export const referralBatchCodes = z.object({
  id: z.uuid(),
  codes: z.array(z.string().regex(/^(?:[0-9A-F]{6}-){3}[0-9A-F]{6}$/)).min(1).max(500),
});

export const referralBatchList = z.object({
  total: amount,
  batches: z.array(z.object({
    id: z.uuid(),
    referrer: z.string(),
    discount_percent: count,
    code_count: count,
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
