import crypto from 'node:crypto';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { isProjectNightEvent } from '@/lib/project-night-contact';
import { safeHttpUrl } from '@/lib/safe-url';
import { secureSharedSecret } from '@/lib/security/shared-secret';
import { requireAdmin } from '@/lib/supabase/admin-auth';
import {
  removeMeetupMedia,
  uploadEventSubmissionCover,
  validateMeetupMediaContent,
  validateMeetupMediaFile,
} from '@/lib/supabase/media';
import {
  ensureProjectNightManagementLink,
  getProjectNightManagement,
  ProjectNightManagementError,
  updateProjectNightFromManagement,
} from '@/lib/supabase/project-night-recurrence';
import { envValue } from '@/server/env';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { publicAppOrigin } from '@/server/http/public-app-origin';
import { enforcePublicRateLimit, publicClientKey } from '@/server/http/public-intake-protection';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const optionalHttpUrlSchema = z.union([
  z.string().trim().max(2048).refine((value) => Boolean(safeHttpUrl(value)), 'Use a valid http(s) URL.'),
  z.literal(''),
]).optional().transform((value) => value || undefined);

const projectNightUpdateShape = {
  title: z.string().trim().min(3, 'Enter an event title.').max(200, 'Title must be 200 characters or fewer.').refine(
    (value) => isProjectNightEvent(value),
    'Keep "Project Night" in the event title.',
  ),
  description: z.string().trim().min(1, 'Enter an event description.').max(5000, 'Description must be 5000 characters or fewer.'),
  starts_at: z.string().datetime({ offset: true }),
  ends_at: z.string().datetime({ offset: true }),
  location_type: z.enum(['in_person', 'online', 'hybrid']),
  venue_name: z.string().trim().max(200).optional(),
  venue_address: z.string().trim().max(300).optional(),
  online_url: optionalHttpUrlSchema,
  registration_url: optionalHttpUrlSchema,
};

const projectNightUpdateSchema = z.object(projectNightUpdateShape).strict().superRefine((value, ctx) => {
  if (new Date(value.ends_at).getTime() <= new Date(value.starts_at).getTime()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ends_at'], message: 'End time must be after start time.' });
  }
  if ((value.location_type === 'in_person' || value.location_type === 'hybrid') && !value.venue_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['venue_name'], message: 'Enter the venue name.' });
  }
  if ((value.location_type === 'online' || value.location_type === 'hybrid') && !value.online_url) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['online_url'], message: 'Enter the online event link.' });
  }
});

const LINK_DOMAIN = 'project-night-recurrence';

function isUploadedFile(value: unknown): value is File {
  return typeof value === 'object'
    && value !== null
    && 'name' in value
    && 'arrayBuffer' in value
    && typeof (value as { name?: unknown }).name === 'string'
    && typeof (value as { arrayBuffer?: unknown }).arrayBuffer === 'function';
}

function managementSignature(linkId: string, c: Context<AppBindings>): string | null {
  const secret = secureSharedSecret(envValue('EVENT_SUBMISSION_MANAGEMENT_TOKEN_SECRET', c));

  if (!secret) return null;

  return crypto.createHmac('sha256', secret).update(`${LINK_DOMAIN}:${linkId}`).digest('base64url');
}

function managementUrl(linkId: string, c: Context<AppBindings>): string | null {
  const signature = managementSignature(linkId, c);

  if (!signature) return null;

  const url = new URL('/project-night/manage', publicAppOrigin(c));

  url.hash = new URLSearchParams({ capability: `${linkId}.${signature}` }).toString();

  return url.toString();
}

function readBearerCapability(c: Context<AppBindings>): string {
  const authorization = c.req.header('authorization')?.trim() ?? '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  return match?.[1]?.trim() ?? '';
}

function verifyLinkId(c: Context<AppBindings>): string | null {
  const raw = readBearerCapability(c);
  const [linkId, signature, ...rest] = raw.split('.');

  if (!linkId || !signature || rest.length || !z.string().uuid().safeParse(linkId).success) return null;

  const expected = managementSignature(linkId, c);

  if (!expected || signature.length !== expected.length) return null;

  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? linkId : null;
}

function errorResponse(c: Context<AppBindings>, error: unknown) {
  if (error instanceof ProjectNightManagementError) {
    const status = error.code === 'not_found' ? 404 : error.code === 'validation' ? 400 : 503;

    return c.json({ error: error.message }, status);
  }

  return internalErrorResponse(c, 'project_night_management_failed', error, 'Unable to process Project Night details.');
}

type ProjectNightEventLookup = (id: string, c: Context<AppBindings>) => Promise<{ id: string; name: string } | null | undefined>;

async function issueOrganizerManagementLink(
  c: Context<AppBindings>,
  getEvent: ProjectNightEventLookup,
  rotate: boolean,
) {
  const denied = await requireAdmin(c, ['owner', 'organizer']);

  if (denied) return denied;

  const event = await getEvent(c.req.param('eventId') ?? '', c);

  if (!event || !isProjectNightEvent(event.name)) {
    return c.json({ error: 'Project Night event not found.' }, 404);
  }

  try {
    const linkId = await ensureProjectNightManagementLink(c, rotate);
    const url = managementUrl(linkId, c);

    if (!url) {
      console.error(JSON.stringify({ event: 'project_night_management_token_secret_missing', request_id: c.get('requestId') ?? null }));

      return c.json({ error: 'Project Night private links are not configured.' }, 503);
    }

    await recordProtectedMutationAudit(c, {
      action: rotate ? 'event.recurrence.management_link_rotated' : 'event.recurrence.management_link_copied',
      targetType: 'event',
      targetId: event.id,
      metadata: { link_id: linkId },
    });

    c.header('Cache-Control', 'no-store');

    return c.json({ management_url: url });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Unable to create Project Night link.' }, 409);
  }
}

export function registerProjectNightManagementRoutes(
  app: Hono<AppBindings>,
  options: { getEvent: ProjectNightEventLookup },
): void {
  app.post('/api/events/:eventId/recurrence/management-link', (c) => issueOrganizerManagementLink(c, options.getEvent, false));
  app.post('/api/events/:eventId/recurrence/management-link/rotate', (c) => issueOrganizerManagementLink(c, options.getEvent, true));

  app.get('/api/public/project-night/management', async (c) => {
    const linkId = verifyLinkId(c);

    if (!linkId) return c.json({ error: 'This Project Night link is no longer available.' }, 404);

    const rateLimitError = await enforcePublicRateLimit(
      c,
      { action: `project_night_manage:${linkId}`, clientKey: publicClientKey(c), maxAttempts: 30, windowSeconds: 60 * 60 },
      'This Project Night link has received too many requests. Please try again later.',
    );

    if (rateLimitError) return rateLimitError;

    try {
      const management = await getProjectNightManagement(linkId, c);

      if (!management) return c.json({ error: 'This Project Night link is no longer available.' }, 404);

      c.header('Cache-Control', 'no-store');

      return c.json({ management });
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  app.put('/api/public/project-night/management', async (c) => {
    const linkId = verifyLinkId(c);

    if (!linkId) return c.json({ error: 'This Project Night link is no longer available.' }, 404);

    const rateLimitError = await enforcePublicRateLimit(
      c,
      { action: `project_night_manage_update:${linkId}`, clientKey: publicClientKey(c), maxAttempts: 15, windowSeconds: 60 * 60 },
      'This Project Night link has received too many updates. Please try again later.',
    );

    if (rateLimitError) return rateLimitError;

    const parsed = projectNightUpdateSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the Project Night details.' }, 400);
    }

    try {
      const management = await updateProjectNightFromManagement({ linkId, ...parsed.data }, c);

      c.header('Cache-Control', 'no-store');

      return c.json({ management });
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  app.put('/api/public/project-night/management/with-cover', async (c) => {
    const linkId = verifyLinkId(c);

    if (!linkId) return c.json({ error: 'This Project Night link is no longer available.' }, 404);

    const rateLimitError = await enforcePublicRateLimit(
      c,
      { action: `project_night_manage_update:${linkId}`, clientKey: publicClientKey(c), maxAttempts: 15, windowSeconds: 60 * 60 },
      'This Project Night link has received too many updates. Please try again later.',
    );

    if (rateLimitError) return rateLimitError;

    try {
      const current = await getProjectNightManagement(linkId, c);

      if (!current) return c.json({ error: 'This Project Night link is no longer available.' }, 404);
    } catch (error) {
      return errorResponse(c, error);
    }

    const form = await c.req.raw.formData().catch(() => null);

    if (!form) return c.json({ error: 'Choose a cover image and check the event details.' }, 400);

    const values: Record<string, string> = {};
    let cover: File | null = null;
    const allowedFields = new Set([...Object.keys(projectNightUpdateShape), 'cover']);

    for (const [key, value] of form.entries()) {
      if (!allowedFields.has(key) || values[key] !== undefined || (key === 'cover' && cover)) {
        return c.json({ error: 'Check the Project Night details.' }, 400);
      }
      if (key === 'cover') {
        if (!isUploadedFile(value) || !value.name) return c.json({ error: 'Choose a cover image.' }, 400);
        cover = value;
      } else if (typeof value === 'string') {
        values[key] = value;
      } else {
        return c.json({ error: 'Check the Project Night details.' }, 400);
      }
    }

    if (!cover) return c.json({ error: 'Choose a cover image.' }, 400);

    const parsed = projectNightUpdateSchema.safeParse(values);

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the Project Night details.' }, 400);
    }

    const fileError = validateMeetupMediaFile(cover) ?? await validateMeetupMediaContent(cover);

    if (fileError) return c.json({ error: fileError }, 400);

    try {
      const uploadedCover = await uploadEventSubmissionCover(cover, c);

      try {
        const management = await updateProjectNightFromManagement(
          { linkId, ...parsed.data, cover_url: uploadedCover.publicUrl },
          c,
        );

        c.header('Cache-Control', 'no-store');

        return c.json({ management });
      } catch (error) {
        await removeMeetupMedia(uploadedCover.path, c);

        throw error;
      }
    } catch (error) {
      return errorResponse(c, error);
    }
  });
}
