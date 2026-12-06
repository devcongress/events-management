import { describe, expect, it } from 'vitest';
import { buildProgrammeTableSlots, groupProgrammeByTime, normalizeConferenceTime, parseProgrammeTable, reorderProgrammeSlots, roomConflictsWithSlot } from './programme-schedule';
import { programmeSaveSchema, type ProgrammeRow } from '@/lib/annual-conference-programme';

const sampleDocSchedule = `
Time
Main Hall
Room 2
Room 3
9:00 – 9:10
Opening Remarks
—
—
9:10 – 9:35
Keynote Address — Dr Elsie Kauffman
From Learning to Leading: Raising Africa's Next Generation of Innovators
—
—
10:50 – 10:55
Break & Room Transitions
Break & Room Transitions
Break & Room Transitions
10:55 – 11:20
Ephraim Atta-Duncan
What Did My Agent Just Do? An Introduction to Agent Observability
Jesse Murah
Your AI Agent Can. But Should It?
Samuel Agbenyo
From React to Mobile in the AI Era: Building with Expo
12:40 – 1:20
Aminu Abdul Manaf
You Don't Know Redis
Manny Quansah
Emulating a Tiny Computer on a Tiny Computer
Grok Bot Session
Presenter to be announced
1:20 – 2:00
Lunch Break
Lunch Break
Lunch Break
4:05 onwards
Networking
Networking
Networking
`;

describe('programme schedule helpers', () => {
  it('normalizes daytime conference time ranges', () => {
    expect(normalizeConferenceTime('9:00 – 9:10')).toBe('9:00–9:10 AM');
    expect(normalizeConferenceTime('11:40 – 12:20')).toBe('11:40 AM–12:20 PM');
    expect(normalizeConferenceTime('12:40 – 1:20')).toBe('12:40–1:20 PM');
    expect(normalizeConferenceTime('4:05 onwards')).toBe('4:05 PM onwards');
  });

  it('parses pasted Google Doc multi-room schedules and merges all-room slots', () => {
    const rows = parseProgrammeTable(sampleDocSchedule);

    expect(rows).toHaveLength(11);
    expect(rows[0]).toMatchObject({ time: '9:00–9:10 AM', room: 'main_hall', title: 'Opening Remarks', type: 'talk', lead: '' });
    expect(rows[1]).toMatchObject({
      time: '9:10–9:35 AM',
      room: 'main_hall',
      speaker: 'Dr Elsie Kauffman',
      title: "Keynote: From Learning to Leading: Raising Africa's Next Generation of Innovators",
      type: 'keynote',
      lead: '',
    });
    expect(rows[2]).toMatchObject({ time: '10:50–10:55 AM', room: 'all_rooms', title: 'Break & Room Transitions', type: 'break' });
    expect(rows[3]).toMatchObject({ time: '10:55–11:20 AM', room: 'main_hall', speaker: 'Ephraim Atta-Duncan', title: 'What Did My Agent Just Do? An Introduction to Agent Observability' });
    expect(rows[4]).toMatchObject({ time: '10:55–11:20 AM', room: 'room_2', speaker: 'Jesse Murah', title: 'Your AI Agent Can. But Should It?' });
    expect(rows[5]).toMatchObject({ time: '10:55–11:20 AM', room: 'room_3', speaker: 'Samuel Agbenyo', title: 'From React to Mobile in the AI Era: Building with Expo' });
    expect(rows[10]).toMatchObject({ time: '4:05 PM onwards', room: 'all_rooms', title: 'Networking', type: 'networking' });
  });

  it('builds collision-free table slots for parallel rooms, spanning rows, and duplicate unscheduled rows', () => {
    const rows = parseProgrammeTable(sampleDocSchedule);
    const slots = buildProgrammeTableSlots(rows);

    expect(slots).toHaveLength(7);
    expect(slots[2].isAllRooms).toBe(true);
    expect(slots[2].allRow?.title).toBe('Break & Room Transitions');
    expect(slots[3].cells.main_hall?.speaker).toBe('Ephraim Atta-Duncan');
    expect(slots[3].cells.room_2?.speaker).toBe('Jesse Murah');
    expect(slots[3].cells.room_3?.speaker).toBe('Samuel Agbenyo');

    const unscheduled: ProgrammeRow[] = [
      { id: '11111111-1111-4111-8111-111111111111', time: '', room: 'main_hall', title: 'First draft', type: 'talk', lead: '', speakerProposalIds: [], description: '', resourceTitle: '', resourceUrl: '' },
      { id: '22222222-2222-4222-8222-222222222222', time: '', room: 'room_2', title: 'Parallel draft', type: 'talk', lead: '', speakerProposalIds: [], description: '', resourceTitle: '', resourceUrl: '' },
      { id: '33333333-3333-4333-8333-333333333333', time: '', room: 'main_hall', title: 'Next time slot', type: 'talk', lead: '', speakerProposalIds: [], description: '', resourceTitle: '', resourceUrl: '' },
    ];
    const draftSlots = buildProgrammeTableSlots(unscheduled);

    expect(draftSlots).toHaveLength(2);
    expect(draftSlots[0].cells.main_hall?.title).toBe('First draft');
    expect(draftSlots[0].cells.room_2?.title).toBe('Parallel draft');
    expect(draftSlots[1].cells.main_hall?.title).toBe('Next time slot');
  });

  it('reserves both rooms for a shared session regardless of row order', () => {
    const make = (id: string, room: ProgrammeRow['room']): ProgrammeRow => ({
      id, time: '10:00 AM', room, title: id, type: 'talk', lead: '', speakerProposalIds: [], description: '', resourceTitle: '', resourceUrl: '',
    });
    const shared = make('shared', 'main_hall_room_2');
    const third = make('third', 'room_3');
    const second = make('second', 'room_2');

    for (const rows of [[shared, third, second], [third, shared, second], [second, shared, third]]) {
      const slots = buildProgrammeTableSlots(rows);
      const sharedSlot = slots.find((slot) => slot.rows.includes(shared))!;

      expect(sharedSlot.cells.main_hall).toBe(shared);
      expect(sharedSlot.cells.room_2).toBeNull();
      expect(sharedSlot.rows).not.toContain(second);
      expect(slots.flatMap((slot) => slot.rows)).toHaveLength(3);
    }
    expect(buildProgrammeTableSlots([third, shared])[0].rows).toHaveLength(2);
    expect(groupProgrammeByTime([shared], 'room_2')[0].byRoom.room_2).toEqual([shared]);
  });

  it('disables room changes that overlap another session in the slot', () => {
    const rows = parseProgrammeTable('Time\tMain Hall\tRoom 2\tRoom 3\n10:00 – 10:30\tShared\tShared\tOther');
    const slot = buildProgrammeTableSlots(rows)[0];
    const [shared, third] = rows;

    expect(roomConflictsWithSlot('main_hall', third, slot)).toBe(true);
    expect(roomConflictsWithSlot('room_2', third, slot)).toBe(true);
    expect(roomConflictsWithSlot('all_rooms', third, slot)).toBe(true);
    expect(roomConflictsWithSlot('room_3', third, slot)).toBe(false);
    expect(roomConflictsWithSlot('main_hall_room_2', shared, slot)).toBe(false);
    expect(roomConflictsWithSlot('all_rooms', shared, slot)).toBe(true);

    const separate = parseProgrammeTable('Time\tMain Hall\tRoom 2\tRoom 3\n10:00 – 10:30\tFirst\tSecond\t—');
    const separateSlot = buildProgrammeTableSlots(separate)[0];

    expect(roomConflictsWithSlot('main_hall_room_2', separate[0], separateSlot)).toBe(true);
  });

  it('preserves ambiguous repeated-time and TBD slot groups across reordering and schema round trips', () => {
    const make = (title: string, time: string, room: ProgrammeRow['room']): ProgrammeRow => ({
      id: crypto.randomUUID(), time, room, title, type: 'talk', lead: '', speakerProposalIds: [], description: '', resourceTitle: '', resourceUrl: '',
    });

    for (const time of ['10:00 AM', 'TBD']) {
      const rows = [make('a', time, 'main_hall'), make('b', time, 'room_2'), make('c', time, 'main_hall'), make('d', time, 'room_3')];
      const slots = buildProgrammeTableSlots(rows);
      const reordered = reorderProgrammeSlots(slots, 1, 0)!;
      const saved = programmeSaveSchema.parse({ revision: 1, rows: reordered });
      const restored = buildProgrammeTableSlots(saved.rows);

      expect(restored.map((slot) => slot.rows.map((row) => row.id))).toEqual([...slots].reverse().map((slot) => slot.rows.map((row) => row.id)));
    }
  });

  it('imports a shared Main Hall and Room 2 session with an independent Room 3', () => {
    const rows = parseProgrammeTable([
      'Time\tMain Hall\tRoom 2\tRoom 3',
      '10:00 – 10:30\tShared\tShared\tOther',
    ].join('\n'));

    expect(rows.map((row) => [row.room, row.title])).toEqual([
      ['main_hall_room_2', 'Shared'],
      ['room_3', 'Other'],
    ]);
  });

  it('parses tab-separated schedules and groups by time and room filter', () => {
    const tsv = [
      'Time\tMain Hall\tRoom 2\tRoom 3',
      '9:00 – 9:10\tOpening Remarks\t—\t—',
      '10:55 – 11:20\tEphraim | Agent Observability\tJesse | AI Agent\tSamuel | Expo',
      '1:20 – 2:00\tLunch Break\tLunch Break\tLunch Break',
    ].join('\n');
    const rows = parseProgrammeTable(tsv);
    const allSlots = groupProgrammeByTime(rows, 'all', true);

    expect(allSlots).toHaveLength(3);
    expect(allSlots[1].byRoom.main_hall[0].speaker).toBe('Ephraim');
    expect(allSlots[1].byRoom.room_2[0].title).toBe('AI Agent');
    expect(allSlots[2].isAllRooms).toBe(true);
  });
});
