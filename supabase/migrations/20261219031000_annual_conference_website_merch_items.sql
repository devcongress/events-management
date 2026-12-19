-- Website merch items and uploaded preview images managed from EMS for the public conference page.
begin;

create table public.annual_conference_website_merch_items (
  edition_id uuid not null references public.annual_conference_editions(id) on delete cascade,
  id text not null,
  kind text not null,
  name text not null,
  description text not null,
  material text not null,
  detail text not null,
  image_storage_path text,
  image_revision integer not null default 0,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text not null,
  constraint annual_conference_website_merch_items_pkey primary key (edition_id, id),
  constraint annual_conference_website_merch_items_id_format check (id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  constraint annual_conference_website_merch_items_kind_check check (kind in ('shirt', 'tote')),
  constraint annual_conference_website_merch_items_name_length check (char_length(btrim(name)) between 1 and 160),
  constraint annual_conference_website_merch_items_image_revision_check check (image_revision >= 0)
);

create index annual_conference_website_merch_items_order_idx
  on public.annual_conference_website_merch_items (edition_id, sort_order, id);

alter table public.annual_conference_website_merch_items enable row level security;
revoke all on public.annual_conference_website_merch_items from public, anon, authenticated;
grant select, insert, update, delete on public.annual_conference_website_merch_items to service_role;

insert into public.annual_conference_website_merch_items (
  edition_id, id, kind, name, description, material, detail, sort_order, updated_by
)
select
  e.id,
  seed.id,
  seed.kind,
  seed.name,
  seed.description,
  seed.material,
  seed.detail,
  seed.sort_order,
  'system-seed'
from public.annual_conference_editions e
cross join (
  values
    ('shirt-1', 'shirt', 'DevCon26 T-Shirt · Light', 'Relaxed-fit heavyweight cotton tee with our limited DevCon26 Accra mark.', 'Heavyweight cotton', 'Sizes & pricing soon', 0),
    ('tote-bag', 'tote', 'DevCongress Tote Bag', 'Sized for a 16-inch laptop, notebook, and meetup essentials.', 'Heavyweight canvas', 'Pickup at DevCon26', 1),
    ('shirt-2', 'shirt', 'DevCon26 T-Shirt · Dark', 'Classic conference tee crafted for everyday builds and community nights.', 'Heavyweight cotton', 'Sizes & pricing soon', 2)
) as seed(id, kind, name, description, material, detail, sort_order)
where e.year = 2026
on conflict (edition_id, id) do nothing;

commit;
