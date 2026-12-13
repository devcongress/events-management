import type { Context } from 'hono';
import { getSupabaseAdminClient } from '@/lib/supabase/server';

const INTERNAL_CACHE_ORIGIN = 'https://storage-cache.events-management.internal';
const DEFAULT_CACHE_CONTROL = 'public, max-age=604800, immutable';
const DEFAULT_MAX_CACHEABLE_BYTES = 5 * 1024 * 1024;

export type RasterImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';

export type CachedStorageDownloadOptions = {
  maxBytes?: number;
  requireRasterImage?: boolean;
};

export type CachedStorageObject = {
  bytes: Uint8Array<ArrayBuffer>;
  contentType: string;
  cacheHit: boolean;
};

type EdgeCacheStore = {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
  delete(request: Request): Promise<boolean>;
};

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let result = '';

  for (let index = start; index < end && index < bytes.length; index += 1) {
    result += String.fromCharCode(bytes[index]!);
  }

  return result;
}

function avifFtypHasSupportedBrand(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || ascii(bytes, 4, 8) !== 'ftyp') return false;

  const rawSize = (
    ((bytes[0] ?? 0) * 0x1000000)
    + ((bytes[1] ?? 0) << 16)
    + ((bytes[2] ?? 0) << 8)
    + (bytes[3] ?? 0)
  ) >>> 0;
  const ftypEnd = rawSize >= 16 ? Math.min(rawSize, bytes.length, 128) : Math.min(bytes.length, 32);

  for (let offset = 8; offset + 4 <= ftypEnd; offset += 4) {
    if (offset === 12) continue;
    const brand = ascii(bytes, offset, offset + 4);

    if (brand === 'avif' || brand === 'avis') return true;
  }

  return false;
}

export function sniffRasterImageType(bytes: Uint8Array): RasterImageMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (avifFtypHasSupportedBrand(bytes)) {
    return 'image/avif';
  }

  return null;
}

function resolveEdgeCache(): EdgeCacheStore | null {
  try {
    if (typeof caches !== 'undefined' && 'default' in caches) {
      const store = (caches as unknown as { default?: EdgeCacheStore }).default;

      return store && typeof store.match === 'function' && typeof store.put === 'function' ? store : null;
    }
  } catch {
    return null;
  }

  return null;
}

function buildStorageCacheKey(bucket: string, objectPath: string): Request | null {
  const trimmedBucket = bucket.trim();
  const trimmedPath = objectPath.trim();

  if (!trimmedBucket || !trimmedPath || /[\0\r\n]/.test(trimmedBucket) || /[\0\r\n]/.test(trimmedPath)) {
    return null;
  }

  const segments = trimmedPath.split('/').filter(Boolean);

  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    return null;
  }

  const encodedPath = segments.map((segment) => encodeURIComponent(segment)).join('/');

  return new Request(`${INTERNAL_CACHE_ORIGIN}/${encodeURIComponent(trimmedBucket)}/${encodedPath}`, {
    method: 'GET',
  });
}

async function scheduleCacheTask(c: Context | undefined, promise: Promise<unknown>): Promise<void> {
  const guarded = promise.catch(() => undefined);

  if (c) {
    try {
      c.executionCtx.waitUntil(guarded);

      return;
    } catch {
      // Node/Vitest Hono contexts do not carry a Worker ExecutionContext.
    }
  }

  await guarded;
}

export async function downloadCachedStorageObject(
  c: Context | undefined,
  bucket: string,
  objectPath: string,
  options: CachedStorageDownloadOptions = {},
): Promise<CachedStorageObject | null> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_CACHEABLE_BYTES;
  const requireRasterImage = options.requireRasterImage ?? false;
  const cache = resolveEdgeCache();
  const cacheKey = buildStorageCacheKey(bucket, objectPath);

  if (cache && cacheKey) {
    const cached = await cache.match(cacheKey).catch(() => undefined);

    if (cached && cached.ok) {
      const bytes = new Uint8Array(await cached.arrayBuffer());

      if (bytes.byteLength <= maxBytes) {
        const sniffed = sniffRasterImageType(bytes);
        const contentType = sniffed ?? cached.headers.get('content-type') ?? 'application/octet-stream';

        if (!requireRasterImage || sniffed) {
          return { bytes, contentType, cacheHit: true };
        }
      }
    }
  }

  const result = await getSupabaseAdminClient(c).storage.from(bucket).download(objectPath);

  if (result.error || !result.data) return null;

  const bytes = new Uint8Array(await result.data.arrayBuffer());

  if (bytes.byteLength > maxBytes) return null;

  const sniffed = sniffRasterImageType(bytes);

  if (requireRasterImage && !sniffed) return null;

  const contentType = sniffed ?? (result.data.type || 'application/octet-stream');

  if (cache && cacheKey && bytes.byteLength > 0) {
    const copy = new Uint8Array(bytes.byteLength);

    copy.set(bytes);
    const cacheResponse = new Response(copy, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': DEFAULT_CACHE_CONTROL,
      },
    });

    await scheduleCacheTask(c, cache.put(cacheKey, cacheResponse));
  }

  return { bytes, contentType, cacheHit: false };
}

export async function evictCachedStorageObject(
  c: Context | undefined,
  bucket: string,
  objectPath: string,
): Promise<void> {
  const cache = resolveEdgeCache();
  const cacheKey = buildStorageCacheKey(bucket, objectPath);

  if (!cache || !cacheKey || typeof cache.delete !== 'function') return;

  await scheduleCacheTask(c, cache.delete(cacheKey));
}
