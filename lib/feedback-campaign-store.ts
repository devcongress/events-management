import type { Context } from 'hono';
import { z } from 'zod';
import { normalizeEventFeedbackAnswer } from '@/lib/event-feedback';
import {
  createDefaultFeedbackCampaign,
  createEventFeedbackSubmission,
  deleteFeedbackCampaignByEvent,
  getFeedbackCampaignByEvent,
  getFeedbackSubmissionByResponseToken,
  getFeedbackSubmissionsByEvent,
  getOrCreateFeedbackCampaign,
  updateFeedbackCampaign,
} from '@/lib/mock-db/feedback';
import {
  createSupabaseEventFeedbackSubmission,
  createSupabaseFeedbackCampaign,
  deleteSupabaseFeedbackCampaignByEvent,
  getSupabaseFeedbackCampaignByEvent,
  getSupabaseFeedbackSubmissionsByEvent,
  updateSupabaseFeedbackCampaign,
} from '@/lib/supabase/feedback-campaigns';
import { getSupabaseAdminClient, isSupabaseServerConfigured } from '@/lib/supabase/server';
import type {
  EventFeedbackSubmission,
  FeedbackAnswer,
  FeedbackCampaign,
  FeedbackCampaignStatus,
  FeedbackQuestion,
  FeedbackQuestionType,
} from '@/types';

export const EVENT_FEEDBACK_TOKEN_MIN_CHARS = 20;
export const EVENT_FEEDBACK_TOKEN_MAX_CHARS = 160;
export const EVENT_FEEDBACK_COMMENT_MAX_CHARS = 1500;
export const FEEDBACK_SUBMISSION_MESSAGE_MAX_CHARS = 4000;
export const FEEDBACK_CAMPAIGN_STATUSES = new Set<FeedbackCampaignStatus>(['draft', 'active', 'closed']);
export const FEEDBACK_QUESTION_TYPES = new Set<FeedbackQuestionType>(['rating', 'text', 'choice', 'talk_select', 'yes_no']);

export const eventFeedbackSubmissionSchema = z.object({
  response_token: z.string().trim().min(EVENT_FEEDBACK_TOKEN_MIN_CHARS).max(EVENT_FEEDBACK_TOKEN_MAX_CHARS),
  answers: z.array(z.object({
    question_id: z.string().trim().min(1).max(100),
    value: z.union([z.string().max(EVENT_FEEDBACK_COMMENT_MAX_CHARS), z.number(), z.boolean(), z.null()]),
  }).strict()).max(100),
  turnstile_action: z.string().trim().max(80).optional(),
  turnstile_token: z.string().trim().max(4096).optional(),
}).strict();

export async function getFeedbackCampaignByEventStore(eventId: string, c?: Context): Promise<FeedbackCampaign | undefined> {
  const campaign = await getSupabaseFeedbackCampaignByEvent(eventId, c);

  if (campaign !== null) return campaign;

  return getFeedbackCampaignByEvent(eventId);
}

export async function getOrCreateFeedbackCampaignStore(eventId: string, c?: Context): Promise<FeedbackCampaign> {
  const existing = await getSupabaseFeedbackCampaignByEvent(eventId, c);

  if (existing !== null) {
    if (existing) return existing;
    const campaign = createDefaultFeedbackCampaign(eventId);
    const created = await createSupabaseFeedbackCampaign(campaign, c);

    if (created) return created;
  }

  return getOrCreateFeedbackCampaign(eventId);
}

export async function updateFeedbackCampaignStore(
  eventId: string,
  updates: Partial<Omit<FeedbackCampaign, 'id' | 'event_id' | 'created_at'>>,
  c?: Context,
): Promise<FeedbackCampaign> {
  let campaign = await updateSupabaseFeedbackCampaign(eventId, updates, c);

  if (campaign !== null) {
    if (campaign) return campaign;
    const created = await createSupabaseFeedbackCampaign(createDefaultFeedbackCampaign(eventId), c);

    if (created) {
      campaign = await updateSupabaseFeedbackCampaign(eventId, updates, c);
      if (campaign) return campaign;
    }
  }

  return updateFeedbackCampaign(eventId, updates);
}

export async function deleteFeedbackCampaignByEventStore(eventId: string, c?: Context): Promise<FeedbackCampaign | null> {
  const campaign = await deleteSupabaseFeedbackCampaignByEvent(eventId, c);

  if (campaign !== null && campaign !== undefined) return campaign;

  return deleteFeedbackCampaignByEvent(eventId);
}

export async function getFeedbackSubmissionsByEventStore(eventId: string, c?: Context): Promise<EventFeedbackSubmission[]> {
  const submissions = await getSupabaseFeedbackSubmissionsByEvent(eventId, c);

  if (submissions !== null) return submissions;

  return getFeedbackSubmissionsByEvent(eventId);
}

export async function createEventFeedbackSubmissionStore(
  data: Omit<EventFeedbackSubmission, 'id' | 'created_at'>,
  c?: Context,
): Promise<EventFeedbackSubmission> {
  const submission = await createSupabaseEventFeedbackSubmission(data, c);

  if (submission) return submission;

  return createEventFeedbackSubmission(data);
}

export function normalizeEventFeedbackResponseToken(input: unknown): string | null {
  if (typeof input !== 'string') return null;

  const token = input.trim();

  if (token.length < EVENT_FEEDBACK_TOKEN_MIN_CHARS || token.length > EVENT_FEEDBACK_TOKEN_MAX_CHARS) {
    return null;
  }

  return token;
}

export async function hashEventFeedbackResponseToken(eventId: string, token: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`event-feedback:${eventId}:${token}`),
  );

  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function hasDuplicateFeedbackResponseToken(
  c: Context,
  eventId: string,
  campaignId: string,
  responseTokenHash: string,
): Promise<boolean> {
  const mockMatch = await getFeedbackSubmissionByResponseToken(eventId, responseTokenHash);

  if (mockMatch) return true;
  if (!isSupabaseServerConfigured(c)) return false;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('feedback_submissions')
    .select('id')
    .eq('event_id', eventId)
    .eq('campaign_id', campaignId)
    .eq('response_token_hash', responseTokenHash)
    .limit(1);

  if (error) return false;

  return Boolean(data?.length);
}

export function normalizeFeedbackQuestions(input: unknown): FeedbackQuestion[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .map((item, index) => {
      const raw = item as Partial<FeedbackQuestion>;
      const type = FEEDBACK_QUESTION_TYPES.has(raw.type as FeedbackQuestionType) ? raw.type as FeedbackQuestionType : 'text';
      const label = String(raw.label ?? '').trim();
      const options = Array.isArray(raw.options)
        ? raw.options.map((option) => String(option).trim()).filter(Boolean)
        : [];

      if (!label) {
        return null;
      }

      return {
        id: String(raw.id ?? crypto.randomUUID()),
        type,
        label,
        required: Boolean(raw.required),
        options,
        order_index: Number.isFinite(Number(raw.order_index)) ? Number(raw.order_index) : index,
      };
    })
    .filter((question): question is FeedbackQuestion => question !== null)
    .sort((a, b) => a.order_index - b.order_index)
    .map((question, index) => ({ ...question, order_index: index }));
}

export function normalizeFeedbackSubmissionAnswers(
  campaign: FeedbackCampaign,
  input: unknown,
): { answers: FeedbackAnswer[]; valid: boolean } {
  if (!Array.isArray(input)) {
    return { answers: [], valid: false };
  }

  const rawAnswers = new Map<string, unknown>();

  for (const item of input) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const raw = item as Partial<FeedbackAnswer>;
    const questionId = String(raw.question_id ?? '');

    if (questionId) rawAnswers.set(questionId, raw.value);
  }

  const answers: FeedbackAnswer[] = [];

  for (const question of campaign.questions) {
    const normalized = normalizeEventFeedbackAnswer(question, rawAnswers.get(question.id));

    if (!normalized.valid) {
      return { answers: [], valid: false };
    }
    answers.push({
      question_id: question.id,
      value: normalized.value,
    });
  }

  return { answers, valid: true };
}
