import { afterEach, describe, expect, it, vi } from 'vitest';
import * as supabase from '@/lib/supabase/server';
import * as conference from '@/server/annual-conference-request';
import app from './app';

const base = '/api/public/annual-conference/2026/sponsors';
const sponsorId = 'appyl';
const editionId = '20260000-0000-4000-8000-000000000001';
const row = {
  edition_id: editionId,
  id: sponsorId,
  category: 'sponsors',
  name: 'Appyl',
  website_url: 'https://appyl.ai/',
  background_color: '#F2F0EA',
  seed_logo_url: '/images/partners/appyl.png',
  logo_storage_path: 'website-sponsors/2026/appyl/logo-1',
  logo_revision: 1,
  sort_order: 0,
  created_at: '2026-12-12T10:00:00.000Z',
  updated_at: '2026-12-12T10:00:00.000Z',
  updated_by: 'owner@devcongress.org',
};

function setup(rows = [row]) {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('PUBLIC_APP_URL', 'https://ems.example');
  vi.stubEnv('PUBLIC_API_CORS_ORIGINS', 'https://devcongress.org');
  vi.spyOn(conference, 'getAnnualConferenceEditionByYear').mockResolvedValue({ id: editionId } as never);
  vi.spyOn(supabase, 'isSupabaseRuntimeEnabled').mockReturnValue(true);
  vi.spyOn(supabase, 'getSupabaseAdminClient').mockReturnValue({
    from: (table: string) => {
      if (table === 'annual_conference_editions') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: editionId, website_sponsors_seeded: true },
                error: null,
              }),
            }),
          }),
        };
      }

      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              order: async () => ({ data: rows, error: null }),
            }),
          }),
        }),
      };
    },
    storage: {
      from: () => ({
        download: async () => ({
          data: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x00])]),
          error: null,
        }),
      }),
    },
  } as never);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('website sponsor access through application middleware', () => {
  it('serves the sponsors feed and revisioned logo anonymously with HEAD and website CORS', async () => {
    setup();
    const headers = { Origin: 'https://devcongress.org' };
    const feed = await app.request(`https://ems.example${base}`, { headers });

    expect(feed.status).toBe(200);
    expect(feed.headers.get('access-control-allow-origin')).toBe(headers.Origin);
    expect(feed.headers.get('access-control-allow-credentials')).toBeNull();
    const body = await feed.json() as {
      initialized: boolean;
      sponsors: Array<{ id: string; logoUrl: string }>;
    };
    const logoUrl = body.sponsors[0]!.logoUrl;

    expect(body.initialized).toBe(true);
    expect(logoUrl).toMatch(new RegExp(`/sponsors/${sponsorId}/logo\\?v=[A-Za-z0-9_-]{16}$`));

    for (const method of ['GET', 'HEAD']) {
      const logo = await app.request(logoUrl, { method, headers });

      expect(logo.status).toBe(200);
      expect(logo.headers.get('content-type')).toBe('image/jpeg');
      expect(logo.headers.get('x-content-type-options')).toBe('nosniff');
      expect(logo.headers.get('access-control-allow-origin')).toBe(headers.Origin);
      if (method === 'GET') expect((await logo.arrayBuffer()).byteLength).toBe(4);
    }

    expect((await app.request(`https://ems.example${base}`, { method: 'HEAD', headers })).status).toBe(200);
    const deniedOrigin = await app.request(logoUrl, { headers: { Origin: 'https://attacker.example' } });

    expect(deniedOrigin.headers.get('access-control-allow-origin')).toBeNull();

    for (const path of [base, `${base}/${sponsorId}/logo`]) {
      const preflight = await app.request(`https://ems.example${path}`, {
        method: 'OPTIONS',
        headers: { ...headers, 'Access-Control-Request-Method': 'GET' },
      });

      expect(preflight.headers.get('access-control-allow-origin')).toBe(headers.Origin);
      expect(preflight.headers.get('access-control-allow-credentials')).toBeNull();
    }
  });

  it('rejects unsupported query strings on public sponsor paths and blocks unauthenticated mutations', async () => {
    setup();
    const logo = `${base}/${sponsorId}/logo`;

    for (const path of [
      `${base}?v=abcdefghijklmnop`,
      `${logo}?v=short`,
      `${logo}?v=abcdefghijklmnop&x=1`,
      `${logo}?x=abcdefghijklmnop`,
    ]) {
      expect((await app.request(`https://ems.example${path}`)).status).toBe(400);
    }

    expect((await app.request(`https://ems.example${logo}`)).status).toBe(200);

    for (const [path, method] of [
      [base, 'POST'],
      [logo, 'DELETE'],
      ['/api/annual-conference/2026/website-sponsors', 'GET'],
      ['/api/annual-conference/2026/website-sponsors', 'POST'],
      [`/api/annual-conference/2026/website-sponsors/${sponsorId}`, 'PATCH'],
      [`/api/annual-conference/2026/website-sponsors/${sponsorId}`, 'DELETE'],
    ]) {
      expect((await app.request(`https://ems.example${path}`, { method })).status).toBe(401);
    }
  });
});
