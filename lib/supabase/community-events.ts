import type { Context } from 'hono';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from './server';
import type { Event, EventStatus, PublicEvent, PublicMeetup, PublicMeetupScheduleItem, PublicMeetupSpeaker } from '@/types';
import type { CommunityEventSeriesType, CommunityEventStatus, Database, Json } from '@/types/supabase';
import { allowedCfpKinds, cfpKindsSchema } from '@/lib/cfp-kinds';
import { inferEventSeriesType, isEventSeriesType } from '@/lib/event-series';
import { canonicalizeSystemDesignSchedule } from '@/lib/system-design';
import { safeHttpUrl, safePublicResourceUrl, safeWebsiteUrl } from '@/lib/safe-url';
import { isEventFormat } from '@/lib/event-format';
import { EVENT_ANNOUNCEMENT_FALLBACK_COVER, publicEventCoverUrl, publicMeetupMediaUrl } from '@/lib/event-cover';
import { PUBLIC_EVENT_COLLECTION_LIMIT } from '@/lib/public-api-policy';
import { projectNightPrimaryAction } from '@/lib/project-night-contact';
import { envValue } from '@/server/env';

type CommunityEventRow = Database['public']['Tables']['community_events']['Row'];
type CommunityEventInsert = Database['public']['Tables']['community_events']['Insert'];
type CommunityEventUpdate = Database['public']['Tables']['community_events']['Update'];

export type ArchivedCommunityEvent = Event & {
  deleted_at: string;
  deleted_by_email: string | null;
  delete_reason: string | null;
  restore_until: string | null;
  can_restore: boolean;
  restore_blocker: 'expired' | 'event_ended' | null;
};

const DEFAULT_COVER = EVENT_ANNOUNCEMENT_FALLBACK_COVER;
const DEFAULT_LOCATION = {
  label: 'Accra, Ghana',
  name: 'Accra, Ghana',
  url: null,
};

export type CreateCommunityEventInput = {
  cfp_allowed_kinds?: Event['cfp_allowed_kinds'];
  name: string;
  description: string | null;
  event_date: string;
  format?: Event['format'];
  series_type?: Event['series_type'];
  end_date?: string | null;
  slug?: string | null;
  cover?: string | null;
  location?: {
    label?: string | null;
    name?: string | null;
    url?: string | null;
  } | null;
  registration_url?: string | null;
  stream_url?: string | null;
  embed_stream?: boolean;
  publish_to_website?: boolean;
  external_source?: string | null;
  external_id?: string | null;
  external_url?: string | null;
  external_synced_at?: string | null;
};

export function canUseSupabaseCommunityEvents(c?: Context): boolean {
  return isSupabaseRuntimeEnabled(c);
}

export async function getSupabaseCommunityEvents(c?: Context): Promise<Event[] | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .is('deleted_at', null)
    .order('starts_at', { ascending: false });

  if (error) throw new Error('Unable to load community events');

  return data.map((row) => toEvent(row, c));
}

export async function getSupabaseCommunityEventById(id: string, c?: Context): Promise<Event | null | undefined> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw new Error('Unable to load community event');

  return data ? toEvent(data, c) : undefined;
}

export async function getSupabaseCommunityEventBySlug(slug: string, c?: Context): Promise<Event | null | undefined> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .eq('slug', slug)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw new Error('Unable to load community event');

  return data ? toEvent(data, c) : undefined;
}

export async function getSupabaseCommunityEventByExternalId(
  source: string,
  externalId: string,
  c?: Context,
): Promise<Event | null | undefined> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .eq('external_source', source)
    .eq('external_id', externalId)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw new Error('Unable to load community event');

  return data ? toEvent(data, c) : undefined;
}

export async function getSupabaseCommunityEventByRegistrationUrl(
  registrationUrl: string,
  c?: Context,
): Promise<Event | null | undefined> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .eq('registration_url', registrationUrl)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw new Error('Unable to load community event');

  return data ? toEvent(data, c) : undefined;
}

export async function createSupabaseCommunityEvent(input: CreateCommunityEventInput, c?: Context): Promise<Event | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const startsAt = new Date(input.event_date);
  const endsAt = input.end_date ? new Date(input.end_date) : defaultEndDate(startsAt);
  const location = input.location ?? DEFAULT_LOCATION;
  const publishToWebsite = input.publish_to_website ?? true;
  const baseInsert: CommunityEventInsert = {
    cfp_allowed_kinds: allowedCfpKinds(input.cfp_allowed_kinds),
    slug: input.slug?.trim() || uniqueSlug(slugify(input.name)),
    name: input.name,
    description: input.description,
    series_type: input.series_type === undefined ? inferEventSeriesType(input.name) : input.series_type,
    event_format: input.format ?? 'meetup',
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    status: publishToWebsite ? 'upcoming' : 'draft',
    cover_url: input.cover || DEFAULT_COVER,
    location_label: location.label ?? location.name ?? DEFAULT_LOCATION.label,
    location_name: location.name ?? DEFAULT_LOCATION.name,
    location_url: location.url ?? null,
    registration_url: input.registration_url ?? null,
    stream_url: input.stream_url ?? null,
    embed_stream: input.embed_stream ?? false,
    publish_to_website: publishToWebsite,
    publication_status: publishToWebsite ? 'published' : 'draft',
  };
  const insertWithExternal: CommunityEventInsert = {
    ...baseInsert,
    external_source: input.external_source ?? null,
    external_id: input.external_id ?? null,
    external_url: input.external_url ?? null,
    external_synced_at: input.external_synced_at ?? null,
  };

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .insert(insertWithExternal)
    .select('*')
    .single();

  if (error && isMissingSeriesTypeColumn(error.message)) {
    const { series_type: _seriesType, ...fallbackInsert } = insertWithExternal;
    const fallback = await getSupabaseAdminClient(c)
      .from('community_events')
      .insert(fallbackInsert)
      .select('*')
      .single();

    if (fallback.error) throw new Error(fallback.error.message);

    return toEvent(fallback.data, c);
  }

  if (error && hasExternalMetadata(input) && isMissingExternalMetadataColumn(error.message)) {
    const fallback = await getSupabaseAdminClient(c)
      .from('community_events')
      .insert(baseInsert)
      .select('*')
      .single();

    if (fallback.error) throw new Error(fallback.error.message);

    return toEvent(fallback.data, c);
  }

  if (error) throw new Error(error.message);

  return toEvent(data, c);
}

function hasExternalMetadata(input: CreateCommunityEventInput): boolean {
  return Boolean(input.external_source || input.external_id || input.external_url || input.external_synced_at);
}

function isMissingExternalMetadataColumn(message: string): boolean {
  return /external_(source|id|url|synced_at)/i.test(message)
    && /(column|schema cache|does not exist|could not find)/i.test(message);
}

function isMissingSeriesTypeColumn(message: string): boolean {
  return /series_type/i.test(message)
    && /(column|schema cache|does not exist|could not find)/i.test(message);
}

export async function updateSupabaseCommunityEvent(
  id: string,
  input: Partial<Event> & Record<string, unknown>,
  c?: Context,
  expectedUpdatedAt?: string,
): Promise<Event | null | undefined> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const update: CommunityEventUpdate = {};

  if (input.cfp_allowed_kinds !== undefined) update.cfp_allowed_kinds = input.cfp_allowed_kinds;

  if (typeof input.name === 'string') update.name = input.name;
  if ('description' in input) update.description = typeof input.description === 'string' ? input.description : null;
  if ('series_type' in input) {
    update.series_type = isEventSeriesType(input.series_type) ? input.series_type as CommunityEventSeriesType : null;
  }
  if ('format' in input && isEventFormat(input.format)) update.event_format = input.format;
  if (typeof input.event_date === 'string') update.starts_at = new Date(input.event_date).toISOString();
  if (typeof input.end_date === 'string') update.ends_at = new Date(input.end_date).toISOString();
  if (typeof input.status === 'string') update.status = input.status as CommunityEventStatus;
  if (typeof input.slug === 'string') update.slug = input.slug;
  if (typeof input.cover === 'string') update.cover_url = input.cover;
  if (typeof input.stream_url === 'string' || input.stream_url === null) update.stream_url = input.stream_url ?? null;
  if (typeof input.embed_stream === 'boolean') update.embed_stream = input.embed_stream;
  if (typeof input.registration_url === 'string' || input.registration_url === null) update.registration_url = input.registration_url ?? null;
  if (input.location_type === 'in_person' || input.location_type === 'online' || input.location_type === 'hybrid') {
    update.location_type = input.location_type;
  }
  if (typeof input.venue_address === 'string' || input.venue_address === null) update.venue_address = input.venue_address ?? null;
  if (typeof input.online_url === 'string' || input.online_url === null) update.online_url = input.online_url ?? null;
  if (typeof input.publish_to_website === 'boolean') {
    update.publish_to_website = input.publish_to_website;
    update.publication_status = input.publish_to_website ? 'published' : 'draft';
  }
  if (typeof input.external_source === 'string' || input.external_source === null) update.external_source = input.external_source ?? null;
  if (typeof input.external_id === 'string' || input.external_id === null) update.external_id = input.external_id ?? null;
  if (typeof input.external_url === 'string' || input.external_url === null) update.external_url = input.external_url ?? null;
  if (typeof input.external_synced_at === 'string' || input.external_synced_at === null) update.external_synced_at = input.external_synced_at ?? null;
  if (input.location && typeof input.location === 'object') {
    const location = input.location as Event['location'];

    update.location_label = location?.label ?? null;
    update.location_name = location?.name ?? DEFAULT_LOCATION.name;
    update.location_url = location?.url ?? null;
  }
  if (Array.isArray(input.schedule)) update.schedule = input.schedule as unknown as Json[];
  if (Array.isArray(input.photos)) update.photos = input.photos as Json[];
  if (Array.isArray(input.videos)) update.videos = input.videos as Json[];

  const executeUpdate = (values: CommunityEventUpdate) => {
    let query = getSupabaseAdminClient(c)
      .from('community_events')
      .update(values)
      .eq('id', id);

    if (expectedUpdatedAt !== undefined) {
      query = query.is('deleted_at', null).eq('updated_at', expectedUpdatedAt);
    }

    return query.select('*').maybeSingle();
  };
  const { data, error } = await executeUpdate(update);

  if (error && 'series_type' in update && isMissingSeriesTypeColumn(error.message)) {
    const { series_type: _seriesType, ...fallbackUpdate } = update;
    const fallback = await executeUpdate(fallbackUpdate);

    if (fallback.error) throw new Error(fallback.error.message);

    return fallback.data ? toEvent(fallback.data, c) : undefined;
  }

  if (error) throw new Error(error.message);

  return data ? toEvent(data, c) : undefined;
}

export async function deleteSupabaseCommunityEvent(id: string, c?: Context): Promise<boolean | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c).rpc('hard_delete_community_event', {
    p_event_id: id,
  });

  if (error) throw new Error(error.message);

  return data === true;
}

export async function archiveSupabaseCommunityEvent(
  id: string,
  input: { deletedByEmail: string | null; reason?: string | null; restoreDays?: number },
  c?: Context,
): Promise<Event | null | undefined> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c).rpc('archive_community_event', {
    p_event_id: id,
    p_deleted_by_email: input.deletedByEmail ?? '',
    p_delete_reason: input.reason ?? null,
    p_restore_days: input.restoreDays ?? 30,
  });

  if (error) throw new Error(error.message);

  return data?.[0] ? toEvent(data[0] as CommunityEventRow, c) : undefined;
}

export async function restoreSupabaseArchivedCommunityEvent(id: string, c?: Context): Promise<Event | null | undefined> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c).rpc('restore_archived_community_event', {
    p_event_id: id,
  });

  if (error) throw new Error(error.message);

  return data?.[0] ? toEvent(data[0] as CommunityEventRow, c) : undefined;
}

export async function getSupabaseArchivedCommunityEvents(c?: Context): Promise<ArchivedCommunityEvent[] | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error: listError } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false });

  if (listError) throw new Error(listError.message);

  return (data ?? []).map((row) => toArchivedEvent(row, c));
}

export async function deleteSupabaseCommunityEventsByImportMatch(
  input: Pick<Event, 'id' | 'external_source' | 'external_id' | 'registration_url'>,
  c?: Context,
): Promise<string[] | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const matchedIds = new Set<string>();

  matchedIds.add(input.id);

  if (input.external_source && input.external_id) {
    const { data, error } = await getSupabaseAdminClient(c)
      .from('community_events')
      .select('id')
      .eq('external_source', input.external_source)
      .eq('external_id', input.external_id)
      .is('deleted_at', null);

    if (error) throw new Error(error.message);
    for (const row of data ?? []) matchedIds.add(row.id);
  }

  if (input.registration_url) {
    const { data, error } = await getSupabaseAdminClient(c)
      .from('community_events')
      .select('id')
      .eq('registration_url', input.registration_url)
      .is('deleted_at', null);

    if (error) throw new Error(error.message);
    for (const row of data ?? []) matchedIds.add(row.id);
  }

  const ids = Array.from(matchedIds);

  if (ids.length === 0) return [];

  const { error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .delete()
    .in('id', ids);

  if (error) throw new Error(error.message);

  return ids;
}

export async function getSupabasePublicMeetups(origin: string, c?: Context): Promise<PublicMeetup[] | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .eq('publish_to_website', true)
    .is('deleted_at', null)
    .eq('event_ownership', 'devcongress')
    .order('starts_at', { ascending: false })
    .limit(PUBLIC_EVENT_COLLECTION_LIMIT);

  if (error) throw new Error('Unable to load public meetups');

  return data.map((row) => toPublicMeetup(row, origin, c));
}

export async function getSupabasePublicEvents(
  c?: Context,
  options: { includePublicSubmissions?: boolean } = {},
): Promise<PublicEvent[] | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const query = getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .eq('publish_to_website', true)
    .eq('publication_status', 'published')
    .is('deleted_at', null);
  const filteredQuery = options.includePublicSubmissions === false
    ? query.neq('submission_source', 'public_submission')
    : query;
  const { data, error } = await filteredQuery
    .order('starts_at', { ascending: false })
    .limit(PUBLIC_EVENT_COLLECTION_LIMIT);

  if (error) throw new Error('Unable to load public events');

  return data
    .filter((row) => row.event_ownership === 'devcongress' || row.moderation_status === 'approved')
    .map((row) => toPublicEvent(row, c));
}

export async function getSupabasePublicEventPreviewMeetups(
  origin: string,
  c?: Context,
): Promise<PublicMeetup[] | null> {
  if (!canUseSupabaseCommunityEvents(c)) return null;

  const { data, error } = await getSupabaseAdminClient(c)
    .from('community_events')
    .select('*')
    .eq('publish_to_website', true)
    .eq('publication_status', 'published')
    .is('deleted_at', null)
    .order('starts_at', { ascending: false })
    .limit(PUBLIC_EVENT_COLLECTION_LIMIT);

  if (error) throw new Error('Unable to load event preview');

  return data
    .filter((row) => row.event_ownership === 'devcongress' || row.moderation_status === 'approved')
    .map((row) => toPublicMeetup(row, origin, c));
}

function toEvent(row: CommunityEventRow, c?: Context): Event {
  const kinds = cfpKindsSchema.safeParse(row.cfp_allowed_kinds);
  const supabaseUrl = envValue('VITE_SUPABASE_URL', c);

  return {
    cfp_allowed_kinds: kinds.success ? kinds.data : allowedCfpKinds(undefined),
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    series_type: isEventSeriesType(row.series_type) ? row.series_type : null,
    event_date: row.starts_at,
    end_date: row.ends_at,
    status: row.status as EventStatus,
    cover: publicEventCoverUrl(row.cover_url, supabaseUrl),
    location: {
      label: row.location_label ?? undefined,
      name: row.location_name,
      url: safeHttpUrl(row.location_url),
    },
    stream_url: safeHttpUrl(row.stream_url),
    embed_stream: row.embed_stream,
    registration_url: safeWebsiteUrl(row.registration_url),
    schedule: normalizeSchedule(row.schedule),
    photos: normalizePhotos(row.photos, supabaseUrl),
    videos: normalizeVideos(row.videos),
    publish_to_website: row.publish_to_website,
    ownership: row.event_ownership,
    format: row.event_format,
    submission_source: row.submission_source,
    moderation_status: row.moderation_status,
    publication_status: row.publication_status,
    timezone: row.timezone,
    location_type: row.location_type,
    venue_address: row.venue_address,
    online_url: safePublicResourceUrl(row.online_url),
    organizer_name: row.organizer_name,
    organizer_url: safeHttpUrl(row.organizer_url),
    source_submission_id: row.source_submission_id,
    external_source: row.external_source,
    external_id: row.external_id,
    external_url: safeHttpUrl(row.external_url),
    external_synced_at: row.external_synced_at,
    deleted_at: row.deleted_at,
    deleted_by_email: row.deleted_by_email,
    delete_reason: row.delete_reason,
    restore_until: row.restore_until,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toArchivedEvent(row: CommunityEventRow, c?: Context): ArchivedCommunityEvent {
  const event = toEvent(row, c);
  const now = Date.now();
  const restoreUntil = row.restore_until ? new Date(row.restore_until).getTime() : null;
  const endsAt = new Date(row.ends_at).getTime();
  const restoreExpired = restoreUntil !== null && restoreUntil < now;
  const eventEnded = endsAt <= now;

  return {
    ...event,
    deleted_at: row.deleted_at ?? row.updated_at,
    deleted_by_email: row.deleted_by_email,
    delete_reason: row.delete_reason,
    restore_until: row.restore_until,
    can_restore: !restoreExpired && !eventEnded,
    restore_blocker: restoreExpired ? 'expired' : eventEnded ? 'event_ended' : null,
  };
}

function toPublicEvent(row: CommunityEventRow, c?: Context): PublicEvent {
  const external = row.event_ownership === 'external';
  const supabaseUrl = envValue('VITE_SUPABASE_URL', c);

  return {
    id: row.id,
    slug: row.slug,
    title: row.name,
    summary: row.description ?? '',
    ownership: external ? 'external' : 'devcongress',
    series: isEventSeriesType(row.series_type) ? row.series_type : null,
    format: row.event_format,
    source: row.submission_source,
    moderation_status: row.moderation_status,
    publication_status: row.publication_status,
    classification: external ? 'community' : 'official',
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    timezone: row.timezone,
    location_type: row.location_type,
    venue_name: row.location_name || null,
    venue_address: row.venue_address ?? row.location_label,
    online_url: safePublicResourceUrl(row.online_url),
    stream_url: safeHttpUrl(row.stream_url),
    embed_stream: row.embed_stream ?? false,
    registration_url: safeWebsiteUrl(row.registration_url),
    primary_action: projectNightPrimaryAction(row.name),
    organizer_name: external ? (row.organizer_name ?? 'External organizer') : 'DevCongress',
    organizer_website: safeHttpUrl(row.organizer_url),
    cover_url: publicEventCoverUrl(row.cover_url, supabaseUrl),
    updated_at: row.updated_at,
  };
}

function toPublicMeetup(row: CommunityEventRow, origin: string, c?: Context): PublicMeetup {
  const supabaseUrl = envValue('VITE_SUPABASE_URL', c);
  const schedule = normalizeSchedule(row.schedule);
  const speakers = normalizeSpeakers(row.speakers, supabaseUrl);

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    series_type: isEventSeriesType(row.series_type) ? row.series_type : null,
    status: publicMeetupStatus(row.starts_at, row.ends_at),
    start: toWebsiteDateTime(row.starts_at),
    end: toWebsiteDateTime(row.ends_at),
    description: row.description ?? '',
    cover: publicEventCoverUrl(row.cover_url, supabaseUrl),
    location: {
      label: row.location_label ?? undefined,
      name: row.location_name,
      url: safeHttpUrl(row.location_url),
    },
    stream_url: safeHttpUrl(row.stream_url),
    embed_stream: row.embed_stream,
    registration_url: safeWebsiteUrl(row.registration_url),
    primary_action: projectNightPrimaryAction(row.name),
    speakers,
    schedule,
    photos: normalizePhotos(row.photos, supabaseUrl),
    videos: normalizeVideos(row.videos),
    // Historical field name retained for website compatibility; it now counts
    // both kinds of publishable archive presentation.
    talks_count: schedule.filter((item) => item.type === 'talk' || item.type === 'product_demo').length,
    published_talks_count: speakers.length,
    cfp_url: row.status === 'cfp_open' ? absoluteAppUrl(origin, `/cfp/${row.id}`) : null,
    archive_url: absoluteAppUrl(origin, `/archive/${row.id}`),
    updated_at: toWebsiteDateTime(row.updated_at),
  };
}

function normalizeSchedule(value: Json[]): PublicMeetupScheduleItem[] {
  return canonicalizeSystemDesignSchedule(
    value
    .filter(isRecord)
    .map((item) => ({
      time: stringValue(item.time, 'TBD'),
      title: stringValue(item.title, 'Untitled session'),
      type: scheduleType(item.type),
      lead: typeof item.lead === 'string' ? item.lead : null,
      facilitators: Array.isArray(item.facilitators)
        ? item.facilitators.filter((facilitator): facilitator is string => typeof facilitator === 'string' && facilitator.trim().length > 0).map((facilitator) => facilitator.trim()).slice(0, 12)
        : undefined,
      description: typeof item.description === 'string' ? item.description : null,
      system_design_title: typeof item.system_design_title === 'string' ? item.system_design_title : null,
      resources: Array.isArray(item.resources)
        ? item.resources.filter(isRecord).flatMap((resource) => {
          const url = safeHttpUrl(typeof resource.url === 'string' ? resource.url : null);

          return url ? [{
            title: stringValue(resource.title, 'Resource'),
            url,
          }] : [];
        })
        : [],
      shared_links: Array.isArray(item.shared_links)
        ? item.shared_links.flatMap((link) => {
          const url = safeHttpUrl(typeof link === 'string' ? link : null);

          return url ? [url] : [];
        })
        : [],
    })),
  );
}

function normalizeSpeakers(value: Json[], supabaseUrl?: string | null): PublicMeetupSpeaker[] {
  return value
    .filter(isRecord)
    .map((speaker) => ({
      name: stringValue(speaker.name, 'Speaker'),
      title: stringValue(speaker.title, 'DevCongress community speaker'),
      bio: typeof speaker.bio === 'string' ? speaker.bio : null,
      image: publicMeetupMediaUrl(typeof speaker.image === 'string' ? speaker.image : null, supabaseUrl) ?? '/images/logo.png',
      talk_title: stringValue(speaker.talk_title, 'Community talk'),
      talk_description: typeof speaker.talk_description === 'string' ? speaker.talk_description : null,
      slides_url: safeHttpUrl(typeof speaker.slides_url === 'string' ? speaker.slides_url : null),
      recording_url: safeHttpUrl(typeof speaker.recording_url === 'string' ? speaker.recording_url : null),
      socials: Array.isArray(speaker.socials)
        ? speaker.socials.filter(isRecord).flatMap((social) => {
          const platform = social.platform === 'github' || social.platform === 'website' ? social.platform : null;
          const url = safeHttpUrl(typeof social.url === 'string' ? social.url : null);

          return platform && url ? [{ platform, url }] : [];
        })
        : [],
    }));
}

function normalizePhotos(value: Json[], supabaseUrl?: string | null): PublicMeetup['photos'] {
  return value
    .filter(isRecord)
    .flatMap((photo) => {
      const type = (photo.type === 'folder' ? 'folder' : 'image') as 'folder' | 'image';
      const rawUrl = typeof photo.url === 'string' ? photo.url : null;
      const url = type === 'image' ? publicMeetupMediaUrl(rawUrl, supabaseUrl) : safeWebsiteUrl(rawUrl);

      return url ? [{
        url,
        type,
      }] : [];
    });
}

function normalizeVideos(value: Json[]): PublicMeetup['videos'] {
  return value
    .filter(isRecord)
    .flatMap((video) => {
      const embedUrl = safeHttpUrl(typeof video.embed_url === 'string' ? video.embed_url : null);

      return embedUrl ? [{
        title: stringValue(video.title, 'Recording'),
        embed_url: embedUrl,
      }] : [];
    });
}

function isRecord(value: Json): value is Record<string, Json> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function stringValue(value: Json | undefined, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

function scheduleType(value: Json | undefined): PublicMeetupScheduleItem['type'] {
  if (
    value === 'networking'
    || value === 'talk'
    || value === 'product_demo'
    || value === 'panel'
    || value === 'workshop'
    || value === 'system_design'
    || value === 'open_discussion'
    || value === 'break'
  ) {
    return value;
  }

  return 'talk';
}

function publicMeetupStatus(startsAt: string, endsAt: string): PublicMeetup['status'] {
  const now = Date.now();
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();

  if (now < start) return 'upcoming';
  if (now <= end) return 'live';

  return 'past';
}

function toWebsiteDateTime(value: string): string {
  const iso = new Date(value).toISOString();

  return `${iso.slice(0, 19)}+00:00`;
}

function absoluteAppUrl(origin: string, path: string): string {
  return new URL(path, origin).toString();
}

function defaultEndDate(startsAt: Date): Date {
  const end = new Date(startsAt);

  end.setHours(end.getHours() + 5);

  return end;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function uniqueSlug(slug: string): string {
  return `${slug}-${Date.now().toString(36)}`;
}
