const WORKER_API_ORIGIN = 'https://events-management.admins-a7d.workers.dev';
const PUBLIC_API_ALLOWED_ORIGINS = new Set([
  'https://devcongress.org',
  'https://www.devcongress.org',
]);
const PUBLIC_API_EDGE_TTL_SECONDS = 300;
const STALE_ASSET_RELOAD_KEY = 'devcon-stale-asset-reload';
const APP_BOOT_VARIANT_ATTRIBUTE = 'data-app-boot-variant';
const APP_BOOT_LABELS = {
  organizer: 'Opening the DevCongress organizer workspace',
  registration: 'Loading your registration form',
  cfp: 'Loading the proposal form',
  feedback: 'Loading the feedback form',
  speaker: 'Loading the talk details form',
  volunteer: 'Loading the volunteer form',
  'learning-room': 'Joining the learning room',
};
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' https://api.fontshare.com https://fonts.googleapis.com",
  "style-src-attr 'none'",
  "font-src 'self' data: https://cdn.fontshare.com https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' https:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com",
  "frame-src 'self' https://challenges.cloudflare.com https://youtube.com https://www.youtube.com https://youtube-nocookie.com https://www.youtube-nocookie.com https://player.vimeo.com",
  "worker-src 'self' blob:",
].join('; ');

function withSecurityHeaders(response, isEmailPreviewDocument = false) {
  const headers = new Headers(response.headers);

  if (!isEmailPreviewDocument) headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  headers.set('Referrer-Policy', isEmailPreviewDocument ? 'no-referrer' : 'strict-origin-when-cross-origin');
  headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', isEmailPreviewDocument ? 'SAMEORIGIN' : 'DENY');
  headers.set('X-Permitted-Cross-Domain-Policies', 'none');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function publicBootVariant(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';

  if (path.startsWith('/r/')) return 'registration';
  if (path.startsWith('/register/')) return 'registration';
  if (path.startsWith('/cfp/')) return 'cfp';
  if (path.startsWith('/speak/m/')) return 'cfp';
  if (path.startsWith('/speak/c/')) return 'cfp';
  if (path.startsWith('/feedback/')) return 'feedback';
  if (path.startsWith('/speaker-talks/')) return 'speaker';
  if (path.startsWith('/conference-speakers/')) return 'speaker';
  if (path === '/event-amendments' || path.startsWith('/event-amendments/')) return 'speaker';
  if (path === '/project-night/manage') return 'speaker';
  if (path === '/volunteer' || path.startsWith('/volunteer/')) return 'volunteer';
  if (path.startsWith('/learn/system-design/')) return 'learning-room';

  return 'organizer';
}

async function withRouteAwareBoot(response, pathname) {
  const contentType = response.headers.get('content-type') ?? '';

  if (!contentType.includes('text/html')) return response;

  const html = await response.text();
  const variant = publicBootVariant(pathname);
  const nextHtml = html
    .replace(
      new RegExp(`${APP_BOOT_VARIANT_ATTRIBUTE}="[^"]+"`),
      `${APP_BOOT_VARIANT_ATTRIBUTE}="${variant}"`,
    )
    .replace(
      /(<section class="app-boot"[^>]*aria-label=")[^"]+("[^>]*>)/,
      `$1${APP_BOOT_LABELS[variant]}$2`,
    )
    .replace(
      /<div class="app-boot__organizer"(?: hidden)?>/,
      `<div class="app-boot__organizer"${variant === 'organizer' ? '' : ' hidden'}>`,
    )
    .replace(
      /<div data-app-boot-public="([^"]+)" class="app-boot__public"(?: hidden)? aria-hidden="true">/g,
      (_match, publicVariant) => `<div data-app-boot-public="${publicVariant}" class="app-boot__public"${publicVariant === variant ? '' : ' hidden'} aria-hidden="true">`,
    );

  const headers = new Headers(response.headers);

  headers.delete('content-encoding');
  headers.delete('content-length');

  if (nextHtml === html) {
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  return new Response(nextHtml, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function proxyApiRequest(request) {
  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(incomingUrl.pathname, WORKER_API_ORIGIN);

  targetUrl.search = incomingUrl.search;

  const headers = new Headers(request.headers);

  headers.delete('host');

  const cacheablePublicRead = isCacheablePublicApiRead(request, incomingUrl);
  const requestOrigin = headers.get('origin');

  if (cacheablePublicRead) {
    // Cache one origin-neutral upstream response, then attach the narrow
    // browser CORS header after the cache lookup. This prevents one allowed
    // website origin from poisoning the response served to another.
    headers.delete('origin');
  }

  const response = await fetch(new Request(targetUrl, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
    redirect: 'manual',
    cf: cacheablePublicRead ? {
      cacheEverything: true,
      cacheTtlByStatus: {
        '200-299': PUBLIC_API_EDGE_TTL_SECONDS,
        '404': 30,
        '400-499': 0,
        '500-599': 0,
      },
    } : undefined,
  }));

  return cacheablePublicRead
    ? withPublicReadCors(response, requestOrigin)
    : response;
}

function isCacheablePublicApiRead(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  if (url.search || request.headers.has('authorization') || request.headers.has('cookie')) return false;

  const path = url.pathname;

  return path === '/api/public/meetups'
    || path.startsWith('/api/public/meetups/')
    || path === '/api/public/events'
    || /^\/api\/public\/events\/[^/]+$/.test(path)
    || path === '/api/public/archive'
    || path.startsWith('/api/public/archive/')
    || path === '/api/public/home';
}

function withPublicReadCors(response, requestOrigin) {
  const headers = new Headers(response.headers);

  if (requestOrigin && PUBLIC_API_ALLOWED_ORIGINS.has(requestOrigin)) {
    headers.set('access-control-allow-origin', requestOrigin);
  } else {
    headers.delete('access-control-allow-origin');
  }
  const vary = headers.get('vary')?.split(',').map((value) => value.trim()).filter(Boolean) ?? [];

  if (!vary.some((value) => value.toLowerCase() === 'origin')) vary.push('Origin');
  headers.set('vary', vary.join(', '));

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const isSpeakerAlias = url.pathname === '/speak/c/2026'
      || url.pathname === '/speak/c/2026/';

    if (isSpeakerAlias && ['GET', 'HEAD'].includes(request.method)) {
      const handoff = await proxyApiRequest(request);

      if (handoff.status === 302) return withSecurityHeaders(handoff);
    }

    if (url.pathname.startsWith('/api/')) {
      const response = await proxyApiRequest(request);
      const isEmailPreviewDocument = request.method === 'GET'
        && (/^\/api\/admin\/email-previews\/[a-z0-9_]+\/html$/.test(url.pathname)
          || /^\/api\/annual-conference\/\d{4}\/speaker-updates\/[0-9a-f-]{36}\/previews\/[0-9a-f-]{36}\/recipients\/[0-9a-f-]{36}\/html$/i.test(url.pathname))
        && response.status === 200
        && (response.headers.get('content-type') ?? '').startsWith('text/html')
        && response.headers.has('content-security-policy');

      return withSecurityHeaders(response, isEmailPreviewDocument);
    }

    const response = await env.ASSETS.fetch(request);
    const contentType = response.headers.get('content-type') ?? '';

    if (url.pathname.startsWith('/assets/') && contentType.includes('text/html')) {
      if (url.pathname.endsWith('.js')) {
        return withSecurityHeaders(new Response(`
const key = ${JSON.stringify(STALE_ASSET_RELOAD_KEY)};
if (!globalThis.sessionStorage?.getItem(key)) {
  globalThis.sessionStorage?.setItem(key, '1');
  globalThis.location.reload();
} else {
  throw new Error('Missing deployed module asset: ' + ${JSON.stringify(url.pathname)});
}
`, {
          status: 200,
          headers: {
            'content-type': 'application/javascript; charset=utf-8',
            'cache-control': 'no-store',
          },
        }));
      }

      return withSecurityHeaders(new Response('Asset not found', {
        status: 404,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        },
      }));
    }

    if (contentType.includes('text/html')) {
      const routeAwareResponse = await withRouteAwareBoot(response, url.pathname);
      const headers = new Headers(routeAwareResponse.headers);

      headers.set('cache-control', 'no-store');

      return withSecurityHeaders(new Response(routeAwareResponse.body, {
        status: routeAwareResponse.status,
        statusText: routeAwareResponse.statusText,
        headers,
      }));
    }

    return withSecurityHeaders(response);
  },
};
