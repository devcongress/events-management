import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMS_PUBLIC_MEETUP_MEDIA_PREFIX,
  EVENT_ANNOUNCEMENT_FALLBACK_COVER,
  extractSupabaseMeetupMediaPath,
  isValidMeetupMediaObjectPath,
  publicEventCoverUrl,
  publicMeetupMediaUrl,
} from './event-cover';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('public event cover resolution', () => {
  it('uses the agreed announcement fallback when no cover is supplied', () => {
    expect(publicEventCoverUrl(null)).toBe(EVENT_ANNOUNCEMENT_FALLBACK_COVER);
    expect(publicEventCoverUrl('')).toBe(EVENT_ANNOUNCEMENT_FALLBACK_COVER);
  });

  it.each([
    '/images/apr-meetup.jpg',
    '/images/event-fallback.png',
    '/images/logo.png',
    '/images/quarterly-april-meetup-2.jpeg',
  ])('replaces the legacy placeholder %s', (cover) => {
    expect(publicEventCoverUrl(cover)).toBe(EVENT_ANNOUNCEMENT_FALLBACK_COVER);
  });

  it('preserves an explicit safe uploaded cover from an external origin', () => {
    expect(publicEventCoverUrl('https://storage.example.test/community-cover.webp'))
      .toBe('https://storage.example.test/community-cover.webp');
  });

  it('rewrites Supabase meetup-media public URLs to the cached EMS proxy path', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://cmmxjodcxzgrzvkapbin.supabase.co');

    expect(publicEventCoverUrl(
      'https://cmmxjodcxzgrzvkapbin.supabase.co/storage/v1/object/public/meetup-media/events/devcongress-september-meetup/covers/fa61e289-fdc7-4ae1-b2a6-2522322fcba7.webp',
    )).toBe(
      `${EMS_PUBLIC_MEETUP_MEDIA_PREFIX}events/devcongress-september-meetup/covers/fa61e289-fdc7-4ae1-b2a6-2522322fcba7.webp`,
    );
    expect(publicMeetupMediaUrl(
      'https://cmmxjodcxzgrzvkapbin.supabase.co/storage/v1/object/public/meetup-media/event-submissions/covers/c81ee4b8-24a5-4058-9cf2-b2628625c05f.png',
    )).toBe(
      `${EMS_PUBLIC_MEETUP_MEDIA_PREFIX}event-submissions/covers/c81ee4b8-24a5-4058-9cf2-b2628625c05f.png`,
    );
    expect(publicEventCoverUrl(
      'https://cmmxjodcxzgrzvkapbin.supabase.co/storage/v1/object/public/meetup-media/events/800-july-2026/cover.webp',
    )).toBe(
      `${EMS_PUBLIC_MEETUP_MEDIA_PREFIX}events/800-july-2026/cover.webp`,
    );
  });

  it('does not rewrite URLs from a different Supabase project when VITE_SUPABASE_URL is configured', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://cmmxjodcxzgrzvkapbin.supabase.co');
    const foreign = 'https://otherproject.supabase.co/storage/v1/object/public/meetup-media/events/test/covers/cover.webp';

    expect(extractSupabaseMeetupMediaPath(foreign)).toBeNull();
    expect(publicEventCoverUrl(foreign)).toBe(foreign);
  });

  it('rejects unsafe or non-image meetup-media object paths', () => {
    expect(isValidMeetupMediaObjectPath('../secret.png')).toBe(false);
    expect(isValidMeetupMediaObjectPath('events/slug/covers/evil.svg')).toBe(false);
    expect(isValidMeetupMediaObjectPath('private/file.png')).toBe(false);
  });
});
