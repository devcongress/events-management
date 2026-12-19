import type { Context, Hono } from 'hono';
import {
  ORGANIZER_WEBSITE_MERCH_PATH,
  PUBLIC_WEBSITE_MERCH_PATH,
  websiteMerchVisibilitySchema,
  type OrganizerWebsiteMerchResponse,
  type PublicWebsiteMerchResponse,
} from '@/lib/annual-conference-website-merch';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import { getAnnualConferenceEditionByYear } from '@/server/annual-conference-request';
import { createAnnualConferenceWebsiteMerchRepository } from '@/server/annual-conference-website-merch-repository';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

function parseYear(raw: string): number | null {
  return /^\d{4}$/.test(raw) ? Number(raw) : null;
}

async function sessionActorEmail(c: Context<AppBindings>): Promise<string> {
  const session = c.get('adminSession') ?? await getAdminSession(c);

  return session.authenticated && session.email ? session.email : 'owner';
}

export function registerAnnualConferenceWebsiteMerchRoutes(app: Hono<AppBindings>): void {
  app.get(PUBLIC_WEBSITE_MERCH_PATH, async (c) => {
    try {
      const edition = await getAnnualConferenceEditionByYear(2026, c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const state = await repository.get(edition.id, 2026);
      const payload: PublicWebsiteMerchResponse = {
        year: 2026,
        visible: state.visible,
        updatedAt: state.updatedAt,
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

  app.get(ORGANIZER_WEBSITE_MERCH_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const state = await repository.get(edition.id, year);
      const payload: OrganizerWebsiteMerchResponse = {
        year,
        visible: state.visible,
        updatedAt: state.updatedAt,
        updatedBy: state.updatedBy,
      };

      c.header('Cache-Control', 'private, no-store');

      return c.json(payload);
    } catch (error) {
      return internalErrorResponse(
        c,
        'annual_conference_website_merch_get_failed',
        error,
        'Unable to load website merch visibility.',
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
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Provide a boolean visible field.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const actor = await sessionActorEmail(c);
      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const state = await repository.setVisibility(edition.id, year, parsed.data.visible, actor);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_merch.visibility_updated',
        targetType: 'annual_conference_edition',
        targetId: edition.id,
        metadata: {
          edition_year: year,
          visible: state.visible,
        },
      }).catch(() => undefined);

      const payload: OrganizerWebsiteMerchResponse = {
        year,
        visible: state.visible,
        updatedAt: state.updatedAt,
        updatedBy: state.updatedBy,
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
}
