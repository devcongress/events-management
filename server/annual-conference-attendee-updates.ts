import crypto from 'node:crypto';
import type { Context } from 'hono';
import { z } from 'zod';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { readResendEmailQuota, sendResendEmailBatch } from '@/lib/email/resend';
import { getEmailDeliveryHealth, getEmailOutboxSummary, recordResendEmailHealth } from '@/lib/email/delivery-health';
import { blastTransactionalReserve } from '@/lib/email/blast-capacity';
import { envValue } from '@/server/env';

const deliverySchema = z.object({
  id: z.string().uuid(), recipient_name: z.string(), recipient_email: z.string().email(),
  subject: z.string(), body: z.string(), first_attempt_at: z.string(), claimed_until: z.string(),
  audience_scope: z.enum(['attendees', 'all_community']).optional(),
});

const BATCH_SIZE = 50;
const MAX_BATCHES_PER_RUN = 4;

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

export async function retryAnnualConferenceAttendeeUpdates(c: Context) {
  const apiKey = envValue('RESEND_API_KEY', c)?.trim();
  const quotaKey = envValue('RESEND_BROADCASTS_API_KEY', c)?.trim() || apiKey;
  const from = envValue('DEVCON26_ADMISSION_EMAIL_FROM', c)?.trim();
  const replyTo = envValue('DEVCON26_ADMISSION_EMAIL_REPLY_TO', c)?.trim();
  const enabled = envValue('DEVCON26_ADMISSION_EMAILS_ENABLED', c)?.trim() === 'true';

  if (!enabled || !apiKey || !quotaKey || !from || !replyTo) {
    console.warn(JSON.stringify({
      event: 'conference_attendee_updates_unconfigured',
      enabled,
      has_api_key: Boolean(apiKey),
      has_from: Boolean(from),
      has_reply_to: Boolean(replyTo),
    }));

    return { configured: false, accepted: 0 };
  }

  const [usage, health, outbox] = await Promise.all([
    readResendEmailQuota({ apiKey: quotaKey }),
    getEmailDeliveryHealth(c).catch(() => null),
    getEmailOutboxSummary(c),
  ]);
  const client = getSupabaseAdminClient(c);
  const admission = await client.from('annual_conference_ticket_email_outbox').select('id', { count: 'exact', head: true }).in('status', ['queued', 'sending', 'failed']).neq('next_attempt_at', 'infinity');

  if (!outbox || admission.error || admission.count === null) {
    console.warn(JSON.stringify({ event: 'conference_attendee_updates_blocked', reason: 'capacity_unknown' }));

    return { configured: true, accepted: 0, blocked: 'capacity_unknown' };
  }

  const dailyUsed = usage?.dailyUsed ?? health?.daily_quota_used ?? 0;
  const monthlyUsed = usage?.monthlyUsed ?? health?.monthly_quota_used ?? 0;
  const dailyLimit = Number(envValue('RESEND_DAILY_EMAIL_QUOTA', c) || 100);
  const monthlyLimit = Number(envValue('RESEND_MONTHLY_EMAIL_QUOTA', c) || 3000);
  const reserve = blastTransactionalReserve(envValue('RESEND_BLAST_TRANSACTIONAL_RESERVE', c));
  let remainingCapacity = Math.min(dailyLimit - dailyUsed - reserve - outbox.pending - admission.count, monthlyLimit - monthlyUsed - reserve);

  if (!Number.isSafeInteger(remainingCapacity) || remainingCapacity < 1) {
    console.warn(JSON.stringify({
      event: 'conference_attendee_updates_blocked',
      reason: 'protect_transactional_email',
      daily_used: dailyUsed,
      monthly_used: monthlyUsed,
      outbox_pending: outbox.pending,
      admission_pending: admission.count,
    }));

    return { configured: true, accepted: 0, blocked: 'protect_transactional_email' };
  }
  let accepted = 0;

  for (let round = 0; round < MAX_BATCHES_PER_RUN && remainingCapacity > 0; round += 1) {
    const batchLimit = Math.min(BATCH_SIZE, remainingCapacity);
    const claim = crypto.randomUUID();
    const result = await client.rpc('claim_annual_conference_attendee_updates' as never, { p_claim: claim, p_limit: batchLimit } as never);

    if (result.error) throw new Error('Attendee update queue unavailable.');
    const deliveries = z.array(deliverySchema).parse(result.data).filter((delivery) => (
      Date.now() + 30000 < Date.parse(delivery.claimed_until)
      && Date.now() + 30000 < Date.parse(delivery.first_attempt_at) + 3600000
    ));

    if (!deliveries.length) break;
    const emails = deliveries.map((delivery) => {
      const footer = delivery.audience_scope === 'all_community'
        ? 'An update from DevCongress for DevCon26.'
        : 'An update about your DevCon26 registration.';

      return {
        from,
        reply_to: replyTo,
        to: [delivery.recipient_email],
        subject: delivery.subject,
        text: `Hi ${delivery.recipient_name},\n\n${delivery.body}\n\n${footer}`,
        html: `<p>Hi ${escapeHtml(delivery.recipient_name)},</p><p>${escapeHtml(delivery.body).replaceAll('\n', '<br />')}</p><p>${footer}</p>`,
      };
    });

    try {
      const sent = await sendResendEmailBatch({ apiKey, idempotencyKey: `conference-update-batch:${claim}`, emails });

      await recordResendEmailHealth(c, sent.quota);
      const results = deliveries.map((delivery, index) => ({
        id: delivery.id,
        provider_email_id: sent.ids[index] ?? null,
      }));
      const done = await client.rpc('finish_annual_conference_attendee_updates_batch' as never, { p_claim: claim, p_results: results } as never);

      if (done.error) throw new Error('Update acknowledgement failed.');
      const sentCount = results.filter((item) => item.provider_email_id !== null).length;

      accepted += sentCount;
      remainingCapacity -= sentCount;
    } catch (error) {
      console.error(JSON.stringify({
        event: 'conference_attendee_updates_batch_failed',
        batch_size: deliveries.length,
        error_name: error instanceof Error ? error.name : 'UnknownError',
      }));
      const failed = await client.rpc('finish_annual_conference_attendee_updates_batch' as never, {
        p_claim: claim,
        p_results: deliveries.map((delivery) => ({ id: delivery.id, provider_email_id: null })),
      } as never);

      if (failed.error) throw new Error('Update acknowledgement failed.');
      break;
    }

    if (deliveries.length < batchLimit) break;
  }

  return { configured: true, accepted };
}
