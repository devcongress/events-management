import { createHash } from 'crypto';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { getAnnualConferenceSession, getAnnualConferenceSpeakerIntakeLink, getAnnualConferenceSpeakerSubmission } from '@/lib/annual-conference-speakers';
import { DEVCON26_SOCIAL_CARD_BUCKET, normalizeDevcon26SocialCardName, validateDevcon26SocialCardCrop, validateDevcon26SocialCardImage } from '@/lib/annual-conference-social-cards';
import { ensureSpeakerSocialCard, removeSocialCardStorageObject, removeSpeakerSocialCardPhoto, updateSupabaseAnnualConferenceSocialCard, uploadSupabaseAnnualConferenceSocialCardPhoto, type AnnualConferenceSocialCard } from '@/lib/supabase/annual-conference-social-cards';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { getAnnualConferenceEditionByYear, requireAnnualConferenceCapability } from '@/server/annual-conference-request';
import { enforcePublicRateLimit, publicClientKey } from '@/server/http/public-intake-protection';
import { downloadCachedStorageObject } from '@/server/http/storage-edge-cache';
import type { AppBindings } from '@/server/http/app-bindings';

const workspace = '/api/conferences/:year/speaker-intake/:token/badge';
const admin = '/api/annual-conference/:year/speaker-badges/:sessionId';
const updateSchema = z.object({ display_name: z.string().trim().min(1).max(120), crop: z.object({ x: z.number(), y: z.number(), scale: z.number() }) }).strict();

function photoVersion(path: string) {
  return createHash('sha256').update(path).digest('base64url');
}

function response(card: AnnualConferenceSocialCard, headshotPath: string | null) {
  const path = card.photo_path || headshotPath;

  return {
    display_name: card.display_name,
    role: 'speaker',
    crop: { x: card.crop_x, y: card.crop_y, scale: card.crop_scale },
    photo_available: Boolean(path),
    photo_version: path ? photoVersion(path) : null,
    photo_source: card.photo_path ? 'custom' : headshotPath ? 'headshot' : 'none',
    headshot_available: Boolean(headshotPath),
  };
}

async function resolveCard(c: Context<AppBindings>, organizer: boolean) {
  const year = c.req.param('year');

  if (year !== '2026') return null;
  if (organizer) {
    const denied = await requireAnnualConferenceCapability(c, Number(year), 'speakers.participation.view');

    if (denied) return denied;
  }
  const edition = await getAnnualConferenceEditionByYear(Number(year), c);

  if (!edition) return null;
  let sessionId = c.req.param('sessionId');
  let link: Awaited<ReturnType<typeof getAnnualConferenceSpeakerIntakeLink>>;

  if (!organizer) {
    const token = c.req.param('token');

    if (!token || token.length > 200) return null;
    link = await getAnnualConferenceSpeakerIntakeLink(edition.id, token);
    if (!link || link.revoked_at || !link.speaker_submission_id || !link.workspace_session_id) return null;
    sessionId = link.workspace_session_id;
  }
  if (!sessionId) return null;
  const session = await getAnnualConferenceSession(sessionId);

  if (!session || session.edition_id !== edition.id || session.status !== 'confirmed') return null;
  let speakerName = session.speaker_name;

  if (session.speaker_submission_id) {
    const submission = await getAnnualConferenceSpeakerSubmission(session.speaker_submission_id);

    if (!submission || submission.edition_id !== edition.id || submission.status !== 'selected' || submission.selected_session_id !== session.id) return null;
    if (!organizer && (!link || link.speaker_submission_id !== submission.id || submission.selected_intake_link_id !== link.id)) return null;
    speakerName = submission.speaker_name;
  } else if (!organizer) {
    return null;
  }

  const card = await ensureSpeakerSocialCard({ editionId: edition.id, sessionId: session.id, name: speakerName }, c);
  const headshotPrefix = `headshots/${session.id}/`;
  const headshotName = session.headshot_photo_path?.startsWith(headshotPrefix) ? session.headshot_photo_path.slice(headshotPrefix.length) : null;
  const headshotPath = headshotName && /^[a-zA-Z0-9-]+$/.test(headshotName) ? session.headshot_photo_path : null;

  return card ? { card, headshotPath } : null;
}

export function registerAnnualConferenceSpeakerBadgeRoutes(app: Hono<AppBindings>) {
  app.get('/api/annual-conference/:year/speakers/storage', async (c) => {
    c.header('Cache-Control', 'no-store');
    const year = c.req.param('year');

    if (year !== '2026') return c.json({ error: 'Speaker badge storage is unavailable for this edition.' }, 404);
    const denied = await requireAnnualConferenceCapability(c, Number(year), 'speakers.participation.view');

    if (denied) return denied;
    try {
      const edition = await getAnnualConferenceEditionByYear(Number(year), c);

      if (!edition) return c.json({ error: 'Conference edition not found.' }, 404);
      const result = await getSupabaseAdminClient(c).rpc('annual_conference_speaker_badge_storage_usage' as never, { p_edition_id: edition.id } as never);
      const row = Array.isArray(result.data) ? result.data[0] as Record<string, unknown> | undefined : undefined;
      const keys = ['speaker_photo_count', 'speaker_photo_bytes', 'shared_bucket_bytes'] as const;

      if (result.error || !row || keys.some(key => row[key] === null || !Number.isSafeInteger(Number(row[key])) || Number(row[key]) < 0)) {
        return c.json({ error: 'Speaker badge storage usage is unavailable.' }, 503);
      }

      return c.json({
        speaker_photo_count: Number(row.speaker_photo_count),
        speaker_photo_bytes: Number(row.speaker_photo_bytes),
        shared_bucket_bytes: Number(row.shared_bucket_bytes),
      });
    } catch {
      return c.json({ error: 'Speaker badge storage usage is unavailable.' }, 503);
    }
  });

  for (const [path, organizer] of [[workspace, false], [admin, true]] as const) {
    app.get(path, async (c) => {
      c.header('Cache-Control', 'no-store');
      const resolved = await resolveCard(c, organizer);

      if (resolved instanceof Response) return resolved;
      const card = resolved?.card;

      if (!card || card.revoked_at) return c.json({ error: 'This speaker badge is unavailable.' }, 404);

      return c.json({ card: response(card, resolved!.headshotPath) });
    });
    app.get(`${path}/photo`, async (c) => {
      c.header('Cache-Control', 'no-store');
      const resolved = await resolveCard(c, organizer);

      if (resolved instanceof Response) return resolved;
      const card = resolved?.card;

      if (!card || card.revoked_at) return c.json({ error: 'Badge photo not found.' }, 404);
      const path = card.photo_path || resolved?.headshotPath;

      if (!path) return c.json({ error: 'Badge photo not found.' }, 404);
      const cached = await downloadCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, path, {
        maxBytes: 5 * 1024 * 1024,
        requireRasterImage: true,
      });

      if (!cached) return c.json({ error: 'Badge photo not found.' }, 404);
      c.header('Content-Type', cached.contentType);
      c.header('X-Content-Type-Options', 'nosniff');

      return c.body(cached.bytes);
    });
  }
  app.patch(workspace, async (c) => {
    c.header('Cache-Control', 'no-store');
    const limited = await enforcePublicRateLimit(c, { action: 'speaker_badge_update', clientKey: publicClientKey(c), maxAttempts: 60, windowSeconds: 3600 }, 'Too many attempts. Please try again later.');

    if (limited) return limited;
    const resolved = await resolveCard(c, false);

    if (resolved instanceof Response) return resolved;
    const card = resolved?.card;

    if (!card || card.revoked_at) return c.json({ error: 'This speaker badge is unavailable.' }, 404);
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success || !validateDevcon26SocialCardCrop(parsed.data.crop)) return c.json({ error: 'Check the name and crop settings.' }, 400);
    const name = normalizeDevcon26SocialCardName(parsed.data.display_name);

    if (!name) return c.json({ error: 'Check the display name.' }, 400);
    const updated = await updateSupabaseAnnualConferenceSocialCard(card.id, { displayName: name, crop: parsed.data.crop }, c);

    if (!updated) return c.json({ error: 'Unable to save badge.' }, 503);

    return c.json({ card: response(updated, resolved!.headshotPath) });
  });
  app.post(`${workspace}/photo`, async (c) => {
    c.header('Cache-Control', 'no-store');
    const limited = await enforcePublicRateLimit(c, { action: 'speaker_badge_photo', clientKey: publicClientKey(c), maxAttempts: 12, windowSeconds: 3600 }, 'Too many attempts. Please try again later.');

    if (limited) return limited;
    const resolved = await resolveCard(c, false);

    if (resolved instanceof Response) return resolved;
    const card = resolved?.card;

    if (!card || card.revoked_at) return c.json({ error: 'This speaker badge is unavailable.' }, 404);
    const file = (await c.req.parseBody()).photo;

    if (!(file instanceof File)) return c.json({ error: 'Choose an image.' }, 400);
    const error = validateDevcon26SocialCardImage(file);

    if (error) return c.json({ error }, 400);
    const previousPath = card.photo_path;
    let photoPath: string;

    try {
      photoPath = await uploadSupabaseAnnualConferenceSocialCardPhoto(card.id, file, c);
    } catch (cause) {
      const mismatch = cause instanceof Error && cause.message.includes('Image content does not match');

      return c.json({ error: mismatch ? cause.message : 'Unable to save badge photo.' }, mismatch ? 400 : 503);
    }
    const updated = await updateSupabaseAnnualConferenceSocialCard(card.id, { photoPath }, c);

    if (!updated) {
      await removeSocialCardStorageObject(photoPath, c);

      return c.json({ error: 'Unable to save badge photo.' }, 503);
    }
    if (previousPath && previousPath !== photoPath) {
      await removeSocialCardStorageObject(previousPath, c);
    }

    return c.json({ card: response(updated, resolved!.headshotPath) });
  });

  app.delete(`${workspace}/photo`, async (c) => {
    c.header('Cache-Control', 'no-store');
    const limited = await enforcePublicRateLimit(c, { action: 'speaker_badge_photo', clientKey: publicClientKey(c), maxAttempts: 12, windowSeconds: 3600 }, 'Too many attempts. Please try again later.');

    if (limited) return limited;
    const resolved = await resolveCard(c, false);

    if (resolved instanceof Response) return resolved;
    const card = resolved?.card;

    if (!card || card.revoked_at) return c.json({ error: 'This speaker badge is unavailable.' }, 404);
    if (!card.photo_path) return c.json({ card: response(card, resolved!.headshotPath) });
    if (c.req.header('X-Badge-Photo-Version') !== photoVersion(card.photo_path)) {
      return c.json({ error: 'The badge photo changed. Refresh and try again.' }, 409);
    }

    try {
      const updated = await removeSpeakerSocialCardPhoto(card.id, card.photo_path, c);

      if (!updated) return c.json({ error: 'The badge photo changed. Refresh and try again.' }, 409);

      return c.json({ card: response(updated, resolved!.headshotPath) });
    } catch {
      return c.json({ error: 'Unable to remove the badge photo. Please try again.' }, 503);
    }
  });

}
