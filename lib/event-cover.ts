import { safeWebsiteUrl } from '@/lib/safe-url';

export const EVENT_ANNOUNCEMENT_FALLBACK_COVER = '/images/event-announcement-fallback.png';
export const EMS_PUBLIC_MEETUP_MEDIA_PREFIX = '/api/public/media/meetup-media/';

const SUPABASE_PUBLIC_MEETUP_MEDIA_PREFIX = '/storage/v1/object/public/meetup-media/';
const SUPABASE_HOST_PATTERN = /^[a-z0-9-]+\.supabase\.co$/i;
const VALID_MEETUP_MEDIA_OBJECT_PATH = /^(?:events\/[a-z0-9-]{1,80}(?:\/(?:covers|photos))?|event-submissions\/covers)\/[a-z0-9-]{1,80}\.(?:avif|jpg|jpeg|png|webp)$/i;

const LEGACY_EVENT_COVERS = new Set([
  '/images/apr-meetup.jpg',
  '/images/event-fallback.png',
  '/images/logo.png',
  '/images/quarterly-april-meetup-2.jpeg',
]);

function configuredSupabaseHostname(explicitSupabaseUrl?: string | null): string | null {
  const viteMetaEnv = typeof import.meta !== 'undefined'
    ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SUPABASE_URL
    : undefined;
  const configured = (
    explicitSupabaseUrl
    ?? (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_URL : undefined)
    ?? viteMetaEnv
    ?? ''
  ).trim();

  if (!configured) return null;

  try {
    const parsed = new URL(configured);

    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isValidMeetupMediaObjectPath(value: string): boolean {
  if (!value || value.includes('..') || value.includes('//') || value.includes('\\')) return false;

  return VALID_MEETUP_MEDIA_OBJECT_PATH.test(value);
}

export function extractSupabaseMeetupMediaPath(
  value: string | null | undefined,
  explicitSupabaseUrl?: string | null,
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();

  if (!trimmed) return null;

  if (trimmed.startsWith(EMS_PUBLIC_MEETUP_MEDIA_PREFIX)) {
    const rawPath = trimmed.slice(EMS_PUBLIC_MEETUP_MEDIA_PREFIX.length).split(/[?#]/)[0] ?? '';

    return isValidMeetupMediaObjectPath(rawPath) ? rawPath : null;
  }

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;

    const hostname = parsed.hostname.toLowerCase();
    const expectedHost = configuredSupabaseHostname(explicitSupabaseUrl);

    if (expectedHost ? hostname !== expectedHost : !SUPABASE_HOST_PATTERN.test(hostname)) {
      return null;
    }
    if (!parsed.pathname.startsWith(SUPABASE_PUBLIC_MEETUP_MEDIA_PREFIX)) return null;

    const rawPath = decodeURIComponent(parsed.pathname.slice(SUPABASE_PUBLIC_MEETUP_MEDIA_PREFIX.length));

    return isValidMeetupMediaObjectPath(rawPath) ? rawPath : null;
  } catch {
    return null;
  }
}

export function publicMeetupMediaUrl(
  value: string | null | undefined,
  explicitSupabaseUrl?: string | null,
): string | null {
  const proxiedPath = extractSupabaseMeetupMediaPath(value, explicitSupabaseUrl);

  if (proxiedPath) {
    return `${EMS_PUBLIC_MEETUP_MEDIA_PREFIX}${proxiedPath}`;
  }

  return safeWebsiteUrl(value);
}

export function publicEventCoverUrl(
  value: string | null | undefined,
  explicitSupabaseUrl?: string | null,
): string {
  const cover = publicMeetupMediaUrl(value, explicitSupabaseUrl);

  return !cover || LEGACY_EVENT_COVERS.has(cover)
    ? EVENT_ANNOUNCEMENT_FALLBACK_COVER
    : cover;
}
