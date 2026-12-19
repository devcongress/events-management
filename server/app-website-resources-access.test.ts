import { afterEach, describe, expect, it, vi } from 'vitest';
import * as supabase from '@/lib/supabase/server';
import * as conference from '@/server/annual-conference-request';
import app from './app';

const base = '/api/public/annual-conference/2026/resources';
const editionId = '20260000-0000-4000-8000-000000000001';
const resourceId = '11111111-1111-4111-8111-111111111111';
const row = {
  id: resourceId,
  edition_id: editionId,
  title: 'Speaker Handbook',
  description: 'Formatting and timing guide.',
  url: 'https://docs.google.com/document/d/handbook/edit',
  kind: 'doc',
  category: 'Speakers',
  featured: true,
  published: true,
  sort_order: 0,
  created_by: 'owner@devcongress.org',
  created_at: '2026-12-19T10:00:00.000Z',
  updated_at: '2026-12-19T10:00:00.000Z',
};

function setup(rows = [row]) {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('PUBLIC_APP_URL', 'https://ems.example');
  vi.stubEnv('PUBLIC_API_CORS_ORIGINS', 'https://devcongress.org');
  vi.spyOn(conference, 'getAnnualConferenceEditionByYear').mockResolvedValue({ id: editionId } as never);
  vi.spyOn(supabase, 'isSupabaseRuntimeEnabled').mockReturnValue(true);
  vi.spyOn(supabase, 'getSupabaseAdminClient').mockReturnValue({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({
              order: () => ({
                order: async () => ({ data: rows, error: null }),
              }),
            }),
          }),
        }),
      }),
    }),
  } as never);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('website resources access through application middleware', () => {
  it('serves public conference resources anonymously with HEAD and website CORS', async () => {
    setup();
    const headers = { Origin: 'https://devcongress.org' };
    const feed = await app.request(`https://ems.example${base}`, { headers });

    expect(feed.status).toBe(200);
    expect(feed.headers.get('access-control-allow-origin')).toBe(headers.Origin);
    expect(feed.headers.get('access-control-allow-credentials')).toBeNull();
    expect(feed.headers.get('cache-control')).toBe('public, max-age=30, s-maxage=60, stale-while-revalidate=300');

    const body = await feed.json() as {
      year: number;
      updatedAt: string | null;
      resources: Array<{ id: string; kind: string; title: string }>;
    };

    expect(body.year).toBe(2026);
    expect(body.updatedAt).toBe('2026-12-19T10:00:00.000Z');
    expect(body.resources).toHaveLength(1);
    expect(body.resources[0]?.id).toBe(resourceId);

    expect((await app.request(`https://ems.example${base}`, { method: 'HEAD', headers })).status).toBe(200);

    const deniedOrigin = await app.request(`https://ems.example${base}`, { headers: { Origin: 'https://attacker.example' } });

    expect(deniedOrigin.headers.get('access-control-allow-origin')).toBeNull();

    const preflight = await app.request(`https://ems.example${base}`, {
      method: 'OPTIONS',
      headers: { ...headers, 'Access-Control-Request-Method': 'GET' },
    });

    expect(preflight.headers.get('access-control-allow-origin')).toBe(headers.Origin);
    expect(preflight.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('rejects unsupported query strings on public resource paths and blocks unauthenticated mutations', async () => {
    setup();

    expect((await app.request(`https://ems.example${base}?v=1`)).status).toBe(400);

    for (const [path, method] of [
      [base, 'POST'],
      ['/api/admin/annual-conference/2026/website-resources', 'GET'],
      ['/api/admin/annual-conference/2026/website-resources', 'POST'],
      ['/api/admin/annual-conference/2026/website-resources/reorder', 'POST'],
      [`/api/admin/annual-conference/2026/website-resources/${resourceId}`, 'PATCH'],
      [`/api/admin/annual-conference/2026/website-resources/${resourceId}`, 'DELETE'],
    ]) {
      expect((await app.request(`https://ems.example${path}`, { method })).status).toBe(401);
    }
  });
});
