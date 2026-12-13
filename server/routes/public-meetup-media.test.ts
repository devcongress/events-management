import { afterEach, describe, expect, it, vi } from 'vitest';
import * as supabaseServer from '@/lib/supabase/server';
import app from '@/server/app';

const WEBP_BYTES = new TextEncoder().encode('RIFF\x04\x00\x00\x00WEBP');

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('public meetup-media Cloudflare proxy route', () => {
  it('serves allowed raster meetup-media objects anonymously with +00:00 revision timestamps and caches.default', async () => {
    const entries = new Map<string, Response>();
    const download = vi.fn(async () => ({
      data: new Blob([WEBP_BYTES], { type: 'image/webp' }),
      error: null,
    }));

    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PUBLIC_API_CORS_ORIGINS', 'https://devcongress.org');
    vi.stubGlobal('caches', {
      default: {
        match: async (req: Request) => entries.get(req.url)?.clone(),
        put: async (req: Request, res: Response) => { entries.set(req.url, res.clone()); },
        delete: async (req: Request) => entries.delete(req.url),
      },
    });
    vi.spyOn(supabaseServer, 'isSupabaseRuntimeEnabled').mockReturnValue(true);
    vi.spyOn(supabaseServer, 'getSupabaseAdminClient').mockReturnValue({
      storage: { from: () => ({ download }) },
    } as never);

    const url = 'https://ems.example/api/public/media/meetup-media/events/devcongress-september-meetup/covers/fa61e289-fdc7-4ae1-b2a6-2522322fcba7.webp?v=2026-12-12T10%3A20%3A30.123456%2B00%3A00';
    const first = await app.request(url, { headers: { Origin: 'https://devcongress.org' } });

    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/webp');
    expect(first.headers.get('cache-control')).toContain('immutable');
    expect(first.headers.get('x-content-type-options')).toBe('nosniff');
    expect(first.headers.get('access-control-allow-origin')).toBe('https://devcongress.org');
    expect((await first.arrayBuffer()).byteLength).toBe(WEBP_BYTES.byteLength);
    expect(download).toHaveBeenCalledTimes(1);

    const second = await app.request(url);

    expect(second.status).toBe(200);
    expect(download).toHaveBeenCalledTimes(1);

    const head = await app.request(url, { method: 'HEAD' });

    expect(head.status).toBe(200);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('serves event-submissions covers only when linked to an approved and published community event', async () => {
    let approvedRows: Array<{ id: string }> = [];
    const download = vi.fn(async () => ({
      data: new Blob([WEBP_BYTES], { type: 'image/webp' }),
      error: null,
    }));

    vi.spyOn(supabaseServer, 'isSupabaseRuntimeEnabled').mockReturnValue(true);
    vi.spyOn(supabaseServer, 'getSupabaseAdminClient').mockReturnValue({
      from: () => ({
        select: () => ({
          is: () => ({
            eq: () => ({
              eq: () => ({
                ilike: () => ({
                  limit: async () => ({ data: approvedRows, error: null }),
                }),
              }),
            }),
          }),
        }),
      }),
      storage: { from: () => ({ download }) },
    } as never);

    const submissionCoverUrl = 'https://ems.example/api/public/media/meetup-media/event-submissions/covers/c81ee4b8-24a5-4058-9cf2-b2628625c05f.webp';

    const unapproved = await app.request(submissionCoverUrl);

    expect(unapproved.status).toBe(404);
    expect(unapproved.headers.get('cache-control')).toBe('no-store');
    expect(download).not.toHaveBeenCalled();

    approvedRows = [{ id: 'evt-1' }];
    const approved = await app.request(submissionCoverUrl);

    expect(approved.status).toBe(200);
    expect(approved.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('rejects disallowed paths, SVG suffixes, and unsupported query parameters', async () => {
    vi.spyOn(supabaseServer, 'isSupabaseRuntimeEnabled').mockReturnValue(true);

    expect((await app.request('https://ems.example/api/public/media/meetup-media/events/slug/covers/logo.svg')).status).toBe(404);
    expect((await app.request('https://ems.example/api/public/media/meetup-media/private/secret.png')).status).toBe(404);
    expect((await app.request('https://ems.example/api/public/media/meetup-media/events/slug/cover.webp?x=1')).status).toBe(400);
  });
});
