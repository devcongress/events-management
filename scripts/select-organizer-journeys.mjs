import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const NON_UI_PATTERNS = [
  /^docs\//,
  /^supabase\//,
  /^server\//,
  /^lib\/supabase\//,
  /^\.auto-skeleton\//,
  /^src\/boneyard\//,
  /\.md$/,
  /\.test\.[cm]?[jt]sx?$/,
];

const FEATURE_RULES = [
  {
    match: /^(src\/views\/admin\/AdminAnnualConferenceTicketingView\.vue|src\/components\/(AnnualConferenceReferralCoupons|AnnualConferenceComplimentaryTickets|Devcon26TestCoupons|TicketPurchaseLinkPanel)\.vue|src\/ticketing-navigation\.ts|src\/lib\/ticket-|src\/bones\/annual-conference-ticketing\.bones\.json|lib\/(conference-referral-batches|annual-conference-ticketing)\.ts)/,
    journeys: ['annual-ticketing-sections', 'annual-paid-payment-mode'],
  },
  {
    match: /^(src\/views\/admin\/AdminAnnualConferenceRegistrationsView\.vue|src\/components\/(AnnualConferenceGuests|AnnualConferenceAttendanceCounter)\.vue)/,
    journeys: ['annual-registration-workspace', 'annual-check-in-list-first', 'devcon26-attendance-counter-owner'],
  },
  {
    match: /^(src\/views\/admin\/AdminAnnualConferenceProgrammeView\.vue|src\/components\/AnnualConferenceProgramme)/,
    journeys: ['programme', 'outline-draft'],
  },
  {
    match: /^(src\/views\/admin\/AdminAnnualConferenceSpeakersView\.vue|src\/views\/Speaker|src\/components\/Speaker)/,
    journeys: ['speaker', 'mobile-speakers', 'devcon26-speaker-badge-share', 'programme-speaker'],
  },
  {
    match: /^(src\/views\/admin\/AdminVolunteerView\.vue|src\/views\/Volunteer|src\/components\/Volunteer)/,
    journeys: ['volunteer', 'devcon26-volunteer-badge', 'conference-overview-volunteer', 'organizer-session-recovery-volunteers'],
  },
  {
    match: /^(src\/views\/admin\/AdminAnnualConferenceWorkPlanView\.vue|src\/components\/AnnualConferenceTask)/,
    journeys: ['work-plan', 'optimistic-board-status', 'volunteer-assigned-kanban', 'volunteer-full-plan-drag-boundary'],
  },
  {
    match: /^src\/views\/admin\/AdminReportsView\.vue$/,
    journeys: ['reports-navigation'],
  },
  {
    match: /^(src\/views\/admin\/AdminEventsView\.vue|src\/views\/admin\/AdminEventView\.vue|src\/views\/EventAmendmentView\.vue)$/,
    journeys: ['event-amendment-time', 'project-night-recurrence', 'meetup-outline-draft', 'outline-draft'],
  },
  {
    match: /^(src\/views\/admin\/AdminOrganizersView\.vue|src\/components\/AnnualConferenceAccess)/,
    journeys: ['conference-access-drawer', 'organizer-role-menu-resize', 'filtered-navigation', 'navigation-fit'],
  },
];

export function selectOrganizerJourneys(files) {
  const normalized = files.map((file) => file.trim()).filter(Boolean);

  if (!normalized.length) return { run: true, filter: '' };

  const selected = new Set();
  let sawUiFile = false;

  for (const file of normalized) {
    if (NON_UI_PATTERNS.some((pattern) => pattern.test(file))) continue;

    sawUiFile = true;
    const rule = FEATURE_RULES.find((entry) => entry.match.test(file));

    if (!rule) return { run: true, filter: '' };
    for (const journey of rule.journeys) selected.add(journey);
  }

  if (!sawUiFile) return { run: false, filter: '' };

  return { run: true, filter: [...selected].join(',') };
}

function changedFilesFromGit(baseRef) {
  const output = execFileSync('git', ['diff', '--name-only', `${baseRef}..HEAD`], { encoding: 'utf8' });

  return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  let selection = { run: true, filter: '' };

  try {
    const files = args[0] === '--base' && args[1] ? changedFilesFromGit(args[1]) : args;

    selection = selectOrganizerJourneys(files);
  } catch {
    selection = { run: true, filter: '' };
  }

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `run=${selection.run}\nfilter=${selection.filter}\n`);
  }

  console.log(`run=${selection.run} filter=${selection.filter || 'ALL'}`);
}
