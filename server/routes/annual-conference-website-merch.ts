import type { Context, Hono } from 'hono';
import {
  ORGANIZER_WEBSITE_MERCH_ITEM_IMAGE_PATH,
  ORGANIZER_WEBSITE_MERCH_PATH,
  PUBLIC_WEBSITE_MERCH_IMAGE_PATH,
  PUBLIC_WEBSITE_MERCH_PATH,
  WEBSITE_MERCH_ITEM_ID_PATTERN,
  websiteMerchVisibilitySchema,
  type OrganizerWebsiteMerchResponse,
  type PublicWebsiteMerchResponse,
} from '@/lib/annual-conference-website-merch';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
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
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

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
  app.get(PUBLIC_WEBSITE_MERCH_PATH, async (c) => {
    try {
      const edition = await getAnnualConferenceEditionByYear(2026, c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);

      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const [state, rawItems] = await Promise.all([
        repository.get(edition.id, 2026),
        repository.listItems(edition.id),
      ]);
      const origin = publicApiOriginFor(c);
      const items = rawItems.map((row) => projectPublicWebsiteMerchItem(row, origin));
      const payload: PublicWebsiteMerchResponse = {
        year: 2026,
        visible: state.visible,
        updatedAt: state.updatedAt,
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

  app.get(PUBLIC_WEBSITE_MERCH_IMAGE_PATH, async (c) => {
    const itemId = c.req.param('itemId') ?? '';

    if (!WEBSITE_MERCH_ITEM_ID_PATTERN.test(itemId)) {
      return c.json({ error: 'Merch image not found.' }, 404);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(2026, c);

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
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Provide a boolean visible field.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const actor = await sessionActorEmail(c);
      const repository = createAnnualConferenceWebsiteMerchRepository(c);
      const state = await repository.setVisibility(edition.id, year, parsed.data.visible, actor);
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
        },
      }).catch(() => undefined);

      const payload: OrganizerWebsiteMerchResponse = {
        year,
        visible: state.visible,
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
