import type { Hono, Context, Next } from 'hono';
import { z } from 'zod';
import { referralBatchCodes, referralBatchInput, referralBatchList, referralBatchReport } from '@/lib/conference-referral-batches';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import type { AppBindings } from '@/server/http/app-bindings';
import { managedCheckoutRpc, managedCheckoutSettings } from '@/server/managed-conference-checkout';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const path = '/api/annual-conference/2026/ticketing/referral-coupons';
const pageNumber = z.coerce.number().int().min(1).max(100_000).default(1);
const pageSize = 10;

export function registerConferenceReferralBatches(app: Hono<AppBindings>) {
  app.use(path, authorize);
  app.use(path + '/*', authorize);

  app.get(path, async (c) => {
    const page = pageNumber.safeParse(c.req.query('page'));

    if (!page.success) return c.json({ error: 'Choose a valid batch page.' }, 400);

    try {
      const result = await managedCheckoutRpc(c, 'list_conference_referral_batches', {
        p_edition_id: await editionId(c), p_offset: (page.data - 1) * pageSize, p_limit: pageSize,
      });

      return c.json(referralBatchList.parse(result));
    } catch {
      return c.json({ error: 'Referral batches could not be loaded.' }, 503);
    }
  });

  app.post(path, async (c) => {
    const input = referralBatchInput.safeParse(await c.req.json().catch(() => null));

    if (!input.success) return c.json({ error: 'Check the referrer, discount, number of codes, seats per code and expiry.' }, 400);

    try {
      const actor = c.get('adminSession') ?? await getAdminSession(c);

      if (!actor.authenticated || !actor.email) return c.json({ error: 'An owner session is required.' }, 403);
      const batch = input.data;
      const result = referralBatchCodes.parse(await managedCheckoutRpc(c, 'create_conference_referral_batch', {
        p_edition_id: await editionId(c), p_referrer: batch.referrer, p_actor: actor.email,
        p_discount_percent: batch.discount_percent, p_seats_per_code: batch.seats_per_code,
        p_code_count: batch.code_count, p_expires_at: batch.expires_at, p_request_key: batch.request_key,
      }));

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.referral_batch.create', targetType: 'referral_batch', targetId: result.id,
        metadata: { edition_year: 2026, code_count: batch.code_count, seats_per_code: batch.seats_per_code, discount_percent: batch.discount_percent },
      });

      return c.json(result, 201);
    } catch (error) {
      if (error instanceof Error && error.message.includes('referral_expiry_invalid')) return c.json({ error: 'Choose a future expiry.' }, 400);
      if (error instanceof Error && error.message.includes('referral_request_conflict')) return c.json({ error: 'This request was already used for a different batch.' }, 409);

      return c.json({ error: 'Batch creation could not be confirmed. Retry with the same details.' }, 503);
    }
  });

  app.get(path + '/:id/codes', async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));

    if (!id.success) return c.json({ error: 'Invalid batch.' }, 400);

    try {
      const result = await managedCheckoutRpc(c, 'conference_referral_batch_codes', {
        p_edition_id: await editionId(c), p_batch_id: id.data,
      });

      if (!result) return c.json({ error: 'Batch not found.' }, 404);

      return c.json(referralBatchCodes.parse(result));
    } catch {
      return c.json({ error: 'Codes could not be loaded.' }, 503);
    }
  });

  app.get(path + '/:id/redemptions', async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    const page = pageNumber.safeParse(c.req.query('page'));

    if (!id.success || !page.success) return c.json({ error: 'Invalid batch or page.' }, 400);

    try {
      const result = await managedCheckoutRpc(c, 'get_conference_referral_batch_report', {
        p_edition_id: await editionId(c), p_batch_id: id.data, p_offset: (page.data - 1) * pageSize, p_limit: pageSize,
      });

      if (!result) return c.json({ error: 'Batch not found.' }, 404);

      return c.json(referralBatchReport.parse(result));
    } catch {
      return c.json({ error: 'Coupon activity could not be loaded.' }, 503);
    }
  });
}

async function authorize(c: Context, next: Next) {
  c.header('Cache-Control', 'private, no-store');
  const denied = await requireAdmin(c, ['owner']);

  if (denied) return denied;

  await next();
}

async function editionId(c: Context) {
  const settings = await managedCheckoutSettings(c);

  if (!settings) throw new Error('Edition unavailable');

  return settings.edition_id;
}
