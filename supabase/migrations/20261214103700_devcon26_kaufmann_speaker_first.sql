-- Place Ing. Prof. Elsie Effah Kaufmann first in the DevCon26 featured website speaker lineup.
update public.annual_conference_sessions as target
set website_featured_at = coalesce(
  (
    select min(other.website_featured_at) - interval '1 second'
    from public.annual_conference_sessions as other
    where other.edition_id = target.edition_id
      and other.status = 'confirmed'
      and other.website_featured = true
      and other.id <> target.id
      and other.website_featured_at is not null
  ),
  target.website_featured_at,
  now()
)
where target.id = '6859f1b7-ebc8-4236-b744-c06b570e694e'::uuid
  and target.status = 'confirmed'
  and target.website_featured = true;
