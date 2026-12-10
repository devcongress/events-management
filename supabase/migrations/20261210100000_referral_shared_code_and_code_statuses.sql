begin;

alter table public.conference_referral_batches
  add column if not exists max_uses_per_code integer not null default 1;

alter table public.conference_referral_batches
  drop constraint if exists conference_referral_batches_max_uses_per_code_check,
  add constraint conference_referral_batches_max_uses_per_code_check check (
    max_uses_per_code between 1 and 500
    and (max_uses_per_code = 1 or code_count = 1)
  );

drop index if exists public.conference_referral_code_in_use;

create or replace function public.conference_referral_batch_codes(p_edition_id uuid, p_batch_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', b.id,
    'max_uses_per_code', b.max_uses_per_code,
    'codes', case
      when b.custom_codes is not null then to_jsonb(b.custom_codes)
      else (
        select jsonb_agg(public.conference_referral_code_text(b.code_seed, n) order by n)
        from generate_series(1, b.code_count) n
      )
    end,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'code', case
            when b.custom_codes is not null then b.custom_codes[c.position]
            else public.conference_referral_code_text(b.code_seed, c.position)
          end,
          'position', c.position,
          'max_uses', b.max_uses_per_code,
          'redeemed_count', coalesce((
            select count(*)
            from public.conference_referral_redemptions r
            left join public.annual_conference_ticket_orders o on o.id = r.order_id
            where r.code_id = c.id
              and (
                r.state in ('paid', 'issued_free', 'refunded')
                or o.status = 'refunded'
              )
          ), 0),
          'pending_count', coalesce((
            select count(*)
            from public.conference_referral_redemptions r
            where r.code_id = c.id
              and r.state = 'pending'
              and r.expires_at > now()
          ), 0),
          'redemptions', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', r.id,
                'buyer_name', r.buyer_name,
                'buyer_email', r.buyer_email,
                'attendees', r.attendees,
                'ticket_amount_minor', r.ticket_amount_minor,
                'created_at', r.created_at,
                'state', case
                  when o.status = 'refunded' then 'refunded'
                  when r.state = 'pending' and r.expires_at <= now() then 'expired'
                  else r.state
                end
              )
              order by r.created_at desc, r.id
            )
            from public.conference_referral_redemptions r
            left join public.annual_conference_ticket_orders o on o.id = r.order_id
            where r.code_id = c.id
              and (
                r.state in ('paid', 'issued_free', 'refunded', 'refund_required')
                or o.status = 'refunded'
                or (r.state = 'pending' and r.expires_at > now())
              )
          ), '[]'::jsonb)
        )
        order by c.position
      )
      from public.conference_referral_codes c
      where c.batch_id = b.id
    ), '[]'::jsonb)
  )
  from public.conference_referral_batches b
  where b.edition_id = p_edition_id and b.id = p_batch_id and b.deleted_at is null;
$$;

drop function if exists public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text, text[]);

create function public.create_conference_referral_batch(
  p_edition_id uuid, p_referrer text, p_discount_percent integer, p_seats_per_code integer, p_code_count integer,
  p_expires_at timestamptz, p_request_key uuid, p_actor text, p_custom_codes text[] default null,
  p_max_uses_per_code integer default 1
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  batch public.conference_referral_batches;
  v_custom_codes text[];
  v_code text;
begin
  if not exists(select 1 from public.annual_conference_editions where id = p_edition_id and year = 2026)
    or nullif(trim(p_actor), '') is null
    or p_max_uses_per_code is null
    or p_max_uses_per_code not between 1 and 500
    or (p_max_uses_per_code > 1 and p_code_count <> 1) then
    raise exception 'referral_invalid';
  end if;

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
    edition_id, referrer, discount_percent, seats_per_code, code_count, expires_at, request_key, actor, custom_codes, max_uses_per_code
  )
    values (
      p_edition_id, trim(p_referrer), p_discount_percent, p_seats_per_code, p_code_count,
      p_expires_at, p_request_key, lower(trim(p_actor)), v_custom_codes, p_max_uses_per_code
    )
    on conflict (request_key) do nothing returning * into batch;

  if batch.id is null then
    select * into strict batch from public.conference_referral_batches where request_key = p_request_key;
    if (batch.edition_id, batch.referrer, batch.discount_percent, batch.seats_per_code, batch.code_count, batch.expires_at, batch.actor, batch.custom_codes, batch.max_uses_per_code)
      is distinct from (p_edition_id, trim(p_referrer), p_discount_percent, p_seats_per_code, p_code_count, p_expires_at, lower(trim(p_actor)), v_custom_codes, p_max_uses_per_code)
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
        cross join lateral (select public.conference_referral_code_text(batch.code_seed, n) as code) c;
    end if;
  end if;

  return public.conference_referral_batch_codes(p_edition_id, batch.id);
end;
$$;

create or replace function public.get_conference_referral_coupon_quote(p_edition_id uuid, p_code text, p_settings_version bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  settings jsonb := public.get_managed_conference_checkout_settings(2026);
  batch public.conference_referral_batches;
  selected_code uuid := public.lookup_conference_referral_code(p_edition_id, p_code);
  active_uses integer := 0;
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
    where c.id = selected_code and b.deleted_at is null and not b.paused and (b.expires_at is null or b.expires_at > now());
  if batch.id is null then raise exception 'referral_coupon_unavailable'; end if;

  select count(*) into active_uses
  from public.conference_referral_redemptions r
  where r.code_id = selected_code
    and (
      r.state in ('paid', 'issued_free')
      or (r.state = 'pending' and r.expires_at > now())
      or (r.state = 'refunded' and exists (select 1 from public.annual_conference_tickets t where t.order_id = r.order_id))
    );

  if active_uses >= batch.max_uses_per_code then raise exception 'referral_coupon_unavailable'; end if;

  base := batch.seats_per_code * (settings->>'regular_price_minor')::integer;
  net := base - floor(base::numeric * batch.discount_percent / 100)::integer;
  gross := ceil(net::numeric * 10000 / (10000 - (settings->>'processing_fee_rate_basis_points')::integer))::integer;
  if gross > (settings->>'flexible_checkout_max_amount_minor')::integer then raise exception 'referral_coupon_unavailable'; end if;
  return jsonb_build_object('quantity',batch.seats_per_code,'discount_percent',batch.discount_percent,'base_amount_minor',base,
    'discount_amount_minor',base-net,'ticket_amount_minor',net,'processing_fee_minor',gross-net,'amount_minor',gross,'currency','GHS');
end;
$$;

create or replace function public.create_conference_referral_checkout(
  p_edition_id uuid, p_code text, p_purchaser_name text, p_purchaser_email text,
  p_attendees jsonb, p_checkout_request_key uuid, p_expected_mode text,
  p_settings_version bigint, p_origin text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  settings public.annual_conference_ticketing_settings;
  batch public.conference_referral_batches;
  v_code_id uuid;
  active_uses integer := 0;
  redemption public.conference_referral_redemptions;
  ticket_order public.annual_conference_ticket_orders;
  guest jsonb;
  normalized jsonb := '[]'::jsonb;
  allocation_snapshot jsonb := '[]'::jsonb;
  buyer_name text := btrim(coalesce(p_purchaser_name, ''));
  buyer_email text := lower(btrim(coalesce(p_purchaser_email, '')));
  attendee_name text;
  attendee_email text;
  attendee_count integer;
  base_amount integer;
  discount_amount integer;
  net_amount integer;
  gross_amount integer;
  fee_amount integer;
  free_batch_id uuid;
  i integer := 0;
  response jsonb;
begin
  if p_checkout_request_key is null or length(buyer_name) not between 1 and 120
    or length(buyer_email) > 254 or buyer_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or jsonb_typeof(p_attendees) is distinct from 'array' then
    raise exception 'referral_checkout_invalid';
  end if;
  attendee_count := jsonb_array_length(p_attendees);
  if attendee_count not between 1 and 100 then raise exception 'referral_attendees_invalid'; end if;
  for guest in select value from jsonb_array_elements(p_attendees) loop
    attendee_name := btrim(coalesce(guest->>'name', ''));
    attendee_email := lower(btrim(coalesce(guest->>'email', '')));
    if jsonb_typeof(guest) <> 'object' or length(attendee_name) not between 1 and 120
      or length(attendee_email) > 254 or attendee_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      or exists (select 1 from jsonb_object_keys(guest) k where k not in ('name', 'email')) then
      raise exception 'referral_attendees_invalid';
    end if;
    i := i + 1;
    normalized := normalized || jsonb_build_array(jsonb_build_object('name', attendee_name, 'email', attendee_email));
    allocation_snapshot := allocation_snapshot || jsonb_build_array(jsonb_build_object(
      'seat_index', i, 'kind', 'referral_named', 'recipient_name', attendee_name, 'recipient_email', attendee_email));
  end loop;
  if (select count(distinct value->>'email') from jsonb_array_elements(normalized)) <> attendee_count then
    raise exception 'referral_attendees_duplicate';
  end if;

  select * into settings from public.annual_conference_ticketing_settings where edition_id = p_edition_id for update;
  if settings.edition_id is null then raise exception 'conference_settings_not_found'; end if;
  v_code_id := public.lookup_conference_referral_code(p_edition_id, p_code);
  if v_code_id is null then raise exception 'referral_coupon_invalid'; end if;
  perform 1 from public.conference_referral_codes where id = v_code_id for update;
  select b.* into batch from public.conference_referral_batches b
    join public.conference_referral_codes c on c.batch_id = b.id where c.id = v_code_id;
  select * into redemption from public.conference_referral_redemptions where request_key = p_checkout_request_key;
  if redemption.id is not null then
    if redemption.code_id <> v_code_id or redemption.buyer_name <> buyer_name
      or redemption.buyer_email <> buyer_email or redemption.attendees <> normalized then
      raise exception 'referral_checkout_request_conflict';
    end if;
  else
    if p_expected_mode is distinct from 'live' or coalesce((public.get_annual_conference_registration_testing(p_edition_id)->>'enabled')::boolean, false)
      or p_settings_version is distinct from settings.checkout_settings_version then raise exception 'checkout_settings_changed'; end if;
    if settings.public_mode <> 'paid' or settings.sales_status <> 'open'
      or settings.flexible_checkout_state not in ('internal', 'public')
      or settings.regular_price_minor <> 15000 or settings.flexible_checkout_max_amount_minor is null
      or not public.managed_conference_checkout_origin_valid(p_origin) then raise exception 'managed_checkout_not_available'; end if;
    if batch.deleted_at is not null or batch.paused then raise exception 'referral_coupon_unavailable'; end if;
    if batch.expires_at is not null and batch.expires_at <= now() then raise exception 'referral_coupon_invalid'; end if;
    if attendee_count <> batch.seats_per_code then raise exception 'referral_attendees_invalid'; end if;
    update public.conference_referral_redemptions set state = 'expired'
      where code_id = v_code_id and state = 'pending' and expires_at <= now();

    select count(*) into active_uses
    from public.conference_referral_redemptions r
    where r.code_id = v_code_id
      and (
        r.state in ('pending', 'paid', 'issued_free')
        or (r.state = 'refunded' and exists (select 1 from public.annual_conference_tickets t where t.order_id = r.order_id))
      );

    if active_uses >= batch.max_uses_per_code then raise exception 'referral_coupon_unavailable'; end if;

    if settings.regular_price_minor::numeric * attendee_count > 2147483647 then raise exception 'referral_amount_overflow'; end if;
    base_amount := settings.regular_price_minor * attendee_count;
    discount_amount := floor(base_amount::numeric * batch.discount_percent / 100)::integer;
    net_amount := base_amount - discount_amount;
    gross_amount := case when net_amount = 0 then 0 else ceil(net_amount::numeric * 10000 / (10000 - settings.processing_fee_rate_basis_points))::integer end;
    fee_amount := gross_amount - net_amount;
    if gross_amount > settings.flexible_checkout_max_amount_minor then raise exception 'flexible_ticket_provider_ceiling_exceeded'; end if;
    if net_amount > 0 then
      if public.annual_conference_reserved_seats(p_edition_id) + attendee_count > settings.public_capacity then
        raise exception 'ticketing_capacity_exhausted';
      end if;
      insert into public.annual_conference_ticket_orders
        (edition_id, purchaser_name, purchaser_email, tier_key, quantity, amount_minor, checkout_flow,
         flexible_cart_request_key, flexible_cart_snapshot, flexible_payment_fee_mode, provider, payment_mode,
         checkout_settings_version, expires_at, quoted_processing_fee_rate_basis_points, quoted_processing_fee_policy,
         quoted_processing_fee_minor, quoted_gross_amount_minor)
      values (p_edition_id, buyer_name, buyer_email, 'regular_flexible', attendee_count, net_amount, 'flexible',
         p_checkout_request_key, allocation_snapshot, 'buyer_pays_processing', 'paystack', 'live',
         settings.checkout_settings_version, now() + interval '15 minutes', settings.processing_fee_rate_basis_points,
         'buyer_pays_processing', fee_amount, gross_amount) returning * into ticket_order;
      for i in 1..attendee_count loop
        insert into public.annual_conference_flexible_ticket_allocations
          (edition_id, order_id, seat_index, allocation_kind, recipient_name, recipient_email)
        values (p_edition_id, ticket_order.id, i, 'referral_named', normalized->(i - 1)->>'name', normalized->(i - 1)->>'email');
      end loop;
    else
      free_batch_id := public.issue_annual_conference_complimentary_tickets(p_edition_id, null,
        'Referral coupon', normalized, 'referral@devcongress.org', p_checkout_request_key);
    end if;
    insert into public.conference_referral_redemptions
      (code_id, request_key, buyer_name, buyer_email, attendees, state, ticket_amount_minor,
       order_id, complimentary_batch_id, expires_at, base_amount_minor, discount_amount_minor,
       discount_percent, processing_fee_minor, gross_amount_minor, settings_version)
    values (v_code_id, p_checkout_request_key, buyer_name, buyer_email, normalized,
       case when net_amount = 0 then 'issued_free' else 'pending' end, net_amount,
       ticket_order.id, free_batch_id, ticket_order.expires_at, base_amount, discount_amount,
       batch.discount_percent, fee_amount, gross_amount, settings.checkout_settings_version)
    returning * into redemption;
  end if;
  if redemption.order_id is not null then
    select * into ticket_order from public.annual_conference_ticket_orders where id = redemption.order_id;
  end if;
  response := jsonb_build_object('state', redemption.state, 'quantity', jsonb_array_length(redemption.attendees),
    'discount_percent', redemption.discount_percent, 'base_amount_minor', redemption.base_amount_minor,
    'discount_amount_minor', redemption.discount_amount_minor, 'net_amount_minor', redemption.ticket_amount_minor,
    'processing_fee_minor', redemption.processing_fee_minor, 'gross_amount_minor', redemption.gross_amount_minor,
    'currency', 'GHS', 'complimentary_batch_id', redemption.complimentary_batch_id);
  if redemption.order_id is not null then response := response || jsonb_build_object('order', to_jsonb(ticket_order)); end if;
  return response;
end;
$$;

create or replace function public.list_conference_referral_batches(p_edition_id uuid, p_offset integer, p_limit integer)
returns jsonb language sql stable security definer set search_path = public as $$
  with page as (
    select b.* from public.conference_referral_batches b where b.edition_id = p_edition_id and b.deleted_at is null
    order by b.created_at desc, b.id offset greatest(0,p_offset) limit least(50,greatest(1,p_limit))
  ), rows as (
    select b.id, b.referrer, b.discount_percent, b.seats_per_code, b.code_count, b.max_uses_per_code, b.expires_at, b.created_at, b.paused,
      count(r.id) filter (where r.state in ('paid','issued_free','refunded')) as redeemed_codes,
      coalesce(sum(jsonb_array_length(r.attendees)) filter (where r.state in ('paid','issued_free','refunded')),0) as tickets_issued,
      coalesce(sum(r.ticket_amount_minor) filter (where r.state in ('paid','refunded')),0) as revenue_minor
    from page b left join public.conference_referral_codes c on c.batch_id = b.id
    left join public.conference_referral_redemptions r on r.code_id = c.id
    group by b.id, b.referrer, b.discount_percent, b.seats_per_code, b.code_count, b.max_uses_per_code, b.expires_at, b.created_at, b.paused
  )
  select jsonb_build_object('total',(select count(*) from public.conference_referral_batches where edition_id = p_edition_id and deleted_at is null),
    'batches', coalesce((select jsonb_agg(to_jsonb(rows) order by created_at desc,id) from rows),'[]'::jsonb));
$$;

revoke all on function public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text, text[], integer)
  from public, anon, authenticated;
grant execute on function public.create_conference_referral_batch(uuid, text, integer, integer, integer, timestamptz, uuid, text, text[], integer)
  to service_role;

commit;
