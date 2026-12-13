import { createHash, randomUUID } from 'node:crypto';
import type { Context, Hono } from 'hono';
import {
  deleteMockSessionHeadshot,
  getAnnualConferenceSession,
  getAnnualConferenceSpeakerIntakeLink,
  getAnnualConferenceSpeakerSubmission,
  readMockSessionHeadshot,
  saveMockSessionHeadshot,
  updateAnnualConferenceSessionHeadshot,
  type AnnualConferenceSession,
} from '@/lib/annual-conference-speakers';
import { DEVCON26_SOCIAL_CARD_BUCKET, validateDevcon26SocialCardImage } from '@/lib/annual-conference-social-cards';
import { safeHeadshotImageUrl, safePublicResourceUrl } from '@/lib/safe-url';
import { ensureSpeakerSocialCard, removeSocialCardStorageObject, type AnnualConferenceSocialCard } from '@/lib/supabase/annual-conference-social-cards';
import * as supabaseServer from '@/lib/supabase/server';
import { getAnnualConferenceEditionByYear, requireAnnualConferenceCapability } from '@/server/annual-conference-request';
import { enforcePublicRateLimit, publicClientKey } from '@/server/http/public-intake-protection';
import { downloadCachedStorageObject, sniffRasterImageType } from '@/server/http/storage-edge-cache';
import type { AppBindings } from '@/server/http/app-bindings';

const workspace = '/api/conferences/:year/speaker-intake/:token/headshot';
const organizerHeadshot = '/api/annual-conference/:year/speaker-headshots/:sessionId';
const organizerPhoto = `${organizerHeadshot}/photo`;

function supabaseEnabled(c: Context<AppBindings>): boolean {
  try {
    return typeof supabaseServer.isSupabaseRuntimeEnabled === 'function' ? supabaseServer.isSupabaseRuntimeEnabled(c) : true;
  } catch {
    return true;
  }
}

function version(path: string) {
  return createHash('sha256').update(path).digest('base64url');
}

function dto(session: AnnualConferenceSession, card: AnnualConferenceSocialCard | null) {
  const path = card && !card.revoked_at ? card.photo_path : null;

  return {
    headshot: { source: session.headshot_photo_path ? 'photo' : session.headshot_url ? 'link' : 'none', url: session.headshot_url ?? null, revision: session.headshot_revision ?? 0, photo_available: Boolean(session.headshot_photo_path) },
    badge_photo: { available: Boolean(path), version: path ? version(path) : null },
  };
}

async function resolve(
  c: Context<AppBindings>,
  organizer = false,
  organizerCapability: 'speakers.participation.view' | 'speakers.participation.manage' = 'speakers.participation.view',
) {
  const year = c.req.param('year') ?? '';

  if (!/^\d{4}$/.test(year)) return null;
  if (organizer) {
    const denied = await requireAnnualConferenceCapability(c, Number(year), organizerCapability);

    if (denied) return denied;
  }
  const edition = await getAnnualConferenceEditionByYear(Number(year), c);

  if (!edition) return null;
  const token = c.req.param('token');
  const link = organizer ? null : token && token.length <= 200 ? await getAnnualConferenceSpeakerIntakeLink(edition.id, token) : null;

  if (!organizer && (!link || link.revoked_at || !link.speaker_submission_id || !link.workspace_session_id)) return null;
  const sessionId = organizer ? c.req.param('sessionId') : link?.workspace_session_id;

  if (!sessionId) return null;
  const session = await getAnnualConferenceSession(sessionId);

  if (!session || session.edition_id !== edition.id || session.status !== 'confirmed') return null;
  if (!session.speaker_submission_id) {
    if (!organizer) return null;

    return { session, edition, submission: null, speakerName: session.speaker_name };
  }
  const submission = await getAnnualConferenceSpeakerSubmission(session.speaker_submission_id);

  if (!submission || submission.edition_id !== edition.id || submission.status !== 'selected' || submission.selected_session_id !== session.id) return null;
  if (!organizer && (!link || link.speaker_submission_id !== submission.id || submission.selected_intake_link_id !== link.id)) return null;

  return { session, edition, submission, speakerName: submission.speaker_name };
}

async function cardFor(c: Context<AppBindings>, resolved: NonNullable<Exclude<Awaited<ReturnType<typeof resolve>>, Response>>) {
  return ensureSpeakerSocialCard({ editionId: resolved.edition.id, sessionId: resolved.session.id, name: resolved.speakerName }, c);
}

function revision(c: Context<AppBindings>): number | null {
  const raw = c.req.header('X-Headshot-Revision');

  if (!raw || !/^(0|[1-9]\d*)$/.test(raw)) return null;
  const value = Number(raw);

  return Number.isSafeInteger(value) && value < 2147483647 ? value : null;
}

export function registerAnnualConferenceSpeakerHeadshotRoutes(app: Hono<AppBindings>) {
  for (const [path, organizer] of [[`${workspace}/photo`, false], [organizerPhoto, true]] as const) {
    app.get(path, async (c) => {
      c.header('Cache-Control', 'private, no-store');
      const resolved = await resolve(c, organizer);

      if (resolved instanceof Response) return resolved;
      if (!resolved?.session.headshot_photo_path) return c.json({ error: 'Headshot not found.' }, 404);
      const cached = supabaseEnabled(c)
        ? await downloadCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, resolved.session.headshot_photo_path, {
            maxBytes: 5 * 1024 * 1024,
            requireRasterImage: true,
          })
        : await readMockSessionHeadshot(resolved.session.id, resolved.session.headshot_photo_path);

      if (!cached) return c.json({ error: 'Headshot not found.' }, 404);
      const type = cached.contentType;

      c.header('Content-Type', type);
      c.header('X-Content-Type-Options', 'nosniff');
      if (organizer && c.req.query('inline') !== '1') {
        const extension = type === 'image/jpeg' ? 'jpg' : type.slice('image/'.length);

        c.header('Content-Disposition', `attachment; filename="speaker-headshot.${extension}"`);
      }

      return c.body(cached.bytes);
    });
  }

  app.get(organizerHeadshot, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const resolved = await resolve(c, true, 'speakers.participation.view');

    if (resolved instanceof Response) return resolved;
    if (!resolved) return c.json({ error: 'Speaker session not found.' }, 404);

    return c.json(dto(resolved.session, null));
  });

  app.post(organizerPhoto, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const resolved = await resolve(c, true, 'speakers.participation.manage');

    if (resolved instanceof Response) return resolved;
    if (!resolved) return c.json({ error: 'Speaker session not found.' }, 404);
    const expected = revision(c) ?? (resolved.session.headshot_revision ?? 0);

    if (expected !== (resolved.session.headshot_revision ?? 0)) {
      return c.json({ error: 'The headshot changed. Refresh and try again.' }, 409);
    }
    try {
      const file = (await c.req.parseBody()).file;

      if (!(file instanceof File) || validateDevcon26SocialCardImage(file)) {
        return c.json({ error: 'Choose an AVIF, JPEG, PNG, or WebP image up to 5MB.' }, 400);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = sniffRasterImageType(bytes);

      if (!type || type !== file.type) return c.json({ error: 'Image content does not match its type.' }, 400);
      const destination = `headshots/${resolved.session.id}/${randomUUID()}`;

      if (supabaseEnabled(c)) {
        const storage = supabaseServer.getSupabaseAdminClient(c).storage.from(DEVCON26_SOCIAL_CARD_BUCKET);
        const uploaded = await storage.upload(destination, bytes, { contentType: type, upsert: false });

        if (uploaded.error) throw new Error('Upload failed.');
      } else {
        await saveMockSessionHeadshot(resolved.session.id, destination, bytes, type);
      }
      const previousHeadshotPath = resolved.session.headshot_photo_path;
      const updated = await updateAnnualConferenceSessionHeadshot(resolved.session.id, expected, {
        headshot_url: null,
        headshot_photo_path: destination,
      });

      if (!updated) {
        if (supabaseEnabled(c)) await removeSocialCardStorageObject(destination, c);

        return c.json({ error: 'The headshot changed. Refresh and try again.' }, 409);
      }
      if (supabaseEnabled(c) && previousHeadshotPath && previousHeadshotPath !== destination) {
        await removeSocialCardStorageObject(previousHeadshotPath, c);
      }

      return c.json(dto(updated, null));
    } catch {
      return c.json({ error: 'Unable to save the headshot. Please try again.' }, 503);
    }
  });

  app.delete(organizerHeadshot, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const resolved = await resolve(c, true, 'speakers.participation.manage');

    if (resolved instanceof Response) return resolved;
    if (!resolved) return c.json({ error: 'Speaker session not found.' }, 404);
    const expected = revision(c) ?? (resolved.session.headshot_revision ?? 0);

    if (expected !== (resolved.session.headshot_revision ?? 0)) {
      return c.json({ error: 'The headshot changed. Refresh and try again.' }, 409);
    }
    try {
      const previousHeadshotPath = resolved.session.headshot_photo_path;
      const updated = await updateAnnualConferenceSessionHeadshot(resolved.session.id, expected, {
        headshot_url: null,
        headshot_photo_path: null,
      });

      if (!updated) return c.json({ error: 'The headshot changed. Refresh and try again.' }, 409);
      if (previousHeadshotPath) {
        if (supabaseEnabled(c)) await removeSocialCardStorageObject(previousHeadshotPath, c);
        else await deleteMockSessionHeadshot(resolved.session.id);
      }

      return c.json(dto(updated, null));
    } catch {
      return c.json({ error: 'Unable to remove the headshot. Please try again.' }, 503);
    }
  });
  app.get(workspace, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const resolved = await resolve(c);

    if (resolved instanceof Response) return resolved;
    if (!resolved) return c.json({ error: 'This speaker workspace is unavailable.' }, 404);

    return c.json(dto(resolved.session, await cardFor(c, resolved)));
  });

  for (const method of ['post', 'patch', 'delete'] as const) {
    const path = method === 'post' ? `${workspace}/photo` : workspace;

    app[method](path, async (c) => {
      c.header('Cache-Control', 'private, no-store');
      const limited = await enforcePublicRateLimit(c, { action: 'speaker_headshot', clientKey: publicClientKey(c), maxAttempts: 60, windowSeconds: 3600 }, 'Too many attempts. Please try again later.');

      if (limited) return limited;
      const resolved = await resolve(c);

      if (resolved instanceof Response) return resolved;
      if (!resolved) return c.json({ error: 'This speaker workspace is unavailable.' }, 404);
      const expected = revision(c);

      if (expected === null) return c.json({ error: 'A headshot revision is required.' }, 400);
      if (expected !== (resolved.session.headshot_revision ?? 0)) return c.json({ error: 'The headshot changed. Refresh and try again.' }, 409);
      let card = await cardFor(c, resolved);
      let selection: { headshot_url: string | null; headshot_photo_path: string | null } = { headshot_url: null, headshot_photo_path: null };
      const storage = supabaseServer.getSupabaseAdminClient(c).storage.from(DEVCON26_SOCIAL_CARD_BUCKET);

      try {
        if (method === 'post') {
          const file = (await c.req.parseBody()).file;

          if (!(file instanceof File) || validateDevcon26SocialCardImage(file)) return c.json({ error: 'Choose an AVIF, JPEG, PNG, or WebP image up to 5MB.' }, 400);
          const bytes = new Uint8Array(await file.arrayBuffer());
          const type = sniffRasterImageType(bytes);

          if (!type || type !== file.type) return c.json({ error: 'Image content does not match its type.' }, 400);
          const destination = `headshots/${resolved.session.id}/${randomUUID()}`;
          const uploaded = await storage.upload(destination, bytes, { contentType: type, upsert: false });

          if (uploaded.error) throw new Error('Upload failed.');
          selection = { headshot_url: null, headshot_photo_path: destination };
        } else if (method === 'patch') {
          const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;

          if (body?.source === 'link' && Object.keys(body).every(key => ['source', 'url'].includes(key))) {
            const publicUrl = typeof body.url === 'string' ? safePublicResourceUrl(body.url) : null;

            if (!publicUrl) return c.json({ error: 'Enter a valid HTTPS link.' }, 400);
            const url = safeHeadshotImageUrl(publicUrl);

            if (!url) {
              return c.json({ error: 'Paste a direct image link instead of a cloud drive viewer page, or upload the photo file.' }, 400);
            }
            selection = { headshot_url: url, headshot_photo_path: null };
          } else if (body?.source === 'badge' && Object.keys(body).every(key => ['source', 'badge_version'].includes(key))) {
            const badgePath = card && !card.revoked_at ? card.photo_path : null;

            if (!badgePath || body.badge_version !== version(badgePath)) return c.json({ error: 'The badge photo changed. Refresh and try again.' }, 409);
            const cachedBadge = await downloadCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, badgePath, {
              maxBytes: 5 * 1024 * 1024,
              requireRasterImage: true,
            });

            if (!cachedBadge) return c.json({ error: 'The badge photo changed. Refresh and try again.' }, 409);
            const destination = `headshots/${resolved.session.id}/${randomUUID()}`;
            const copied = await storage.copy(badgePath, destination);

            if (copied.error) throw new Error('Copy failed.');
            card = await cardFor(c, resolved);
            if (!card || card.revoked_at || card.photo_path !== badgePath) return c.json({ error: 'The badge photo changed. Refresh and try again.' }, 409);
            selection = { headshot_url: null, headshot_photo_path: destination };
          } else return c.json({ error: 'Choose a headshot source.' }, 400);
        }
        const current = await resolve(c);

        if (!current || current instanceof Response || current.session.id !== resolved.session.id || current.submission?.id !== resolved.submission?.id) {
          return c.json({ error: 'This speaker workspace is unavailable.' }, 404);
        }
        const previousHeadshotPath = resolved.session.headshot_photo_path;
        const updated = await updateAnnualConferenceSessionHeadshot(resolved.session.id, expected, selection);

        if (!updated) {
          if (selection.headshot_photo_path) {
            await removeSocialCardStorageObject(selection.headshot_photo_path, c);
          }

          return c.json({ error: 'The headshot changed. Refresh and try again.' }, 409);
        }
        if (previousHeadshotPath && previousHeadshotPath !== selection.headshot_photo_path) {
          await removeSocialCardStorageObject(previousHeadshotPath, c);
        }

        return c.json(dto(updated, card));
      } catch {
        return c.json({ error: 'Unable to save the headshot. Please try again.' }, 503);
      }
    });
  }
}
