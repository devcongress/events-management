-- Website sponsors and partners managed from EMS for the public conference page.
begin;

alter table public.annual_conference_editions
  add column website_sponsors_seeded boolean not null default false;

create table public.annual_conference_website_sponsors (
  edition_id uuid not null references public.annual_conference_editions(id) on delete cascade,
  id text not null,
  category text not null,
  name text not null,
  website_url text,
  background_color text,
  seed_logo_url text,
  logo_storage_path text,
  logo_revision integer not null default 0,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text not null,
  constraint annual_conference_website_sponsors_pkey primary key (edition_id, id),
  constraint annual_conference_website_sponsors_id_format check (id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  constraint annual_conference_website_sponsors_category_check check (category in ('sponsors', 'media', 'community')),
  constraint annual_conference_website_sponsors_name_length check (char_length(btrim(name)) between 1 and 160),
  constraint annual_conference_website_sponsors_url_length check (website_url is null or char_length(website_url) <= 2048),
  constraint annual_conference_website_sponsors_bg_color_check check (
    background_color is null or background_color ~ '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$'
  ),
  constraint annual_conference_website_sponsors_logo_source_check check (
    seed_logo_url is not null or logo_storage_path is not null
  ),
  constraint annual_conference_website_sponsors_logo_revision_check check (logo_revision >= 0)
);

create index annual_conference_website_sponsors_order_idx
  on public.annual_conference_website_sponsors (edition_id, category, sort_order, id);

alter table public.annual_conference_website_sponsors enable row level security;
revoke all on public.annual_conference_website_sponsors from public, anon, authenticated;
grant select, insert, update, delete on public.annual_conference_website_sponsors to service_role;

insert into public.annual_conference_website_sponsors (
  edition_id, id, category, name, website_url, background_color, seed_logo_url, sort_order, updated_by
)
select
  e.id,
  seed.id,
  seed.category,
  seed.name,
  seed.website_url,
  seed.background_color,
  seed.seed_logo_url,
  seed.sort_order,
  'system-seed'
from public.annual_conference_editions e
cross join (
  values
    ('paystack', 'sponsors', 'Paystack', 'https://paystack.com/', '#f1fef4f2', 'https://cdn-assets-cloud.frontify.com/s3/frontify-cloud-files-us/eyJwYXRoIjoiZnJvbnRpZnlcL2FjY291bnRzXC8yYVwvMTQxNzczXC9wcm9qZWN0c1wvMTc4NjE0XC9hc3NldHNcL2E5XC8zNTI0MTM2XC9jYmJkNzA1OTEyN2NlOGU3ZDI5ZDM5NmJkMzhmMzkwNi0xNTY5MjE3MjIzLnBuZyJ9:frontify:xd65O1_BCk88mGEkjq6maiXPQH5Ol5Vhn97tbY1vl0c?width=1600&format=webp&quality=100', 0),
    ('wewire', 'sponsors', 'WeWire', 'https://www.wewire.com/', '#fa4303', '/images/partners/wewire.png', 1),
    ('ghana_digital_centres', 'sponsors', 'Ghana Digital Centres Limited', 'https://www.gdcl.gov.gh', '#000000', '/images/partners/ghana-digital-centres.png', 2),
    ('dekka', 'sponsors', 'Dekka', null, '#ffffff', '/images/partners/dekka.png', 3),
    ('reluinteractives', 'sponsors', 'Relu Interactives', null, '#000000', '/images/partners/reluinteractives.svg', 4),
    ('appyl', 'sponsors', 'Appyl', 'https://appyl.ai', '#F2F0EA', '/images/partners/appyl.png', 5),
    ('kweku_tech', 'media', 'Kweku Tech Media', 'https://kweku.tech', '#ffffff', '/images/partners/kweku-tech.png', 0),
    ('slightly_techie', 'community', 'Slightly Techie', 'https://www.slightlytechie.com/', '#000000', '/images/partners/slightly-techie.png', 0),
    ('developers_in_vogue', 'community', 'Developers in Vogue', 'https://developersinvogue.org/', '#000000', '/images/partners/developers-in-vogue.png', 1),
    ('everything_open_source', 'community', 'Everything Open Source', 'https://everythingopensource.org/', '#ffffff', '/images/partners/everything-open-source.png', 2)
) as seed(id, category, name, website_url, background_color, seed_logo_url, sort_order)
where e.year = 2026
on conflict (edition_id, id) do nothing;

update public.annual_conference_editions
set website_sponsors_seeded = true
where year = 2026;

commit;
