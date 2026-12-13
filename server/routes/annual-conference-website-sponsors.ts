import { createHash } from 'node:crypto';
import type { Context, Hono } from 'hono';
import {
  WEBSITE_SPONSOR_CATEGORY_META,
  WEBSITE_SPONSOR_ID_PATTERN,
  websiteSponsorMetadataSchema,
  websiteSponsorPatchSchema,
  websiteSponsorReorderSchema,
} from '@/lib/annual-conference-website-sponsors';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import { getAnnualConferenceEditionByYear } from '@/server/annual-conference-request';
import {
  PUBLIC_WEBSITE_SPONSORS_PATH,
  WebsiteSponsorError,
  createAnnualConferenceWebsiteSponsorsRepository,
  projectOrganizerWebsiteSponsor,
  projectPublicWebsiteSponsor,
  websiteSponsorLogoVersion,
} from '@/server/annual-conference-website-sponsors-repository';
import { envValue } from '@/server/env';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { publicAppOrigin } from '@/server/http/public-app-origin';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const PUBLIC_WEBSITE_SPONSOR_LOGO_PATH = `${PUBLIC_WEBSITE_SPONSORS_PATH}/:sponsorId/logo`;
const ORGANIZER_SPONSORS_PATH = '/api/annual-conference/:year/website-sponsors';
const DEFAULT_PUBLIC_WEBSITE_ORIGIN = 'https://devcongress.org';

function publicApiOriginFor(c: Context<AppBindings>): string {
  if (envValue('NODE_ENV', c) !== 'production') return publicAppOrigin(c);
  const configured = envValue('PUBLIC_APP_URL', c);

  if (!configured) throw new Error('PUBLIC_APP_URL is required for public sponsor listings.');
  const url = new URL(configured);

  if (url.protocol !== 'https:' || url.origin !== configured || url.username || url.password) {
    throw new Error('PUBLIC_APP_URL must be an HTTPS origin.');
  }

  return url.origin;
}

function websiteOriginFor(c: Context<AppBindings>): string {
  const configured = envValue('PUBLIC_WEBSITE_ORIGIN', c)?.trim();

  if (!configured) return DEFAULT_PUBLIC_WEBSITE_ORIGIN;

  try {
    const parsed = new URL(configured);

    if (['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password) {
      return parsed.origin;
    }
  } catch {
    return DEFAULT_PUBLIC_WEBSITE_ORIGIN;
  }

  return DEFAULT_PUBLIC_WEBSITE_ORIGIN;
}

function parseYear(raw: string): number | null {
  return /^\d{4}$/.test(raw) ? Number(raw) : null;
}

async function sessionActorEmail(c: Context<AppBindings>): Promise<string> {
  const session = c.get('adminSession') ?? await getAdminSession(c);

  return session.authenticated && session.email ? session.email : 'owner';
}

function optionalFormText(form: FormData, key: string): string | null | undefined {
  if (!form.has(key)) return undefined;
  const raw = form.get(key);

  if (typeof raw !== 'string') return null;

  return raw;
}

export function registerAnnualConferenceWebsiteSponsorRoutes(app: Hono<AppBindings>): void {
  app.get(PUBLIC_WEBSITE_SPONSORS_PATH, async (c) => {
    try {
      const edition = await getAnnualConferenceEditionByYear(2026, c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const { initialized, rows } = await repository.listRaw(edition.id, 2026);
      const origin = publicApiOriginFor(c);
      const sponsors = rows
        .map((row) => projectPublicWebsiteSponsor(row, origin))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      const updatedAt = rows.reduce<string | null>((latest, row) => {
        if (!latest || row.updated_at > latest) return row.updated_at;

        return latest;
      }, null);
      const payload = { year: 2026 as const, initialized, updatedAt, sponsors };
      const etag = `"${createHash('sha256').update(JSON.stringify(payload)).digest('base64url').slice(0, 24)}"`;

      c.header('ETag', etag);
      c.header('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
      if (c.req.header('If-None-Match') === etag) return c.body(null, 304);

      return c.json(payload);
    } catch (error) {
      return internalErrorResponse(
        c,
        'public_annual_conference_sponsors_failed',
        error,
        'Unable to load conference sponsors.',
      );
    }
  });

  app.get(PUBLIC_WEBSITE_SPONSOR_LOGO_PATH, async (c) => {
    const sponsorId = c.req.param('sponsorId') ?? '';

    if (!WEBSITE_SPONSOR_ID_PATTERN.test(sponsorId)) {
      return c.json({ error: 'Sponsor logo not found.' }, 404);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(2026, c);

      if (!edition) return c.json({ error: 'Sponsor logo not found.' }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const sponsor = await repository.getById(edition.id, 2026, sponsorId);

      if (!sponsor || !sponsor.logo_storage_path) {
        return c.json({ error: 'Sponsor logo not found.' }, 404);
      }

      const logo = await repository.readLogoBytes(sponsor);

      if (!logo) return c.json({ error: 'Sponsor logo not found.' }, 404);
      const requestedVersion = c.req.query('v')?.trim() ?? '';
      const currentVersion = websiteSponsorLogoVersion(sponsor) ?? '';
      const cacheControl = requestedVersion && requestedVersion === currentVersion
        ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
        : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600';

      c.header('Content-Type', logo.contentType);
      c.header('Cache-Control', cacheControl);
      c.header('X-Content-Type-Options', 'nosniff');

      return c.body(new Uint8Array(logo.bytes));
    } catch (error) {
      return internalErrorResponse(
        c,
        'public_annual_conference_sponsor_logo_failed',
        error,
        'Unable to load sponsor logo.',
      );
    }
  });

  app.get(ORGANIZER_SPONSORS_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const { initialized, rows } = await repository.listRaw(edition.id, year);
      const apiOrigin = publicApiOriginFor(c);
      const webOrigin = websiteOriginFor(c);
      const sponsors = rows
        .map((row) => projectOrganizerWebsiteSponsor(row, apiOrigin, webOrigin))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      c.header('Cache-Control', 'private, no-store');

      return c.json({
        year,
        initialized,
        categories: WEBSITE_SPONSOR_CATEGORY_META,
        sponsors,
      });
    } catch (error) {
      return internalErrorResponse(
        c,
        'annual_conference_website_sponsors_list_failed',
        error,
        'Unable to load website sponsors.',
      );
    }
  });

  app.post(ORGANIZER_SPONSORS_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const actor = await sessionActorEmail(c);
    const contentType = c.req.header('Content-Type')?.toLowerCase() ?? '';
    let rawPayload: unknown;
    let logoFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData().catch(() => null);

      if (!form) return c.json({ error: 'Invalid sponsor upload form.' }, 400);
      const uploaded = form.get('logo');

      if (uploaded instanceof File && (uploaded.size > 0 || uploaded.name.length > 0)) logoFile = uploaded;
      rawPayload = {
        name: typeof form.get('name') === 'string' ? form.get('name') : '',
        category: typeof form.get('category') === 'string' ? form.get('category') : '',
        url: optionalFormText(form, 'url'),
        backgroundColor: optionalFormText(form, 'backgroundColor'),
        logoUrl: optionalFormText(form, 'logoUrl'),
      };
    } else {
      rawPayload = await c.req.json().catch(() => null);
    }

    const parsed = websiteSponsorMetadataSchema.safeParse(rawPayload);

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the sponsor details.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const created = await repository.create({
        editionId: edition.id,
        year,
        name: parsed.data.name,
        category: parsed.data.category,
        url: parsed.data.url,
        backgroundColor: parsed.data.backgroundColor,
        logoUrl: parsed.data.logoUrl,
        logoFile,
        actor,
      });
      const projected = projectOrganizerWebsiteSponsor(created, publicApiOriginFor(c), websiteOriginFor(c));

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_sponsor.create',
        targetType: 'annual_conference_website_sponsor',
        targetId: `${edition.id}:${created.id}`,
        metadata: {
          edition_year: year,
          sponsor_id: created.id,
          category: created.category,
          has_uploaded_logo: Boolean(created.logo_storage_path),
        },
      }).catch(() => undefined);

      return c.json({ sponsor: projected }, 201);
    } catch (error) {
      if (error instanceof WebsiteSponsorError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_sponsor_create_failed',
        error,
        'Unable to add website sponsor.',
      );
    }
  });

  app.put(`${ORGANIZER_SPONSORS_PATH}/order`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const parsed = websiteSponsorReorderSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid sponsor order.' }, 400);
    }

    const actor = await sessionActorEmail(c);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const rows = await repository.reorder({
        editionId: edition.id,
        year,
        category: parsed.data.category,
        orderedIds: parsed.data.ordered_ids,
        actor,
      });
      const apiOrigin = publicApiOriginFor(c);
      const webOrigin = websiteOriginFor(c);
      const sponsors = rows
        .map((row) => projectOrganizerWebsiteSponsor(row, apiOrigin, webOrigin))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_sponsor.reorder',
        targetType: 'annual_conference_edition',
        targetId: edition.id,
        metadata: {
          edition_year: year,
          category: parsed.data.category,
          count: parsed.data.ordered_ids.length,
        },
      }).catch(() => undefined);

      return c.json({ sponsors });
    } catch (error) {
      if (error instanceof WebsiteSponsorError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_sponsor_reorder_failed',
        error,
        'Unable to reorder website sponsors.',
      );
    }
  });

  app.patch(`${ORGANIZER_SPONSORS_PATH}/:sponsorId`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');
    const sponsorId = c.req.param('sponsorId') ?? '';

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);
    if (!WEBSITE_SPONSOR_ID_PATTERN.test(sponsorId)) return c.json({ error: 'Sponsor not found.' }, 404);

    const parsed = websiteSponsorPatchSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the sponsor details.' }, 400);
    }

    const actor = await sessionActorEmail(c);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const updated = await repository.update({
        editionId: edition.id,
        year,
        sponsorId,
        name: parsed.data.name,
        category: parsed.data.category,
        url: parsed.data.url,
        backgroundColor: parsed.data.backgroundColor,
        logoUrl: parsed.data.logoUrl,
        actor,
      });
      const projected = projectOrganizerWebsiteSponsor(updated, publicApiOriginFor(c), websiteOriginFor(c));

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_sponsor.update',
        targetType: 'annual_conference_website_sponsor',
        targetId: `${edition.id}:${updated.id}`,
        metadata: {
          edition_year: year,
          sponsor_id: updated.id,
          category: updated.category,
        },
      }).catch(() => undefined);

      return c.json({ sponsor: projected });
    } catch (error) {
      if (error instanceof WebsiteSponsorError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_sponsor_update_failed',
        error,
        'Unable to update website sponsor.',
      );
    }
  });

  app.put(`${ORGANIZER_SPONSORS_PATH}/:sponsorId/logo`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');
    const sponsorId = c.req.param('sponsorId') ?? '';

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);
    if (!WEBSITE_SPONSOR_ID_PATTERN.test(sponsorId)) return c.json({ error: 'Sponsor not found.' }, 404);

    const form = await c.req.formData().catch(() => null);
    const file = form?.get('logo') ?? form?.get('file');

    if (!(file instanceof File)) {
      return c.json({ error: 'Choose a PNG, WebP, JPG, or AVIF logo file.' }, 400);
    }

    const actor = await sessionActorEmail(c);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const updated = await repository.saveLogo({
        editionId: edition.id,
        year,
        sponsorId,
        file,
        actor,
      });
      const projected = projectOrganizerWebsiteSponsor(updated, publicApiOriginFor(c), websiteOriginFor(c));

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_sponsor.logo_upload',
        targetType: 'annual_conference_website_sponsor',
        targetId: `${edition.id}:${updated.id}`,
        metadata: {
          edition_year: year,
          sponsor_id: updated.id,
          logo_revision: updated.logo_revision,
        },
      }).catch(() => undefined);

      return c.json({ sponsor: projected });
    } catch (error) {
      if (error instanceof WebsiteSponsorError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_sponsor_logo_upload_failed',
        error,
        'Unable to upload sponsor logo.',
      );
    }
  });

  app.delete(`${ORGANIZER_SPONSORS_PATH}/:sponsorId/logo`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');
    const sponsorId = c.req.param('sponsorId') ?? '';

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);
    if (!WEBSITE_SPONSOR_ID_PATTERN.test(sponsorId)) return c.json({ error: 'Sponsor not found.' }, 404);

    const actor = await sessionActorEmail(c);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);
      const updated = await repository.clearUploadedLogo({
        editionId: edition.id,
        year,
        sponsorId,
        actor,
      });
      const projected = projectOrganizerWebsiteSponsor(updated, publicApiOriginFor(c), websiteOriginFor(c));

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_sponsor.logo_clear',
        targetType: 'annual_conference_website_sponsor',
        targetId: `${edition.id}:${updated.id}`,
        metadata: {
          edition_year: year,
          sponsor_id: updated.id,
        },
      }).catch(() => undefined);

      return c.json({ sponsor: projected });
    } catch (error) {
      if (error instanceof WebsiteSponsorError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_sponsor_logo_clear_failed',
        error,
        'Unable to revert sponsor logo.',
      );
    }
  });

  app.delete(`${ORGANIZER_SPONSORS_PATH}/:sponsorId`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');
    const sponsorId = c.req.param('sponsorId') ?? '';
    const unlinkProgramme = c.req.query('unlink_programme') === 'true';

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);
    if (!WEBSITE_SPONSOR_ID_PATTERN.test(sponsorId)) return c.json({ error: 'Sponsor not found.' }, 404);

    const actor = await sessionActorEmail(c);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteSponsorsRepository(c);

      await repository.remove({
        editionId: edition.id,
        year,
        sponsorId,
        unlinkProgramme,
        actor,
      });

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_sponsor.delete',
        targetType: 'annual_conference_website_sponsor',
        targetId: `${edition.id}:${sponsorId}`,
        metadata: {
          edition_year: year,
          sponsor_id: sponsorId,
          unlinked_programme: unlinkProgramme,
        },
      }).catch(() => undefined);

      return c.json({ deleted: true, id: sponsorId });
    } catch (error) {
      if (error instanceof WebsiteSponsorError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_sponsor_delete_failed',
        error,
        'Unable to remove website sponsor.',
      );
    }
  });
}
