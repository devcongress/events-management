begin;

alter table public.conference_referral_batches
  add column if not exists custom_codes text[];

alter table public.conference_referral_batches
  drop constraint if exists conference_referral_batches_custom_codes_check,
  add constraint conference_referral_batches_custom_codes_check check (
    custom_codes is null
    or (
      array_length(custom_codes, 1) = code_count
      and code_count between 1 and 500
    )
  );

create or replace function public.conference_referral_batch_codes(p_edition_id uuid, p_batch_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', b.id, 'codes',
    case
      when b.custom_codes is not null then to_jsonb(b.custom_codes)
      else (
        select jsonb_agg(public.conference_referral_code_text(b.code_seed, n) order by n)
        from generate_series(1, b.code_count) n
      )
    end)
  from public.conference_referral_batches b
  where b.edition_id = p_edition_id and b.id = p_batch_id and b.deleted_at is null;
$$;

drop function if exists public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text);
drop function if exists public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text, text);
drop function if exists public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text, text[]);

create function public.create_conference_referral_batch(
  p_edition_id uuid, p_referrer text, p_discount_percent integer, p_seats_per_code integer, p_code_count integer,
  p_expires_at timestamptz, p_request_key uuid, p_actor text, p_custom_codes text[] default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  batch public.conference_referral_batches;
  v_custom_codes text[];
  v_code text;
begin
  if not exists(select 1 from public.annual_conference_editions where id = p_edition_id and year = 2026)
    or nullif(trim(p_actor), '') is null then raise exception 'referral_invalid'; end if;

  if p_custom_codes is not null then
    if coalesce(array_length(p_custom_codes, 1), 0) <> p_code_count or p_code_count not between 1 and 500 then
      raise exception 'referral_custom_code_invalid';
    end if;

    select array_agg(upper(trim(coalesce(code, ''))) order by n)
    into v_custom_codes
    from unnest(p_custom_codes) with ordinality as t(code, n);

    foreach v_code in array v_custom_codes loop
      if v_code !~ '^[A-Z0-9][A-Z0-9-]{2,63}$' or length(replace(v_code, '-', '')) < 3 then
        raise exception 'referral_custom_code_invalid';
      end if;
    end loop;

    if (
      select count(distinct replace(code, '-', ''))
      from unnest(v_custom_codes) as code
    ) <> array_length(v_custom_codes, 1) then
      raise exception 'referral_custom_code_duplicate';
    end if;
  end if;

  insert into public.conference_referral_batches(
    edition_id, referrer, discount_percent, seats_per_code, code_count, expires_at, request_key, actor, custom_codes
  )
    values (
      p_edition_id, trim(p_referrer), p_discount_percent, p_seats_per_code, p_code_count,
      p_expires_at, p_request_key, lower(trim(p_actor)), v_custom_codes
    )
    on conflict (request_key) do nothing returning * into batch;

  if batch.id is null then
    select * into strict batch from public.conference_referral_batches where request_key = p_request_key;
    if (batch.edition_id, batch.referrer, batch.discount_percent, batch.seats_per_code, batch.code_count, batch.expires_at, batch.actor, batch.custom_codes)
      is distinct from (p_edition_id, trim(p_referrer), p_discount_percent, p_seats_per_code, p_code_count, p_expires_at, lower(trim(p_actor)), v_custom_codes)
      then raise exception 'referral_request_conflict'; end if;
  else
    if p_expires_at <= now() then raise exception 'referral_expiry_invalid'; end if;
    if v_custom_codes is not null then
      begin
        insert into public.conference_referral_codes(batch_id, code_hash, hint, position)
          select
            batch.id,
            extensions.digest(replace(code, '-', ''), 'sha256'),
            right(replace(code, '-', ''), 6),
            n::integer
          from unnest(v_custom_codes) with ordinality as t(code, n);
      exception when unique_violation then
        raise exception 'referral_custom_code_exists';
      end;
    else
      insert into public.conference_referral_codes(batch_id, code_hash, hint, position)
        select batch.id, extensions.digest(replace(code, '-', ''), 'sha256'), right(code, 6), n
        from generate_series(1, batch.code_count) n
        cross join lateral (select public.conference_referral_code_text(batch.code_seed, n) as code) generated;
    end if;
  end if;
  return public.conference_referral_batch_codes(p_edition_id, batch.id);
end;
$$;

revoke all on function public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text, text[])
  from public, anon, authenticated;
grant execute on function public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text, text[])
  to service_role;

commit;
