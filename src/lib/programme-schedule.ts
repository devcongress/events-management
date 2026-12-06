import { programmeRoomLabels, type ProgrammeRoom, type ProgrammeRow } from '@/lib/annual-conference-programme';

export type TrackRoom = Exclude<ProgrammeRoom, 'all_rooms' | 'main_hall_room_2'>;

export type ProgrammeTimeSlot = {
  key: string;
  time: string;
  isAllRooms: boolean;
  allRoomsRows: ProgrammeRow[];
  byRoom: Record<TrackRoom, ProgrammeRow[]>;
};

export type ProgrammeTableSlot = {
  key: string;
  time: string;
  displayTime: string;
  isAllRooms: boolean;
  allRow: ProgrammeRow | null;
  cells: Record<TrackRoom, ProgrammeRow | null>;
  rows: ProgrammeRow[];
};

export const TRACK_ROOMS: TrackRoom[] = ['main_hall', 'room_2', 'room_3'];

export function rowRoom(row: Pick<ProgrammeRow, 'room'>): ProgrammeRoom {
  return row.room ?? 'main_hall';
}

export function roomLabel(room?: ProgrammeRoom): string {
  return programmeRoomLabels[room ?? 'main_hall'];
}

export function programmeRoomTracks(room: ProgrammeRoom): TrackRoom[] {
  if (room === 'all_rooms') return [...TRACK_ROOMS];
  if (room === 'main_hall_room_2') return ['main_hall', 'room_2'];

  return [room];
}

export function roomConflictsWithSlot(room: ProgrammeRoom, row: ProgrammeRow, slot: ProgrammeTableSlot): boolean {
  if (room === rowRoom(row)) return false;
  const tracks = programmeRoomTracks(room);

  return slot.rows.some((other) => other.id !== row.id && programmeRoomTracks(rowRoom(other)).some((track) => tracks.includes(track)));
}

export function buildProgrammeTableSlots(rows: ProgrammeRow[]): ProgrammeTableSlot[] {
  const slots: ProgrammeTableSlot[] = [];

  for (const row of rows) {
    const room = rowRoom(row);
    const trimmed = row.time.trim();
    const displayTime = trimmed || 'TBD';
    const unscheduled = !trimmed || trimmed.toUpperCase() === 'TBD';

    if (room === 'all_rooms') {
      slots.push({
        key: row.id,
        time: row.time,
        displayTime,
        isAllRooms: true,
        allRow: row,
        cells: { main_hall: null, room_2: null, room_3: null },
        rows: [row],
      });
      continue;
    }

    const occupiedRooms: TrackRoom[] = room === 'main_hall_room_2' ? ['main_hall', 'room_2'] : [room];
    const canFit = (slot: ProgrammeTableSlot) => occupiedRooms.every((track) => !slot.cells[track]) &&
      !(slot.cells.main_hall && rowRoom(slot.cells.main_hall) === 'main_hall_room_2' && occupiedRooms.includes('room_2'));
    const anchorRoom: TrackRoom = occupiedRooms[0];
    let target: ProgrammeTableSlot | undefined;

    if (unscheduled) {
      const prev = slots.at(-1);

      if (prev && !prev.isAllRooms && (!prev.time.trim() || prev.time.trim().toUpperCase() === 'TBD') && canFit(prev) && prev.rows[0].slotId === row.slotId) {
        target = prev;
      }
    } else {
      target = slots.find((slot) => !slot.isAllRooms && slot.displayTime === displayTime && canFit(slot) && slot.rows[0].slotId === row.slotId);
    }

    if (target) {
      target.cells[anchorRoom] = row;
      target.rows.push(row);
    } else {
      const cells: Record<TrackRoom, ProgrammeRow | null> = { main_hall: null, room_2: null, room_3: null };

      cells[anchorRoom] = row;
      slots.push({
        key: row.id,
        time: row.time,
        displayTime,
        isAllRooms: false,
        allRow: null,
        cells,
        rows: [row],
      });
    }
  }

  return slots;
}

export function reorderProgrammeSlots(slots: ProgrammeTableSlot[], from: number, to: number): ProgrammeRow[] | null {
  if (from < 0 || from >= slots.length || to < 0 || to >= slots.length) return null;
  const reordered = [...slots];
  const [moved] = reordered.splice(from, 1);

  reordered.splice(to, 0, moved);

  return rowsFromProgrammeSlots(reordered);
}

export function rowsFromProgrammeSlots(slots: ProgrammeTableSlot[]): ProgrammeRow[] {
  return slots.flatMap((slot) => {
    const slotId = slot.rows[0].slotId ?? crypto.randomUUID();

    return slot.rows.map((row) => ({ ...row, slotId }));
  });
}

export function groupProgrammeByTime(
  rows: ProgrammeRow[],
  roomFilter: ProgrammeRoom | 'all' = 'all',
  includeTransitions = true,
): ProgrammeTimeSlot[] {
  const slots: ProgrammeTimeSlot[] = [];
  const byTime = new Map<string, ProgrammeTimeSlot>();

  for (const row of rows) {
    if (!includeTransitions && row.type === 'break') continue;
    const room = rowRoom(row);

    if (roomFilter !== 'all' && roomFilter !== 'all_rooms' && room !== 'all_rooms' && room !== roomFilter &&
      !(room === 'main_hall_room_2' && (roomFilter === 'main_hall' || roomFilter === 'room_2'))) {
      continue;
    }

    const key = row.time.trim() || 'TBD';
    let slot = byTime.get(key);

    if (!slot) {
      slot = {
        key,
        time: key,
        isAllRooms: false,
        allRoomsRows: [],
        byRoom: { main_hall: [], room_2: [], room_3: [] },
      };
      byTime.set(key, slot);
      slots.push(slot);
    }

    if (room === 'all_rooms') {
      slot.allRoomsRows.push(row);
    } else if (room === 'main_hall_room_2') {
      slot.byRoom.main_hall.push(row);
      slot.byRoom.room_2.push(row);
    } else {
      slot.byRoom[room].push(row);
    }
  }

  for (const slot of slots) {
    slot.isAllRooms =
      slot.allRoomsRows.length > 0 &&
      slot.byRoom.main_hall.length === 0 &&
      slot.byRoom.room_2.length === 0 &&
      slot.byRoom.room_3.length === 0;
  }

  return slots;
}

const TIME_LINE_PATTERN = /^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?(?:\s*[–—-]\s*(\d{1,2}):(\d{2})(?:\s*(AM|PM))?|\s+onwards)$/i;
const EMPTY_CELL_PATTERN = /^[—\-–]+$/;

function inferPeriod(hour: number): 'AM' | 'PM' {
  if (hour === 12) return 'PM';

  return hour >= 8 && hour <= 11 ? 'AM' : 'PM';
}

export function normalizeConferenceTime(raw: string): string {
  const trimmed = raw.trim();
  const match = TIME_LINE_PATTERN.exec(trimmed);

  if (!match) return trimmed || 'TBD';
  const startHour = Number(match[1]);
  const startMinute = match[2];
  const startPeriod = (match[3]?.toUpperCase() as 'AM' | 'PM' | undefined) ?? inferPeriod(startHour);

  if (/onwards$/i.test(trimmed)) {
    return `${startHour}:${startMinute} ${startPeriod} onwards`;
  }

  const endHour = Number(match[4]);
  const endMinute = match[5];
  const endPeriod = (match[6]?.toUpperCase() as 'AM' | 'PM' | undefined) ?? inferPeriod(endHour);

  if (startPeriod === endPeriod) {
    return `${startHour}:${startMinute}–${endHour}:${endMinute} ${endPeriod}`;
  }

  return `${startHour}:${startMinute} ${startPeriod}–${endHour}:${endMinute} ${endPeriod}`;
}

function inferSessionType(text: string): ProgrammeRow['type'] {
  const lower = text.toLowerCase();

  if (lower.includes('keynote')) return 'keynote';
  if (lower.includes('sponsor')) return 'sponsor_spotlight';
  if (lower.includes('system design')) return 'system_design';
  if (lower.includes('panel')) return 'panel';
  if (lower.includes('workshop')) return 'workshop';
  if (lower.includes('networking')) return 'networking';
  if (lower.includes('lunch') || lower.includes('break') || lower.includes('transition')) return 'break';

  return 'talk';
}

function parseCellLines(lines: string[]): { lead: string; title: string } {
  const cleaned = lines.map((line) => line.trim()).filter(Boolean);

  if (!cleaned.length || cleaned.every((line) => EMPTY_CELL_PATTERN.test(line))) {
    return { lead: '', title: '' };
  }

  if (cleaned.length === 1) {
    const line = cleaned[0];
    const dashMatch = /^([^—–]+?)\s*[—–]\s*(.+)$/.exec(line);

    if (dashMatch && /^keynote/i.test(dashMatch[1])) {
      return { lead: dashMatch[2].trim(), title: dashMatch[1].trim() };
    }

    return { lead: '', title: line };
  }

  const first = cleaned[0];
  const rest = cleaned.slice(1).join(' — ');
  const keynoteMatch = /^keynote\s+address\s*[—–-]\s*(.+)$/i.exec(first);

  if (keynoteMatch) {
    return { lead: keynoteMatch[1].trim(), title: `Keynote: ${rest}` };
  }

  return { lead: first, title: rest };
}

function splitBlockIntoThreeCells(lines: string[]): [string[], string[], string[]] {
  const cleaned = lines.map((line) => line.trim()).filter(Boolean);

  if (!cleaned.length) return [[], [], []];

  // Trailing or standalone em-dash placeholders mark empty Room 2 / Room 3 cells.
  const dashIndices = cleaned
    .map((line, index) => (EMPTY_CELL_PATTERN.test(line) ? index : -1))
    .filter((index) => index >= 0);

  if (dashIndices.length === 2 && dashIndices[1] === cleaned.length - 1 && dashIndices[0] === cleaned.length - 2) {
    return [cleaned.slice(0, dashIndices[0]), [], []];
  }

  if (cleaned.length === 3) {
    return [[cleaned[0]], [cleaned[1]], [cleaned[2]]];
  }

  if (cleaned.length === 6) {
    return [cleaned.slice(0, 2), cleaned.slice(2, 4), cleaned.slice(4, 6)];
  }

  if (dashIndices.length === 1) {
    const idx = dashIndices[0];

    if (idx === cleaned.length - 1) {
      const before = cleaned.slice(0, idx);

      if (before.length === 2) return [[before[0]], [before[1]], []];
      if (before.length === 4) return [before.slice(0, 2), before.slice(2, 4), []];
    }
  }

  return [cleaned, [], []];
}

function makeRow(time: string, room: ProgrammeRoom, speaker: string, title: string): ProgrammeRow {
  const combined = `${speaker} ${title}`;

  return {
    id: crypto.randomUUID(),
    time,
    room,
    ...(speaker ? { speaker: speaker.slice(0, 200) } : {}),
    title: title.slice(0, 200),
    type: inferSessionType(combined),
    lead: '',
    speakerProposalIds: [],
    description: '',
    resourceTitle: '',
    resourceUrl: '',
  };
}

export function parseProgrammeTable(rawText: string): ProgrammeRow[] {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  const rows: ProgrammeRow[] = [];

  // Check for tab-separated table format first.
  const nonEmpty = rawLines.map((line) => line.trim()).filter(Boolean);
  const tabLines = nonEmpty.filter((line) => line.includes('\t'));

  if (tabLines.length >= 2) {
    for (const line of tabLines) {
      const cols = line.split('\t').map((cell) => cell.trim());

      if (/^time$/i.test(cols[0])) continue;
      const time = normalizeConferenceTime(cols[0] ?? '');
      const cells = [cols[1] ?? '', cols[2] ?? '', cols[3] ?? ''].map((cell) =>
        EMPTY_CELL_PATTERN.test(cell) ? '' : cell,
      );

      if (cells[0] && cells[0] === cells[1] && cells[1] === cells[2]) {
        const parsed = parseCellLines([cells[0]]);

        if (parsed.title) rows.push(makeRow(time, 'all_rooms', parsed.lead, parsed.title));
        continue;
      }

      if (cells[0] && cells[0] === cells[1]) {
        const parsed = parseCellLines(cells[0].split(/\s*\|\s*/));

        if (parsed.title) rows.push(makeRow(time, 'main_hall_room_2', parsed.lead, parsed.title));
        const third = parseCellLines(cells[2] ? cells[2].split(/\s*\|\s*/) : []);

        if (third.title) rows.push(makeRow(time, 'room_3', third.lead, third.title));
        continue;
      }

      TRACK_ROOMS.forEach((room, index) => {
        const parsed = parseCellLines(cells[index] ? cells[index].split(/\s*\|\s*/) : []);

        if (parsed.title) rows.push(makeRow(time, room, parsed.lead, parsed.title));
      });
    }

    return rows;
  }

  // Line-based Google Doc / Notion table copy-paste.
  const filtered = nonEmpty.filter(
    (line) => !/^(time|main hall|room 2|room 3)$/i.test(line),
  );

  let currentTime = '';
  let block: string[] = [];

  function flushBlock() {
    if (!currentTime) return;
    const normalizedTime = normalizeConferenceTime(currentTime);
    const [cell1, cell2, cell3] = splitBlockIntoThreeCells(block);
    const parsed1 = parseCellLines(cell1);
    const parsed2 = parseCellLines(cell2);
    const parsed3 = parseCellLines(cell3);

    if (
      parsed1.title &&
      parsed1.title === parsed2.title &&
      parsed2.title === parsed3.title &&
      parsed1.lead === parsed2.lead &&
      parsed2.lead === parsed3.lead
    ) {
      rows.push(makeRow(normalizedTime, 'all_rooms', parsed1.lead, parsed1.title));

      return;
    }

    if (parsed1.title && parsed1.title === parsed2.title && parsed1.lead === parsed2.lead) {
      rows.push(makeRow(normalizedTime, 'main_hall_room_2', parsed1.lead, parsed1.title));
      if (parsed3.title) rows.push(makeRow(normalizedTime, 'room_3', parsed3.lead, parsed3.title));

      return;
    }

    const parsedCells = [parsed1, parsed2, parsed3];

    TRACK_ROOMS.forEach((room, index) => {
      const cell = parsedCells[index];

      if (cell.title) rows.push(makeRow(normalizedTime, room, cell.lead, cell.title));
    });
  }

  for (const line of filtered) {
    if (TIME_LINE_PATTERN.test(line)) {
      flushBlock();
      currentTime = line;
      block = [];
    } else if (currentTime) {
      block.push(line);
    }
  }
  flushBlock();

  return rows;
}
