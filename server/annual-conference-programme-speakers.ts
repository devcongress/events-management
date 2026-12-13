import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import {
  annualConferenceParticipantCategoryLabels,
  deleteMockSessionHeadshot,
  getAnnualConferenceSession,
  getAnnualConferenceSpeakerSubmissions,
  listDirectAnnualConferenceSessions,
  readMockSessionHeadshot,
  saveMockSessionHeadshot,
  updateAnnualConferenceSessionHeadshot,
  type AnnualConferenceParticipantCategory,
  type AnnualConferenceSpeakerSubmission,
} from '@/lib/annual-conference-speakers';
import { DEVCON26_SOCIAL_CARD_BUCKET } from '@/lib/annual-conference-social-cards';
import { readData, updateData } from '@/lib/mock-db';
import { safeHeadshotImageUrl } from '@/lib/safe-url';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { createAnnualConferenceRepository } from '@/server/annual-conference-repository';
import { createAnnualConferenceProgrammeRepository } from '@/server/annual-conference-programme-repository';
import { downloadCachedStorageObject, evictCachedStorageObject } from '@/server/http/storage-edge-cache';
import { isPanelProgrammeType, type ProgrammeRow } from '@/lib/annual-conference-programme';

const FILE = 'annual-conference-programme-photos';

type Photo = { id: string; path: string; data?: string; type?: string };

export class ProgrammePhotoConflict extends Error {}

function localSpeakerId(email: string): string {
  const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');

  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function chunks<T>(items: T[], size = 100): T[][] {
  const unique = [...new Set(items)];
  const result: T[][] = [];

  for (let index = 0; index < unique.length; index += size) result.push(unique.slice(index, index + size));

  return result;
}

export type PublicProgrammeSpeaker = Pick<AnnualConferenceSpeakerSubmission, 'id' | 'speaker_profile_id' | 'speaker_name'> & {
  source?: 'cfp' | 'direct';
  participant_category?: AnnualConferenceParticipantCategory;
  profile_url?: string | null;
  website_featured?: boolean;
};

export type AcceptedProgrammeProposalEntry = PublicProgrammeSpeaker & {
  edition_id: string;
  title: string;
  abstract: string | null;
  status: 'selected';
};

export async function publicProgrammeEditionId(year: number, c: Context): Promise<string | null> {
  if (!isSupabaseRuntimeEnabled(c)) {
    return (await createAnnualConferenceRepository(c).listEditions()).find((item) => item.year === year)?.id ?? null;
  }
  const result = await getSupabaseAdminClient(c).from('annual_conference_editions').select('id').eq('year', year).maybeSingle();

  if (result.error) throw new Error('Unable to load conference edition.');

  return result.data?.id ?? null;
}

export async function publicProgrammeRows(editionId: string, c: Context): Promise<ProgrammeRow[]> {
  if (!isSupabaseRuntimeEnabled(c)) return (await createAnnualConferenceProgrammeRepository(c).get(editionId)).rows;
  const result = await getSupabaseAdminClient(c).from('annual_conference_programmes' as never).select('rows').eq('edition_id', editionId).maybeSingle() as unknown as { data: { rows: ProgrammeRow[] } | null; error: unknown };

  if (result.error) throw new Error('Unable to load programme.');

  return result.data?.rows ?? [];
}

export async function publicProgrammeSpeakers(editionId: string, ids: string[], c: Context, profileId?: string): Promise<PublicProgrammeSpeaker[]> {
  if (!ids.length) return [];
  if (!isSupabaseRuntimeEnabled(c)) {
    return (await acceptedProgrammeProposals(editionId, c))
      .filter((item) => ids.includes(item.id) && (!profileId || programmeSpeakerId(item) === profileId))
      .map(({ id, speaker_profile_id, speaker_name, source, participant_category, profile_url, website_featured }) => ({
        id,
        speaker_profile_id,
        speaker_name,
        source,
        participant_category,
        profile_url,
        website_featured,
      }));
  }
  const output: PublicProgrammeSpeaker[] = [];

  for (const batch of chunks(ids)) {
    const [submissionsResult, directSessionsResult] = await Promise.all([
      getSupabaseAdminClient(c).from('annual_conference_speaker_submissions')
        .select('id, speaker_profile_id, speaker_name').eq('edition_id', editionId).eq('status', 'selected').in('id', batch),
      getSupabaseAdminClient(c).from('annual_conference_sessions')
        .select('id, speaker_name, participant_category, profile_url, website_featured')
        .eq('edition_id', editionId).eq('status', 'confirmed').is('speaker_submission_id', null).in('id', batch),
    ]);

    if (submissionsResult.error || directSessionsResult.error) throw new Error('Unable to load programme speakers.');
    output.push(
      ...(submissionsResult.data ?? [])
        .map((item) => ({ ...item, source: 'cfp' as const }))
        .filter((item) => !profileId || programmeSpeakerId(item) === profileId),
      ...(directSessionsResult.data ?? [])
        .map((item) => ({
          id: item.id,
          speaker_profile_id: null,
          speaker_name: item.speaker_name,
          source: 'direct' as const,
          participant_category: item.participant_category,
          profile_url: item.profile_url ?? null,
          website_featured: Boolean(item.website_featured),
        }))
        .filter((item) => !profileId || programmeSpeakerId(item) === profileId),
    );
  }

  return output;
}

export async function acceptedProgrammeProposals(editionId: string, c: Context): Promise<AcceptedProgrammeProposalEntry[]> {
  let cfpProposals: AcceptedProgrammeProposalEntry[];

  if (isSupabaseRuntimeEnabled(c)) {
    const result = await getSupabaseAdminClient(c).from('annual_conference_speaker_submissions')
      .select('id, edition_id, speaker_profile_id, speaker_name, title, abstract, status')
      .eq('edition_id', editionId).eq('status', 'selected');

    if (result.error) throw new Error('Unable to load conference speaker proposals.');
    cfpProposals = (result.data ?? []).map((row) => ({
      id: row.id,
      edition_id: row.edition_id,
      speaker_profile_id: row.speaker_profile_id,
      speaker_name: row.speaker_name,
      title: row.title,
      abstract: row.abstract,
      status: 'selected' as const,
      source: 'cfp' as const,
      participant_category: 'speaker' as const,
    }));
  } else {
    const submissions = await getAnnualConferenceSpeakerSubmissions(editionId);
    const profiles = new Map(submissions.filter((item) => item.speaker_profile_id).map((item) => [item.speaker_email.trim().toLowerCase(), item.speaker_profile_id!]));

    cfpProposals = submissions.filter((item) => item.status === 'selected').map((item) => ({
      id: item.id,
      edition_id: item.edition_id,
      speaker_profile_id: item.speaker_profile_id ?? profiles.get(item.speaker_email.trim().toLowerCase()) ?? localSpeakerId(item.speaker_email),
      speaker_name: item.speaker_name,
      title: item.title,
      abstract: item.abstract,
      status: 'selected' as const,
      source: 'cfp' as const,
      participant_category: 'speaker' as const,
    }));
  }

  const directSessions = await listDirectAnnualConferenceSessions(editionId);
  const directEntries: AcceptedProgrammeProposalEntry[] = directSessions.map((session) => {
    const category = session.participant_category ?? 'speaker';

    return {
      id: session.id,
      edition_id: session.edition_id,
      speaker_profile_id: null,
      speaker_name: session.speaker_name,
      title: session.website_role ?? annualConferenceParticipantCategoryLabels[category],
      abstract: session.bio ?? null,
      status: 'selected' as const,
      source: 'direct' as const,
      participant_category: category,
      profile_url: session.profile_url ?? null,
      website_featured: session.website_featured,
    };
  });

  return [...cfpProposals, ...directEntries];
}

export function programmeSpeakerId(proposal: PublicProgrammeSpeaker): string {
  return proposal.speaker_profile_id ?? proposal.id;
}

export async function programmePhotoPaths(ids: string[], c: Context): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  if (!isSupabaseRuntimeEnabled(c)) return new Map((await readData<Photo>(FILE)).filter((item) => ids.includes(item.id)).map((item) => [item.id, item.path]));
  const paths = new Map<string, string>();

  for (const batch of chunks(ids)) {
    const result = await getSupabaseAdminClient(c).from('annual_conference_speaker_profiles' as never)
      .select('id, programme_photo_path').in('id', batch) as unknown as { data: { id: string; programme_photo_path: string | null }[] | null; error: unknown };

    if (result.error) throw new Error('Unable to load speaker photos.');
    for (const item of result.data ?? []) if (item.programme_photo_path) paths.set(item.id, item.programme_photo_path);
  }

  return paths;
}

export type SessionHeadshotFallback = { storagePath?: string; externalUrl?: string };

export async function programmeSessionHeadshots(
  editionId: string,
  proposals: PublicProgrammeSpeaker[],
  c: Context,
): Promise<Map<string, SessionHeadshotFallback>> {
  const result = new Map<string, SessionHeadshotFallback>();

  if (!proposals.length) return result;
  const byProposalId = new Map(proposals.map((item) => [item.id, programmeSpeakerId(item)]));
  const proposalIds = [...byProposalId.keys()];

  type SessionHeadshotRow = {
    id: string;
    speaker_submission_id: string | null;
    headshot_photo_path: string | null;
    headshot_url: string | null;
    status: string;
  };
  let sessions: SessionHeadshotRow[] = [];

  if (!isSupabaseRuntimeEnabled(c)) {
    sessions = (await readData<SessionHeadshotRow & { edition_id: string }>('annual-conference-sessions'))
      .filter((item) => item.edition_id === editionId && item.status === 'confirmed' && (
        (item.speaker_submission_id && byProposalId.has(item.speaker_submission_id))
        || (!item.speaker_submission_id && byProposalId.has(item.id))
      ));
  } else {
    for (const batch of chunks(proposalIds)) {
      const [cfpQuery, directQuery] = await Promise.all([
        getSupabaseAdminClient(c)
          .from('annual_conference_sessions')
          .select('id, speaker_submission_id, headshot_photo_path, headshot_url, status')
          .eq('edition_id', editionId)
          .eq('status', 'confirmed')
          .in('speaker_submission_id', batch),
        getSupabaseAdminClient(c)
          .from('annual_conference_sessions')
          .select('id, speaker_submission_id, headshot_photo_path, headshot_url, status')
          .eq('edition_id', editionId)
          .eq('status', 'confirmed')
          .is('speaker_submission_id', null)
          .in('id', batch),
      ]);

      if (cfpQuery.error || directQuery.error) throw new Error('Unable to load speaker headshots.');
      sessions.push(...((cfpQuery.data ?? []) as SessionHeadshotRow[]), ...((directQuery.data ?? []) as SessionHeadshotRow[]));
    }
  }

  for (const session of sessions) {
    const speakerId = session.speaker_submission_id
      ? byProposalId.get(session.speaker_submission_id)
      : byProposalId.get(session.id);

    if (!speakerId) continue;
    if (session.headshot_photo_path) {
      result.set(speakerId, { storagePath: session.headshot_photo_path });
      continue;
    }
    if (result.has(speakerId)) continue;
    const safeUrl = session.headshot_url ? safeHeadshotImageUrl(session.headshot_url) : null;

    if (safeUrl) result.set(speakerId, { externalUrl: safeUrl });
  }

  return result;
}

export function programmePhotoVersion(storagePath: string): string {
  return createHash('sha256').update(storagePath).digest('base64url').slice(0, 16);
}

export function programmePhotoUrl(origin: string, id: string, version?: string | null): string {
  const base = `${origin}/api/public/annual-conference/2026/programme/speakers/${id}/photo`;

  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export async function saveProgrammePhoto(id: string, file: File | null, c: Context) {
  const directSession = await getAnnualConferenceSession(id);

  if (directSession && directSession.status === 'confirmed' && directSession.speaker_submission_id === null) {
    const previousPath = directSession.headshot_photo_path;
    const nextPath = file ? `headshots/${directSession.id}/${crypto.randomUUID()}` : null;

    if (!isSupabaseRuntimeEnabled(c)) {
      if (file && nextPath) {
        await saveMockSessionHeadshot(directSession.id, nextPath, new Uint8Array(await file.arrayBuffer()), file.type);
      } else {
        await deleteMockSessionHeadshot(directSession.id);
      }
      const updated = await updateAnnualConferenceSessionHeadshot(directSession.id, directSession.headshot_revision ?? 0, {
        headshot_url: null,
        headshot_photo_path: nextPath,
      });

      if (!updated) throw new ProgrammePhotoConflict('Speaker photo changed. Refresh and try again.');

      return;
    }
    const client = getSupabaseAdminClient(c);

    if (file && nextPath) {
      const uploaded = await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).upload(nextPath, await file.arrayBuffer(), { contentType: file.type, upsert: false });

      if (uploaded.error) throw new Error('Unable to upload speaker photo.');
    }
    const updated = await updateAnnualConferenceSessionHeadshot(directSession.id, directSession.headshot_revision ?? 0, {
      headshot_url: null,
      headshot_photo_path: nextPath,
    });

    if (!updated) {
      if (nextPath) await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([nextPath]);

      throw new ProgrammePhotoConflict('Speaker photo changed. Refresh and try again.');
    }
    if (previousPath) {
      await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([previousPath]);
      await evictCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, previousPath);
    }

    return;
  }

  if (!isSupabaseRuntimeEnabled(c)) {
    const photo = file ? { id, path: crypto.randomUUID(), data: Buffer.from(await file.arrayBuffer()).toString('base64'), type: file.type } : null;

    await updateData<Photo, void>(FILE, (items) => ({ data: [...items.filter((item) => item.id !== id), ...(photo ? [photo] : [])], result: undefined }));

    return;
  }
  const client = getSupabaseAdminClient(c);
  const oldPath = (await programmePhotoPaths([id], c)).get(id);
  const path = file ? `programme-speakers/${id}/${crypto.randomUUID()}` : null;

  if (file && path) {
    const result = await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });

    if (result.error) throw new Error('Unable to upload speaker photo.');
  }
  let update = client.from('annual_conference_speaker_profiles' as never).update({ programme_photo_path: path } as never).eq('id', id);

  update = oldPath ? update.eq('programme_photo_path', oldPath) : update.is('programme_photo_path', null);
  const result = await update.select('id').maybeSingle();

  if (result.error) {
    if (path) await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([path]);

    throw new Error('Unable to save speaker photo.');
  }
  if (!result.data) {
    if (path) await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([path]);

    throw new ProgrammePhotoConflict('Speaker photo changed. Refresh and try again.');
  }
  if (oldPath) {
    await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([oldPath]);
    await evictCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, oldPath);
  }
}

export async function readProgrammePhoto(id: string, path: string, c: Context): Promise<Blob | null> {
  if (!isSupabaseRuntimeEnabled(c)) {
    const item = (await readData<Photo>(FILE)).find((photo) => photo.id === id && photo.path === path);

    if (item?.data) return new Blob([Buffer.from(item.data, 'base64')], { type: item.type });
    const mockHeadshot = await readMockSessionHeadshot(id, path);

    return mockHeadshot ? new Blob([mockHeadshot.bytes], { type: mockHeadshot.contentType }) : null;
  }
  const cached = await downloadCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, path, {
    maxBytes: 5 * 1024 * 1024,
    requireRasterImage: true,
  });

  if (!cached) return null;

  return new Blob([cached.bytes], { type: cached.contentType });
}

export function referencedProposalIds(rows: ProgrammeRow[]): Set<string> {
  return new Set(rows.flatMap((row) => [
    ...(row.speakerProposalIds ?? []),
    ...(isPanelProgrammeType(row.type) ? (row.panelParticipants ?? []).map((item) => item.proposalId) : []),
  ]));
}
