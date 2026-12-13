import { z } from 'zod';
import {
  ANNUAL_CONFERENCE_ABSTRACT_WORD_LIMIT,
  ANNUAL_CONFERENCE_LEARNING_OUTCOME_MAX,
  ANNUAL_CONFERENCE_LEARNING_OUTCOME_MIN,
  ANNUAL_CONFERENCE_SESSION_TYPES,
  ANNUAL_CONFERENCE_TOPIC_TRACKS,
  countWords,
} from '@/lib/annual-conference-cfp';
import { ANNUAL_CONFERENCE_PARTICIPANT_CATEGORIES } from '@/lib/annual-conference-speakers';
import { safePublicResourceUrl } from '@/lib/safe-url';

export const conferenceSpeakerSubmissionDecisionSchema = z.object({
  status: z.enum(['selected', 'not_selected']),
  internal_note: z.string().trim().max(1000).optional().default(''),
}).strict();

export const conferenceSpeakerSubmissionCreateSchema = z.object({
  speaker_name: z.string().trim().min(1, 'Speaker name is required').max(120),
  speaker_email: z.string().trim().toLowerCase().email('Speaker email must be valid').max(254),
  bio: z.string().trim().min(1, 'Speaker bio is required').max(4000, 'Speaker bio is too long'),
  title: z.string().trim().min(1, 'Talk title is required').max(200),
  topic: z.enum(ANNUAL_CONFERENCE_TOPIC_TRACKS, { message: 'Choose one conference topic track' }),
  session_type: z.enum(ANNUAL_CONFERENCE_SESSION_TYPES, { message: 'Choose one conference session type' }),
  abstract: z.string().trim().min(1, 'Abstract is required')
    .refine(
      (value) => countWords(value) <= ANNUAL_CONFERENCE_ABSTRACT_WORD_LIMIT,
      `Abstract must be ${ANNUAL_CONFERENCE_ABSTRACT_WORD_LIMIT} words or fewer`,
    ),
  learning_outcomes: z.array(z.string().trim().min(1, 'Learning outcomes cannot be blank').max(300))
    .min(ANNUAL_CONFERENCE_LEARNING_OUTCOME_MIN, 'Add at least 3 learning outcomes')
    .max(ANNUAL_CONFERENCE_LEARNING_OUTCOME_MAX, 'Add no more than 5 learning outcomes'),
  turnstile_action: z.string().trim().max(80).optional(),
  turnstile_token: z.string().trim().max(4096).optional(),
}).strict();

export const conferenceSpeakerLogisticsSchema = z.object({
  slides_url: z.string().trim().max(2048)
    .refine(
      (value) => !value || Boolean(safePublicResourceUrl(value)),
      'Slides or resource link must be a secure public HTTPS URL',
    )
    .optional().default(''),
  availability_confirmed: z.boolean().nullable().optional().default(null),
  technical_requirements: z.string().trim().max(2000).optional().default(''),
  accessibility_requirements: z.string().trim().max(2000).optional(),
  headshot_url: z.string().trim().max(2048).refine((value) => !value || Boolean(safePublicResourceUrl(value)), 'Headshot link must be a secure public HTTPS URL').optional(),
  social_handle: z.string().trim().max(200).optional(),
  bio: z.string().trim().max(4000, 'Speaker bio must be 4000 characters or fewer').optional(),
  workshop_prerequisites: z.string().trim().max(2000).optional().default(''),
  required_software_equipment: z.string().trim().max(2000).optional().default(''),
  participants_need_laptops: z.boolean().nullable().optional().default(null),
  preferred_workshop_capacity: z.number().int().min(1).max(1000).nullable().optional().default(null),
}).strict();

export const conferenceSpeakerDeadlineSchema = z.object({
  deadline: z.string().datetime({ offset: true }).nullable(),
}).strict();

export const conferenceSpeakerEmailRecipientSchema = z.object({
  speaker_email: z.string().trim().toLowerCase().email('Enter a valid delivery email address').max(254),
  confirmed: z.literal(true),
}).strict();

export const conferenceSpeakerReplacementEmailSchema = z.object({
  confirmed: z.literal(true),
}).strict();

const optionalTrimmedText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be ${max} characters or fewer.`).nullable().optional()
    .transform((value) => {
      const trimmed = typeof value === 'string' ? value.trim() : '';

      return trimmed.length ? trimmed : null;
    });

export const directConferenceSpeakerSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120, 'Name must be 120 characters or fewer.'),
  category: z.enum(ANNUAL_CONFERENCE_PARTICIPANT_CATEGORIES, { message: 'Choose Speaker, Moderator, or Panelist.' }),
  role: optionalTrimmedText(120, 'Role or title'),
  organization: optionalTrimmedText(120, 'Organization'),
  bio: optionalTrimmedText(4000, 'Bio'),
  profile_url: z.string().trim().max(2048, 'Profile link is too long.').nullable().optional()
    .refine((value) => !value || !value.trim() || Boolean(safePublicResourceUrl(value)), 'Use a valid public HTTPS profile link.')
    .transform((value) => (value && value.trim() ? safePublicResourceUrl(value) : null)),
  email: z.string().trim().toLowerCase().max(254, 'Email address is too long.').nullable().optional()
    .refine((value) => !value || !value.trim() || z.string().email().safeParse(value.trim()).success, 'Enter a valid email address or leave it blank.')
    .transform((value) => (value && value.trim() ? value.trim().toLowerCase() : null)),
  website_featured: z.boolean().optional(),
}).strict();

export const annualConferenceResendWebhookSchema = z.object({
  type: z.enum([
    'email.delivered',
    'email.delivery_delayed',
    'email.bounced',
    'email.failed',
    'email.suppressed',
    'email.complained',
  ]),
  created_at: z.string().datetime({ offset: true }),
  data: z.object({
    email_id: z.string().trim().min(1).max(200),
  }).passthrough(),
}).passthrough();
