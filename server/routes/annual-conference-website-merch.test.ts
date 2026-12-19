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

  it('defaults public merch visibility to false with no-store caching', async () => {
    const app = buildApp();
    const res = await app.request('/api/public/annual-conference/2026/merch');

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.json()).toEqual({
      year: 2026,
      visible: false,
      updatedAt: null,
    });
  });

  it('enforces owner access for organizer endpoints', async () => {
    const app = buildApp();

    mocks.role = 'anonymous';
    expect((await app.request('/api/annual-conference/2026/website-merch')).status).toBe(401);
    expect((await app.request('/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: true }),
    })).status).toBe(401);

    mocks.role = 'organizer';
    expect((await app.request('/api/annual-conference/2026/website-merch')).status).toBe(403);
    expect((await app.request('/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: true }),
    })).status).toBe(403);
  });

  it('updates visibility immediately for both organizer and public endpoints', async () => {
    const app = buildApp();

    const enableRes = await app.request('/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: true }),
    });

    expect(enableRes.status).toBe(200);
    expect(enableRes.headers.get('cache-control')).toBe('private, no-store');
    const enableBody = await enableRes.json() as { year: number; visible: boolean; updatedAt: string | null; updatedBy: string | null };

    expect(enableBody.year).toBe(2026);
    expect(enableBody.visible).toBe(true);
    expect(enableBody.updatedBy).toBe('owner@devcongress.org');
    expect(enableBody.updatedAt).toBeTruthy();

    const publicOn = await app.request('/api/public/annual-conference/2026/merch');

    expect(publicOn.status).toBe(200);
    expect(publicOn.headers.get('cache-control')).toBe('no-store');
    expect((await publicOn.json() as { visible: boolean }).visible).toBe(true);

    const disableRes = await app.request('/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: false }),
    });

    expect(disableRes.status).toBe(200);
    expect((await disableRes.json() as { visible: boolean }).visible).toBe(false);

    const publicOff = await app.request('/api/public/annual-conference/2026/merch');

    expect((await publicOff.json() as { visible: boolean }).visible).toBe(false);
  });

  it('rejects malformed payloads and unknown conference years', async () => {
    const app = buildApp();

    const badPayload = await app.request('/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: 'yes' }),
    });

    expect(badPayload.status).toBe(400);

    const extraField = await app.request('/api/annual-conference/2026/website-merch', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible: true, extra: 1 }),
    });

    expect(extraField.status).toBe(400);

    const missingEdition = await app.request('/api/annual-conference/2025/website-merch');

    expect(missingEdition.status).toBe(404);
  });
});
