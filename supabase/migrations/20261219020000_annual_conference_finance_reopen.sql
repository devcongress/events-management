-- Reopen annual conference finance with partial expense payment tracking,
-- stable item numbering, delegatable finance.manage access, and idempotent
-- DevCon26 workbook seed rows (excluding live Paystack ticket sales).

alter table public.annual_conference_finance_entries
  add column if not exists paid_amount_minor bigint not null default 0,
  add column if not exists display_order integer not null default 0;

update public.annual_conference_finance_entries
set paid_amount_minor = amount_minor
where kind = 'expense'
  and status = 'paid'
  and paid_amount_minor = 0;

alter table public.annual_conference_finance_entries
  drop constraint if exists annual_conference_finance_entries_paid_amount_check,
  add constraint annual_conference_finance_entries_paid_amount_check check (paid_amount_minor >= 0),
  drop constraint if exists annual_conference_finance_entries_status_check,
  add constraint annual_conference_finance_entries_status_check check (
    (kind = 'expense' and status in ('draft', 'committed', 'partially_paid', 'paid', 'cancelled'))
    or (kind = 'income' and status in ('expected', 'partially_received', 'received', 'cancelled'))
  );

create unique index if not exists annual_conference_finance_entries_edition_source_ref_idx
  on public.annual_conference_finance_entries (edition_id, source_reference)
  where source_reference is not null;

alter table public.annual_conference_access_grants
  drop constraint if exists annual_conference_access_grants_capability_valid,
  add constraint annual_conference_access_grants_capability_valid check (capability in (
    'work_plan.tasks.view',
    'work_plan.tasks.manage',
    'work_plan.timeline.view',
    'work_plan.phases.manage',
    'volunteers.directory.view',
    'volunteers.intake.share',
    'volunteers.reviews.view',
    'volunteers.reviews.manage',
    'volunteers.campaign.view',
    'volunteers.campaign.manage',
    'volunteers.campaign.send',
    'programme.view',
    'programme.manage',
    'speakers.proposals.view',
    'speakers.proposals.manage',
    'speakers.participation.view',
    'speakers.participation.manage',
    'speakers.delivery.view',
    'speakers.delivery.manage',
    'speakers.delivery.retry',
    'speakers.outcomes.view',
    'speakers.outcomes.manage',
    'speakers.outcomes.send',
    'finance.view',
    'finance.manage',
    'ticketing.overview.view',
    'ticketing.overview.manage',
    'ticketing.orders.view',
    'ticketing.orders.manage',
    'ticketing.delivery.view',
    'ticketing.delivery.manage',
    'ticketing.delivery.retry',
    'ticketing.sponsors.view',
    'ticketing.sponsors.manage',
    'ticketing.complimentary.view',
    'ticketing.complimentary.manage',
    'ticketing.coupons.view',
    'ticketing.coupons.manage',
    'registration.summary.view',
    'registration.guests.view',
    'registration.guests.manage',
    'registration.form.view',
    'registration.form.manage',
    'registration.emails.view',
    'registration.emails.manage',
    'registration.emails.retry',
    'registration.community.view',
    'registration.community.manage',
    'registration.blasts.view',
    'registration.blasts.manage',
    'registration.blasts.send',
    'ticketing.check_in'
  ));

do $$
declare
  v_edition_id uuid;
begin
  select id into v_edition_id
  from public.annual_conference_editions
  where year = 2026
  limit 1;

  if v_edition_id is null then
    return;
  end if;

  -- 13 manual income/donation entries from DEVCON 26 Finance.xlsx (total GHS 57,918.00).
  -- Ticket Sales is excluded here because live Paystack website purchases sync automatically.
  insert into public.annual_conference_finance_entries (
    edition_id, kind, category, description, amount_minor, original_amount_minor,
    paid_amount_minor, display_order, currency, status, source_type, source_reference,
    vendor, entry_date, notes, created_by_email, updated_by_email
  )
  values
    (v_edition_id, 'income', 'other', 'Quame Jnr', 600000, 600000, 0, 1, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-01', 'Quame Jnr', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Anonymous 1', 500000, 500000, 0, 2, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-02', 'Anonymous 1', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Joojo', 235800, 235800, 0, 3, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-03', 'Joojo', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Anonymous', 100000, 100000, 0, 4, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-04', 'Anonymous', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'catering', 'Wewire + water and soda', 661000, 661000, 0, 5, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-05', 'Wewire', '2026-12-18', 'Imported from DEVCON 26 Finance workbook (wewire + soda and soda)', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Edem Fundraise (US)', 2195000, 2195000, 0, 6, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-06', 'Edem Fundraise (US)', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Yaw', 200000, 200000, 0, 7, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-07', 'Yaw', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Claeus', 100000, 100000, 0, 8, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-08', 'Claeus', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Joel', 200000, 200000, 0, 9, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-09', 'Joel', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Essilfie and co.', 300000, 300000, 0, 10, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-10', 'Essilfie and co.', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Edem', 400000, 400000, 0, 11, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-11', 'Edem', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Wade', 100000, 100000, 0, 12, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-12', 'Wade', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'income', 'other', 'Norbert (Giftpal)', 200000, 200000, 0, 13, 'GHS', 'received', 'manual', 'devcon26-xlsx-income-13', 'Norbert (Giftpal)', '2026-12-18', 'Imported from DEVCON 26 Finance workbook', 'system@devcongress.org', 'system@devcongress.org')
  on conflict (edition_id, source_reference) where source_reference is not null do nothing;

  -- 15 expense items from DEVCON 26 Finance.xlsx (Budgeted Cost GHS 71,165.00; Paid GHS 50,599.40).
  insert into public.annual_conference_finance_entries (
    edition_id, kind, category, description, amount_minor, original_amount_minor,
    paid_amount_minor, display_order, currency, status, source_type, source_reference,
    vendor, entry_date, notes, created_by_email, updated_by_email
  )
  values
    (v_edition_id, 'expense', 'av_connectivity', 'Stage setup', 1710600, 1710600, 1195400, 1, 'GHS', 'partially_paid', 'manual', 'devcon26-xlsx-expense-01', null, '2026-12-18', 'Paid 70% deposit (GHS 11,974.20 quoted, GHS 11,954.00 paid)', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'av_connectivity', 'DJ', 200000, 200000, 0, 2, 'GHS', 'committed', 'manual', 'devcon26-xlsx-expense-02', null, '2026-12-18', 'Unpaid', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'catering', 'Food, pastries for 200 people', 1200000, 1200000, 840000, 3, 'GHS', 'partially_paid', 'manual', 'devcon26-xlsx-expense-03', null, '2026-12-18', 'Paid 70% of total', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'media', 'Kweku Tech - coverage + social media', 400000, 400000, 0, 4, 'GHS', 'committed', 'manual', 'devcon26-xlsx-expense-04', 'Kweku Tech', '2026-12-18', 'Unpaid', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'venue', 'Venue', 1485000, 1485000, 1485000, 5, 'GHS', 'paid', 'manual', 'devcon26-xlsx-expense-05', null, '2026-12-18', 'Paid in full', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'catering', 'Water and soda', 661000, 661000, 661000, 6, 'GHS', 'paid', 'manual', 'devcon26-xlsx-expense-06', null, '2026-12-18', 'Paid in full', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'creative_printing', 'Printables', 1004200, 1004200, 702940, 7, 'GHS', 'partially_paid', 'manual', 'devcon26-xlsx-expense-07', null, '2026-12-18', 'Paid 70% of total', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'transport', 'Chairs, canopy, transportation', 139000, 139000, 104000, 8, 'GHS', 'partially_paid', 'manual', 'devcon26-xlsx-expense-08', null, '2026-12-18', 'GHS 1,040.00 paid; GHS 350.00 remaining', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'catering', 'Water for volunteers (setup)', 8600, 8600, 0, 9, 'GHS', 'committed', 'manual', 'devcon26-xlsx-expense-09', null, '2026-12-18', null, 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'other', 'Emails for devcon26 (Elvis)', 30500, 30500, 0, 10, 'GHS', 'committed', 'manual', 'devcon26-xlsx-expense-10', 'Elvis', '2026-12-18', null, 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'catering', 'Pizza for volunteers (setup)', 56000, 56000, 56000, 11, 'GHS', 'paid', 'manual', 'devcon26-xlsx-expense-11', null, '2026-12-18', 'Paid in full', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'transport', 'Delivery for pizza', 8000, 8000, 8000, 12, 'GHS', 'paid', 'manual', 'devcon26-xlsx-expense-12', null, '2026-12-18', 'Paid in full', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'transport', 'Delivery for printables', 7600, 7600, 7600, 13, 'GHS', 'paid', 'manual', 'devcon26-xlsx-expense-13', null, '2026-12-18', 'Paid in full', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'other', 'Per diem for 12 volunteers', 180000, 180000, 0, 14, 'GHS', 'committed', 'manual', 'devcon26-xlsx-expense-14', null, '2026-12-18', '12 volunteers x GHS 150', 'system@devcongress.org', 'system@devcongress.org'),
    (v_edition_id, 'expense', 'creative_printing', 'Fabric', 26000, 26000, 0, 15, 'GHS', 'committed', 'manual', 'devcon26-xlsx-expense-15', null, '2026-12-18', null, 'system@devcongress.org', 'system@devcongress.org')
  on conflict (edition_id, source_reference) where source_reference is not null do nothing;
end;
$$;
