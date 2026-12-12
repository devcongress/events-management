import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { AppBindings } from '@/server/http/app-bindings';

const PNG_1X1 = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10,
  0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  0, 0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180,
  0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

const mocks = vi.hoisted(() => ({
  role: 'owner',
  editionExists: true,
  store: new Map<string, unknown[]>(),
  programmeRows: [] as Array<{
    id: string;
    time: string;
    title: string;
    type: 'sponsor_spotlight';
    lead: string;
    speakerProposalIds: string[];
    sponsorIds?: string[];
    description: string;
    resourceTitle: string;
    resourceUrl: string;
  }>,
  programmeRevision: 1,
}));

vi.mock('@/lib/supabase/server', () => ({
  isSupabaseRuntimeEnabled: () => false,
  getSupabaseAdminClient: () => {
    throw new Error('Supabase disabled in unit test');
  },
}));

vi.mock('@/lib/mock-db', () => ({
  readData: async <T>(file: string): Promise<T[]> => structuredClone((mocks.store.get(file) ?? []) as T[]),
  updateData: async <T, R>(
    file: string,
    updater: (items: T[]) => { data: T[]; result: R },
  ): Promise<R> => {
    const current = structuredClone((mocks.store.get(file) ?? []) as T[]);
    const { data, result } = updater(current);

    mocks.store.set(file, structuredClone(data) as unknown[]);

    return result;
  },
}));

vi.mock('@/lib/supabase/admin-auth', () => ({
  requireAdmin: async (c: { json: (value: object, status: number) => Response }, roles: string[]) => {
    if (mocks.role === 'anonymous') return c.json({ error: 'Unauthenticated' }, 401);

    return roles.includes(mocks.role) ? null : c.json({ error: 'Forbidden' }, 403);
  },
  getAdminSession: async () => ({
    authenticated: mocks.role !== 'anonymous',
    email: 'owner@devcongress.org',
    role: mocks.role,
  }),
}));

vi.mock('@/server/annual-conference-request', () => ({
  getAnnualConferenceEditionByYear: async (year: number) => (
    mocks.editionExists && year === 2026
      ? { id: '2026-edition-uuid', year: 2026 }
      : null
  ),
}));

vi.mock('@/server/annual-conference-programme-repository', () => ({
  createAnnualConferenceProgrammeRepository: () => ({
    get: async () => ({
      rows: structuredClone(mocks.programmeRows),
      revision: mocks.programmeRevision,
      updated_at: null,
      updated_by: null,
    }),
    save: async (_id: string, input: { revision: number; rows: typeof mocks.programmeRows }) => {
      if (input.revision !== mocks.programmeRevision) return null;
      mocks.programmeRows = structuredClone(input.rows);
      mocks.programmeRevision += 1;

      return {
        rows: structuredClone(mocks.programmeRows),
        revision: mocks.programmeRevision,
        updated_at: new Date().toISOString(),
        updated_by: 'owner@devcongress.org',
      };
    },
  }),
}));

vi.mock('@/server/protected-mutation', () => ({
  recordProtectedMutationAudit: async () => {},
}));

import { registerAnnualConferenceWebsiteSponsorRoutes } from './annual-conference-website-sponsors';
import { adminRolesForApiRequest } from '@/server/admin-api-access';

const app = new Hono<AppBindings>();

registerAnnualConferenceWebsiteSponsorRoutes(app);

const publicUrl = 'http://localhost/api/public/annual-conference/2026/sponsors';
const adminUrl = 'http://localhost/api/annual-conference/2026/website-sponsors';

describe('annual conference website sponsors routes', () => {
  beforeEach(() => {
    mocks.role = 'owner';
    mocks.editionExists = true;
    mocks.store.clear();
    mocks.programmeRows = [];
    mocks.programmeRevision = 1;
  });

  it('restricts organizer website-sponsors endpoints strictly to owners', async () => {
    expect(adminRolesForApiRequest('/api/annual-conference/2026/website-sponsors', 'GET')).toEqual(['owner']);
    expect(adminRolesForApiRequest('/api/annual-conference/2026/website-sponsors', 'POST')).toEqual(['owner']);
    expect(adminRolesForApiRequest('/api/annual-conference/2026/website-sponsors/appyl', 'PATCH')).toEqual(['owner']);
    expect(adminRolesForApiRequest('/api/annual-conference/2026/website-sponsors/appyl', 'DELETE')).toEqual(['owner']);

    for (const [role, expected] of [
      ['anonymous', 401],
      ['organizer', 403],
      ['volunteer', 403],
      ['member', 403],
      ['owner', 200],
    ] as const) {
      mocks.role = role;
      const response = await app.request(adminUrl);

      expect(response.status).toBe(expected);
    }
  });

  it('lazy-seeds all 10 initial DevCon26 sponsors across the 3 groups and supports ETag 304', async () => {
    const response = await app.request(publicUrl);

    expect(response.status).toBe(200);
    const etag = response.headers.get('etag');

    expect(etag).toBeTruthy();
    const body = await response.json() as {
      year: number;
      initialized: boolean;
      sponsors: Array<{ id: string; category: string; name: string; backgroundColor: string | null }>;
    };

    expect(body.year).toBe(2026);
    expect(body.initialized).toBe(true);
    expect(body.sponsors.map((item) => item.id)).toEqual([
      'paystack',
      'wewire',
      'ghana_digital_centres',
      'dekka',
      'reluinteractives',
      'appyl',
      'kweku_tech',
      'slightly_techie',
      'developers_in_vogue',
      'everything_open_source',
    ]);
    expect(body.sponsors.find((item) => item.id === 'appyl')?.backgroundColor).toBe('#F2F0EA');

    const cached = await app.request(publicUrl, { headers: { 'If-None-Match': etag! } });

    expect(cached.status).toBe(304);
  });

  it('creates, edits, uploads raster logos, rejects SVG uploads, reorders, and serves versioned logos', async () => {
    const badForm = new FormData();

    badForm.set('name', 'Malicious SVG');
    badForm.set('category', 'sponsors');
    badForm.set('logo', new File(['<svg onload="alert(1)"></svg>'], 'bad.svg', { type: 'image/svg+xml' }));

    const rejected = await app.request(adminUrl, { method: 'POST', body: badForm });

    expect(rejected.status).toBe(400);

    const createForm = new FormData();

    createForm.set('name', 'New Cloud Partner');
    createForm.set('category', 'sponsors');
    createForm.set('url', 'https://cloud.example.com');
    createForm.set('backgroundColor', '#F2F0EA');
    createForm.set('logo', new File([PNG_1X1], 'logo.png', { type: 'image/png' }));

    const created = await app.request(adminUrl, { method: 'POST', body: createForm });

    expect(created.status).toBe(201);
    const createdBody = await created.json() as {
      sponsor: { id: string; name: string; logoUrl: string; logoVersion: string | null; backgroundColor: string | null };
    };

    expect(createdBody.sponsor.id).toBe('new_cloud_partner');
    expect(createdBody.sponsor.logoVersion).toMatch(/^[A-Za-z0-9_-]{16}$/);

    const logoRes = await app.request(createdBody.sponsor.logoUrl);

    expect(logoRes.status).toBe(200);
    expect(logoRes.headers.get('content-type')).toBe('image/png');
    expect(logoRes.headers.get('x-content-type-options')).toBe('nosniff');

    const patched = await app.request(`${adminUrl}/new_cloud_partner`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'New Cloud Partner AI', backgroundColor: '#111111', url: null }),
    });

    expect(patched.status).toBe(200);
    const patchedBody = await patched.json() as { sponsor: { name: string; backgroundColor: string | null; url: string | null } };

    expect(patchedBody.sponsor.name).toBe('New Cloud Partner AI');
    expect(patchedBody.sponsor.backgroundColor).toBe('#111111');
    expect(patchedBody.sponsor.url).toBeNull();

    const reordered = await app.request(`${adminUrl}/order`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'sponsors',
        ordered_ids: ['new_cloud_partner', 'paystack', 'wewire', 'ghana_digital_centres', 'dekka', 'reluinteractives', 'appyl'],
      }),
    });

    expect(reordered.status).toBe(200);
    const publicAfter = await (await app.request(publicUrl)).json() as { sponsors: Array<{ id: string }> };

    expect(publicAfter.sponsors[0]?.id).toBe('new_cloud_partner');
  });

  it('guards deletion when linked to programme sessions and unlinks when confirmed', async () => {
    mocks.programmeRows = [
      {
        id: '33333333-3333-4333-8333-333333333333',
        time: '11:00 AM',
        title: 'Appyl Spotlight',
        type: 'sponsor_spotlight',
        lead: '',
        speakerProposalIds: [],
        sponsorIds: ['appyl'],
        description: '',
        resourceTitle: '',
        resourceUrl: '',
      },
    ];

    await app.request(publicUrl);

    const conflict = await app.request(`${adminUrl}/appyl`, { method: 'DELETE' });

    expect(conflict.status).toBe(409);
    const conflictBody = await conflict.json() as { code: string; referencing_sessions: string[] };

    expect(conflictBody.code).toBe('programme_reference_conflict');
    expect(conflictBody.referencing_sessions).toEqual(['Appyl Spotlight']);

    const confirmed = await app.request(`${adminUrl}/appyl?unlink_programme=true`, { method: 'DELETE' });

    expect(confirmed.status).toBe(200);
    expect(mocks.programmeRows[0]?.sponsorIds).toBeUndefined();

    const publicAfter = await (await app.request(publicUrl)).json() as { initialized: boolean; sponsors: Array<{ id: string }> };

    expect(publicAfter.initialized).toBe(true);
    expect(publicAfter.sponsors.some((item) => item.id === 'appyl')).toBe(false);
  });
});
