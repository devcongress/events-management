import { z } from 'zod';
import { WEBSITE_SPONSOR_ID_PATTERN } from '@/lib/annual-conference-website-sponsors';

export const programmeTypes = [
  'keynote',
  'talk',
  'product_demo',
  'system_design',
  'workshop',
  'panel',
  'open_discussion',
  'sponsor_spotlight',
  'networking',
  'break',
] as const;

export const programmeRooms = ['main_hall', 'room_2', 'room_3', 'main_hall_room_2', 'all_rooms'] as const;
export type ProgrammeRoom = (typeof programmeRooms)[number];

export const programmePartners = [
  { id: 'paystack', name: 'Paystack', category: 'Sponsor' },
  { id: 'wewire', name: 'WeWire', category: 'Sponsor' },
  { id: 'ghana_digital_centres', name: 'Ghana Digital Centres Limited', category: 'Sponsor' },
  { id: 'dekka', name: 'Dekka', category: 'Sponsor' },
  { id: 'reluinteractives', name: 'Relu Interactives', category: 'Sponsor' },
  { id: 'appyl', name: 'Appyl', category: 'Sponsor' },
  { id: 'kweku_tech', name: 'Kweku Tech Media', category: 'Media Partner' },
  { id: 'slightly_techie', name: 'Slightly Techie', category: 'Community Partner' },
  { id: 'developers_in_vogue', name: 'Developers in Vogue', category: 'Community Partner' },
  { id: 'everything_open_source', name: 'Everything Open Source', category: 'Community Partner' },
] as const;

export const programmePartnerIds = ['paystack', 'wewire', 'ghana_digital_centres', 'dekka', 'reluinteractives', 'appyl', 'kweku_tech', 'slightly_techie', 'developers_in_vogue', 'everything_open_source'] as const;
export type ProgrammePartnerId = string;
export const programmeSponsorIdSchema = z.string().trim().regex(WEBSITE_SPONSOR_ID_PATTERN, 'Invalid sponsor identifier.');
export const programmeSponsorTypes = new Set<ProgrammeRow['type']>(['break', 'sponsor_spotlight', 'product_demo']);
export const isSponsorProgrammeType = (type: ProgrammeRow['type']) => programmeSponsorTypes.has(type);

export const panelParticipantRoles = ['moderator', 'panelist'] as const;
export type PanelParticipantRole = (typeof panelParticipantRoles)[number];

export const panelParticipantRoleLabels: Record<PanelParticipantRole, string> = {
  moderator: 'Moderator',
  panelist: 'Panelist',
};

export const isPanelProgrammeType = (type: ProgrammeRow['type']) => type === 'panel';

export function orderPanelParticipants<T extends { role: PanelParticipantRole }>(participants: readonly T[]): T[] {
  return [
    ...participants.filter((item) => item.role === 'moderator'),
    ...participants.filter((item) => item.role === 'panelist'),
  ];
}

export const programmeRoomLabels: Record<ProgrammeRoom, string> = {
  main_hall: 'Main Hall',
  room_2: 'Room 2',
  room_3: 'Room 3',
  main_hall_room_2: 'Main Hall + Room 2',
  all_rooms: 'All rooms',
};

const resourceUrl = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;

  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}, 'Use a valid HTTP or HTTPS resource URL.');

export const panelParticipantSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(panelParticipantRoles),
  name: z.string().trim().min(1, 'Each panel participant needs a name.').max(120),
  proposalId: z.string().uuid('Select a confirmed speaker, moderator, or panelist.'),
}).strict();

const panelParticipantsListSchema = z.array(panelParticipantSchema).max(16).superRefine((items, ctx) => {
  const seenIds = new Set<string>();
  const seenProposals = new Set<string>();

  items.forEach((item, index) => {
    if (seenIds.has(item.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'id'], message: 'Panel participant IDs must be unique.' });
    }
    seenIds.add(item.id);

    if (seenProposals.has(item.proposalId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'proposalId'], message: 'That person is already on this panel.' });
    }
    seenProposals.add(item.proposalId);
  });
});

export const programmeRowSchema = z.object({
  id: z.string().uuid(),
  slotId: z.string().uuid().optional(),
  time: z.string().trim().max(80).transform((value) => value || 'TBD'),
  room: z.enum(programmeRooms).optional(),
  speaker: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1, 'Each row needs a title.').max(200),
  type: z.enum(programmeTypes),
  lead: z.string().trim().max(200),
  speakerProposalIds: z.array(z.string().uuid()).max(20).default([]).transform((ids) => [...new Set(ids)]),
  sponsorIds: z.array(programmeSponsorIdSchema).max(10).transform((ids) => [...new Set(ids)]).optional(),
  panelParticipants: panelParticipantsListSchema.optional(),
  description: z.string().trim().max(2000),
  resourceTitle: z.string().trim().max(200),
  resourceUrl,
}).strict();

export const programmeSaveSchema = z.object({
  revision: z.number().int().nonnegative().max(2147483646),
  rows: z.array(programmeRowSchema).max(100),
}).strict().refine((value) => new Set(value.rows.map((row) => row.id)).size === value.rows.length, 'Row IDs must be unique.');

export type PanelParticipant = z.output<typeof panelParticipantSchema>;
export type ProgrammeRow = z.output<typeof programmeRowSchema>;
export type ProgrammeSave = z.output<typeof programmeSaveSchema>;
export type ProgrammeSnapshot = { rows: ProgrammeRow[]; revision: number; updated_at: string | null; updated_by: string | null };
