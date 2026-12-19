import { afterEach, describe, expect, it, vi } from 'vitest';
import * as supabase from '@/lib/supabase/server';
import * as conference from '@/server/annual-conference-request';
import app from './app';

const publicPath = '/api/public/annual-conference/2026/merch';
const organizerPath = '/api/annual-conference/2026/website-merch';
const editionId = '20260000-0000-4000-8000-000000000001';

const itemRows = [
  {
    edition_id: editionId,
    id: 'shirt-1',
    kind: 'shirt',
    name: 'DevCon26 T-Shirt · Light',
    description: 'Relaxed-fit heavyweight cotton tee.',
    material: 'Heavyweight cotton',
    detail: 'Sizes & pricing soon',
    image_storage_path: null,
    image_revision: 0,
    sort_order: 0,
    price_minor: 15000,
    available_for_sale: true,
    created_at: '2026-12-19T00:40:00.000Z',
    updated_at: '2026-12-19T00:40:00.000Z',
    updated_by: 'system-seed',
  },
  {
    edition_id: editionId,
    id: 'tote-bag',
    kind: 'tote',
    name: 'DevCongress Tote Bag',
    description: 'Heavyweight canvas tote.',
    material: 'Heavyweight canvas',
    detail: 'Pickup at DevCon26',
    image_storage_path: 'website-merch/2026/tote-bag/image-1',
    image_revision: 1,
    sort_order: 1,
    price_minor: 8000,
    available_for_sale: true,
    created_at: '2026-12-19T00:40:00.000Z',
    updated_at: '2026-12-19T00:40:00.000Z',
    updated_by: 'owner@devcongress.org',
  },
  {
    edition_id: editionId,
    id: 'shirt-2',
    kind: 'shirt',
    name: 'DevCon26 T-Shirt · Dark',
    description: 'Classic conference tee.',
    material: 'Heavyweight cotton',
    detail: 'Sizes & pricing soon',
    image_storage_path: null,
    image_revision: 0,
    sort_order: 2,
    price_minor: null,
    available_for_sale: false,
    created_at: '2026-12-19T00:40:00.000Z',
    updated_at: '2026-12-19T00:40:00.000Z',
    updated_by: 'system-seed',
  },
];

function setup(visible = false) {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('PUBLIC_APP_URL', 'https://ems.example');
  vi.stubEnv('PUBLIC_API_CORS_ORIGINS', 'https://devcongress.org');
  vi.spyOn(conference, 'getAnnualConferenceEditionByYear').mockResolvedValue({ id: editionId, year: 2026 } as never);
  vi.spyOn(supabase, 'isSupabaseRuntimeEnabled').mockReturnValue(true);
  vi.spyOn(supabase, 'getSupabaseAdminClient').mockReturnValue({
    from: (table: string) => {
      if (table === 'annual_conference_editions') {
        return {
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
        };
      }

      if (table === 'annual_conference_ticketing_settings') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  payment_mode: 'test',
                  processing_fee_rate_basis_points: 195,
                },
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
              order: async () => ({ data: itemRows, error: null }),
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

describe('website merch access through application middleware', () => {
  it('serves the public merch payload and versioned item image anonymously with CORS', async () => {
    setup(true);
    const headers = { Origin: 'https://devcongress.org' };
    const response = await app.request(`https://ems.example${publicPath}`, { headers });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('access-control-allow-origin')).toBe(headers.Origin);

    const body = await response.json() as {
      year: number;
      visible: boolean;
      items: Array<{ id: string; imageUrl: string | null }>;
    };

    expect(body.visible).toBe(true);
    expect(body.items.map((item) => item.id)).toEqual(['shirt-1', 'tote-bag', 'shirt-2']);

    const toteImageUrl = body.items[1]!.imageUrl!;

    expect(toteImageUrl).toMatch(/\/merch\/tote-bag\/image\?v=[A-Za-z0-9_-]{16}$/);

    const imageRes = await app.request(toteImageUrl, { headers });

    expect(imageRes.status).toBe(200);
    expect(imageRes.headers.get('content-type')).toBe('image/jpeg');
    expect(imageRes.headers.get('access-control-allow-origin')).toBe(headers.Origin);

    const head = await app.request(toteImageUrl, { method: 'HEAD', headers });

    expect(head.status).toBe(200);
  });

  it('rejects unsupported query strings on public merch path and blocks unauthenticated organizer requests', async () => {
    setup(false);

    expect((await app.request(`https://ems.example${publicPath}?preview=1`)).status).toBe(400);
    expect((await app.request(`https://ems.example${organizerPath}`)).status).toBe(401);
    expect((await app.request(`https://ems.example${organizerPath}/items/tote-bag/image`, {
      method: 'DELETE',
      headers: { Origin: 'https://ems.example' },
    })).status).toBe(401);
  });
});
