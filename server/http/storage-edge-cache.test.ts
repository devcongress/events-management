import { afterEach, describe, expect, it, vi } from 'vitest';
import * as supabaseServer from '@/lib/supabase/server';
import {
  downloadCachedStorageObject,
  evictCachedStorageObject,
  sniffRasterImageType,
} from './storage-edge-cache';

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function createMemoryEdgeCache() {
  const entries = new Map<string, Response>();

  return {
    entries,
    default: {
      match: vi.fn(async (request: Request) => entries.get(request.url)?.clone()),
      put: vi.fn(async (request: Request, response: Response) => {
        entries.set(request.url, response.clone());
      }),
      delete: vi.fn(async (request: Request) => entries.delete(request.url)),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('storage-edge-cache', () => {
  it('detects JPEG, PNG, WebP, and AVIF magic bytes and rejects active SVG content', () => {
    expect(sniffRasterImageType(JPEG_BYTES)).toBe('image/jpeg');
    expect(sniffRasterImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffRasterImageType(new TextEncoder().encode('RIFFxxxxWEBP'))).toBe('image/webp');
    expect(sniffRasterImageType(new Uint8Array([
      0x00, 0x00, 0x00, 0x18,
      0x66, 0x74, 0x79, 0x70,
      0x6d, 0x69, 0x66, 0x31,
      0x00, 0x00, 0x00, 0x00,
      0x6d, 0x69, 0x66, 0x31,
      0x61, 0x76, 0x69, 0x66,
    ]))).toBe('image/avif');
    expect(sniffRasterImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
  });

  it('caches downloaded Storage blobs in caches.default and skips repeat Supabase downloads', async () => {
    const cache = createMemoryEdgeCache();
    const download = vi.fn(async () => ({
      data: new Blob([JPEG_BYTES], { type: 'image/jpeg' }),
      error: null,
    }));

    vi.stubGlobal('caches', cache);
    vi.spyOn(supabaseServer, 'getSupabaseAdminClient').mockReturnValue({
      storage: {
        from: () => ({ download }),
      },
    } as never);

    const first = await downloadCachedStorageObject(
      undefined,
      'annual-conference-social-cards',
      'headshots/session-1/photo-uuid',
      { requireRasterImage: true },
    );

    expect(first).not.toBeNull();
    expect(first?.cacheHit).toBe(false);
    expect(first?.contentType).toBe('image/jpeg');
    expect(download).toHaveBeenCalledTimes(1);

    const second = await downloadCachedStorageObject(
      undefined,
      'annual-conference-social-cards',
      'headshots/session-1/photo-uuid',
      { requireRasterImage: true },
    );

    expect(second).not.toBeNull();
    expect(second?.cacheHit).toBe(true);
    expect(second?.contentType).toBe('image/jpeg');
    expect(Array.from(second!.bytes)).toEqual(Array.from(JPEG_BYTES));
    expect(download).toHaveBeenCalledTimes(1);

    await evictCachedStorageObject(undefined, 'annual-conference-social-cards', 'headshots/session-1/photo-uuid');
    expect(cache.entries.size).toBe(0);
  });
});
