-- Add owner-controlled check-in opening override on annual_conference_editions
-- and an owner-only undo check-in RPC for annual_conference_tickets.

alter table public.annual_conference_editions
  add column if not exists check_in_override_open boolean not null default false;

create or replace function public.prevent_annual_conference_flexible_checked_in_mutation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('app.annual_conference_undo_check_in', true) = 'on' then
    return new;
  end if;

  if old.status = 'checked_in' and (
    new.status is distinct from old.status or new.qr_token_hash is distinct from old.qr_token_hash
    or new.attendee_name is distinct from old.attendee_name or new.attendee_email is distinct from old.attendee_email
    or new.is_bearer_ticket is distinct from old.is_bearer_ticket
    or new.edition_id is distinct from old.edition_id or new.order_id is distinct from old.order_id
    or new.sponsor_allocation_id is distinct from old.sponsor_allocation_id
    or new.registration_id is distinct from old.registration_id
    or new.order_seat_number is distinct from old.order_seat_number
  ) then
    raise exception using message = 'checked_in_ticket_terminal';
  end if;
  return new;
end;
$$;

create or replace function public.undo_check_in_annual_conference_ticket(
  p_edition_id uuid,
  p_ticket_id uuid,
  p_actor text
)
returns text language plpgsql security definer set search_path = public as $$
declare ticket public.annual_conference_tickets;
begin
  if p_edition_id is null or p_ticket_id is null or coalesce(btrim(p_actor), '') = '' then
    return 'not_found';
  end if;

  select * into ticket
  from public.annual_conference_tickets
  where id = p_ticket_id and edition_id = p_edition_id
  for update;

  if ticket.id is null then
    return 'not_found';
  end if;

  if ticket.status <> 'checked_in' then
    return 'not_checked_in';
  end if;

  perform set_config('app.annual_conference_undo_check_in', 'on', true);

  update public.annual_conference_tickets
  set status = 'issued',
      checked_in_at = null,
      checked_in_by_email = null
  where id = ticket.id;

  return 'undone';
end;
$$;

revoke all on function public.undo_check_in_annual_conference_ticket(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.undo_check_in_annual_conference_ticket(uuid, uuid, text) to service_role;
