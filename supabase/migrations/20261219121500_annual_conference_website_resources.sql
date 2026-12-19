-- Website conference resources managed from EMS for the public conference resources page.
begin;

create table public.annual_conference_website_resources (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.annual_conference_editions(id) on delete cascade,
  title text not null,
  description text,
  url text not null,
  kind text not null default 'link',
  category text,
  featured boolean not null default false,
  published boolean not null default true,
  sort_order integer not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint annual_conference_website_resources_title_length check (char_length(btrim(title)) between 1 and 160),
  constraint annual_conference_website_resources_description_length check (description is null or char_length(description) <= 500),
  constraint annual_conference_website_resources_url_length check (char_length(btrim(url)) between 1 and 2048),
  constraint annual_conference_website_resources_url_protocol check (url ~ '^https?://'),
  constraint annual_conference_website_resources_kind_check check (kind in ('doc', 'sheet', 'slides', 'folder', 'form', 'link')),
  constraint annual_conference_website_resources_category_length check (category is null or char_length(btrim(category)) between 1 and 80)
);

create index annual_conference_website_resources_order_idx
  on public.annual_conference_website_resources (edition_id, featured desc, sort_order asc, id asc);

alter table public.annual_conference_website_resources enable row level security;
revoke all on public.annual_conference_website_resources from public, anon, authenticated;
grant select, insert, update, delete on public.annual_conference_website_resources to service_role;

commit;
