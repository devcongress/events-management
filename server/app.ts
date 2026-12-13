import { confirmSlackReviewerLink, slackReviewerAllowMe } from '@/server/event-submissions/slack-account-link';
import { postSubmissionCard, rejectionView, retrySubmissionCards, slackModerationConfig, slackModerator, syncSubmissionCard, verifySlackSignature } from '@/server/event-submissions/slack-moderation';
import { callSlackWebApi } from '@/lib/email/slack';
import { registerAnnualConferenceProgrammeRoutes } from '@/server/routes/annual-conference-programme';
import { TICKET_PURCHASE_PATH } from '@/short-links/ticket-purchase';
import { eventBlastOutline, eventBlastOutlineSchema } from '@/lib/event-blast-outline';
import { eventBlastEmail } from '@/lib/email/templates/event-blast';
import { registerSpeakerBlastRoutes } from '@/server/routes/speaker-blasts';
import { groupSpeakerBlastRecipients, type SpeakerBlastAudience, type SpeakerBlastIntent } from '@/lib/speaker-blasts';
import { Hono } from 'hono';
import { CONFERENCE_REGISTRATION_PREVIEW_ORIGIN } from '@/lib/annual-conference-registration';
import { ANNUAL_CONFERENCE_CFP_PREVIEW_ORIGINS } from '@/lib/annual-conference-cfp';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { validateTaskDetailsInput } from '@/lib/annual-conference-task-details';
import { attendanceUploadWindowForEvent } from '@/lib/attendance-upload-window';
import { renderAppBootMarkup } from '@/lib/app-boot';
import {
  isEventFeedbackAnswerPresent,
  isEventFeedbackNotAttended,
  isEventFeedbackRating,
  normalizeEventFeedbackAnswer,
} from '@/lib/event-feedback';
import { feedbackCampaignWindow, isFeedbackCampaignOpen } from '@/lib/event-feedback-window';
import { addResendBroadcastRecipients, createResendBroadcastDraftFromContent, createResendBroadcastDraft, ensureResendEventBlastSegment, findResendEventBlastSegment, getResendBroadcastStatus, listResendEventBlastSegmentContacts, removeResendEventBlastSegmentContact, retrieveResendReceivedEmail, sendResendBroadcast, sendResendEmailBatch, ResendBatchError, ResendBroadcastError, ResendReceivingEmailError } from '@/lib/email/resend';
import { EVENT_BLAST_PREPARATION_BATCH_SIZE, type EventBlastPreparationMessage } from '@/lib/event-blast-preparation';
import { claimEventBlastSegmentSlot, findOwnedEventBlastSegmentSlot, listEventBlastSegmentSlots, markEventBlastSegmentTerminal, recordEventBlastSegmentSlotError, releaseEventBlastSegmentSlot, setEventBlastSegmentSlotProviderId } from '@/lib/event-blast-segment-pool';
import { getEmailDeliveryHealth, getEmailOutboxSummary, getRecentEmailDeliveries, recordResendEmailHealth } from '@/lib/email/delivery-health';
import { assessBlastCapacity, blastTransactionalReserve } from '@/lib/email/blast-capacity';
import { boundedSlackExcerpt, htmlToPlainText, parseEventSubmissionReplyRecipient, verifyResendWebhookSignature } from '@/lib/email/event-submission-replies';
import { getSlackMessagePermalink, sendEditableEventAddedToSlack, sendEventAddedToSlack, sendEventPageMonitoringAlertToSlack, sendEventSubmissionAmendmentToSlack, sendEventSubmissionReceivedToSlack, sendEventSubmissionReplyToSlack, SlackWebhookError, updateEditableEventAddedToSlack } from '@/lib/email/slack';
import { EMAIL_SENDERS, emailSubjects } from '@/lib/email/scenarios';
import { emailPreviewCatalog } from '@/lib/email/previews';
import {
  eventRegistrationCalendarFile,
  eventDateRange,
  googleCalendarUrl,
  eventRegistrationConfirmationEmail,
} from '@/lib/email/templates/event-registration-confirmation';
import { communityEventSubmissionEmail } from '@/lib/email/templates/community-event-submission';
import { monthlyArchiveRequestEmail, selectedSpeakerConfirmationEmail } from '@/lib/email/templates/monthly-archive-request';
import { speakerProposalRejectionEmail } from '@/lib/email/templates/speaker-proposal-rejection';
import { registrationAvailability, summarizeEventRegistrations } from '@/lib/event-registration';
import {
  attendanceImportFromRegistrationSource,
  eventHasFinalNativeAttendance,
  eventUsesNativeAttendance,
} from '@/lib/native-attendance';
import {
  cancelRegistration,
  checkInRegistration,
  createRegistrationCampaign,
  deleteRegistration,
  getEventRegistrations,
  getPendingRegistrationEmails,
  getRegistrationAttendanceSources,
  getRegistrationCampaign,
  getRegistrationCampaigns,
  registerForEvent,
  undoCheckInRegistration,
  updateRegistrationCampaign,
  updateRegistrationEmailDelivery,
} from '@/lib/event-registration-store';
import { createEventBlast, getEventBlasts, getRecentEventBlasts, updateEventBlast } from '@/lib/event-blast-store';
import { EventBlastStorageError } from '@/lib/supabase/event-blasts';
import {
  ANNUAL_CONFERENCE_TASK_PRIORITIES,
  ANNUAL_CONFERENCE_TASK_STATUSES,
  ANNUAL_CONFERENCE_WORKSTREAMS,
} from '@/lib/annual-conference-work-plan';
import {
  ANNUAL_CONFERENCE_FINANCE_CATEGORIES,
  ANNUAL_CONFERENCE_FINANCE_ENTRY_KINDS,
  ANNUAL_CONFERENCE_FINANCE_EXPENSE_STATUSES,
  ANNUAL_CONFERENCE_FINANCE_INCOME_STATUSES,
  type AnnualConferenceFinanceEntryInput,
} from '@/lib/annual-conference-finance';
import {
  ANNUAL_CONFERENCE_CAPABILITIES,
} from '@/lib/annual-conference-capabilities';
import { createEventFormSchema, toCreateEventApiPayload } from '@/src/lib/event-form';
import { allowedCfpKinds, cfpKindsSchema } from '@/lib/cfp-kinds';
import { safeGoogleMapsUrl } from '@/lib/location-links';
import {
  publicEventSubmissionsEnabled,
  publicEventSubmissionsPublicDiscoveryEnabled,
} from '@/lib/public-event-submissions';
import { EVENT_FORMATS } from '@/lib/event-format';
import { markTestEventTitle } from '@/lib/event-test-mode';
import { GooglePlacesSearchError, searchGhanaVenues } from '@/lib/google-places';
import {
  canChangeChecklistItemAvailability,
  isArchiveRequestsDisabledForEvent,
} from '@/lib/event-checklist-policy';
import { isEventSeriesType, resolveEventSeriesType } from '@/lib/event-series';
import {
  CFP_SUBMISSION_TURNSTILE_ACTION,
  EVENT_FEEDBACK_TURNSTILE_ACTION,
  EVENT_REGISTRATION_TURNSTILE_ACTION,
  EVENT_SUBMISSION_TURNSTILE_ACTION,
  ROUTE_FEEDBACK_TURNSTILE_ACTION,
  VOLUNTEER_INTAKE_TURNSTILE_ACTION,
  validateTurnstileToken,
} from '@/lib/turnstile';
import { attendanceMonthForEvent, buildAttendanceInsights, buildAttendanceLedger, buildAttendanceSummary, getAttendanceImports, getLatestAttendanceImport, removeAttendanceImport, replaceAttendanceImportFromCsv } from '@/lib/mock-db/attendance';
import { getEventChecklist, setEventChecklistItemDisabled, updateEventChecklistItem } from '@/lib/mock-db/event-checklists';
import { createEvent as createMockEvent, deleteEvent as deleteMockEvent, getAllEvents as getAllMockEvents, getEventById as getMockEventById, updateEvent as updateMockEvent } from '@/lib/mock-db/events';
import { createDefaultFeedbackCampaign, createEventFeedbackSubmission, deleteFeedbackCampaignByEvent, getAllFeedbackCampaigns, getAllFeedbackSubmissions, getFeedbackCampaignByEvent, getFeedbackSubmissionByResponseToken, getFeedbackSubmissionsByEvent, getOrCreateFeedbackCampaign, updateFeedbackCampaign } from '@/lib/mock-db/feedback';
import { createQuestion, deleteQuestion, getQuestionById, getQuestionsBySession, reorderQuestions, updateQuestion } from '@/lib/mock-db/questions';
import { createQuizParticipant, getQuizParticipantById, getQuizParticipantBySessionAndUser, getQuizParticipantsBySession, QuizParticipantNicknameTakenError, renameQuizParticipant, updateQuizParticipant } from '@/lib/mock-db/quiz-participants';
import { createQuizSession, deleteQuizSession, getAllQuizSessions, getQuizSessionByCode, getQuizSessionById, getQuizSessionsByEvent, updateQuizSession } from '@/lib/mock-db/quiz-sessions';
import { createResponse, getResponseByQuestionAndUser, getResponsesByQuestion, QuizAnswerConflictError, submitQuizAnswerAtomically } from '@/lib/mock-db/responses';
import { nextUnreleasedLearningQuestion, prepareSystemDesignPresentationRun, presentNextSystemDesignQuestion, rebuildSystemDesignScores, reopenSystemDesignQuestion, revealSystemDesignQuestion, skipSystemDesignQuestion, SYSTEM_DESIGN_ANSWER_START_DELAY_SECONDS } from '@/lib/mock-db/system-design-learning-room';
import { claimSpeakerIntakeLink, consumeSpeakerIntakeLink, createSpeakerIntakeLink, deleteActiveSpeakerIntakeLinksBySubmission, deleteSpeakerIntakeLink, getSpeakerIntakeLinkByCapability, getSpeakerIntakeLinkById, getSpeakerIntakeLinkByToken, getSpeakerIntakeLinksByEvent, releaseSpeakerIntakeLinkClaim, speakerIntakeLinkExpired, updateSpeakerIntakeLinkEmailDeliveries } from '@/lib/mock-db/speaker-intake-links';
import { createSpeakerSubmission, decideSpeakerSubmission as decideSpeakerSubmissionRecord, getPendingSpeakerRejectionEmails, getSpeakerSubmissionById, getSpeakerSubmissionsByEvent, SpeakerSubmissionDecisionFinalError, updateSpeakerDecisionEmailDelivery, updateSpeakerSubmission } from '@/lib/mock-db/speaker-submissions';
import { createVolunteerApplication, getVolunteerApplicationByEmail, getVolunteerApplications } from '@/lib/mock-db/volunteer-applications';
import {
  enrollVolunteerFollowUpApplicant,
  getVolunteerFollowUpCampaign,
} from '@/lib/supabase/volunteer-follow-up';
import {
  normalizedVolunteerEmailKey,
  VOLUNTEER_EMAIL_RETRY_LIMIT,
} from '@/lib/volunteer-rate-limit';
import { addSpeaker, getSpeakerByEmail, getSpeakersByEvent, removeSpeaker } from '@/lib/mock-db/speakers';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled, isSupabaseServerConfigured } from '@/lib/supabase/server';
import { ensureActiveShortLink, listShortLinks, regenerateActiveShortLink, resolveShortLink, revokeShortLink, ShortLinkStorageError } from '@/lib/supabase/short-links';
import {
  clearAnnualConferenceAccessGrantsForMembership,
  listAnnualConferenceAccessMembers,
  listRestrictedConferenceAccess,
  listAnnualConferenceVolunteerTeam,
  setAnnualConferenceAccessGrant,
} from '@/lib/supabase/annual-conference-access-grants';
import { assertAdminOrigin, completeSupabaseAdminToken, configuredFrontendOrigins, defaultAdminRedirectPath, expireObservedAdminSession, getAdminSession, isSupabaseAdminAuthConfigured, recordAdminAudit, requireAdmin, revokeAdminSession, revokeAdminSessionsForMembership } from '@/lib/supabase/admin-auth';
import { getAccessRequestSession } from '@/lib/supabase/admin-access-requests';
import {
  archiveSupabaseCommunityEvent,
  createSupabaseCommunityEvent,
  deleteSupabaseCommunityEvent,
  getSupabaseArchivedCommunityEvents,
  getSupabaseCommunityEventById,
  getSupabaseCommunityEventBySlug,
  getSupabaseCommunityEvents,
  getSupabasePublicEventPreviewMeetups,
  getSupabasePublicEvents,
  getSupabasePublicMeetups,
  restoreSupabaseArchivedCommunityEvent,
  updateSupabaseCommunityEvent,
  type ArchivedCommunityEvent,
} from '@/lib/supabase/community-events';
import {
  claimEventSlackAnnouncement,
  completeEventSlackAnnouncement,
  completeEventSlackAnnouncementUpdate,
  getEventSlackAnnouncement,
  type EventSlackAnnouncement,
} from '@/lib/supabase/event-slack-announcements';
import {
  ensureEventPageMonitor,
  listDueEventPageMonitors,
  rebaselineEventPageMonitor,
  saveEventPageMonitor,
  type EventPageMonitor,
} from '@/lib/supabase/event-page-monitors';
import {
  compareEventPageSnapshots,
  EVENT_PAGE_MONITOR_MANUAL_COOLDOWN_MS,
  inspectEventPage,
  monitorDifferenceFingerprint,
  nextEventPageCheckAt,
} from '@/lib/event-page-monitor';
import {
  EventSubmissionStorageError,
  getApprovedEventIdForSubmission,
  getEventSubmissionOrganizerContact,
  getEventSubmissionReply,
  getPendingEventSubmissionEmails,
  insertEventSubmissionReply,
  type EventSubmissionManagement,
  updateEventSubmissionReplySlackStatus,
  updateEventSubmissionEmailDelivery,
} from '@/lib/supabase/event-submissions';
import { FeedbackQuestionsLockedError, createSupabaseEventFeedbackSubmission, createSupabaseFeedbackCampaign, deleteSupabaseFeedbackCampaignByEvent, getSupabaseFeedbackCampaignByEvent, getSupabaseFeedbackCampaignsByEventIds, getSupabaseFeedbackHubData, getSupabaseFeedbackSubmissionsByEvent, updateSupabaseFeedbackCampaign } from '@/lib/supabase/feedback-campaigns';
import {
  removeMeetupMedia,
  uploadEventSubmissionCover,
  uploadMeetupMedia,
  validateMeetupMediaContent,
  validateMeetupMediaFile,
} from '@/lib/supabase/media';
import { createTalk, deleteTalk, getAllTalks, getTalkById, getTalksByEvent, updateTalk } from '@/lib/mock-db/talks';
import { createUser, getUserByDeviceId, getUserById, updateUser } from '@/lib/mock-db/users';
import { calculatePoints, calculateStreakBonus } from '@/lib/scoring';
import { consumePublicRateLimit } from '@/lib/public-rate-limit';
import {
  PUBLIC_API_CACHE_CONTROL,
  PUBLIC_ARCHIVE_ITEM_COLLECTION_LIMIT,
  PUBLIC_EVENT_ARCHIVE_ITEM_LIMIT,
  PUBLIC_EVENT_COLLECTION_LIMIT,
} from '@/lib/public-api-policy';
import {
  archiveRequestProgramItems,
  sameArchiveProgramItemIdentity,
} from '@/lib/speaker-archive-email';
import {
  SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS,
  SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS,
} from '@/lib/speaker-intake-limits';
import { canonicalizeSystemDesignSchedule, findSystemDesignSource, isSystemDesignSessionItem, systemDesignDisplayTitle } from '@/lib/system-design';
import {
  generateParticipantAlias,
  validateParticipantDisplayName,
} from '@/lib/system-design-participant-identity';
import { safeHttpUrl, safePublicResourceUrl, safeWebsiteUrl } from '@/lib/safe-url';
import { EVENT_ANNOUNCEMENT_FALLBACK_COVER, extractSupabaseMeetupMediaPath, publicEventCoverUrl, publicMeetupMediaUrl } from '@/lib/event-cover';
import { checkPublicEventAvailability } from '@/lib/public-event-availability';
import { resolveEventStatus, withResolvedEventStatus } from '@/lib/event-status';
import { adminRolesForApiRequest } from '@/server/admin-api-access';
import { createAnnualConferenceRepository } from '@/server/annual-conference-repository';
import { createEventSubmissionRequestAdapter } from '@/server/event-submissions/request-adapter';
import { createOperationsReadModel, OperationsReadModelError } from '@/server/operations-read-model';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';
import {
  AnnualConferenceFinanceServiceError,
  annualConferenceFinanceErrorStatus,
} from '@/server/annual-conference-finance-service';
import { generateId, now } from '@/lib/utils';
import { isEventCheckInDay, CHECK_IN_DAY_MESSAGE } from '@/lib/event-check-in';
import { envValue } from '@/server/env';
import { withRequestEnv } from '@/server/request-env';
import { safeErrorName, securitySafeRequestPath } from '@/server/security-log';
import { advanceQuizSessionState, buildQuizStateResponse } from '@/server/quiz-state';
import type { Context } from 'hono';
import crypto from 'crypto';
import type { ArchiveItemKind, ArchiveMaterialField, Event, EventChecklistItem, EventFeedbackSubmission, EventSeriesType, EventSubmission, EventSubmissionAmendment, EventSubmissionEmailKind, EventSubmissionQueueFilter, FeedbackAnswer, FeedbackCampaign, FeedbackCampaignStatus, FeedbackQuestion, FeedbackQuestionType, PublicArchiveEvent, PublicArchiveEventResponse, PublicArchiveTalk, PublicEvent, PublicHomeResponse, PublicMeetup, PublicMeetupScheduleItem, PublicMeetupSpeaker, Question, QuizParticipant, QuizSession, SpeakerIntakeLink, SpeakerSubmission, SpeakerSubmissionStatus, Talk, TalkStatus } from '@/types';
import { projectNightPrimaryAction } from '@/lib/project-night-contact';
import { isProjectNightEvent } from '@/lib/project-night-contact';
import { advanceProjectNight, configureProjectNight, getProjectNightRecurrence } from '@/lib/supabase/project-night-recurrence';
import type { FeedbackKind, FeedbackStatus, ShortLinkDestination } from '@/types/supabase';
import { VOLUNTEER_PUBLIC_PATH } from '@/lib/volunteer-intake-routes';
import { staticShortLinkDestinationPath } from '@/lib/short-link-destinations';
import { isSupportedShortLinkCode, LEGACY_SPEAKER_INTAKE_SHORT_LINK_CODE_PATTERN, MARKETING_SHORT_LINK_CODE_PATTERN, SPEAKER_INTAKE_SHORT_LINK_CODE_PATTERN } from '@/short-links/code-patterns';
import { legacySelectedSpeakerShortCode, selectedSpeakerLinkIdFromShortCode, selectedSpeakerShortCode, speakerIntakeTokenHash, verifyLegacySelectedSpeakerShortCode, verifySelectedSpeakerShortCode } from '@/lib/speaker-intake-short-links';
import { publicRegistrationOrigin } from './public-registration-origin';
import { secureSharedSecret, sharedSecretStatus } from '@/lib/security/shared-secret';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { publicAppOrigin } from '@/server/http/public-app-origin';
import {
  assessPublicSubmissionEmail,
  enforcePublicRateLimit,
  publicClientIp,
  publicClientKey,
  publicEmailErrorPayload,
  requirePublicTurnstile,
} from '@/server/http/public-intake-protection';
import { acquireSpeakerIntakeSubmissionLock } from '@/server/http/speaker-intake-lock';
import {
  annualConferenceFinanceServiceForRequest,
  annualConferenceSchedulerServiceForRequest,
  annualConferenceServiceErrorResponse,
  annualConferenceServiceForRequest,
  getAnnualConferenceEditionByYear,
  requireAnnualConferenceCapability,
} from '@/server/annual-conference-request';
import { registerAnnualConferenceSpeakerRoutes } from '@/server/routes/annual-conference-speakers';
import { registerAnnualConferenceWebsiteSpeakerRoutes } from '@/server/routes/annual-conference-website-speakers';
import { registerAnnualConferenceWebsiteSponsorRoutes } from '@/server/routes/annual-conference-website-sponsors';
import { registerPublicMeetupMediaRoutes } from '@/server/routes/public-meetup-media';
import { registerAnnualConferenceSpeakerMaterialRoutes } from '@/server/routes/annual-conference-speaker-materials';
import { registerAnnualConferenceTaskResourceRoutes } from '@/server/routes/annual-conference-task-resources';
import { registerManagedConferenceCheckout } from '@/server/routes/managed-conference-checkout';
import { registerManagedConferencePaymentSettings } from '@/server/routes/managed-conference-payment-settings';
import { registerAnnualConferenceAttendanceCounter } from '@/server/routes/annual-conference-attendance-counter';
import { managedPaymentEnvironment } from '@/server/managed-conference-checkout';
import { isManagedCheckoutRequest, MANAGED_CHECKOUT_PATH, MANAGED_PAYMENT_WEBHOOK_PATH, managedCheckoutOrigin } from '@/lib/managed-conference-checkout';
import { registerDevcon26CompleteTestCheckout } from '@/server/routes/devcon26-complete-test-checkout';
import { COMPLETE_TEST_CHECKOUT_PATH, completeTestConfiguration } from '@/lib/devcon26-complete-test-checkout';
import { registerAnnualConferenceTicketingRoutes } from '@/server/routes/annual-conference-ticketing';
import { registerAnnualConferenceFlexibleOperationsRoutes } from '@/server/routes/annual-conference-flexible-operations';
import { registerAnnualConferenceComplimentaryRoutes } from '@/server/routes/annual-conference-complimentary';
import { registerAnnualConferenceFlexibleRefundRoutes } from '@/server/routes/annual-conference-flexible-refunds';
import { registerAnnualConferenceRegistrationRoutes } from '@/server/routes/annual-conference-registration';
import { registerAnnualConferenceCheckInRoutes } from '@/server/routes/annual-conference-check-in';
import { registerAnnualConferenceSocialCardRoutes } from '@/server/routes/annual-conference-social-cards';
import {
  isDevcon26FlexibleTicketAccessRequest,
  registerDevcon26FlexibleTicketAccessRoutes,
} from '@/server/routes/devcon26-flexible-ticket-access';
import { devcon26TestConfigurationForRequest, registerDevcon26TestCheckoutRoutes } from '@/server/routes/devcon26-test-checkout';
import {
  DEVCON26_TEST_CHECKOUT_PATH, DEVCON26_TEST_WEBHOOK_PATH,
  devcon26TestCheckoutOriginConfiguration, isDevcon26TestCheckoutRequest,
} from '@/lib/devcon26-test-checkout';
import { DEVCON26_PUBLIC_CHECKOUT_PATH, devcon26PublicCheckoutConfiguration, devcon26PublicCheckoutOriginConfiguration, isDevcon26PublicCheckoutRequest } from '@/lib/devcon26-public-checkout';
import {
  DEVCON26_ANNUAL_CFP_PATH,
  DEVCON26_ANNUAL_CFP_REDIRECT_ENABLED_ENV,
  devCon26AnnualCfpRedirectEnabled,
  devCon26AnnualCfpRedirectMetaTag,
  devCon26AnnualCfpRedirectResponse,
} from '@/lib/devcon26-annual-cfp-redirect';
import { registerVolunteerFollowUpRoutes } from '@/server/routes/volunteer-follow-up';
import { reconcileVolunteerBroadcasts, registerVolunteerBroadcastRoutes } from '@/server/routes/volunteer-broadcasts';

const app = new Hono<AppBindings>();

app.use('*', async (c, next) => {
  return withRequestEnv(c.env as Record<string, unknown> | undefined, next);
});

app.onError((error, c) => {
  if (error instanceof FeedbackQuestionsLockedError) {
    return c.json({ error: error.message, code: 'feedback_questions_locked' }, 409);
  }

  if (error instanceof HTTPException) {
    return error.getResponse();
  }

  const requestId = c.get('requestId') as string | undefined;

  console.error(JSON.stringify({
    event: 'unhandled_request_error',
    request_id: requestId ?? null,
    method: c.req.method,
    path: securitySafeRequestPath(c.req.path),
    error_name: safeErrorName(error),
  }));

  return c.json({ error: 'An unexpected error occurred. Please try again.' }, 500);
});

app.use('*', async (c, next) => {
  const requestId = c.req.header('cf-ray') ?? crypto.randomUUID();

  c.set('requestId', requestId);
  if (c.req.path.startsWith('/api/')) {
    // API responses are private by default. Purpose-built public read routes
    // may replace this with an explicit cache policy in their own handlers.
    c.header('Cache-Control', 'no-store');
  }
  await next();

  const isEmailPreviewDocument = (
    c.req.method === 'GET'
    && (/^\/api\/admin\/email-previews\/[^/]+\/html$/.test(c.req.path)
      || /^\/api\/annual-conference\/\d{4}\/speaker-updates\/[0-9a-f-]{36}\/previews\/[0-9a-f-]{36}\/recipients\/[0-9a-f-]{36}\/html$/i.test(c.req.path))
    && c.res.status === 200
    && c.res.headers.get('content-type')?.startsWith('text/html')
  );
  const isDevelopment = envValue('NODE_ENV', c) === 'development';

  c.header('X-Request-ID', requestId);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', isEmailPreviewDocument ? 'SAMEORIGIN' : 'DENY');
  c.header('X-Permitted-Cross-Domain-Policies', 'none');
  c.header('Referrer-Policy', isEmailPreviewDocument ? 'no-referrer' : 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  c.header('Cross-Origin-Opener-Policy', 'same-origin');
  c.header('Content-Security-Policy', isEmailPreviewDocument
    ? [
      "default-src 'none'",
      "base-uri 'none'",
      "object-src 'none'",
      "frame-ancestors 'self'",
      "form-action 'none'",
      "script-src 'none'",
      "style-src 'unsafe-inline'",
      "style-src-attr 'unsafe-inline'",
      "font-src 'self' data:",
      "img-src 'self' data: https://devcongress.org https://em.devcongress.org",
    ].join('; ')
    : [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      `script-src 'self'${isDevelopment ? " 'unsafe-inline'" : ''} https://challenges.cloudflare.com`,
      `style-src 'self'${isDevelopment ? " 'unsafe-inline'" : ''} https://api.fontshare.com https://fonts.googleapis.com`,
      "style-src-attr 'none'",
      "font-src 'self' data: https://cdn.fontshare.com https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "media-src 'self' https:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com",
      "frame-src 'self' https://challenges.cloudflare.com https://youtube.com https://www.youtube.com https://youtube-nocookie.com https://www.youtube-nocookie.com https://player.vimeo.com",
      "worker-src 'self' blob:",
    ].join('; '));

  if (envValue('NODE_ENV', c) === 'production') {
    c.header('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
});

const API_BODY_MAX_BYTES = 7 * 1024 * 1024;
const PUBLIC_JSON_BODY_MAX_BYTES = 64 * 1024;
const FLEXIBLE_CHECKOUT_BODY_MAX_BYTES = 512 * 1024;
const PUBLIC_EVENT_SUBMISSION_COVER_MAX_BYTES = 5 * 1024 * 1024 + 64 * 1024;
const bodyTooLarge = (c: Context) => c.json({ error: 'Request body is too large.' }, 413);
const PAYLOAD_REQUEST_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function bodyLimitForPayloadMethods(maxSize: number) {
  const limit = bodyLimit({ maxSize, onError: bodyTooLarge });

  return (c: Context, next: () => Promise<void>) => {
    // Every DELETE handler is bodyless. Skipping the limiter for bodyless
    // methods avoids reconstructing an empty adapter stream in local Hono.
    if (!PAYLOAD_REQUEST_METHODS.has(c.req.method)) return next();

    return limit(c, next);
  };
}

const apiBodyLimit = bodyLimitForPayloadMethods(API_BODY_MAX_BYTES);

app.use('/api/*', (c, next) => {
  // The Telegram route authenticates before reading and applies its own smaller limit.
  if (c.req.method === 'POST' && c.req.path === '/api/webhooks/telegram/devcon26-tickets') return next();

  return apiBodyLimit(c, next);
});

for (const publicWritePath of [
  '/api/public/annual-conference/2026/registration',
  `${DEVCON26_TEST_CHECKOUT_PATH}/*`,
  DEVCON26_TEST_WEBHOOK_PATH,
  '/api/feedback',
  '/api/feedback/events/*',
  '/api/volunteer-applications',
  '/api/cfp',
  '/api/cfp/conferences/*',
  '/api/registration/events/*',
  '/api/public/email-preflight',
  '/api/public/event-submissions',
  '/api/auth/admin/exchange',
  '/api/auth/admin/access-request',
  '/api/events/*/speaker-intake/*',
  '/api/public/event-submissions/manage/:capability',
  '/api/public/event-submissions/manage/:capability/submit',
  '/api/public/event-submissions/management',
  '/api/public/event-submissions/management/submit',
  '/api/quiz/join',
  '/api/quiz/answer',
  '/api/quiz/participants/*',
  // Verify the webhook signature only after buffering the raw body; keep this
  // unauthenticated path on the same narrow ceiling as public form posts.
  '/api/webhooks/paystack',
  MANAGED_PAYMENT_WEBHOOK_PATH,
  '/api/webhooks/resend/inbound',
  '/api/webhooks/resend',
  '/api/webhooks/slack/event-submissions',
  '/api/slack/event-submissions/allow-me',
  '/api/slack/event-submissions/link/confirm',
]) {
  app.use(publicWritePath, bodyLimitForPayloadMethods(PUBLIC_JSON_BODY_MAX_BYTES));
}

app.use('/api/conferences/*/speaker-intake/*', (c, next) => {
  const limit = /\/(?:badge|headshot)\/photo$/.test(c.req.path)
    ? PUBLIC_EVENT_SUBMISSION_COVER_MAX_BYTES
    : PUBLIC_JSON_BODY_MAX_BYTES;

  return bodyLimitForPayloadMethods(limit)(c, next);
});

const standardCheckoutBodyLimit = bodyLimitForPayloadMethods(PUBLIC_JSON_BODY_MAX_BYTES);
const flexibleCheckoutBodyLimit = bodyLimitForPayloadMethods(FLEXIBLE_CHECKOUT_BODY_MAX_BYTES);

app.use(`${DEVCON26_PUBLIC_CHECKOUT_PATH}/*`, (c, next) => {
  const limit = [
    `${DEVCON26_PUBLIC_CHECKOUT_PATH}/flexible/initialize`,
    `${MANAGED_CHECKOUT_PATH}/initialize`,
  ].includes(c.req.path)
    ? flexibleCheckoutBodyLimit
    : standardCheckoutBodyLimit;

  return limit(c, next);
});

// Covers are optional and use a dedicated endpoint so the normal public
// submission route keeps its small JSON body ceiling.
app.use('/api/conference-speaker-materials/:year/:token', bodyLimitForPayloadMethods(PUBLIC_EVENT_SUBMISSION_COVER_MAX_BYTES));
app.use('/api/public/event-submissions/with-cover', bodyLimitForPayloadMethods(PUBLIC_EVENT_SUBMISSION_COVER_MAX_BYTES));
app.use('/api/public/event-submissions/manage/:capability/with-cover', bodyLimitForPayloadMethods(PUBLIC_EVENT_SUBMISSION_COVER_MAX_BYTES));
app.use('/api/public/event-submissions/management/with-cover', bodyLimitForPayloadMethods(PUBLIC_EVENT_SUBMISSION_COVER_MAX_BYTES));

// A neutral brand asset for events that do not supply their own cover. Do not
// rotate archival meetup photos here: an unrelated photo can imply a false
// affiliation or format for a community event.
const EVENT_FALLBACK_COVER = EVENT_ANNOUNCEMENT_FALLBACK_COVER;
const DEFAULT_MEETUP_LOCATION = {
  label: 'Accra, Ghana',
  name: 'Accra, Ghana',
  url: null,
};
const ATTENDANCE_CSV_MAX_BYTES = 2 * 1024 * 1024;
const EVENT_FEEDBACK_TOKEN_MIN_CHARS = 20;
const EVENT_FEEDBACK_TOKEN_MAX_CHARS = 160;
const EVENT_FEEDBACK_COMMENT_MAX_CHARS = 1500;
const FEEDBACK_SUBMISSION_MESSAGE_MAX_CHARS = 4000;
const GOOGLE_SLIDES_MAX_TEXT_CHARS = 500_000;
const GOOGLE_SLIDES_MAX_BYTES = 1_000_000;
const GOOGLE_SLIDES_FETCH_TIMEOUT_MS = 8_000;
const FEEDBACK_CAMPAIGN_STATUSES = new Set<FeedbackCampaignStatus>(['draft', 'active', 'closed']);
const FEEDBACK_QUESTION_TYPES = new Set<FeedbackQuestionType>(['rating', 'text', 'choice', 'talk_select', 'yes_no']);
const ROUTE_FEEDBACK_STATUSES = new Set<FeedbackStatus>(['new', 'reviewing', 'done', 'wont_fix']);
const eventRegistrationSubmissionSchema = z.object({
  name: z.string().trim().min(1, 'Please enter your name.').max(120),
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254),
  turnstile_action: z.string().trim().max(80).optional(),
  turnstile_token: z.string().trim().max(4096).optional(),
}).strict();
const publicEmailPreflightSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
}).strict();
const eventRegistrationCampaignUpdateSchema = z.object({
  status: z.enum(['draft', 'open', 'closed']).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  capacity: z.coerce.number().int().min(1).max(5000).optional(),
  blast_transactional_reserve: z.coerce.number().int().min(0).max(10_000).nullable().optional(),
  opens_at: z.string().datetime().nullable().optional(),
  closes_at: z.string().datetime().nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (
    value.opens_at
    && value.closes_at
    && new Date(value.closes_at).getTime() < new Date(value.opens_at).getTime()
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['closes_at'],
      message: 'Registration cannot close before it opens.',
    });
  }
});
const eventBlastRequestSchema = z.object({
  outline: eventBlastOutlineSchema.optional(),
  subject: z.string().trim().min(1, 'Add an email subject.').max(160),
  body: z.string().trim().min(1, 'Add a message.').max(5000),
  scheduled_for: z.string().datetime().nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.scheduled_for && new Date(value.scheduled_for).getTime() < Date.now() + 60_000) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['scheduled_for'],
      message: 'Choose a send time at least one minute from now.',
    });
  }
});
const eventDateSchema = z.string().trim().max(40).refine(
  (value) => !Number.isNaN(new Date(value).getTime()),
  'Use a valid event date.',
);
const httpUrlSchema = z.string().trim().max(2048).refine(
  (value) => Boolean(safeHttpUrl(value)),
  'Use a valid http(s) URL.',
);
const publicResourceUrlSchema = z.string().trim().max(2048).refine(
  (value) => Boolean(safePublicResourceUrl(value)),
  'Use a valid public HTTPS URL.',
);
const websiteUrlSchema = z.string().trim().max(2048).refine(
  (value) => Boolean(safeWebsiteUrl(value)),
  'Use a valid site path or http(s) URL.',
);
const eventSubmissionUrlSchema = z.string().trim().max(2048).refine(
  (value) => Boolean(safeHttpUrl(value)),
  'Use a valid http(s) URL.',
);
const eventSubmissionOptionalUrlSchema = z.union([eventSubmissionUrlSchema, z.literal('')])
  .optional()
  .transform((value) => value || undefined);
const eventSubmissionDateSchema = z.string().datetime({ offset: true });
const eventSubmissionTimezoneSchema = z.string().trim().min(1).max(80).refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format();

    return true;
  } catch {
    return false;
  }
}, 'Choose a valid time zone.');
const eventSubmissionSchema = z.object({
  title: z.string().trim().min(3, 'Enter an event title.').max(160),
  summary: z.string().trim().min(20, 'Add a short event summary.').max(2000),
  format: z.enum(['meetup', 'conference', 'workshop', 'hackathon', 'webinar', 'other']),
  starts_at: eventSubmissionDateSchema,
  ends_at: eventSubmissionDateSchema,
  timezone: eventSubmissionTimezoneSchema,
  location_type: z.enum(['in_person', 'online', 'hybrid']),
  venue_name: z.string().trim().max(200).optional(),
  venue_address: z.string().trim().max(300).optional(),
  online_url: eventSubmissionOptionalUrlSchema,
  registration_url: eventSubmissionOptionalUrlSchema,
  organizer_name: z.string().trim().min(2, 'Enter the organizer name.').max(160),
  organizer_email: z.string().trim().toLowerCase().email('Enter a valid organizer email.').max(254),
  organizer_website: eventSubmissionOptionalUrlSchema,
  notes: z.string().trim().max(1500).optional(),
  turnstile_action: z.string().trim().max(80),
  turnstile_token: z.string().trim().max(4096),
}).strict().superRefine((value, ctx) => {
  const startsAt = new Date(value.starts_at).getTime();
  const endsAt = new Date(value.ends_at).getTime();

  if (startsAt <= Date.now()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['starts_at'], message: 'Choose a future start time.' });
  }
  if (endsAt <= startsAt) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ends_at'], message: 'End time must be after the start time.' });
  }
  if (endsAt - startsAt > 31 * 24 * 60 * 60 * 1000) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ends_at'], message: 'An event cannot span more than 31 days.' });
  }
  if ((value.location_type === 'in_person' || value.location_type === 'hybrid') && !value.venue_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['venue_name'], message: 'Enter the venue name.' });
  }
  if ((value.location_type === 'online' || value.location_type === 'hybrid') && !value.online_url) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['online_url'], message: 'Enter the online event link.' });
  }
  if (!value.registration_url && !value.online_url) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['registration_url'], message: 'Add a registration or online event link.' });
  }
});
const eventSubmissionListQuerySchema = z.object({
  status: z.enum(['pending', 'updates', 'approved', 'rejected']).optional(),
}).strict();
const eventSubmissionApproveSchema = z.object({ publish: z.boolean() }).strict();
const eventSubmissionRejectionCategorySchema = z.enum([
  'calendar_fit',
  'insufficient_information',
  'duplicate',
  'event_passed',
  'other',
]);
const eventSubmissionRejectSchema = z.object({
  category: eventSubmissionRejectionCategorySchema,
  organizer_message: z.string().trim().max(1200).optional().default(''),
  internal_note: z.string().trim().max(1000).optional().default(''),
}).strict();
const eventSubmissionAmendmentSchema = z.object({
  starts_at: eventSubmissionDateSchema,
  ends_at: eventSubmissionDateSchema,
  timezone: eventSubmissionTimezoneSchema.optional(),
  location_type: z.enum(['in_person', 'online', 'hybrid']),
  venue_name: z.string().trim().max(200).optional(),
  venue_address: z.string().trim().max(300).optional(),
  online_url: eventSubmissionOptionalUrlSchema,
  registration_url: eventSubmissionOptionalUrlSchema,
  organizer_note: z.string().trim().max(1200).optional(),
}).strict().superRefine((value, ctx) => {
  if (new Date(value.ends_at).getTime() <= new Date(value.starts_at).getTime()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ends_at'], message: 'End time must be after the start time.' });
  if ((value.location_type === 'in_person' || value.location_type === 'hybrid') && !value.venue_name) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['venue_name'], message: 'Enter the venue name.' });
  if ((value.location_type === 'online' || value.location_type === 'hybrid') && !value.online_url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['online_url'], message: 'Enter the online event link.' });
  if (!value.registration_url && !value.online_url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['registration_url'], message: 'Add a registration or online event link.' });
});
const eventSubmissionAmendmentDecisionSchema = z.object({ approve: z.boolean(), organizer_message: z.string().trim().max(1200).optional().default('') }).strict();
const eventSubmissionEmailKindSchema = z.enum(['approved', 'rejected', 'amendment_approved', 'amendment_rejected', 'withdrawn']);
const eventSubmissionIdSchema = z.string().uuid();
const resendInboundWebhookSchema = z.object({
  type: z.string().trim().min(1),
  created_at: z.string().trim().min(1).optional(),
  data: z.object({
    email_id: z.string().trim().min(1),
    to: z.array(z.string().trim().min(1)).default([]),
  }).passthrough(),
}).passthrough();
const eventScheduleItemSchema = z.object({
  time: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(200),
  type: z.enum([
    'networking',
    'talk',
    'product_demo',
    'panel',
    'workshop',
    'system_design',
    'open_discussion',
    'break',
  ]),
  lead: z.string().trim().max(120).nullable(),
  facilitators: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  system_design_title: z.string().trim().max(200).nullable().optional(),
  resources: z.array(z.object({
    title: z.string().trim().min(1).max(120),
    url: httpUrlSchema,
  }).strict()).max(20),
  shared_links: z.array(httpUrlSchema).max(20).optional(),
}).strict();
const eventUpdateSchema = z.object({
  expected_updated_at: z.string().datetime({ offset: true }).optional(),
  cfp_allowed_kinds: cfpKindsSchema.optional(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(10_000).nullable().optional(),
  event_date: eventDateSchema.optional(),
  end_date: eventDateSchema.nullable().optional(),
  series_type: z.enum(['monthly', 'quarterly', 'special']).nullable().optional(),
  format: z.enum(EVENT_FORMATS).optional(),
  status: z.enum(['draft', 'cfp_open', 'cfp_closed', 'upcoming', 'live', 'completed']).optional(),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80).nullable().optional(),
  cover: websiteUrlSchema.nullable().optional(),
  location: z.object({
    label: z.string().trim().max(120).optional(),
    name: z.string().trim().min(1).max(200),
    url: z.string().trim().max(2048).nullable(),
  }).strict().optional(),
  stream_url: httpUrlSchema.nullable().optional(),
  embed_stream: z.boolean().optional(),
  registration_url: websiteUrlSchema.nullable().optional(),
  location_type: z.enum(['in_person', 'online', 'hybrid']).optional(),
  venue_address: z.string().trim().max(300).nullable().optional(),
  online_url: publicResourceUrlSchema.nullable().optional(),
  schedule: z.array(eventScheduleItemSchema).max(100).optional(),
  photos: z.array(z.object({
    url: websiteUrlSchema,
    type: z.enum(['image', 'folder']),
  }).strict()).max(100).optional(),
  videos: z.array(z.object({
    title: z.string().trim().min(1).max(200),
    embed_url: httpUrlSchema,
  }).strict()).max(50).optional(),
  publish_to_website: z.boolean().optional(),
  external_source: z.string().trim().max(100).nullable().optional(),
  external_id: z.string().trim().max(255).nullable().optional(),
  external_url: httpUrlSchema.nullable().optional(),
  external_synced_at: z.string().datetime().nullable().optional(),
}).strict().refine((value) => Object.keys(value).some((key) => key !== 'expected_updated_at'), 'Add at least one field to update.');
const systemDesignDraftRequestSchema = z.object({
  prompt_url: z.string().trim().url(),
  title: z.string().trim().optional(),
  lead: z.string().trim().optional(),
});
const addOrganizerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  display_name: z.string().trim().min(1).max(120),
  role: z.enum(['owner', 'organizer', 'volunteer', 'member']).default('organizer'),
});
const adminAccessRequestSchema = z.object({
  display_name: z.string().trim().min(1).max(120),
  reason: z.string().trim().max(1000).optional(),
}).strict();
const adminAccessRequestDecisionSchema = z.object({
  role: z.enum(['organizer', 'volunteer', 'member']),
}).strict();
const updateOrganizerRoleSchema = z.object({
  role: z.enum(['organizer', 'volunteer', 'member']),
}).strict();
const annualConferenceAccessGrantSchema = z.object({
  capability: z.enum(ANNUAL_CONFERENCE_CAPABILITIES),
  enabled: z.boolean(),
}).strict();
const annualConferenceAccessGrantBatchSchema = z.object({
  changes: z.array(annualConferenceAccessGrantSchema).min(1).max(ANNUAL_CONFERENCE_CAPABILITIES.length)
    .refine((changes) => new Set(changes.map((change) => change.capability)).size === changes.length),
}).strict();
const annualConferenceFinanceBudgetSchema = z.object({
  category: z.enum(ANNUAL_CONFERENCE_FINANCE_CATEGORIES),
  label: z.string().trim().min(1, 'Budget label is required.').max(160),
  amount_minor: z.number().int().min(0).max(9_000_000_000_000),
}).strict();
const annualConferenceFinanceEntrySchema = z.object({
  kind: z.enum(ANNUAL_CONFERENCE_FINANCE_ENTRY_KINDS),
  category: z.enum(ANNUAL_CONFERENCE_FINANCE_CATEGORIES),
  description: z.string().trim().min(1, 'Description is required.').max(200),
  amount_minor: z.number().int().min(1).max(9_000_000_000_000),
  status: z.enum([
    ...ANNUAL_CONFERENCE_FINANCE_EXPENSE_STATUSES,
    ...ANNUAL_CONFERENCE_FINANCE_INCOME_STATUSES,
  ] as [string, ...string[]]),
  vendor: z.string().trim().max(160).nullable().optional(),
  entry_date: z.string().date().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
}).strict().superRefine((value, context) => {
  const allowedStatuses = value.kind === 'expense'
    ? ANNUAL_CONFERENCE_FINANCE_EXPENSE_STATUSES
    : ANNUAL_CONFERENCE_FINANCE_INCOME_STATUSES;

  if (!allowedStatuses.includes(value.status as never)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['status'],
      message: value.kind === 'expense'
        ? 'Choose a valid expense status.'
        : 'Choose a valid income status.',
    });
  }
});
const annualConferenceFinanceIncomeExpectationAmendmentSchema = z.object({
  amount_minor: z.number().int().min(1).max(9_000_000_000_000),
  reason: z.string().trim().min(1, 'Explain why the expected amount changed.').max(500),
}).strict();
const annualConferenceFinanceIncomeReceiptSchema = z.object({
  amount_minor: z.number().int().min(1).max(9_000_000_000_000),
  received_date: z.string().date(),
  payment_reference: z.string().trim().max(160).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  idempotency_key: z.string().uuid(),
}).strict();
const annualConferenceFinanceIncomeCancellationSchema = z.object({
  reason: z.string().trim().min(1, 'Explain why this expectation is no longer expected.').max(500),
}).strict();
const adminTokenExchangeSchema = z.object({
  access_token: z.string().trim().min(20).max(8192),
}).strict();
const auditLogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(60),
  actor: z.string().trim().optional(),
  action: z.string().trim().optional(),
  target_type: z.string().trim().optional(),
});
const archiveItemKindSchema = z.enum(['talk', 'product_demo']);
const adminCreateTalkSchema = z.object({
  kind: archiveItemKindSchema.optional().default('talk'),
  speaker_name: z.string().trim().min(1, 'Presenter name is required').max(120),
  speaker_email: z.string().trim().toLowerCase().email('Presenter email must be valid').max(254),
  github_username: z.string().trim().max(100).optional().default(''),
  title: z.string().trim().min(1, 'Archive item title is required').max(200),
  topic: z.string().trim().max(120).optional().default('General'),
  abstract: z.string().trim().max(4000).optional().default(''),
  bio: z.string().trim().max(2000).optional().default(''),
  slides_url: z.string().trim().max(2048).optional().default(''),
  publish: z.boolean().optional().default(false),
}).strict();
const shortLinkCreateSchema = z.object({
  destination: z.enum(['monthly_cfp', 'event_registration', 'event_feedback', 'conference_cfp', 'conference_ticket_purchase', 'volunteer_intake', 'volunteer_follow_up_test']),
  event_id: z.string().uuid().optional(),
  conference_year: z.number().int().min(2020).max(3000).optional(),
}).strict();
const CFP_ABSTRACT_WORD_LIMIT = 120;
const CFP_BIO_WORD_LIMIT = 80;

function normalizeArchiveItemKind(value: unknown): ArchiveItemKind {
  return value === 'product_demo' ? 'product_demo' : 'talk';
}
function countWords(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}
function canOpenCfpForEvent(event: Pick<Event, 'name' | 'series_type' | 'event_date'>, nowMs = Date.now()): boolean {
  if (resolveEventSeriesType(event) !== 'monthly') return false;

  const eventDateMs = new Date(event.event_date).getTime();

  return Number.isFinite(eventDateMs) && eventDateMs > nowMs;
}
const speakerSubmissionCreateSchema = adminCreateTalkSchema
  .omit({ slides_url: true, publish: true })
  .extend({
    event_id: z.string().trim().min(1, 'Event is required'),
    topic: z.string().trim().max(120).optional().default('General'),
    abstract: z.string().trim().min(1, 'Presentation summary is required')
      .refine((value) => countWords(value) <= CFP_ABSTRACT_WORD_LIMIT, `Presentation summary must be ${CFP_ABSTRACT_WORD_LIMIT} words or fewer`),
    bio: z.string().trim()
      .refine((value) => countWords(value) <= CFP_BIO_WORD_LIMIT, `Presenter bio must be ${CFP_BIO_WORD_LIMIT} words or fewer`)
      .optional().default(''),
    resource_url: z.string().trim().max(2048)
      .refine((value) => !value || Boolean(safePublicResourceUrl(value)), 'Resource link must be a secure public HTTPS URL')
      .optional().default(''),
    turnstile_action: z.string().trim().max(80).optional(),
    turnstile_token: z.string().trim().max(4096).optional(),
  })
  .strict();
const speakerSubmissionDecisionSchema = z.object({
  status: z.enum(['selected', 'not_selected']),
  internal_note: z.string().trim().max(1000).optional().default(''),
  expires_in_days: z.coerce.number().int().min(1).max(31).optional().default(7),
});
const selectedSpeakerEmailSelectionSchema = z.object({
  submission_ids: z.array(z.string().trim().min(1)).min(1).max(100).optional(),
}).strict();
const selectedSpeakerEmailTestSchema = z.object({
  request_id: z.string().uuid(),
}).strict();
const ownerTestSpeakerSubmissionSchema = z.object({
  request_id: z.string().uuid(),
}).strict();
const OWNER_ONLY_TEST_SPEAKER_NOTE = 'owner-only:test-speaker';
const speakerTalkIntakeSchema = adminCreateTalkSchema.omit({ publish: true });
const selectedSpeakerDetailsSchema = z.object({
  topic: z.string().trim().max(120).optional(),
  bio: z.string().trim().max(
    SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS,
    `Presenter bio must be ${SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS} characters or fewer`,
  ).optional().default(''),
  slides_url: z.string().trim().max(2048)
    .refine((value) => !value || Boolean(safePublicResourceUrl(value)), 'Resource URL must be a secure public HTTPS URL')
    .optional().default(''),
});
const selectedSpeakerSlidesUpdateSchema = z.object({
  slides_url: z.string().trim().min(1, 'Slides URL is required').max(2048)
    .refine((value) => Boolean(safePublicResourceUrl(value)), 'Resource URL must be a secure public HTTPS URL'),
}).strict();
const archiveMaterialFieldSchema = z.enum(['abstract', 'bio', 'slides_url']);
const archiveMaterialsFollowUpRequestSchema = z.object({
  requested_fields: z.array(archiveMaterialFieldSchema).min(1, 'Choose at least one missing detail.').max(3)
    .refine((fields) => new Set(fields).size === fields.length, 'Choose each detail once.'),
  expires_in_days: z.coerce.number().int().min(1).max(31).default(7),
}).strict();
const archiveMaterialsFollowUpSubmissionSchema = z.object({
  abstract: z.string().trim().min(1, 'Abstract is required').max(
    SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS,
    `Presentation summary must be ${SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS} characters or fewer`,
  ).optional(),
  bio: z.string().trim().min(1, 'Presenter bio is required').max(
    SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS,
    `Presenter bio must be ${SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS} characters or fewer`,
  ).optional(),
  slides_url: z.string().trim().min(1, 'Resource URL is required').max(2048)
    .refine((value) => Boolean(safePublicResourceUrl(value)), 'Resource URL must be a secure public HTTPS URL')
    .optional(),
}).strict();
const speakerIntakeLinkRequestSchema = z.object({
  kind: archiveItemKindSchema.optional().default('talk'),
  speaker_name: z.string().trim().min(1, 'Presenter name is required').max(120),
  speaker_email: z.string().trim().toLowerCase().email('Presenter email must be valid'),
  title: z.string().trim().min(1, 'Archive item title is required').max(200),
  expires_in_days: z.coerce.number().int().min(1).max(31).default(7),
}).strict();
const speakerIntakeEmailRecipientSchema = z.object({
  program_item_index: z.number().int().min(0),
  speaker_email: z.string().trim().toLowerCase().email('Presenter email must be valid').max(254),
}).strict();
const speakerIntakeEmailBatchSchema = z.object({
  recipients: z.array(speakerIntakeEmailRecipientSchema).min(1).max(100)
    .refine(
      (recipients) => new Set(recipients.map(({ program_item_index }) => program_item_index)).size === recipients.length,
      'Select each program item once',
    ),
  expires_in_days: z.coerce.number().int().min(1).max(31).default(7),
}).strict();
// The invitation decides whether this is a talk or product demo and locks its
// title. The public one-time form may provide the remaining archive content.
const speakerBackfillDetailsSchema = speakerTalkIntakeSchema.omit({
  kind: true,
  speaker_name: true,
  speaker_email: true,
  title: true,
}).extend({
  // Accepted only for compatibility with previously cached forms. These
  // invitation-locked values are stripped by the transform below.
  kind: archiveItemKindSchema.optional(),
  speaker_name: z.string().trim().max(120).optional(),
  speaker_email: z.string().trim().toLowerCase().email().max(254).optional(),
  title: z.string().trim().max(200).optional(),
  abstract: z.string().trim()
    .max(
      SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS,
      `Presentation summary must be ${SPEAKER_ARCHIVE_ABSTRACT_MAX_CHARACTERS} characters or fewer`,
    )
    .optional()
    .default(''),
  bio: z.string().trim()
    .max(
      SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS,
      `Presenter bio must be ${SPEAKER_ARCHIVE_BIO_MAX_CHARACTERS} characters or fewer`,
    )
    .optional()
    .default(''),
  slides_url: z.string().trim().max(2048)
    .refine((value) => !value || Boolean(safePublicResourceUrl(value)), 'Resource URL must be a secure public HTTPS URL')
    .optional()
    .default(''),
}).transform(({ kind: _kind, speaker_name: _speakerName, speaker_email: _speakerEmail, title: _title, ...details }) => details);
const volunteerApplicationSchema = z.object({
  name: z.string().trim().min(1, 'Please enter your name.').max(120),
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254),
  x_handle: z.string().trim().max(100).optional().default(''),
  slack_name: z.string().trim().max(120).optional().default(''),
  turnstile_action: z.string().trim().max(80).optional(),
  turnstile_token: z.string().trim().max(4096).optional(),
}).strict();
const routeFeedbackSubmissionSchema = z.object({
  tester_id: z.string().uuid().nullable().optional(),
  tester_name: z.string().trim().max(120).optional().default(''),
  type: z.enum(['bug', 'confusing', 'suggestion']),
  message: z.string().trim().min(1, 'Feedback message is required').max(4000, 'Feedback message is too long'),
  page_path: z.string().trim().max(2048).nullable().optional(),
  viewport_width: z.coerce.number().int().min(1).max(20000).nullable().optional(),
  viewport_height: z.coerce.number().int().min(1).max(20000).nullable().optional(),
  turnstile_action: z.string().trim().max(80).optional(),
  turnstile_token: z.string().trim().max(4096).optional(),
}).strict();
const eventFeedbackSubmissionSchema = z.object({
  response_token: z.string().trim().min(EVENT_FEEDBACK_TOKEN_MIN_CHARS).max(EVENT_FEEDBACK_TOKEN_MAX_CHARS),
  answers: z.array(z.object({
    question_id: z.string().trim().min(1).max(100),
    value: z.union([z.string().max(EVENT_FEEDBACK_COMMENT_MAX_CHARS), z.number(), z.boolean(), z.null()]),
  }).strict()).max(100),
  turnstile_action: z.string().trim().max(80).optional(),
  turnstile_token: z.string().trim().max(4096).optional(),
}).strict();
const annualConferenceTaskCreateSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required.').max(160),
  details: z.string().trim().max(30000).nullable().optional(),
  details_format: z.enum(['plain_text', 'rich_text']).optional(),
  phase_id: z.string().uuid().nullable().optional(),
  workstream: z.enum(ANNUAL_CONFERENCE_WORKSTREAMS),
  accountable_owner: z.string().trim().min(1, 'An accountable owner is required.').max(120),
  collaborators: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  priority: z.enum(ANNUAL_CONFERENCE_TASK_PRIORITIES).nullable().optional(),
  target_date: z.string().date().nullable().optional(),
  status: z.enum(ANNUAL_CONFERENCE_TASK_STATUSES).optional().default('not_started'),
  dependency_task_ids: z.array(z.string().uuid()).max(30).optional().default([]),
}).strict().refine(validateTaskDetailsInput, { message: 'Provide valid task details within 2,000 characters.', path: ['details'] });
const annualConferenceTaskUpdateSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required.').max(160).optional(),
  details: z.string().trim().max(30000).nullable().optional(),
  details_format: z.enum(['plain_text', 'rich_text']).optional(),
  phase_id: z.string().uuid().nullable().optional(),
  workstream: z.enum(ANNUAL_CONFERENCE_WORKSTREAMS).optional(),
  accountable_owner: z.string().trim().min(1).max(120).nullable().optional(),
  collaborators: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  priority: z.enum(ANNUAL_CONFERENCE_TASK_PRIORITIES).nullable().optional(),
  target_date: z.string().date().nullable().optional(),
  status: z.enum(ANNUAL_CONFERENCE_TASK_STATUSES).optional(),
  dependency_task_ids: z.array(z.string().uuid()).max(30).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one task change.',
}).refine(validateTaskDetailsInput, { message: 'Provide valid task details within 2,000 characters.', path: ['details'] });
const annualConferenceEditionCreateSchema = z.object({
  year: z.number().int().min(2000).max(2200),
  name: z.string().trim().min(1).max(160),
  label: z.string().trim().min(1).max(120),
  provisional_date: z.string().date(),
  task_creator_email: z.string().trim().toLowerCase().email().nullable().optional(),
}).strict();
const annualConferencePhaseCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  starts_on: z.string().date(),
  ends_on: z.string().date(),
}).strict();
const annualConferencePhaseUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  starts_on: z.string().date().optional(),
  ends_on: z.string().date().optional(),
  sort_order: z.number().int().min(0).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Provide at least one phase change.',
});
const annualConferencePhaseOrderSchema = z.object({
  phase_ids: z.array(z.string().uuid()).min(1).max(100),
}).strict();
const quizJoinSchema = z.object({
  join_code: z.string().trim().toUpperCase().regex(/^[A-HJ-NP-Z2-9]{6}$/),
  device_id: z.string().uuid(),
  nickname: z.string().trim().max(24).optional().default(''),
  purpose: z.enum(['quiz', 'system_design_learning']).optional(),
}).strict();
const quizAnswerSchema = z.object({
  session_id: z.string().uuid(),
  user_id: z.string().uuid(),
  device_id: z.string().uuid(),
  answer_index: z.number().int().min(0).max(3),
}).strict();
const quizSessionUpdateSchema = z.object({
  status: z.enum(['draft', 'waiting', 'active', 'finished']).optional(),
  current_question_index: z.number().int().min(-1).max(500).optional(),
  question_phase: z.enum(['presenting', 'answering', 'revealing', 'scoreboard']).nullable().optional(),
  started_at: z.string().datetime().nullable().optional(),
  finished_at: z.string().datetime().nullable().optional(),
  question_started_at: z.string().datetime().nullable().optional(),
  phase_started_at: z.string().datetime().nullable().optional(),
  expires_at: z.string().datetime().nullable().optional(),
  released_question_ids: z.array(z.string().uuid()).max(500).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one session change.');
const quizParticipantNameSchema = z.object({
  device_id: z.string().uuid(),
  nickname: z.string(),
}).strict();
const quizStateQuerySchema = z.object({
  sessionId: z.string().uuid(),
  userId: z.string().uuid().optional(),
  presenter: z.enum(['true', 'false']).optional(),
}).strict();
const STOP_WORDS = new Set([
  'about',
  'above',
  'after',
  'again',
  'against',
  'also',
  'among',
  'analysis',
  'another',
  'because',
  'before',
  'being',
  'between',
  'could',
  'during',
  'example',
  'first',
  'following',
  'from',
  'have',
  'into',
  'more',
  'most',
  'other',
  'over',
  'paper',
  'resource',
  'same',
  'such',
  'than',
  'that',
  'their',
  'there',
  'these',
  'this',
  'those',
  'through',
  'under',
  'using',
  'where',
  'which',
  'while',
  'with',
  'would',
]);

async function auditAdminAction(c: Context, input: {
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  await recordProtectedMutationAudit(c, input);
}

async function quizDeviceOwnsUser(userId: string, deviceId: string): Promise<boolean> {
  const user = await getUserById(userId);

  return Boolean(user && user.device_id === deviceId && !user.merged_into_user_id);
}

function corsOrigin(origin: string | undefined, c: Context): string | undefined {
  if (!origin) return undefined;

  const allowedOrigins = configuredFrontendOrigins(c);
  const localDevelopmentOrigin = envValue('NODE_ENV', c) === 'development'
    && origin.startsWith('http://localhost:');

  if (allowedOrigins.has(origin) || localDevelopmentOrigin) {
    return origin;
  }

  return undefined;
}

function eventSubmissionTurnstileHostnames(c: Context): string[] {
  return (envValue('EVENT_SUBMISSION_TURNSTILE_EXPECTED_HOSTNAMES', c) ?? '')
    .split(',')
    .map((hostname) => hostname.trim().toLowerCase())
    .filter(Boolean);
}

function configuredPublicApiOrigins(c: Context): Set<string> {
  return new Set((envValue('PUBLIC_API_CORS_ORIGINS', c) ?? envValue('PUBLIC_WEBSITE_ORIGIN', c) ?? '')
    .split(',')
    .flatMap((value) => {
      try {
        return [new URL(value.trim()).origin];
      } catch {
        return [];
      }
    }));
}

function publicApiCorsOrigin(origin: string | undefined, c: Context): string | undefined {
  if (!origin) return undefined;
  if (configuredPublicApiOrigins(c).has(origin)) return origin;
  if (envValue('NODE_ENV', c) === 'development' && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)) {
    return origin;
  }

  return undefined;
}

function registrationCorsOrigin(origin: string | undefined, c: Context): string | undefined {
  return publicApiCorsOrigin(origin, c)
    ?? (origin === CONFERENCE_REGISTRATION_PREVIEW_ORIGIN ? origin : undefined);
}

const websiteSpeakerPhotoPath = /^\/api\/public\/annual-conference\/2026\/speakers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/photo$/i;
const websiteSponsorLogoPath = /^\/api\/public\/annual-conference\/2026\/sponsors\/[a-z0-9][a-z0-9_-]{0,63}\/logo$/;
const programmeSpeakerPhotoPath = /^\/api\/public\/annual-conference\/2026\/programme\/speakers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/photo$/i;
const publicMeetupMediaPath = /^\/api\/public\/media\/meetup-media\/.+$/;

function isWebsiteSpeakerReadPath(path: string): boolean {
  return path === '/api/public/annual-conference/2026/speakers' || websiteSpeakerPhotoPath.test(path);
}

function isWebsiteSponsorReadPath(path: string): boolean {
  return path === '/api/public/annual-conference/2026/sponsors' || websiteSponsorLogoPath.test(path);
}

function isPublicReadApiPath(path: string): boolean {
  return isWebsiteSpeakerReadPath(path)
    || isWebsiteSponsorReadPath(path)
    || publicMeetupMediaPath.test(path)
    || path === '/api/public/annual-conference/2026/attendance-counter'
    || path === '/api/public/annual-conference/2026/programme'
    || programmeSpeakerPhotoPath.test(path)
    || path === '/api/public/annual-conference/2026/ticket-prices'
    || path === '/api/public/meetups'
    || path.startsWith('/api/public/meetups/')
    || path === '/api/public/events'
    || /^\/api\/public\/events\/[^/]+$/.test(path)
    || path === '/api/public/archive'
    || path.startsWith('/api/public/archive/')
    || path.startsWith('/api/public/system-design/')
    || path === '/api/public/home';
}

function isPublicEventSubmissionIntakePath(path: string): boolean {
  return path === '/api/public/event-submissions'
    || path === '/api/public/event-submissions/with-cover'
    || path === '/api/public/email-preflight';
}

function isPublicFeedbackEventRequest(path: string, method: string): boolean {
  return (method === 'GET' && /^\/api\/feedback\/events\/[^/]+$/.test(path))
    || (method === 'POST' && /^\/api\/feedback\/events\/[^/]+\/submissions$/.test(path));
}

function isPublicCfpEventRequest(path: string, method: string): boolean {
  return (method === 'GET' && /^\/api\/cfp\/events\/[^/]+$/.test(path))
    || ((method === 'GET' || method === 'POST') && /^\/api\/cfp\/conferences\/\d{4}$/.test(path));
}

function isSpeakerTalkIntakeRequest(path: string, method: string): boolean {
  if (method === 'DELETE' && /^\/api\/conference-speaker-materials\/\d{4}\/[^/]+\/[0-9a-f-]+$/i.test(path)) return true;
  if (method === 'DELETE' && /^\/api\/conferences\/\d{4}\/speaker-intake\/[^/]+\/(?:badge\/photo|headshot)$/.test(path)) return true;
  if (['GET', 'POST', 'PATCH'].includes(method) && /^\/api\/conferences\/\d{4}\/speaker-intake\/[^/]+\/badge(?:\/photo)?$/.test(path)) return true;
  if (['GET', 'PATCH'].includes(method) && /^\/api\/conferences\/\d{4}\/speaker-intake\/[^/]+\/headshot$/.test(path)) return true;
  if (['GET', 'POST'].includes(method) && /^\/api\/conferences\/\d{4}\/speaker-intake\/[^/]+\/headshot\/photo$/.test(path)) return true;

  return (method === 'GET' || method === 'POST') && (
    /^\/api\/events\/[^/]+\/speaker-intake\/[^/]+$/.test(path)
    || /^\/api\/conferences\/\d{4}\/speaker-intake\/[^/]+$/.test(path)
    || /^\/api\/conference-speaker-materials\/\d{4}\/[^/]+$/.test(path)
  );
}

function isPublicEventRegistrationRequest(path: string, method: string): boolean {
  const eventRegistrationPath = /^\/api\/registration\/events\/[^/]+$/;

  return (method === 'GET' && (
    eventRegistrationPath.test(path)
    || /^\/api\/registration\/events\/[^/]+\/calendar\.ics$/.test(path)
  ))
    || (method === 'POST' && eventRegistrationPath.test(path));
}

function isPublicSocialCardRequest(path: string, method: string): boolean {
  const managementPath = '/api/public/annual-conference/2026/social-cards/manage';
  const publicPath = '/api/public/annual-conference/2026/social-cards';
  const collectionPath = '/api/public/annual-conference/2026/social-cards/collection';

  return ((method === 'GET' || method === 'PATCH') && path === managementPath)
    || ((method === 'GET' || method === 'POST') && path === `${managementPath}/photo`)
    || (method === 'PATCH' && (path === `${managementPath}/publish` || path === `${managementPath}/revoke`))
    || (method === 'GET' && (path === collectionPath || new RegExp(`^${collectionPath}/seats/\\d+(?:/photo)?$`).test(path)))
    || (method === 'PATCH' && new RegExp(`^${collectionPath}/seats/\\d+(?:/publish|/revoke)?$`).test(path))
    || (method === 'POST' && new RegExp(`^${collectionPath}/seats/\\d+/photo$`).test(path))
    || (method === 'GET' && new RegExp(`^${publicPath}/[A-Za-z0-9_-]{22,80}(?:/image)?$`).test(path));
}

function isBuyerSocialCardRequest(path: string, method: string): boolean {
  const collectionPath = '/api/public/annual-conference/2026/social-cards/buyer/collection';

  return (method === 'GET' && (path === collectionPath || new RegExp(`^${collectionPath}/seats/\\d+(?:/photo)?$`).test(path)))
    || (method === 'PATCH' && new RegExp(`^${collectionPath}/seats/\\d+$`).test(path))
    || (method === 'POST' && new RegExp(`^${collectionPath}/seats/\\d+/photo$`).test(path));
}

function isPublicEventSubmissionRequest(path: string, method: string): boolean {
  const managementPath = /^\/api\/public\/event-submissions\/manage\/[^/]+$/;
  const managementCoverPath = /^\/api\/public\/event-submissions\/manage\/[^/]+\/with-cover$/;
  const managementSubmitPath = /^\/api\/public\/event-submissions\/manage\/[^/]+\/submit$/;
  const headerManagementPath = path === '/api/public/event-submissions/management';
  const headerManagementCoverPath = path === '/api/public/event-submissions/management/with-cover';
  const headerManagementSubmitPath = path === '/api/public/event-submissions/management/submit';

  return (method === 'POST' && (
    path === '/api/public/event-submissions'
    || path === '/api/public/event-submissions/with-cover'
    || managementSubmitPath.test(path)
    || headerManagementSubmitPath
  ))
    || (method === 'GET' && (managementPath.test(path) || headerManagementPath))
    || (method === 'PUT' && (
      managementPath.test(path)
      || managementCoverPath.test(path)
      || headerManagementPath
      || headerManagementCoverPath
    ));
}

export function isUnauthenticatedApiRequest(path: string, method: string): boolean {
  return (method === 'POST' && ['/api/internal/telegram-purchases/retry', '/api/webhooks/telegram/devcon26-tickets'].includes(path))
    || (path === '/api/public/annual-conference/2026/registration' && ['GET', 'POST'].includes(method))
    || isDevcon26TestCheckoutRequest(path, method)
    || (method === 'POST' && path === '/api/webhooks/paystack/devcon26-complete-test')
    || (method === 'GET' && path === COMPLETE_TEST_CHECKOUT_PATH)
    || (method === 'POST' && [COMPLETE_TEST_CHECKOUT_PATH + '/initialize', COMPLETE_TEST_CHECKOUT_PATH + '/verify'].includes(path))
    || isDevcon26PublicCheckoutRequest(path, method)
    || isManagedCheckoutRequest(path, method)
    || isDevcon26FlexibleTicketAccessRequest(path, method)
    || isBuyerSocialCardRequest(path, method)
    || ((method === 'GET' || method === 'HEAD') && (
    isWebsiteSpeakerReadPath(path)
    || isWebsiteSponsorReadPath(path)
    || publicMeetupMediaPath.test(path)
    || path === '/api/public/annual-conference/2026/attendance-counter'
    || path === '/api/public/annual-conference/2026/programme'
    || programmeSpeakerPhotoPath.test(path)
    || path === '/api/public/annual-conference/2026/ticket-prices'
    || path === '/api/public/meetups'
    || path.startsWith('/api/public/meetups/')
    || path === '/api/public/events'
    || /^\/api\/public\/events\/[^/]+$/.test(path)
    || path === '/api/public/archive'
    || path.startsWith('/api/public/archive/')
    || path === '/api/public/home'
    || path === '/api/health'
    || path === '/api/health/supabase'
    || path === '/api/auth/session'
    || path === '/api/auth/admin/callback'
    || path === '/api/auth/admin/access-request'
    ))
    || (method === 'POST' && (
      path === '/api/slack/event-submissions/allow-me'
      || path === '/api/webhooks/slack/event-submissions'
      || path === '/api/webhooks/resend/inbound'
      || path === '/api/webhooks/resend'
      || path === '/api/webhooks/paystack'
      || path === '/api/public/email-preflight'
      || path === '/api/cfp'
      || path === '/api/feedback'
      || path === '/api/auth/admin/session/expire'
      || path === '/api/auth/admin/exchange'
      || path === '/api/auth/admin/access-request'
      || path === '/api/volunteer-applications'
    ))
    || (/^\/api\/volunteer-follow-up\/[^/]+$/.test(path) && (method === 'GET' || method === 'POST'))
    || (path === '/api/annual-conference/2026/volunteer-follow-up/test' && (method === 'GET' || method === 'POST'))
    || isPublicEventSubmissionRequest(path, method)
    || isPublicFeedbackEventRequest(path, method)
    || isPublicCfpEventRequest(path, method)
    || isSpeakerTalkIntakeRequest(path, method)
    || isPublicEventRegistrationRequest(path, method)
    || isPublicSocialCardRequest(path, method)
    || (method === 'POST' && (
      path === '/api/internal/slack-announcements/retry'
      || path === '/api/internal/project-night/advance'
      || path === '/api/internal/event-page-monitors/check-due'
      || path === '/api/internal/speaker-rejection-emails/retry'
      || path === '/api/internal/selected-speaker-emails/retry'
      || path === '/api/internal/annual-conference-speaker-emails/retry'
      || path === '/api/internal/annual-conference-social-card-emails/retry'
      || path === '/api/internal/devcon26-test-checkout-emails/retry'
      || path === '/api/internal/annual-conference-admission-emails/retry'
      || path === '/api/internal/managed-payments/reconcile'
      || path === '/api/internal/payment-diagnostics/check'
      || path === '/api/internal/payment-diagnostics/due'
      || path === '/api/internal/managed-admission-emails/retry'
      || path === '/api/internal/annual-conference-attendee-updates/retry'
      || path === '/api/internal/event-blasts/prepare'
      || path === '/api/internal/event-blasts/reconcile'
      || path === '/api/internal/volunteer-broadcasts/prepare'
      || path === '/api/internal/volunteer-follow-up/drain'
    ))
    || (method === 'GET' && path.startsWith('/api/internal/short-links/') && isSupportedShortLinkCode(path.slice('/api/internal/short-links/'.length)))
    || (method === 'GET' && /^\/api\/quiz\/state$/.test(path))
    || (method === 'POST' && path === '/api/internal/annual-conference/phases/rollover')
    || (method === 'POST' && (path === '/api/quiz/join' || path === '/api/quiz/answer'))
    || (method === 'PATCH' && /^\/api\/quiz\/participants\/[^/]+\/name$/.test(path));
}

function shortLinkResolverAuthorized(c: Context): boolean {
  const expected = secureSharedSecret(envValue('SHORT_LINK_RESOLVER_TOKEN', c));
  const received = c.req.header('x-short-link-resolver-token')?.trim();

  if (!expected || !received) return false;
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(received);

  return expectedBuffer.length === receivedBuffer.length && crypto.timingSafeEqual(expectedBuffer, receivedBuffer);
}

function scheduledJobAuthorized(c: Context): boolean {
  const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
  const received = c.req.header('x-scheduled-job-secret')?.trim();

  if (!expected || !received) return false;
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(received);

  return expectedBuffer.length === receivedBuffer.length && crypto.timingSafeEqual(expectedBuffer, receivedBuffer);
}

function shortLinkPublicUrl(code: string, c: Context): string {
  const origin = (envValue('SHORT_LINK_PUBLIC_ORIGIN', c) ?? 'https://go.devcongress.org').replace(/\/+$/, '');

  return `${origin}/${code}`;
}

async function shortLinkDestinationPath(link: {
  destination: ShortLinkDestination;
  event_id: string | null;
  conference_edition_id: string | null;
}, c: Context): Promise<string | null> {
  const staticDestinationPath = staticShortLinkDestinationPath(link.destination);

  if (staticDestinationPath) return staticDestinationPath;

  if (link.destination === 'conference_cfp' || link.destination === 'conference_ticket_purchase') {
    if (!link.conference_edition_id) return null;
    const repository = createAnnualConferenceRepository(c);
    const editions = await repository.listEditions();
    const edition = editions.find((candidate) => candidate.id === link.conference_edition_id);

    if (link.destination === 'conference_ticket_purchase') return edition?.year === 2026 ? TICKET_PURCHASE_PATH : null;

    return edition?.speaker_call_status === 'open' ? `/speak/c/${edition.year}` : null;
  }

  if (!link.event_id) return null;
  const event = await getEventById(link.event_id, c);

  if (!event?.slug) return null;
  if (link.destination === 'monthly_cfp') {
    return event.series_type === 'monthly' && event.status === 'cfp_open' ? `/cfp/${event.slug}` : null;
  }
  if (link.destination === 'event_registration') {
    const campaign = await getRegistrationCampaign(event.id, c);

    return campaign?.status === 'open' ? `/r/${event.slug}` : null;
  }
  if (link.destination === 'event_feedback') {
    const campaign = await getFeedbackCampaignByEventStore(event.id, c);

    return campaign && isFeedbackCampaignOpen(event, campaign) ? `/feedback/${event.id}` : null;
  }

  return null;
}

async function prepareShortLinkTarget(input: z.infer<typeof shortLinkCreateSchema>, c: Context): Promise<{
  eventId: string | null;
  conferenceEditionId: string | null;
  destinationPath: string;
}> {
  let eventId: string | null = null;
  let conferenceEditionId: string | null = null;

  if (input.destination === 'volunteer_intake' || input.destination === 'volunteer_follow_up_test') {
    // The evergreen volunteer form is a single global public destination.
  } else if (input.destination === 'conference_ticket_purchase') {
    if (input.conference_year !== 2026) throw new ShortLinkStorageError('Ticket purchase links are available for DevCon26 only.', 'not_found');
    const edition = await getAnnualConferenceEditionByYear(input.conference_year, c);

    if (!edition) throw new ShortLinkStorageError('Conference edition not found.', 'not_found');
    conferenceEditionId = edition.id;
  } else if (input.destination === 'conference_cfp') {
    if (!input.conference_year) throw new ShortLinkStorageError('Choose an open conference Call for Speakers.', 'not_found');
    const edition = await getAnnualConferenceEditionByYear(input.conference_year, c);

    if (!edition || edition.speaker_call_status !== 'open') throw new ShortLinkStorageError('That conference Call for Speakers is not open.', 'not_found');
    conferenceEditionId = edition.id;
  } else {
    if (!input.event_id) throw new ShortLinkStorageError('Choose a public event.', 'not_found');
    eventId = input.event_id;
  }
  const destinationPath = await shortLinkDestinationPath({
    destination: input.destination,
    event_id: eventId,
    conference_edition_id: conferenceEditionId,
  }, c);

  if (!destinationPath) throw new ShortLinkStorageError('That public destination is not currently open.', 'not_found');

  return { eventId, conferenceEditionId, destinationPath };
}

type OpenShortLinkTarget = {
  destination: ShortLinkDestination;
  eventId: string | null;
  conferenceEditionId: string | null;
  destinationPath: string;
};

function shortLinkTargetKey(target: Pick<OpenShortLinkTarget, 'destination' | 'eventId' | 'conferenceEditionId'>): string {
  return `${target.destination}:${target.eventId ?? target.conferenceEditionId ?? ''}`;
}

async function listOpenShortLinkTargets(c: Context): Promise<{
  events: Awaited<ReturnType<typeof getAllEvents>>;
  editions: Awaited<ReturnType<ReturnType<typeof createAnnualConferenceRepository>['listEditions']>>;
  targets: OpenShortLinkTarget[];
}> {
  const [events, editions] = await Promise.all([
    getAllEvents(c),
    createAnnualConferenceRepository(c).listEditions(),
  ]);
  const eventIds = events.map((event) => event.id);
  const [registrationCampaigns, feedbackCampaigns] = await Promise.all([
    getRegistrationCampaigns(eventIds, c),
    getFeedbackCampaignsByEventStore(eventIds, c),
  ]);
  const registrationCampaignByEventId = new Map(registrationCampaigns.map((campaign) => [campaign.event_id, campaign]));
  const feedbackCampaignByEventId = new Map(feedbackCampaigns.map((campaign) => [campaign.event_id, campaign]));

  return {
    events,
    editions,
    targets: [
      { destination: 'volunteer_intake' as const, eventId: null, conferenceEditionId: null, destinationPath: VOLUNTEER_PUBLIC_PATH },
      { destination: 'volunteer_follow_up_test' as const, eventId: null, conferenceEditionId: null, destinationPath: '/volunteer/follow-up/test' },
      ...events
        .filter((event) => Boolean(event.slug) && event.series_type === 'monthly' && event.status === 'cfp_open')
        .map((event) => ({ destination: 'monthly_cfp' as const, eventId: event.id, conferenceEditionId: null, destinationPath: `/cfp/${event.slug}` })),
      ...events
        .filter((event) => Boolean(event.slug) && registrationCampaignByEventId.get(event.id)?.status === 'open')
        .map((event) => ({ destination: 'event_registration' as const, eventId: event.id, conferenceEditionId: null, destinationPath: `/r/${event.slug}` })),
      ...events
        .filter((event) => {
          const campaign = feedbackCampaignByEventId.get(event.id);

          return campaign ? isFeedbackCampaignOpen(event, campaign) : false;
        })
        .map((event) => ({ destination: 'event_feedback' as const, eventId: event.id, conferenceEditionId: null, destinationPath: `/feedback/${event.id}` })),
      ...editions
        .filter((edition) => edition.year === 2026)
        .map((edition) => ({ destination: 'conference_ticket_purchase' as const, eventId: null, conferenceEditionId: edition.id, destinationPath: TICKET_PURCHASE_PATH })),
      ...editions
        .filter((edition) => edition.speaker_call_status === 'open')
        .map((edition) => ({ destination: 'conference_cfp' as const, eventId: null, conferenceEditionId: edition.id, destinationPath: `/speak/c/${edition.year}` })),
    ],
  };
}

function isLogoutPath(path: string): boolean {
  return path === '/api/auth/logout';
}

const publicReadCors = cors({
  origin: publicApiCorsOrigin,
  allowMethods: ['GET', 'HEAD', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
  maxAge: 86400,
});

function publicDevcon26TicketPricesCorsOrigin(origin: string | undefined, c: Context): string | undefined {
  const publicOrigin = publicApiCorsOrigin(origin, c);

  if (publicOrigin) return publicOrigin;
  if (!origin || envValue('NODE_ENV', c) === 'development' && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)) {
    return origin;
  }

  const configuredOrigins = envValue('DEVCON26_TEST_CHECKOUT_ORIGINS', c)?.split(',').map((entry) => entry.trim()) ?? [];

  if (configuredOrigins.length === 0) return undefined;

  const allowedOrigins = new Set<string>();

  for (const value of configuredOrigins) {
    try {
      const url = new URL(value);

      if (url.protocol !== 'https:' || url.origin !== value || url.username || url.password || url.hostname.includes('*')
        || url.pathname !== '/' || url.search || url.hash) return undefined;

      allowedOrigins.add(url.origin);
    } catch {
      return undefined;
    }
  }

  return allowedOrigins.has(origin) ? origin : undefined;
}

const publicDevcon26TicketPricesCors = cors({
  origin: publicDevcon26TicketPricesCorsOrigin,
  allowMethods: ['GET', 'HEAD', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
  maxAge: 86400,
});

const publicSubmissionCors = cors({
  origin: publicApiCorsOrigin,
  allowMethods: ['POST', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
  maxAge: 86400,
});

app.use('/api/public/annual-conference/2026/registration', cors({
  origin: registrationCorsOrigin,
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
}));
app.use('/api/public/annual-conference/2026/registration', async (c, next) => {
  if (c.req.method === 'POST' && !registrationCorsOrigin(c.req.header('Origin'), c)) {
    return c.json({ error: 'Registration origin is not allowed.' }, 403);
  }
  await next();
});

const publicTestCheckoutCors = cors({
  origin: (origin, c) => {
    const configuration = devcon26TestConfigurationForRequest(c);

    return configuration && devcon26TestCheckoutOriginConfiguration(configuration, origin) ? origin : undefined;
  },
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
  maxAge: 600,
});

const publicDevcon26CheckoutCors = cors({
  origin: (origin, c) => {
    if (isManagedCheckoutRequest(c.req.path, 'GET') || isManagedCheckoutRequest(c.req.path, 'POST')) {
      return managedCheckoutOrigin(managedPaymentEnvironment(c), origin) ?? undefined;
    }
    if (isDevcon26FlexibleTicketAccessRequest(c.req.path, 'POST')) {
      const managedOrigin = managedCheckoutOrigin(managedPaymentEnvironment(c), origin);

      if (managedOrigin) return managedOrigin;
    }

    const completeTest = completeTestConfiguration(Object.fromEntries([
      'DEVCON26_COMPLETE_TEST_ENABLED', 'DEVCON26_COMPLETE_TEST_ORIGIN', 'PAYSTACK_TEST_SECRET_KEY', 'PAYSTACK_SECRET_KEY',
    ].map((key) => [key, envValue(key, c)])));

    if (completeTest?.origin === origin && isDevcon26FlexibleTicketAccessRequest(c.req.path, 'POST')) return origin;

    const configuration = devcon26PublicCheckoutConfiguration(Object.fromEntries([
      'DEVCON26_PUBLIC_CHECKOUT_ENABLED', 'DEVCON26_PUBLIC_CHECKOUT_ORIGINS', 'DEVCON26_PAYMENT_PROVIDER',
      'DEVCON26_PAYMENTS_ENABLED', 'PAYSTACK_SECRET_KEY', 'PUBLIC_WEBSITE_ORIGIN', 'NODE_ENV',
    ].map((key) => [key, envValue(key, c)])));

    return configuration && devcon26PublicCheckoutOriginConfiguration(configuration, origin) ? origin : undefined;
  },
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type'],
  maxAge: 600,
});

app.use(`${DEVCON26_PUBLIC_CHECKOUT_PATH}/*`, publicDevcon26CheckoutCors);
app.use(DEVCON26_PUBLIC_CHECKOUT_PATH, publicDevcon26CheckoutCors);

const socialCardWebsiteCors = cors({
  origin: (origin, c) => {
    if (envValue('DEVCON26_COMPLETE_TEST_ENABLED', c) === 'true' && origin === envValue('DEVCON26_COMPLETE_TEST_ORIGIN', c)) return origin;
    if (origin === 'https://devcongress.org') return origin;
    if (envValue('NODE_ENV', c) === 'development' && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)) return origin;

    const configuredOrigins = (envValue('DEVCON26_PUBLIC_CHECKOUT_ORIGINS', c) ?? '').split(',').map((entry) => entry.trim());

    if (origin && configuredOrigins.includes(origin)) return origin;

    return undefined;
  },
  allowMethods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'X-Social-Card-Capability', 'X-Social-Card-Collection-Capability', 'X-Social-Card-Buyer-Grant'],
  maxAge: 600,
});

app.use('/api/public/annual-conference/2026/social-cards/*', socialCardWebsiteCors);

app.use('/api/public/*', async (c, next) => {
  if (c.req.path === DEVCON26_TEST_CHECKOUT_PATH || isDevcon26TestCheckoutRequest(c.req.path, 'POST')) {
    return publicTestCheckoutCors(c, next);
  }
  if (c.req.path === '/api/public/annual-conference/2026/ticket-prices') {
    return publicDevcon26TicketPricesCors(c, next);
  }
  if (isPublicReadApiPath(c.req.path)) return publicReadCors(c, next);
  if (isPublicEventSubmissionIntakePath(c.req.path)) return publicSubmissionCors(c, next);
  await next();
});

app.use('/api/public/*', async (c, next) => {
  if ((c.req.method === 'GET' || c.req.method === 'HEAD') && isPublicReadApiPath(c.req.path)) {
    const parsedUrl = new URL(c.req.url);
    const search = parsedUrl.search;
    const validPhotoRevision = (
      websiteSpeakerPhotoPath.test(c.req.path)
      || websiteSponsorLogoPath.test(c.req.path)
      || programmeSpeakerPhotoPath.test(c.req.path)
    ) && /^\?v=[A-Za-z0-9_-]{16}$/.test(search);
    const validMeetupMediaRevision = publicMeetupMediaPath.test(c.req.path)
      && parsedUrl.searchParams.size === 1
      && /^[A-Za-z0-9._:+-]{1,64}$/.test(parsedUrl.searchParams.get('v') ?? '');

    if (search.length > 0 && !validPhotoRevision && !validMeetupMediaRevision) {
      return c.json({ error: 'Query parameters are not supported for this endpoint.' }, 400);
    }
  }
  await next();
});

const credentialedApiCors = cors({
  origin: corsOrigin,
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'X-Badge-Photo-Version', 'X-Headshot-Revision'],
  credentials: true,
  maxAge: 86400,
});

app.use('/api/*', async (c, next) => {
  if (/^\/api\/cfp\/conferences\/\d{4}$/.test(c.req.path)) {
    return cors({
      origin: (origin, context) => publicApiCorsOrigin(origin, context)
        ?? corsOrigin(origin, context)
        ?? (context.req.path === '/api/cfp/conferences/2026' && ANNUAL_CONFERENCE_CFP_PREVIEW_ORIGINS.includes(origin) ? origin : undefined),
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    })(c, next);
  }
  if (c.req.path.startsWith('/api/public/')) {
    await next();

    return;
  }

  return credentialedApiCors(c, next);
});

app.use('/api/*', async (c, next) => {
  if (c.req.method === 'OPTIONS' || isUnauthenticatedApiRequest(c.req.path, c.req.method)) {
    await next();

    return;
  }

  const adminError = await requireAdmin(c, adminRolesForApiRequest(c.req.path, c.req.method));

  if (adminError && !(isLogoutPath(c.req.path) && adminError.status === 401)) return adminError;
  await next();
});

async function getAllEvents(c?: Context): Promise<Event[]> {
  const events = (await getSupabaseCommunityEvents(c)) ?? await getAllMockEvents();

  return events.map((event) => withPublicEventCover(canonicalizeEventSchedule(event)));
}

async function getEventById(id: string, c?: Context): Promise<Event | undefined> {
  const event = await getSupabaseCommunityEventById(id, c);

  if (event !== null) return event ? canonicalizeEventSchedule(event) : event;
  const fallback = await getMockEventById(id);

  return fallback ? withPublicEventCover(canonicalizeEventSchedule(fallback)) : fallback;
}

async function getEventByRegistrationKey(key: string, c?: Context): Promise<Event | undefined> {
  const event = await getSupabaseCommunityEventBySlug(key, c);

  if (event !== null) {
    if (event) return canonicalizeEventSchedule(event);

    return getEventById(key, c);
  }

  const fallback = (await getAllMockEvents()).find((candidate) => candidate.slug === key);

  return fallback ? withPublicEventCover(canonicalizeEventSchedule(fallback)) : getEventById(key, c);
}

function withPublicEventCover(event: Event): Event {
  return { ...event, cover: publicEventCoverUrl(event.cover) };
}

async function createEvent(data: {
  cfp_allowed_kinds?: Event['cfp_allowed_kinds'];
  name: string;
  description: string | null;
  event_date: string;
  format?: Event['format'];
  series_type?: EventSeriesType | null;
  end_date?: string | null;
  slug?: string | null;
  cover?: string | null;
  location?: Event['location'] | null;
  registration_url?: string | null;
  stream_url?: string | null;
  embed_stream?: boolean;
  photos?: Event['photos'];
  publish_to_website?: boolean;
}, c?: Context): Promise<Event> {
  const event = await createSupabaseCommunityEvent(data, c);

  if (event) return canonicalizeEventSchedule(event);

  return canonicalizeEventSchedule(await createMockEvent({
    cfp_allowed_kinds: allowedCfpKinds(data.cfp_allowed_kinds),
    name: data.name,
    description: data.description,
    event_date: data.event_date,
    format: data.format ?? 'meetup',
    series_type: data.series_type,
    end_date: data.end_date ?? undefined,
    slug: data.slug ?? undefined,
    cover: data.cover ?? undefined,
    location: data.location ?? undefined,
    registration_url: data.registration_url ?? null,
    stream_url: data.stream_url ?? null,
    embed_stream: data.embed_stream ?? false,
    photos: data.photos ?? [],
    publish_to_website: data.publish_to_website ?? true,
  }));
}

async function updateEvent(id: string, updates: Partial<Omit<Event, 'id' | 'created_at'>>, c?: Context): Promise<Event>;
async function updateEvent(id: string, updates: Partial<Omit<Event, 'id' | 'created_at'>>, c: Context | undefined, expectedUpdatedAt: string | undefined): Promise<Event | undefined>;
async function updateEvent(id: string, updates: Partial<Omit<Event, 'id' | 'created_at'>>, c?: Context, expectedUpdatedAt?: string): Promise<Event | undefined> {
  const event = await updateSupabaseCommunityEvent(id, updates, c, expectedUpdatedAt);

  if (event) return canonicalizeEventSchedule(event);
  if (event === undefined && expectedUpdatedAt !== undefined) return undefined;

  const mockEvent = await updateMockEvent(id, updates, expectedUpdatedAt);

  return mockEvent ? canonicalizeEventSchedule(mockEvent) : undefined;
}

async function deleteEvent(id: string, c?: Context): Promise<boolean> {
  const deleted = await deleteSupabaseCommunityEvent(id, c);

  if (deleted !== null) return deleted;
  const existing = await getMockEventById(id);

  if (!existing) return false;
  await deleteMockEvent(id);

  return true;
}

async function archiveEvent(
  id: string,
  input: { deletedByEmail: string | null; reason?: string | null },
  c?: Context,
): Promise<Event | undefined> {
  const archived = await archiveSupabaseCommunityEvent(id, input, c);

  if (archived !== null) return archived ? canonicalizeEventSchedule(archived) : archived;
  const existing = await getMockEventById(id);

  if (!existing) return undefined;
  await deleteMockEvent(id);

  return withPublicEventCover(canonicalizeEventSchedule({
    ...existing,
    publish_to_website: false,
    publication_status: 'archived',
    deleted_at: new Date().toISOString(),
    deleted_by_email: input.deletedByEmail,
    delete_reason: input.reason ?? null,
    restore_until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  }));
}

async function restoreArchivedEvent(id: string, c?: Context): Promise<Event | undefined> {
  const restored = await restoreSupabaseArchivedCommunityEvent(id, c);

  if (restored !== null) return restored ? canonicalizeEventSchedule(restored) : restored;

  return undefined;
}

async function getArchivedEvents(c?: Context): Promise<ArchivedCommunityEvent[]> {
  return (await getSupabaseArchivedCommunityEvents(c)) ?? [];
}

async function getFeedbackCampaignByEventStore(eventId: string, c?: Context): Promise<FeedbackCampaign | undefined> {
  const campaign = await getSupabaseFeedbackCampaignByEvent(eventId, c);

  if (campaign !== null) return campaign;

  return getFeedbackCampaignByEvent(eventId);
}

async function getFeedbackCampaignsByEventStore(eventIds: readonly string[], c?: Context): Promise<FeedbackCampaign[]> {
  const campaigns = await getSupabaseFeedbackCampaignsByEventIds(eventIds, c);

  if (campaigns !== null) return campaigns;
  const eventIdSet = new Set(eventIds);

  return (await getAllFeedbackCampaigns()).filter((campaign) => eventIdSet.has(campaign.event_id));
}

async function getOrCreateFeedbackCampaignStore(eventId: string, c?: Context): Promise<FeedbackCampaign> {
  const existing = await getSupabaseFeedbackCampaignByEvent(eventId, c);

  if (existing !== null) {
    if (existing) return existing;
    const campaign = createDefaultFeedbackCampaign(eventId);
    const created = await createSupabaseFeedbackCampaign(campaign, c);

    if (created) return created;
  }

  return getOrCreateFeedbackCampaign(eventId);
}

async function updateFeedbackCampaignStore(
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

async function deleteFeedbackCampaignByEventStore(eventId: string, c?: Context): Promise<FeedbackCampaign | null> {
  const campaign = await deleteSupabaseFeedbackCampaignByEvent(eventId, c);

  if (campaign !== null && campaign !== undefined) return campaign;

  return deleteFeedbackCampaignByEvent(eventId);
}

async function getFeedbackSubmissionsByEventStore(eventId: string, c?: Context): Promise<EventFeedbackSubmission[]> {
  const submissions = await getSupabaseFeedbackSubmissionsByEvent(eventId, c);

  if (submissions !== null) return submissions;

  return getFeedbackSubmissionsByEvent(eventId);
}

async function createEventFeedbackSubmissionStore(
  data: Omit<EventFeedbackSubmission, 'id' | 'created_at'>,
  c?: Context,
): Promise<EventFeedbackSubmission> {
  const submission = await createSupabaseEventFeedbackSubmission(data, c);

  if (submission) return submission;

  return createEventFeedbackSubmission(data);
}

function canonicalizeEventSchedule(event: Event): Event {
  const normalizedEvent = withResolvedEventStatus(event);

  if (!normalizedEvent.schedule || normalizedEvent.schedule.length === 0) {
    return normalizedEvent;
  }

  return {
    ...normalizedEvent,
    schedule: canonicalizeSystemDesignSchedule(normalizedEvent.schedule),
  };
}

function setPublicApiCache(c: Context) {
  c.header('Cache-Control', PUBLIC_API_CACHE_CONTROL);
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function eventSlug(event: Event): string {
  return `${slugify(event.name)}-${event.id.slice(0, 8)}`;
}

function toWebsiteDateTime(value: string): string {
  const iso = new Date(value).toISOString();

  return `${iso.slice(0, 19)}+00:00`;
}

function meetupEndDate(start: string): string {
  const date = new Date(start);

  date.setHours(date.getHours() + 3);

  return toWebsiteDateTime(date.toISOString());
}

function publicMeetupStatus(event: Event): PublicMeetup['status'] {
  const status = resolveEventStatus(event);

  if (status === 'live') return 'live';
  if (status === 'completed') return 'past';

  return 'upcoming';
}

function coverForEvent(event: Event): string {
  return publicEventCoverUrl(event.cover);
}

function absoluteAppUrl(origin: string, path: string): string {
  return new URL(path, origin).toString();
}

function validExternalUrl(value: string | null): string | null {
  return safeHttpUrl(value);
}

function normalizeEventPhotos(value: unknown): NonNullable<Event['photos']> {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((photo) => {
    if (!photo || typeof photo !== 'object') {
      return [];
    }

    const candidate = photo as { url?: unknown; type?: unknown };
    const type = candidate.type === 'folder' ? 'folder' : 'image';
    const rawUrl = typeof candidate.url === 'string' ? candidate.url : null;
    const url = type === 'image' ? publicMeetupMediaUrl(rawUrl) : safeWebsiteUrl(rawUrl);

    if (!url) {
      return [];
    }

    return [{
      url,
      type,
    }];
  });
}

function normalizePublicSchedule(value: Event['schedule']): PublicMeetupScheduleItem[] {
  return canonicalizeSystemDesignSchedule(value ?? []).map((item) => ({
    ...item,
    resources: item.resources.flatMap((resource) => {
      const url = safeHttpUrl(resource.url);

      return url ? [{ ...resource, url }] : [];
    }),
    shared_links: item.shared_links?.flatMap((link) => {
      const url = safeHttpUrl(link);

      return url ? [url] : [];
    }) ?? [],
  }));
}

function normalizeEventVideos(value: unknown): NonNullable<Event['videos']> {
  if (!Array.isArray(value)) return [];

  return value.flatMap((video) => {
    if (!video || typeof video !== 'object') return [];
    const candidate = video as { title?: unknown; embed_url?: unknown };
    const embedUrl = safeHttpUrl(typeof candidate.embed_url === 'string' ? candidate.embed_url : null);

    if (!embedUrl) return [];

    return [{
      title: typeof candidate.title === 'string' && candidate.title.trim()
        ? candidate.title.trim()
        : 'Recording',
      embed_url: embedUrl,
    }];
  });
}

function scheduleForTalks(talks: Talk[]): PublicMeetupScheduleItem[] {
  const publishedTalks = talks.filter((talk) => talk.status === 'published');
  const talkItems = publishedTalks.map((talk, index) => ({
    time: `${7 + index}:00 PM`,
    title: talk.title,
    type: normalizeArchiveItemKind(talk.kind) === 'product_demo' ? 'product_demo' as const : 'talk' as const,
    lead: talk.speaker_name,
    resources: validExternalUrl(talk.slides_url)
      ? [{
        title: normalizeArchiveItemKind(talk.kind) === 'product_demo' ? 'Demo resource' : 'Slides',
        url: talk.slides_url as string,
      }]
      : [],
  }));

  return [
    {
      time: '6:00 PM',
      title: 'Doors open and networking',
      type: 'networking',
      lead: null,
      resources: [],
    },
    ...talkItems,
  ];
}

function speakersForTalks(talks: Talk[], origin: string): PublicMeetupSpeaker[] {
  return talks
    .filter((talk) => talk.status === 'published')
    .map((talk) => ({
      name: talk.speaker_name,
      title: talk.bio ?? 'DevCongress community speaker',
      bio: talk.bio,
      image: absoluteAppUrl(origin, '/images/fido-dev-0375.jpg'),
      talk_title: talk.title,
      talk_description: talk.abstract,
      slides_url: validExternalUrl(talk.slides_url),
      recording_url: null,
      socials: talk.github_username
        ? [{ platform: 'github', url: `https://github.com/${talk.github_username}` }]
        : [],
    }));
}

function toPublicMeetup(event: Event, eventTalks: Talk[], origin: string): PublicMeetup {
  const publishedTalks = eventTalks.filter((talk) => talk.status === 'published');
  const registrationUrl = event.registration_url
    ?? (event.status === 'cfp_open' || event.status === 'upcoming'
      ? absoluteAppUrl(origin, `/cfp/${event.id}`)
      : null);

  const location = event.location ?? DEFAULT_MEETUP_LOCATION;
  const endDate = event.end_date ? toWebsiteDateTime(event.end_date) : meetupEndDate(event.event_date);
  const photos = normalizeEventPhotos(event.photos);
  const schedule = normalizePublicSchedule(event.schedule ?? scheduleForTalks(eventTalks));

  const cfpUrl = event.status === 'cfp_open'
    ? absoluteAppUrl(origin, `/cfp/${event.id}`)
    : null;

  return {
    id: event.id,
    slug: eventSlug(event),
    name: event.name,
    series_type: resolveEventSeriesType(event),
    status: publicMeetupStatus(event),
    start: toWebsiteDateTime(event.event_date),
    end: endDate,
    description: event.description ?? '',
    cover: safeWebsiteUrl(coverForEvent(event)) ?? EVENT_FALLBACK_COVER,
    location: {
      ...location,
      url: safeHttpUrl(location.url),
    },
    stream_url: safeHttpUrl(event.stream_url),
    embed_stream: event.embed_stream ?? false,
    registration_url: safeWebsiteUrl(registrationUrl),
    primary_action: projectNightPrimaryAction(event.name),
    speakers: speakersForTalks(eventTalks, origin),
    schedule,
    photos,
    videos: normalizeEventVideos(event.videos),
    talks_count: eventTalks.length,
    published_talks_count: publishedTalks.length,
    cfp_url: cfpUrl,
    archive_url: absoluteAppUrl(origin, `/archive/${event.id}`),
    updated_at: toWebsiteDateTime(event.updated_at),
  };
}

function isPublicArchiveEvent(event: Event): boolean {
  return Boolean(event.publish_to_website) && resolveEventStatus(event) === 'completed';
}

function toPublicArchiveEvent(event: Event): PublicArchiveEvent {
  return {
    id: event.id,
    name: event.name,
    description: event.description,
    event_date: event.event_date,
    series_type: resolveEventSeriesType(event),
    cover: safeWebsiteUrl(coverForEvent(event)) ?? EVENT_FALLBACK_COVER,
    schedule: normalizePublicSchedule(event.schedule),
    photos: normalizeEventPhotos(event.photos),
  };
}

function publicSlidesUrl(talk: Talk): string | null {
  if (talk.slides_type === 'file' && talk.storage_path) {
    return talk.storage_path;
  }
  if (talk.slides_type === 'url' && validExternalUrl(talk.slides_url)) {
    return talk.slides_url;
  }

  return null;
}

function toPublicArchiveTalk(talk: Talk, event: Pick<Event, 'name'>): PublicArchiveTalk {
  return {
    id: talk.id,
    event_id: talk.event_id,
    event_name: event.name,
    kind: normalizeArchiveItemKind(talk.kind),
    title: talk.title,
    speaker_name: talk.speaker_name,
    topic: talk.topic,
    abstract: talk.abstract,
    bio: talk.bio,
    slides_url: publicSlidesUrl(talk),
    updated_at: talk.updated_at,
  };
}

async function publicArchivePayload(c: Context) {
  const [events, talks] = await Promise.all([getAllEvents(c), getAllTalks()]);
  const archiveEvents = events
    .filter(isPublicArchiveEvent)
    .sort((a, b) => new Date(b.event_date).getTime() - new Date(a.event_date).getTime())
    .slice(0, PUBLIC_EVENT_COLLECTION_LIMIT);
  const eventById = new Map(archiveEvents.map((event) => [event.id, event]));
  const archiveItems = talks
    .filter((talk) => talk.status === 'published')
    .flatMap((talk) => {
      const event = eventById.get(talk.event_id);

      return event ? [toPublicArchiveTalk(talk, event)] : [];
    })
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    .slice(0, PUBLIC_ARCHIVE_ITEM_COLLECTION_LIMIT);

  return {
    events: archiveEvents.map(toPublicArchiveEvent),
    talks: archiveItems,
    archive_items: archiveItems,
  };
}

async function publicArchiveEventPayload(eventId: string, c: Context): Promise<PublicArchiveEventResponse | null> {
  const event = await getEventById(eventId, c);

  if (!event || !isPublicArchiveEvent(event)) {
    return null;
  }

  const [talks, campaign, sessions] = await Promise.all([
    getTalksByEvent(eventId),
    getFeedbackCampaignByEventStore(eventId, c),
    getQuizSessionsByEvent(eventId),
  ]);
  const feedbackWindow = campaign ? feedbackCampaignWindow(event, campaign) : null;
  const available = campaign ? isFeedbackCampaignOpen(event, campaign) : false;

  const archiveItems = talks
    .filter((talk) => talk.status === 'published')
    .map((talk) => toPublicArchiveTalk(talk, event))
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    .slice(0, PUBLIC_EVENT_ARCHIVE_ITEM_LIMIT);

  const learningSession = sessions.find((session) => session.purpose === 'system_design_learning');
  const scheduleSession = (event.schedule ?? []).find((item) => isSystemDesignSessionItem(item));
  const recapQuestions = learningSession && isSystemDesignArchived(event)
    ? await getQuestionsBySession(learningSession.id)
    : [];

  return {
    event: toPublicArchiveEvent(event),
    talks: archiveItems,
    archive_items: archiveItems,
    feedback: {
      available,
      closes_at: feedbackWindow?.closes_at ?? null,
      public_url: available ? `${publicAppOrigin(c)}/feedback/${eventId}` : null,
    },
    system_design_recap: scheduleSession && isSystemDesignArchived(event) ? {
      title: systemDesignDisplayTitle(scheduleSession),
      facilitators: scheduleSession.facilitators ?? (scheduleSession.lead ? scheduleSession.lead.split(',').map((name) => name.trim()).filter(Boolean) : []),
      docs_url: findSystemDesignSource([scheduleSession])?.url ?? null,
      description: scheduleSession.description ?? null,
      questions: recapQuestions.map((question) => ({
        question_text: question.question_text,
        options: question.options,
        correct_index: question.correct_index,
        explanation: question.explanation ?? null,
        difficulty: question.difficulty ?? 'intermediate',
        category: question.category ?? null,
      })),
    } : null,
  };
}

async function publicSystemDesignRecapPayload(eventId: string, c: Context) {
  const event = await getEventById(eventId, c);

  if (!event || !event.publish_to_website || event.publication_status === 'draft' || !isSystemDesignArchived(event)) return null;
  const scheduleSession = (event.schedule ?? []).find((item) => isSystemDesignSessionItem(item));
  const learningSession = (await getQuizSessionsByEvent(event.id)).find((session) => session.purpose === 'system_design_learning');

  if (!scheduleSession || !learningSession) return null;
  const questions = await getQuestionsBySession(learningSession.id);

  return {
    event: { id: event.id, name: event.name, event_date: event.event_date },
    title: systemDesignDisplayTitle(scheduleSession),
    facilitators: scheduleSession.facilitators ?? (scheduleSession.lead ? scheduleSession.lead.split(',').map((name) => name.trim()).filter(Boolean) : []),
    docs_url: findSystemDesignSource([scheduleSession])?.url ?? null,
    description: scheduleSession.description ?? null,
    questions: questions.map((question) => ({ question_text: question.question_text, options: question.options, correct_index: question.correct_index, explanation: question.explanation ?? null, difficulty: question.difficulty ?? 'intermediate', category: question.category ?? null })),
  };
}

async function publicHomePayload(c: Context): Promise<PublicHomeResponse> {
  const [events, talks] = await Promise.all([getAllEvents(c), getAllTalks()]);
  const publicEvents = events.filter((event) => Boolean(event.publish_to_website));
  const archiveEvents = publicEvents.filter(isPublicArchiveEvent);
  const eventById = new Map(publicEvents.map((event) => [event.id, event]));
  const recentTalks = talks
    .filter((talk) => talk.status === 'published')
    .flatMap((talk) => {
      const event = eventById.get(talk.event_id);

      return event ? [toPublicArchiveTalk(talk, event)] : [];
    })
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    .slice(0, 4);
  const cfpEvent = publicEvents.find((event) => event.status === 'cfp_open') ?? null;

  return {
    completed_events_count: archiveEvents.length,
    published_talks_count: talks.filter((talk) => talk.status === 'published' && eventById.has(talk.event_id)).length,
    recent_talks: recentTalks,
    // Attendance records contain personal data and are intentionally excluded
    // from every public contract. Keep the field empty for additive consumer
    // compatibility while the public website keeps attendance aggregates separate.
    regulars: [],
    cfp_event: cfpEvent ? { id: cfpEvent.id, name: cfpEvent.name } : null,
  };
}

async function buildPublicMeetups(origin: string, c?: Context) {
  const [events, talks] = await Promise.all([getAllEvents(c), getAllTalks()]);

  return events
    .filter((event) => event.ownership !== 'external' && (event.publish_to_website ?? event.status !== 'draft'))
    .map((event) => toPublicMeetup(event, talks.filter((talk) => talk.event_id === event.id), origin))
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime())
    .slice(0, PUBLIC_EVENT_COLLECTION_LIMIT);
}

async function buildPublicEvents(c?: Context): Promise<PublicEvent[]> {
  return (await getAllEvents(c))
    .filter((event) => (
      event.publication_status === 'published'
      || (event.publication_status === undefined && event.publish_to_website === true)
    ))
    .filter((event) => event.ownership !== 'external' || event.moderation_status === 'approved')
    .map((event) => ({
      id: event.id,
      slug: event.slug ?? event.id,
      title: event.name,
      summary: event.description ?? '',
      ownership: event.ownership ?? 'devcongress',
      series: event.series_type ?? null,
      format: event.format ?? 'meetup',
      source: event.submission_source ?? 'internal',
      moderation_status: event.moderation_status ?? null,
      publication_status: event.publication_status ?? 'published',
      classification: event.ownership === 'external' ? 'community' as const : 'official' as const,
      starts_at: event.event_date,
      ends_at: event.end_date ?? event.event_date,
      timezone: event.timezone ?? 'Africa/Accra',
      location_type: event.location_type ?? (event.stream_url ? 'online' : 'in_person'),
      venue_name: event.location?.name ?? null,
      venue_address: event.venue_address ?? event.location?.label ?? null,
      online_url: safePublicResourceUrl(event.online_url),
      stream_url: safeHttpUrl(event.stream_url),
      embed_stream: event.embed_stream ?? false,
      registration_url: safeWebsiteUrl(event.registration_url),
      primary_action: projectNightPrimaryAction(event.name),
      organizer_name: event.organizer_name ?? 'DevCongress',
      organizer_website: safeHttpUrl(event.organizer_url),
      cover_url: publicEventCoverUrl(event.cover),
      updated_at: event.updated_at,
    }))
    .sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime());
}

async function publicEventPreviewMeetups(c: Context): Promise<PublicMeetup[]> {
  const supabasePreview = await getSupabasePublicEventPreviewMeetups(publicAppOrigin(c), c);

  if (supabasePreview) return supabasePreview;

  const [events, talks] = await Promise.all([getAllEvents(c), getAllTalks()]);

  return events
    .filter((event) => (
      event.publication_status === 'published'
      || (event.publication_status === undefined && event.publish_to_website === true)
    ))
    .filter((event) => event.ownership !== 'external' || event.moderation_status === 'approved')
    .map((event) => toPublicMeetup(event, talks.filter((talk) => talk.event_id === event.id), publicAppOrigin(c)))
    .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime())
    .slice(0, PUBLIC_EVENT_COLLECTION_LIMIT);
}

async function publicEventsForApi(c: Context): Promise<PublicEvent[]> {
  const includePublicSubmissions = publicEventSubmissionsPublicDiscoveryEnabled(
    envValue('PUBLIC_EVENT_SUBMISSIONS_PUBLIC_DISCOVERY_ENABLED', c),
  );
  const events = await getSupabasePublicEvents(c, { includePublicSubmissions }) ?? await buildPublicEvents(c);

  return (includePublicSubmissions
    ? events
    : events.filter((event) => event.source !== 'public_submission'))
    .slice(0, PUBLIC_EVENT_COLLECTION_LIMIT);
}

async function publicMeetupsForApi(c: Context): Promise<PublicMeetup[]> {
  return (await getSupabasePublicMeetups(publicAppOrigin(c), c)) ?? await buildPublicMeetups(publicAppOrigin(c), c);
}

function eventSubmissionManagementSignature(linkId: string, c: Context): string | null {
  const secret = secureSharedSecret(envValue('EVENT_SUBMISSION_MANAGEMENT_TOKEN_SECRET', c));

  if (!secret) return null;

  return crypto.createHmac('sha256', secret).update(linkId).digest('base64url');
}

function eventSubmissionManagementUrl(linkId: string, c: Context): string | null {
  const signature = eventSubmissionManagementSignature(linkId, c);

  if (!signature) return null;

  const url = new URL('/event-amendments', publicAppOrigin(c));

  url.hash = new URLSearchParams({ capability: `${linkId}.${signature}` }).toString();

  return url.toString();
}

function verifiedEventSubmissionManagementLink(raw: string, c: Context): string | null {
  const [linkId, signature, ...rest] = raw.split('.');

  if (!linkId || !signature || rest.length || !z.string().uuid().safeParse(linkId).success) return null;
  const expected = eventSubmissionManagementSignature(linkId, c);

  if (!expected || signature.length !== expected.length) return null;

  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? linkId : null;
}

function eventSubmissionManagementCapability(c: Context): string {
  const legacyPathCapability = c.req.param('capability')?.trim();

  if (legacyPathCapability) return legacyPathCapability;

  const authorization = c.req.header('authorization')?.trim() ?? '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  return match?.[1]?.trim() ?? '';
}

function publicRegistrationUrl(event: Event, c: Context): string {
  const key = event.slug?.trim() || event.id;

  return new URL(`/r/${encodeURIComponent(key)}`, publicRegistrationOrigin({
    requestOrigin: new URL(c.req.url).origin,
    configuredOrigin: envValue('PUBLIC_APP_URL', c) ?? envValue('PUBLIC_FRONTEND_ORIGIN', c),
    usesSharedEventStorage: isSupabaseRuntimeEnabled(c),
  })).toString();
}

function publicEventDetailsUrl(event: Event, c: Context): string {
  const url = new URL(publicRegistrationUrl(event, c));

  url.searchParams.set('view', 'details');

  return url.toString();
}

function publicWebsiteEventUrl(event: Event, c: Context): string {
  const websiteOrigin = safeHttpUrl(envValue('PUBLIC_WEBSITE_ORIGIN', c) ?? '') ?? 'https://devcongress.org';
  const key = event.slug?.trim() || event.id;

  return new URL(`/events/${encodeURIComponent(key)}`, websiteOrigin).toString();
}

function publicWebsiteEventReadinessUrl(event: Event, c: Context): string {
  const url = new URL(publicWebsiteEventUrl(event, c));

  url.searchParams.set('readiness', '1');

  return url.toString();
}

type EventWebsitePublication = {
  state: 'not_published' | 'pending' | 'published' | 'failed';
  url: string;
  http_status: number | null;
};

async function eventWebsitePublication(event: Event, c: Context): Promise<EventWebsitePublication> {
  const url = publicWebsiteEventUrl(event, c);

  if (event.publish_to_website === false || event.publication_status === 'draft') {
    return { state: 'not_published', url, http_status: null };
  }

  const availability = await checkPublicEventAvailability(publicWebsiteEventReadinessUrl(event, c));

  if (availability.available) return { state: 'published', url, http_status: availability.status };
  if (availability.status === 404) return { state: 'pending', url, http_status: availability.status };

  return { state: 'failed', url, http_status: availability.status };
}

function eventWebsitePublicationFromDispatch(
  event: Event,
  c: Context,
  available: boolean,
  status: number | null,
): EventWebsitePublication {
  const url = publicWebsiteEventUrl(event, c);

  if (available) return { state: 'published', url, http_status: status };
  if (status === 404) return { state: 'pending', url, http_status: status };

  return { state: 'failed', url, http_status: status };
}

async function eventSlackAnnouncementPermalink(
  announcement: EventSlackAnnouncement | null,
  c: Context,
): Promise<string | null> {
  const botToken = envValue('SLACK_EVENTS_BOT_TOKEN', c)?.trim();

  if (
    !botToken
    || announcement?.status !== 'sent'
    || !announcement.provider_channel_id
    || !announcement.provider_message_ts
  ) return null;

  try {
    return await getSlackMessagePermalink({
      botToken,
      channelId: announcement.provider_channel_id,
      messageTs: announcement.provider_message_ts,
    });
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'event_slack_announcement_permalink_failed',
      event_id: announcement.event_id,
      error_name: error instanceof SlackWebhookError ? error.name : safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return null;
  }
}

function slackEventCoverUrl(event: Event, _c: Context): string {
  // Slack fetches event-card images itself, so never point it at a local or
  // request-derived origin. Event media is served publicly from EMS.
  const eventAssetsOrigin = 'https://em.devcongress.org';
  const cover = safeWebsiteUrl(publicEventCoverUrl(event.cover));

  if (cover?.startsWith('https://')) return cover;
  if (cover?.startsWith('/') && !cover.startsWith('//')) {
    return absoluteAppUrl(eventAssetsOrigin, cover);
  }

  return absoluteAppUrl(eventAssetsOrigin, '/images/event-announcement-fallback.png');
}

function eventIsEligibleForSlackAnnouncement(event: Event): boolean {
  if (event.publish_to_website === false || event.publication_status === 'draft') return false;
  const endsAt = event.end_date ?? event.event_date;

  return Number.isFinite(new Date(endsAt).getTime()) && new Date(endsAt).getTime() >= Date.now();
}

function announcementSource(event: Event): 'organizer' | 'public submission' {
  return event.submission_source === 'public_submission' || Boolean(event.source_submission_id)
    ? 'public submission'
    : 'organizer';
}

type EventSlackDispatchResult = {
  announcement: EventSlackAnnouncement | null;
  dispatched: boolean;
  websiteReady: boolean;
  websiteStatus: number | null;
};

const SLACK_MESSAGE_EVENT_FIELDS = new Set([
  'name',
  'event_date',
  'end_date',
  'format',
  'location',
  'online_url',
  'cover',
  'slug',
]);

function eventSlackMessageInput(
  event: Event,
  c: Context,
  source: 'organizer' | 'public submission' = announcementSource(event),
) {
  return {
    eventName: event.name,
    eventDate: event.event_date,
    eventEndDate: event.end_date,
    eventFormat: event.format ?? 'meetup',
    location: event.location?.name ?? event.location?.label ?? event.online_url ?? 'Location to be announced',
    source,
    publicEventUrl: publicWebsiteEventUrl(event, c),
    coverImageUrl: slackEventCoverUrl(event, c),
  } as const;
}

function eventSlackDeliveryConfigured(c: Context): boolean {
  const webhookConfigured = Boolean(envValue('SLACK_EVENTS_CHANNEL_WEBHOOK_URL', c)?.trim());
  const editableConfigured = Boolean(
    envValue('SLACK_EVENTS_BOT_TOKEN', c)?.trim()
    && envValue('SLACK_EVENTS_CHANNEL_ID', c)?.trim(),
  );

  return webhookConfigured || editableConfigured;
}

async function syncSentEventSlackAnnouncement(event: Event, c: Context): Promise<void> {
  const botToken = envValue('SLACK_EVENTS_BOT_TOKEN', c)?.trim();

  if (!botToken) return;

  try {
    const announcement = await getEventSlackAnnouncement(event.id, c);

    if (
      announcement?.status !== 'sent'
      || !announcement.provider_channel_id
      || !announcement.provider_message_ts
    ) return;

    await updateEditableEventAddedToSlack({
      botToken,
      channelId: announcement.provider_channel_id,
      messageTs: announcement.provider_message_ts,
      ...eventSlackMessageInput(event, c),
    });
    await completeEventSlackAnnouncementUpdate(event.id, { succeeded: true }, c);
  } catch (error) {
    const errorMessage = error instanceof SlackWebhookError ? error.message : 'Slack message update failed.';

    await completeEventSlackAnnouncementUpdate(event.id, { succeeded: false, errorMessage }, c).catch(() => undefined);
    console.warn(JSON.stringify({
      event: 'event_slack_announcement_update_failed',
      event_id: event.id,
      error_name: error instanceof SlackWebhookError ? error.name : safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));
  }
}

async function notifyEventsChannel(
  event: Event,
  source: 'organizer' | 'public submission',
  c: Context,
  options: { allowRetry?: boolean } = {},
): Promise<EventSlackDispatchResult> {
  if (!eventIsEligibleForSlackAnnouncement(event)) {
    return {
      announcement: await getEventSlackAnnouncement(event.id, c),
      dispatched: false,
      websiteReady: true,
      websiteStatus: null,
    };
  }

  const webhookUrl = envValue('SLACK_EVENTS_CHANNEL_WEBHOOK_URL', c)?.trim();
  const botToken = envValue('SLACK_EVENTS_BOT_TOKEN', c)?.trim();
  const channelId = envValue('SLACK_EVENTS_CHANNEL_ID', c)?.trim();
  const editableDeliveryConfigured = Boolean(botToken && channelId);

  if (webhookUrl || editableDeliveryConfigured) {
    const websiteUrl = publicWebsiteEventUrl(event, c);
    const website = await checkPublicEventAvailability(publicWebsiteEventReadinessUrl(event, c));

    if (!website.available) {
      console.warn(JSON.stringify({
        event: 'event_added_slack_notification_waiting_for_website',
        event_id: event.id,
        source,
        website_url: websiteUrl,
        website_status: website.status,
        request_id: c.get('requestId') ?? null,
      }));

      return {
        announcement: await getEventSlackAnnouncement(event.id, c),
        dispatched: false,
        websiteReady: false,
        websiteStatus: website.status,
      };
    }
  }

  let claimed;

  try {
    claimed = await claimEventSlackAnnouncement(event.id, source, Boolean(options.allowRetry), c);
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'event_added_slack_notification_tracking_failed',
      event_id: event.id,
      source,
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return { announcement: null, dispatched: false, websiteReady: true, websiteStatus: null };
  }

  if (!claimed.should_send || !claimed.attempt_token) {
    return { announcement: claimed, dispatched: false, websiteReady: true, websiteStatus: null };
  }

  if (!webhookUrl && !editableDeliveryConfigured) {
    const announcement = await completeEventSlackAnnouncement(
      event.id,
      claimed.attempt_token,
      false,
      'Slack event-channel delivery is not configured.',
      null,
      c,
    );

    return { announcement, dispatched: false, websiteReady: true, websiteStatus: null };
  }

  try {
    const messageInput = eventSlackMessageInput(event, c, source);
    let providerReference = null;

    if (editableDeliveryConfigured && botToken && channelId) {
      providerReference = await sendEditableEventAddedToSlack({ botToken, channelId, ...messageInput });
    } else {
      await sendEventAddedToSlack({ webhookUrl: webhookUrl!, ...messageInput });
    }
    const announcement = await completeEventSlackAnnouncement(event.id, claimed.attempt_token, true, null, providerReference, c);

    return { announcement, dispatched: true, websiteReady: true, websiteStatus: null };
  } catch (error) {
    const errorMessage = error instanceof SlackWebhookError ? error.message : 'Slack notification failed.';
    let announcement: EventSlackAnnouncement | null = null;

    try {
      announcement = await completeEventSlackAnnouncement(event.id, claimed.attempt_token, false, errorMessage, null, c);
    } catch (completionError) {
      console.warn(JSON.stringify({
        event: 'event_added_slack_notification_completion_failed',
        event_id: event.id,
        error_name: safeErrorName(completionError),
        request_id: c.get('requestId') ?? null,
      }));
    }
    console.warn(JSON.stringify({
      event: 'event_added_slack_notification_failed',
      event_id: event.id,
      source,
      error_name: error instanceof SlackWebhookError ? error.name : 'Error',
      error: errorMessage,
      request_id: c.get('requestId') ?? null,
    }));

    return { announcement, dispatched: false, websiteReady: true, websiteStatus: null };
  }
}

async function retryEligibleEventSlackAnnouncements(c: Context) {
  if (!eventSlackDeliveryConfigured(c)) {
    return { checked: 0, sent: 0, waiting_for_website: 0, failed: 0 };
  }

  const events = await getAllEvents(c);
  let checked = 0;
  let sent = 0;
  let waitingForWebsite = 0;
  let failed = 0;

  for (const event of events) {
    if (!eventIsEligibleForSlackAnnouncement(event)) continue;
    const existing = await getEventSlackAnnouncement(event.id, c);

    if (existing?.status === 'sent' || existing?.status === 'failed') continue;

    checked += 1;
    const result = await notifyEventsChannel(event, announcementSource(event), c, {
      allowRetry: false,
    });

    if (!result.websiteReady) waitingForWebsite += 1;
    else if (result.dispatched) sent += 1;
    else if (result.announcement?.status === 'failed') failed += 1;
  }

  return { checked, sent, waiting_for_website: waitingForWebsite, failed };
}

function eventPageMonitorDashboardUrl(eventId: string, c: Context): string {
  return new URL(`/organizer-console/events/${encodeURIComponent(eventId)}/community`, publicAppOrigin(c)).toString();
}

async function eventPageMonitorOrganizerContact(event: Event, c: Context) {
  if (!event.source_submission_id) return null;
  try {
    return await getEventSubmissionOrganizerContact(event.source_submission_id, event.id, c);
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'event_page_monitor_organizer_contact_failed',
      event_id: event.id,
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return null;
  }
}

function monitorAlertDetail(monitor: EventPageMonitor): string {
  if (monitor.status === 'changed') {
    return monitor.differences.map((difference) => difference.field.replace(/_/g, ' ')).join(', ') || 'Page details changed';
  }

  return monitor.last_error || 'The source page needs review.';
}

async function alertEventPageMonitor(event: Event, monitor: EventPageMonitor, c: Context): Promise<EventPageMonitor> {
  const fingerprint = monitor.last_change_fingerprint;

  if (!fingerprint || monitor.last_alerted_fingerprint === fingerprint || monitor.status === 'warning' || monitor.status === 'unchanged' || monitor.status === 'pending') return monitor;
  const webhookUrl = envValue('SLACK_EVENT_SUBMISSION_WEBHOOK_URL', c)?.trim();

  if (!webhookUrl) return monitor;
  try {
    await sendEventPageMonitoringAlertToSlack({
      webhookUrl,
      eventTitle: event.name,
      status: monitor.status,
      detail: monitorAlertDetail(monitor),
      sourceUrl: monitor.source_url,
      dashboardUrl: eventPageMonitorDashboardUrl(event.id, c),
    });

    return saveEventPageMonitor(event.id, { last_alerted_fingerprint: fingerprint }, c);
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'event_page_monitor_slack_alert_failed',
      event_id: event.id,
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return monitor;
  }
}

async function checkEventPage(event: Event, c: Context): Promise<EventPageMonitor | null> {
  const current = await ensureEventPageMonitor(event, c);

  if (!current) return null;
  const checkedAt = new Date();
  const nextCheckAt = nextEventPageCheckAt(event.event_date, event.end_date, checkedAt);
  const inspection = await inspectEventPage(current.source_url);
  let saved: EventPageMonitor;

  if (inspection.ok && inspection.snapshot) {
    const differences = compareEventPageSnapshots(current.baseline, inspection.snapshot);
    const fingerprint = monitorDifferenceFingerprint(differences);

    saved = await saveEventPageMonitor(event.id, {
      status: differences.length > 0 ? 'changed' : 'unchanged',
      last_observed: inspection.snapshot,
      differences,
      consecutive_failures: 0,
      last_http_status: inspection.http_status,
      last_error: null,
      last_checked_at: checkedAt.toISOString(),
      next_check_at: nextCheckAt,
      last_change_fingerprint: fingerprint,
    }, c);
  } else {
    const failures = current.consecutive_failures + 1;
    const status = inspection.kind === 'unmonitorable' ? 'unmonitorable' : failures >= 2 ? 'unavailable' : 'warning';
    const retryAt = inspection.kind === 'unavailable'
      ? new Date(checkedAt.getTime() + (failures === 1 ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000)).toISOString()
      : nextCheckAt;
    const fingerprint = status === 'warning' ? null : monitorDifferenceFingerprint([{
      field: 'final_url', expected: current.source_url, observed: `${status}:${inspection.http_status ?? 'network'}:${inspection.error ?? ''}`,
    }]);

    saved = await saveEventPageMonitor(event.id, {
      status,
      differences: [],
      consecutive_failures: failures,
      last_http_status: inspection.http_status,
      last_error: inspection.error,
      last_checked_at: checkedAt.toISOString(),
      next_check_at: retryAt,
      last_change_fingerprint: fingerprint,
    }, c);
  }

  return alertEventPageMonitor(event, saved, c);
}

async function rebaselineApprovedAmendmentMonitor(submissionId: string, c: Context): Promise<void> {
  const eventId = await getApprovedEventIdForSubmission(submissionId, c);

  if (!eventId) return;
  const event = await getEventById(eventId, c);

  if (!event) return;
  await rebaselineEventPageMonitor(event, c);
}

async function dispatchApprovedAmendmentMonitorRebaseline(submissionId: string, c: Context): Promise<void> {
  const task = rebaselineApprovedAmendmentMonitor(submissionId, c).catch((error) => {
    console.warn(JSON.stringify({
      event: 'event_submission_amendment_monitor_rebaseline_failed',
      submission_id: submissionId,
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));
  });

  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}

async function checkDueEventPages(c: Context) {
  const events = await getAllEvents(c);

  for (const event of events) await ensureEventPageMonitor(event, c);
  const due = await listDueEventPageMonitors(8, c);
  let checked = 0;
  let changed = 0;
  let unavailable = 0;
  let failed = 0;

  for (const monitor of due) {
    const event = events.find((candidate) => candidate.id === monitor.event_id);

    if (!event) {
      await saveEventPageMonitor(monitor.event_id, { enabled: false, next_check_at: null }, c).catch(() => undefined);
      continue;
    }
    try {
      const result = await checkEventPage(event, c);

      if (!result) {
        await saveEventPageMonitor(event.id, { enabled: false, next_check_at: null }, c).catch(() => undefined);
        continue;
      }
      checked += 1;
      if (result.status === 'changed') changed += 1;
      if (result.status === 'unavailable' || result.status === 'unmonitorable') unavailable += 1;
    } catch (error) {
      failed += 1;
      console.warn(JSON.stringify({ event: 'event_page_monitor_check_failed', event_id: event.id, error_name: safeErrorName(error) }));
    }
  }

  return { checked, changed, unavailable, failed };
}

async function notifyEventSubmissionChannel(submission: EventSubmission, c: Context): Promise<void> {
  const webhookUrl = envValue('SLACK_EVENT_SUBMISSION_WEBHOOK_URL', c)?.trim();
  const config = slackModerationConfig((name) => envValue(name, c));

  if (!webhookUrl && !config) return;

  try {
    const input = {
      eventTitle: submission.title,
      summary: boundedSlackExcerpt(submission.summary),
      organizerName: submission.organizer_name,
      organizerEmail: submission.organizer_email,
      startsAt: submission.starts_at,
      format: submission.format,
      location: submission.venue_name ?? submission.online_url ?? 'Location to be announced',
      dashboardUrl: eventSubmissionDashboardUrl(submission.id, c),
      isTest: submission.is_test === true,
      coverImageUrl: submission.cover_url ?? 'https://em.devcongress.org/images/event-announcement-fallback.png',
    };

    if (config) await postSubmissionCard(c, config, submission.id, input);
    else if (webhookUrl) await sendEventSubmissionReceivedToSlack({ ...input, webhookUrl });
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'event_submission_slack_notification_failed',
      request_id: c.get('requestId') ?? null,
      submission_id: submission.id,
      error_name: safeErrorName(error),
    }));
  }
}

async function notifyEventSubmissionAmendmentChannel(
  management: EventSubmissionManagement,
  amendment: EventSubmissionAmendment,
  c: Context,
): Promise<void> {
  const webhookUrl = envValue('SLACK_EVENT_SUBMISSION_WEBHOOK_URL', c)?.trim();

  if (!webhookUrl) return;

  try {
    await sendEventSubmissionAmendmentToSlack({
      webhookUrl,
      eventTitle: management.submission.title,
      organizerName: management.submission.organizer_name,
      organizerEmail: management.submission.organizer_email,
      startsAt: amendment.starts_at,
      location: amendment.venue_name ?? (amendment.location_type === 'online' ? 'Online event' : 'Location to be announced'),
      dashboardUrl: eventSubmissionDashboardUrl(management.submission.id, c),
    });
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'event_submission_amendment_slack_notification_failed',
      request_id: c.get('requestId') ?? null,
      submission_id: management.submission.id,
      amendment_id: amendment.id,
      error_name: safeErrorName(error),
    }));
  }
}

function eventSubmissionDashboardUrl(submissionId: string, c: Context): string {
  const url = new URL('/organizer-console/events/submissions', publicAppOrigin(c));

  url.searchParams.set('submission', submissionId);

  return url.toString();
}

function publicOnlineUrl(event: Event): string | null {
  const published = event.publication_status === 'published'
    || (event.publication_status === undefined && event.publish_to_website === true);
  const range = eventDateRange({ eventDate: event.event_date, eventEndDate: event.end_date });

  if (!published || event.publish_to_website === false || event.status === 'draft' || (event.ownership === 'external' && event.moderation_status !== 'approved')) return null;
  if (!range || range.end.getTime() <= Date.now()) return null;
  if (event.location_type !== 'online' && event.location_type !== 'hybrid') return null;

  return safePublicResourceUrl(event.online_url);
}

function publicRegistrationLocation(event: Event): { name: string; url: string | null } {
  if (event.location_type === 'online') return { name: 'Online event', url: null };

  return {
    name: event.location?.label ?? event.location?.name ?? 'Location to be announced',
    url: event.location?.url ?? null,
  };
}

function publicRegistrationCalendarUrl(event: Event, c: Context): string {
  const key = event.slug?.trim() || event.id;

  return new URL(
    `/api/registration/events/${encodeURIComponent(key)}/calendar.ics`,
    publicAppOrigin(c),
  ).toString();
}

async function sendPendingRegistrationConfirmationEmails(
  event: Event,
  c: Context,
  options: {
    registrationId?: string;
    limit?: number;
    statuses?: Array<'pending' | 'failed'>;
    kinds?: Array<'confirmation' | 'promotion'>;
  } = {},
): Promise<{ configured: boolean; accepted: string[]; failed: string[] }> {
  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
  const emailFrom = EMAIL_SENDERS.events.from;
  const emailReplyTo = envValue('REGISTRATION_EMAIL_REPLY_TO', c)?.trim();

  if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success) {
    return { configured: false, accepted: [], failed: [] };
  }

  const pending = await getPendingRegistrationEmails(event.id, {
    limit: options.limit,
    registrationId: options.registrationId,
    statuses: options.statuses,
    kinds: options.kinds,
  }, c);

  if (pending.length === 0) {
    return { configured: true, accepted: [], failed: [] };
  }

  const emails = pending.map((delivery) => {
    const content = eventRegistrationConfirmationEmail({
      attendeeName: delivery.name,
      eventName: event.name,
      eventDate: event.event_date,
      eventEndDate: event.end_date,
      locationName: publicRegistrationLocation(event).name,
      locationUrl: publicRegistrationLocation(event).url,
      eventUrl: publicEventDetailsUrl(event, c),
      onlineUrl: publicOnlineUrl(event),
      calendarDownloadUrl: publicRegistrationCalendarUrl(event, c),
      status: delivery.registration_status,
      kind: delivery.kind,
    });

    return {
      from: emailFrom,
      to: [delivery.email],
      reply_to: emailReplyTo,
      ...content,
    };
  });
  const batchDigest = crypto.createHash('sha256')
    .update(pending.map((delivery) => delivery.idempotency_key).sort().join(':'))
    .digest('hex');

  try {
    const result = await sendResendEmailBatch({
      apiKey: resendApiKey,
      idempotencyKey: `registration-${batchDigest}`,
      emails,
    });

    await recordResendEmailHealth(c, result.quota);
    await Promise.all(pending.map((delivery, index) => updateRegistrationEmailDelivery(delivery.delivery_id, {
      status: 'accepted',
      provider_id: result.ids[index],
    }, c)));

    return {
      configured: true,
      accepted: pending.map((delivery) => delivery.registration_id),
      failed: [],
    };
  } catch (error) {
    const message = error instanceof ResendBatchError && error.status === 429
      ? 'Email provider daily quota reached; delivery will be retried.'
      : 'Email provider did not accept this delivery; it can be retried.';

    await Promise.all(pending.map((delivery) => updateRegistrationEmailDelivery(delivery.delivery_id, {
      status: 'failed',
      last_error: message,
    }, c)));
    console.warn(JSON.stringify({
      event: 'registration_confirmation_email_delayed',
      event_id: event.id,
      recipient_count: pending.length,
      provider_status: error instanceof ResendBatchError ? error.status : null,
    }));

    return {
      configured: true,
      accepted: [],
      failed: pending.map((delivery) => delivery.registration_id),
    };
  }
}

async function dispatchRegistrationConfirmationEmails(
  event: Event,
  c: Context,
  options: Parameters<typeof sendPendingRegistrationConfirmationEmails>[2],
): Promise<void> {
  const task = sendPendingRegistrationConfirmationEmails(event, c, options).catch((error) => {
    console.error(JSON.stringify({
      event: 'registration_confirmation_email_dispatch_failed',
      event_id: event.id,
      registration_id: options?.registrationId ?? null,
      error_name: safeErrorName(error),
    }));
  });

  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}

async function sendPendingEventSubmissionEmails(
  c: Context,
  options: {
    submissionId?: string;
    kinds?: EventSubmissionEmailKind[];
    statuses?: Array<'pending' | 'failed'>;
    limit?: number;
  } = {},
): Promise<{ configured: boolean; accepted: string[]; failed: string[]; failureMessage?: string }> {
  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();

  if (!resendApiKey) {
    return { configured: false, accepted: [], failed: [] };
  }

  const pending = await getPendingEventSubmissionEmails(options, c);

  if (pending.length === 0) {
    return { configured: true, accepted: [], failed: [] };
  }
  if (
    pending.some((delivery) => delivery.management_link_id && ['approved', 'amendment_approved', 'amendment_rejected'].includes(delivery.kind))
    && !envValue('EVENT_SUBMISSION_MANAGEMENT_TOKEN_SECRET', c)?.trim()
  ) {
    console.error(JSON.stringify({ event: 'event_submission_management_token_secret_missing', request_id: c.get('requestId') ?? null }));

    return { configured: false, accepted: [], failed: [] };
  }

  const websiteOrigin = safeHttpUrl(envValue('PUBLIC_WEBSITE_ORIGIN', c) ?? '')
    ?? 'https://devcongress.org';
  const communityCalendarUrl = new URL('/events/', websiteOrigin).toString();
  const submissionUrl = new URL('/events/submit/', websiteOrigin).toString();
  const emails = pending.map((delivery) => ({
    from: EMAIL_SENDERS.events.from,
    to: [delivery.organizer_email],
    ...communityEventSubmissionEmail({
      kind: delivery.kind,
      organizerName: delivery.organizer_name,
      eventTitle: delivery.event_title,
      startsAt: delivery.starts_at,
      timezone: delivery.timezone,
      communityCalendarUrl,
      submissionUrl,
      registrationUrl: delivery.registration_url,
      rejectionCategory: delivery.rejection_category,
      organizerMessage: delivery.organizer_message,
      managementUrl: delivery.management_link_id ? eventSubmissionManagementUrl(delivery.management_link_id, c) : null,
      amendmentStartsAt: delivery.amendment_starts_at,
      amendmentTimezone: delivery.amendment_timezone,
    }),
  }));
  const batchDigest = crypto.createHash('sha256')
    .update(pending.map((delivery) => delivery.idempotency_key).sort().join(':'))
    .digest('hex');

  try {
    const result = await sendResendEmailBatch({
      apiKey: resendApiKey,
      idempotencyKey: `event-submission-${batchDigest}`,
      emails,
    });

    await recordResendEmailHealth(c, result.quota);
    await Promise.all(pending.map((delivery, index) => updateEventSubmissionEmailDelivery(
      delivery.delivery_id,
      { status: 'accepted', provider_id: result.ids[index] },
      c,
    )));

    return {
      configured: true,
      accepted: pending.map((delivery) => delivery.delivery_id),
      failed: [],
    };
  } catch (error) {
    const message = eventSubmissionEmailFailureMessage(error);

    await Promise.all(pending.map((delivery) => updateEventSubmissionEmailDelivery(
      delivery.delivery_id,
      { status: 'failed', last_error: message },
      c,
    )));
    console.warn(JSON.stringify({
      event: 'event_submission_email_delayed',
      submission_id: options.submissionId ?? null,
      email_kind: options.kinds?.length === 1 ? options.kinds[0] : 'batch',
      recipient_count: pending.length,
      provider_status: error instanceof ResendBatchError ? error.status : null,
    }));

    return {
      configured: true,
      accepted: [],
      failed: pending.map((delivery) => delivery.delivery_id),
      failureMessage: message,
    };
  }
}

function eventSubmissionEmailFailureMessage(error: unknown): string {
  if (!(error instanceof ResendBatchError)) {
    return 'Email provider could not be reached; delivery can be retried.';
  }

  if (error.status === 429) {
    return 'Email provider daily quota reached; delivery can be retried.';
  }

  if (error.status === 401 || error.status === 403) {
    return appendProviderDetail('Email provider credentials or sender configuration were rejected; delivery can be retried after configuration is fixed.', error);
  }

  if (error.status === 400 || error.status === 422) {
    return appendProviderDetail('Email provider rejected the message or recipient details; delivery can be retried after the details are corrected.', error);
  }

  if (error.status !== null && error.status >= 500) {
    return 'Email provider is temporarily unavailable; delivery can be retried.';
  }

  return appendProviderDetail('Email provider did not accept this delivery; it can be retried.', error);
}

function appendProviderDetail(message: string, error: ResendBatchError): string {
  return error.providerMessage ? `${message} Provider detail: ${error.providerMessage}` : message;
}

async function handleResendInboundWebhook(c: Context): Promise<globalThis.Response> {
  const rawBody = await c.req.text();
  const webhookSecret = envValue('RESEND_INBOUND_WEBHOOK_SECRET', c)?.trim();

  if (!webhookSecret) return c.json({ error: 'Inbound email webhook is not configured.' }, 503);

  const signatureValid = verifyResendWebhookSignature({
    rawBody,
    webhookId: c.req.header('svix-id') ?? null,
    timestamp: c.req.header('svix-timestamp') ?? null,
    signatures: c.req.header('svix-signature') ?? null,
    secret: webhookSecret,
  });

  if (!signatureValid) return c.json({ error: 'Invalid webhook signature.' }, 401);

  let payload: unknown;

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json({ error: 'Invalid webhook payload.' }, 400);
  }
  const parsedPayload = resendInboundWebhookSchema.safeParse(payload);

  if (!parsedPayload.success) return c.json({ error: 'Invalid webhook payload.' }, 400);
  if (parsedPayload.data.type !== 'email.received') return c.body(null, 204);

  const replyDomain = envValue('EVENT_SUBMISSION_REPLY_DOMAIN', c)?.trim();
  const replySecret = envValue('EVENT_SUBMISSION_REPLY_TOKEN_SECRET', c)?.trim();
  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();

  if (!replyDomain || !replySecret || !resendApiKey) {
    return c.json({ error: 'Inbound email processing is not configured.' }, 503);
  }

  const recipient = parsedPayload.data.data.to
    .map((address) => parseEventSubmissionReplyRecipient(address, replyDomain, replySecret))
    .find((value) => value !== null);

  if (!recipient) return c.body(null, 204);

  const receivedEmail = await retrieveResendReceivedEmail({
    apiKey: resendApiKey,
    emailId: parsedPayload.data.data.email_id,
  });
  const receivedAt = Number.isNaN(new Date(receivedEmail.created_at).getTime())
    ? new Date().toISOString()
    : new Date(receivedEmail.created_at).toISOString();
  const bodyText = (receivedEmail.text?.trim() || (receivedEmail.html ? htmlToPlainText(receivedEmail.html) : '')).slice(0, 100_000);
  const result = await insertEventSubmissionReply({
    submission_id: recipient.submissionId,
    webhook_event_id: c.req.header('svix-id')!,
    resend_email_id: receivedEmail.id,
    sender_email: receivedEmail.from,
    subject: receivedEmail.subject,
    body_text: bodyText,
    received_at: receivedAt,
    attachments: receivedEmail.attachments.slice(0, 20),
  }, c);

  if (!result.created) return c.body(null, 204);

  const slackWebhookUrl = envValue('SLACK_EVENT_SUBMISSION_WEBHOOK_URL', c)?.trim();

  if (!slackWebhookUrl) return c.body(null, 204);

  try {
    await sendEventSubmissionReplyToSlack({
      webhookUrl: slackWebhookUrl,
      eventTitle: receivedEmail.subject || 'Community event submission',
      senderEmail: receivedEmail.from,
      subject: receivedEmail.subject,
      bodyExcerpt: boundedSlackExcerpt(bodyText),
      receivedAt,
      dashboardUrl: eventSubmissionDashboardUrl(recipient.submissionId, c),
    });
    await updateEventSubmissionReplySlackStatus(result.reply.id, { status: 'sent' }, c);
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'event_submission_reply_slack_notification_failed',
      request_id: c.get('requestId') ?? null,
      submission_id: recipient.submissionId,
      error_name: safeErrorName(error),
    }));
    try {
      await updateEventSubmissionReplySlackStatus(result.reply.id, {
        status: 'failed',
        error: error instanceof SlackWebhookError ? error.message : 'Slack notification failed.',
      }, c);
    } catch (statusError) {
      console.warn(JSON.stringify({
        event: 'event_submission_reply_status_update_failed',
        request_id: c.get('requestId') ?? null,
        submission_id: recipient.submissionId,
        error_name: safeErrorName(statusError),
      }));
    }
  }

  return c.body(null, 204);
}

async function dispatchEventSubmissionEmails(
  c: Context,
  options: Parameters<typeof sendPendingEventSubmissionEmails>[1],
): Promise<void> {
  const task = sendPendingEventSubmissionEmails(c, options).catch((error) => {
    console.error(JSON.stringify({
      event: 'event_submission_email_dispatch_failed',
      submission_id: options?.submissionId ?? null,
      error_name: safeErrorName(error),
    }));
  });

  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}

async function sendPendingSpeakerRejectionEmails(
  c: Context,
  options: {
    submissionId?: string;
    statuses?: Array<'pending' | 'failed'>;
    limit?: number;
  } = {},
): Promise<{ configured: boolean; accepted: string[]; failed: string[] }> {
  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
  const emailReplyTo = envValue('SPEAKER_EMAIL_REPLY_TO', c)?.trim();

  if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success) {
    return { configured: false, accepted: [], failed: [] };
  }

  const pending = await getPendingSpeakerRejectionEmails(options);
  const accepted: string[] = [];
  const failed: string[] = [];

  for (const submission of pending) {
    const event = await getEventById(submission.event_id, c);

    if (!event) {
      await updateSpeakerDecisionEmailDelivery(submission.id, {
        status: 'failed',
        lastError: 'The proposal event could not be loaded; delivery will be retried.',
      });
      failed.push(submission.id);
      continue;
    }

    const content = speakerProposalRejectionEmail({
      eventName: event.name,
      speakerName: submission.speaker_name,
      talkTitle: submission.title,
    });
    const idempotencyKey = submission.decision_email_idempotency_key ?? `speaker-rejected-${submission.id}`;

    await updateSpeakerDecisionEmailDelivery(submission.id, { status: 'pending' });

    try {
      const result = await sendResendEmailBatch({
        apiKey: resendApiKey,
        idempotencyKey,
        emails: [{
          from: EMAIL_SENDERS.speakers.from,
          to: [submission.speaker_email],
          reply_to: emailReplyTo,
          ...content,
        }],
      });

      await recordResendEmailHealth(c, result.quota);
      await updateSpeakerDecisionEmailDelivery(submission.id, {
        status: 'accepted',
        providerId: result.ids[0] ?? null,
      });
      accepted.push(submission.id);
    } catch (error) {
      await updateSpeakerDecisionEmailDelivery(submission.id, {
        status: 'failed',
        lastError: eventSubmissionEmailFailureMessage(error),
      });
      failed.push(submission.id);
      console.warn(JSON.stringify({
        event: 'speaker_rejection_email_delayed',
        submission_id: submission.id,
        provider_status: error instanceof ResendBatchError ? error.status : null,
      }));
    }
  }

  return { configured: true, accepted, failed };
}

async function dispatchSpeakerRejectionEmails(
  c: Context,
  options: Parameters<typeof sendPendingSpeakerRejectionEmails>[1],
): Promise<void> {
  const task = sendPendingSpeakerRejectionEmails(c, options).catch((error) => {
    console.error(JSON.stringify({
      event: 'speaker_rejection_email_dispatch_failed',
      submission_id: options?.submissionId ?? null,
      error_name: safeErrorName(error),
    }));
  });

  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}

function selectedSpeakerEmailIdempotencyKey(eventId: string, linkId: string): string {
  return `speaker-selected-${crypto.createHash('sha256').update(`${eventId}:${linkId}`).digest('hex')}`;
}

async function sendPendingSelectedSpeakerEmails(
  c: Context,
  options: {
    eventId?: string;
    submissionId?: string;
    statuses?: Array<'pending' | 'failed'>;
    limit?: number;
  } = {},
): Promise<{ configured: boolean; accepted: string[]; failed: string[] }> {
  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
  const emailReplyTo = envValue('SPEAKER_EMAIL_REPLY_TO', c)?.trim();
  const secret = envValue('SPEAKER_INTAKE_LINK_TOKEN_SECRET', c);

  if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success || !secureSharedSecret(secret)) {
    return { configured: false, accepted: [], failed: [] };
  }

  const allowedStatuses = new Set(options.statuses ?? ['pending', 'failed']);
  const events = options.eventId
    ? [await getEventById(options.eventId, c)].filter((event): event is Event => Boolean(event))
    : await getAllEvents(c);
  const accepted: string[] = [];
  const failed: string[] = [];
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));

  for (const event of events) {
    if (accepted.length + failed.length >= limit) break;
    const [submissions, links] = await Promise.all([
      getSpeakerSubmissionsByEvent(event.id),
      getSpeakerIntakeLinksByEvent(event.id),
    ]);
    const linksById = new Map(links.map((link) => [link.id, link]));

    for (const submission of submissions) {
      if (accepted.length + failed.length >= limit) break;
      if (
        submission.status !== 'selected'
        || submission.selected_talk_id
        || (options.submissionId && submission.id !== options.submissionId)
        || !submission.selected_intake_link_id
      ) continue;
      const link = linksById.get(submission.selected_intake_link_id);

      if (
        !link
        || link.purpose !== 'selected_speaker_confirmation'
        || !link.email_status
        || !allowedStatuses.has(link.email_status)
        || link.used_at
        || speakerIntakeLinkExpired(link)
      ) continue;

      const idempotencyKey = link.email_idempotency_key ?? selectedSpeakerEmailIdempotencyKey(event.id, link.id);
      const shortUrl = selectedSpeakerShortUrlForLink(link, c);

      if (!shortUrl) {
        await updateSpeakerIntakeLinkEmailDeliveries(event.id, [{
          id: link.id,
          status: 'failed',
          idempotency_key: idempotencyKey,
          error: 'The selected-speaker link could not be prepared.',
        }]);
        failed.push(submission.id);
        continue;
      }
      const content = selectedSpeakerConfirmationEmail({
        eventName: event.name,
        speakerName: submission.speaker_name,
        talkTitle: submission.title,
        privateUrl: shortUrl,
        expiresAt: link.expires_at,
        slidesUpdateDeadline: new Date(eventEndOfDayMs(event)).toISOString(),
        slidesUpdateEventDay: eventDayLabel(event),
      });

      await updateSpeakerIntakeLinkEmailDeliveries(event.id, [{
        id: link.id,
        status: 'pending',
        idempotency_key: idempotencyKey,
      }]);
      try {
        const result = await sendResendEmailBatch({
          apiKey: resendApiKey,
          idempotencyKey,
          emails: [{
            from: EMAIL_SENDERS.speakers.from,
            to: [submission.speaker_email],
            reply_to: emailReplyTo,
            ...content,
          }],
        });

        try {
          await recordResendEmailHealth(c, result.quota);
        } catch (error) {
          console.warn(JSON.stringify({ event: 'selected_speaker_email_health_record_failed', submission_id: submission.id, error_name: safeErrorName(error) }));
        }
        await updateSpeakerIntakeLinkEmailDeliveries(event.id, [{
          id: link.id,
          status: 'accepted',
          provider_id: result.ids[0] ?? null,
          idempotency_key: idempotencyKey,
        }]);
        accepted.push(submission.id);
      } catch (error) {
        await updateSpeakerIntakeLinkEmailDeliveries(event.id, [{
          id: link.id,
          status: 'failed',
          idempotency_key: idempotencyKey,
          error: eventSubmissionEmailFailureMessage(error),
        }]);
        failed.push(submission.id);
        console.warn(JSON.stringify({
          event: 'selected_speaker_email_delayed',
          submission_id: submission.id,
          provider_status: error instanceof ResendBatchError ? error.status : null,
        }));
      }
    }
  }

  return { configured: true, accepted, failed };
}

async function dispatchSelectedSpeakerEmails(
  c: Context,
  options: Parameters<typeof sendPendingSelectedSpeakerEmails>[1],
): Promise<void> {
  const task = sendPendingSelectedSpeakerEmails(c, options).catch((error) => {
    console.error(JSON.stringify({
      event: 'selected_speaker_email_dispatch_failed',
      submission_id: options?.submissionId ?? null,
      error_name: safeErrorName(error),
    }));
  });

  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}

/**
 * Adapts request-scoped infrastructure to the community-submission lifecycle.
 * Hono validation/authentication stays in the routes; related state transitions,
 * audit descriptors, and delivery intent stay together in the lifecycle.
 */
function eventSubmissionLifecycleForRequest(c: Context, slackActor?: { email: string; role: 'owner' | 'organizer' | null; slackUserId: string; teamId: string; channelId: string; reviewedVia: 'slack_ems' | 'slack_only' }) {
  return createEventSubmissionRequestAdapter(c, {
    slackActor,
    audit: (event) => slackActor ? Promise.resolve() : auditAdminAction(c, event),
    queueEmail: ({ submissionId, kind }) => dispatchEventSubmissionEmails(c, {
      submissionId,
      kinds: [kind],
      statuses: ['pending', 'failed'],
      limit: 1,
    }),
    findEvent: async (eventId) => (await getEventById(eventId, c)) ?? null,
    announcePublished: async (event) => {
      await notifyEventsChannel(event, 'public submission', c);
    },
    notifyAmendmentSubmitted: async ({ management, amendment }) => {
      await notifyEventSubmissionAmendmentChannel(management, amendment, c);
    },
    rebaselineApprovedEventMonitor: async ({ submissionId }) => {
      await dispatchApprovedAmendmentMonitorRebaseline(submissionId, c);
    },
    syncApprovedEventAnnouncement: async ({ submissionId }) => {
      const eventId = await getApprovedEventIdForSubmission(submissionId, c);
      const event = eventId ? await getEventById(eventId, c) : null;

      if (event) await syncSentEventSlackAnnouncement(event, c);
    },
  });
}

function operationsReadModelForRequest(c: Context) {
  return createOperationsReadModel({
    async listAudit(filters) {
      let query = getSupabaseAdminClient(c)
        .from('admin_audit_log')
        .select('id, actor_email, actor_role, action, target_type, target_id, metadata, ip_address, user_agent, request_method, request_path, created_at')
        .order('created_at', { ascending: false })
        .limit(filters.limit);

      if (filters.actor) query = query.ilike('actor_email', `%${filters.actor}%`);
      if (filters.action) query = query.eq('action', filters.action);
      if (filters.targetType) query = query.eq('target_type', filters.targetType);
      const { data, error } = await query;

      if (error) throw new OperationsReadModelError('Unable to load audit log.');

      return data ?? [];
    },
    emailHealth: () => getEmailDeliveryHealth(c),
    emailOutbox: () => getEmailOutboxSummary(c),
    recentEmailDeliveries: async () => (await getRecentEmailDeliveries(c)) ?? [],
    recentEventBlasts: (limit) => getRecentEventBlasts(limit, c),
    blastCapacity: ({ health, outbox }) => assessBlastCapacity({
      recipientCount: 0,
      health,
      outbox,
      protectedReserve: blastTransactionalReserve(envValue('RESEND_BLAST_TRANSACTIONAL_RESERVE', c)),
    }),
  });
}

function feedbackActivityLabelKey(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function feedbackScheduleActivityLabel(item: PublicMeetupScheduleItem): string {
  const title = item.title.trim();
  const lead = item.lead?.trim();

  if (!lead || title.toLowerCase().includes(lead.toLowerCase())) {
    return title;
  }

  return `${title} by ${lead}`;
}

function isFeedbackScheduleActivity(item: PublicMeetupScheduleItem): boolean {
  const title = item.title.trim();

  if (!title) return false;
  if (item.type === 'break' || item.type === 'networking') return false;
  if (/^welcome\b/i.test(title)) return false;

  return true;
}

function feedbackActivityLabelsForEvent(event: Event, eventTalks: Talk[]): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();

  function addLabel(label: string) {
    const normalized = label.trim();
    const key = feedbackActivityLabelKey(normalized);

    if (!normalized || seen.has(key)) return;
    seen.add(key);
    labels.push(normalized);
  }

  for (const talk of eventTalks) {
    addLabel(`${talk.title} by ${talk.speaker_name}`);
  }

  for (const item of event.schedule ?? []) {
    if (isFeedbackScheduleActivity(item)) {
      addLabel(feedbackScheduleActivityLabel(item));
    }
  }

  return labels;
}

function isDefaultFeedbackCampaign(campaign: FeedbackCampaign): boolean {
  if (campaign.status !== 'draft') return false;
  if (campaign.title !== 'How was the meetup?') return false;
  if (campaign.intro !== 'Tell us what landed, what dragged, and what should change next month.') return false;

  const labels = campaign.questions.map((question) => question.label);

  return labels.length === 4
    && labels.includes('How would you rate today\'s event?')
    && labels.includes('Which talk or session was most useful?')
    && labels.includes('Would you attend the next DevCongress community event?')
    && labels.includes('Other comments');
}

function feedbackQuestionsFromActivityLabels(labels: string[]): FeedbackQuestion[] {
  return [
    ...labels.map((label, index) => ({
      id: generateId(),
      type: 'rating' as const,
      label,
      required: true,
      options: [],
      order_index: index,
    })),
    {
      id: generateId(),
      type: 'yes_no' as const,
      label: 'Would you attend another DevCongress meetup like this?',
      required: false,
      options: [],
      order_index: labels.length,
    },
    {
      id: generateId(),
      type: 'text' as const,
      label: 'Other comments',
      required: false,
      options: [],
      order_index: labels.length + 1,
    },
  ];
}

async function hydrateDefaultFeedbackCampaignFromEvent(event: Event, campaign: FeedbackCampaign, eventTalks: Talk[], c?: Context): Promise<FeedbackCampaign> {
  if (!isDefaultFeedbackCampaign(campaign)) return campaign;

  const labels = feedbackActivityLabelsForEvent(event, eventTalks);

  if (labels.length === 0) return campaign;

  return updateFeedbackCampaignStore(event.id, {
    title: `How was ${event.name}?`,
    intro: 'For sessions you attended, rate 1 (extremely unsatisfied) to 5 (extremely satisfied). Choose Did not attend for anything you missed.',
    questions: feedbackQuestionsFromActivityLabels(labels),
  }, c);
}

function normalizeEventFeedbackResponseToken(input: unknown): string | null {
  if (typeof input !== 'string') return null;

  const token = input.trim();

  if (token.length < EVENT_FEEDBACK_TOKEN_MIN_CHARS || token.length > EVENT_FEEDBACK_TOKEN_MAX_CHARS) {
    return null;
  }

  return token;
}

async function hashEventFeedbackResponseToken(eventId: string, token: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`event-feedback:${eventId}:${token}`),
  );

  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function hasSupabaseFeedbackResponseToken(
  c: Context,
  eventId: string,
  campaignId: string,
  responseTokenHash: string,
): Promise<boolean> {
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

function normalizeFeedbackQuestions(input: unknown): FeedbackQuestion[] {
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

function normalizeFeedbackSubmissionAnswers(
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

function extractGoogleSlidesPresentationId(input: string): string | null {
  if (!URL.canParse(input)) return null;

  const url = new URL(input);

  if (url.hostname !== 'docs.google.com') return null;

  const match = url.pathname.match(/\/presentation\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/);

  return match?.[1] ?? null;
}

function googleSlidesExportUrl(input: string): string | null {
  const presentationId = extractGoogleSlidesPresentationId(input);

  if (!presentationId) return null;

  return `https://docs.google.com/presentation/d/${presentationId}/export/txt`;
}

function googleDocumentExportUrl(input: string): string | null {
  if (!URL.canParse(input)) return null;
  const url = new URL(input);

  if (url.hostname !== 'docs.google.com') return null;
  const match = url.pathname.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);

  return match?.[1] ? `https://docs.google.com/document/d/${match[1]}/export?format=txt` : null;
}

function normalizeSlideText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function slideTextLines(text: string): string[] {
  return normalizeSlideText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function isLikelyPresenterLine(line: string): boolean {
  const lower = line.toLowerCase();

  return lower.includes('@') || lower.includes('linkedin') || lower.includes('twitter') || lower.includes('everywhere');
}

function titleCandidateScore(line: string, frequency: number): number {
  const wordCount = line.split(/\s+/).length;
  const hasTerminalPunctuation = /[.?!:]$/.test(line);
  const isAllCaps = line === line.toUpperCase();
  let score = frequency * 20 + Math.min(wordCount, 10) * 4 + Math.min(line.length, 90) / 6;

  if (isLikelyPresenterLine(line)) score -= 30;
  if (/^\d+$/.test(line)) score -= 40;
  if (hasTerminalPunctuation) score -= 8;
  if (isAllCaps) score -= 6;
  if (wordCount < 3) score -= 12;

  return score;
}

function inferSlidesTitle(lines: string[], fallbackTitle?: string): string {
  const frequencies = new Map<string, number>();

  for (const line of lines) {
    frequencies.set(line, (frequencies.get(line) ?? 0) + 1);
  }

  const best = [...frequencies.entries()]
    .map(([line, frequency]) => ({ line, score: titleCandidateScore(line, frequency) }))
    .sort((a, b) => b.score - a.score)[0];

  return best?.line ?? fallbackTitle?.trim() ?? 'Monthly system design scenario';
}

function summarizeList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;

  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function cleanSummaryLine(line: string): string {
  return line
    .replace(/\s+/g, ' ')
    .replace(/\bIts\b/g, "It's")
    .trim()
    .replace(/[.?!:;,]+$/, '');
}

function inferSlidesSummary(text: string, title: string, lead?: string): string {
  const lines = slideTextLines(text);
  const normalizedTitle = title.trim().toLowerCase();
  const uniqueLines = [...new Set(lines)];
  const contentLines = uniqueLines.filter((line) => {
    if (/^\d+$/.test(line)) return false;
    if (line.toLowerCase() === normalizedTitle) return false;
    if (isLikelyPresenterLine(line)) return false;

    return true;
  });

  const conceptLines = contentLines
    .filter((line) => line.length >= 18 && line.length <= 90 && !/[.?!]$/.test(line))
    .slice(0, 3)
    .map(cleanSummaryLine);
  const scenarioLine = contentLines
    .find((line) => line.length >= 70 && line.length <= 260);
  const facilitatorCopy = lead?.trim() ? ` It is facilitated by ${lead.trim()}.` : '';

  const parts = [`This month's system design session uses "${title}" as the prompt deck.${facilitatorCopy}`];

  if (conceptLines.length > 0) {
    parts.push(`The deck frames the room around ${summarizeList(conceptLines)}.`);
  }

  if (scenarioLine) {
    parts.push(`${cleanSummaryLine(scenarioLine)}.`);
  }

  if (parts.length === 1) {
    parts.push('Share the prompt deck with the room, then replace this draft after the meetup with the actual decisions, tradeoffs, and recap.');
  }

  return parts.join('\n\n');
}

async function readTextResponseWithLimit(response: globalThis.Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let receivedBytes = 0;
  let text = '';

  while (true) {
    const { done, value } = await reader.read();

    if (done) break;
    receivedBytes += value.byteLength;
    if (receivedBytes > maxBytes) {
      await reader.cancel();

      throw new Error('This Google Slides deck is too large to import safely.');
    }
    text += decoder.decode(value, { stream: true });
  }

  return text + decoder.decode();
}

async function fetchGoogleSlidesDraft(input: {
  promptUrl: string;
  fallbackTitle?: string;
  lead?: string;
}): Promise<{ title: string; content: string; summary: string; export_url: string }> {
  const exportUrl = googleSlidesExportUrl(input.promptUrl);

  if (!exportUrl) {
    throw new Error('Use a public Google Slides presentation link to generate a draft.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GOOGLE_SLIDES_FETCH_TIMEOUT_MS);
  const response = await fetch(exportUrl, {
    signal: controller.signal,
    headers: {
      Accept: 'text/plain, text/*;q=0.9, */*;q=0.1',
    },
  }).finally(() => clearTimeout(timeout));

  if (!response.ok) {
    throw new Error(response.status === 403
      ? 'This Google Slides deck is not publicly readable. Open sharing or use a public presentation link.'
      : 'Could not read this Google Slides deck.');
  }

  const contentLength = Number(response.headers.get('content-length'));

  if (Number.isFinite(contentLength) && contentLength > GOOGLE_SLIDES_MAX_TEXT_CHARS) {
    throw new Error('This Google Slides deck is too large to import safely.');
  }

  const rawText = await readTextResponseWithLimit(response, GOOGLE_SLIDES_MAX_BYTES);

  if (rawText.length > GOOGLE_SLIDES_MAX_TEXT_CHARS) {
    throw new Error('This Google Slides deck is too large to import safely.');
  }
  const text = normalizeSlideText(rawText);

  if (!text) {
    throw new Error('Google Slides returned an empty deck export.');
  }

  const lines = slideTextLines(text);
  const title = inferSlidesTitle(lines, input.fallbackTitle);

  return {
    title,
    content: text,
    summary: inferSlidesSummary(text, title, input.lead),
    export_url: exportUrl,
  };
}

async function fetchSystemDesignSourceText(promptUrl: string, fallbackTitle?: string): Promise<{ title: string; content: string }> {
  if (googleSlidesExportUrl(promptUrl)) {
    const draft = await fetchGoogleSlidesDraft({ promptUrl, fallbackTitle });

    return { title: draft.title, content: draft.content };
  }
  const exportUrl = googleDocumentExportUrl(promptUrl);

  if (!exportUrl) throw new Error('Use a public Google Slides or Google Docs link for the System Design source.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GOOGLE_SLIDES_FETCH_TIMEOUT_MS);
  const response = await fetch(exportUrl, { signal: controller.signal, headers: { Accept: 'text/plain' } }).finally(() => clearTimeout(timeout));

  if (!response.ok) throw new Error(response.status === 403 ? 'This Google Doc is not publicly readable. Open sharing first.' : 'Could not read this Google Doc.');
  const content = normalizeSlideText(await readTextResponseWithLimit(response, GOOGLE_SLIDES_MAX_BYTES));

  if (!content) throw new Error('Google Docs returned an empty document export.');

  return { title: fallbackTitle?.trim() || 'System Design source', content };
}

function eventMonthKey(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 7);
  }

  return date.toISOString().slice(0, 7);
}

function eventMonthLabel(monthKey: string): string {
  const date = new Date(`${monthKey}-01T00:00:00.000Z`);

  if (Number.isNaN(date.getTime())) {
    return monthKey;
  }

  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function formatInsightPercent(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100);
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;

  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1));
}

function buildFeedbackInsights(
  campaign: FeedbackCampaign,
  submissions: Awaited<ReturnType<typeof getAllFeedbackSubmissions>>,
  talks: Talk[],
) {
  const questionsById = new Map(campaign.questions.map((question) => [question.id, question]));
  const talksById = new Map(talks.map((talk) => [talk.id, `${talk.title} · ${talk.speaker_name}`]));
  const ratings: number[] = [];
  const attendAgainValues: boolean[] = [];
  const talkCounts = new Map<string, number>();
  let commentCount = 0;
  let notAttendedCount = 0;

  for (const submission of submissions) {
    for (const answer of submission.answers) {
      const question = questionsById.get(answer.question_id);

      if (!question) continue;

      if (question.type === 'rating' && isEventFeedbackRating(answer.value)) {
        ratings.push(answer.value);
      }

      if (question.type === 'rating' && isEventFeedbackNotAttended(answer.value)) {
        notAttendedCount += 1;
      }

      if (question.type === 'yes_no' && typeof answer.value === 'boolean') {
        attendAgainValues.push(answer.value);
      }

      if (question.type === 'talk_select' && typeof answer.value === 'string' && answer.value.trim()) {
        talkCounts.set(answer.value, (talkCounts.get(answer.value) ?? 0) + 1);
      }

      if (question.type === 'text' && typeof answer.value === 'string' && answer.value.trim()) {
        commentCount += 1;
      }
    }
  }

  const topTalk = Array.from(talkCounts.entries()).sort((a, b) => b[1] - a[1])[0] ?? null;
  const attendAgainYesCount = attendAgainValues.filter(Boolean).length;

  return {
    average_rating: average(ratings),
    rating_count: ratings.length,
    not_attended_count: notAttendedCount,
    attend_again_percent: formatInsightPercent(attendAgainValues.length === 0 ? null : attendAgainYesCount / attendAgainValues.length),
    attend_again_count: attendAgainValues.length,
    top_talk_label: topTalk ? talksById.get(topTalk[0]) ?? topTalk[0] : null,
    top_talk_count: topTalk?.[1] ?? 0,
    comment_count: commentCount,
  };
}

function checklistProgress(items: EventChecklistItem[]) {
  const activeItems = items.filter((item) => !item.disabled_at);
  const completed = activeItems.filter((item) => item.completed).length;
  const total = activeItems.length;

  return {
    completed,
    total,
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
  };
}

function eventUpdatesForCompletedChecklistItem(item: EventChecklistItem): Partial<Omit<Event, 'id' | 'created_at'>> {
  if (item.label === 'Publish archive') {
    return {
      publish_to_website: true,
      status: 'completed',
    };
  }

  if (item.label === 'Open CFP' || item.label === 'Close CFP') {
    return {};
  }

  if (item.status_on_complete) {
    return { status: item.status_on_complete };
  }

  return {};
}

function supabaseProjectRef(c?: Context): string | null {
  const supabaseUrl = envValue('VITE_SUPABASE_URL', c);

  if (!supabaseUrl) return null;

  try {
    return new URL(supabaseUrl).hostname.split('.')[0] ?? null;
  } catch {
    return null;
  }
}

async function canReachSupabaseDocumentStore(c: Context): Promise<boolean> {
  if (!isSupabaseServerConfigured(c)) return false;

  const { error } = await getSupabaseAdminClient(c)
    .from('app_json_documents')
    .select('key')
    .limit(1);

  return !error;
}

app.get('/api/health/supabase', async (c) => {
  if (!isSupabaseServerConfigured(c)) {
    return c.json({
      ok: false,
      configured: false,
    }, 503);
  }

  const supabase = getSupabaseAdminClient(c);
  const checks = await Promise.all([
    supabase.from('feedback_testers').select('id').limit(1),
    supabase.from('feedback_submissions').select('id').limit(1),
  ]);
  const error = checks.find((check) => check.error)?.error;

  if (error) {
    console.error(JSON.stringify({
      event: 'supabase_health_check_failed',
      request_id: c.get('requestId') ?? null,
      error_code: error.code ?? null,
    }));

    return c.json({
      ok: false,
      configured: true,
    }, 500);
  }

  return c.json({
    ok: true,
    configured: true,
  });
});

app.get('/api/health/data-sources', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const supabaseConfigured = isSupabaseServerConfigured(c);
  const supabaseEnabled = isSupabaseRuntimeEnabled(c);
  const supabaseSource = supabaseConfigured ? 'supabase' : 'local-json';
  const documentStoreAvailable = await canReachSupabaseDocumentStore(c);
  const documentSource = documentStoreAvailable ? 'supabase-json' : 'local-json';

  return c.json({
    ok: true,
    supabase: {
      enabled: supabaseEnabled,
      configured: supabaseConfigured,
      project_ref: supabaseProjectRef(c),
      document_store_available: documentStoreAvailable,
    },
    security_configuration: {
      shared_secrets: {
        event_submission_management: sharedSecretStatus(envValue('EVENT_SUBMISSION_MANAGEMENT_TOKEN_SECRET', c)),
        event_submission_reply_routing: sharedSecretStatus(envValue('EVENT_SUBMISSION_REPLY_TOKEN_SECRET', c)),
        speaker_intake_links: sharedSecretStatus(envValue('SPEAKER_INTAKE_LINK_TOKEN_SECRET', c)),
        short_link_resolver: sharedSecretStatus(envValue('SHORT_LINK_RESOLVER_TOKEN', c)),
        slack_events_retry: sharedSecretStatus(envValue('SLACK_EVENTS_RETRY_SECRET', c)),
      },
    },
    sources: {
      community_events: supabaseSource,
      event_feedback_campaigns: supabaseSource,
      event_feedback_submissions: supabaseSource,
      route_feedback: supabaseConfigured ? 'supabase' : 'unavailable',
      talks: documentSource,
      speaker_intake_links: supabaseConfigured ? 'supabase' : 'local-json',
      speakers: documentSource,
      attendance_imports: documentSource,
      event_checklists: documentSource,
      quiz_sessions: documentSource,
      quiz_questions: documentSource,
      quiz_participants: supabaseSource,
      quiz_responses: documentSource,
      quiz_users: documentSource,
    },
  });
});

app.get('/api/health/supabase/community-events', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  if (!isSupabaseServerConfigured(c)) {
    return c.json({
      ok: false,
      configured: false,
    }, 503);
  }

  const { error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('id')
    .limit(1);

  if (error) {
    console.error(JSON.stringify({
      event: 'community_events_health_check_failed',
      request_id: c.get('requestId') ?? null,
      error_code: error.code ?? null,
    }));

    return c.json({
      ok: false,
      configured: true,
    }, 500);
  }

  return c.json({
    ok: true,
    configured: true,
  });
});

app.get('/api/health/supabase/storage', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  if (!isSupabaseServerConfigured(c)) {
    return c.json({
      ok: false,
      configured: false,
    }, 503);
  }

  const { error } = await getSupabaseAdminClient(c)
    .storage
    .getBucket('meetup-media');

  if (error) {
    console.error(JSON.stringify({
      event: 'storage_health_check_failed',
      request_id: c.get('requestId') ?? null,
      error_name: error.name ?? null,
    }));

    return c.json({
      ok: false,
      configured: true,
    }, 500);
  }

  return c.json({
    ok: true,
    configured: true,
  });
});

app.get('/api/health', (c) => {
  return c.json({ ok: true });
});

app.get('/api/auth/session', async (c) => {
  const session = await getAdminSession(c);

  if (!session.authenticated) {
    return c.json({
      authenticated: false,
      auth_mode: 'supabase',
      auth_configured: isSupabaseAdminAuthConfigured(c),
    });
  }

  return c.json({
    authenticated: true,
    auth_mode: session.mode,
    auth_configured: true,
    expires_at: session.expires_at,
    session_instance_id: session.session_instance_id,
    user: {
      id: session.user_id,
      email: session.email,
      display_name: session.display_name,
      role: session.role,
    },
  });
});

app.get('/api/feedback/testers', async (c) => {
  if (!isSupabaseServerConfigured(c)) {
    return c.json({ error: 'Feedback is not configured' }, 503);
  }

  const supabase = getSupabaseAdminClient(c);
  const { data, error } = await supabase
    .from('feedback_testers')
    .select('id, display_name')
    .eq('active', true)
    .order('sort_order', { ascending: true })
    .order('display_name', { ascending: true });

  if (error) {
    return internalErrorResponse(c, 'feedback_testers_load_failed', error, 'Unable to load feedback testers.');
  }

  return c.json(data ?? []);
});

app.post('/api/feedback', async (c) => {
  if (!isSupabaseServerConfigured(c)) {
    return c.json({ error: 'Feedback is not configured' }, 503);
  }

  const parsed = routeFeedbackSubmissionSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Please check your feedback and try again.' }, 400);
  }
  const body = parsed.data;
  const type = body.type as FeedbackKind;
  const message = body.message;
  let testerId = body.tester_id ?? null;
  let testerName = body.tester_name;

  const turnstileError = await requirePublicTurnstile(c, {
    token: body.turnstile_token,
    submittedAction: body.turnstile_action,
    expectedAction: ROUTE_FEEDBACK_TURNSTILE_ACTION,
  });

  if (turnstileError) return turnstileError;

  const clientKey = publicClientKey(c);
  const cooldownError = await enforcePublicRateLimit(c, {
    action: 'route_feedback_cooldown',
    clientKey,
    maxAttempts: 1,
    windowSeconds: 10 * 60,
  }, 'Feedback was recently received from this device. Please wait before sending another note.');

  if (cooldownError) return cooldownError;

  const dailyLimitError = await enforcePublicRateLimit(c, {
    action: 'route_feedback_daily',
    clientKey,
    maxAttempts: 3,
    windowSeconds: 24 * 60 * 60,
  }, 'This device has reached the feedback limit for today.');

  if (dailyLimitError) return dailyLimitError;

  const supabase = getSupabaseAdminClient(c);

  if (testerId) {
    const { data: tester, error } = await supabase
      .from('feedback_testers')
      .select('id, display_name')
      .eq('id', testerId)
      .eq('active', true)
      .maybeSingle();

    if (error) {
      return c.json({ error: 'Unable to verify the selected tester.' }, 500);
    }

    if (!tester) {
      return c.json({ error: 'Selected tester was not found' }, 400);
    }

    testerName = tester.display_name;
  } else {
    testerId = null;
  }

  if (!testerName) {
    return c.json({ error: 'Tester name is required' }, 400);
  }

  const { data, error } = await supabase
    .from('feedback_submissions')
    .insert({
      tester_id: testerId,
      tester_name: testerName,
      type,
      message,
      trigger_source: 'route_feedback',
      page_path: typeof body.page_path === 'string' ? body.page_path : null,
      user_agent: c.req.header('user-agent') ?? null,
      viewport_width: body.viewport_width ?? null,
      viewport_height: body.viewport_height ?? null,
    })
    .select('id')
    .single();

  if (error) {
    console.error(JSON.stringify({
      event: 'route_feedback_insert_failed',
      request_id: c.get('requestId') ?? null,
      error_code: error.code ?? null,
    }));

    return c.json({ error: 'Unable to save feedback. Please try again.' }, 500);
  }

  return c.json({ id: data.id }, 201);
});

app.get('/api/feedback/inbox', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  if (!isSupabaseServerConfigured(c)) {
    return c.json({ error: 'Feedback is not configured' }, 503);
  }

  const statusParam = c.req.query('status');
  const status = ROUTE_FEEDBACK_STATUSES.has(statusParam as FeedbackStatus) ? statusParam as FeedbackStatus : null;
  const limitParam = Number(c.req.query('limit') ?? 80);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 120) : 80;

  let query = getSupabaseAdminClient(c)
    .from('feedback_submissions')
    .select('id, tester_name, type, message, trigger_source, page_path, user_agent, viewport_width, viewport_height, status, admin_note, created_at, updated_at')
    .is('event_id', null)
    .is('archived_at', null)
    .or('trigger_source.eq.route_feedback,trigger_source.is.null')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (status) {
    query = query.eq('status', status);
  }

  const { data, error } = await query;

  if (error) {
    return c.json({ error: 'Unable to load feedback inbox' }, 500);
  }

  const rows = data ?? [];

  return c.json({
    submissions: rows,
    summary: {
      total: rows.length,
      new: rows.filter((item) => item.status === 'new').length,
      reviewing: rows.filter((item) => item.status === 'reviewing').length,
      done: rows.filter((item) => item.status === 'done').length,
      wont_fix: rows.filter((item) => item.status === 'wont_fix').length,
    },
  });
});

app.patch('/api/feedback/inbox/:feedbackId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  if (!isSupabaseServerConfigured(c)) {
    return c.json({ error: 'Feedback is not configured' }, 503);
  }

  const body = await c.req.json();
  const status = String(body.status ?? '') as FeedbackStatus;

  if (!ROUTE_FEEDBACK_STATUSES.has(status)) {
    return c.json({ error: 'Invalid feedback status' }, 400);
  }

  const { data, error } = await getSupabaseAdminClient(c)
    .from('feedback_submissions')
    .update({ status })
    .eq('id', c.req.param('feedbackId'))
    .is('event_id', null)
    .is('archived_at', null)
    .or('trigger_source.eq.route_feedback,trigger_source.is.null')
    .select('id, tester_name, type, message, trigger_source, page_path, user_agent, viewport_width, viewport_height, status, admin_note, created_at, updated_at')
    .maybeSingle();

  if (error) {
    return c.json({ error: 'Unable to update feedback status' }, 500);
  }

  if (!data) {
    return c.json({ error: 'Feedback item was not found' }, 404);
  }

  await auditAdminAction(c, {
    action: 'feedback.route.status_update',
    targetType: 'feedback_submission',
    targetId: data.id,
    metadata: { status },
  });

  return c.json(data);
});

app.post('/api/feedback/inbox/archive-resolved', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  if (!isSupabaseServerConfigured(c)) {
    return c.json({ error: 'Feedback is not configured' }, 503);
  }

  const supabase = getSupabaseAdminClient(c);
  const { data, error } = await supabase
    .from('feedback_submissions')
    .update({ archived_at: new Date().toISOString() })
    .is('event_id', null)
    .is('archived_at', null)
    .or('trigger_source.eq.route_feedback,trigger_source.is.null')
    .in('status', ['done', 'wont_fix'])
    .select('id');

  if (error) {
    return c.json({ error: 'Unable to archive resolved feedback' }, 500);
  }

  await auditAdminAction(c, {
    action: 'feedback.route.archive_resolved',
    targetType: 'feedback_submission',
    metadata: { archived_count: data?.length ?? 0 },
  });

  return c.json({ archived_count: data?.length ?? 0 });
});

app.get('/api/feedback/monthly', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const [events, talks] = await Promise.all([
    getAllEvents(c),
    getAllTalks(),
  ]);
  const hostedFeedback = await getSupabaseFeedbackHubData(events.map((event) => event.id), c);
  const campaigns = hostedFeedback?.campaigns ?? await getAllFeedbackCampaigns();
  const submissions = hostedFeedback?.submissions ?? await getAllFeedbackSubmissions();
  const campaignsByEvent = new Map(campaigns.map((campaign) => [campaign.event_id, campaign]));
  const submissionsByEvent = new Map<string, typeof submissions>();
  const talksByEvent = new Map<string, Talk[]>();

  for (const submission of submissions) {
    const eventSubmissions = submissionsByEvent.get(submission.event_id) ?? [];

    eventSubmissions.push(submission);
    submissionsByEvent.set(submission.event_id, eventSubmissions);
  }

  for (const talk of talks) {
    const eventTalks = talksByEvent.get(talk.event_id) ?? [];

    eventTalks.push(talk);
    talksByEvent.set(talk.event_id, eventTalks);
  }

  const monthMap = new Map<string, {
    month: string;
    label: string;
    events: unknown[];
    total_responses: number;
    rating_values: number[];
    not_attended_count: number;
    attend_again_values: number[];
    comment_count: number;
    top_talk_counts: Map<string, { label: string; count: number }>;
  }>();

  for (const event of events) {
    const month = eventMonthKey(event.event_date);
    const monthBucket = monthMap.get(month) ?? {
      month,
      label: eventMonthLabel(month),
      events: [],
      total_responses: 0,
      rating_values: [],
      not_attended_count: 0,
      attend_again_values: [],
      comment_count: 0,
      top_talk_counts: new Map<string, { label: string; count: number }>(),
    };
    const existingCampaign = campaignsByEvent.get(event.id);
    const campaign = existingCampaign ?? createDefaultFeedbackCampaign(event.id);
    const eventSubmissions = submissionsByEvent.get(event.id) ?? [];
    const eventTalks = talksByEvent.get(event.id) ?? [];
    const insights = buildFeedbackInsights(campaign, eventSubmissions, eventTalks);
    const feedbackWindow = feedbackCampaignWindow(event, campaign);

    for (const answer of eventSubmissions.flatMap((submission) => submission.answers)) {
      const question = campaign.questions.find((item) => item.id === answer.question_id);

      if (question?.type === 'rating' && isEventFeedbackRating(answer.value)) {
        monthBucket.rating_values.push(answer.value);
      }
      if (question?.type === 'yes_no' && typeof answer.value === 'boolean') {
        monthBucket.attend_again_values.push(answer.value ? 1 : 0);
      }
    }

    if (insights.top_talk_label) {
      const current = monthBucket.top_talk_counts.get(insights.top_talk_label) ?? { label: insights.top_talk_label, count: 0 };

      current.count += insights.top_talk_count;
      monthBucket.top_talk_counts.set(insights.top_talk_label, current);
    }

    monthBucket.total_responses += eventSubmissions.length;
    monthBucket.not_attended_count += insights.not_attended_count;
    monthBucket.comment_count += insights.comment_count;
    monthBucket.events.push({
      event: {
        id: event.id,
        name: event.name,
        event_date: event.event_date,
        status: event.status,
      },
      campaign: existingCampaign ? {
        id: existingCampaign.id,
        title: existingCampaign.title,
        status: existingCampaign.status,
        auto_open_on_event_completion: existingCampaign.auto_open_on_event_completion,
      } : null,
      campaign_configured: Boolean(existingCampaign),
      response_count: eventSubmissions.length,
      feedback_window: feedbackWindow,
      is_open: isFeedbackCampaignOpen(event, campaign),
      insights,
      public_url: `${publicAppOrigin(c)}/feedback/${event.id}`,
    });
    monthMap.set(month, monthBucket);
  }

  const months = Array.from(monthMap.values())
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((month) => {
      const topTalk = Array.from(month.top_talk_counts.values()).sort((a, b) => b.count - a.count)[0] ?? null;

      return {
        month: month.month,
        label: month.label,
        total_responses: month.total_responses,
        event_count: month.events.length,
        comment_count: month.comment_count,
        not_attended_count: month.not_attended_count,
        average_rating: average(month.rating_values),
        attend_again_percent: formatInsightPercent(month.attend_again_values.length === 0 ? null : month.attend_again_values.reduce((sum, value) => sum + value, 0) / month.attend_again_values.length),
        top_talk_label: topTalk?.label ?? null,
        top_talk_count: topTalk?.count ?? 0,
        events: month.events,
      };
    });

  return c.json({ months });
});

app.get('/api/events/:eventId/feedback-campaign', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const [baseCampaign, submissions, talks] = await Promise.all([
    getOrCreateFeedbackCampaignStore(eventId, c),
    getFeedbackSubmissionsByEventStore(eventId, c),
    getTalksByEvent(eventId),
  ]);
  const visibleTalks = talks.filter((talk) => talk.status !== 'rejected');
  const campaign = await hydrateDefaultFeedbackCampaignFromEvent(event, baseCampaign, visibleTalks, c);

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
    talks: visibleTalks,
    public_url: `${publicAppOrigin(c)}/feedback/${eventId}`,
    feedback_window: feedbackCampaignWindow(event, campaign),
    is_open: isFeedbackCampaignOpen(event, campaign),
  });
});

app.patch('/api/events/:eventId/feedback-campaign', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const body = await c.req.json();
  const status = body.status as FeedbackCampaignStatus | undefined;

  if (status && !FEEDBACK_CAMPAIGN_STATUSES.has(status)) {
    return c.json({ error: 'Invalid feedback campaign status' }, 400);
  }

  const questions = body.questions === undefined ? undefined : normalizeFeedbackQuestions(body.questions);

  if (questions && questions.length === 0) {
    return c.json({ error: 'Add at least one feedback question' }, 400);
  }

  const campaign = await updateFeedbackCampaignStore(eventId, {
    title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : undefined,
    intro: typeof body.intro === 'string' ? body.intro.trim() || null : undefined,
    status,
    auto_open_on_event_completion: typeof body.auto_open_on_event_completion === 'boolean' ? body.auto_open_on_event_completion : undefined,
    opens_at: typeof body.opens_at === 'string' && body.opens_at ? body.opens_at : body.opens_at === null ? null : undefined,
    closes_at: typeof body.closes_at === 'string' && body.closes_at ? body.closes_at : body.closes_at === null ? null : undefined,
    questions,
  }, c);

  await auditAdminAction(c, {
    action: 'feedback.campaign.update',
    targetType: 'event',
    targetId: eventId,
    metadata: {
      changed_fields: Object.keys(body).sort(),
      status: campaign.status,
      question_count: campaign.questions.length,
    },
  });

  return c.json({
    event,
    campaign,
    talks: (await getTalksByEvent(eventId)).filter((talk) => talk.status !== 'rejected'),
    public_url: `${publicAppOrigin(c)}/feedback/${eventId}`,
    feedback_window: feedbackCampaignWindow(event, campaign),
    is_open: isFeedbackCampaignOpen(event, campaign),
  });
});

app.delete('/api/events/:eventId/feedback-campaign', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const removedCampaign = await deleteFeedbackCampaignByEventStore(eventId, c);

  if (!removedCampaign) {
    return c.json({ error: 'Feedback form not found' }, 404);
  }

  await auditAdminAction(c, {
    action: 'feedback.campaign.delete',
    targetType: 'event',
    targetId: eventId,
    metadata: {
      campaign_id: removedCampaign.id,
      status: removedCampaign.status,
      question_count: removedCampaign.questions.length,
    },
  });

  return c.json({
    deleted: true,
    event_id: eventId,
    campaign_id: removedCampaign.id,
  });
});

app.get('/api/feedback/events/:eventId', async (c) => {
  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);
  const previewRequested = c.req.query('preview') === '1';

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const campaign = await getFeedbackCampaignByEventStore(eventId, c);
  const previewAllowed = previewRequested && !(await requireAdmin(c));

  if (!campaign || (!previewAllowed && !isFeedbackCampaignOpen(event, campaign))) {
    return c.json({ error: 'Feedback is not open for this event' }, 404);
  }

  const talks = await getTalksByEvent(eventId);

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
    talks: talks
      .filter((talk) => talk.status !== 'rejected')
      .map((talk) => ({
        id: talk.id,
        title: talk.title,
        speaker_name: talk.speaker_name,
      })),
    preview_mode: previewAllowed,
  });
});

app.get('/api/feedback/events/:eventId/status', async (c) => {
  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ available: false, error: 'Event not found' }, 404);
  }

  const campaign = await getFeedbackCampaignByEventStore(eventId, c);
  const available = Boolean(campaign && isFeedbackCampaignOpen(event, campaign));

  return c.json({
    available,
    feedback_window: campaign ? feedbackCampaignWindow(event, campaign) : null,
    public_url: available ? `${publicAppOrigin(c)}/feedback/${eventId}` : null,
  });
});

app.post('/api/feedback/events/:eventId/submissions', async (c) => {
  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const campaign = await getFeedbackCampaignByEventStore(eventId, c);

  if (!campaign || !isFeedbackCampaignOpen(event, campaign)) {
    return c.json({ error: 'Feedback is not open for this event' }, 403);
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
    action: `event_feedback:${eventId}`,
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
    (await getTalksByEvent(eventId))
      .filter((talk) => talk.status !== 'rejected')
      .map((talk) => talk.id),
  );
  const invalidTalkSelection = campaign.questions.some((question) => {
    const value = answersByQuestion.get(question.id);

    return question.type === 'talk_select'
      && typeof value === 'string'
      && value.length > 0
      && !validTalkIds.has(value);
  });

  if (invalidTalkSelection) {
    return c.json({ error: 'Please choose a talk from the available list.' }, 400);
  }

  const responseToken = normalizeEventFeedbackResponseToken(body.response_token);

  if (!responseToken) {
    return c.json({ error: 'Refresh this feedback form and try again.' }, 400);
  }

  const responseTokenHash = await hashEventFeedbackResponseToken(eventId, responseToken);
  const duplicateSubmission = await getFeedbackSubmissionByResponseToken(eventId, responseTokenHash)
    ?? (await hasSupabaseFeedbackResponseToken(c, eventId, campaign.id, responseTokenHash) ? { id: 'supabase' } : undefined);

  if (duplicateSubmission) {
    return c.json({
      error: 'Feedback already received for this event.',
      code: 'duplicate_feedback',
    }, 409);
  }

  const serializedAnswers = JSON.stringify(answers);

  if (serializedAnswers.length > FEEDBACK_SUBMISSION_MESSAGE_MAX_CHARS) {
    return c.json({ error: 'Your response is too long. Please shorten the written comments a little.' }, 400);
  }

  const submission = await createEventFeedbackSubmissionStore({
    campaign_id: campaign.id,
    event_id: eventId,
    respondent_name: null,
    respondent_email: null,
    answers,
    page_path: null,
    user_agent: null,
    response_token_hash: responseTokenHash,
  }, c);

  return c.json({ id: submission.id }, 201);
});

app.post('/api/public/email-preflight', async (c) => {
  const parsed = publicEmailPreflightSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Enter a valid email address.' }, 400);
  }

  const rateLimitError = await enforcePublicRateLimit(c, {
    action: 'public_email_preflight',
    clientKey: publicClientKey(c),
    maxAttempts: 20,
    windowSeconds: 10 * 60,
  }, 'Too many email checks. Please wait a few minutes and try again.');

  if (rateLimitError) return rateLimitError;

  const result = await assessPublicSubmissionEmail(c, parsed.data.email);

  if (result.status === 'invalid') {
    return c.json(publicEmailErrorPayload(result), 422);
  }

  return c.json({
    accepted: true,
    status: result.status,
    normalized_email: result.normalizedEmail,
  });
});

async function dispatchVolunteerFollowUpEnrollment(
  application: Awaited<ReturnType<typeof getVolunteerApplicationByEmail>>,
  c: Context,
): Promise<void> {
  if (!application) return;

  const task = (async () => {
    const campaign = await getVolunteerFollowUpCampaign(c);

    if (campaign) await enrollVolunteerFollowUpApplicant(application, campaign, c);
  })().catch((error) => {
    console.warn(JSON.stringify({
      event: 'volunteer_follow_up_enrollment_failed',
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));
  });

  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}

app.post('/api/volunteer-applications', async (c) => {
  const parsed = volunteerApplicationSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Please check your details and try again.' }, 400);
  }

  const turnstileError = await requirePublicTurnstile(c, {
    token: parsed.data.turnstile_token,
    submittedAction: parsed.data.turnstile_action,
    expectedAction: VOLUNTEER_INTAKE_TURNSTILE_ACTION,
  });

  if (turnstileError) return turnstileError;

  const emailAssessment = await assessPublicSubmissionEmail(c, parsed.data.email);

  if (emailAssessment.status === 'invalid') {
    return c.json(publicEmailErrorPayload(emailAssessment), 422);
  }

  const normalizedEmail = normalizedVolunteerEmailKey(emailAssessment.normalizedEmail);
  const existingApplication = await getVolunteerApplicationByEmail(normalizedEmail);

  if (existingApplication) {
    await dispatchVolunteerFollowUpEnrollment(existingApplication, c);

    return c.json({ accepted: true }, 202);
  }

  const followUpCampaign = await getVolunteerFollowUpCampaign(c);

  if (followUpCampaign?.application_deadline_at
    && Date.now() > new Date(followUpCampaign.application_deadline_at).getTime()) {
    return c.json({ error: 'Volunteer applications for the 2026 conference have closed.' }, 410);
  }

  const emailRetryError = await enforcePublicRateLimit(c, {
    action: VOLUNTEER_EMAIL_RETRY_LIMIT.action,
    clientKey: normalizedEmail,
    maxAttempts: VOLUNTEER_EMAIL_RETRY_LIMIT.maxAttempts,
    windowSeconds: VOLUNTEER_EMAIL_RETRY_LIMIT.windowSeconds,
  }, 'We have received several attempts for this email address. Please try again later.');

  if (emailRetryError) return emailRetryError;

  const result = await createVolunteerApplication({
    name: parsed.data.name,
    email: normalizedEmail,
    x_handle: parsed.data.x_handle,
    slack_name: parsed.data.slack_name,
  });

  if (!result.created) {
    await dispatchVolunteerFollowUpEnrollment(result.application, c);

    return c.json({ accepted: true }, 202);
  }

  await dispatchVolunteerFollowUpEnrollment(result.application, c);

  return c.json({ accepted: true }, 202);
});

app.get('/api/admin/volunteer-applications', async (c) => {
  const applications = await getVolunteerApplications();

  return c.json({ applications });
});

app.get('/api/annual-conference/:year/team', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const year = Number(yearParam);
  const capabilityError = await requireAnnualConferenceCapability(c, year, 'volunteers.directory.view');

  if (capabilityError) return capabilityError;
  try {
    const team = await listAnnualConferenceVolunteerTeam(year, c);

    return c.json({
      members: team.map(({ email: _email, ...member }) => member),
    });
  } catch (error) {
    return internalErrorResponse(c, 'annual_conference_team_read_failed', error, 'Unable to load the volunteer team.');
  }
});

app.get('/api/annual-conference/:year/task-members', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated) return c.json({ error: 'Conference access required.' }, 401);
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  if (session.role === 'volunteer' || session.role === 'member') {
    const capabilityError = await requireAnnualConferenceCapability(c, Number(yearParam), 'work_plan.tasks.manage');

    if (capabilityError) return capabilityError;
  }
  const { data, error } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .eq('status', 'active')
    .order('display_name', { ascending: true });

  if (error) return internalErrorResponse(c, 'annual_conference_task_members_read_failed', error, 'Unable to load conference members.');

  return c.json({ organizers: data ?? [], auth_mode: 'supabase' });
});

app.get('/api/annual-conference/:year/volunteer-applications', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const capabilityError = await requireAnnualConferenceCapability(c, Number(yearParam), 'volunteers.reviews.view');

  if (capabilityError) return capabilityError;
  const year = Number(yearParam);
  const [applications, team] = await Promise.all([
    year === 2026 ? getVolunteerApplications() : Promise.resolve([]),
    listAnnualConferenceVolunteerTeam(year, c),
  ]);
  const activeVolunteerByEmail = new Map(team.map((member) => [member.email.trim().toLowerCase(), member.id]));

  return c.json({
    applications: applications.map((application) => {
      const membershipId = activeVolunteerByEmail.get(application.email.trim().toLowerCase()) ?? null;

      return {
        ...application,
        membership_id: membershipId,
        status: membershipId ? 'active' : 'applicant',
      };
    }),
  });
});

app.get('/api/annual-conference/:year/access-grants', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  try {
    const access = await listAnnualConferenceAccessMembers(Number(yearParam), c);

    if (!access) return c.json({ error: `Annual conference ${yearParam} was not found.` }, 404);

    return c.json(access);
  } catch (error) {
    return internalErrorResponse(c, 'annual_conference_access_read_failed', error, 'Unable to load conference responsibilities.');
  }
});

app.patch('/api/annual-conference/:year/access-grants/:membershipId', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.membership_id) return c.json({ error: 'Owner session required.' }, 401);
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const membershipId = z.string().uuid().safeParse(c.req.param('membershipId'));

  if (!membershipId.success) return c.json({ error: 'Member identifier is invalid.' }, 400);
  const parsed = z.union([annualConferenceAccessGrantSchema, annualConferenceAccessGrantBatchSchema])
    .safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Choose a supported conference responsibility.' }, 400);
  const changes = 'changes' in parsed.data ? parsed.data.changes : [parsed.data];

  try {
    const result = await setAnnualConferenceAccessGrant({
      year: Number(yearParam),
      membershipId: membershipId.data,
      changes,
      grantedByMembershipId: session.membership_id,
    }, c);

    if (!result) return c.json({ error: `Annual conference ${yearParam} was not found.` }, 404);
    if (result === 'not_found') return c.json({ error: 'Member was not found.' }, 404);
    if (result === 'inactive') return c.json({ error: 'Responsibilities can only be assigned to active members.' }, 400);
    if (result === 'not_eligible') return c.json({ error: 'This responsibility cannot be delegated to that member role.' }, 400);

    await auditAdminAction(c, {
      action: 'annual_conference.access_grant.update',
      targetType: 'admin_membership',
      targetId: membershipId.data,
      metadata: { edition_year: Number(yearParam), changes },
    });

    return c.json('changes' in parsed.data ? { changes } : parsed.data);
  } catch (error) {
    return internalErrorResponse(c, 'annual_conference_access_update_failed', error, 'Unable to update conference responsibilities.');
  }
});

app.get('/api/annual-conference/my-access', async (c) => {
  const denied = await requireAdmin(c, ['member']);

  if (denied) return denied;
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.membership_id) return c.json({ error: 'Conference access required.' }, 401);
  c.header('Cache-Control', 'no-store');

  try {
    return c.json({ editions: await listRestrictedConferenceAccess(session.membership_id, c) });
  } catch (error) {
    return internalErrorResponse(c, 'restricted_conference_access_read_failed', error, 'Unable to load conference access.');
  }
});

app.get('/api/annual-conference/editions', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;
  const service = await annualConferenceServiceForRequest(c);

  return c.json({ editions: await service.listEditions() });
});

app.post('/api/annual-conference/editions', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;
  const parsed = annualConferenceEditionCreateSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the edition details.' }, 400);

  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.createEdition(parsed.data), 201);
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.get('/api/annual-conference/:year/work-plan', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;

  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) {
    return c.json({ error: 'Conference year must use four digits.' }, 400);
  }

  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.getWorkspace(Number(yearParam)));
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

registerAnnualConferenceProgrammeRoutes(app);
registerAnnualConferenceSpeakerRoutes(app);
registerAnnualConferenceWebsiteSpeakerRoutes(app);
registerAnnualConferenceWebsiteSponsorRoutes(app);
registerPublicMeetupMediaRoutes(app);
registerAnnualConferenceSpeakerMaterialRoutes(app);
registerAnnualConferenceTaskResourceRoutes(app);
registerManagedConferenceCheckout(app);
registerManagedConferencePaymentSettings(app);
registerAnnualConferenceAttendanceCounter(app);
registerDevcon26CompleteTestCheckout(app);
registerAnnualConferenceTicketingRoutes(app);
registerAnnualConferenceFlexibleOperationsRoutes(app);
registerAnnualConferenceComplimentaryRoutes(app);
registerAnnualConferenceFlexibleRefundRoutes(app);
registerAnnualConferenceRegistrationRoutes(app);
registerAnnualConferenceCheckInRoutes(app);
registerAnnualConferenceSocialCardRoutes(app);
registerDevcon26FlexibleTicketAccessRoutes(app);
registerDevcon26TestCheckoutRoutes(app);
registerVolunteerFollowUpRoutes(app);
registerVolunteerBroadcastRoutes(app);
registerSpeakerBlastRoutes(app, { getEvent: getEventById, audience: monthlySpeakerBlastAudience, audit: auditAdminAction });

app.get('/api/annual-conference/:year/finance', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'member']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) {
    return c.json({ error: 'Conference year must use four digits.' }, 400);
  }
  const capabilityError = await requireAnnualConferenceCapability(c, Number(yearParam), 'finance.view');

  if (capabilityError) return capabilityError;

  try {
    const service = await annualConferenceFinanceServiceForRequest(c);

    return c.json(await service.getFinance(Number(yearParam)));
  } catch (error) {
    if (error instanceof AnnualConferenceFinanceServiceError) {
      return c.json({ error: error.message }, annualConferenceFinanceErrorStatus(error));
    }

    return internalErrorResponse(c, 'annual_conference_finance_read_failed', error, 'Unable to load conference finance.');
  }
});

app.post('/api/annual-conference/:year/finance/budgets', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) {
    return c.json({ error: 'Conference year must use four digits.' }, 400);
  }
  const parsed = annualConferenceFinanceBudgetSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the budget details.' }, 400);
  }

  try {
    const service = await annualConferenceFinanceServiceForRequest(c);

    return c.json(await service.createBudgetLine(Number(yearParam), parsed.data), 201);
  } catch (error) {
    if (error instanceof AnnualConferenceFinanceServiceError) {
      return c.json({ error: error.message }, annualConferenceFinanceErrorStatus(error));
    }

    return internalErrorResponse(c, 'annual_conference_finance_budget_create_failed', error, 'Unable to save the budget line.');
  }
});

app.post('/api/annual-conference/:year/finance/entries', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) {
    return c.json({ error: 'Conference year must use four digits.' }, 400);
  }
  const parsed = annualConferenceFinanceEntrySchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the finance record.' }, 400);
  }

  try {
    const service = await annualConferenceFinanceServiceForRequest(c);

    return c.json(await service.createEntry(Number(yearParam), parsed.data as AnnualConferenceFinanceEntryInput), 201);
  } catch (error) {
    if (error instanceof AnnualConferenceFinanceServiceError) {
      return c.json({ error: error.message }, annualConferenceFinanceErrorStatus(error));
    }

    return internalErrorResponse(c, 'annual_conference_finance_entry_create_failed', error, 'Unable to save the finance record.');
  }
});

app.patch('/api/annual-conference/:year/finance/entries/:entryId/expected', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const entryId = z.string().uuid().safeParse(c.req.param('entryId'));

  if (!entryId.success) return c.json({ error: 'Finance record identifier is invalid.' }, 400);
  const parsed = annualConferenceFinanceIncomeExpectationAmendmentSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the revised expected amount.' }, 400);

  try {
    const service = await annualConferenceFinanceServiceForRequest(c);

    return c.json(await service.amendIncomeExpectation(Number(yearParam), entryId.data, parsed.data));
  } catch (error) {
    if (error instanceof AnnualConferenceFinanceServiceError) {
      return c.json({ error: error.message }, annualConferenceFinanceErrorStatus(error));
    }

    return internalErrorResponse(c, 'annual_conference_finance_income_amend_failed', error, 'Unable to amend the expected income.');
  }
});

app.post('/api/annual-conference/:year/finance/entries/:entryId/receipts', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const entryId = z.string().uuid().safeParse(c.req.param('entryId'));

  if (!entryId.success) return c.json({ error: 'Finance record identifier is invalid.' }, 400);
  const parsed = annualConferenceFinanceIncomeReceiptSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the payment receipt.' }, 400);

  try {
    const service = await annualConferenceFinanceServiceForRequest(c);

    return c.json(await service.recordIncomeReceipt(Number(yearParam), entryId.data, parsed.data), 201);
  } catch (error) {
    if (error instanceof AnnualConferenceFinanceServiceError) {
      return c.json({ error: error.message }, annualConferenceFinanceErrorStatus(error));
    }

    return internalErrorResponse(c, 'annual_conference_finance_income_receipt_create_failed', error, 'Unable to record the payment receipt.');
  }
});

app.post('/api/annual-conference/:year/finance/entries/:entryId/cancel', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const entryId = z.string().uuid().safeParse(c.req.param('entryId'));

  if (!entryId.success) return c.json({ error: 'Finance record identifier is invalid.' }, 400);
  const parsed = annualConferenceFinanceIncomeCancellationSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Explain why this expectation is no longer expected.' }, 400);

  try {
    const service = await annualConferenceFinanceServiceForRequest(c);

    return c.json(await service.cancelIncomeExpectation(Number(yearParam), entryId.data, parsed.data));
  } catch (error) {
    if (error instanceof AnnualConferenceFinanceServiceError) {
      return c.json({ error: error.message }, annualConferenceFinanceErrorStatus(error));
    }

    return internalErrorResponse(c, 'annual_conference_finance_income_cancel_failed', error, 'Unable to cancel the expected income.');
  }
});

app.post('/api/annual-conference/:year/phases', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const parsed = annualConferencePhaseCreateSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the phase details.' }, 400);
  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.createPhase(Number(yearParam), parsed.data), 201);
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.put('/api/annual-conference/:year/phases/order', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const parsed = annualConferencePhaseOrderSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the phase order.' }, 400);
  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.reorderPhases(Number(yearParam), parsed.data.phase_ids));
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.patch('/api/annual-conference/:year/phases/:phaseId', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  const parsed = annualConferencePhaseUpdateSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the phase changes.' }, 400);
  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.updatePhase(Number(yearParam), c.req.param('phaseId'), parsed.data));
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.delete('/api/annual-conference/:year/phases/:phaseId', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;
  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) return c.json({ error: 'Conference year must use four digits.' }, 400);
  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.deletePhase(Number(yearParam), c.req.param('phaseId')));
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.post('/api/internal/annual-conference/phases/rollover', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);

  try {
    const service = annualConferenceSchedulerServiceForRequest(c);
    const result = await service.rolloverDuePhases(new Date().toISOString().slice(0, 10));

    console.info(JSON.stringify({ event: 'scheduled_annual_conference_phase_rollover', ...result }));

    return c.json(result);
  } catch (error) {
    return internalErrorResponse(c, 'annual_conference_phase_rollover_failed', error, 'Unable to roll over Annual Conference phases.');
  }
});

app.post('/api/annual-conference/:year/work-plan', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;

  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) {
    return c.json({ error: 'Conference year must use four digits.' }, 400);
  }

  const parsed = annualConferenceTaskCreateSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the task details.' }, 400);
  }

  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.createTask(Number(yearParam), parsed.data), 201);
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.patch('/api/annual-conference/:year/work-plan/:taskId', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;

  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) {
    return c.json({ error: 'Conference year must use four digits.' }, 400);
  }

  const parsed = annualConferenceTaskUpdateSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the task changes.' }, 400);
  }

  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.updateTask(Number(yearParam), c.req.param('taskId'), parsed.data));
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.delete('/api/annual-conference/:year/work-plan/:taskId', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (adminError) return adminError;

  const yearParam = c.req.param('year');

  if (!/^\d{4}$/.test(yearParam)) {
    return c.json({ error: 'Conference year must use four digits.' }, 400);
  }

  try {
    const service = await annualConferenceServiceForRequest(c);

    return c.json(await service.deleteTask(Number(yearParam), c.req.param('taskId')));
  } catch (error) {
    return annualConferenceServiceErrorResponse(c, error);
  }
});

app.get('/api/auth/admin/callback', async (c) => {
  const code = String(c.req.query('code') ?? '');
  const next = String(c.req.query('next') ?? defaultAdminRedirectPath(c));
  const callbackError = Boolean(c.req.query('error_description') ?? c.req.query('error'));
  const basePath = `/${(envValue('VITE_ADMIN_BASE_PATH', c) ?? 'organizer-console').replace(/^\/+|\/+$/g, '')}`;
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : defaultAdminRedirectPath(c);
  const clientOrigin = publicAppOrigin(c);
  const clientCallback = new URL(`${basePath}/auth/callback`, clientOrigin);

  clientCallback.searchParams.set('next', safeNext);

  if (callbackError) {
    clientCallback.searchParams.set('error', 'oauth_failed');

    return c.redirect(clientCallback.toString());
  }

  if (!code) {
    clientCallback.searchParams.set('error', 'oauth_failed');

    return c.redirect(clientCallback.toString());
  }

  clientCallback.searchParams.set('code', code);

  return c.redirect(clientCallback.toString());
});

app.post('/api/auth/admin/exchange', async (c) => {
  const originError = assertAdminOrigin(c);

  if (originError) return originError;

  if (!isSupabaseAdminAuthConfigured(c)) {
    return c.json({ error: 'Supabase admin auth is not configured.' }, 503);
  }

  const parsed = adminTokenExchangeSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: 'Google organizer sign-in could not be completed. Please try again.' }, 400);
  }

  const rateLimitError = await enforcePublicRateLimit(c, {
    action: 'admin_token_exchange',
    clientKey: publicClientKey(c),
    maxAttempts: 10,
    windowSeconds: 10 * 60,
  }, 'Too many sign-in attempts. Please wait a few minutes and try again.');

  if (rateLimitError) return rateLimitError;

  const result = await completeSupabaseAdminToken(c, parsed.data.access_token);

  if (!result.ok) {
    return c.json({ error: result.error }, { status: result.status as 401 | 403 | 500 });
  }

  return c.json({
    authenticated: result.outcome === 'authenticated',
    auth_mode: 'supabase',
    outcome: result.outcome,
  });
});

app.get('/api/auth/admin/access-request', async (c) => {
  const session = await getAccessRequestSession(c);

  if (!session) return c.json({ error: 'Access request session required' }, 401);
  const { data, error } = await getSupabaseAdminClient(c).from('admin_access_requests')
    .select('id, display_name, reason, status, created_at, decided_at')
    .eq('user_id', session.userId).eq('email', session.email)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();

  if (error) return c.json({ error: 'Unable to load access request.' }, 500);

  return c.json({ identity: { email: session.email, display_name: session.displayName }, request: data });
});

app.post('/api/auth/admin/access-request', async (c) => {
  const originError = assertAdminOrigin(c);

  if (originError) return originError;
  const session = await getAccessRequestSession(c);

  if (!session) return c.json({ error: 'Access request session required' }, 401);
  const parsed = adminAccessRequestSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Check your request details.' }, 400);
  const rateLimitError = await enforcePublicRateLimit(c, { action: 'admin_access_request_submit', clientKey: publicClientKey(c), maxAttempts: 5, windowSeconds: 30 * 60 }, 'Too many access requests. Please wait before trying again.');

  if (rateLimitError) return rateLimitError;
  const { data, error } = await getSupabaseAdminClient(c).rpc('submit_admin_access_request', {
    p_user_id: session.userId, p_email: session.email, p_display_name: parsed.data.display_name, p_reason: parsed.data.reason ?? null,
  });

  if (error) return c.json({ error: 'Unable to submit access request.' }, 500);

  return c.json({ request: data }, 201);
});

app.get('/api/admin/access-requests', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const { data, error } = await getSupabaseAdminClient(c).from('admin_access_requests')
    .select('id, email, display_name, reason, status, created_at').eq('status', 'pending').order('created_at', { ascending: true });

  if (error) return c.json({ error: 'Unable to load access requests.' }, 500);

  return c.json({ requests: data ?? [] });
});

app.post('/api/admin/access-requests/:requestId/approve', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.user_id) return c.json({ error: 'Admin session required' }, 401);
  const parsed = adminAccessRequestDecisionSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Choose organizer or volunteer access.' }, 400);
  const { data, error } = await getSupabaseAdminClient(c).rpc('decide_admin_access_request', { p_request_id: c.req.param('requestId'), p_actor_id: session.user_id, p_role: parsed.data.role, p_approve: true });

  if (error) return c.json({ error: 'Unable to approve access request.' }, error.message.includes('disabled_membership') ? 409 : 400);

  return c.json({ request: data });
});

app.post('/api/admin/access-requests/:requestId/decline', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.user_id) return c.json({ error: 'Admin session required' }, 401);
  const { data, error } = await getSupabaseAdminClient(c).rpc('decide_admin_access_request', { p_request_id: c.req.param('requestId'), p_actor_id: session.user_id, p_role: null, p_approve: false });

  if (error) return c.json({ error: 'Unable to decline access request.' }, 400);

  return c.json({ request: data });
});

app.post('/api/auth/admin/session/expire', async (c) => {
  const originError = assertAdminOrigin(c);

  if (originError) return originError;
  const parsed = z.object({ session_instance_id: z.string().uuid() }).strict().safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Invalid session reference.' }, 400);
  await expireObservedAdminSession(c, parsed.data.session_instance_id);

  return c.json({ ok: true });
});

app.post('/api/auth/logout', async (c) => {
  await auditAdminAction(c, {
    action: 'admin.logout',
    targetType: 'admin_session',
  });
  await revokeAdminSession(c);

  return c.json({ authenticated: false });
});

app.get('/api/admin/organizers', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    return c.json({ error: 'Unable to load organizers' }, 500);
  }

  return c.json({
    organizers: data ?? [],
    auth_mode: 'supabase',
  });
});

app.post('/api/admin/organizers', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  if (!isSupabaseAdminAuthConfigured(c)) {
    return c.json({ error: 'Organizer email management requires Supabase auth.' }, 503);
  }

  const session = await getAdminSession(c);

  if (!session.authenticated) {
    return c.json({ error: 'Admin session required' }, 401);
  }
  const body = await c.req.json().catch(() => ({}));
  const parsed = addOrganizerSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Enter a valid email, display name, and role.' }, 400);
  }
  const email = parsed.data.email;
  const displayName = parsed.data.display_name;
  const role = parsed.data.role;

  const { data: existingMembership, error: existingMembershipError } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .select('id, email, role, status')
    .eq('email', email)
    .maybeSingle();

  if (existingMembershipError) {
    return c.json({ error: 'Unable to verify organizer access.' }, 500);
  }

  if (session.role !== 'owner') {
    if (role === 'owner' || role === 'member') {
      return c.json({ error: 'Only owners can grant this role.' }, 403);
    }

    if (existingMembership?.role === 'owner') {
      return c.json({ error: 'Only owners can update another owner.' }, 403);
    }

    if (existingMembership && existingMembership.role !== role) {
      return c.json({ error: 'Only owners can change an existing member role.' }, 403);
    }
  }

  if (existingMembership && existingMembership.role !== role) {
    if (existingMembership.id === session.membership_id) {
      return c.json({ error: 'You cannot change your own role.' }, 400);
    }

    if (existingMembership.role === 'owner') {
      const { count: activeOwnerCount, error: ownerCountError } = await getSupabaseAdminClient(c)
        .from('admin_memberships')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'owner')
        .eq('status', 'active');

      if (ownerCountError) {
        return c.json({ error: 'Unable to verify owner coverage.' }, 500);
      }
      if ((activeOwnerCount ?? 0) <= 1) {
        return c.json({ error: 'At least one active owner must remain.' }, 400);
      }
    }
  }

  const { data, error } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .upsert({
      email,
      display_name: displayName,
      role,
      status: 'active',
      added_by: session.user_id,
    }, { onConflict: 'email' })
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .single();

  if (error) {
    return c.json({ error: 'Unable to save access.' }, 500);
  }

  if (
    existingMembership
    && (existingMembership.role !== data.role || existingMembership.status !== data.status)
  ) {
    try {
      if (existingMembership.role !== 'member' && data.role !== 'member') {
        await clearAnnualConferenceAccessGrantsForMembership(data.id, c);
      }
      await revokeAdminSessionsForMembership(c, data.id);
    } catch {
      return c.json({ error: 'Organizer access changed, but previous permissions could not be fully cleared.' }, 500);
    }
  }

  await recordAdminAudit(c, {
    actor_user_id: session.user_id,
    actor_email: session.email,
    actor_role: session.role,
    action: 'admin.organizer.upsert',
    target_type: 'admin_membership',
    target_id: data.id,
    metadata: { email, role },
  });

  return c.json(data, 201);
});

app.patch('/api/admin/organizers/:organizerId/role', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  if (!isSupabaseAdminAuthConfigured(c)) {
    return c.json({ error: 'Organizer email management requires Supabase auth.' }, 503);
  }

  const session = await getAdminSession(c);

  if (!session.authenticated || session.role !== 'owner') {
    return c.json({ error: 'Only owners can change member roles.' }, 403);
  }

  const organizerId = c.req.param('organizerId');

  if (organizerId === session.membership_id) {
    return c.json({ error: 'You cannot change your own role.' }, 400);
  }

  const parsed = updateOrganizerRoleSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: 'Choose Organizer, Volunteer, or Restricted member.' }, 400);
  }

  const { data: existingMembership, error: existingMembershipError } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .eq('id', organizerId)
    .maybeSingle();

  if (existingMembershipError) {
    return c.json({ error: 'Unable to verify organizer access.' }, 500);
  }
  if (!existingMembership) {
    return c.json({ error: 'Organizer was not found.' }, 404);
  }
  if (existingMembership.role === 'owner') {
    return c.json({ error: 'Owner roles cannot be changed from this control.' }, 400);
  }
  if (existingMembership.role === parsed.data.role) {
    return c.json(existingMembership);
  }

  const { data, error } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .update({ role: parsed.data.role })
    .eq('id', organizerId)
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .maybeSingle();

  if (error) {
    return c.json({ error: 'Unable to change member role.' }, 500);
  }
  if (!data) {
    return c.json({ error: 'Organizer was not found.' }, 404);
  }

  try {
    if (existingMembership.role !== 'member' && data.role !== 'member') {
      await clearAnnualConferenceAccessGrantsForMembership(data.id, c);
    }
    await revokeAdminSessionsForMembership(c, data.id);
  } catch {
    return c.json({ error: 'The role changed, but previous permissions could not be fully cleared.' }, 500);
  }

  await recordAdminAudit(c, {
    actor_user_id: session.user_id,
    actor_email: session.email,
    actor_role: session.role,
    action: 'admin.organizer.role_change',
    target_type: 'admin_membership',
    target_id: data.id,
    metadata: { email: data.email, previous_role: existingMembership.role, role: data.role },
  });

  return c.json(data);
});

app.delete('/api/admin/organizers/:organizerId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  if (!isSupabaseAdminAuthConfigured(c)) {
    return c.json({ error: 'Organizer email management requires Supabase auth.' }, 503);
  }

  const session = await getAdminSession(c);

  if (!session.authenticated) {
    return c.json({ error: 'Admin session required' }, 401);
  }
  const organizerId = c.req.param('organizerId');

  if (organizerId === session.membership_id) {
    return c.json({ error: 'You cannot disable your own organizer access.' }, 400);
  }

  const { data: existingMembership, error: existingMembershipError } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .eq('id', organizerId)
    .maybeSingle();

  if (existingMembershipError) {
    return c.json({ error: 'Unable to verify organizer access.' }, 500);
  }

  if (!existingMembership) {
    return c.json({ error: 'Organizer was not found.' }, 404);
  }

  if (existingMembership.role === 'owner' && session.role !== 'owner') {
    return c.json({ error: 'Only owners can disable another owner.' }, 403);
  }

  if (existingMembership.role === 'owner') {
    const { count: activeOwnerCount, error: ownerCountError } = await getSupabaseAdminClient(c)
      .from('admin_memberships')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'owner')
      .eq('status', 'active');

    if (ownerCountError) {
      return c.json({ error: 'Unable to verify owner coverage.' }, 500);
    }

    if ((activeOwnerCount ?? 0) <= 1) {
      return c.json({ error: 'At least one active owner must remain.' }, 400);
    }
  }

  const { data, error } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .update({ status: 'disabled' })
    .eq('id', organizerId)
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .maybeSingle();

  if (error) {
    return c.json({ error: 'Unable to disable organizer.' }, 500);
  }
  if (!data) {
    return c.json({ error: 'Organizer was not found.' }, 404);
  }
  try {
    if (data.role !== 'member') await clearAnnualConferenceAccessGrantsForMembership(data.id, c);
    await revokeAdminSessionsForMembership(c, data.id);
  } catch {
    return c.json({ error: 'Organizer access was disabled, but previous permissions could not be fully cleared.' }, 500);
  }
  await recordAdminAudit(c, {
    actor_user_id: session.user_id,
    actor_email: session.email,
    actor_role: session.role,
    action: 'admin.organizer.disable',
    target_type: 'admin_membership',
    target_id: data.id,
    metadata: { email: data.email },
  });

  return c.json(data);
});

app.post('/api/admin/organizers/:organizerId/enable', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  if (!isSupabaseAdminAuthConfigured(c)) {
    return c.json({ error: 'Organizer email management requires Supabase auth.' }, 503);
  }

  const session = await getAdminSession(c);

  if (!session.authenticated || session.role !== 'owner') {
    return c.json({ error: 'Only owners can re-enable member access.' }, 403);
  }

  const organizerId = z.string().uuid().safeParse(c.req.param('organizerId'));

  if (!organizerId.success) return c.json({ error: 'Member identifier is invalid.' }, 400);
  if (organizerId.data === session.membership_id) {
    return c.json({ error: 'Your membership is already active.' }, 400);
  }

  const { data: existingMembership, error: existingMembershipError } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .eq('id', organizerId.data)
    .maybeSingle();

  if (existingMembershipError) return c.json({ error: 'Unable to verify member access.' }, 500);
  if (!existingMembership) return c.json({ error: 'Member was not found.' }, 404);
  if (existingMembership.status === 'active') return c.json(existingMembership);

  const { data, error } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .update({ status: 'active' })
    .eq('id', organizerId.data)
    .select('id, email, display_name, role, status, last_login_at, created_at')
    .maybeSingle();

  if (error) return c.json({ error: 'Unable to re-enable member access.' }, 500);
  if (!data) return c.json({ error: 'Member was not found.' }, 404);

  await recordAdminAudit(c, {
    actor_user_id: session.user_id,
    actor_email: session.email,
    actor_role: session.role,
    action: 'admin.organizer.enable',
    target_type: 'admin_membership',
    target_id: data.id,
    metadata: { email: data.email, role: data.role },
  });

  return c.json(data);
});

app.delete('/api/admin/organizers/:organizerId/permanent', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  if (!isSupabaseAdminAuthConfigured(c)) {
    return c.json({ error: 'Organizer email management requires Supabase auth.' }, 503);
  }

  const session = await getAdminSession(c);

  if (!session.authenticated || session.role !== 'owner') {
    return c.json({ error: 'Only owners can permanently remove member access.' }, 403);
  }

  const organizerId = z.string().uuid().safeParse(c.req.param('organizerId'));

  if (!organizerId.success) return c.json({ error: 'Member identifier is invalid.' }, 400);
  if (organizerId.data === session.membership_id) {
    return c.json({ error: 'You cannot permanently remove your own membership.' }, 400);
  }

  const { data: existingMembership, error: existingMembershipError } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .select('id, email, display_name, role, status')
    .eq('id', organizerId.data)
    .maybeSingle();

  if (existingMembershipError) return c.json({ error: 'Unable to verify member access.' }, 500);
  if (!existingMembership) return c.json({ error: 'Member was not found.' }, 404);
  if (existingMembership.status !== 'disabled') {
    return c.json({ error: 'Disable this member before removing them permanently.' }, 400);
  }

  const { data, error } = await getSupabaseAdminClient(c)
    .from('admin_memberships')
    .delete()
    .eq('id', organizerId.data)
    .select('id')
    .maybeSingle();

  if (error) return c.json({ error: 'Unable to permanently remove member access.' }, 500);
  if (!data) return c.json({ error: 'Member was not found.' }, 404);

  await recordAdminAudit(c, {
    actor_user_id: session.user_id,
    actor_email: session.email,
    actor_role: session.role,
    action: 'admin.organizer.remove',
    target_type: 'admin_membership',
    target_id: existingMembership.id,
    metadata: {
      email: existingMembership.email,
      display_name: existingMembership.display_name,
      role: existingMembership.role,
      previous_status: existingMembership.status,
    },
  });

  return c.json({ removed: true, id: existingMembership.id });
});

app.post('/api/slack/event-submissions/allow-me', slackReviewerAllowMe);
app.post('/api/slack/event-submissions/link/confirm', confirmSlackReviewerLink);

app.post('/api/webhooks/slack/event-submissions', async (c) => {
  const config = slackModerationConfig((name) => envValue(name, c));

  if (!config) return c.body(null, 404);
  const raw = await c.req.text();
  const valid = await verifySlackSignature(raw, c.req.header('x-slack-request-timestamp') ?? '', c.req.header('x-slack-signature') ?? '', config.signingSecret);

  if (!valid) return c.body(null, 401);
  let payload: Record<string, any>;

  try {
    payload = JSON.parse(new URLSearchParams(raw).get('payload') ?? '') as Record<string, any>;
  } catch {
    return c.body(null, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.team?.id !== config.teamId || payload.api_app_id !== config.appId || typeof payload.user?.id !== 'string' || !/^[UW][A-Z0-9]{8,31}$/.test(payload.user.id)) return c.body(null, 403);
  const slackUserId = payload.user.id as string;
  const action = payload.actions?.[0];
  const isView = payload.type === 'view_submission' && payload.view?.callback_id === 'submission_rejection';

  if (!isView && payload.type !== 'block_actions') return c.body(null, 400);
  if (!isView && action?.action_id === 'submission_review' && payload.channel?.id === config.channelId) return c.body(null, 200);
  let reference: { submissionId: string; channelId: string; messageTs: string };

  try {
    reference = isView ? JSON.parse(payload.view.private_metadata) : {
      submissionId: action?.value,
      channelId: payload.channel?.id,
      messageTs: payload.message?.ts,
    };
  } catch {
    return c.body(null, 400);
  }
  if (!reference || typeof reference !== 'object' || reference.channelId !== config.channelId || typeof reference.submissionId !== 'string' || typeof reference.messageTs !== 'string') return c.body(null, 403);
  if (!isView && action?.action_id === 'submission_reject') {
    await callSlackWebApi({ method: 'views.open', botToken: config.botToken, payload: { trigger_id: payload.trigger_id, view: rejectionView(JSON.stringify(reference)) } });

    return c.body(null, 200);
  }
  if (!isView && action?.action_id !== 'submission_approve') return c.body(null, 400);
  const values = payload.view?.state?.values;
  const rejection = isView ? eventSubmissionRejectSchema.safeParse({
    category: values?.category?.value?.selected_option?.value,
    organizer_message: values?.message?.value?.value ?? '',
    internal_note: values?.note?.value?.value ?? '',
  }) : null;

  if (isView && !rejection?.success) return c.json({ response_action: 'errors', errors: { category: 'Choose a valid reason.' } });
  const task = (async () => {
    const card = await getSupabaseAdminClient(c).from('event_submission_slack_cards').select('submission_id')
      .eq('submission_id', reference.submissionId).eq('channel_id', reference.channelId).eq('message_ts', reference.messageTs).maybeSingle();
    const currentActor = await slackModerator(c, config, slackUserId);

    if (card.error || !card.data) throw new Error('Unknown submission card');
    if (!currentActor) {
      await callSlackWebApi({ method: 'chat.postEphemeral', botToken: config.botToken, payload: { channel: config.channelId, user: slackUserId, text: 'You cannot moderate this submission yet. Run /allow-me in this channel to check access.' } });

      return;
    }
    const result = await eventSubmissionLifecycleForRequest(c, { ...currentActor, slackUserId, teamId: config.teamId, channelId: config.channelId }).review({
      submissionId: reference.submissionId,
      actor: { email: currentActor.email, role: currentActor.role },
      command: rejection?.success
        ? { kind: 'reject', category: rejection.data.category, organizerMessage: rejection.data.organizer_message, internalNote: rejection.data.internal_note }
        : { kind: 'approve', publish: true },
    });

    await syncSubmissionCard(c, config, result.submission.id);
  })().catch(async () => {
    console.warn(JSON.stringify({ event: 'event_submission_slack_decision_failed', submission_id: reference.submissionId }));
    await callSlackWebApi({ method: 'chat.postEphemeral', botToken: config.botToken, payload: { channel: config.channelId, user: slackUserId, text: 'This submission may already have been decided, or the decision could not be completed. Open Review in EMS to check its current status.' } }).catch(() => undefined);
  });

  try {
    c.executionCtx.waitUntil(task);
  } catch {
    void task;
  }

  return c.body(null, 200);
});

app.post('/api/webhooks/resend/inbound', async (c) => {
  try {
    return await handleResendInboundWebhook(c);
  } catch (error) {
    if (error instanceof ResendReceivingEmailError) {
      console.warn(JSON.stringify({
        event: 'event_submission_reply_provider_unavailable',
        request_id: c.get('requestId') ?? null,
        provider_status: error.status,
      }));

      return c.json({ error: 'Inbound email could not be processed yet.' }, 502);
    }
    if (error instanceof EventSubmissionStorageError) {
      return c.json({ error: 'Inbound email could not be stored yet.' }, 503);
    }

    throw error;
  }
});

app.get('/api/admin/event-submissions', async (c) => {
  const parsed = eventSubmissionListQuerySchema.safeParse({ status: c.req.query('status') });

  if (!parsed.success) return c.json({ error: 'Invalid submission status.' }, 400);

  try {
    const submissions = await eventSubmissionLifecycleForRequest(c).list(parsed.data.status as EventSubmissionQueueFilter | undefined);

    return c.json({ submissions });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) {
      return c.json({ error: 'Unable to load event submissions.' }, 503);
    }

    throw error;
  }
});

app.post('/api/admin/event-submissions/:submissionId/approve', async (c) => {
  const parsed = eventSubmissionApproveSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Choose whether to publish the approved event.' }, 400);
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.email) return c.json({ error: 'Organizer session required.' }, 401);

  try {
    const result = await eventSubmissionLifecycleForRequest(c).review({
      submissionId: c.req.param('submissionId'),
      actor: { email: session.email, userId: session.user_id, role: session.role },
      command: { kind: 'approve', publish: parsed.data.publish },
    });

    const slackConfig = slackModerationConfig((name) => envValue(name, c));

    if (slackConfig) await syncSubmissionCard(c, slackConfig, result.submission.id).catch(() => undefined);

    return c.json({ submission: result.submission, event_id: result.eventId });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) {
      if (error.code === 'not_found') return c.json({ error: error.message }, 404);
      if (error.code === 'already_rejected') return c.json({ error: error.message }, 409);

      return c.json({ error: 'Unable to approve event submission.' }, 503);
    }

    throw error;
  }
});

app.post('/api/admin/event-submissions/:submissionId/reject', async (c) => {
  const parsed = eventSubmissionRejectSchema.safeParse(await c.req.json().catch(() => ({})));

  if (!parsed.success) return c.json({ error: 'Choose a valid rejection reason and check the message lengths.' }, 400);
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.email) return c.json({ error: 'Organizer session required.' }, 401);

  try {
    const result = await eventSubmissionLifecycleForRequest(c).review({
      submissionId: c.req.param('submissionId'),
      actor: { email: session.email, userId: session.user_id, role: session.role },
      command: {
        kind: 'reject',
        category: parsed.data.category,
        organizerMessage: parsed.data.organizer_message,
        internalNote: parsed.data.internal_note,
      },
    });

    const slackConfig = slackModerationConfig((name) => envValue(name, c));

    if (slackConfig) await syncSubmissionCard(c, slackConfig, result.submission.id).catch(() => undefined);

    return c.json({ submission: result.submission });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) {
      if (error.code === 'not_found') return c.json({ error: error.message }, 404);
      if (error.code === 'already_approved') return c.json({ error: error.message }, 409);

      return c.json({ error: 'Unable to reject event submission.' }, 503);
    }

    throw error;
  }
});

app.post('/api/admin/event-submission-amendments/:amendmentId/review', async (c) => {
  const parsed = eventSubmissionAmendmentDecisionSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Check the amendment decision.' }, 400);
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.email) return c.json({ error: 'Organizer session required.' }, 401);
  try {
    const amendment = await eventSubmissionLifecycleForRequest(c).management.review({
      amendmentId: c.req.param('amendmentId'),
      actor: { email: session.email, userId: session.user_id, role: session.role },
      approve: parsed.data.approve,
      organizerMessage: parsed.data.organizer_message,
    });

    return c.json({ amendment });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 409);

    throw error;
  }
});

app.post('/api/admin/event-submissions/:submissionId/withdraw', async (c) => {
  const parsed = z.object({ organizer_message: z.string().trim().min(1, 'Add a message for the organizer.').max(1200) }).strict().safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Add a removal message.' }, 400);
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.email) return c.json({ error: 'Organizer session required.' }, 401);
  try {
    const result = await eventSubmissionLifecycleForRequest(c).review({
      submissionId: c.req.param('submissionId'),
      actor: { email: session.email, userId: session.user_id, role: session.role },
      command: { kind: 'withdraw', organizerMessage: parsed.data.organizer_message },
    });

    return c.json({ submission: result.submission });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 409);

    throw error;
  }
});

app.post('/api/admin/event-submissions/:submissionId/management-link', async (c) => {
  const submissionId = eventSubmissionIdSchema.safeParse(c.req.param('submissionId'));

  if (!submissionId.success) return c.json({ error: 'Invalid event submission.' }, 400);

  try {
    const session = c.get('adminSession') ?? await getAdminSession(c);

    if (!session.authenticated || !session.email) return c.json({ error: 'Organizer session required.' }, 401);
    const link = await eventSubmissionLifecycleForRequest(c).management.copyLink({
      submissionId: submissionId.data,
      actor: { email: session.email, userId: session.user_id, role: session.role },
    });
    const managementUrl = eventSubmissionManagementUrl(link.id, c);

    if (!managementUrl) {
      console.error(JSON.stringify({ event: 'event_submission_management_token_secret_missing', request_id: c.get('requestId') ?? null }));

      return c.json({ error: 'Event management links are not configured.' }, 503);
    }
    c.header('Cache-Control', 'no-store');

    return c.json({ management_url: managementUrl, expires_at: link.expires_at });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) {
      return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 503);
    }

    throw error;
  }
});

app.post('/api/admin/event-submissions/:submissionId/emails/:kind/retry', async (c) => {
  const parsedKind = eventSubmissionEmailKindSchema.safeParse(c.req.param('kind'));

  if (!parsedKind.success) return c.json({ error: 'Unknown submission email type.' }, 400);

  try {
    const result = await sendPendingEventSubmissionEmails(c, {
      submissionId: c.req.param('submissionId'),
      kinds: [parsedKind.data],
      statuses: ['pending', 'failed'],
      limit: 1,
    });

    if (!result.configured) {
      return c.json({ error: 'Community event email delivery is not configured.' }, 503);
    }
    if (result.accepted.length === 0 && result.failed.length === 0) {
      return c.json({ error: 'This email has already been accepted or was not queued.' }, 409);
    }
    if (result.failed.length > 0) {
      return c.json({ error: result.failureMessage ?? 'The email provider did not accept this delivery. It remains available to retry.' }, 502);
    }

    await auditAdminAction(c, {
      action: 'event_submission.email_retry',
      targetType: 'event_submission',
      targetId: c.req.param('submissionId'),
      metadata: { kind: parsedKind.data },
    });

    return c.json({ accepted: true, kind: parsedKind.data });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) {
      return c.json({ error: 'Unable to retry this submission email.' }, 503);
    }

    throw error;
  }
});

app.post('/api/admin/event-submissions/:submissionId/replies/:replyId/slack/retry', async (c) => {
  const submissionId = eventSubmissionIdSchema.safeParse(c.req.param('submissionId'));
  const replyId = eventSubmissionIdSchema.safeParse(c.req.param('replyId'));

  if (!submissionId.success || !replyId.success) {
    return c.json({ error: 'Invalid submission reply.' }, 400);
  }

  try {
    const reply = await getEventSubmissionReply(submissionId.data, replyId.data, c);
    const slackWebhookUrl = envValue('SLACK_EVENT_SUBMISSION_WEBHOOK_URL', c)?.trim();

    if (!slackWebhookUrl) {
      const error = 'Slack notifications are not configured.';

      await updateEventSubmissionReplySlackStatus(reply.id, { status: 'failed', error }, c);

      return c.json({ error }, 503);
    }

    try {
      await sendEventSubmissionReplyToSlack({
        webhookUrl: slackWebhookUrl,
        eventTitle: reply.subject || 'Community event submission',
        senderEmail: reply.sender_email,
        subject: reply.subject,
        bodyExcerpt: boundedSlackExcerpt(reply.body_text),
        receivedAt: reply.received_at,
        dashboardUrl: eventSubmissionDashboardUrl(submissionId.data, c),
      });
      await updateEventSubmissionReplySlackStatus(reply.id, { status: 'sent' }, c);
      await auditAdminAction(c, {
        action: 'event_submission.reply_slack_retry',
        targetType: 'event_submission',
        targetId: submissionId.data,
        metadata: { reply_id: reply.id, outcome: 'sent' },
      });

      return c.json({ sent: true });
    } catch (error) {
      const message = error instanceof SlackWebhookError ? error.message : 'Slack notification failed.';

      await updateEventSubmissionReplySlackStatus(reply.id, { status: 'failed', error: message }, c);
      await auditAdminAction(c, {
        action: 'event_submission.reply_slack_retry',
        targetType: 'event_submission',
        targetId: submissionId.data,
        metadata: { reply_id: reply.id, outcome: 'failed' },
      });

      return c.json({ error: message }, 502);
    }
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) {
      if (error.code === 'not_found') return c.json({ error: error.message }, 404);

      return c.json({ error: 'Unable to retry this Slack notification.' }, 503);
    }

    throw error;
  }
});

app.get('/api/admin/audit-log', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const parsed = auditLogQuerySchema.safeParse({
    limit: c.req.query('limit'),
    actor: c.req.query('actor'),
    action: c.req.query('action'),
    target_type: c.req.query('target_type'),
  });

  if (!parsed.success) {
    return c.json({ error: 'Invalid audit log filters.' }, 400);
  }

  try {
    return c.json(await operationsReadModelForRequest(c).load({
      limit: parsed.data.limit,
      actor: parsed.data.actor || undefined,
      action: parsed.data.action || undefined,
      targetType: parsed.data.target_type || undefined,
    }));
  } catch (error) {
    if (error instanceof OperationsReadModelError) return c.json({ error: error.message }, 500);

    throw error;
  }
});

app.get('/api/admin/email-previews', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const catalog = emailPreviewCatalog();

  return c.json({
    ...catalog,
    previews: catalog.previews.map(({ html: _html, ...preview }) => preview),
  }, 200, {
    'Cache-Control': 'private, no-store',
  });
});

app.get('/api/admin/email-previews/:previewId/html', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const previewId = z.string().regex(/^[a-z0-9_]+$/).safeParse(c.req.param('previewId'));

  if (!previewId.success) return c.json({ error: 'Email preview not found.' }, 404);
  const preview = emailPreviewCatalog().previews.find((candidate) => candidate.id === previewId.data);

  if (!preview) return c.json({ error: 'Email preview not found.' }, 404);

  return c.html(preview.html, 200, {
    'Cache-Control': 'private, no-store',
    'Content-Disposition': 'inline',
  });
});

app.post('/api/admin/email-previews/:previewId/send-test', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const originError = assertAdminOrigin(c);

  if (originError) return originError;

  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || session.role !== 'owner' || !session.email || !z.string().email().safeParse(session.email).success) {
    return c.json({ error: 'Owner session email is unavailable.' }, 403);
  }

  const previewId = z.string().regex(/^[a-z0-9_]+$/).safeParse(c.req.param('previewId'));
  const preview = previewId.success ? emailPreviewCatalog().previews.find(candidate => candidate.id === previewId.data) : null;

  if (!preview) return c.json({ error: 'Email preview not found.' }, 404);

  const apiKey = envValue('RESEND_API_KEY', c)?.trim();

  if (!apiKey) return c.json({ error: 'Email delivery is not configured.' }, 503);

  const rateLimit = await consumePublicRateLimit(c, {
    action: 'email_preview_test_send',
    clientKey: session.membership_id ?? session.user_id ?? session.email,
    maxAttempts: 10,
    windowSeconds: 10 * 60,
  });

  if (!rateLimit.allowed) {
    c.header('Retry-After', String(rateLimit.retryAfterSeconds));

    return c.json({ error: rateLimit.unavailable ? 'Test sending is temporarily unavailable.' : 'Please wait before sending another test email.' }, rateLimit.unavailable ? 503 : 429);
  }

  try {
    await sendResendEmailBatch({
      apiKey,
      idempotencyKey: `email-preview:${crypto.randomUUID()}`,
      emails: [{ from: preview.from, to: [session.email], subject: `[Test] ${preview.subject}`, html: preview.html, text: preview.text }],
    });

    return c.json({ status: 'accepted', recipient: session.email });
  } catch {
    return c.json({ error: 'The email provider could not accept the test message.' }, 502);
  }
});

app.get('/api/admin/archived-events', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  try {
    return c.json({
      events: await getArchivedEvents(c),
      auth_mode: 'supabase',
    });
  } catch (error) {
    return internalErrorResponse(c, 'archived_events_read_failed', error, 'Unable to load archived events.');
  }
});

app.get('/api/admin/presentation-forms', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  try {
    const { events, editions, targets } = await listOpenShortLinkTargets(c);
    const openKeys = new Set(targets.map(shortLinkTargetKey));
    const presentationTargets = targets.filter((target) => target.destination === 'volunteer_intake' || target.destination === 'conference_cfp' || target.destination === 'conference_ticket_purchase');

    for (const event of events.filter((item) => item.series_type === 'monthly')) {
      presentationTargets.push({ destination: 'event_feedback', eventId: event.id, conferenceEditionId: null, destinationPath: `/feedback/${event.id}` });
    }

    return c.json({
      forms: presentationTargets.map((target) => {
        const event = events.find((item) => item.id === target.eventId);
        const edition = editions.find((item) => item.id === target.conferenceEditionId);

        return {
          key: shortLinkTargetKey(target),
          available: openKeys.has(shortLinkTargetKey(target)),
          destination: target.destination,
          event_id: target.eventId,
          conference_year: edition?.year ?? null,
          label: target.destination === 'conference_ticket_purchase' ? 'DevCon26 tickets' : event?.name ?? edition?.name ?? 'Volunteer form',
          event_date: event?.event_date ?? null,
          series_type: event?.series_type ?? null,
        };
      }),
    });
  } catch (error) {
    return internalErrorResponse(c, 'presentation_forms_read_failed', error, 'Unable to load available forms.');
  }
});

app.get('/api/admin/short-links', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.membership_id) return c.json({ error: 'Owner access required.' }, 401);
  try {
    const [existingLinks, openDestinations] = await Promise.all([
      listShortLinks(c),
      listOpenShortLinkTargets(c),
    ]);
    const activeTargetKeys = new Set(existingLinks
      .filter((link) => link.status === 'active')
      .map((link) => shortLinkTargetKey({
        destination: link.destination,
        eventId: link.event_id,
        conferenceEditionId: link.conference_edition_id,
      })));
    let reconciledOpenDestination = false;

    for (const target of openDestinations.targets) {
      if (activeTargetKeys.has(shortLinkTargetKey(target))) continue;
      reconciledOpenDestination = true;
      const { link, created } = await ensureActiveShortLink({
        destination: target.destination,
        eventId: target.eventId,
        conferenceEditionId: target.conferenceEditionId,
        createdByMembershipId: session.membership_id,
      }, c);

      if (created) {
        await auditAdminAction(c, {
          action: 'short_link.created', targetType: 'short_link', targetId: link.id,
          metadata: { code: link.code, destination: link.destination, destination_path: target.destinationPath, source: 'registry_sync' },
        });
      }
    }
    const links = reconciledOpenDestination ? await listShortLinks(c) : existingLinks;
    const eventById = new Map(openDestinations.events.map((event) => [event.id, event]));
    const editionById = new Map(openDestinations.editions.map((edition) => [edition.id, edition]));

    return c.json({
      links: links.map((link) => ({
        ...link,
        url: shortLinkPublicUrl(link.code, c),
        label: link.destination === 'conference_ticket_purchase'
          ? 'DevCon26 tickets'
          : link.destination === 'volunteer_intake'
          ? 'Volunteer form'
          : link.destination === 'volunteer_follow_up_test'
            ? 'Volunteer follow-up test'
          : link.destination === 'event_feedback'
            ? `${eventById.get(link.event_id ?? '')?.name ?? 'Event'} feedback`
            : link.destination === 'conference_cfp'
            ? (editionById.get(link.conference_edition_id ?? '')?.name ?? 'Conference Call for Speakers')
            : (eventById.get(link.event_id ?? '')?.name ?? 'Event'),
      })),
    });
  } catch (error) {
    return internalErrorResponse(c, 'short_links_read_failed', error, 'Unable to load short links.');
  }
});

app.post('/api/admin/short-links/ensure', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer']);

  if (adminError) return adminError;
  const parsed = shortLinkCreateSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Choose a valid public destination.' }, 400);
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.membership_id) return c.json({ error: 'Organizer access required.' }, 401);

  try {
    const { eventId, conferenceEditionId, destinationPath } = await prepareShortLinkTarget(parsed.data, c);
    const { link, created } = await ensureActiveShortLink({
      destination: parsed.data.destination,
      eventId,
      conferenceEditionId,
      createdByMembershipId: session.membership_id,
    }, c);

    if (created) {
      await auditAdminAction(c, {
        action: 'short_link.created', targetType: 'short_link', targetId: link.id,
        metadata: { code: link.code, destination: link.destination, destination_path: destinationPath },
      });
    }

    return c.json({ ...link, url: shortLinkPublicUrl(link.code, c), destination_path: destinationPath, created });
  } catch (error) {
    if (error instanceof ShortLinkStorageError && error.code === 'not_found') return c.json({ error: error.message }, 409);

    return internalErrorResponse(c, 'short_link_ensure_failed', error, 'Unable to prepare the short link.');
  }
});

app.post('/api/admin/short-links/:linkId/regenerate', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const linkId = z.string().uuid().safeParse(c.req.param('linkId'));

  if (!linkId.success) return c.json({ error: 'Invalid short link.' }, 400);
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || !session.membership_id) return c.json({ error: 'Owner access required.' }, 401);
  try {
    const link = await regenerateActiveShortLink({ linkId: linkId.data, createdByMembershipId: session.membership_id }, c);

    await auditAdminAction(c, {
      action: 'short_link.regenerated', targetType: 'short_link', targetId: link.id,
      metadata: { code: link.code, destination: link.destination },
    });

    return c.json({ ...link, url: shortLinkPublicUrl(link.code, c) });
  } catch (error) {
    if (error instanceof ShortLinkStorageError && error.code === 'not_found') return c.json({ error: error.message }, 404);

    return internalErrorResponse(c, 'short_link_regenerate_failed', error, 'Unable to regenerate the short link.');
  }
});

app.delete('/api/admin/short-links/:linkId', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;
  const linkId = z.string().uuid().safeParse(c.req.param('linkId'));

  if (!linkId.success) return c.json({ error: 'Invalid short link.' }, 400);
  try {
    const link = await revokeShortLink(linkId.data, c);

    await auditAdminAction(c, {
      action: 'short_link.revoked', targetType: 'short_link', targetId: link.id,
      metadata: { code: link.code, destination: link.destination },
    });

    return c.json(link);
  } catch (error) {
    if (error instanceof ShortLinkStorageError && error.code === 'not_found') return c.json({ error: error.message }, 404);

    return internalErrorResponse(c, 'short_link_revoke_failed', error, 'Unable to revoke the short link.');
  }
});

app.get('/api/internal/short-links/:code', async (c) => {
  if (!shortLinkResolverAuthorized(c)) return c.json({ error: 'Not found.' }, 404);
  const code = c.req.param('code');

  if (!isSupportedShortLinkCode(code)) return c.json({ error: 'Not found.' }, 404);
  try {
    if (MARKETING_SHORT_LINK_CODE_PATTERN.test(code)) {
      const link = await resolveShortLink(code, c);

      if (!link) return c.json({ error: 'Not found.' }, 404);
      const destinationPath = await shortLinkDestinationPath(link, c);

      if (!destinationPath) return c.json({ error: 'Not found.' }, 404);

      return c.json({ destination_path: destinationPath }, 200, { 'Cache-Control': 'no-store' });
    }

    const secret = secureSharedSecret(envValue('SPEAKER_INTAKE_LINK_TOKEN_SECRET', c));

    if (!secret) return c.json({ error: 'Not found.' }, 404);

    let link: SpeakerIntakeLink | undefined;

    if (SPEAKER_INTAKE_SHORT_LINK_CODE_PATTERN.test(code)) {
      link = await getSpeakerIntakeLinkByCapability(code);
      if (!link || !verifySelectedSpeakerShortCode(code, link.id, link.event_id, secret)) {
        return c.json({ error: 'Not found.' }, 404);
      }
    } else if (LEGACY_SPEAKER_INTAKE_SHORT_LINK_CODE_PATTERN.test(code)) {
      const linkId = selectedSpeakerLinkIdFromShortCode(code);

      if (!linkId) return c.json({ error: 'Not found.' }, 404);
      link = await getSpeakerIntakeLinkById(linkId);
      if (!link || !verifyLegacySelectedSpeakerShortCode(code, link.id, link.event_id, secret)) {
        return c.json({ error: 'Not found.' }, 404);
      }
    }

    if (!link || link.purpose !== 'selected_speaker_confirmation' || speakerIntakeTokenHash(code) !== link.token_hash) {
      return c.json({ error: 'Not found.' }, 404);
    }
    const submission = link.speaker_submission_id
      ? await getSpeakerSubmissionById(link.speaker_submission_id)
      : null;
    const [event, completedSelectedTalk] = await Promise.all([
      getEventById(link.event_id, c),
      link.used_talk_id ? getTalkById(link.used_talk_id) : undefined,
    ]);
    const slidesUpdateAccess = event
      ? selectedSpeakerSlidesUpdateAccess(link, submission, event, link.event_id, completedSelectedTalk)
      : null;

    const linkError = speakerIntakeLinkError(link);
    const selectedLinkError = selectedSpeakerIntakeLinkError(link, submission, link.event_id);

    if ((linkError || selectedLinkError) && !slidesUpdateAccess) {
      return c.json({ error: 'Not found.' }, 404);
    }
    const destinationPath = `/speaker-talks/${encodeURIComponent(link.event_id)}/${encodeURIComponent(code)}`;

    return c.json({ destination_path: destinationPath }, 200, { 'Cache-Control': 'no-store' });
  } catch (error) {
    return internalErrorResponse(c, 'short_link_resolve_failed', error, 'Not found.');
  }
});

function buildPublicAttendanceRegulars(events: Awaited<ReturnType<typeof getAllEvents>>, imports: Awaited<ReturnType<typeof getAttendanceImports>>) {
  const people = new Map<string, {
    key: string;
    name: string;
    registeredEvents: Set<string>;
    checkedInEvents: Set<string>;
    lastSeenAt: string | null;
  }>();
  const ledger = buildAttendanceLedger(events, imports);

  for (const month of ledger.filter((item) => item.has_import)) {
    for (const eventItem of month.events) {
      if (!eventItem.import) continue;

      for (const record of eventItem.import.records) {
        const key = record.email?.trim().toLowerCase() || record.guest_id;
        const existing = people.get(key) ?? {
          key,
          name: record.name || 'Community member',
          registeredEvents: new Set<string>(),
          checkedInEvents: new Set<string>(),
          lastSeenAt: null,
        };

        existing.name = existing.name || record.name || 'Community member';
        existing.registeredEvents.add(eventItem.event.id);
        if (record.checked_in_at) existing.checkedInEvents.add(eventItem.event.id);
        if (!existing.lastSeenAt || new Date(eventItem.event.event_date).getTime() > new Date(existing.lastSeenAt).getTime()) {
          existing.lastSeenAt = eventItem.event.event_date;
        }
        people.set(key, existing);
      }
    }
  }

  function regularRank(
    a: {
      name: string;
      registered_count: number;
      checked_in_count: number;
      check_in_rate: number;
      last_seen_at: string | null;
    },
    b: {
      name: string;
      registered_count: number;
      checked_in_count: number;
      check_in_rate: number;
      last_seen_at: string | null;
    },
  ) {
    return (
      b.checked_in_count - a.checked_in_count
      || b.check_in_rate - a.check_in_rate
      || b.registered_count - a.registered_count
      || new Date(b.last_seen_at ?? 0).getTime() - new Date(a.last_seen_at ?? 0).getTime()
      || a.name.localeCompare(b.name)
    );
  }

  return Array.from(people.values())
    .map((person) => ({
      key: person.key,
      name: person.name,
      registered_count: person.registeredEvents.size,
      checked_in_count: person.checkedInEvents.size,
      check_in_rate: person.registeredEvents.size === 0 ? 0 : person.checkedInEvents.size / person.registeredEvents.size,
      last_seen_at: person.lastSeenAt,
    }))
    .filter((person) => person.checked_in_count > 1 || person.registered_count > 1)
    .sort(regularRank)
    .slice(0, 3);
}

app.get('/api/overview', async (c) => {
  const [events, talks, attendanceImports] = await Promise.all([
    getAllEvents(c),
    getAllTalks(),
    getAttendanceImports(),
  ]);
  const regulars = buildPublicAttendanceRegulars(events, attendanceImports);

  return c.json({ events, talks, regulars });
});

app.get('/api/public/meetups', async (c) => {
  setPublicApiCache(c);

  return c.json({
    data: await publicMeetupsForApi(c),
    meta: {
      source: 'devcongress-comm',
      version: 1,
    },
  });
});

app.get('/api/public/events', async (c) => {
  setPublicApiCache(c);

  return c.json({
    data: await publicEventsForApi(c),
    meta: {
      source: 'events-management',
      version: 1,
    },
  });
});

app.get('/api/public/events/:slug', async (c) => {
  const slug = c.req.param('slug').trim();

  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,239}$/.test(slug)) {
    return c.json({ error: 'Event not found' }, 404);
  }

  setPublicApiCache(c);
  const event = (await publicEventsForApi(c)).find((item) => item.slug === slug);

  if (!event) return c.json({ error: 'Event not found' }, 404);

  return c.json({
    data: event,
    meta: {
      source: 'events-management',
      version: 1,
    },
  });
});

app.get('/api/admin/events-preview', async (c) => {
  c.header('Cache-Control', 'private, no-store');

  return c.json({
    data: await publicEventPreviewMeetups(c),
    meta: {
      source: 'events-management-preview',
      version: 1,
    },
  });
});

app.get('/api/admin/events-preview/:slug', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const slug = c.req.param('slug');
  const event = (await publicEventPreviewMeetups(c))
    .find((item) => item.slug === slug || item.id === slug);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  return c.json({ data: event });
});

async function openEventSubmissionManagement(c: Context) {
  const linkId = verifiedEventSubmissionManagementLink(eventSubmissionManagementCapability(c), c);

  if (!linkId) return c.json({ error: 'This event link is no longer available.' }, 404);
  const rateLimitError = await enforcePublicRateLimit(c, { action: `event_submission_manage:${linkId}`, clientKey: publicClientKey(c), maxAttempts: 30, windowSeconds: 60 * 60 }, 'This event link has received several attempts. Please try again later.');

  if (rateLimitError) return rateLimitError;
  try {
    const management = await eventSubmissionLifecycleForRequest(c).management.open(linkId);

    return c.json({ management });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 503);

    throw error;
  }
}

app.get('/api/public/event-submissions/management', openEventSubmissionManagement);
app.get('/api/public/event-submissions/manage/:capability', openEventSubmissionManagement);

async function saveEventSubmissionManagement(c: Context) {
  const linkId = verifiedEventSubmissionManagementLink(eventSubmissionManagementCapability(c), c);

  if (!linkId) return c.json({ error: 'This event link is no longer available.' }, 404);
  const rateLimitError = await enforcePublicRateLimit(c, { action: `event_submission_manage:${linkId}`, clientKey: publicClientKey(c), maxAttempts: 10, windowSeconds: 60 * 60 }, 'This event link has received several attempts. Please try again later.');

  if (rateLimitError) return rateLimitError;
  const parsed = eventSubmissionAmendmentSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the event changes.' }, 400);
  try {
    const amendment = await eventSubmissionLifecycleForRequest(c).management.saveDraft({ linkId, changes: parsed.data });

    return c.json({ amendment });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 409);

    throw error;
  }
}

app.put('/api/public/event-submissions/management', saveEventSubmissionManagement);
app.put('/api/public/event-submissions/manage/:capability', saveEventSubmissionManagement);

// Cover uploads have their own narrow multipart endpoint so ordinary amendment
// drafts remain under the small public JSON ceiling.
async function saveEventSubmissionManagementWithCover(c: Context) {
  const linkId = verifiedEventSubmissionManagementLink(eventSubmissionManagementCapability(c), c);

  if (!linkId) return c.json({ error: 'This event link is no longer available.' }, 404);

  const rateLimitError = await enforcePublicRateLimit(c, { action: `event_submission_manage:${linkId}`, clientKey: publicClientKey(c), maxAttempts: 10, windowSeconds: 60 * 60 }, 'This event link has received several attempts. Please try again later.');

  if (rateLimitError) return rateLimitError;

  try {
    await eventSubmissionLifecycleForRequest(c).management.open(linkId);
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 409);

    throw error;
  }

  const form = await c.req.raw.formData().catch(() => null);

  if (!form) return c.json({ error: 'Choose a cover image and check the event changes.' }, 400);

  const values: Record<string, string> = {};
  let cover: File | null = null;
  const allowedFields = new Set([...Object.keys(eventSubmissionAmendmentSchema.shape), 'cover']);

  for (const [key, value] of form.entries()) {
    if (!allowedFields.has(key) || values[key] !== undefined || (key === 'cover' && cover)) {
      return c.json({ error: 'Check the event changes.' }, 400);
    }
    if (key === 'cover') {
      if (!isUploadedFile(value) || !value.name) return c.json({ error: 'Choose a cover image.' }, 400);
      cover = value;
    } else if (typeof value === 'string') {
      values[key] = value;
    } else {
      return c.json({ error: 'Check the event changes.' }, 400);
    }
  }
  if (!cover) return c.json({ error: 'Choose a cover image.' }, 400);

  const parsed = eventSubmissionAmendmentSchema.safeParse(values);

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the event changes.' }, 400);
  const fileError = validateMeetupMediaFile(cover) ?? await validateMeetupMediaContent(cover);

  if (fileError) return c.json({ error: fileError }, 400);

  try {
    const uploadedCover = await uploadEventSubmissionCover(cover, c);
    let amendment;

    try {
      amendment = await eventSubmissionLifecycleForRequest(c).management.saveDraft({
        linkId,
        changes: { ...parsed.data, cover_url: uploadedCover.publicUrl },
      });
    } catch (error) {
      await removeMeetupMedia(uploadedCover.path, c);

      throw error;
    }

    return c.json({ amendment });
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 409);

    throw error;
  }
}

app.put('/api/public/event-submissions/management/with-cover', saveEventSubmissionManagementWithCover);
app.put('/api/public/event-submissions/manage/:capability/with-cover', saveEventSubmissionManagementWithCover);

async function submitEventSubmissionManagement(c: Context) {
  const linkId = verifiedEventSubmissionManagementLink(eventSubmissionManagementCapability(c), c);

  if (!linkId) return c.json({ error: 'This event link is no longer available.' }, 404);
  const rateLimitError = await enforcePublicRateLimit(c, { action: `event_submission_manage_submit:${linkId}`, clientKey: publicClientKey(c), maxAttempts: 5, windowSeconds: 60 * 60 }, 'This event link has received several attempts. Please try again later.');

  if (rateLimitError) return rateLimitError;
  try {
    const amendment = await eventSubmissionLifecycleForRequest(c).management.submit({ linkId });

    return c.json({ amendment }, 202);
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) return c.json({ error: error.message }, error.code === 'not_found' ? 404 : 409);

    throw error;
  }
}

app.post('/api/public/event-submissions/management/submit', submitEventSubmissionManagement);
app.post('/api/public/event-submissions/manage/:capability/submit', submitEventSubmissionManagement);

type PublicEventSubmissionPayload = z.infer<typeof eventSubmissionSchema>;

function isUploadedFile(value: unknown): value is File {
  return typeof value === 'object'
    && value !== null
    && 'name' in value
    && 'arrayBuffer' in value
    && typeof (value as { name?: unknown }).name === 'string'
    && typeof (value as { arrayBuffer?: unknown }).arrayBuffer === 'function';
}

function eventSubmissionValidationError(parsed: { error: z.ZodError<PublicEventSubmissionPayload> }) {
  const fieldErrors = Object.fromEntries(
    Object.entries(parsed.error.flatten().fieldErrors)
      .flatMap(([field, messages]) => messages?.[0] ? [[field, messages[0]]] : []),
  );

  return { error: { code: 'validation_failed', message: 'Check the event details and try again.', field_errors: fieldErrors } };
}

async function submitPublicEventSubmission(
  c: Context,
  parsedData: PublicEventSubmissionPayload,
  cover: File | null,
) {
  if (!publicEventSubmissionsEnabled(envValue('PUBLIC_EVENT_SUBMISSIONS_ENABLED', c))) {
    return c.json({
      error: {
        code: 'submissions_disabled',
        message: 'Event submissions are not currently accepting new proposals.',
      },
    }, 503);
  }

  const expectedHostnames = eventSubmissionTurnstileHostnames(c);

  if (envValue('NODE_ENV', c) === 'production' && expectedHostnames.length === 0) {
    console.error(JSON.stringify({
      event: 'turnstile_configuration_missing',
      action: EVENT_SUBMISSION_TURNSTILE_ACTION,
      request_id: c.get('requestId') ?? null,
    }));

    return c.json({
      error: {
        code: 'verification_unavailable',
        message: 'Human verification is temporarily unavailable. Please try again later.',
      },
    }, 503);
  }

  const turnstileSecret = envValue('TURNSTILE_SECRET_KEY', c)?.trim();

  if (!turnstileSecret) {
    if (envValue('NODE_ENV', c) === 'production' || parsedData.turnstile_token) {
      return c.json({
        error: {
          code: 'verification_unavailable',
          message: 'Human verification is temporarily unavailable. Please try again later.',
        },
      }, 503);
    }
  } else {
    if (parsedData.turnstile_action !== EVENT_SUBMISSION_TURNSTILE_ACTION) {
      return c.json({
        error: {
          code: 'verification_failed',
          message: 'Human verification did not match this form. Please try again.',
        },
      }, 400);
    }
    const verification = await validateTurnstileToken({
      token: parsedData.turnstile_token,
      secretKey: turnstileSecret,
      remoteIp: publicClientIp(c),
      expectedAction: EVENT_SUBMISSION_TURNSTILE_ACTION,
      expectedHostname: expectedHostnames,
    });

    if (!verification.ok) {
      return c.json({
        error: {
          code: verification.status === 503 ? 'verification_unavailable' : 'verification_failed',
          message: verification.error,
        },
      }, verification.status);
    }
  }

  for (const limit of [
    {
      action: 'event_submission_client',
      clientKey: publicClientKey(c),
      maxAttempts: 5,
      windowSeconds: 60 * 60,
    },
    {
      action: 'event_submission_email',
      clientKey: parsedData.organizer_email,
      maxAttempts: 3,
      windowSeconds: 24 * 60 * 60,
    },
  ]) {
    const rateLimit = await consumePublicRateLimit(c, limit);

    if (!rateLimit.allowed) {
      c.header('Retry-After', String(rateLimit.retryAfterSeconds));

      return c.json({
        error: {
          code: rateLimit.unavailable ? 'submission_unavailable' : 'rate_limited',
          message: rateLimit.unavailable
            ? 'Event submissions are temporarily unavailable. Please try again shortly.'
            : 'Too many event submissions. Please try again later.',
        },
      }, rateLimit.unavailable ? 503 : 429);
    }
  }

  const emailAssessment = await assessPublicSubmissionEmail(c, parsedData.organizer_email);

  if (emailAssessment.status === 'invalid') {
    return c.json({
      error: {
        code: 'validation_failed',
        message: 'Check the event details and try again.',
        field_errors: { organizer_email: emailAssessment.message },
        ...(emailAssessment.suggestion ? { suggestion: emailAssessment.suggestion } : {}),
      },
    }, 422);
  }

  if (cover) {
    const fileError = validateMeetupMediaFile(cover) ?? await validateMeetupMediaContent(cover);

    if (fileError) return c.json({ error: { code: 'validation_failed', message: fileError, field_errors: { cover: fileError } } }, 400);
  }

  try {
    const { turnstile_action: _action, turnstile_token: _token, ...input } = parsedData;
    const uploadedCover = cover ? await uploadEventSubmissionCover(cover, c) : null;
    let submission;

    try {
      submission = await eventSubmissionLifecycleForRequest(c).submit({ ...input, cover_url: uploadedCover?.publicUrl ?? null });
    } catch (error) {
      if (uploadedCover) await removeMeetupMedia(uploadedCover.path, c);

      throw error;
    }
    await notifyEventSubmissionChannel(submission, c);

    return c.json({
      data: {
        id: submission.id,
        status: 'pending' as const,
        submitted_at: submission.created_at,
      },
      meta: { version: 1 as const },
    }, 202);
  } catch (error) {
    if (error instanceof EventSubmissionStorageError) {
      return c.json({
        error: {
          code: 'submission_unavailable',
          message: 'Event submissions are temporarily unavailable. Please try again later.',
        },
      }, 503);
    }

    throw error;
  }
}

app.post('/api/public/event-submissions', async (c) => {
  const parsed = eventSubmissionSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json(eventSubmissionValidationError(parsed), 400);

  return submitPublicEventSubmission(c, parsed.data, null);
});

app.post('/api/public/event-submissions/with-cover', async (c) => {
  if (!publicEventSubmissionsEnabled(envValue('PUBLIC_EVENT_SUBMISSIONS_ENABLED', c))) {
    return c.json({
      error: {
        code: 'submissions_disabled',
        message: 'Event submissions are not currently accepting new proposals.',
      },
    }, 503);
  }

  const parseLimitError = await enforcePublicRateLimit(c, {
    action: 'event_submission_cover_parse',
    clientKey: publicClientKey(c),
    maxAttempts: 10,
    windowSeconds: 60 * 60,
  }, 'Too many event submission uploads. Please try again later.');

  if (parseLimitError) return parseLimitError;

  const form = await c.req.raw.formData().catch(() => null);

  if (!form) return c.json({ error: { code: 'validation_failed', message: 'Choose an image and check the event details.', field_errors: {} } }, 400);

  const values: Record<string, string> = {};
  let cover: File | null = null;
  const allowedFields = new Set([...Object.keys(eventSubmissionSchema.shape), 'cover']);

  for (const [key, value] of form.entries()) {
    if (!allowedFields.has(key) || values[key] !== undefined || (key === 'cover' && cover)) {
      return c.json({ error: { code: 'validation_failed', message: 'Check the event details and try again.', field_errors: {} } }, 400);
    }
    if (key === 'cover') {
      if (!isUploadedFile(value) || !value.name) return c.json({ error: { code: 'validation_failed', message: 'Choose a cover image.', field_errors: { cover: 'Choose a cover image.' } } }, 400);
      cover = value;
    } else if (typeof value === 'string') {
      values[key] = value;
    } else {
      return c.json({ error: { code: 'validation_failed', message: 'Check the event details and try again.', field_errors: {} } }, 400);
    }
  }
  if (!cover) return c.json({ error: { code: 'validation_failed', message: 'Choose a cover image.', field_errors: { cover: 'Choose a cover image.' } } }, 400);
  const parsed = eventSubmissionSchema.safeParse(values);

  if (!parsed.success) return c.json(eventSubmissionValidationError(parsed), 400);

  return submitPublicEventSubmission(c, parsed.data, cover);
});

app.get('/api/public/archive', async (c) => {
  setPublicApiCache(c);

  return c.json(await publicArchivePayload(c));
});

app.get('/api/public/system-design/:eventId', async (c) => {
  setPublicApiCache(c);
  const payload = await publicSystemDesignRecapPayload(c.req.param('eventId'), c);

  if (!payload) return c.json({ error: 'System Design recap not available' }, 404);

  return c.json(payload);
});

app.get('/api/public/archive/:eventId', async (c) => {
  setPublicApiCache(c);
  const payload = await publicArchiveEventPayload(c.req.param('eventId'), c);

  if (!payload) {
    return c.json({ error: 'Archive event not found' }, 404);
  }

  return c.json(payload);
});

app.get('/api/public/home', async (c) => {
  setPublicApiCache(c);

  return c.json(await publicHomePayload(c));
});

app.get('/api/public/meetups/:slug', async (c) => {
  setPublicApiCache(c);
  const slug = c.req.param('slug');
  const meetups = await publicMeetupsForApi(c);
  const meetup = meetups.find((item) => item.slug === slug || item.id === slug);

  if (!meetup) {
    return c.json({ error: 'Meetup not found' }, 404);
  }

  return c.json({ data: meetup });
});

app.get('/api/public/meetups/:slug/talks', async (c) => {
  setPublicApiCache(c);
  const slug = c.req.param('slug');
  const meetups = await publicMeetupsForApi(c);
  const meetup = meetups.find((item) => item.slug === slug || item.id === slug);

  if (!meetup) {
    return c.json({ error: 'Meetup not found' }, 404);
  }

  const archiveItems = (await getTalksByEvent(meetup.id))
    .filter((talk) => talk.status === 'published')
    .map((talk) => toPublicArchiveTalk(talk, meetup))
    .slice(0, PUBLIC_EVENT_ARCHIVE_ITEM_LIMIT);

  return c.json({
    data: archiveItems,
    meta: {
      meetup_id: meetup.id,
      meetup_slug: meetup.slug,
      count: archiveItems.length,
    },
  });
});

app.get('/api/cfp/events/:eventId', async (c) => {
  c.header('Cache-Control', 'no-store');
  const event = await getEventByRegistrationKey(c.req.param('eventId'), c);

  if (!event || event.status !== 'cfp_open' || !canOpenCfpForEvent(event)) {
    return c.json({ error: 'CFP event not found' }, 404);
  }

  return c.json({
    id: event.id,
    name: event.name,
    description: event.description,
    event_date: event.event_date,
    status: event.status,
    series_type: resolveEventSeriesType(event),
    cfp_allowed_kinds: allowedCfpKinds(event.cfp_allowed_kinds),
  });
});

app.get('/api/registration/events/:eventId/calendar.ics', async (c) => {
  const event = await getEventByRegistrationKey(c.req.param('eventId'), c);
  const campaign = event ? await getRegistrationCampaign(event.id, c) : undefined;

  if (!event || !campaign || campaign.status === 'draft') {
    return c.json({ error: 'Event calendar not found.' }, 404);
  }

  const calendar = eventRegistrationCalendarFile({
    eventId: event.id,
    eventName: event.name,
    eventDate: event.event_date,
    eventEndDate: event.end_date,
    locationName: publicRegistrationLocation(event).name,
    eventUrl: publicEventDetailsUrl(event, c),
    onlineUrl: publicOnlineUrl(event),
    updatedAt: event.updated_at,
  });

  if (!calendar) {
    return c.json({ error: 'Event calendar not found.' }, 404);
  }

  return c.body(calendar.content, 200, {
    'Cache-Control': 'public, max-age=300',
    'Content-Disposition': `attachment; filename="${calendar.filename}"`,
    'Content-Type': 'text/calendar; charset=utf-8',
  });
});

app.get('/api/registration/events/:eventId', async (c) => {
  const event = await getEventByRegistrationKey(c.req.param('eventId'), c);
  const campaign = event ? await getRegistrationCampaign(event.id, c) : undefined;

  if (!event || !campaign || campaign.status === 'draft') {
    return c.json({ available: false, error: 'Registration is not available for this event.' }, 404);
  }

  const availability = registrationAvailability(campaign);
  const onlineUrl = publicOnlineUrl(event);
  const location = publicRegistrationLocation(event);

  return c.json({
    available: availability.available,
    unavailable_reason: availability.available ? null : availability.reason,
    event: {
      id: event.id,
      name: event.name,
      description: event.description,
      event_date: event.event_date,
      end_date: event.end_date ?? null,
      cover: event.cover ?? null,
      location: event.location_type === 'online' ? { name: location.name, label: location.name, url: location.url } : event.location ?? null,
      updated_at: event.updated_at,
      online_url: onlineUrl,
    },
    calendar: {
      google_url: googleCalendarUrl({
        eventName: event.name,
        eventDate: event.event_date,
        eventEndDate: event.end_date,
        locationName: location.name,
        eventUrl: publicEventDetailsUrl(event, c),
        onlineUrl,
      }),
      download_url: publicRegistrationCalendarUrl(event, c),
    },
    campaign: {
      status: campaign.status,
      description: campaign.description,
      opens_at: campaign.opens_at,
      closes_at: campaign.closes_at,
      waitlist_enabled: campaign.waitlist_enabled,
    },
  });
});

app.post('/api/registration/events/:eventId', async (c) => {
  const parsed = eventRegistrationSubmissionSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Please check your details and try again.' }, 400);
  }

  const event = await getEventByRegistrationKey(c.req.param('eventId'), c);
  const campaign = event ? await getRegistrationCampaign(event.id, c) : undefined;

  if (!event || !campaign || campaign.status === 'draft') {
    return c.json({ error: 'Registration is not available for this event.' }, 404);
  }

  const turnstileError = await requirePublicTurnstile(c, {
    token: parsed.data.turnstile_token,
    submittedAction: parsed.data.turnstile_action,
    expectedAction: EVENT_REGISTRATION_TURNSTILE_ACTION,
  });

  if (turnstileError) return turnstileError;

  const clientKey = publicClientKey(c);
  const clientLimitError = await enforcePublicRateLimit(c, {
    action: `event_registration:${event.id}`,
    clientKey,
    maxAttempts: 5,
    windowSeconds: 10 * 60,
  }, 'Too many registration attempts. Please wait a few minutes and try again.');

  if (clientLimitError) return clientLimitError;

  const emailLimitError = await enforcePublicRateLimit(c, {
    action: `event_registration_email:${event.id}`,
    clientKey: parsed.data.email,
    maxAttempts: 3,
    windowSeconds: 24 * 60 * 60,
  }, 'Too many registration attempts. Please try again later.');

  if (emailLimitError) return emailLimitError;

  const emailAssessment = await assessPublicSubmissionEmail(c, parsed.data.email);

  if (emailAssessment.status === 'invalid') {
    return c.json(publicEmailErrorPayload(emailAssessment), 422);
  }

  try {
    const registration = await registerForEvent({
      event_id: event.id,
      name: parsed.data.name,
      email: parsed.data.email,
    }, c);

    await dispatchRegistrationConfirmationEmails(event, c, {
      registrationId: registration.id,
      limit: 1,
      kinds: ['confirmation'],
    });

    return c.json({
      accepted: true,
      message: 'If this email can be registered, a confirmation will be sent shortly.',
    }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';

    if (message.includes('registration_duplicate')) {
      return c.json({
        accepted: true,
        message: 'If this email can be registered, a confirmation will be sent shortly.',
      }, 202);
    }
    if (message.includes('registration_closed')) {
      return c.json({ error: 'Registration is not open for this event.' }, 409);
    }
    if (message.includes('registration_full')) {
      return c.json({ error: 'This event is full and the waitlist is closed.' }, 409);
    }
    if (message.includes('registration_unavailable')) {
      return c.json({ error: 'Registration is not available for this event.' }, 404);
    }
    console.error(JSON.stringify({
      event: 'event_registration_failed',
      event_id: event.id,
      error_name: safeErrorName(error),
    }));

    return c.json({ error: 'We could not save your registration. Please try again.' }, 500);
  }
});

app.get('/api/events', async (c) => {
  return c.json(await getAllEvents(c));
});

app.get('/api/admin/venues/search', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const queryResult = z.string().trim().min(2).max(120).safeParse(c.req.query('q'));

  if (!queryResult.success) {
    return c.json({ error: 'Enter at least two characters to search Ghana venues.' }, 400);
  }

  const rateLimitError = await enforcePublicRateLimit(c, {
    action: 'admin_venue_search',
    clientKey: publicClientIp(c) ?? 'unknown-admin-client',
    maxAttempts: 60,
    windowSeconds: 60,
  }, 'Too many venue searches. Wait a moment and try again.');

  if (rateLimitError) return rateLimitError;

  const apiKey = envValue('GOOGLE_MAPS_PLACES_API_KEY', c)?.trim();

  if (!apiKey) {
    return c.json({ error: 'Venue search is not configured.' }, 503);
  }

  try {
    const venues = await searchGhanaVenues({ query: queryResult.data, apiKey });

    return c.json({ venues });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'ghana_venue_search_failed',
      provider_status: error instanceof GooglePlacesSearchError ? error.status : null,
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return c.json({ error: 'Venue search is temporarily unavailable.' }, 502);
  }
});

app.post('/api/events', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const body = await c.req.json();
  const parsed = createEventFormSchema.safeParse({
    cfp_allowed_kinds: body.cfp_allowed_kinds,
    name: body.name,
    description: body.description,
    event_date: body.event_date,
    format: body.format,
    series_type: body.series_type === null ? 'none' : body.series_type,
    end_date: body.end_date ?? '',
    slug: body.slug ?? '',
    cover: body.cover ?? '',
    location_kind: body.location_kind
      ?? (body.stream_url && (body.location?.name ?? body.location?.label) === 'Online' ? 'online' : 'physical'),
    physical_location_type: body.physical_location_type ?? (body.location?.url ? 'maps' : 'name'),
    location_place_id: body.location_place_id ?? '',
    require_ghana_venue_selection: Boolean(body.require_ghana_venue_selection),
    location_name: body.location?.name ?? body.location?.label ?? '',
    location_url: body.location?.url ?? '',
    stream_url: body.stream_url ?? '',
    publish_to_website: body.publish_to_website ?? true,
    registration_capacity: body.registration?.capacity ?? 100,
    registration_opens_at: body.registration?.opens_at ?? '',
    registration_closes_at: body.registration?.closes_at ?? '',
  });

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Event form is invalid.' }, 400);
  }

  const payload = toCreateEventApiPayload(parsed.data);

  // Older API clients can create hybrid events without the organizer form's
  // explicit location mode. Preserve their validated conference link while
  // keeping the new organizer workflow mutually exclusive.
  if (body.location_kind === undefined && body.stream_url) {
    payload.stream_url = safeHttpUrl(body.stream_url);
  }

  let event: Event | null = null;

  try {
    event = await createEvent({
      ...payload,
      registration_url: null,
      photos: normalizeEventPhotos(body.photos),
      location: payload.location,
      series_type: payload.series_type,
    }, c);
    event = await updateEvent(event.id, {
      registration_url: publicRegistrationUrl(event, c),
      status: payload.publish_to_website ? 'upcoming' : event.status,
    }, c);
    const registrationCampaign = await createRegistrationCampaign(event.id, payload.registration, c);

    await auditAdminAction(c, {
      action: 'event.create_native',
      targetType: 'event',
      targetId: event.id,
      metadata: {
        name: event.name,
        status: event.status,
        event_date: event.event_date,
        format: event.format ?? 'meetup',
        series_type: event.series_type,
        registration_campaign_id: registrationCampaign.id,
        registration_capacity: registrationCampaign.capacity,
      },
    });
    if (event.publish_to_website !== false && event.publication_status !== 'draft') {
      await notifyEventsChannel(event, 'organizer', c);
    }

    return c.json({ event, registration_campaign: registrationCampaign }, 201);
  } catch (error) {
    if (event) {
      await deleteEvent(event.id, c).catch(() => undefined);
    }

    return internalErrorResponse(c, 'event_create_failed', error, 'Unable to create the event.');
  }
});

app.get('/api/events/:eventId', async (c) => {
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  return c.json(event);
});

app.get('/api/events/:eventId/slack-announcement', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer']);

  if (adminError) return adminError;

  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);

  const eligible = eventIsEligibleForSlackAnnouncement(event);
  const [website, announcement] = await Promise.all([
    eventWebsitePublication(event, c),
    getEventSlackAnnouncement(event.id, c),
  ]);
  const slackUrl = await eventSlackAnnouncementPermalink(announcement, c);

  return c.json({
    announcement,
    eligible,
    website,
    slack_url: slackUrl,
    website_ready: website.state === 'published',
    website_status: website.http_status,
  });
});

app.get('/api/events/:eventId/page-monitor', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer']);

  if (adminError) return adminError;
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  try {
    const [monitor, organizerContact] = await Promise.all([
      ensureEventPageMonitor(event, c),
      eventPageMonitorOrganizerContact(event, c),
    ]);

    return c.json({ monitor, eligible: Boolean(monitor), organizer_contact: organizerContact });
  } catch (error) {
    return internalErrorResponse(c, 'event_page_monitor_read_failed', error, 'Unable to load registration page monitoring.');
  }
});

app.post('/api/events/:eventId/page-monitor/check', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer']);

  if (adminError) return adminError;
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  try {
    const current = await ensureEventPageMonitor(event, c);

    if (!current) return c.json({ error: 'Monitoring requires a future, published external event with a public HTTPS registration page.' }, 409);
    if (current.last_checked_at) {
      const canCheckAt = Date.parse(current.last_checked_at) + EVENT_PAGE_MONITOR_MANUAL_COOLDOWN_MS;

      if (canCheckAt > Date.now()) {
        return c.json({ error: 'This page was checked recently. Wait a few minutes before checking again.', can_check_at: new Date(canCheckAt).toISOString() }, 429);
      }
    }
    const monitor = await checkEventPage(event, c);
    const organizerContact = await eventPageMonitorOrganizerContact(event, c);

    await auditAdminAction(c, {
      action: 'event.registration_page.check',
      targetType: 'event',
      targetId: event.id,
      metadata: { status: monitor?.status ?? 'not_eligible', differences: monitor?.differences.map((difference) => difference.field) ?? [] },
    });

    return c.json({ monitor, eligible: Boolean(monitor), organizer_contact: organizerContact });
  } catch (error) {
    return internalErrorResponse(c, 'event_page_monitor_manual_check_failed', error, 'Unable to check the registration page.');
  }
});

app.post('/api/internal/slack-announcements/retry', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);

  try {
    const moderationConfig = slackModerationConfig((name) => envValue(name, c));

    if (moderationConfig) await retrySubmissionCards(c, moderationConfig).catch(() => {
      console.warn(JSON.stringify({ event: 'scheduled_slack_submission_retry_failed' }));
    });
    const result = await retryEligibleEventSlackAnnouncements(c);

    console.info(JSON.stringify({ event: 'scheduled_event_slack_announcement_retry', ...result }));

    return c.json({ ok: true, ...result });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'scheduled_event_slack_announcement_retry_failed',
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return c.json({ error: 'Slack announcement retry failed.' }, 500);
  }
});

app.get('/api/events/:eventId/recurrence', async (c) => {
  const denied = await requireAdmin(c, ['owner', 'organizer']);

  if (denied) return denied;
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event || !isProjectNightEvent(event.name)) return c.json({ error: 'Project Night event not found.' }, 404);
  try {
    return c.json({ recurrence: await getProjectNightRecurrence(c) });
  } catch (error) {
    return internalErrorResponse(c, 'project_night_load_failed', error, 'Recurrence is unavailable. Check that its migration has been applied.');
  }
});

app.post('/api/events/:eventId/recurrence', async (c) => {
  const denied = await requireAdmin(c, ['owner', 'organizer']);

  if (denied) return denied;
  const body = z.object({ action: z.enum(['enable', 'pause', 'skip']) }).safeParse(await c.req.json().catch(() => null));

  if (!body.success) return c.json({ error: 'Choose enable, pause, or skip.' }, 400);
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event || !isProjectNightEvent(event.name)) return c.json({ error: 'Project Night event not found.' }, 404);
  try {
    const existing = await getProjectNightRecurrence(c);

    if (!existing && body.data.action === 'enable' && (event.timezone !== 'Africa/Accra' || new Date(event.event_date).getUTCDay() !== 4)) {
      return c.json({ error: 'Set Project Night to Thursday in Africa/Accra before enabling recurrence.' }, 409);
    }
    const recurrence = await configureProjectNight(event.id, body.data.action, c);

    await auditAdminAction(c, { action: `event.recurrence.${body.data.action}`, targetType: 'event', targetId: event.id, metadata: { next_date: recurrence.next_date } });

    return c.json({ recurrence });
  } catch (error) {
    return internalErrorResponse(c, 'project_night_update_failed', error, 'Unable to save Project Night recurrence.');
  }
});

app.post('/api/internal/project-night/advance', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);
  try {
    const eventId = await advanceProjectNight(c);
    const event = eventId ? await getEventById(eventId, c) : null;

    if (event && eventIsEligibleForSlackAnnouncement(event)) await notifyEventsChannel(event, announcementSource(event), c, { allowRetry: true });

    return c.json({ ok: true, event_id: eventId });
  } catch (error) {
    return internalErrorResponse(c, 'project_night_advance_failed', error, 'Unable to process Project Night recurrence.');
  }
});

app.post('/api/internal/event-page-monitors/check-due', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);
  try {
    const result = await checkDueEventPages(c);

    console.info(JSON.stringify({ event: 'scheduled_event_page_monitor_checks', ...result }));

    return c.json({ ok: true, ...result });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'scheduled_event_page_monitor_checks_failed',
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return c.json({ error: 'Event page monitoring failed.' }, 500);
  }
});

app.post('/api/internal/speaker-rejection-emails/retry', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);
  try {
    const result = await sendPendingSpeakerRejectionEmails(c, {
      statuses: ['pending', 'failed'],
      limit: 20,
    });

    console.info(JSON.stringify({ event: 'scheduled_speaker_rejection_email_retry', ...result }));

    return c.json({ ok: true, ...result });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'scheduled_speaker_rejection_email_retry_failed',
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return c.json({ error: 'Speaker rejection email retry failed.' }, 500);
  }
});

app.post('/api/internal/selected-speaker-emails/retry', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);
  try {
    const result = await sendPendingSelectedSpeakerEmails(c, {
      statuses: ['pending', 'failed'],
      limit: 20,
    });

    console.info(JSON.stringify({ event: 'scheduled_selected_speaker_email_retry', ...result }));

    return c.json({ ok: true, ...result });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'scheduled_selected_speaker_email_retry_failed',
      error_name: safeErrorName(error),
      request_id: c.get('requestId') ?? null,
    }));

    return c.json({ error: 'Selected-speaker email retry failed.' }, 500);
  }
});

app.post('/api/events/:eventId/slack-announcement', async (c) => {
  const adminError = await requireAdmin(c, ['owner', 'organizer']);

  if (adminError) return adminError;

  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  if (!eventIsEligibleForSlackAnnouncement(event)) {
    return c.json({ error: 'Only current or future published events can be announced in Slack.' }, 409);
  }

  const existing = await getEventSlackAnnouncement(event.id, c);
  const retry = existing?.status === 'failed';
  const result = await notifyEventsChannel(event, announcementSource(event), c, { allowRetry: retry });
  const outcome = result.announcement?.status ?? 'unavailable';

  await auditAdminAction(c, {
    action: retry ? 'event.slack_announcement.retry' : 'event.slack_announcement.send',
    targetType: 'event',
    targetId: event.id,
    metadata: {
      outcome,
      dispatched: result.dispatched,
      website_ready: result.websiteReady,
      website_status: result.websiteStatus,
      attempt_count: result.announcement?.attempt_count ?? null,
    },
  });

  return c.json({
    announcement: result.announcement,
    eligible: true,
    dispatched: result.dispatched,
    website: eventWebsitePublicationFromDispatch(event, c, result.websiteReady, result.websiteStatus),
    slack_url: await eventSlackAnnouncementPermalink(result.announcement, c),
    website_ready: result.websiteReady,
    website_status: result.websiteStatus,
  });
});

app.get('/api/events/:eventId/registrations', async (c) => {
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) {
    return c.json({ error: 'Event not found.' }, 404);
  }

  const campaign = await getRegistrationCampaign(event.id, c);

  if (!campaign) {
    return c.json({
      managed_internally: false as const,
      event,
      campaign: null,
      registrations: [],
      summary: null,
      public_url: null,
    });
  }

  const registrations = await getEventRegistrations(event.id, c);

  return c.json({
    managed_internally: true as const,
    event,
    campaign,
    registrations,
    summary: summarizeEventRegistrations(campaign, registrations),
    public_url: publicRegistrationUrl(event, c),
  });
});

app.get('/api/events/:eventId/blasts', async (c) => {
  const event = await getEventById(c.req.param('eventId'), c);
  const campaign = event ? await getRegistrationCampaign(event.id, c) : undefined;

  if (!event || !campaign) return c.json({ error: 'Registration campaign not found.' }, 404);
  try {
    const [blasts, health, outbox] = await Promise.all([getEventBlasts(event.id, c), getEmailDeliveryHealth(c), getEmailOutboxSummary(c)]);

    return c.json({
      blasts,
      capacity: assessBlastCapacity({ recipientCount: 0, health, outbox, protectedReserve: campaign.blast_transactional_reserve ?? blastTransactionalReserve(envValue('RESEND_BLAST_TRANSACTIONAL_RESERVE', c)) }),
    });
  } catch (error) {
    if (!(error instanceof EventBlastStorageError)) throw error;
    console.error(JSON.stringify({
      event: 'event_blast_storage_unavailable',
      event_id: event.id,
      provider_code: error.code,
    }));

    return c.json({
      error: 'Blast history is unavailable. Check the event-blasts database migration, then try again.',
      code: 'blast_storage_unavailable',
    }, 503);
  }
});

function eventBlastFailureMessage(error: unknown): string {
  if (error instanceof ResendBroadcastError) {
    const providerDetail = error.providerMessage ? ` Resend says: ${error.providerMessage}` : '';

    return `${error.message}${providerDetail} The blast was saved as Needs attention and can be retried.`;
  }

  return 'The blast could not be delivered. It was saved as Needs attention and can be retried.';
}

app.post('/api/events/:eventId/blasts', async (c) => {
  const event = await getEventById(c.req.param('eventId'), c);
  const campaign = event ? await getRegistrationCampaign(event.id, c) : undefined;

  if (!event || !campaign) return c.json({ error: 'Registration campaign not found.' }, 404);

  const parsed = eventBlastRequestSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the blast details.' }, 400);
  }

  const outline = parsed.data.outline;

  if (outline && JSON.stringify(outline) !== JSON.stringify(eventBlastOutline(event))) {
    return c.json({ error: 'The event outline has changed. Refresh the event and preview your email again.' }, 409);
  }

  const rendered = outline ? eventBlastEmail({
    subject: parsed.data.subject,
    body: parsed.data.body,
    outline,
    unsubscribeUrl: '{{{RESEND_UNSUBSCRIBE_URL}}}',
    eventName: event.name,
    eventDate: event.event_date,
    eventEndDate: event.end_date,
    locationName: publicRegistrationLocation(event).name,
    locationUrl: publicRegistrationLocation(event).url,
    eventUrl: publicEventDetailsUrl(event, c),
    onlineUrl: publicOnlineUrl(event),
    calendarDownloadUrl: publicRegistrationCalendarUrl(event, c),
  }) : null;

  const recipients = (await getEventRegistrations(event.id, c))
    .filter((registration) => registration.status === 'confirmed')
    .map((registration) => ({ email: registration.email, name: registration.name }));

  if (recipients.length === 0) {
    return c.json({ error: 'A blast needs at least one confirmed guest.' }, 409);
  }
  if (recipients.length > 100) {
    return c.json({
      error: `This event has ${recipients.length} confirmed guests. Blasts are limited to 100 recipients.`,
      code: 'recipient_limit',
    }, 409);
  }

  const scheduledFor = parsed.data.scheduled_for ?? null;
  const session = await getAdminSession(c);
  const [health, outbox] = await Promise.all([getEmailDeliveryHealth(c), getEmailOutboxSummary(c)]);
  const capacity = assessBlastCapacity({
    recipientCount: recipients.length,
    health,
    outbox,
    protectedReserve: campaign.blast_transactional_reserve ?? blastTransactionalReserve(envValue('RESEND_BLAST_TRANSACTIONAL_RESERVE', c)),
  });

  if (!scheduledFor && !capacity.can_send_now) {
    const deferred = await createEventBlast({
      event_id: event.id, audience_kind: 'event_registrations', volunteer_campaign_id: null,
      subject: parsed.data.subject, body: parsed.data.body, status: 'needs_capacity', recipient_count: recipients.length,
      scheduled_for: null, sent_at: null, provider_broadcast_id: null, provider_segment_id: null,
      recipient_snapshot: recipients, prepared_recipient_count: 0, preparation_error: null,
      rendered_html: rendered?.html ?? null, rendered_text: rendered?.text ?? null, template_version: rendered ? 'event-blast-outline-v1' : null,
      created_by_email: session.authenticated ? session.email : null,
    }, c);

    await auditAdminAction(c, {
      action: 'event.blast.deferred_for_capacity', targetType: 'event_blast', targetId: deferred.id,
      metadata: { event_id: event.id, recipient_count: recipients.length, safe_recipients_today: capacity.safe_recipients_today, protected_reserve: capacity.protected_reserve, queued_transactional: capacity.queued_transactional },
    });

    return c.json({
      blast: deferred, delivery: 'needs_capacity' as const, capacity,
      error: `This blast would use protected email capacity. ${capacity.safe_recipients_today ?? 0} recipients can send safely today; schedule it for a quieter time or reduce the audience.`,
    }, 202);
  }
  let blast;

  try {
    blast = await createEventBlast({
      event_id: event.id,
      audience_kind: 'event_registrations',
      volunteer_campaign_id: null,
      subject: parsed.data.subject,
      body: parsed.data.body,
      status: 'waiting',
      recipient_count: recipients.length,
      scheduled_for: scheduledFor,
      sent_at: null,
      provider_broadcast_id: null,
      provider_segment_id: null,
      recipient_snapshot: recipients,
      prepared_recipient_count: 0,
      preparation_error: null,
      rendered_html: rendered?.html ?? null,
      rendered_text: rendered?.text ?? null,
      template_version: rendered ? 'event-blast-outline-v1' : null,
      created_by_email: session.authenticated ? session.email : null,
    }, c);
  } catch (error) {
    if (!(error instanceof EventBlastStorageError)) throw error;
    console.error(JSON.stringify({
      event: 'event_blast_storage_unavailable',
      event_id: event.id,
      provider_code: error.code,
    }));

    return c.json({
      error: 'This blast could not be saved. Check the event-blasts database migration, then try again.',
      code: 'blast_storage_unavailable',
    }, 503);
  }

  const apiKey = envValue('RESEND_BROADCASTS_API_KEY', c)?.trim();
  const replyTo = envValue('REGISTRATION_EMAIL_REPLY_TO', c)?.trim();

  if (!apiKey || !replyTo || !z.string().email().safeParse(replyTo).success) {
    const unavailable = await updateEventBlast(blast.id, {
      status: 'needs_capacity',
      preparation_error: 'Email broadcasts are not configured. Add the Resend broadcast key and reply-to address, then retry.',
    }, c);

    await auditAdminAction(c, {
      action: 'event.blast.needs_capacity',
      targetType: 'event_blast',
      targetId: blast.id,
      metadata: { event_id: event.id, recipient_count: recipients.length, reason: 'not_configured' },
    });

    return c.json({ blast: unavailable ?? blast, delivery: 'needs_capacity' as const, capacity }, 202);
  }

  const preparationQueue = c.env.EVENT_BLAST_PREPARATION_QUEUE;

  if (!preparationQueue) {
    const unavailable = await updateEventBlast(blast.id, {
      status: 'failed',
      preparation_error: 'Background blast preparation is not configured. Deploy the Worker queue binding, then retry.',
    }, c);

    return c.json({ blast: unavailable ?? blast, delivery: 'failed' as const, capacity, error: unavailable?.preparation_error }, 503);
  }

  try {
    const prepared = await updateEventBlast(blast.id, { status: 'waiting', preparation_error: null }, c);

    if (!prepared) throw new EventBlastStorageError('blast_not_found_after_queue');
    await preparationQueue.send({ event_id: event.id, blast_id: blast.id, offset: 0, phase: 'prepare' });
    await auditAdminAction(c, {
      action: 'event.blast.preparation_queued',
      targetType: 'event_blast',
      targetId: blast.id,
      metadata: { event_id: event.id, recipient_count: recipients.length, batch_size: EVENT_BLAST_PREPARATION_BATCH_SIZE, segment_slot_pool: true },
    });

    return c.json({ blast: prepared, delivery: 'waiting' as const, capacity }, 202);
  } catch (error) {
    const providerStatus = error instanceof ResendBroadcastError ? error.status : null;
    const providerMessage = error instanceof ResendBroadcastError ? error.providerMessage : undefined;
    const status = providerStatus === 402 || providerStatus === 403 || providerStatus === 429
      ? 'needs_capacity'
      : 'failed';
    const updated = await updateEventBlast(blast.id, { status, preparation_error: eventBlastFailureMessage(error) }, c);

    await auditAdminAction(c, {
      action: status === 'needs_capacity' ? 'event.blast.needs_capacity' : 'event.blast.failed',
      targetType: 'event_blast',
      targetId: blast.id,
      metadata: { event_id: event.id, recipient_count: recipients.length, provider_status: providerStatus, provider_message: providerMessage ?? null },
    });
    console.warn(JSON.stringify({
      event: 'event_blast_delayed',
      event_id: event.id,
      blast_id: blast.id,
      recipient_count: recipients.length,
      provider_status: providerStatus,
      provider_message: providerMessage,
    }));

    return c.json({
      blast: updated ?? blast,
      delivery: status, capacity,
      error: eventBlastFailureMessage(error),
    }, status === 'needs_capacity' ? 202 : 502);
  }
});

const eventBlastPreparationMessageSchema = z.object({
  event_id: z.string().uuid(),
  blast_id: z.string().uuid(),
  offset: z.number().int().min(0),
  phase: z.enum(['prepare', 'send', 'clear']).optional().default('prepare'),
  slot_number: z.number().int().min(1).max(3).optional(),
});

function eventBlastPreparationError(error: unknown): string {
  if (error instanceof ResendBroadcastError) {
    const detail = error.providerMessage ? ` Resend says: ${error.providerMessage}` : '';

    return `${error.message}${detail}`;
  }

  return 'The email audience could not be prepared. No guests were emailed.';
}

app.post('/api/internal/event-blasts/prepare', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);
  const parsed = eventBlastPreparationMessageSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) return c.json({ error: 'Invalid preparation message.' }, 400);

  const message: EventBlastPreparationMessage = parsed.data;
  const event = await getEventById(message.event_id, c);

  if (!event) return c.json({ ok: true, skipped: 'event_missing' });
  let blast = (await getEventBlasts(event.id, c)).find((item) => item.id === message.blast_id);

  if (!blast) return c.json({ ok: true, skipped: 'blast_missing' });
  if (message.phase !== 'clear' && blast.status !== 'waiting' && blast.status !== 'preparing') {
    return c.json({ ok: true, skipped: 'not_waiting' });
  }

  let slot = message.phase === 'clear' && message.slot_number
    ? await findOwnedEventBlastSegmentSlot(blast.id, event.id, message.slot_number, c)
    : null;

  if (message.phase === 'clear' && (!slot || slot.status !== 'clearing' || !slot.terminal_confirmed_at)) {
    return c.json({ ok: true, skipped: 'clear_slot_not_owned_or_terminal' });
  }

  const apiKey = envValue('RESEND_BROADCASTS_API_KEY', c)?.trim();
  const replyTo = envValue('REGISTRATION_EMAIL_REPLY_TO', c)?.trim();
  const queue = c.env.EVENT_BLAST_PREPARATION_QUEUE;

  if (!apiKey || !queue) {
    const errorMessage = 'Background blast preparation is not configured. No guests were emailed.';

    if (message.phase === 'clear') {
      await recordEventBlastSegmentSlotError(blast.id, slot!.slot_number, errorMessage, c);

      return c.json({ error: errorMessage }, 503);
    }

    await updateEventBlast(blast.id, { status: 'failed', preparation_error: errorMessage }, c);

    return c.json({ ok: true, skipped: 'not_configured' });
  }

  if (message.phase !== 'clear') {
    slot = await claimEventBlastSegmentSlot(blast.id, event.id, c);

    if (!slot) {
      await updateEventBlast(blast.id, { status: 'waiting', preparation_error: null }, c);
      await queue.send({ ...message, phase: 'prepare' }, { delaySeconds: 900 });

      console.info(JSON.stringify({ event: 'event_blast_waiting_for_segment_slot', event_id: event.id, blast_id: blast.id }));

      return c.json({ ok: true, status: 'waiting_for_segment_slot' });
    }
  }

  if (!slot) return c.json({ ok: true, skipped: 'slot_unavailable' });

  if (message.phase !== 'clear' && slot.status === 'clearing') {
    await updateEventBlast(blast.id, { status: 'waiting', preparation_error: null }, c);
    await queue.send({ ...message, phase: 'prepare' }, { delaySeconds: 900 });

    return c.json({ ok: true, status: 'waiting_for_segment_cleanup' });
  }

  try {
    if (!slot.provider_segment_id && message.phase !== 'clear') {
      const segmentId = await ensureResendEventBlastSegment({ apiKey, slotNumber: slot.slot_number });
      const persisted = await setEventBlastSegmentSlotProviderId(blast.id, slot.slot_number, segmentId, c);

      if (!persisted) throw new Error('The provider segment could not be attached to its reserved pool slot.');
      slot = { ...slot, provider_segment_id: segmentId };
    }

    if (message.phase === 'clear') {
      if (!slot.provider_segment_id) {
        const segmentId = await findResendEventBlastSegment({ apiKey, slotNumber: slot.slot_number });

        if (!segmentId) {
          const released = await releaseEventBlastSegmentSlot(blast.id, slot.slot_number, c);

          if (!released) throw new Error('The unused segment slot could not be released.');
          const waiting = (await getEventBlasts(event.id, c)).find((item) => item.id !== blast!.id && item.status === 'waiting');

          if (waiting) await queue.send({ event_id: event.id, blast_id: waiting.id, offset: 0, phase: 'prepare' });

          return c.json({ ok: true, slot_released: true, segment_never_provisioned: true });
        }

        const persisted = await setEventBlastSegmentSlotProviderId(blast.id, slot.slot_number, segmentId, c);

        if (!persisted) throw new Error('The recovered provider segment could not be attached to its slot.');
        slot = { ...slot, provider_segment_id: segmentId };
      }
      const contacts = await listResendEventBlastSegmentContacts({ apiKey, segmentId: slot.provider_segment_id! });

      for (const contact of contacts.slice(0, EVENT_BLAST_PREPARATION_BATCH_SIZE)) {
        await removeResendEventBlastSegmentContact({
          apiKey,
          segmentId: slot.provider_segment_id!,
          contactId: contact.id,
        });
      }

      if (contacts.length > 0) {
        await queue.send({ event_id: event.id, blast_id: blast.id, offset: 0, phase: 'clear', slot_number: slot.slot_number });

        return c.json({ ok: true, clearing_contacts: contacts.length });
      }

      const released = await releaseEventBlastSegmentSlot(blast.id, slot.slot_number, c);

      if (!released) throw new Error('The empty segment slot could not be released.');
      const nextWaiting = (await getEventBlasts(event.id, c)).find((item) => item.id !== blast!.id && item.status === 'waiting');

      if (nextWaiting) await queue.send({ event_id: event.id, blast_id: nextWaiting.id, offset: 0, phase: 'prepare' });

      return c.json({ ok: true, slot_released: true });
    }

    if (message.phase === 'prepare' && message.offset === 0 && blast.prepared_recipient_count === 0) {
      const contactsToClear = await listResendEventBlastSegmentContacts({ apiKey, segmentId: slot.provider_segment_id! });

      if (contactsToClear.length > 0) {
        for (const contact of contactsToClear.slice(0, EVENT_BLAST_PREPARATION_BATCH_SIZE)) {
          await removeResendEventBlastSegmentContact({ apiKey, segmentId: slot.provider_segment_id!, contactId: contact.id });
        }
        await queue.send({ event_id: event.id, blast_id: blast.id, offset: message.offset, phase: 'prepare' });

        return c.json({ ok: true, cleared_old_members: contactsToClear.length });
      }
    }

    // The serial consumer makes duplicate or stale preparation messages harmless.
    if (message.phase === 'send') {
      if (!blast.provider_broadcast_id) return c.json({ ok: true, skipped: 'broadcast_missing' });
      const providerStatus = await getResendBroadcastStatus({ apiKey, broadcastId: blast.provider_broadcast_id });

      if (!['draft', 'scheduled', 'queued', 'sent'].includes(providerStatus)) {
        throw new ResendBroadcastError(`The provider broadcast is ${providerStatus} and cannot be retried.`);
      }
      let effectiveProviderStatus = providerStatus;

      if (providerStatus === 'draft') {
        await sendResendBroadcast({ apiKey, broadcastId: blast.provider_broadcast_id, scheduledFor: blast.scheduled_for });
        effectiveProviderStatus = blast.scheduled_for ? 'scheduled' : 'queued';
      }
      const status = effectiveProviderStatus === 'sent' || (!blast.scheduled_for && effectiveProviderStatus === 'queued')
        ? 'sent'
        : 'scheduled';
      const updated = await updateEventBlast(blast.id, {
        status,
        sent_at: blast.scheduled_for ? null : new Date().toISOString(),
        preparation_error: null,
      }, c);

      await auditAdminAction(c, {
        action: 'event.blast.send_queued',
        targetType: 'event_blast',
        targetId: blast.id,
        metadata: { event_id: event.id, recipient_count: blast.recipient_count, scheduled_for: blast.scheduled_for, provider_status: effectiveProviderStatus },
      });

      return c.json({ ok: true, status, blast: updated });
    }

    if (message.offset !== blast.prepared_recipient_count) return c.json({ ok: true, skipped: 'stale_message' });
    const recipients = blast.recipient_snapshot.slice(message.offset, message.offset + EVENT_BLAST_PREPARATION_BATCH_SIZE);

    if (recipients.length > 0) {
      await addResendBroadcastRecipients({ apiKey, segmentId: slot.provider_segment_id!, recipients });
      const preparedCount = message.offset + recipients.length;

      await updateEventBlast(blast.id, {
        status: 'preparing',
        provider_segment_id: slot.provider_segment_id,
        prepared_recipient_count: preparedCount,
        preparation_error: null,
      }, c);
      if (preparedCount < blast.recipient_snapshot.length) {
        await queue.send({ event_id: event.id, blast_id: blast.id, offset: preparedCount, phase: 'prepare' });

        return c.json({ ok: true, prepared_recipient_count: preparedCount });
      }
    }

    const current = (await getEventBlasts(event.id, c)).find((item) => item.id === blast.id) ?? blast;
    let broadcastId = current.provider_broadcast_id;

    if (!broadcastId) {
      if (!replyTo || !z.string().email().safeParse(replyTo).success) {
        throw new ResendBroadcastError('The registration reply-to address is not configured.');
      }
      broadcastId = current.rendered_html && current.rendered_text
        ? await createResendBroadcastDraftFromContent({
          apiKey,
          segmentId: slot.provider_segment_id!,
          name: `DevCongress · ${event.name}`,
          from: EMAIL_SENDERS.events.from,
          replyTo,
          subject: emailSubjects.customEventBlast(current.subject),
          html: current.rendered_html,
          text: current.rendered_text,
        })
        : await createResendBroadcastDraft({
          apiKey,
          segmentId: slot.provider_segment_id!,
          eventName: event.name,
          eventDate: event.event_date,
          eventEndDate: event.end_date,
          locationName: publicRegistrationLocation(event).name,
          locationUrl: publicRegistrationLocation(event).url,
          eventUrl: publicEventDetailsUrl(event, c),
          onlineUrl: publicOnlineUrl(event),
          calendarDownloadUrl: publicRegistrationCalendarUrl(event, c),
          subject: current.subject,
          body: current.body,
          from: EMAIL_SENDERS.events.from,
          replyTo,
        });
      const saved = await updateEventBlast(blast.id, {
        provider_segment_id: slot.provider_segment_id,
        provider_broadcast_id: broadcastId,
        preparation_error: null,
      }, c);

      if (!saved) throw new Error('The provider draft could not be recorded before sending.');
    }

    await queue.send({ event_id: event.id, blast_id: blast.id, offset: current.recipient_count, phase: 'send', slot_number: slot.slot_number });

    return c.json({ ok: true, status: 'ready_to_send' });
  } catch (error) {
    const providerStatus = error instanceof ResendBroadcastError ? error.status : null;
    const status = providerStatus === 402 || providerStatus === 403 || providerStatus === 429 ? 'needs_capacity' : 'failed';
    const errorMessage = eventBlastPreparationError(error);

    if (message.phase === 'clear') {
      await recordEventBlastSegmentSlotError(blast.id, slot!.slot_number, errorMessage, c);
      console.error(JSON.stringify({ event: 'event_blast_segment_clear_retryable_failure', event_id: event.id, blast_id: blast.id, slot_number: slot.slot_number, error: errorMessage }));

      return c.json({ error: errorMessage }, 503);
    }
    await updateEventBlast(blast.id, { status, preparation_error: errorMessage }, c);
    await auditAdminAction(c, {
      action: status === 'needs_capacity' ? 'event.blast.needs_capacity' : 'event.blast.failed',
      targetType: 'event_blast',
      targetId: blast.id,
      metadata: { event_id: event.id, recipient_count: blast.recipient_count, provider_status: providerStatus },
    });
    console.error(JSON.stringify({ event: 'event_blast_preparation_failed', event_id: event.id, blast_id: blast.id, prepared_recipient_count: blast.prepared_recipient_count, provider_status: providerStatus, error: errorMessage }));

    return c.json({ ok: true, status, error: errorMessage });
  }
});

app.post('/api/internal/event-blasts/reconcile', async (c) => {
  if (!scheduledJobAuthorized(c)) return c.json({ error: 'Not found' }, 404);

  const apiKey = envValue('RESEND_BROADCASTS_API_KEY', c)?.trim();
  const queue = c.env.EVENT_BLAST_PREPARATION_QUEUE;

  if (!apiKey || !queue) return c.json({ ok: true, skipped: 'not_configured' });

  const slots = await listEventBlastSegmentSlots(c);
  let reconciled = 0;

  for (const slot of slots) {
    if (slot.active_scope !== 'event' || !slot.active_blast_id || !slot.active_event_id) continue;
    const blast = (await getEventBlasts(slot.active_event_id, c)).find((item) => item.id === slot.active_blast_id);

    if (!blast) continue;

    if (slot.status === 'clearing') {
      await queue.send({ event_id: slot.active_event_id, blast_id: slot.active_blast_id, offset: 0, phase: 'clear', slot_number: slot.slot_number });
      continue;
    }

    if (!blast.provider_broadcast_id) {
      continue;
    }

    try {
      const providerStatus = await getResendBroadcastStatus({ apiKey, broadcastId: blast.provider_broadcast_id });

      if (!['sent', 'canceled', 'cancelled'].includes(providerStatus)) continue;
      if (providerStatus === 'sent') {
        await updateEventBlast(blast.id, { status: 'sent', sent_at: new Date().toISOString(), preparation_error: null }, c);
      } else {
        await updateEventBlast(blast.id, {
          status: 'failed',
          preparation_error: 'The broadcast was canceled in Resend. Its audience is being cleared before the segment can be reused.',
        }, c);
      }
      await markEventBlastSegmentTerminal(blast.id, slot.slot_number, c);
      await queue.send({ event_id: slot.active_event_id, blast_id: blast.id, offset: 0, phase: 'clear', slot_number: slot.slot_number });
      reconciled += 1;
      console.info(JSON.stringify({ event: 'event_blast_segment_terminal_confirmed', event_id: slot.active_event_id, blast_id: blast.id, slot_number: slot.slot_number, provider_status: providerStatus }));
    } catch (error) {
      console.warn(JSON.stringify({ event: 'event_blast_segment_reconciliation_failed', event_id: slot.active_event_id, blast_id: blast.id, slot_number: slot.slot_number, error: eventBlastPreparationError(error) }));
    }
  }

  reconciled += await reconcileVolunteerBroadcasts(c, slots);

  return c.json({ ok: true, reconciled });
});

app.post('/api/events/:eventId/blasts/:blastId/retry', async (c) => {
  const event = await getEventById(c.req.param('eventId'), c);
  const campaign = event ? await getRegistrationCampaign(event.id, c) : undefined;

  if (!event || !campaign) return c.json({ error: 'Registration campaign not found.' }, 404);

  const blast = (await getEventBlasts(event.id, c)).find((item) => item.id === c.req.param('blastId'));

  if (!blast) return c.json({ error: 'Blast not found.' }, 404);
  if (blast.status !== 'failed' && blast.status !== 'needs_capacity') {
    return c.json({ error: 'Only a blast that needs attention can be retried.' }, 409);
  }

  const queue = c.env.EVENT_BLAST_PREPARATION_QUEUE;
  const apiKey = envValue('RESEND_BROADCASTS_API_KEY', c)?.trim();

  if (!queue || !apiKey) {
    return c.json({ error: 'The blast cannot be retried because its background queue or broadcast configuration is unavailable.' }, 503);
  }

  const resumed = await updateEventBlast(blast.id, {
    status: 'waiting',
    preparation_error: null,
    ...(blast.provider_broadcast_id ? {} : { provider_segment_id: null, prepared_recipient_count: 0 }),
  }, c);

  try {
    await queue.send({
      event_id: event.id,
      blast_id: blast.id,
      offset: blast.provider_broadcast_id ? blast.prepared_recipient_count : 0,
      phase: blast.provider_broadcast_id ? 'send' : 'prepare',
    });
  } catch {
    await updateEventBlast(blast.id, { status: 'failed', preparation_error: 'The background retry could not be queued. Please retry.' }, c);

    return c.json({ error: 'The background retry could not be queued. Please retry.' }, 503);
  }

  await auditAdminAction(c, {
    action: 'event.blast.retry_queued',
    targetType: 'event_blast',
    targetId: blast.id,
    metadata: { event_id: event.id, recipient_count: blast.recipient_count },
  });

  return c.json({ blast: resumed ?? blast, delivery: 'waiting' as const }, 202);
});

app.patch('/api/events/:eventId/registrations', async (c) => {
  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);
  const campaign = event ? await getRegistrationCampaign(event.id, c) : undefined;

  if (!event || !campaign) {
    return c.json({ error: 'Registration campaign not found.' }, 404);
  }

  const parsed = eventRegistrationCampaignUpdateSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the registration settings.' }, 400);
  }

  if (parsed.data.capacity !== undefined) {
    const registrations = await getEventRegistrations(eventId, c);
    const confirmed = registrations.filter((registration) => registration.status === 'confirmed').length;

    if (parsed.data.capacity < confirmed) {
      return c.json({ error: `Capacity cannot be lower than the ${confirmed} confirmed guests.` }, 409);
    }
  }

  const updated = await updateRegistrationCampaign(eventId, parsed.data, c);

  if (!updated) {
    return c.json({ error: 'Registration campaign not found.' }, 404);
  }
  const { description: _description, ...auditedSettings } = parsed.data;

  await auditAdminAction(c, {
    action: 'event.registration_campaign.update',
    targetType: 'event',
    targetId: eventId,
    metadata: {
      ...auditedSettings,
      registration_introduction_updated: parsed.data.description !== undefined,
    },
  });

  return c.json(updated);
});

app.post('/api/events/:eventId/registrations/:registrationId/check-in', async (c) => {
  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) return c.json({ error: 'Event not found.' }, 404);
  if (!isEventCheckInDay(event)) {
    return c.json({ error: CHECK_IN_DAY_MESSAGE }, 409);
  }
  const registrations = await getEventRegistrations(eventId, c);
  const registration = registrations.find((item) => item.id === c.req.param('registrationId'));

  if (!registration) {
    return c.json({ error: 'Guest registration not found.' }, 404);
  }
  if (registration.status !== 'confirmed') {
    return c.json({ error: 'Only confirmed guests can be checked in.' }, 409);
  }

  const session = await getAdminSession(c);
  const checkedInAt = await checkInRegistration(
    registration.id,
    session.authenticated ? session.email : null,
    c,
  );

  if (!checkedInAt) {
    return c.json({ error: 'Guest registration not found.' }, 404);
  }
  await auditAdminAction(c, {
    action: 'event.registration.check_in',
    targetType: 'event_registration',
    targetId: registration.id,
    metadata: { event_id: eventId },
  });

  return c.json({ checked_in_at: checkedInAt });
});

app.delete('/api/events/:eventId/registrations/:registrationId/check-in', async (c) => {
  const eventId = c.req.param('eventId');
  const registrations = await getEventRegistrations(eventId, c);
  const registration = registrations.find((item) => item.id === c.req.param('registrationId'));

  if (!registration) {
    return c.json({ error: 'Guest registration not found.' }, 404);
  }
  if (registration.status !== 'confirmed') {
    return c.json({ error: 'Only confirmed guests can have their check-in undone.' }, 409);
  }
  if (!registration.checked_in_at) {
    return c.json({ error: 'Guest is not checked in.' }, 409);
  }

  const undone = await undoCheckInRegistration(registration.id, c);

  if (!undone) {
    return c.json({ error: 'Guest check-in was not found.' }, 404);
  }
  await auditAdminAction(c, {
    action: 'event.registration.check_in_undo',
    targetType: 'event_registration',
    targetId: registration.id,
    metadata: { event_id: eventId },
  });

  return c.json({ ok: true });
});

app.post('/api/events/:eventId/registrations/:registrationId/cancel', async (c) => {
  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found.' }, 404);
  }
  const registrations = await getEventRegistrations(eventId, c);
  const registration = registrations.find((item) => item.id === c.req.param('registrationId'));

  if (!registration) {
    return c.json({ error: 'Guest registration not found.' }, 404);
  }

  const result = await cancelRegistration(registration.id, c);

  if (!result.cancelled) {
    return c.json({ error: 'Guest registration not found.' }, 404);
  }
  await auditAdminAction(c, {
    action: 'event.registration.cancel',
    targetType: 'event_registration',
    targetId: registration.id,
    metadata: {
      event_id: eventId,
      promoted_registration_id: result.promotedRegistrationId,
    },
  });
  if (result.promotedRegistrationId) {
    try {
      await sendPendingRegistrationConfirmationEmails(event, c, {
        registrationId: result.promotedRegistrationId,
        limit: 1,
        kinds: ['promotion'],
      });
    } catch (error) {
      // Cancellation and waitlist promotion are already persisted. Keep the
      // guest action successful and leave the durable delivery queued for a
      // later retry if the follow-up email path is temporarily unavailable.
      console.error(JSON.stringify({
        event: 'registration_promotion_email_followup_failed',
        event_id: eventId,
        registration_id: result.promotedRegistrationId,
        error_name: safeErrorName(error),
      }));
    }
  }

  return c.json({
    ok: true,
    promoted_registration_id: result.promotedRegistrationId,
  });
});

app.delete('/api/events/:eventId/registrations/:registrationId', async (c) => {
  const runtime = envValue('NODE_ENV', c)?.trim().toLowerCase();

  if (runtime !== 'development' && runtime !== 'test') {
    return c.json({ error: 'Not found.' }, 404);
  }

  const eventId = c.req.param('eventId');
  const registrations = await getEventRegistrations(eventId, c);
  const registration = registrations.find((item) => item.id === c.req.param('registrationId'));

  if (!registration) {
    return c.json({ error: 'Guest registration not found.' }, 404);
  }

  const deleted = await deleteRegistration(registration.id, c);

  if (!deleted) {
    return c.json({ error: 'Guest registration not found.' }, 404);
  }
  await auditAdminAction(c, {
    action: 'event.registration.dev_delete',
    targetType: 'event_registration',
    targetId: registration.id,
    metadata: { event_id: eventId },
  });

  return c.json({ ok: true });
});

app.post('/api/events/:eventId/registration-emails/process', async (c) => {
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) {
    return c.json({ error: 'Event not found.' }, 404);
  }
  const result = await sendPendingRegistrationConfirmationEmails(event, c, {
    statuses: ['failed'],
  });

  if (!result.configured) {
    return c.json({ error: 'Registration email sending is not configured.' }, 503);
  }
  await auditAdminAction(c, {
    action: 'event.registration_email.process',
    targetType: 'event',
    targetId: event.id,
    metadata: { accepted_count: result.accepted.length, delayed_count: result.failed.length },
  });

  return c.json({
    accepted_count: result.accepted.length,
    delayed_count: result.failed.length,
  });
});

app.post('/api/events/:eventId/system-design/draft', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = systemDesignDraftRequestSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'A valid prompt_url is required.' }, 400);
  }

  try {
    const draft = await fetchGoogleSlidesDraft({
      promptUrl: parsed.data.prompt_url,
      fallbackTitle: parsed.data.title,
      lead: parsed.data.lead,
    });

    await auditAdminAction(c, {
      action: 'event.system_design.generate_draft',
      targetType: 'event',
      targetId: event.id,
      metadata: {
        prompt_url: parsed.data.prompt_url,
        generated_title: draft.title,
      },
    });

    return c.json(draft);
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Unable to generate a draft from this prompt deck.',
    }, 422);
  }
});

app.post('/api/events/:eventId/system-design/learning-room/questions/generate', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;
  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const sessionId = typeof body.session_id === 'string' ? body.session_id : '';

  if (!/^[a-f0-9-]{36}$/i.test(sessionId)) return c.json({ error: 'A valid learning room is required.' }, 400);
  const session = await getQuizSessionById(sessionId);

  if (!session || session.event_id !== event.id || session.purpose !== 'system_design_learning') {
    return c.json({ error: 'This learning room does not belong to the selected System Design session.' }, 409);
  }
  const mutationError = systemDesignMutationError(event, session);

  if (mutationError) return c.json({ error: mutationError }, 409);
  if (session.status === 'waiting' || session.status === 'active') {
    return c.json({ error: 'Finish the current presentation before changing its question set.' }, 409);
  }
  const source = findSystemDesignSource(event.schedule ?? []);

  if (!source) return c.json({ error: 'Add the related System Design docs URL first.' }, 422);

  try {
    const existing = await getQuestionsBySession(session.id);
    const generatedCount = session.generated_question_count ?? existing.filter((question) => question.authoring_source === 'generated').length;
    const remainingCount = Math.max(0, 10 - generatedCount);

    if (remainingCount === 0) return c.json({ questions: [], source_title: source.title, remaining_generation_count: 0 });
    const existingText = new Set(existing.map((question) => normalizeQuestionConceptKey(question.question_text)));
    const draft = await fetchSystemDesignSourceText(source.url, source.title);
    const newConcepts = new Set(existingText);
    const questions = generateQuestionDraftsFromText(draft.content, 24)
      .filter((question) => {
        const concept = normalizeQuestionConceptKey(question.question_text);

        if (!concept || newConcepts.has(concept)) return false;
        newConcepts.add(concept);

        return true;
      })
      .slice(0, remainingCount);

    if (questions.length === 0) return c.json({ error: 'The linked docs do not contain a new concept that is distinct from your existing questions.' }, 422);
    const created = await Promise.all(questions.map((question, index) => createQuestion({
      quiz_session_id: session.id,
      question_text: question.question_text,
      options: question.options,
      correct_index: question.correct_index,
      explanation: question.explanation,
      source_url: source.url,
      authoring_source: 'generated',
      difficulty: 'intermediate',
      category: inferSystemDesignCategory(question.question_text),
      order_index: existing.length + index,
      time_limit_seconds: 20,
      points: 1000,
    })));
    const updatedSession = isSupabaseRuntimeEnabled(c)
      ? await getQuizSessionById(session.id)
      : await updateQuizSession(session.id, { generated_question_count: generatedCount + created.length });

    await auditAdminAction(c, { action: 'system_design.learning_room.generate_questions', targetType: 'quiz_session', targetId: session.id, metadata: { source_url: source.url, created_question_count: created.length, generated_question_count: updatedSession?.generated_question_count ?? generatedCount + created.length } });

    return c.json({ questions: created, source_title: source.title, remaining_generation_count: 10 - (updatedSession?.generated_question_count ?? generatedCount + created.length) }, 201);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not read the related System Design source.' }, 422);
  }
});

app.delete('/api/events/:eventId', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const mode = c.req.query('mode') === 'hard' ? 'hard' : 'archive';
  const reason = c.req.query('reason')?.trim().slice(0, 300) || null;
  const session = c.get('adminSession') ?? await getAdminSession(c);

  try {
    let event: Event | undefined;

    try {
      event = await getEventById(eventId, c);
    } catch (error) {
      console.warn(JSON.stringify({
        event: 'event_delete_metadata_load_failed',
        request_id: c.get('requestId') ?? null,
        error_name: safeErrorName(error),
      }));
    }

    if (mode === 'hard') {
      const deleted = await deleteEvent(eventId, c);

      if (!deleted) {
        return c.json({ error: 'Event not found' }, 404);
      }

      await auditAdminAction(c, {
        action: 'event.delete_permanent',
        targetType: 'event',
        targetId: eventId,
        metadata: {
          name: event?.name ?? null,
          event_date: event?.event_date ?? null,
          status: event?.status ?? null,
          external_source: event?.external_source ?? null,
          external_id: event?.external_id ?? null,
          registration_url: event?.registration_url ?? null,
          deleted_event_ids: [eventId],
          mode: 'hard',
        },
      });

      return c.json({ ok: true, mode: 'hard' });
    }

    const archived = await archiveEvent(eventId, {
      deletedByEmail: session.authenticated ? session.email : null,
      reason,
    }, c);

    if (!archived) {
      return c.json({ error: 'Event not found' }, 404);
    }

    await auditAdminAction(c, {
      action: 'event.archive',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        name: archived.name ?? event?.name ?? null,
        event_date: archived.event_date ?? event?.event_date ?? null,
        status: archived.status ?? event?.status ?? null,
        external_source: archived.external_source ?? event?.external_source ?? null,
        external_id: archived.external_id ?? event?.external_id ?? null,
        registration_url: archived.registration_url ?? event?.registration_url ?? null,
        restore_until: archived.restore_until ?? null,
        mode: 'archive',
        deleted_event_ids: [eventId],
      },
    });

    return c.json({ ok: true, mode: 'archive', event: archived });
  } catch (error) {
    if (error instanceof Error && error.message.includes('event_already_archived')) {
      return c.json({ error: 'This event is already archived.' }, 409);
    }

    return internalErrorResponse(c, 'event_delete_failed', error, 'Unable to remove the event.');
  }
});

app.post('/api/events/:eventId/restore', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');

  try {
    const restored = await restoreArchivedEvent(eventId, c);

    if (!restored) {
      return c.json({ error: 'Archived event not found.' }, 404);
    }

    await auditAdminAction(c, {
      action: 'event.restore',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        name: restored.name,
        event_date: restored.event_date,
        status: restored.status,
        registration_url: restored.registration_url ?? null,
      },
    });

    return c.json(restored);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message.includes('event_restore_window_expired')) {
        return c.json({ error: 'The restore window for this event has expired.' }, 409);
      }
      if (error.message.includes('event_timeline_not_viable')) {
        return c.json({ error: 'This event has already ended and cannot be restored.' }, 409);
      }
      if (error.message.includes('event_not_archived')) {
        return c.json({ error: 'This event is not archived.' }, 409);
      }
    }

    return internalErrorResponse(c, 'event_restore_failed', error, 'Unable to restore the event.');
  }
});

app.get('/api/events/:eventId/checklist', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const items = await getEventChecklist(eventId, event.status, event);

  return c.json({
    event_status: event.status,
    progress: checklistProgress(items),
    items,
  });
});

app.patch('/api/events/:eventId/checklist/:itemId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const itemId = c.req.param('itemId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const body = await c.req.json().catch(() => ({}));

  try {
    if (typeof body.disabled === 'boolean') {
      const existingItems = await getEventChecklist(eventId, event.status, event);
      const existingItem = existingItems.find((item) => item.id === itemId);

      if (!existingItem) {
        return c.json({ error: 'Checklist item not found' }, 404);
      }

      if (
        event.publish_to_website
        && !canChangeChecklistItemAvailability(existingItem, true)
      ) {
        return c.json({ error: 'Published event checklists cannot be changed this way' }, 409);
      }

      const item = await setEventChecklistItemDisabled(
        eventId,
        itemId,
        body.disabled,
        typeof body.disabled_by === 'string' ? body.disabled_by : 'Organizer',
      );
      const items = await getEventChecklist(eventId, event.status, event);

      await auditAdminAction(c, {
        action: 'event.checklist.disable',
        targetType: 'event',
        targetId: eventId,
        metadata: {
          item_id: itemId,
          label: item.label,
          disabled: Boolean(item.disabled_at),
          event_status: event.status,
        },
      });

      return c.json({
        item,
        event,
        progress: checklistProgress(items),
        items,
      });
    }

    if (typeof body.completed !== 'boolean') {
      return c.json({ error: 'completed is required' }, 400);
    }

    const item = await updateEventChecklistItem(eventId, itemId, {
      completed: body.completed,
      completed_by: typeof body.completed_by === 'string' ? body.completed_by : 'Organizer',
    });
    const eventUpdates = item.completed ? eventUpdatesForCompletedChecklistItem(item) : {};
    const updatedEvent = Object.keys(eventUpdates).length > 0
      ? await updateEvent(eventId, eventUpdates, c)
      : event;
    const items = await getEventChecklist(eventId, updatedEvent.status, updatedEvent);

    await auditAdminAction(c, {
      action: 'event.checklist.update',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        item_id: itemId,
        completed: item.completed,
        changed_event_fields: Object.keys(eventUpdates).sort(),
        event_status: updatedEvent.status,
      },
    });

    return c.json({
      item,
      event: updatedEvent,
      progress: checklistProgress(items),
      items,
    });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Failed to update checklist item' }, 400);
  }
});

app.patch('/api/events/:eventId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  try {
    const parsed = eventUpdateSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid event update.' }, 400);
    }

    const body = parsed.data;
    const eventId = c.req.param('eventId');
    const event = await getEventById(eventId, c);

    if (!event) {
      return c.json({ error: 'Event not found' }, 404);
    }

    if (body.schedule !== undefined) {
      const learningRooms = (await getQuizSessionsByEvent(event.id)).filter((session) => session.purpose === 'system_design_learning');

      if (learningRooms.some((session) => systemDesignMutationError(event, session))) {
        return c.json({ error: 'The System Design session is locked or archived, so its brief cannot be changed.' }, 409);
      }
    }

    if (body.status === 'cfp_open' && !canOpenCfpForEvent(event)) {
      return c.json({ error: 'CFP can only be opened for upcoming monthly events.' }, 409);
    }

    let normalizedLocation = body.location;

    if (body.location) {
      const locationInput = body.location;

      if (Object.prototype.hasOwnProperty.call(locationInput, 'url')) {
        const rawLocationUrl = locationInput.url;
        const locationUrl = rawLocationUrl === null || rawLocationUrl === ''
          ? null
          : safeGoogleMapsUrl(rawLocationUrl);

        if (rawLocationUrl !== null && rawLocationUrl !== '' && !locationUrl) {
          return c.json({ error: 'Location URL must be an HTTPS Google Maps link.' }, 400);
        }
        normalizedLocation = {
          ...locationInput,
          url: locationUrl,
        };
      }
    }

    const { expected_updated_at: expectedUpdatedAt, ...eventBody } = body;
    const updates = {
      ...eventBody,
      ...(body.location ? { location: normalizedLocation } : {}),
      ...(body.cover !== undefined ? { cover: safeWebsiteUrl(body.cover) } : {}),
      ...(body.stream_url !== undefined ? { stream_url: safeHttpUrl(body.stream_url) } : {}),
      ...(body.registration_url !== undefined ? { registration_url: safeWebsiteUrl(body.registration_url) } : {}),
      ...(body.online_url !== undefined ? { online_url: safePublicResourceUrl(body.online_url) } : {}),
      ...(body.external_url !== undefined ? { external_url: safeHttpUrl(body.external_url) } : {}),
      ...(body.schedule ? { schedule: normalizePublicSchedule(body.schedule) } : {}),
      ...(body.photos ? { photos: normalizeEventPhotos(body.photos) } : {}),
      ...(body.videos ? { videos: normalizeEventVideos(body.videos) } : {}),
    };

    const updatedEvent = await updateEvent(eventId, updates, c, expectedUpdatedAt);

    if (!updatedEvent) {
      return c.json({ code: 'OUTLINE_CONFLICT', error: 'This event changed since the outline was loaded. Refresh and try again.' }, 409);
    }

    await ensureEventPageMonitor(updatedEvent, c).catch((monitorError) => {
      console.warn(JSON.stringify({ event: 'event_page_monitor_refresh_failed', event_id: eventId, error_name: safeErrorName(monitorError) }));
    });
    await auditAdminAction(c, {
      action: 'event.update',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        changed_fields: Object.keys(updates).sort(),
        status: updatedEvent.status,
      },
    });
    if (!eventIsEligibleForSlackAnnouncement(event) && eventIsEligibleForSlackAnnouncement(updatedEvent)) {
      await notifyEventsChannel(updatedEvent, announcementSource(updatedEvent), c);
    } else if (Object.keys(updates).some((field) => SLACK_MESSAGE_EVENT_FIELDS.has(field))) {
      await syncSentEventSlackAnnouncement(updatedEvent, c);
    }

    return c.json(updatedEvent);
  } catch (error) {
    return internalErrorResponse(c, 'event_update_failed', error, 'Unable to update the event.');
  }
});

app.delete('/api/events/:eventId/system-design', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  if (isSystemDesignArchived(event)) {
    return c.json({ error: 'This System Design session is archived after the event day and is now read-only.' }, 409);
  }

  const learningRooms = (await getQuizSessionsByEvent(event.id))
    .filter((session) => session.purpose === 'system_design_learning');
  const schedule = (event.schedule ?? []).filter((item) => !isSystemDesignSessionItem(item));

  try {
    await Promise.all(learningRooms.map((session) => deleteQuizSession(session.id)));
    const updatedEvent = await updateEvent(event.id, { schedule: normalizePublicSchedule(schedule) }, c);

    await auditAdminAction(c, {
      action: 'event.system_design.remove',
      targetType: 'event',
      targetId: event.id,
      metadata: { deleted_learning_room_count: learningRooms.length },
    });

    return c.json(updatedEvent);
  } catch (error) {
    return internalErrorResponse(c, 'system_design_remove_failed', error, 'Unable to remove the System Design session.');
  }
});

app.post('/api/events/:eventId/media', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  let formData: FormData;

  try {
    formData = await c.req.raw.formData();
  } catch {
    return c.json({ error: 'Upload must use multipart/form-data' }, 400);
  }

  const uploadedFile = formData.get('file');

  if (!(uploadedFile instanceof File)) {
    return c.json({ error: 'An image file is required' }, 400);
  }

  const purposeValue = formData.get('purpose');
  const purpose = purposeValue === 'cover' ? 'cover' : 'photo';
  const validationError = validateMeetupMediaFile(uploadedFile);

  if (validationError) {
    return c.json({ error: validationError }, 400);
  }

  try {
    const contentValidationError = await validateMeetupMediaContent(uploadedFile);

    if (contentValidationError) {
      return c.json({ error: contentValidationError }, 400);
    }

    const previousCoverPath = purpose === 'cover' ? extractSupabaseMeetupMediaPath(event.cover) : null;
    const publicUrl = await uploadMeetupMedia(event.slug ?? event.id, purpose, uploadedFile, c);
    const updatedEvent = purpose === 'cover'
      ? await updateEvent(event.id, { cover: publicUrl }, c)
      : await updateEvent(event.id, {
        photos: [
          ...normalizeEventPhotos(event.photos),
          { url: publicUrl, type: 'image' },
        ],
      }, c);

    if (previousCoverPath && previousCoverPath.startsWith('events/')) {
      await removeMeetupMedia(previousCoverPath, c).catch(() => undefined);
    }

    await auditAdminAction(c, {
      action: purpose === 'cover' ? 'event.media.cover_upload' : 'event.media.photo_upload',
      targetType: 'event',
      targetId: event.id,
      metadata: { purpose, file_name: uploadedFile.name || null },
    });
    if (purpose === 'cover') {
      await syncSentEventSlackAnnouncement(updatedEvent, c);
    }

    return c.json({
      event: updatedEvent,
      media: {
        url: publicMeetupMediaUrl(publicUrl) ?? publicUrl,
        type: purpose,
      },
    });
  } catch {
    return c.json({ error: 'Failed to upload image' }, 500);
  }
});

type SpeakerTalkIntakeInput = z.infer<typeof speakerTalkIntakeSchema>;

function addDays(date: Date, days: number): Date {
  const next = new Date(date);

  next.setDate(next.getDate() + days);

  return next;
}

function speakerIntakeLinkStatus(link: Pick<SpeakerIntakeLink, 'used_at' | 'expires_at'>): 'active' | 'used' | 'expired' {
  if (link.used_at) return 'used';

  return speakerIntakeLinkExpired(link) ? 'expired' : 'active';
}

function speakerIntakeLinkDurationDays(link: Pick<SpeakerIntakeLink, 'created_at' | 'expires_at'>): number | null {
  const createdAt = new Date(link.created_at).getTime();
  const expiresAt = new Date(link.expires_at).getTime();

  if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt)) return null;

  const durationDays = Math.round((expiresAt - createdAt) / (24 * 60 * 60 * 1000));

  return durationDays > 0 ? durationDays : null;
}

function serializeSpeakerIntakeLink(link: Pick<
  SpeakerIntakeLink,
  | 'id'
  | 'event_id'
  | 'event_month'
  | 'kind'
  | 'purpose'
  | 'speaker_submission_id'
  | 'speaker_name'
  | 'speaker_email'
  | 'talk_title'
  | 'talk_id'
  | 'requested_fields'
  | 'email_status'
  | 'email_provider_id'
  | 'email_sent_at'
  | 'email_last_attempt_at'
  | 'email_last_error'
  | 'expires_at'
  | 'used_at'
  | 'used_talk_id'
  | 'created_at'
  | 'updated_at'
>) {
  return {
    id: link.id,
    event_id: link.event_id,
    event_month: link.event_month,
    kind: normalizeArchiveItemKind(link.kind),
    purpose: link.purpose ?? 'archive_backfill',
    speaker_submission_id: link.speaker_submission_id ?? null,
    speaker_name: link.speaker_name ?? null,
    speaker_email: link.speaker_email ?? null,
    talk_title: link.talk_title ?? null,
    talk_id: link.talk_id ?? null,
    requested_fields: link.requested_fields ?? [],
    token: null,
    email_status: link.email_status ?? null,
    email_provider_id: link.email_provider_id ?? null,
    email_sent_at: link.email_sent_at ?? null,
    email_last_attempt_at: link.email_last_attempt_at ?? null,
    email_last_error: link.email_last_error ?? null,
    expires_at: link.expires_at,
    used_at: link.used_at,
    used_talk_id: link.used_talk_id,
    created_at: link.created_at,
    updated_at: link.updated_at,
    status: speakerIntakeLinkStatus(link),
  };
}

async function monthlySpeakerBlastAudience(event: Event, intent: SpeakerBlastIntent, c: Context): Promise<SpeakerBlastAudience> {
  const [allSubmissions, talks, links] = await Promise.all([
    getSpeakerSubmissionsByEvent(event.id), getTalksByEvent(event.id), getSpeakerIntakeLinksByEvent(event.id),
  ]);
  const excluded: SpeakerBlastAudience['excluded'] = [];
  const rows: Parameters<typeof groupSpeakerBlastRecipients>[0] = [];
  const testTalkIds = new Set(allSubmissions.filter((item) => item.internal_note === OWNER_ONLY_TEST_SPEAKER_NOTE).map((item) => item.selected_talk_id));
  const submissions = allSubmissions.filter((item) => item.status === 'selected' && item.internal_note !== OWNER_ONLY_TEST_SPEAKER_NOTE);
  const candidates = [
    ...submissions.map((submission) => ({ submission, talk: talks.find((talk) => talk.id === submission.selected_talk_id) })),
    ...talks.filter((talk) => !testTalkIds.has(talk.id) && !submissions.some((submission) => submission.selected_talk_id === talk.id)).map((talk) => ({ submission: undefined, talk })),
  ];

  for (const { submission, talk } of candidates) {
    if (talk && !['accepted', 'slides_received', 'published'].includes(talk.status)) continue;
    const name = talk?.speaker_name ?? submission!.speaker_name;
    const email = talk?.speaker_email ?? submission!.speaker_email;
    const title = talk?.title ?? submission!.title;
    const kind = normalizeArchiveItemKind(talk?.kind ?? submission?.kind);
    const id = talk ? `talk:${talk.id}` : `submission:${submission!.id}`;
    let reason: string | null = !z.email().safeParse(email).success ? 'A valid speaker email is missing.' : null;
    let url: string | null = null;
    let deadline: string | null = null;

    const link = links.find((item) => item.id === submission?.selected_intake_link_id);
    const identityMatches = Boolean(link && submission
      && link.event_id === event.id
      && link.speaker_submission_id === submission.id
      && link.speaker_email?.trim().toLowerCase() === email.trim().toLowerCase()
      && submission.speaker_email.trim().toLowerCase() === email.trim().toLowerCase());
    const completedAccess = identityMatches ? selectedSpeakerSlidesUpdateAccess(link, submission, event, event.id, talk) : null;
    const initialAccess = identityMatches && !talk && link && submission && !speakerIntakeLinkError(link) && !selectedSpeakerIntakeLinkError(link, submission, event.id);

    if (link && (completedAccess || initialAccess)) {
      url = selectedSpeakerShortUrlForLink(link, c);
      deadline = completedAccess?.deadline ?? link.expires_at;
    }
    if (intent === 'slides_reminder') {
      if (kind === 'product_demo') reason = 'Demo resources are optional.';
      else if (talk?.slides_url || talk?.slides_uploaded_at || (!talk && submission?.resource_url)) reason = 'Slides are already provided.';
      else if (Date.now() >= eventEndOfDayMs(event)) reason = 'The event-day slides deadline has passed.';
      else if (!url || !deadline) reason = 'No active, identity-matched slides-update link is available.';
      else deadline = new Date(Math.min(Date.parse(deadline), eventEndOfDayMs(event))).toISOString();
    }
    if (reason) {
      excluded.push({ name, title, reason });
      continue;
    }
    rows.push({ name, email, session: { id, title, url, deadline } });
  }

  return { recipients: groupSpeakerBlastRecipients(rows), excluded };
}

function selectedSpeakerShortUrlForLink(link: SpeakerIntakeLink, c: Context): string | null {
  if (link.purpose !== 'selected_speaker_confirmation') return null;
  const secret = secureSharedSecret(envValue('SPEAKER_INTAKE_LINK_TOKEN_SECRET', c));

  if (!secret) return null;

  const code = selectedSpeakerShortCode(link.id, link.event_id, secret);

  if (speakerIntakeTokenHash(code) === link.token_hash) return shortLinkPublicUrl(code, c);

  const legacyCode = legacySelectedSpeakerShortCode(link.id, link.event_id, secret);

  return speakerIntakeTokenHash(legacyCode) === link.token_hash
    ? shortLinkPublicUrl(legacyCode, c)
    : null;
}

function serializeAdminSpeakerIntakeLink(link: SpeakerIntakeLink, c: Context) {
  return {
    ...serializeSpeakerIntakeLink(link),
    short_url: selectedSpeakerShortUrlForLink(link, c),
  };
}

function speakerIntakeLinkError(link: SpeakerIntakeLink | undefined): { error: string; status: 404 | 410 } | null {
  if (!link) {
    return { error: 'Archive request link is invalid', status: 404 };
  }

  if (link.used_at) {
    return { error: 'Archive request link has already been used', status: 410 };
  }

  if (speakerIntakeLinkExpired(link)) {
    return { error: 'Archive request link has expired', status: 410 };
  }

  if (
    (link.purpose ?? 'archive_backfill') === 'archive_backfill'
    && (!link.speaker_name || !link.speaker_email || !link.talk_title?.trim())
  ) {
    return { error: 'This older archive request link cannot verify the invited presentation. Ask an organizer to issue a new link.', status: 410 };
  }

  return null;
}

function selectedSpeakerIntakeLinkError(
  link: SpeakerIntakeLink,
  submission: SpeakerSubmission | null | undefined,
  eventId: string,
): { error: string; status: 410 } | null {
  if (link.purpose !== 'selected_speaker_confirmation') return null;

  const valid = Boolean(
    submission
    && submission.status === 'selected'
    && submission.event_id === eventId
    && submission.selected_intake_link_id === link.id
    && normalizeArchiveItemKind(submission.kind) === normalizeArchiveItemKind(link.kind)
  );

  return valid
    ? null
    : { error: 'This archive completion link is no longer available.', status: 410 };
}

type SelectedSpeakerSlidesUpdateAccess = {
  talk: Talk;
  deadline: string;
};

function selectedSpeakerSlidesUpdateAccess(
  link: SpeakerIntakeLink | undefined,
  submission: SpeakerSubmission | null | undefined,
  event: Event,
  eventId: string,
  talk: Talk | undefined,
  nowMs = Date.now(),
): SelectedSpeakerSlidesUpdateAccess | null {
  if (
    !link
    || link.purpose !== 'selected_speaker_confirmation'
    || !link.used_at
    || !link.used_talk_id
    || !submission
    || submission.status !== 'selected'
    || submission.event_id !== eventId
    || submission.selected_intake_link_id !== link.id
    || submission.selected_talk_id !== link.used_talk_id
    || normalizeArchiveItemKind(submission.kind) !== normalizeArchiveItemKind(link.kind)
    || resolveEventSeriesType(event) !== 'monthly'
    || !talk
    || talk.id !== link.used_talk_id
    || talk.event_id !== eventId
    || !['accepted', 'slides_received', 'published'].includes(talk.status)
  ) {
    return null;
  }

  const deadlineMs = eventEndOfDayMs(event);

  if (!Number.isFinite(deadlineMs) || nowMs >= deadlineMs) return null;

  return { talk, deadline: new Date(deadlineMs).toISOString() };
}

function archiveMaterialsFollowUpLinkError(
  link: SpeakerIntakeLink,
  talk: Talk | undefined,
  eventId: string,
): { error: string; status: 410 } | null {
  if (link.purpose !== 'archive_materials_follow_up') return null;

  return talk && link.talk_id === talk.id && talk.event_id === eventId
    ? null
    : { error: 'This archive update link is no longer available.', status: 410 };
}

function missingArchiveMaterialFields(talk: Talk): ArchiveMaterialField[] {
  const missing: ArchiveMaterialField[] = [];

  if (!talk.abstract?.trim()) missing.push('abstract');
  if (!talk.bio?.trim()) missing.push('bio');
  if (!validExternalUrl(talk.slides_url) && !talk.storage_path) missing.push('slides_url');

  return missing;
}

function normalizeSlidesUrl(slidesUrl: string | null): string | null {
  if (!slidesUrl) return null;

  const normalized = safePublicResourceUrl(slidesUrl);

  if (!normalized) {
    throw new Error('Resource URL must be a secure public HTTPS URL');
  }

  return normalized;
}

async function createBackfilledTalkForEvent(
  eventId: string,
  data: SpeakerTalkIntakeInput & { publish?: boolean },
): Promise<{ talk: Talk; speakerCreated: boolean }> {
  const slidesUrl = normalizeSlidesUrl(data.slides_url || null);

  const existingTalks = await getTalksByEvent(eventId);
  const duplicate = existingTalks.find((talk) => (
    normalizeArchiveItemKind(talk.kind) === normalizeArchiveItemKind(data.kind)
    && talk.speaker_email.toLowerCase() === data.speaker_email.toLowerCase()
    && talk.title.trim().toLowerCase() === data.title.toLowerCase()
  ));

  if (duplicate) {
    throw new Error('This archive item already exists for this event');
  }

  let speaker = await getSpeakerByEmail(eventId, data.speaker_email);
  let speakerCreated = false;

  if (!speaker) {
    try {
      speaker = await addSpeaker({
        event_id: eventId,
        email: data.speaker_email,
        name: data.speaker_name,
      });
      speakerCreated = true;
    } catch (error) {
      speaker = await getSpeakerByEmail(eventId, data.speaker_email);
      if (!speaker) throw error;
    }
  }

  const talk = await createTalk({
    event_id: eventId,
    kind: normalizeArchiveItemKind(data.kind),
    speaker_name: data.speaker_name,
    speaker_email: data.speaker_email,
    github_username: data.github_username || null,
    title: data.title,
    topic: data.topic || 'General',
    abstract: data.abstract || null,
    bio: data.bio || null,
    slides_url: slidesUrl,
    slides_type: slidesUrl ? 'url' : null,
    storage_path: null,
    slides_uploaded_at: slidesUrl ? now() : null,
  });
  const status: TalkStatus = data.publish ? 'published' : slidesUrl ? 'slides_received' : 'accepted';

  return {
    talk: await updateTalk(talk.id, { status }),
    speakerCreated,
  };
}

async function createSelectedSpeakerTalkForEvent(
  eventId: string,
  submission: SpeakerSubmission,
  details: z.infer<typeof selectedSpeakerDetailsSchema>,
  linkKind?: ArchiveItemKind,
): Promise<{ talk: Talk; speakerCreated: boolean }> {
  return createBackfilledTalkForEvent(eventId, {
    kind: normalizeArchiveItemKind(linkKind ?? submission.kind),
    speaker_name: submission.speaker_name,
    speaker_email: submission.speaker_email,
    github_username: submission.github_username ?? '',
    title: submission.title,
    topic: details.topic || submission.topic || 'General',
    abstract: submission.abstract ?? '',
    bio: details.bio || submission.bio || '',
    slides_url: details.slides_url,
  });
}

function serializeSpeakerSubmission<T extends { kind?: ArchiveItemKind }>(submission: T): T & { kind: ArchiveItemKind } {
  return {
    ...submission,
    kind: normalizeArchiveItemKind(submission.kind),
  };
}

function speakerSubmissionCounts(submissions: Array<Pick<SpeakerSubmission, 'status'>>): Record<SpeakerSubmissionStatus, number> {
  return submissions.reduce<Record<SpeakerSubmissionStatus, number>>((counts, submission) => {
    counts[submission.status] += 1;

    return counts;
  }, {
    submitted: 0,
    selected: 0,
    not_selected: 0,
    withdrawn: 0,
  });
}

async function createSelectedSpeakerLinkForSubmission(
  submission: SpeakerSubmission,
  expiresInDays: number,
  c: Context,
): Promise<{ link: SpeakerIntakeLink; token: string }> {
  const event = await getEventById(submission.event_id, c);
  const secret = secureSharedSecret(envValue('SPEAKER_INTAKE_LINK_TOKEN_SECRET', c));

  if (!event) {
    throw new Error('Event not found');
  }
  if (!secret) {
    throw new Error('Selected-speaker short links are not configured');
  }

  const linkId = crypto.randomUUID();
  const token = selectedSpeakerShortCode(linkId, submission.event_id, secret);

  return createSpeakerIntakeLink({
    id: linkId,
    token,
    event_id: submission.event_id,
    event_month: eventMonthKey(event.event_date),
    expires_at: addDays(new Date(), expiresInDays).toISOString(),
    kind: normalizeArchiveItemKind(submission.kind),
    purpose: 'selected_speaker_confirmation',
    speaker_submission_id: submission.id,
    speaker_name: submission.speaker_name,
    speaker_email: submission.speaker_email,
    talk_title: submission.title,
  });
}

type SelectedSpeakerEmailPreview = {
  submission_id: string;
  link_id: string;
  speaker_name: string;
  speaker_email: string;
  talk_title: string;
  short_url: string;
  expires_at: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
};

async function prepareSelectedSpeakerEmailPreviews(
  event: Event,
  c: Context,
  submissionIds?: readonly string[],
  includeOwnerOnlyTestSpeaker = false,
): Promise<{ previews: SelectedSpeakerEmailPreview[]; alreadySentCount: number; completedCount: number }> {
  const [submissions, existingLinks] = await Promise.all([
    getSpeakerSubmissionsByEvent(event.id),
    getSpeakerIntakeLinksByEvent(event.id),
  ]);
  const linksById = new Map(existingLinks.map((link) => [link.id, link]));
  const previews: SelectedSpeakerEmailPreview[] = [];
  const requestedSubmissionIds = submissionIds ? new Set(submissionIds) : null;
  let alreadySentCount = 0;
  let completedCount = 0;

  for (const submission of submissions.filter((item) => (
    item.status === 'selected'
    && (!requestedSubmissionIds || requestedSubmissionIds.has(item.id))
    && (includeOwnerOnlyTestSpeaker || item.internal_note !== OWNER_ONLY_TEST_SPEAKER_NOTE)
  ))) {
    if (submission.selected_talk_id) {
      completedCount += 1;
      continue;
    }

    let link = submission.selected_intake_link_id
      ? linksById.get(submission.selected_intake_link_id) ?? null
      : null;

    if (link?.email_status === 'accepted') {
      alreadySentCount += 1;
      continue;
    }

    let shortUrl = link && speakerIntakeLinkStatus(link) === 'active'
      ? selectedSpeakerShortUrlForLink(link, c)
      : null;

    // Older selected-speaker links used unrecoverable random bearer tokens.
    // Reissue only unsent links so previewing never duplicates a delivered email.
    if (!link || !shortUrl || speakerIntakeLinkStatus(link) !== 'active' || link.email_status === 'failed') {
      const created = await createSelectedSpeakerLinkForSubmission(submission, 7, c);

      link = created.link;
      shortUrl = selectedSpeakerShortUrlForLink(link, c);
      await updateSpeakerSubmission(submission.id, { selected_intake_link_id: link.id });
      await deleteActiveSpeakerIntakeLinksBySubmission(event.id, submission.id, link.id);
    }

    if (!shortUrl) throw new Error('Selected-speaker short links are not configured');
    const content = selectedSpeakerConfirmationEmail({
      eventName: event.name,
      speakerName: submission.speaker_name,
      talkTitle: submission.title,
      privateUrl: shortUrl,
      expiresAt: link.expires_at,
      slidesUpdateDeadline: new Date(eventEndOfDayMs(event)).toISOString(),
      slidesUpdateEventDay: eventDayLabel(event),
    });

    previews.push({
      submission_id: submission.id,
      link_id: link.id,
      speaker_name: submission.speaker_name,
      speaker_email: submission.speaker_email,
      talk_title: submission.title,
      short_url: shortUrl,
      expires_at: link.expires_at,
      from: EMAIL_SENDERS.speakers.from,
      to: `${submission.speaker_name} <${submission.speaker_email}>`,
      ...content,
    });
  }

  return { previews, alreadySentCount, completedCount };
}

app.get('/api/events/:eventId/talks', async (c) => {
  return c.json(await getTalksByEvent(c.req.param('eventId')));
});

app.get('/api/events/:eventId/speaker-submissions', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const session = c.get('adminSession') ?? await getAdminSession(c);
  const submissions = (await getSpeakerSubmissionsByEvent(eventId)).filter((submission) => (
    session.authenticated
    && (session.role === 'owner' || submission.internal_note !== OWNER_ONLY_TEST_SPEAKER_NOTE)
  ));

  return c.json({
    event_id: eventId,
    counts: speakerSubmissionCounts(submissions),
    submissions: submissions.map(serializeSpeakerSubmission),
  });
});

app.post('/api/events/:eventId/speaker-submissions/test', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated || session.role !== 'owner' || !session.email || !z.string().email().safeParse(session.email).success) {
    return c.json({ error: 'Owner session email is unavailable.' }, 403);
  }
  const parsed = ownerTestSpeakerSubmissionSchema.safeParse(await c.req.json().catch(() => ({})));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the test proposal request.' }, 400);

  const event = await getEventById(c.req.param('eventId'), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  const rateLimit = await consumePublicRateLimit(c, {
    action: 'speaker_test_proposal_create',
    clientKey: `${event.id}:${session.membership_id ?? session.user_id ?? session.email}`,
    maxAttempts: 5,
    windowSeconds: 10 * 60,
  });

  if (!rateLimit.allowed) {
    c.header('Retry-After', String(rateLimit.retryAfterSeconds));

    return c.json({ error: rateLimit.unavailable ? 'Test proposal creation is temporarily unavailable.' : 'Wait a few minutes before creating another test proposal.' }, rateLimit.unavailable ? 503 : 429);
  }

  const existing = (await getSpeakerSubmissionsByEvent(event.id)).find((submission) => (
    submission.internal_note === OWNER_ONLY_TEST_SPEAKER_NOTE && submission.status === 'submitted'
  ));

  if (existing) return c.json({ created: false, submission: serializeSpeakerSubmission(existing) });

  try {
    const created = await createSpeakerSubmission({
      event_id: event.id,
      kind: 'talk',
      speaker_name: `${session.display_name?.trim() || 'Owner'} Test Speaker`,
      speaker_email: session.email,
      github_username: null,
      title: `Owner-only acceptance email test ${parsed.data.request_id.slice(0, 8)}`,
      topic: 'Email delivery testing',
      abstract: 'A private test proposal for verifying the selected-speaker email delivery flow.',
      bio: 'This owner-only record is hidden from all other organizers.',
      resource_url: null,
    });
    const submission = await updateSpeakerSubmission(created.id, { internal_note: OWNER_ONLY_TEST_SPEAKER_NOTE });

    try {
      await auditAdminAction(c, {
        action: 'speaker_submission.owner_test_created',
        targetType: 'speaker_submission',
        targetId: submission.id,
        metadata: { event_id: event.id },
      });
    } catch (error) {
      console.warn(JSON.stringify({ event: 'speaker_test_proposal_audit_failed', submission_id: submission.id, error_name: safeErrorName(error) }));
    }

    return c.json({ created: true, submission: serializeSpeakerSubmission(submission) }, 201);
  } catch (error) {
    return internalErrorResponse(c, 'speaker_test_proposal_create_failed', error, 'Unable to create the owner-only test proposal.');
  }
});

app.get('/api/speaker-submissions/:submissionId/rejection-email/preview', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const submission = await getSpeakerSubmissionById(c.req.param('submissionId'));

  if (!submission) return c.json({ error: 'Presentation proposal not found' }, 404);
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (
    submission.internal_note === OWNER_ONLY_TEST_SPEAKER_NOTE
    && (!session.authenticated || session.role !== 'owner')
  ) {
    return c.json({ error: 'Presentation proposal not found' }, 404);
  }
  if (submission.status !== 'submitted') {
    return c.json({ error: 'Only a pending proposal can preview a rejection email.' }, 409);
  }

  const event = await getEventById(submission.event_id, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  const content = speakerProposalRejectionEmail({
    eventName: event.name,
    speakerName: submission.speaker_name,
    talkTitle: submission.title,
  });

  return c.json({
    submission_id: submission.id,
    from: EMAIL_SENDERS.speakers.from,
    to: `${submission.speaker_name} <${submission.speaker_email}>`,
    ...content,
  });
});

app.patch('/api/speaker-submissions/:submissionId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const body = await c.req.json().catch(() => ({}));
  const parsed = speakerSubmissionDecisionSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the proposal decision' }, 400);
  }

  const existing = await getSpeakerSubmissionById(c.req.param('submissionId'));

  if (!existing) {
    return c.json({ error: 'Presentation proposal not found' }, 404);
  }
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (
    existing.internal_note === OWNER_ONLY_TEST_SPEAKER_NOTE
    && (!session.authenticated || session.role !== 'owner')
  ) {
    return c.json({ error: 'Presentation proposal not found' }, 404);
  }
  if (existing.status !== 'submitted') {
    return c.json({ error: 'This proposal already has a final decision and cannot be changed.' }, 409);
  }
  if (parsed.data.status === 'not_selected' || parsed.data.status === 'selected') {
    const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
    const emailReplyTo = envValue('SPEAKER_EMAIL_REPLY_TO', c)?.trim();

    if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success) {
      return c.json({ error: `Speaker email sending is not configured. The proposal was not ${parsed.data.status === 'selected' ? 'selected' : 'rejected'}.` }, 503);
    }
    if (parsed.data.status === 'selected' && !secureSharedSecret(envValue('SPEAKER_INTAKE_LINK_TOKEN_SECRET', c))) {
      return c.json({ error: 'Selected-speaker links are not configured. The proposal was not selected.' }, 503);
    }
  }

  let selectedLink: SpeakerIntakeLink | null = null;
  let decisionCommitted = false;

  try {

    if (parsed.data.status === 'selected') {
      const result = await createSelectedSpeakerLinkForSubmission(existing, parsed.data.expires_in_days, c);

      selectedLink = result.link;
      const [pendingLink] = await updateSpeakerIntakeLinkEmailDeliveries(existing.event_id, [{
        id: selectedLink.id,
        status: 'pending',
        idempotency_key: selectedSpeakerEmailIdempotencyKey(existing.event_id, selectedLink.id),
      }]);

      selectedLink = pendingLink ?? selectedLink;
    }

    const submission = await decideSpeakerSubmissionRecord(existing.id, {
      status: parsed.data.status,
      internal_note: parsed.data.internal_note || null,
      selected_intake_link_id: parsed.data.status === 'selected' ? selectedLink?.id ?? null : null,
      ...(parsed.data.status === 'not_selected' ? {
        decision_email_status: 'pending' as const,
        decision_email_provider_id: null,
        decision_email_idempotency_key: `speaker-rejected-${existing.id}`,
        decision_email_sent_at: null,
        decision_email_last_attempt_at: null,
        decision_email_last_error: null,
      } : {}),
    });

    decisionCommitted = true;
    await deleteActiveSpeakerIntakeLinksBySubmission(
      existing.event_id,
      existing.id,
      submission.selected_intake_link_id,
    );

    try {
      await auditAdminAction(c, {
        action: 'speaker_submission.decision',
        targetType: 'speaker_submission',
        targetId: submission.id,
        metadata: {
          event_id: submission.event_id,
          kind: normalizeArchiveItemKind(submission.kind),
          status: submission.status,
          selected_intake_link_id: submission.selected_intake_link_id,
        },
      });
    } catch (error) {
      console.warn(JSON.stringify({ event: 'speaker_submission_decision_audit_failed', submission_id: submission.id, error_name: safeErrorName(error) }));
    }

    if (submission.status === 'not_selected') {
      await dispatchSpeakerRejectionEmails(c, {
        submissionId: submission.id,
        statuses: ['pending'],
        limit: 1,
      });
    } else if (submission.status === 'selected') {
      await dispatchSelectedSpeakerEmails(c, {
        eventId: submission.event_id,
        submissionId: submission.id,
        statuses: ['pending'],
        limit: 1,
      });
    }

    return c.json({
      submission: serializeSpeakerSubmission(submission),
      link: selectedLink ? {
        ...serializeAdminSpeakerIntakeLink(selectedLink, c),
        token: null,
      } : null,
      decision_email: submission.status === 'not_selected'
        ? { status: submission.decision_email_status }
        : null,
      token: null,
    });
  } catch (error) {
    if (error instanceof SpeakerSubmissionDecisionFinalError) {
      if (selectedLink) {
        await deleteSpeakerIntakeLink(existing.event_id, selectedLink.id).catch(() => undefined);
      }

      return c.json({ error: error.message }, 409);
    }
    if (selectedLink && !decisionCommitted) {
      await deleteSpeakerIntakeLink(existing.event_id, selectedLink.id).catch(() => undefined);
    }

    return c.json({ error: error instanceof Error ? error.message : 'Failed to update presentation proposal' }, 400);
  }
});

app.get('/api/events/:eventId/speaker-intake-links', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const session = c.get('adminSession') ?? await getAdminSession(c);
  const [links, speakerSubmissions] = await Promise.all([
    getSpeakerIntakeLinksByEvent(eventId),
    getSpeakerSubmissionsByEvent(eventId),
  ]);
  const visibleLinks = session.authenticated && session.role === 'owner'
    ? links
    : links.filter((link) => !link.speaker_submission_id || !speakerSubmissions.some((submission) => (
        submission.id === link.speaker_submission_id
        && submission.internal_note === OWNER_ONLY_TEST_SPEAKER_NOTE
      )));

  return c.json({
    event_month: eventMonthKey(event.event_date),
    links: visibleLinks.map((link) => serializeAdminSpeakerIntakeLink(link, c)),
  });
});

app.post('/api/events/:eventId/selected-speaker-emails/preview', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  if (!secureSharedSecret(envValue('SPEAKER_INTAKE_LINK_TOKEN_SECRET', c))) {
    return c.json({
      error: 'Selected-speaker email links are not configured. Add a SPEAKER_INTAKE_LINK_TOKEN_SECRET of at least 32 characters.',
    }, 503);
  }

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  const session = c.get('adminSession') ?? await getAdminSession(c);
  const selection = selectedSpeakerEmailSelectionSchema.safeParse(await c.req.json().catch(() => ({})));

  if (!selection.success) {
    return c.json({ error: selection.error.issues[0]?.message ?? 'Check the selected speakers' }, 400);
  }

  const release = await acquireSpeakerIntakeSubmissionLock(`selected-speaker-email:${eventId}`);

  try {
    const prepared = await prepareSelectedSpeakerEmailPreviews(
      event,
      c,
      selection.data.submission_ids,
      session.authenticated && session.role === 'owner',
    );

    return c.json({
      ready_count: prepared.previews.length,
      already_sent_count: prepared.alreadySentCount,
      completed_count: prepared.completedCount,
      previews: prepared.previews,
    });
  } catch (error) {
    return internalErrorResponse(c, 'selected_speaker_email_preview_failed', error, 'Unable to prepare selected-speaker emails.');
  } finally {
    release();
  }
});

app.post('/api/events/:eventId/selected-speaker-emails/test', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (
    !session.authenticated
    || session.role !== 'owner'
    || !session.email
    || !z.string().email().safeParse(session.email).success
  ) {
    return c.json({ error: 'Owner session email is unavailable.' }, 403);
  }

  const parsed = selectedSpeakerEmailTestSchema.safeParse(await c.req.json().catch(() => ({})));

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the test email request.' }, 400);
  }

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);

  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
  const emailReplyTo = envValue('SPEAKER_EMAIL_REPLY_TO', c)?.trim();

  if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success) {
    return c.json({ error: 'Speaker email sending is not configured.' }, 503);
  }

  const rateLimit = await consumePublicRateLimit(c, {
    action: 'speaker_selected_email_test',
    clientKey: `${eventId}:${session.membership_id ?? session.user_id ?? session.email}`,
    maxAttempts: 5,
    windowSeconds: 10 * 60,
  });

  if (!rateLimit.allowed) {
    c.header('Retry-After', String(rateLimit.retryAfterSeconds));

    return c.json({
      error: rateLimit.unavailable
        ? 'Test email sending is temporarily unavailable. Please try again shortly.'
        : 'Wait a few minutes before sending another test email.',
      retry_after_seconds: rateLimit.retryAfterSeconds,
    }, rateLimit.unavailable ? 503 : 429);
  }

  const expiresAt = addDays(new Date(), 7).toISOString();
  const content = selectedSpeakerConfirmationEmail({
    eventName: event.name,
    speakerName: session.display_name?.trim() || 'DevCongress owner',
    talkTitle: 'Designing Reliable Event-Driven Systems',
    privateUrl: undefined,
    expiresAt,
    slidesUpdateDeadline: new Date(eventEndOfDayMs(event)).toISOString(),
    slidesUpdateEventDay: eventDayLabel(event),
    sampleOnly: true,
  });
  const subject = emailSubjects.customEventBlast(markTestEventTitle(content.subject, true));
  const actorId = session.membership_id ?? session.user_id ?? session.email;
  const idempotencyDigest = crypto.createHash('sha256')
    .update(`${eventId}:${actorId}:${parsed.data.request_id}`)
    .digest('hex');

  let result: Awaited<ReturnType<typeof sendResendEmailBatch>>;

  try {
    result = await sendResendEmailBatch({
      apiKey: resendApiKey,
      idempotencyKey: `speaker-selected-test-${idempotencyDigest}`,
      emails: [{
        from: EMAIL_SENDERS.speakers.from,
        to: [session.email],
        reply_to: emailReplyTo,
        subject,
        html: content.html,
        text: content.text,
      }],
    });
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'selected_speaker_test_email_failed',
      event_id: eventId,
      provider_status: error instanceof ResendBatchError ? error.status : null,
    }));

    return c.json({ error: 'The email provider did not accept the test email. Try again.' }, 502);
  }

  try {
    await recordResendEmailHealth(c, result.quota);
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'selected_speaker_test_email_health_record_failed',
      event_id: eventId,
      error_name: safeErrorName(error),
    }));
  }

  try {
    await auditAdminAction(c, {
      action: 'speaker_selected_email.test_send',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        accepted: true,
        provider_id: result.ids[0] ?? null,
      },
    });
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'selected_speaker_test_email_audit_failed',
      event_id: eventId,
      error_name: safeErrorName(error),
    }));
  }

  return c.json({
    accepted: true,
    recipient: session.email,
    provider_id: result.ids[0] ?? null,
    subject,
  });
});

app.post('/api/events/:eventId/selected-speaker-emails/send', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  const session = c.get('adminSession') ?? await getAdminSession(c);
  const selection = selectedSpeakerEmailSelectionSchema.safeParse(await c.req.json().catch(() => ({})));

  if (!selection.success) {
    return c.json({ error: selection.error.issues[0]?.message ?? 'Check the selected speakers' }, 400);
  }

  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
  const emailReplyTo = envValue('SPEAKER_EMAIL_REPLY_TO', c)?.trim();

  if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success) {
    return c.json({ error: 'Speaker email sending is not configured.' }, 503);
  }

  const release = await acquireSpeakerIntakeSubmissionLock(`selected-speaker-email:${eventId}`);

  try {
    const prepared = await prepareSelectedSpeakerEmailPreviews(
      event,
      c,
      selection.data.submission_ids,
      session.authenticated && session.role === 'owner',
    );

    if (prepared.previews.length === 0) {
      return c.json({
        sent_count: 0,
        already_sent_count: prepared.alreadySentCount,
        completed_count: prepared.completedCount,
      });
    }

    const linkIds = prepared.previews.map((preview) => preview.link_id).sort();
    const idempotencyDigest = crypto.createHash('sha256')
      .update(`${eventId}:${linkIds.join(':')}`)
      .digest('hex');
    const idempotencyKey = `speaker-selected-${idempotencyDigest}`;

    await updateSpeakerIntakeLinkEmailDeliveries(eventId, prepared.previews.map((preview) => ({
      id: preview.link_id,
      status: 'pending',
      idempotency_key: idempotencyKey,
    })));

    let providerIds: string[];

    try {
      const result = await sendResendEmailBatch({
        apiKey: resendApiKey,
        idempotencyKey,
        emails: prepared.previews.map((preview) => ({
          from: preview.from,
          to: [preview.speaker_email],
          reply_to: emailReplyTo,
          subject: preview.subject,
          html: preview.html,
          text: preview.text,
        })),
      });

      await recordResendEmailHealth(c, result.quota);
      providerIds = result.ids;
    } catch (error) {
      await updateSpeakerIntakeLinkEmailDeliveries(eventId, prepared.previews.map((preview) => ({
        id: preview.link_id,
        status: 'failed',
        idempotency_key: idempotencyKey,
        error: 'Resend did not accept this email.',
      })));
      console.warn(JSON.stringify({
        event: 'selected_speaker_email_failed',
        event_id: eventId,
        recipient_count: prepared.previews.length,
        provider_status: error instanceof ResendBatchError ? error.status : null,
      }));

      return c.json({ error: 'The email provider did not accept the selected-speaker email. You can preview and retry.', sent_count: 0 }, 502);
    }

    const acceptedLinks = await updateSpeakerIntakeLinkEmailDeliveries(eventId, prepared.previews.map((preview, index) => ({
      id: preview.link_id,
      status: 'accepted',
      provider_id: providerIds[index] ?? null,
      idempotency_key: idempotencyKey,
    })));

    await auditAdminAction(c, {
      action: 'speaker_selected_email.batch_send',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        sent_count: acceptedLinks.length,
        already_sent_count: prepared.alreadySentCount,
        speaker_intake_link_ids: acceptedLinks.map((link) => link.id),
      },
    });

    return c.json({
      sent_count: acceptedLinks.length,
      already_sent_count: prepared.alreadySentCount,
      completed_count: prepared.completedCount,
      links: acceptedLinks.map((link) => serializeAdminSpeakerIntakeLink(link, c)),
    });
  } catch (error) {
    return internalErrorResponse(c, 'selected_speaker_email_send_failed', error, 'Unable to send selected-speaker emails.');
  } finally {
    release();
  }
});

app.post('/api/events/:eventId/speaker-intake-links', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  if (isArchiveRequestsDisabledForEvent(await getEventChecklist(eventId, event.status, event))) {
    return c.json({
      error: 'Archive requests are disabled for this event. Enable archive requests before creating a new request.',
    }, 409);
  }

  const body = await c.req.json().catch(() => ({}));
  const parsed = speakerIntakeLinkRequestSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the link expiry' }, 400);
  }

  const existingLinks = await getSpeakerIntakeLinksByEvent(eventId);
  const duplicateActiveSpeaker = existingLinks.some((link) => (
    (link.purpose ?? 'archive_backfill') === 'archive_backfill'
    && speakerIntakeLinkStatus(link) === 'active'
    && normalizeArchiveItemKind(link.kind) === parsed.data.kind
    && link.speaker_email?.toLowerCase() === parsed.data.speaker_email
  ));

  if (duplicateActiveSpeaker) {
    const itemLabel = parsed.data.kind === 'product_demo' ? 'product demo' : 'talk';

    return c.json({
      error: `An active ${itemLabel} archive request already exists for ${parsed.data.speaker_email}.`,
    }, 409);
  }

  const { link, token } = await createSpeakerIntakeLink({
    event_id: eventId,
    event_month: eventMonthKey(event.event_date),
    expires_at: addDays(new Date(), parsed.data.expires_in_days).toISOString(),
    kind: parsed.data.kind,
    speaker_name: parsed.data.speaker_name,
    speaker_email: parsed.data.speaker_email,
    talk_title: parsed.data.title,
  });

  await auditAdminAction(c, {
    action: 'speaker_intake_link.create',
    targetType: 'speaker_intake_link',
    targetId: link.id,
    metadata: {
      event_id: eventId,
      event_month: link.event_month,
      kind: normalizeArchiveItemKind(link.kind),
      speaker_email: link.speaker_email,
      expires_at: link.expires_at,
    },
  });

  return c.json({
    link: {
      ...serializeSpeakerIntakeLink(link),
      token,
    },
    token,
  }, 201);
});

app.post('/api/events/:eventId/speaker-intake-emails', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  if (isArchiveRequestsDisabledForEvent(await getEventChecklist(eventId, event.status, event))) {
    return c.json({
      error: 'Archive requests are disabled for this event. Enable archive requests before creating a new request.',
    }, 409);
  }

  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
  const emailFrom = EMAIL_SENDERS.speakers.from;
  const emailReplyTo = envValue('SPEAKER_EMAIL_REPLY_TO', c)?.trim();

  if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success) {
    return c.json({ error: 'Speaker email sending is not configured.' }, 503);
  }

  const body = await c.req.json().catch(() => ({}));
  const parsed = speakerIntakeEmailBatchSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the selected speakers' }, 400);
  }

  const releaseEmailSendLock = await acquireSpeakerIntakeSubmissionLock(`archive-email:${eventId}`);

  try {
    const existingLinks = await getSpeakerIntakeLinksByEvent(eventId);
    const programItemsByIndex = new Map(
      archiveRequestProgramItems(event.schedule).map((item) => [item.index, item]),
    );
    const recipients = parsed.data.recipients.map((recipient) => {
      const item = programItemsByIndex.get(recipient.program_item_index);

      if (!item) {
        return {
          index: recipient.program_item_index,
          item: null,
          speakerEmail: recipient.speaker_email,
        };
      }

      return {
        index: recipient.program_item_index,
        item,
        speakerEmail: recipient.speaker_email,
      };
    });
    const invalidProgramItem = recipients.find((recipient) => !recipient.item);

    if (invalidProgramItem) {
      return c.json({ error: 'One of the selected program items is no longer available.' }, 400);
    }

    const workingLinks = [...existingLinks];
    const pendingSends: {
      link: SpeakerIntakeLink;
      token: string;
      item: NonNullable<(typeof recipients)[number]['item']>;
    }[] = [];
    const alreadyAccepted: SpeakerIntakeLink[] = [];

    for (const recipient of recipients) {
      const item = recipient.item!;
      const speakerEmail = recipient.speakerEmail;
      const matchingItemLinks = workingLinks.filter((link) => (
        (link.purpose ?? 'archive_backfill') === 'archive_backfill'
        && sameArchiveProgramItemIdentity(link, {
          kind: item.kind,
          speakerName: item.speakerName,
          title: item.title,
        })
      ));
      const acceptedLink = matchingItemLinks.find((link) => link.email_status === 'accepted');

      if (acceptedLink) {
        alreadyAccepted.push(acceptedLink);
        continue;
      }

      for (const failedLink of matchingItemLinks.filter((link) => link.email_status === 'failed' && !link.used_at)) {
        await deleteSpeakerIntakeLink(eventId, failedLink.id);
      }

      const created = await createSpeakerIntakeLink({
        event_id: eventId,
        event_month: eventMonthKey(event.event_date),
        expires_at: addDays(new Date(), parsed.data.expires_in_days).toISOString(),
        kind: item.kind,
        purpose: 'archive_backfill',
        speaker_name: item.speakerName,
        speaker_email: speakerEmail,
        talk_title: item.title,
      });

      workingLinks.push(created.link);
      pendingSends.push({ link: created.link, token: created.token, item });
    }

    if (pendingSends.length === 0) {
      return c.json({
        sent_count: 0,
        already_sent_count: alreadyAccepted.length,
        links: alreadyAccepted.map((link) => serializeSpeakerIntakeLink(link)),
      });
    }

    const linkIds = pendingSends.map(({ link }) => link.id).sort();
    const idempotencyDigest = crypto.createHash('sha256')
      .update(`${eventId}:${linkIds.join(':')}`)
      .digest('hex');
    const idempotencyKey = `speaker-archive-${idempotencyDigest}`;

    await updateSpeakerIntakeLinkEmailDeliveries(eventId, pendingSends.map(({ link }) => ({
      id: link.id,
      status: 'pending',
      idempotency_key: idempotencyKey,
    })));

    const emails = pendingSends.map(({ link, token, item }) => {
      const privateUrl = new URL(
        `/speaker-talks/${encodeURIComponent(eventId)}/${encodeURIComponent(token)}`,
        publicAppOrigin(c),
      ).toString();
      const content = monthlyArchiveRequestEmail({
        eventName: event.name,
        speakerName: item.speakerName,
        talkTitle: item.title,
        privateUrl,
        expiresAt: link.expires_at,
      });

      return {
        from: emailFrom,
        to: [link.speaker_email!],
        reply_to: emailReplyTo,
        ...content,
      };
    });

    let providerIds: string[];

    try {
      const result = await sendResendEmailBatch({
        apiKey: resendApiKey,
        idempotencyKey,
        emails,
      });

      await recordResendEmailHealth(c, result.quota);
      providerIds = result.ids;
    } catch (error) {
      await updateSpeakerIntakeLinkEmailDeliveries(eventId, pendingSends.map(({ link }) => ({
        id: link.id,
        status: 'failed',
        idempotency_key: idempotencyKey,
        error: 'Resend did not accept this email.',
      })));
      console.warn(JSON.stringify({
        event: 'speaker_archive_email_failed',
        event_id: eventId,
        recipient_count: pendingSends.length,
        provider_status: error instanceof ResendBatchError ? error.status : null,
      }));

      return c.json({
        error: 'The email provider did not accept the request. No successful send was recorded; you can retry.',
        sent_count: 0,
        already_sent_count: alreadyAccepted.length,
      }, 502);
    }

    const acceptedLinks = await updateSpeakerIntakeLinkEmailDeliveries(eventId, pendingSends.map(({ link }, index) => ({
      id: link.id,
      status: 'accepted',
      provider_id: providerIds[index],
      idempotency_key: idempotencyKey,
    })));

    await auditAdminAction(c, {
      action: 'speaker_intake_email.batch_send',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        event_month: eventMonthKey(event.event_date),
        accepted_count: acceptedLinks.length,
        already_sent_count: alreadyAccepted.length,
      },
    });

    return c.json({
      sent_count: acceptedLinks.length,
      already_sent_count: alreadyAccepted.length,
      links: acceptedLinks.map((link) => serializeSpeakerIntakeLink(link)),
    });
  } finally {
    releaseEmailSendLock();
  }
});

app.delete('/api/events/:eventId/speaker-intake-links/:linkId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const linkId = c.req.param('linkId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  try {
    const link = await deleteSpeakerIntakeLink(eventId, linkId);

    await auditAdminAction(c, {
      action: 'speaker_intake_link.delete',
      targetType: 'speaker_intake_link',
      targetId: link.id,
      metadata: {
        event_id: eventId,
        event_month: link.event_month,
        status: speakerIntakeLinkStatus(link),
      },
    });

    return c.json({ deleted: true });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Failed to remove archive request link' }, 404);
  }
});

app.post('/api/talks/:talkId/materials-follow-up', async (c) => {
  const adminError = await requireAdmin(c, ['owner']);

  if (adminError) return adminError;

  const talk = await getTalkById(c.req.param('talkId'));

  if (!talk) return c.json({ error: 'Archive item not found' }, 404);
  if (!talk.speaker_email || !z.string().email().safeParse(talk.speaker_email).success) {
    return c.json({ error: 'This archive item needs a valid presenter email before a follow-up can be sent.' }, 400);
  }

  const event = await getEventById(talk.event_id, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);

  const parsed = archiveMaterialsFollowUpRequestSchema.safeParse(await c.req.json().catch(() => ({})));

  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the requested details.' }, 400);

  const missingFields = new Set(missingArchiveMaterialFields(talk));
  const alreadyPresent = parsed.data.requested_fields.find((field) => !missingFields.has(field));

  if (alreadyPresent) return c.json({ error: 'Only details that are currently missing can be requested.' }, 409);

  const activeLink = (await getSpeakerIntakeLinksByEvent(talk.event_id)).find((link) => (
    link.purpose === 'archive_materials_follow_up'
    && link.talk_id === talk.id
    && speakerIntakeLinkStatus(link) === 'active'
    && link.email_status !== 'failed'
  ));

  if (activeLink) return c.json({ error: 'An active materials follow-up is already open for this archive item.' }, 409);

  const { link, token } = await createSpeakerIntakeLink({
    event_id: talk.event_id,
    event_month: eventMonthKey(event.event_date),
    expires_at: addDays(new Date(), parsed.data.expires_in_days).toISOString(),
    kind: normalizeArchiveItemKind(talk.kind),
    purpose: 'archive_materials_follow_up',
    speaker_name: talk.speaker_name,
    speaker_email: talk.speaker_email,
    talk_title: talk.title,
    talk_id: talk.id,
    requested_fields: parsed.data.requested_fields,
  });
  const idempotencyKey = `archive-materials-${crypto.createHash('sha256').update(link.id).digest('hex')}`;

  await updateSpeakerIntakeLinkEmailDeliveries(talk.event_id, [{
    id: link.id,
    status: 'pending',
    idempotency_key: idempotencyKey,
  }]);

  const privateUrl = new URL(
    `/speaker-talks/${encodeURIComponent(talk.event_id)}/${encodeURIComponent(token)}`,
    publicAppOrigin(c),
  ).toString();
  const content = monthlyArchiveRequestEmail({
    eventName: event.name,
    speakerName: talk.speaker_name,
    talkTitle: talk.title,
    privateUrl,
    expiresAt: link.expires_at,
  });
  const resendApiKey = envValue('RESEND_API_KEY', c)?.trim();
  const emailReplyTo = envValue('SPEAKER_EMAIL_REPLY_TO', c)?.trim();

  if (!resendApiKey || !emailReplyTo || !z.string().email().safeParse(emailReplyTo).success) {
    await updateSpeakerIntakeLinkEmailDeliveries(talk.event_id, [{
      id: link.id,
      status: 'failed',
      idempotency_key: idempotencyKey,
      error: 'Speaker email sending is not configured.',
    }]);

    return c.json({ error: 'Speaker email sending is not configured. The follow-up was not sent; update email configuration and retry.' }, 503);
  }

  try {
    const { ids, quota } = await sendResendEmailBatch({
      apiKey: resendApiKey,
      idempotencyKey,
      emails: [{
        from: EMAIL_SENDERS.speakers.from,
        to: [talk.speaker_email],
        reply_to: emailReplyTo,
        ...content,
      }],
    });

    await recordResendEmailHealth(c, quota);
    const [acceptedLink] = await updateSpeakerIntakeLinkEmailDeliveries(talk.event_id, [{
      id: link.id,
      status: 'accepted',
      provider_id: ids[0],
      idempotency_key: idempotencyKey,
    }]);

    await auditAdminAction(c, {
      action: 'talk.materials_follow_up.send',
      targetType: 'talk',
      targetId: talk.id,
      metadata: { event_id: talk.event_id, link_id: link.id, requested_fields: link.requested_fields },
    });

    return c.json({ link: serializeSpeakerIntakeLink(acceptedLink) }, 201);
  } catch (error) {
    await updateSpeakerIntakeLinkEmailDeliveries(talk.event_id, [{
      id: link.id,
      status: 'failed',
      idempotency_key: idempotencyKey,
      error: 'Resend did not accept this email.',
    }]);
    console.warn(JSON.stringify({
      event: 'archive_materials_follow_up_email_failed',
      event_id: talk.event_id,
      talk_id: talk.id,
      provider_status: error instanceof ResendBatchError ? error.status : null,
    }));

    return c.json({ error: 'The email provider did not accept the request. You can retry.' }, 502);
  }
});

app.get('/api/events/:eventId/speaker-intake/:token', async (c) => {
  const eventId = c.req.param('eventId');
  const token = c.req.param('token');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const link = await getSpeakerIntakeLinkByToken(eventId, token);
  const submission = link?.speaker_submission_id
    ? await getSpeakerSubmissionById(link.speaker_submission_id)
    : null;
  const completedSelectedTalk = link?.used_talk_id
    ? await getTalkById(link.used_talk_id)
    : undefined;
  const slidesUpdateAccess = selectedSpeakerSlidesUpdateAccess(
    link,
    submission,
    event,
    eventId,
    completedSelectedTalk,
  );
  const linkError = speakerIntakeLinkError(link);

  if (linkError && !slidesUpdateAccess) {
    return c.json({ error: linkError.error }, linkError.status);
  }

  const selectedLinkError = selectedSpeakerIntakeLinkError(link!, submission, eventId);

  if (selectedLinkError && !slidesUpdateAccess) {
    return c.json({ error: selectedLinkError.error }, selectedLinkError.status);
  }

  const followUpTalk = link!.purpose === 'archive_materials_follow_up' && link!.talk_id
    ? await getTalkById(link!.talk_id)
    : undefined;
  const followUpLinkError = archiveMaterialsFollowUpLinkError(link!, followUpTalk, eventId);

  if (followUpLinkError) {
    return c.json({ error: followUpLinkError.error }, followUpLinkError.status);
  }

  return c.json({
    event: {
      id: event.id,
      name: event.name,
      description: event.description,
      event_date: event.event_date,
      end_date: event.end_date,
      timezone: event.timezone,
      status: event.status,
    },
    link: {
      ...serializeSpeakerIntakeLink(link!),
      mode: slidesUpdateAccess ? 'slides_update' : null,
      deadline: slidesUpdateAccess?.deadline ?? null,
    },
    prefill: {
      speaker_name: slidesUpdateAccess?.talk.speaker_name ?? followUpTalk?.speaker_name ?? submission?.speaker_name ?? link!.speaker_name ?? '',
      speaker_email: slidesUpdateAccess?.talk.speaker_email ?? followUpTalk?.speaker_email ?? submission?.speaker_email ?? link!.speaker_email ?? '',
      github_username: submission?.github_username ?? '',
      title: slidesUpdateAccess?.talk.title ?? followUpTalk?.title ?? submission?.title ?? link!.talk_title ?? '',
      topic: slidesUpdateAccess?.talk.topic ?? followUpTalk?.topic ?? submission?.topic ?? '',
      abstract: slidesUpdateAccess?.talk.abstract ?? followUpTalk?.abstract ?? submission?.abstract ?? '',
      bio: slidesUpdateAccess?.talk.bio ?? followUpTalk?.bio ?? submission?.bio ?? '',
      slides_url: slidesUpdateAccess?.talk.slides_url ?? followUpTalk?.slides_url ?? safePublicResourceUrl(submission?.resource_url) ?? '',
    },
  });
});

app.post('/api/events/:eventId/speaker-intake/:token', async (c) => {
  const eventId = c.req.param('eventId');
  const token = c.req.param('token');
  const rateLimitError = await enforcePublicRateLimit(c, {
    action: `speaker_intake:${eventId}`,
    clientKey: `${publicClientKey(c)}:${token}`,
    maxAttempts: 10,
    windowSeconds: 60 * 60,
  }, 'This private form has received several attempts. Please try again later.');

  if (rateLimitError) return rateLimitError;

  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const releaseSubmissionLock = await acquireSpeakerIntakeSubmissionLock(`${eventId}:${token}`);

  try {
    const link = await getSpeakerIntakeLinkByToken(eventId, token);
    const selectedSubmission = link?.purpose === 'selected_speaker_confirmation' && link.speaker_submission_id
      ? await getSpeakerSubmissionById(link.speaker_submission_id)
      : null;
    const completedSelectedTalk = link?.used_talk_id
      ? await getTalkById(link.used_talk_id)
      : undefined;
    const slidesUpdateAccess = selectedSpeakerSlidesUpdateAccess(
      link,
      selectedSubmission,
      event,
      eventId,
      completedSelectedTalk,
    );
    const linkError = speakerIntakeLinkError(link);

    if (linkError && !slidesUpdateAccess) {
      return c.json({ error: linkError.error }, linkError.status);
    }

    const activeLink = link!;
    const body = await c.req.json().catch(() => ({}));
    const selectedSpeakerLink = activeLink.purpose === 'selected_speaker_confirmation';
    const selectedLinkError = selectedSpeakerIntakeLinkError(activeLink, selectedSubmission, eventId);

    if (selectedLinkError && !slidesUpdateAccess) {
      return c.json({ error: selectedLinkError.error }, selectedLinkError.status);
    }

    if (slidesUpdateAccess) {
      const parsed = selectedSpeakerSlidesUpdateSchema.safeParse(body);

      if (!parsed.success) {
        return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the slides URL' }, 400);
      }

      const talk = await updateTalk(slidesUpdateAccess.talk.id, {
        slides_url: safePublicResourceUrl(parsed.data.slides_url)!,
        slides_type: 'url',
        storage_path: null,
        slides_uploaded_at: now(),
        status: slidesUpdateAccess.talk.status === 'accepted' ? 'slides_received' : slidesUpdateAccess.talk.status,
      });

      return c.json(talk);
    }

    const followUpTalk = activeLink.purpose === 'archive_materials_follow_up' && activeLink.talk_id
      ? await getTalkById(activeLink.talk_id)
      : undefined;
    const followUpLinkError = archiveMaterialsFollowUpLinkError(activeLink, followUpTalk, eventId);

    if (followUpLinkError) {
      return c.json({ error: followUpLinkError.error }, followUpLinkError.status);
    }

    let claimId: string | null = null;

    try {
      const claim = await claimSpeakerIntakeLink(eventId, token);

      claimId = claim.claimId;
      let talk: Talk;
      let createdTalk = false;

      if (activeLink.purpose === 'archive_materials_follow_up') {
        const parsed = archiveMaterialsFollowUpSubmissionSchema.safeParse(body);

        if (!parsed.success) {
          return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the requested archive details' }, 400);
        }

        const requestedFields = new Set(activeLink.requested_fields ?? []);

        if (requestedFields.size === 0) return c.json({ error: 'This archive update link is invalid.' }, 410);
        const suppliedFields = Object.keys(body);
        const unexpectedField = suppliedFields.find((field) => !requestedFields.has(field as ArchiveMaterialField));

        if (unexpectedField) return c.json({ error: 'This link can only update the details requested by the organizer.' }, 400);
        const missingField = [...requestedFields].find((field) => parsed.data[field] === undefined);

        if (missingField) return c.json({ error: 'Complete every requested detail before submitting.' }, 400);

        const updates: Partial<Talk> = {};

        if (requestedFields.has('abstract')) updates.abstract = parsed.data.abstract!;
        if (requestedFields.has('bio')) updates.bio = parsed.data.bio!;
        if (requestedFields.has('slides_url')) {
          updates.slides_url = safePublicResourceUrl(parsed.data.slides_url)!;
          updates.slides_type = 'url';
          updates.storage_path = null;
          updates.slides_uploaded_at = now();
        }
        talk = await updateTalk(followUpTalk!.id, updates);
      } else if (selectedSpeakerLink) {
        const parsed = selectedSpeakerDetailsSchema.safeParse(body);

        if (!parsed.success) {
          return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the presenter details' }, 400);
        }

        const result = await createSelectedSpeakerTalkForEvent(
          eventId,
          selectedSubmission!,
          parsed.data,
          normalizeArchiveItemKind(activeLink.kind),
        );

        talk = result.talk;
        createdTalk = true;
      } else {
        const parsed = speakerBackfillDetailsSchema.safeParse(body);

        if (!parsed.success) {
          return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the archive item details' }, 400);
        }

        if (!activeLink.speaker_name || !activeLink.speaker_email || !activeLink.talk_title?.trim()) {
          return c.json({ error: 'This archive request link cannot verify the invited presentation. Ask an organizer to issue a new link.' }, 410);
        }

        const result = await createBackfilledTalkForEvent(eventId, {
          ...parsed.data,
          kind: normalizeArchiveItemKind(activeLink.kind),
          speaker_name: activeLink.speaker_name,
          speaker_email: activeLink.speaker_email,
          title: activeLink.talk_title,
        });

        talk = result.talk;
        createdTalk = true;
      }

      try {
        await consumeSpeakerIntakeLink(eventId, token, talk.id, claimId);
      } catch (error) {
        if (createdTalk) await deleteTalk(talk.id);

        throw error;
      }
      claimId = null;
      if (selectedSubmission) {
        await updateSpeakerSubmission(selectedSubmission.id, {
          selected_talk_id: talk.id,
        });
      }

      return c.json(talk, 201);
    } catch (error) {
      await releaseSpeakerIntakeLinkClaim(eventId, token, claimId);
      const message = error instanceof Error ? error.message : 'Failed to submit archive item details';
      const status = message.includes('already been submitted') || message.includes('already exists')
        ? 409
        : message.includes('already been used') || message.includes('expired')
          ? 410
          : message.includes('already being submitted')
            ? 409
          : 400;

      return c.json({
        error: status === 400 ? 'Unable to submit archive item details. Please check the form and try again.' : message,
      }, status);
    }
  } finally {
    releaseSubmissionLock();
  }
});

app.post('/api/events/:eventId/talks', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const body = await c.req.json().catch(() => ({}));
  const parsed = adminCreateTalkSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the archive item details' }, 400);
  }

  try {
    const { talk: updatedTalk, speakerCreated } = await createBackfilledTalkForEvent(eventId, parsed.data);

    await auditAdminAction(c, {
      action: 'talk.manual.create',
      targetType: 'talk',
      targetId: updatedTalk.id,
      metadata: {
        event_id: eventId,
        kind: normalizeArchiveItemKind(updatedTalk.kind),
        status: updatedTalk.status,
        speaker_email: updatedTalk.speaker_email,
        speaker_allowlist_created: speakerCreated,
        slides_url_present: Boolean(updatedTalk.slides_url),
      },
    });

    return c.json(updatedTalk, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to add archive item';

    return c.json({
      error: message,
    }, message.includes('already been submitted') || message.includes('already exists') ? 409 : 400);
  }
});

app.get('/api/events/:eventId/speakers', async (c) => {
  return c.json(await getSpeakersByEvent(c.req.param('eventId')));
});

app.get('/api/attendance/monthly', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const [events, csvImports] = await Promise.all([
    getAllEvents(c),
    getAttendanceImports(),
  ]);
  const nativeEvents = events.filter((event) => eventHasFinalNativeAttendance(event));
  const nativeSources = await getRegistrationAttendanceSources(
    nativeEvents.map((event) => event.id),
    c,
  );
  const nativeEventById = new Map(nativeEvents.map((event) => [event.id, event]));
  const nativeEventIds = new Set(nativeSources.map((source) => source.event_id));
  const nativeImports = nativeSources.flatMap((source) => {
    const event = nativeEventById.get(source.event_id);

    return event
      ? [attendanceImportFromRegistrationSource(source, attendanceMonthForEvent(event))]
      : [];
  });
  const imports = [
    ...csvImports.filter((attendanceImport) => !nativeEventIds.has(attendanceImport.event_id)),
    ...nativeImports,
  ];
  const ledger = buildAttendanceLedger(events, imports);
  const redactLedgerMonth = (month: typeof ledger[number]) => ({
    ...month,
    events: month.events.map((eventItem) => ({
      ...eventItem,
      // The overview is a summary surface. Raw attendee rows remain available
      // only through the event-scoped attendance workflow.
      import: eventItem.import ? { ...eventItem.import, records: [] } : null,
    })),
  });
  const insights = buildAttendanceInsights(ledger);

  return c.json({
    ledger: ledger.map(redactLedgerMonth),
    insights: {
      ...insights,
      best_month: insights.best_month ? redactLedgerMonth(insights.best_month) : null,
      weakest_month: insights.weakest_month ? redactLedgerMonth(insights.weakest_month) : null,
    },
  });
});

app.get('/api/events/:eventId/attendance', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const nativeSource = eventUsesNativeAttendance(event)
    ? (await getRegistrationAttendanceSources([event.id], c))[0]
    : undefined;

  if (nativeSource) {
    const registrationAttendance = attendanceImportFromRegistrationSource(
      nativeSource,
      attendanceMonthForEvent(event),
    );

    return c.json({
      event,
      import: registrationAttendance,
      summary: buildAttendanceSummary(registrationAttendance),
      source: 'native_registration' as const,
      upload_available: false,
      upload_unavailable_reason: null,
      upload_unlocks_at: null,
    });
  }

  const attendanceImport = await getLatestAttendanceImport(eventId);
  const uploadWindow = attendanceUploadWindowForEvent(event);

  return c.json({
    event,
    import: attendanceImport,
    summary: buildAttendanceSummary(attendanceImport),
    source: 'luma_csv' as const,
    upload_available: uploadWindow.available,
    upload_unavailable_reason: uploadWindow.reason,
    upload_unlocks_at: uploadWindow.unlocks_at,
  });
});

app.post('/api/events/:eventId/attendance/import', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  const uploadWindow = attendanceUploadWindowForEvent(event);

  if (!uploadWindow.available) {
    return c.json({
      error: uploadWindow.reason ?? 'Attendance CSV upload is not open for this meetup month.',
      upload_available: false,
      upload_unlocks_at: uploadWindow.unlocks_at,
    }, 403);
  }

  const body = await c.req.json().catch(() => ({}));
  const csv = typeof body.csv === 'string' ? body.csv : '';
  const csvSizeBytes = new TextEncoder().encode(csv).byteLength;

  if (!csv.trim()) {
    return c.json({ error: 'csv is required' }, 400);
  }

  if (csvSizeBytes > ATTENDANCE_CSV_MAX_BYTES) {
    return c.json({ error: 'CSV must be 2MB or smaller' }, 413);
  }

  try {
    const attendanceImport = await replaceAttendanceImportFromCsv(
      eventId,
      csv,
      typeof body.source_filename === 'string' ? body.source_filename : null,
      attendanceMonthForEvent(event),
    );
    const summary = buildAttendanceSummary(attendanceImport);

    await auditAdminAction(c, {
      action: 'attendance.csv.import',
      targetType: 'event',
      targetId: eventId,
      metadata: {
        source_filename: attendanceImport.source_filename,
        attendance_month: attendanceImport.attendance_month,
        rows: attendanceImport.records.length,
        checked_in: summary.checked_in,
      },
    });

    return c.json({
      event,
      import: attendanceImport,
      summary,
      upload_available: uploadWindow.available,
      upload_unavailable_reason: uploadWindow.reason,
      upload_unlocks_at: uploadWindow.unlocks_at,
    }, 201);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Unable to import attendance CSV' }, 400);
  }
});

app.delete('/api/events/:eventId/attendance', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const eventId = c.req.param('eventId');
  const event = await getEventById(eventId, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  await removeAttendanceImport(eventId);
  const uploadWindow = attendanceUploadWindowForEvent(event);

  await auditAdminAction(c, {
    action: 'attendance.csv.remove',
    targetType: 'event',
    targetId: eventId,
    metadata: { event_name: event.name },
  });

  return c.json({
    event,
    import: null,
    summary: buildAttendanceSummary(null),
    upload_available: uploadWindow.available,
    upload_unavailable_reason: uploadWindow.reason,
    upload_unlocks_at: uploadWindow.unlocks_at,
  });
});

app.post('/api/events/:eventId/speakers', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const body = await c.req.json();
  const { email, name } = body;

  if (!email || !name) {
    return c.json({ error: 'email and name are required' }, 400);
  }

  try {
    const speaker = await addSpeaker({
      event_id: c.req.param('eventId'),
      email,
      name,
    });

    await auditAdminAction(c, {
      action: 'speaker.allowlist.add',
      targetType: 'event_speaker',
      targetId: speaker.id,
      metadata: { event_id: c.req.param('eventId'), email: speaker.email },
    });

    return c.json(speaker, 201);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Failed to add speaker' }, 400);
  }
});

app.delete('/api/events/:eventId/speakers/:speakerId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  try {
    const speakerId = c.req.param('speakerId');

    await removeSpeaker(speakerId);
    await auditAdminAction(c, {
      action: 'speaker.allowlist.remove',
      targetType: 'event_speaker',
      targetId: speakerId,
      metadata: { event_id: c.req.param('eventId') },
    });

    return c.json({ ok: true });
  } catch (error) {
    return internalErrorResponse(c, 'event_speaker_remove_failed', error, 'Unable to remove the speaker.');
  }
});

app.post('/api/events/:eventId/validate-speaker', async (c) => {
  const { email } = await c.req.json();

  if (!email) {
    return c.json({ error: 'Email is required' }, 400);
  }

  const speaker = await getSpeakerByEmail(c.req.param('eventId'), String(email).trim());

  return c.json({
    valid: Boolean(speaker),
    speaker: speaker ?? undefined,
  });
});

app.get('/api/talks', async (c) => {
  const eventId = c.req.query('eventId');
  const talks = await getAllTalks();

  return c.json(eventId ? talks.filter((talk) => talk.event_id === eventId) : talks);
});

app.patch('/api/talks/:talkId', async (c) => {
  const body = await c.req.json();
  const updates: Record<string, unknown> = {};
  const talkId = c.req.param('talkId');
  const requestedStatus = typeof body.status === 'string' ? body.status : null;
  let previousStatus: TalkStatus | null = null;

  if (requestedStatus) {
    const adminError = await requireAdmin(c);

    if (adminError) return adminError;

    if (!['accepted', 'rejected', 'slides_received', 'published'].includes(requestedStatus)) {
      return c.json({ error: 'Unsupported talk status' }, 400);
    }

    const existingTalk = await getTalkById(talkId);

    if (!existingTalk) return c.json({ error: 'Talk not found' }, 404);
    previousStatus = existingTalk.status;

    if (existingTalk.status === 'published' && requestedStatus !== 'published') {
      if (!['accepted', 'slides_received'].includes(requestedStatus)) {
        return c.json({ error: 'Published archive items can only be restored to a ready state' }, 400);
      }

      const ownerError = await requireAdmin(c, ['owner']);

      if (ownerError) return ownerError;
    }

    updates.status = requestedStatus;
  }

  if (body.slides_url) {
    const normalizedSlidesUrl = typeof body.slides_url === 'string'
      ? safePublicResourceUrl(body.slides_url)
      : null;

    if (!normalizedSlidesUrl) {
      return c.json({ error: 'Resource URL must be a secure public HTTPS URL' }, 400);
    }

    updates.slides_url = normalizedSlidesUrl;
    updates.slides_type = 'url';
    updates.storage_path = null;
    updates.slides_uploaded_at = now();
    if (!requestedStatus) {
      const existingTalk = await getTalkById(talkId);

      if (!existingTalk) return c.json({ error: 'Talk not found' }, 404);
      if (!['accepted', 'slides_received', 'published'].includes(existingTalk.status)) {
        return c.json({ error: 'Slides can only be updated for accepted or published talks' }, 400);
      }
      updates.status = existingTalk.status === 'published' ? 'published' : 'slides_received';
    }
  }

  if (Object.keys(updates).length === 0) {
    return c.json({ error: 'No supported talk updates provided' }, 400);
  }

  try {
    const updatedTalk = await updateTalk(talkId, updates);

    if (body.status) {
      await auditAdminAction(c, {
        action: previousStatus === 'published' && requestedStatus !== 'published'
          ? 'talk.status.unpublish'
          : 'talk.status.update',
        targetType: 'talk',
        targetId: talkId,
        metadata: { status: updatedTalk.status, event_id: updatedTalk.event_id },
      });
    }

    return c.json(updatedTalk);
  } catch (error) {
    return internalErrorResponse(c, 'talk_update_failed', error, 'Unable to update the archive item.');
  }
});

app.post('/api/talks/:talkId/reminder', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const talk = await getTalkById(c.req.param('talkId'));

  if (!talk) {
    return c.json({ error: 'Talk not found' }, 404);
  }

  if (talk.status !== 'accepted' || talk.slides_uploaded_at) {
    return c.json({ error: 'Only accepted talks without slides can receive reminders' }, 400);
  }

  const updatedTalk = await updateTalk(talk.id, {
    reminder_sent_count: talk.reminder_sent_count + 1,
    last_reminder_sent_at: now(),
  });

  await auditAdminAction(c, {
    action: 'talk.slides.reminder',
    targetType: 'talk',
    targetId: talk.id,
    metadata: { event_id: talk.event_id, reminder_sent_count: updatedTalk.reminder_sent_count },
  });

  return c.json(updatedTalk);
});

app.post('/api/cfp', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = speakerSubmissionCreateSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Check the presentation proposal' }, 400);
  }

  const turnstileError = await requirePublicTurnstile(c, {
    token: parsed.data.turnstile_token,
    submittedAction: parsed.data.turnstile_action,
    expectedAction: CFP_SUBMISSION_TURNSTILE_ACTION,
  });

  if (turnstileError) return turnstileError;

  const rateLimitError = await enforcePublicRateLimit(c, {
    action: `cfp_submission:${parsed.data.event_id}`,
    clientKey: publicClientKey(c),
    maxAttempts: 5,
    windowSeconds: 60 * 60,
  }, 'This device has sent several proposals. Please try again later.');

  if (rateLimitError) return rateLimitError;

  const event = await getEventById(parsed.data.event_id, c);

  if (!event) {
    return c.json({ error: 'Event not found' }, 404);
  }

  if (event.status !== 'cfp_open') {
    return c.json({ error: 'CFP is not open for this event' }, 400);
  }

  if (!canOpenCfpForEvent(event)) {
    return c.json({ error: 'CFP is unavailable for this event' }, 400);
  }

  if (!allowedCfpKinds(event.cfp_allowed_kinds).includes(parsed.data.kind)) {
    return c.json({ error: 'This presentation format is no longer accepted for this event.' }, 400);
  }

  const emailAssessment = await assessPublicSubmissionEmail(c, parsed.data.speaker_email);

  if (emailAssessment.status === 'invalid') {
    return c.json(publicEmailErrorPayload(emailAssessment), 422);
  }

  try {
    await createSpeakerSubmission({
      event_id: parsed.data.event_id,
      kind: parsed.data.kind,
      speaker_name: parsed.data.speaker_name,
      speaker_email: parsed.data.speaker_email,
      github_username: parsed.data.github_username || null,
      title: parsed.data.title,
      topic: parsed.data.topic || 'General',
      abstract: parsed.data.abstract || null,
      bio: parsed.data.bio || null,
      resource_url: safePublicResourceUrl(parsed.data.resource_url) || null,
    });

    return c.json({
      accepted: true,
      message: 'If this proposal is eligible, it has been added for organizer review.',
    }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to submit presentation proposal';

    if (message.includes('already been submitted')) {
      return c.json({
        accepted: true,
        message: 'If this proposal is eligible, it has been added for organizer review.',
      }, 202);
    }

    return c.json({ error: 'The proposal could not be submitted. Please check the form and try again.' }, 400);
  }
});

async function expireQuizSessionIfNeeded(session: QuizSession, c: Context) {
  if (session.purpose === 'system_design_learning' || session.status === 'finished' || !session.expires_at || new Date(session.expires_at).getTime() > Date.now()) {
    return session;
  }

  return updateQuizSession(session.id, {
    status: 'finished',
    question_phase: null,
    finished_at: new Date().toISOString(),
  });
}

function eventEndOfDayMs(event: Pick<Event, 'event_date' | 'end_date' | 'timezone'>): number {
  const timezone = event.timezone || 'Africa/Accra';
  const raw = event.end_date || event.event_date;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const parts = dateOnly ? { year: dateOnly[1]!, month: dateOnly[2]!, day: dateOnly[3]! } : new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(raw)).reduce<Record<string, string>>((result, part) => {
    result[part.type] = part.value;

    return result;
  }, {});
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day) + 1;
  let utc = Date.UTC(year, month - 1, day, 0, 0, 0);
  // Convert the following local midnight to UTC without assuming a fixed offset.
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utc)).reduce<Record<string, string>>((result, part) => {
    result[part.type] = part.value;

    return result;
  }, {});
  const offset = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), Number(local.hour), Number(local.minute), Number(local.second)) - utc;

  utc -= offset;

  return utc;
}

function eventDayLabel(event: Pick<Event, 'event_date' | 'end_date' | 'timezone'>): string {
  return new Intl.DateTimeFormat('en-GH', {
    dateStyle: 'long',
    timeZone: event.timezone || 'Africa/Accra',
  }).format(new Date(event.end_date || event.event_date));
}

function isSystemDesignArchived(event: Pick<Event, 'event_date' | 'end_date' | 'timezone'>, nowMs = Date.now()): boolean {
  return nowMs >= eventEndOfDayMs(event);
}

function systemDesignMutationError(event: Event, session?: QuizSession): string | null {
  if (isSystemDesignArchived(event)) return 'This System Design session is archived after the event day and is now read-only.';

  return null;
}

function isSystemDesignLearningSession(session: QuizSession | undefined): session is QuizSession {
  return session?.purpose === 'system_design_learning';
}

app.get('/api/quiz/sessions', async (c) => {
  const eventId = c.req.query('eventId');
  const purpose = c.req.query('purpose');
  const sessions = eventId ? await getQuizSessionsByEvent(eventId) : await getAllQuizSessions();

  if (purpose !== 'system_design_learning') {
    return c.json({ error: 'Only System Design learning-room sessions are available.' }, 404);
  }

  return c.json(sessions.filter((session) => session.purpose === 'system_design_learning'));
});

app.post('/api/quiz/sessions', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const { event_id, purpose } = await c.req.json();

  if (!event_id) {
    return c.json({ error: 'event_id is required' }, 400);
  }
  const event = await getEventById(String(event_id), c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  if (purpose !== 'system_design_learning') {
    return c.json({ error: 'Only System Design learning-room sessions can be created.' }, 422);
  }

  const systemDesignSource = findSystemDesignSource(event.schedule ?? []);

  if (!systemDesignSource) {
    return c.json({ error: 'Add the related System Design prompt link before creating the learning room.' }, 422);
  }
  if (isSystemDesignArchived(event)) {
    return c.json({ error: 'This System Design session is archived after the event day and is now read-only.' }, 409);
  }
  const session = await createQuizSession({
    event_id,
    expires_at: null,
    purpose: 'system_design_learning',
  });

  await auditAdminAction(c, {
    action: 'quiz.session.create',
    targetType: 'quiz_session',
    targetId: session.id,
    metadata: { event_id },
  });

  return c.json(session, 201);
});

app.get('/api/quiz/sessions/:sessionId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const existing = await getQuizSessionById(c.req.param('sessionId'));

  if (!isSystemDesignLearningSession(existing)) {
    return c.json({ error: 'System Design learning room not found.' }, 404);
  }

  if (existing.question_phase === 'presenting') {
    await advanceQuizSessionState(existing.id);
  }
  const current = await getQuizSessionById(c.req.param('sessionId'));
  const session = current ? await expireQuizSessionIfNeeded(current, c) : undefined;

  if (!isSystemDesignLearningSession(session)) return c.json({ error: 'System Design learning room not found.' }, 404);
  const questions = await getQuestionsBySession(session.id);
  const participants = await getQuizParticipantsBySession(session.id);
  const event = session.purpose === 'system_design_learning'
    ? await getEventById(session.event_id, c)
    : null;

  return c.json({
    ...session,
    session,
    questions,
    participantCount: participants.length,
    system_design_archived: Boolean(event && isSystemDesignArchived(event)),
  });
});

app.patch('/api/quiz/sessions/:sessionId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  try {
    const sessionId = c.req.param('sessionId');
    const existingSession = await getQuizSessionById(sessionId);

    if (!isSystemDesignLearningSession(existingSession)) {
      return c.json({ error: 'System Design learning room not found.' }, 404);
    }

    const event = await getEventById(existingSession.event_id, c);

    if (!event || isSystemDesignArchived(event)) return c.json({ error: 'This System Design session is archived and read-only.' }, 409);
    const parsed = quizSessionUpdateSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid quiz session update.' }, 400);
    }
    const session = await updateQuizSession(sessionId, parsed.data);

    await auditAdminAction(c, {
      action: 'quiz.session.update',
      targetType: 'quiz_session',
      targetId: sessionId,
      metadata: { changed_fields: Object.keys(parsed.data).sort(), status: session.status },
    });

    return c.json(session);
  } catch (error) {
    return internalErrorResponse(c, 'quiz_session_update_failed', error, 'Unable to update the quiz session.');
  }
});

app.post('/api/quiz/sessions/:sessionId/presentation', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const session = await getQuizSessionById(c.req.param('sessionId'));

  if (!session) return c.json({ error: 'Session not found' }, 404);
  if (session.purpose !== 'system_design_learning') {
    return c.json({ error: 'Only System Design learning rooms can use this presentation flow.' }, 409);
  }

  const event = await getEventById(session.event_id, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  if (isSystemDesignArchived(event)) return c.json({ error: 'This System Design session is archived and can no longer be presented.' }, 409);

  const questions = await getQuestionsBySession(session.id);

  if (questions.length === 0) {
    return c.json({ error: 'Add at least one reviewed question before opening the presentation view.' }, 409);
  }

  if (session.status === 'waiting' || session.status === 'active') {
    return c.json(session);
  }

  const prepared = await prepareSystemDesignPresentationRun(session, questions);

  await auditAdminAction(c, {
    action: 'system_design.learning_room.open_presentation',
    targetType: 'quiz_session',
    targetId: session.id,
    metadata: { removed_participant_count: prepared.removedParticipants, removed_response_count: prepared.removedResponses },
  });

  return c.json(prepared.session);
});

app.post('/api/quiz/sessions/:sessionId/release', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const existing = await getQuizSessionById(c.req.param('sessionId'));

  if (!isSystemDesignLearningSession(existing)) return c.json({ error: 'System Design learning room not found.' }, 404);
  const session = await expireQuizSessionIfNeeded(existing, c);

  const event = await getEventById(session.event_id, c);

  if (!event || isSystemDesignArchived(event)) return c.json({ error: 'This System Design session is archived and can no longer be presented.' }, 409);
  if (session.status === 'finished') return c.json({ error: 'This live session has ended.' }, 409);

  try {
    const hostedSession = await presentNextSystemDesignQuestion(session.id);

    if (hostedSession) {
      const latestQuestionId = hostedSession.released_question_ids?.at(-1) ?? null;

      await auditAdminAction(c, {
        action: 'quiz.question.present', targetType: 'quiz_session', targetId: session.id,
        metadata: { question_id: latestQuestionId, released_count: hostedSession.released_question_ids?.length ?? 0 },
      });

      return c.json(hostedSession);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '';

    if (message.includes('all_questions_released')) {
      return c.json({ error: 'All prepared questions have been released.' }, 409);
    }
    if (message.includes('session_finished')) {
      return c.json({ error: 'This live session has ended.' }, 409);
    }

    throw error;
  }

  const questions = await getQuestionsBySession(session.id);
  const releasedQuestionIds = session.released_question_ids ?? [];
  const question = nextUnreleasedLearningQuestion(questions, [...releasedQuestionIds, ...(session.skipped_question_ids ?? [])]);

  if (!question) return c.json({ error: 'All prepared questions have been released.' }, 409);

  const updated = await updateQuizSession(session.id, {
    status: 'active',
    current_question_index: question.order_index,
    question_phase: 'presenting',
    question_started_at: new Date(Date.now() + (SYSTEM_DESIGN_ANSWER_START_DELAY_SECONDS * 1000)).toISOString(),
    phase_started_at: new Date().toISOString(),
    started_at: session.started_at ?? new Date().toISOString(),
    released_question_ids: [...releasedQuestionIds, question.id],
  });

  await auditAdminAction(c, {
    action: 'quiz.question.present', targetType: 'quiz_session', targetId: session.id,
    metadata: { question_id: question.id, released_count: updated.released_question_ids?.length ?? 0 },
  });

  return c.json(updated);
});

app.post('/api/quiz/sessions/:sessionId/skip', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;
  const session = await getQuizSessionById(c.req.param('sessionId'));

  if (!session || session.purpose !== 'system_design_learning') return c.json({ error: 'System Design learning room not found.' }, 404);
  const event = await getEventById(session.event_id, c);

  if (!event || isSystemDesignArchived(event)) return c.json({ error: 'This System Design session is no longer live.' }, 409);
  const questions = await getQuestionsBySession(session.id);

  try {
    const skipped = await skipSystemDesignQuestion(session, questions);

    if (!isSupabaseRuntimeEnabled(c)) await rebuildSystemDesignScores(session.id, questions);
    await auditAdminAction(c, { action: 'system_design.learning_room.skip_question', targetType: 'quiz_session', targetId: session.id, metadata: { question_index: session.current_question_index } });

    return c.json(skipped);
  } catch (error) {
    return c.json({ error: 'There is no active question to skip.' }, 409);
  }
});

app.post('/api/quiz/sessions/:sessionId/reopen-skipped/:questionId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;
  const session = await getQuizSessionById(c.req.param('sessionId'));

  if (!session || session.purpose !== 'system_design_learning') return c.json({ error: 'System Design learning room not found.' }, 404);
  const event = await getEventById(session.event_id, c);

  if (!event || isSystemDesignArchived(event)) return c.json({ error: 'This System Design session is no longer live.' }, 409);
  const question = await getQuestionById(c.req.param('questionId'));

  if (!question || question.quiz_session_id !== session.id) return c.json({ error: 'Question not found.' }, 404);
  try {
    const reopened = await reopenSystemDesignQuestion(session, question);

    await auditAdminAction(c, { action: 'system_design.learning_room.reopen_skipped_question', targetType: 'quiz_session', targetId: session.id, metadata: { question_id: question.id } });

    return c.json(reopened);
  } catch {
    return c.json({ error: 'Only a skipped question can be reopened.' }, 409);
  }
});

app.post('/api/quiz/sessions/:sessionId/reveal', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;
  const existing = await getQuizSessionById(c.req.param('sessionId'));

  if (!isSystemDesignLearningSession(existing)) return c.json({ error: 'System Design learning room not found.' }, 404);
  const session = await expireQuizSessionIfNeeded(existing, c);

  const event = await getEventById(session.event_id, c);

  if (!event || isSystemDesignArchived(event)) return c.json({ error: 'This System Design session is archived and can no longer be presented.' }, 409);
  if (session.status !== 'active' || session.question_phase !== 'answering') {
    return c.json({ error: 'There is no question ready to reveal.' }, 409);
  }
  try {
    const hostedSession = await revealSystemDesignQuestion(session.id);

    if (hostedSession) return c.json(hostedSession);
  } catch (error) {
    if (error instanceof Error && error.message.includes('question_not_ready_to_reveal')) {
      return c.json({ error: 'There is no question ready to reveal.' }, 409);
    }

    throw error;
  }

  return c.json(await updateQuizSession(session.id, { question_phase: 'revealing', phase_started_at: new Date().toISOString() }));
});

app.post('/api/quiz/questions', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const body = await c.req.json();
  const { quiz_session_id, question_text, explanation, options, correct_index, order_index, time_limit_seconds, points } = body;

  if (!quiz_session_id || !question_text || !Array.isArray(options) || correct_index === undefined || order_index === undefined) {
    return c.json({ error: 'quiz_session_id, question_text, options, correct_index, and order_index are required' }, 400);
  }

  const targetSession = await getQuizSessionById(String(quiz_session_id));

  if (!isSystemDesignLearningSession(targetSession)) return c.json({ error: 'System Design learning room not found.' }, 404);
  const event = await getEventById(targetSession.event_id, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  const mutationError = systemDesignMutationError(event, targetSession);

  if (mutationError) return c.json({ error: mutationError }, 409);
  const explanationRequired = true;
  const validationError = validateQuestionPayload(
    question_text,
    options,
    Number(correct_index),
    explanation,
    explanationRequired,
  );

  if (validationError) {
    return c.json({ error: validationError }, 400);
  }

  const question = await createQuestion({
    quiz_session_id,
    question_text: String(question_text).trim(),
    options: options.map((option) => String(option).trim()),
    correct_index: Number(correct_index),
    order_index,
    time_limit_seconds,
    points,
    explanation: explanation === undefined ? null : String(explanation).trim(),
    authoring_source: 'manual',
    difficulty: body.difficulty === 'foundational' || body.difficulty === 'advanced' ? body.difficulty : 'intermediate',
    category: typeof body.category === 'string' ? body.category.trim().slice(0, 80) || null : null,
  });

  await auditAdminAction(c, {
    action: 'quiz.question.create',
    targetType: 'quiz_question',
    targetId: question.id,
    metadata: { quiz_session_id: question.quiz_session_id, order_index: question.order_index },
  });

  return c.json(question, 201);
});

app.patch('/api/quiz/questions/:questionId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  try {
    const questionId = c.req.param('questionId');
    const existingQuestion = await getQuestionById(questionId);

    if (!existingQuestion) {
      return c.json({ error: 'Question not found' }, 404);
    }

    const body = await c.req.json();
    const updates: Partial<Omit<Question, 'id' | 'created_at'>> = {};
    const targetSession = await getQuizSessionById(existingQuestion.quiz_session_id);

    if (!isSystemDesignLearningSession(targetSession)) return c.json({ error: 'System Design learning room not found.' }, 404);
    const event = await getEventById(targetSession.event_id, c);

    if (!event) return c.json({ error: 'Event not found' }, 404);
    const mutationError = systemDesignMutationError(event, targetSession);

    if (mutationError) return c.json({ error: mutationError }, 409);
    const explanationRequired = true;

    if (body.quiz_session_id !== undefined && String(body.quiz_session_id) !== existingQuestion.quiz_session_id) {
      return c.json({ error: 'Questions stay in their System Design learning room.' }, 400);
    }
    if (body.question_text !== undefined) updates.question_text = String(body.question_text).trim();
    if (body.options !== undefined) {
      if (!Array.isArray(body.options)) {
        return c.json({ error: 'options must be an array of 4 answers' }, 400);
      }
      updates.options = body.options.map((option: unknown) => String(option).trim());
    }
    if (body.correct_index !== undefined) updates.correct_index = Number(body.correct_index);
    if (body.order_index !== undefined) updates.order_index = Number(body.order_index);
    if (body.time_limit_seconds !== undefined) {
      const timeLimitSeconds = Number(body.time_limit_seconds);

      if (!Number.isInteger(timeLimitSeconds) || timeLimitSeconds < 5 || timeLimitSeconds > 300) {
        return c.json({ error: 'time_limit_seconds must be a whole number between 5 and 300' }, 400);
      }
      if (targetSession?.status === 'active') {
        return c.json({ error: 'Question timers cannot be changed after the presentation starts.' }, 409);
      }
      updates.time_limit_seconds = timeLimitSeconds;
    }
    if (body.points !== undefined) updates.points = Number(body.points);
    if (body.explanation !== undefined) updates.explanation = String(body.explanation).trim();
    if (body.difficulty !== undefined) {
      if (!['foundational', 'intermediate', 'advanced'].includes(body.difficulty)) return c.json({ error: 'difficulty must be foundational, intermediate, or advanced' }, 400);
      updates.difficulty = body.difficulty;
    }
    if (body.category !== undefined) updates.category = String(body.category).trim().slice(0, 80) || null;

    if (body.question_text !== undefined || body.options !== undefined || body.correct_index !== undefined || body.explanation !== undefined) {
      const validationError = validateQuestionPayload(
        updates.question_text ?? existingQuestion.question_text,
        updates.options ?? existingQuestion.options,
        updates.correct_index ?? existingQuestion.correct_index,
        updates.explanation ?? existingQuestion.explanation,
        explanationRequired,
      );

      if (validationError) {
        return c.json({ error: validationError }, 400);
      }
    }

    const question = await updateQuestion(questionId, updates);

    await auditAdminAction(c, {
      action: 'quiz.question.update',
      targetType: 'quiz_question',
      targetId: questionId,
      metadata: { quiz_session_id: question.quiz_session_id, changed_fields: Object.keys(updates).sort() },
    });

    return c.json(question);
  } catch (error) {
    return internalErrorResponse(c, 'quiz_question_update_failed', error, 'Unable to update the quiz question.');
  }
});

app.delete('/api/quiz/questions/:questionId', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  try {
    const questionId = c.req.param('questionId');
    const existingQuestion = await getQuestionById(questionId);

    if (!existingQuestion) return c.json({ error: 'Question not found' }, 404);
    const targetSession = await getQuizSessionById(existingQuestion.quiz_session_id);

    if (!isSystemDesignLearningSession(targetSession)) return c.json({ error: 'System Design learning room not found.' }, 404);
    const event = await getEventById(targetSession.event_id, c);

    if (!event) return c.json({ error: 'Event not found' }, 404);
    const mutationError = systemDesignMutationError(event, targetSession);

    if (mutationError) return c.json({ error: mutationError }, 409);
    await deleteQuestion(questionId);
    await auditAdminAction(c, {
      action: 'quiz.question.delete',
      targetType: 'quiz_question',
      targetId: questionId,
      metadata: { quiz_session_id: existingQuestion?.quiz_session_id ?? null },
    });

    return c.json({ ok: true });
  } catch (error) {
    return internalErrorResponse(c, 'quiz_question_delete_failed', error, 'Unable to remove the quiz question.');
  }
});

app.post('/api/quiz/questions/reorder', async (c) => {
  const adminError = await requireAdmin(c);

  if (adminError) return adminError;

  const { session_id, question_ids } = await c.req.json();

  if (!session_id || !Array.isArray(question_ids)) {
    return c.json({ error: 'session_id and question_ids are required' }, 400);
  }
  const targetSession = await getQuizSessionById(String(session_id));

  if (!isSystemDesignLearningSession(targetSession)) return c.json({ error: 'System Design learning room not found.' }, 404);
  const event = await getEventById(targetSession.event_id, c);

  if (!event) return c.json({ error: 'Event not found' }, 404);
  const mutationError = systemDesignMutationError(event, targetSession);

  if (mutationError) return c.json({ error: mutationError }, 409);
  await reorderQuestions(session_id, question_ids);
  await auditAdminAction(c, {
    action: 'quiz.question.reorder',
    targetType: 'quiz_session',
    targetId: String(session_id),
    metadata: { question_count: question_ids.length },
  });

  return c.json({ ok: true });
});

app.post('/api/quiz/join', async (c) => {
  const parsed = quizJoinSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: 'A valid join code and device are required' }, 400);
  }
  const { join_code, device_id } = parsed.data;

  const clientRateLimitError = await enforcePublicRateLimit(c, {
    action: 'quiz_join_client',
    clientKey: publicClientKey(c),
    maxAttempts: 240,
    windowSeconds: 60,
  }, 'Too many room joins were attempted from this network. Please wait a moment.');

  if (clientRateLimitError) return clientRateLimitError;

  const deviceRateLimitError = await enforcePublicRateLimit(c, {
    action: 'quiz_join_device',
    clientKey: `${device_id}:${join_code}`,
    maxAttempts: 12,
    windowSeconds: 60,
  }, 'Too many room joins were attempted from this device. Please wait a moment.');

  if (deviceRateLimitError) return deviceRateLimitError;

  const foundSession = await getQuizSessionByCode(join_code);
  const session = foundSession ? await expireQuizSessionIfNeeded(foundSession, c) : undefined;

  if (!isSystemDesignLearningSession(session)) return c.json({ error: 'Invalid System Design learning-room code' }, 404);

  if (session.status === 'finished') {
    return c.json({ error: 'This quiz has already finished' }, 400);
  }

  let user = await getUserByDeviceId(device_id);
  const existingParticipant = user
    ? await getQuizParticipantBySessionAndUser(session.id, user.id)
    : undefined;

  if (existingParticipant && user) {
    return c.json({
      session_id: session.id,
      user_id: user.id,
      participant_id: existingParticipant.id,
      purpose: 'system_design_learning',
      display_name: existingParticipant.nickname_used,
      avatar_seed: existingParticipant.id,
    });
  }

  const participants = await getQuizParticipantsBySession(session.id);
  let participantNickname = generateParticipantAlias(participants.map((participant) => participant.nickname_used));

  if (!user) {
    user = await createUser({ device_id, nickname: participantNickname });
  }

  let participant: QuizParticipant | undefined;

  const maxAliasAttempts = 8;

  for (let attempt = 0; attempt < maxAliasAttempts; attempt += 1) {
    try {
      participant = await createQuizParticipant({
        quiz_session_id: session.id,
        user_id: user.id,
        nickname_used: participantNickname,
      }, { enforceUniqueName: true });
      break;
    } catch (error) {
      if (!(error instanceof QuizParticipantNicknameTakenError)) throw error;
      const latestParticipants = await getQuizParticipantsBySession(session.id);

      participantNickname = generateParticipantAlias(
        latestParticipants.map((roomParticipant) => roomParticipant.nickname_used),
      );
    }
  }
  if (!participant) {
    return c.json({ error: 'We could not reserve a unique room name. Please try joining again.' }, 409);
  }
  await updateUser(user.id, {
    events_participated: user.events_participated + 1,
  });

  return c.json({
    session_id: session.id,
    user_id: user.id,
    participant_id: participant.id,
    purpose: 'system_design_learning',
    display_name: participant.nickname_used,
    avatar_seed: participant.id,
  });
});

app.patch('/api/quiz/participants/:participantId/name', async (c) => {
  const participantId = c.req.param('participantId');
  const parsed = quizParticipantNameSchema.safeParse(await c.req.json().catch(() => null));
  const deviceId = parsed.success ? parsed.data.device_id : '';
  const nickname = parsed.success ? validateParticipantDisplayName(parsed.data.nickname) : null;

  if (!/^[a-f0-9-]{36}$/i.test(participantId) || !/^[a-f0-9-]{36}$/i.test(deviceId)) {
    return c.json({ error: 'A valid participant and device are required.' }, 400);
  }
  if (!nickname) {
    return c.json({ error: 'Use 1–24 letters, numbers, spaces, apostrophes, periods, or hyphens.', code: 'invalid_nickname' }, 400);
  }

  const rateLimitError = await enforcePublicRateLimit(c, {
    action: 'system-design-participant-name',
    clientKey: `${participantId}:${deviceId}`,
    maxAttempts: 12,
    windowSeconds: 60,
  }, 'Too many name changes. Please wait a moment and try again.');

  if (rateLimitError) return rateLimitError;

  const participant = await getQuizParticipantById(participantId);

  if (!participant) return c.json({ error: 'Participant not found.' }, 404);

  const [session, user] = await Promise.all([
    getQuizSessionById(participant.quiz_session_id),
    getUserById(participant.user_id),
  ]);

  if (!session || session.purpose !== 'system_design_learning') {
    return c.json({ error: 'Participant not found.' }, 404);
  }
  if (!user || user.device_id !== deviceId) {
    return c.json({ error: 'This participant belongs to another device.' }, 403);
  }
  if (session.status !== 'waiting' && session.status !== 'draft') {
    return c.json({ error: 'Names can only be edited before the presentation starts.', code: 'name_edit_closed' }, 409);
  }

  const result = await renameQuizParticipant(participant.id, session.id, nickname);

  if (result.nicknameTaken) {
    return c.json({ error: 'That name is already in use in this room.', code: 'nickname_taken' }, 409);
  }
  if (!result.participant) return c.json({ error: 'Participant not found.' }, 404);

  return c.json({
    display_name: result.participant.nickname_used,
    avatar_seed: result.participant.id,
  });
});

app.post('/api/quiz/answer', async (c) => {
  const parsed = quizAnswerSchema.safeParse(await c.req.json().catch(() => null));

  if (!parsed.success) {
    return c.json({ error: 'A valid session, participant device, and answer are required' }, 400);
  }
  const { session_id, user_id, device_id, answer_index } = parsed.data;

  const rateLimitError = await enforcePublicRateLimit(c, {
    action: 'quiz_answer',
    clientKey: `${session_id}:${user_id}:${device_id}`,
    maxAttempts: 12,
    windowSeconds: 60,
  }, 'Too many answers were submitted. Please wait a moment.');

  if (rateLimitError) return rateLimitError;

  if (!await quizDeviceOwnsUser(user_id, device_id)) {
    return c.json({ error: 'This participant belongs to another device.' }, 403);
  }

  const foundSession = await getQuizSessionById(session_id);
  const session = foundSession ? await expireQuizSessionIfNeeded(foundSession, c) : undefined;

  if (!isSystemDesignLearningSession(session)) return c.json({ error: 'System Design learning room not found.' }, 404);
  const event = await getEventById(session.event_id, c);

  if (!event || isSystemDesignArchived(event)) return c.json({ error: 'This System Design session is archived.' }, 409);
  if (session.status !== 'active') return c.json({ error: 'Learning room is not active' }, 400);

  if (session.question_phase !== 'answering') {
    return c.json({ error: 'Question is not accepting answers' }, 400);
  }
  if (!session.question_started_at || Date.now() < new Date(session.question_started_at).getTime()) {
    return c.json({ error: 'The question timer has not started yet' }, 400);
  }

  try {
    const atomicResult = await submitQuizAnswerAtomically(session_id, user_id, answer_index);

    if (atomicResult) {
      return c.json({ accepted: true });
    }
  } catch (error) {
    if (error instanceof QuizAnswerConflictError) {
      const messageByReason = {
        already_answered: 'Already answered this question',
        not_accepting: 'Question is not accepting answers',
        too_late: 'Answer submitted too late',
        participant_missing: 'Participant not found',
      } as const;

      return c.json({ error: messageByReason[error.reason] }, 400);
    }

    throw error;
  }

  const questions = await getQuestionsBySession(session_id);
  const currentQuestion = questions.find((question) => question.order_index === session.current_question_index);

  if (!currentQuestion) {
    return c.json({ error: 'No active question' }, 400);
  }

  const existing = await getResponseByQuestionAndUser(currentQuestion.id, user_id);

  if (existing) {
    return c.json({ error: 'Already answered this question' }, 400);
  }

  const questionStartTime = session.question_started_at ? new Date(session.question_started_at).getTime() : Date.now();
  const timeTakenMs = Date.now() - questionStartTime;
  const timeLimitMs = currentQuestion.time_limit_seconds * 1000;

  if (timeTakenMs > timeLimitMs + 2000) {
    return c.json({ error: 'Answer submitted too late' }, 400);
  }

  const isCorrect = answer_index === currentQuestion.correct_index;
  const basePoints = calculatePoints(currentQuestion.points, timeLimitMs, timeTakenMs, isCorrect);
  const participant = await getQuizParticipantBySessionAndUser(session_id, user_id);

  if (!participant) {
    return c.json({ error: 'Participant not found' }, 400);
  }

  const newStreak = isCorrect ? participant.current_streak + 1 : 0;
  const streakBonus = isCorrect ? calculateStreakBonus(newStreak) : 0;
  const totalPoints = basePoints + streakBonus;

  await createResponse({
    question_id: currentQuestion.id,
    user_id,
    answer_index,
    answered_at: now(),
    time_taken_ms: Math.round(timeTakenMs),
    points_awarded: totalPoints,
    is_correct: isCorrect,
  });

  await updateQuizParticipant(participant.id, {
    total_score: participant.total_score + totalPoints,
    current_streak: newStreak,
  });

  return c.json({ accepted: true });
});

app.get('/api/quiz/state', async (c) => {
  const parsed = quizStateQuerySchema.safeParse({
    sessionId: c.req.query('sessionId'),
    userId: c.req.query('userId'),
    presenter: c.req.query('presenter'),
  });

  if (!parsed.success) {
    return c.json({ error: 'A valid session and participant device are required.' }, 400);
  }
  const { sessionId, userId } = parsed.data;
  const presenterStateRequested = parsed.data.presenter === 'true';
  const deviceId = z.string().uuid().safeParse(c.req.header('x-quiz-device-id'));

  if (presenterStateRequested) {
    const adminError = await requireAdmin(c);

    if (adminError) return adminError;
  } else if (userId && (
    !deviceId.success
    || !await quizDeviceOwnsUser(userId, deviceId.data)
  )) {
    return c.json({ error: 'This participant belongs to another device.' }, 403);
  }

  const foundSession = await getQuizSessionById(sessionId);

  if (!isSystemDesignLearningSession(foundSession)) return c.json({ error: 'System Design learning room not found.' }, 404);
  if (foundSession.question_phase === 'presenting') {
    await advanceQuizSessionState(sessionId);
  }
  await expireQuizSessionIfNeeded(foundSession, c);
  const stateResponse = await buildQuizStateResponse(sessionId, userId, {
    includeAnswerDistribution: presenterStateRequested,
    includePresenterLeaderboard: presenterStateRequested,
    includePresenterQuestion: presenterStateRequested,
  });

  if (!stateResponse) {
    return c.json({ error: 'Session not found' }, 404);
  }

  return c.json(stateResponse);
});

app.on(
  ['GET', 'HEAD'],
  [DEVCON26_ANNUAL_CFP_PATH, `${DEVCON26_ANNUAL_CFP_PATH}/`],
  (c, next) => {
    const redirect = devCon26AnnualCfpRedirectResponse(
      c.req.raw,
      devCon26AnnualCfpRedirectEnabled(envValue(DEVCON26_ANNUAL_CFP_REDIRECT_ENABLED_ENV, c)),
    );

    if (redirect) return redirect;

    return next();
  },
);

app.get('*', (c) => {
  const pathname = new URL(c.req.url).pathname;
  const adminBasePath = `/${(envValue('VITE_ADMIN_BASE_PATH', c) ?? 'organizer-console').replace(/^\/+|\/+$/g, '')}`;
  const isOrganizerPath = pathname === adminBasePath || pathname.startsWith(`${adminBasePath}/`);
  const pageTitle = isOrganizerPath
    ? 'DevCongress | Organizers'
    : 'DevCongress | Community';
  const annualCfpRedirectEnabled = devCon26AnnualCfpRedirectEnabled(
    envValue(DEVCON26_ANNUAL_CFP_REDIRECT_ENABLED_ENV, c),
  );

  return c.html(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" type="image/png" sizes="16x16" href="/brand/favicon-16x16.png" />
    <link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32x32.png" />
    <link rel="icon" type="image/png" sizes="512x512" href="/brand/favicon-rounded-512.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-icon.png" />
    <link rel="preconnect" href="https://api.fontshare.com" />
    <link href="https://api.fontshare.com/v2/css?f[]=satoshi@300,400,500,700,900&display=swap" rel="stylesheet" />
    ${devCon26AnnualCfpRedirectMetaTag(annualCfpRedirectEnabled)}
    <title>${pageTitle}</title>
    <link rel="stylesheet" href="/app-boot.css" />
  </head>
  <body>
    <div id="app">${renderAppBootMarkup(pathname)}</div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>`);
});

type QuestionDraft = Pick<Question, 'question_text' | 'options' | 'correct_index' | 'explanation'>;

function normalizeQuestionConceptKey(question: string): string {
  return question.toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
    .slice(0, 18)
    .sort()
    .join(' ');
}

function inferSystemDesignCategory(question: string): string {
  const value = question.toLowerCase();

  if (/lock|transaction|concurrent|atomic|seat/.test(value)) return 'Consistency';
  if (/cache|replica|scale|load/.test(value)) return 'Scalability';
  if (/model|schema|relationship|data/.test(value)) return 'Data modelling';

  return 'Architecture trade-offs';
}

export function generateQuestionDraftsFromText(text: string, requestedCount: number): QuestionDraft[] {
  const drafts = generateSystemDesignConceptDrafts(text).slice(0, requestedCount);
  const terms = extractTerms(text, 80);
  const sentences = splitCandidateSentences(text)
    .map((sentence) => ({
      sentence,
      score: scoreSentence(sentence),
      terms: extractTerms(sentence, 8),
    }))
    .filter((candidate) => candidate.terms.length > 0)
    .sort((a, b) => b.score - a.score);

  const usedAnswers = new Set<string>();

  const sentenceOptions = (correctSentence: string, candidates: typeof sentences): string[] => {
    const unique = [truncateText(correctSentence, 150)];
    const seen = new Set(unique.map((sentence) => sentence.toLowerCase()));

    for (const candidate of candidates) {
      const sentence = truncateText(candidate.sentence, 150);

      if (!seen.has(sentence.toLowerCase())) {
        unique.push(sentence);
        seen.add(sentence.toLowerCase());
      }
      if (unique.length === 4) break;
    }

    return unique.length === 4 ? stableShuffle(unique) : [];
  };

  for (const [candidateIndex, candidate] of sentences.entries()) {
    if (drafts.length >= requestedCount) {
      break;
    }

    const answer = candidate.terms.find((term) => !usedAnswers.has(normalizeTermKey(term)));

    if (!answer) {
      continue;
    }

    const distractors = terms
      .filter((term) => normalizeTermKey(term) !== normalizeTermKey(answer))
      .filter((term) => !candidate.sentence.toLowerCase().includes(term.toLowerCase()))
      .slice(0, 12);
    const options = pickOptions(answer, distractors);

    if (options.length !== 4) {
      continue;
    }

    const correctIndex = options.findIndex((option) => normalizeTermKey(option) === normalizeTermKey(answer));

    if (correctIndex < 0) {
      continue;
    }

    const relatedTerm = candidate.terms.find((term) => normalizeTermKey(term) !== normalizeTermKey(answer));
    const format = candidateIndex % 4;

    if (format === 1) {
      const evidenceOptions = sentenceOptions(candidate.sentence, sentences.filter((entry) => entry.sentence !== candidate.sentence));
      const evidenceIndex = evidenceOptions.findIndex((option) => option === truncateText(candidate.sentence, 150));

      if (evidenceIndex >= 0) {
        drafts.push({
          question_text: `Which detail from the source most directly supports the use of ${answer}?`,
          options: evidenceOptions,
          correct_index: evidenceIndex,
          explanation: `This is the source detail that identifies ${answer}: ${truncateText(candidate.sentence, 240)}`,
        });
      } else {
        continue;
      }
    } else if (format === 2 && relatedTerm) {
      const relationshipOptions = pickOptions(relatedTerm, terms.filter((term) => (
        normalizeTermKey(term) !== normalizeTermKey(answer)
        && normalizeTermKey(term) !== normalizeTermKey(relatedTerm)
      )).slice(0, 16));
      const relationshipIndex = relationshipOptions.findIndex((option) => normalizeTermKey(option) === normalizeTermKey(relatedTerm));

      if (relationshipOptions.length !== 4 || relationshipIndex < 0) continue;
      drafts.push({
        question_text: `Within the source, ${answer} is most directly connected to which concern?`,
        options: relationshipOptions,
        correct_index: relationshipIndex,
        explanation: `${answer} and ${relatedTerm} are linked in this part of the source: ${truncateText(candidate.sentence, 240)}`,
      });
    } else if (format === 3) {
      drafts.push({
        question_text: `A team is facing this condition: "${truncateText(candidate.sentence, 210)}" Which source concept is most relevant?`,
        options,
        correct_index: correctIndex,
        explanation: `${answer} is the relevant concept in this situation, as stated in the source: ${truncateText(candidate.sentence, 240)}`,
      });
    } else {
      drafts.push({
        question_text: `Which concept completes this source statement? "${blankSentence(candidate.sentence, answer)}"`,
        options,
        correct_index: correctIndex,
        explanation: `${answer} is the concept identified in the source material: ${truncateText(candidate.sentence, 240)}`,
      });
    }
    usedAnswers.add(normalizeTermKey(answer));
  }

  return drafts;
}

function generateSystemDesignConceptDrafts(text: string): QuestionDraft[] {
  const source = text.toLowerCase();
  const drafts: QuestionDraft[] = [];
  const isVcbcScenario = source.includes('vcbc')
    || (source.includes('student') && source.includes('slot') && source.includes('booking'))
    || (source.includes('for update') && source.includes('ephemeral'));
  const add = (when: boolean, question_text: string, options: string[], correct_index: number, explanation: string) => {
    if (when) drafts.push({ question_text, options, correct_index, explanation });
  };

  add(source.includes('schema vs schema-less') || isVcbcScenario,
    'VCBC has students, courses, faculties, slots, and bookings with clear relationships. What is the strongest starting point?',
    ['A relational schema with explicit relationships', 'A document model with embedded bookings and duplicated seat state', 'An event log with projections as the only read model', 'A key-value model keyed by student with denormalized slot fields'], 0,
    'The source describes stable entities and relationships. An explicit schema makes constraints and joins enforceable.');
  add((source.includes('10 seats') && source.includes('4800 students')) || isVcbcScenario,
    '4,800 students try to claim a favourite slot with only 10 seats. What must the booking write guarantee?',
    ['The seat count cannot go below zero', 'The booking API is idempotent but permits a short oversell window', 'The cached availability view refreshes before every booking', 'The slot is partitioned by faculty before accepting a booking'], 0,
    'The scarce resource is the seat count. The write must be atomic so concurrent requests cannot oversell a slot.');
  add(source.includes('select') && source.includes('for update'),
    'Which database tool from the deck is most relevant when two students try to take the final seat at once?',
    ['SELECT … FOR UPDATE', 'A read replica', 'A longer cache TTL', 'A full-text search index'], 0,
    'A row lock lets the booking transaction serialize access to the scarce slot before it confirms a seat.');
  add(source.includes('ephemeral or persistent'),
    'A student starts selecting a slot but has not confirmed it. How should that temporary choice be treated?',
    ['Ephemeral until a confirmed booking is made', 'Persisted as a provisional booking with a compensating expiry job', 'Written to the booking table and hidden from availability queries', 'Recorded as an immutable selection event before confirmation'], 0,
    'A temporary selection should not consume a real seat permanently; persistence belongs to the confirmed booking.');
  add(source.includes('students don’t pick a faculty') || isVcbcScenario,
    'Students choose a time, then discover the faculty. Which model best matches that rule?',
    ['Store the booking against a scheduled slot, which links to its faculty', 'Store only the faculty on the student', 'Store the time as free text on the faculty', 'Remove the faculty from the model'], 0,
    'The chosen unit is the scheduled slot. Its relationship to faculty can be resolved after the student selects the time.');

  return drafts;
}

function splitCandidateSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 80 && sentence.length <= 280)
    .filter((sentence) => !/^(references|bibliography|appendix|acknowledg)/i.test(sentence))
    .filter((sentence) => !/(https?:\/\/|www\.|@)/i.test(sentence));
}

function scoreSentence(sentence: string): number {
  const terms = extractTerms(sentence, 12);
  let score = terms.length * 3;

  if (/\b(is|are|was|were|means|refers|defines|enables|supports|uses|provides|requires|improves|reduces|increases)\b/i.test(sentence)) {
    score += 8;
  }

  if (/[A-Z]{2,}/.test(sentence)) {
    score += 4;
  }

  if (sentence.length >= 110 && sentence.length <= 220) {
    score += 4;
  }

  if (/\b(table|figure|fig\.|et al\.|copyright|license)\b/i.test(sentence)) {
    score -= 8;
  }

  return score;
}

function extractTerms(text: string, limit: number): string[] {
  const counts = new Map<string, { term: string; count: number; score: number }>();
  const matches = text.match(/\b[A-Za-z][A-Za-z0-9+#./-]{2,}\b/g) ?? [];

  for (const rawTerm of matches) {
    const term = normalizeDisplayTerm(rawTerm);
    const key = normalizeTermKey(term);

    if (!isUsableTerm(term, key)) {
      continue;
    }

    const current = counts.get(key) ?? { term, count: 0, score: termScore(term) };

    current.count += 1;
    current.score += 1;
    counts.set(key, current);
  }

  return [...counts.values()]
    .sort((a, b) => (b.score + b.count) - (a.score + a.count))
    .map((entry) => entry.term)
    .slice(0, limit);
}

function normalizeDisplayTerm(term: string): string {
  return term.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+#./-]+$/g, '');
}

function normalizeTermKey(term: string): string {
  return term.toLowerCase().replace(/[^a-z0-9+#]+/g, '');
}

function isUsableTerm(term: string, key: string): boolean {
  return key.length >= 3
    && key.length <= 28
    && !STOP_WORDS.has(key)
    && !/^\d+$/.test(key)
    && !/^(doi|isbn|http|https|www|com|org|edu|page|pages|figure|table|chapter|section)$/.test(key);
}

function termScore(term: string): number {
  let score = Math.min(term.length, 14);

  if (/[A-Z]/.test(term.slice(1))) score += 4;
  if (/[0-9+#./-]/.test(term)) score += 3;
  if (term.length >= 8) score += 2;

  return score;
}

function pickOptions(answer: string, distractors: string[]): string[] {
  const unique = [answer];
  const seen = new Set([normalizeTermKey(answer)]);

  for (const distractor of distractors) {
    const key = normalizeTermKey(distractor);

    if (!seen.has(key)) {
      unique.push(distractor);
      seen.add(key);
    }

    if (unique.length === 4) {
      break;
    }
  }

  return stableShuffle(unique);
}

function stableShuffle(options: string[]): string[] {
  return [...options].sort((a, b) => hashString(a) - hashString(b));
}

function hashString(value: string): number {
  let hash = 0;

  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash) + value.charCodeAt(index);
    hash |= 0;
  }

  return Math.abs(hash);
}

function blankSentence(sentence: string, answer: string): string {
  const escaped = answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blanked = sentence.replace(new RegExp(`\\b${escaped}\\b`, 'i'), '_____');

  return truncateText(blanked, 210);
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength - 3).trim()}...`;
}

function validateQuestionPayload(
  questionText: unknown,
  options: unknown[],
  correctIndex: number,
  explanation?: unknown,
  explanationRequired = false,
): string | null {
  if (!String(questionText ?? '').trim()) {
    return 'Question text is required';
  }

  if (options.length !== 4) {
    return 'Exactly 4 options are required';
  }

  if (options.some((option) => !String(option ?? '').trim())) {
    return 'All options are required';
  }

  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    return 'correct_index must be between 0 and 3';
  }

  if (explanationRequired && (!String(explanation ?? '').trim() || String(explanation).trim().length > 800)) {
    return 'Add a concise reveal explanation (up to 800 characters)';
  }

  if (!explanationRequired && explanation !== undefined && String(explanation).trim().length > 800) {
    return 'Reveal explanations cannot exceed 800 characters';
  }

  return null;
}

export default app;
