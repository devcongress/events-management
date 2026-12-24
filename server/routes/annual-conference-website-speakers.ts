import { createHash } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  getAnnualConferenceSession,
  listFeaturedWebsiteConferenceSessions,
  readMockSessionHeadshot,
  updateAnnualConferenceSessionWebsiteLineup,
  type AnnualConferenceSession,
} from '@/lib/annual-conference-speakers';
import { DEVCON26_SOCIAL_CARD_BUCKET } from '@/lib/annual-conference-social-cards';
import { safeHeadshotImageUrl, safeHttpUrl } from '@/lib/safe-url';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { getAnnualConferenceEditionByYear, requireAnnualConferenceCapability } from '@/server/annual-conference-request';
import { envValue } from '@/server/env';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { publicAppOrigin } from '@/server/http/public-app-origin';
import { downloadCachedStorageObject } from '@/server/http/storage-edge-cache';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const PUBLIC_SPEAKERS_PATH = '/api/public/annual-conference/:year/speakers';
const PUBLIC_SPEAKER_PHOTO_PATH = `${PUBLIC_SPEAKERS_PATH}/:sessionId/photo`;
const PUBLIC_SPEAKER_SLIDE_PATH = `${PUBLIC_SPEAKERS_PATH}/:sessionId/slides/:materialId`;
const ORGANIZER_LINEUP_PATH = '/api/annual-conference/:year/speaker-sessions/:sessionId/website-lineup';
const SPEAKER_MATERIALS_BUCKET = 'annual-conference-speaker-materials';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

type PublishedSlideMaterial = {
  id: string;
  session_id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  storage_path: string;
  created_at: string;
};

export interface PublicSpeakerSlide {
  id: string;
  label: string;
  kind: 'file' | 'link';
  url: string;
  fileName: string | null;
  sizeBytes: number | null;
}

const websiteLineupUpdateSchema = z.object({
  featured: z.boolean().optional(),
  role: z.string().trim().max(120, 'Role must be 120 characters or fewer.').nullable().optional(),
  organization: z.string().trim().max(120, 'Organization must be 120 characters or fewer.').nullable().optional(),
  bio: z.string().trim().max(4000, 'Speaker bio must be 4000 characters or fewer.').nullable().optional(),
  slides_url: z.string().trim().max(2048, 'Slides URL must be 2048 characters or fewer.').nullable().optional(),
}).strict();

function parseYear(raw: string): number | null {
  return /^\d{4}$/.test(raw) ? Number(raw) : null;
}

function publicOrigin(c: Context<AppBindings>): string {
  if (envValue('NODE_ENV', c) !== 'production') return publicAppOrigin(c);
  const configured = envValue('PUBLIC_APP_URL', c);

  if (!configured) throw new Error('PUBLIC_APP_URL is required for public speaker listings.');
  const url = new URL(configured);

  if (url.protocol !== 'https:' || url.origin !== configured || url.username || url.password) {
    throw new Error('PUBLIC_APP_URL must be an HTTPS origin.');
  }

  return url.origin;
}

function photoVersionFor(session: Pick<AnnualConferenceSession, 'headshot_photo_path' | 'headshot_revision'>): string | null {
  if (!session.headshot_photo_path) return null;

  return createHash('sha256')
    .update(`${session.headshot_photo_path}:${session.headshot_revision ?? 0}`)
    .digest('base64url')
    .slice(0, 16);
}

function projectPublicSpeaker(
  session: AnnualConferenceSession,
  origin: string,
  year: number,
  publishedMaterials: PublishedSlideMaterial[],
) {
  const speakersBasePath = `/api/public/annual-conference/${year}/speakers`;
  const version = photoVersionFor(session);
  const safeExternalUrl = !session.headshot_photo_path && session.headshot_url
    ? safeHeadshotImageUrl(session.headshot_url)
    : null;
  const photoUrl = version
    ? `${origin}${speakersBasePath}/${session.id}/photo?v=${encodeURIComponent(version)}`
    : safeExternalUrl;
  const slides: PublicSpeakerSlide[] = [];
  const safeSlidesLink = session.slides_url ? safeHttpUrl(session.slides_url) : null;

  if (safeSlidesLink) {
    slides.push({
      id: 'external-slides',
      label: 'View slides',
      kind: 'link',
      url: safeSlidesLink,
      fileName: null,
      sizeBytes: null,
    });
  }

  for (const material of publishedMaterials) {
    slides.push({
      id: material.id,
      label: material.file_name,
      kind: 'file',
      url: `${origin}${speakersBasePath}/${session.id}/slides/${material.id}`,
      fileName: material.file_name,
      sizeBytes: material.size_bytes,
    });
  }

  return {
    id: session.id,
    name: session.speaker_name.trim(),
    category: session.participant_category ?? 'speaker',
    role: session.website_role?.trim() || null,
    organization: session.website_organization?.trim() || null,
    bio: session.bio?.trim() || '',
    profileUrl: session.profile_url ? safeHttpUrl(session.profile_url) : null,
    photoUrl,
    photoVersion: version,
    talkTitle: session.title?.trim() || '',
    talkAbstract: session.abstract?.trim() || null,
    topic: session.topic?.trim() || null,
    sessionType: session.session_type,
    slides,
  };
}

function normalizeOptionalLabel(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();

  return trimmed.length ? trimmed : null;
}

export function registerAnnualConferenceWebsiteSpeakerRoutes(app: Hono<AppBindings>): void {
  app.get(PUBLIC_SPEAKERS_PATH, async (c) => {
    const year = parseYear(c.req.param('year') ?? '');

    if (!year) return c.json({ error: 'Conference year must use four digits.' }, 400);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);
      const sessions = await listFeaturedWebsiteConferenceSessions(edition.id);
      const materialsBySession = new Map<string, PublishedSlideMaterial[]>();

      if (sessions.length > 0 && isSupabaseRuntimeEnabled(c)) {
        const result = await getSupabaseAdminClient(c)
          .from('annual_conference_speaker_materials' as never)
          .select('id, session_id, file_name, content_type, size_bytes, storage_path, created_at')
          .eq('edition_id', edition.id)
          .eq('published', true)
          .order('created_at') as unknown as { data: PublishedSlideMaterial[] | null; error: unknown };

        if (!result.error && result.data) {
          for (const material of result.data) {
            const existing = materialsBySession.get(material.session_id) ?? [];

            if (!existing[0] || material.created_at >= existing[0].created_at) {
              materialsBySession.set(material.session_id, [material]);
            }
          }
        }
      }

      const origin = publicOrigin(c);
      const speakers = sessions.map((session) => projectPublicSpeaker(
        session,
        origin,
        year,
        materialsBySession.get(session.id) ?? [],
      ));
      const updatedAt = sessions.reduce<string | null>((latest, session) => {
        if (!latest || session.updated_at > latest) return session.updated_at;

        return latest;
      }, null);
      const payload = { year, updatedAt, speakers };
      const etag = `"${createHash('sha256').update(JSON.stringify(payload)).digest('base64url').slice(0, 24)}"`;

      c.header('ETag', etag);
      c.header('Cache-Control', 'no-store');
      if (c.req.header('If-None-Match') === etag) return c.body(null, 304);

      return c.json(payload);
    } catch (error) {
      return internalErrorResponse(c, 'public_annual_conference_speakers_failed', error, 'Unable to load conference speakers.');
    }
  });

  app.get(PUBLIC_SPEAKER_SLIDE_PATH, async (c) => {
    const year = parseYear(c.req.param('year') ?? '');
    const sessionId = c.req.param('sessionId') ?? '';
    const materialId = c.req.param('materialId') ?? '';

    if (!year || !UUID_PATTERN.test(sessionId) || !UUID_PATTERN.test(materialId)) {
      return c.json({ error: 'Speaker slides not found.' }, 404);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: 'Speaker slides not found.' }, 404);
      const session = await getAnnualConferenceSession(sessionId);

      if (
        !session
        || session.edition_id !== edition.id
        || session.status !== 'confirmed'
        || !session.website_featured
      ) {
        return c.json({ error: 'Speaker slides not found.' }, 404);
      }

      if (!isSupabaseRuntimeEnabled(c)) {
        return c.json({ error: 'Speaker slides not found.' }, 404);
      }

      const client = getSupabaseAdminClient(c);
      const result = await client
        .from('annual_conference_speaker_materials' as never)
        .select('id, session_id, file_name, content_type, size_bytes, storage_path, created_at')
        .eq('id', materialId)
        .eq('edition_id', edition.id)
        .eq('session_id', session.id)
        .eq('published', true)
        .maybeSingle() as unknown as { data: PublishedSlideMaterial | null; error: unknown };

      if (result.error) throw result.error;
      if (!result.data) return c.json({ error: 'Speaker slides not found.' }, 404);

      const download = await client.storage.from(SPEAKER_MATERIALS_BUCKET).download(result.data.storage_path);

      if (download.error || !download.data) {
        return c.json({ error: 'Speaker slides not found.' }, 404);
      }

      const encodedName = encodeURIComponent(result.data.file_name)
        .replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

      c.header('Content-Type', result.data.content_type || 'application/octet-stream');
      c.header('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600');
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('Content-Disposition', `inline; filename="slides"; filename*=UTF-8''${encodedName}`);

      return c.body(await download.data.arrayBuffer());
    } catch (error) {
      return internalErrorResponse(c, 'public_annual_conference_speaker_slide_failed', error, 'Unable to load speaker slides.');
    }
  });

  app.get(PUBLIC_SPEAKER_PHOTO_PATH, async (c) => {
    const year = parseYear(c.req.param('year') ?? '');
    const sessionId = c.req.param('sessionId') ?? '';

    if (!year || !UUID_PATTERN.test(sessionId)) return c.json({ error: 'Speaker photo not found.' }, 404);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: 'Speaker photo not found.' }, 404);
      const session = await getAnnualConferenceSession(sessionId);

      if (
        !session
        || session.edition_id !== edition.id
        || session.status !== 'confirmed'
        || !session.website_featured
        || !session.headshot_photo_path
      ) {
        return c.json({ error: 'Speaker photo not found.' }, 404);
      }
      const cached = isSupabaseRuntimeEnabled(c)
        ? await downloadCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, session.headshot_photo_path, {
            maxBytes: MAX_PHOTO_BYTES,
            requireRasterImage: true,
          })
        : await readMockSessionHeadshot?.(session.id, session.headshot_photo_path) ?? null;

      if (!cached) return c.json({ error: 'Speaker photo not found.' }, 404);
      const requestedVersion = c.req.query('v')?.trim() ?? '';
      const currentVersion = photoVersionFor(session) ?? '';
      const cacheControl = requestedVersion && requestedVersion === currentVersion
        ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
        : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600';

      c.header('Content-Type', cached.contentType);
      c.header('Cache-Control', cacheControl);
      c.header('X-Content-Type-Options', 'nosniff');

      return c.body(cached.bytes);
    } catch (error) {
      return internalErrorResponse(c, 'public_annual_conference_speaker_photo_failed', error, 'Unable to load speaker photo.');
    }
  });

  app.patch(ORGANIZER_LINEUP_PATH, async (c) => {
    const adminError = await requireAdmin(c, ['owner', 'organizer', 'member']);

    if (adminError) return adminError;
    const yearParam = c.req.param('year') ?? '';
    const sessionId = c.req.param('sessionId') ?? '';

    if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
    if (!UUID_PATTERN.test(sessionId)) return c.json({ error: 'Speaker session not found.' }, 404);
    const year = Number(yearParam);
    const adminSession = c.get('adminSession') ?? await getAdminSession(c);

    if (!adminSession.authenticated) return c.json({ error: 'Conference access required.' }, 401);
    const isOwner = adminSession.role === 'owner';

    if (!isOwner) {
      const capabilityError = await requireAnnualConferenceCapability(c, year, 'speakers.participation.manage');

      if (capabilityError) return capabilityError;
    }
    const parsed = websiteLineupUpdateSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the website speaker details.' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) return c.json({ error: `Annual conference ${year} was not found.` }, 404);
      const existing = await getAnnualConferenceSession(sessionId);

      if (!existing || existing.edition_id !== edition.id || existing.status !== 'confirmed') {
        return c.json({ error: 'Confirmed speaker session not found.' }, 404);
      }
      if (!isOwner && parsed.data.featured !== undefined && parsed.data.featured !== existing.website_featured) {
        return c.json({ error: 'Only an Owner can publish or unpublish speakers on the website.' }, 403);
      }

      const nextFeatured = isOwner && parsed.data.featured !== undefined
        ? parsed.data.featured
        : existing.website_featured;
      const nextRole = parsed.data.role === undefined ? existing.website_role : normalizeOptionalLabel(parsed.data.role);
      const nextOrg = parsed.data.organization === undefined
        ? existing.website_organization
        : normalizeOptionalLabel(parsed.data.organization);
      const nextBio = parsed.data.bio === undefined ? existing.bio : normalizeOptionalLabel(parsed.data.bio);
      const rawSlidesUrl = parsed.data.slides_url === undefined ? undefined : normalizeOptionalLabel(parsed.data.slides_url);

      if (rawSlidesUrl && !safeHttpUrl(rawSlidesUrl)) {
        return c.json({ error: 'Slides URL must start with https:// or http://.' }, 400);
      }

      const nextSlidesUrl = rawSlidesUrl === undefined ? existing.slides_url : (rawSlidesUrl ? safeHttpUrl(rawSlidesUrl) : null);
      const updated = await updateAnnualConferenceSessionWebsiteLineup(existing.id, {
        website_featured: nextFeatured,
        website_role: nextRole,
        website_organization: nextOrg,
        ...(parsed.data.bio === undefined ? {} : { bio: nextBio }),
        ...(parsed.data.slides_url === undefined ? {} : { slides_url: nextSlidesUrl }),
      });

      if (!updated) return c.json({ error: 'Confirmed speaker session not found.' }, 404);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.speaker_website_lineup.update',
        targetType: 'annual_conference_session',
        targetId: updated.id,
        metadata: {
          edition_year: year,
          website_featured: updated.website_featured,
          has_role: Boolean(updated.website_role),
          has_organization: Boolean(updated.website_organization),
          has_bio: Boolean(updated.bio),
          has_slides_url: Boolean(updated.slides_url),
        },
      }).catch(() => undefined);

      return c.json({
        website_lineup: {
          featured: updated.website_featured,
          role: updated.website_role,
          organization: updated.website_organization,
          bio: updated.bio,
          slides_url: updated.slides_url,
          featured_at: updated.website_featured_at,
        },
      });
    } catch (error) {
      return internalErrorResponse(
        c,
        'annual_conference_speaker_website_lineup_update_failed',
        error,
        'Unable to update the speaker website lineup.',
      );
    }
  });
}
