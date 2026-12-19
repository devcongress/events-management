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

import { registerAnnualConferenceWebsiteMerchRoutes } from './annual-conference-website-merch';

function buildApp() {
  const app = new Hono<AppBindings>();

  registerAnnualConferenceWebsiteMerchRoutes(app);

  return app;
}

describe('annual conference website merch routes', () => {
  beforeEach(() => {
    mocks.role = 'owner';
    mocks.editionExists = true;
    mocks.store.clear();
  });

  it('defaults public merch visibility to false with 3 ordered items (tote in middle) and no-store caching', async () => {
    const app = buildApp();
    const res = await app.request('http://localhost/api/public/annual-conference/2026/merch');

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const body = await res.json() as {
      year: number;
      visible: boolean;
      updatedAt: string | null;
      items: Array<{ id: string; kind: string; imageUrl: string | null }>;
    };

    expect(body.year).toBe(2026);
    expect(body.visible).toBe(false);
    expect(body.updatedAt).toBeNull();
    expect(body.items.map((item) => item.id)).toEqual(['shirt-1', 'tote-bag', 'shirt-2']);
    expect(body.items.map((item) => item.kind)).toEqual(['shirt', 'tote', 'shirt']);
    expect(body.items.every((item) => item.imageUrl === null)).toBe(true);
  });

  it('enforces owner access for organizer endpoints including image upload and removal', async () => {
    const app = buildApp();

    mocks.role = 'anonymous';
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch')).status).toBe(401);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: true }),
    })).status).toBe(401);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'DELETE',
    })).status).toBe(401);

    mocks.role = 'organizer';
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch')).status).toBe(403);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: true }),
    })).status).toBe(403);
    expect((await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'DELETE',
    })).status).toBe(403);
  });

  it('uploads, serves, and removes a merch item image cleanly', async () => {
    const app = buildApp();
    const form = new FormData();

    form.append('image', new File([PNG_1X1], 'tote.png', { type: 'image/png' }));

    const uploadRes = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'POST',
      body: form,
    });

    expect(uploadRes.status).toBe(200);
    const uploadBody = await uploadRes.json() as {
      item: { id: string; imageUrl: string | null; imageVersion: string | null };
    };

    expect(uploadBody.item.id).toBe('tote-bag');
    expect(uploadBody.item.imageVersion).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(uploadBody.item.imageUrl).toContain('/api/public/annual-conference/2026/merch/tote-bag/image?v=');

    const imageRes = await app.request(uploadBody.item.imageUrl!);

    expect(imageRes.status).toBe(200);
    expect(imageRes.headers.get('content-type')).toBe('image/png');
    expect(imageRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await imageRes.arrayBuffer()).byteLength).toBe(PNG_1X1.byteLength);

    const clearRes = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'DELETE',
    });

    expect(clearRes.status).toBe(200);
    const clearBody = await clearRes.json() as { item: { imageUrl: string | null } };

    expect(clearBody.item.imageUrl).toBeNull();
    expect((await app.request(uploadBody.item.imageUrl!)).status).toBe(404);
  });

  it('rejects non-image uploads and malformed payloads', async () => {
    const app = buildApp();
    const form = new FormData();

    form.append('image', new File(['<svg></svg>'], 'bad.svg', { type: 'image/svg+xml' }));

    const badUpload = await app.request('http://localhost/api/annual-conference/2026/website-merch/items/tote-bag/image', {
      method: 'POST',
      body: form,
    });

    expect(badUpload.status).toBe(400);

    const badPayload = await app.request('http://localhost/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: 'yes' }),
    });

    expect(badPayload.status).toBe(400);
  });
});
