-- Private payment receipt storage and metadata table for annual conference finance.
-- Supports optional linking to a finance entry so organizers can upload receipts
-- immediately (up to 7 per batch, 8 MiB max per file) and link or extract later.

create table if not exists public.annual_conference_finance_receipts (
  id uuid primary key,
  edition_id uuid not null references public.annual_conference_editions(id) on delete cascade,
  entry_id uuid null references public.annual_conference_finance_entries(id) on delete set null,
  file_name text not null,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 8388608),
  storage_path text not null unique,
  uploaded_by_email text not null,
  notes text null,
  created_at timestamptz not null default now()
);

alter table public.annual_conference_finance_receipts
  drop constraint if exists annual_conference_finance_receipts_size_bytes_check,
  add constraint annual_conference_finance_receipts_size_bytes_check
    check (size_bytes > 0 and size_bytes <= 8388608);

create index if not exists annual_conference_finance_receipts_edition_idx
  on public.annual_conference_finance_receipts (edition_id, created_at desc);

create index if not exists annual_conference_finance_receipts_entry_idx
  on public.annual_conference_finance_receipts (entry_id, created_at desc)
  where entry_id is not null;

alter table public.annual_conference_finance_receipts enable row level security;
revoke all on public.annual_conference_finance_receipts from public, anon, authenticated;
grant select, insert, update, delete on public.annual_conference_finance_receipts to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'annual-conference-finance-receipts',
  'annual-conference-finance-receipts',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
