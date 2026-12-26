import { protectedFetch } from './admin-session-signal';
import { uploadMultipart } from './upload-multipart';
import type { AnnualConferenceFinanceReceipt } from '@/lib/annual-conference-finance-receipts';
import type { OrganizerWebsiteResource, WebsiteResourceKind } from '@/lib/annual-conference-website-resources';
import type {
  Event,
  EventSubmission,
  EventSubmissionEmailKind,
  EventSubmissionQueueFilter,
  EventSubmissionRejectionCategory,
  EventChecklistItem,
  EventBlast,
  EventBlastStatus,
  EventRegistration,
  EventRegistrationCampaign,
  EventRegistrationSummary,
  PublicArchiveEventResponse,
  PublicArchiveResponse,
  PublicHomeResponse,
  PublicMeetup,
  SpeakerSubmission,
  Talk,
  VolunteerApplication,
} from '@/types';
import type {
  AnnualConferenceEdition,
  AnnualConferenceEditionCreateInput,
  AnnualConferencePhase,
  AnnualConferencePhaseCreateInput,
  AnnualConferencePhaseUpdateInput,
  AnnualConferenceTask,
  AnnualConferenceTaskCreateInput,
  AnnualConferenceTaskUpdateInput,
  AnnualConferenceWorkPlanSummary,
} from '@/lib/annual-conference-work-plan';
import type { FeedbackKind, FeedbackStatus } from '@/types/supabase';
import type { AdminMembershipStatus, AdminRole } from '@/types/supabase';
import type { AnnualConferenceCapability } from '@/lib/annual-conference-capabilities';
import type { AnnualConferenceTicketingInventory, AnnualConferenceTicketingSettings } from '@/lib/annual-conference-ticketing';
import type {
  AnnualConferenceFinanceBudgetLine,
  AnnualConferenceFinanceBudgetLineInput,
  AnnualConferenceFinanceEntry,
  AnnualConferenceFinanceEntryInput,
  AnnualConferenceFinanceIncomeAmendment,
  AnnualConferenceFinanceIncomeCancellationInput,
  AnnualConferenceFinanceIncomeExpectationAmendmentInput,
  AnnualConferenceFinanceIncomeReceipt,
  AnnualConferenceFinanceIncomeReceiptInput,
  AnnualConferenceFinanceLiveTickets,
  AnnualConferenceFinanceSummary,
} from '@/lib/annual-conference-finance';

export interface OverviewRegular {
  key: string;
  name: string;
  registered_count: number;
  checked_in_count: number;
  check_in_rate: number;
  last_seen_at: string | null;
}

export interface OverviewResponse {
  events: Event[];
  talks: Talk[];
  regulars: OverviewRegular[];
}

export interface FeedbackMonthEvent {
  event: {
    id: string;
    name: string;
    event_date: string;
    status: string;
  };
  campaign: {
    id: string;
    title: string;
    status: string;
    auto_open_on_event_completion: boolean;
  } | null;
  campaign_configured: boolean;
  response_count: number;
  feedback_window: {
    opens_at: string | null;
    closes_at: string | null;
  };
  is_open: boolean;
  insights: {
    average_rating: number | null;
    rating_count: number;
    not_attended_count: number;
    attend_again_percent: number | null;
    attend_again_count: number;
    top_talk_label: string | null;
    top_talk_count: number;
    comment_count: number;
  };
  public_url: string;
}

export interface FeedbackMonth {
  month: string;
  label: string;
  total_responses: number;
  event_count: number;
  comment_count: number;
  not_attended_count: number;
  average_rating: number | null;
  attend_again_percent: number | null;
  top_talk_label: string | null;
  top_talk_count: number;
  events: FeedbackMonthEvent[];
}

export interface FeedbackMonthsResponse {
  months: FeedbackMonth[];
}

export interface RouteFeedbackSubmission {
  id: string;
  tester_name: string;
  type: FeedbackKind;
  message: string;
  trigger_source: string | null;
  page_path: string | null;
  user_agent: string | null;
  viewport_width: number | null;
  viewport_height: number | null;
  status: FeedbackStatus;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface RouteFeedbackSummary {
  total: number;
  new: number;
  reviewing: number;
  done: number;
  wont_fix: number;
}

export interface RouteFeedbackInboxResponse {
  submissions: RouteFeedbackSubmission[];
  summary: RouteFeedbackSummary;
}

export interface AdminSessionResponse {
  authenticated: boolean;
  auth_mode: 'supabase';
  auth_configured: boolean;
  expires_at?: string;
  session_instance_id?: string;
  user?: {
    id?: string | null;
    email: string | null;
    display_name: string | null;
    role: AdminRole;
  };
}

export interface OrganizerMembership {
  id: string;
  email: string;
  display_name: string | null;
  role: AdminRole;
  status: AdminMembershipStatus;
  last_login_at: string | null;
  created_at: string | null;
}

export interface OrganizerMembershipsResponse {
  organizers: OrganizerMembership[];
  auth_mode: 'supabase';
}
export interface AdminAccessRequest {
  id: string;
  email: string;
  display_name: string;
  reason: string | null;
  status: 'pending' | 'approved' | 'declined';
  created_at: string;
}

export interface AdminAccessRequestsResponse {
  requests: AdminAccessRequest[];
}

export interface AdminAuditLogEntry {
  id: string;
  actor_email: string | null;
  actor_role: AdminRole | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  request_method: string | null;
  request_path: string | null;
  created_at: string;
}

export type EmailHealthLevel = 'healthy' | 'warning' | 'high' | 'exhausted';

export interface EmailDeliveryHealth {
  provider: 'resend';
  daily_quota_used: number | null;
  daily_quota_limit: number;
  monthly_quota_used: number | null;
  monthly_quota_limit: number;
  daily_level: EmailHealthLevel;
  monthly_level: EmailHealthLevel;
  last_provider_response_at: string | null;
  updated_at: string;
}

export interface EmailOutboxSummary {
  pending: number;
  failed: number;
}

export interface RecentEmailDelivery {
  id: string;
  source: 'registration' | 'community_submission' | 'speaker_archive' | 'speaker_proposal';
  label: string;
  status: 'pending' | 'accepted' | 'failed';
  attempts: number;
  occurred_at: string;
  last_error: string | null;
}

export interface RecentEventBlast {
  id: string;
  subject: string;
  status: EventBlastStatus;
  recipient_count: number;
  scheduled_for: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAuditLogResponse {
  logs: AdminAuditLogEntry[];
  email_health: EmailDeliveryHealth | null;
  email_outbox: EmailOutboxSummary | null;
  blast_capacity: BlastCapacity;
  recent_email_deliveries: RecentEmailDelivery[] | null;
  recent_event_blasts: RecentEventBlast[];
  auth_mode: 'supabase';
}

export interface AdminEmailPreview {
  id: string;
  label: string;
  category: 'Registration' | 'Event updates' | 'Community listings' | 'Speaker archive';
  recipient: string;
  trigger: string;
  from: string;
  to: string;
  subject: string;
  text: string;
}

export interface PlannedEmailScenario {
  id: string;
  recipient: string;
  subject_pattern: string;
  from: string;
}

export interface AdminEmailPreviewsResponse {
  previews: AdminEmailPreview[];
  planned: PlannedEmailScenario[];
}

export interface AdminShortLink {
  id: string;
  code: string;
  destination: 'monthly_cfp' | 'event_registration' | 'event_feedback' | 'conference_cfp' | 'conference_ticket_purchase' | 'volunteer_intake' | 'volunteer_follow_up_test';
  status: 'active' | 'revoked';
  redirect_count: number;
  last_redirected_at: string | null;
  created_at: string;
  url: string;
  label: string;
}

export interface AdminShortLinksResponse {
  links: AdminShortLink[];
}

export interface ArchivedEvent extends Event {
  deleted_at: string;
  deleted_by_email: string | null;
  delete_reason: string | null;
  restore_until: string | null;
  can_restore: boolean;
  restore_blocker: 'expired' | 'event_ended' | null;
}

export interface AdminArchivedEventsResponse {
  events: ArchivedEvent[];
  auth_mode: 'supabase';
}

export interface PublicMeetupsResponse {
  data: PublicMeetup[];
  meta: {
    source: 'devcongress-comm';
    version: 1;
  };
}

export interface PublicMeetupResponse {
  data: PublicMeetup;
}

export interface AdminEventPreviewResponse {
  data: PublicMeetup[];
  meta: {
    source: 'events-management-preview';
    version: 1;
  };
}

export interface AdminEventPreviewDetailResponse {
  data: PublicMeetup;
}

export interface FeedbackEventStatusResponse {
  available: boolean;
  feedback_window: {
    opens_at: string | null;
    closes_at: string | null;
  } | null;
  public_url: string | null;
  error?: string;
}

export interface VolunteerApplicationsResponse {
  applications: Array<VolunteerApplication & {
    membership_id: string | null;
    status: 'active' | 'applicant';
  }>;
}

export interface AnnualConferenceVolunteerTeamResponse {
  members: Array<{
    id: string;
    display_name: string;
    role: 'volunteer';
  }>;
}

export interface AnnualConferenceAccessMember {
  id: string;
  display_name: string | null;
  role: AdminRole;
  status: AdminMembershipStatus;
  capabilities: AnnualConferenceCapability[];
  inherited_capabilities: AnnualConferenceCapability[];
}

export interface AnnualConferenceAccessResponse {
  edition_id: string;
  members: AnnualConferenceAccessMember[];
}

export interface AdminEventSubmissionsResponse {
  submissions: EventSubmission[];
}

export interface AnnualConferenceWorkPlanResponse {
  edition: AnnualConferenceEdition;
  phases: AnnualConferencePhase[];
  tasks: AnnualConferenceTask[];
  summary: AnnualConferenceWorkPlanSummary;
  permissions: {
    can_create_tasks: boolean;
    can_delete_tasks: boolean;
    can_manage_phases: boolean;
    can_edit_all_tasks: boolean;
    can_edit_assigned_tasks: boolean;
    can_update_all_task_status: boolean;
    can_update_assigned_task_status: boolean;
    access_scope: 'all' | 'assigned';
    task_creator_email: string;
    capabilities: AnnualConferenceCapability[];
  };
}

export interface AnnualConferenceEditionsResponse {
  editions: AnnualConferenceEdition[];
}

export interface AnnualConferenceTicketingResponse {
  settings: AnnualConferenceTicketingSettings;
  inventory: AnnualConferenceTicketingInventory;
}
export interface AnnualConferenceSponsorAllocation { id: string; sponsor_name: string; contact_name: string; contact_email: string; quantity: number; created_at: string; }
export type AnnualConferenceTicketEmailDeliveryStatus = 'queued' | 'sending' | 'accepted' | 'delivered' | 'failed';
export interface AnnualConferenceTicketEmailDelivery {
  id: string;
  order_id: string | null;
  kind: 'payment_receipt' | 'ticket_delivery' | 'ticket_bundle_delivery' | 'waitlist_notice' | 'complimentary_admission_delivery';
  recipient_name: string;
  recipient_email: string;
  status: AnnualConferenceTicketEmailDeliveryStatus;
  attempt_count: number;
  provider_email_id: string | null;
  last_error: string | null;
  next_attempt_at: string;
  failure_kind?: string | null;
  first_attempt_at?: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}
export interface AnnualConferenceTicketEmailDeliveriesResponse {
  sender?: { enabled: boolean; configured: boolean; ready: boolean };
  deliveries: AnnualConferenceTicketEmailDelivery[];
  total: number;
  summary: Record<AnnualConferenceTicketEmailDeliveryStatus, number>;
  page: number;
  page_size: number;
}
export type AnnualConferenceTicketOrderStatus = 'pending_payment' | 'paid' | 'refunded' | 'expired' | 'cancelled';
export type AnnualConferenceTicketStatus = 'pending' | 'issued' | 'cancelled' | 'checked_in';
export interface AnnualConferenceTicketOrderSeat {
  id: string;
  order_seat_number: number | null;
  status: AnnualConferenceTicketStatus;
  issued_at: string | null;
  checked_in_at: string | null;
}
export interface AnnualConferenceTicketOrderOverview {
  paystack_observation?: { status: string | null; reason: string | null; checked_at: string | null; check_failed: boolean; initialization: 'rejected' | 'uncertain' | null } | null;
  payment_mode?: 'live' | 'test';
  id: string;
  purchaser_name: string;
  purchaser_email: string;
  tier_key: string;
  quantity: number;
  amount_minor: number;
  quoted_gross_amount_minor?: number | null;
  amount_paid_minor?: number | null;
  currency: string;
  status: AnnualConferenceTicketOrderStatus;
  payment_reference: string | null;
  paid_at: string | null;
  expires_at?: string | null;
  created_at: string;
  seats: AnnualConferenceTicketOrderSeat[];
  delivery_status: AnnualConferenceTicketEmailDeliveryStatus | null;
  refund_status?: 'required' | 'processing' | 'refunded' | 'failed' | 'needs_attention' | null;
  refunded_seat_count?: number;
}
export interface AnnualConferenceTicketOrdersResponse {
  orders: AnnualConferenceTicketOrderOverview[];
  total: number;
  page: number;
  page_size: number;
}

export interface EventChecklistResponse {
  event_status: Event['status'];
  items: EventChecklistItem[];
}

export interface CreateNativeEventResponse {
  event: Event;
  registration_campaign: EventRegistrationCampaign;
}

export interface GhanaVenueSuggestion {
  placeId: string;
  name: string;
  address: string;
  label: string;
}

export interface AdminManagedEventRegistrationsResponse {
  managed_internally: true;
  event: Event;
  campaign: EventRegistrationCampaign;
  registrations: EventRegistration[];
  summary: EventRegistrationSummary;
  public_url: string;
}

export interface EventBlastsResponse {
  blasts: EventBlast[];
  capacity: BlastCapacity;
}

export interface BlastCapacity {
  known: boolean;
  daily_limit: number;
  daily_used: number | null;
  daily_quota_remaining: number | null;
  protected_reserve: number;
  queued_transactional: number;
  allocatable_recipients_today: number | null;
  safe_recipients_today: number | null;
  can_send_now: boolean;
  reason: 'capacity_unknown' | 'within_safe_capacity' | 'protect_transactional_email' | 'daily_quota_exhausted';
}

export interface AdminLegacyEventRegistrationsResponse {
  managed_internally: false;
  event: Event;
  campaign: null;
  registrations: [];
  summary: null;
  public_url: null;
}

export type AdminEventRegistrationsResponse =
  | AdminManagedEventRegistrationsResponse
  | AdminLegacyEventRegistrationsResponse;

export interface PublicEventRegistrationResponse {
  available: boolean;
  unavailable_reason: 'draft' | 'closed' | 'not_open' | 'ended' | null;
  event: Pick<Event, 'id' | 'name' | 'description' | 'event_date' | 'end_date' | 'cover' | 'location' | 'updated_at' | 'online_url'>;
  calendar: { google_url: string | null; download_url: string };
  campaign: Pick<EventRegistrationCampaign, 'status' | 'description' | 'opens_at' | 'closes_at' | 'waitlist_enabled'>;
}

export const queryKeys = {
  overview: ['overview'] as const,
  events: ['events'] as const,
  publicArchive: ['public-archive'] as const,
  publicArchiveEvent: (eventId: string) => ['public-archive-event', eventId] as const,
  publicHome: ['public-home'] as const,
  publicMeetups: ['public-meetups'] as const,
  publicMeetup: (slug: string) => ['public-meetup', slug] as const,
  adminEventPreview: ['admin-event-preview'] as const,
  adminEventPreviewDetail: (slug: string) => ['admin-event-preview', slug] as const,
  feedbackMonths: ['feedback-months'] as const,
  routeFeedbackInbox: ['route-feedback-inbox'] as const,
  volunteerApplications: (year: string) => ['volunteer-applications', year] as const,
  annualConferenceVolunteerTeam: (year: string) => ['annual-conference-volunteer-team', year] as const,
  restrictedConferenceAccess: ['restricted-conference-access'] as const,
  annualConferenceAccess: (year: string) => ['annual-conference-access', year] as const,
  annualConferenceTaskMembers: (year: string) => ['annual-conference-task-members', year] as const,
  eventSubmissions: (status: EventSubmissionQueueFilter | 'all') => ['event-submissions', status] as const,
  annualConferenceWorkPlan: (year: string) => ['annual-conference-work-plan', year] as const,
  annualConferenceFinance: (year: string) => ['annual-conference-finance', year] as const,
  annualConferenceFinanceReceipts: (year: string) => ['annual-conference-finance-receipts', year] as const,
  annualConferenceTicketing: (year: string) => ['annual-conference-ticketing', year] as const,
  annualConferenceTicketOrders: (year: string, page: number, view: AnnualConferenceTicketOrderView = 'all') => ['annual-conference-ticket-orders', year, page, view] as const,
  annualConferenceWebsiteMerch: (year: string) => ['annual-conference-website-merch', year] as const,
  annualConferenceWebsiteMerchOrders: (year: string) => ['annual-conference-website-merch-orders', year] as const,
  annualConferenceWebsiteSponsors: (year: string) => ['annual-conference-website-sponsors', year] as const,
  annualConferenceWebsiteResources: (year: string) => ['annual-conference-website-resources', year] as const,
  annualConferenceRegistrationPass: (year: string) => ['annual-conference-registration-pass', year] as const,
  annualConferenceEditions: ['annual-conference-editions'] as const,
  adminSession: ['admin-session'] as const,
  adminOrganizers: ['admin-organizers'] as const,
  adminAccessRequests: ['admin-access-requests'] as const,
  adminAuditLog: (filters?: Record<string, string>) => ['admin-audit-log', filters ?? {}] as const,
  adminEmailPreviews: ['admin-email-previews'] as const,
  adminShortLinks: ['admin-short-links'] as const,
  adminArchivedEvents: ['admin-archived-events'] as const,
  event: (eventId: string) => ['events', eventId] as const,
  eventChecklist: (eventId: string) => ['event-checklist', eventId] as const,
  eventRegistrations: (eventId: string) => ['event-registrations', eventId] as const,
  eventSpeakerSubmissions: (eventId: string) => ['event-speaker-submissions', eventId] as const,
  eventBlasts: (eventId: string) => ['event-blasts', eventId] as const,
  publicEventRegistration: (eventId: string) => ['public-event-registration', eventId] as const,
};

export async function fetchJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const controller = init?.signal ? null : new AbortController();
  const timeout = controller ? window.setTimeout(() => controller.abort(), 15_000) : null;

  let response: Response;

  try {
    response = await protectedFetch(input, {
      ...init,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (error) {
    if (controller?.signal.aborted) {
      throw new Error('The request took too long. Check your connection and try again.');
    }

    throw error;
  } finally {
    if (timeout !== null) window.clearTimeout(timeout);
  }

  const payload = await response.json().catch(() => null) as T | { error?: string } | null;

  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
      ? payload.error
      : `Request failed: ${response.status}`;

    throw new Error(message);
  }

  return payload as T;
}

export function fetchVolunteerApplications(year: string) {
  return fetchJson<VolunteerApplicationsResponse>(`/api/annual-conference/${year}/volunteer-applications`, {
    credentials: 'include',
  });
}

export function fetchAnnualConferenceVolunteerTeam(year: string) {
  return fetchJson<AnnualConferenceVolunteerTeamResponse>(`/api/annual-conference/${year}/team`, {
    credentials: 'include',
  });
}

export function fetchAnnualConferenceTaskMembers(year: string) {
  return fetchJson<OrganizerMembershipsResponse>(`/api/annual-conference/${year}/task-members`, {
    credentials: 'include',
  });
}

export function fetchRestrictedConferenceAccess() {
  return fetchJson<{ editions: { year: number; label: string; capabilities: AnnualConferenceCapability[] }[] }>(
    '/api/annual-conference/my-access',
    { credentials: 'include' },
  );
}

export function fetchAnnualConferenceAccess(year: string) {
  return fetchJson<AnnualConferenceAccessResponse>(`/api/annual-conference/${year}/access-grants`, {
    credentials: 'include',
  });
}

export function updateAnnualConferenceAccessGrant(
  year: string,
  membershipId: string,
  capability: AnnualConferenceCapability,
  enabled: boolean,
) {
  return fetchJson<{ capability: AnnualConferenceCapability; enabled: boolean }>(
    `/api/annual-conference/${year}/access-grants/${membershipId}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ capability, enabled }),
    },
  );
}

export function updateAnnualConferenceAccessGrants(
  year: string,
  membershipId: string,
  changes: { capability: AnnualConferenceCapability; enabled: boolean }[],
) {
  return fetchJson<{ changes: typeof changes }>(
    `/api/annual-conference/${year}/access-grants/${membershipId}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes }),
    },
  );
}

export function fetchAnnualConferenceWorkPlan(year: string) {
  return fetchJson<AnnualConferenceWorkPlanResponse>(`/api/annual-conference/${year}/work-plan`, {
    credentials: 'include',
  });
}

export function fetchAnnualConferenceTicketing(year: string) {
  return fetchJson<AnnualConferenceTicketingResponse>(`/api/annual-conference/${year}/ticketing`, {
    credentials: 'include',
  });
}

export type AnnualConferenceTicketOrderView = 'paid' | 'attempts' | 'test' | 'all';

export const ANNUAL_CONFERENCE_TICKET_ORDER_PAGE_SIZE = 5;

export function fetchAnnualConferenceTicketOrders(year: string, page: number, view: AnnualConferenceTicketOrderView = 'all') {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(ANNUAL_CONFERENCE_TICKET_ORDER_PAGE_SIZE),
    view,
  });

  return fetchJson<AnnualConferenceTicketOrdersResponse>(`/api/annual-conference/${year}/ticketing/orders?${params}`, {
    credentials: 'include',
  });
}

export function checkAnnualConferencePaystackStatus(year: string, orderId: string) {
  return fetchJson<{ checked: boolean }>(`/api/annual-conference/${year}/ticketing/orders/${orderId}/paystack-check`, {
    method: 'POST',
    credentials: 'include',
  });
}

export function updateAnnualConferenceTicketingCapacity(year: string, publicCapacity: number) {
  return fetchJson<{ settings: AnnualConferenceTicketingSettings }>(`/api/annual-conference/${year}/ticketing/capacity`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ public_capacity: publicCapacity }),
  });
}

export function updateAnnualConferenceTicketingSalesStatus(year: string, salesStatus: 'open' | 'closed') {
  return fetchJson<{ settings: AnnualConferenceTicketingSettings }>(`/api/annual-conference/${year}/ticketing/sales-status`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sales_status: salesStatus }),
  });
}

export function updateAnnualConferenceTicketPrices(year: string, prices: { regular: string; team_3: string; team_5: string }) {
  return fetchJson<{ settings: AnnualConferenceTicketingSettings }>(`/api/annual-conference/${year}/ticketing/prices`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prices),
  });
}

export function fetchAnnualConferenceSponsorAllocations(year: string) { return fetchJson<{ allocations: AnnualConferenceSponsorAllocation[] }>(`/api/annual-conference/${year}/ticketing/sponsor-allocations`, { credentials: 'include' }); }
export function createAnnualConferenceSponsorAllocation(year: string, input: Omit<AnnualConferenceSponsorAllocation, 'id' | 'created_at'>) { return fetchJson<{ allocation: AnnualConferenceSponsorAllocation }>(`/api/annual-conference/${year}/ticketing/sponsor-allocations`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }); }

export const DEVCON26_TEST_CHECKOUT_PAGE_SIZE = 5;

export function fetchDevcon26TestCoupons(year: string, page: number, checkoutPage: number) {
  const params = new URLSearchParams({
    page: String(page),
    page_size: '8',
    checkout_page: String(checkoutPage),
    checkout_page_size: String(DEVCON26_TEST_CHECKOUT_PAGE_SIZE),
  });

  return fetchJson<import('@/lib/devcon26-test-coupons').Devcon26TestCouponsResponse>(
    `/api/annual-conference/${year}/ticketing/test-coupons?${params}`, { credentials: 'include' },
  );
}

export function createDevcon26TestCoupon(year: string, input: import('@/lib/devcon26-test-coupons').Devcon26TestCouponInput) {
  return fetchJson<{ coupon: import('@/lib/devcon26-test-coupons').Devcon26TestCouponCreated }>(`/api/annual-conference/${year}/ticketing/test-coupons`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}

export function toggleDevcon26TestCoupon(year: string, couponId: string, enabled: boolean) {
  return fetchJson<{ coupon: { id: string; enabled: boolean } }>(`/api/annual-conference/${year}/ticketing/test-coupons/${couponId}`, {
    method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
  });
}

export function fetchAnnualConferenceTicketEmailDeliveries(year: string, input: {
  page?: number;
  pageSize?: number;
  status?: AnnualConferenceTicketEmailDeliveryStatus;
  registrationId?: string;
  recipient?: string;
} = {}) {
  const params = new URLSearchParams();

  if (input.page) params.set('page', String(input.page));
  if (input.pageSize) params.set('page_size', String(input.pageSize));
  if (input.status) params.set('status', input.status);
  if (input.registrationId) params.set('registration_id', input.registrationId);
  if (input.recipient) params.set('recipient', input.recipient);
  const query = params.size ? `?${params}` : '';

  return fetchJson<AnnualConferenceTicketEmailDeliveriesResponse>(`/api/annual-conference/${year}/ticketing/email-deliveries${query}`, {
    credentials: 'include',
  });
}

export function retryAnnualConferenceTicketEmailDelivery(year: string, deliveryId: string) {
  return fetchJson<{ delivery: AnnualConferenceTicketEmailDelivery }>(
    `/api/annual-conference/${year}/ticketing/email-deliveries/${deliveryId}/retry`,
    { method: 'POST', credentials: 'include' },
  );
}

export function fetchAnnualConferenceEditions() {
  return fetchJson<AnnualConferenceEditionsResponse>('/api/annual-conference/editions', {
    credentials: 'include',
  });
}

export function createAnnualConferenceEdition(input: AnnualConferenceEditionCreateInput) {
  return fetchJson<AnnualConferenceEdition>('/api/annual-conference/editions', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function createAnnualConferencePhase(year: string, input: AnnualConferencePhaseCreateInput) {
  return fetchJson<AnnualConferencePhase>(`/api/annual-conference/${year}/phases`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateAnnualConferencePhase(
  year: string,
  phaseId: string,
  input: AnnualConferencePhaseUpdateInput,
) {
  return fetchJson<AnnualConferencePhase>(`/api/annual-conference/${year}/phases/${phaseId}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function deleteAnnualConferencePhase(year: string, phaseId: string) {
  return fetchJson<{ deleted: true; tasks_unassigned: number }>(`/api/annual-conference/${year}/phases/${phaseId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
}

export function reorderAnnualConferencePhases(year: string, phaseIds: string[]) {
  return fetchJson<{ phases: AnnualConferencePhase[] }>(`/api/annual-conference/${year}/phases/order`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phase_ids: phaseIds }),
  });
}

export function createAnnualConferenceTask(year: string, input: AnnualConferenceTaskCreateInput) {
  return fetchJson<AnnualConferenceTask>(`/api/annual-conference/${year}/work-plan`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateAnnualConferenceTask(
  year: string,
  taskId: string,
  input: AnnualConferenceTaskUpdateInput,
) {
  return fetchJson<AnnualConferenceTask>(`/api/annual-conference/${year}/work-plan/${taskId}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function deleteAnnualConferenceTask(year: string, taskId: string) {
  return fetchJson<{ deleted: true }>(`/api/annual-conference/${year}/work-plan/${taskId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
}

export function summarizeRouteFeedback(submissions: RouteFeedbackSubmission[]): RouteFeedbackSummary {
  return {
    total: submissions.length,
    new: submissions.filter((item) => item.status === 'new').length,
    reviewing: submissions.filter((item) => item.status === 'reviewing').length,
    done: submissions.filter((item) => item.status === 'done').length,
    wont_fix: submissions.filter((item) => item.status === 'wont_fix').length,
  };
}

export function fetchOverview() {
  return fetchJson<OverviewResponse>('/api/overview');
}

export function fetchEvents() {
  return fetchJson<Event[]>('/api/events');
}

export function fetchEventSubmissions(status: EventSubmissionQueueFilter | 'all' = 'all') {
  const query = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`;

  return fetchJson<AdminEventSubmissionsResponse>(`/api/admin/event-submissions${query}`, { credentials: 'include' });
}

export function approveEventSubmission(submissionId: string, publish = true) {
  return fetchJson<{ submission: EventSubmission; event_id: string }>(
    `/api/admin/event-submissions/${encodeURIComponent(submissionId)}/approve`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publish }),
    },
  );
}

export function rejectEventSubmission(submissionId: string, input: {
  category: EventSubmissionRejectionCategory;
  organizer_message?: string;
  internal_note?: string;
}) {
  return fetchJson<{ submission: EventSubmission }>(
    `/api/admin/event-submissions/${encodeURIComponent(submissionId)}/reject`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function reviewEventSubmissionAmendment(amendmentId: string, input: { approve: boolean; organizer_message?: string }) {
  return fetchJson<{ amendment: import('@/types').EventSubmissionAmendment }>(`/api/admin/event-submission-amendments/${encodeURIComponent(amendmentId)}/review`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}

export function withdrawEventSubmission(submissionId: string, organizer_message: string) {
  return fetchJson<{ submission: EventSubmission }>(`/api/admin/event-submissions/${encodeURIComponent(submissionId)}/withdraw`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizer_message }),
  });
}

export function fetchEventSubmissionManagementLink(submissionId: string) {
  return fetchJson<{ management_url: string; expires_at: string }>(
    `/api/admin/event-submissions/${encodeURIComponent(submissionId)}/management-link`,
    { method: 'POST', credentials: 'include' },
  );
}

export function retryEventSubmissionEmail(submissionId: string, kind: EventSubmissionEmailKind) {
  return fetchJson<{ accepted: true; kind: EventSubmissionEmailKind }>(
    `/api/admin/event-submissions/${encodeURIComponent(submissionId)}/emails/${encodeURIComponent(kind)}/retry`,
    {
      method: 'POST',
      credentials: 'include',
    },
  );
}

export function retryEventSubmissionReplySlackAlert(submissionId: string, replyId: string) {
  return fetchJson<{ sent: true }>(
    `/api/admin/event-submissions/${encodeURIComponent(submissionId)}/replies/${encodeURIComponent(replyId)}/slack/retry`,
    {
      method: 'POST',
      credentials: 'include',
    },
  );
}

export function createNativeEvent(input: Record<string, unknown>) {
  return fetchJson<CreateNativeEventResponse>('/api/events', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function searchGhanaVenues(query: string, signal?: AbortSignal) {
  const search = new URLSearchParams({ q: query });

  return fetchJson<{ venues: GhanaVenueSuggestion[] }>(`/api/admin/venues/search?${search}`, {
    credentials: 'include',
    signal,
  });
}

export function fetchEventChecklist(eventId: string) {
  return fetchJson<EventChecklistResponse>(`/api/events/${eventId}/checklist`);
}

export function fetchEventById(eventId: string) {
  return fetchJson<Event>(`/api/events/${eventId}`);
}

export function updateEventById(eventId: string, input: Record<string, unknown>) {
  return fetchJson<Event>(`/api/events/${eventId}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export type EventSlackAnnouncement = {
  event_id: string;
  source: 'organizer' | 'public submission';
  status: 'pending' | 'sent' | 'failed';
  attempt_count: number;
  last_attempt_at: string | null;
  sent_at: string | null;
  last_error: string | null;
  provider_channel_id: string | null;
  provider_message_ts: string | null;
  message_updated_at: string | null;
  message_update_last_error: string | null;
};

export type EventSlackAnnouncementResponse = {
  announcement: EventSlackAnnouncement | null;
  eligible: boolean;
  dispatched?: boolean;
  website: {
    state: 'not_published' | 'pending' | 'published' | 'failed';
    url: string;
    http_status: number | null;
  };
  slack_url: string | null;
  /** @deprecated Use website.state instead. */
  website_ready?: boolean;
  /** @deprecated Use website.http_status instead. */
  website_status?: number | null;
};

export function fetchEventSlackAnnouncement(eventId: string) {
  return fetchJson<EventSlackAnnouncementResponse>(`/api/events/${eventId}/slack-announcement`, {
    credentials: 'include',
  });
}

export function sendEventSlackAnnouncement(eventId: string) {
  return fetchJson<EventSlackAnnouncementResponse>(`/api/events/${eventId}/slack-announcement`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export type EventPageMonitorDifference = {
  field: 'source_url' | 'final_url' | 'name' | 'starts_at' | 'ends_at' | 'location' | 'event_status' | 'registration_url';
  expected: string | null;
  observed: string | null;
};

export type EventPageMonitor = {
  event_id: string;
  source_url: string;
  status: 'pending' | 'unchanged' | 'changed' | 'warning' | 'unavailable' | 'unmonitorable';
  differences: EventPageMonitorDifference[];
  consecutive_failures: number;
  last_http_status: number | null;
  last_error: string | null;
  last_checked_at: string | null;
  next_check_at: string | null;
};

export type EventPageMonitorOrganizerContact = { name: string; email: string };

export type EventPageMonitorResponse = {
  monitor: EventPageMonitor | null;
  eligible: boolean;
  organizer_contact: EventPageMonitorOrganizerContact | null;
};

export function fetchEventPageMonitor(eventId: string) {
  return fetchJson<EventPageMonitorResponse>(`/api/events/${eventId}/page-monitor`, { credentials: 'include' });
}

export function checkEventPageNow(eventId: string) {
  return fetchJson<EventPageMonitorResponse>(`/api/events/${eventId}/page-monitor/check`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
  });
}

export function deleteEventById(eventId: string, mode: 'archive' | 'hard' = 'archive') {
  const query = new URLSearchParams({ mode }).toString();

  return fetchJson<{ ok: true; mode: 'archive' | 'hard'; event?: Event }>(`/api/events/${eventId}?${query}`, {
    method: 'DELETE',
    credentials: 'include',
  });
}

export function restoreArchivedEvent(eventId: string) {
  return fetchJson<Event>(`/api/events/${eventId}/restore`, {
    method: 'POST',
    credentials: 'include',
  });
}

export function fetchPublicMeetups() {
  return fetchJson<PublicMeetupsResponse>('/api/public/meetups', {
    cache: 'no-store',
  });
}

export function fetchPublicMeetup(slug: string) {
  return fetchJson<PublicMeetupResponse>(`/api/public/meetups/${encodeURIComponent(slug)}`, {
    cache: 'no-store',
  });
}

export function fetchAdminEventPreview() {
  return fetchJson<AdminEventPreviewResponse>('/api/admin/events-preview', {
    cache: 'no-store',
    credentials: 'include',
  });
}

export function fetchAdminEventPreviewDetail(slug: string) {
  return fetchJson<AdminEventPreviewDetailResponse>(`/api/admin/events-preview/${encodeURIComponent(slug)}`, {
    cache: 'no-store',
    credentials: 'include',
  });
}

export function fetchPublicArchive() {
  return fetchJson<PublicArchiveResponse>('/api/public/archive', {
    cache: 'no-store',
  });
}

export function fetchPublicArchiveEvent(eventId: string) {
  return fetchJson<PublicArchiveEventResponse>(`/api/public/archive/${eventId}`, {
    cache: 'no-store',
  });
}

export function fetchPublicHome() {
  return fetchJson<PublicHomeResponse>('/api/public/home', {
    cache: 'no-store',
  });
}

export function fetchPublicEventRegistration(eventKey: string) {
  return fetchJson<PublicEventRegistrationResponse>(`/api/registration/events/${encodeURIComponent(eventKey)}`, {
    cache: 'no-store',
  });
}

export function preflightPublicEmail(email: string) {
  return fetchJson<{
    accepted: true;
    status: 'deliverable' | 'unknown';
    normalized_email: string;
  }>('/api/public/email-preflight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

export function submitEventRegistration(
  eventKey: string,
  input: {
    name: string;
    email: string;
    turnstile_action?: string;
    turnstile_token?: string;
  },
) {
  return fetchJson<{
    accepted: true;
    message: string;
  }>(`/api/registration/events/${encodeURIComponent(eventKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function fetchEventRegistrations(eventId: string) {
  return fetchJson<AdminEventRegistrationsResponse>(`/api/events/${eventId}/registrations`, {
    credentials: 'include',
  });
}

export type EventSpeakerSubmissionsResponse = {
  event_id: string;
  counts: Record<string, number>;
  submissions: SpeakerSubmission[];
};

export function fetchEventSpeakerSubmissions(eventId: string) {
  return fetchJson<EventSpeakerSubmissionsResponse>(`/api/events/${eventId}/speaker-submissions`, {
    cache: 'no-store',
    credentials: 'include',
  });
}

export function decideEventSpeakerSubmission(
  submissionId: string,
  status: 'selected' | 'not_selected',
) {
  return fetchJson<{ submission: SpeakerSubmission; token: string | null }>(`/api/speaker-submissions/${submissionId}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, expires_in_days: 7 }),
  });
}

export function updateEventRegistrationCampaign(
  eventId: string,
  input: Partial<Pick<EventRegistrationCampaign, 'status' | 'description' | 'capacity' | 'blast_transactional_reserve' | 'opens_at' | 'closes_at'>>,
) {
  return fetchJson<EventRegistrationCampaign>(`/api/events/${eventId}/registrations`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function checkInEventRegistration(eventId: string, registrationId: string) {
  return fetchJson<{ checked_in_at: string }>(`/api/events/${eventId}/registrations/${registrationId}/check-in`, {
    method: 'POST',
    credentials: 'include',
  });
}

export function undoCheckInEventRegistration(eventId: string, registrationId: string) {
  return fetchJson<{ ok: true }>(`/api/events/${eventId}/registrations/${registrationId}/check-in`, {
    method: 'DELETE',
    credentials: 'include',
  });
}

export function cancelEventRegistration(eventId: string, registrationId: string) {
  return fetchJson<{ ok: true; promoted_registration_id: string | null }>(`/api/events/${eventId}/registrations/${registrationId}/cancel`, {
    method: 'POST',
    credentials: 'include',
  });
}

export function removeEventRegistration(eventId: string, registrationId: string) {
  return fetchJson<{ ok: true }>(`/api/events/${eventId}/registrations/${registrationId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
}

export function processEventRegistrationEmails(eventId: string) {
  return fetchJson<{ accepted_count: number; delayed_count: number }>(`/api/events/${eventId}/registration-emails/process`, {
    method: 'POST',
    credentials: 'include',
  });
}

export function fetchEventBlasts(eventId: string) {
  return fetchJson<EventBlastsResponse>(`/api/events/${eventId}/blasts`, { credentials: 'include' });
}

export function createEventBlast(
  eventId: string,
  input: { subject: string; body: string; scheduled_for?: string | null; outline?: Array<{ title: string; lead: string | null }> },
) {
  return fetchJson<{ blast: EventBlast; delivery: 'waiting' | 'preparing' | 'scheduled' | 'sent' | 'needs_capacity' | 'failed'; capacity: BlastCapacity; error?: string }>(
    `/api/events/${eventId}/blasts`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function retryEventBlast(eventId: string, blastId: string) {
  return fetchJson<{ blast: EventBlast; delivery: 'waiting' | 'preparing' | 'scheduled' | 'sent' | 'failed' }>(
    `/api/events/${eventId}/blasts/${blastId}/retry`,
    {
      method: 'POST',
      credentials: 'include',
    },
  );
}

export function fetchFeedbackMonths() {
  return fetchJson<FeedbackMonthsResponse>('/api/feedback/monthly');
}

export function fetchRouteFeedbackInbox() {
  return fetchJson<RouteFeedbackInboxResponse>('/api/feedback/inbox');
}

export function fetchAdminSession() {
  return fetchJson<AdminSessionResponse>('/api/auth/session', { credentials: 'include' });
}

export function fetchFeedbackEventStatus(eventId: string) {
  return fetchJson<FeedbackEventStatusResponse>(`/api/feedback/events/${eventId}/status`, { credentials: 'include' });
}

export function fetchAdminOrganizers() {
  return fetchJson<OrganizerMembershipsResponse>('/api/admin/organizers', { credentials: 'include' });
}

export function fetchAdminAccessRequests() {
  return fetchJson<AdminAccessRequestsResponse>('/api/admin/access-requests', { credentials: 'include' });
}

export function fetchAdminAuditLog(filters: { actor?: string; action?: string; target_type?: string; limit?: string } = {}) {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();

  return fetchJson<AdminAuditLogResponse>(`/api/admin/audit-log${query ? `?${query}` : ''}`, { credentials: 'include' });
}

export function fetchAdminEmailPreviews() {
  return fetchJson<AdminEmailPreviewsResponse>('/api/admin/email-previews', { credentials: 'include' });
}

export function fetchAdminArchivedEvents() {
  return fetchJson<AdminArchivedEventsResponse>('/api/admin/archived-events', { credentials: 'include' });
}

export function fetchAdminShortLinks() {
  return fetchJson<AdminShortLinksResponse>('/api/admin/short-links', { credentials: 'include' });
}

export function ensureAdminShortLink(input: { destination: AdminShortLink['destination']; event_id?: string; conference_year?: number }) {
  return fetchJson<AdminShortLink & { destination_path: string; created: boolean }>('/api/admin/short-links/ensure', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}

export function regenerateAdminShortLink(id: string) {
  return fetchJson<AdminShortLink>(`/api/admin/short-links/${encodeURIComponent(id)}/regenerate`, { method: 'POST', credentials: 'include' });
}

export function revokeAdminShortLink(id: string) {
  return fetchJson<AdminShortLink>(`/api/admin/short-links/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' });
}

export interface AnnualConferenceWebsiteSponsorItem {
  id: string;
  category: 'sponsors' | 'media' | 'community' | 'showcase';
  name: string;
  url: string | null;
  backgroundColor: string | null;
  logoUrl: string;
  logoVersion: string | null;
  seedLogoUrl: string | null;
  hasUploadedLogo: boolean;
  sortOrder: number;
  updatedAt: string;
  updatedBy: string;
}

export interface AnnualConferenceWebsiteSponsorsResponse {
  year: number;
  initialized: boolean;
  categories: Array<{
    id: 'sponsors' | 'media' | 'community' | 'showcase';
    label: string;
    singularLabel: string;
    description: string;
    isSponsor: boolean;
  }>;
  sponsors: AnnualConferenceWebsiteSponsorItem[];
}

export class WebsiteSponsorProgrammeConflictError extends Error {
  readonly referencingSessions: string[];

  readonly referencingCount: number;

  constructor(message: string, referencingSessions: string[], referencingCount: number) {
    super(message);
    this.referencingSessions = referencingSessions;
    this.referencingCount = referencingCount;
  }
}

export interface AnnualConferenceWebsiteMerchItem {
  id: string;
  kind: 'shirt' | 'tote';
  name: string;
  description: string;
  material: string;
  detail: string;
  imageUrl: string | null;
  imageVersion: string | null;
  priceMinor: number | null;
  availableForSale: boolean;
  availableSizes: string[];
}

export interface AnnualConferenceWebsiteMerchResponse {
  year: number;
  visible: boolean;
  pickupLocation: string;
  updatedAt: string | null;
  updatedBy: string | null;
  items: AnnualConferenceWebsiteMerchItem[];
}

export interface AnnualConferenceMerchOrderItem {
  item_id: string;
  item_name: string;
  kind: 'shirt' | 'tote';
  size: string | null;
  quantity: number;
  unit_price_minor: number;
  line_total_minor: number;
}

export interface AnnualConferenceMerchOrder {
  id: string;
  reference: string;
  pickupCode: string;
  paymentMode: 'live' | 'test';
  status: 'pending' | 'paid' | 'failed';
  fulfillmentMethod?: 'pickup' | 'courier';
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  subtotalMinor: number;
  processingFeeMinor: number;
  totalMinor: number;
  currency: 'GHS';
  paidAt: string | null;
  confirmationEmailSentAt: string | null;
  fulfilledAt: string | null;
  fulfilledBy: string | null;
  createdAt: string;
  items: AnnualConferenceMerchOrderItem[];
}

export interface AnnualConferenceMerchOrdersResponse {
  year: number;
  orders: AnnualConferenceMerchOrder[];
}

export function fetchAnnualConferenceWebsiteMerch(year: string) {
  return fetchJson<AnnualConferenceWebsiteMerchResponse>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-merch`,
    { credentials: 'include' },
  );
}

export function updateAnnualConferenceWebsiteMerch(
  year: string,
  payload: boolean | { visible?: boolean; pickupLocation?: string },
) {
  const body = typeof payload === 'boolean' ? { visible: payload } : payload;

  return fetchJson<AnnualConferenceWebsiteMerchResponse>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-merch`,
    {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}

export function uploadAnnualConferenceWebsiteMerchImage(year: string, itemId: string, file: File) {
  const formData = new FormData();

  formData.append('image', file);

  return fetchJson<{ item: AnnualConferenceWebsiteMerchItem }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-merch/items/${encodeURIComponent(itemId)}/image`,
    {
      method: 'POST',
      credentials: 'include',
      body: formData,
    },
  );
}

export function clearAnnualConferenceWebsiteMerchImage(year: string, itemId: string) {
  return fetchJson<{ item: AnnualConferenceWebsiteMerchItem }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-merch/items/${encodeURIComponent(itemId)}/image`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
}

export function updateAnnualConferenceWebsiteMerchItem(
  year: string,
  itemId: string,
  payload: { priceMinor: number | null; availableForSale: boolean },
) {
  return fetchJson<{ item: AnnualConferenceWebsiteMerchItem }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-merch/items/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function fetchAnnualConferenceWebsiteMerchOrders(year: string) {
  return fetchJson<AnnualConferenceMerchOrdersResponse>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-merch/orders`,
    { credentials: 'include' },
  );
}

export function fulfillAnnualConferenceWebsiteMerchOrder(
  year: string,
  orderId: string,
  fulfilled: boolean,
) {
  return fetchJson<{ order: AnnualConferenceMerchOrder }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-merch/orders/${encodeURIComponent(orderId)}/fulfill`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fulfilled }),
    },
  );
}

export function fetchAnnualConferenceWebsiteSponsors(year: string) {
  return fetchJson<AnnualConferenceWebsiteSponsorsResponse>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-sponsors`,
    { credentials: 'include' },
  );
}

export function createAnnualConferenceWebsiteSponsor(year: string, formData: FormData) {
  return fetchJson<{ sponsor: AnnualConferenceWebsiteSponsorItem }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-sponsors`,
    {
      method: 'POST',
      credentials: 'include',
      body: formData,
    },
  );
}

export function updateAnnualConferenceWebsiteSponsor(
  year: string,
  sponsorId: string,
  input: {
    name?: string;
    category?: 'sponsors' | 'media' | 'community' | 'showcase';
    url?: string | null;
    backgroundColor?: string | null;
    logoUrl?: string | null;
  },
) {
  return fetchJson<{ sponsor: AnnualConferenceWebsiteSponsorItem }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-sponsors/${encodeURIComponent(sponsorId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function uploadAnnualConferenceWebsiteSponsorLogo(year: string, sponsorId: string, file: File) {
  const formData = new FormData();

  formData.set('logo', file);

  return fetchJson<{ sponsor: AnnualConferenceWebsiteSponsorItem }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-sponsors/${encodeURIComponent(sponsorId)}/logo`,
    {
      method: 'PUT',
      credentials: 'include',
      body: formData,
    },
  );
}

export function clearAnnualConferenceWebsiteSponsorLogo(year: string, sponsorId: string) {
  return fetchJson<{ sponsor: AnnualConferenceWebsiteSponsorItem }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-sponsors/${encodeURIComponent(sponsorId)}/logo`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
}

export interface AnnualConferenceRegistrationPassResponse {
  edition: {
    year: number;
    label: string;
    name: string;
    date: string | null;
    venue: string;
  };
  pass: {
    ticket_id: string;
    name: string;
    email: string;
    role_label: string;
    status: 'issued' | 'checked_in';
    checked_in_at: string | null;
    qr_token: string;
  };
  walk_in_registration: {
    url: string;
  };
  can_scan_check_in: boolean;
  check_in_open: boolean;
}

export function fetchAnnualConferenceRegistrationPass(year: string) {
  return fetchJson<AnnualConferenceRegistrationPassResponse>(
    `/api/annual-conference/${encodeURIComponent(year)}/registration-pass`,
    { credentials: 'include' },
  );
}

export function reorderAnnualConferenceWebsiteSponsors(
  year: string,
  category: 'sponsors' | 'media' | 'community' | 'showcase',
  orderedIds: string[],
) {
  return fetchJson<{ sponsors: AnnualConferenceWebsiteSponsorItem[] }>(
    `/api/annual-conference/${encodeURIComponent(year)}/website-sponsors/order`,
    {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, ordered_ids: orderedIds }),
    },
  );
}

export async function deleteAnnualConferenceWebsiteSponsor(
  year: string,
  sponsorId: string,
  unlinkProgramme = false,
): Promise<{ deleted: true; id: string }> {
  const query = unlinkProgramme ? '?unlink_programme=true' : '';
  const response = await protectedFetch(
    `/api/annual-conference/${encodeURIComponent(year)}/website-sponsors/${encodeURIComponent(sponsorId)}${query}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
  const payload = await response.json().catch(() => null) as {
    deleted?: true;
    id?: string;
    error?: string;
    code?: string;
    referencing_sessions?: string[];
    referencing_count?: number;
  } | null;

  if (!response.ok) {
    if (response.status === 409 && payload?.code === 'programme_reference_conflict') {
      throw new WebsiteSponsorProgrammeConflictError(
        payload.error ?? 'This sponsor is linked to programme sessions.',
        Array.isArray(payload.referencing_sessions) ? payload.referencing_sessions : [],
        typeof payload.referencing_count === 'number' ? payload.referencing_count : 1,
      );
    }

    throw new Error(payload?.error ?? `Request failed: ${response.status}`);
  }

  return { deleted: true, id: payload?.id ?? sponsorId };
}

export interface AnnualConferenceWebsiteResourcesResponse {
  year: number;
  resources: OrganizerWebsiteResource[];
}

export interface AnnualConferenceWebsiteResourceCreateInput {
  title: string;
  description?: string | null;
  url: string;
  kind?: WebsiteResourceKind;
  category?: string | null;
  featured?: boolean;
  published?: boolean;
}

export interface AnnualConferenceWebsiteResourceUpdateInput {
  title?: string;
  description?: string | null;
  url?: string;
  kind?: WebsiteResourceKind;
  category?: string | null;
  featured?: boolean;
  published?: boolean;
}

export function fetchAnnualConferenceWebsiteResources(year: string) {
  return fetchJson<AnnualConferenceWebsiteResourcesResponse>(
    `/api/admin/annual-conference/${encodeURIComponent(year)}/website-resources`,
    { credentials: 'include' },
  );
}

export function createAnnualConferenceWebsiteResource(
  year: string,
  input: AnnualConferenceWebsiteResourceCreateInput,
) {
  return fetchJson<{ resource: OrganizerWebsiteResource }>(
    `/api/admin/annual-conference/${encodeURIComponent(year)}/website-resources`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function updateAnnualConferenceWebsiteResource(
  year: string,
  resourceId: string,
  input: AnnualConferenceWebsiteResourceUpdateInput,
) {
  return fetchJson<{ resource: OrganizerWebsiteResource }>(
    `/api/admin/annual-conference/${encodeURIComponent(year)}/website-resources/${encodeURIComponent(resourceId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function deleteAnnualConferenceWebsiteResource(year: string, resourceId: string) {
  return fetchJson<{ deleted: true; id: string }>(
    `/api/admin/annual-conference/${encodeURIComponent(year)}/website-resources/${encodeURIComponent(resourceId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
}

export function reorderAnnualConferenceWebsiteResources(year: string, orderedIds: string[]) {
  return fetchJson<{ resources: OrganizerWebsiteResource[] }>(
    `/api/admin/annual-conference/${encodeURIComponent(year)}/website-resources/reorder`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: orderedIds }),
    },
  );
}

export interface AnnualConferenceFinanceResponse {
  edition_id: string;
  budgets: AnnualConferenceFinanceBudgetLine[];
  entries: AnnualConferenceFinanceEntry[];
  income_amendments: AnnualConferenceFinanceIncomeAmendment[];
  income_receipts: AnnualConferenceFinanceIncomeReceipt[];
  live_tickets: AnnualConferenceFinanceLiveTickets;
  summary: AnnualConferenceFinanceSummary;
  permissions: {
    can_manage: boolean;
  };
}

export function fetchAnnualConferenceFinance(year: string) {
  return fetchJson<AnnualConferenceFinanceResponse>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance`,
    { credentials: 'include' },
  );
}

export function createAnnualConferenceFinanceBudget(
  year: string,
  input: AnnualConferenceFinanceBudgetLineInput,
) {
  return fetchJson<{ budget: AnnualConferenceFinanceBudgetLine }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/budgets`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function updateAnnualConferenceFinanceBudget(
  year: string,
  budgetId: string,
  input: AnnualConferenceFinanceBudgetLineInput,
) {
  return fetchJson<{ budget: AnnualConferenceFinanceBudgetLine }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/budgets/${encodeURIComponent(budgetId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function createAnnualConferenceFinanceEntry(
  year: string,
  input: AnnualConferenceFinanceEntryInput,
) {
  return fetchJson<{ entry: AnnualConferenceFinanceEntry }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/entries`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function updateAnnualConferenceFinanceEntry(
  year: string,
  entryId: string,
  input: AnnualConferenceFinanceEntryInput,
) {
  return fetchJson<{ entry: AnnualConferenceFinanceEntry }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/entries/${encodeURIComponent(entryId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function amendAnnualConferenceIncomeExpectation(
  year: string,
  entryId: string,
  input: AnnualConferenceFinanceIncomeExpectationAmendmentInput,
) {
  return fetchJson<{ entry: AnnualConferenceFinanceEntry }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/entries/${encodeURIComponent(entryId)}/expected`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function recordAnnualConferenceIncomeReceipt(
  year: string,
  entryId: string,
  input: Omit<AnnualConferenceFinanceIncomeReceiptInput, 'idempotency_key'> & { idempotency_key?: string },
) {
  return fetchJson<{ entry: AnnualConferenceFinanceEntry }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/entries/${encodeURIComponent(entryId)}/receipts`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function cancelAnnualConferenceIncomeExpectation(
  year: string,
  entryId: string,
  input: AnnualConferenceFinanceIncomeCancellationInput,
) {
  return fetchJson<{ entry: AnnualConferenceFinanceEntry }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/entries/${encodeURIComponent(entryId)}/cancel`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function fetchAnnualConferenceFinanceReceipts(year: string, entryId?: string) {
  const query = entryId ? `?entryId=${encodeURIComponent(entryId)}` : '';

  return fetchJson<{ receipts: AnnualConferenceFinanceReceipt[] }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/receipts${query}`,
    { credentials: 'include' },
  );
}

export function uploadAnnualConferenceFinanceReceipt(
  year: string,
  file: File,
  options: {
    entryId?: string | null;
    notes?: string | null;
    onProgress?: (percent: number | null) => void;
  } = {},
) {
  const body = new FormData();

  body.append('file', file);
  if (options.entryId) body.append('entry_id', options.entryId);
  if (options.notes?.trim()) body.append('notes', options.notes.trim());

  return uploadMultipart<{ receipt: AnnualConferenceFinanceReceipt }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/receipts`,
    body,
    { onProgress: options.onProgress },
  );
}

export function updateAnnualConferenceFinanceReceipt(
  year: string,
  receiptId: string,
  input: { entry_id?: string | null; notes?: string | null },
) {
  return fetchJson<{ receipt: AnnualConferenceFinanceReceipt }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/receipts/${encodeURIComponent(receiptId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function deleteAnnualConferenceFinanceReceipt(year: string, receiptId: string) {
  return fetchJson<{ ok: true }>(
    `/api/annual-conference/${encodeURIComponent(year)}/finance/receipts/${encodeURIComponent(receiptId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
}

export function annualConferenceFinanceReceiptFileUrl(
  year: string,
  receiptId: string,
  options: { inline?: boolean } = {},
): string {
  const path = `/api/annual-conference/${encodeURIComponent(year)}/finance/receipts/${encodeURIComponent(receiptId)}/file${options.inline ? '?inline=1' : ''}`;
  const apiBase = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '');
  const splitApi = import.meta.env.VITE_FORCE_API_BASE_URL === 'true' && apiBase;

  return splitApi ? `${apiBase}${path}` : path;
}
