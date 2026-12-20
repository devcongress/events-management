import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnnualConferenceEdition } from '@/lib/annual-conference-work-plan';
import type { AppBindings } from '@/server/http/app-bindings';
import type { FeedbackCampaign, EventFeedbackSubmission } from '@/types';

const state = vi.hoisted(() => ({
  editions: new Map<number, AnnualConferenceEdition>(),
  campaigns: new Map<string, FeedbackCampaign>(),
  submissions: new Map<string, EventFeedbackSubmission[]>(),
  adminAuthenticated: true,
}));

vi.mock('@/lib/supabase/admin-auth', () => ({
  requireAdmin: vi.fn(async (c) => (
    state.adminAuthenticated ? null : c.json({ error: 'Authentication required' }, 401)
  )),
}));

vi.mock('@/server/annual-conference-request', () => ({
  getAnnualConferenceEditionByYear: vi.fn(async (year: number) => state.editions.get(year)),
}));

vi.mock('@/server/annual-conference-programme-speakers', () => ({
  publicProgrammeRows: vi.fn(async (editionId: string) => (
    editionId === 'ed-2026'
      ? [{
          id: '10000000-0000-4000-8000-000000000010',
          time: '10:30',
          title: 'Scaling Distributed Systems in Accra',
          type: 'talk' as const,
          speaker: 'Kofi Mensah',
          lead: '',
          speakerProposalIds: [],
          description: '',
          resourceTitle: '',
          resourceUrl: '',
        }]
      : []
  )),
  acceptedProgrammeProposals: vi.fn(async () => []),
}));

vi.mock('@/server/http/public-intake-protection', () => ({
  requirePublicTurnstile: vi.fn(async () => null),
  enforcePublicRateLimit: vi.fn(async () => null),
  publicClientKey: vi.fn(() => 'test-client'),
}));

vi.mock('@/server/protected-mutation', () => ({
  recordProtectedMutationAudit: vi.fn(async () => undefined),
}));

vi.mock('@/lib/feedback-campaign-store', async () => {
  const actual = await vi.importActual<typeof import('@/lib/feedback-campaign-store')>('@/lib/feedback-campaign-store');

  return {
    ...actual,
    getFeedbackCampaignByEventStore: vi.fn(async (eventId: string) => state.campaigns.get(eventId)),
    getOrCreateFeedbackCampaignStore: vi.fn(async (eventId: string) => {
      const existing = state.campaigns.get(eventId);

      if (existing) return existing;
      const created: FeedbackCampaign = {
        id: `camp-${eventId}`,
        event_id: eventId,
        title: 'How was the meetup?',
        intro: 'Tell us what landed, what dragged, and what should change next month.',
        status: 'draft',
        auto_open_on_event_completion: true,
        opens_at: null,
        closes_at: null,
        questions: [
          { id: 'q1', type: 'rating', label: "How would you rate today's event?", required: true, options: [], order_index: 0 },
          { id: 'q2', type: 'talk_select', label: 'Which talk or session was most useful?', required: false, options: [], order_index: 1 },
          { id: 'q3', type: 'yes_no', label: 'Would you attend the next DevCongress community event?', required: false, options: [], order_index: 2 },
          { id: 'q4', type: 'text', label: 'Other comments', required: false, options: [], order_index: 3 },
        ],
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-20T00:00:00.000Z',
      };

      state.campaigns.set(eventId, created);

      return created;
    }),
    updateFeedbackCampaignStore: vi.fn(async (eventId: string, updates: Partial<FeedbackCampaign>) => {
      const existing = state.campaigns.get(eventId)!;
      const next: FeedbackCampaign = {
        ...existing,
        ...updates,
        questions: updates.questions ?? existing.questions,
        updated_at: '2026-12-20T01:00:00.000Z',
      };

      state.campaigns.set(eventId, next);

      return next;
    }),
    deleteFeedbackCampaignByEventStore: vi.fn(async (eventId: string) => {
      const existing = state.campaigns.get(eventId) ?? null;

      state.campaigns.delete(eventId);

      return existing;
    }),
    getFeedbackSubmissionsByEventStore: vi.fn(async (eventId: string) => state.submissions.get(eventId) ?? []),
    hasDuplicateFeedbackResponseToken: vi.fn(async (_c: unknown, eventId: string, _campaignId: string, hash: string) => (
      (state.submissions.get(eventId) ?? []).some((item) => item.response_token_hash === hash)
    )),
    createEventFeedbackSubmissionStore: vi.fn(async (data: Omit<EventFeedbackSubmission, 'id' | 'created_at'>) => {
      const entry: EventFeedbackSubmission = {
        ...data,
        id: `sub-${(state.submissions.get(data.event_id)?.length ?? 0) + 1}`,
        created_at: '2026-12-20T02:00:00.000Z',
      };
      const list = state.submissions.get(data.event_id) ?? [];

      list.push(entry);
      state.submissions.set(data.event_id, list);

      return entry;
    }),
  };
});

import { registerAnnualConferenceFeedbackRoutes } from './annual-conference-feedback';

function buildApp() {
  const app = new Hono<AppBindings>();

  registerAnnualConferenceFeedbackRoutes(app);

  return app;
}

beforeEach(() => {
  state.editions.clear();
  state.campaigns.clear();
  state.submissions.clear();
  state.adminAuthenticated = true;

  state.editions.set(2026, {
    id: 'ed-2026',
    year: 2026,
    name: 'DevCongress Annual Conference',
    label: 'December 2026',
    provisional_date: '2026-12-19',
    date_status: 'confirmed',
    venue_note: null,
    keynote_note: null,
    task_creator_email: 'owner@devcongress.org',
    speaker_call_status: 'closed',
    speaker_logistics_deadline: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  });
  state.editions.set(2027, {
    id: 'ed-2027',
    year: 2027,
    name: 'DevCongress Annual Conference',
    label: 'December 2027',
    provisional_date: '2027-12-18',
    date_status: 'provisional',
    venue_note: null,
    keynote_note: null,
    task_creator_email: 'owner@devcongress.org',
    speaker_call_status: 'closed',
    speaker_logistics_deadline: null,
    created_at: '2027-01-01T00:00:00.000Z',
    updated_at: '2027-01-01T00:00:00.000Z',
  });
});

describe('annual conference feedback routes', () => {
  it('hydrates edition-scoped annual questions, opens, accepts submissions, and isolates years', async () => {
    const app = buildApp();

    const load2026 = await app.request('https://em.devcongress.org/api/annual-conference/2026/feedback-campaign');

    expect(load2026.status).toBe(200);
    const body2026 = await load2026.json();

    expect(body2026.public_url).toBe('https://em.devcongress.org/feedback/c/2026');
    expect(body2026.campaign.title).toBe('How was DevCongress Annual Conference 2026?');
    expect(body2026.campaign.questions).toHaveLength(3);
    expect(body2026.campaign.questions.at(-1)).toMatchObject({
      type: 'yes_no',
      label: 'Will you attend again next time?',
      required: true,
    });
    expect(body2026.is_open).toBe(false);
    expect(body2026.talks).toHaveLength(1);

    state.adminAuthenticated = false;
    const closedPublic = await app.request('https://em.devcongress.org/api/feedback/conferences/2026');

    expect(closedPublic.status).toBe(404);

    state.adminAuthenticated = true;
    const previewRes = await app.request('https://em.devcongress.org/api/feedback/conferences/2026?preview=1');

    expect(previewRes.status).toBe(200);
    expect((await previewRes.json()).preview_mode).toBe(true);

    const publishRes = await app.request('https://em.devcongress.org/api/annual-conference/2026/feedback-campaign', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    });

    expect(publishRes.status).toBe(200);
    expect((await publishRes.json()).is_open).toBe(true);

    state.adminAuthenticated = false;
    const openPublic = await app.request('https://em.devcongress.org/api/feedback/conferences/2026');

    expect(openPublic.status).toBe(200);
    const publicForm = await openPublic.json();
    const answers = publicForm.campaign.questions.map((question: { id: string; type: string; required: boolean }) => ({
      question_id: question.id,
      value: question.type === 'rating'
        ? 5
        : question.type === 'yes_no'
          ? true
          : question.type === 'talk_select'
            ? '10000000-0000-4000-8000-000000000010'
            : null,
    }));

    const token = 'response-token-devcon26-0000001';
    const submitRes = await app.request('https://em.devcongress.org/api/feedback/conferences/2026/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_token: token, answers }),
    });

    expect(submitRes.status).toBe(201);

    const duplicateRes = await app.request('https://em.devcongress.org/api/feedback/conferences/2026/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_token: token, answers }),
    });

    expect(duplicateRes.status).toBe(409);

    const open2027 = await app.request('https://em.devcongress.org/api/feedback/conferences/2027');

    expect(open2027.status).toBe(404);

    state.adminAuthenticated = true;
    const load2027 = await app.request('https://em.devcongress.org/api/annual-conference/2027/feedback-campaign');

    expect(load2027.status).toBe(200);
    const body2027 = await load2027.json();

    expect(body2027.public_url).toBe('https://em.devcongress.org/feedback/c/2027');
    expect(body2027.submissions).toHaveLength(0);
  });
});
