import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  role: 'organizer' as string,
  event: { id: 'project-night-source', name: 'DevCongress Project Night' },
  linkId: '11111111-1111-4111-8111-111111111111',
  rotatedLinkId: '22222222-2222-4222-8222-222222222222',
  ensureLink: vi.fn(),
  getManagement: vi.fn(),
  updateManagement: vi.fn(),
  uploadCover: vi.fn(),
  removeMedia: vi.fn(),
  validateFile: vi.fn(),
  validateContent: vi.fn(),
  audit: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock('@/lib/mock-db/events', async (original) => ({
  ...await original<Record<string, unknown>>(),
  getEventById: vi.fn(async () => mocks.event),
}));

vi.mock('@/lib/supabase/admin-auth', async (original) => ({
  ...await original<Record<string, unknown>>(),
  getAdminSession: vi.fn(async () => (
    mocks.role === 'anonymous'
      ? { authenticated: false }
      : { authenticated: true, role: mocks.role, email: 'org@devcongress.org', user_id: 'user-1' }
  )),
  requireAdmin: vi.fn(async (_c, roles = ['owner', 'organizer']) => (
    mocks.role === 'anonymous'
      ? new Response(JSON.stringify({ error: 'Admin session required', code: 'ADMIN_SESSION_REQUIRED' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      : roles.includes(mocks.role)
        ? null
        : new Response('Forbidden', { status: 403 })
  )),
}));

vi.mock('@/server/protected-mutation', () => ({
  recordProtectedMutationAudit: mocks.audit,
}));

vi.mock('@/server/http/public-intake-protection', async (original) => ({
  ...await original<Record<string, unknown>>(),
  enforcePublicRateLimit: mocks.rateLimit,
}));

vi.mock('@/lib/supabase/media', async (original) => ({
  ...await original<Record<string, unknown>>(),
  uploadEventSubmissionCover: mocks.uploadCover,
  removeMeetupMedia: mocks.removeMedia,
  validateMeetupMediaFile: mocks.validateFile,
  validateMeetupMediaContent: mocks.validateContent,
}));

vi.mock('@/lib/supabase/project-night-recurrence', async (original) => ({
  ...await original<Record<string, unknown>>(),
  ensureProjectNightManagementLink: mocks.ensureLink,
  getProjectNightManagement: mocks.getManagement,
  updateProjectNightFromManagement: mocks.updateManagement,
}));

import app, { isUnauthenticatedApiRequest } from '@/server/app';

const TEST_SECRET = 'project-night-secret-key-at-least-32-bytes';

const sampleManagement = {
  recurrence: {
    enabled: true,
    next_date: '2026-12-24',
    cover_url: 'https://em.devcongress.org/api/public/media/meetup-media/event-submissions/covers/old.png',
  },
  source_event: {
    id: 'project-night-source',
    slug: 'project-night-source',
    title: 'DevCongress Project Night',
    description: 'Weekly virtual meetup to build together.',
    starts_at: '2026-12-10T18:00:00Z',
    ends_at: '2026-12-10T20:00:00Z',
    timezone: 'Africa/Accra',
    location_type: 'online' as const,
    venue_name: 'Online',
    venue_address: 'Online',
    online_url: 'https://devcongress.org/#programs',
    registration_url: 'https://devcongress.org/#programs',
    cover_url: 'https://em.devcongress.org/api/public/media/meetup-media/event-submissions/covers/old.png',
    publication_status: 'published' as const,
  },
  active_event: {
    id: '4a594bee-0e93-4614-b96e-198905e22e4e',
    slug: 'project-night-2026-12-17',
    title: 'DevCongress Project Night',
    description: 'Weekly virtual meetup to build together.',
    starts_at: '2026-12-17T18:00:00Z',
    ends_at: '2026-12-17T20:00:00Z',
    timezone: 'Africa/Accra',
    location_type: 'online' as const,
    venue_name: 'Online',
    venue_address: 'Online',
    online_url: 'https://devcongress.org/#programs',
    registration_url: 'https://devcongress.org/#programs',
    cover_url: 'https://em.devcongress.org/api/public/media/meetup-media/event-submissions/covers/old.png',
    publication_status: 'published' as const,
  },
  upcoming_occurrences: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('APP_DATA_SOURCE', 'local-json');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('EVENT_SUBMISSION_MANAGEMENT_TOKEN_SECRET', TEST_SECRET);
  mocks.role = 'organizer';
  mocks.event = { id: 'project-night-source', name: 'DevCongress Project Night' };
  mocks.rateLimit.mockResolvedValue(null);
  mocks.validateFile.mockReturnValue(null);
  mocks.validateContent.mockResolvedValue(null);
  mocks.uploadCover.mockResolvedValue({
    path: 'event-submissions/covers/new.png',
    publicUrl: '/api/public/media/meetup-media/event-submissions/covers/new.png',
  });
  mocks.removeMedia.mockResolvedValue(undefined);
  mocks.ensureLink.mockImplementation(async (_c: unknown, rotate = false) => (
    rotate ? mocks.rotatedLinkId : mocks.linkId
  ));
  mocks.getManagement.mockResolvedValue(sampleManagement);
  mocks.updateManagement.mockResolvedValue(sampleManagement);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function issueCapability(rotate = false): Promise<string> {
  const path = rotate
    ? '/api/events/project-night-source/recurrence/management-link/rotate'
    : '/api/events/project-night-source/recurrence/management-link';
  const response = await app.request(path, { method: 'POST' });
  const body = await response.json() as { management_url: string };
  const hash = new URL(body.management_url).hash;

  return new URLSearchParams(hash.slice(1)).get('capability') ?? '';
}

describe('Project Night permanent management link routes', () => {
  it('issues and rotates a signed fragment capability link for organizers only', async () => {
    mocks.role = 'volunteer';
    expect((await app.request('/api/events/project-night-source/recurrence/management-link', { method: 'POST' })).status).toBe(403);

    mocks.role = 'organizer';
    const response = await app.request('/api/events/project-night-source/recurrence/management-link', { method: 'POST' });

    expect(response.status).toBe(200);
    const body = await response.json() as { management_url: string };

    expect(body.management_url).toContain('/project-night/manage#capability=');
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'event.recurrence.management_link_copied',
    }));

    const rotated = await issueCapability(true);

    expect(rotated.startsWith(`${mocks.rotatedLinkId}.`)).toBe(true);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'event.recurrence.management_link_rotated',
    }));
  });

  it('fails closed when the management secret is missing or weak', async () => {
    vi.stubEnv('EVENT_SUBMISSION_MANAGEMENT_TOKEN_SECRET', 'too-short');
    const response = await app.request('/api/events/project-night-source/recurrence/management-link', { method: 'POST' });

    expect(response.status).toBe(503);
  });

  it('allows an unauthenticated holder of the signed link to read and update Project Night', async () => {
    const capability = await issueCapability();

    expect(isUnauthenticatedApiRequest('/api/public/project-night/management', 'GET')).toBe(true);
    expect(isUnauthenticatedApiRequest('/api/public/project-night/management', 'PUT')).toBe(true);
    expect(isUnauthenticatedApiRequest('/api/public/project-night/management/with-cover', 'PUT')).toBe(true);
    expect(isUnauthenticatedApiRequest('/api/public/project-night/management', 'POST')).toBe(false);
    expect(isUnauthenticatedApiRequest('/api/public/project-night/management/with-cover', 'GET')).toBe(false);
    expect(isUnauthenticatedApiRequest('/api/events/project-night-source/recurrence/management-link', 'POST')).toBe(false);

    mocks.role = 'anonymous';

    expect((await app.request('/api/events/project-night-source/recurrence/management-link', { method: 'POST' })).status).toBe(401);

    const loaded = await app.request('/api/public/project-night/management', {
      headers: { Authorization: `Bearer ${capability}` },
    });

    expect(loaded.status).toBe(200);

    const updated = await app.request('/api/public/project-night/management', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${capability}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'DevCongress Project Night',
        description: 'Updated by an independent host.',
        starts_at: '2026-12-17T18:00:00Z',
        ends_at: '2026-12-17T20:00:00Z',
        location_type: 'online',
        online_url: 'https://devcongress.org/#programs',
      }),
    });

    expect(updated.status).toBe(200);

    const form = new FormData();

    form.set('title', 'DevCongress Project Night');
    form.set('description', 'Updated cover by an independent host.');
    form.set('starts_at', '2026-12-17T18:00:00Z');
    form.set('ends_at', '2026-12-17T20:00:00Z');
    form.set('location_type', 'online');
    form.set('online_url', 'https://devcongress.org/#programs');
    form.set('cover', new File([new Uint8Array([137, 80, 78, 71])], 'cover.png', { type: 'image/png' }));

    const updatedCover = await app.request('/api/public/project-night/management/with-cover', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${capability}` },
      body: form,
    });

    expect(updatedCover.status).toBe(200);
  });

  it('rejects tampered capability tokens and loads valid management state', async () => {
    const capability = await issueCapability();

    expect((await app.request('/api/public/project-night/management', {
      headers: { Authorization: `Bearer ${capability}x` },
    })).status).toBe(404);

    const ok = await app.request('/api/public/project-night/management', {
      headers: { Authorization: `Bearer ${capability}` },
    });

    expect(ok.status).toBe(200);
    expect(mocks.getManagement).toHaveBeenCalledWith(mocks.linkId, expect.anything());
  });

  it('validates updates and applies valid JSON changes immediately', async () => {
    const capability = await issueCapability();

    const badTitle = await app.request('/api/public/project-night/management', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${capability}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Random Meetup',
        description: 'Build together.',
        starts_at: '2026-12-17T18:00:00Z',
        ends_at: '2026-12-17T20:00:00Z',
        location_type: 'online',
        online_url: 'https://devcongress.org/#programs',
      }),
    });

    expect(badTitle.status).toBe(400);
    expect(mocks.updateManagement).not.toHaveBeenCalled();

    const valid = await app.request('/api/public/project-night/management', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${capability}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'DevCongress Project Night: Demo Edition',
        description: 'Updated weekly virtual meetup details.',
        starts_at: '2026-12-17T18:30:00Z',
        ends_at: '2026-12-17T20:30:00Z',
        location_type: 'online',
        online_url: 'https://meet.devcongress.org/project-night',
        registration_url: 'https://devcongress.org/#programs',
      }),
    });

    expect(valid.status).toBe(200);
    expect(mocks.updateManagement).toHaveBeenCalledWith(expect.objectContaining({
      linkId: mocks.linkId,
      title: 'DevCongress Project Night: Demo Edition',
      online_url: 'https://meet.devcongress.org/project-night',
    }), expect.anything());
  });

  it('uploads replacement covers and cleans up orphaned files on update error', async () => {
    const capability = await issueCapability();
    const form = new FormData();

    form.set('title', 'DevCongress Project Night');
    form.set('description', 'Updated cover and summary.');
    form.set('starts_at', '2026-12-17T18:00:00Z');
    form.set('ends_at', '2026-12-17T20:00:00Z');
    form.set('location_type', 'online');
    form.set('online_url', 'https://devcongress.org/#programs');
    form.set('cover', new File([new Uint8Array([137, 80, 78, 71])], 'cover.png', { type: 'image/png' }));

    const ok = await app.request('/api/public/project-night/management/with-cover', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${capability}` },
      body: form,
    });

    expect(ok.status).toBe(200);
    expect(mocks.uploadCover).toHaveBeenCalledTimes(1);
    expect(mocks.updateManagement).toHaveBeenCalledWith(expect.objectContaining({
      cover_url: '/api/public/media/meetup-media/event-submissions/covers/new.png',
    }), expect.anything());

    mocks.updateManagement.mockRejectedValueOnce(new Error('Database error'));
    const failed = await app.request('/api/public/project-night/management/with-cover', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${capability}` },
      body: form,
    });

    expect(failed.status).toBe(500);
    expect(mocks.removeMedia).toHaveBeenCalledWith('event-submissions/covers/new.png', expect.anything());
  });
});
