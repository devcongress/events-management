# Architectural Decisions

## ADR-127: Keep the editable starting count separate from net ticket purchases

**Date:** 2026-11-10

**Decision:** Store an Owner-editable starting count per edition and default to 20. The public total adds the starting count to the existing net live paid quantity. Writes use the settings version so a stale edit cannot overwrite a newer one.

**Why:** Organizers can adjust the public display while payments and refunds remain authoritative for the purchased portion. A separate read RPC preserves compatibility with older EMS instances during rollout, and the website keeps its existing public response shape.

## ADR-126: Grant restricted access by conference edition and workspace

**Date:** 2026-11-08

**Decision:** A Restricted member has no inherited workspace access. Only explicitly allowed Annual Conference routes admit this role. Existing edition grants define what each person can do, and the server checks them on every protected request. Ticketing, Registration, and Check-in have independent grants. View permissions do not authorize writes, and management includes viewing only its own workspace. Existing Organizer and Volunteer behavior continues.

**Why:** Hiding a navigation item cannot constrain an Organizer’s API permissions. A distinct role and explicit route admission keep unassigned editions and unrelated EMS areas private. The database clears old grants when role or status changes cross the restricted membership boundary.

## ADR-125: Keep the public attendance counter separate from admissions

**Date:** 2026-11-06

**Decision:** EMS owns the DevCon26 attendance display and its source. The estimate derives from the saved publication time, uses a fixed two-day cadence, and freezes at the start of the event date in Accra. An Owner can permanently switch the display to actual attendance, which is recomputed from current records. The public contract exposes only the aggregate and its source.

**Why:** Deriving the estimate avoids a scheduled write and keeps both sites on the same value. Keeping the display separate from registration and ticketing protects capacity, payment, and check-in state from promotional changes.

## ADR-124: Buyer-paid managed checkout fees are immutable order quotes

**Date:** 2026-10-30

**Decision:** New EMS-managed orders retain the ticket subtotal in `amount_minor` and store a separate rate, policy, processing-fee, and gross-total quote.

**Why:** Payment verification and failed-hold refunds must not depend on a later settings change, while historic merchant-absorbed orders must keep their original contract.

## ADR-111: Validate and replay volunteer outcome batches in bounded database calls

**Date:** 2026-10-19

**Decision:** The outcome sender validates the entire claimed batch, including the current decision/version of every recipient, with one service-role-only database function before contacting Resend. After provider acceptance and atomic ID mapping, it replays journaled provider events with one batch-scoped function. A validation request error finalizes the claim without a provider call; retries retain the original frozen payload and idempotency key.

**Why:** Per-recipient validation and replay consumed the Cloudflare Worker's outbound-request budget for a 32-recipient legacy batch before Resend received it. Bounded batch calls preserve whole-batch safety while keeping request count independent of batch size.

**Rollout:** Apply and verify `20261019080000_volunteer_outcome_batch_validation.sql` before deploying the sender. Existing singleton and legacy batch identities, 54-per-day claim cap, reserve, four-attempt limit, and 23-hour idempotency window remain in force.

---

## ADR-110: Keep annual registration independent of payments and monthly meetups

**Date:** 2026-10-16

**Decision:** Annual registrations have their own edition-scoped identity and FIFO queue, while confirmed registrations issue existing admission tickets and separate social-card capabilities. The settings row serializes capacity decisions across free registrations, paid holds, and sponsor allocations. Existing paid history is retained; a mode switch does not fabricate payments or reset capacity. New paid intake permits only one Regular ticket.

**Delivery:** Repeated annual operational updates use separate reviewed audience snapshots and a bounded outbox, not a synthetic monthly meetup. The sender checks provider quota and protects transactional capacity. Bounces/complaints suppress future annual updates. Raw admission capabilities are scrubbed after provider acceptance or terminal retry expiry. Failed ambiguous deliveries require operator reconciliation, not blind reissue.

**Access:** `ticketing.check_in` is edition-specific and delegable to volunteers; it does not grant financial, registration-management, or blast access. Check-in is online and atomic across volunteers. Manual lookup requires an explicit admission confirmation.

**Rollout:** Four forward migrations must precede server deployment. Existing editions remain paid until an Owner opens free registration; email senders remain off until configured. This separates implementation from live database changes and communications.

---

## ADR-109: Isolate sandbox confirmation delivery from admission emails

**Date:** 2026-10-13

**Decision:** A first transition to verified queues a private sandbox-only TEST confirmation atomically. A separately gated scheduler drains only exact approved purchaser addresses while sandbox checkout uses test credentials. Each message freezes its entire provider payload and idempotency key, uses claim-token leases, and stops after five attempts or one hour from its first attempt. Existing verified sessions are not backfilled.

**Why:** A Paystack sandbox receipt does not prove EMS email delivery. Testing that integration must not issue real admission credentials, persist sandbox cards, expose a capability link, or send to arbitrary public visitors. Keeping provider acceptance separate from local acknowledgement prevents unsafe retries after partial failures.

**Tradeoffs:** Emails are confirmations, not live ticket/card-flow replicas. A suppressed recipient cannot be reactivated by merely changing the allowlist. Expired or exhausted rows require investigation; there is deliberately no automatic replay or resend UI. Provider acceptance does not establish inbox delivery.

---

## ADR-108: Freeze volunteer outcome sends as deterministic provider batches

**Date:** 2026-10-11

**Decision:** Confirmed volunteer outcome snapshots are partitioned in frozen recipient order into durable batches of 50. Each batch owns one Resend idempotency key, while every recipient retains its own frozen payload and ordered provider-ID mapping. A claim and retry always operate on the complete batch; a response is accepted only when it has exactly one unique provider ID for each frozen recipient.

**Why:** Per-recipient sends leave the scheduler needlessly slow and make ambiguous multi-send outcomes unsafe to recover. Durable batch membership makes retries deterministic without giving a partially acknowledged response permission to resend only selected recipients.

**Tradeoffs:** One ambiguous recipient blocks the whole batch until Resend can safely replay the exact request or an Owner investigates. The default size is deliberately 50, below Resend's 100-email cap, to bound recovery scope and leave room for future provider constraints.

---

## ADR-107: Issue independently scanable bearer seats to the purchasing contact

**Date:** 2026-10-11

**Decision:** A verified paid conference order creates one issued bearer ticket per seat, each with a unique hash-only QR capability. The purchasing contact receives a single ticket bundle and may distribute the tickets. Seat holders do not need to be named in EMS and may arrive independently. The transactional sender retains raw capabilities only until provider acceptance; it then removes them. Check-in atomically consumes an issued bearer ticket and returns a neutral invalid result for unknown or stale capabilities.

**Why:** Requiring a group purchaser to collect attendee names and emails creates friction without improving door operations. Per-seat bearer credentials solve independent arrivals while retaining a bounded, auditable admission state.

**Tradeoffs:** Bearer tickets are transferable until scanned, so reissue/revocation needs a separately designed owner action. The Ticketing workspace never reveals QR values or hashes. Initial access remains Owner-only; delegated gate-staff access and a camera scanner require distinct authorization and device UX work.

---

## ADR-106: Generate test coupon codes at the server-owned creation boundary

**Date:** 2026-10-10

**Decision:** Accept only Owner-defined coupon terms and generate an 80-bit cryptographic code in the server adapter when creation is submitted. Reuse the existing service-only SQL RPC and its unique-code constraint, retrying only unique violations with at most four fresh candidates. Return the stored ID/code to the Owner interface and keep codes out of audit metadata.

**Why:** Organizers should configure a discount rather than invent and check codes. Server generation prevents caller-controlled or predictable codes while preserving the existing immutable database contract without another migration.

**Tradeoffs:** Existing manually created coupons remain usable, but the Owner creation API no longer accepts a code field. Non-unique and transport failures are not retried automatically because the write outcome may be ambiguous. This remains a sandbox feature, not a live discount or admission-ticket model.

---

## ADR-105: Verify migration readiness at delivery without running migrations

**Date:** 2026-10-10

**Decision:** Use a reviewed typed schema contract and frozen legacy SQL inventory for pre-push, feature-this, CI, and manual Worker deployment checks. Query only PostgreSQL catalogs in an explicit read-only transaction. PR CI validates inventory/contracts offline; a trusted-main/manual workflow uses a dedicated schema-audit credential. Preserve inherited Git hooks and verify committed push inputs rather than dirty worktree replacements.

**Why:** Missing migration history and manually applied partial changes make ledger-only checks insufficient. Blindly replaying SQL risks overwriting hosted fixes or triggering data changes. A failing delivery check catches missing or changed required schema without adding an EMS screen or a migration runner.

**Tradeoffs:** Six current migrations have explicit catalog verification; 92 historical files remain unproved legacy inventory. Arbitrary backfills require separately reviewed typed invariants. Main-push verification is post-merge, and independent Cloudflare deployments must explicitly depend on the gate before they are protected. Environment provisioning, database rollout, and migration-history reconciliation remain separate authorized operations.

---

## ADR-104: Keep coupon reservations and purchaser tracking inside test checkout

**Date:** 2026-10-10
**Decision:** Add coupon codes, immutable pricing/buyer snapshots, expiring claims, and private Owner checkout activity only to the existing DevCon26 sandbox. Quotes remain read-only. Initialization serializes retry keys and locks coupon before session/claim, so completed plus active reservations cannot exceed the code limit. Verified provider success completes once; late exhausted allowance or money mismatch becomes a durable `refund_required` test exception.
**Why:** Public coupon feedback and actual purchaser tracking can be validated without creating live admission orders, reducing conference seat inventory, or confusing test results with financial revenue. The actual buyer is stored privately while the provider continues using the controlled test inbox.
**Tradeoffs:** Percentage discounts floor to a whole pesewa; code terms cannot be edited or deleted after creation. The new purchaser-required RPC and website form require a coordinated migration/backend/website release with test checkout disabled during rollout. A later live coupon feature must establish its own order, capacity, refund, payment, and delivery contract rather than activating this sandbox by changing credentials.
**Verification:** Focused application checks and an isolated PostgreSQL regression script cover concurrency, replay, expiration, immutable terms, privilege boundaries, backfill, and payment exceptions. No hosted database or provider operation is part of this implementation.

---

## ADR-103: Scope sandbox preview access and payment returns by exact origin

**Date:** 2026-10-07

**Decision:** Add an optional `DEVCON26_TEST_CHECKOUT_ORIGINS` allowlist solely to the independently gated sandbox's catalog, initialization, and verification routes. Preserve the main website as the default sandbox origin. Require exact canonical HTTPS preview origins, fail closed for malformed lists, and derive the server-owned payment callback from the validated request origin. Namespace initialization UUIDs with a SHA-256-derived UUIDv8 per origin before using the existing sandbox persistence commands.

**Reason:** The production EMS configuration correctly rejects website preview CORS and previously required every sandbox initialization to use the main website origin. Broadening general CORS or repointing the shared website origin would affect unrelated public routes, organizer access, and email links. A retry key reused across approved previews must not reuse a hosted URL with the other preview's callback.

**Trade-offs:** A new commit preview requires explicit allowlist configuration, while the stable branch preview can be reused across builds. Older in-memory retry keys start a new isolated test session after this rollout; durable provider references and signed webhook verification remain compatible. This change has no live inventory, ticket, finance, email, or settlement effects, and a live merchant key still disables the sandbox rather than opening sales.

## ADR-102: Isolate public payment testing from admission ticketing

**Date:** 2026-10-07

**Decision:** The public website starts and verifies Paystack test transactions through narrowly public EMS APIs, without organizer login. Persist sandbox sessions and provider-event deduplication in new service-role-only tables with no relationship to the live conference ticketing domain. Require an independent test switch, an `sk_test_` secret, a controlled buyer inbox, and a validated public-site return origin. Use a fixed server-owned test catalog and verify the provider's test domain, reference, amount, and GHS currency before reporting success.

**Reason:** The existing payment-confirmation command issues admission tickets, consumes inventory, and queues receipt/ticket emails regardless of the merchant key's mode. Testing against that command would pollute real operations even without moving real money. A signed browser state alone cannot durably deduplicate provider events or recover callback/webhook races.

**Trade-offs:** Sandbox confirmation proves hosted payment initialization and verification, not live capacity reservation, named attendee assignment, email/QR delivery, or finance reconciliation. It needs a new unapplied migration and separate hosted activation. Live sales remain an explicit later release; buyers must still never need organizer authentication.

## ADR-101: Time-bound the no-fix braces audit exception

**Date:** 2026-10-03

**Decision:** Allow only `GHSA-vfj7-8cjw-p6xm` in pnpm's project audit configuration until 2026-11-03. Keep the dependency audit at moderate severity and retain CodeQL and secret scanning unchanged.

**Reason:** The affected `braces@3.0.3` is a build-time transitive dependency through Tailwind 3, Chokidar, and Micromatch. The advisory lists no patched release, so an override cannot remediate it and would block every new PR. The exception is deliberately one advisory rather than a blanket ignore-unfixable rule.

**Trade-offs:** pnpm ignores an advisory globally rather than by dependency path. If the same advisory reaches a runtime dependency, it will remain hidden until review. Remove the exception immediately when a patched upstream chain is available, or replace it through a separately reviewed Tailwind tooling migration.

## ADR-100: Preserve the mounted organizer session query across OAuth transitions

**Date:** 2026-10-01

**Decision:** OAuth callback transitions cancel outstanding queries, remove only non-session data, and publish an unauthenticated value into the existing `adminSession` query. Authenticated exchanges then force a fresh session fetch through that same query object; access-request outcomes remain unauthenticated and go only to the standalone request route.

**Reason:** Clearing the whole query client removed the query object observed by the mounted app shell while router guards populated a replacement cache entry. The two consumers could disagree about authentication and loop between login and organizer routes.

**Trade-offs:** The session query intentionally survives cache cleanup, so transitions must explicitly overwrite it before navigation. This preserves one reactive source of truth while still preventing prior-user data from crossing identities.

## ADR-099: Keep access-request identity separate from organizer authorization

**Date:** 2026-09-30

**Decision:** Verify Google identity server-side, but issue unknown users only a short-lived opaque request-session cookie. Keep the identity in server persistence and use it solely to read or explicitly submit that person’s access request. Owners decide queued requests atomically into Organizer or Volunteer memberships; Owner promotion and disabled-member reactivation remain in the existing member workflow.

**Reason:** A Google identity proves control of an account, not authorization to run event operations. A separate session prevents an unapproved identity or a forged form email from being recognized by protected organizer middleware.

**Trade-offs:** Requesters must return after approval and receive no notification email. The dedicated table and RPCs add migration surface, but give the queue durable deduplication, auditing, and concurrency controls.

## ADR-098: Isolate scheduled jobs and bound volunteer delivery work

**Date:** 2026-09-28

**Decision:** Use one minute-level Cron Trigger and the controller's scheduled timestamp to dispatch one job in each occupied slot of a 15-minute cycle. Keep the volunteer drain at slot zero for compatibility while the old trigger propagates out. Process only one volunteer queue and at most one delivery per invocation. When the invitation campaign is running and outcomes are due and unpaused, alternate invitation and outcome turns; otherwise respect each queue's independent availability and pause control.

**Reason:** Direct calls to all nine app handlers shared one Worker invocation's outbound request budget. A synthetic 21-event scheduler run reproduced 52 requests before meaningful volunteer work, exceeding the 50-request Free-plan budget. Separate invocations prevent one job's exhaustion from blocking later jobs; single-queue volunteer turns avoid duplicate quota preparation and prevent invitation backlogs from monopolizing outcome retry time.

**Trade-offs:** Each job retains its 15-minute cadence, but the trigger fires every minute with six idle slots. Volunteer delivery is deliberately paced, and an empty invitation turn may remain idle while the running campaign shares turns with outcomes. Existing locks, daily caps, provider reserves, pause controls, and idempotency rules remain authoritative. Other individual jobs can still require their own budget optimizations. The production incident's precise exception remains unconfirmed until release verification.

**Revisit when:** Throughput needs exceed this paced schedule, job count exceeds the cycle, or durable queued execution is needed instead of periodic polling.

## ADR-097: Reuse a fixed pool of event-blast segments

**Date:** 2026-09-25

**Decision:** Keep three service-role-only segment slots with atomic Supabase ownership. Queue both first sends and retries. If all slots are busy, leave the blast in `waiting` and retry after a delay; releasing a slot queues the next waiting blast immediately. Keep ownership through provider status reconciliation, and release only after Resend confirms a terminal broadcast status and bounded queue jobs verify that the segment has no remaining contacts. Give segments stable slot names so provisioning can recover a successful provider create whose response was lost before its ID was stored.

**Reason:** Creating a new Resend segment for every blast consumes the account's three-segment plan quota permanently. Reusing a segment removes the per-blast segment growth while retaining the existing immutable audience snapshot and bounded import batches.

**Trade-offs:** No more than three event blasts can occupy provider segments at once, and later blasts wait for a terminal state and cleanup. Existing one-off blast segments must be removed once before the pool's three stable segments can be provisioned on a plan capped at three. Scheduled broadcasts hold a slot until reconciliation confirms they have completed.

**Revisit when:** The event-blast product limit exceeds 100 recipients, Resend adds native broadcast idempotency/audience snapshots, or a generalized durable email dispatcher replaces this bounded pool.

## ADR-096: Keep volunteer selection decisions separate from review status and email sends

**Date:** 2026-09-23

**Decision:** Persist `pending`, `accepted`, and `not_selected` as a separate, versioned recipient decision; do not infer it from review status, membership, or provider delivery. Review writes save decision/status/note atomically but never send. The Owner previews a short-lived recipient/version snapshot with frozen personalized payloads and explicitly confirms the unchanged cohort to queue a durable versioned outcome delivery. Outcome sends share the invitation drain lease, daily 54-claim counter, reserve, quota checks, and provider safety policy. Reviewer DTOs expose only sent/not-sent while Owner diagnostics remain separate.

**Reason:** Volunteer selection is an authorized human decision, while acceptance by an email provider is a distinct delivery fact. Separating them prevents review saves, campaign transitions, or stale previews from silently emailing an applicant or changing the confirmed audience.

**Trade-offs:** Owner confirmation adds a deliberate step and stale cohort snapshots must be previewed again. Attempted or ambiguous outcomes lock decision changes; conflicts require explicit Owner handling rather than automatic replacement emails.

---

## ADR-095: Separate volunteer review data from campaign operations

**Date:** 2026-09-23

**Decision:** Serve application reviews through a dedicated capability-gated endpoint and an explicit reviewer DTO. Reviewers may read submitted motivation, Accra availability, review status and note, plus a sent/not-sent invitation indicator. The campaign endpoint and its deadlines, preview, quotas, batches, retries, and provider diagnostics remain Owner-only. Review access does not include membership accept/reject actions.

**Reason:** Application review needs submitted answers and limited delivery context, while campaign operations contain private provider and scheduling details. Keeping separate endpoints and response contracts makes that authorization boundary explicit and testable.

**Trade-offs:** Invitation state is intentionally less diagnostic for reviewers; delivery evidence and failure details remain available only to the Owner in Campaign.

---

## ADR-094: Keep follow-up applicant reconciliation out of reads

**Date:** 2026-09-23

**Decision:** The follow-up GET reads only persisted campaign recipients and Owner-authorized diagnostics. Successful and duplicate volunteer intake attempts perform an idempotent per-applicant enrollment in the background. Launch reconciles the legacy application document before changing a draft campaign to running, and the 15-minute scheduled recovery reconciles draft, paused, and running campaigns before considering any email configuration or quota gate. Enrollment failure never rejects an already-saved application; recovery restores queue completeness on the next pass. Reconciliation does not send email.

**Reason:** Reading the full legacy application document and upserting every eligible applicant on each workspace visit makes loading scale with intake volume and creates persistence side effects in GET. Moving that work to the write, launch, and scheduled recovery boundaries keeps reads fast and repeatable while retaining initial backfill and failure repair.

**Trade-offs:** A newly accepted applicant can take up to one scheduler interval to appear if background enrollment fails. Full reconciliation still reads the compatibility document on scheduled passes and before launch, and uses the same eligibility and conflict-ignore rules to preserve existing delivery and review state.

---

## ADR-093: Keep volunteer outreach explicit, quota-gated, and edition-owned

**Date:** 2026-09-22

**Decision:** The 2026 volunteer application document remains the intake source, while a separate relational campaign and recipient queue owns invitations and final follow-up responses. The Owner must launch; the application deadline becomes immutable at launch because invitation copy promises that date. Scheduled sends require a fresh complete provider quota observation, stop when quota is unknown, and reserve 35 daily emails for other operations. A token-owned, expiring Postgres lease serializes whole drain runs; recipient claims are also serialized, capped at 54 per Accra day, and retried with stable Resend idempotency keys only within their safe window. Private links use a recipient/campaign HMAC in the URL fragment; Turnstile, rate limits, and atomic one-time submission protect the answer endpoint. Review access follows `volunteers.review_applications`, while only the Owner sees campaign controls and provider diagnostics.

**Reason:** Intake must remain open until the provisional cutoff without causing automatic sends or exhausting the shared email quota. Delivery retries, owner controls, and final answers need durable, auditable state separate from the legacy intake document.


## ADR-092: Keep Kanban recency separate from shared task ordering

**Date:** 2026-09-22

**Decision:** Store a nullable, server-managed `board_entered_at` timestamp on Annual Conference tasks. Set it when a task is created or changes status or phase, including automatic phase rollover. Desktop and tablet Kanban columns use it only to place recent arrivals first, preserving their source order for ties and preserving existing rows with no timestamp. Continue using `sort_order` for phone layouts and established task ordering.

**Why:** Reusing `sort_order` would make a desktop presentation preference mutate the phone experience and force unrelated cards to be re-ranked. Using `updated_at` would incorrectly surface a card after an ordinary title, owner, or details edit.

**Trade-offs:** The feature adds an additive migration and local-store parity logic. Existing tasks intentionally have no recency timestamp until they enter a new status or phase, so the first rollout does not unexpectedly reorder the whole board.

---

## ADR-091: Keep Encrypted Supabase Backups Outside Source Control

**Date:** 2026-09-16

**Status:** Accepted

**Context:** The Free Supabase plan has no downloadable managed backups. The existing local command creates a complete logical database-and-Storage archive, but one manually created workstation copy does not provide current or independent recovery. Storing ZIP files in Git would retain sensitive historical data indefinitely, inflate every clone with binary snapshots, and place source and recovery data in the same compromise boundary.

**Decision:** Continue producing client-side encrypted `.tar.gz.age` archives. Run the backup daily in GitHub Actions, upload only the encrypted artifact to a dedicated private Cloudflare R2 bucket through bucket-scoped Object Read & Write S3 credentials, and verify the remote size and SHA-256 metadata. Keep the private `age` identity outside GitHub, Cloudflare, the repository, and the archive directory. Preserve seven daily, four weekly, and twelve monthly recovery points; never prune unrecognized objects. Keep archives excluded from Git.

**Tradeoffs:** GitHub Actions and R2 become part of the recovery pipeline, while the offline encryption identity remains a separate manual custody responsibility. Logical database and Storage capture is sequential rather than transactionally atomic. Scheduled success proves creation and upload, not restore correctness, so quarterly disposable-project restore drills remain mandatory.

**Alternatives considered:** Commit ZIP archives to Git (rejected for confidentiality, history retention, repository growth, and shared failure domain), rely on a local LaunchAgent (rejected because the laptop must remain available), or upgrade solely for managed backups (not currently justified by project capacity and still does not replace an independently controlled recovery copy).

**Revisit when:** The project adopts Supabase managed backups or point-in-time recovery, archive size makes single-part uploads unreliable, compliance requires immutable retention, or another independent backup provider is approved.

---

## ADR-090: Project Night recurrence uses an atomic database cursor

**Date:** 2026-09-12

**Decision:** Model only the requested Thursday Project Night series, not a generic recurrence engine. Reuse the existing 15-minute Worker scheduler. A singleton configuration and date-unique occurrence ledger serialize configuration, draft creation and Monday publication using a transaction-level advisory lock.

**Why:** Concurrent cron invocations must not create duplicate events or publish a backlog. Each occurrence remains a canonical event so existing website availability checks and Slack delivery claims remain authoritative.

**Tradeoffs:** This requires a database migration and supports one series only. Publication and Slack delivery are separate operations: the existing delivery path waits for the website, avoids recorded sent posts and exposes failed deliveries for organizer retry. No distributed exactly-once Slack guarantee is claimed.

## ADR-089: Retire Monthly Meetup Finance

**Date:** 2026-09-10

**Decision:** At the organizer's explicit request, remove monthly meetup finance functionality and permanently remove its data. This supersedes the earlier monthly expense-ledger and category-catalog decisions. Annual Conference finance remains a separate, supported domain.

**Implementation:** Remove the monthly UI, routes, API contracts, domain/service/repository code, and generated table types. Retain historical migrations, then apply a new transaction that drops only the two monthly-finance tables without CASCADE and deletes their precisely matched audit entries. Deploy the application removal before applying the destructive migration. Existing external backups are not erased; recovery depends on them.

## ADR-088: Do Not Rate-Limit Volunteer Applicants by Shared Network

**Date:** 2026-09-09

**Status:** Accepted

**Context:** Production counters showed eight distinct validated volunteer emails arriving through one public-network identity within an hour. Campus Wi-Fi, event venues, offices, cafés, VPNs, and carrier NAT can legitimately place many unrelated applicants behind one public IP. The ten-per-network daily ceiling then rejected genuine applicants and presented an hours-long wait.

**Decision:** Remove both the per-minute and per-day public-network limits from volunteer intake. Keep Turnstile, email assessment, idempotent success for an existing normalized email, and the three-per-day normalized-email retry guard. Different email identities therefore never consume a shared volunteer allowance.

**Trade-offs:** Turnstile and email identity now carry more of the automated-abuse boundary, and a distributed attacker with many deliverable addresses can create more work than under an IP quota. This is preferable to rejecting cohorts of legitimate students or event attendees based on a network identity they do not control.

**Revisit when:** Abuse evidence justifies a risk-scored control that can distinguish automated traffic without treating a public IP as one person or device.

---

## ADR-087: Layer Volunteer Intake Limits Without Treating an IP as a Device

**Date:** 2026-09-09

**Status:** Superseded by ADR-088

**Context:** The volunteer form described a public-IP bucket as a device and allowed only two requests per 24 hours. Shared office, campus, carrier, VPN, and event networks could therefore block a person who had never submitted. The lower allowance was also consumed before email assessment or idempotent duplicate detection.

**Decision:** Keep Turnstile as the first automated-abuse boundary. Apply a distributed three-request-per-minute burst guard to every schema-valid, human-verified request; after email assessment, return the same accepted response for an existing normalized email. For genuinely new applications, enforce ten per public network per 24 hours and three unresolved attempts per normalized email per 24 hours. Store only the existing action-scoped hashes in the rate-limit table, and describe network limits accurately in public errors.

**Trade-offs:** A coordinated attacker can distribute requests across IP addresses and email addresses, while a network hosting more than ten genuine new applicants in a day can still reach the daily guard. Existing-email detection adds one compatibility-document read, bounded behind Turnstile and the burst guard. The current JSON compatibility store still provides weaker cross-isolate write semantics than a dedicated relational volunteer table.

**Revisit when:** Volunteer campaigns move to a relational table, legitimate intake regularly exceeds ten people behind one public address, or operational evidence justifies risk-scored/device-bound controls that do not fingerprint ordinary visitors.

---

## ADR-086: Persist Slack Message References for Editable Event Announcements

**Date:** 2026-09-09

**Status:** Accepted

**Context:** Incoming webhooks accept an event card but return no durable channel/message reference. When organizers correct a published event after the Slack post was accepted, the channel retains the old snapshot and the existing one-send guard correctly prevents a duplicate announcement.

**Decision:** Prefer Slack Web API `chat.postMessage` when a server-only bot token and explicit Events-channel ID are configured. Persist only the returned channel ID and message timestamp with the durable announcement row, then use `chat.update` after changes to public card fields or approval of a community-event amendment. Slack synchronization stays best-effort: event mutations succeed independently, update errors are bounded and visible, and credentials never enter persistence or logs. Retain incoming-webhook delivery as a non-editable compatibility fallback.

**Trade-offs:** Editable delivery requires a Slack app bot with `chat:write`, channel membership, two new runtime settings, and a forward-only migration. Existing webhook messages have no stored timestamp and need one manual reference before EMS can update them. Direct event edits now add one bounded provider request when an editable announcement exists.

**Alternatives considered:** Repost corrected cards (creates duplicates), delete old webhook messages (incoming webhooks cannot do this), or treat Slack as permanently immutable (leaves operational details stale).

**Revisit when:** Slack announcement edits need queued retry/backoff, automatic reconciliation of legacy webhook posts, or separate channels per event series.

---

## ADR-085: Keep Task Resources Independently Owned and Details Explicitly Formatted

**Date:** 2026-09-08
**Decision:** Store resource links as separate task-owned rows with authenticated creator attribution, rather than replacing an embedded array when someone edits a task. Assigned volunteers may manage their own links; organizer task-edit authorization controls management of all links. Enforce the 20-resource cap under a database task-row lock. Store rich-text Details as a bounded, allowlisted JSON document with an explicit `details_format` discriminator; existing records default to literal plain text. Render Vue nodes rather than arbitrary HTML and load the editor only when needed.
**Why:** Multiple contributors must not overwrite each other’s resources or change links they do not own. An explicit format preserves old text without interpreting legacy markup as HTML, while supporting visible in-place formatting.
**Tradeoffs:** Two additive database migrations are required. Formatting is deliberately limited, and larger resource collections should use a shared folder link. Resource ownership does not grant task-detail editing rights.

---

## ADR-084: Spend Conference Email Quota on Decisions, Not Submission Receipts

**Date:** 2026-09-07
**Why:** Annual Conference speakers need confidence that a proposal was received, but a receipt for every proposal consumes the same constrained transactional quota needed for decisions and other event operations. A speaker may submit several proposals, making receipt volume grow faster than decision communication.
**Decision:** Confirm successful submission in the public UI and offer a one-click path to submit another proposal while preserving the speaker identity fields. Do not send an Annual Conference proposal-receipt email. Send exactly one proposal-scoped decision email after acceptance or rejection, store its intent with the irreversible decision, retry transient failures on the existing Worker schedule with bounded backoff and a stable provider idempotency key, and reconcile signed Resend delivery events. Atomically claim each attempt against its idempotency key and attempt count; address correction and accepted-link replacement refuse an in-flight claim and invalidate stale candidates. Keep those recovery actions separate and confirmed; routine acceptance retries retain the same private link.
**Tradeoffs:** Speakers do not receive an inbox receipt and must rely on the success page at submission time. In return, quota is reserved for actionable messages, duplicate decision sends are constrained, and organizers can see and recover delivery failures without changing another proposal from the same speaker.
**Revisit when:** Transactional quota is no longer constrained, speakers gain accounts with a proposal dashboard, or correspondence moves into a generalized outbox.

---

## ADR-083: Ratchet the Hono Composition Root into Cohesive Route Modules

**Date:** 2026-09-07
**Why:** `server/app.ts` reached 12,453 lines, 107 imports, and 191 route registrations while owning global middleware, schemas, persistence selection, provider delivery, domain transformations, and unrelated handlers. Its size is a symptom of mixed responsibilities and high change frequency, but splitting every endpoint into a separate file would trade one navigation problem for shallow modules and fragile dependency plumbing.
**Decision:** Keep `server/app.ts` as the ordered composition root for request environment, error handling, security headers, body limits, CORS, authentication, feature registration, and SPA fallback. Move routes out in cohesive domain registrars with one registration entry point per meaningful route family. Keep transport schemas and feature-specific delivery adapters beside their registrar; move shared HTTP policy only when several route families use it. Start with the complete nine-route Annual Conference speaker surface, retaining the existing global public/protected path classification and full-app route tests. Treat approximate file-size thresholds as review triggers rather than build failures, and prohibit new feature handlers from being added directly to the composition root.
**Tradeoffs:** The first extraction reduces `server/app.ts` by 826 lines but deliberately leaves a large legacy root and path classifiers that still know public feature URLs. More named modules improve ownership and test seams while increasing the number of files. Production adapters remain concrete in this first mechanical extraction so route behavior does not change; a ports-based application service is deferred until isolated orchestration tests justify the additional abstraction.
**Revisit when:** Two or more extracted route families need the same request policy, the app root falls below roughly 1,000 lines and can become declarative composition only, or speaker orchestration gains enough callers to justify a transport-independent application façade.

---

## ADR-082: Separate Annual Conference Proposals from Monthly CFP and Archive Intake

**Date:** 2026-09-07
**Why:** The monthly CFP is an event/archive workflow with talk-or-product-demo compatibility fields and a short one-time completion form. Annual Conference review needs complete talk proposals, independent decisions when one speaker submits several sessions, and an editable logistics phase after acceptance. Reusing the monthly shape made proposal review incomplete and coupled acceptance to a second proposal-like submission.
**Decision:** Keep Annual Conference proposals in dedicated relational tables and remove the inherited `kind`, `github_username`, and proposal-time resource columns. Normalize speaker identity and bio by email in `annual_conference_speaker_profiles`; store fixed track, fixed session type, a speaker bio with a recommended 150-word maximum, a 250-word abstract, and three to five learning outcomes on every proposal. An atomic compare-and-set records acceptance and creates one proposal-bound programme session plus one hash-only private workspace capability, then the application immediately attempts the system-owned Resend message. The workspace updates logistics in place until an edition-level organizer deadline. Incomplete acceptance delivery retries the deterministic current capability; only an explicit confirmed replacement rotates and revokes it.
**Tradeoffs:** The annual and monthly CFPs now have deliberately different validation, persistence, and follow-up code. Email acceptance is provider-observable but inbox delivery still requires provider webhooks. Speaker profiles retain the latest submitted name and bio for an email while each proposal keeps its own review-time copy. Already accepted legacy proposals are preserved as sessions; incomplete undecided legacy rows remain visible but cannot be newly accepted.
**Revisit when:** Co-speakers are required, accepted-session scheduling needs rooms and time slots, speaker-authenticated accounts should replace bearer workspaces, or decision emails move into a generalized transactional outbox.

---

## ADR-081: Prepare event-blast audiences through a bounded Queue

**Date:** 2026-08-28
**Why:** A single Worker request previously created every Resend contact and segment membership for an event blast. At 74 recipients the request exceeded the platform subrequest budget after only 35 contacts, leaving an incomplete audience and no visible durable progress.
**Decision:** Capture the reviewed confirmed-recipient audience in `event_blasts`, create the event-specific Resend segment once, and let one Cloudflare Queue consumer import exactly ten recipients per message. Persist the completed count after each batch, enqueue the next offset only after that write, then create and send the Resend broadcast only when the full immutable snapshot is ready. Keep consumer concurrency at one and surface progress and a sanitized failure reason in the organizer UI. A retry resumes from the persisted count or reuses an already-created provider broadcast.
**Tradeoffs:** Sending becomes asynchronous and a queue resource is part of the Worker deployment, but it avoids the Free-plan subrequest ceiling, limits provider rate pressure, and makes recovery observable. Existing contacts may still receive an idempotent segment-membership request; no recipient email is triggered by audience preparation.
**Revisit when:** Event audiences routinely exceed the current 100-recipient product limit or need scheduled progressive delivery; move to a dedicated recipient/outbox table and provider webhook reconciliation.

---

## ADR-080: Queue Rejection Email State with the Final Speaker Decision

**Date:** 2026-08-24
**Why:** Rejection is an irreversible proposal decision, so a best-effort provider call after changing the status could leave the speaker uninformed with no safe way for the organizer to repeat the action. Sending before persistence has the opposite failure mode: the speaker could receive a rejection that EMS failed to record.
**Decision:** Store the automatic rejection email's pending, accepted, or failed state and stable provider idempotency key on the speaker submission. Write the pending intent in the same guarded update that changes a submitted proposal to `not_selected`, then dispatch through Resend after the decision commits. Refuse to finalize rejection when required speaker-email configuration is absent. Let the existing 15-minute Worker schedule retry pending and failed records without reopening the proposal decision. Keep selection email manual and preview-first.
**Tradeoffs:** The proposal row carries delivery metadata for one fixed decision email instead of using a generalized outbox table. This keeps the transition atomic and bounded at the current one-email-per-rejection scale, while the scheduled drain and provider key prevent repeated delivery. A future workflow with several decision-email kinds should move this state into a dedicated relational outbox.
**Revisit when:** Rejections need editable reasons, multiple messages, owner-visible manual retries, provider delivery webhooks, or a shared speaker-correspondence timeline.

---

## ADR-079: Resolve Compact Selected-Speaker Capabilities by Stored Hash

**Date:** 2026-08-24
**Why:** The UUID-bearing selected-speaker capability introduced in ADR-077 preserved strong bearer security but produced unnecessarily long `go.devcongress.org` links. Simply truncating its signature would reduce security, while the existing `speaker_intake_links.token_hash` column is already unique, service-role-only, and indexed by its uniqueness constraint.
**Decision:** Generate new selected-speaker codes as `P_` plus a 128-bit HMAC capability derived from the intake-link ID, event ID, and the existing server-only secret. Store only the SHA-256 capability hash and resolve the incoming code through that unique hash before verifying the HMAC, link purpose, event binding, expiry, and selected submission. Continue recognizing and verifying the UUID-bearing ADR-077 format so already-issued links remain valid; generate only the compact format going forward.
**Tradeoffs:** Resolution now performs a unique hash lookup before it knows the intake-link ID, but the existing unique index keeps that bounded and no migration is required. The code remains longer than a public marketing slug because it grants private one-time access, but it drops from roughly 41 characters to 24 without lowering capability strength below 128 bits.
**Revisit when:** Private capability traffic warrants a dedicated shared resolver table, key rotation needs versioned secrets, or operational telemetry shows meaningful lookup pressure.

---

## ADR-078: Owner-Only Test Proposals Use an Internal Marker

**Date:** 2026-08-24
**Why:** The Owner needs to exercise the real proposal approval, private-link, rendered-preview, and Resend delivery lifecycle with a controlled recipient without adding fabricated proposals to every organizer's operational queue or changing their counts.
**Decision:** Reserve the exact service-written `speaker_submissions.internal_note` value `owner-only:test-speaker` for temporary delivery-test records. Filter marked proposals before returning non-owner lists and counts, return not found for non-owner decision attempts, hide their generated intake links, and exclude them from non-owner batch or targeted previews and sends. Do not expose this marker through public submission forms and do not add a separate schema field for this narrow testing convention.
**Tradeoffs:** This avoids a migration and exercises the production-shaped workflow, but the convention depends on one reserved internal value and test records require deliberate cleanup. Because the record uses a real address and can send real mail, only the Owner may operate it.
**Revisit when:** Delivery testing becomes frequent, needs multiple testers, or must be self-cleaning; replace the sentinel with a first-class test-mode entity and retention policy.

---

## ADR-077: Reproducible High-Entropy Short Capabilities for Selected Speakers

**Date:** 2026-08-24
**Why:** Selecting a proposal already created a one-time speaker form token, but EMS correctly retained only its hash. After a reload, the organizer could not recover the URL and had to issue a replacement through a misleading Prepare links action. A normal 5–8 character marketing short code does not carry enough entropy for a private bearer capability.
**Decision:** Give selected-speaker links an application-owned `go.devcongress.org` capability containing the intake-link UUID plus a truncated 96-bit HMAC bound to that UUID and event ID. Store only the SHA-256 capability hash in the existing speaker-intake row; derive the same URL server-side with a dedicated 32-byte-or-longer `SPEAKER_INTAKE_LINK_TOKEN_SECRET`. The isolated short-link Worker passes the capability to EMS, which verifies the HMAC, stored hash, expiry, selected submission, and event binding before returning the private intake route. Prepare this link during a one-time final approval, render exact system-generated email previews in an authenticated sandboxed UI, and require a separate explicit send confirmation. Rejection is final too, so neither decision can later replace or revoke the private-link and email lifecycle.
**Tradeoffs:** Private codes are longer than public marketing short codes because they remain bearer credentials, and rotating the dedicated secret invalidates every incomplete selected-speaker link. The resolver gains a second code family, but raw capabilities still never enter persistence or application logs, and accepted sends remain durably suppressible.
**Revisit when:** Selected-speaker invitations need individual revocation history beyond the intake row, per-recipient partial batch selection, or a dedicated capability service shared by more private workflows.

---

## ADR-076: Treat External Registration Pages as Advisory Monitoring Signals

**Date:** 2026-08-21
**Why:** An approved external organizer can change or remove the registration page without submitting an EMS amendment, leaving the team unaware until someone happens to register. The submitted public page is useful evidence, but it remains controlled by the organizer and cannot safely become the canonical event record.
**Decision:** Persist one service-role-only monitor per eligible future published external event. Inspect the supplied public HTTPS registration page with an ordinary bounded Worker fetch, validate each redirect manually, and extract only structured JSON-LD/Open Graph details available without executing JavaScript. Compare observed non-empty fields with the approved EMS record, surface Last checked/Next check/differences in the Community event overview, and send a deduplicated best-effort private Slack alert when structured details change or the page is persistently unavailable. Use a date-aware cadence of 14 days beyond 30 days, three days from 8–30 days, 12 hours from 2–7 days, and two hours in the final day; stop after the event and retry the first transient failure after one hour. Manual checks are authenticated, audited, and cooled down for five minutes. Never automatically trust the page, modify the canonical listing, or unpublish an event.
**Tradeoffs:** Static HTML checks are inexpensive and avoid Browser Rendering charges, but JavaScript-only pages may be marked unmonitorable and metadata quality varies by organizer platform. Conservative comparison can produce review work, while the two-failure availability rule delays an outage alert by one retry in exchange for fewer false alarms.
**Revisit when:** A material share of registration providers expose no useful server-rendered metadata; add provider-specific APIs or an explicitly budgeted browser tier only after measuring missed coverage and setting per-provider cost limits.

---

## ADR-075: Evergreen Volunteer Route With One Global Short Link

**Date:** 2026-08-20
**Why:** The volunteer intake is now a year-round DevCongress form, so a December campaign slug is misleading. Previously distributed QR codes and bookmarks must continue working, while organizers need one compact owned link that does not change when the form copy changes.
**Decision:** Make `/volunteer` the canonical public route and redirect `/volunteer/december-mega-meetup` to it. Keep `december-mega-meetup` only as the internal legacy campaign identifier so existing applications and deduplication remain intact. Add `volunteer_intake` as a global short-link destination with no event or conference foreign key, enforce one active code through a partial unique index and advisory locking, and resolve it only to `/volunteer`. Volunteer copy and QR surfaces prefer the owned short link and fall back to the canonical route when short-link storage is unavailable.
**Tradeoffs:** The database enum extension and constraint/function changes require two ordered migrations before the deployed app can create the link. The opaque code remains owner-regenerable through Audit Log; regeneration intentionally changes printed links and should be used only when necessary.
**Revisit when:** Volunteer intake becomes edition-specific or needs independently tracked campaigns; introduce an explicit volunteer-program entity rather than attaching the evergreen link to an Annual Conference edition.

---

## ADR-074: System Design is one event-scoped learning session

**Date:** 2026-08-17
**Why:** System Design has one shared participant room, score stream, and public recap per event. Binding independent quiz sessions to schedule rows would make archive ownership and participant state ambiguous.
**Decision:** Keep one System Design session per event, with automatic end-of-day archival as its only lock boundary. A prepared room can be presented without a manual question lock; generic quizzes retain their existing lifecycle.

---

## ADR-073: Keep Scenario Atlas as a Loopback-Only Companion

**Date:** 2026-08-16
**Why:** Scenario Atlas needs to inspect and record exhaustive workflow coverage during development without creating a hidden production surface or gaining access to deployed credentials and integrations. Keep its UI, catalog engine, and SQLite run state under `tools/scenario-atlas`, launched by an explicit local command and absent from the EMS Vite and Bun production entrypoints.
**Tradeoffs:** The Atlas does not share the organizer session or production runtime, so authenticated automation and integration capture require dedicated safe adapters later. Catalog definitions are reviewable in Git, while results and evidence remain machine-local and are not automatically shared between developers.
**Alternatives considered:** An owner-only organizer route (rejected because hidden routes are still bundled and deployed), a separate repository (rejected because workflow definitions must evolve atomically with EMS code), and browser-only localStorage (rejected because durable run history and later evidence need a queryable local store).
**Revisit when:** The team needs shared run history or hosted collaboration; any hosted form requires a new threat model, explicit authentication, isolated non-production infrastructure, and a separate deployment decision.

---

## ADR-072: In-Process Email Preflight Without Ownership Verification

Date: 2026-08-14
Status: Accepted

Context: Public registration, volunteer, CFP, and community-event forms need fewer mistyped, disposable, or non-mail domains without adding a confirmation-link step that interrupts the intended fill-and-submit experience. A paid mailbox-verification provider would add cost and still could not prove that the submitter owns the address. Existing attendee and submission records must remain valid and check-in must not acquire a new verification state.

Decision: Keep email preflight inside the existing Hono application. A shared module performs bounded syntax normalization, high-confidence provider-typo suggestions, a maintained disposable-domain lookup, and Cloudflare Workers-native `node:dns` MX checks with A/AAAA fallback and null-MX rejection. The repository's existing `nodejs_compat` flag and compatibility date enable the runtime DNS API; no public resolver HTTP endpoint or extra provider receives the query. EMS-hosted forms call a narrowly rate-limited preflight endpoint to render a real **Checking email** then **Submitting** button sequence. Every final public submission endpoint repeats the same server-side policy so clients cannot bypass it. Definite invalid results stop only the new submission; native-DNS timeouts, runtime failures, malformed results, and other inconclusive outcomes fail open. Cache domain-level results only, never complete addresses. Structured resolver-failure logs include correlation, resolver, record type, failure class/code, and duration but exclude the submitted address and domain. Do not add a database column, migration, historical backfill, check-in restriction, email challenge, or claim that domain deliverability proves mailbox ownership.

Trade-offs: This catches common errors and low-effort disposable addresses without a click-through gate, but it cannot detect a valid address entered by someone else or prove that an individual mailbox exists. Native DNS adds bounded Worker subrequests on an uncached domain, and community-maintained disposable lists can have false positives or lag new providers. Rechecking final endpoints adds server work but preserves the security boundary; short-lived domain caching and fail-open resolver handling keep the registration path available.

Revisit when: forged-but-deliverable addresses become measurable abuse, bounce/complaint webhooks provide better evidence, disposable-domain false positives affect legitimate attendees, or multiple products need a separately operated validation API.

---

## ADR-071: Bound Public API Work and Remove Bearer Capabilities From New Request Paths

Date: 2026-08-13
Status: Accepted

Context: The OWASP API review found that anonymous public collections could repeatedly fan out into Worker and database reads, public CORS also covered signed management routes, image headers were inspected before the strongest abuse checks, and event-management capabilities appeared in URL paths that application and platform request logs may retain.

Decision: Cache only queryless, unauthenticated public reads at the Pages edge for five minutes, reject unsupported public-read query strings, cap event/archive collections, and restrict browser CORS to explicit website origins. Apply a distributed client limit before parsing public cover multipart bodies, then run Turnstile and normal limits before signature/dimension work; reject covers above a 4096px edge or 16,777,216 pixels. Issue new event-management links with the bearer in a URL fragment and pass it to same-origin API routes through `Authorization`. Keep legacy path routes for existing emails, redact their capability segment from every application request-path sink, and treat any historical provider URL-log retention as an external operational responsibility rather than inventing a repository setting.

Trade-offs: Public website changes can remain stale at one edge location for up to five minutes. Collection caps require a future pagination contract before the public catalogue exceeds 250 events. Preliminary upload limiting adds one distributed limiter operation to successful cover submissions. Legacy links cannot be made absent from platform logs retroactively, but new links and subsequent API calls no longer place the bearer in the request target.

Revisit when: the public API adds supported filters or pagination, cache invalidation hooks become necessary, Cloudflare log retention/access is formally configured, or all legacy management links have expired and their path routes can be removed.

---

## ADR-070: Fail Closed for Application RPCs and Shared Secrets

Date: 2026-08-13
Status: Accepted

Context: PostgreSQL grants new functions to `PUBLIC` by default, and several capability or internal-request boundaries depend on operator-supplied shared secrets. The security audit found one finance RPC overload that retained the default execute grant and found no code-level minimum strength for four application secrets.

Decision: Revoke the audited finance overload from `PUBLIC`, `anon`, and `authenticated`, explicitly retain `service_role` access, and alter the `postgres` role's future `public`-schema function defaults so each new RPC needs a deliberate runtime grant. Require at least 32 trimmed UTF-8 bytes for event-management links, submission Reply-To routing, short-link resolution, and scheduled Slack retries. Invalid configuration fails only the protected workflow closed, while the owner-only data-source diagnostic reports `missing` / `weak` / `ready` without returning values. Keep production Turnstile hostnames separate from local dummy-key testing and serve application styles from same-origin stylesheets so CSP can reject inline style attributes.

Trade-offs: Weak or missing deployed secrets now make the associated link, reply, redirect, or retry path unavailable until configuration is corrected. Rotating existing HMAC secrets can invalidate issued links, and the short-link resolver token must match across two Cloudflare projects, so operators should verify strength without rotating already-strong values. The targeted RPC revocation avoids changing helper/trigger permissions while the new default closes the same class of mistake for future functions.

Revisit when: application RPCs intentionally move to direct browser access, secrets move to an account-level secrets store, or CSP nonces are needed for a new rendering boundary.

---

## ADR-069: Make Event Deletion Owner-Only With Archive-First Recovery

Date: 2026-08-12
Status: Accepted

Context: A direct event delete can fail when dependent records exist, such as public short links, registration campaigns, check-ins, or future downstream integrations. It also creates two different product needs: real events should be recoverable if removed by mistake, while test or junk events should not remain in the system unnecessarily.

Decision: Event deletion is Owner-only. The default removal path is soft archive: hide the event from organizer lists and public feeds, close its registration campaign, revoke active short links, retain a deletion snapshot, and expose the event in Audit Log for restoration during a 30-day window. Restoration is allowed only while the window is open and the event has not ended. Owners can also choose hard delete for deliberate test/junk cleanup, which removes the event and immediate dependent public-link records permanently.

Trade-offs: Owners must make one extra choice when removing an event, but the UI makes the safe archive path primary. Archived records add retention state to the event table, but avoid accidental data loss and fix deletion failures caused by dependent records. Hard delete remains available for data hygiene, with no restore path by design.

Revisit when: event deletion needs legal retention periods, attendee data export before permanent deletion, Slack message deletion, or a scheduled purge worker for expired archives.

---

## ADR-068: Use a Dynamic Public Event Surface With Static Fallbacks

Date: 2026-08-11
Status: Accepted

Context: Events Management publishes approved events immediately, but the Astro website currently materializes its event list, calendar feed, and event routes during a scheduled static build. That leaves an approved event absent from the public website and keeps Slack waiting for the next build even though the public API is already current.

Decision: Keep Events Management as the source of truth and add a slug-scoped public event read endpoint alongside the collection feed. The website will use a Cloudflare edge route and browser refresh to resolve `/events/:slug`, the event list, and the calendar feed from the public API while retaining the static Astro output as a fallback. EMS will attempt Slack delivery as soon as publication completes, and the existing 15-minute scheduled drain remains the recovery path for delayed website/API availability. The slug endpoint applies the same public-submission discovery gate, URL-safe slug validation, cache policy, and public DTO as the collection endpoint.

Trade-offs: The canonical Cloudflare deployment becomes more current than the GitHub Pages fallback unless the same edge behavior is added there. Dynamic reads add a bounded public API request and require the website to handle API unavailability without exposing organizer data. Keeping the static build preserves fast first paint and a recoverable fallback while avoiding a full Astro SSR migration.

Alternatives considered: Keep the daily build only (rejected because publication latency is user-visible), trigger a complete static build after every approval (useful as an interim mitigation but still build-dependent), or move the whole site to Astro SSR immediately (larger deployment and GitHub Pages parity change than this slice requires).

Revisit when: GitHub Pages is retired, the public site needs server-rendered SEO metadata for every event, or event volume makes the browser feed too large for the current collection contract.

## ADR-067: Keep Presenter Resource Links Submission-Scoped Until Publication

Date: 2026-08-11
Status: Accepted

Context: Speakers may already have slides, a demo, a recording, a repository, or a project page when they submit a proposal. The existing public CFP did not provide a place to share that resource, while the later private presenter form already collected a resource URL. Copying an unreviewed link directly into the public archive would expand the public trust boundary and make product-demo links awkwardly dependent on the `slides_url` compatibility field.

Decision: Add one optional `resource_url` to monthly and annual speaker proposals. Accept only canonical public HTTPS URLs without credentials or local/private-network destinations, validate at the browser and server boundaries, and enforce a bounded HTTPS shape in Supabase. Keep the URL private and organizer-visible on the proposal. When a proposal is selected, prefill the one-time presenter form; the presenter can confirm, replace, or clear it. Copy the final validated value into the existing archive/session `slides_url` compatibility field only when the presenter completes the private form. Never fetch, iframe, unfurl, or publish the submitted URL automatically.

Trade-offs: A broad HTTPS policy supports legitimate repositories, documents, demos, and recordings without maintaining a brittle host allowlist, but organizers must still treat links as untrusted external content. HTTPS-only and local/private-host rejection reduce common abuse without claiming that a valid HTTPS domain is inherently trustworthy. Keeping the proposal field separate avoids exposing an unreviewed link and preserves the existing archive contract.

Revisit when: Resource moderation needs provider/domain policy, link safety scanning becomes a requirement, or the archive replaces its compatibility `slides_url` field with a typed resource model.

## ADR-066: Gate Slack Announcements on Public Page Availability

Date: 2026-08-10
Status: Accepted

Context: `devcongress.org` is statically built, so an approved or newly created event can exist in EMS before its public `/events/...` page is deployed. Sending the Slack announcement immediately creates a broken public link, while manual retry timing is unreliable when the daily website build completes later than planned.

Decision: Before an Events-channel announcement claim or provider call, EMS checks the exact public event URL and fails closed unless it returns a successful response. A Cloudflare Worker scheduled trigger drains eligible announcements that remain unclaimed because the public page is unavailable every 15 minutes through a secret-protected internal route. Provider failures remain explicit Organizer retries rather than being retried automatically. Durable claim/lease state remains the duplicate-send boundary; successful announcements are terminal, while unavailable pages remain unclaimed and retryable.

Trade-offs: Each eligible send attempt adds a small public-site request, and the scheduled drain needs the `SLACK_EVENTS_RETRY_SECRET` deployment secret. The 15-minute interval is not instant, but it absorbs variable daily build completion without coupling the website repository to EMS or requiring an operator to watch the build.

Alternatives considered: Send immediately and accept a temporary 404 (rejected because Slack links are public and durable), depend only on an Organizer retry (rejected because build timing varies), or add a direct website-to-EMS callback (unnecessary cross-repository coordination for this volume).

Revisit when: The public site becomes on-demand rendered, the website deployment can emit a trusted callback, or announcement volume requires a dedicated queue/observability workflow.

---

## ADR-065: Deepen Organizer Domain Boundaries Without Changing API Contracts

Date: 2026-08-10
Status: Accepted

Context: `server/app.ts` had become the transport adapter, policy coordinator, persistence selector, provider dispatcher, and audit caller for most organizer workflows. Community event submissions were especially dispersed: intake, review, withdrawal, management-link amendments, delivery, Slack, and audit behavior were reachable from unrelated regions of the app. Event workspace tabs also recreated cache behavior independently, while Audit Log assembled separate operational concerns in the page and route.

Decision: Keep Hono at the HTTP edge for parsing, sessions, signed capabilities, Turnstile, rate limits, and response status mapping. Move community-submission transitions into an explicit `submit` / `review` / `management` lifecycle backed by a repository port and request-scoped adapters for audit, asynchronous email delivery, and published-event announcement. Use one protected-mutation audit sink for authenticated commands, one operations read model for Audit Log’s bounded snapshot, and one client composable for shared event/checklist queries. Preserve every existing endpoint and payload while extracting; external providers remain adapters rather than domain dependencies.

Trade-offs: This is a deliberately incremental extraction, not a one-shot rewrite of `server/app.ts` or a data migration. Audit records and domain mutations still use the existing persistence capabilities; a transactional audit outbox remains a separately funded data-layer change. More domains can now follow the same lifecycle/repository/read-model pattern without forcing a framework-wide abstraction.

Revisit when: another organizer lifecycle needs its own route module, audit must be committed atomically with every mutation, or compatibility stores are retired through a dedicated relational migration and reconciliation programme.

---

## ADR-064: Make Flyer Links Canonical Per Public Destination

Date: 2026-08-09
Status: Accepted

Context: A manual generator inside Audit Log made marketing links easy to overlook, allowed multiple live codes for the same form, and separated the share action from the public destination it was meant to promote. Organizers need the short code at the moment they copy a CFP or registration link; owners still need one operational place to inspect and control links.

Decision: Each eligible open public destination owns at most one active opaque flyer link. The event registration, monthly CFP, and Annual Conference CFP share controls call an idempotent server ensure operation that returns the existing code or creates it. The Owner registry also reconciles currently open destinations, backfilling legacy open forms so it is a complete list rather than a history of clicks. PostgreSQL partial unique indexes and advisory-locked RPCs protect the invariant across concurrent requests. Audit Log is a registry only: Owners can inspect, copy, regenerate, or revoke links. Regeneration revokes the old code and inserts the replacement atomically; private bearer links and non-public flows remain ineligible.

Trade-offs: Code creation now happens as a side effect of a normal share action, which means the first copy needs an authenticated server round trip. That is preferable to stale manual setup and keeps form-specific access control intact. Registry management remains Owner-only while eligible organizers can obtain the link they are allowed to share.

Revisit when: Marketing needs named campaigns, per-channel attribution, expiration dates, destination A/B tests, or non-organizer self-service links.

## ADR-063: Resolve Short Links Through a Pages Function and EMS HTTPS

Date: 2026-08-09
Status: Accepted

Context: `em.devcongress.org` is a CNAME to the existing EMS Pages project, rather than a hostname in an authoritative Cloudflare Worker zone. A standalone Worker therefore cannot receive `go.devcongress.org` as a custom domain, while a small Pages project can receive the same CNAME-style setup.

Decision: Deploy `short-links/` as an isolated Cloudflare Pages project. Its single Pages Function resolves opaque codes over HTTPS through EMS's existing server-only `/api/internal/short-links/:code` endpoint, presenting the same high-entropy `SHORT_LINK_RESOLVER_TOKEN` shared with EMS. Point `go.devcongress.org` at the Pages hostname with a CNAME, alongside the existing `em` setup. The function holds no Supabase credentials, rejects malformed paths, does not forward query strings, and fails closed with the branded unavailable response if EMS is unavailable.

Trade-offs: The resolver is a cross-project network request, adding a small availability dependency on EMS. It avoids a DNS-zone move, avoids an Enterprise-only subdomain setup, and keeps the database/API authority in EMS rather than duplicating credentials in the redirect Pages project.

Alternatives considered: Delegate `go.devcongress.org` as a child zone (not available on the current Cloudflare plan), move `devcongress.org` into an authoritative Worker zone (unnecessary DNS churn), retain a standalone Worker (incompatible with the current CNAME setup), or give the public redirect runtime Supabase service-role access (unacceptably broad authority).

Revisit when: Both Workers run in one Cloudflare account, EMS exposes a dedicated internal service network, or redirect throughput requires a replicated edge-safe lookup.

## ADR-062: Keep Annual Conference Programme Records Outside Events

Date: 2026-08-09
Status: Accepted

Context: A hidden `community_events` record temporarily let the Annual Conference reuse monthly speaker proposal and archive mechanics. Although it was not public, it still appeared in the organizer Events list and made a conference edition look like a special meetup. The conference is a separate operational domain with its own CFP, programme, registration, finance, and planning.

Decision: Store Annual Conference call state, speaker proposals, secure presenter links, and confirmed sessions against `annual_conference_editions`. Reuse only shared validation, form, and secure-link interaction mechanics. Monthly and standalone events retain their event-scoped proposal and archive records; conference records do not receive an Event ID and cannot appear in Event workspaces or normal archives.

Trade-offs: The programme tables add focused persistence and routing instead of extending one generic event table. This is intentional domain clarity: it prevents accidental feature bleed, preserves independent conference archival history, and makes future conference-specific programme features possible.

Revisit when: Multiple calls/tracks within one edition, co-speakers, review assignments, or session scheduling need first-class campaign and agenda models.

## ADR-061: Reserve Daily Email Capacity Before Sending Event Blasts

Date: 2026-08-09
Status: Accepted

Context: Registration confirmations, waitlist promotions, community-event decisions, and presenter follow-ups share a small Resend allocation with optional event broadcasts. A provider rejection after a blast is too late to protect messages that must be delivered.

Decision: Before an immediate blast, calculate safe capacity from the last observed Resend daily usage minus pending transactional outbox items and a configurable protected reserve (default 35). If the recipient count exceeds that safe amount, persist the blast as **Needs email capacity** without creating a provider draft or sending recipients; show the organizer the safe-today figure and let them schedule it for another time. When quota is unobserved, preserve existing send behavior but explicitly label capacity as awaiting a provider update. Surface the same owner-only allocation equation and the ten most recent broadcast states in Audit Log → Email delivery, separately from transactional delivery history.

Trade-offs: This is a protective admission gate, not a cross-day recipient batching engine. It cannot reserve provider quota against another system and intentionally does not partially send a blast. The policy favors transactional delivery over maximum blast throughput.

Revisit when: Broadcasts need automatic multi-day batches, exact quota reservations, or a scheduled queue worker with per-recipient delivery history.

## ADR-060: Review Event Amendments Rather Than Editing Published Community Listings

Date: 2026-08-09
Status: Accepted

Context: External community-event organizers need to correct schedules and venues after publication, while direct unauthenticated edits would let a previously reviewed listing become materially different. Repeated intake and rejection correspondence also competes for a limited transactional-email quota.

Decision: An approved submission receives one revocable, time-bounded signed capability link. It can create one draft or submitted amendment for schedule, location, online, registration, and a bounded note. Draft saves and submission are silent. Organizers review submitted amendments in EMS; approval transactionally applies the delta to the canonical event and queues a durable decision email, while decline preserves the current listing. Initial rejections have no edit loop and direct the organizer to make a fresh proposal. Intake receipt emails are removed.

Trade-offs: Organizers must use an email-delivered link and cannot change copy or identity after approval. The approach preserves moderation and reduces avoidable email volume without adding external accounts or a continuous correspondence workflow.

Revisit when: External organizers need a logged-in portal, changes need per-field review or audit diffs, or delivery volume warrants a scheduled mail queue.

## ADR-059: Separate Speaker Calls Through a Private Conference Programme Event

Date: 2026-08-08
Status: Superseded by ADR-062

Context: Monthly event proposals, selected-presenter links, and archive records are already reliably scoped by `event_id`. Building a separate Annual Conference submission stack would duplicate review decisions, private-link security, and archive handoff. Putting conference proposals into the monthly Events workspace would instead make organisers mix two different programming queues.

Decision: Each Annual Conference edition owns one private, non-published `community_events` programme record. The shared proposal lifecycle uses that event internally, while public conference calls use `/speak/c/:year` and organiser review stays at Annual Conference → Speakers. Monthly calls use `/speak/m/:eventId` and remain in the Event Talks workspace. The initial form keeps only name, email, title, summary, and an optional demo choice; selected presenters provide richer programme and archive details through the existing secure follow-up.

Trade-offs: The Annual Conference domain now has an internal Event association that organiser-facing conference screens must not expose as a monthly event. This small relationship is preferable to duplicate persistence and preserves tested selection/link/audit behavior.

Alternatives considered: A new conference-only submission and link schema (duplicates a secured lifecycle), one combined speaker inbox (loses operational separation), or attaching proposals directly to tasks (does not model a presenter or programme lifecycle).

Revisit when: Annual Conference programme needs multiple independent tracks or calls per edition, campaign-specific questions, panel co-speakers, or review assignments that merit a first-class call/campaign model.


## ADR-058: Audit-Log Email Delivery Health From Provider Observations

Date: 2026-08-08
Status: Accepted

Context: Transactional registration and community-submission email writes are durable and retryable, but an Owner cannot tell from the Audit Log whether Resend capacity is approaching its plan limit or whether recoverable outbox work has accumulated. Recording every accepted email as an audit row would make the security and operations timeline noisy, while treating provider acceptance as proof of inbox delivery would overstate what the system knows.

Decision: Record the most recent Resend daily and monthly quota observations in one service-role-only singleton record after accepted transactional sends. The owner-only Audit Log returns this health record with counts of pending and failed registration/community-submission/speaker-archive delivery rows, plus a bounded, paginated recent-message history from those durable records. Present **Activity** and **Email delivery** as compact icon-led sections. The delivery section holds capacity, outbox recovery, recent provider outcomes, and provider-observation details without competing with the activity timeline. Create a system audit event only when a quota level rises through the defined thresholds. Keep provider acceptance, inbox delivery, bounces, and complaints distinct; outbound delivery webhooks remain the later source for the latter facts.

Trade-offs: The capacity display is only as current as the latest accepted transactional send, and the selected plan limits remain deployment configuration rather than a live billing API. This is intentionally inexpensive and operationally clear on the current Resend plan, but it does not replace delivery telemetry or a scheduled outbox drain.

Alternatives considered: Add a row for every email send (too noisy), poll Resend billing/capacity APIs (extra provider dependency and plan assumptions), add a queue immediately (more infrastructure before the existing retry model is exhausted), or show only failed rows (misses approaching quota exhaustion).

Revisit when: Volume needs scheduled sending/retries, an outbound Resend webhook is enabled, plan limits must be discovered automatically, or email health needs alerts outside the organizer console.

## ADR-057: Direct Edition-Scoped Task Dependency Links

Date: 2026-08-08
Status: Accepted

Context: A free-text dependency note cannot reliably tell the Work Plan which task must finish first, cannot identify circular work, and cannot produce a useful organizer summary. Existing notes may describe context rather than a task relationship, so inferring links from them would be unsafe.

Decision: Store each Annual Conference task's direct prerequisite task IDs in `annual_conference_tasks.dependency_task_ids`. Validate links in the application service against the current edition, reject duplicates and self-links, and detect circular chains before persistence. Keep the raw relationship on the task row so Supabase and the local mock adapter share one atomic contract at the current planning scale. The Work Plan writes the links through **Depends on**; Overview derives the dependency pulse from the same data. Remove the free-text dependency and internal-note inputs without deleting historical note columns or attempting to reinterpret their contents.

Trade-offs: An ID array makes direct prerequisites simple and atomic for the current small per-edition task set, but does not yet support per-edge metadata such as a dependency type, owner, or audit history. Service validation remains necessary because the database cannot express the full directed-cycle rule with a check constraint.

Alternatives considered: Keep a free-text note (not actionable), infer task links from existing notes (ambiguous), add a join table immediately (more schema and adapter complexity before edge metadata is required), or allow UI-only validation (bypassable).

Revisit when: Dependencies need types, dates, per-link ownership, historical edge audit, cross-edition links, or task counts large enough to need SQL graph queries.

## ADR-056: Immutable Annual-Conference Income History With Source-Linked Revenue

Date: 2026-08-08
Status: Accepted

Context: An annual-conference income promise can be reduced, withdrawn, or paid in several instalments. Replacing the expected amount on the visible ledger loses the original commitment and makes the at-a-glance finance totals unreliable. Ticketing and sponsorship will later produce their own payment facts, so manually re-entering their revenue in Finance would create duplicate or conflicting balances.

Decision: Keep one GHS finance entry per income commitment, retain its original amount, and append amendment/cancellation and receipt records. Derive outstanding expected income from the current commitment minus recorded receipts; derive received income only from money actually recorded. Owner-only APIs validate the action and reason, audit it, and call transactional Supabase functions that lock the row before changing it. Continue using the existing edition-scoped `finance.view` capability for Organizer visibility; only Owners mutate finance. Add a source marker for `manual`, `sponsor`, and `ticket`; Finance creates and manages manual rows only, while future ticket/sponsor modules own and publish their source-linked values.

Trade-offs: The ledger adds two tables and three mutation paths, but preserves financial history and permits partial payments. Existing direct “received” income rows remain readable as fully received legacy records without invented receipt rows. The source marker is an integration seam, not a completed ticketing or sponsorship system.

Alternatives considered: Overwrite `amount_minor` with no history (loses the promise), record reductions as unrelated negative income entries (misstates revenue and is hard to audit), make every receipt a standalone income entry (loses the connection to the commitment), or let Finance manually edit ticket/sponsor rollups (duplicates source-of-truth accounting).

Revisit when: Paid ticketing, sponsor contracts, refunds, settlement/reconciliation, or an approval/reimbursement workflow is introduced.

## ADR-055: Best-Effort Slack Announcements for Published Events

Date: 2026-08-07
Status: Accepted

Context: The team wants the existing Slack `#events` channel to reflect newly available events without making Slack a dependency of event creation. Events can be published directly by organizers or promoted from public submissions after approval.

Decision: Add a separate server-only `SLACK_EVENTS_CHANNEL_WEBHOOK_URL` and send a compact announcement after a native event is successfully published or a public submission is approved and published. The announcement's **Open event** action points to the matching public event-detail page on `devcongress.org`, rather than the EMS registration form. Reuse the existing Slack webhook validation and bounded request boundary. Slack delivery is best-effort; failures are logged and do not fail, roll back, or hide the event. Draft events are not announced.

Trade-offs: This keeps the feature inexpensive and small, but a Slack outage can leave a channel announcement missing. EMS and the public event page remain the source of truth. A durable notification outbox can be added later if delivery history or retries become necessary.

Alternatives considered: Make Slack part of the event transaction (couples publication to an external service), announce drafts (creates confusing channel noise), or add a second Slack app (unnecessary because an incoming webhook can target the existing channel).

Revisit when: The channel needs guaranteed delivery, retry controls, announcement editing, or a durable notification audit.

## ADR-054: Signed Inbound Submission Replies With EMS Source of Truth

Date: 2026-08-07
Status: Accepted

Context: Organizers can reply to a rejected community-submission email, but the old Reply-To mailbox is separate from the EMS review queue. The team wants replies visible in the EMS dashboard and optionally announced in Slack without introducing a paid mail-processing service or exposing a public submission lookup token. The root `devcongress.org` domain already uses Zoho MX records, so changing those records would risk unrelated mail.

Decision: Send new community-submission emails with a signed, submission-specific Reply-To address on a dedicated receiving subdomain such as `inbox.devcongress.org`. Resend receives those messages and calls an unauthenticated webhook at `/api/webhooks/resend/inbound`; the Worker verifies the raw Svix signature, validates the HMAC address token, retrieves the full message through Resend, and stores a sanitized plain-text reply in a service-role-only `event_submission_replies` table. The dashboard reads replies through the existing organizer-authenticated submissions endpoint. A configured Slack incoming webhook receives a bounded excerpt and EMS link as a best-effort notification, with Slack state persisted separately from the reply.

Trade-offs: This adds a Resend receiving subdomain, one webhook, one table, and three server-only secrets, but avoids changing existing Zoho routing and keeps EMS durable if Slack is unavailable. Old emails continue to route to the legacy mailbox and are not retroactively imported. Attachments are metadata-only in the first slice, and outbound delivered/bounced tracking remains separate.

Alternatives considered: Keep all replies in the mailbox (no dashboard context), poll a mailbox directly (more provider coupling and operational burden), use a single public submission token (replay and enumeration risk), or make Slack the source of truth (poor auditability and retention).

Revisit when: Reply attachments need download/storage, outbound delivery webhooks are added, the public website owns the entire submission experience, or a dedicated support inbox replaces the current submission workflow.

## ADR-053: Separate Public and Organizer Loading Shells

Date: 2026-08-07
Status: Accepted

Context: The Vue application serves a small set of deliberate public exceptions—registration, CFP, feedback, private speaker intake, volunteer intake, and System Design participant links—alongside the protected organizer console. The shared pre-JavaScript boot screen said “Opening the workspace” for every direct URL, and the eager root app also carried organizer-shell concerns into public page loads. That wording and loading boundary are wrong for attendees and external form users.

Decision: Keep one router and one backend contract, but select a public root (`src/PublicApp.vue`) or the protected organizer root after the initial route resolves. Public routes do not instantiate `src/App.vue` or run its organizer-session query; organizer routes continue to use the existing shell and access gate. Route-aware first-paint markup uses dedicated variants for registration, CFP, feedback, speaker intake, volunteer intake, and the learning room. Vite, the Hono fallback, the local Bun server, and the Cloudflare Pages worker all select the same variant, while public views retain their own data-loading skeletons after Vue mounts. Unknown and protected paths fail closed to the organizer boot variant.

Trade-offs: The public route family is represented in both the TypeScript boot helper and the small Pages worker classifier, so adding a new public exception requires updating both. The shared router and API remain in place, which keeps authorization and route contracts stable while avoiding a separate deployment. Public first paint is still a skeleton rather than server-rendered event content; the actual form waits for its existing public API request.

Alternatives considered: Keep one generic neutral loader (smaller change but still loads the organizer root), remove the first-paint loader (blank and more layout shift), or move every public exception to a separate public deployment immediately (cleaner final boundary but larger migration than this fix).

Revisit when: Public registration and intake pages move to the canonical `devcongress.org` website or need server-rendered event content and independent deployment lifecycles.

## ADR-051: Reuse the Public Registration URL for On-Site QR Entry

Date: 2026-08-06
Status: Accepted

Context: Guests may arrive at a meetup without registering in advance. Staff need a fast way to direct those guests into the existing phone-friendly registration form, while the event-day organizer tools must remain usable from a phone. Creating a second walk-in form or encoding an attendee/check-in credential in a QR code would split registration behavior and increase privacy and operational risk.

Decision: Add a protected `/organizer-console/registration-display/:eventId` route that generates a local QR code from the event’s existing public registration URL. Expose it from the desktop Registration overview and the authenticated phone Events workspace. Keep the QR payload limited to the public form URL; it contains no guest identity, session, or check-in authority. The display is available only when the event has an internal campaign and the public form is accepting registrations, and it provides a direct-form and copy-link fallback for phones.

Trade-offs: Staff need to open the protected display first, and a guest still submits the same name/email form rather than being silently added. The display depends on the public URL remaining valid, but reusing that URL preserves capacity, waitlist, duplicate-email, confirmation, and audit behavior without a second write path.

Alternatives considered: Add a separate walk-in form (duplicates validation and campaign behavior), let QR codes perform check-in (confuses registration with attendance and exposes a stronger credential), or display a QR only on desktop (fails the phone-at-the-door workflow).

Revisit when: Walk-in registration needs staff-entered records, offline capture, payments, or a kiosk mode with a dedicated device policy.

## ADR-052: Shared Monthly Meetup Category Catalog

Date: 2026-08-06
Status: Accepted

Context: Monthly meetups have a different operating pattern from the Annual Conference. Reusing the Annual Conference category taxonomy makes the monthly expense form look more rigid than the workflow requires and prevents organizers from naming costs in the language they actually use. A category created in one monthly ledger should remain useful in later months without duplicating it per event.

Decision: Keep Annual Conference categories and monthly meetup categories in separate domains. Add a shared monthly category catalog with validated display names, expose the catalog in every monthly finance response, and let Owners and Organizers add a category from any monthly meetup. Store expense category names against the monthly ledger, preserve categories found in existing expense records during migration, and do not provide category deletion in this slice so historical totals remain readable.

Trade-offs: The catalog adds one relational table and a small creation flow, but avoids a generic cross-product category system and keeps monthly naming flexible. Categories are shared across all monthly meetups, so an overly broad label can affect future forms; the no-delete rule protects history while a later rename workflow can add explicit migration semantics.

Alternatives considered: Reuse Annual Conference categories (wrong domain semantics), keep a fixed monthly enum (cannot adapt to real meetup costs), create categories separately for every event (repetition across months), or allow free-text expense categories without a catalog (poor reuse and weak server validation).

Revisit when: Monthly finance needs category renaming, archival, per-series category scopes, or reporting across multiple currencies.

## ADR-050: Event-Scoped Monthly Meetup Actuals Without a Budget Baseline

Date: 2026-08-06
Status: Accepted

Context: Monthly meetups happen repeatedly and have an estimated monthly spend, but they do not have a strict budget that organizers need to manage. Reusing the Annual Conference finance model would introduce unnecessary budget and income concepts while making it harder to see what a specific meetup actually cost. Financial records are private operational data and must not be visible to Volunteers or unauthenticated users.

Decision: Add a separate `monthly_meetup_finance_expenses` ledger keyed to `community_events`. Store only GHS integer minor-unit expense records with category, description, paid/unpaid/cancelled state, date, vendor, and notes. Derive monthly actual, paid, unpaid, cancelled, and category totals from the ledger. Expose the workspace only for events resolved as the monthly series and protect both reads and expense mutations with an Owner-or-Organizer boundary. Volunteers and unauthenticated users receive no monthly finance access, and finance is never exposed through general event responses.

Trade-offs: Owners and Organizers can enter monthly expenses, and the rough monthly estimate is intentionally not stored as a budget value. This keeps the monthly workflow honest and small; an optional estimate context can be added without changing the expense record shape.

Alternatives considered: Reuse Annual Conference budgets (adds false budget semantics), put expenses on event tasks (mixes accounting with delivery work), restrict each Organizer behind a separate monthly grant (redundant administration), allow Volunteers to see the ledger (over-shares sensitive data), or hide the route only in the UI (bypassable without server enforcement).

Revisit when: A real approval/reimbursement workflow is needed, or Owners ask for an optional monthly estimate card or a different role boundary.

## ADR-049: Edition-Scoped GHS Finance Visibility and Ledger

Date: 2026-08-05
Status: Accepted

Context: The Annual Conference needs one place to see planned budget, committed spend, paid spend, remaining budget, and income. General Organizer access is intentionally broad enough for event operations, but financial records must not be visible to every Organizer. The existing Annual Conference capability catalogue and Owner-managed People & Access grants provide the narrowest compatible access boundary.

Decision: Add a private Annual Conference Finance workspace backed by relational budget and ledger tables, with a local JSON adapter for development. Store amounts as integer minor units with an explicit GHS currency constraint. Keep budget lines, expense records, and income records distinct, and derive dashboard totals from their explicit states. Owners receive finance visibility by role and remain the only users who can create the first-slice records. Owners may grant finance.view to selected active Organizers for one edition; Volunteers cannot receive finance access. Finance reads are protected by the capability at the server boundary, are never included in public event responses, and all record creation and access changes use the existing audit log.

Trade-offs: The first slice supports a useful at-a-glance ledger without introducing payment-provider, bank-reconciliation, receipt, reimbursement, approval-threshold, or multi-currency complexity. Named finance viewers can see the complete edition finance view but cannot edit it. Owner-only mutations are intentionally conservative until approval and submitter workflows are defined.

Alternatives considered: Add finance to the general Organizer role (over-shares sensitive records), put amounts on work-plan tasks (collapses planning and accounting semantics), expose finance through UI-only navigation hiding (bypassable), or create a new Finance role for every access combination (role explosion).

Revisit when: Expense submitters need access without dashboard visibility, receipts/contracts are introduced, approvals need separation of duties or thresholds, finance operators need write access, or another event type needs the same capability model.

## ADR-049: Separate Volunteer Review and Campaign Boundaries

**Date:** 2026-09-23
**Status:** Accepted
**Context:** Volunteer application reviewers need to read submitted motivation and Accra availability and record internal review notes. Invitation deadlines, previews, quotas, batch control, retry state, and provider delivery diagnostics are operational campaign controls that remain Owner responsibilities. A shared read response made it too easy to expose these fields through a reviewer-capability route.
**Decision:** Keep Directory, Reviews, and Campaign as connected desktop and phone tabs. Require `volunteers.review_applications` for the dedicated Reviews GET and review PATCH routes, and return the same explicit safe DTO from both. Reduce invitation delivery to a boolean based on provider acceptance evidence; attempts alone do not imply a sent invitation. Require Owner authorization for the campaign read and controls, whitelist its response fields, and remove cached campaign data when the session loses Owner access.
**Trade-offs:** Reviewers see only invitation sent/not-sent and cannot diagnose delivery failures; an Owner must open Campaign for operational investigation. The two reads may fetch recipient data separately, but their purpose and authorization remain explicit.
**Alternatives considered:** Keep one role-dependent broad payload (easy to accidentally expose campaign fields), make reviewers Owners to enable review (unnecessary privilege), or add accept/reject membership actions before the volunteer lifecycle is defined.
**Revisit when:** Volunteer selection and membership actions receive an agreed workflow, or reviewer-specific delivery operations need a separately defined capability.

---

## ADR-048: Additive Edition-Scoped Conference Responsibilities

**Date:** 2026-08-05
**Status:** Accepted
**Context:** The Volunteer role intentionally starts with assigned Annual Conference tasks only, but delivery leads need to hand specific sections—such as Timeline, phase management, volunteer-team visibility, intake sharing, or application review—to individual people without promoting them to a broader Organizer role. Applicant records contain contact details, so exposing one Volunteers tab as a single permission would also over-share personal information.
**Decision:** Keep roles as safe defaults and add a code-owned catalogue of additive capabilities stored per Annual Conference edition and membership. Owners manage explicit grants from People & Access. Resolve effective capabilities from role defaults, planning ownership, and edition grants at the server on each protected request; return the same list to desktop and mobile clients for navigation. Keep volunteer-team viewing, intake sharing, and applicant review separate, with applicant PII available only to the review capability. Clear explicit grants when a membership role or status changes, audit every grant/revocation, and keep the new table behind RLS with service-role-only access.
**Trade-offs:** The system gains a small capability vocabulary and another relational lookup on conference requests. Grants are additive only, so Owners cannot subtract role defaults; this avoids contradictory deny rules and preserves current organizer behavior. The catalogue is intentionally limited to Annual Conference rather than becoming an app-wide ACL framework. Volunteer applications remain tied to the 2026 campaign until ADR-016's relational-workflow revisit is completed.
**Alternatives considered:** Add more roles for each responsibility combination (role explosion), expose sections based only on hidden UI tabs (bypassable), promote temporary leads to Organizer (excess privilege), store arbitrary permission strings (unsafe and difficult to audit), or build a generic plugin/ACL framework (premature for one bounded module).
**Revisit when:** Another product area needs individual delegation, deny rules become a real requirement, multi-edition volunteer campaigns replace the 2026 intake store, or capability lookup volume justifies a request-local batch/cache strategy.

---

## ADR-047: Gate Public-Submission Discovery Independently

**Date:** 2026-08-04
**Status:** Accepted for private beta
**Context:** Private-beta testers must exercise the real external submission, moderation, promotion, and email path against the production EMS and Supabase project. Approving a beta submission creates a published canonical event, but devcongress.org must not list it while beta testing is in progress. Organizers still need to inspect the promoted record in the EMS website-shaped preview, and submitter-facing titles and email should not carry test-only decoration.
**Decision:** Keep public-submission intake and public discovery as independent fail-closed Worker controls. `PUBLIC_EVENT_SUBMISSIONS_ENABLED=true` accepts proposals. Only an explicit `PUBLIC_EVENT_SUBMISSIONS_PUBLIC_DISCOVERY_ENABLED=true` allows canonical events whose source is `public_submission` into unauthenticated `GET /api/public/events`; missing, false, or invalid values exclude every such event. The organizer-authenticated, non-cacheable `/api/admin/events-preview*` contract includes them regardless of the public discovery gate. Public submissions retain the submitted title, and internal organizer-created events also retain the name entered by the organizer; the legacy `EVENT_TEST_MODE` marker is no longer applied during event creation.
**Trade-offs:** Beta and production records still share one database and are distinguished operationally by the controlled launch window plus `public_submission` source. Enabling discovery before deleting beta submissions would expose every approved beta record, so reviewed cleanup and zero-row verification are mandatory before launch. No schema migration or test text leaks into public-facing titles and emails.
**Alternatives considered:** Keep a `[TEST]` title marker (visible product noise and brittle data classification), rely on the website not rebuilding (unsafe and non-deterministic), filter only while `EVENT_TEST_MODE=true` (conflates organizer rehearsal with public launch), or add a permanent environment/scope column now (stronger long-term model but larger than the temporary beta need).
**Revisit when:** Private beta ends, real public submissions coexist with acceptance testing, or recurring staged submissions justify an explicit environment or visibility scope in the database.

---

## ADR-046: Separate Website Discovery and EMS Intake Gates

**Date:** 2026-08-04
**Status:** Accepted
**Context:** The Astro website is statically built, so its repository variable can remove or expose the submission route only at build time. The EMS public submission endpoint remains independently addressable and would continue accepting correctly formed requests even when the website form is hidden.
**Decision:** Keep the website's build-time discovery gate and add a separate server-only `PUBLIC_EVENT_SUBMISSIONS_ENABLED` runtime gate to the EMS Worker. Require an explicit case-insensitive `true`; missing, false, or invalid values fail closed before request validation, Turnstile, rate limiting, email, or persistence. Enable both gates for the private beta and disable either one as an immediate launch safety switch.
**Trade-offs:** Operators must keep two non-secret variables aligned during beta and launch. In return, the website controls discoverability while EMS retains an immediate server-side kill switch that does not require rebuilding the static site.
**Alternatives considered:** Rely only on the hidden website route (leaves the API callable), compile the switch into the Worker (requires a deployment to close intake), or remove the endpoint between tests (creates unnecessary code churn and deployment risk).
**Revisit when:** Submission access is managed by a dedicated release-control service or authenticated invite system.

---

## ADR-045: Native Event Creation Publishes by Default

**Date:** 2026-08-04
**Status:** Accepted
**Context:** The native create-event form exposed a “Publish event shell now” checkbox. Its default created a draft record while still opening registration, which made a normal event creation feel like two conflicting states and asked organizers to understand an internal “shell” concept.
**Decision:** The organizer creation flow always creates a published event in the `upcoming` lifecycle and an open registration campaign. Remove the publication checkbox from the form. Treat a future registration opening time as the sole normal creation-time exception: the event remains public while its registration form is scheduled. Preserve the API's explicit `publish_to_website: false` value only for a deliberate non-UI planning-shell integration.
**Trade-offs:** Organizers no longer create private drafts through the normal interface. This removes an unnecessary choice and ensures the public listing, event lifecycle, and registration link agree from the first successful create. Exceptional draft creation remains an intentional integration action rather than an everyday organizer control.
**Alternatives considered:** Keep and rename the checkbox (still asks for an unnecessary decision), default the checkbox to checked (the draft path remains easy to trigger accidentally), or use registration status as publication state (mixes independent public visibility and registration timing concerns).
**Revisit when:** The product adds an explicit multi-step event-planning workflow with a real review gate before public publication.

---

## ADR-044: Independent Event Lifecycle and Registration Introduction

**Date:** 2026-08-03
**Status:** Accepted
**Context:** Creating a website-published event produced contradictory organizer states: publication was marked published while the event lifecycle remained draft. The public registration ticket also reused the event About description, which made inherited or long-form event copy appear as though the organizer had written it specifically for registration. Registration should open with creation by default, but organizers still need to schedule a future opening time during that same flow.
**Decision:** When a newly created event is published to the website, set its operational lifecycle to `upcoming`; retain `draft` only for unpublished planning shells. Create the registration campaign as `open`, while preserving an organizer-supplied future `opens_at` so availability remains scheduled until that timestamp. Store an optional, plain-text registration introduction on the registration campaign, separate from the event About description. Show only that introduction on the RSVP form; show the event About description on the read-only event-details view. Default the registration introduction to blank, validate it at 2,000 characters in both API and database boundaries, and keep updates behind the existing organizer-authorized campaign mutation.
**Trade-offs:** Organizers now manage two intentional pieces of copy, so the workspace must label their destinations clearly. Existing campaigns receive a blank introduction and therefore stop inheriting event About copy on their RSVP form. Published events can no longer remain lifecycle drafts immediately after creation, while unpublished events retain that planning state. Scheduled registration is represented by an open campaign whose availability window has not begun, preserving one campaign lifecycle without pretending the form is currently accepting guests.
**Alternatives considered:** Continue reusing event About copy (caused unexplained registration text), invent a fallback introduction (attributes unsaved copy to the organizer), remove creation-time scheduling (conflicts with the agreed organizer workflow), or keep published events in draft (continues contradictory status reporting).
**Revisit when:** Registration needs structured content blocks, event publication and registration require separate approval workflows, or lifecycle state becomes fully derived from publication and timestamps.

---

## ADR-043: Role-Specific Annual Conference Mobile Workspace

**Date:** 2026-08-03
**Status:** Accepted
**Context:** Organizers need to run the whole Annual Conference workspace when a laptop is unavailable, while volunteers need only their assigned work. The desktop conference workspace is a dense planning tool whose tables and side drawers do not become usable simply by shrinking them onto a phone. Treating mobile as a status-only field companion would also make organizers return to a laptop for normal planning work.
**Decision:** Separate the phone organizer shell into a lightweight Home plus top-level Events and Conference destinations rather than loading both operating surfaces on entry. Provide one dedicated Conference phone route with two capability-derived products. Organizers receive mobile versions of the complete Annual Conference workspace: Overview, filtered Work Plan, full task creation/editing, Timeline, planning-gap repair, phase creation/editing/reordering/deletion, edition switching/creation, and 2026 Volunteer intake/applications. Volunteers receive a distinct Overview and My Tasks experience only. Continue deriving authority from the API: volunteers receive assigned tasks only, never receive internal notes, and can change status only; organizer controls follow the returned task, phase, and edition capabilities. Use full-screen task and edition flows, stacked forms, compact lists, and fixed thumb navigation instead of desktop tables. Redirect dedicated mobile URLs back to their full-console equivalents when opened on a larger viewport.
**Trade-offs:** The mobile and desktop presentations must remain behaviorally aligned as features evolve, although both reuse the same API, policy, query keys, task form, and task drawer. The phone workspace exposes consequential planning mutations, so confirmation and server authorization remain mandatory. It depends on the existing complete work-plan response and client-side filtering, which is appropriate for the current plan size but may need server pagination if editions grow substantially.
**Alternatives considered:** Make the desktop planner responsive (retains desktop information density and fragile drawers), provide a status-only companion (does not meet organizer needs), give volunteers the organizer UI with disabled controls (reveals irrelevant structure and weakens role clarity), or build a separate native app (duplicates authentication, policy, and delivery effort).
**Revisit when:** Conference plans require server-side pagination, offline operation becomes necessary, day-of runbooks require an incident-oriented mode, or another organizer capability is added to desktop without a corresponding mobile workflow.

---

## ADR-042: Deep Annual Conference Module Boundaries

**Date:** 2026-08-03
**Status:** Accepted
**Context:** Annual Conference behavior had accumulated across Hono route handlers, Supabase/mock sentinel wrappers, access helpers, client route guards, and two large planning views. The seams carried security-sensitive sequencing—membership lookup, assignment policy, schedule validation, redaction, persistence, and audit—and Work Plan and Timeline independently recalculated the same phase-scoped state.
**Decision:** Treat Annual Conference as one feature module with five explicit boundaries. Hono remains the transport adapter; an application service owns use-case sequencing and stable domain errors; one repository selects Supabase or mock storage once per request; one resource-aware policy derives authorization, visibility, redaction, and response capabilities; one pure indexed read model derives phase-scoped summaries, health, ownership, workstreams, and planning gaps; and one shared Vue workspace controller owns query, phase scope, task selection, refresh, and task mutation lifecycle. Keep all existing URLs and response fields stable. Use explicit service and repository methods instead of a generic command bus or generic CRUD.
**Trade-offs:** The feature now has more named modules and contracts, but each boundary hides substantial behavior already shared by multiple callers. Mock and Supabase implementations must preserve one repository contract. The shared controller deliberately leaves ledger filters, phase-editor state, animation, and pagination in their owning views to avoid replacing two large components with one god composable. Runtime performance gains are structural: aggregate calculations are linear, independent Supabase phase/task reads overlap, and organizer data remains intent-loaded.
**Alternatives considered:** Keep route-local orchestration (security and audit behavior stays seam-dependent), create one generic command/event bus (small interface but weaker discoverability), split edition/phase/task into separate repositories (exposes aggregate coordination), move every page concern into one composable (creates another monolith), or introduce CQRS/materialized views now (unsupported by current scale).
**Revisit when:** Annual editions require server-side pagination or SQL projections, audit writes must be transactionally atomic with mutations, or another conference surface needs capabilities beyond task/phase planning.

---

## ADR-041: Assignment-Scoped Conference Task Editing

**Date:** 2026-08-03
**Status:** Accepted
**Context:** Conference tasks have one accountable owner and optional collaborators, but the first organizer implementation allowed every owner or organizer to modify every task. That made assignment informational rather than an authorization boundary and allowed unrelated members to change another team's delivery details.
**Decision:** Treat normalized accountable-owner and collaborator emails as the task-edit boundary for organizers and volunteers. The platform owner is an explicit administrative override and may create editions and tasks, manage phases, and edit every task. The edition planning owner, currently Ann for 2026 through `task_creator_email`, retains the same full planning control for that edition. Other organizers retain conference-wide read access but may edit only assigned tasks. Volunteers continue seeing assigned tasks only and remain limited to status changes. Enforce the rule in the API before ownership or schedule processing, and mirror it in the task drawer with a visible explanation when editing is unavailable. Canonicalize legacy spreadsheet name assignments to active membership emails only when the name uniquely identifies one active member.
**Trade-offs:** The platform owner can override task accountability for recovery and administration, so audit history remains important. Email-backed assignment remains the temporary identity link, and organizers can still read unrelated conference tasks even when they cannot edit them. Reassigning accountability can remove the former organizer's edit capability immediately. Ambiguous legacy names remain unchanged for manual review instead of being guessed. Volunteers remain less capable than assigned organizers because they cannot change task details.
**Alternatives considered:** Preserve role-wide editing for every organizer (too broad), hide edit buttons without API enforcement (bypassable), deny the platform owner an administrative override (conflicts with the platform role and recovery expectations), authorize legacy display names (ambiguous and spoofable), or limit all non-planning members to status-only updates (too restrictive for accountable organizers and collaborators).
**Revisit when:** Edition engagements replace platform membership emails, workstream leads need scoped authority, individual fields require separate approval capabilities, or platform-owner overrides require an approval workflow.

---

## ADR-040: Edition-Owned Conference Phases and Target-Date Timeline

**Date:** 2026-08-02
**Decision:** Model delivery phases as edition-scoped relational records and keep task phase assignment nullable. Make phase the primary operating scope for Work plan and Timeline: default both views to the current phase, fall forward to the next phase outside an active window, and derive all visible metrics, workstreams, deadlines, risks, and planning gaps from the selected scope. Organizers may switch to another phase, **No phase**, or the entire conference. Reuse each edition's `task_creator_email` as its planning-owner capability for task creation, phase management, and next-edition creation. A new edition may select an active organizer or inherit the latest edition's owner. Keep target dates optional, but surface missing dates as timeline attention and reject an assigned date after its phase end at both the API and database boundaries. Derive conference-health signals from the task and phase records rather than persisting a second progress model: actual completion stays separate from planning confidence, and readiness remains **Needs planning** while any task in the selected scope lacks a phase or target date.
**Why:** The 2026 checklist must be classifiable without inventing assignments, while future conferences need a variable number of phases and a durable way to hand planning ownership forward. A separate phase table preserves edition history and makes the timeline derive from the same dates used to validate tasks.
**Tradeoffs:** Only confirmed kickoff work is initially assigned to Phase 1; every other task remains in **No phase**, so the timeline is intentionally incomplete until organizers finish classifying and dating the plan. Reusing the task creator as planning owner keeps one clear capability but does not yet support separate task-creation and phase-management delegates. The 2026 volunteer workflow remains edition-specific while overview, work plan, phases, and timeline become year-aware.
**Alternatives considered:** Hard-code two phase columns on tasks (cannot support later editions), store phase names directly on tasks (duplicates dates and breaks referential integrity), or require every target date immediately (would block safe migration of the existing checklist).

---

> ADR entries explain WHY — not what was built, but why it was built that way.

---

## ADR-040: Fail-Closed Assigned-Work Access for Annual Conference Volunteers

**Date:** 2026-08-03
**Status:** Accepted as the first active-edition access slice
**Context:** DevCongress volunteers need to sign in and work inside the Annual Conference without seeing year-round Events, attendance, feedback, access administration, private applicant records, or unrelated conference work. Existing authentication recognized only owners and organizers, and the global API middleware treated every authenticated membership as a potential organizer boundary.
**Decision:** Add a narrow `volunteer` membership role to the existing Google OAuth and app-owned session flow. Route that role to the active Annual Conference and allow only the overview and work-plan routes. At the API boundary, keep owner/organizer as the default allowlist and admit volunteers only to annual work-plan reads and individual task patches. Filter reads by normalized membership email matching the task's accountable owner or collaborators, remove `internal_note`, and allow patches only when the request contains exactly one `status` change for an assigned task. Owners and organizers can assign active volunteers through the existing ownership controls; ADR-041 subsequently narrows their task editing to assignment scope unless they are the edition planning owner.
**Trade-offs:** The first slice represents active-edition volunteer access with a platform membership role because December 2026 is the only live annual workspace. That is simpler and immediately auditable, but it is not the final multi-edition people model. Task assignment depends on stable membership emails, volunteers cannot edit task details, and broader conference modules will require explicit capability rules before they are exposed.
**Alternatives considered:** Hide organizer navigation only (does not protect APIs), give volunteers organizer access (excessive privilege), expose the whole conference plan read-only (violates assigned-work scope), create a second volunteer app (duplicates auth and conference foundations), or build the complete person/engagement/capability schema before any access (correct long term but larger than the active-edition need).
**Revisit when:** A second annual edition is active, volunteers need workstream-wide rather than assignment-only access, speaker or sponsor collaborators sign in, task comments/files need separate visibility, or edition engagements can replace the temporary platform-level volunteer role.

---

## ADR-039: Variable-Controlled Prefix and Manual Cleanup for Pre-Launch Event Testing

**Date:** 2026-08-02
**Status:** Superseded by ADR-047 and the 2026-08-06 real-event naming policy
**Context:** DevCongress needs trusted testers to exercise the real hosted event-creation, submission, moderation, publication, and notification paths before opening them publicly. A separate development database and permanent development deployment are not currently affordable, while merging a full test-data lane would add product and schema work that is not required for this short acceptance period.
**Decision:** The former server-only `EVENT_TEST_MODE=true` workflow is retained only for identifying and cleaning legacy `[TEST]` records; it is no longer consulted when creating organizer events or accepting public submissions. Public-submission intake and discovery remain controlled by their independent gates. The local, service-role-only cleanup command remains dry-run-first, discovers promoted events through their submission relationship as well as the fixed prefix, requires the exact `DELETE_TEST_EVENT_DATA` confirmation to execute, deletes canonical events before submissions, and verifies that no matching application records remain. Preserve the append-only administrator audit ledger and acknowledge that email already accepted by the provider cannot be recalled.
**Trade-offs:** Legacy test and production records still share one schema and failure domain. New organizer events are no longer visually marked, so acceptance-test data must use the public-submission source/gates or an explicitly supplied dummy title and must be reviewed before cleanup. The fixed prefix remains the cleanup selector for legacy rows. The REST deletes are ordered and safely repeatable but are not one database transaction.
**Alternatives considered:** Provision a second Supabase project and development URL (current cost constraint), add permanent test/production scope columns and feeds (safer long-term but larger than the pre-launch need), delete all recently created records by timestamp (could capture legitimate concurrent work), or delete all submissions indiscriminately (unacceptably broad).
**Revisit when:** The public submission form is opened generally, testing overlaps real submissions, a recurring acceptance environment is needed, or cleanup must be atomic across all related records.

---

## ADR-038: Durable Community-Submission Decision Notifications

**Date:** 2026-08-02
**Status:** Accepted
**Context:** Public event submitters previously received an opaque receipt but no email, status page, or moderation decision. Sending Resend mail inline without durable state could lose a notification after the submission or decision had already committed, while coupling provider failure to moderation could incorrectly roll back an approved or rejected record. A single rejection note also could not safely serve both private organizer context and submitter-facing explanation.
**Decision:** Create a service-role-only `event_submission_email_deliveries` outbox with one idempotent record per submission and applicable kind: receipt, approved, or rejected. Queue the receipt through a database trigger in the same transaction as intake, and queue approval/rejection inside their existing locked moderation functions. Attempt delivery after persistence, using Cloudflare request-lifetime background work when available and an awaited fallback in Bun/test runtimes. Record only `pending`, provider-`accepted`, or `failed`; never call provider acceptance delivery. Use stable per-decision idempotency keys and let organizers retry failed deliveries without repeating the moderation transaction. Keep rejection category and optional organizer-facing message separate from the private internal note; email templates cannot receive the internal note, and audit metadata records only category plus content-presence booleans.
**Trade-offs:** Provider acceptance does not prove inbox delivery, and delivery/open state remains unavailable until verified Resend webhooks exist. A queued record can survive a provider outage or interrupted request, but recovery currently depends on the immediate dispatch attempt or an organizer retry rather than a scheduled queue drain. Email content is rendered from the immutable submission decision fields at send time instead of storing duplicate HTML in the database.
**Alternatives considered:** Send email before committing the decision (provider success could precede a failed moderation write), send best-effort after the write without an outbox (lost notifications cannot be discovered or retried), email the internal note (violates its private-review purpose), use one mutable decision row for email state (cannot represent receipt and decision deliveries independently), or mark messages delivered from the Resend API response (overstates provider evidence).
**Revisit when:** Resend webhooks can be signature-verified against raw bodies, queue volume justifies a scheduled drain or Cloudflare Queue consumer, a request-changes workflow needs a fourth notification kind, or retention policy requires snapshotting rendered email content.

---

## ADR-037: Role-Based, Code-Owned Email Identities and Subjects

**Date:** 2026-08-02
**Status:** Accepted
**Context:** Events Management sends attendee registration notices, waitlist promotions, organizer-authored event updates, and speaker archive requests, with community-submission decisions and annual-conference communication planned next. A meetup-specific sender title would misrepresent conference or external-event messages, while environment-owned display names could drift independently between local and deployed runtimes. Subjects were also distributed across templates and UI presets, making it difficult to audit every recipient scenario before adding another send path.
**Decision:** Keep two durable, role-based sender identities in `lib/email/scenarios.ts`: `DevCongress Events <events@updates.devcongress.org>` for attendee, event, community-listing, and conference-attendee communication; and `DevCongress Speakers <speakers@updates.devcongress.org>` for monthly and annual speaker communication. Keep these non-secret identities code-owned rather than environment-overridable. Retain monitored Reply-To mailboxes and provider credentials as deployment configuration. Generate active transactional subjects and blast presets through the same registry, normalize subjects to one line, cap them at 160 characters, and list planned scenarios without claiming delivery exists. Internal moderation notes never become submitter-facing email copy; ADR-038 activates community receipt and decision subjects through a durable outbox.
**Trade-offs:** Changing a sending address now requires a reviewed code deployment as well as Resend domain verification, but an old runtime variable cannot silently restore a series-specific identity. Two identities provide less campaign-level branding than a sender per programme, while remaining recognizable and stable for recipients. Organizer-authored blast subjects stay editable because they describe event-specific content, but the final provider subject is normalized and bounded by the shared policy.
**Change procedure:** Update `EMAIL_SENDERS`, the affected scenario entries and subject builders, policy tests, Resend domain verification, Reply-To configuration if needed, environment documentation, and this ADR. Preview representative HTML and text emails, run the complete test/build suite, then verify the deployed sender and subject with a controlled recipient before wider delivery.
**Alternatives considered:** Keep sender display names in Worker variables (allows silent environment drift), create a sender identity for every event series (does not scale across community listings and annual editions), use one sender for speakers and attendees (weakens recipient context), or add planned community subjects directly to send handlers (would bypass the required delivery ledger).
**Revisit when:** DevCongress introduces a separately staffed communications mailbox, sending reputation requires domain separation, legal requirements demand a different sender or footer, or a new recipient relationship cannot be described honestly as Events or Speakers.

---

## ADR-036: Relational External-Event Moderation With Explicit Promotion

**Date:** 2026-08-01
**Status:** Accepted
**Context:** The public website needs a low-friction event-proposal form, but a static client cannot safely write canonical events or hold privileged credentials. An older preview conflated approval with event classification and predated the current fail-closed public-write boundary. External listings must keep their real organizer and must not become DevCongress programming merely because the team permits them to appear.
**Decision:** Store public proposals in a dedicated service-role-only relational `event_submissions` table. Verify the purpose-specific Turnstile action and an explicit `devcongress.org` hostname allowlist before consuming atomic client/email rate limits. Keep proposals separate from canonical events until an authenticated organizer approves them. Promote approval through a transactional, idempotent database function guarded by a unique source-submission key. Model ownership, series, format, source, moderation, and publication independently. Preserve `/api/public/meetups` as the DevCongress-owned compatibility feed and add `/api/public/events` for generic published discovery. Keep the initial review UI to Approve & publish or Reject while requiring an explicit publication choice at the API boundary.
**Trade-offs:** The website and Worker Turnstile configuration must be deployed together. The first UI does not expose approve-as-draft even though the model supports it. Proposals have no public status endpoint or submitter edit loop. ADR-038 adds durable receipt and decision notifications without exposing private moderation state publicly.
**Alternatives considered:** Let Astro write Supabase directly (would expose or overgrant credentials), create canonical draft events before review (mixes untrusted proposals into operations), reuse `series_type` or an official/community classification (conflates independent taxonomy), broaden `/api/public/meetups` (breaks its established semantics), or replay the abandoned preview branch (predates current schema, security, and UI foundations).
**Revisit when:** A request-changes or submitter-auth workflow is justified, rejected-record retention is agreed, or DevCongress begins co-owning external events.

---

## ADR-035: Database-Owned Quiz Runtime

**Date:** 2026-08-01
**Status:** Accepted
**Context:** Hosted quiz sessions, questions, and responses were stored as whole arrays in `app_json_documents`. Every answer submission read multiple arrays, inserted a response, and updated the participant score in separate writes. Worker-local serialization could not prevent two isolates from accepting the same answer, losing a score update, releasing the same next question concurrently, or overwriting unrelated room state. The presenter and every participant also repeatedly downloaded collections so application code could calculate counts and rankings.
**Decision:** Store hosted `quiz_sessions`, `quiz_questions`, and `quiz_responses` relationally beside `quiz_participants`, while preserving the existing repository functions and local JSON implementation for development. Enforce join-code, question-order, answer, range, and lifecycle invariants with PostgreSQL constraints. Use short, service-role-only database functions for answer acceptance/scoring, presentation reset, question release/reveal, timed advancement, and reorder operations. Return counts, answer distribution, leaderboard ranks, and the requesting player's response through one stable SQL aggregation function. Keep compatibility documents after backfill for a rollback window, but remove these domains from the hosted document writer.
**Trade-offs:** Deployments must apply two ordered quiz migrations before the new server code. Scoring rules now exist in both SQL and the local fallback and must remain parity-tested. User-profile lifetime points still use the legacy user repository after the participant transaction; room score and leaderboard correctness no longer depend on that secondary update. Direct public Realtime subscriptions remain disabled because participant authorization is device-scoped at the API boundary; the relational schema is ready for a later secured broadcast layer without exposing correct answers.
**Alternatives considered:** Keep serializing JSON in each Worker (cannot coordinate isolates), add a lock around the document row (retains high-contention whole-array rewrites), move room state to a Durable Object immediately (adds another source of truth and operational surface), expose relational tables directly to anonymous clients (weakens the current authorization boundary), or encode all presentation behavior in triggers (hides explicit user actions and makes failures harder to reason about).
**Revisit when:** Participant-scoped signed tokens allow secure Realtime subscriptions, user profiles move relationally, scoring rules change, historical runs need retention rather than reset, or concurrent rooms approach the Free Plan's Realtime limits.

---

## ADR-034: Database-Owned System Design Participant Names

**Date:** 2026-08-01
**Status:** Accepted
**Context:** System Design aliases and participant-edited names were checked case-insensitively in application code, but hosted participant state lived inside the `app_json_documents` compatibility row. Write serialization existed only inside one Worker isolate, so simultaneous joins or renames handled by different isolates could both accept the same room name or overwrite participant changes.
**Decision:** Move quiz participant records to a dedicated Supabase `quiz_participants` table while retaining the JSON implementation only as the local-development fallback behind the existing participant repository functions. Store a normalized `nickname_key` for System Design participants and enforce unique `(quiz_session_id, nickname_key)` and `(quiz_session_id, user_id)` constraints in PostgreSQL. Let participant-edited conflicts surface as the existing `409 nickname_taken` response. For generated aliases, treat a unique-constraint violation as normal contention, reload the room names, and retry with another friendly alias. Backfill compatibility records without deleting the source document during the rollback window, and make user-history merges a short database transaction.
**Trade-offs:** Quiz participants now deploy with a schema migration and can no longer be treated as an arbitrary compatibility array in hosted mode. ADR-035 subsequently moved sessions, questions, and answers to relational storage; users remain on the JSON bridge. PostgreSQL `lower()` provides the durable case-insensitive key after the application has performed NFKC and whitespace normalization.
**Alternatives considered:** Keep the existing preflight duplicate check (cannot prevent cross-isolate races), serialize the entire JSON document with a database RPC (deepens reliance on the whole-array bridge and still leaves other participant writes awkward), coordinate names in Worker memory or KV (not a transactional source of truth), or migrate the full quiz domain immediately (larger than the identity correctness problem requires).
**Revisit when:** Quiz sessions and answers move to relational tables, live room coordination adopts a Durable Object, participant history gains a retention policy, or verified attendee identity replaces ephemeral room labels.

---

## ADR-033: Dual-Bound Organizer Sessions With A Context-Preserving Idle Pause

**Date:** 2026-08-01
**Status:** Accepted
**Context:** Organizer sessions were protected by secure, opaque cookies and a 12-hour server expiry, but an open tab could retain previously fetched organizer data and look usable until its next protected request. Organizers need a practical inactivity limit without abruptly losing their working context.
**Decision:** Keep the existing 12-hour absolute session lifetime and add a server-enforced 30-minute inactivity limit based on the session's authenticated `last_seen_at`. Treat absent or malformed activity timestamps as expired. The client resets its local inactivity clock only for meaningful input, warns at 28 minutes with a two-minute pause layer, revalidates immediately when the tab becomes visible, and refreshes the server session only while the organizer is actively using the workspace. On expiry, clear cached organizer data and local Supabase state, revoke the cookie best-effort, and present a minimal sign-in handoff rather than leaving a protected page visible.
**Trade-offs:** A user who returns after 30 minutes must sign in again, and a browser with an active Google session may complete that sign-in with little friction. The browser timer is a usability layer rather than a security authority; the Worker still rejects idle sessions independently. Five-minute active refreshes add small authenticated traffic but avoid continuous polling while a tab is idle.
**Alternatives considered:** Rely only on the 12-hour hard limit (too long for an unattended organizer device), silently redirect at timeout (loses context and feels abrupt), poll continuously (unnecessary traffic), or track mouse movement alone (can keep a session alive without intentional use).
**Revisit when:** Organization-level policy requires a shorter or configurable idle threshold, long-running forms need draft recovery, WebAuthn re-authentication is introduced for sensitive operations, or the console becomes a shared-device workflow.

---

## ADR-032: Session-Scoped Navii Avatars And Final Learning-Room Standings

**Date:** 2026-07-31
**Status:** Accepted
**Context:** Room-scoped names make the per-question reveal understandable, but participants also need a visual identity and a clear closing moment. A shared final leaderboard helps the room recognize the overall outcome, while sending the full ranking to every phone would unnecessarily expose other participants' scores and labels.
**Decision:** Give every System Design session participant a deterministic Navii avatar seeded from the participant record ID, so the immutable avatar remains paired with that participant's default or edited room name throughout one run. Use avatars on the authenticated presenter's final top-ten leaderboard, while keeping per-question results as aggregate answer bars. When the room finishes, return only the requesting participant's own name, avatar seed, position, and participant count to their phone; do not return scores or the full System Design leaderboard publicly. Render the phone finish card with only the participant avatar, name, and position. Trigger one confetti burst only for positions one through five, with a static reduced-motion fallback.
**Trade-offs:** System Design now has a competitive closing rank even though its questions remain discussion-led. Position uses the existing score calculation and deterministic join order to break equal scores. The presenter shows the top ten rather than an unbounded room list, while attendee phones deliberately receive a minimal personal result.
**Alternatives considered:** Use names without avatars (weaker visual continuity), seed avatars from display names (duplicate or changed names could collide), send the complete leaderboard to every phone (unnecessary identity exposure), celebrate every participant (dilutes the requested top-five distinction), or add a new avatar service (unnecessary because `@usenavii/core` already renders deterministic avatars locally).
**Revisit when:** Tied ranks need shared positions, the room wants a non-competitive mode, participant-scoped API tokens replace device/user IDs, or final leaderboards need more than ten visible entries.

---

## ADR-031: Room-Scoped Participant Identity With Presenter-Only Response Labels

**Date:** 2026-07-31
**Status:** Accepted; final standing behavior extended by ADR-032 and name persistence extended by ADR-034.
**Context:** System Design facilitators need a readable post-question response summary without requiring participant accounts. Identity setup belongs to participants during the QR lobby, not to an organizer setting on the saved scenario workspace, and per-person reveal cards do not scale to a full room.
**Decision:** On join, assign every participant a unique server-generated friendly name and a participant-scoped avatar. Let that participant keep or edit only their room name from their phone while the session is waiting; the avatar cannot be changed. Validate edited names as 1–24 character room labels, reject duplicates case-insensitively, and authorize the public edit with the participant record and originating device ID. Close edits when the facilitator starts the first question. Persist the chosen label on the session participant record. Present question responses only as four aggregate bars containing the option, participant count, and percentage; do not return per-answer respondent identities. Keep the System Design leaderboard out of public attendee state.
**Trade-offs:** Edited labels can be inaccurate or playful because they are not authenticated. Device ownership is the lightweight authorization boundary for this account-free room. ADR-034 later moved participant labels to relational storage for database-enforced uniqueness, while session phase and answers remain compatibility data. Names and answers remain ephemeral run data and are cleared together when a completed room is reopened.
**Alternatives considered:** Require organizer or attendee accounts (too much friction for QR participation), make the organizer choose a room-wide naming mode (puts participant identity work in the wrong workflow), make names mandatory before joining (slows scanning), keep names permanently generated (less useful for discussion follow-up), allow avatar changes (weakens stable visual recognition), or render every respondent beneath their answer (does not scale and unnecessarily expands identity exposure).
**Revisit when:** Learning-room runs move to relational or durable realtime persistence, participant-scoped tokens replace device ownership, verified attendance identity is required, or historical participant-level analytics are intentionally introduced with a retention policy.

---

## ADR-030: Reusable System Design Content With Independent Live Runs

**Date:** 2026-07-31
**Status:** Accepted
**Context:** The System Design workspace already owns each meetup's saved scenario, source link, facilitator, and recap. The first learning-room implementation placed question preparation in a replacement setup page and copied the meetup end time into the live session, so historical meetups immediately appeared finished and could only open a completion slide. Organizers need to reuse any previous meetup that still has a System Design source link.
**Decision:** Keep the saved System Design page as the persistent organizer workspace and add exactly five generated, reviewable learning questions to it. A saved System Design source keeps that workspace available even when an older checklist record says the monthly workflow was disabled. Open the presenter in a new browser tab on a standalone route outside the admin shell, with no admin navigation or editing links; mark that route organizer-protected and keep every facilitator mutation behind the existing HTTP-only organizer session. Treat a presentation as a temporary run of the persistent content: meetup dates never expire System Design learning rooms; opening a completed room clears only that room's prior anonymous participants, responses, and runtime phase fields, then starts a fresh waiting lobby while preserving the scenario and questions. Opening a waiting or active room resumes it.
**Trade-offs:** The compatibility JSON model still stores the question set and current run under one quiz-session identity, so restarting intentionally discards the previous anonymous pulse instead of retaining run history. This keeps the first implementation direct and avoids introducing a second live-run schema before reporting is required. Polling remains the realtime mechanism.
**Alternatives considered:** Replace the System Design page with a dedicated learning-room builder (breaks the established artifact workflow), permanently close rooms at the meetup end time (prevents historical reuse), show a read-only completion page for old rooms (does not support another learning session), or introduce separate template/run tables immediately (cleaner history, but unnecessary until multiple-run reporting is required).
**Revisit when:** Organizers need historical per-run analytics, concurrent presentations of one scenario, durable realtime coordination, or the compatibility JSON domains move to relational persistence.

---

## ADR-029: Native Email-Only Event Blasts Through Isolated Resend Segments

**Date:** 2026-07-30
**Status:** Accepted
**Context:** Organizers need to send a useful event update before a registered event, including scheduling it, without reconnecting Luma or turning registration operations into a general multi-channel marketing product. The first operating limit is 100 confirmed guests per blast, but an artificial monthly blast cap would prevent normal event follow-up. Provider plan/quota errors must not leave organizers with an opaque failure or a partial audience.
**Decision:** Add a native **Blasts** workspace beside transactional registration email state. It accepts a plain-text subject and message, targets the current confirmed registrations only, and creates a new Resend Contact Segment per blast before requesting a Resend Broadcast send or scheduled send. Use a separate server-only `RESEND_BROADCASTS_API_KEY`, rather than widening the transactional key. It must be a Resend **Full access** key: Resend's only restricted option is sending-only access, which cannot create the Contacts and Segments required by this workflow. Persist message metadata and provider IDs in `event_blasts`, but retain attendee email only in the existing registration table. Reject sends above 100 recipients; do not pick the first 100. If configuration or plan/quota capacity is unavailable, preserve the blast in a friendly `needs_capacity` state and do not send any subset.
**Trade-offs:** Per-blast segments leave operational provider records and use Resend's global contact model, but create the clearest recipient snapshot and avoid a shared all-attendees audience. The first release is intentionally plain text and does not offer templates, per-recipient variables, cross-event segments, or editing/cancelling an already scheduled provider broadcast. Provider acceptance is still not proof of inbox delivery; delivery webhooks remain a later addition.
**Alternatives considered:** Integrate Luma (would surrender the native registration source of truth), send through the transactional batch endpoint (does not provide provider-owned scheduling/unsubscribe mechanics), build a Worker cron queue now (more delivery machinery than the initial scale needs), or allow arbitrary recipient selection (adds privacy and accidental-send risk).
**Revisit when:** Events routinely exceed 100 confirmed guests, organizers need cancellation/editing of a scheduled blast, delivery/open metrics become an operational need, or email updates need a consent/topic model beyond event logistics.

---

## ADR-028: Immediate Places With Contextual Registration Operations

**Date:** 2026-07-29
**Status:** Accepted
**Context:** Free meetups do not require organizers to approve individual guests. The earlier campaign UI exposed `auto_confirm` and `waitlist_enabled` as monthly organizer settings, mixed capacity controls, guest actions, and email retries on one long page, and displayed waitlist/no-show concepts even when they had no operational meaning.
**Decision:** Give every registration a place immediately while capacity remains, then place overflow registrations on the waitlist automatically. Keep the legacy database flags as internal compatibility fields fixed to that policy and reject organizer API attempts to change them. When an organizer cancels a confirmed guest, atomically promote the oldest waitlisted registration and queue a distinct transactional promotion notice; cancelling a waitlisted guest does not trigger promotion. Structure the organizer Registration area as **Summary**, **Guests**, **Form & Capacity**, and **Emails**. Show waitlist information only when overflow exists and calculate no-shows only after the event ends. Limit Emails to transactional receipt/waitlist/promotion delivery state and failed retries; do not add broadcasts, bulk messaging, exports, marketing analytics, pending approval, or an organizer-facing monthly auto-confirm setting.
**Trade-offs:** Organizers cannot pause automatic allocation independently of closing the campaign or manually reorder/promote the waitlist. Oldest-first promotion is predictable and avoids a new discretionary admission surface; the shared campaign lock prevents registration and cancellation races from over-allocating capacity. The focused workspace reduces accidental policy changes and keeps privacy-sensitive guest operations distinct from campaign configuration and transactional delivery.
**Alternatives considered:** Keep both booleans as organizer settings (creates contradictory monthly behavior), show every metric at all times (makes zero-value waitlists and pre-event no-shows look meaningful), add a general communications tab (expands authorization, privacy, audit, and abuse scope), or combine historical external registrations with native guests (misrepresents data provenance).
**Revisit when:** Paid registration introduces explicit reservation/payment states, organizers need a documented waitlist-priority exception, or another event type requires approval-based admission.

---

## ADR-027: Missing Campaign Means Registration Was Not Managed Internally

**Date:** 2026-07-29
**Status:** Accepted
**Context:** Historical events may have registration links and attendance imported from an external provider but no native `event_registration_campaigns` row. The organizer registration views previously treated that absence as a generic `404` and offered a development-only fictional guest simulation, which made it harder to tell historical data from real DevCongress registrations.
**Decision:** For an existing event, treat the absence of a registration campaign as an explicit `managed_internally: false` read state. Show organizers that registration was not managed in this app and direct them to historical Attendance data when available. Do not synthesize guests, create a campaign during a read, or retrofit an old event automatically. Keep unknown events as `404`. Every new event created through the active native command still receives a private draft campaign, and the command removes the event if campaign provisioning fails.
**Trade-offs:** Campaign absence is now meaningful compatibility state for historical records, so a manually corrupted future event would present the same state until repaired. The native creation invariant and server-side write checks prevent normal product flows from producing that mismatch. Historical external guest data remains separate from the native registration tables.
**Alternatives considered:** Keep returning a campaign `404` (conflates valid history with missing data), preserve the fictional preview (looks like guest data without being evidence), create missing campaigns on GET (a hidden write that could misclassify history), or add a new registration-mode column solely for existing records (unnecessary while campaign presence and the native creation invariant already define the boundary).
**Revisit when:** Organizers need to migrate an external guest list into native registration, another first-party registration provider is introduced, or event/campaign creation moves into one database transaction.

---

## ADR-026: Fail-Closed Public Boundaries and Relational Security State

**Date:** 2026-07-28
**Status:** Accepted; supersedes ADR-025 and the JSON-link portions of ADR-015/ADR-016.
**Context:** The security audit found that per-isolate throttles, optional public verification, whole-document one-time links, cached duplicate responses, and login-time role snapshots were insufficient for a multi-Worker production app. A public attendance response and direct anonymous Supabase feedback policies also bypassed the intended privacy and validation boundaries.
**Decision:** Public writes fail closed in production unless Turnstile and the atomic Supabase rate limiter are available. Registration and CFP return non-enumerating acknowledgements. CFP proposals move to relational rows with a normalized partial unique index so concurrent Workers cannot overwrite or duplicate active submissions. Speaker links move to a relational, hash-only table with atomic claim/consume/release functions. Organizer sessions resolve the current membership role and are revoked on role/status changes. Public contracts revalidate URLs and never include attendance identity. The Pages proxy remains the same-origin browser boundary, enabling `SameSite=Lax` `__Host-` cookies and strict origin checks without cross-site session cookies.
**Trade-offs:** A Turnstile or rate-limit-store outage temporarily disables public submissions instead of accepting unverified writes. Raw speaker links cannot be recovered or reused after issuance; a failed email retry creates a new link. Deployment must coordinate the database migration, Worker, Pages, and Turnstile secret. Cloudflare edge controls and production alerting remain necessary for volumetric attacks.
**Alternatives considered:** Keep best-effort per-isolate limits (bypassable across Workers), retain recoverable tokens (larger database-read blast radius), accept public writes when security dependencies fail (unsafe), or use cross-site session cookies for direct Worker calls (unnecessary with the Pages proxy).
**Revisit when:** Public forms move to a different origin, participant-scoped quiz authorization is designed, remaining compatibility domains become concurrent/high-value, or an edge security policy can replace part of the application limiter without reducing coverage.

---

## ADR-025: Free Meetup Registration Without a Turnstile Dependency

**Date:** 2026-07-28
**Status:** Superseded by ADR-026.
**Context:** The registration browser bundle had a baked-in Turnstile site key while the registration API could run without `TURNSTILE_SECRET_KEY`. A visitor could therefore complete the visible human check successfully and then receive a server `503` because the two sides disagreed about whether verification was configured. Free monthly meetup registration is a low-volume name/email flow, and making an external challenge a hard prerequisite adds both friction and a third-party availability failure to the primary attendee action.
**Decision:** Do not use Turnstile on native free-event registration. Keep server-side schema validation, a best-effort twenty-attempt-per-ten-minute client network limit, one active registration per normalized campaign/email, atomic campaign locking and capacity allocation, server-only Supabase access, and RLS. Ignore obsolete Turnstile fields from a cached pre-change browser during rollout so mixed client/server versions do not fail valid registrations. Turnstile remains available for the separate feedback and volunteer flows.
**Trade-offs:** A distributed attacker can rotate network identities, and the in-process limit is scoped to a running server/Worker isolate rather than a globally durable counter. The database constraints still prevent duplicate-email amplification, but they do not stop a coordinated bot from using many unique addresses. Removing the challenge materially improves reliability and completion for the expected monthly-meetup traffic while accepting that stronger edge abuse controls may be required later.
**Alternatives considered:** Require matching Turnstile secrets in every environment (retains a hard external dependency and visible challenge), expose server verification configuration to the browser (prevents drift but keeps the same attendee friction), or remove all abuse controls (unacceptable because unique-address spam could consume capacity).
**Revisit when:** Registration spam affects capacity or email delivery, monthly traffic grows beyond the best-effort limiter, or a durable Cloudflare edge-rate-limit/challenge policy can be introduced without challenging every attendee.

---

## ADR-024: Native Event Creation and Relational Free Registration

**Date:** 2026-07-28
**Status:** Accepted; supersedes ADR-014 for active event creation.
**Context:** Public Luma page extraction is blocked from the deployed Cloudflare Worker, so an import-first workflow can no longer create events reliably. DevCongress also intends to move registration into the product instead of keeping Luma as the registration source of truth. Monthly meetups are free; the December 2026 conference will be paid, but its payment provider and reconciliation rules are not ready.
**Decision:** Make native organizer creation the only active event-creation path. One create command writes the classified `community_events` record and provisions a private draft registration campaign. Store campaigns, attendee identities, check-ins, and email delivery state in dedicated relational Supabase tables with RLS and server-only access. Allocate confirmed capacity atomically in Postgres; use a waitlist after capacity when enabled. Ask attendees only for name and email, and let organizers check in with those values instead of a QR or confirmation code. Save registration before attempting Resend delivery and retain failed/quota-limited confirmations in a retryable outbox. Keep the current public meetup `registration_url` field as an additive compatibility link to the internal form. Preserve historical Luma metadata and attendance imports as readable legacy records, but expose no active Luma preview/import API or UI. Defer payments behind a later paid-registration capability rather than mixing incomplete payment state into the free path.
**Trade-offs:** Event creation plus campaign provisioning uses an application command with compensating event deletion when campaign creation fails, rather than one cross-table RPC. Attendee identities now become first-party private data and require retention/access policy. Waitlists do not yet auto-promote. Email acceptance does not prove delivery, and free-tier quota delays are visible as queued delivery. Keeping `registration_url` preserves the public API but its values may point to historical external pages or the new internal form depending on the record.
**Alternatives considered:** Continue scraping public Luma pages (blocked and unreliable from the Worker), ask organizers to copy Luma fields manually (retains two sources of truth), retain external/no-registration modes (contradicts the decision to own registration), or build paid December checkout first (adds payment and refund risk before the free registration core is proven).
**Revisit when:** December paid registration begins, attendee cancellation/self-service is required, waitlist promotion becomes operationally important, or event/campaign creation moves into one database transaction.

---

## ADR-023: Unified Event Archive With Talk Compatibility Records

**Date:** 2026-07-27
**Status:** Accepted
**Context:** Organizers need one understandable destination for both talks and product demos. The earlier Program and Legacy Backfill labels split one outcome across workflow-specific screens, while the separate Speakers allowlist made it unclear whether a person row or a talk row was the lasting public record. July also needs a manual backfill path before the selected-proposal and email workflows are complete.
**Decision:** Call the organizer concept **Event Archive** and classify each item as `talk` or `product_demo`. Preserve the existing `Talk` storage, IDs, status lifecycle, `/talks` routes, and public field names as a compatibility model; old records without a kind resolve to `talk`. July manual **Archive Requests** and later selected-proposal completion both create the same compatibility record. Every one-time link is locked to its event, recipient identity, and item kind. Public-form completion creates an accepted or materials-received item but never publishes it; publication remains an explicit organizer action. Treat the Speakers allowlist as event-scoped identity/access only, not archive content. Extend the public API additively with `kind`, retaining existing response names and treating a missing kind as `talk`.
**Trade-offs:** Internal and public code temporarily retains talk-specific names for items that may be product demos, and the hosted Supabase `community_events` projection still cannot be assumed to include archive items held only in the compatibility store. This avoids a breaking migration now, gives organizers one workflow, and leaves room for a relational archive source later.
**Alternatives considered:** Keep Program and Legacy Backfill separate (preserves the conceptual duplication), make Speakers the archive source (conflates access with content), create a second product-demo store (duplicates status, intake, email, and publishing logic), or replace `/talks` immediately (breaks current data and public consumers).
**Revisit when:** The compatibility archive moves to relational Supabase persistence, `community_events` can join durable archive items, or a versioned public API can replace historical talk-specific names.

---

## ADR-022: Supabase-Only Organizer Authentication

**Date:** 2026-07-26
**Status:** Accepted
**Context:** The development-only shared-password fallback repeatedly appeared when a local restart selected `local-json` or incomplete Supabase configuration. That made a configuration mistake look like an intentional login method and silently created a synthetic owner identity with broader access than a named organizer should receive.
**Decision:** Remove shared-password organizer authentication, its cookie format, and its login endpoint. Every organizer-capable environment uses Supabase Google OAuth, the `admin_memberships` allowlist, and app-owned HTTP-only sessions. `/api/auth/session` reports whether the required Supabase auth configuration is present. Missing configuration fails closed and the login page shows a configuration error; it never grants a local owner session. Local JSON may remain a persistence adapter for non-auth prototype domains, but it does not select a different authentication mechanism.
**Trade-offs:** Local organizer development now requires network access to the configured Supabase project and a permitted Google account. Offline shared-owner testing is no longer available. In exchange, local and hosted identity, roles, task permissions, audit actors, and logout behavior use one security boundary.
**Alternatives considered:** Keep the fallback but hide its password field (the endpoint and synthetic owner would remain), make it opt-in through another environment flag (still preserves a downgrade path), or continue coupling auth to `APP_DATA_SOURCE` (recreates the recurring configuration bug).
**Revisit when:** A dedicated local Supabase stack provides equivalent Google/member/session behavior, or test-only authentication is introduced behind an isolated automated-test adapter that cannot run in normal app environments.

---

## ADR-020: Relational Annual Work Plan With Named Task Creation

**Date:** 2026-07-26
**Status:** Partially superseded by ADR-040 for edition-owned planning responsibility.
**Context:** The December 2026 conference was being tracked in a shared Excel file with inconsistent status labels, multiple names in one owner cell, dependencies buried in comments, and no durable multi-user edit history. Organizers want that workbook to be a one-time starting point, not an ongoing synchronization source. They also want broad task editing while keeping creation of new work controlled by one specifically named organizer.
**Decision:** Store annual editions and tasks in relational Supabase tables, scoped by edition, and seed the 26 non-empty 2026 spreadsheet rows once. Normalize tasks to exactly `not_started`, `in_progress`, `blocked`, and `done`. The first named spreadsheet owner is accountable and later names are collaborators; `All`, `TBD`, and blank owners import as unassigned. Treat 19 December 2026 as provisional. Every authenticated organizer may edit every task, but the server permits task creation only when the session email is `angelateyvi@gmail.com`. Keep finance outside this slice as a later restricted module, and do not add reminders. Use a local JSON adapter only when Supabase is not configured.
**Trade-offs:** The named-email creation rule is intentionally narrower than the existing owner role and must be changed deliberately if responsibility moves. Eleven imported tasks begin unassigned because the source workbook did not name a person. Every task edit now has a named Supabase organizer identity; no synthetic local owner can read or edit the plan. The one-time seed will not reflect later spreadsheet edits, which is intentional once the application becomes the source of truth.
**Alternatives considered:** Continue using Excel (no reliable multi-user application state or API authorization), synchronize the workbook indefinitely (creates two competing sources of truth), let every owner-role organizer add tasks (contradicts the named-organizer decision), or store the plan in `app_json_documents` (weaker constraints and reporting for a durable multi-user domain).
**Revisit when:** Task-creation responsibility moves to another organizer, finance is ready for its restricted capability model, reminders are requested, or future editions need a rollover/template workflow.

---

## ADR-019: Anonymous Event Feedback With Explicit Non-Attendance

**Date:** 2026-07-26
**Status:** Accepted
**Context:** Asking attendees for names and email addresses can turn feedback into a courtesy exercise instead of an honest signal. The current session-rating questions also force someone who arrived late or missed a session to choose a score, which incorrectly lowers or raises speaker ratings.
**Decision:** Event-feedback submissions are anonymous at the application data layer: the public form does not request identity, the API ignores any submitted identity, and new event-feedback records store no respondent email, page path, or user agent. Keep the existing random per-browser/event token only as a soft duplicate guard and store only its hash. Every session rating accepts exactly `1` through `5` or the separate `not_attended` sentinel. Generated session questions require one of those choices. Non-attendance is counted separately and is never included in rating averages. Organizer event-feedback views do not expose historical identity fields even when an older record contains them.
**Trade-offs:** Clearing browser storage or using another browser can bypass the soft duplicate guard, so it protects signal quality rather than proving one human submitted once. Infrastructure providers may still produce operational request logs outside the application database. Historical identity data is hidden from the organizer product but is not destructively erased by this change. The existing JSON answer column can store the sentinel, so no schema migration is required.
**Alternatives considered:** Keep optional identity fields (still discourages candour), require email solely for de-duplication (creates unnecessary personal data), encode non-attendance as zero (corrupts averages), or make every session rating optional with no reason (cannot distinguish a missed session from an abandoned question).
**Revisit when:** Feedback moves to a different public origin, formal research consent or retention requirements are introduced, or stronger abuse controls are needed without collecting identity.

---

## ADR-018: Preserve Volunteer Campaign Links and Data Through the Annual-Workspace Migration

**Date:** 2026-07-26
**Status:** Accepted
**Context:** The December 2026 volunteer form is already public at `/volunteer/december-mega-meetup`, submits through `/api/volunteer-applications`, and stores applications under the `december-mega-meetup` campaign ID. Moving volunteer operations into an annual-conference workspace and later into relational Supabase tables must not invalidate distributed links or hide existing applicants.
**Decision:** Keep the current public path as a compatibility route for the December 2026 campaign. If a new 2026 URL is introduced, both URLs resolve to the same edition/campaign and update one volunteer dataset. Preserve existing application IDs, contact data, and timestamps during relational migration. Move the organizer view under Annual Conference → December 2026 → Volunteers while keeping the current organizer route as a redirect or alias. Future annual editions receive distinct campaign IDs and links rather than repointing the 2026 route.
**Trade-offs:** The retained public path does not contain a year and therefore looks less canonical than a future edition-aware path. Keeping it is still safer than breaking already-shared URLs and QR codes. Supporting aliases adds a small routing obligation but prevents split volunteer tables and lost applications.
**Alternatives considered:** Replace the existing link immediately (breaks distributed links and QR codes), repoint the link to whichever annual campaign is active (old materials could submit to the wrong year), or create a new table without migrating existing records (loses the current intake history).
**Revisit when:** The public volunteer form moves to `devcongress.org`; the existing Events Management route should then redirect to the edition’s canonical public URL without changing the underlying campaign identity.

---

## ADR-017: Year-Round Operations With Independent Event Dimensions

**Date:** 2026-07-26
**Status:** Accepted
**Context:** DevCongress operations now span monthly and quarterly meetups, one-off official events, an annual December conference, multiple event-scoped participant roles, and a future moderated listing for events owned by outsiders. The earlier meetup-oriented categories and global role union cannot express those boundaries without conflating ownership, event format, programme series, review state, and access.
**Decision:** Treat Events Management as the year-round operational source of truth. Model event ownership, DevCongress series, format, submission source, moderation, and publication as independent dimensions. Model people separately from platform membership, event engagement, and work assignment. Treat the December conference as an annual series with yearly editions and give each active edition a first-class workspace inside the existing organizer console while regular event operations continue. Extend the existing public meetup API additively and validate the `devcongress.org` integration before adding external event submission and moderation. New durable multi-user domains use relational Supabase persistence. The complete operating rules are recorded in [DevCongress Product Operating Model](product-operating-model.md).
**Trade-offs:** The domain has more explicit entities and states than the current meetup prototype, and compatibility routes may retain meetup-specific naming while the broader model is introduced. In return, official and external events stay distinguishable, access can be scoped safely, annual operations can grow without isolated spreadsheets, and the public website can evolve without a breaking API replacement.
**Alternatives considered:** Keep expanding `monthly | quarterly | special` (would make `special` an ambiguous catch-all), create a separate December app (would fragment people, events, and reporting), give speakers and volunteers global roles (too much access and loses event context), or replace the public API immediately (unnecessary breakage for `devcongress.org`).
**Revisit when:** DevCongress co-owns external events, a breaking public API version is justified, a new event ownership model appears, or ticketing/sponsor finance creates a separate compliance boundary.

**Implementation note (2026-07-28):** Native event creation and editing now expose **None of these** as a deliberate series choice. It persists as `series_type = null`, remains filterable as **None of these**, and is returned as `null` by the public API; it is not rewritten to `special` or inferred as `monthly`.

---

## ADR-016: Campaign-Scoped Volunteer Intake In Existing Shared Documents

**Date:** 2026-07-25
**Status:** Active transitional implementation; the relational-workflow revisit trigger was reached on 2026-07-26.
**Why:** The December Mega Meetup needs a fast public volunteer form and a private organizer review surface without creating a new production schema dependency during event preparation. The app already has a Supabase-backed `app_json_documents` compatibility store for cross-instance JSON domains, so the campaign records live there under the `volunteer-applications` key when server-side Supabase is configured. This keeps deployed submissions durable while preserving the local JSON fallback used by the rest of the compatibility layer.
**Tradeoffs:** This is deliberately limited to one campaign and does not provide relational reporting, database-level uniqueness, or a long-term volunteer CRM. The server protects it with one application per campaign/email, mandatory production Turnstile, and atomic cross-Worker per-client rate limiting; a future multi-event volunteer workflow should move to dedicated relational Supabase tables with database constraints.
**Alternatives considered:** Add a new Supabase table immediately (more migration and rollout coordination than the December drive needs), keep applications only in the Worker filesystem (not durable across instances), or use a third-party form (loses the existing organizer console and QR-display experience).
**Revisit when:** More than one volunteer campaign is active, volunteer assignments/communications are added, or reporting needs to join volunteers to events and organizer actions.

---

## ADR-015: Supabase Records With Resend Speaker-Link Delivery

**Date:** 2026-07-25
**Status:** Accepted; program-based multi-send implemented 2026-07-27.
**Why:** Speaker archive/backfill and selected-speaker links need a branded, low-friction delivery channel without adopting a paid Cloudflare Email Sending plan. Supabase remains the durable system of record for link and delivery metadata, while Resend handles transactional delivery on its free tier. The existing authenticated Hono Worker will call Resend server-side so delivery authorization stays alongside the speaker-link lifecycle.
**Decision:** Resolve presenter name, title, kind, and event on the server from the stored program row. For the one-off July backfill, accept and validate an organizer-entered email per selected row because the program outline does not store addresses; keep that address on the private request record without writing it back into the program or speaker allowlist. Later CFP-driven sends use the proposal's stored address. Send personalized messages through Resend Batch and store pending/accepted/failed metadata with the existing compatibility links. Use a deterministic idempotency key and suppress accepted program identities in both the API and organizer multi-select. Keep private URLs behind a branded HTML call-to-action rather than introducing a third-party shortener. Treat Resend acceptance as a successful send request, not proof of inbox delivery.
**Tradeoffs:** This introduces one external delivery provider and a server-only API key. The free tier has daily and monthly limits. The current whole-document compatibility store provides weaker cross-isolate concurrency guarantees than a relational table, and provider delivery/bounce truth is unavailable until verified webhooks are added. Email is not proof that a recipient read or completed the form; the strongest business signal remains one-time form completion.
**Alternatives considered:** Cloudflare Email Sending (not chosen because it requires Workers Paid for outbound production delivery), Supabase's default mailer (not suitable for production speaker mail because of authorization and rate limits), or manual copy/paste only (remains available, but does not provide delivery auditability).
**Revisit when:** Sending volume approaches the Resend free-tier limit, bulk reminders are required, or the link store moves from JSON compatibility data to hash-only Supabase records.

---

## ADR-014: Read-Only Luma Event Import

**Date:** 2026-06-17
**Status:** Superseded by ADR-024 on 2026-07-28. Historical imported rows and attendance files remain readable.
**Why:** Organizers already create DevCongress meetups in Luma, so the app should avoid duplicate manual entry while preserving Luma as the source of truth for registration. A read-only import from Luma into Supabase `community_events` gives the organizer console the event shell it needs for website publishing, checklists, talks, feedback, media, and attendance without trying to manage Luma itself.
**Tradeoffs:** The import reads public Luma event pages instead of the Plus-only Luma API, so it can only import fields Luma exposes in page metadata. Supabase-backed events are still required because local JSON fallback cannot deduplicate external records safely. Imported data is a snapshot, so later Luma edits will not automatically appear until a refresh/sync feature is added.
**Alternatives considered:** Creating Luma events from DevCon-Comm (rejected because organizers prefer Luma as the event-registration tool), requiring Luma Plus API keys (rejected because the project is not paying for Luma Plus), or full automatic sync/webhooks now (larger operational surface before the import mapping is proven).
**Revisit when:** The import mapping is trusted and organizers ask for `Refresh from Luma`; start with manual diff-based refresh before considering webhooks or automatic sync.

---

## ADR-013: Supabase Admin Auth With App-Owned Sessions

**Date:** 2026-06-16
**Why:** Organizer access needs per-admin identity, role checks, and auditability before hosted use. Supabase Auth already fits the production data plan, while Hono-owned HTTP-only sessions preserve the same-origin cookie contract and avoid storing Supabase tokens in the browser.
**Tradeoffs:** The app now owns session rows and organizer membership checks, so auth is more code than the prototype password. The development shared-password fallback described by this decision was removed by ADR-022.
**Alternatives considered:** Keep the shared password (too weak for hosted admin workflows), use Cloudflare Access only (good outer gate, but not enough for API-level roles and audit logs), or store Supabase browser sessions directly (higher XSS blast radius and weaker same-origin control).
**Revisit when:** Owner MFA is enforced, Cloudflare Access is added as an outer production gate, or Supabase Auth custom claims become the source of role truth.

## ADR-012: Explicit Quiz Phase Advance Command

**Date:** 2026-06-15
**Why:** Quiz polling still needs server-authoritative phase transitions, but mutating the session inside `GET /api/quiz/state` made a read endpoint perform hidden writes. Moving the transition check behind `POST /api/quiz/state/advance` keeps polling behavior working while making the mutation explicit and easier to replace later with a job, Durable Object, or realtime state machine.
**Tradeoffs:** Polling clients now make one extra request before reading state, and any client that forgets the advance call may see stale `answering` state until another client advances it. This is still a prototype-era bridge, not the final realtime architecture.
**Alternatives considered:** Keep GET mutation (simple but misleading), move immediately to Supabase Realtime or Durable Objects (larger deployment decision than this debt slice), or require organizer-only manual advancement (worse live-game UX).
**Revisit when:** Quiz returns to phase-one scope or the app chooses a production realtime host.

---

## ADR-011: Supabase Community Events As The Website Data Source

**Date:** 2026-06-15
**Why:** The meetup app needs to own event CRUD and expose a stable endpoint that `devcongress.org` can consume later. Modeling the Supabase `community_events` table after the current Astro meetup collection lets the app seed existing website content, preserve the website schema shape, and prove the E2E path before editing the Astro repo.
**Tradeoffs:** The app now has a Supabase-backed event source while some related organizer workflows still use JSON-backed prototype stores. This keeps phase-one scope focused on event publishing and public API integration, but speaker/talk enrichment will need a later persistence pass if the website should consume fully dynamic schedules and speaker profiles.
**Alternatives considered:** Editing the Astro website repo first (rejected until the API is tested locally), moving the whole meetup section into Astro now (premature before persistence is stable), or keeping JSON as the source of truth (not deploy-safe for cross-app consumption).
**Revisit when:** Supabase becomes the only source of truth for talks, speakers, attendance, and feedback, or when the app moves behind a dedicated subdomain.

---

## ADR-010: Align Public App Surfaces With DevCongress.org Light Theme

**Date:** 2026-06-13
**Why:** The meetup product is being integrated into `devcongress.org`, so public-facing app surfaces should feel like a direct continuation of the main website rather than a separate dark event-ops tool. Use the `.org` light theme as the visual baseline: warm cream page backgrounds, black ink text, DevCongress yellow, and pink accent moments.
**Tradeoffs:** This moves away from the current dark operational identity and will require a focused token pass across Tailwind, CSS variables, and JS-side design tokens. Organizer-heavy views can still use density and restrained surfaces, but should inherit the light brand system unless a specific workflow needs a darker control room mode later.
**Alternatives considered:** Keeping a dark companion theme for the app (cohesive internally, but too separate from the website for Phase 1 integration), or switching the whole app to Astro now (premature before the API/data contract is stable).
**Revisit when:** The app is hosted as a subdomain or separate product surface; at that point, decide whether organizer/admin views need a distinct dark mode while public meetup pages stay aligned with `devcongress.org`.

---

## ADR-009: Lightweight Route Feedback Without Supabase Sessions

**Date:** 2026-05-30
**Why:** Testers should be able to submit route-level feedback quickly during app testing without account creation, magic links, or session state. A typed name plus Anonymous option is enough context for this feedback loop and avoids blocking early product iteration on auth design.
**Tradeoffs:** Tester identity is not cryptographically verified, so someone can submit feedback under any typed display name. This is acceptable for a small trusted testing group, but not for production abuse-resistant reporting.
**Alternatives considered:** Supabase Auth sessions for testers (too much friction for the current testing loop), a curated tester-name dropdown (too rigid once anonymous feedback is allowed), external forms (fast but lose app route/browser context).
**Revisit when:** Feedback is opened beyond a trusted tester group, or when the app's broader Supabase Auth model is introduced.

---

## ADR-008: Same-Origin Prototype Admin Session

**Date:** 2026-05-29
**Status:** Superseded by ADR-013 for hosted admin auth.
**Why:** The Vue/Bun migration must keep UI and API on one origin so future cookie auth does not require cross-origin workarounds. A small Hono cookie session now protects organizer routes and mutating admin APIs while keeping speaker/player flows public.
**Tradeoffs:** This is still prototype auth: one shared admin password, JSON data, no roles, no password reset, and local defaults for development. It is enough to prevent accidental public admin mutations during product work, but not production-ready.
**Alternatives considered:** Shipping all admin endpoints open until Supabase (too risky for continued iteration), adding a second auth/API server (rejected because same-origin auth is a project constraint), integrating Supabase Auth now (correct long term, too much infrastructure for this migration checkpoint).
**Revisit when:** Reviewing the local development fallback; hosted auth now uses Supabase email OTP and per-admin memberships.

---

## ADR-007: Vue/Vite Frontend with Single Bun/Hono Server

**Date:** 2026-05-29
**Why:** The app needs to move off Next.js while preserving one same-origin server for future cookie/session auth. Vue 3 + Vite gives a fast SPA migration path; Hono provides fetch-native API handlers; Bun serves the production build and API from one port. pnpm is now the dependency manager.
**Tradeoffs:** The old Next implementation remains as legacy reference during migration, so the repo temporarily contains two app shapes. The active Vue route surface is still thin and must be ported route-by-route.
**Alternatives considered:** Vite frontend and separate API dev server (rejected because auth would cross origins/ports), Nuxt (more framework than needed at this stage), keeping Next.js (conflicts with requested Vue migration).
**Revisit when:** SSR becomes a firm product requirement, or Supabase auth/realtime integration exposes a server capability that the Bun/Hono setup cannot support cleanly.

---

## ADR-001: JSON Flat Files Instead of Supabase

**Date:** 2025-02
**Why:** Allows building and testing the full feature set (event lifecycle, CFP, quiz, leaderboard) without provisioning Supabase infrastructure. The `readData<T>` / `writeData<T>` API surface closely mirrors what Supabase client calls will look like, making the swap mechanical.
**Tradeoffs:** No relational integrity, no concurrent multi-process safety (write queue only guards within a single Node process), no auth, data resets require re-seeding.
**Alternatives considered:** SQLite via `better-sqlite3` (more robust, but still not production Supabase), Supabase from day one (adds config/env overhead before core UX is validated).

---

## ADR-002: Polling Instead of WebSockets for Quiz Real-time

**Date:** 2025-02
**Why:** Simpler to implement without a live Supabase Realtime connection. At 1500ms intervals, transitions (5s reveal phase, 5s scoreboard phase) are long enough to absorb the polling lag without visible UX degradation.
**Tradeoffs:** Higher request volume per client; 0–1.5s lag on state transitions; doesn't scale to hundreds of concurrent players.
**Alternatives considered:** Supabase Realtime (target for production), Server-Sent Events (simpler than WebSockets but still needs persistent connections, unnecessary for prototype).

---

## ADR-003: Server-Driven Phase Transitions via GET Mutation

**Date:** 2025-02
**Status:** Superseded by ADR-012 for the active Vue/Hono app.
**Why:** Centralizing timing on the server means all clients converge to the same phase without requiring them to coordinate or agree on clock time. The GET handler checks elapsed time on each poll and mutates the session if a transition is due.
**Tradeoffs:** Breaks the HTTP convention of idempotent GETs; only safe because there's a single Node process. In production this would be a DB trigger, a Supabase Edge Function, or a cron job.
**Alternatives considered:** Client-driven transitions (admin clicks "next" for each phase — simpler but requires manual pacing), cron job / background worker (correct but out of scope for prototype).

---

## ADR-004: Simulated Auth via Zustand + localStorage

**Date:** 2025-02
**Why:** Unblocks all UI development without wiring Supabase Auth. Role and speaker identity are stored client-side and can be switched in the UI — useful for testing multiple personas in one browser.
**Tradeoffs:** Zero security — any user can DevTools their way to admin. No server-side enforcement.
**Alternatives considered:** Supabase Auth from day one (correct, but adds magic-link setup, session management, and middleware before core features are working).
**Exit criteria:** Replace with Supabase Auth: email/password for admin, magic link for speakers, anonymous auth for players.

---

## ADR-005: Single Next.js App for Both Admin and Public UIs

**Date:** 2025-02
**Why:** At this scale, splitting into two apps adds deployment and code-sharing complexity with no benefit. Route groups `(public)` and `(admin)` give clean URL separation without a separate codebase.
**Tradeoffs:** Admin routes are only guarded client-side. A Next.js middleware guard (`middleware.ts`) would be needed before production to enforce server-side role checks.
**Alternatives considered:** Separate Next.js app for admin (unnecessary complexity for a single-team prototype).

---

## ADR-111: Shared-database annual registration rehearsal

**Date:** 2026-10-16
**Decision:** At the organizer's explicit request, rehearse with existing conference data and real capacity/QR codes instead of a separate staging database. Owner-managed exact tester emails restrict registration and email delivery. Internally mark testing registrations and retain recipient restrictions after testing is switched off.
**Safety boundary:** Hosted requests retain Turnstile. Local challenge-free intake requires development runtime, loopback request and Origin, enabled database settings, and an approved address. Senders and claim functions enforce recipient restrictions. No automatic data deletion or production activation occurs.
**Tradeoffs:** Rehearsal consumes places and creates valid admissions; organizers must review cleanup before launch. In-flight or already sent messages cannot be recalled. Provider acceptance and automated tests do not establish inbox or camera success.

---

## ADR-006: Design Tokens in Both Tailwind Config and JS Module

**Date:** 2025-02
**Why:** Tailwind utility classes are needed in JSX for static styles; JS constants are needed for programmatic style generation (`getStatusBadge`, quiz answer colors). Both sources must exist.
**Tradeoffs:** Two sources of truth — `tailwind.config.ts` and `lib/design-system.ts` must be kept in sync manually.
**Alternatives considered:** CSS variables only (would require runtime JS to read them, awkward); Tailwind `theme()` function in JS (not natively supported without PostCSS at runtime).


## ADR-112: Explicit cancelled conference registration recovery

**Date:** 2026-10-16
**Decision:** Keep public duplicate submissions opaque and inert. Owner-confirmed recovery creates a new registration linked to the cancelled source, with at most one child per source and one active registration per edition/email. Lock edition settings before allocating inventory and preserve existing waitlist priority.
**Why:** Reusing a cancelled row risks reviving revoked credentials and terminal email jobs. A new identity gives fresh credentials and a distinct email while retaining historical evidence. A unique recovery link makes ambiguous retries safe.
**Tradeoffs:** Recovery requires an Owner and open free intake. Testing restrictions remain enforced. Later cancellation requires recovery of the newer row, not reuse of the original recovery action. A forward migration is required before deployment.


## ADR-113: Individual controls through immutable singleton outcome deliveries

**Date:** 2026-10-18
**Decision:** Future outcome confirmations create one recipient per immutable provider batch. Store hold metadata on each delivery and serialize hold/resume against claims with the existing campaign advisory lock. Keep legacy batches unchanged, with individual controls disabled.
**Why:** Removing a recipient from an already-attempted batch changes the payload behind its idempotency key and risks duplicate mail. Singleton requests permit independent scheduling without rewriting provider evidence.
**Tradeoffs:** A forward migration is required. Holding cannot recall an in-flight send. Resume preserves retries and cannot extend the four-attempt or 23-hour safety bounds. Existing scheduler turns and quotas stay unchanged, so singleton delivery is slower than batching. Legacy recovery remains batch-scoped.

---

## ADR-114: Captured responsive loading states

**Date:** 2026-10-19
**Decision:** Generate Vue loading placeholders with Boneyard from allowlisted, synthetic page fixtures at phone, tablet, and desktop widths. Keep stable IDs, a hash-checked manifest, and a generated runtime registry. Render each state only during its initial query, with accessible loading text when no capture is available.
**Why:** Independent hand-built skeletons drifted from page structure and spacing across routes. Captured fixture layouts provide a consistent, reviewable source for the app's loading surfaces without requiring live or private data in captures.
**Tradeoffs:** A meaningful layout change requires updating its fixture and deliberately regenerating its artifact. The pre-JavaScript organizer boot screen remains separately maintained because it renders before Vue loads.

---

## ADR-115: DevCon26 flexible ticket ownership and preview boundary

**Date:** 2026-10-20
**Decision:** Sell DevCon26 admission at GH₵150 per seat. Each checkout records the buyer and a frozen allocation for every seat: self, named gift, buyer-managed sponsor handoff, organizer-managed community pool, or buyer-shareable community claim. Support mixed carts and more than one order; constrain a single Paystack transaction by its amount ceiling and available conference capacity. Paystack is auto-selected while it is the sole configured provider; show a choice when another provider is available. Admission QR codes are private and distinct from social badge artwork.
**Safety boundary:** Paystack server verification precedes confirmation. Gift and shared claims use one-time capabilities; organizer-managed seats require an authorized assignment. A buyer-managed sponsor may receive QR codes directly, while a gift recipient claims before receiving one. Claims, reissues, refunds, and revocation retain an audit trail. A local refund request is not proof of provider reimbursement. The database starts in a disabled `foundation` state, and the public route also requires explicit configuration.
**Preview:** A separately enabled Paystack test checkout may send clearly marked test-only email to a verified entered address on an exact approved preview origin after Turnstile, screening, rate limits, and verified test payment. It creates no real admission or valid QR. This is independent of the live flexible-ticket state.
**Tradeoffs:** One Paystack transaction has a maximum amount even though no buyer quantity policy is imposed. Large sponsor orders produce bounded batches of email attachments and may drain over multiple scheduler runs. Once Resend accepts a delivery, a refund or revocation cannot recall the already delivered message; check-in remains the source of truth.

---

## ADR-116: Keep the sandbox price rehearsal independent of opening public sales

**Date:** 2026-10-20
**Decision:** The separately gated Paystack test catalog may read the edition's configured prices while the shared conference stays `free` and `closed`. It advertises the regular and legacy team rehearsals only when all three prices are GH₵150/GH₵450/GH₵750. The public ticket-price catalog still requires paid/open status, and the sandbox still requires test credentials, an exact approved origin, ready storage, and independent email controls.
**Why:** Requiring paid/open status for a test-only email and payment rehearsal would expose shared registration state before the feature-branch review. The sandbox quote and frozen session already read the same edition prices without issuing real admission.
**Rollout:** Apply `20261020140000_annual_conference_closed_price_setup.sql` and pass the live schema gate before deploying the matching Worker. A `ticketing.manage` operator can then set regular, team-of-three, and team-of-five prices to GH₵150/GH₵450/GH₵750 while the edition is free/closed and has no historical admission checkout order. Verify the deployed branch and test-only email gates separately; do not open public sales to rehearse the sandbox.

## ADR-118: Full-flow Paystack tests retain immutable test provenance

**Date:** 2026-10-21
**Decision:** Use a separately enabled exact-preview-origin checkout endpoint with
Paystack test credentials and the existing transactional flexible-ticket
fulfillment. Persist payment mode and preview origin on each order, enforce
provider-domain matching in PostgreSQL, reuse the Owner's tester allowlist, and
mark resulting email and badge artifacts. Standard check-in and live refund
operations reject these test orders. Public sales remain gated independently.
**Tradeoff:** This is shared-database testing: test holds and issued tickets
consume capacity until separately authorized cleanup. The migration activates
only the internal lifecycle and does not send email or enable testers. A separate
staging database would provide stronger inventory isolation but would duplicate
the deployment, auth, scheduler, and storage environment.

ADR-118 follow-up: shared rehearsal capacity is permitted only before live launch. A database trigger prevents the `public` lifecycle while any test order remains; cleanup must be separately reviewed and authorized. Test initialization requires preview-bound Turnstile and durable daily quotas, and emailed QR PNGs carry warning bands without obscuring their modules.

ADR-118 delivery follow-up: preview dispatch must not lease historical registration/live-order mail. Add dedicated test-only claim functions rather than filtering after generic claims, because generic terminal sweeps also mutate queue rows. Exact-origin provenance and current tester permission scope every mutation. Enabled-but-invalid preview configuration fails closed. Production scheduler code and active versions remain unchanged.

---

## ADR-119: Selected volunteers use the shared Resend Broadcast pool

**Date:** 2026-10-26

**Decision:** Treat a volunteer follow-up announcement as a second audience kind in the existing durable blast record. The eligible source is the current accepted-volunteer pool, but the Owner must explicitly choose the recipient IDs. Freeze that exact subset, its decision versions, normalized addresses, and rendered message in an actor-bound preview before confirmation. Prepare the audience through the existing three reusable Resend segment slots, tagged with event or volunteer ownership, and create a provider Broadcast only after every frozen recipient is imported.

**Why:** These announcements are one-to-many campaign communications, so Resend Broadcasts provide the intended provider model and unsubscribe handling. Reusing the bounded pool avoids exceeding the account's segment limit. Exact-subset snapshots let the Owner omit accepted volunteers deliberately without a stale preview silently adding or replacing recipients.

**Trade-offs:** Volunteer and event Broadcasts now contend for the same three slots, and scheduled sends retain a slot until terminal reconciliation and contact cleanup. The full-access Broadcast key and monitored registration reply-to remain required. This path has separate history from transactional accepted/not-selected outcome deliveries, which keep their existing idempotency, pause, retry, and provider-event controls.

**Revisit when:** Resend provides immutable inline audiences without reusable segments, the shared audience limit exceeds 100, or a generalized campaign dispatcher replaces both event and volunteer preparation routes.

---

## ADR-120: EMS owns versioned paid checkout mode and preserves order provenance

**Date:** 2026-10-28

**Decision:** For the paid 2026 edition, reuse the registration-testing settings as the sole payment-mode authority: enabled means Testing, disabled means Live. An Owner reviews mode and exact tester emails together and saves them atomically against a settings version. Free/paid and sales availability stay independent. One website flow reads this mode at runtime; the server locks settings and rejects stale initialization before provider work. Managed test and live references are distinct, and each order permanently owns its mode, origin and reviewed version.

**Payment and recovery boundary:** Resolve credentials from immutable order mode: `PAYSTACK_TEST_SECRET_KEY` for Testing, `PAYSTACK_SECRET_KEY` for Live, with strict prefixes and no cross-mode fallback. Keep historical callbacks and signed webhook entry points, forwarding managed references to stored-order reconciliation. Persist initialization claims and validated authorization URLs so unchanged retries resume rather than initialize twice; uncertain provider creation stays held. Preserve verified transaction facts. Expired test payments fail without live-refund evidence, while unfulfillable live payments require reconciliation.

**Fulfillment and admission boundary:** Test orders consume no venue inventory and never pass admission. The current saved tester list restricts test purchasers, gifts, claims, community assignment and email delivery even after switching to Live. Retain test history. Use the combined PDF/badge/private-management email contract for new managed orders in either mode, preserve historical/frozen messages, and retry through ordinary shared scheduler/outbox leases. The preview relay and website build-time test backend are not required for managed orders.

**Why:** Changing an environment variable or website build cannot safely express an Owner's reviewed mode and recipient policy. A versioned settings lock prevents a browser opened in Testing from silently charging Live after an organizer changes settings, while immutable order provenance allows already-started payments to complete after later changes.

**Trade-offs and rollout:** Both provider keys and required historical configuration must remain available for outstanding payments. Readiness reports static configuration, not verified provider or inbox health. Apply `20261028100000_ems_managed_checkout.sql` and then `20261028110000_managed_ticket_email_fulfillment.sql` only through a separately approved rollout and migration gates. Neither migration opens sales, sends mail or deletes history. This supersedes ADR-118's preview-only mode selection and test-history cleanup requirement for the managed path; its immutable test/admission boundary remains.

---

## ADR-121: Section-specific loading geometry and shared website typography

**Date:** 2026-10-28

**Decision:** Resolve skeletons by stable section ID with explicit tab/role variants, source paths, blocks, and container context. Use the same synthetic fixture for capture and runtime measurement; reuse loaded presentational components/styles for complex layouts. Capture each ID alone after local fonts settle at the application's responsive widths, validate runtime dimensions, and promote artifacts through a recoverable transaction with the manifest last. Refresh completed IDs only on an explicit refresh request.

**Why:** A broad layout label such as workspace or table cannot describe every destination. Capturing panels at page width and measuring with fallback fonts produces misleading placeholders even when an artifact is nonempty. Source-specific fixtures and verified container geometry make loading changes reviewable without private records or backend mutations.

**Typography and navigation:** Self-host Source Sans 3 normal/italic and Bricolage Grotesque with optical sizing to follow website `main` at `675dfeb58888efca41f6d386c8ddf867a672ae94`. Preserve EMS navigation destinations and access rules. Keep visual navigation collapse separate from organizer phone route selection, and use one header-height token for fixed offsets. Legacy ordinary UI font tokens follow Source Sans 3; semantic code uses the separate IBM Plex Mono code token. Email/PDF assets remain independently owned.

**Trade-offs:** Fixtures must be reviewed when loaded layouts change; additions-only capture deliberately reports stale completed inputs instead of silently rebuilding them. Page skeletons preview the available viewport rather than inventing scrollable records. The protected pre-JavaScript boot/access state remains separate from content-query loading.

**Inline preview follow-up:** A nested record loader may begin below a tall page/card header. Keep its panel context and allow an explicit maximum preview height rather than subtracting its page position until no skeleton remains. Orders caps the preview at the smaller of 25rem and 60svh; browser verification must prove a positive region and visible bones after scrolling to it.

**Capture fidelity follow-up:** The installed extractor treats `li`, `td`, and `th` as atomic leaves. The capture adapter excludes those structural nodes and measures their children and bare text ranges without changing layout. Runtime verification uses a cold module graph after artifact promotion and compares exact rendered non-container bone counts as well as dimensions, so stale transformed JSON cannot pass through an unchanged outer footprint.

---

## ADR-122: Shared workspace sections and hierarchical organizer breadcrumbs

**Date:** 2026-10-28

**Decision:** Use one shared horizontal section row for sibling destinations within a workspace, starting with Ticketing and Registration. Store selection in validated URL query state and keep workspace instances stable across query changes. Retain visited form state while closing inactive drawers and portalled menus. Use a separate shared breadcrumb trail for parent hierarchy, deriving labels from existing cached records without additional reads.

**Phone behavior:** Keep the existing responsive Ticketing route available on phones and expose it from Mobile Conference Overview under the existing role/capability policy. Use card-based Orders, a horizontally scrollable section row with an overflow cue, and compact breadcrumbs returning to the same year's mobile conference. Do not add a fifth bottom-navigation item or a competing Ticketing route.

**Why:** Long stacked sections make operational tasks difficult to find. Sibling navigation lets organizers focus on one task while breadcrumbs retain context and a reliable way back. A shared implementation and documented visual contract prevent each new workspace or agent session from inventing incompatible controls.

**Trade-offs:** Query-selected workspaces intentionally retain visited form state in memory. Inactive child components must close overlays and pause section-only reads without clearing drafts. Breadcrumb names may initially use neutral fallbacks until their existing query data is cached.

---

## ADR-123: Preserve desktop navigation when destinations exceed the header

**Date:** 2026-10-29

**Decision:** Above 960px, keep a horizontal primary navbar and place the trailing destinations that do not fit in an anchored More disclosure. Measure the full permission-filtered set independently of the rendered prefix, reserve More space only when necessary, and remeasure after fonts and resize. Preserve order, current-section indication, Escape dismissal, and keyboard focus when links move. Use the full-width menu only at or below 960px.

**Why:** The fixed maximum header width leaves insufficient space for all Owner links even on a wide desktop. Treating that overflow as a mobile viewport replaced the entire desktop navigation with the mobile panel.

**Trade-offs:** Some destinations require opening More on desktop. The visual breakpoint remains independent of the existing 767px organizer route policy. Comparable underline rows share one geometry stylesheet so label and indicator spacing cannot drift between workspaces.


## ADR-124: Separate personalized monthly-speaker blasts from attendee broadcasts

**Date:** 2026-10-30

**Decision:** Use a server-only speaker-blast table with immutable JSON email/recipient snapshots, optimistic revision checks and a bounded send lease. Deliver each speaker’s personalized message through the existing transactional Batch API, under a stable per-blast idempotency key. Never put multiple speakers in a single recipient list. Reuse only already valid identity-bound workspace links and revalidate before sending.

**Why:** Attendee broadcasts use a shared audience segment and one email body; speaker reminders require a different private capability for each person. Acceptance-email state cannot also represent repeatable organizer messages. A distinct record keeps preview approval, retries and provider acceptance separate without altering one-time link semantics.

**Trade-offs:** This first version sends immediately with manual safe retry, and requires a new private table. Uncertain sends cannot be retried after the provider idempotency window. Preview history contains sensitive links and is accessible only through protected organizer endpoints; expired capabilities remain expired. No schema change is applied automatically.


## ADR-125: Bound checkout recovery and retain ambiguous outcomes

**Date:** 2026-10-30

**Decision:** Reuse the existing queue for small admission and payment recovery jobs, with database leases and a shared admission cooldown. Keep frozen email payloads and provider idempotency keys stable within a 23-hour retry window. Reconcile payments against stored references; clear initialization claims only after narrowly classified definite rejection.

**Why:** Provider outages must not turn into duplicate mail, duplicate payment sessions, unsafe late admission, or Worker subrequest-limit failures. Cron enqueues bounded work while preserving other scheduled services.

**Trade-offs:** The queue shares capacity with blasts. Old ambiguous mail requires operator review rather than a blind resend; old terminal rows are not revived. Expired paid holds can still require refund resolution. Hosted throughput and provider-account-wide mail rate coordination are not established by local tests.


## ADR-126: Reuse canonical short links for ticket purchases

**Date:** 2026-10-31

**Decision:** Add an edition-scoped `conference_ticket_purchase` destination to the existing short-link enum and ensure RPC. Preserve advisory locking, active-link uniqueness, revocation and organizer authorization. The redirect service permits only the exact DevCon26 checkout path to leave the EMS origin for the fixed official website origin.

**Why:** Ticketing and Present Forms should share one reusable purchase URL and QR without creating payment sessions or introducing another shortening service.

**Trade-offs:** The enum and RPC require separate forward migrations and a coordinated EMS/short-link deployment. Only DevCon26 is supported until a checkout route exists for another edition. A valid link does not imply that sales are open.

## Annual Conference programme storage — 2026-11-01

The private programme outline is stored as an ordered JSON document in a separate edition-keyed table. A revision-checked database operation protects simultaneous saves, including creation and clearing. This avoids exposing programme data through volunteer work-plan reads and leaves speaker assignment and website publication for later decisions.

## ADR-127: Annual conference programme copy belongs to the saved schedule

**Date:** 2026-11-01

An organizer can use an accepted proposal as the starting point for a programme row. The row owns its public title and description, so shortening a description or naming a panel does not modify a speaker's submission. Rows can reference several accepted proposals or none. Speaker photos belong to the speaker profile and can be reused across scheduled appearances.

The DevCon26 website reads an allowlisted projection of the saved 2026 programme. The public response contains ordered session details, public speaker IDs, display names, and optional photo URLs. Private submissions, contact information, speaker workspace links, and review notes remain in EMS.

## ADR-128: Keep speaker updates independent of acceptance decisions

**Date:** 2026-11-05

**Decision:** Store conference speaker follow-ups in edition-scoped campaigns with separate frozen recipient deliveries and actor-bound previews. Reuse the existing Speakers email renderer, sender, canonical retry job and signed webhook endpoint. Keep original acceptance templates and decision delivery fields unchanged. Queueing a reviewed snapshot is atomic, and retries retain the same provider payload and idempotency key.

**Why:** A correction must remain distinguishable from the original acceptance, with an independently reviewable audience, message and delivery history. Resetting a decision email would erase that distinction and risk resending an acceptance.

**Trade-offs:** Two forward migrations and an explicit rollout setting are required before sending. Delivery payloads remain private evidence; expired unused previews are purged on subsequent preview creation. Retries stop after five attempts or the conservative 23-hour provider deduplication window. The existing quota reserve is reused; this does not establish provider-account-wide serialization across all mail producers.

## ADR-129: Save publicity headshots independently of badge customization

**Date:** 2026-11-05

**Decision:** Store the selected publicity headshot on the private conference session as either an HTTPS URL or an original image reference, with a revision for conditional writes. Reuse the existing private social-card bucket. Reusing a saved badge photo copies the original into a distinct headshot object; it does not share the badge's deletable object reference. Headshot operations save separately from logistics and never publish to programme or social-card endpoints.

**Why:** Organizers need a reusable original photo while speakers may independently customize or remove their shareable badge. Separate ownership preserves the publicity photo and avoids duplicate browser uploads or accidental overwrites from the general form.

**Trade-offs:** Badge reuse consumes storage for a second original. Superseded headshots remain retained pending the existing recovery/retention policy. A forward migration is required but is not applied automatically. External image links are not fetched; organizers open them explicitly.

## ADR-130: Share phone navigation without replacing workspace route state

**Date:** 2026-11-07

**Decision:** Let the app shell own the phone header, bottom navigation, and More menu for conference workspaces and global organizer tools. Keep existing routed workspace components and their query-state keys. Use the shared dropdown behavior for long phone subsection lists; retain short visible tabs when they fit.

**Why:** Full desktop navigation and scrolling tab rows on phones obscure the current task and make permitted destinations difficult to discover. One phone shell, compact subsection breadcrumbs, and a section picker provide a consistent hierarchy without recreating workspace state or changing desktop navigation.

**Boundaries:** Destinations intersect existing role guards and conference capabilities. Server authorization remains authoritative. Owner tools remain Owner-only, Finance remains unavailable, and session recovery continues to hide protected content. Phone skeleton refreshes affect only the changed sections and preserve desktop captures.


## Complimentary admission uses existing held inventory

**Date:** 2026-11-08

**Decision:** Issue named complimentary admissions as sponsor-allocation tickets, with a private issuance batch and one combined admission email. A new batch reserves its quantity; assignment from an existing sponsor hold consumes unassigned seats without adding another reservation. On cancellation, decrement effective allocation quantity and track released quantity separately.

**Why:** Existing checkout, capacity, attendance, and check-in paths already count sponsor-held inventory and issued sponsor tickets. Keeping one effective quantity avoids diverging capacity calculations and avoids creating fictitious paid orders or revenue.

**Boundaries:** Only Owners can issue, preview, test-send, view, or cancel these tickets. A failed delivery keeps the reservation; only unused tickets can release one seat. The individual badge capability is separate from the admission QR, and both are revoked on cancellation. Accepted provider payloads are scrubbed and cannot be blindly resent.


## Automatic ticket totals and separate payment diagnostics

**Date:** 2026-11-09

**Decision:** Derive the public count from a fixed baseline of 20 plus net fulfilled live purchased ticket quantities, including community purchases. Keep Paystack observations and bounded diagnostic retries separate from payment confirmation and fulfillment.

**Why:** A derived total avoids manual estimate/actual drift and duplicate webhook increments. Provider observations explain checkout outcomes without treating an expired inventory hold as a failed payment.

**Boundaries:** Test, pending, unfulfilled, and complimentary orders do not increase the public purchase count; confirmed refund units reduce it. Diagnostics never issue tickets or send emails, and missing or failed checks retain the last known result. Deploy the compatible website reader before changing the public counter response.

## Standalone admission recovery ownership

**Date:** 2026-11-10

**Decision:** Allow a separately operated Bun process to own background ticket-email recovery through PostgreSQL, using the existing delivery policy, frozen provider payload, idempotency key, and database dispatch lease. Keep immediate email attempts and payment and broadcast queue paths unchanged.

**Why:** An independent, due-aware recovery loop avoids coupling ticket recovery cadence to the shared broadcast queue while preserving its established delivery safety boundaries.

**Boundaries:** The Worker defaults to queue ownership until explicitly switched. Definite provider rejections require operator review; ambiguous outcomes retain retry with the original key within 23 hours. A migration and separately verified target configuration precede any deployment or ownership change.


## Annual Conference access uses explicit leaf capabilities

**Date:** 2026-11-11

**Decision:** Persist edition-scoped permissions as explicit subsection and action leaves; derive section state rather than storing wildcards. Manage includes its view; disabling view removes manage. Send and retry independently include their subsection view. Owners retain all leaves and restricted members start empty.

**Why:** A broad permission must not silently authorize newly added sibling features. A forward migration maps existing decisions to their established behavior, including explicit denials and provenance.

**Boundaries:** Existing coarse route checks require all mapped leaves until replaced. Database migration and rollout are separate operations; the offline gate cannot establish that a target has been migrated.


## Reviewed logical capability gates

**Date:** 2026-11-11

**Decision:** Keep edition/member leaf grants, enabled state and provenance in the database; define reviewed AND/OR gates in code. The server remains authoritative and UI visibility only guides navigation.

**Boundaries:** Do not store arbitrary database expressions or support NOT. Invalid gate trees fail closed, and sensitive registration ticket details retain their additional overview and role restrictions.

### Telegram activation boundary (2026-11-13)

Use the first enabled Cloudflare Worker version creation timestamp as an immutable database boundary. A leased, durably confirmed readiness message gates all purchase claims, including claims from older Worker versions. Ambiguous provider outcomes require manual reconciliation because Telegram does not provide an idempotency key.

### Telegram status without readiness delivery (2026-11-13)

Supersede the readiness-message gate while preserving the immutable first-enabled Worker version boundary. Retire the old readiness RPC protocol, and provide a secret-authenticated group-only webhook command reporting aggregate operational status. Confirmed sends alone record a delivery timestamp; unavailable database status is never presented as an empty backlog.

## ADR-131 — Reuse EMS community event moderation from Slack

**Date** 2026-11-06

Slack interactivity uses a signed callback scoped to the configured app, workspace, and private review channel. A one-time account link ties a Slack user ID to an existing EMS membership. Members without an EMS account can enroll through `/allow-me` for Slack-only moderation. Before accepting a Slack-only decision, EMS checks current channel membership and fetches the reviewer's confirmed Slack email. It stores Slack provenance with the decision and uses the same moderation lifecycle as EMS. A pending-only database operation protects against stale Slack actions and competing decisions.

A service-role-only card record holds the Slack message reference and sync state. The bot can update its own message after a decision on either surface. The database remains the source of truth, and scheduled reconciliation retries card edits independently of the moderation transaction. Slack app configuration and the forward migrations are required for rollout.

## ADR-132 — Keep unfinished outline edits on the organizer's device

**Date** 2026-12-04

Organizers can lose a connection or reach the end of a session while entering a schedule. The browser keeps incomplete rows and unparsed meetup text under the authenticated user ID and the event or conference edition. EMS restores the draft after it verifies the same account and its access. A local write never changes the public outline.

Explicit saves use the conference programme revision or the meetup event's update timestamp to detect intervening changes. When a save acknowledgement is lost, the editor can check the stored outline against a fresh server response before clearing the draft. This preserves local edits through a network failure and avoids automatically submitting them on reconnect.

## ADR-133 — Record referral redemption separately from payment

**Date** 2026-12-06

A batch assigns each code a referrer, percentage and exact seat count. EMS snapshots the buyer, named attendees and price during checkout. The code and edition inventory are reserved together. A verified positive payment issues the seats. A fully discounted checkout uses the complimentary issuer and its real admission and email records. Keeping redemption history separate lets owners attribute each checkout while preserving payment evidence and existing ticket inventory rules.
