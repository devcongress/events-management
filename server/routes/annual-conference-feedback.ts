import type { Context, Hono } from 'hono';
import {
  annualConferenceFeedbackEventId,
  buildAnnualConferenceFeedbackEvent,
  buildDefaultAnnualConferenceFeedbackCampaignPatch,
  extractAnnualConferenceFeedbackTalks,
  isUntouchedDefaultFeedbackCampaign,
} from '@/lib/annual-conference-feedback';
import { isEventFeedbackAnswerPresent } from '@/lib/event-feedback';
import { feedbackCampaignWindow, isFeedbackCampaignOpen } from '@/lib/event-feedback-window';
import {
  EVENT_FEEDBACK_COMMENT_MAX_CHARS,
  FEEDBACK_CAMPAIGN_STATUSES,
  FEEDBACK_SUBMISSION_MESSAGE_MAX_CHARS,
  createEventFeedbackSubmissionStore,
  deleteFeedbackCampaignByEventStore,
  eventFeedbackSubmissionSchema,
  getFeedbackCampaignByEventStore,
  getFeedbackSubmissionsByEventStore,
  getOrCreateFeedbackCampaignStore,
  hasDuplicateFeedbackResponseToken,
  hashEventFeedbackResponseToken,
  normalizeEventFeedbackResponseToken,
  normalizeFeedbackQuestions,
  normalizeFeedbackSubmissionAnswers,
  updateFeedbackCampaignStore,
} from '@/lib/feedback-campaign-store';
import { requireAdmin } from '@/lib/supabase/admin-auth';
import { FeedbackQuestionsLockedError } from '@/lib/supabase/feedback-campaigns';
import { EVENT_FEEDBACK_TURNSTILE_ACTION } from '@/lib/turnstile';
import {
  acceptedProgrammeProposals,
  publicProgrammeRows,
} from '@/server/annual-conference-programme-speakers';
import { getAnnualConferenceEditionByYear } from '@/server/annual-conference-request';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { publicAppOrigin } from '@/server/http/public-app-origin';
import {
  enforcePublicRateLimit,
  publicClientKey,
  requirePublicTurnstile,
} from '@/server/http/public-intake-protection';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';
import type { FeedbackCampaign, FeedbackCampaignStatus, Talk } from '@/types';

const CONFERENCE_YEAR_PATTERN = /^\d{4}$/;

async function loadConferenceFeedbackTalks(editionId: string, c: Context): Promise<Talk[]> {
  const rows = await publicProgrammeRows(editionId, c).catch(() => []);

  if (rows.length > 0) {
    const fromProgramme = extractAnnualConferenceFeedbackTalks(rows, [], editionId);

    if (fromProgramme.length > 0) return fromProgramme;
  }

  const proposals = await acceptedProgrammeProposals(editionId, c).catch(() => []);

  return extractAnnualConferenceFeedbackTalks([], proposals, editionId);
}

async function hydrateConferenceFeedbackCampaign(
  edition: { id: string; year: number; name: string },
  campaign: FeedbackCampaign,
  talks: readonly Talk[],
  c: Context,
): Promise<FeedbackCampaign> {
  if (!isUntouchedDefaultFeedbackCampaign(campaign)) return campaign;

  const feedbackEventId = annualConferenceFeedbackEventId(edition.id);

  return updateFeedbackCampaignStore(
    feedbackEventId,
    buildDefaultAnnualConferenceFeedbackCampaignPatch(edition),
    c,
  );
}

function conferenceFeedbackPublicUrl(c: Context, year: number): string {
  return `${publicAppOrigin(c)}/feedback/c/${year}`;
}

export function registerAnnualConferenceFeedbackRoutes(app: Hono<AppBindings>) {
  app.get('/api/annual-conference/:year/feedback-campaign', async (c) => {
    const adminError = await requireAdmin(c);

    if (adminError) return adminError;
    const yearParam = c.req.param('year') ?? '';

    if (!CONFERENCE_YEAR_PATTERN.test(yearParam)) {
      return c.json({ error: 'Conference year must use four digits.' }, 400);
    }

    const year = Number(yearParam);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) {
        return c.json({ error: `Annual conference ${year} was not found.` }, 404);
      }

      const feedbackEventId = annualConferenceFeedbackEventId(edition.id);
      const event = buildAnnualConferenceFeedbackEvent(edition);
      const [baseCampaign, submissions, talks] = await Promise.all([
        getOrCreateFeedbackCampaignStore(feedbackEventId, c),
        getFeedbackSubmissionsByEventStore(feedbackEventId, c),
        loadConferenceFeedbackTalks(edition.id, c),
      ]);
      const campaign = await hydrateConferenceFeedbackCampaign(edition, baseCampaign, talks, c);

      return c.json({
        event,
        campaign,
        submissions: submissions.map((submission) => ({
          ...submission,
          respondent_name: null,
          respondent_email: null,
          page_path: null,
          user_agent: null,
        })),
        talks,
        public_url: conferenceFeedbackPublicUrl(c, year),
        feedback_window: feedbackCampaignWindow(event, campaign),
        is_open: isFeedbackCampaignOpen(event, campaign),
      });
    } catch (error) {
      return internalErrorResponse(c, 'annual_conference_feedback_load_failed', error, 'Unable to load conference feedback form.');
    }
  });

  app.patch('/api/annual-conference/:year/feedback-campaign', async (c) => {
    const adminError = await requireAdmin(c);

    if (adminError) return adminError;
    const yearParam = c.req.param('year') ?? '';

    if (!CONFERENCE_YEAR_PATTERN.test(yearParam)) {
      return c.json({ error: 'Conference year must use four digits.' }, 400);
    }

    const year = Number(yearParam);
    const body = await c.req.json().catch(() => null);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return c.json({ error: 'Invalid feedback campaign update.' }, 400);
    }

    const payload = body as Record<string, unknown>;
    const status = payload.status as FeedbackCampaignStatus | undefined;

    if (status && !FEEDBACK_CAMPAIGN_STATUSES.has(status)) {
      return c.json({ error: 'Invalid feedback campaign status' }, 400);
    }

    const questions = payload.questions === undefined ? undefined : normalizeFeedbackQuestions(payload.questions);

    if (questions && questions.length === 0) {
      return c.json({ error: 'Add at least one feedback question' }, 400);
    }

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) {
        return c.json({ error: `Annual conference ${year} was not found.` }, 404);
      }

      const feedbackEventId = annualConferenceFeedbackEventId(edition.id);
      const event = buildAnnualConferenceFeedbackEvent(edition);
      const campaign = await updateFeedbackCampaignStore(feedbackEventId, {
        title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : undefined,
        intro: typeof payload.intro === 'string' ? payload.intro.trim() || null : undefined,
        status,
        auto_open_on_event_completion: typeof payload.auto_open_on_event_completion === 'boolean' ? payload.auto_open_on_event_completion : undefined,
        opens_at: typeof payload.opens_at === 'string' && payload.opens_at ? payload.opens_at : payload.opens_at === null ? null : undefined,
        closes_at: typeof payload.closes_at === 'string' && payload.closes_at ? payload.closes_at : payload.closes_at === null ? null : undefined,
        questions,
      }, c);
      const talks = await loadConferenceFeedbackTalks(edition.id, c);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.feedback.campaign.update',
        targetType: 'annual_conference_edition',
        targetId: edition.id,
        metadata: {
          edition_year: year,
          changed_fields: Object.keys(payload).sort(),
          status: campaign.status,
          question_count: campaign.questions.length,
        },
      }).catch(() => undefined);

      return c.json({
        event,
        campaign,
        talks,
        public_url: conferenceFeedbackPublicUrl(c, year),
        feedback_window: feedbackCampaignWindow(event, campaign),
        is_open: isFeedbackCampaignOpen(event, campaign),
      });
    } catch (error) {
      if (error instanceof FeedbackQuestionsLockedError) {
        return c.json({ error: error.message }, 409);
      }

      return internalErrorResponse(c, 'annual_conference_feedback_update_failed', error, 'Unable to update conference feedback form.');
    }
  });

  app.delete('/api/annual-conference/:year/feedback-campaign', async (c) => {
    const adminError = await requireAdmin(c);

    if (adminError) return adminError;
    const yearParam = c.req.param('year') ?? '';

    if (!CONFERENCE_YEAR_PATTERN.test(yearParam)) {
      return c.json({ error: 'Conference year must use four digits.' }, 400);
    }

    const year = Number(yearParam);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) {
        return c.json({ error: `Annual conference ${year} was not found.` }, 404);
      }

      const feedbackEventId = annualConferenceFeedbackEventId(edition.id);
      const removedCampaign = await deleteFeedbackCampaignByEventStore(feedbackEventId, c);

      if (!removedCampaign) {
        return c.json({ error: 'Feedback form not found' }, 404);
      }

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.feedback.campaign.delete',
        targetType: 'annual_conference_edition',
        targetId: edition.id,
        metadata: {
          edition_year: year,
          campaign_id: removedCampaign.id,
          status: removedCampaign.status,
          question_count: removedCampaign.questions.length,
        },
      }).catch(() => undefined);

      return c.json({
        deleted: true,
        edition_id: edition.id,
        edition_year: year,
        campaign_id: removedCampaign.id,
      });
    } catch (error) {
      return internalErrorResponse(c, 'annual_conference_feedback_delete_failed', error, 'Unable to remove conference feedback form.');
    }
  });

  app.get('/api/feedback/conferences/:year', async (c) => {
    c.header('Cache-Control', 'no-store');
    const yearParam = c.req.param('year') ?? '';

    if (!CONFERENCE_YEAR_PATTERN.test(yearParam)) {
      return c.json({ error: 'Conference not found' }, 404);
    }

    const year = Number(yearParam);
    const previewRequested = c.req.query('preview') === '1';

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) {
        return c.json({ error: 'Conference not found' }, 404);
      }

      const feedbackEventId = annualConferenceFeedbackEventId(edition.id);
      const event = buildAnnualConferenceFeedbackEvent(edition);
      const campaign = await getFeedbackCampaignByEventStore(feedbackEventId, c);
      const previewAllowed = previewRequested && !(await requireAdmin(c));

      if (!campaign || (!previewAllowed && !isFeedbackCampaignOpen(event, campaign))) {
        return c.json({ error: 'Feedback is not open for this conference' }, 404);
      }

      const talks = await loadConferenceFeedbackTalks(edition.id, c);

      return c.json({
        event: {
          id: event.id,
          name: event.name,
          event_date: event.event_date,
        },
        campaign: {
          id: campaign.id,
          title: campaign.title,
          intro: campaign.intro,
          questions: campaign.questions,
        },
        feedback_window: feedbackCampaignWindow(event, campaign),
        talks: talks.map((talk) => ({
          id: talk.id,
          title: talk.title,
          speaker_name: talk.speaker_name,
        })),
        preview_mode: previewAllowed,
      });
    } catch (error) {
      return internalErrorResponse(c, 'annual_conference_public_feedback_load_failed', error, 'Unable to load conference feedback form.');
    }
  });

  app.get('/api/feedback/conferences/:year/status', async (c) => {
    c.header('Cache-Control', 'no-store');
    const yearParam = c.req.param('year') ?? '';

    if (!CONFERENCE_YEAR_PATTERN.test(yearParam)) {
      return c.json({ available: false, error: 'Conference not found' }, 404);
    }

    const year = Number(yearParam);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) {
        return c.json({ available: false, error: 'Conference not found' }, 404);
      }

      const feedbackEventId = annualConferenceFeedbackEventId(edition.id);
      const event = buildAnnualConferenceFeedbackEvent(edition);
      const campaign = await getFeedbackCampaignByEventStore(feedbackEventId, c);
      const available = Boolean(campaign && isFeedbackCampaignOpen(event, campaign));

      return c.json({
        available,
        event,
        feedback_window: campaign ? feedbackCampaignWindow(event, campaign) : null,
        public_url: available ? conferenceFeedbackPublicUrl(c, year) : null,
      });
    } catch (error) {
      return internalErrorResponse(c, 'annual_conference_public_feedback_status_failed', error, 'Unable to check conference feedback status.');
    }
  });

  app.post('/api/feedback/conferences/:year/submissions', async (c) => {
    const yearParam = c.req.param('year') ?? '';

    if (!CONFERENCE_YEAR_PATTERN.test(yearParam)) {
      return c.json({ error: 'Conference not found' }, 404);
    }

    const year = Number(yearParam);

    try {
      const edition = await getAnnualConferenceEditionByYear(year, c);

      if (!edition) {
        return c.json({ error: 'Conference not found' }, 404);
      }

      const feedbackEventId = annualConferenceFeedbackEventId(edition.id);
      const event = buildAnnualConferenceFeedbackEvent(edition);
      const campaign = await getFeedbackCampaignByEventStore(feedbackEventId, c);

      if (!campaign || !isFeedbackCampaignOpen(event, campaign)) {
        return c.json({ error: 'Feedback is not open for this conference' }, 403);
      }

      const parsed = eventFeedbackSubmissionSchema.safeParse(await c.req.json().catch(() => null));

      if (!parsed.success) {
        return c.json({ error: parsed.error.issues[0]?.message ?? 'Please check your feedback and try again.' }, 400);
      }
      const body = parsed.data;

      const turnstileError = await requirePublicTurnstile(c, {
        token: body.turnstile_token,
        submittedAction: body.turnstile_action,
        expectedAction: EVENT_FEEDBACK_TURNSTILE_ACTION,
      });

      if (turnstileError) return turnstileError;

      const rateLimitError = await enforcePublicRateLimit(c, {
        action: `conference_feedback:${year}`,
        clientKey: publicClientKey(c),
        maxAttempts: 5,
        windowSeconds: 60 * 60,
      }, 'This device has sent several feedback responses. Please try again later.');

      if (rateLimitError) return rateLimitError;

      const normalized = normalizeFeedbackSubmissionAnswers(campaign, body.answers);

      if (!normalized.valid) {
        return c.json({ error: 'One or more feedback answers are invalid.' }, 400);
      }

      const answers = normalized.answers;
      const answersByQuestion = new Map(answers.map((answer) => [answer.question_id, answer.value]));
      const missingRequired = campaign.questions.some((question) => {
        const value = answersByQuestion.get(question.id);

        return question.required && !isEventFeedbackAnswerPresent(value);
      });
      const textAnswerTooLong = campaign.questions.some((question) => {
        const value = answersByQuestion.get(question.id);

        return question.type === 'text' && typeof value === 'string' && value.length > EVENT_FEEDBACK_COMMENT_MAX_CHARS;
      });

      if (missingRequired) {
        return c.json({ error: 'Please answer all required questions' }, 400);
      }

      if (textAnswerTooLong) {
        return c.json({ error: `Keep each comment under ${EVENT_FEEDBACK_COMMENT_MAX_CHARS} characters.` }, 400);
      }

      const validTalkIds = new Set(
        (await loadConferenceFeedbackTalks(edition.id, c)).map((talk) => talk.id),
      );
      const invalidTalkSelection = campaign.questions.some((question) => {
        const value = answersByQuestion.get(question.id);

        return question.type === 'talk_select'
          && typeof value === 'string'
          && value.length > 0
          && !validTalkIds.has(value);
      });

      if (invalidTalkSelection) {
        return c.json({ error: 'Please choose a session from the available list.' }, 400);
      }

      const responseToken = normalizeEventFeedbackResponseToken(body.response_token);

      if (!responseToken) {
        return c.json({ error: 'Refresh this feedback form and try again.' }, 400);
      }

      const responseTokenHash = await hashEventFeedbackResponseToken(feedbackEventId, responseToken);
      const duplicate = await hasDuplicateFeedbackResponseToken(c, feedbackEventId, campaign.id, responseTokenHash);

      if (duplicate) {
        return c.json({
          error: 'Feedback already received for this conference.',
          code: 'duplicate_feedback',
        }, 409);
      }

      const serializedAnswers = JSON.stringify(answers);

      if (serializedAnswers.length > FEEDBACK_SUBMISSION_MESSAGE_MAX_CHARS) {
        return c.json({ error: 'Your response is too long. Please shorten the written comments a little.' }, 400);
      }

      const submission = await createEventFeedbackSubmissionStore({
        campaign_id: campaign.id,
        event_id: feedbackEventId,
        respondent_name: null,
        respondent_email: null,
        answers,
        page_path: null,
        user_agent: null,
        response_token_hash: responseTokenHash,
      }, c);

      return c.json({ id: submission.id }, 201);
    } catch (error) {
      return internalErrorResponse(c, 'annual_conference_public_feedback_submit_failed', error, 'Unable to submit conference feedback.');
    }
  });
}
