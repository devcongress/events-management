-- Extend live/test checkout holds from 15 minutes to 18 minutes.
begin;

create or replace function public.create_conference_checkout_hold_for_mode(
  p_edition_id uuid,
  p_purchaser_name text,
  p_purchaser_email text,
  p_quantity integer,
  p_allocations jsonb,
  p_checkout_request_key uuid,
  p_payment_mode text,
  p_checkout_origin text
)
returns public.annual_conference_ticket_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  settings public.annual_conference_ticketing_settings;
  existing_order public.annual_conference_ticket_orders;
  checkout_order public.annual_conference_ticket_orders;
  allocation jsonb;
  canonical_allocations jsonb := '[]'::jsonb;
  seen_indices integer[] := '{}';
  purchaser_name text := nullif(btrim(p_purchaser_name), '');
  purchaser_email text := nullif(lower(btrim(p_purchaser_email)), '');
  recipient_name text;
  recipient_email text;
  allocation_seat_index integer;
  allocation_kind text;
  self_count integer := 0;
  order_amount_numeric numeric;
  reserved_seats numeric;
  confirmed_registrations numeric;
begin
  if p_payment_mode is null or p_payment_mode not in ('live', 'test')
    or (p_payment_mode = 'live' and p_checkout_origin is not null) then
    raise exception 'ticket_payment_mode_invalid';
  end if;

  if p_checkout_request_key is null then
    raise exception using message = 'flexible_ticket_checkout_request_key_required';
  end if;

  if p_quantity is null or p_quantity < 1 then
    raise exception using message = 'flexible_ticket_quantity_invalid';
  end if;

  if purchaser_name is null or char_length(purchaser_name) > 120
    or purchaser_email is null or char_length(purchaser_email) > 254
    or purchaser_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception using message = 'flexible_ticket_purchaser_invalid';
  end if;

  if jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) <> p_quantity then
    raise exception using message = 'flexible_ticket_allocations_invalid';
  end if;

  for allocation in select value from jsonb_array_elements(p_allocations)
  loop
    if jsonb_typeof(allocation) <> 'object'
      or exists (
        select 1
        from jsonb_object_keys(allocation) as key_name
        where key_name not in ('seat_index', 'kind', 'recipient_name', 'recipient_email')
      ) then
      raise exception using message = 'flexible_ticket_allocations_invalid';
    end if;

    if coalesce(allocation ->> 'seat_index', '') !~ '^[1-9][0-9]{0,9}$'
      or (allocation ->> 'seat_index')::numeric > 2147483647 then
      raise exception using message = 'flexible_ticket_allocations_invalid';
    end if;

    allocation_seat_index := (allocation ->> 'seat_index')::integer;
    allocation_kind := allocation ->> 'kind';
    recipient_name := nullif(btrim(allocation ->> 'recipient_name'), '');
    recipient_email := nullif(lower(btrim(allocation ->> 'recipient_email')), '');

    if allocation_seat_index > p_quantity
      or allocation_seat_index = any(seen_indices)
      or allocation_kind not in ('self', 'gift', 'buyer_managed', 'community_managed', 'community_shareable') then
      raise exception using message = 'flexible_ticket_allocations_invalid';
    end if;

    if allocation_kind = 'self' then
      if recipient_name is distinct from purchaser_name or recipient_email is distinct from purchaser_email then
        raise exception using message = 'flexible_ticket_self_identity_invalid';
      end if;
      self_count := self_count + 1;
    elsif allocation_kind = 'gift' then
      if recipient_name is not null or recipient_email is null
        or char_length(recipient_email) > 254
        or recipient_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
        raise exception using message = 'flexible_ticket_gift_recipient_invalid';
      end if;
    elsif recipient_name is not null or recipient_email is not null then
      raise exception using message = 'flexible_ticket_recipient_not_allowed';
    end if;

    seen_indices := array_append(seen_indices, allocation_seat_index);
    canonical_allocations := canonical_allocations || jsonb_build_array(jsonb_build_object(
      'seat_index', allocation_seat_index,
      'kind', allocation_kind,
      'recipient_name', case when allocation_kind = 'self' then purchaser_name else null end,
      'recipient_email', case when allocation_kind in ('self', 'gift') then recipient_email else null end
    ));
  end loop;

  if self_count > 1 then
    raise exception using message = 'flexible_ticket_self_allocation_duplicate';
  end if;

  select jsonb_agg(value order by (value ->> 'seat_index')::integer)
  into canonical_allocations
  from jsonb_array_elements(canonical_allocations);

  select * into settings
  from public.annual_conference_ticketing_settings
  where edition_id = p_edition_id
  for update;

  if settings.edition_id is null then
    raise exception using message = 'ticketing_not_configured';
  end if;

  select * into existing_order
  from public.annual_conference_ticket_orders
  where edition_id = p_edition_id
    and flexible_cart_request_key = p_checkout_request_key;

  if existing_order.id is not null then
    if existing_order.purchaser_name <> purchaser_name
      or existing_order.purchaser_email <> purchaser_email
      or existing_order.quantity <> p_quantity
      or existing_order.flexible_cart_snapshot <> canonical_allocations
      or existing_order.provider <> 'paystack'
      or existing_order.payment_mode <> p_payment_mode
      or existing_order.checkout_origin is distinct from p_checkout_origin then
      raise exception using message = 'flexible_ticket_checkout_request_conflict';
    end if;

    return existing_order;
  end if;

  if settings.sales_status <> 'open' or settings.public_mode <> 'paid' then
    raise exception using message = 'ticket_sales_not_open';
  end if;

  if settings.regular_price_minor <> 15000 then
    raise exception using message = 'flexible_ticket_regular_price_not_configured';
  end if;

  if settings.flexible_checkout_max_amount_minor is null then
    raise exception using message = 'flexible_ticket_provider_ceiling_unconfigured';
  end if;

  order_amount_numeric := settings.regular_price_minor::numeric * p_quantity::numeric;
  if order_amount_numeric > 2147483647 then
    raise exception using message = 'flexible_ticket_amount_overflow';
  end if;

  if order_amount_numeric > settings.flexible_checkout_max_amount_minor::numeric then
    raise exception using message = 'flexible_ticket_provider_ceiling_exceeded';
  end if;

  update public.annual_conference_ticket_orders
  set status = 'expired'
  where edition_id = p_edition_id
    and status = 'pending_payment'
    and expires_at <= now();

  select coalesce(sum(quantity::numeric), 0)
  into reserved_seats
  from public.annual_conference_ticket_orders
  where edition_id = p_edition_id and payment_mode = 'live'
    and (status = 'paid' or (status = 'pending_payment' and expires_at > now()));

  select reserved_seats + coalesce(sum(quantity::numeric), 0)
  into reserved_seats
  from public.annual_conference_sponsor_ticket_allocations
  where edition_id = p_edition_id;

  select count(*)::numeric
  into confirmed_registrations
  from public.annual_conference_registrations
  where edition_id = p_edition_id
    and status = 'confirmed';

  if p_payment_mode = 'live'
    and reserved_seats + confirmed_registrations + p_quantity::numeric > settings.public_capacity::numeric then
    raise exception using message = 'ticketing_capacity_exhausted';
  end if;

  insert into public.annual_conference_ticket_orders (
    edition_id,
    purchaser_name,
    purchaser_email,
    tier_key,
    quantity,
    amount_minor,
    checkout_flow,
    flexible_cart_request_key,
    flexible_cart_snapshot,
    flexible_payment_fee_mode,
    provider,
    payment_mode,
    checkout_origin,
    expires_at
  ) values (
    p_edition_id,
    purchaser_name,
    purchaser_email,
    'regular_flexible',
    p_quantity,
    order_amount_numeric::integer,
    'flexible',
    p_checkout_request_key,
    canonical_allocations,
    'merchant_absorbs',
    'paystack',
    p_payment_mode,
    p_checkout_origin,
    now() + interval '18 minutes'
  ) returning * into checkout_order;

  for allocation in select value from jsonb_array_elements(canonical_allocations)
  loop
    insert into public.annual_conference_flexible_ticket_allocations (
      edition_id,
      order_id,
      seat_index,
      allocation_kind,
      recipient_name,
      recipient_email
    ) values (
      p_edition_id,
      checkout_order.id,
      (allocation ->> 'seat_index')::integer,
      allocation ->> 'kind',
      nullif(allocation ->> 'recipient_name', ''),
      nullif(allocation ->> 'recipient_email', '')
    );
  end loop;

  return checkout_order;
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
         settings.checkout_settings_version, now() + interval '18 minutes', settings.processing_fee_rate_basis_points,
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

commit;
