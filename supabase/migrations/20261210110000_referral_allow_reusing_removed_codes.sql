begin;

alter table public.conference_referral_codes
  add column if not exists deleted_at timestamptz;

update public.conference_referral_codes c
set deleted_at = b.deleted_at
from public.conference_referral_batches b
where b.id = c.batch_id
  and b.deleted_at is not null
  and c.deleted_at is null;

alter table public.conference_referral_codes
  drop constraint if exists conference_referral_codes_code_hash_key;

create unique index if not exists conference_referral_codes_active_code_hash_key
  on public.conference_referral_codes(code_hash)
  where deleted_at is null;

create or replace function public.lookup_conference_referral_code(p_edition_id uuid, p_code text)
returns uuid language sql stable security definer set search_path = public as $$
  select c.id
  from public.conference_referral_codes c
  join public.conference_referral_batches b on b.id = c.batch_id
  where b.edition_id = p_edition_id
    and b.deleted_at is null
    and c.deleted_at is null
    and c.code_hash = extensions.digest(upper(replace(trim(p_code), '-', '')), 'sha256');
$$;

create or replace function public.remove_conference_referral_batch(p_edition_id uuid, p_batch_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  removed public.conference_referral_batches;
begin
  update public.conference_referral_batches
  set deleted_at = now()
  where id = p_batch_id and edition_id = p_edition_id and deleted_at is null
  returning * into removed;

  if removed.id is null then
    return null;
  end if;

  update public.conference_referral_codes
  set deleted_at = removed.deleted_at
  where batch_id = removed.id and deleted_at is null;

  return jsonb_build_object('id', removed.id, 'deleted_at', removed.deleted_at);
end;
$$;

commit;
