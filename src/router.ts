import { createRouter, createWebHistory } from "vue-router";
import {
  ADMIN_OAUTH_REDIRECT_STORAGE_KEY,
  adminPath,
  isAdminPath,
  safeInternalAppPath,
} from "./admin-routes";
import {
  ACTIVE_ANNUAL_CONFERENCE_EDITION,
  RESTRICTED_CONFERENCE_HOME,
  restrictedConferencePlaces,
  annualConferenceRegistrationTarget,
  annualConferencePath,
  canManageWebsiteMerch,
  canManageWebsiteResources,
  canManageWebsiteSponsors,
  mobileAnnualConferencePath,
  volunteerCanAccessOrganizerPath,
} from "./annual-conference";
import { hasAnyAnnualConferenceCapability } from "@/lib/annual-conference-capabilities";
import { TICKETING_VIEW_CAPABILITIES } from './ticketing-navigation';
import {
  fetchAdminSession,
  fetchRestrictedConferenceAccess,
  fetchAnnualConferenceWorkPlan,
  fetchEventById,
  queryKeys,
  type AdminSessionResponse,
} from "./lib/api";
import { isCommunitySubmissionEvent } from "./lib/community-submission-event";
import { queryClient } from "./lib/query";
import { readOrganizerSessionLock } from "./lib/organizer-session-continuation";
import {
  SYSTEM_DESIGN_PARTICIPANT_ROUTE_NAME,
  systemDesignParticipantRoute,
} from "./system-design-participant-route";
import { SYSTEM_DESIGN_PRESENTER_ROUTE_NAME } from "./system-design-presenter-route";
import { volunteerIntakeRoutes } from "./volunteer-intake-route";
import {
  matchesOrganizerPhoneViewport,
  ORGANIZER_PHONE_CHECK_IN_ROUTE_NAME,
  ORGANIZER_PHONE_EVENT_BLASTS_ROUTE_NAME,
  ORGANIZER_PHONE_EVENT_ROUTE_NAME,
  ORGANIZER_PHONE_EVENTS_ROUTE_NAME,
  ORGANIZER_PHONE_EVENTS_ROUTE_PATH,
  ORGANIZER_PHONE_ANNUAL_CONFERENCE_ROUTE_NAME,
  ORGANIZER_PHONE_ROUTE_PATH,
  organizerViewportRedirect,
} from "./organizer-viewport";
import {
  CONFERENCE_SPEAKER_INTAKE_ROUTE_NAME,
  SPEAKER_TALK_INTAKE_ROUTE_NAME,
  conferenceSpeakerIntakeRoute,
  speakerTalkIntakeRoute,
} from "./speaker-intake-route";
import { registerDevCon26AnnualCfpRedirectGuard } from "./devcon26-annual-cfp-redirect-guard";

const ORGANIZER_TITLE = "DevCongress | Organizers";
const FEEDBACK_TITLE = "DevCongress | Feedback";
const FEEDBACK_DISPLAY_TITLE = "DevCongress | Feedback Display";
const REGISTRATION_DISPLAY_TITLE = "DevCongress | Registration Display";
const SPEAKER_TALK_INTAKE_TITLE = "DevCongress | Archive Details";
const CFP_TITLE = "DevCongress | Call for Presentations";
const REGISTRATION_TITLE = "DevCongress | Registration";
const VOLUNTEER_TITLE = "DevCongress | Volunteer";
const VOLUNTEER_DISPLAY_TITLE = "DevCongress | Volunteer Display";
const ANNUAL_CONFERENCE_TITLE = "DevCongress | Annual Conference";
const SYSTEM_DESIGN_PARTICIPANT_TITLE =
  "DevCongress | System Design Learning Room";
const VOLUNTEER_FOLLOW_UP_FORM_PREVIEW_PATH = adminPath(
  "annual-conference/2026/volunteers/follow-up-preview",
);
const VOLUNTEER_FOLLOW_UP_FORM_PREVIEW_ROUTE =
  "admin-volunteer-follow-up-form-preview";
const VOLUNTEER_FOLLOW_UP_TEST_PATH = "/volunteer/follow-up/test";
const ownerOnlyPaths = new Set([
  adminPath("audit-log"),
  adminPath("present-forms"),
  adminPath("present-forms/display"),
]);
const NotFoundView = () => import("./views/NotFoundView.vue");
const FeedbackView = () => import("./views/FeedbackView.vue");
const CfpView = () => import("./views/CfpView.vue");
const EventRegistrationView = () => import("./views/EventRegistrationView.vue");
const EventAmendmentView = () => import("./views/EventAmendmentView.vue");
const EventsView = () => import("./views/EventsView.vue");
const EventView = () => import("./views/EventView.vue");
const AdminAuthCallbackView = () =>
  import("./views/admin/AdminAuthCallbackView.vue");
const AdminLoginView = () => import("./views/admin/AdminLoginView.vue");
const AdminAccessRequestView = () => import("./views/admin/AdminAccessRequestView.vue");
const AdminMobileOrganizerView = () =>
  import("./views/admin/AdminMobileOrganizerView.vue");
const AdminMobileEventsView = () =>
  import("./views/admin/AdminMobileEventsView.vue");
const AdminMobileEventView = () =>
  import("./views/admin/AdminMobileEventView.vue");
const AdminMobileEventBlastsView = () =>
  import("./views/admin/AdminMobileEventBlastsView.vue");
const AdminMobileCheckInView = () =>
  import("./views/admin/AdminMobileCheckInView.vue");
const AdminMobileAnnualConferenceView = () =>
  import("./views/admin/AdminMobileAnnualConferenceView.vue");
const AdminEventsWorkspaceView = () =>
  import("./views/admin/AdminEventsWorkspaceView.vue");
const AdminEventsView = () => import("./views/admin/AdminEventsView.vue");
const AdminEventSubmissionsView = () =>
  import("./views/admin/AdminEventSubmissionsView.vue");
const AdminReportsView = () => import("./views/admin/AdminReportsView.vue");
const AdminAttendanceView = () =>
  import("./views/admin/AdminAttendanceView.vue");
const AdminFeedbackDisplayView = () =>
  import("./views/admin/AdminFeedbackDisplayView.vue");
const AdminRegistrationDisplayView = () =>
  import("./views/admin/AdminRegistrationDisplayView.vue");
const AdminAnnualConferenceView = () =>
  import("./views/admin/AdminAnnualConferenceView.vue");
const AdminAnnualConferenceWorkPlanView = () =>
  import("./views/admin/AdminAnnualConferenceWorkPlanView.vue");
const AdminVolunteerView = () => import("./views/admin/AdminVolunteerView.vue");
const AdminVolunteerDisplayView = () =>
  import("./views/admin/AdminVolunteerDisplayView.vue");
const AdminFeedbackView = () => import("./views/admin/AdminFeedbackView.vue");
const AdminOrganizersView = () =>
  import("./views/admin/AdminOrganizersView.vue");
const AdminAuditLogView = () => import("./views/admin/AdminAuditLogView.vue");
const AdminEventView = () => import("./views/admin/AdminEventView.vue");
const AdminCommunityEventView = () =>
  import("./views/admin/AdminCommunityEventView.vue");
const AdminTalksView = () => import("./views/admin/AdminTalksView.vue");
const AdminSpeakersView = () => import("./views/admin/AdminSpeakersView.vue");
const AdminSystemDesignView = () =>
  import("./views/admin/AdminSystemDesignView.vue");
const SystemDesignPresenterView = () =>
  import("./views/SystemDesignPresenterView.vue");
const SystemDesignRecapView = () => import("./views/SystemDesignRecapView.vue");
const AdminRegistrationsView = () =>
  import("./views/admin/AdminRegistrationsView.vue");

function storedAdminOAuthRedirect(): string {
  try {
    return (
      safeInternalAppPath(
        window.sessionStorage.getItem(ADMIN_OAUTH_REDIRECT_STORAGE_KEY),
      ) ?? adminPath("events")
    );
  } catch {
    return adminPath("events");
  }
}

async function redirectCommunitySubmissionWorkspace(to: {
  params: Record<string, unknown>;
}) {
  if (readOrganizerSessionLock()) return true;

  const eventId =
    typeof to.params.eventId === "string" ? to.params.eventId : "";

  if (!eventId) return true;

  try {
    const event = await queryClient.fetchQuery({
      queryKey: queryKeys.event(eventId),
      queryFn: () => fetchEventById(eventId),
    });

    return isCommunitySubmissionEvent(event)
      ? { path: adminPath(`events/${eventId}`) }
      : true;
  } catch {
    // Let the target view present its normal fetch/auth error rather than
    // replacing it with a routing failure.
    return true;
  }
}

async function redirectCommunitySubmissionEvent(to: {
  params: Record<string, unknown>;
}) {
  if (readOrganizerSessionLock()) return true;

  const eventId =
    typeof to.params.eventId === "string" ? to.params.eventId : "";

  if (!eventId) return true;

  try {
    const event = await queryClient.fetchQuery({
      queryKey: queryKeys.event(eventId),
      queryFn: () => fetchEventById(eventId),
    });

    if (isCommunitySubmissionEvent(event)) {
      return { path: adminPath(`events/${eventId}/community`) };
    }
  } catch {
    // The standard event route owns the visible retry state when the event
    // cannot be read; do not turn a temporary API failure into a bad route.
  }

  return true;
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", redirect: adminPath("events") },
    {
      path: "/slack/event-submissions/link",
      name: "slack-reviewer-link",
      component: () => import("./views/SlackReviewerLinkView.vue"),
    },
    {
      path: "/feedback/:eventId",
      name: "event-feedback",
      component: FeedbackView,
    },
    {
      path: "/feedback/c/:year(\\d{4})",
      name: "conference-feedback",
      component: FeedbackView,
    },
    { path: "/cfp/:eventId", name: "event-cfp", component: CfpView },
    { path: "/speak/m/:eventId", name: "monthly-cfp", component: CfpView },
    {
      path: "/speak/c/:year(\\d{4})",
      name: "conference-cfp",
      component: CfpView,
    },
    {
      path: "/r/:eventKey",
      name: "event-registration-short",
      component: EventRegistrationView,
    },
    {
      path: "/register/:eventId",
      name: "event-registration",
      component: EventRegistrationView,
    },
    {
      path: "/event-amendments",
      name: "event-amendment",
      component: EventAmendmentView,
    },
    {
      path: "/event-amendments/:capability",
      name: "event-amendment-legacy",
      component: EventAmendmentView,
    },
    {
      path: "/project-night/manage",
      name: "project-night-management",
      component: () => import("./views/ProjectNightManagementView.vue"),
    },
    systemDesignParticipantRoute,
    {
      path: "/system-design/:eventId",
      name: "system-design-recap",
      component: SystemDesignRecapView,
    },
    {
      path: "/present/system-design/:sessionId",
      name: SYSTEM_DESIGN_PRESENTER_ROUTE_NAME,
      component: SystemDesignPresenterView,
      meta: { requiresOrganizer: true },
    },
    speakerTalkIntakeRoute,
    conferenceSpeakerIntakeRoute,
    ...volunteerIntakeRoutes,
    {
      path: VOLUNTEER_FOLLOW_UP_TEST_PATH,
      name: "volunteer-follow-up-test",
      component: () => import("./views/VolunteerFollowUpView.vue"),
      props: { testMode: true },
    },
    {
      path: "/volunteer/follow-up/:id",
      name: "volunteer-follow-up",
      component: () => import("./views/VolunteerFollowUpView.vue"),
    },
    {
      path: VOLUNTEER_FOLLOW_UP_FORM_PREVIEW_PATH,
      name: VOLUNTEER_FOLLOW_UP_FORM_PREVIEW_ROUTE,
      redirect: { name: "volunteer-follow-up-test" },
    },
    {
      path: adminPath("auth/callback"),
      name: "admin-auth-callback",
      component: AdminAuthCallbackView,
    },
    {
      path: adminPath("login"),
      name: "admin-login",
      component: AdminLoginView,
    },
    {
      path: "/access-request",
      name: "admin-access-request",
      component: AdminAccessRequestView,
    },
    { path: adminPath(), redirect: adminPath("events") },
    {
      path: ORGANIZER_PHONE_ROUTE_PATH,
      name: "admin-mobile",
      component: AdminMobileOrganizerView,
    },
    {
      path: ORGANIZER_PHONE_EVENTS_ROUTE_PATH,
      name: ORGANIZER_PHONE_EVENTS_ROUTE_NAME,
      component: AdminMobileEventsView,
    },
    {
      path: adminPath("mobile/events/:eventId"),
      name: ORGANIZER_PHONE_EVENT_ROUTE_NAME,
      component: AdminMobileEventView,
    },
    {
      path: adminPath("mobile/events/:eventId/blasts"),
      name: ORGANIZER_PHONE_EVENT_BLASTS_ROUTE_NAME,
      component: AdminMobileEventBlastsView,
    },
    {
      path: adminPath("mobile/events/:eventId/check-in"),
      name: ORGANIZER_PHONE_CHECK_IN_ROUTE_NAME,
      component: AdminMobileCheckInView,
      beforeEnter: redirectCommunitySubmissionWorkspace,
    },
    {
      path: adminPath("mobile/annual-conference/:year(\\d{4})"),
      name: ORGANIZER_PHONE_ANNUAL_CONFERENCE_ROUTE_NAME,
      component: AdminMobileAnnualConferenceView,
    },
    {
      path: adminPath("events"),
      component: AdminEventsWorkspaceView,
      children: [
        {
          path: "",
          name: "admin-events",
          component: AdminEventsView,
          props: { embedded: true },
        },
        {
          path: "submissions",
          name: "admin-event-submissions",
          component: AdminEventSubmissionsView,
        },
      ],
    },
    {
      path: adminPath("event-submissions"),
      redirect: adminPath("events/submissions"),
    },
    {
      path: adminPath("website-preview/events"),
      name: "admin-public-events-preview",
      component: EventsView,
    },
    {
      path: adminPath("website-preview/events/:slug"),
      name: "admin-public-event-preview",
      component: EventView,
    },
    {
      path: adminPath("reports"),
      name: "admin-reports",
      component: AdminReportsView,
    },
    {
      path: adminPath("attendance"),
      redirect: to => ({ path: adminPath("reports"), query: { ...to.query, section: "attendance" }, hash: to.hash }),
    },
    {
      path: adminPath("feedback"),
      redirect: to => ({ path: adminPath("reports"), query: { ...to.query, section: "feedback" }, hash: to.hash }),
    },
    {
      path: adminPath("present-forms"),
      name: "admin-present-forms",
      component: () => import("./views/admin/AdminPresentFormsView.vue"),
    },
    {
      path: adminPath("present-forms/display"),
      name: "admin-present-forms-display",
      component: () => import("./views/admin/AdminFormBoardDisplayView.vue"),
    },
    {
      path: adminPath("feedback-display/:eventId"),
      name: "admin-feedback-display",
      component: AdminFeedbackDisplayView,
    },
    {
      path: adminPath("registration-display/:eventId"),
      name: "admin-registration-display",
      component: AdminRegistrationDisplayView,
    },
    {
      path: RESTRICTED_CONFERENCE_HOME,
      name: "admin-restricted-conference",
      component: () => import("./views/admin/AdminRestrictedConferenceView.vue"),
    },
    { path: adminPath("annual-conference"), redirect: annualConferencePath() },
    {
      path: adminPath("annual-conference/:year(\\d{4})/registrations"),
      name: "admin-annual-conference-registrations",
      component: () => import("./views/admin/AdminAnnualConferenceRegistrationsView.vue"),
      beforeEnter: async (to) => {
        if (readOrganizerSessionLock() || restrictedConferenceSession()) return true;

        const year = String(to.params.year);
        const target = await annualConferenceRegistrationRouteTarget(year);

        return target === annualConferencePath("registrations", year) ? true : target;
      },
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/pass"),
      name: "admin-annual-conference-pass",
      component: () => import("./views/admin/AdminAnnualConferencePassView.vue"),
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/check-in"),
      name: "admin-annual-conference-check-in",
      component: () => import("./views/admin/AdminAnnualConferenceCheckInView.vue"),
      beforeEnter: async (to) => {
        if (readOrganizerSessionLock() || restrictedConferenceSession()) return true;

        const year = String(to.params.year);

        return await canOpenAnnualConferenceCheckInRoute(to.params.year)
          ? true
          : annualConferencePath("", year);
      },
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})"),
      name: "admin-annual-conference",
      component: AdminAnnualConferenceView,
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/work-plan"),
      name: "admin-annual-conference-work-plan",
      component: AdminAnnualConferenceWorkPlanView,
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/timeline"),
      redirect: (to) => ({
        path: annualConferencePath("work-plan", String(to.params.year)),
        query: Object.fromEntries(
          Object.entries(to.query).filter(
            ([key]) => key === "phase" || key === "task",
          ),
        ),
      }),
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/speakers"),
      name: "admin-annual-conference-speakers",
      component: () =>
        import("./views/admin/AdminAnnualConferenceSpeakersView.vue"),
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/programme"),
      name: "admin-annual-conference-programme",
      component: () => import("./views/admin/AdminAnnualConferenceProgrammeView.vue"),
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/sponsors"),
      name: "admin-annual-conference-sponsors",
      component: () => import("./views/admin/AdminAnnualConferenceSponsorsView.vue"),
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/resources"),
      name: "admin-annual-conference-resources",
      component: () => import("./views/admin/AdminAnnualConferenceResourcesView.vue"),
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/merch"),
      name: "admin-annual-conference-merch",
      component: () => import("./views/admin/AdminAnnualConferenceMerchView.vue"),
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/feedback"),
      name: "admin-annual-conference-feedback",
      component: AdminFeedbackView,
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/feedback/display"),
      name: "admin-annual-conference-feedback-display",
      component: AdminFeedbackDisplayView,
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/finance"),
      name: "admin-annual-conference-finance",
      component: () => import("./views/admin/AdminAnnualConferenceFinanceView.vue"),
      beforeEnter: async (to) => {
        if (readOrganizerSessionLock() || restrictedConferenceSession()) return true;

        const year = String(to.params.year);

        return await canOpenAnnualConferenceFinanceRoute(year)
          ? true
          : annualConferencePath("", year);
      },
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/ticketing"),
      name: "admin-annual-conference-ticketing",
      component: () => import("./views/admin/AdminAnnualConferenceTicketingView.vue"),
      beforeEnter: async (to) => {
        if (readOrganizerSessionLock() || restrictedConferenceSession()) return true;

        const year = String(to.params.year);

        return await canOpenAnnualConferenceTicketingRoute(year)
          ? true
          : annualConferencePath("", year);
      },
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/volunteers"),
      name: "admin-annual-conference-volunteers",
      component: AdminVolunteerView,
    },
    {
      path: adminPath("annual-conference/:year(\\d{4})/volunteers/display"),
      name: "admin-annual-conference-volunteer-display",
      component: AdminVolunteerDisplayView,
    },
    {
      path: adminPath("volunteers"),
      redirect: annualConferencePath("volunteers"),
    },
    {
      path: adminPath("volunteer-display"),
      redirect: annualConferencePath("volunteers/display"),
    },
    {
      path: adminPath("organizers"),
      name: "admin-organizers",
      component: AdminOrganizersView,
    },
    {
      path: adminPath("audit-log"),
      name: "admin-audit-log",
      component: AdminAuditLogView,
    },
    {
      path: adminPath("events/new"),
      name: "admin-events-new",
      component: AdminEventsView,
    },
    // Standard events retain their established workspace. The guard only
    // diverts promoted public submissions to their deliberately smaller
    // community-listing workspace.
    {
      path: adminPath("events/:eventId"),
      name: "admin-event",
      component: AdminEventView,
      beforeEnter: redirectCommunitySubmissionEvent,
    },
    {
      path: adminPath("events/:eventId/community"),
      name: "admin-community-event",
      component: AdminCommunityEventView,
    },
    {
      path: adminPath("events/:eventId/talks"),
      redirect: (to) =>
        adminPath(`events/${String(to.params.eventId)}/talks/cfp`),
    },
    {
      path: adminPath(
        "events/:eventId/talks/:talksSection(cfp|proposals|program|backfill)",
      ),
      name: "admin-talks",
      component: AdminTalksView,
      beforeEnter: redirectCommunitySubmissionWorkspace,
    },
    {
      path: adminPath("events/:eventId/speakers"),
      name: "admin-speakers",
      component: AdminSpeakersView,
      beforeEnter: redirectCommunitySubmissionWorkspace,
    },
    {
      path: adminPath("events/:eventId/attendance"),
      name: "admin-attendance",
      component: AdminAttendanceView,
      beforeEnter: redirectCommunitySubmissionWorkspace,
    },
    {
      path: adminPath("events/:eventId/registrations"),
      name: "admin-registrations",
      component: AdminRegistrationsView,
      beforeEnter: redirectCommunitySubmissionWorkspace,
    },
    {
      path: adminPath("events/:eventId/system-design"),
      name: "admin-system-design",
      component: AdminSystemDesignView,
      beforeEnter: redirectCommunitySubmissionWorkspace,
    },
    {
      path: adminPath("events/:eventId/system-design/learning-room"),
      redirect: (to) =>
        adminPath(`events/${String(to.params.eventId)}/system-design`),
    },
    {
      path: adminPath("events/:eventId/system-design/learning-room/live"),
      redirect: (to) =>
        adminPath(`events/${String(to.params.eventId)}/system-design`),
    },
    {
      path: adminPath("events/:eventId/feedback"),
      name: "admin-feedback",
      component: AdminFeedbackView,
      beforeEnter: redirectCommunitySubmissionWorkspace,
    },
    {
      path: adminPath(":pathMatch(.*)*"),
      name: "admin-not-found",
      component: NotFoundView,
    },
    { path: "/:pathMatch(.*)*", redirect: adminPath("events") },
  ],
});

async function volunteerCanOpenRoute(
  path: string,
  yearParam: unknown,
): Promise<boolean> {
  const year =
    typeof yearParam === "string"
      ? yearParam
      : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

  try {
    const workspace = await queryClient.fetchQuery({
      queryKey: queryKeys.annualConferenceWorkPlan(year),
      queryFn: () => fetchAnnualConferenceWorkPlan(year),
    });

    return volunteerCanAccessOrganizerPath(
      path,
      workspace.permissions.capabilities,
    );
  } catch {
    return volunteerCanAccessOrganizerPath(path);
  }
}

async function annualConferenceRegistrationRouteTarget(year: string): Promise<string> {
  try {
    const workspace = await queryClient.fetchQuery({
      queryKey: queryKeys.annualConferenceWorkPlan(year),
      queryFn: () => fetchAnnualConferenceWorkPlan(year),
    });
    const target = annualConferenceRegistrationTarget(workspace.permissions.capabilities, year);

    return target ?? annualConferencePath("", year);
  } catch {
    return annualConferencePath("", year);
  }
}

async function canOpenAnnualConferenceCheckInRoute(yearParam: unknown): Promise<boolean> {
  const year = typeof yearParam === "string" ? yearParam : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

  try {
    const workspace = await queryClient.fetchQuery({
      queryKey: queryKeys.annualConferenceWorkPlan(year),
      queryFn: () => fetchAnnualConferenceWorkPlan(year),
    });

    return hasAnyAnnualConferenceCapability(workspace.permissions.capabilities, ["ticketing.check_in"]);
  } catch {
    return false;
  }
}

async function canOpenAnnualConferenceTicketingRoute(year: string): Promise<boolean> {
  try {
    const workspace = await queryClient.fetchQuery({
      queryKey: queryKeys.annualConferenceWorkPlan(year),
      queryFn: () => fetchAnnualConferenceWorkPlan(year),
    });

    return hasAnyAnnualConferenceCapability(workspace.permissions.capabilities, TICKETING_VIEW_CAPABILITIES);
  } catch {
    return false;
  }
}

async function canOpenAnnualConferenceFinanceRoute(year: string): Promise<boolean> {
  try {
    const workspace = await queryClient.fetchQuery({
      queryKey: queryKeys.annualConferenceWorkPlan(year),
      queryFn: () => fetchAnnualConferenceWorkPlan(year),
    });

    return hasAnyAnnualConferenceCapability(workspace.permissions.capabilities, ['finance.view']);
  } catch {
    return false;
  }
}

function restrictedConferenceSession() {
  return queryClient.getQueryData<AdminSessionResponse>(queryKeys.adminSession)?.user?.role === 'member';
}

async function restrictedConferenceRoute(to: { path: string; params: Record<string, unknown> }) {
  if (to.path === RESTRICTED_CONFERENCE_HOME) return true;
  if (typeof to.params.year !== 'string') return RESTRICTED_CONFERENCE_HOME;
  const year = to.params.year;

  if (year === '2026' && to.path === annualConferencePath('pass', year)) return true;

  try {
    const access = await queryClient.fetchQuery({
      queryKey: queryKeys.restrictedConferenceAccess,
      queryFn: fetchRestrictedConferenceAccess,
      staleTime: 0,
    });
    const edition = access.editions.find((entry) => String(entry.year) === year);
    const places = restrictedConferencePlaces(year, edition?.capabilities ?? []);

    if (places.some((place) => place.href === to.path)) return true;
    if (to.path === annualConferencePath('volunteers/display', year) && edition?.capabilities.includes('volunteers.intake.share')) return true;
  } catch {
    // The landing page shows a retry action. Protected destinations fail closed.
  }

  return RESTRICTED_CONFERENCE_HOME;
}

registerDevCon26AnnualCfpRedirectGuard(router);

router.beforeEach(async (to, from) => {
  const oauthCode = typeof to.query.code === "string" ? to.query.code : "";
  const oauthError =
    typeof to.query.error_description === "string" ? "oauth_failed" : "";

  if ((oauthCode || oauthError) && to.path !== adminPath("auth/callback")) {
    return {
      path: adminPath("auth/callback"),
      query: {
        next:
          safeInternalAppPath(to.query.next) ??
          safeInternalAppPath(to.query.redirect) ??
          storedAdminOAuthRedirect(),
        ...(oauthCode ? { code: oauthCode } : {}),
        ...(oauthError ? { error: oauthError } : {}),
      },
    };
  }

  const lockedPath = readOrganizerSessionLock();

  if (lockedPath && (isAdminPath(to.path) || to.meta.requiresOrganizer === true) && to.path !== adminPath("auth/callback") && to.path !== adminPath("login")) {
    if (to.fullPath === lockedPath) return true;
    const lockedRoute = router.resolve(lockedPath);

    return { path: lockedRoute.path, query: lockedRoute.query, hash: lockedRoute.hash, replace: true };
  }

  const requiresOrganizer =
    isAdminPath(to.path) || to.meta.requiresOrganizer === true;

  if (
    !requiresOrganizer ||
    to.path === adminPath("login") ||
    to.path === adminPath("auth/callback")
  ) {
    return true;
  }

  const cachedSession = queryClient.getQueryData<AdminSessionResponse>(
    queryKeys.adminSession,
  );

  if (cachedSession?.authenticated) {
    if (cachedSession.user?.role === 'member') return restrictedConferenceRoute(to);
    if (to.path === RESTRICTED_CONFERENCE_HOME) return annualConferencePath();
    const isPhone = matchesOrganizerPhoneViewport();
    const viewportRedirect = organizerViewportRedirect({
      authenticated: true,
      isAdminRoute: isAdminPath(to.path),
      isPhone: isPhone && to.name !== VOLUNTEER_FOLLOW_UP_FORM_PREVIEW_ROUTE,
      routeName: to.name,
      eventId: typeof to.params.eventId === "string" ? to.params.eventId : null,
      conferenceYear:
        typeof to.params.year === "string" ? to.params.year : null,
      query: to.query,
    });

    if (
      cachedSession.user?.role === "volunteer" &&
      isPhone &&
      to.name !== ORGANIZER_PHONE_ANNUAL_CONFERENCE_ROUTE_NAME &&
      to.name !== "admin-annual-conference-volunteer-display" &&
      to.name !== "admin-annual-conference-registrations" &&
      to.name !== "admin-annual-conference-ticketing" &&
      to.name !== "admin-annual-conference-check-in" &&
      to.name !== "admin-annual-conference-pass"
    ) {
      if (
        viewportRedirect?.path.startsWith(
          adminPath("mobile/annual-conference/"),
        )
      ) {
        return viewportRedirect;
      }

      return {
        path: mobileAnnualConferencePath(
          typeof to.params.year === "string" ? to.params.year : undefined,
        ),
        query: { section: "overview" },
        replace: true,
      };
    }
    if (viewportRedirect) return viewportRedirect;

    if (cachedSession.user?.role === "volunteer") {
      return (await volunteerCanOpenRoute(to.path, to.params.year))
        ? true
        : annualConferencePath();
    }

    if (ownerOnlyPaths.has(to.path) && cachedSession.user?.role !== "owner") {
      return adminPath("events");
    }

    if (to.name === "admin-annual-conference-sponsors") {
      const year =
        typeof to.params.year === "string"
          ? to.params.year
          : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

      if (!canManageWebsiteSponsors(year, cachedSession.user?.role)) {
        return isPhone
          ? {
              path: mobileAnnualConferencePath(year),
              query: { section: "overview" },
              replace: true,
            }
          : annualConferencePath("", year);
      }
    }

    if (to.name === "admin-annual-conference-resources") {
      const year =
        typeof to.params.year === "string"
          ? to.params.year
          : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

      if (!canManageWebsiteResources(year, cachedSession.user?.role)) {
        return isPhone
          ? {
              path: mobileAnnualConferencePath(year),
              query: { section: "overview" },
              replace: true,
            }
          : annualConferencePath("", year);
      }
    }

    if (to.name === "admin-annual-conference-merch") {
      const year =
        typeof to.params.year === "string"
          ? to.params.year
          : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

      if (!canManageWebsiteMerch(year, cachedSession.user?.role)) {
        return isPhone
          ? {
              path: mobileAnnualConferencePath(year),
              query: { section: "overview" },
              replace: true,
            }
          : annualConferencePath("", year);
      }
    }

    return true;
  }

  try {
    const session = await queryClient.fetchQuery({
      queryKey: queryKeys.adminSession,
      queryFn: fetchAdminSession,
    });

    if (session.authenticated) {
      if (session.user?.role === 'member') return restrictedConferenceRoute(to);
      if (to.path === RESTRICTED_CONFERENCE_HOME) return annualConferencePath();
      const isPhone = matchesOrganizerPhoneViewport();
      const viewportRedirect = organizerViewportRedirect({
        authenticated: true,
        isAdminRoute: isAdminPath(to.path),
        isPhone: isPhone && to.name !== VOLUNTEER_FOLLOW_UP_FORM_PREVIEW_ROUTE,
        routeName: to.name,
        eventId:
          typeof to.params.eventId === "string" ? to.params.eventId : null,
        conferenceYear:
          typeof to.params.year === "string" ? to.params.year : null,
        query: to.query,
      });

      if (
        session.user?.role === "volunteer" &&
        isPhone &&
        to.name !== ORGANIZER_PHONE_ANNUAL_CONFERENCE_ROUTE_NAME &&
        to.name !== "admin-annual-conference-volunteer-display" &&
        to.name !== "admin-annual-conference-registrations" &&
        to.name !== "admin-annual-conference-ticketing" &&
        to.name !== "admin-annual-conference-check-in" &&
        to.name !== "admin-annual-conference-pass"
      ) {
        if (
          viewportRedirect?.path.startsWith(
            adminPath("mobile/annual-conference/"),
          )
        ) {
          return viewportRedirect;
        }

        return {
          path: mobileAnnualConferencePath(
            typeof to.params.year === "string" ? to.params.year : undefined,
          ),
          query: { section: "overview" },
          replace: true,
        };
      }
      if (viewportRedirect) return viewportRedirect;

      if (session.user?.role === "volunteer") {
        return (await volunteerCanOpenRoute(to.path, to.params.year))
          ? true
          : annualConferencePath();
      }

      if (ownerOnlyPaths.has(to.path) && session.user?.role !== "owner") {
        return adminPath("events");
      }

      if (to.name === "admin-annual-conference-sponsors") {
        const year =
          typeof to.params.year === "string"
            ? to.params.year
            : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

        if (!canManageWebsiteSponsors(year, session.user?.role)) {
          return isPhone
            ? {
                path: mobileAnnualConferencePath(year),
                query: { section: "overview" },
                replace: true,
              }
            : annualConferencePath("", year);
        }
      }

      if (to.name === "admin-annual-conference-resources") {
        const year =
          typeof to.params.year === "string"
            ? to.params.year
            : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

        if (!canManageWebsiteResources(year, session.user?.role)) {
          return isPhone
            ? {
                path: mobileAnnualConferencePath(year),
                query: { section: "overview" },
                replace: true,
              }
            : annualConferencePath("", year);
        }
      }

      if (to.name === "admin-annual-conference-merch") {
        const year =
          typeof to.params.year === "string"
            ? to.params.year
            : ACTIVE_ANNUAL_CONFERENCE_EDITION.year;

        if (!canManageWebsiteMerch(year, session.user?.role)) {
          return isPhone
            ? {
                path: mobileAnnualConferencePath(year),
                query: { section: "overview" },
                replace: true,
              }
            : annualConferencePath("", year);
        }
      }

      return true;
    }
  } catch {
    // Fall through to login when the hosted API/session check is unreachable.
  }

  return {
    path: adminPath("login"),
    query: { redirect: to.fullPath },
  };
});

router.afterEach((to) => {
  if (to.name === "event-feedback" || to.name === "conference-feedback") {
    document.title = FEEDBACK_TITLE;
  } else if (to.name === "event-cfp") {
    document.title = CFP_TITLE;
  } else if (
    to.name === "event-registration" ||
    to.name === "event-registration-short"
  ) {
    document.title = REGISTRATION_TITLE;
  } else if (
    to.name === "admin-feedback-display" ||
    to.name === "admin-annual-conference-feedback-display"
  ) {
    document.title = FEEDBACK_DISPLAY_TITLE;
  } else if (to.name === "admin-registration-display") {
    document.title = REGISTRATION_DISPLAY_TITLE;
  } else if (
    to.name === SPEAKER_TALK_INTAKE_ROUTE_NAME ||
    to.name === CONFERENCE_SPEAKER_INTAKE_ROUTE_NAME
  ) {
    document.title = SPEAKER_TALK_INTAKE_TITLE;
  } else if (
    to.name === "volunteer-intake" ||
    to.name === "volunteer-follow-up" ||
    to.name === "volunteer-follow-up-test" ||
    to.name === "admin-volunteer-follow-up-form-preview"
  ) {
    document.title = VOLUNTEER_TITLE;
  } else if (to.name === "admin-annual-conference-volunteer-display") {
    document.title = VOLUNTEER_DISPLAY_TITLE;
  } else if (to.name === SYSTEM_DESIGN_PRESENTER_ROUTE_NAME) {
    document.title = "DevCongress | System Design Presentation";
  } else if (to.name === SYSTEM_DESIGN_PARTICIPANT_ROUTE_NAME) {
    document.title = SYSTEM_DESIGN_PARTICIPANT_TITLE;
  } else if (
    to.name === "admin-annual-conference" ||
    to.name === "admin-annual-conference-work-plan" ||
    to.name === "admin-annual-conference-programme" ||
    to.name === "admin-annual-conference-sponsors" ||
    to.name === "admin-annual-conference-resources" ||
    to.name === "admin-annual-conference-merch" ||
    to.name === "admin-annual-conference-feedback" ||
    to.name === "admin-annual-conference-volunteers" ||
    to.name === ORGANIZER_PHONE_ANNUAL_CONFERENCE_ROUTE_NAME
  ) {
    document.title = ANNUAL_CONFERENCE_TITLE;
  } else {
    document.title = ORGANIZER_TITLE;
  }
});
