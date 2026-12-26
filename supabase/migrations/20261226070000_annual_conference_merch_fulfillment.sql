-- Add configurable merch pickup location and buyer fulfillment method (self pickup vs. buyer-arranged courier).
begin;

alter table public.annual_conference_editions
  add column if not exists website_merch_pickup_location text not null default 'Accra Digital Center';

alter table public.annual_conference_merch_orders
  add column if not exists fulfillment_method text not null default 'pickup';

alter table public.annual_conference_merch_orders
  drop constraint if exists annual_conference_merch_orders_fulfillment_method_check;

alter table public.annual_conference_merch_orders
  add constraint annual_conference_merch_orders_fulfillment_method_check
  check (fulfillment_method in ('pickup', 'courier'));

commit;
