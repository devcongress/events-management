begin;

create table public.conference_referral_batches (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.annual_conference_editions(id),
  referrer text not null check (length(trim(referrer)) between 1 and 120),
  discount_percent integer not null check (discount_percent between 1 and 100),
  seats_per_code integer not null check (seats_per_code between 1 and 100),
  code_count integer not null check (code_count between 1 and 500),
  expires_at timestamptz,
  request_key uuid not null unique,
  actor text not null,
  code_seed bytea not null default extensions.gen_random_bytes(32),
  created_at timestamptz not null default now()
);

create table public.conference_referral_codes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.conference_referral_batches(id),
  code_hash bytea not null unique,
  hint text not null,
  position integer not null,
  unique (batch_id, position)
);

create table public.conference_referral_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.conference_referral_codes(id),
  request_key uuid not null unique,
  buyer_name text not null,
  buyer_email text not null,
  attendees jsonb not null check (jsonb_typeof(attendees) = 'array' and jsonb_array_length(attendees) between 1 and 100),
  state text not null check (state in ('pending','paid','issued_free','expired','failed','refund_required','refunded')),
  base_amount_minor integer not null check (base_amount_minor > 0),
  discount_percent integer not null check (discount_percent between 1 and 100),
  discount_amount_minor integer not null check (discount_amount_minor > 0),
  ticket_amount_minor integer not null check (ticket_amount_minor >= 0),
  processing_fee_minor integer not null check (processing_fee_minor >= 0),
  gross_amount_minor integer not null,
  settings_version bigint not null,
  order_id uuid unique references public.annual_conference_ticket_orders(id),
  complimentary_batch_id uuid unique references public.annual_conference_complimentary_batches(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  check (base_amount_minor = discount_amount_minor + ticket_amount_minor),
  check (gross_amount_minor = ticket_amount_minor + processing_fee_minor)
);

create unique index conference_referral_code_in_use on public.conference_referral_redemptions(code_id)
  where state in ('pending', 'paid', 'issued_free');
create index conference_referral_redemptions_history on public.conference_referral_redemptions(code_id, created_at desc, id);
create index conference_referral_batches_edition on public.conference_referral_batches(edition_id, created_at desc, id);

alter table public.conference_referral_batches enable row level security;
alter table public.conference_referral_codes enable row level security;
alter table public.conference_referral_redemptions enable row level security;
revoke all on public.conference_referral_batches, public.conference_referral_codes, public.conference_referral_redemptions
  from public, anon, authenticated, service_role;

-- A fresh 256-bit batch key makes every 96-bit code unpredictable even if other codes in the batch are known.
create function public.conference_referral_code_text(p_seed bytea, p_position integer)
returns text language sql immutable strict set search_path = public as $$
  select concat_ws('-', substr(raw,1,6), substr(raw,7,6), substr(raw,13,6), substr(raw,19,6))
  from (select upper(encode(extensions.hmac(int4send(p_position), p_seed, 'sha256'), 'hex')) as raw) digest;
$$;

create function public.conference_referral_batch_codes(p_edition_id uuid, p_batch_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', b.id, 'codes', (
    select jsonb_agg(public.conference_referral_code_text(b.code_seed, n) order by n)
    from generate_series(1, b.code_count) n))
  from public.conference_referral_batches b where b.edition_id = p_edition_id and b.id = p_batch_id;
$$;

create function public.create_conference_referral_batch(
  p_edition_id uuid, p_referrer text, p_discount_percent integer, p_seats_per_code integer, p_code_count integer,
  p_expires_at timestamptz, p_request_key uuid, p_actor text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  batch public.conference_referral_batches;
begin
  if not exists(select 1 from public.annual_conference_editions where id = p_edition_id and year = 2026)
    or nullif(trim(p_actor), '') is null then raise exception 'referral_invalid'; end if;

  insert into public.conference_referral_batches(edition_id, referrer, discount_percent, seats_per_code, code_count, expires_at, request_key, actor)
    values (p_edition_id, trim(p_referrer), p_discount_percent, p_seats_per_code, p_code_count, p_expires_at, p_request_key, lower(trim(p_actor)))
    on conflict (request_key) do nothing returning * into batch;
  if batch.id is null then
    select * into strict batch from public.conference_referral_batches where request_key = p_request_key;
    if (batch.edition_id, batch.referrer, batch.discount_percent, batch.seats_per_code, batch.code_count, batch.expires_at, batch.actor)
      is distinct from (p_edition_id, trim(p_referrer), p_discount_percent, p_seats_per_code, p_code_count, p_expires_at, lower(trim(p_actor)))
      then raise exception 'referral_request_conflict'; end if;
  else
    if p_expires_at <= now() then raise exception 'referral_expiry_invalid'; end if;
    insert into public.conference_referral_codes(batch_id, code_hash, hint, position)
      select batch.id, extensions.digest(replace(code, '-', ''), 'sha256'), right(code, 6), n
      from generate_series(1, batch.code_count) n
      cross join lateral (select public.conference_referral_code_text(batch.code_seed, n) as code) generated;
  end if;
  return public.conference_referral_batch_codes(p_edition_id, batch.id);
end;
$$;

create function public.lookup_conference_referral_code(p_edition_id uuid, p_code text)
returns uuid language sql stable security definer set search_path = public as $$
  select c.id from public.conference_referral_codes c join public.conference_referral_batches b on b.id = c.batch_id
  where b.edition_id = p_edition_id and c.code_hash = extensions.digest(upper(replace(trim(p_code), '-', '')), 'sha256');
$$;

create function public.get_conference_referral_coupon_quote(p_edition_id uuid, p_code text, p_settings_version bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  settings jsonb := public.get_managed_conference_checkout_settings(2026);
  batch public.conference_referral_batches;
  selected_code uuid := public.lookup_conference_referral_code(p_edition_id, p_code);
  base integer;
  net integer;
  gross integer;
begin
  if settings is null or (settings->>'edition_id')::uuid is distinct from p_edition_id or settings->>'payment_mode' <> 'live'
    or (settings->>'settings_version')::bigint is distinct from p_settings_version then raise exception 'checkout_settings_changed'; end if;
  if settings->>'public_mode' <> 'paid' or settings->>'sales_status' <> 'open'
    or settings->>'flexible_checkout_state' not in ('internal','public') or (settings->>'regular_price_minor')::int <> 15000
    then raise exception 'referral_coupon_unavailable'; end if;
  select b.* into batch from public.conference_referral_batches b join public.conference_referral_codes c on c.batch_id = b.id
    where c.id = selected_code and (b.expires_at is null or b.expires_at > now());
  if batch.id is null or exists (
    select 1 from public.conference_referral_redemptions r where r.code_id = selected_code
    and (r.state in ('paid','issued_free','refunded') or (r.state = 'pending' and r.expires_at > now()))
  ) then raise exception 'referral_coupon_unavailable'; end if;

  base := batch.seats_per_code * (settings->>'regular_price_minor')::integer;
  net := base - floor(base::numeric * batch.discount_percent / 100)::integer;
  gross := ceil(net::numeric * 10000 / (10000 - (settings->>'processing_fee_rate_basis_points')::integer))::integer;
  if gross > (settings->>'flexible_checkout_max_amount_minor')::integer then raise exception 'referral_coupon_unavailable'; end if;
  return jsonb_build_object('quantity',batch.seats_per_code,'discount_percent',batch.discount_percent,'base_amount_minor',base,
    'discount_amount_minor',base-net,'ticket_amount_minor',net,'processing_fee_minor',gross-net,'amount_minor',gross,'currency','GHS');
end;
$$;

create function public.list_conference_referral_batches(p_edition_id uuid, p_offset integer, p_limit integer)
returns jsonb language sql stable security definer set search_path = public as $$
  with page as (
    select b.* from public.conference_referral_batches b where b.edition_id = p_edition_id
    order by b.created_at desc, b.id offset greatest(0,p_offset) limit least(50,greatest(1,p_limit))
  ), rows as (
    select b.id, b.referrer, b.discount_percent, b.seats_per_code, b.code_count, b.expires_at, b.created_at,
      count(r.id) filter (where r.state in ('paid','issued_free','refunded')) as redeemed_codes,
      coalesce(sum(jsonb_array_length(r.attendees)) filter (where r.state in ('paid','issued_free','refunded')),0) as tickets_issued,
      coalesce(sum(r.ticket_amount_minor) filter (where r.state in ('paid','refunded')),0) as revenue_minor
    from page b left join public.conference_referral_codes c on c.batch_id = b.id
    left join public.conference_referral_redemptions r on r.code_id = c.id
    group by b.id, b.referrer, b.discount_percent, b.seats_per_code, b.code_count, b.expires_at, b.created_at
  )
  select jsonb_build_object('total',(select count(*) from public.conference_referral_batches where edition_id = p_edition_id),
    'batches', coalesce((select jsonb_agg(to_jsonb(rows) order by created_at desc,id) from rows),'[]'::jsonb));
$$;

create function public.get_conference_referral_batch_report(p_edition_id uuid, p_batch_id uuid, p_offset integer, p_limit integer)
returns jsonb language sql stable security definer set search_path = public as $$
  with history as (
    select r.id, r.buyer_name, r.buyer_email, r.attendees, c.hint as code_hint, r.ticket_amount_minor, r.created_at,
      case when o.status = 'refunded' then 'refunded'
        when r.state = 'pending' and r.expires_at <= now() then 'expired' else r.state end as state
    from public.conference_referral_redemptions r join public.conference_referral_codes c on c.id = r.code_id
    left join public.annual_conference_ticket_orders o on o.id = r.order_id
    where c.batch_id = p_batch_id
  ), page as (
    select * from history order by created_at desc,id offset greatest(0,p_offset) limit least(50,greatest(1,p_limit))
  )
  select jsonb_build_object('total',(select count(*) from history),
    'redemptions', coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]'::jsonb))
  from public.conference_referral_batches where id = p_batch_id and edition_id = p_edition_id;
$$;

revoke all on function public.conference_referral_code_text(bytea,integer) from public,anon,authenticated,service_role;
revoke all on function public.lookup_conference_referral_code(uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.conference_referral_batch_codes(uuid,uuid),
  public.create_conference_referral_batch(uuid,text,integer,integer,integer,timestamptz,uuid,text),
  public.list_conference_referral_batches(uuid,integer,integer), public.get_conference_referral_batch_report(uuid,uuid,integer,integer),
  public.get_conference_referral_coupon_quote(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.conference_referral_batch_codes(uuid,uuid),
  public.create_conference_referral_batch(uuid,text,integer,integer,integer,timestamptz,uuid,text),
  public.list_conference_referral_batches(uuid,integer,integer), public.get_conference_referral_batch_report(uuid,uuid,integer,integer),
  public.get_conference_referral_coupon_quote(uuid,text,bigint) to service_role;

commit;
