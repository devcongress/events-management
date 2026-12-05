import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  audit: vi.fn(),
  getEvent: vi.fn(),
  updateEvent: vi.fn(),
  updateMockEvent: vi.fn(),
  getQuizSessions: vi.fn(),
  monitor: vi.fn(),
}));

vi.mock('@/lib/supabase/admin-auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/supabase/admin-auth')>(),
  getAdminSession: mocks.session,
  requireAdmin: vi.fn(async (c: { set: (key: string, value: unknown) => void }) => {
    c.set('adminSession', await mocks.session());

    return null;
  }),
  recordAdminAudit: mocks.audit,
}));

vi.mock('@/lib/supabase/community-events', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/supabase/community-events')>(),
  getSupabaseCommunityEventById: mocks.getEvent,
  updateSupabaseCommunityEvent: mocks.updateEvent,
}));

vi.mock('@/lib/mock-db/events', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/mock-db/events')>(),
  updateEvent: mocks.updateMockEvent,
}));

vi.mock('@/lib/mock-db/quiz-sessions', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/mock-db/quiz-sessions')>(),
  getQuizSessionsByEvent: mocks.getQuizSessions,
}));

vi.mock('@/lib/supabase/event-page-monitors', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/supabase/event-page-monitors')>(),
  ensureEventPageMonitor: mocks.monitor,
}));

import app from './app';

const session = {
  authenticated: true,
  mode: 'supabase',
  user_id: 'stable-user-id',
  email: 'owner@example.com',
  display_name: 'Owner',
  role: 'owner',
  expires_at: '2099-01-01T00:00:00.000Z',
  session_instance_id: 'session-instance',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue(session);
  mocks.getEvent.mockResolvedValue({
    id: 'event-1',
    name: 'Monthly meetup',
    event_date: '2099-01-01T00:00:00.000Z',
    status: 'upcoming',
    schedule: [],
    updated_at: '2026-01-02T00:00:00.000Z',
  });
  mocks.getQuizSessions.mockResolvedValue([]);
  mocks.updateEvent.mockResolvedValue(undefined);
});

describe('outline recovery API boundaries', () => {
  it('returns the stable authenticated user ID only for a verified session', async () => {
    const authenticated = await app.request('/api/auth/session');

    expect(authenticated.status).toBe(200);
    await expect(authenticated.json()).resolves.toMatchObject({ authenticated: true, user: { id: session.user_id } });
    mocks.session.mockResolvedValue({ authenticated: false });
    const anonymous = await app.request('/api/auth/session');

    await expect(anonymous.json()).resolves.not.toHaveProperty('user');
  });

  it('returns a conflict for a stale guarded schedule without fallback or mutation side effects', async () => {
    const expectedUpdatedAt = '2026-01-01T00:00:00.000Z';
    const response = await app.request('http://localhost/api/events/event-1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ schedule: [], expected_updated_at: expectedUpdatedAt }),
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      code: 'OUTLINE_CONFLICT',
      error: expect.any(String),
    });
    expect(mocks.updateEvent).toHaveBeenCalledWith('event-1', { schedule: [] }, expect.anything(), expectedUpdatedAt);
    expect(mocks.updateMockEvent).not.toHaveBeenCalled();
    expect(mocks.monitor).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
