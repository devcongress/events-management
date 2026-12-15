-- Permanent, rotatable organizer capability link for the recurring Project Night series.
begin;

alter table public.project_night_recurrence
  add column if not exists management_link_id uuid unique,
  add column if not exists management_link_rotated_at timestamptz;

update public.project_night_recurrence
set
  management_link_id = coalesce(management_link_id, gen_random_uuid()),
  management_link_rotated_at = coalesce(management_link_rotated_at, now())
where id = true
  and management_link_id is null;

create or replace function public.ensure_project_night_management_link(p_rotate boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  config public.project_night_recurrence;
  next_link_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('project-night-recurrence'));

  select *
  into config
  from public.project_night_recurrence
  where id = true
  for update;

  if not found then
    raise exception 'project_night_recurrence_not_configured';
  end if;

  if config.management_link_id is null or coalesce(p_rotate, false) then
    next_link_id := gen_random_uuid();

    update public.project_night_recurrence
    set
      management_link_id = next_link_id,
      management_link_rotated_at = now(),
      updated_at = now()
    where id = true;

    return next_link_id;
  end if;

  return config.management_link_id;
end;
$$;

create or replace function public.update_project_night_from_management(
  p_link_id uuid,
  p_name text,
  p_description text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_location_type text,
  p_venue_name text,
  p_venue_address text,
  p_online_url text,
  p_registration_url text,
  p_cover_url text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  config public.project_night_recurrence;
  source_event public.community_events;
  active_occurrence public.project_night_occurrences;
  active_event public.community_events;
  clean_name text := nullif(btrim(p_name), '');
  clean_description text := nullif(btrim(p_description), '');
  clean_venue_name text := nullif(btrim(p_venue_name), '');
  clean_venue_address text := nullif(btrim(p_venue_address), '');
  clean_online_url text := nullif(btrim(p_online_url), '');
  clean_registration_url text := nullif(btrim(p_registration_url), '');
  clean_cover_url text := nullif(btrim(p_cover_url), '');
  next_location_name text;
  next_location_label text;
  resolved_cover text;
  event_duration interval;
  accra_start_time time;
  source_starts_at timestamptz;
  source_ends_at timestamptz;
  occ_record record;
  occ_starts_at timestamptz;
  occ_ends_at timestamptz;
  updated_occurrence_ids uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtext('project-night-recurrence'));

  if p_link_id is null then
    raise exception 'project_night_management_link_invalid';
  end if;

  select *
  into config
  from public.project_night_recurrence
  where id = true
    and management_link_id = p_link_id
  for update;

  if not found then
    raise exception 'project_night_management_link_invalid';
  end if;

  select *
  into source_event
  from public.community_events
  where id = config.source_event_id
    and deleted_at is null
  for update;

  if not found then
    raise exception 'project_night_source_missing';
  end if;

  if clean_name is null or char_length(clean_name) > 200 or clean_name !~* '\mproject[[:space:]-]+night\M' then
    raise exception 'project_night_name_invalid';
  end if;

  if clean_description is null or char_length(clean_description) > 5000 then
    raise exception 'project_night_description_invalid';
  end if;

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'project_night_schedule_invalid';
  end if;

  event_duration := p_ends_at - p_starts_at;

  if event_duration > interval '24 hours' then
    raise exception 'project_night_schedule_invalid';
  end if;

  if extract(isodow from p_starts_at at time zone 'Africa/Accra') <> 4 then
    raise exception 'project_night_thursday_required';
  end if;

  if p_location_type is null or p_location_type not in ('in_person', 'online', 'hybrid') then
    raise exception 'project_night_location_invalid';
  end if;

  if p_location_type in ('in_person', 'hybrid') and clean_venue_name is null then
    raise exception 'project_night_venue_required';
  end if;

  if p_location_type in ('online', 'hybrid') and clean_online_url is null then
    raise exception 'project_night_online_url_required';
  end if;

  next_location_name := case
    when p_location_type = 'online' then 'Online'
    else coalesce(clean_venue_name, nullif(btrim(source_event.location_name), ''), 'Venue to be announced')
  end;

  next_location_label := case
    when p_location_type = 'online' then 'Online'
    else coalesce(clean_venue_address, clean_venue_name, nullif(btrim(source_event.location_label), ''), next_location_name)
  end;

  resolved_cover := coalesce(clean_cover_url, nullif(btrim(config.cover_url), ''), source_event.cover_url);
  accra_start_time := (p_starts_at at time zone 'Africa/Accra')::time;
  source_starts_at := ((source_event.starts_at at time zone 'Africa/Accra')::date + accra_start_time) at time zone 'Africa/Accra';
  source_ends_at := source_starts_at + event_duration;

  update public.project_night_recurrence
  set
    cover_url = resolved_cover,
    updated_at = now()
  where id = true;

  update public.community_events
  set
    name = clean_name,
    description = clean_description,
    starts_at = source_starts_at,
    ends_at = source_ends_at,
    timezone = 'Africa/Accra',
    location_type = p_location_type,
    location_name = next_location_name,
    location_label = next_location_label,
    venue_address = case when p_location_type = 'online' then null else clean_venue_address end,
    online_url = clean_online_url,
    stream_url = clean_online_url,
    registration_url = clean_registration_url,
    external_url = coalesce(clean_registration_url, clean_online_url),
    cover_url = resolved_cover,
    updated_at = now()
  where id = source_event.id
  returning * into source_event;

  for occ_record in
    select o.occurrence_date, e.id as event_id
    from public.project_night_occurrences o
    join public.community_events e on e.id = o.event_id
    where e.id <> source_event.id
      and e.deleted_at is null
      and o.skipped = false
      and (e.ends_at > now() or e.publication_status = 'draft')
    order by o.occurrence_date asc
    for update of e
  loop
    occ_starts_at := (occ_record.occurrence_date + accra_start_time) at time zone 'Africa/Accra';
    occ_ends_at := occ_starts_at + event_duration;

    update public.community_events
    set
      name = clean_name,
      description = clean_description,
      starts_at = occ_starts_at,
      ends_at = occ_ends_at,
      timezone = 'Africa/Accra',
      location_type = p_location_type,
      location_name = next_location_name,
      location_label = next_location_label,
      venue_address = case when p_location_type = 'online' then null else clean_venue_address end,
      online_url = clean_online_url,
      stream_url = clean_online_url,
      registration_url = clean_registration_url,
      external_url = coalesce(clean_registration_url, clean_online_url),
      cover_url = resolved_cover,
      updated_at = now()
    where id = occ_record.event_id;

    updated_occurrence_ids := array_append(updated_occurrence_ids, occ_record.event_id);
  end loop;

  select o.*
  into active_occurrence
  from public.project_night_occurrences o
  join public.community_events e on e.id = o.event_id
  where e.deleted_at is null
    and o.skipped = false
    and (e.ends_at > now() or e.publication_status = 'draft')
  order by o.occurrence_date asc
  limit 1;

  if active_occurrence.event_id is not null then
    select * into active_event from public.community_events where id = active_occurrence.event_id;
  else
    active_event := source_event;
  end if;

  insert into public.admin_audit_log (action, target_type, target_id, metadata)
  values (
    'event.recurrence.management_updated',
    'event',
    coalesce(active_event.id, source_event.id)::text,
    jsonb_build_object(
      'source_event_id', source_event.id,
      'updated_occurrence_ids', to_jsonb(updated_occurrence_ids)
    )
  );

  return jsonb_build_object(
    'source_event', to_jsonb(source_event),
    'active_event', to_jsonb(active_event),
    'updated_occurrence_ids', to_jsonb(updated_occurrence_ids)
  );
end;
$$;

revoke all on function public.ensure_project_night_management_link(boolean), public.update_project_night_from_management(uuid, text, text, timestamptz, timestamptz, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ensure_project_night_management_link(boolean), public.update_project_night_from_management(uuid, text, text, timestamptz, timestamptz, text, text, text, text, text, text) to service_role;

commit;
