-- Include active complimentary and 100% referral coupon tickets in the public ticket counter.
create or replace function public.read_annual_conference_attendance_counter(p_year integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  selected_edition_id uuid;
  purchased bigint;
  complimentary bigint;
begin
  select id into selected_edition_id from public.annual_conference_editions where year = p_year;
  if selected_edition_id is null then return null; end if;

  select coalesce(sum(o.quantity - coalesce(refunds.units, 0)), 0) into purchased
  from public.annual_conference_ticket_orders o
  left join (
    select order_id, count(*) as units
    from public.annual_conference_flexible_ticket_refunds
    where status = 'refunded'
    group by order_id
  ) refunds on refunds.order_id = o.id
  where o.edition_id = selected_edition_id and o.payment_mode = 'live' and o.status = 'paid';

  select count(*) into complimentary
  from public.annual_conference_tickets t
  where t.edition_id = selected_edition_id
    and t.complimentary_batch_id is not null
    and t.status in ('issued', 'checked_in');

  return jsonb_build_object('count', 20 + purchased + complimentary, 'source', 'ticket_count',
    'baseline', 20, 'purchases', purchased, 'complimentary', complimentary);
end;
$$;

create or replace function public.read_annual_conference_ticket_counter(p_year integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  selected_edition_id uuid;
  counter_baseline integer;
  counter_version integer;
  counter_summary jsonb;
  purchased bigint;
  complimentary bigint;
begin
  select id into selected_edition_id from public.annual_conference_editions where year = p_year;
  if selected_edition_id is null then return null; end if;

  select baseline, version into counter_baseline, counter_version
  from public.annual_conference_attendance_counters where annual_conference_attendance_counters.edition_id = selected_edition_id;
  counter_summary := public.read_annual_conference_attendance_counter(p_year);
  purchased := (counter_summary->>'purchases')::bigint;
  complimentary := coalesce((counter_summary->>'complimentary')::bigint, 0);

  return jsonb_build_object('count', coalesce(counter_baseline, 20) + purchased + complimentary,
    'source', 'ticket_count', 'baseline', coalesce(counter_baseline, 20),
    'purchases', purchased, 'complimentary', complimentary, 'version', coalesce(counter_version, 0));
end;
$$;
