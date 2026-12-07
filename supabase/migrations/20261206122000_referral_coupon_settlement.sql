begin;

-- A discounted order cannot use the existing fixed-GHS-150 per-seat refund.
-- This guard executes within the request transaction, before a seat is suspended.
create function public.reject_referral_fixed_seat_refund()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.conference_referral_redemptions where order_id = new.order_id) then
    raise exception 'referral_seat_refund_unavailable';
  end if;
  return new;
end;
$$;

create trigger reject_referral_fixed_seat_refund
before insert or update on public.annual_conference_flexible_ticket_refunds
for each row execute function public.reject_referral_fixed_seat_refund();

revoke all on function public.reject_referral_fixed_seat_refund() from public, anon, authenticated, service_role;

-- Referral fulfillment follows the managed payment evidence and fee contract.
create or replace function public.confirm_referral_flexible_payment_merchant_absorbed(
  p_order_id uuid, p_provider text, p_provider_event_id text, p_event_type text, p_payment_reference text,
  p_amount_minor integer, p_currency text, p_payload_sha256 text, p_payment_facts jsonb
)
returns public.annual_conference_ticket_orders
language plpgsql security definer set search_path = public as $$
declare ticket_order public.annual_conference_ticket_orders; settings public.annual_conference_ticketing_settings;
  attempt public.annual_conference_ticket_payment_attempts; event_row public.annual_conference_ticket_payment_events;
  allocation public.annual_conference_flexible_ticket_allocations; issued_ticket public.annual_conference_tickets;
  qr_token text; paid_seats integer; held_seats integer; sponsor_seats integer;
  provider_requested_amount integer; provider_fee integer; attendee jsonb;
begin
  if coalesce(length(btrim(p_provider_event_id)), 0) = 0
    or coalesce(length(btrim(p_event_type)), 0) = 0
    or coalesce(length(btrim(p_payment_reference)), 0) = 0
    or coalesce(length(btrim(p_payload_sha256)), 0) = 0
    or coalesce(btrim(p_provider), '') <> 'paystack'
    or p_amount_minor is null or p_amount_minor < 0 then
    raise exception using message = 'ticket_payment_event_invalid';
  end if;

  select * into ticket_order from public.annual_conference_ticket_orders where id = p_order_id for update;
  if ticket_order.id is null or ticket_order.checkout_flow <> 'flexible' or ticket_order.tier_key <> 'regular_flexible'
    or ticket_order.provider <> 'paystack' or ticket_order.payment_mode <> 'live' or ticket_order.flexible_payment_fee_mode <> 'merchant_absorbs'
    or not exists (select 1 from public.conference_referral_redemptions r where r.order_id = ticket_order.id and r.ticket_amount_minor = ticket_order.amount_minor and r.state in ('pending', 'expired', 'refund_required'))
    or (select count(*) from public.annual_conference_flexible_ticket_allocations where order_id = ticket_order.id) <> ticket_order.quantity then
    raise exception using message = 'flexible_ticket_payment_invalid';
  end if;

  if p_payment_facts ? 'requested_amount' then
    if (p_payment_facts ->> 'requested_amount') !~ '^[0-9]+$'
      or (p_payment_facts ->> 'requested_amount')::numeric > 2147483647 then
      raise exception using message = 'ticket_payment_facts_invalid';
    end if;
    provider_requested_amount := (p_payment_facts ->> 'requested_amount')::integer;
  end if;

  if p_payment_facts ? 'fees' then
    if (p_payment_facts ->> 'fees') !~ '^[0-9]+$'
      or (p_payment_facts ->> 'fees')::numeric > 2147483647 then
      raise exception using message = 'ticket_payment_facts_invalid';
    end if;
    provider_fee := (p_payment_facts ->> 'fees')::integer;
  end if;
  select * into attempt from public.annual_conference_ticket_payment_attempts where order_id = ticket_order.id for update;
  if attempt.id is null or attempt.provider <> 'paystack' or trim(p_provider) <> 'paystack'
    or attempt.payment_reference <> trim(p_payment_reference) then raise exception using message = 'ticket_payment_reference_mismatch'; end if;
  insert into public.annual_conference_ticket_payment_events(provider, provider_event_id, order_id, event_type, payment_reference, payload_sha256, payload_facts)
  values ('paystack', trim(p_provider_event_id), ticket_order.id, trim(p_event_type), trim(p_payment_reference), trim(p_payload_sha256), coalesce(p_payment_facts, '{}'::jsonb))
  on conflict (provider, provider_event_id) do nothing returning * into event_row;
  if event_row.id is not null and btrim(p_event_type) <> 'charge.success' then
    update public.annual_conference_ticket_payment_events
    set status = 'rejected', rejection_reason = 'ticket_payment_event_not_success', processed_at = now()
    where id = event_row.id;
    return ticket_order;
  end if;
  if ticket_order.status = 'paid' then
    if ticket_order.provider <> 'paystack'
      or ticket_order.payment_reference <> btrim(p_payment_reference)
      or ticket_order.amount_paid_minor is distinct from p_amount_minor
      or ticket_order.payment_fee_mode <> 'merchant_absorbs'
      or ticket_order.provider_requested_amount_minor is distinct from provider_requested_amount
      or ticket_order.provider_fee_minor is distinct from provider_fee
      or ticket_order.currency is distinct from upper(btrim(p_currency)) then
      update public.annual_conference_ticket_payment_events
      set status = 'rejected', rejection_reason = 'ticket_payment_replay_mismatch', processed_at = now()
      where id = event_row.id;
      return ticket_order;
    end if;

    update public.annual_conference_ticket_payment_events set status = 'processed', processed_at = now() where id = event_row.id;
    return ticket_order;
  end if;
  if event_row.id is null then return ticket_order; end if;
  if p_amount_minor <> ticket_order.amount_minor or coalesce(upper(trim(p_currency)), '') <> 'GHS'
    or coalesce(p_payment_facts ->> 'fee_mode', 'merchant_absorbs') <> 'merchant_absorbs'
    or (provider_requested_amount is not null and provider_requested_amount <> ticket_order.amount_minor) then
    update public.annual_conference_ticket_payment_events set status = 'rejected', rejection_reason = 'ticket_payment_amount_mismatch', processed_at = now() where id = event_row.id;
    return ticket_order;
  end if;
  select * into settings from public.annual_conference_ticketing_settings where edition_id = ticket_order.edition_id for update;
  update public.annual_conference_ticket_orders set status = 'expired'
    where edition_id = ticket_order.edition_id and status = 'pending_payment' and expires_at <= now() and id <> ticket_order.id;
  select coalesce(sum(quantity), 0) into paid_seats from public.annual_conference_ticket_orders where edition_id = ticket_order.edition_id and payment_mode = 'live' and status = 'paid';
  select coalesce(sum(quantity), 0) into held_seats from public.annual_conference_ticket_orders where edition_id = ticket_order.edition_id and payment_mode = 'live' and status = 'pending_payment' and expires_at > now() and id <> ticket_order.id;
  select coalesce(sum(quantity), 0) into sponsor_seats from public.annual_conference_sponsor_ticket_allocations where edition_id = ticket_order.edition_id;
  if ticket_order.status <> 'pending_payment' or ticket_order.expires_at <= now()
    or exists (select 1 from public.conference_referral_redemptions r where r.order_id = ticket_order.id and r.state <> 'pending')
    or settings.sales_status <> 'open' or settings.public_mode <> 'paid'
    or (ticket_order.payment_mode = 'live' and paid_seats + held_seats + sponsor_seats + ticket_order.quantity +
      (select count(*) from public.annual_conference_registrations where edition_id = ticket_order.edition_id and status = 'confirmed') > settings.public_capacity) then
    update public.annual_conference_ticket_orders
    set status = 'expired', provider = 'paystack', payment_reference = trim(p_payment_reference), paid_at = now(), expires_at = null,
        amount_paid_minor = p_amount_minor, payment_fee_mode = 'merchant_absorbs', processing_fee_minor = 0,
        provider_requested_amount_minor = provider_requested_amount, provider_fee_minor = provider_fee
    where id = ticket_order.id;
    update public.annual_conference_ticket_payment_attempts set status = 'refund_pending' where id = attempt.id;
    insert into public.annual_conference_ticket_refunds(order_id, provider, payment_reference, amount_minor, currency, reason)
      values (ticket_order.id, 'paystack', trim(p_payment_reference), p_amount_minor, 'GHS', 'flexible_ticket_refund_required') on conflict (order_id) do nothing;
    update public.annual_conference_ticket_payment_events set status = 'processed', rejection_reason = 'ticket_refund_required', processed_at = now() where id = event_row.id;
    select * into ticket_order from public.annual_conference_ticket_orders where id = ticket_order.id; return ticket_order;
  end if;
  update public.annual_conference_ticket_orders
  set status = 'paid', provider = 'paystack', payment_reference = trim(p_payment_reference), paid_at = now(), expires_at = null,
      amount_paid_minor = p_amount_minor, payment_fee_mode = 'merchant_absorbs', processing_fee_minor = 0,
      provider_requested_amount_minor = provider_requested_amount, provider_fee_minor = provider_fee
  where id = ticket_order.id
  returning * into ticket_order;
  for allocation in select * from public.annual_conference_flexible_ticket_allocations where order_id = ticket_order.id order by seat_index loop
    if allocation.allocation_kind <> 'referral_named' then raise exception 'referral_allocation_invalid'; end if;
    select r.attendees -> (allocation.seat_index - 1) into attendee
      from public.conference_referral_redemptions r where r.order_id = ticket_order.id;
    if attendee is null or allocation.recipient_name is distinct from attendee->>'name'
      or allocation.recipient_email is distinct from attendee->>'email' then raise exception 'referral_attendee_missing'; end if;
    qr_token := encode(extensions.gen_random_bytes(32), 'hex');
    insert into public.annual_conference_tickets(edition_id, order_id, status, is_bearer_ticket, attendee_name, attendee_email, qr_token_hash, issued_at, order_seat_number)
    values (ticket_order.edition_id, ticket_order.id, 'issued', false, attendee->>'name', attendee->>'email', encode(extensions.digest(qr_token, 'sha256'), 'hex'), now(), allocation.seat_index) returning * into issued_ticket;
    insert into public.annual_conference_ticket_email_outbox(edition_id, order_id, kind, recipient_name, recipient_email, payload, idempotency_key)
    values (ticket_order.edition_id, ticket_order.id, 'flexible_admission_delivery', attendee->>'name', attendee->>'email', jsonb_build_object('ticket_id', issued_ticket.id, 'qr_token', qr_token), 'referral-admission:' || issued_ticket.id);
    perform public.issue_annual_conference_social_card_delivery(ticket_order.edition_id, 'attendee', issued_ticket.id);
  end loop;

  -- Paystack sends the purchaser its receipt; named admissions go to attendees.
  update public.annual_conference_ticket_payment_events set status = 'processed', processed_at = now() where id = event_row.id;
  update public.annual_conference_ticket_payment_attempts set status = 'confirmed' where id = attempt.id;
  return ticket_order;
end;
$$;

create function public.confirm_referral_flexible_payment(
  p_order_id uuid, p_provider text, p_provider_event_id text, p_event_type text, p_payment_reference text,
  p_amount_minor integer, p_currency text, p_payload_sha256 text, p_payment_facts jsonb
)
returns public.annual_conference_ticket_orders
language plpgsql security definer set search_path = public as $$
declare ticket_order public.annual_conference_ticket_orders; result public.annual_conference_ticket_orders;
  attempt public.annual_conference_ticket_payment_attempts; provider_requested integer; provider_fee integer; legacy_facts jsonb;
  event_processed boolean; previous_confirmation text := coalesce(current_setting('app.buyer_paid_confirmation', true), '');
begin
  select * into ticket_order from public.annual_conference_ticket_orders where id = p_order_id for update;
  if ticket_order.quoted_processing_fee_policy is distinct from 'buyer_pays_processing' or ticket_order.flexible_payment_fee_mode is distinct from 'buyer_pays_processing'
    or ticket_order.quoted_gross_amount_minor <> ticket_order.amount_minor + ticket_order.quoted_processing_fee_minor
    or ticket_order.quoted_gross_amount_minor <> ceil(ticket_order.amount_minor::numeric * 10000 / (10000 - ticket_order.quoted_processing_fee_rate_basis_points))::integer
    or p_amount_minor <> ticket_order.quoted_gross_amount_minor or upper(btrim(p_currency)) <> 'GHS'
    or coalesce(p_payment_facts->>'fee_mode', '') <> 'buyer_pays_processing' then raise exception 'ticket_payment_amount_mismatch'; end if;
  if p_payment_facts ? 'requested_amount' then
    if (p_payment_facts->>'requested_amount') !~ '^[0-9]+$' or (p_payment_facts->>'requested_amount')::numeric > 2147483647
      or (p_payment_facts->>'requested_amount')::integer <> ticket_order.quoted_gross_amount_minor then raise exception 'ticket_payment_amount_mismatch'; end if;
    provider_requested := (p_payment_facts->>'requested_amount')::integer;
  end if;
  if p_payment_facts ? 'fees' then
    if (p_payment_facts->>'fees') !~ '^[0-9]+$' or (p_payment_facts->>'fees')::numeric > 2147483647 then raise exception 'ticket_payment_facts_invalid'; end if;
    provider_fee := (p_payment_facts->>'fees')::integer;
  end if;
  select * into attempt from public.annual_conference_ticket_payment_attempts where order_id = ticket_order.id;
  if coalesce(btrim(p_provider), '') <> 'paystack' or coalesce(btrim(p_event_type), '') <> 'charge.success'
    or attempt.id is null or attempt.provider <> 'paystack' or attempt.payment_reference <> btrim(p_payment_reference) then
    raise exception 'ticket_payment_reference_mismatch';
  end if;
  if ticket_order.status = 'paid' then
    if ticket_order.provider <> 'paystack' or ticket_order.payment_reference <> btrim(p_payment_reference)
      or ticket_order.amount_paid_minor <> p_amount_minor or ticket_order.processing_fee_minor <> ticket_order.quoted_processing_fee_minor
      or ticket_order.payment_fee_mode <> 'buyer_pays_processing' or ticket_order.provider_requested_amount_minor is distinct from provider_requested
      or ticket_order.provider_fee_minor is distinct from provider_fee then raise exception 'ticket_payment_replay_mismatch'; end if;
    return ticket_order;
  end if;
  perform set_config('app.buyer_paid_confirmation', 'enabled', true);
  update public.annual_conference_ticket_orders set flexible_payment_fee_mode = 'merchant_absorbs' where id = ticket_order.id;
  legacy_facts := (coalesce(p_payment_facts, '{}'::jsonb) - 'requested_amount' - 'fees') || jsonb_build_object('fee_mode', 'merchant_absorbs');
  select * into result from public.confirm_referral_flexible_payment_merchant_absorbed(
    p_order_id, p_provider, p_provider_event_id, p_event_type, p_payment_reference, ticket_order.amount_minor, p_currency, p_payload_sha256, legacy_facts);
  update public.annual_conference_ticket_orders set flexible_payment_fee_mode = 'buyer_pays_processing' where id = ticket_order.id;
  perform set_config('app.buyer_paid_confirmation', previous_confirmation, true);
  select exists(select 1 from public.annual_conference_ticket_payment_events
    where provider = 'paystack' and provider_event_id = btrim(p_provider_event_id) and order_id = ticket_order.id
      and payment_reference = btrim(p_payment_reference) and status = 'processed' and payload_sha256 = p_payload_sha256)
    into event_processed;
  if result.status in ('paid', 'expired') and event_processed then
    update public.annual_conference_ticket_orders set processing_fee_minor = quoted_processing_fee_minor,
      amount_paid_minor = p_amount_minor, payment_fee_mode = 'buyer_pays_processing', provider_requested_amount_minor = provider_requested,
      provider_fee_minor = provider_fee where id = ticket_order.id;
    if result.status = 'expired' and result.payment_mode = 'live' then
      update public.annual_conference_ticket_refunds set amount_minor = p_amount_minor
        where order_id = ticket_order.id and status = 'required';
      if not found then raise exception 'ticket_refund_quote_reconciliation_failed'; end if;
    end if;
  end if;
  update public.annual_conference_ticket_payment_events set payload_sha256 = p_payload_sha256, payload_facts = coalesce(p_payment_facts, '{}'::jsonb)
    where provider = 'paystack' and provider_event_id = btrim(p_provider_event_id) and order_id = ticket_order.id;
  select * into result from public.annual_conference_ticket_orders where id = ticket_order.id;
  if result.status = 'paid' then
    update public.conference_referral_redemptions set state = 'paid' where order_id = ticket_order.id and state = 'pending';
  elsif result.status = 'expired' and event_processed then
    update public.conference_referral_redemptions set state = 'refund_required' where order_id = ticket_order.id and state in ('pending', 'expired');
  end if;
  return result;
end;
$$;

alter function public.confirm_annual_conference_flexible_ticket_payment(uuid, text, text, text, text, integer, text, text, jsonb)
  rename to confirm_nonreferral_flexible_payment;

create function public.confirm_annual_conference_flexible_ticket_payment(
  p_order_id uuid, p_provider text, p_provider_event_id text, p_event_type text, p_payment_reference text,
  p_amount_minor integer, p_currency text, p_payload_sha256 text, p_payment_facts jsonb
) returns public.annual_conference_ticket_orders language plpgsql security definer set search_path = public as $$
declare r public.conference_referral_redemptions;
begin
  select * into r from public.conference_referral_redemptions where order_id = p_order_id;
  if r.id is null then
    return public.confirm_nonreferral_flexible_payment(p_order_id, p_provider, p_provider_event_id, p_event_type, p_payment_reference, p_amount_minor, p_currency, p_payload_sha256, p_payment_facts);
  end if;
  perform 1 from public.annual_conference_ticketing_settings s join public.annual_conference_ticket_orders o on o.edition_id = s.edition_id where o.id = p_order_id for update of s;
  perform 1 from public.conference_referral_codes where id = r.code_id for update;
  perform 1 from public.annual_conference_ticket_orders where id = p_order_id for update;
  return public.confirm_referral_flexible_payment(p_order_id, p_provider, p_provider_event_id, p_event_type, p_payment_reference, p_amount_minor, p_currency, p_payload_sha256, p_payment_facts);
end;
$$;

revoke all on function public.confirm_referral_flexible_payment_merchant_absorbed(uuid, text, text, text, text, integer, text, text, jsonb),
  public.confirm_referral_flexible_payment(uuid, text, text, text, text, integer, text, text, jsonb),
  public.confirm_nonreferral_flexible_payment(uuid, text, text, text, text, integer, text, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.confirm_annual_conference_flexible_ticket_payment(uuid, text, text, text, text, integer, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_annual_conference_flexible_ticket_payment(uuid, text, text, text, text, integer, text, text, jsonb) to service_role;

-- Advertise coupon support only once both issuance paths are installed.
create or replace function public.get_managed_conference_checkout_settings(p_year integer)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'edition_id', settings.edition_id,
    'accepts_coupon', edition.year = 2026 and not coalesce(testing.enabled, false),
    'payment_mode', case when coalesce(testing.enabled, false) then 'test' else 'live' end,
    'settings_version', settings.checkout_settings_version,
    'public_mode', settings.public_mode,
    'sales_status', settings.sales_status,
    'flexible_checkout_state', settings.flexible_checkout_state,
    'regular_price_minor', settings.regular_price_minor,
    'flexible_checkout_max_amount_minor', settings.flexible_checkout_max_amount_minor,
    'processing_fee_rate_basis_points', settings.processing_fee_rate_basis_points
  )
  from public.annual_conference_editions edition
  join public.annual_conference_ticketing_settings settings on settings.edition_id = edition.id
  left join public.annual_conference_registration_test_settings testing on testing.edition_id = edition.id
  where edition.year = p_year;
$$;

commit;
