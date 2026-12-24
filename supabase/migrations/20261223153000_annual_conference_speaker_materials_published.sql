alter table public.annual_conference_speaker_materials
  add column if not exists published boolean not null default false;

grant update on public.annual_conference_speaker_materials to service_role;

create index if not exists annual_conference_speaker_materials_published_idx
  on public.annual_conference_speaker_materials(edition_id, session_id, created_at)
  where published = true;
