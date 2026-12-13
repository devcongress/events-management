import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { AnnualConferenceSession } from '@/lib/annual-conference-speakers';
import type { ProgrammeRow } from '@/lib/annual-conference-programme';
import type { AppBindings } from '@/server/http/app-bindings';

const state = vi.hoisted(() => ({
  role: 'organizer' as 'owner' | 'organizer' | 'member' | 'volunteer' | null,
  canManageParticipation: true,
  canViewParticipation: true,
  sessions: [] as AnnualConferenceSession[],
  programmeRows: [] as ProgrammeRow[],
  uploadedObjects: new Map<string, { bytes: Uint8Array; type: string }>(),
}));

vi.mock('@/lib/supabase/admin-auth', () => ({
  requireAdmin: async (
    c: { json: (body: object, status: number) => Response },
    allowedRoles: Array<'owner' | 'organizer' | 'member' | 'volunteer'>,
  ) => {
    if (!state.role) return c.json({ error: 'Unauthorized' }, 401);

    return allowedRoles.includes(state.role) ? null : c.json({ error: 'Forbidden' }, 403);
  },
  getAdminSession: async () => (state.role
    ? { authenticated: true, role: state.role, email: 'organizer@example.com', membership_id: 'mem-1' }
    : { authenticated: false }),
}));

vi.mock('@/lib/supabase/annual-conference-access-grants', () => ({
  getAnnualConferenceAccessGrants: async () => [
    ...(state.canViewParticipation ? ['speakers.participation.view'] : []),
    ...(state.canManageParticipation ? ['speakers.participation.manage'] : []),
    'speakers.proposals.view',
    'speakers.delivery.view',
    'speakers.outcomes.view',
  ],
}));

vi.mock('@/server/annual-conference-request', () => ({
  getAnnualConferenceEditionByYear: async (year: number) =>
    year === 2026
      ? {
          id: '20260000-0000-4000-8000-000000000001',
          year: 2026,
          label: 'December 2026',
          name: 'DevCon26',
          speaker_call_status: 'closed',
          speaker_logistics_deadline: '2026-12-01T00:00:00.000Z',
          task_creator_email: 'owner@example.com',
        }
      : null,
  requireAnnualConferenceCapability: async (
    c: { json: (body: object, status: number) => Response },
    _year: number,
    capability: string,
  ) => {
    if (!state.role) return c.json({ error: 'Unauthorized' }, 401);
    if (capability === 'speakers.participation.manage' && !state.canManageParticipation) {
      return c.json({ error: 'Forbidden' }, 403);
    }
    if (capability === 'speakers.participation.view' && !state.canViewParticipation) {
      return c.json({ error: 'Forbidden' }, 403);
    }

    return null;
  },
}));

vi.mock('@/server/annual-conference-programme-repository', () => ({
  createAnnualConferenceProgrammeRepository: () => ({
    get: async () => ({ rows: state.programmeRows, revision: 1, updated_at: null, updated_by: null }),
  }),
}));

vi.mock('@/server/protected-mutation', () => ({
  recordProtectedMutationAudit: async () => {},
}));

vi.mock('@/lib/supabase/annual-conference-social-cards', () => ({
  ensureSpeakerSocialCard: async () => null,
  removeSocialCardStorageObject: async (path: string) => {
    state.uploadedObjects.delete(path);
  },
}));

vi.mock('@/lib/supabase/server', () => ({
  isSupabaseRuntimeEnabled: () => false,
  getSupabaseAdminClient: () => {
    throw new Error('Unexpected Supabase client call in unit test');
  },
}));

vi.mock('@/lib/annual-conference-speakers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/annual-conference-speakers')>();
  let seq = 1;

  return {
    ...actual,
    getAnnualConferenceSpeakerSubmissions: async () => [],
    listDirectAnnualConferenceSessions: async (editionId: string) =>
      state.sessions.filter((item) => item.edition_id === editionId && item.status === 'confirmed' && item.speaker_submission_id === null),
    getAnnualConferenceSession: async (id: string) => state.sessions.find((item) => item.id === id),
    createDirectAnnualConferenceSession: async (input: {
      edition_id: string;
      speaker_name: string;
      participant_category: 'speaker' | 'moderator' | 'panelist';
      website_role: string | null;
      bio: string | null;
      profile_url: string | null;
      speaker_email: string | null;
      website_featured?: boolean;
    }) => {
      const id = `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
      const session: AnnualConferenceSession = {
        id,
        edition_id: input.edition_id,
        speaker_submission_id: null,
        speaker_name: input.speaker_name,
        speaker_email: input.speaker_email,
        participant_category: input.participant_category,
        profile_url: input.profile_url,
        title: input.website_role ?? actual.annualConferenceParticipantCategoryLabels[input.participant_category],
        topic: 'Invited',
        session_type: '40-minute long talk',
        learning_outcomes: [],
        abstract: null,
        bio: input.bio,
        slides_url: null,
        availability_confirmed: true,
        technical_requirements: null,
        accessibility_requirements: null,
        headshot_url: null,
        headshot_photo_path: null,
        headshot_revision: 0,
        social_handle: null,
        workshop_prerequisites: null,
        required_software_equipment: null,
        participants_need_laptops: null,
        preferred_workshop_capacity: null,
        logistics_updated_at: null,
        website_featured: Boolean(input.website_featured),
        website_role: input.website_role,
        website_organization: (input as { website_organization?: string | null }).website_organization ?? null,
        website_featured_at: input.website_featured ? '2026-12-13T12:00:00.000Z' : null,
        status: 'confirmed',
        created_at: '2026-12-13T12:00:00.000Z',
        updated_at: '2026-12-13T12:00:00.000Z',
      };

      state.sessions.push(session);

      return session;
    },
    updateDirectAnnualConferenceSession: async (
      id: string,
      updates: {
        speaker_name: string;
        participant_category: 'speaker' | 'moderator' | 'panelist';
        website_role: string | null;
        bio: string | null;
        profile_url: string | null;
        speaker_email: string | null;
        website_featured?: boolean;
      },
    ) => {
      const index = state.sessions.findIndex((item) => item.id === id && item.speaker_submission_id === null);

      if (index < 0) return null;
      const current = state.sessions[index]!;
      const next: AnnualConferenceSession = {
        ...current,
        speaker_name: updates.speaker_name,
        participant_category: updates.participant_category,
        title: updates.website_role ?? actual.annualConferenceParticipantCategoryLabels[updates.participant_category],
        website_role: updates.website_role,
        website_organization: (updates as { website_organization?: string | null }).website_organization ?? current.website_organization,
        bio: updates.bio,
        profile_url: updates.profile_url,
        speaker_email: updates.speaker_email,
        website_featured: updates.website_featured ?? current.website_featured,
      };

      state.sessions[index] = next;

      return next;
    },
    updateAnnualConferenceSessionHeadshot: async (
      id: string,
      revision: number,
      selection: { headshot_url: string | null; headshot_photo_path: string | null },
    ) => {
      const index = state.sessions.findIndex((item) => item.id === id);

      if (index < 0 || state.sessions[index]!.headshot_revision !== revision) return null;
      state.sessions[index] = {
        ...state.sessions[index]!,
        ...selection,
        headshot_revision: revision + 1,
      };

      return state.sessions[index]!;
    },
    deleteDirectAnnualConferenceSession: async (id: string) => {
      const target = state.sessions.find((item) => item.id === id && item.speaker_submission_id === null);

      if (!target) return null;
      state.sessions = state.sessions.filter((item) => item.id !== id);

      return target;
    },
    saveMockSessionHeadshot: async (_sessionId: string, path: string, bytes: Uint8Array, contentType: string) => {
      state.uploadedObjects.set(path, { bytes, type: contentType });
    },
    readMockSessionHeadshot: async (_sessionId: string, path: string) => {
      const stored = state.uploadedObjects.get(path);

      return stored ? { bytes: stored.bytes, contentType: stored.type } : null;
    },
    deleteMockSessionHeadshot: async (sessionId: string) => {
      for (const key of state.uploadedObjects.keys()) {
        if (key.includes(sessionId)) state.uploadedObjects.delete(key);
      }
    },
  };
});

import { registerAnnualConferenceSpeakerRoutes } from './annual-conference-speakers';
import { registerAnnualConferenceSpeakerHeadshotRoutes } from './annual-conference-speaker-headshots';

const app = new Hono<AppBindings>();

registerAnnualConferenceSpeakerRoutes(app);
registerAnnualConferenceSpeakerHeadshotRoutes(app);

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe('direct conference speakers, moderators, and panelists', () => {
  beforeEach(() => {
    state.role = 'organizer';
    state.canManageParticipation = true;
    state.canViewParticipation = true;
    state.sessions = [];
    state.programmeRows = [];
    state.uploadedObjects.clear();
  });

  it('creates an invited moderator or panelist in Participation without leaking into Proposals, Delivery, or Outcomes', async () => {
    const createRes = await app.request('http://localhost/api/annual-conference/2026/speakers/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Angela Akua Asante',
        category: 'moderator',
        role: 'Fintech Journalist',
        organization: 'TechFocus Media',
        bio: 'Moderates engineering and fintech discussions across West Africa.',
        profile_url: 'https://www.linkedin.com/in/angelaasante/',
        email: null,
      }),
    });

    expect(createRes.status).toBe(201);
    const { speaker } = await createRes.json();

    expect(speaker).toMatchObject({
      source: 'direct',
      participant_category: 'moderator',
      speaker_name: 'Angela Akua Asante',
      speaker_email: '',
      title: 'Fintech Journalist',
      profile_url: 'https://www.linkedin.com/in/angelaasante/',
      website_lineup: {
        featured: false,
        role: 'Fintech Journalist',
        organization: 'TechFocus Media',
        bio: 'Moderates engineering and fintech discussions across West Africa.',
      },
    });

    const participation = await (await app.request('http://localhost/api/annual-conference/2026/speakers?section=participation')).json();

    expect(participation.submissions).toHaveLength(1);
    expect(participation.submissions[0].speaker_name).toBe('Angela Akua Asante');

    for (const section of ['proposals', 'delivery', 'outcomes']) {
      const other = await (await app.request(`http://localhost/api/annual-conference/2026/speakers?section=${section}`)).json();

      expect(other.submissions).toHaveLength(0);
    }
  });

  it('prevents non-owners from publishing directly to the website while allowing owners to feature and edit', async () => {
    const forbiddenPublish = await app.request('http://localhost/api/annual-conference/2026/speakers/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kofi Mensah',
        category: 'panelist',
        role: 'Principal Systems Engineer',
        website_featured: true,
      }),
    });

    expect(forbiddenPublish.status).toBe(403);

    state.role = 'owner';
    const ownerCreate = await app.request('http://localhost/api/annual-conference/2026/speakers/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kofi Mensah',
        category: 'panelist',
        role: 'Principal Systems Engineer',
        website_featured: true,
      }),
    });

    expect(ownerCreate.status).toBe(201);
    const { speaker } = await ownerCreate.json();

    expect(speaker.website_lineup.featured).toBe(true);

    const updated = await app.request(`http://localhost/api/annual-conference/2026/speakers/direct/${speaker.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kofi A. Mensah',
        category: 'speaker',
        role: 'VP of Engineering',
        bio: 'Updated bio',
        website_featured: true,
      }),
    });

    expect(updated.status).toBe(200);
    expect((await updated.json()).speaker).toMatchObject({
      speaker_name: 'Kofi A. Mensah',
      participant_category: 'speaker',
      title: 'VP of Engineering',
    });
  });

  it('supports organizer headshot upload, inline preview, and removal on direct speakers', async () => {
    const created = await (await app.request('http://localhost/api/annual-conference/2026/speakers/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Efua Boateng', category: 'panelist', role: 'Staff Engineer' }),
    })).json();
    const sessionId = created.speaker.id as string;

    const form = new FormData();

    form.set('file', new File([jpegBytes], 'efua.jpg', { type: 'image/jpeg' }));
    const uploaded = await app.request(`http://localhost/api/annual-conference/2026/speaker-headshots/${sessionId}/photo`, {
      method: 'POST',
      headers: { 'X-Headshot-Revision': '0' },
      body: form,
    });

    expect(uploaded.status).toBe(200);
    expect((await uploaded.json()).headshot).toEqual({
      source: 'photo',
      url: null,
      revision: 1,
      photo_available: true,
    });

    const inlinePreview = await app.request(`http://localhost/api/annual-conference/2026/speaker-headshots/${sessionId}/photo?inline=1`);

    expect(inlinePreview.status).toBe(200);
    expect(inlinePreview.headers.get('content-disposition')).toBeNull();

    const removed = await app.request(`http://localhost/api/annual-conference/2026/speaker-headshots/${sessionId}`, {
      method: 'DELETE',
      headers: { 'X-Headshot-Revision': '1' },
    });

    expect(removed.status).toBe(200);
    expect((await removed.json()).headshot.photo_available).toBe(false);
  });

  it('blocks deletion with 409 while referenced in a programme panel or session, then deletes cleanly once removed', async () => {
    const created = await (await app.request('http://localhost/api/annual-conference/2026/speakers/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Nana Yaw', category: 'panelist', role: 'Security Architect' }),
    })).json();
    const sessionId = created.speaker.id as string;

    state.programmeRows = [{
      id: '11111111-1111-4111-8111-111111111111',
      time: '14:00',
      title: 'AI Security Panel',
      type: 'panel',
      lead: '',
      speakerProposalIds: [],
      panelParticipants: [{
        id: '22222222-2222-4222-8222-222222222222',
        role: 'panelist',
        name: 'Nana Yaw',
        proposalId: sessionId,
      }],
      description: '',
      resourceTitle: '',
      resourceUrl: '',
    }];

    const blocked = await app.request(`http://localhost/api/annual-conference/2026/speakers/direct/${sessionId}`, {
      method: 'DELETE',
    });

    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      referencingSessions: ['AI Security Panel'],
    });

    state.programmeRows = [];
    const deleted = await app.request(`http://localhost/api/annual-conference/2026/speakers/direct/${sessionId}`, {
      method: 'DELETE',
    });

    expect(deleted.status).toBe(200);
    expect(state.sessions).toHaveLength(0);
  });
});
