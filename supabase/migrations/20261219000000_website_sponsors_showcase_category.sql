alter table public.annual_conference_website_sponsors
  drop constraint annual_conference_website_sponsors_category_check,
  add constraint annual_conference_website_sponsors_category_check
    check (category in ('sponsors', 'media', 'community', 'showcase'));
