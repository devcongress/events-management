import type { Context } from 'hono';
import { publicMeetupMediaUrl } from '@/lib/event-cover';
import type { Database, ProjectNightRecurrenceRow } from '@/types/supabase';
import { getSupabaseAdminClient } from './server';

export type ProjectNightRecurrence = ProjectNightRecurrenceRow;

type CommunityEventRow = Database['public']['Tables']['community_events']['Row'];

export type ProjectNightManagedEvent = {
  id: string;
  slug: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  location_type: CommunityEventRow['location_type'];
  venue_name: string | null;
  venue_address: string | null;
  online_url: string | null;
  registration_url: string | null;
  cover_url: string;
  publication_status: CommunityEventRow['publication_status'];
};

export type ProjectNightManagementPayload = {
  recurrence: {
    enabled: boolean;
    next_date: string;
    cover_url: string;
  };
  source_event: ProjectNightManagedEvent;
  active_event: ProjectNightManagedEvent;
  upcoming_occurrences: Array<{
    id: string;
    slug: string;
    occurrence_date: string;
    starts_at: string;
    ends_at: string;
    publication_status: CommunityEventRow['publication_status'];
  }>;
};

export type UpdateProjectNightManagementInput = {
  linkId: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  location_type: CommunityEventRow['location_type'];
  venue_name?: string;
  venue_address?: string;
  online_url?: string;
  registration_url?: string;
  cover_url?: string | null;
};

export class ProjectNightManagementError extends Error {
  constructor(
    message: string,
    readonly code: 'not_found' | 'validation' | 'unavailable',
  ) {
    super(message);
  }
}

const MANAGED_EVENT_COLUMNS = [
  'id',
  'slug',
  'name',
  'description',
  'starts_at',
  'ends_at',
  'timezone',
  'location_type',
  'location_name',
  'location_label',
  'venue_address',
  'online_url',
  'stream_url',
  'registration_url',
  'cover_url',
  'publication_status',
].join(', ');

function toManagedEvent(row: Pick<
  CommunityEventRow,
  | 'id'
  | 'slug'
  | 'name'
  | 'description'
  | 'starts_at'
  | 'ends_at'
  | 'timezone'
  | 'location_type'
  | 'location_name'
  | 'location_label'
  | 'venue_address'
  | 'online_url'
  | 'stream_url'
  | 'registration_url'
  | 'cover_url'
  | 'publication_status'
>): ProjectNightManagedEvent {
  const venueName = row.location_type === 'online' ? 'Online' : row.location_name;

  return {
    id: row.id,
    slug: row.slug,
    title: row.name,
    description: row.description ?? '',
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    timezone: row.timezone,
    location_type: row.location_type,
    venue_name: venueName,
    venue_address: row.venue_address ?? row.location_label,
    online_url: row.online_url ?? row.stream_url,
    registration_url: row.registration_url,
    cover_url: publicMeetupMediaUrl(row.cover_url) ?? row.cover_url,
    publication_status: row.publication_status,
  };
}

function mapManagementError(error: { message?: string } | null): ProjectNightManagementError {
  const message = error?.message ?? '';

  if (message.includes('project_night_management_link_invalid') || message.includes('project_night_source_missing')) {
    return new ProjectNightManagementError('This Project Night link is no longer available.', 'not_found');
  }
  if (message.includes('project_night_name_invalid')) {
    return new ProjectNightManagementError('Keep "Project Night" in the event title (200 characters or fewer).', 'validation');
  }
  if (message.includes('project_night_description_invalid')) {
    return new ProjectNightManagementError('Enter an event description (5000 characters or fewer).', 'validation');
  }
  if (message.includes('project_night_thursday_required')) {
    return new ProjectNightManagementError('Project Night must start on a Thursday in Africa/Accra.', 'validation');
  }
  if (message.includes('project_night_schedule_invalid')) {
    return new ProjectNightManagementError('End time must be after start time and within 24 hours.', 'validation');
  }
  if (message.includes('project_night_venue_required')) {
    return new ProjectNightManagementError('Enter the venue name.', 'validation');
  }
  if (message.includes('project_night_online_url_required')) {
    return new ProjectNightManagementError('Enter the online event link.', 'validation');
  }
  if (message.includes('project_night_location_invalid')) {
    return new ProjectNightManagementError('Choose a valid location type.', 'validation');
  }

  return new ProjectNightManagementError('Unable to save Project Night details.', 'unavailable');
}

export async function getProjectNightRecurrence(c: Context): Promise<ProjectNightRecurrence | null> {
  const client = getSupabaseAdminClient(c);
  const { data, error } = await client.from('project_night_recurrence').select('*').eq('id', true).maybeSingle();

  if (error) throw new Error('Unable to load Project Night recurrence. Apply the recurrence migration first.');

  return data;
}

export async function configureProjectNight(eventId: string, action: 'enable' | 'pause' | 'skip', c: Context) {
  const client = getSupabaseAdminClient(c);
  const { data, error } = await client.rpc('configure_project_night', { p_event_id: eventId, p_action: action });

  if (error) throw new Error('Unable to update recurrence. The template must be a Thursday Project Night in Africa/Accra.');

  return data;
}

export async function advanceProjectNight(c: Context): Promise<string | null> {
  const client = getSupabaseAdminClient(c);
  const { data, error } = await client.rpc('advance_project_night');

  if (error) throw new Error('Unable to advance Project Night recurrence.');

  return data;
}

export async function ensureProjectNightManagementLink(c: Context, rotate = false): Promise<string> {
  const client = getSupabaseAdminClient(c);
  const { data, error } = await client.rpc('ensure_project_night_management_link', { p_rotate: rotate });

  if (error || typeof data !== 'string') {
    throw new Error('Enable Project Night recurrence before creating a private organizer link.');
  }

  return data;
}

export async function getProjectNightManagement(
  linkId: string,
  c: Context,
): Promise<ProjectNightManagementPayload | null> {
  const client = getSupabaseAdminClient(c);
  const { data: recurrence, error: recurrenceError } = await client
    .from('project_night_recurrence')
    .select('source_event_id, enabled, next_date, cover_url')
    .eq('id', true)
    .eq('management_link_id', linkId)
    .maybeSingle();

  if (recurrenceError) {
    throw new ProjectNightManagementError('Unable to load Project Night details.', 'unavailable');
  }
  if (!recurrence) return null;

  const { data: sourceRow, error: sourceError } = await client
    .from('community_events')
    .select(MANAGED_EVENT_COLUMNS)
    .eq('id', recurrence.source_event_id)
    .is('deleted_at', null)
    .maybeSingle();

  if (sourceError) {
    throw new ProjectNightManagementError('Unable to load Project Night details.', 'unavailable');
  }
  if (!sourceRow) return null;

  const { data: occurrenceRows, error: occError } = await client
    .from('project_night_occurrences' as never)
    .select('occurrence_date, event_id, skipped')
    .eq('skipped', false)
    .order('occurrence_date', { ascending: true });

  if (occError) {
    throw new ProjectNightManagementError('Unable to load Project Night occurrences.', 'unavailable');
  }

  const occurrences = (occurrenceRows ?? []) as Array<{ occurrence_date: string; event_id: string | null }>;
  const occurrenceIds = occurrences.map((item) => item.event_id).filter((id): id is string => Boolean(id));
  const occurrenceEventMap = new Map<string, CommunityEventRow>();

  if (occurrenceIds.length > 0) {
    const { data: occEvents, error: occEventsError } = await client
      .from('community_events')
      .select(MANAGED_EVENT_COLUMNS)
      .in('id', occurrenceIds)
      .is('deleted_at', null);

    if (occEventsError) {
      throw new ProjectNightManagementError('Unable to load Project Night occurrences.', 'unavailable');
    }
    for (const row of (occEvents ?? []) as unknown as CommunityEventRow[]) {
      occurrenceEventMap.set(row.id, row);
    }
  }

  const nowMs = Date.now();
  const upcomingOccurrences = occurrences.flatMap((occ) => {
    if (!occ.event_id) return [];
    const event = occurrenceEventMap.get(occ.event_id);

    if (!event) return [];
    const endsAtMs = new Date(event.ends_at).getTime();

    if (endsAtMs <= nowMs && event.publication_status !== 'draft') return [];

    return [{ occ, event }];
  });

  const sourceEvent = toManagedEvent(sourceRow as unknown as CommunityEventRow);
  const activeEventRow = upcomingOccurrences[0]?.event ?? (sourceRow as unknown as CommunityEventRow);

  return {
    recurrence: {
      enabled: recurrence.enabled,
      next_date: recurrence.next_date,
      cover_url: publicMeetupMediaUrl(recurrence.cover_url) ?? recurrence.cover_url,
    },
    source_event: sourceEvent,
    active_event: toManagedEvent(activeEventRow),
    upcoming_occurrences: upcomingOccurrences.map(({ occ, event }) => ({
      id: event.id,
      slug: event.slug,
      occurrence_date: occ.occurrence_date,
      starts_at: event.starts_at,
      ends_at: event.ends_at,
      publication_status: event.publication_status,
    })),
  };
}

export async function updateProjectNightFromManagement(
  input: UpdateProjectNightManagementInput,
  c: Context,
): Promise<ProjectNightManagementPayload> {
  const client = getSupabaseAdminClient(c);
  const { error } = await client.rpc('update_project_night_from_management', {
    p_link_id: input.linkId,
    p_name: input.title,
    p_description: input.description,
    p_starts_at: input.starts_at,
    p_ends_at: input.ends_at,
    p_location_type: input.location_type,
    p_venue_name: input.venue_name?.trim() || null,
    p_venue_address: input.venue_address?.trim() || null,
    p_online_url: input.online_url?.trim() || null,
    p_registration_url: input.registration_url?.trim() || null,
    p_cover_url: input.cover_url?.trim() || null,
  });

  if (error) throw mapManagementError(error);

  const refreshed = await getProjectNightManagement(input.linkId, c);

  if (!refreshed) {
    throw new ProjectNightManagementError('This Project Night link is no longer available.', 'not_found');
  }

  return refreshed;
}
