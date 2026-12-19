-- Merch pricing, public checkout orders, line items, and organizer pickup fulfillment for DevCon26.
begin;

alter table public.annual_conference_website_merch_items
  add column price_minor integer,
  add column available_for_sale boolean not null default false;

alter table public.annual_conference_website_merch_items
  add constraint annual_conference_website_merch_items_price_minor_check
  check (price_minor is null or price_minor >= 0);

create table public.annual_conference_merch_orders (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.annual_conference_editions(id) on delete cascade,
  checkout_request_key uuid not null,
  reference text not null,
  pickup_code text not null,
  payment_mode text not null,
  status text not null default 'pending',
  buyer_name text not null,
  buyer_email text not null,
  buyer_phone text not null,
  subtotal_minor integer not null,
  processing_fee_minor integer not null,
  total_minor integer not null,
  currency text not null default 'GHS',
  paystack_authorization_url text,
  paystack_transaction_id text,
  paid_at timestamptz,
  confirmation_email_sent_at timestamptz,
  fulfilled_at timestamptz,
  fulfilled_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint annual_conference_merch_orders_request_key_unique unique (edition_id, checkout_request_key),
  constraint annual_conference_merch_orders_reference_unique unique (reference),
  constraint annual_conference_merch_orders_pickup_code_unique unique (pickup_code),
  constraint annual_conference_merch_orders_payment_mode_check check (payment_mode in ('test', 'live')),
  constraint annual_conference_merch_orders_status_check check (status in ('pending', 'paid', 'failed')),
  constraint annual_conference_merch_orders_currency_check check (currency = 'GHS'),
  constraint annual_conference_merch_orders_subtotal_minor_check check (subtotal_minor > 0),
  constraint annual_conference_merch_orders_processing_fee_minor_check check (processing_fee_minor >= 0),
  constraint annual_conference_merch_orders_total_minor_check check (total_minor > 0)
);

create index annual_conference_merch_orders_edition_created_idx
  on public.annual_conference_merch_orders (edition_id, created_at desc);

alter table public.annual_conference_merch_orders enable row level security;
revoke all on public.annual_conference_merch_orders from public, anon, authenticated;
grant select, insert, update, delete on public.annual_conference_merch_orders to service_role;

create table public.annual_conference_merch_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.annual_conference_merch_orders(id) on delete cascade,
  item_id text not null,
  item_name text not null,
  kind text not null,
  size text,
  quantity integer not null,
  unit_price_minor integer not null,
  line_total_minor integer not null,
  created_at timestamptz not null default now(),
  constraint annual_conference_merch_order_items_kind_check check (kind in ('shirt', 'tote')),
  constraint annual_conference_merch_order_items_size_check check (size is null or size in ('S', 'M', 'L', 'XL', '2XL')),
  constraint annual_conference_merch_order_items_quantity_check check (quantity between 1 and 20),
  constraint annual_conference_merch_order_items_unit_price_minor_check check (unit_price_minor > 0),
  constraint annual_conference_merch_order_items_line_total_minor_check check (line_total_minor > 0)
);

create index annual_conference_merch_order_items_order_idx
  on public.annual_conference_merch_order_items (order_id);

alter table public.annual_conference_merch_order_items enable row level security;
revoke all on public.annual_conference_merch_order_items from public, anon, authenticated;
grant select, insert, update, delete on public.annual_conference_merch_order_items to service_role;

commit;
