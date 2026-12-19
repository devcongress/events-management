-- Support all-year community blasts (meetups, speakers, and all conference tickets)
-- and high-throughput Resend Pro batch draining on annual_conference_attendee_blasts.
begin;

alter table public.annual_conference_attendee_blasts
  add column if not exists audience_scope text not null default 'attendees'
    check (audience_scope in ('attendees', 'all_community'));

create or replace function public.annual_conference_community_audience(p_edition_id uuid)
returns table(name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  with raw_contacts as (
    select
      coalesce(nullif(btrim(t.attendee_name), ''), nullif(btrim(o.purchaser_name), ''), 'Friend') as name,
      lower(btrim(coalesce(nullif(t.attendee_email, ''), o.purchaser_email))) as email
    from public.annual_conference_tickets t
    left join public.annual_conference_ticket_orders o on o.id = t.order_id
    where t.edition_id = p_edition_id
      and t.status in ('issued', 'checked_in')
    union all
    select
      coalesce(nullif(btrim(o.purchaser_name), ''), 'Friend') as name,
      lower(btrim(o.purchaser_email)) as email
    from public.annual_conference_ticket_orders o
    where o.edition_id = p_edition_id
      and o.status = 'paid'
      and o.payment_mode = 'live'
      and o.purchaser_email is not null
    union all
    select
      coalesce(nullif(btrim(r.name), ''), 'Friend') as name,
      lower(btrim(r.normalized_email)) as email
    from public.annual_conference_registrations r
    where r.edition_id = p_edition_id
      and r.status <> 'cancelled'
    union all
    select
      coalesce(nullif(btrim(s.speaker_name), ''), 'Friend') as name,
      lower(btrim(s.speaker_email)) as email
    from public.annual_conference_speaker_submissions s
    where s.edition_id = p_edition_id
      and s.speaker_email is not null
    union all
    select
      coalesce(nullif(btrim(er.name), ''), 'Friend') as name,
      lower(btrim(er.normalized_email)) as email
    from public.event_registrations er
    where er.status <> 'cancelled'
  )
  select
    coalesce(min(nullif(c.name, 'Friend')), 'Friend') as name,
    c.email
  from raw_contacts c
  where c.email is not null
    and c.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    and not exists (
      select 1
      from public.annual_conference_email_suppressions sup
      where lower(btrim(sup.email)) = c.email
    )
  group by c.email;
$$;

revoke all on function public.annual_conference_community_audience(uuid) from public, anon, authenticated;
grant execute on function public.annual_conference_community_audience(uuid) to service_role;

create or replace function public.annual_conference_blast_audience(p_edition_id uuid, p_scope text)
returns table(name text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select a.name, a.email
  from public.annual_conference_community_audience(p_edition_id) a
  where p_scope = 'all_community'
  union all
  select a.name, a.email
  from public.annual_conference_update_audience(p_edition_id) a
  where coalesce(p_scope, 'attendees') <> 'all_community';
$$;

revoke all on function public.annual_conference_blast_audience(uuid, text) from public, anon, authenticated;
grant execute on function public.annual_conference_blast_audience(uuid, text) to service_role;

drop function if exists public.create_annual_conference_attendee_blast(uuid, text, text, text);

create or replace function public.create_annual_conference_attendee_blast(
  p_edition_id uuid,
  p_subject text,
  p_body text,
  p_actor text,
  p_audience_scope text default 'attendees'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  blast_id uuid;
  scope text := coalesce(nullif(btrim(p_audience_scope), ''), 'attendees');
begin
  if scope not in ('attendees', 'all_community') then
    raise exception 'conference_blast_scope_invalid';
  end if;

  insert into public.annual_conference_attendee_blasts(edition_id, subject, body, created_by_email, audience_scope)
    values (p_edition_id, btrim(p_subject), btrim(p_body), lower(btrim(p_actor)), scope)
    returning id into blast_id;

  insert into public.annual_conference_attendee_blast_deliveries(blast_id, recipient_name, recipient_email)
    select blast_id, a.name, a.email from public.annual_conference_blast_audience(p_edition_id, scope) a;

  return blast_id;
end;
$$;

revoke all on function public.create_annual_conference_attendee_blast(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_annual_conference_attendee_blast(uuid, text, text, text, text) to service_role;

create or replace function public.queue_annual_conference_attendee_blast(p_edition_id uuid, p_blast_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  scope text;
begin
  select audience_scope
    into scope
  from public.annual_conference_attendee_blasts
  where id = p_blast_id
    and edition_id = p_edition_id
    and status = 'draft'
  for update;

  if not found then
    raise exception 'conference_blast_not_draft';
  end if;

  update public.annual_conference_attendee_blast_deliveries d
    set status = case
      when exists (
        select 1
        from public.annual_conference_blast_audience(p_edition_id, scope) a
        where a.email = d.recipient_email
      ) then 'queued'
      else 'suppressed'
    end
  where blast_id = p_blast_id;

  update public.annual_conference_attendee_blasts
    set status = 'queued', queued_at = now()
  where id = p_blast_id;
end;
$$;

revoke all on function public.queue_annual_conference_attendee_blast(uuid, uuid) from public, anon, authenticated;
grant execute on function public.queue_annual_conference_attendee_blast(uuid, uuid) to service_role;

create or replace function public.claim_annual_conference_attendee_updates(p_claim uuid, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed jsonb;
begin
  if p_claim is null or p_limit not between 1 and 100 then
    raise exception 'conference_blast_claim_invalid';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('conference-attendee-updates', 0));

  if exists (
    select 1
    from public.annual_conference_attendee_blast_deliveries
    where status = 'sending' and claimed_until > now()
  ) then
    return '[]'::jsonb;
  end if;

  update public.annual_conference_attendee_blast_deliveries d
    set status = 'suppressed', provider_payload = null, claim_token = null, claimed_until = null
  from public.annual_conference_attendee_blasts b
  where b.id = d.blast_id
    and d.status in ('queued', 'failed', 'sending')
    and not exists (
      select 1
      from public.annual_conference_blast_audience(b.edition_id, b.audience_scope) a
      where a.email = d.recipient_email
    );

  update public.annual_conference_attendee_blast_deliveries
    set status = 'failed', next_attempt_at = 'infinity', provider_payload = null, claim_token = null, claimed_until = null
  where status in ('queued', 'failed', 'sending')
    and provider_email_id is null
    and (attempt_count >= 5 or first_attempt_at <= now() - interval '1 hour');

  with due as (
    select d.id
    from public.annual_conference_attendee_blast_deliveries d
    join public.annual_conference_attendee_blasts b on b.id = d.blast_id
    where b.status = 'queued'
      and d.attempt_count < 5
      and d.provider_email_id is null
      and public.annual_conference_email_allowed('update', d.id, d.recipient_email)
      and (d.first_attempt_at is null or d.first_attempt_at > now() - interval '1 hour')
      and (
        (d.status in ('queued', 'failed') and d.next_attempt_at <= now())
        or (d.status = 'sending' and d.claimed_until <= now())
      )
    order by b.created_at, d.id
    limit p_limit
    for update of d skip locked
  ), updated as (
    update public.annual_conference_attendee_blast_deliveries d
      set status = 'sending',
        attempt_count = d.attempt_count + 1,
        claim_token = p_claim,
        claimed_until = now() + interval '10 minutes',
        first_attempt_at = coalesce(d.first_attempt_at, now())
    from due
    where d.id = due.id
    returning d.*
  )
  select coalesce(
    jsonb_agg(
      to_jsonb(u) || jsonb_build_object(
        'subject', b.subject,
        'body', b.body,
        'audience_scope', b.audience_scope
      )
    ),
    '[]'::jsonb
  )
  into claimed
  from updated u
  join public.annual_conference_attendee_blasts b on b.id = u.blast_id;

  return claimed;
end;
$$;

revoke all on function public.claim_annual_conference_attendee_updates(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_annual_conference_attendee_updates(uuid, integer) to service_role;

create or replace function public.freeze_annual_conference_attendee_update(p_id uuid, p_claim uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  frozen jsonb;
begin
  update public.annual_conference_attendee_blast_deliveries
    set provider_payload = coalesce(provider_payload, p_payload)
  where id = p_id
    and claim_token = p_claim
    and status = 'sending'
    and claimed_until > now()
    and first_attempt_at > now() - interval '1 hour'
    and exists (
      select 1
      from public.annual_conference_attendee_blasts b,
        lateral public.annual_conference_blast_audience(b.edition_id, b.audience_scope) a
      where b.id = blast_id and a.email = recipient_email
    )
  returning provider_payload into frozen;

  return frozen;
end;
$$;

revoke all on function public.freeze_annual_conference_attendee_update(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.freeze_annual_conference_attendee_update(uuid, uuid, jsonb) to service_role;

create or replace function public.finish_annual_conference_attendee_updates_batch(p_claim uuid, p_results jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_claim is null or p_results is null or jsonb_typeof(p_results) <> 'array' then
    raise exception 'conference_blast_batch_invalid';
  end if;

  with item as (
    select
      (entry->>'id')::uuid as id,
      nullif(btrim(entry->>'provider_email_id'), '') as provider_email_id
    from jsonb_array_elements(p_results) as entry
  )
  update public.annual_conference_attendee_blast_deliveries d
    set status = case when item.provider_email_id is null then 'failed' else 'accepted' end,
      provider_email_id = item.provider_email_id,
      claim_token = null,
      claimed_until = null,
      next_attempt_at = now() + interval '5 minutes'
  from item
  where d.id = item.id
    and d.claim_token = p_claim
    and d.status = 'sending';

  update public.annual_conference_attendee_blasts b
    set status = 'complete'
  where status = 'queued'
    and not exists (
      select 1
      from public.annual_conference_attendee_blast_deliveries d
      where d.blast_id = b.id
        and d.status not in ('accepted', 'suppressed')
    );
end;
$$;

revoke all on function public.finish_annual_conference_attendee_updates_batch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finish_annual_conference_attendee_updates_batch(uuid, jsonb) to service_role;

commit;
