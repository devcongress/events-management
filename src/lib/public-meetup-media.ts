const YOUTUBE_EMBED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const PUBLIC_MEETUP_MEDIA_PATH = '/storage/v1/object/public/meetup-media/';
const PROXIED_MEETUP_MEDIA_PATH = '/api/public/media/meetup-media/';

export function versionPublicMeetupMediaUrl(value: string, revision: string): string {
  const isRelativeProxy = value.startsWith(PROXIED_MEETUP_MEDIA_PATH);

  try {
    const url = isRelativeProxy ? new URL(value, 'https://em.devcongress.org') : new URL(value);

    if (
      !url.pathname.includes(PUBLIC_MEETUP_MEDIA_PATH)
      && !url.pathname.startsWith(PROXIED_MEETUP_MEDIA_PATH)
    ) {
      return value;
    }
    url.searchParams.set('v', revision);

    return isRelativeProxy ? `${url.pathname}${url.search}${url.hash}` : url.toString();
  } catch {
    return value;
  }
}

export function canEmbedPublicMeetupMedia(value: string): boolean {
  try {
    const url = new URL(value);

    if (
      url.protocol !== 'https:'
      || url.username
      || url.password
      || url.port
    ) {
      return false;
    }

    const hostname = url.hostname.toLowerCase();

    if (YOUTUBE_EMBED_HOSTS.has(hostname)) {
      return /^\/embed\/[a-z0-9_-]+\/?$/i.test(url.pathname);
    }

    return hostname === 'player.vimeo.com' && /^\/video\/\d+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}
