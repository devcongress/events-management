import { describe, expect, it } from 'vitest';
import {
  annualConferenceFeedbackEventId,
  annualConferenceFeedbackEventName,
  buildAnnualConferenceFeedbackEvent,
  buildDefaultAnnualConferenceFeedbackCampaignPatch,
  extractAnnualConferenceFeedbackTalks,
  isAnnualConferenceFeedbackEventId,
} from './annual-conference-feedback';
import type { ProgrammeRow } from './annual-conference-programme';

describe('annual conference feedback helpers', () => {
  it('isolates feedback target IDs and display names per edition year', () => {
    const id2026 = annualConferenceFeedbackEventId('ed-2026');
    const id2027 = annualConferenceFeedbackEventId('ed-2027');

    expect(id2026).toBe('annual-conference:ed-2026');
    expect(id2027).toBe('annual-conference:ed-2027');
    expect(id2026).not.toBe(id2027);
    expect(isAnnualConferenceFeedbackEventId(id2026)).toBe(true);
    expect(isAnnualConferenceFeedbackEventId('evt-monthly-1')).toBe(false);

    expect(annualConferenceFeedbackEventName({ year: 2026, name: 'DevCongress Annual Conference' }))
      .toBe('DevCongress Annual Conference 2026');
    expect(annualConferenceFeedbackEventName({ year: 2027, name: 'DevCongress Annual Conference 2027' }))
      .toBe('DevCongress Annual Conference 2027');

    const syntheticEvent = buildAnnualConferenceFeedbackEvent({
      id: 'ed-2027',
      year: 2027,
      name: 'DevCongress Annual Conference',
      label: 'December 2027',
      provisional_date: null,
      created_at: '2027-01-01T00:00:00.000Z',
      updated_at: '2027-01-01T00:00:00.000Z',
    });

    expect(syntheticEvent.id).toBe('annual-conference:ed-2027');
    expect(syntheticEvent.series_type).toBeNull();
    expect(syntheticEvent.event_date).toBe('2027-12-19');
  });

  it('extracts attendee sessions from the programme outline and skips breaks and welcome slots', () => {
    const rows: ProgrammeRow[] = [
      {
        id: '10000000-0000-4000-8000-000000000001',
        time: '09:00',
        title: 'Welcome remarks',
        type: 'talk',
        lead: 'Organizers',
        speakerProposalIds: [],
        description: '',
        resourceTitle: '',
        resourceUrl: '',
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        time: '10:00',
        title: 'Distributed Payments in Africa',
        type: 'keynote',
        speaker: 'Ama Boateng',
        lead: '',
        speakerProposalIds: [],
        description: 'Keynote session',
        resourceTitle: '',
        resourceUrl: '',
      },
      {
        id: '10000000-0000-4000-8000-000000000003',
        time: '12:00',
        title: 'Lunch break',
        type: 'break',
        lead: '',
        speakerProposalIds: [],
        description: '',
        resourceTitle: '',
        resourceUrl: '',
      },
      {
        id: '10000000-0000-4000-8000-000000000004',
        time: '14:00',
        title: 'Building Developer Communities',
        type: 'panel',
        lead: '',
        speakerProposalIds: [],
        panelParticipants: [
          {
            id: '20000000-0000-4000-8000-000000000001',
            role: 'panelist',
            name: 'Kojo Mensah',
            proposalId: '30000000-0000-4000-8000-000000000001',
          },
          {
            id: '20000000-0000-4000-8000-000000000002',
            role: 'moderator',
            name: 'Efua Owusu',
            proposalId: '30000000-0000-4000-8000-000000000002',
          },
        ],
        description: '',
        resourceTitle: '',
        resourceUrl: '',
      },
    ];

    const talks = extractAnnualConferenceFeedbackTalks(rows, [], 'ed-2026');

    expect(talks).toHaveLength(2);
    expect(talks[0]).toMatchObject({
      title: 'Distributed Payments in Africa',
      speaker_name: 'Ama Boateng',
    });
    expect(talks[1]).toMatchObject({
      title: 'Building Developer Communities',
      speaker_name: 'Efua Owusu, Kojo Mensah',
    });
  });

  it('builds 3 concise annual conference default questions ending with return intent', () => {
    const patch2026 = buildDefaultAnnualConferenceFeedbackCampaignPatch(
      { year: 2026, name: 'DevCongress Annual Conference' },
    );
    const patch2027 = buildDefaultAnnualConferenceFeedbackCampaignPatch(
      { year: 2027, name: 'DevCongress Annual Conference' },
    );

    expect(patch2026.title).toBe('How was DevCongress Annual Conference 2026?');
    expect(patch2026.auto_open_on_event_completion).toBe(false);
    expect(patch2026.questions).toHaveLength(3);
    expect(patch2026.questions.map((q) => q.type)).toEqual(['rating', 'text', 'yes_no']);
    expect(patch2026.questions.at(-1)).toMatchObject({
      type: 'yes_no',
      label: 'Will you attend again next time?',
      required: true,
    });
    expect(patch2027.title).toBe('How was DevCongress Annual Conference 2027?');
    expect(patch2027.questions).toHaveLength(3);
  });
});
