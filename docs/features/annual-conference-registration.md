# Annual conference registration

DevCon26 registration is an annual-conference domain, not a monthly meetup or a zero-price payment. Free website intake uses `/api/public/annual-conference/2026/registration`; paid checkout uses the managed contract below. Public duplicate responses never reveal attendee status or admission capabilities.

## Complimentary conference tickets

Show the seat-source dropdown only when sponsor allocations are available. When new seats are the only option, show “These tickets count toward conference capacity.” instead.

For DevCon26, an Owner opens Ticketing → Complimentary to see a compact issued-ticket table. Add complimentary tickets opens a right-side drawer to select supporters or enter named guests, record an internal reason, choose new seats or an existing sponsor allocation, and review the first guest's personalized appreciation email before issuing. Selecting an issued ticket opens its details and cancellation or delivery actions in the drawer. Closing the drawer or visiting another Ticketing section preserves the review and draft for reopening. The reason is kept internally and never included in the email. A test send to a chosen address uses the same email template with a clearly marked test PDF containing a non-admission QR and a nonfunctional badge link; it creates no reservation, ticket, card, or real delivery record. Test sending uses the admission sender configuration, an Owner session, same-origin protection, rate limiting, and audit logging.

Owners can also open Send test email directly from the Complimentary header. This separate drawer uses a sample guest name and the chosen test address without requiring an issuance draft, internal reason, or seat selection. It contains no issue-ticket action. The existing real-ticket review remains required before issuance.

Successful test sends close the review drawer and show a toast plus a recent-test row marked “Accepted by provider”. This table retains only the ten most recent successful tests in the current component session; it is not durable inbox delivery tracking. Failures keep the drawer open with the error and preserve the draft. Test sends never appear as issued complimentary admissions.

Owners can also select paid live community-managed purchasers as complimentary recipients. The selector groups purchases by normalized email before pagination, shows the number of community seats and whether a named live admission already exists, and adds the supporter’s own name and email to the reviewed guest list. Selection and preview do not issue tickets or send mail. An issued supporter admission uses an additional new seat or an existing sponsor-held seat; it never consumes the funded community pool. The database rechecks purchase eligibility, purchaser identity, and existing named live admission during issuance. Cancelled supporter tickets may be reissued, while their purchase provenance remains in the ticket history. Anonymous bearer tickets do not imply that the purchaser is an attendee.

Issuance locks the edition inventory, reserves new seats or assigns available already-held sponsor seats, creates one named ticket and individual badge capability per guest, and queues one durable admission email per guest atomically. Identical request replays return the original batch; a changed payload with the same key is rejected. An ambiguous request keeps its reviewed draft and request key when an Owner visits another Ticketing section. Complimentary delivery is explicitly live and is not held by registration rehearsal settings or a past test registration; local development dispatch remains blocked. Provider failure retains the reservation and the existing Delivery screen supports only safe pre-acceptance retry. Once accepted, private delivery content is scrubbed and blind resend is unavailable. Provider acceptance is not proof of inbox delivery.

An Owner may cancel an unused complimentary ticket. Cancellation invalidates the QR and badge, terminalizes pending delivery, and releases one seat once; checked-in tickets cannot be cancelled. The effective sponsor allocation quantity decreases and `released_quantity` preserves its original held count, so existing inventory calculations continue to count the remaining seats. Active complimentary admissions (including 100% referral coupon tickets) contribute to the public ticket counter while cancelled complimentary tickets do not, and complimentary tickets never contribute to paid revenue. A send already in flight may reach a recipient after cancellation, but its QR and badge are revoked.

The forward migration `20261108120000_complimentary_conference_tickets.sql`, `20261109120000_complimentary_community_supporters.sql`, and their reviewed verification contract must pass the migration delivery gate before deployment. It is not applied automatically by this feature.

## Public ticket counter

The DevCon26 **Registration → Summary** page shows the public count. Owners can edit the starting count in **Public ticket counter**. It defaults to 20. The displayed count is the saved starting count plus fulfilled live ticket quantities (less confirmed refunded units) plus active complimentary admissions (`issued` or `checked_in`, including 100% discount referral coupon redemptions). All historical and future paid orders count, including unclaimed flexible and community tickets. Pending, failed, unfulfillable, fully refunded and test orders, cancelled complimentary tickets, and early free registrations do not count. Editing the starting count changes the public display only.

The public `GET /api/public/annual-conference/2026/attendance-counter` continues to return only `{ "count": 20, "source": "ticket_count" }` with `Cache-Control: no-store`. The website picks up the saved total on its existing refresh cycle. The Owner route returns the starting count, net purchases, active complimentary count, and settings version. A stale save returns a conflict so the Owner can reload the latest setting.

Apply and verify `20261110130000_editable_attendance_baseline.sql` and `20261213234000_count_complimentary_tickets_in_counter.sql` before deploying the matching EMS route. The migration preserves the original counter RPC signature so older EMS instances continue serving their compatible response during rollout.

## Live referral coupons

An Owner can open **Ticketing → Coupons** for DevCon26 to view the table-first **Referral coupons** workspace (paginated at five batches per page). **Create batch** sits at the top right and opens a right-side drawer specifying a referrer, percentage discount (1–100), number of single-use codes (1–500), tickets per code (1–100), and an optional expiry. Each code fixes the size of one checkout. Give KwekuTech twenty one-seat codes for twenty independent registrations, or AmaliTech one three-seat code for a single group order. Creating a batch does not reserve conference capacity.

Buyers apply the code at website checkout and enter the name and distinct email of each attendee. The order contact can be someone else. A partial discount reduces the ticket subtotal before the processing fee is calculated. A 100% discount issues named complimentary admissions and queues their ticket emails without creating a payment attempt. Only the managed Live checkout accepts referral codes.

The table lists each batch's referrer, status (`Active`, `Paused`, `Expired`, or `All used`), discount, seats per code, tickets issued, and ticket sales before refunds, with labeled cards on phones. Owners can pause or resume a batch to stop or re-enable unused codes without affecting issued tickets, or remove a batch after confirming in a modal dialog. Clicking a batch row or **Details** opens a right-side drawer with status actions, a compact summary, a scrollable **Referral codes** table (with individual selection on focus and **Copy all codes**), and paginated **Activity** showing each buyer, named attendees, ticket amount, and outcome. Ticket sales are original ticket proceeds before processing fees and refunds. A paid checkout reserves the code and seats for its payment window. An expired hold releases them. A verified payment that arrives too late requires refund review for the verified gross charge and cannot issue a second set of tickets. The legacy fixed-price per-seat refund action is unavailable for discounted orders.

Apply these EMS migrations once, in order, before activating the matching EMS and website revisions:

1. `20261206120000_referral_coupon_batches.sql`
2. `20261206121000_referral_coupon_checkout.sql`
3. `20261206122000_referral_coupon_settlement.sql`
4. `20261207120000_referral_coupon_batch_controls.sql`

## Test coupon monitoring (2026-11-09)

The DevCon26 Ticketing **Coupons** section retains the existing `section=testing` link and includes the sandbox coupon controls. Organizers can create a coupon, scan its discount, usage, expiry and status, and open details to copy or change availability. Sandbox checkout activity opens as an in-page, global paginated ledger, not a coupon-filtered history; individual checkout details open in a drawer. These controls do not enable live discounts or change payment behavior.

## EMS-managed Testing and Live payments (2026-10-28)

For the paid 2026 edition, an Owner uses **Registration → Form & capacity → Payment mode** to choose **Testing** or **Live** and edit approved tester emails. Mode and the normalized exact-email list are reviewed and saved together under a settings-version lock. The existing testing row remains the authority: `enabled=true` means Testing and `enabled=false` means Live. There is no second independently editable payment-mode flag. Free/paid registration and draft/open/closed sales availability remain separate controls; selecting a payment mode does not open sales. Free registration retains its existing Testing settings panel.

The form shows the saved mode and selected-mode readiness. Live confirmation explicitly states that new checkouts charge real money. Readiness currently checks the selected Paystack key, admission email configuration, enabled badge email configuration, Turnstile secret, and canonical HTTPS website origin. This is configuration readiness, not evidence that provider payments, signed webhooks, or inbox delivery have succeeded. Only switching from Testing to Live requires Live configuration readiness when saving. Owners can still select Testing or edit/revoke approved addresses in the current mode during a configuration outage; checkout itself stays gated by readiness. A readiness rejection refreshes the reported configuration problems without claiming that the settings version changed. An empty approved list can be saved, but blocks all test checkout and test delivery. A rejected save never updates the saved mode optimistically. A version conflict refreshes current settings, preserves the draft, and requires another explicit review; the legacy paid `/registrations/testing` mutation is refused, including a database check under the same settings lock.

The website uses one runtime flow on its configured EMS origin, normally `https://em.devcongress.org`. It has no payment-mode build flag, branch-specific test backend, or preview-origin mode selector. Testing is visibly identified in checkout and confirmation. Both modes require the `devcon26_checkout` Turnstile action; the widget must permit the exact initiating website hostname. The server additionally requires paid/open settings, the GH₵150 unit price, a valid provider ceiling, and current mode readiness before advertising checkout.

| Contract | Behavior |
|---|---|
| `GET /api/public/annual-conference/2026/checkout/managed` | No-store mode/version, GHS price, provider and quantity catalog; returns `mode: unavailable` when gates fail. Never returns tester emails or secrets. |
| `POST /api/public/annual-conference/2026/checkout/managed/initialize` | JSON purchaser/cart/request key plus `expected_mode`, `settings_version`, and human verification. Rejects stale settings before starting Paystack. |
| `POST /api/public/annual-conference/2026/checkout/managed/verify` | Reference, session-scoped checkout grant and verifier only. Selects credentials from the stored order, without a client-selected mode. |
| `GET/PATCH /api/annual-conference/2026/registrations/payment-mode` | Owner-only configuration/readiness; PATCH requires explicit confirmation, the reviewed settings version, and the full mode/email-list snapshot. |
| `POST /api/webhooks/paystack/devcon26-managed` | Signed payment reconciliation for both stored order modes. The existing live, complete-test and isolated-test webhook URLs forward managed references to this handler. |

New references are `devcon26-managed-test-<32 hex characters>` and `devcon26-managed-live-<32 hex characters>`. Paystack returns only the reference to the website confirmation route; the browser keeps its checkout grant and verifier in the initiating session. Verification never initializes payment or trusts URL success flags. Existing initialized legacy callbacks retain their own verification routes. Keep both provider keys and necessary historical configuration available while those payments can still reconcile; changing the current mode never converts an existing order.

Managed Testing uses only server-side `PAYSTACK_TEST_SECRET_KEY` with a valid `sk_test_` value; managed Live uses only `PAYSTACK_SECRET_KEY` with a valid `sk_live_` value. Missing or wrong-mode credentials fail closed, without falling back to the other key. Provider-verified transaction facts, including transaction IDs and available fee/requested-amount facts, are retained. New managed orders quote a buyer-paid 1.95% processing charge as a gross-up in pesewas (`ceil(subtotal × 10000 / 9805)`) once per order. The order stores rate, policy, fee and gross immutably while `amount_minor` and `ticket_amount_minor` remain the ticket subtotal; historic merchant-absorbed orders retain their original reconciliation policy. Expired test payments are recorded as failed without creating live-refund evidence; a live payment that cannot be fulfilled may require refund reconciliation for the full verified gross amount.

Initialization owns a durable provider-initialization claim and caches the validated authorization URL. An unchanged request-key retry resumes that checkout rather than calling Paystack again. Concurrent initialization reports that preparation is in progress. If initialization becomes uncertain, it remains held for review instead of automatically creating another provider checkout. The website handles `409 checkout_settings_changed` by reloading the catalog and returning to review; it never silently resubmits into another mode.

Test provenance remains immutable. Test orders stay outside venue inventory and their tickets cannot pass admission, including after switching to Live. Approved-address checks cover the purchaser, gifts, later claims, community assignment, and delivery immediately before provider submission. Existing test orders continue to use the saved tester list after Testing is turned off. Changing a list cannot recall accepted email. Existing tickets, badges, payment events, and audit history are retained; no test-history deletion or conversion is part of switching modes.

The fulfillment migration applies the same combined PDF-ticket, badge-link, and private-management email contract to new managed orders in either mode. Self-ticket delivery includes only the buyer's own badge grant; gifts receive their own claim invitation and subsequent ticket/badge email, and purchasers receive private management access only when an order contains a gift, buyer-managed claim, or community-shareable handoff. Existing explicit preview-v2 opt-ins remain compatible. Historical/frozen provider payloads are preserved rather than upgraded or resent. Both canonical `#capability=` and older unambiguous `#key=` email links open the website; duplicate or conflicting tokens are rejected. Social badges remain separate from admission credentials.

After the reference, grant, verifier and origin are validated, managed verification also returns optional buyer-safe `checkout_hold`, `payment_observation`, and `refund_status` metadata. The hold is EMS order state, separate from the last stored Paystack observation; `checked_at` and `check_failed` distinguish an older observation from a successful current check. Provider reasons are mapped to a closed buyer-safe code list and no raw provider response is returned. An elapsed hold does not prove that payment failed, and an unresolved verification remains HTTP 503. Recorded paid orders and whole-order refund states take precedence over stale provider observations; partial seat refunds are not presented as a whole-order refund. Older deployed EMS versions may omit these fields, so website clients must preserve the existing status fallback. Existing storage is reused; no migration is required.

Managed verification and webhooks can start a bounded durable outbox drain through Worker `waitUntil`; retries also use the ordinary shared admission scheduler. The managed path does not depend on the separate preview email relay or preview-only origin flags. Accepted provider submissions are not proof of inbox delivery. With the managed schema available, existing ticket claims and management use the canonical exact-origin policy even while new sales are closed; historical flag-based access remains a compatibility path.

### Managed rollout and verification

Apply these forward migrations in order through a separately approved database rollout:

1. `20261028100000_ems_managed_checkout.sql` — versioned canonical mode/settings, immutable order provenance, durable initialization, recipient rules and historical-payment reconciliation.
2. `20261028110000_managed_ticket_email_fulfillment.sql` — combined fulfillment for new managed orders while preserving historical/frozen messages.
3. `20261028120000_managed_checkout_privileges.sql` — remove residual client table and column privileges from four private ticketing tables, preserve server access, and enforce service-only social-card email leasing. Apply this forward fix after the first two; do not replay or modify the applied migrations.
4. `20261029100000_flexible_order_management_email_relevance.sql` — suppress new purchaser-management email rows for self-only allocation orders before combined-email processing, without rewriting historical rows or stored capabilities.

The read-only target audit after the first two migrations confirmed the new function bodies and schema objects, but found residual `TRUNCATE`, `REFERENCES`, and `TRIGGER` grants for client roles on ticket settings, orders, payment attempts and ticket email outbox. RLS was enabled, but does not replace privilege revocation. The follow-up migration changes permissions only and aborts if inherited access remains. The social-email claim function was already private on the target; its earlier public-execution expectation came from an incomplete local fixture and has been corrected without broadening target permissions.

Application source, migrations, and sales activation are separate steps. These migrations do not flip free/paid or draft/open/closed availability, delete test history, or send email. Review the saved mode, availability and readiness before deploying; an already-paid/open edition follows those saved settings once the managed code is active. Run the repository offline migration check and the read-only live schema gate against the intended committed revision; do not apply migrations as a verification shortcut.

Focused coverage lives in `lib/managed-conference-checkout.test.ts`, `server/managed-conference-checkout.test.ts`, `server/managed-conference-confirmation.test.ts`, `server/managed-conference-badge-access.test.ts`, `server/app-public-access.test.ts`, and `src/annual-conference-payment-mode-ui.test.ts`. The disposable PostgreSQL suites are `scripts/test-managed-checkout-postgres.mjs`, `scripts/test-managed-ticket-email-postgres.mjs`, and `scripts/test-managed-checkout-privileges-postgres.mjs`; use only the local fixture socket/database required by those scripts. The privilege regression reproduces residual table/column grants, repeated application, unchanged application data and settings version, retained service access, and rollback when inherited access remains. The isolated `annual-paid-payment-mode` organizer browser journey covers Owner confirmation and tester editing at desktop/390px and hides the controls from organizers. Website `pnpm build` includes the focused runtime-mode/private-link checks and existing ticket suite.

These checks do not establish deployed readiness. Production acceptance still needs the reviewed schema/application/website revisions, exact-origin preflight and Turnstile checks, signed webhook delivery, an authorized provider round trip in each intended mode, recipient inbox/PDF/badge/management and gift-claim checks, scheduler retry behavior, and physical camera check-in proving test tickets are denied and valid live tickets admit once. No production payment, email send, migration application, deployment or sales-opening action is implied by this implementation documentation.

## Flexible paid tickets (2026)

The paid path is GH₵150 per person. A public cart may mix a buyer's own seat, a named gift, an organizer-managed community seat, and a buyer-distributed private claim. A named gift is bound to its recipient email; community claims require the claimant to supply their own details. The managed community pool reserves funded seats until an authorized organizer assigns them. Sponsorship allocations are created in EMS, outside public checkout. The current EMS sponsor action reserves capacity only; it does not issue QR codes or send sponsor email. Historical buyer-managed public orders retain their existing management actions. Social badges are shareable artwork and never contain admission QR codes.

The organizer's 2026 pricing panel and new test checkouts show only the individual GH₵150 ticket. The three/five-seat columns and historical orders remain in storage for compatibility; they are not new products. New 2026 price edits and public buyer-managed allocation requests are rejected by the API.

The pricing-reconciliation migration `20261021120000_devcon26_ticket_price_reconciliation.sql` changes the 2026 stored regular price from GH₵199.99 to GH₵150 and the legacy three/five-seat totals to GH₵450/GH₵750 only when no checkout order of any status exists and the flexible checkout remains at `foundation`. It also changes future row defaults. The existing test quote and coupon functions already read these stored prices, so existing test sessions retain their original snapshots while future quotes use the corrected amounts. It fails on an unexpected price or active state and does not open checkout. Apply and verify this migration before enabling the website's flexible checkout; applying code alone leaves the public catalog on the stored old price.

Paystack is the only current payment provider, so the website selects it automatically. The API returns an explicit provider catalog for adding a choice later. The price and quantity are revalidated by EMS before initializing payment. There is no arbitrary buyer quantity cap, but a single Paystack payment cannot exceed its provider amount ceiling or the current capacity. A larger purchase requires additional orders. Payment verification, ticket issuance, recipient claims, and email queueing occur on the server; checkout and claim URLs alone do not prove admission.

Registration → Community seats gives Owners a purchase-grouped table of already-paid organizer-managed places, with the supporter name/email, community-seat count, assignment progress, and separate Live/Test view filters (Live by default). Completed purchases remain visible; cancelled seats are counted separately from active assignment progress. Each purchase opens a right drawer listing individual community seats; on mobile the table becomes stacked cards and the drawer fills the viewport. Only the drawer body scrolls; its header and Close control remain fixed, and document/body scrolling is restored on dismissal. Mixed-order gift/self seats are excluded from the response. The read-only endpoint pages 25 parent orders at a time and returns no QR or capability tokens. No database migration is required. An Owner supplies the recipient's name and email, reviews the irreversible assignment, and queues that person's admission message. This action is edition-scoped and idempotent; it cannot reassign an issued or checked-in ticket. Other ticketing managers cannot see or use this queue.

Apply these forward migrations in order before any paid-flow activation:

1. `20261020100000_annual_conference_flexible_ticket_allocation_foundation.sql`
2. `20261020110000_annual_conference_flexible_ticket_lifecycle.sql`
3. `20261020120000_devcon26_test_checkout_preview_email_authorization.sql`
4. `20261020140000_annual_conference_closed_price_setup.sql` (required to configure the GH₵150 sandbox price while free registration stays closed)

**Historical flag-gated paid bridge:** The following deployment switches describe the pre-managed flow; new paid initialization now uses the managed contract above, and the two legacy paid initialize endpoints return HTTP 410.

The schema starts with `flexible_checkout_state='foundation'`; it does not open sales. The Worker additionally requires `DEVCON26_FLEXIBLE_CHECKOUT_ENABLED=true`, existing live Paystack and admission-email readiness, the public checkout origin configuration, and Owner-controlled paid/open ticketing settings. The separate `DEVCON26_FLEXIBLE_TICKET_ACCESS_ENABLED=true` switch keeps already-paid claim and management links usable even if sales are paused; it still requires an exact allowed website origin. Do not switch to `public` until the full claim, organizer assignment, email, refund, preview, and check-in journeys have been reviewed against the deployed revision. A refund request is an operational record, not money returned; provider refund verification is required before any final cancellation is reported as reimbursed.

**Historical feature preview configuration:** For feature-branch previews, the separate test-checkout path may email entered tester addresses only with an exact preview origin, Turnstile action/hostname, enabled preview-email flags, verified Paystack test payment, recipient screening, and distributed rate limits. The message is marked as a test and contains no seat or QR. The current website branch origin `https://feature-devcon26-flexible-ticket-checkout-devcongress-website.admins-a7d.workers.dev` must be on both the test-checkout and preview-email origin allowlists, and its hostname must be permitted by the matching Turnstile widget. The GH₵150 test catalog may open with the shared conference still free/closed; live sales remain separately gated. Neither preview email nor local migration tests authorize production ticket sales.

## Organizer workflow

- Annual Conference → Registration has Summary, Guests, Form & capacity, Emails, and Blasts tabs. Guests combines confirmed, waitlisted, and cancelled registrations with admission actions and optional camera scanning in one list. Manager registrations are linked to admissions strictly by ticket identity; unmatched paid/bearer tickets remain visible. One normalized email owns at most one active registration per edition; cancelled history is retained. Duplicate requests neither rename nor resend. Cancelled registrations cannot self-reactivate.
- Registration managers can change venue capacity in Registration using the existing ticketing-capacity endpoint and validation. Venue capacity includes confirmed free places, live paid orders, live active holds, and sponsor allocations; Paystack test orders are excluded. Raising capacity or cancelling a registration promotes available waitlisted places atomically. Checked-in registrations cannot be cancelled.
- Orders opens on **Paid orders** (live payments, including those with refund activity). **Checkout attempts** shows live checkouts without confirmed payment, their quoted amounts and when they started. **Test orders** keeps simulated activity separate. Each view has its own paginated results. The latest order email is a delivery status, not proof of payment or attendance. Attendance belongs in Registration → Guests.
- An Owner explicitly chooses free/paid and draft/open/closed. Resolve the waitlist and active holds before switching to paid. Only Regular intake is allowed. Managed payments keep their stored mode after a settings change. Unfulfillable late live payments require refund review; expired test payments fail without live-refund evidence.
- Each attendee update is a new draft with a frozen confirmed audience. Review message and count before queueing. Waitlisted, cancelled, and known suppressed recipients are excluded. These are operational conference notices, not unrelated marketing.

## Cancelled registration recovery

Owners can choose **Recover registration** on a cancelled guest and confirm **Recover and queue email**. Recovery creates a new linked registration from the saved name/email, gives older waitlisted guests priority, and queues a fresh admission QR or waitlist notice. It never reuses the cancelled ticket or retries its terminal email. Repeated requests for the same source return the existing recovery without another email; if that newer registration is cancelled, recover that newer row explicitly.

Apply `20261016190000_cancelled_registration_recovery.sql` before deploying recovery. It replaces all-history email uniqueness with active-email uniqueness, retains same-edition recovery links, and grants the recovery RPC only to the service role. The API additionally requires Owner access, registration management capability, and explicit confirmation. Free intake must be open. Testing restrictions still apply; testing records cannot be recovered after testing is disabled.

Public resubmissions still cannot reactivate any existing email. The generic receipt says **Request received**, explains that duplicates do not queue another email and cancelled registrations stay cancelled, and directs the attendee to contact the team. It reveals neither registration status nor inbox delivery.

## Free-registration shared-database rehearsal

### Email activity and safe retry

Registration → Guests exposes a manager-only Email status action. Its contextual right drawer shows that registration's admission/waitlist email records, attempt count, queue/provider-acceptance/delivery timestamps, and errors. Registration → Emails retains the edition-wide list with exact, case-insensitive recipient search and sender readiness. These responses never include QR payloads or private claim capabilities. Provider acceptance is not inbox delivery.

Retry requires inline confirmation and only applies to definite pre-acceptance failures below the attempt limit. Cancelled or superseded messages are terminal and cannot be revived. Apply `20261016173000_registration_email_terminal_retry_guard.sql` before delivering this change; it is a forward function-only migration and does not send mail. Accepted/delivered messages are not offered a duplicate-send action. Separate social-card delivery is not yet included in this activity drawer.

Apply `20261016140000_annual_conference_registration_testing.sql` after the four registration migrations. It does not enable testing or open registration. In Registration, an Owner can save **Testing settings**, enable **Restrict to approved testers**, and add exact email addresses (up to 200). An empty enabled list blocks everyone. Changes require a confirmation modal and take effect without redeploying.

This uses existing records, real capacity, waitlisting, and valid admission QR codes. Testing registrations are marked internally; the public form keeps normal wording. Turning testing off does not delete records, release places, or revoke QR codes. Plan cleanup separately before launch. Removed tester addresses remain blocked for testing-record email even after testing is disabled; messages already in flight or sent cannot be recalled.

For local end-to-end testing, run EMS with `pnpm dev` on localhost:5173 and the website dev server on localhost:4321. The website defaults registration and social-card API requests to local EMS in development; an explicit API-base environment override still wins. Configure the normal email sender settings locally. Open free registration and enable the tester list in EMS. Only a development EMS runtime receiving a loopback URL and Origin can use the no-Turnstile registration path, and the database independently requires enabled testing and an approved address. Hosted previews still require real Turnstile.

After registering an approved address, use **Process queued emails** in local EMS and confirm the real send. The bounded batch processes admission, social-card, and attendee-update queues, with recipient checks before provider calls. Provider acceptance is not inbox delivery. Hosted workers sharing the database may also process eligible queues. Verify inbox receipt, social-card creation, waitlist promotion, and volunteer QR check-in separately; do not claim camera or delivery verification from automated tests.

## Entrance volunteers

Grant an active volunteer `ticketing.check_in` for the relevant edition in conference access management. Registration is their only conference navigation target and opens Guests on the minimal `/check-in` route, without management tabs, registration emails, or cancellation actions. Managers visiting that old route redirect to `/registrations?section=guests`. The shared Guests component loads the edition’s issued and checked-in tickets into a complete, paged name-only roster; volunteers can search names, filter by first letter, and confirm an issued named ticket without starting the camera. An unnamed bearer ticket is QR-only because the manual admission RPC requires a name. The optional QR scanner requests camera access only after the volunteer opens it; native detection falls back to bundled jsQR. Exact email lookup remains server-side and does not return attendee email addresses. Do not admit someone while an error or pending state is shown. An already-checked-in result means do not admit again.

Annual Conference check-in opens at 00:00 Africa/Accra on the edition’s conference date. Organizers and volunteers can browse and search the guest list beforehand. Named admission, scanning and pasted admission links stay disabled until opening; both admission API routes enforce the same rule. If the edition has no valid date, check-in stays closed.

The admission code is private and single-use. Social cards are public-facing artwork, never admission credentials. Multiple volunteers share database-atomic admission status. Internet access and HTTPS are required for real camera check-in. Device-camera testing remains a rollout acceptance check.

## Deployment prerequisites

Apply, through a separately approved rollout, in order:

1. `20261016100000_annual_conference_free_registration.sql`
2. `20261016110000_annual_conference_volunteer_check_in.sql`
3. `20261016120000_annual_conference_attendee_updates.sql`
4. `20261016130000_annual_conference_registration_payment_capacity.sql`

No capacity is reset and free intake is not opened automatically. The payment-confirmation and check-in function contracts intentionally supersede older definitions in the verification manifest. Run offline verification, then the read-only live migration gate against the committed revision before EMS delivery. Do not replay historical migrations wholesale.

Configure verified senders and reply-to: `DEVCON26_ADMISSION_EMAIL_FROM`, `DEVCON26_ADMISSION_EMAIL_REPLY_TO`, `RESEND_API_KEY`; only then set `DEVCON26_ADMISSION_EMAILS_ENABLED=true`. Separate social-card delivery uses existing `DEVCON26_SOCIAL_CARD_*` settings. Annual attendee updates share `DEVCON26_ADMISSION_EMAILS_ENABLED=true` and read quota visibility through `RESEND_BROADCASTS_API_KEY` (or the main key) with fallback to recorded delivery health. Existing daily/monthly quota and transactional-reserve settings apply. Configure signed Resend webhooks for delivery, bounce, and complaint events.

The existing scheduler’s fifteenth slot drains a bounded admission batch and then updates. This is not immediate inbox delivery. Acceptance is not delivery; the current recovery policy preserves the original idempotency window and requires reconciliation after 23 hours. Do not blindly retry or mint another QR after an ambiguous send. Protected ticket-delivery APIs remain available to existing integrations; update counts are visible in Registration.

Allow the website origin in `PUBLIC_API_CORS_ORIGINS` and its host in the Turnstile widget. The website uses the existing `cfp_submission` action and new `conference_registration` action. Annual CFP must be open in EMS. Test preview origins and Turnstile configuration separately; do not weaken production verification for localhost.

## Verification

The exact website branch preview origin `https://feature-devcon26-public-checkout-devcongress-website.admins-a7d.workers.dev` is allowed on the DevCon26 registration GET/POST endpoint and the DevCon26 annual CFP route. Registration and CFP Turnstile checks accept that hostname only for their respective 2026 flows; neither origin is added to general public or organizer CORS. The widget administrator must separately allow that hostname in Cloudflare Turnstile. This does not open registration or CFP, or enable email delivery. Preview registrations and proposals use the configured EMS database, not an isolated sandbox. Deploy the EMS change before testing the hosted preview.

`scripts/test-conference-registration.mjs` is restricted to a disposable local PostgreSQL socket/database. It exercises real migrations, capacity contention, normalized duplicates, cancellation/promotion, concurrent scanning, private grants, reviewed update snapshots, immutable retry payloads, suppression, and late-payment refunds. Vitest covers public/admin access and admission sender behavior without sending email. A production migration or real attendee email is never part of automated local verification.

## Full-flow Paystack preview testing (2026-10-21)

**Historical preview implementation:** The following flags, build instructions, origin-specific leasing, and minute relay describe the earlier complete-test deployment. They are retained for historical configuration and callbacks. New managed checkout uses the runtime EMS mode, strict separate keys, ordinary shared scheduler, and rollout rules above; it does not require the preview build flag or relay. ADR-120 supersedes the earlier paid-mode selection and cleanup requirements.

The separately enabled `/api/public/annual-conference/2026/complete-test-checkout`
path uses Paystack test payments with the real flexible-cart issuance, private
claims, admission email, and social-card delivery queues. The live checkout key
and domain checks remain unchanged. Preview configuration requires
`DEVCON26_COMPLETE_TEST_ENABLED=true`, one exact
`DEVCON26_COMPLETE_TEST_ORIGIN` on the feature preview hostname, and a test key in
`PAYSTACK_TEST_SECRET_KEY` (or the existing `PAYSTACK_SECRET_KEY` only if it is a
test key). `TURNSTILE_SECRET_KEY` is mandatory; the website widget must permit the exact preview hostname. No secret is exposed to the website. Build the preview with
`PUBLIC_DEVCON26_COMPLETE_TEST=true`; omit it for the production website.

Apply the reviewed `20261021150000_complete_test_ticket_checkout.sql` before
backend deployment. It adds permanent test provenance, internal-only lifecycle
activation, domain/recipient guards, test-aware email leases and a test badge
marker, and a database guard blocking public launch while any test orders remain. It does not enable tester settings, public sales, send email, delete
records, or change historical payment modes. Its catalog contract supersedes the
price-reconciliation contract's `foundation` state assertion with `internal`.

Owner-managed Registration testing must be enabled and include every buyer,
gift recipient, and later community claimant. Both admission and social-card
senders must be configured. Test tickets use shared capacity until an explicitly
authorized cleanup; orders display TEST PAYMENT and simulated amounts (GH₵0 charged). The database rejects activation of `public` checkout while any test orders remain, including expired or cancelled orders. A separately reviewed cleanup must remove their dependent artifacts before live launch. Test QR codes cannot be checked
in, test refunds cannot enter the live refund workflow, and test badges cannot be
published publicly. Badge downloads visibly carry TEST. Email subjects/bodies
identify testing without live admission promises. Test QR PNGs carry TEST ONLY / NOT VALID FOR ADMISSION bands outside the scannable QR area. Private management, claim, and badge links return to the
order's immutable preview origin. Disabling testing or removing a recipient
holds further test delivery. The existing scheduler drains the queues; queued,
provider-accepted, delivered, and inbox receipt remain separate evidence.

Set the Paystack test webhook to the separately signed
`/api/webhooks/paystack/devcon26-complete-test` endpoint. Browser return also
verifies payments; both paths use the same provider event identifier for
idempotency. Keep the complete-test flag disabled until the migration, schema
gate, tester list, exact origin and senders have been verified. Before launch,
disable the test endpoint and review an explicit cleanup of test orders and
their dependent tickets, cards, claims and outboxes. No automatic purge is part
of this change. Existing test admission QR codes remain unusable at the event.

Complete-test initialization requires a single-use Turnstile token bound to `devcon26_complete_test_checkout` and the exact preview hostname. Existing durable rate limits cap attempts at 20 per IP per 5 minutes, 100 per IP per day, 50 per distinct approved buyer/gift recipient per day, and 500 shared per day. Tester membership is checked before daily budgets are consumed; database checks remain authoritative.

### Preview-only delivery scope

The follow-up `20261021160000_preview_only_ticket_email_leasing.sql` adds two
service-only claim functions scoped to allowed test orders and their exact
preview origin. Terminal retry updates and leases exclude all unrelated mail.
When complete-test configuration validates, senders use these functions and the
admission retry route skips attendee updates. Invalid enabled preview configuration
fails closed instead of falling back to generic queues. Apply only after review.

The feature website must permit the exact EMS preview backend in its build-time
CSP. The additional connect source is included only when both the complete-test
flag and exact backend build variable match; ordinary website builds stay unchanged.

The separate `tools/complete-test-email-relay` Worker runs once per minute and
has no public HTTP endpoint. It first confirms the fixed preview catalog is in
test mode, then invokes the preview admission and social-card retry endpoints
independently using `SLACK_EVENTS_RETRY_SECRET`. Redirects are rejected, requests
have deadlines, and errors do not log authentication values or provider bodies.
Its configuration is separate from the main Worker; committing it does not
change the production schedule. It must not be repointed at production.

Both reviewed migrations were applied separately by the user before this PR.
Publishing the branch does not apply SQL, clean test records, send historical
queued messages, or deploy either Worker. Full payment-to-inbox acceptance
remains pending user testing; disposable PostgreSQL and unit checks verify the
transactional and queue-isolation invariants without exercising live delivery.

Verified complete-test returns include a separate buyer badge grant only for the self allocation. Its signed seat scope prevents editing gifted seats, and preview buyer routes recheck paid/test/origin provenance and testing enablement. The relay checks dispatcher result counts as well as HTTP status; HTTP 200 with missing configuration or failed deliveries is not treated as success.

The preview ticket QR email includes event date/venue and a separate seat-scoped badge grant valid for 30 days; this does not depend on the raw capability scrubbed after the standalone badge email is accepted. The existing personal badge link remains valid. `20261023001000_preview_admission_email_finalization.sql` adds a preview-only finalizer with integer retry intervals and claim-token ownership, leaving the production function untouched. Application is a separate user-reviewed operation.


### Combined preview ticket email (v2)

New preview holds use `create_complete_test_hold_v2` after applying `20261023010000_preview_combined_ticket_email.sql`. The immutable order opt-in is test-only. Applying the migration alone does not activate this path; the updated preview Worker must create new orders through the v2 RPC. Existing request keys are not upgraded.

For a self ticket, first issuance atomically merges purchaser management access into the ticket email and includes a seat-scoped badge link. The QR is a branded PDF attachment, not an inline image. Separate EMS receipt and first-issue badge messages are not queued. Paystack owns payment receipts. Gift-only purchasers still receive management access, gift recipients receive claim invitations, and claimed gifts receive their own PDF/badge email without purchaser management access. Explicit later badge email inserts are not suppressed.

Existing rows, prior accepted provider payloads, live orders, and unrelated queued badge mail are unchanged. The sender freezes HTML, text, and PDF bytes under the existing idempotency key before delivery. Old preview and live email rendering remains unchanged until a separately reviewed rollout. Custom email fonts have system fallbacks; actual mail clients may override dark-mode CSS.

Preview paid verification and signed payment webhooks start a bounded admission outbox drain using Worker waitUntil. The minute relay remains the retry fallback and rejects redirects without forwarding credentials. Registration email Details opens a right drawer rather than expanding the list.

### Preview tickets and venue inventory

After applying `20261024140000_test_orders_outside_venue_inventory.sql`, paid and pending Paystack test orders do not reserve venue seats. The organizer totals, capacity changes, sponsor reservations and checkout checks use live orders, sponsor allocations and confirmed registrations. Existing test QR tickets, badge links and payment history remain intact. Test holds are inserted with test provenance atomically through a private helper, and may complete when live capacity is full. Public RPC signatures and test recipient/domain/admission restrictions are preserved. The separate live-launch cleanup guard remains in place; retaining test tickets does not authorize opening public sales.

Run `scripts/test-preview-inventory-postgres.mjs` only with the disposable local PostgreSQL fixture socket and database required by its imported harness. It checks record preservation, live capacity boundaries, full-capacity test payment, cross-mode replay rejection and the migration catalog.

## Checkout failure recovery (2026-10-30)

Admission delivery uses a database-backed singleton lease and 500 ms send slots. HTTP 429 extends a shared cooldown using Retry-After. Frozen provider payloads and stable idempotency keys are reused on transient or uncertain failures for 23 hours after the first attempt. After that boundary, delivery requires operator reconciliation; normal Retry is disabled and the frozen payload is retained. Existing terminal deliveries are not automatically revived or resent. Review retained payloads through restricted operations and remove sensitive content once reconciliation is complete; this change does not add an automatic retention purge for review-required rows.

With the default queue owner, every five minutes the Worker queues one admission recovery and one payment reconciliation job through the existing EVENT_BLAST_PREPARATION_QUEUE. It probes for due payment diagnostics every five scheduled minutes and queues a job only when due. PostgreSQL ownership moves only admission recovery to the standalone process described below. Jobs handle at most three emails or eight payment checks, with no more than four simultaneous payment checks. A productive, failure-free email batch or a full, failure-free payment batch may enqueue a short-delayed continuation, bounded to three batches per seed. Empty, leased, throttled, or failed batches wait for a later schedule, as do payment batches that claim fewer than eight attempts. The queue shares its single consumer concurrency with event blasts, so these are work bounds, not a throughput guarantee. Queue failure remains recoverable through the next cron and expiring database claims. Attendee-update retries retain a separate internal route and their previous rotated schedule.

The canonical EMS Worker sets `MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED=true` in `wrangler.toml`. Leave it unset on preview deployments that share the database. Only in-process requests from the queue consumer can run these jobs, and the existing scheduler secret is still required. A public request to a preview version cannot trigger them even if it inherits the canonical settings. This lets the canonical Worker reconcile managed purchases and drain their admission emails even while legacy complete-test checkout remains enabled. The historical preview email relay keeps its separate, origin-scoped retry endpoint.

A signed managed Paystack charge is acknowledged with HTTP 200 after server-side verification and database confirmation, including a duplicate or a recorded late-payment outcome. Unresolved verification and persistence failures return 503 so Paystack can retry. If the webhook never arrives and the buyer never returns to the website, the scheduled job verifies the original reference directly with Paystack. A verified purchase within its hold uses the same transaction to issue tickets and queue the buyer email. A later webhook for the same charge does not issue them again. Cloudflare logs `managed_payment_recovery` with counts of checked, resolved, and failed attempts when a batch has work.

Payment reconciliation checks stored provider references for up to 48 hours, including expired holds. It does not extend the 15-minute seat hold or bypass capacity accounting. Late successful payments can require a refund; recovery logs that outcome without automatically refunding or issuing an unsafe ticket. Definite initialization rejection permits retry only for the narrow validated provider error set. Timeouts and ambiguous responses retain the initialization claim and reference to avoid a second payment session.

Checkout initialization and verification allow a higher shared-IP ceiling (1,200 per five minutes). Initialization also has a ten-per-buyer limit per five minutes, alongside the existing daily recipient limit; authenticated order verification is limited to twenty per five minutes. These controls do not establish hosted capacity.

Apply and verify the forward migration before deployment. Local verification uses `scripts/test-checkout-recovery-postgres.mjs` against a disposable database; never target production for failure tests.


## Ticket purchase sharing

Live Paystack payment, incomplete checkout and refund events can trigger privacy-limited Telegram alerts to a configured organizer chat. The outbox, activation settings and reconciliation policy are documented in [ticket purchase notifications](./ticket-purchase-notifications-draft.md); provider delivery does not affect checkout readiness or fulfillment.

For DevCon26, the ticketing overview can prepare a reusable purchase short link and download its QR. Present Forms includes an optional **DevCon26 ticket purchase** tile using the same canonical destination and edition. Existing default tiles and the three-tile display limit remain unchanged. No link is created merely by opening the ticketing overview.

The QR encodes the short URL. The short-link service redirects the exact `/devcon26/checkout` destination to `https://devcongress.org/devcon26/checkout`; other destinations retain the configured EMS origin. Checkout availability and Testing/Live restrictions remain enforced by the existing checkout. Future conference years are not advertised until their checkout exists.

Rollout requires `20261031093000_ticket_purchase_short_link_enum.sql`, followed in a separate transaction by `20261031093100_ticket_purchase_short_link_support.sql`, then verified EMS and short-link service deployments. No website change is required for the existing checkout route. Preparing or presenting links still requires the existing organizer authorization.

### Paystack observations in Ticketing

Organizer ticket orders show the latest verified Paystack status and an allowlisted reason separately from the EMS order and hold state. A failed verification retains the last valid result and is marked unavailable; initialization rejection or uncertainty is shown separately. Visible attempt and test-order pages refresh stored observations periodically without contacting Paystack. A ticketing manager can explicitly check a stored order attempt in the drawer; the rate-limited, audited check uses the original payment mode and reference and updates only the safe observation. If the server lacks the key for the stored live or test mode, the manual check reports that status checks are not configured and preserves the last result. Provider success does not establish EMS fulfillment. The canonical Worker probes for due unresolved Paystack attempts every five scheduled minutes (288 probes per day) and queues diagnostics only when eligible, including older expired holds. A newly due attempt can wait up to five minutes for the next probe. The probe can seed again before a consumer claims work; database leases prevent duplicate claims. A leased batch checks at most eight, four concurrently; terminal outcomes stop diagnostics, and pending or unavailable results retry after 1, 5, 15, and 60 minutes, then daily. Recent observations defer the next check. The job neither confirms payments nor sends email; the separate fulfillment recovery retains its existing 48-hour window. Apply and verify `20261109140000_unresolved_payment_diagnostics.sql` and `20261111120000_payment_diagnostics_due.sql` before enabling the matching Worker. These diagnostics do not alter the 15-minute hold, payment fulfillment, late-payment handling, or the public checkout response.

## Standalone admission recovery (2026-11-10)

A standalone Bun process can own background admission recovery using a verified direct PostgreSQL connection. With `ADMISSION_RECOVERY_OWNER=postgres`, the Worker stops seeding admission recovery and drains old admission queue messages; payment recovery, diagnostics, and broadcasts remain on their existing queue paths. The immediate event-triggered email attempt is unchanged. The runner uses the same admission claim and dispatch lease as the Worker, including queued first attempts left by a bounded immediate batch, failed retries, and expired claims. Its due-time query considers the dispatch lease and provider cooldown; an idle process polls periodically. Deployment and configuration instructions are in the runner documentation.

A definite provider rejection is parked under Needs review with a generic message. After fixing its cause, a ticketing manager can explicitly retry within the original 23-hour idempotency window; the original frozen request and key are retained. Ambiguous responses, network errors, timeouts, rate limits, and concurrent idempotency conflicts retain automatic retry behavior. Cancellation and supersession still prevent retry. Apply and verify the forward migration before enabling the owner switch; validation against staging does not establish production readiness.


Annual Conference registration uses reviewed, code-owned logical gates over explicit edition/member leaf grants. The database stores each grant's enabled state and provenance; it does not store arbitrary expressions. Gates support nonempty AND/OR groups and no NOT. The server authorizes requests and sensitive ticket details; client visibility only guides navigation.
