import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { AppBindings } from '@/server/http/app-bindings';

const mocks = vi.hoisted(() => ({
  role: 'owner',
  editionExists: true,
  store: new Map<string, unknown[]>(),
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

vi.mock('@/server/protected-mutation', () => ({
  recordProtectedMutationAudit: async () => {},
}));

import { inferWebsiteResourceKind } from '@/lib/annual-conference-website-resources';
import { adminRolesForApiRequest } from '@/server/admin-api-access';
import { registerAnnualConferenceWebsiteResourceRoutes } from './annual-conference-website-resources';

const app = new Hono<AppBindings>();

registerAnnualConferenceWebsiteResourceRoutes(app);

const publicUrl = 'http://localhost/api/public/annual-conference/2026/resources';
const adminUrl = 'http://localhost/api/admin/annual-conference/2026/website-resources';

describe('annual conference website resources', () => {
  beforeEach(() => {
    mocks.role = 'owner';
    mocks.editionExists = true;
    mocks.store.clear();
  });

  it('infers Google Docs, Sheets, Slides, Drive Folders, Forms, and general links', () => {
    expect(inferWebsiteResourceKind('https://docs.google.com/document/d/abc/edit')).toBe('doc');
    expect(inferWebsiteResourceKind('https://docs.google.com/spreadsheets/d/abc/edit')).toBe('sheet');
    expect(inferWebsiteResourceKind('https://docs.google.com/presentation/d/abc/edit')).toBe('slides');
    expect(inferWebsiteResourceKind('https://drive.google.com/drive/folders/abc')).toBe('folder');
    expect(inferWebsiteResourceKind('https://drive.google.com/drive/u/0/folders/abc')).toBe('folder');
    expect(inferWebsiteResourceKind('https://docs.google.com/forms/d/e/abc/viewform')).toBe('form');
    expect(inferWebsiteResourceKind('https://forms.gle/abc123')).toBe('form');
    expect(inferWebsiteResourceKind('https://devcongress.org/code-of-conduct')).toBe('link');
  });

  it('restricts admin website-resources endpoints strictly to owners', async () => {
    const sampleId = '11111111-1111-4111-8111-111111111111';

    expect(adminRolesForApiRequest('/api/admin/annual-conference/2026/website-resources', 'GET')).toEqual(['owner']);
    expect(adminRolesForApiRequest('/api/admin/annual-conference/2026/website-resources', 'POST')).toEqual(['owner']);
    expect(adminRolesForApiRequest(`/api/admin/annual-conference/2026/website-resources/${sampleId}`, 'PATCH')).toEqual(['owner']);
    expect(adminRolesForApiRequest(`/api/admin/annual-conference/2026/website-resources/${sampleId}`, 'DELETE')).toEqual(['owner']);
    expect(adminRolesForApiRequest('/api/admin/annual-conference/2026/website-resources/reorder', 'POST')).toEqual(['owner']);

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

  it('rejects unsafe URLs on creation and update', async () => {
    for (const badUrl of [
      'javascript:alert(1)',
      'https://user:pass@docs.google.com/document/d/123',
      'https://localhost/internal-doc',
      'http://example.com/insecure',
    ]) {
      const response = await app.request(adminUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Unsafe', url: badUrl }),
      });

      expect(response.status).toBe(400);
    }
  });

  it('creates, auto-detects kind, edits, reorders, filters unpublished, serves ETag 304, and deletes', async () => {
    const firstRes = await app.request(adminUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Volunteer Runbook',
        description: 'Day-of logistics and check-in instructions.',
        url: 'https://docs.google.com/document/d/runbook/edit',
        category: 'Volunteers',
        featured: false,
        published: true,
      }),
    });

    expect(firstRes.status).toBe(201);
    const firstBody = await firstRes.json() as { resource: { id: string; kind: string; published: boolean; sortOrder: number } };

    expect(firstBody.resource.kind).toBe('doc');
    expect(firstBody.resource.published).toBe(true);
    expect(firstBody.resource.sortOrder).toBe(0);

    const secondRes = await app.request(adminUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Speaker Slide Template',
        url: 'https://docs.google.com/presentation/d/slides/edit',
        category: 'Speakers',
        featured: true,
        published: true,
      }),
    });

    expect(secondRes.status).toBe(201);
    const secondBody = await secondRes.json() as { resource: { id: string; kind: string; featured: boolean } };

    expect(secondBody.resource.kind).toBe('slides');
    expect(secondBody.resource.featured).toBe(true);

    const draftRes = await app.request(adminUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Hidden Budget Sheet',
        url: 'https://docs.google.com/spreadsheets/d/budget/edit',
        published: false,
      }),
    });

    expect(draftRes.status).toBe(201);
    const draftBody = await draftRes.json() as { resource: { id: string; kind: string; published: boolean } };

    expect(draftBody.resource.kind).toBe('sheet');
    expect(draftBody.resource.published).toBe(false);

    // Public feed returns only published items, sorted by featured desc, sort_order asc, id asc.
    const publicRes = await app.request(publicUrl);

    expect(publicRes.status).toBe(200);
    expect(publicRes.headers.get('cache-control')).toBe('public, max-age=30, s-maxage=60, stale-while-revalidate=300');
    const etag = publicRes.headers.get('etag');

    expect(etag).toBeTruthy();

    const publicBody = await publicRes.json() as {
      year: number;
      updatedAt: string | null;
      resources: Array<Record<string, unknown>>;
    };

    expect(publicBody.year).toBe(2026);
    expect(publicBody.updatedAt).toBeTruthy();
    expect(publicBody.resources.map((item) => item.id)).toEqual([
      secondBody.resource.id,
      firstBody.resource.id,
    ]);
    expect(publicBody.resources[0]).not.toHaveProperty('published');
    expect(publicBody.resources[0]).not.toHaveProperty('createdBy');

    const cached = await app.request(publicUrl, { headers: { 'If-None-Match': etag! } });

    expect(cached.status).toBe(304);

    // Partial patch preserves existing description while toggling featured.
    const patchRes = await app.request(`${adminUrl}/${firstBody.resource.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ featured: true }),
    });

    expect(patchRes.status).toBe(200);
    const patchedBody = await patchRes.json() as {
      resource: { id: string; description: string | null; featured: boolean };
    };

    expect(patchedBody.resource.featured).toBe(true);
    expect(patchedBody.resource.description).toBe('Day-of logistics and check-in instructions.');

    // Reorder: move secondBody before firstBody -> actually reverse them so firstBody comes first.
    const reorderConflict = await app.request(`${adminUrl}/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: [firstBody.resource.id] }),
    });

    expect(reorderConflict.status).toBe(409);

    const reorderRes = await app.request(`${adminUrl}/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ordered_ids: [secondBody.resource.id, firstBody.resource.id, draftBody.resource.id],
      }),
    });

    expect(reorderRes.status).toBe(200);
    const publicAfterReorder = await (await app.request(publicUrl)).json() as {
      resources: Array<{ id: string }>;
    };

    expect(publicAfterReorder.resources.map((item) => item.id)).toEqual([
      secondBody.resource.id,
      firstBody.resource.id,
    ]);

    // Delete first resource and verify it is removed.
    const deleteRes = await app.request(`${adminUrl}/${firstBody.resource.id}`, {
      method: 'DELETE',
    });

    expect(deleteRes.status).toBe(200);
    const publicAfterDelete = await (await app.request(publicUrl)).json() as {
      resources: Array<{ id: string }>;
    };

    expect(publicAfterDelete.resources.map((item) => item.id)).toEqual([secondBody.resource.id]);
  });
});
