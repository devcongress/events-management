import { afterEach, describe, expect, it, vi } from 'vitest';
import * as supabase from '@/lib/supabase/server';
import * as conference from '@/server/annual-conference-request';
import app from './app';

const publicPath = '/api/public/annual-conference/2026/merch';
const organizerPath = '/api/annual-conference/2026/website-merch';
const editionId = '20260000-0000-4000-8000-000000000001';

function setup(visible = false) {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('PUBLIC_APP_URL', 'https://ems.example');
  vi.stubEnv('PUBLIC_API_CORS_ORIGINS', 'https://devcongress.org');
  vi.spyOn(conference, 'getAnnualConferenceEditionByYear').mockResolvedValue({ id: editionId, year: 2026 } as never);
  vi.spyOn(supabase, 'isSupabaseRuntimeEnabled').mockReturnValue(true);
  vi.spyOn(supabase, 'getSupabaseAdminClient').mockReturnValue({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                website_merch_visible: visible,
                website_merch_updated_at: '2026-12-19T00:40:00.000Z',
                website_merch_updated_by: 'owner@devcongress.org',
              },
              error: null,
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

describe('website merch access through application middleware', () => {
  it('serves the public merch flag anonymously with GET, HEAD, no-store, and website CORS', async () => {
    setup(true);
    const headers = { Origin: 'https://devcongress.org' };
    const response = await app.request(`https://ems.example${publicPath}`, { headers });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('access-control-allow-origin')).toBe(headers.Origin);
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
    expect(await response.json()).toEqual({
      year: 2026,
      visible: true,
      updatedAt: '2026-12-19T00:40:00.000Z',
    });

    const head = await app.request(`https://ems.example${publicPath}`, { method: 'HEAD', headers });

    expect(head.status).toBe(200);
    expect(head.headers.get('cache-control')).toBe('no-store');

    const deniedOrigin = await app.request(`https://ems.example${publicPath}`, {
      headers: { Origin: 'https://attacker.example' },
    });

    expect(deniedOrigin.headers.get('access-control-allow-origin')).toBeNull();

    const preflight = await app.request(`https://ems.example${publicPath}`, {
      method: 'OPTIONS',
      headers: { ...headers, 'Access-Control-Request-Method': 'GET' },
    });

    expect(preflight.headers.get('access-control-allow-origin')).toBe(headers.Origin);
    expect(preflight.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('rejects unsupported query strings on public merch path and blocks unauthenticated organizer requests', async () => {
    setup(false);

    const withQuery = await app.request(`https://ems.example${publicPath}?preview=1`);

    expect(withQuery.status).toBe(400);

    const unauthGet = await app.request(`https://ems.example${organizerPath}`);

    expect(unauthGet.status).toBe(401);

    const unauthPut = await app.request(`https://ems.example${organizerPath}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://ems.example',
      },
      body: JSON.stringify({ visible: true }),
    });

    expect(unauthPut.status).toBe(401);
  });
});
