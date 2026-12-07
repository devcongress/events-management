// Run only against the disposable socket-only fixture used by the managed tests.
import './test-managed-buyer-processing-fee-postgres.mjs';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';

const sql = (query) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At'], {
  input: query, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
}).trim();
const migration = (name) => sql(readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8'));

sql(`alter table public.annual_conference_ticket_email_outbox add column if not exists failure_kind text;
alter table public.annual_conference_ticket_email_outbox add column if not exists provider_payload jsonb;`);
migration('20261108120000_complimentary_conference_tickets');
migration('20261109120000_complimentary_community_supporters');
migration('20261206120000_referral_coupon_batches');
migration('20261206121000_referral_coupon_checkout');
migration('20261206122000_referral_coupon_settlement');

const edition = sql("select id from public.annual_conference_editions where year = 2026");

sql(`update public.annual_conference_ticketing_settings set public_capacity = 2000,
  sales_status = 'open', public_mode = 'paid', flexible_checkout_state = 'internal',
  regular_price_minor = 15000 where edition_id = '${edition}';
  update public.annual_conference_registration_test_settings set enabled = false where edition_id = '${edition}';`);
const uuid = () => sql('select gen_random_uuid()');
const json = (query) => JSON.parse(sql(query));
const settings = () => json('select public.get_managed_conference_checkout_settings(2026)');

assert.equal(settings().accepts_coupon, true);
sql(`update public.annual_conference_registration_test_settings set enabled = true where edition_id = '${edition}'`);
assert.equal(settings().accepts_coupon, false);
sql(`update public.annual_conference_registration_test_settings set enabled = false where edition_id = '${edition}'`);

const batch = (discount, quantity = 2) => json(`select public.create_conference_referral_batch(
  '${edition}', 'Test referrer', ${discount}, ${quantity}, 1, null, '${uuid()}', 'owner@example.test')`);
const checkout = (code, key, attendees = '[{"name":"First Person","email":"first@example.test"},{"name":"Second Person","email":"second@example.test"}]') =>
  `select public.create_conference_referral_checkout('${edition}', '${code}', 'Buyer', 'buyer@example.test',
  '${attendees}'::jsonb, '${key}', 'live', ${settings().settings_version}, 'https://devcongress.org')`;
const freeCode = batch(100).codes[0];
const freeKey = uuid();
const free = json(checkout(freeCode, freeKey));

assert.equal(free.state, 'issued_free');
assert.equal(free.gross_amount_minor, 0);
assert.equal(json(checkout(freeCode, freeKey)).complimentary_batch_id, free.complimentary_batch_id);
assert.equal(sql(`select count(*) from public.annual_conference_tickets where complimentary_batch_id='${free.complimentary_batch_id}' and status='issued'`), '2');
assert.equal(sql(`select count(*) from public.annual_conference_ticket_email_outbox d join public.annual_conference_tickets t
  on d.payload->>'ticket_id'=t.id::text where t.complimentary_batch_id='${free.complimentary_batch_id}' and d.kind='complimentary_admission_delivery'`), '2');
assert.throws(() => sql(checkout(freeCode, uuid())), /referral_coupon_unavailable/);
assert.throws(() => sql(checkout(freeCode, freeKey, '[{"name":"Changed","email":"first@example.test"},{"name":"Second Person","email":"second@example.test"}]')), /referral_checkout_request_conflict/);

const paidCode = batch(25).codes[0];
const paidKey = uuid();
const paid = json(checkout(paidCode, paidKey));

assert.equal(paid.state, 'pending');
assert.equal(paid.base_amount_minor, 30000);
assert.equal(paid.discount_amount_minor, 7500);
assert.equal(paid.net_amount_minor, 22500);
assert.equal(paid.order.amount_minor, 22500);
assert.equal(paid.gross_amount_minor, Math.ceil(22500 * 10000 / (10000 - settings().processing_fee_rate_basis_points)));
assert.equal(json(checkout(paidCode, paidKey)).order.id, paid.order.id);
assert.throws(() => sql(checkout(paidCode, uuid())), /referral_coupon_unavailable/);
assert.equal(sql(`select count(*) from public.annual_conference_tickets where order_id='${paid.order.id}'`), '0');
console.log('Referral checkout: private named free issuance, exact replay, one-use codes, pricing and held paid seats passed.');

const reference = (id) => `devcon26-managed-live-${id.replaceAll('-', '')}`;
const prepare = (order) => sql(`select id from public.claim_managed_conference_checkout_initialization(
  '${order.id}', '${reference(order.id)}', '${uuid()}')`);
const confirm = (order, event) => `select status from public.confirm_annual_conference_ticket_payment(
  '${order.id}', 'paystack', '${event}', 'charge.success', '${reference(order.id)}',
  ${order.quoted_gross_amount_minor}, 'GHS', '${'a'.repeat(64)}',
  '{"domain":"live","fee_mode":"buyer_pays_processing"}'::jsonb)`;

prepare(paid.order);
assert.equal(sql(confirm(paid.order, 'referral-success')), 'paid');
assert.equal(sql(confirm(paid.order, 'referral-success')), 'paid');
assert.equal(sql(`select count(*) from public.annual_conference_tickets where order_id='${paid.order.id}'
  and status='issued' and not is_bearer_ticket and attendee_name is not null and attendee_email is not null`), '2');
assert.equal(sql(`select count(*) from public.annual_conference_ticket_email_outbox where order_id='${paid.order.id}'
  and kind='flexible_admission_delivery'`), '2');
assert.equal(sql(`select state from public.conference_referral_redemptions where order_id='${paid.order.id}'`), 'paid');
assert.equal(sql(`select count(*) from public.annual_conference_ticket_email_outbox d
  join public.annual_conference_tickets t on t.id::text=d.payload->>'ticket_id'
  where t.order_id='${paid.order.id}' and d.kind='flexible_admission_delivery'
    and d.recipient_email=t.attendee_email and (d.payload->>'email_version')::integer=2
    and (d.payload->>'seat_number')::integer=t.order_seat_number and d.payload->>'badge_included'='true'`), '2');
assert.equal(sql(`select count(*) from public.annual_conference_social_card_email_outbox d
  join public.annual_conference_social_cards c on c.id=d.social_card_id
  join public.annual_conference_tickets t on t.id=c.ticket_id where t.order_id='${paid.order.id}'`), '0');
assert.throws(() => sql(`insert into public.annual_conference_flexible_ticket_refunds
  (allocation_id,order_id,ticket_status_before_request) select id, order_id, 'issued'
  from public.annual_conference_flexible_ticket_allocations where order_id='${paid.order.id}' limit 1`), /referral_seat_refund_unavailable/);

const lateCode = batch(50).codes[0];
const firstLate = json(checkout(lateCode, uuid()));

prepare(firstLate.order);
sql(`update public.annual_conference_ticket_orders set expires_at=now()-interval '1 minute' where id='${firstLate.order.id}';
  update public.conference_referral_redemptions set expires_at=now()-interval '1 minute' where order_id='${firstLate.order.id}';`);
const next = json(checkout(lateCode, uuid()));

assert.equal(next.state, 'pending');
assert.equal(sql(confirm(firstLate.order, 'referral-late')), 'expired');
assert.equal(sql(`select count(*) from public.annual_conference_tickets where order_id='${firstLate.order.id}'`), '0');
assert.equal(sql(`select amount_minor from public.annual_conference_ticket_refunds where order_id='${firstLate.order.id}'`), String(firstLate.gross_amount_minor));
assert.equal(sql(`select state from public.conference_referral_redemptions where order_id='${next.order.id}'`), 'pending');
console.log('Referral settlement: paid named delivery, replay, fixed refund guard and late-payment full refund passed.');

const runAsync = promisify(execFile);
const contestedCode = batch(20).codes[0];
const contestedStatements = [checkout(contestedCode, uuid()), checkout(contestedCode, uuid())];
const contested = await Promise.allSettled(contestedStatements.map((statement) =>
  runAsync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-c', statement])));

assert.equal(contested.filter((result) => result.status === 'fulfilled').length, 1,
  'Concurrent buyers cannot both claim one code.');
assert.equal(contested.filter((result) => result.status === 'rejected').length, 1);
assert.equal(sql(`select has_function_privilege('anon',
  'public.create_conference_referral_checkout(uuid,text,text,text,jsonb,uuid,text,bigint,text)', 'execute')`), 'f');
assert.equal(sql(`select has_table_privilege('authenticated', 'public.conference_referral_redemptions', 'select')`), 'f');
assert.throws(() => sql(`select public.create_conference_referral_checkout('${edition}', '${batch(100).codes[0]}', 'Buyer',
  'buyer@example.test', '[{"name":"One","email":"one@example.test"},{"name":"Two","email":"two@example.test"}]',
  '${uuid()}', null, ${settings().settings_version}, 'https://devcongress.org')`), /checkout_settings_changed/);
console.log('Referral concurrency, public privileges, and live-only mode enforcement passed.');

const managedBatch = batch(17, 1);
const listing = json(`select public.list_conference_referral_batches('${edition}', 0, 50)`);

assert.ok(listing.batches.some((item) => item.id === managedBatch.id));
const freeReportBatch = sql(`select c.batch_id from public.conference_referral_redemptions r
  join public.conference_referral_codes c on c.id=r.code_id where r.complimentary_batch_id='${free.complimentary_batch_id}'`);
const report = json(`select public.get_conference_referral_batch_report('${edition}', '${freeReportBatch}', 0, 50)`);

assert.equal(report.redemptions[0].buyer_email, 'buyer@example.test');
assert.equal(report.redemptions[0].attendees[0].email, 'first@example.test');
assert.equal(report.redemptions[0].state, 'issued_free');
assert.equal(sql(`select has_function_privilege('anon',
  'public.get_conference_referral_batch_report(uuid,uuid,integer,integer)', 'execute')`), 'f');
const savedVersion = settings().settings_version;

sql(`update public.annual_conference_ticketing_settings set processing_fee_rate_basis_points=196 where edition_id='${edition}'`);
assert.throws(() => sql(`select public.get_conference_referral_coupon_quote('${edition}', '${managedBatch.codes[0]}', ${savedVersion})`), /checkout_settings_changed/);
const one = batch(100, 1).codes[0];
const two = batch(100, 1).codes[0];
const reserved = Number(sql(`select public.annual_conference_reserved_seats('${edition}')`));

sql(`update public.annual_conference_ticketing_settings set public_capacity=${reserved + 1} where edition_id='${edition}'`);
const oneGuest = '[{"name":"Last Seat","email":"last-seat@example.test"}]';
const finalSeat = await Promise.allSettled([one, two].map((code) =>
  runAsync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-c', checkout(code, uuid(), oneGuest)])));

assert.equal(finalSeat.filter((result) => result.status === 'fulfilled').length, 1, 'Only one concurrent buyer can claim the last seat.');
assert.equal(finalSeat.filter((result) => result.status === 'rejected').length, 1);
console.log('Referral management report, stale quotes, and concurrent last-seat capacity passed.');
