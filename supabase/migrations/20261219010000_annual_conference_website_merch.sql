-- Public merch section visibility flag for the annual conference website.
begin;

alter table public.annual_conference_editions
  add column website_merch_visible boolean not null default false,
  add column website_merch_updated_at timestamptz,
  add column website_merch_updated_by text;

commit;
