import type { Context, Hono } from 'hono';
import { EMS_PUBLIC_MEETUP_MEDIA_PREFIX, isValidMeetupMediaObjectPath } from '@/lib/event-cover';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { downloadCachedStorageObject } from '@/server/http/storage-edge-cache';

const MEETUP_MEDIA_BUCKET = 'meetup-media';
const MEETUP_MEDIA_MAX_BYTES = 5 * 1024 * 1024;
const EVENT_MEDIA_CACHE_CONTROL = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400, immutable';
const APPROVED_SUBMISSION_COVER_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';

async function isApprovedPublishedSubmissionCover(c: Context<AppBindings>, objectPath: string): Promise<boolean> {
  const escaped = objectPath.replace(/[%_\\]/g, '\\$&');
  const lookup = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('id')
    .is('deleted_at', null)
    .eq('publication_status', 'published')
    .eq('moderation_status', 'approved')
    .ilike('cover_url', `%/${escaped}`)
    .limit(1);

  if (lookup.error) throw new Error(lookup.error.message);

  return Boolean(lookup.data && lookup.data.length > 0);
}

export function registerPublicMeetupMediaRoutes(app: Hono<AppBindings>): void {
  app.get(`${EMS_PUBLIC_MEETUP_MEDIA_PREFIX}*`, async (c) => {
    const rawSuffix = c.req.path.startsWith(EMS_PUBLIC_MEETUP_MEDIA_PREFIX)
      ? c.req.path.slice(EMS_PUBLIC_MEETUP_MEDIA_PREFIX.length)
      : '';

    let objectPath = '';

    try {
      objectPath = decodeURIComponent(rawSuffix);
    } catch {
      c.header('Cache-Control', 'no-store');

      return c.json({ error: 'Media not found.' }, 404);
    }

    if (!isValidMeetupMediaObjectPath(objectPath)) {
      c.header('Cache-Control', 'no-store');

      return c.json({ error: 'Media not found.' }, 404);
    }

    if (!isSupabaseRuntimeEnabled(c)) {
      c.header('Cache-Control', 'no-store');

      return c.json({ error: 'Media unavailable.' }, 404);
    }

    try {
      const isSubmissionCover = objectPath.startsWith('event-submissions/covers/');

      if (isSubmissionCover && !(await isApprovedPublishedSubmissionCover(c, objectPath))) {
        c.header('Cache-Control', 'no-store');

        return c.json({ error: 'Media not found.' }, 404);
      }

      const cached = await downloadCachedStorageObject(c, MEETUP_MEDIA_BUCKET, objectPath, {
        maxBytes: MEETUP_MEDIA_MAX_BYTES,
        requireRasterImage: true,
      });

      if (!cached) {
        c.header('Cache-Control', 'no-store');

        return c.json({ error: 'Media not found.' }, 404);
      }

      c.header('Content-Type', cached.contentType);
      c.header(
        'Cache-Control',
        isSubmissionCover ? APPROVED_SUBMISSION_COVER_CACHE_CONTROL : EVENT_MEDIA_CACHE_CONTROL,
      );
      c.header('X-Content-Type-Options', 'nosniff');

      return c.body(cached.bytes);
    } catch (error) {
      return internalErrorResponse(c, 'public_meetup_media_failed', error, 'Unable to load event media.');
    }
  });
}
