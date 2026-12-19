import { createHash } from 'node:crypto';
import type { Context, Hono } from 'hono';
import {
  WEBSITE_RESOURCE_UUID_PATTERN,
  websiteResourceCreateSchema,
  websiteResourcePatchSchema,
  websiteResourceReorderSchema,
  type PublicWebsiteResourcesResponse,
} from '@/lib/annual-conference-website-resources';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import { getAnnualConferenceEditionByYear } from '@/server/annual-conference-request';
import {
  WebsiteResourceError,
  createAnnualConferenceWebsiteResourcesRepository,
  projectOrganizerWebsiteResource,
  projectPublicWebsiteResource,
} from '@/server/annual-conference-website-resources-repository';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const PUBLIC_RESOURCES_PATH = '/api/public/annual-conference/:year/resources';
const ADMIN_RESOURCES_PATH = '/api/admin/annual-conference/:year/website-resources';

function parseYear(raw: string): number | null {
  return /^\d{4}$/.test(raw) ? Number(raw) : null;
}

async function sessionActorEmail(c: Context<AppBindings>): Promise<string> {
  const session = c.get('adminSession') ?? await getAdminSession(c);

  return session.authenticated && session.email ? session.email : 'owner';
}

export function registerAnnualConferenceWebsiteResourceRoutes(app: Hono<AppBindings>): void {
  app.get(PUBLIC_RESOURCES_PATH, async (c) => {
    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);

      const repository = createAnnualConferenceWebsiteResourcesRepository(c);
      const rows = await repository.listPublished(edition.id);
      const resources = rows.map(projectPublicWebsiteResource);
      const updatedAt = rows.reduce<string | null>((latest, row) => {
        if (!latest || row.updated_at > latest) return row.updated_at;

        return latest;
      }, null);
      const payload: PublicWebsiteResourcesResponse = {
        year,
        updatedAt,
        resources,
      };
      const etag = `"${createHash('sha256').update(JSON.stringify(payload)).digest('base64url').slice(0, 24)}"`;

      c.header('ETag', etag);
      c.header('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
      if (c.req.header('If-None-Match') === etag) return c.body(null, 304);

      return c.json(payload);
    } catch (error) {
      return internalErrorResponse(
        c,
        'public_annual_conference_resources_failed',
        error,
        'Unable to load conference resources.',
      );
    }
  });

  app.get(ADMIN_RESOURCES_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteResourcesRepository(c);
      const rows = await repository.listRaw(edition.id);
      const resources = rows.map(projectOrganizerWebsiteResource);

      c.header('Cache-Control', 'private, no-store');

      return c.json({ year, resources });
    } catch (error) {
      return internalErrorResponse(
        c,
        'annual_conference_website_resources_list_failed',
        error,
        'Unable to load website resources.',
      );
    }
  });

  app.post(ADMIN_RESOURCES_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const parsed = websiteResourceCreateSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the resource details.' }, 400);
    }

    const actor = await sessionActorEmail(c);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteResourcesRepository(c);
      const created = await repository.create({
        editionId: edition.id,
        title: parsed.data.title,
        description: parsed.data.description,
        url: parsed.data.url,
        kind: parsed.data.kind,
        category: parsed.data.category,
        featured: parsed.data.featured,
        published: parsed.data.published,
        actor,
      });

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_resource.create',
        targetType: 'annual_conference_website_resource',
        targetId: `${edition.id}:${created.id}`,
        metadata: {
          edition_year: year,
          resource_id: created.id,
          kind: created.kind,
          published: created.published,
          featured: created.featured,
        },
      }).catch(() => undefined);

      return c.json({ resource: projectOrganizerWebsiteResource(created) }, 201);
    } catch (error) {
      if (error instanceof WebsiteResourceError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_resource_create_failed',
        error,
        'Unable to add website resource.',
      );
    }
  });

  app.post(`${ADMIN_RESOURCES_PATH}/reorder`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    const parsed = websiteResourceReorderSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid resource order.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteResourcesRepository(c);
      const rows = await repository.reorder({
        editionId: edition.id,
        orderedIds: parsed.data.ordered_ids,
      });

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_resource.reorder',
        targetType: 'annual_conference_edition',
        targetId: edition.id,
        metadata: {
          edition_year: year,
          count: parsed.data.ordered_ids.length,
        },
      }).catch(() => undefined);

      return c.json({ resources: rows.map(projectOrganizerWebsiteResource) });
    } catch (error) {
      if (error instanceof WebsiteResourceError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_resource_reorder_failed',
        error,
        'Unable to reorder website resources.',
      );
    }
  });

  app.patch(`${ADMIN_RESOURCES_PATH}/:id`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');
    const resourceId = c.req.param('id') ?? '';

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);
    if (!WEBSITE_RESOURCE_UUID_PATTERN.test(resourceId)) return c.json({ error: 'Resource not found.' }, 404);

    const parsed = websiteResourcePatchSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the resource details.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteResourcesRepository(c);
      const updated = await repository.update({
        editionId: edition.id,
        resourceId,
        title: parsed.data.title,
        description: parsed.data.description,
        url: parsed.data.url,
        kind: parsed.data.kind,
        category: parsed.data.category,
        featured: parsed.data.featured,
        published: parsed.data.published,
      });

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_resource.update',
        targetType: 'annual_conference_website_resource',
        targetId: `${edition.id}:${updated.id}`,
        metadata: {
          edition_year: year,
          resource_id: updated.id,
          kind: updated.kind,
          published: updated.published,
          featured: updated.featured,
        },
      }).catch(() => undefined);

      return c.json({ resource: projectOrganizerWebsiteResource(updated) });
    } catch (error) {
      if (error instanceof WebsiteResourceError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_resource_update_failed',
        error,
        'Unable to update website resource.',
      );
    }
  });

  app.delete(`${ADMIN_RESOURCES_PATH}/:id`, async (c) => {
    const adminError = await requireAdmin(c, ['owner']);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year') ?? '');
    const resourceId = c.req.param('id') ?? '';

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);
    if (!WEBSITE_RESOURCE_UUID_PATTERN.test(resourceId)) return c.json({ error: 'Resource not found.' }, 404);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);

      const repository = createAnnualConferenceWebsiteResourcesRepository(c);

      await repository.remove({
        editionId: edition.id,
        resourceId,
      });

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.website_resource.delete',
        targetType: 'annual_conference_website_resource',
        targetId: `${edition.id}:${resourceId}`,
        metadata: {
          edition_year: year,
          resource_id: resourceId,
        },
      }).catch(() => undefined);

      return c.json({ deleted: true, id: resourceId });
    } catch (error) {
      if (error instanceof WebsiteResourceError) {
        return c.json({ error: error.message, ...(error.details ?? {}) }, error.status);
      }

      return internalErrorResponse(
        c,
        'annual_conference_website_resource_delete_failed',
        error,
        'Unable to delete website resource.',
      );
    }
  });
}
