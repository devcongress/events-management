import { orderPanelParticipants, type ProgrammeRow } from '@/lib/annual-conference-programme';
import type { AnnualConferenceEdition } from '@/lib/annual-conference-work-plan';
import { generateId } from '@/lib/utils';
import type { Event, FeedbackCampaign, FeedbackQuestion, Talk } from '@/types';

export const ANNUAL_CONFERENCE_FEEDBACK_PREFIX = 'annual-conference:';

const SESSION_FEEDBACK_TYPES = new Set<ProgrammeRow['type']>([
  'keynote',
  'talk',
  'product_demo',
  'system_design',
  'workshop',
  'panel',
  'open_discussion',
]);

export function annualConferenceFeedbackEventId(editionId: string): string {
  return `${ANNUAL_CONFERENCE_FEEDBACK_PREFIX}${editionId.trim()}`;
}

export function isAnnualConferenceFeedbackEventId(eventId: string): boolean {
  return eventId.startsWith(ANNUAL_CONFERENCE_FEEDBACK_PREFIX);
}

export function annualConferenceFeedbackEventName(
  edition: Pick<AnnualConferenceEdition, 'year' | 'name'>,
): string {
  const baseName = edition.name.trim() || 'DevCongress Annual Conference';
  const yearLabel = String(edition.year);

  return baseName.includes(yearLabel) ? baseName : `${baseName} ${yearLabel}`;
}

export function buildAnnualConferenceFeedbackEvent(
  edition: Pick<AnnualConferenceEdition, 'id' | 'year' | 'name' | 'label' | 'provisional_date' | 'created_at' | 'updated_at'>,
): Event {
  const eventDate = edition.provisional_date?.trim() || `${edition.year}-12-19`;

  return {
    id: annualConferenceFeedbackEventId(edition.id),
    name: annualConferenceFeedbackEventName(edition),
    description: `Attendee feedback for ${edition.label}.`,
    event_date: eventDate,
    status: 'completed',
    series_type: null,
    created_at: edition.created_at,
    updated_at: edition.updated_at,
  };
}

function programmeRowSpeakerSummary(row: ProgrammeRow): string {
  if (row.type === 'panel' && row.panelParticipants?.length) {
    const names = orderPanelParticipants(row.panelParticipants)
      .map((participant) => participant.name.trim())
      .filter(Boolean);

    if (names.length > 0) return names.join(', ');
  }

  return row.speaker?.trim() || row.lead?.trim() || 'DevCongress';
}

export function extractAnnualConferenceFeedbackTalks(
  programmeRows: readonly ProgrammeRow[],
  acceptedProposals: readonly { id: string; title: string; speaker_name: string }[] = [],
  editionId = '',
): Talk[] {
  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  const talks: Talk[] = [];
  const feedbackEventId = editionId ? annualConferenceFeedbackEventId(editionId) : 'annual-conference';

  for (const row of programmeRows) {
    if (!SESSION_FEEDBACK_TYPES.has(row.type)) continue;
    const title = row.title.trim();

    if (!title || /^welcome\b/i.test(title) || /^closing\b/i.test(title)) continue;
    const speakerName = programmeRowSpeakerSummary(row);
    const dedupeKey = `${title.toLowerCase()}::${speakerName.toLowerCase()}`;

    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    talks.push({
      id: row.id,
      event_id: feedbackEventId,
      kind: row.type === 'product_demo' ? 'product_demo' : 'talk',
      title,
      speaker_name: speakerName,
      speaker_email: '',
      github_username: null,
      topic: 'Conference session',
      abstract: row.description?.trim() || null,
      bio: null,
      status: 'published',
      slides_url: row.resourceUrl?.trim() || null,
      slides_type: null,
      storage_path: null,
      slides_uploaded_at: null,
      reminder_sent_count: 0,
      last_reminder_sent_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  if (talks.length > 0) return talks;

  for (const proposal of acceptedProposals) {
    const title = proposal.title.trim();
    const speakerName = proposal.speaker_name.trim() || 'DevCongress';

    if (!title) continue;
    const dedupeKey = `${title.toLowerCase()}::${speakerName.toLowerCase()}`;

    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    talks.push({
      id: proposal.id,
      event_id: feedbackEventId,
      kind: 'talk',
      title,
      speaker_name: speakerName,
      speaker_email: '',
      github_username: null,
      topic: 'Conference session',
      abstract: null,
      bio: null,
      status: 'published',
      slides_url: null,
      slides_type: null,
      storage_path: null,
      slides_uploaded_at: null,
      reminder_sent_count: 0,
      last_reminder_sent_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  return talks;
}

const PREVIOUS_CONFERENCE_DEFAULT_LABELS = [
  'Overall conference experience',
  'Sessions and programme quality',
  'Venue, audio, and logistics',
  'Registration and check-in',
  'Would you recommend the DevCongress Annual Conference to a friend or colleague?',
  'What went well or stood out to you?',
  'What should we improve for next year?',
];

export function isUntouchedDefaultFeedbackCampaign(campaign: FeedbackCampaign): boolean {
  if (campaign.status !== 'draft') return false;

  const labels = campaign.questions.map((question) => question.label);
  const isMeetupDefault = campaign.title === 'How was the meetup?'
    && campaign.intro === 'Tell us what landed, what dragged, and what should change next month.'
    && labels.length === 4
    && labels.includes("How would you rate today's event?")
    && labels.includes('Which talk or session was most useful?')
    && labels.includes('Would you attend the next DevCongress community event?')
    && labels.includes('Other comments');

  if (isMeetupDefault) return true;

  const isPreviousConferenceDefault = (labels.length === 7 || labels.length === 8)
    && PREVIOUS_CONFERENCE_DEFAULT_LABELS.every((label) => labels.includes(label));

  return isPreviousConferenceDefault;
}

export function buildDefaultAnnualConferenceFeedbackQuestions(): FeedbackQuestion[] {
  const specs: Array<{ type: FeedbackQuestion['type']; label: string; required: boolean }> = [
    {
      type: 'rating',
      label: 'How would you rate the conference overall?',
      required: true,
    },
    {
      type: 'text',
      label: 'What stood out most, or what should we improve next year?',
      required: false,
    },
    {
      type: 'yes_no',
      label: 'Will you attend again next time?',
      required: true,
    },
  ];

  return specs.map((spec, index) => ({
    id: generateId(),
    type: spec.type,
    label: spec.label,
    required: spec.required,
    options: [],
    order_index: index,
  }));
}

export function buildDefaultAnnualConferenceFeedbackCampaignPatch(
  edition: Pick<AnnualConferenceEdition, 'year' | 'name'>,
): Pick<FeedbackCampaign, 'title' | 'intro' | 'auto_open_on_event_completion' | 'questions'> {
  const conferenceName = annualConferenceFeedbackEventName(edition);

  return {
    title: `How was ${conferenceName}?`,
    intro: 'Thank you for joining us. Share three quick answers to help us make the next conference even better.',
    auto_open_on_event_completion: false,
    questions: buildDefaultAnnualConferenceFeedbackQuestions(),
  };
}
