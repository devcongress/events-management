export const ANNUAL_CONFERENCE_PARTICIPANT_CATEGORIES = ['speaker', 'moderator', 'panelist'] as const;

export type AnnualConferenceParticipantCategory = (typeof ANNUAL_CONFERENCE_PARTICIPANT_CATEGORIES)[number];

export const annualConferenceParticipantCategoryLabels: Record<AnnualConferenceParticipantCategory, string> = {
  speaker: 'Speaker',
  moderator: 'Moderator',
  panelist: 'Panelist',
};
