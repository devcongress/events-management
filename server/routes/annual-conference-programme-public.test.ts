import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { AppBindings } from '@/server/http/app-bindings';

const fixtures = vi.hoisted(() => ({
  proposals: [
    { id: '11111111-1111-4111-8111-111111111111', speaker_profile_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', speaker_name: 'Ama', title: 'Private original', abstract: 'Private abstract', status: 'selected', speaker_email: 'private@example.com' },
    { id: '22222222-2222-4222-8222-222222222222', speaker_profile_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', speaker_name: 'Ama', title: 'Another talk', status: 'selected' },
    { id: '33333333-3333-4333-8333-333333333333', speaker_profile_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', speaker_name: 'Ama', title: 'A different person', status: 'selected' },
    { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', speaker_profile_id: null, speaker_name: 'Angela Akua Asante', title: 'Fintech Journalist', status: 'selected', source: 'direct', participant_category: 'moderator', profile_url: 'https://www.linkedin.com/in/angelaasante/', website_featured: false },
  ],
}));

vi.mock('@/lib/supabase/admin-auth', () => ({ requireAdmin: async (c: { json: (body: object, status: number) => Response }) => c.json({ error: 'Unauthorized' }, 401), getAdminSession: async () => ({ authenticated: false }) }));
vi.mock('@/server/annual-conference-repository', () => ({ createAnnualConferenceRepository: () => ({ getWorkspace: async () => ({ edition: { id: 'edition' } }) }) }));
vi.mock('@/server/annual-conference-programme-repository', () => ({ createAnnualConferenceProgrammeRepository: () => ({ get: async () => ({ rows: [{ id: 'row', time: '10:00', title: 'Authored title', description: 'Edited text', type: 'panel', lead: 'private', resourceUrl: 'https://private.example', speakerProposalIds: fixtures.proposals.slice(0, 3).map((item) => item.id) }, { id: 'break', time: '11:00', title: 'Break', description: '', type: 'break' }], revision: 1, updated_by: 'private@example.com' }) }) }));
vi.mock('@/server/annual-conference-programme-speakers', () => ({
  acceptedProgrammeProposals: async () => fixtures.proposals,
  publicProgrammeEditionId: async () => 'edition',
  publicProgrammeRows: async () => [
    { id: 'row', time: '10:00', title: 'Authored title', description: 'Edited text', type: 'panel', slotId: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', room: 'main_hall_room_2', speakerProposalIds: fixtures.proposals.slice(0, 3).map((item) => item.id) },
    {
      id: 'panel-roles',
      time: '14:00',
      title: 'Engineering Leadership Panel',
      description: 'Moderated conversation',
      type: 'panel',
      room: 'main_hall',
      speakerProposalIds: [],
      panelParticipants: [
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          role: 'panelist',
          name: 'Ama',
          proposalId: '11111111-1111-4111-8111-111111111111',
        },
        {
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          role: 'moderator',
          name: 'Angela Akua Asante',
          proposalId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        },
      ],
    },
    { id: 'break', time: '11:00', title: 'Break', description: 'Demos and refreshments', type: 'break', sponsorIds: ['paystack', 'dekka'] },
    { id: 'demo', time: '12:40', title: 'Lunch Break', description: 'Play games and try the VR headset at the Relu Interactives booth.', type: 'product_demo', sponsorIds: ['reluinteractives'] },
  ],
  publicProgrammeSpeakers: async (_edition: string, ids: string[], _c: unknown, profileId?: string) => fixtures.proposals.filter((item) => ids.includes(item.id) && (!profileId || (item.speaker_profile_id ?? item.id) === profileId)),
  programmePhotoPaths: async () => new Map([['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'private/path']]),
  programmeSessionHeadshots: async () => new Map([
    ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', { externalUrl: 'https://cdn.example/ama-2.jpg' }],
    ['dddddddd-dddd-4ddd-8ddd-dddddddddddd', { storagePath: 'headshots/dddddddd-dddd-4ddd-8ddd-dddddddddddd/photo' }],
  ]),
  programmePhotoVersion: () => 'v1234567890abcde',
  programmePhotoUrl: (origin: string, id: string, version?: string | null) => `${origin}/api/public/annual-conference/2026/programme/speakers/${id}/photo${version ? `?v=${version}` : ''}`,
  programmeSpeakerId: (item: { id: string; speaker_profile_id: string | null }) => item.speaker_profile_id ?? item.id,
  referencedProposalIds: (rows: { speakerProposalIds?: string[]; panelParticipants?: { proposalId: string }[] }[]) => new Set(rows.flatMap((row) => [
    ...(row.speakerProposalIds ?? []),
    ...(row.panelParticipants ?? []).map((item) => item.proposalId),
  ])),
  readProgrammePhoto: async () => new Blob(['image'], { type: 'image/png' }),
  saveProgrammePhoto: async () => {},
}));

import { registerAnnualConferenceProgrammeRoutes } from './annual-conference-programme';

const app = new Hono<AppBindings>();

registerAnnualConferenceProgrammeRoutes(app);

describe('public programme projection', () => {
  it('returns only authored fields and deduplicates one speaker across proposals', async () => {
    const response = await app.request('http://localhost/api/public/annual-conference/2026/programme');
    const body = await response.json();

    expect(body).toEqual({ year: 2026, rows: [
      { id: 'row', time: '10:00', title: 'Authored title', description: 'Edited text', type: 'panel', slotId: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', room: 'main_hall_room_2', speakers: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Ama', photoUrl: 'http://localhost/api/public/annual-conference/2026/programme/speakers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo?v=v1234567890abcde' }, { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Ama', photoUrl: 'https://cdn.example/ama-2.jpg' }] },
      {
        id: 'panel-roles',
        time: '14:00',
        title: 'Engineering Leadership Panel',
        description: 'Moderated conversation',
        type: 'panel',
        room: 'main_hall',
        speakers: [
          {
            id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
            name: 'Angela Akua Asante',
            photoUrl: 'http://localhost/api/public/annual-conference/2026/programme/speakers/dddddddd-dddd-4ddd-8ddd-dddddddddddd/photo?v=v1234567890abcde',
            role: 'Moderator',
            externalUrl: 'https://www.linkedin.com/in/angelaasante/',
          },
          {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            name: 'Ama',
            photoUrl: 'http://localhost/api/public/annual-conference/2026/programme/speakers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo?v=v1234567890abcde',
            role: 'Panelist',
          },
        ],
      },
      { id: 'break', time: '11:00', title: 'Break', description: '', type: 'break', speakers: [], sponsorIds: ['paystack', 'dekka'] },
      { id: 'demo', time: '12:40', title: 'Lunch Break', description: 'Play games and try the VR headset at the Relu Interactives booth.', type: 'product_demo', speakers: [], sponsorIds: ['reluinteractives'] },
    ] });
    expect(JSON.stringify(body)).not.toContain('private@example.com');
  });

  it('limits photo access to referenced speakers, sets public cache headers, and requires auth for private endpoints', async () => {
    expect((await app.request('http://localhost/api/public/annual-conference/2026/programme/speakers/cccccccc-cccc-4ccc-8ccc-cccccccccccc/photo')).status).toBe(404);
    const unversionedPhoto = await app.request('http://localhost/api/public/annual-conference/2026/programme/speakers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo');

    expect(unversionedPhoto.status).toBe(200);
    expect(unversionedPhoto.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=3600, stale-while-revalidate=3600');

    const versionedPhoto = await app.request('http://localhost/api/public/annual-conference/2026/programme/speakers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo?v=v1234567890abcde');

    expect(versionedPhoto.status).toBe(200);
    expect(versionedPhoto.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');

    const customModeratorPhoto = await app.request('http://localhost/api/public/annual-conference/2026/programme/speakers/dddddddd-dddd-4ddd-8ddd-dddddddddddd/photo?v=v1234567890abcde');

    expect(customModeratorPhoto.status).toBe(200);
    expect(customModeratorPhoto.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');

    expect((await app.request('http://localhost/api/annual-conference/2026/programme/speakers')).status).toBe(401);
    expect((await app.request('http://localhost/api/annual-conference/2026/programme/speakers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo', { method: 'DELETE' })).status).toBe(401);
  });
});
