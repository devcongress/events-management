# Changelog

## 2026-12-23

- Added multi-edition public DevCon endpoints and organizer slide publishing (`20261223153000_annual_conference_speaker_materials_published.sql`, `server/app.ts`, `server/routes/annual-conference-website-speakers.ts`, `server/routes/annual-conference-website-merch.ts`, `server/routes/annual-conference-speaker-materials.ts`, `AnnualConferenceNav.vue`, `AnnualConferenceSpeakerDrawer.vue`, `SpeakerMaterialsOrganizer.vue`, and `AdminAnnualConferenceSpeakersView.vue`):
  - Made `provisional_date` optional when creating a new Annual Conference edition so future editions (e.g., 2027) can start completely blank and surface as `coming_soon`.
  - Added `GET /api/public/annual-conference/editions` and generalized public speakers and merch routes to `:year`, keeping merch strictly scoped to the edition where it is active.
  - Added organizer slide uploads (PDF/PPT/PPTX, default published), publish/unpublish toggles, deletion, external slides link editing, and public slide downloads (`GET /api/public/annual-conference/:year/speakers/:sessionId/slides/:materialId`) alongside speaker talk metadata.

## 2026-12-21

- Added **Delete** buttons with subtle red styling beside **Adjust** on desktop expense rows, beside **Adjust / record payment** on mobile expense cards, and inside `FinanceEntryDrawer.vue` in Annual Conference **Finance** (`AdminAnnualConferenceFinanceView.vue`), generalizing the existing `ConfirmDialog` removal flow so manual, non-cancelled expenses can be cancelled from totals and kept in audit history.

## 2026-12-20

- Surfaced the **Delete** button directly beside **Adjust** on desktop table rows and beside **Adjust entry** on mobile cards in Annual Conference **Finance → Income** (`AdminAnnualConferenceFinanceView.vue`), calling the existing confirmation dialog for manual, non-cancelled income records.
- Added multi-year Annual Conference feedback (`/feedback/c/:year`, `/organizer-console/annual-conference/:year/feedback`, and `/organizer-console/annual-conference/:year/feedback/display`) across `lib/annual-conference-feedback.ts`, `lib/feedback-campaign-store.ts`, `server/routes/annual-conference-feedback.ts`, `FeedbackView.vue`, `AdminFeedbackView.vue`, `AdminFeedbackDisplayView.vue`, `AnnualConferenceNav.vue`, `OrganizerPhoneShell.vue`, and `App.vue`, isolating campaigns and responses per edition (`annual-conference:<edition-id>`), mapping each edition's programme sessions into `talk_select` and activity drafts, hydrating annual conference default questions, and preserving Turnstile, rate-limit, duplicate-token, and question-snapshot protections without requiring a schema migration.
- Added a branded DevCongress HTML email template for Annual Conference attendee and `all_community` blasts (`lib/email/templates/conference-update.ts`, `server/annual-conference-attendee-updates.ts`) with safe URL auto-linking, standalone `[Label](https://...)` pink CTA buttons, dark-mode styling, and plain-text fallbacks.
- Added role badges (`Organizer`, `Volunteer`, `Speaker`, `Panelist`, `Moderator`) to Annual Conference check-in guest rows and added a `scope=non_ticketed` Excel export option (`server/routes/annual-conference-check-in.ts`, `src/lib/conference-guests.ts`, `AnnualConferenceGuests.vue`) plus phone routing support for `admin-annual-conference-resources` (`App.vue`, `organizer-viewport.ts`).

## 2026-12-19

- Added Phase 1 payment receipt uploads to Annual Conference **Finance** (`20261219040000_annual_conference_finance_receipts.sql`, `lib/annual-conference-finance-receipts.ts`, `src/lib/finance-receipt-image-compress.ts`, `server/routes/annual-conference-finance-receipts.ts`, `FinanceReceiptUploader.vue`, `FinanceEntryDrawer.vue`, and `AdminAnnualConferenceFinanceView.vue`), supporting up to 7 JPG, PNG, WebP, or PDF files per upload batch (8 MiB max each) with automatic browser image compression, live per-file and overall upload progress bars, private Supabase Storage, magic-byte validation, optional linking to finance entries, on-demand lightbox preview with zero eager egress, download, and confirmed deletion.
- Reopened Annual Conference **Finance** (`/organizer-console/annual-conference/:year/finance`, `20261219020000_annual_conference_finance_reopen.sql`, `lib/annual-conference-finance.ts`, `server/routes/annual-conference-finance.ts`, `AdminAnnualConferenceFinanceView.vue`, and `src/components/finance/*`) with live Paystack website ticket revenue (strictly paid live website orders minus finalized refunds, excluding complimentary and test tickets, auto-refreshing every 15 seconds with trend charts and timestamped live purchase feed), numbered Budgeted Cost versus Actual Paid expense tracking with partial payments, delegatable `finance.view` and `finance.manage` permissions, responsive desktop and phone layouts, and idempotent DevCon26 workbook seed records.
- Added an Owner-only **Show merch on website** toggle for DevCon26 (`20261219010000_annual_conference_website_merch.sql`, `lib/annual-conference-website-merch.ts`, `server/annual-conference-website-merch-repository.ts`, `server/routes/annual-conference-website-merch.ts`, `AnnualConferenceWebsiteMerchToggle.vue`, and `AdminAnnualConferenceView.vue`), exposing `GET /api/public/annual-conference/2026/merch` with `Cache-Control: no-store` so website visibility updates take effect immediately without cache delay.

## 2026-12-15

- Added a permanent, rotatable private organizer link (`/project-night/manage`) for the recurring DevCongress Project Night series (`20261215015500_project_night_management_link.sql`, `server/routes/project-night-management.ts`, `lib/supabase/project-night-recurrence.ts`, `src/views/ProjectNightManagementView.vue`, and `src/components/ProjectNightRecurrencePanel.vue`). Organizers can copy or reset the link from the Project Night recurrence panel, and updates to the cover image, title, description, Thursday `Africa/Accra` schedule, location, and links apply immediately to the source template and active/upcoming occurrences.

## 2026-12-14

- Extended live and test DevCon26 checkout holds from 18 minutes to 60 minutes in `create_conference_checkout_hold_for_mode` and `create_conference_referral_checkout` (`20261214105000_checkout_hold_60_minutes.sql`), and moved Ing. Prof. Elsie Effah Kaufmann to the first position in the DevCon26 featured website speaker lineup (`20261214103700_devcon26_kaufmann_speaker_first.sql`).
- Changed `GET /api/public/annual-conference/2026/speakers` (`server/routes/annual-conference-website-speakers.ts`) to return `Cache-Control: no-store` instead of a 5-minute edge cache (`s-maxage=300`), so speaker name and lineup updates appear immediately alongside the programme outline while keeping versioned speaker photo caching intact.

## 2026-12-13

- Included active complimentary admissions (`issued` and `checked_in`, covering both Owner-issued complimentary tickets and 100% discount referral coupon redemptions, while excluding cancelled tickets) in the public DevCon26 attendance counter (`20261213234000_count_complimentary_tickets_in_counter.sql`, `server/routes/annual-conference-attendance-counter.ts`, `AnnualConferenceAttendanceCounter.vue`).
- Fixed start time editing across Annual Conference **Programme** (`ProgrammeTimePicker.vue`, `AppDropdown.vue`, `lib/programme-time.ts`) and event date-time pickers (`AppDatePicker.vue`, `AdminCommunityEventView.vue`) by resolving the nested Start dropdown `app-dropdown:open` close race on unfocused/delayed clicks, supporting leading-zero hours and direct `Apply` on unscheduled `TBD` slots, committing dirty `datetime` edits on outside/sibling dismissal while keeping `Escape` cancel, and converting community event schedules in the event timezone, and updated `panel` rows in **Programme** (`AdminAnnualConferenceProgrammeView.vue`) so adding or displaying existing speakers as panelists omits their CFP talk or proposal title and labels them simply as `Panelist` or `Moderator`.
- Removed the retired Annual Conference **Finance** navigation tabs (`AnnualConferenceNav.vue`, `OrganizerPhoneShell.vue`), restricted-member route and view (`src/router.ts`, `AdminAnnualConferenceFinanceView.vue`), **People & Access** `finance.view` delegation section (`lib/annual-conference-capabilities.ts`), client API helpers (`src/lib/api.ts`), and `/api/annual-conference/:year/finance*` Hono endpoints (`server/app.ts`) while leaving the historical Supabase tables untouched.
- Added direct organizer-managed **Speaker, Moderator, and Panelist** roster entries in **Speakers → Participation** (`DirectConferenceSpeakerDrawer.vue`, `AdminAnnualConferenceSpeakersView.vue`, `AnnualConferenceSpeakerDrawer.vue`, `server/routes/annual-conference-speakers.ts`, `server/routes/annual-conference-website-speakers.ts`, `server/routes/annual-conference-speaker-headshots.ts`, and `20261213130000_direct_conference_speakers.sql`) with organizer headshot upload/removal, optional organization/bio/profile/email fields, organizer-editable lineup details paired with an Owner-only **Show on /devcon26 website** toggle, compact single-column add drawer sizing, natural page scrolling in the Speakers workspace without sticky header clipping, speaker badge support, and programme-reference deletion guards, and connected **Programme outline** sessions and `panel` **Moderator & panelists** roles directly to this unified confirmed lineup (`AdminAnnualConferenceProgrammeView.vue`, `lib/annual-conference-programme.ts`, `server/annual-conference-programme-speakers.ts`, and `server/routes/annual-conference-programme.ts`).

## 2026-12-12

- Cut Supabase Storage Cached Egress across public media, uploads, and scheduled backups by adding Cloudflare Worker `caches.default` storage-blob caching (`server/http/storage-edge-cache.ts`), versioned public programme speaker photo URLs and public cache headers (`server/annual-conference-programme-speakers.ts`, `server/routes/annual-conference-programme.ts`), a cached Cloudflare media proxy for public `meetup-media` covers and gallery photos (`GET /api/public/media/meetup-media/*`, `lib/event-cover.ts`, `server/routes/public-meetup-media.ts`), automatic client-side WebP compression for speaker headshots, programme avatars, and custom badge photos (`src/lib/meetup-media-client.ts`, `SpeakerHeadshotEditor.vue`, `SpeakerBadgeEditor.vue`, `AdminAnnualConferenceProgrammeView.vue`, plus `scripts/optimize-conference-headshots.ts`), and database-only nightly archives paired with an incremental `age`-encrypted R2 Storage object mirror (`--skip-storage` in `scripts/backup-supabase.ts`, `scripts/sync-supabase-storage-backup.ts`, `.github/workflows/supabase-backup.yml`).
- Added Owner-only **Website sponsors & partners** management (`/organizer-console/annual-conference/2026/sponsors`, `AdminAnnualConferenceSponsorsView.vue`, `server/routes/annual-conference-website-sponsors.ts`, `server/annual-conference-website-sponsors-repository.ts`, and `20261212120000_annual_conference_website_sponsors.sql`) separated into **Sponsors**, **Media Partners**, and **Community Partners**, seeded with all 10 existing DevCon26 partners, supporting raster logo uploads, tile background rectangle colors, links, reordering, programme-reference removal guards, dynamic **Programme** sponsor options, and public read endpoints (`GET /api/public/annual-conference/2026/sponsors` and `.../logo`).

## 2026-12-11

- Switched production Resend quota configuration (`wrangler.toml`, `docs/reference/environment-variables.md`) back to the Free plan limits (`100` daily, `3,000` monthly), updated `getEmailDeliveryHealth` (`lib/email/delivery-health.ts`) to apply current configured limits and recompute health levels over any stale stored row, capped `assessBlastCapacity` (`lib/email/blast-capacity.ts`) by remaining monthly quota as well as daily quota, and noted the `00:00 UTC` daily reset in **Audit Log → Email delivery** (`AdminAuditLogView.vue`).
- Opened **Conference badge** (`canCreateConferenceBadge`, `VolunteerBadge.vue`, `devcon26-badge-role.ts`) to 2026 organizers and owners alongside volunteers on desktop and mobile, adding the `organizer` dot-matrix role label and an `AppDropdown` role selector (`Organizer`, `Volunteer`, `Attendee`) for organizers and owners.

## 2026-12-10

- Added speaker bio editing for Annual Conference speakers in both the Owner **DevCon26 website** lineup drawer (`AnnualConferenceSpeakerDrawer.vue` and `PATCH /api/annual-conference/:year/speaker-sessions/:sessionId/website-lineup`) and the speaker's private workspace (`SpeakerTalkIntakeView.vue` and `/api/conferences/:year/speaker-intake/:token`).
- Updated **Programme** (`AdminAnnualConferenceProgrammeView.vue`, `lib/annual-conference-programme.ts`, `server/annual-conference-programme-speakers.ts`, and `server/routes/annual-conference-programme.ts`) to fall back to `annual_conference_sessions` speaker headshots when `programme_photo_path` is unset, and allow organizers to attach any of the 8 DevCon26 sponsors and partners (`sponsorIds`) to `break` and `sponsor_spotlight` rows for public display.
- Allowed **Ticketing → Coupons** (`20261210110000_referral_allow_reusing_removed_codes.sql`) to reuse custom referral codes after a batch is removed by scoping the unique code hash index and lookup to active (`deleted_at IS NULL`) codes.
- Updated **Ticketing → Coupons** (`AnnualConferenceReferralCoupons.vue`, `conference-referral-batches.ts`, and `20261210100000_referral_shared_code_and_code_statuses.sql`) to support shared multi-use custom referral codes (`max_uses_per_code` via the **One shared code** / **Unique code per slot** segmented control), unify the batch drawer's referral codes and activity into a single status list with strikethrough on redeemed codes and inline buyer/attendee details, and reset the create-batch form when cancelled or reopened.

## 2026-12-09

- Replaced the browser-default `<progress>` bar in **Registration → Community seats** (`AnnualConferenceCommunityTickets.vue`) with a custom accessible progress bar using the in-app pink accent, tabular-numeral percentage, and semantic green completion state, and updated `select-organizer-journeys` / `git-hooks` to filter pre-push organizer journeys by changed files.
- Allowed **Ticketing → Coupons** custom-code batches to accept one custom coupon code per slot based on **Codes in batch**, so organizers can issue a distinct custom code per recipient in a single batch.
- Added a **Paid total** summary card to the Annual Conference Ticketing inventory ledger (`AdminAnnualConferenceTicketingView.vue`) showing the net GHS total collected from confirmed live paid ticket orders (after discounts and finalized partial seat refunds), excluding 100% off referral coupons, complimentary and sponsor allocations, pending holds, test orders, and refunded orders.

## 2026-12-07

- Hid descriptions under break titles in the conference programme outline and cleared break descriptions in the public programme API projection.
- Redesigned **Ticketing → Coupons** to be table-first with 5-row in-app pagination, a top-right **Create batch** button opening a right-side drawer, clearer batch columns (`Status`, `Tickets issued`, `Sales`), batch pause/resume controls, and batch removal behind a confirmation dialog.

## 2026-12-06

- The Referral coupons panel uses a single-row desktop batch form, a compact Batches table that opens batch summary, referral codes, and paginated activity in a right-side drawer, and removes the Test checkout coupons panel from **Ticketing → Coupons**.

- Owners can issue batches of single-use referral codes, track buyers and named attendees, and distinguish discounted payments from fully covered admissions. Each code fixes the ticket quantity for one website checkout.

- Organizers can remove a whole programme time slot and all its sessions in one action. The confirmation shows the time and session count, and Save outline applies the draft change.

- Organizers can drag time slots into a new programme order with a mouse or touch. Parallel sessions move together, and the up and down buttons remain available.

- The programme outline shows a responsive schedule skeleton during its initial load. The time and room labels stay visible while scrolling the desktop preview or editor.

- A programme session can span Main Hall and Room 2 while Room 3 runs a separate session at the same time. The editor and saved outline display the shared session once.

- Redesigned `AdminAnnualConferenceProgrammeView.vue` into a unified WYSIWYG multi-room schedule table (`Time`, `Main Hall`, `Room 2`, `Room 3`, plus spanning `All rooms` bands) so organizers preview and edit sessions directly in place, add parallel room sessions from empty cells, disclose speaker/resource details on demand, and paste multi-room schedules from Google Docs or Sheets.

## 2026-12-05

- Speaker badges now use the uploaded headshot automatically. Speakers can choose a different badge photo or switch back to their headshot, and organizers see the same portrait in previews and exports.

- Restricted DevCon26 website speaker lineup controls (`Show on /devcon26 website`, role, and organization) to Owner accounts only on both the API and Participation drawer, automatically resized speaker headshots between 5 MB and 15 MB before upload, added browser image-link verification and previews, and excluded non-image cloud drive viewer links from both speaker link saves and the public `/api/public/annual-conference/2026/speakers` feed.

## 2026-12-04

- Meetup and annual conference outline editors now recover unfinished work in the same browser after a connection loss or sign-in. Organizers can review a newer saved outline before applying their draft.

## 2026-11-27

- Organizers can change a published native meetup to online or hybrid and add its public joining link later. Guests can open the meeting or save the event to their calendar from the registration page.

## 2026-11-25

- Fixed anonymous website access and narrow CORS for the DevCon26 featured speaker feed and eligible publicity photos, including the photo revision URLs emitted by the feed.

## 2026-11-24

- Recorded a repository-wide technical debt audit in `docs/technical-debt-audit-2026-11-24.md` and linked it from `docs/reference/technical-debt.md` and `docs/INDEX.md`.
- Added DevCon26 website speaker lineup controls (`website_featured`, `website_role`, `website_organization`) in EMS Participation plus cached public `/api/public/annual-conference/2026/speakers` and featured speaker photo endpoints.

## 2026-11-23

- Let organizers choose talks, product demos, or both for an event's call for presentations, and enforce the current selection for new proposals.

## 2026-11-19

- Allow Slack submission moderation to use one existing server-only secret containing all five settings, with fail-closed validation and legacy configuration support.

- Added isolated, explicitly marked Slack moderation tests that cannot publish community events or send submission emails.

- 2026-11-16: Simplify Telegram ticket alerts into clear status, amount, and timestamp groups while retaining their protected Ticketing link and privacy limits.

- 2026-11-13: Replace the Telegram readiness message with a secret-authenticated group status command, retaining the deployment boundary and fixing scheduler access.

- 2026-11-13: Telegram ticket alerts now persist a deployment-version activation boundary and send a one-time readiness message before releasing purchase alerts.

- 2026-11-13: Update Hono and its development server adapter dependencies to address dependency audit findings.

- 2026-11-13: Queue privacy-limited Telegram alerts for future live DevCon26 payment, incomplete checkout and refund events, with independent scheduled delivery and conservative handling of uncertain provider outcomes.

- 2026-11-11: Simplify Annual Conference delegation to expandable sections with one immediate-save switch per sub-tab, while showing limited existing access.

- 2026-11-11: Centralize reviewed Annual Conference registration capability gates while preserving section and sensitive ticket access boundaries.

- 2026-11-11: Verify migration inventory against reviewed filenames instead of a growing count.

- 2026-11-11: Introduce edition-scoped granular Annual Conference capabilities, preserve Owner and existing volunteer reviewer access, and migrate existing decisions to explicit leaves with role eligibility and view/action coupling. Independently granted timeline and phase access includes the phase projection without exposing tasks.

- 2026-11-11: Simplify the DevCon26 ticket counter into a compact row with inline Owner editing and a clear phone layout.

- 2026-11-11: Probe for due payment diagnostics every five scheduled minutes and seed only when eligible, retaining five-minute payment and admission recovery schedules and database retry timing.

- 2026-11-10: Let Owners edit the DevCon26 starting count while keeping net paid tickets calculated automatically.

- 2026-11-10: Add standalone PostgreSQL-backed admission recovery, preserve immediate sends, and park definite provider rejections for explicit review and safe retry.

- 2026-11-10: Use Accra Digital Center in paid and complimentary DevCon26 ticket PDFs and emails.

- 2026-11-10: Schedule managed admission recovery, payment reconciliation, and payment diagnostics every five minutes, with bounded productive queue continuations.

## 2026-11-10 — Clarify managed checkout outcomes

- Return buyer-safe hold, provider observation and whole-order refund context after checkout authorization, while preserving existing verification statuses and treating unresolved checks as unresolved.
- Prefer durable paid or refund records to stale provider observations and recheck after verification errors or concurrent payment reconciliation.
- 2026-11-10: Load speaker badge artwork alongside private badge data, use a smaller lossless backing image, and export the already rendered preview.

- 2026-11-10: Show compact inline icons for speaker proposal email states, with proposal decisions visible in the mixed list.

- 2026-11-10: Organize speaker drawer details into one page with compact sections and the EMS cream, paper, and pink palette.

- 2026-11-09: Explain when a Paystack status check cannot run because its live or test configuration is missing.

- 2026-11-09: Automatically check unresolved Paystack attempts with bounded diagnostic retries, and keep provider reasons compact in order lists.

- 2026-11-09: Keep confirmed payment and refund states clear when Paystack diagnostics are missing or older.

- 2026-11-09: Let ticketing managers check a stored Paystack attempt and distinguish provider outcomes from an expired checkout hold.

- 2026-11-09: Use a breadcrumb to return from test checkout activity to coupons.

- 2026-11-09: Calculate the public ticket counter from a fixed starting count and net fulfilled live purchases, and replace manual controls with a read-only breakdown.

- 2026-11-09: Add a direct complimentary test-email drawer independent of ticket issuance, and match the complimentary loading skeleton to compact desktop rows and phone content.

- 2026-11-09: Use the shared pagination controls for test checkouts, ticket email delivery, volunteer follow-up, and community purchases, including lists without a known total.

- 2026-11-09: Close complimentary review after a successful test send, show a toast and recent provider-acceptance table, and keep failed sends visible without losing the draft.

- 2026-11-09: Present DevCon26 test coupons in a compact monitoring table with a details drawer, with sandbox checkout activity in an in-page table and individual checkout details in a drawer.

- 2026-11-09: Hide the complimentary seat-source selector when only new seats are available; show a capacity note instead. Keep the selector when sponsor allocations are available.

- 2026-11-09: Show safe Paystack verification status and reasons to ticketing organizers, independently of EMS hold and payment lifecycle.

## 2026-11-10 — Speaker update history and composer

- Browse filtered, paginated speaker update history in a desktop table or labeled phone list, with recipient delivery summaries, and open drafts or immutable delivery details in a drawer. Use the compact message-type selector beneath the main speaker navigation. Update and preview drawers use the speaker workspace colors, focus treatment and restrained scrollbars.
- Start a local blank, workspace reminder, or copied update; save before creating a record, and choose all eligible, missing-details, or individual recipients while retaining existing frozen preview and retry safeguards.

## 2026-11-09 — Ticketing navigation polish

- Keep Ticketing sections available while scrolling, simplify the heading divider, and use a compact neutral action to add complimentary tickets.

## 2026-11-09 — Complimentary email review drawer

- View issued complimentary tickets in a compact table and open a ticket for details. Add guests, review the email, send a test, and issue or retry tickets in a side drawer; closing it preserves the draft for reopening.

## 2026-11-09 — Community supporter complimentary admissions

- Owners can select paid live community supporters for their own reviewed complimentary ticket, alongside manually entered guests. Their funded community seats remain available to the community.
- Validate purchase identity and existing named admissions at issuance, preserve purchase provenance, and allow reissue after cancellation.

## 2026-11-08 — Complimentary conference tickets

- Owners can preview and issue named complimentary tickets in Ticketing, using new seats or unassigned sponsor-held seats. The internal reason remains private; each guest receives a queued appreciation email with a ticket PDF and individual badge link.
- Owners can send a clearly marked synthetic test email to a chosen address without reserving a seat or creating an admission or badge capability. Unused complimentary tickets can be cancelled, releasing their seat and invalidating their QR and badge.
- Show complimentary recipients and delivery status separately from paid orders. Failed sends retain their reservation and use the existing safe delivery retry; accepted emails cannot be blindly resent.

## 2026-11-08 — Restricted conference access

- Owners can add or approve a Restricted member and grant specific Annual Conference workspaces for each edition. Restricted members start with no assigned workspaces.
- People & Access groups permissions by workspace and shows what each member can do. Ticketing, Registration, and Check-in can be granted independently, with separate viewing and management permissions where supported.
- Give workspace disclosures animated chevrons and indent the permission controls beneath each expanded workspace.
- Keep all workspace role options visible and selectable in the access request approval dialog on desktop and phones.

## 2026-11-08 — Volunteer badge lettering

- Restore **VOLUNTEER** on volunteer conference badge previews and shared or downloaded images. Attendee and speaker badges retain their existing labels.

## 2026-11-07 — Phone navigation polish

- Add slate icons to every More drawer destination and a distinct Sign out button, retaining permissions and drawer behavior.
- Remove the duplicate Ticketing heading and divider on phones while keeping the page heading available to screen readers. Display delivery health totals and their loading placeholders in a two-column phone grid.

## 2026-11-07 — Volunteer badge photo adjustments

- Restore local photo zoom and positioning alongside the badge preview on desktop and below it on phones. Preview, sharing, and download use the same crop, which resets when a photo is replaced or removed. Group photo and sharing actions into two compact rows on phones.

## 2026-11-07 — Conference overview and phone navigation

- Refine organizer and volunteer conference overviews with a compact date and aligned task summary, plus a badge shortcut for eligible volunteers. Tighten the mobile organizer home greeting and spacing.
- Use one phone More drawer for organizer destinations and a direct Sign out action for volunteers. Reserve footer space once so short conference pages do not scroll unnecessarily.
- Keep notifications and keyboard dismissal above the phone navigation so its actions remain accessible.

## 2026-11-07 — Volunteer badge workspace

- Show **ATTENDEE** on the volunteer conference badge preview and shared or downloaded image.

- Give DevCon26 volunteers a dedicated **Conference badge** tab on desktop and phone. Keep the badge preview and controls steady as they edit their name.
- Place the volunteer badge’s photo, share, and download buttons in one row where they fit, with an icon beside each label.
- Limit the **Volunteers** tab to members with volunteer permissions for the edition. Unavailable mobile section links return to **Overview**.

## 2026-11-07 — Mobile organizer layouts

- Aligned linked and current breadcrumb text while retaining phone touch targets, wrapping, and desktop truncation.
- Replaced wide phone tables in speaker delivery, team access, attendance, and contextual event activity with labeled lists while retaining desktop tables and existing permissions.
- Added a shared phone header, role-aware bottom navigation, and More menu for conference sections and organizer tools. Long subsection lists use a labelled picker; short tabs remain visible when they fit.
- Kept compact phone breadcrumbs through the selected subsection, with same-edition parent links and wrapping instead of horizontal scrolling.
- Moved the 2026 attendance counter to Registration, with compact neutral controls for publishing its estimate or actual count.
- Made Owner Audit Log and Present forms usable on phones, retaining existing authorization. Fixed short-link menu actions to retain the selected record while closing the menu.
- Disclosed secondary filters and email-copy controls, and made programme sessions individually expandable without discarding edits.
- Added compact recipient selection to speaker previews, viewport-safe drawers and confirmation spacing, and clearer mobile action and navigation typography.
- Refreshed the 16 affected phone loading layouts with separate field placeholders and visible gaps, preserving desktop captures and unrelated sections.
- Added synthetic browser coverage for phone composition and picker interaction; production data and email delivery behavior are unchanged.
- Isolated browser preview startup from other local checkouts, with an optional test port and a check that the spawned preview owns the tested address.

## 2026-11-06 — Speaker update selection and previews

- Add Select all eligible and Clear all across recipient pages, with a selected count and the existing 100-recipient limit.
- Keep the test-recipient form in the test-email drawer so reviewing a live update does not ask for a test address.
- Render frozen speaker update previews through a private, Owner-bound HTML endpoint so email styling works under the production security policy. Preserve the separate live-delivery activation gate.

## 2026-11-06 — DevCon26 volunteer badges and attendance counter

- Volunteers can sign in with their approved Google account, personalize a badge from the conference overview, and download or share the PNG on supported devices.
- Speakers can share the badge PNG directly from their existing private editor on supported devices.
- Badge artwork highlights Accra Digital Center with a pink map pin and dotted trail.
- The conference overview can show a turnout estimate that starts at 20 and rises every two days until event day. Owners can switch it to valid admissions and confirmed speakers. The website can read the same count from EMS.

## 2026-11-06 — Community event moderation in Slack

- Review pending community events in EMS or approve and reject them from the private Slack card. A decision from either surface updates the card and uses the existing submitter notification workflow.
- Run `/allow-me` to enable limited Slack moderation for private-channel members or connect an existing EMS account that uses a different email address. EMS records the Slack-only reviewer's profile email and decision time and shows **Not in EMS**.

## 2026-11-06 — Browser journey CI budget

- Allow five minutes for the full browser suite and log each journey’s start and completion time to make CI timeouts easier to diagnose.
- Run checks in a version-matched Playwright image so CI no longer installs browser dependencies from an apt mirror on each run.

## 2026-11-06 — Speaker monitoring and action feedback

- Show participation, headshot and social submission statuses before opening a speaker, with explicit missing details in the organizer drawer and optional badge/materials below.
- Keep secondary button hover neutral and primary labels white, remove blanket hover outlines and ordinary button lifts, and preserve keyboard focus.
- Close speaker test-email drawers after a successful send and confirm the destination with the existing toast; preserve the address and error for retry on failure.
- Align the workspace publicity deadline and new follow-up drafts with the approved 12 November copy. Existing saved campaigns and acceptance history are unchanged.

## 2026-11-05 — Headshot-first speaker workspace

- Put publicity headshots and social handles first; support photo upload, an HTTPS link, or reuse of the saved badge photo.
- Keep badge customization optional and preserve its unsaved edits when collapsed. Move optional session materials below participation and support details.
- Give organizers private access to the original headshot. Preserve existing badge photos, crops, external links and acceptance history; require the additive headshot migration before deployment.

## 2026-11-05 — Discoverable speaker update tests

- Offer a direct test-email action for a saved update and selected speaker, including when live update sending is disabled.
- Simplify the update editor heading and history separator.

## 2026-11-05 — Separate speaker follow-up updates

- Preserve original speaker acceptance messages and delivery records while composing a separate follow-up with the existing private workspace link.
- Add versioned drafts, selectable prior acceptance recipients, personalized preview and test controls, and independent delivery history with guarded retries.
- Reuse scheduled speaker delivery and signed provider receipts; require verified queue migrations and explicit rollout activation before sending updates.

## 2026-11-04 — Resume an expired organizer session

- Lock the open workspace at session expiry and offer Google sign-in from the same page. Restore the authorized page and tab on success, and offer a retry when the session service is unavailable.
- Present recovery actions as labeled icon buttons in a desktop dialog or a phone bottom sheet, with visible keyboard focus.

## 2026-11-04 — Ticket orders and conference check-in

- Open Orders on live paid purchases. Separate checkout attempts and test orders, distinguish quoted prices from money received, and show when an unpaid checkout started.
- Keep attendance in Registration. Guests remain searchable before the event, but named and QR admissions open only at midnight on the conference date in Accra. The lock notice shows the date or explains when it is unavailable.
- Use yellow selected filters and pink keyboard focus in Orders and Guests; show order email statuses as plain text.
- Match the Orders loading placeholders to the filter row, desktop table, and phone cards, including the plain delivery status and the Details action.

## 2026-11-04 — Recover missed Paystack confirmations

- The canonical Worker now checks unconfirmed managed orders even with legacy preview checkout enabled, and drains the ticket emails queued by recovery. Preview deployments do not claim this work.
- Managed Paystack webhooks return HTTP 200 for confirmed payments and recorded late-payment outcomes. Unresolved confirmations remain retryable, and delayed webhooks cannot issue a second ticket.

## 2026-11-03 — Ticketing tabs and speaker delivery refresh

- Add icons to all five Ticketing tabs. Keep the speaker delivery refresh action in Delivery and remove its duplicate from the proposal review queue.

## 2026-11-03 — Speaker upload feedback and file removal

- Reserve space for pink progress and save feedback when uploading a badge photo or supporting file. Speakers can clear selected files and remove uploaded materials from their private workspace.

## 2026-11-03 — Speaker photo storage and loading placeholders

- Add a visible gap between adjacent placeholders in shared skeleton loaders.
- Show current speaker photo count and storage alongside total badge photo storage in Speakers → Participation.

## 2026-11-03 — Speaker uploads and badge preview

- Show upload progress, file limits, and confirmation for badge photos and session materials. Speakers can see, replace, or remove their saved badge photo and enlarge the current badge in a desktop dialog or phone bottom drawer.
- Align the technical requirements and accessibility text areas on desktop.

## 2026-11-03 — Speaker workspace readability

- Use the available desktop width for badge and logistics controls. Warn before leaving with unsaved edits or a selected file awaiting upload.
- Soften the background illustration so labels and upload instructions stay legible where they overlap it.

## 2026-11-03 — Speaker list pagination

- Proposals, Participation, and Delivery use a single neutral frame and show six entries per page. Each section keeps its own page within the edition.

## 2026-11-03 — Speaker drawer by section

- Keep the selected-state color on its label and use neutral dividers for speaker logistics, badges, and files.

- Show the speaker name and availability in each Participation row. Open the drawer for the talk title, slides, and logistics.

- Participation opens the selected speaker’s logistics and materials. Delivery opens the decision email status, recipient, attempt count, timestamps, and available recovery actions.

## 2026-11-03 — Compact speaker delivery rows

- Keep the speaker badge ZIP download in Participation and remove the duplicate above the Proposals queue.

- Read each delivery on one line under shared speaker, recipient, status, attempt count, timestamp, and error headings. Narrow screens scroll the table horizontally. The talk title is available in the drawer. Pointer hover uses a soft gray fill, and keyboard focus retains its outline. Open the row for attempts, retry timing, and error details.

## 2026-11-03 — Speaker outcome preview and test

- Explain availability, uploads, and support requests before the Open private link button. Keep website and contact buttons together on phones and protect the header label against Gmail dark-mode inversion.

- Use the published DevCon26 date and venue in speaker acceptance emails: 19 December 2026 at Ghana Digital Center, Accra.

- Review personalized speaker outcome emails in a responsive drawer and send an exact frozen preview to a chosen test address without queueing a speaker decision.

## 2026-11-03 — Speaker logistics due date

- Keep accepted speakers’ workspace, file uploads, and badge available after the logistics due date; organizers can revoke the private link explicitly.

## 2026-11-03 — Speaker outcome message editing

- Offer a personalized acceptance template with session details and the configured logistics due date, while preserving customized messages and requiring review and save before sending.
- Remove the suggested-template replacement control from the message editor.

- Give outcome messages a six-line starting field that grows with the message up to a viewport-aware limit, then scrolls internally.
- Use thinner, lighter scrollbars in the message field and ready-to-send recipient list.

## 2026-11-03 — Text action hover

- Keep hover outlines on boxed controls while text-like actions use their text cues, including the access request and volunteer follow-up actions. Keyboard focus remains visible.


## 2026-11-03 — Private speaker details

- Let accepted speakers share optional accessibility support, a headshot HTTPS link, and a social handle in their private workspace. Authorized speaker viewers can review these details in the proposal drawer; they are not published automatically. The new private-details migration must be applied and verified before deployment.

## 2026-11-03 — Speaker workspace sections

- Split speaker proposals, participation, delivery, and outcome messages into URL-backed sections with icons, preserving message drafts when switching sections. Participation shows recorded availability and resource links; owner-only delivery shows provider status, attempts, and retry timing. Keep call controls and the logistics deadline visible while scrolling, with space below the sticky tabs.

## 2026-11-02 — Community submission rejection form

- Keep rejection actions visible while the review form scrolls, grow the organizer message as it is edited, and collapse the email preview with its subject visible.

## 2026-11-02 — Programme text actions

- Show an underline only while an enabled Programme text action is hovered. Keyboard focus uses a distinct fill, including after cancelling photo removal.

## 2026-11-01 — Programme speaker actions

- Underline enabled copy and portrait actions on pointer hover and retain a visible keyboard focus indicator on the file chooser.

## 2026-11-01 — Speaker programme for DevCon26

- Link accepted proposals to programme rows, review suggested descriptions, and reuse optional speaker portraits. Save outline publishes the authored 2026 programme through a dedicated public read endpoint for the website.

## 2026-11-01 — Programme time picker

- Set a start time and duration in a compact picker with a minute stepper, an optional previous-session shortcut, and a live finish time. Focusing the minute value highlights its underline.

## 2026-11-01 — Button hover feedback

- Add a fine-pointer hover edge to action buttons, with a label-only underline for the Programme details disclosure, while retaining existing focus and disabled behavior.

## 2026-11-01 — Compact programme editing

- Show the conference programme as a compact schedule, with aligned fields, row details on demand, and a single editing toolbar in the sticky heading. Confirm row removal before changing the draft. Existing lead data remains intact but is no longer shown.

## 2026-11-01 — Programme draft state hardening

- Store per-year programme drafts in a key-safe map while preserving draft state when organizers switch editions.

## 2026-11-01 — Annual Conference programme outline

- Let Owners and Organizers maintain an ordered programme outline for each conference edition on desktop and phone, with revision conflicts protecting concurrent edits.

## 2026-11-01 — Reports navigation

- Group attendance and feedback under Reports, preserving section filters while switching and restoring report context in event breadcrumbs. Existing overview links redirect to the matching section. Reports tabs use attendance/feedback icons and compact spacing above the content.

## 2026-11-01 — Quiet publication status refresh

- Keep successful event publication feedback clear by suppressing errors from its automatic website/Slack status refresh. Explicit monitoring refreshes still report failures.

## 2026-11-01 — Annual Conference speaker outcomes and workspace

- Let Owners save speaker outcome messages, preview personalized emails, and queue selected recipients with frozen payloads and delivery monitoring. Address corrections and link replacements now require a fresh preview before sending.
- Allow authorized organizers to open or copy an existing private speaker workspace without rotating the link or sending email.
- Add optional private presentation uploads and accepted-speaker badge personalization, organizer previews, PNG exports, and bulk ZIP downloads.

## 2026-11-01 — Full-height work-plan controls on scroll

- Include the measured breadcrumb height in the sticky offsets for the conference phase controls and board headings, keeping the full phase bar visible beneath navigation while scrolling.
- Add organizer and volunteer browser coverage at 1024px and 1440px across three scroll positions.

## 2026-11-01 — Illustrated organizer and volunteer README

- Add a visual tour of Events, Registration, Feedback, conference planning, and volunteer tasks, including the phone view.
- Capture the actual app with synthetic data and standard organizer/volunteer permissions; add a reproducible screenshot script and capture notes.
- Refresh the README’s technology summary to reflect Vue Router, TanStack Query, and Supabase-backed persistence.

## 2026-11-01 — Feedback closing and failure notifications

- Allow feedback campaigns with responses to close, reopen, or save when their questions are unchanged; skip rewriting those questions and retain the guard against actual edits.
- Return an actionable 409 response for locked question edits. Show save/close failures in the shared toast as well as an accessible inline alert, with explicit recovery guidance for server and connection failures.

## 2026-10-31 — Presentation pixel courier

- Add a larger, responsive code symbol with a pixel trail beneath the audience QR board, alternating direction with quiet intervals. Reserve a clear bottom margin beneath the QR links; pause in hidden tabs and disable it for reduced motion and print.

## 2026-10-31 — Dev-server dependency audit

- Pin minimatch to 11.0.1 across the Hono dev-server and lint tooling to address the globparts amplification advisory reported by CI.

## 2026-10-31 — Present Forms selection

- Remove the pink focus outline around form cards after selection. Keep selected backgrounds and checkboxes, with keyboard focus indicated on the checkbox only.

## 2026-10-31 — Ticket purchase short link and QR

- Reuse the canonical short-link service for DevCon26 ticket purchases. Add copy/open/download controls in ticketing and an optional ticket QR tile to Present Forms.
- Route only the exact ticket checkout path to devcongress.org; other short links retain their EMS destination. Add two forward migrations for the destination enum and existing ensure RPC. These migrations and the EMS/short-link deployments are required before live use.

## 2026-10-31 — Organizer UI refinements

- Use pink completion bars and each person’s matching work-plan Navii avatar, deriving icons from the full roster so filtering does not change their identity.

- Replace assignee cards on the conference overview with aligned horizontal completion bars, readable names, and completed/pending counts. Keep the existing pending-only population, owner-filter links and restricted-access rules. Use the shared paper surface, warm-gray borders, mixed-case column labels, and compact rows; remove card hover movement. Preserve the separate phone conference route.

- Balance the volunteer composer with matching Message and Recipients panels, a 55/45 desktop split, four recipients per page, and one shared preview footer.

- Use the shared date/time picker in volunteer broadcasts. Replace recipient cards with readable selection rows, visible selected states, and compact shared pagination; preserve selection across search and pages.

- Keep desktop conference breadcrumbs sticky with the conference header beneath them. On pages with subsection navigation, only breadcrumbs remain sticky. Expanded edition forms scroll normally. Remove the decorative stripe from selected volunteer recipients.

- Remove redundant framing lines around ticket pricing, empty sponsor allocations, and order-detail fields. Retain separators between actual pricing tiers and admission seats.

## 2026-10-30

- Pace admission email retries with a shared database lease and provider cooldown; preserve frozen payloads for up to 23 hours and stop uncertain older deliveries for operator review. Add bounded queued payment reconciliation, conservative initialization recovery, and shared-network checkout limits with buyer/order safeguards. Requires migration `20261030210000_checkout_delivery_recovery.sql`; not applied by this change.

- Fix false speaker-blast preview-change rejections after JSONB storage reorders object keys; compare recipient and session fields while retaining real-change safeguards.

- Add an optional event outline to desktop and mobile blasts: ordered session titles and speakers, without session times. Preview the included outline, reject stale outlines at confirmation, and preserve rendered content for scheduling, capacity deferral and retries.
- Add monthly speaker blasts as a separate workflow: personalized speaker updates and missing-slides reminders, exact recipient/link previews, one message per email address, durable acceptance history and bounded idempotent retry. Keep expired or mismatched private links out of reminders and label the existing manual follow-up log honestly. Requires the new speaker-blast storage migration before hosted use.

- Keep source modules and brand asset imports with Vite during local development so loading-skeleton and logo imports cannot hit the API HTML fallback and leave the organizer workspace blank.

- Refine Sign out into a quiet secondary control with a thin border, 6px corners, and an exit icon. Condense registration email delivery into one summary row, retaining accepted totals, nonzero attention states, and failed-email retry while removing redundant explanatory cards.

- Make desktop and mobile Sign Out buttons rectangular with 2px corners. Replace sideways hover movement with a warm-yellow background while preserving keyboard focus, press feedback, and reduced-motion support.

- Restored completed selected-speaker links for monthly events as a slides-only editor through the local end of the event day, while preserving one-time completion semantics and every other link closure.

## 2026-10-30 — Managed buyer-paid processing fee

- New EMS-managed DevCon26 checkout holds now quote a 1.95% buyer-paid processing charge immutably, exposing subtotal, fee, and gross total without changing historic merchant-absorbed order records.

## 2026-10-29 — Ticket management email relevance

- Queue purchaser ticket-management access only when a flexible-ticket order includes a gift, buyer-managed claim, or community-shareable handoff. Self-only flexible orders now receive their admission delivery without an irrelevant Manage tickets link.
- Add a forward-only, before-insert outbox trigger. Existing queued, accepted, or frozen email rows and their stored capabilities remain unchanged; this change neither resends nor alters historical mail.

## 2026-10-29 — Simplify email previews and polish navigation

- Simplify email previews into a template picker and visual/plain-text preview, with an Owner-only test send to the signed-in address. Restore same-origin preview framing through Pages while retaining the preview document's restrictive policy.
- Align volunteer tab dividers, place disabled Finance last, bring Events tabs closer to their breadcrumb, align the email delivery legend and controls, and correct upward-opening dropdown placement.

## 2026-10-29 — Preserve desktop navigation and tighten underline tabs

- Keep the desktop navbar horizontal when Owner destinations exceed the available header width. Move excess links into an anchored More disclosure, retain role filtering and order, and preserve focus across resizing. The full-width menu is limited to viewports at or below 960px.
- Align labels close to a single pink divider indicator across Ticketing/Registration section rows, Annual Conference navigation, event Registration, and Audit Log. Preserve 46px targets, horizontal scrolling, focus outlines, and reduced-motion behavior; update the matching Audit Log loading fixture.
- Add navigation fitting tests and isolated browser checks for desktop overflow, keyboard dismissal, resize focus, and shared underline geometry. Refresh affected responsive loading captures.

## 2026-10-29 — Patch the development request adapter

- Pin the Vite development adapter's `@hono/node-server` dependency to 2.1.3 to address GHSA-rmxm-3fg6-px4f. Preserve the existing Hono/Vite versions and Bun production entry, then refresh loading-capture fingerprints against the updated lockfile.
- Keep full-history secret scanning enabled while excluding only SHA-256 skeleton inventory rows in the exact manifest path. Independently verify completed artifact hashes and all matching raw rows before scanning, including duplicate or unused rows that parsed JSON could hide. Add integrity regressions and verify credential-like values outside the exception remain detected.

## 2026-10-28 — Faithful app loading and website typography/navigation

- Group Ticketing into Overview, Orders, Delivery, Sponsors, and Testing using the shared section row also used by Registration. Preserve filters and drafts across URL-backed section changes and browser Back; close hidden drawers and menus.
- Add cached-label organizer breadcrumbs, with same-year conference parents and compact phone trails. Enable responsive Ticketing on phones, add its permission-gated mobile entry, use Orders cards, and improve touch targets, safe-area drawer spacing, and section overflow cues.
- Record shared visual and responsive rules in `DESIGN.md` and link them from agent guidance and the codebase index.
- Keep below-fold Orders loading visible through a capped inline preview; add a held-response phone regression that scrolls to and verifies actual skeleton bones instead of accepting an empty loading region.
- Preserve internal list-card fields during capture instead of treating entire list items as atomic blocks. Verify promoted files through a fresh capture-server module graph and require the rendered leaf-bone count to match the saved artifact, catching stale JSON registrations with unchanged outer dimensions.
- Replace broad generic loading layouts with a section catalogue for public forms, organizer operations, annual-conference workspaces, mobile routes, and independently fetched panels. Give structurally different tabs and roles their own fixtures; preserve existing content during refresh, and keep error, empty, submission, and authentication states meaningful.
- Match tables, forms, summaries, QR boards, directories, task boards and ledgers to their loaded structure. Reuse actual presentational components and styles for complex layouts, respect reduced motion, keep fixtures inert, and bound page previews to the viewport including ancestor padding.
- Load local Source Sans 3 and Bricolage Grotesque variable fonts matching the website main branch. Match its cream navbar, logo sizing, text links, pink underline, dropdown behavior and focus treatment while preserving EMS destinations, role access, and the separate phone routing policy.
- Replace the remaining native delivery-status and community-purchase mode menus with the shared app dropdown, including its keyboard behavior and portal positioning. Enforce the same control in loading fixtures and add repository guidance plus a regression check against new native selects.
- Capture one named section at a time in its container context at six responsive widths after fonts settle. Track source dependencies and artifact hashes, verify runtime geometry, preserve unselected captures, and use staged promotion with recovery instead of partial artifact replacement.

## 2026-10-28 — EMS-managed Testing and Live checkout

- Add an Owner Payment mode form that reviews Testing/Live and exact approved emails as one versioned change; preserve free registration testing and separate free/paid and sales availability controls.
- Use one runtime website checkout with settings-version rejection before provider work, strict mode-specific keys, durable initialization URL recovery, immutable order provenance and historical callback/webhook compatibility. Retire new legacy paid initialization with HTTP 410.
- Preserve provider transaction facts and distinguish expired test failure from live refund review. Keep test inventory/admission isolated and recheck test recipients through claims, community assignment and email delivery after mode changes.
- Apply combined PDF-ticket, badge and private-management fulfillment to new managed orders in either mode while preserving historical/frozen payloads and ordinary outbox/scheduler retries. Accept existing unambiguous emailed key fragments alongside canonical capability links.
- Add focused database, route, access/CORS, callback, UI and website checks, plus an isolated desktop/mobile Owner settings journey. Application and migration source do not prove production payment, inbox delivery or camera acceptance. The forward migrations require separate approved application; no sales opening or history cleanup is automatic.
- Add a permission-only follow-up after the read-only target audit found residual client `TRUNCATE`, `REFERENCES`, and `TRIGGER` grants on four private ticketing tables. Preserve service access and existing data, reject inherited access, and correct the local fixture's erroneous public-execution expectation for social-card email leasing. Already-applied migration files remain unchanged.

## 2026-10-27 — Focused volunteer campaign tabs

- Open the Owner-only Campaign workspace on Volunteer updates; separate Outcome emails, Invitations, and Settings so each task is reachable without scrolling past the others.
- Preserve update drafts, selected volunteers, and outcome filters between tabs. Keep delivery details accessible from both invitation and outcome records.
- Compact invitation progress, move setup and provider diagnostics to Settings, and support keyboard navigation and two-column tabs on phones. No database migration is needed.

## 2026-10-26 — Selected-volunteer Resend broadcasts

- Add an Owner-only volunteer update composer whose eligible pool is accepted volunteers, with no automatic selection and exact-subset selection that persists across search and pagination.
- Freeze the selected recipient/version list and production-rendered email for ten minutes, then reject stale confirmation instead of silently expanding or replacing the audience.
- Reuse the existing three Resend segment slots across event and volunteer Broadcasts. Queue bounded contact cleanup/import, create the Broadcast programmatically, preserve scheduling and retry visibility, and leave transactional accepted/not-selected outcome delivery unchanged.
- Add a forward migration and reviewed catalog contract. The user applied it separately and the read-only live schema gate passed; no email was sent or application deployment performed.

## 2026-10-26 — Stabilize mobile Speakers filter verification

- Wait for fonts and responsive layout frames before measuring mobile filter targets. Preserve the exact 44px minimum, viewport containment, overflow, role, and desktop/mobile checks; report measured geometry on failure.
- Exercise Approved, Rejected, and Pending filters for both speaker roles. No application, settings, schema, or production changes.

## 2026-10-26 — Resolve hosted community purchase lookup

- Infer the allocation/order relationship instead of supplying its declared 64-character constraint name, which PostgreSQL truncates. Verified the hosted read-only query against Supabase; no schema changes.

## 2026-10-26 — Keep browser CI on a supported runner

- Pin the browser verification job to Ubuntu 24.04 because Playwright 1.60 cannot install Chromium dependencies on the new Ubuntu 26.04 `ubuntu-latest` image. Keep every verification step enabled.

## 2026-10-26 — Community drawer scroll containment

- Keep the community purchase drawer header and Close control fixed while only its content scrolls. Lock and restore both document and body scrolling, clip the dialog shell, and contain overscroll within its content.

## 2026-10-25 — Grouped community purchases

- Group paid community seats by purchase with supporter details, assignment progress, and live/test filters; retain completed purchases and distinguish cancelled seats.
- Open a responsive right drawer for per-seat recipient entry, review, and assignment using the existing owner-only, idempotent action. Refresh progress after assignment and keep keyboard focus inside the drawer.
- Add parent-order pagination and validated community-only response mapping, with focused route and mapping tests. No migration or production changes.

## 2026-10-25 — Improve access request review and submission feedback

- Give owners a full-width searchable request table with ten-row pagination, submission dates, a right drawer for full notes and approval actions, and readable mobile rows. Preserve approval roles and decision confirmations.
- Replace the large yellow pending message with a calmer request summary, clear next steps, and status refresh feedback. Preserve successful submissions and known status if a refresh fails.
- No API, authorization, database, or email behavior changes.

## 2026-10-24 — Keep preview tickets outside venue inventory

- Exclude test orders from organizer inventory and SQL venue-capacity checks while preserving their tickets, badge links and payment history.
- Insert preview holds with test provenance atomically through a private helper; retain live capacity, recipient, payment-domain and admission guards.
- Requires reviewed migration `20261024140000_test_orders_outside_venue_inventory.sql`; no settings or existing records are rewritten.

## 2026-10-24 — Prompt preview delivery and email details drawer

- Start the existing preview-only admission outbox dispatcher after confirmed test payments, including signed webhooks; preserve leases, idempotency and scheduled retries.
- Fix the preview relay’s unsupported redirect mode and report catalog failures.
- Open Registration email details in an accessible right drawer with live status, keyboard dismissal and focus restoration.

## 2026-10-24 — Patch dependency audit findings

- Upgrade Zod to at least 4.6.6 and the Undici override to 7.30.1 to resolve the four reported dependency advisories. Preserve audit enforcement without adding exceptions.

## 2026-10-23 — Combined preview ticket email

- New opt-in preview orders receive one branded ticket email containing a private QR PDF attachment, a badge-editor link, and purchaser management access where applicable. Paystack remains responsible for payment receipts. Gift recipients retain separate, scoped access.
- Reused DevCongress logo, Inter typography, restrained pink/yellow branding, and mobile light/dark email styling. QR codes are no longer embedded in the new email body.
- Added a preview-only opt-in migration and transactional insertion hooks; no existing email rows are backfilled, and live orders cannot opt in. User-applied migration verified against the live catalog; preview activation follows the Worker deployment.

## 2026-10-23 — Patch preview test dependencies

- Upgrade Vitest and its mocker dependencies to 4.1.12 to resolve both reported moderate advisories and restore the dependency audit gate. Existing audit exceptions are unchanged.

## 2026-10-22 — Preview badge completion and delivery visibility

- Return a self-seat-scoped badge grant after verified complete-test payment; keep gift recipients and legacy live access isolated.
- Validate paid test-order provenance and testing enablement for preview badge editing.
- Inspect preview relay delivery counts and fail visibly when a queue is unconfigured or reports failures; preserve test-only leasing and unrelated queued mail.
- Add a separately reviewed preview-only email finalizer migration correcting PostgreSQL retry backoff typing, without replacing the production finalizer.
- Render preview QR PNGs from the portable QR matrix and include event details plus independent, seat-scoped badge access in the ticket email. Preserve existing badge links.

## 2026-10-21 — Full-flow preview ticket testing

- Add a separate preview-only Paystack test checkout with real ticket/claim and badge email fulfillment for approved testers. Catalog and initialization share paid/open, internal-lifecycle, price, tester, and email-readiness checks.
- Preserve immutable test-order provenance, reject live/test payment mismatches, block event admission and live refunds for test tickets, and mark badge downloads and organizer orders.
- Route private email links back to the originating preview and keep test mail held when testing is disabled.
- Include the two reviewed forward migrations applied separately by the user; this PR does not apply SQL or deploy production.


## 2026-10-21 — Align public tickets and sponsor operations

- Show one GH₵150 individual ticket in 2026 organizer pricing and sandbox checkout; prevent new 2026 price edits and group coupon/test purchases. Retain legacy price columns and old orders for compatibility.
- Reject new buyer-managed sponsor allocations from public flexible checkout. Keep buyer-managed history readable while sponsors are reserved separately in EMS.
- Clarify that sponsor reservations hold capacity but do not yet issue or email QR tickets.

## 2026-10-21 — Clear PR dependency audit

- Update Vite from 6.4.3 to the patched 6.4.5 release so the DevCon26 price reconciliation PR passes the dependency audit. Application and migration behavior are unchanged.

## 2026-10-21 — Reconcile DevCon26 ticket prices

- Match EMS fallback prices and new database defaults to the agreed GH₵150 per person, with GH₵450/GH₵750 legacy group totals and no group discount.
- Add a forward migration that corrects the 2026 stored prices only when the old values and zero-order safety conditions hold. Existing test quote and coupon functions use those stored prices for future sessions. Verify the exact 2026 row in the read-only delivery gate. Keep flexible checkout in `foundation`; migration application and sales activation remain separate.

## 2026-10-21 — Meetup registration layout and typography

- Center the desktop registration card both horizontally and vertically within the viewport while leaving the fixed collaboration illustration in its existing bottom-right position behind the card. Keep the artwork out of document flow so it cannot add page height.
- Match the public website's Bricolage Grotesque headings and Source Sans 3 body type on the meetup registration page, with calmer metadata and form weights. Allow the same Google Fonts stylesheet and font hosts through each EMS response CSP layer.

## 2026-10-20 — DevCon26 flexible paid ticket foundation

- Update Hono to patched version 4.13.11 to clear the static-path double-decoding advisory reported by the PR dependency audit.
- Restore the guarded Annual Conference Ticketing management tab and route for Owners and Organizers with `ticketing.manage`; keep Finance disabled and public ticket sales behind their separate activation gates.
- Add a forward migration that lets a ticketing manager correct unpublished ticket prices while free registration is closed and no checkout order exists. This permits the GH₵150 sandbox rehearsal without opening paid sales; test coupons use the same sandbox price source.
- Add a GH₵150 per-seat Paystack checkout contract for mixed self, gift, sponsor-managed, organizer-managed community, and buyer-shareable community allocations. The provider's per-transaction amount ceiling bounds one payment; buyers can place additional orders.
- Add immutable allocation snapshots, capacity-locked holds, private one-time claims, individual admission delivery, and separate social-card eligibility. Keep payment verification and admission QR generation on the server.
- Add a restricted Paystack test-checkout preview email path so approved feature-origin testers can receive clearly marked test-only messages without live seats or QR codes.
- Let the GH₵150 sandbox rehearsal read configured edition prices while public sales remain free/closed. Keep the public price catalog closed, require the agreed regular and team prices, and replace stale sandbox preview origins with the current website branch origin.
- Add forward migrations and read-only verification contracts. These files do not apply themselves or open sales; live schema verification and explicit activation remain separate rollout gates.

## 2026-10-19 — App-wide loading and layout refresh

- Replace routed and inline hand-built loading placeholders with responsive Boneyard captures tied to each page's initial data boundary. Preserve loaded content during background refresh and keep the protected pre-JavaScript boot screen.
- Retune shared Inter/IBM Plex Mono typography, labels, navigation touch targets, and mobile arrangements while retaining the DevCongress cream, yellow, pink, and ink identity.
- Add isolated synthetic fixture capture, an artifact manifest, hash-checked registry rebuild, and phone/tablet/desktop capture widths.

## 2026-10-19 — Volunteer outcome batch recovery

- Recovered the 32 stalled not-selected outcome emails with their original frozen payloads and batch idempotency key. Resend accepted all 32 and delivery webhooks marked all 32 delivered; the issue was a Worker outbound-request budget exhaustion before the provider call, not a Resend quota cut.
- Validate an entire claimed outcome batch in one service-only database request and replay its provider events in one request after finalization. A failed pre-send verification now finalizes the claim with an explicit retry or attention state instead of leaving it indefinitely in progress.
- Set the production quota guard to the paid Resend plan's 50,000 monthly emails, using the same ceiling as the effective daily guard because the provider reports no separate daily limit. Preserve the application's 54-per-day combined volunteer claim cap and 35-email transactional reserve.
- Add a forward migration and catalog contracts for the two batch functions. Apply and verify the migration before deploying the Worker change.

## 2026-10-18 — Outcome delivery table and individual hold/resume

- Separate acceptance/not-selected delivery tables from Delivery health, with search, status filters, ten-row pagination, mobile rows and plain-language delivery evidence.
- Add Owner-controlled row hold/resume for future singleton deliveries; preserve frozen payloads, provider keys, retry limits, global pause and all legacy batch mappings. Existing safe retries remain explicit.
- Add forward migration `20261018210000_volunteer_outcome_row_controls.sql` and verification contracts. Deployment requires migration first; no migration is applied by this change.
- Cover API authorization, presentation, local PostgreSQL safety/race checks and fixture-only desktop/mobile journeys.


## 2026-10-18 — Volunteer outcome email presentation

- Simplified acceptance/non-selection emails into a letter layout with direct headings, readable saved-message paragraphs, and one action. Removed the black masthead, outer box border, inset cards, side borders, and decorative slogans. A dedicated responsive letter shell keeps this change scoped to volunteer outcomes.
- Promoted only the first recognized standalone Google Meet link into a button, preserving text order and the original plain-text message.
- Added the public DevCon26 page to non-selection HTML and plain text; retained saved copy and frozen delivery payloads.
- Verified focused template/catalog/test-send tests, typecheck, lint, and local responsive previews. No emails sent or deployment performed.

## 2026-10-18 — Phone-friendly speaker review queue

- Show full proposal titles, speaker names, session types, dates, and text statuses in tappable rows on phones; retain the desktop table and existing review drawer.
- Increase queue filter and pagination touch targets, stack pagination on narrow screens, and accommodate the drawer safe area. Speaker permissions, decisions, and email delivery remain unchanged.

## 2026-10-18 — Mobile conference speaker navigation

- Add Speakers to the mobile conference bottom navigation for users with speaker view/manage access, opening the current edition speaker inbox. Remove the disabled Finance and Ticketing placeholders from mobile; allow the existing speaker inbox route on phones while keeping desktop navigation and permission checks unchanged.

## 2026-10-18 — Activate DevCon26 speaker website redirect

- Forward exact speaker alias GET/HEAD requests through the Pages layer to the API Worker; retain the Pages form when the redirect flag is off.
- Enable the production speaker alias handoff after website deployment, successful test submission, and organizer confirmation in the 2026 EMS inbox. Existing short codes continue through the alias; rollback remains setting the flag to false and redeploying. No migration required.

## 2026-10-18 — DevCon26 speaker website handoff

- Support the exact registration-paused website preview alongside the existing public-checkout preview for DevCon26 CFP CORS and Turnstile hostname validation. Keep the public speaker redirect disabled during preview testing.
- Preserve the existing redirect mechanism for activation after the website is live; current conference short codes and QR images need no regeneration.
- Preserve EMS proposal intake, organizer review, closed-call checks, other years, monthly calls, and private selected-speaker links. Add a short-link-to-website chain regression and rollback coverage; no live proposal submitted or migration applied. Deployed the scoped preview fix with the redirect disabled (Worker version `57b52caf-d418-408c-8eca-0181a6d4048c`); verified live GET/preflight CORS and the non-redirecting EMS speaker page.

## 2026-10-16 — Test-email field consistency

- Use the shared form control styles for the volunteer test recipient, including focus, validation and disabled states. Remove conflicting local input styles; keep the form coverage regression unchanged.

## 2026-10-16 — Explicit cancelled registration recovery

- Add Owner-confirmed recovery in Guests, creating a fresh linked registration and queued notice while retaining the cancelled ticket and email history. Preserve waitlist priority, testing restrictions, and idempotent repeated actions.
- Keep public duplicate intake opaque and non-reactivating; explain on the website receipt that an existing or cancelled registration does not queue another email.
- Add API, disposable PostgreSQL concurrency/history, and organizer confirmation-flow coverage. The new recovery migration must be applied before rollout; implementation verification does not recover live registrations or send mail.

## 2026-10-16 — Volunteer outcome test emails

- Add a test-email box for saved acceptance and non-acceptance messages, with a custom recipient or the signed-in Owner email, including when the selected applicant group is empty.
- Send one production-rendered `[TEST]` sample without changing decisions or campaign queues. Keep Owner access, recipient validation, rate limits, stable retry keys, and explicit provider-acceptance feedback.
- Add route regressions and organizer journey coverage. No database migration or live email send is part of implementation verification.

## 2026-10-16 — Contextual registration email activity and manual speaker sends

- Add manager-only email activity beside each registration guest, with scoped delivery milestones, errors, sender readiness, and confirmed safe retries; retain the edition-wide Emails screen and exact recipient search.
- Save annual speaker selection/rejection without sending. Require an explicit initial send in the existing speaker drawer, then retain bounded recovery for initiated deliveries.
- Prepare a forward database guard against retrying cancelled or superseded email records. Verify the guard in a disposable PostgreSQL registration fixture; migration application and EMS deployment remain separate approval steps.
- Keep email payloads, QR capabilities, and claim leases out of organizer responses. Provider acceptance is distinct from delivery; this view is not an immutable per-attempt ledger and does not yet include social-card emails.

## 2026-10-16 — Repair registration crypto resolution and simplify disabled tabs

- Prepare a forward migration qualifying pgcrypto calls with the Supabase `extensions` schema in registration ticket issuance, ticket social-card provisioning, social-card delivery, and QR check-in. Preserve function search paths, permissions, settings, records, and delivery policies.
- Add a disposable `--free-only` database regression using production-like extension placement: reproduce the old failure, then verify registration, waitlist promotion, social-card queues, QR races, and tester restrictions after repair.
- Move disabled Finance and Ticketing after enabled conference tabs; remove their Disabled pills on desktop/mobile while preserving disabled semantics.
- The user applied the migration separately; read-only live verification confirms all 22 required contracts, including the crypto repair. No tester settings or live registrations were changed by verification.

## 2026-10-16 — Put conference admission actions inside Guests

- Consolidate registration management and check-in into one searchable, alphabetically filtered Guests list, with optional camera scanning. Keep the five monthly-style Registration tabs; remove the separate Check-in tab.
- Match admissions to registrations only by ticket identity, preserve waitlisted/cancelled registrations and unmatched paid/bearer tickets, and refresh admission status after registration changes.
- Keep check-in-only volunteers on the minimal roster route with a Guests tab; redirect managers' old check-in links to Registration → Guests. No new migration, production setting, or attendee data change.

## 2026-10-16 — Disable conference Finance navigation

- Keep Finance visible but disabled for authorized users in desktop and mobile conference navigation, matching Ticketing. Direct Finance links return to the same edition's overview.
- Preserve the Finance implementation, APIs, permissions, and records. No migration or data change is required.

## 2026-10-16 — Align conference Registration with monthly events

- Share the monthly Registration heading, tab rail, and overview styling with the annual conference. Add Summary, Guests, Form & capacity, Emails, and Blasts panels while keeping Check-in inside the same stable page layout.
- Use complete-roster search, alphabetical filters, status filters, and eight-row pagination. Replace the oversized check-in card with the familiar guest-list treatment and an optional Scan with camera action.
- Surface existing protected email-delivery history and confirmed failed-email retries; preserve blast audience review and confirmation before queueing. Annual blast scheduling is not exposed because its backend does not support it.
- Preserve conference admission rules, capability boundaries, disabled Ticketing navigation, and existing data. Add isolated browser coverage for layout stability, multi-page search, and confirmed email/blast actions; no live messages are sent by these checks.

## 2026-10-16 — Make annual conference check-in list-first

- Add a capability-gated, stable paged attendee roster limited to the current edition’s issued and checked-in tickets; return only the fields required for check-in and never expose roster email addresses.
- Make name search and the existing alphabetical filter the primary flow, with confirmed manual check-in for named tickets and a QR-only path for unnamed bearer tickets. Camera scanning is optional and requests access only after volunteers choose it.
- Reload the complete roster after manual or QR admission while keeping the current search and alphabet filter. Preserve the exact-email server lookup and all existing atomic check-in behavior; no database or live-data changes.
- Nest Check-in under Registration for managers and scanner-only volunteers, move the existing capability-gated capacity control into Registration, and show Ticketing as disabled in desktop and mobile navigation while redirecting its old UI route. Ticket/order APIs and data remain unchanged.

## 2026-10-16 — Compact registration settings rows

- Align registration mode, availability, and their review action on one desktop row; align the approved-tester email field and review action side by side. Keep stacked controls on narrow screens and preserve confirmation behavior.

## 2026-10-16 — Prepare temporary DevCon26 CFP website handoff

- Add an exact-path, default-off, no-store `302` for the public EMS annual CFP page and its trailing-slash alias, with a matching Vue navigation guard and a fixed production website destination.
- Keep query strings out of the redirect and leave CFP APIs, monthly/other-year forms, organizer routes, and private speaker links untouched. Activation waits for the production website route to be deployed and the EMS CFP request to work from the production website origin.

## 2026-10-16 — Owner-managed registration rehearsal

- Add dynamic tester-only registration and conference-email restrictions using the existing database, with internal testing markers, private settings, and a forward migration. Testing consumes real capacity and does not automatically clean up records.
- Enable a server-gated localhost registration path and an Owner-confirmed local email batch action; hosted Turnstile verification remains required.
- Align Registration with the app's editorial panels, dropdowns, loading state, and confirmation dialogs for availability, testing, cancellation, and attendee updates.
- Extend route, delivery, migration-contract, and disposable PostgreSQL coverage. Shared-database migration application and real inbox/camera acceptance remain rollout steps.

## 2026-10-16 — Scoped DevCon26 registration preview access

- Allow the exact website branch preview origin for registration CORS and POST-origin checks, with matching registration-only Turnstile hostname validation.
- Keep unrelated public/organizer endpoints, other preview hosts, production localhost restrictions, and registration/email activation unchanged. Cloudflare widget hostname configuration remains a separate prerequisite.

## 2026-10-16 — Scoped DevCon26 annual CFP preview access

- Allow the exact website branch preview origin on `/api/cfp/conferences/2026` and accept its hostname in the 2026 CFP Turnstile check while retaining the existing production hostnames.
- Keep other CFP years, routes, preview origins, production localhost, submission action validation, rate limits, and configured public/organizer CORS behavior unchanged. Cloudflare widget hostname configuration remains a separate prerequisite.

## 2026-10-16 — Annual conference registration and volunteer admission

- Add free name/email registration with per-edition normalized-email uniqueness, capacity-aware FIFO waitlisting, cancellation/promotion, and an Owner-controlled free/paid switch. Paid intake is Regular-only; incompatible late payments are recorded for refund rather than issued admission.
- Add Annual Conference Registration management, repeat reviewed attendee updates, and a mobile Check-in section for explicitly delegated volunteers. QR and manual admission use row locks so concurrent volunteers cannot admit the same ticket twice.
- Queue private QR confirmation and separate optional social-card links. Admission/update senders are disabled until configured, use bounded idempotent retries, and distinguish provider acceptance from inbox delivery.
- Support the website registration and annual CFP flows with narrow public CORS, Turnstile, request limits, and neutral duplicate responses.
- Add four forward migrations and their final-state verification contracts. Shared-database application, live registration activation, and real email sends remain separate rollout steps; see `features/annual-conference-registration.md`.

## 2026-10-13 — Isolated sandbox payment confirmation emails

- Queue one clearly marked TEST confirmation per newly verified sandbox checkout, independent of real ticket and social-card email delivery.
- Require a separate disabled-by-default email gate, complete sandbox/test-key configuration, Resend sender settings, and an exact purchaser-email allowlist. Unapproved recipients are suppressed; no admission tickets, QR codes, persistent social cards, or resume links are created.
- Freeze provider payloads and idempotency keys; use claim-token leases and bounded retries, with ambiguous/expired work held for investigation instead of unbounded resends.
- Add forward migration `20261013180000_devcon26_test_checkout_emails.sql` and verified schema contracts. Deployment, migration application to shared databases, recipient approval, and sending remain separate activation steps.

## 2026-10-12

- Added a separately gated DevCon26 live checkout bridge that creates standard EMS holds and Paystack attempts, verifies payment server-side, and only then grants the buyer access to per-seat social-card editing.
- Scoped buyer editing to seats from the verified paid order, with private photo upload and name updates. The later option depends on the existing collection-email delivery configuration; the test checkout remains sandbox-only and creates no persistent cards or admission claims.
- Kept production activation, email configuration, migration application, and deployment as separate operational actions; no database migration was added.

## 2026-10-12 — Offer optional social cards after paid DevCon26 ticket orders

- Create one optional social-card slot per real issued ticket only after an order transitions to paid; sandbox checkouts and existing historical orders do not receive slots.
- Send the buyer a separate, retry-safe collection link, with a card per ticket and the option to personalize, download without a photo, or return later.
- Keep buyer collection access scoped to the paid order, use a hashed collection capability, and reuse the existing private photo storage, crop, opt-in publishing, and revocation controls.
- Preserve ticket QR delivery and check-in as separate flows; collection email remains disabled unless its dedicated Resend configuration is enabled.

## 2026-10-12 — Delegate Annual Conference Ticketing safely

- Add an edition-scoped **Manage ticketing** responsibility in People & Access for Organizers, while retaining platform Owner access by default and denying Volunteer grants.
- Drive Ticketing navigation, direct-route admission, ticket operations, check-in, delivery retries, sponsor allocations, and DevCon26 test coupons from the same capability instead of the generic Owner role.
- Add a forward-only database constraint and eligibility trigger update so invalid Ticketing grants cannot be persisted.

## 2026-10-12 — Refine the volunteer outcome-message editor

- Give the saved-copy editor a clearer desktop proportion and a compact mobile layout, with labels and controls aligned consistently.
- Place outcome and subject side by side on wider screens, use a compact fixed non-resizable message field, and reduce editor spacing.
- Show the persisted template version and whether the current edits are saved; disable Save message until the content changes.
- Assert the compact, non-resizable field in the organizer browser journeys.
- Keep campaign previews tied to the saved server-side message and preserve the existing reviewer permissions and version guard.

## 2026-10-12 — Use EMS ticket settings as the DevCon26 price source of truth

- Publish a price-only, no-store public catalog from EMS edition settings; the website cards and isolated test checkout consume current prices and fail closed when the catalog is unavailable.
- Recalculate sandbox quotes and fixed-coupon eligibility against current EMS prices while preserving already-prepared checkout snapshots; no live order, admission, finance, or payment behavior is activated.
- Add a forward-only migration contract and isolated PostgreSQL regression coverage for repricing and coupon bounds.
- Match the coupon-constraint contract to PostgreSQL's live catalog rendering; the applied schema rule and migration SQL remain unchanged.

## 2026-10-12 — Align mobile dropdown journey checks with the visual viewport

- Compare teleported review-filter geometry against the same visual viewport bounds used by the dropdown component, and report individual failed bounds and measured rectangles.
- Wait for dropdown placement styles to settle across animation frames before measuring mobile filter geometry.
- Cancel delayed route scroll resets after user interaction so they cannot move an open mobile menu away from its trigger.
- Allow local journey screenshots and traces to be written to an explicit directory without replacing existing repository artifacts.

## 2026-10-12 — Guard volunteer outcome browser coverage at push time

- Refresh the Owner and reviewer fixtures with persisted accepted and not-selected outcome templates, including a reviewer PATCH save with its optimistic version guard and an Owner preview that sends only the selected decision.
- Align review filtering journeys with Submission status and verify the four controls remain a contained 2x2 mobile grid beneath search while each teleported menu panel stays in the 320px viewport with an operable scroll region. The Submission journey scrolls to `All applicants` before its ordinary click.
- Run the local production build and organizer browser journeys for journey-sensitive pushed source/contracts, while safely skipping documentation-, migration-, test-, and presentation-only changes before the existing migration gate.

## 2026-10-12 — Persist volunteer outcome messages before Owner preview

- Add service-only, append-only accepted and not-selected outcome-message templates with safe initial copy and optimistic version guards.
- Let application reviewers edit and save the shared message versions above Reviews, with Submission, Review, Decision, and Invitation filters retained in the queue.
- Make the Owner Campaign display saved messages read-only and reject browser-authored copy during outcome preview, so queued payloads are always derived from persisted server data.

## 2026-10-12 — Keep volunteer outcome browser journey aligned with its preview contract

- Include the frozen per-recipient subject and text payload in the Owner outcome-preview browser fixture, matching the API response rendered by the organizer UI.
- Restore coverage of the rendered email preview without changing the live email, migration, or send behavior.

## 2026-10-12 — Correct volunteer outcome migration audit metadata

- Align the two volunteer outcome batch function probes with the intentionally empty, hardened PostgreSQL `search_path` created by the existing migration.
- Keep the applied database functions and migration SQL unchanged; this corrects only the read-only verification contract and avoids replaying an already-applied migration.

## 2026-10-11 — Protect private sandbox checkout activity

- Replace inline test-checkout disclosures with an app-native bordered five-row table panel and an in-panel pagination footer, preserving the existing server pagination boundary.
- Keep purchaser identity and payment/checkout references out of the closed table; its keyboard-accessible Details control opens an accessible right-side private-details drawer with focus trapping, Escape/backdrop close, focus restoration, and background inert/scroll lock cleanup.
- Repeat the sandbox-only, no-admission boundary in the activity panel and private drawer. No migration, payment activation, or live ticket behavior is changed.

## 2026-10-11 — Preserve verified DevCon26 payment-fee breakdowns

- Add a forward-only ticket-order ledger that keeps the frozen ticket subtotal, buyer-paid processing charge, provider-requested amount, provider fee, and verified gross amount distinct without changing the sandbox checkout or enabling live sales.
- Keep merchant-absorbed payments strict by default; an explicit server-only pass-fees policy accepts a surcharge only when verified Paystack facts prove the requested ticket amount and provider fee details.
- Use the verified gross amount for capacity-exhaustion refunds and preserve the immutable breakdown in payment-receipt payloads. Document that a public exact fee quote requires separate merchant-account and rounding validation.
- Simplify the organizer-login secondary action to “Request access”; it gains its underline only on pointer hover while retaining keyboard focus treatment.

## 2026-10-11 — Compose and batch volunteer outcome emails

- Let Owners maintain distinct accepted and not-selected plain-text subjects and messages, then freeze escaped personalized HTML/text payloads and the complete recipient audience in the existing confirmation preview.
- Queue the frozen audience into durable 50-recipient Resend batches, each with a stable idempotency key and ordered per-recipient mapping. A provider response must return exactly one unique ID per frozen recipient; ambiguous results retry the complete unchanged batch.
- Preserve Owner-only preview/confirmation, decision-version locks, no-email-before-confirmation, existing delivery records, and the unapplied migration boundary.

## 2026-10-11 — Recover stalled organizer OAuth callbacks

- Bound the complete browser-side organizer OAuth callback with one deadline so a provider, exchange, session refresh, navigation, or cleanup promise cannot leave the Programme Cover permanently busy.
- Abort a stalled token-exchange request where supported and show a retry-safe failure state that keeps organizer content closed until the server confirms an active membership.
- Clarify that the self-service access-request path is for unapproved accounts; approved accounts continue through ordinary Google sign-in.

## 2026-10-11 — Prepare bearer ticket operations and private order detail

- Create one independently usable, hash-only QR ticket capability per confirmed paid seat, including team orders, and queue one buyer-addressed bundle instead of requiring attendee assignment.
- Add an atomic, Owner-gated check-in command with neutral invalid outcomes, validated input, and successful-scan audit events; QR credentials remain absent from logs and operator reads.
- Add a distinct five-row real Ticket orders table and accessible right-side detail drawer. Sandbox coupons, test references, and test activity remain in their separate test-only area.
- The migration, future email sender, scanner interface, live payment activation, and deployment remain separately approved operational steps; this change does not send email or collect live payments.

## 2026-10-11 — Separate DevCon26 social-card magic-link delivery

- Replace the social-card foundation’s ticket-email trigger with an independent, retry-safe capability-issuance and transactional-delivery outbox. Issued attendee and selected/confirmed speaker cards have separate hashed management capabilities, public slugs, and no QR, payment, receipt, or speaker-intake authority.
- Add Owner-only issuance, fragment/header-based management reads and updates, private validated photo upload, opt-in public JSON, and website-owned rendering/OG integration. Public responses exclude capability and recipient data; private photos are proxied without signed URLs.
- Add a dedicated scheduled Resend sender which issues only `https://devcongress.org/devcon26/social-card/#<capability>` links, requires a provider message ID before acceptance/scrubbing, and remains fail-closed until distinct deployed sender settings are approved. Clean legacy ticket-outbox capability payloads before removing the old trigger.

## 2026-10-11 — Send DevCon26 sandbox returns straight to confirmation

- Derive each approved origin's Paystack sandbox callback at the DevCon26 payment-confirmation route, avoiding the visible event-page relay after a successful hosted payment.
- Preserve exact-origin validation and sandbox-only activation; the confirmation page normalizes the provider reference before server-side verification. No migration, live payment activation, ticket issuance, or email delivery is added.

## 2026-10-11 — Add private DevCon26 social-card foundation

- Add a private, RLS-protected social-card record and Storage bucket for future attendee and selected-speaker cards, with separate hashed management capabilities and revocable public slugs.
- Create an attendee capability only when a named ticket is issued, carry it only in the pending ticket-delivery payload, and remove it once the provider accepts or delivers the email. QR, payment, and ticket data remain absent from cards.
- Add shared attendee/speaker visual card primitives plus eligibility, display-name, crop, and opaque-id helpers. The migration is included but unapplied; card management, image upload, and public sharing endpoints remain future work.

## 2026-10-11 — Link migration delivery guidance from the README

- Add the migration delivery gate to the top-level technical documentation map, directing maintainers to the read-only verification setup and its audit-environment boundary.

## 2026-10-10 — Compact ticket email delivery filtering

- Replace Delivery health's status pills with the shared app dropdown beside Refresh, with keyboard support and 44px controls/options in a responsive toolbar.
- Preserve all five filter choices, status-to-query mapping, page resets, record counts, health totals, and safe retry behavior. No email send, migration, or payment activation is added.

## 2026-10-10 — Align test coupon form fields

- Give discount type/amount and maximum uses/expiry consistent label-to-control spacing in two aligned desktop rows, with a single-column mobile layout.
- Keep spacing local to the coupon form, preserving shared dropdown/date-time behavior, validation, disabled states, and nearby discount guidance. No migration or payment activation is required.

## 2026-10-10 — Match eligible-pass checkboxes to the app UI

- Replace browser-blue coupon pass controls with app-styled pink checkboxes, crisp checkmarks, visible keyboard focus, and 44px label targets.
- Preserve independent native checkbox selection, validation focus, and the disabled form during coupon creation. Restore platform rendering in forced-colors mode; keep reduced-motion support.
- Change presentation only, without a migration or checkout/payment activation.

## 2026-10-10 — Simplify test checkout activity into a five-row table

- Replace stacked checkout entries with a compact, semantic table showing date/reference, pass/coupon, payment amounts, and status. Keep private purchaser details and full identifiers in each row's disclosure.
- Request five checkout records per page with a visible range and Previous/Next controls, independently of the existing eight-coupon pages. Keep horizontal scrolling within the table on small screens.
- Preserve legacy purchaser fallbacks, failure/attention reasons, and the test-only boundary. Reuse existing server pagination; no migration or payment activation is required.

## 2026-10-10 — Generate test coupon codes and use app-owned form controls

- Replace the native discount select and expiry popup in Owner Ticketing with EMS's shared dropdown and date/time picker, preserving local-time expiry conversion, keyboard focus, validation, and disabled states during creation.
- Generate grouped, cryptographically random test coupon codes on the server rather than accepting manual codes. Retry unique collisions at most four times and never automatically retry other database or ambiguous transport failures.
- Show the stored code immediately after creation and add copy feedback to the latest code and coupon list, including manual-copy fallback and cleanup on navigation.
- Keep Owner/session/CSRF protection, redacted audit metadata, immutable terms, and the test-only checkout boundary unchanged. Reuse the existing coupon RPC and migration; no new migration or live payment activation is required.

## 2026-10-10 — Gate delivery on required Supabase schema verification

- Add offline migration inventory/contract validation to CI and the feature-this workflow; reject unregistered SQL, changed hashes, unsupported/empty probes, and new migration-version collisions.
- Keep full-history secret scanning enabled while narrowly excluding validated migration-inventory SHA-256 rows from the generic API-key rule; other lines and paths retain default detection.
- Add bounded catalog-only verification in an explicit read-only transaction, with typed checks for five previously missing/partial schema changes and test-checkout coupons. Keep the 92 historical migrations clearly labeled as unverified hash inventory and do not infer execution/backfill history.
- Add explicit, composable pre-push hooks that inspect the pushed HEAD's committed inputs, preserve the existing identity hook, and reject dirty gate inputs; guard the manual Worker deployment command.
- Add a trusted-main/manual live CI workflow with a separate catalog-audit credential, keeping live credentials out of PR code. CI environment configuration and independent Cloudflare automatic-deployment enforcement remain external activation steps; no migration, credential, payment, or deployment is applied by this change.

## 2026-10-10 — Add isolated test checkout coupons and private purchaser tracking

- Add read-only coupon quotes and frozen discounted test checkouts with bounded purchaser name/email, server-owned GHS pricing, exact-origin access, and coupon-specific rate limits. Keep provider messages directed to the configured test inbox and public responses free of purchaser identity.
- Reserve uses atomically for 15 minutes, bind UUID retries to normalized purchaser/pass/code input, release trusted failures and expired holds, and count verified payments once. Persist late exhausted-coupon or money-mismatch outcomes as test payments needing attention.
- Add Owner-only coupon creation/availability controls, immutable database terms, redemption counts, and paginated private checkout activity in Ticketing, with existing CSRF and audit protection.
- Add domain, public/Owner API, UI boundary, migration isolation, and isolated real PostgreSQL regression coverage. The forward migration and coordinated website/backend rollout remain unapplied; live payments, inventory, finance, tickets, and email activation are unchanged.

## 2026-10-07 — Allow exact website previews to test DevCon26 checkout

- Add sandbox-only, non-credentialed CORS for explicitly configured HTTPS preview origins without changing the shared main website, general public API, or organizer origin settings.
- Derive Paystack test return URLs from the validated initiating origin and namespace retry UUIDs by origin so another preview cannot reuse the wrong callback.
- Retain anonymous checkout, server-owned GHS pricing and buyer inbox, test-key/provider-domain checks, rate limits, signed webhooks, and isolated test persistence; no live payments or admission tickets are enabled.
- Add configuration, CORS, callback, retry, neighboring-route isolation, and live-key regression tests; document the exact preview allowlist and the separate live-checkout activation boundary. No database migration is required.

## 2026-10-07 — Harden combined DevCon26 ticketing delivery

- Let the signed Paystack webhook reach its own verification handler without organizer login, enforce the public 64 KiB body ceiling, and keep all organizer Ticketing APIs protected.
- Require a live merchant key and provider-verified live domain before any live order confirmation; test keys/results remain confined to the independent sandbox.
- Add a forward-only ticket-email correction that requires a nonempty provider id for accepted sends and scrubs raw QR capabilities at acceptance and delivery updates, including previously accepted payloads. Safe pre-acceptance retries retain their required token.
- Add adapter, API-access, and migration-contract regression coverage. The forward migration is included but not executed by this source delivery.

## 2026-10-07 — Connect isolated public DevCon26 test checkout

- Add no-login public Paystack sandbox initialization and server-verified return endpoints, plus a separately signed sandbox webhook. Reject live keys, client pricing, untrusted return origins, unsafe hosted-checkout URLs, and non-test provider results.
- Keep sandbox sessions and provider-event deduplication in service-role-only tables, entirely separate from live inventory, orders, finance, refunds, admission tickets, and email outboxes. Fixed server-owned sandbox prices match the published cards.
- Preserve the public website's approved modal, photo overlays, and scroll/animation behavior while adding availability, loading, retry, pending, failure, and verified-test states. The website defaults to the deployed EMS API, without organizer authentication or browser secrets.
- Deployment, the new database migration, hosted test configuration, and an actual provider test transaction remain separate activation steps; this change does not open live sales.
- Update the existing build-time `sharp` override to patched 0.35.5 so the high-severity librsvg advisory does not block the feature's dependency security check.

## 2026-10-06 — Harden DevCon26 ticket-email operations

- Redact outbox payloads, idempotency keys, QR capabilities, and claim leases from both list and retry responses, even when a database RPC returns a full row.
- Make the Owner delivery ledger filterable and paginated across the full conference edition, with edition-wide health counts so older failures remain discoverable and safe to retry.
- Keep the ledger operational-only: it does not activate Resend or send any email until a separately configured sender and worker are deliberately enabled.

## 2026-10-06 — Add safe DevCon26 ticket-email delivery operations

- Add an edition-scoped Owner delivery ledger with queued, accepted, delivered, and failure visibility, without exposing transactional payloads, QR capabilities, idempotency keys, or worker leases.
- Bound email sending to five attempts with backoff and provide a narrowly safe retry command only for definite pre-provider-acceptance failures; accepted or provider-ambiguous messages are never blindly resent.
- Add audit-backed retry operations and a compact Ticketing delivery-health view for later provider-worker activation.

## 2026-10-06 — Allow draft DevCon26 price setting

- Replace generic pass cards with a compact pricing ledger and progressively disclosed Owner editor, with one explicit save action.
- Store Regular, Team of 3, and Team of 5 prices as edition-scoped integer pesewa settings; validate exact decimal GHS input without JavaScript float conversion.
- Lock price changes atomically when sales leave draft or any order exists, and copy the locked setting price into each checkout hold.

## 2026-10-06 — Polish DevCon26 ticketing operations UI

- Rework the Owner ticketing workspace into an inventory ledger that accounts for paid, sponsor-held, and active checkout-held seats before showing availability.
- Add a clear checkout activation-readiness card, safer changed-value capacity controls, and pass cards that foreground price, group value, and draft status.
- Make sponsor reservations accessible with named inputs, per-field inline validation, live feedback, and responsive contact disclosures that keep sponsor and seat inventory primary.

## 2026-10-06

- Added DevCon26 payment-processing foundations: a disabled-by-default Paystack adapter, signed webhook parsing, a provider-event idempotency ledger, atomic held-order payment confirmation, per-seat ticket creation, and a durable transactional email outbox for later Resend receipt and ticket/QR delivery.
- Added non-transferable DevCon26 attendee assignment, hashed QR capabilities, idempotent ticket-delivery outbox entries, and leased, retry-safe transaction-email delivery commands for later Resend activation.

## 2026-10-06 — Add atomic DevCon26 checkout holds

- Add a retry-safe pending-payment order command with server-owned DevCon26 tier quantities and GHS pesewa pricing; it expires abandoned holds after 15 minutes.
- Serialize each edition's paid seats, named sponsor allocations, and active checkout holds under the ticketing-settings row lock so parallel checkouts, sponsor allocations, and capacity reductions cannot oversell capacity.
- Keep payment delivery deliberately inactive: no hosted checkout route, merchant configuration, provider credential, or ticket issuance is enabled by this lifecycle groundwork.

## 2026-10-06 — Establish annual-conference ticketing foundation

- Add an edition-scoped ticketing domain with immutable DevCon26 GHS prices: Regular at GHS 199.99, Team of 3 at GHS 549.99, and Team of 5 at GHS 849.99.
- Add safe public-capacity accounting that starts at 200 and prevents reductions below issued, sponsor-held, or active checkout-held seats.
- Add the relational ticketing foundation for private sponsor allocations, paid orders, and individual attendee tickets, with same-edition source constraints and mandatory identity for issued tickets.
- Keep the foundation deliberately payment-inactive: no checkout, payment-provider credentials, ticket issuance, or public paid-ticket endpoint is enabled by this change.

## 2026-10-06 — Stabilize controlled organizer browser saves

- Replace teardown-prone Playwright request listeners in the optimistic work-plan journey with bounded fixture save gates and explicit PATCH-status sequence assertions.
- Preserve the journey's optimistic movement, queued-save, rollback, request-count, and failure-state coverage while allowing the suite to exit cleanly after all scenarios finish.

## 2026-10-06 — Refresh newly patched audit dependencies

- Pin the Vue runtime to patched 3.5.42 and pin patched transitive `source-map-js` and `postcss-selector-parser` versions.
- Preserve the narrow, time-bound `GHSA-vfj7-8cjw-p6xm` exception as the only audit allowlist entry; all newly patched advisories remain enforced by CI.

## 2026-10-06 — Align request access with the DevCongress editorial system

- Bind the shared public-form collaboration image through a runtime constant so Vite keeps the public PNG URL intact during route boot instead of requesting it as a JavaScript module.
- Add one motion-free decorative collaboration illustration around the active public-form route allowlist, keeping it out of organizer CRUD, authentication, system-design, and other non-form views.
- Keep the artwork semantic-free and non-interactive as a clipped lower-right layer: it stays above wrapped form-root backgrounds while its pointer-transparent surface leaves controls unobstructed, uses compact mobile sizing, and scales into a deliberately cropped composition from 1280px upward without reserving layout space.
- Refine the shared form artwork into a fixed, safe-area-aware background layer beneath transparent routed page roots. It now frames the visible collaboration group from the generated PNG rather than scaling its transparent canvas, so desktop uses the lower-right space confidently while mobile remains a compact viewport embellishment with no document-flow overflow.
- Keep the subject crop intentionally light at the lower-right edge and opt only the shared form frame out of the existing page enter/leave transform so the decorative layer stays still during route changes.
- Give the post-Google request-access flow the same shared form artwork as every other allowlisted public form.

- Rebuild the request-access screen with the shared DevCongress editorial layout, panels, labels, inputs, and actions while retaining the existing access-request and session behavior.
- State the review policy as a second introductory paragraph, with no separate card or divider: every request is reviewed by a DevCongress owner, access is never automatic, and no email is sent.

## 2026-10-03 — Repair local request-access navigation

- Bind the request-access view's public DevCongress logo through a runtime URL so Vite no longer asks the Hono fallback to serve the PNG as a JavaScript module when the post-Google route lazy-loads.
- Add a focused source-level regression test for the runtime binding. The Google exchange and request-session API behavior are unchanged.

## 2026-10-03 — Time-bound the braces dependency-audit exception

- Allow only `GHSA-vfj7-8cjw-p6xm`, the currently unfixable build-tooling advisory in the Tailwind 3 dependency chain, until its 2026-11-03 review date.
- Keep the moderate-severity dependency audit, CodeQL, and secret scanning active for every other advisory and security check.

## 2026-10-03 — Retire the classic Quiz and global Leaderboard

- Remove the standalone public and organizer Quiz/Leaderboard routes, navigation, legacy Next copies, profile claim/merge tools, PDF-to-quiz prototype, and their retired API endpoints.
- Restrict the retained quiz-named runtime to System Design Learning Room sessions only, preserving its participant, presenter, scoring, and persisted compatibility data without a migration or data deletion.
- Remove stale feature/configuration references and new-event checklist items while retaining explicitly historical product records for context.

## 2026-09-30 — Patch audited transitive dependencies

- Override `brace-expansion` to 5.0.12 and `undici` to 7.29.1 to incorporate the audited Node 20-compatible security fixes.

## 2026-10-01 — Safely restore organizer access requests

- Restore the Google-verified, explicit organizer access-request flow, its separate 30-minute request session, request form, and Owner-only People & Access queue without granting organizer access to requesters.
- Keep the mounted organizer session query during OAuth identity transitions, clear only non-session data, and force the refreshed server session into the same observer before protected navigation. Unknown accounts remain unauthenticated and go only to the request form.
- Restore the centered DevCongress-branded request form with its restrained editorial illustration, responsive layout, and reduced-motion-safe button feedback while preserving the existing request and authentication behavior.

## 2026-09-30 — Add bounded organizer access requests

- Add a Google-verified, explicit access-request path for people outside the organizer allowlist; it uses a separate 30-minute HTTP-only request session and sends no email.
- Add an Owner-only People & Access queue to approve Organizer or Volunteer access, or decline a request; disabled memberships remain protected by the existing re-enable workflow.
- Use service-role-only, row-level-secured tables and atomic database decisions with identity locks, audit records, strict request bodies, origin checks, and request throttling.

## 2026-09-29 — Add Apple and Outlook calendar imports to event blasts

- Keep Google Calendar as the primary event-blast action and add full-width, email-safe **Apple Calendar (.ics)** and **Outlook / other apps (.ics)** choices that reuse the event-specific calendar attachment.
- Add self-hosted 20px Google, Apple, and Outlook provider marks in white chips, keeping the adjacent visible text as the fallback for image-blocking email clients.
- Clarify in HTML and plain text that `.ics` downloads are one-time imports and do not update automatically; omit provider choices when the relevant safe calendar destination is unavailable.
- Add focused template coverage for provider labels and destinations, unsafe/missing calendar URLs, invalid dates, all-day and fallback end ranges, and calendar-facing text sanitization. No email, production, or provider action was performed.

## 2026-09-28 — Clarify volunteer reviews and outcome queue decisions

- Widen and restructure the reviewer drawer around readable applicant identity, full motivation and travel-support context, a highlighted availability answer, and one versioned review save that explicitly does not email anyone.
- Make Owner outcome operations a clear save → audience → preview → confirm path, distinguish `Not sent` from preview-authoritative eligibility, and state that queue delivery only processes confirmed work.
- Keep delivery health collapsed while labelling it as provider-capacity and scheduler diagnostics; add isolated 320px, 390px, desktop, long-content, empty-cohort, keyboard, scroll, and no-confirm-before-preview organizer-journey coverage. No live campaign, email, database, or production action was performed.
- Rename and regroup invitation progress stats so pending delivery, submitted follow-up answers, and failed/bounced/suppressed/complained issues cannot be misread as volunteer-selection acceptance; count semantics are unchanged.

## 2026-09-28 — Increase volunteer sender cadence without widening delivery limits

- Add three isolated volunteer-drain slots to the existing minute-level scheduler, giving the queue four processing opportunities per 15-minute cycle while keeping each invocation to one route and at most one invitation-or-outcome delivery.
- Preserve the alternating 15-minute invitation/outcome fairness windows, shared 54/day campaign cap, 35-message reserve, quota reads, leases, retries, and idempotency rules; four opportunities are a ceiling, not a guarantee of four invitations.
- Document the intentionally uneven nine/two/two/two-minute slot spacing and add exact scheduler-slot, rollover, delayed-clock, invalid-time, and missing-secret regression coverage. No live email, database, deployment, or migration operation was performed.

## 2026-09-28 — Clarify and paginate volunteer application reviews

- Replace the loose review rows with an aligned, responsive Applicant / Review / Invitation / Submitted grid that safely wraps long applicant identities and provides full-row keyboard-accessible review controls.
- Distinguish submitted review badges from neutral Awaiting response and Not invited states, retain Sent/Not sent as an independent invitation signal, and mark submitted timestamps with semantic time elements.
- Reuse the shared application pagination control with ten-item pages, visible ranges, safe filter resets, and response-shrink page clamping; keep mobile search full-width with two equal filter controls beneath it, and extend organizer and volunteer desktop/mobile journeys with deterministic pagination, save, and responsive layout coverage.

## 2026-09-28 — Verify volunteer sender capacity from Resend usage

- Replace the fragile quota-header probe with Resend's read-only usage endpoint, validating zero and other non-negative safe-integer daily/monthly usage values while failing closed on malformed or unavailable data.
- Add an Owner-only, timestamped sender status that distinguishes recognized invitation and outcome queue results, keeps raw provider text out of the UI, and treats old, paused, closed, or draft results as historical rather than a current block.
- Keep a provider-accepted invitation or outcome accepted if a post-send batch omits quota headers; only further sends wait for a verified usage read.
- Add focused client, scheduled request-budget, outcome acceptance, UI wiring, and owner desktop/mobile journey coverage. No live provider, database, deployment, or campaign state change was performed.

## 2026-09-28 — Bound scheduled email work to Worker request limits

- Replace the combined 15-minute scheduled run with one minute-level trigger that dispatches one route per invocation; each route retains its 15-minute cadence, while six cycle slots intentionally remain idle.
- Limit the volunteer drain to one invitation-or-outcome delivery per run. When outcomes are due while invitations are running, deterministic 15-minute windows reserve every other invocation for outcomes, preventing a large invitation backlog from consuming the outcome retry window.
- Persist and emit sanitized drain-stage diagnostics for pre-send failures, including a resource-limit category without logging provider, database, URL, or applicant details.
- Add fully stubbed scheduler request-budget coverage and shared volunteer invitation/outcome drain-budget coverage. No live provider, database, deployment, or migration operation was performed.
- Give the HTTP-only budget fixtures a throwing WebSocket construction stub so they run independently of Node's native WebSocket availability while retaining real Supabase HTTP and request-budget assertions.

## 2026-09-28 — Safely queue failed volunteer email retries

- Add Owner-only invitation and outcome retry diagnostics with factual queue, EMS/Resend, and provider-event guidance; bounced records remain a delivery event, not proof of root cause.
- Persist delivery stage, provider HTTP status, failure certainty, and timestamp, and allow only recent, definite pre-acceptance failures to re-enter the scheduled queue with their original payload, idempotency key, and attempt history.
- Serialize retries with the campaign lock, preserve separate invitation/outcome pause controls, and block accepted, webhooked, ambiguous, historical, expired, claimed, scheduled, or budget-exhausted records.
- Add unit and disposable-Postgres regression coverage, including concurrent retry requests; no live email, production migration, deployment, or campaign state change was performed.

## 2026-09-26 — Show only changed event amendment details

- Compare amendment requests against the latest canonical community event in the admin inbox, with explicit error handling for the batched event lookup and a clear unavailable-baseline state.
- Replace the organizer's schedule-only review with a changed-fields summary for schedule, venue/location, online and registration links, and replacement cover images; edits clear review state and submission requires a real event-detail change.
- Normalize optional text values and compare timestamps by instant, while retaining timezone-only changes as schedule changes.
- Add focused unit, storage, and view-wiring regression coverage.

## 2026-09-25 — Mobile volunteer attendance choice

- Stack the Accra attendance answers into full-width, single-line touch targets on every phone viewport below 640px, including modern 428px-wide phones that previously kept the cramped two-column layout.
- Give mobile required labels their own clear metadata line, preserve the two-column choice layout from tablet widths upward, and add focused press and reduced-motion behavior.

## 2026-09-25 — Public volunteer form access repair

- Exempt only the public volunteer follow-up test form's GET and POST requests from the global admin API guard, so its short link works for organizers and external testers without exposing Campaign APIs.
- Add a public-access regression test that keeps owner campaign routes and unsupported methods protected.

## 2026-09-25 — Volunteer workspace continuity and public form testing

- Keep Directory, Reviews, and Campaign mounted after their first visit on desktop and phone, preventing repeat skeleton/loading states when organizers move between tabs.
- Change the selected follow-up attendance radio accent to the DevCongress pink.
- Add a standalone public `/volunteer/follow-up/test` sandbox that opens in a new tab, omits the campaign return link, verifies Turnstile, and discards all answers.
- Add the persistent global `volunteer_follow_up_test` short-link destination so Owners can copy an owned test URL without exposing live applicant data or delivery controls.

## 2026-09-25 — Add protected volunteer form testing

- Give both questions the same card, spacing, and borderless fieldset/legend structure; place Turnstile beside submit on wider layouts and stack them on narrow screens.
- Let Owners and Organizers fill the deployed test route using test-specific Turnstile and a separate rate limit; successful test answers are discarded and never persisted, queued, or emailed.
- Keep the separate live applicant route tokenized and retain disabled embedded preview behavior.

## 2026-09-25 — Improve the volunteer follow-up form layout

- Replace the poster-style split layout with a centered, responsive form column and a compact brand header.
- Keep both questions stacked, give the motivation answer a full-width writing area with a clear 120-word helper and live count, and prevent shared input styles from enlarging native radio controls.
- Present Accra attendance choices as compact touch-friendly options; keep Turnstile, preview-only behavior, and final-submission safeguards intact.

## 2026-09-25 — Reuse persistent Resend segments for event blasts

- Add three database-backed Resend segment slots with atomic ownership, `waiting` state for a fourth blast, and mock persistence for local journeys.
- Queue the initial preparation and retries; reconcile provider broadcast state before clearing contact memberships and releasing a slot.
- Reuse stable slot names to recover provider-side segment creation after interrupted requests, and remove old segment members in bounded serial queue batches.
- Require one-time removal of legacy per-blast segments before first pool provisioning on Resend's three-segment plan.

## 2026-09-24 — Separate volunteer form preview route

- Keep the Owner invitation drawer focused on the production email and plain-text alternative; place **Preview volunteer form** beside the invitation preview control in campaign setup and open its existing protected route in the same tab.
- Update the organizer journey to verify route navigation, disabled submission, and return to the Campaign tab after browser Back.

## 2026-09-23 — Volunteer selection decisions and outcome emails

- Add a separate, versioned Pending / Accepted / Not selected decision; saving review status, note, or decision never sends email.
- Add Owner-only ten-minute cohort previews that freeze personalized production email payloads, then require explicit confirmation to queue only that unchanged cohort.
- Persist versioned outcome-delivery history and share the invitation drain lease, transactional 54/day claim budget, 35-message reserve, quota check, webhook replay, and bounded same-key retry policy.
- Keep uncertain provider outcomes locked for safe same-key retry or Owner attention, and expose only sent/not-sent to reviewers while keeping per-recipient diagnostics Owner-only.
- Recover expired `sending` claims through the scheduled drain, show the complete frozen preview audience, and keep every recipient diagnostic reachable in a bounded scroll area.
- Add focused API, scheduler, browser journey, and disposable PostgreSQL regression coverage; no live email or production migration is run by this change.

## 2026-09-23 — Split volunteer Reviews and Campaign access

- Add connected Directory, Reviews, and Campaign tabs on desktop and phone; reviewers receive motivation, Accra availability, review status/notes, and only invitation sent/not-sent state.
- Keep Campaign settings, preview, quota, batches, retries, and provider diagnostics Owner-only behind its API route; clear Owner campaign cache when the session loses Owner access.
- Return allowlisted reviewer DTOs from the dedicated GET and PATCH routes, deriving invitation state from provider acceptance evidence and never using attempts alone as proof of sending.
- Pin the review save action to the drawer footer and keep review notes, answer status, keyboard focus, Escape handling, and scroll restoration stable across updates.

## 2026-09-23 — Volunteer follow-up navigation

- Bind the DevCongress logo through a script constant so Vite does not treat its public URL as a module import that can reject the Volunteers route.
- Keep the applicant detail Teleport inline on desktop and move it to `body` only for the mobile dialog, so it has a valid target throughout the follow-up panel lifecycle.
- Cover owner navigation, email and disabled form previews, and desktop applicant selection in the organizer journey suite.

## 2026-09-23 — Volunteer follow-up preview drawer

- Replace two preview actions with one **Preview** control that opens the owner drawer; show the rendered email first, then the read-only form sample in the same drawer with a return action.
- Seed the embedded form from the authorized preview response to avoid a second request, and preserve the standalone owner-only preview route.
- Bound preview loading to 15 seconds, abort stale requests, and make body/document scroll restoration, focus restoration, and keyboard cleanup idempotent without mutating `#app` inert state; remove iframe focus-stealing behavior.
- Keep the sandboxed email scrollable with pointer and touch input; Escape closes the drawer even while the email iframe has focus. Move focus to **Back to invitation** when opening the form so keyboard navigation stays in the drawer.

## 2026-09-23 — Volunteer follow-up inbox toolbar

- Keep the applicant-inbox heading and visible-range count, remove the redundant People count, and pair the recipient filter directly with search.
- Use one line when space allows, with container-aware wrapping beside the selected-applicant drawer and on phones; match the loading placeholder to the same layout.

## 2026-09-23 — Volunteer follow-up campaign setup alignment

- Add aligned Preview and Campaign controls labels, consistent control heights, a compact persistent deadline-save action, and left-aligned form preview link.
- Clarify when a draft deadline is saved, group timeline labels with dates, and show unsaved date changes in the timeline.
- Match the owner setup loading skeleton to the desktop, tablet, and phone group layout.

## 2026-09-23 — Volunteer follow-up loading and queue recovery

- Keep the follow-up read path side-effect free and parallelize recipient and Owner-only health reads; initial-load placeholders now mirror the progress, role-specific setup/timeline, and inbox layout, while stale campaign data stays visible after a failed refresh.
- Enroll eligible new and duplicate applications idempotently in the background; launch backfills before changing campaign state, and the 15-minute scheduler repairs draft, paused, and running queues even when email configuration or quota is unavailable.

## 2026-09-22 — Volunteer follow-up campaign and private response form

- Added a provisional 30 September application deadline, a two-week response window, and an Owner-launched, quota-aware daily invitation queue for 2026 conference applicants.
- Added the private, Turnstile-protected two-question response form with a 120-word motivation limit and one final submission.
- Added Owner controls and diagnostics plus capability-scoped review and response tracking under Annual Conference → Volunteers on desktop and phone.
- Persisted recipient delivery attempts, provider webhook status, bounded retries, and review notes in edition-owned Supabase tables.
- Serialize scheduled drains with an expiring database lease, require complete live quota data at drain start, and stop if an accepted email omits quota headers.
- Fix the application deadline at launch so it cannot drift from the date already promised in invitation emails.
- Recheck each source application's creation time inside the atomic claim RPC, so moving a draft deadline earlier excludes later applicants already queued.
- Preserve sending/accepted delivery state and stop the drain on ambiguous provider outcomes or persistence/webhook replay errors after provider acceptance.
- Replace native follow-up filters and deadline input with shared dropdown/date-picker controls; keep the deadline picker disabled after launch and while saving.
- Move follow-up into accessible Directory / Follow-up subtabs on desktop and mobile, shown only to 2026 application reviewers.
- Compact the Directory header, place lifecycle filters beside search in All / Active / Applicants order, and soften the connected frame and empty states across desktop and mobile.
- Replace the six-metric Follow-up grid with invitation progress, actionable response/review counts, search, delivery/response/review states, and pagination.
- Put Owner campaign setup across the page above the inbox; keep Resend quota and scheduler diagnostics in a separate collapsed panel.
- Show selected applicants in a contextual desktop detail pane and an accessible mobile side drawer, preserving unsaved review edits when polling refreshes the queue.
- Add an Owner-only right drawer for the production invitation HTML/plain text and a separate standalone, read-only form preview with sample answers and no public-form submission path.
## 2026-09-22 — Editable edition-scoped conference permissions

- Show each person’s full role-appropriate conference permission suite in the access drawer, including role defaults as switched-on controls.
- Let Owners explicitly switch every displayed permission on or off for one conference edition; a stored denial overrides the member’s base role without changing their global role. Full Work plan access and management remain coupled, so either control always presents the access that will actually be enforced.
- Enforce those overrides across Work plan access, task updates, resource access, and speaker authorization, while preserving the existing role-appropriate permission catalogue.

## 2026-09-22 — Organizer Work plan grant database alignment

- Update the Supabase access-grant eligibility trigger so active Organizers can receive **Manage the work plan**, matching the application policy and access drawer.
- Move the manager-only delete action beside each card’s target date and use a clear red destructive affordance while retaining the shared confirmation dialog.

## 2026-09-22 — Organizer Work plan delegation

- Let Owners delegate **Manage the work plan** to an Organizer as well as a Volunteer, so the appropriate Work plan control appears in their edition-scoped access drawer.
- Keep Organizer role-included access protected and unchanged; the new control grants only the additional all-task management capability.

## 2026-09-22 — Managed Work plan task deletion

- Give people with **Manage the work plan** a compact, card-level delete action on the desktop and tablet Kanban board, guarded by a clear product-styled confirmation dialog.
- Keep assigned task owners and ordinary organizers unable to delete; delegated work-plan managers, planning owners, and platform owners are authorized by the same edition-scoped capability on both client and server.
- Clear dependent task references and attached task resources when deleting a task, audit the action, and align delegated work-plan managers with their existing all-task status-move expectation.

## 2026-09-22 — Annual Conference assignment identity repair

- Canonicalize the confirmed legacy task labels Angela, Dede, Ernest, and Philipa to their active organizer emails.
- Restore status drag/drop for those accountable owners and collaborators without broadening the email-exact authorization rule.
- Keep the local mock store compatible with previously saved legacy labels while fresh seed data uses canonical email assignments.

## 2026-09-22 — Annual Conference board recency ordering

- Put newly created cards and cards moved into a status or phase at the top of their desktop and tablet Kanban column.
- Keep long-standing cards in their established order, and preserve the separate phone ordering that relies on `sort_order`.
- Stamp board-entry metadata in both Supabase and the local mock store, including automatic phase rollover, without reshuffling a card after ordinary edits.

## 2026-09-22 — Automatic Annual Conference phase rollover

- On the first scheduled pass after an immediate next phase begins, move only unfinished tasks from the prior phase into that phase.
- Keep completed tasks in their original phase, preserving historical completion reporting, task ownership, dates, dependencies, and completion timestamps.
- Make rollover catch-up safe after deployment: a phase whose successor has already begun is processed on the next scheduler pass.

## 2026-09-22 — Annual Conference route loading skeletons

- Keep the shared Annual Conference navigation visible while Overview, Work plan, Volunteers, Speakers, and Finance load their initial data on desktop and tablet.
- Replace blank or generic loading states with route-shaped, accessible skeletons that preserve the destination’s panel, board, directory, or table geometry.
- Avoid a permanent Volunteers loading state for editions whose application query is intentionally unavailable.

## 2026-09-22 — Volunteer directory sticky controls

- Keep the Volunteer directory title, lifecycle counts, and search controls pinned beneath the existing Annual Conference navigation on tablet and desktop while the directory rows scroll beneath them.
- Measure the navigation height so the directory controls remain correctly positioned when the conference header wraps or changes size.
- Keep the directory’s table column labels in that same sticky stack, directly below the search controls.

## 2026-09-22 — Volunteer Work plan board

- Show assigned-only Volunteers the desktop Kanban board with only their accountable or collaborator tasks, while retaining their status-only task permissions.
- Remove the redundant passive **Tasks for** identity block from the assigned-only workspace; delegated members with full work-plan access retain owner filtering.
- Hide the inactive **Clear** control for volunteers, retaining it only when a filter is active.
- Add isolated browser coverage using mocked accountable and collaborator assignments, alongside access-policy regression coverage.

## 2026-09-22 — Assigned card movement

- Let volunteers and organizers drag only cards where they are accountable or collaborating; the platform owner and edition planning owner retain all-card status authority.
- Enforce the same status boundary on the server, without removing delegated work-plan managers’ existing detail-editing authority.
- Verify accountable and collaborator drag journeys with isolated mock data, and cover delegated-manager rejection at the API boundary.

## 2026-09-22 — Board column containment

- Let all four Work plan status columns share the available desktop width so cards remain contained instead of overflowing from fixed minimum column sizing.
- Keep the four desktop status headers pinned below the measured Work plan controls with a small gap beneath the controls border while their cards scroll.

## 2026-09-21 — Community amendment timezone clarity

- Let an approved event organizer choose the IANA timezone for an amendment, preserve the underlying instants while switching zones, and require a short schedule review before submitting.
- Persist the accepted amendment timezone onto the canonical public event, include timezone-only changes in organizer review, and use that zone for amendment decision emails.

## 2026-09-21 — Community amendment event-time correctness

- Display and save amendment schedule fields in the approved event’s declared time zone instead of treating stored UTC timestamps as browser-local values.
- Add focused date-time conversion coverage and an end-to-end browser journey for changing only an approved event’s time.

## 2026-09-21 — Desktop Work plan status board

- Keep Work plan phase and owner controls, delivery progress, active shared-link filter chips, and the task drawer inside one shared workspace surface while replacing only its desktop task table with an EMS-native status board.
- Replace the unrestricted owner dropdown trigger with a compact Jira-inspired avatar group while retaining its full-name menu, keyboard behavior, and URL-backed filter state.
- Keep board cards intentionally compact and make the full card open its right-hand task drawer; native press-and-drag remains the status-change interaction for eligible organizers.
- Restore a clamped two-line task description to cards while keeping the remaining task context in the drawer.
- Use deterministic Navii avatars for accountable owners on board cards, allocating a distinct stable character per conference owner and retaining a clear fallback for unassigned work.
- Make the compact owner control use those same Navii characters. Select a visible owner directly, or open the remaining people through its `+N` badge.
- Let eligible Owners and Organizers drag a filtered task between the existing statuses; status changes continue through the existing task update and audit path.
- Move an eligible dragged task into its destination column immediately, reconcile the shared work-plan cache after the update returns, and restore its original status with the existing error message if saving fails.
- Keep the board responsive during slow saves: every eligible card remains draggable, repeated moves of one card coalesce to its latest status in a per-task queue, unrelated cards save independently, and only a final failure restores that card’s last confirmed column.
- Make the desktop Work plan header a useful phase-pace summary: completed work uses the Done green, elapsed phase time uses an orange marker, and selected phases show a UTC date-only remaining-time label; a zero owner gap now reads as a compact all-assigned state.
- Preserve an explicit **Entire conference** selection in the URL so optimistic status moves cannot reset the board to the active phase; remove the Timeline surfaces and route former Timeline links into Work plan with their phase and task context intact.

## 2026-09-16 — Node 20 Supabase Storage backup compatibility

- Supply the backup-only Supabase client with an explicit `ws` transport, allowing the Storage stage to initialize on GitHub Actions Node 20 after the database dump completes.
- Add a regression test that removes the native global `WebSocket`, preserving the exact runtime constraint that caused the failed first backup run.

## 2026-09-16 — Stable Project Night browser journey

- Add the shared event-workspace checklist response to the Project Night recurrence fixture, so the strict browser harness continues to reject unknown requests without intermittently failing the recurrence journey.

## 2026-09-16 — Backup checkout action pin fix

- Correct the immutable `actions/checkout` v6.0.2 revision used by the scheduled backup workflow so GitHub Actions can download the action and begin the backup job.

## 2026-09-16 — Backup workflow runtime environment fix

- Initialize the temporary backup destination at workflow runtime, allowing GitHub Actions to validate and run the scheduled R2 backup workflow while preserving the existing private runner-storage behavior.

## 2026-09-16 — Automated encrypted Supabase backups

- Add a daily and manually dispatchable GitHub Actions workflow that creates the existing encrypted database-and-Storage archive in temporary runner storage and uploads it to a private Cloudflare R2 bucket.
- Pin the Supabase CLI used by backup automation, verify each R2 object by size and SHA-256 metadata, and fail instead of overwriting a conflicting archive.
- Retain the newest encrypted backup across seven daily, four weekly, and twelve monthly recovery points while leaving unknown bucket objects untouched.
- Document bucket-scoped credentials, GitHub secret mapping, private encryption-key custody, first-run verification, and quarterly restore drills. Backup archives remain excluded from Git.

## 2026-09-13 — Form QR presentation board

- Add an expressive decorative human face beside the headline, peeking over a small ledge and looking around every 18 seconds; reduced-motion users get a stationary face. QR codes remain unobstructed.

- Preserve the audience board layout during loading with accessible, non-interactive skeletons matching the selected number of QR columns, headings and short links.

- Center form headings over each QR code, style short links in readable italic pink, and add a faint decorative background asterisk outside the QR image surfaces.

- Add desktop-only, owner-only **Present forms** setup in the normal organizer shell with shared controls and a month selector.
- Offer monthly meetup feedback, volunteer intake and conference speaker applications. Default to available forms for the selected month; keep closed feedback visible and disabled without opening campaigns.
- Open the audience board in a new tab, preserving setup and revalidating selected destinations. Encode and display the same existing short link; no migration required.
- Apply the approved community-flyer design: two local April meetup photos, app typography and palette, light dividers, three aligned QR sections, and no fullscreen control.
- Add an explicitly labelled three-code sample preview that cannot open live forms.
- Protect development asset loading by binding public image URLs. Cover role access, phone redirects, month selection, popup presentation, photo loading and error recovery with regression tests.

## 2026-09-12 — Conference speaker form copy

- Remove the introductory single-proposal helper text from the conference application form. Keep the regular meetup introduction and submission behavior unchanged.

## 2026-09-12 — Weekly Project Night recurrence

- Add organizer-only enable, pause and skip controls for Thursday Project Night, including mobile.
- Prepare drafts and publish one occurrence per Monday window through the existing scheduler and Slack website-ready gate.
- Inherit the latest announcement cover until changed; keep occurrence data separate and audit automatic publication atomically.
- Add API, isolated PostgreSQL and browser regression coverage. Production requires migration, deployment and explicit enablement.

## 2026-09-12 — Organizer browser regression coverage

- Add isolated Chromium journeys for filtered navigation, volunteer permissions and intake, provider recovery, and check-in date gating against the built application.
- Run the suite in CI with a three-minute budget and retained failure screenshots, traces, results, and server logs.
- Document coverage boundaries and the remaining reliability backlog in `technical/organizer-journeys.md`.

## 2026-09-12 — Available event navigation

- Remove the permanently unavailable Quiz tab and hide System Design when disabled for an event, preserving access when saved source material exists.
- Keep quarterly navigation and existing routes unchanged; cover eligible and ineligible navigation in tests.

## 2026-09-11 — Permission-aware mobile organizer actions

- Align mobile Home with the app's paper, cream, and ink palette, reserving brand pink and yellow for small status accents instead of full-card fills.
- Present next actions as compact individual cards with dates beneath titles and a consistent trailing arrow, removing decorative numbering and internal dividers.
- Pin mobile Home workspace shortcuts to the bottom of the viewport with safe-area padding and reserved scrolling space.
- Replace the mobile next-actions loading message with non-interactive skeleton cards matching the action layout and an accessible loading announcement.
- Replace the mobile organizer home's static workspace cards with at most three prioritized actions drawn from today's event operations and unfinished Annual Conference work.
- Open native event-day check-in, the next event, or an exact conference task directly while preserving the task and workspace context.
- Land phone organizers on the mobile Home after authentication restores only a broad Annual Conference overview; continue preserving exact task, event, check-in, desktop, and volunteer destinations.
- Keep event operations unavailable to volunteers, rely on the server-filtered task response for assigned-only work, and expose explicit loading, partial-error, retry, and clear-for-now states.
- Retain compact Events and Conference workspace shortcuts without adding a new API, polling loop, or organizer-directory read.

## 2026-09-11 — Actionable conference work-plan summaries

- Consolidated phase, status, owner, and workstream filtering into one labelled work-plan control area, removing the repeated workstream and task-ledger framing.
- Linked unassigned and blocked delivery counts to the exact conference-wide task filters, linked named dependency blockers and dependent tasks directly to their work-plan details, and made Timeline planning, overdue, blocked, and due-soon signals open their matching tasks.
- Suppressed ledger view transitions while a task drawer is opening or already open, preventing the task table snapshot from briefly rendering above the drawer.
- Preserved phase, owner, status, workstream, dependency, volunteer-assignment, pagination, and URL-context behavior across desktop and phone workspaces.

## 2026-09-11 — Enforced source readability spacing

- Replace the obsolete Next.js ESLint configuration with a flat configuration for the active Vue and TypeScript application.
- Enforce single blank-line separation after imports and declaration groups and before terminal control flow, while rejecting repeated empty lines.
- Add project-wide auto-fix and verification scripts and normalize the active codebase to the same spacing policy.

## 2026-09-11 — Volunteer directory discovery and focused workspaces

- Add case-insensitive volunteer-directory search across name, email, X, and Slack, with clickable All, Active, and Applicant counts on desktop and mobile.
- Keep pagination totals and ranges aligned with the filtered result, reset paging when filters or editions change, and provide an explicit no-match recovery state.
- Keep organizer and volunteer data capabilities intact while avoiding unnecessary application or edition-management reads for restricted volunteers.
- Give mobile organizers direct Events and Conference entry points, and refine volunteer conference overviews on desktop and mobile with the existing app typography, a clear zero-assignment state, and no volunteer edition or back-navigation controls.
- Keep the mobile volunteer sharing actions, search, and lifecycle controls together beneath the sticky conference header while directory rows scroll.
- Remove the redundant divider above Annual Conference page headings while preserving the active navigation indicator.
- Remove the directory panel's protruding hard shadow without hiding the application's scrollbars. No migration required.

## 2026-09-11 — Independent website and Slack publication status

- Show website publication and Slack announcement delivery as separate organizer states for both DevCongress-owned and approved community events.
- Distinguish not published, waiting, successful, and failed outcomes with focused recovery actions, while retaining the last successful Slack send or update timestamp.
- Resolve exact Slack message permalinks from stored provider references so organizers can reopen editable announcements; legacy webhook posts remain clearly identified as non-editable.
- Keep website readiness observable when Slack delivery is not configured, without changing the existing idempotent send, retry, or automatic-update paths. No migration required.

## 2026-09-11 — Organizer navigation context across devices

- Preserve event identity and map desktop event sections to Overview, Guests, or Submissions when the same organizer link opens at phone width.
- Carry Annual Conference section, phase, status, workstream, owner, and open-task context between desktop and phone workspaces.
- Store mobile tabs plus Work Plan and Timeline task drawers in browser history, so Back restores the previous meaningful view; invalid or unsupported context falls back safely. No migration required.

## 2026-09-11 — Canonical conference assignee identity

- Resolve accountable owners through one shared directory across the Annual Conference Overview, owner filter, ledger rows, and linked work-plan routes.
- Group organizer display names, email addresses, and unambiguous email local parts into one workload count, including tasks spread across different phases.
- Keep unresolved or ambiguous legacy owner names visible and independently filterable instead of hiding or incorrectly merging them. No migration required.

## 2026-09-11 — Conference people cache isolation

- Give Annual Conference task-member lookups a year-scoped cache key instead of sharing the People & Access directory cache.
- Preserve the complete membership directory when organizers move between Conference Work Plan and People & Access, regardless of navigation order.
- Add regression coverage for both loading orders and for separate conference editions. No migration required.

## 2026-09-11 — Assignee-linked work-plan scope

- Make assignee cards on the Annual Conference Overview resolve owners against the complete work plan, then open the ledger at **Entire conference** filtered to that person.
- Preserve the current-phase default when organizers visit Work Plan directly without an assignee query.

## 2026-09-11 — Native monthly attendance overview

- Feed native monthly meetup registrations and check-ins into the Monthly Attendance overview automatically; completed native events no longer ask organizers for a Luma CSV.
- Keep CSV uploads as the fallback for older monthly meetups without a native registration campaign.
- Batch campaign, registration, and check-in reads across the ledger and continue redacting attendee rows from the overview response. No migration required.

## 2026-09-11 — Event-day-only check-in

- Enable guest check-in only on the event's calendar date in its timezone (Africa/Accra for legacy events), including before the start time but never before or after that day.
- Enforce the restriction on the server and all three desktop/mobile check-in screens; refresh UI availability at minute boundaries and when returning to the tab, without network polling.
- Keep the normal **Check in** label visible when the action is disabled outside the event date instead of replacing it with policy text.
- Rename the organizer guest-list action from **Cancel** to **Remove** while retaining the registration as a cancelled historical record and preserving waitlist promotion behavior; the API remains restricted to owners and organizers.
- Preserve existing undo-check-in correction behavior. No migration required.

## 2026-09-10 — Retire monthly meetup finances

- Removed the monthly Finance tab, screen, API handlers, client contracts, and local/Supabase storage implementations. Annual Conference finances are unchanged.
- Added an explicitly destructive migration to drop only the monthly expense and category tables and remove their matching finance audit entries. Deploy the application removal before applying it; the migration has not been applied by this code change.

## 2026-09-10 — Single-line volunteer X values

- Truncate X handles and unrecognized values to one line with an adjacent full-value copy button; valid X profiles remain clickable.

## 2026-09-10 — Volunteer directory pagination

- Display recognized X profiles as clean clickable handles without tracking parameters; email and Slack values truncate with an adjacent icon button to copy the full value, without expandable rows.
- Unified the mobile volunteer sharing actions with icons, bordered copy styling, and narrow-screen layouts.
- Paginated the volunteer directory into ten-row pages using the shared app controls, with a visible range summary and full-directory status totals.
- Keep navigation outside the horizontally scrolling table, reset it when the conference year changes, and clamp the selected page when the list shrinks.

## 2026-09-09 — Remove volunteer shared-network quotas

- Removed both public-IP-based volunteer intake limits after live production evidence showed multiple legitimate applicants submitting from one campus or venue network.
- Retained Turnstile, validated-email checks, idempotent duplicate acceptance, and a normalized-email retry guard so different people never consume a shared volunteer quota.

## 2026-09-09 — Volunteer intake retry countdown

- Added a server-directed countdown to the volunteer form submit button when the API returns a rate-limit or temporary-unavailability retry window.
- The wait ends automatically using a deadline-based one-second timer that is cleaned up when the page closes and performs no additional network requests; the button becomes available once any refreshed human check is also complete.
- Updated Hono, Vitest, Wrangler, and the transitive Sharp runtime to patched releases after the repository dependency audit began rejecting their previously locked versions.

## 2026-09-09 — Shared-network-safe volunteer intake protection

- Replaced the misleading two-per-device volunteer limit with layered, distributed protection: a three-request-per-minute network burst guard, ten validated new applications per network per day, and three unresolved attempts per normalized email per day.
- Validate email before spending the lower new-application allowances, and return the same accepted response for an email already stored in the active volunteer campaign without creating another record.
- Updated rate-limit feedback to describe the actual shared-network boundary while retaining Turnstile and hashed Supabase counters for abuse resistance.

## 2026-09-09 — Editable Slack event announcements

- Added Slack Web API delivery for public event announcements, persisting the returned channel and message timestamp so later organizer edits update the original Slack card instead of leaving stale event details.
- Kept legacy incoming-webhook delivery as a compatibility fallback, surfaced bounded update failures without rolling back event changes, and synchronized approved community-event amendments through the same path.
- Slack cards now show the complete event start–end range. Deployment requires the editable-announcement migration plus a server-only bot token and the `#events` channel ID; existing webhook posts require a one-time message reference before they can be edited.

## 2026-09-08 — Monthly event schedule defaults

- Monthly event creation now starts new dates at **09:00** and ends them at **16:00** by default, while keeping both values editable. Organizer changes made from the registration workspace continue to update the event record, and the public registration form now displays the saved start-to-end range instead of only the start time.

## 2026-09-08 — Persistent Project Night contact action

- Added a persistent **Message @aberkowitz** public action for every Project Night event. The additive public API action and organizer website preview remain available after an event has ended and open the approved organizer's Slack profile without introducing a bot. The action also applies to the existing Project Night record imported with external ownership because its named owner explicitly approved this contact path.

## 2026-09-08 — Work-plan resources and formatted details

- Preserve typed line breaks and spacing in the task drawer, with wrapping for long text.
- Place Depends on beside Target date at desktop widths and retain stacked controls on smaller screens.
- Add a lazy-loaded rich-text Details editor with bold, italic, strikethrough, bullets, numbering and undo/redo, with a 12rem minimum editing height. Store bounded, validated JSON only for explicitly formatted details; existing text remains literal and mobile search uses visible text.
- Add up to 20 labeled HTTP/HTTPS resource links per task. Assigned volunteers manage only links they added; organizers with task-edit permission manage all task links. Server authorization and an atomic database cap back the controls.
- Include inline save/error feedback and resource removal confirmation across desktop, timeline and mobile task drawers.
- Database rollout requires the new task-resource and task-details-format migrations; creating the files does not apply them.

## 2026-09-07 — Restore the short-link registry and public speaker loading shells

- Replaced per-event registration and feedback lookups in the owner short-link registry with two bounded campaign collection reads; feedback eligibility no longer loads unrelated questions.
- Stopped failed registry requests from appearing as a valid zero-link state.
- Classified monthly CFP, conference CFP, and accepted-speaker workspace routes as public first-paint experiences in both server and Pages delivery paths. Non-selected shells now carry a server-rendered `hidden` state that the Pages worker rewrites with the route, preventing organizer content from flashing before the stylesheet or Vue hydrates.
- Added regression coverage for bulk campaign reads, failed registry presentation, public speaker route classification, and the actual Pages HTML response transformation.

## 2026-09-07 — Durable Annual Conference decision email lifecycle

- Kept Annual Conference proposal submission receipt-free by design, while strengthening the success page and preserving speaker identity details for another proposal.
- Added automatic rejection email alongside acceptance email, with proposal-scoped state so one speaker's decisions never affect another proposal.
- Added bounded scheduled retries, stable idempotency, signed Resend webhook reconciliation, delivery status/error visibility, confirmed address correction, and explicit private-link replacement. Retry attempts and address corrections use compare-and-set guards so stale scheduled work cannot overwrite a newer recipient or private link.
- Kept routine acceptance retries on the same deterministic private link; replacement alone revokes the current capability.
- Blocked decisions when their email configuration is unavailable and blocked acceptance when workspace signing or a future logistics deadline is unavailable.
- Added migration and route coverage for receipt-free submission, rejection delivery, provider delivery events, independent decisions, stable-link recovery, permanent provider rejection, exhausted manual recovery, and correction-versus-retry concurrency.

## 2026-09-07 — Open the conference proposal form

- Added an Open form action beside Copy public link on the conference speaker-management page while the call is open, matching monthly CFP behavior.
- Opens the edition's public form in a new tab with an external-link icon and accessible new-tab notice; does not change call status.
- Added a regression contract for the destination, open-call condition, and safe new-tab attributes.
- Disabled manual resizing of shared textareas while retaining vertical scrolling for longer content.
- Conference step validation now lists individual outstanding issues after Continue; corrected fields disappear from the list immediately. Browser checks cover progressive correction on mobile and desktop.
- Moved Back to the top-right of conference step progress. Continue and Back use opposite horizontal slide directions (100ms exit/160ms entry), restore heading focus, and respect reduced motion; departing content is inert.
- Moved Add another outcome to the top-right of the learning-outcomes header, with a wrapping layout that stays usable on narrow screens.
- Emphasized the live learning-outcome guidance in bold app pink while keeping the completion count neutral.
- Added a confirmation dialog before a conference proposal is submitted. Speakers can keep editing or explicitly submit; cancelling restores focus to Submit proposal, and opening the dialog does not send a request.

## 2026-09-07 — Conference steps across screen sizes

- Extended the conference proposal stepper to desktop, preserving validation, Back/Continue navigation, and values across viewport changes. Monthly CFP remains single-page.
- Keep at least one learning-outcome input: hide its remove action and guard the removal handler.
- Saved the broader form audit and research as a deferred backlog; extended browser checks for desktop steps and the final outcome row.

## 2026-09-07 — Shared form polish

- Unified regular text fields, textareas, dropdowns, and date fields around 50px field sizing, 8px corners, restrained borders, body typography, and shared focus/error/disabled states.
- Migrated custom volunteer, feedback, community-event, amendment, and organizer composer controls. Preserved compact filters, inline/quiz editors, file uploads, and checkbox layouts.
- Extracted numbered learning outcomes with stable row identities, accessible remove targets, neutral progress, actionable submission guidance, and reduced-motion-aware entry transitions.
- Added quiet speaker-workspace sections and app dropdowns; added missing submission guidance across public registration/feedback/volunteer forms and mobile email composition.
- Added shared dropdown keyboard navigation and viewport-clamped portal width while retaining opt-in portal placement for existing drawer behavior.
- Added isolated browser regression scripts and a source-level coverage guard for ordinary fields.

## 2026-09-07 — Responsive conference proposal steps

- Split the conference speaker form into About you, Your session, and Attendee takeaways: one step at a time below 768px, quiet sections together on desktop.
- Added step progress, Back/Continue actions, section validation, and focus/scroll handling while retaining entered values across navigation and viewport changes.
- Kept proposal submission on the final mobile step, with all-section validation and a compact human-check widget for narrow screens. Monthly CFP remains a single-page form.
- Added a browser regression script covering 320px/390px navigation, validation, Enter handling, preserved values, desktop resizing, and monthly-form isolation without sending proposals.

## 2026-09-07 — Conference proposal dropdown consistency

- Replaced native Topic Track and Session Type selects with the shared app dropdown, retaining the fixed choices, placeholders, and required-field submission validation.
- Enabled viewport-aware dropdown positioning and wrapped long option labels; removed mobile overflow risks in the introduction and learning-outcome rows.
- Added a conference-only preview of a faint dot grid and decorative braces around the solid form surface, with a lighter header treatment on mobile.
- Disabled conference proposal submission until all learning-outcome rows are non-empty and the count is between three and five.

## 2026-09-07 — Conference speaker controls and copy-link feedback

- Replaced the browser-native logistics deadline input with the app's shared accessible date-and-time picker.
- Aligned the deadline field and save action at equal control heights on desktop while retaining a full-width stacked action on smaller screens.
- Standardized organizer copy-link actions through one shared control with an initial copy icon, a brief copying state, a green checked confirmation, and an automatic reset without changing the button width.
- Styled the open Annual Conference call's close action as destructive and added a confirmation dialog before new proposals are stopped.

## 2026-09-07 — Large-file audit and first Hono route extraction

- Audited production TypeScript and Vue hotspots by responsibility count, dependency fan-out, public surface, and test seams rather than enforcing an arbitrary line limit.
- Moved all nine Annual Conference speaker endpoints into one feature registrar with separate transport schemas and acceptance-delivery adapter.
- Extracted shared Hono bindings, public-intake protection, safe error/origin helpers, Annual Conference request composition, and the speaker mutation lock while preserving global middleware order.
- Reduced `server/app.ts` from 12,453 to 11,627 lines and documented the staged route/view modularization sequence.
- Added route-registration characterization coverage and retained the full proposal/security regression suite.

## 2026-09-07 — Complete Annual Conference proposals and speaker logistics

- Split the Annual Conference CFP contract from the monthly CFP schema. Conference proposals now require a speaker bio with a recommended 150-word maximum, fixed topic track, fixed session type, 250-word abstract, and three to five progressive learning outcomes; product demo is no longer a conference session type.
- Added normalized conference speaker profiles so a speaker can submit multiple independently reviewed proposals while reusing one saved identity and bio record.
- Accepting a proposal now atomically records its decision, creates its programme session, issues a hash-only private workspace link, and automatically emails the speaker. Email delivery state is visible to organizers and an incomplete delivery can be retried with an atomically rotated link.
- Replaced the one-time conference follow-up form with an editable, proposal-scoped logistics workspace for resources, availability, setup needs, workshop prerequisites, software/equipment, laptop needs, and workshop capacity.
- Added an organizer-controlled logistics deadline, server-side deadline enforcement, relational constraints, authorization checks, rate limits, and end-to-end proposal-isolation/workspace tests.
- Preserved already accepted legacy conference proposals as programme sessions while marking incomplete legacy submissions as ineligible for new acceptance decisions.
- Pinned the patched `postcss-selector-parser` transitive release after the dependency audit identified its low-severity recursion advisory.

## 2026-09-06 — Volunteer intake form polish

- Rebalanced the public volunteer form into a clearer editorial panel: the desktop form now sits in a protected right column, while mobile uses one clean card without nested poster borders or shadows.
- Matched the form page's volunteer introduction to the QR display's left panel, including its headline scale and wrapping, logo treatment, and spacing.
- Moved Cloudflare Turnstile into its own responsive, labelled slot so it cannot overlap the submit control at desktop widths. The public URL, fields, validation, and submission flow are unchanged.
- Pinned the transitive Browserslist toolchain dependency to its patched release after new upstream advisories began failing the required dependency audit.

## 2026-08-29 — Branded volunteer form and QR display

- Reworked the public volunteer form into a DevCongress volunteer-call page with the shared wordmark, campaign colour rail, concise participation cues, and a stronger editorial form panel—without changing its URL, fields, validation, or submission flow.
- Turned the organizer’s volunteer QR display into a matching event sign: it now carries the DevCongress mark, campaign framing, and a clearer QR scan target while retaining its existing short-link fallback and QR destination.
- Added an event-scoped feedback short link for each open feedback form. The feedback QR display now reuses that managed `go.devcongress.org` link before falling back to the existing direct form URL.

## 2026-08-29 — Unified Audit Log delivery activity

- Consolidated the Audit Log’s transactional-message and event-blast histories into one paginated activity container with a compact **Messages / Event blasts** switch, preserving each view’s counts, provider context, and independent page position.
- Removed the local-only **Remove test guest** action from the registration workspace; normal check-in and cancellation controls remain available.
- Replaced the checked-in text tag with a compact accessible checkmark and made **Undo check-in** a distinct secondary action with an undo icon.
- Stabilized the delivery-activity switch by removing count/range noise and view enter/exit movement; its fixed context strip keeps the table from jumping when changing between messages and blasts.

## 2026-08-29 — Clearer event-blast capacity and delivery activity

- Reworked the desktop Blasts header into a stable daily-capacity summary that distinguishes usable quota, blast allocation, transactional reserve, and audience size without making static values look like actions.
- Moved the coupled allocation inputs behind an explicit **Manage today’s allocation** action; the balanced editor makes the current total and the blast-versus-transactional trade-off clear before save.
- Replaced the unbounded delivery list with a ten-row paginated activity table. Selecting a row opens a focus-trapped right drawer with audience progress, timing, provider references, the exact sanitized preparation failure, message body, and an in-context retry when available.

## 2026-08-28 — Resumable event-blast audience preparation

- Replaced the single long-running contact-import request with a serial Cloudflare Queue workflow that prepares ten recipients at a time and continues automatically.
- Captures the confirmed audience at send confirmation, records its ready count and safe failure reason, and never creates or sends the Resend broadcast until every saved recipient is in its event-specific segment.
- Lets an organizer resume a failed preparation after correcting configuration or provider capacity, instead of rebuilding or accidentally changing the reviewed audience.
- Added migration `20260828211500_event_blast_resumable_preparation.sql` for the immutable audience snapshot and durable preparation progress.

## 2026-08-28 — Rate-safe event blast audiences

- Replaced the eight-at-once Resend contact import with a sequential, rate-limit-aware importer that retries only the guest request Resend throttles.
- Cleans up a newly created Resend segment when guest-list preparation cannot finish, preventing incomplete attempts from consuming the limited segment allowance.

## 2026-08-28 — Resend Broadcast prerequisites

- Added the required outbound `User-Agent` header to direct Resend API calls, including the Contacts, Segments, and Broadcasts sequence used for event blasts.
- Corrected the blast-key runbook: `RESEND_BROADCASTS_API_KEY` must be a separate server-only **Full access** Resend key because sending-only keys cannot create the Contacts and Segments required to address a blast.

## 2026-08-28 — Actionable event-blast delivery failures

- Replaced the opaque event-blast `502` response with a safe, actionable provider failure message that tells organizers whether Resend was unreachable or rejected the broadcast, while confirming that the blast is preserved for retry.
- Record the sanitized Resend explanation with the Owner audit event and redact credentials and email addresses before it can reach the UI or logs.

## 2026-08-28 — Coupled daily blast allocation

- Replaced the one-way event blast reserve field with linked **Safe to send today** and **Keep available** controls. Changing either immediately recalculates the other from today’s remaining provider quota.
- Added transparent quota accounting for the provider daily limit, deliveries already sent today, queued transactional email, and the resulting allocatable total before a blast is allowed to consume it.

## 2026-08-28 — Blast reserve confirmation and capacity feedback

- Reworked the event-blast capacity header so the actionable safe-today and held-back values are distinct, rather than compressed into one ambiguous badge.
- Saving an event-specific reserve now updates the registration and blast queries immediately and leaves an in-panel live confirmation with the effective reserve and recalculated safe-send count.
- Applied the same deterministic refresh and accessible result feedback to the dedicated phone blast workspace.

## 2026-08-28 — Event-specific blast capacity reserve

- Made the transactional email reserve configurable for each event, while retaining the deployment default whenever the event setting is blank.
- Added a visible latest-delivery status to the Blasts workspace so capacity badges are not mistaken for confirmation that an update was sent.

## 2026-08-28 — Automatic selected-speaker email delivery and Owner test

- Selecting a proposal now queues and sends its acceptance email immediately after persisting its private link. Pending and failed deliveries retain a stable provider idempotency key and are retried by the scheduled worker without sending duplicates.
- Replaced the normal manual send action with visible **Sending**, **Sent**, and **Retrying** delivery states in the proposal table.
- Added an Owner-only **Create test proposal** action that creates one hidden pending proposal per event so the complete approval and delivery flow can be tested safely.
- Replaced the centered rendered-email modal with a focus-trapped right-side drawer that shows the generated sender, recipient, subject, and readable plain-text message; the branded HTML remains the server-owned delivery payload.
- Added one Owner-only **Send test to me** action at proposal-table level. It creates a synthetic selected-speaker sample for the current event, sends only to the authenticated Owner email, rejects browser-supplied recipients, and leaves all real proposals, private links, and delivery tags untouched.
- Added provider idempotency, a five-per-ten-minute Owner/event limit, safe audit metadata, owner-role policy coverage, and regression tests for the non-mutating sample path.

## 2026-08-24 — Organizer session continuation

- Fixed the idle-warning revalidation race that could redirect the page to sign-in underneath the still-visible session modal.
- **Stay signed in** now resumes the current organizer screen in place when the server confirms the session, while temporary connection failures remain retryable in the warning.
- A genuinely expired session now opens the normal sign-in screen with the original destination preserved, without layering a second **Welcome back** modal over it.

## 2026-08-24 — Automatic speaker proposal rejection emails

- Unified approved and rejected speaker messages on one responsive branded email shell: hosted DevCongress wordmark, pink divider, presentation card, dark-mode treatment, mobile spacing, and footer. The rejection remains action-free while the approval keeps its private next-step link.
- Updated the irreversible rejection confirmation modal and mobile bottom drawer to state that confirming immediately emails the speaker and that neither action can be undone.
- Added the exact personalized sender, recipient, subject, and rejection message to that confirmation surface; the final action remains disabled until the production template preview loads successfully.
- Added a system-generated speaker rejection template to the owner email-preview catalog and sends it automatically through the existing DevCongress Speakers sender after the proposal decision commits.
- Persisted pending, accepted, and failed delivery state directly on each rejected proposal with a stable idempotency key, while preventing rejection when speaker email delivery is not configured.
- Added a scheduled retry drain to the existing 15-minute Worker cron so transient provider failures do not require repeating or reversing the final proposal decision.
- Included automatic proposal rejection messages in Audit Log email delivery totals and recent delivery history.
- Added a compact **Sent** tag to proposal rows once either the selected-speaker or rejection email has been accepted by the provider, with the send time available on hover.
- Added migration `20260824113000_speaker_rejection_email_delivery.sql` for the durable proposal decision-email fields and retry index.

## 2026-08-24 — Selected-speaker short links and email preview

- Pinned speaker-email logos, illustrations, and fonts to the EMS asset host so `go.devcongress.org` private links no longer generate broken email image URLs, while the short-link deployment redirects the legacy asset paths so already-sent messages recover after deployment.
- Prepared a high-entropy, event-bound `go.devcongress.org` private form link automatically when a proposal is selected, removing the separate **Prepare links** action while retaining hash-only token storage.
- Added authenticated batch and per-speaker email previews that show the exact personalized system content, sender, recipient, subject, and rendered message before any send occurs; a per-speaker send is constrained to the speaker that was previewed.
- Disabled the batch preview action when fewer than two selected-speaker emails are ready, directing single-speaker previews through the matching proposal row.
- Kept proposal-row email and link actions compact and on one line, and scoped preview progress to the active speaker. Starting another preview cancels the stale request instead of putting every row into a shared loading state.
- Added an explicit owner-only test-proposal marker: marked speaker proposals, their counts, decisions, private links, previews, and sends are excluded from every non-owner organizer response while remaining available to the Owner for end-to-end email testing.
- Added a clear configuration response when selected-speaker preview cannot create private links because `SPEAKER_INTAKE_LINK_TOKEN_SECRET` is missing or too short.
- Kept delivery explicitly organizer-confirmed, sent one personalized email per eligible speaker through the existing Resend batch path, and suppressed speakers whose email was already accepted or whose form is complete.
- Made approval and rejection final at the API boundary so a later state change cannot revoke, replace, or unexpectedly re-email a selected speaker.
- Added a pre-decision warning for approval and rejection in the desktop and phone review flows; desktop uses an app modal, while phone confirmation rises as a safe-area-aware bottom drawer and focuses **Go back** first.
- Reissued only unsent legacy, expired, or failed links during preview preparation; added resolver validation, request-path redaction, deployment-secret health reporting, and selected-speaker scenario parity in the owner email catalog.
- Fixed private selected-speaker short-link resolution when the base64url-encoded link identity itself contains underscores.
- Shortened newly generated selected-speaker codes to a 128-bit opaque capability resolved by its existing unique stored hash, while retaining resolution for already-issued longer links.

## 2026-08-24 — Presentation proposal table and mobile counters

- Added a stable total proposal count to the phone event **Submissions** tab while keeping pending, selected, and not-selected counts attached to their matching filter buttons.
- Replaced the desktop Pending, Approved, and Rejected tabs with one compact app-styled status dropdown. The normal table shows all proposals by default and can be narrowed to Pending, Approved, or Rejected.
- Bottom-aligned the status dropdown and batch email-preview action and matched their control heights, so they share one visual baseline despite the dropdown label.
- Kept the proposal table visible even for an empty filter and replaced the icon-only state with a labelled **Status** column.
- Kept withdrawn proposals outside the reviewable total and capped only the displayed badge copy at `99+` without changing the underlying counts.

## 2026-08-22 — Cadence-safe amendment monitor reset

- Changed approved amendments to clear reviewed registration-page findings, rebaseline against the updated canonical listing, and wait for the event's next scheduled monitoring interval instead of checking and alerting immediately.
- Scheduled newly created or reconciled monitors from the event-date cadence so deployments and ordinary reads do not make every upcoming event immediately due; **Check now** remains available for explicit early verification.
- Preserved the previous **Last checked** time while the monitor waits, and clarified that waiting state in the Community event overview.

## 2026-08-22 — Approved amendment monitor refresh

- Rebased registration-page monitoring on the newly approved canonical schedule, location, and registration URL, then queued an immediate best-effort comparison against the organizer page.
- Kept amendment approval independent of page availability and prevented approved updates from reposting the event announcement to the public Slack channel; only a newly detected mismatch can alert the private review channel.

## 2026-08-22 — App-styled blast draft confirmation

- Replaced the browser-native confirmation shown during in-app navigation away from an unsent mobile blast with the shared EMS confirmation dialog.
- Retained the required browser-native safeguard for refreshes, tab closes, and navigation away from EMS, where browsers do not permit an app-styled prompt.

## 2026-08-21 — Phone event operations workspace

- Added a dedicated phone event drill-down with **Overview**, **Guests**, and **Submissions**, so organizers can open the full event context instead of being redirected to the limited Mobile Ops landing screen.
- Exposed the authoritative internal guest list with search, lifecycle filters, check-in, and confirmed undo actions, while preserving an honest outside-EMS state for externally managed registration.
- Added full speaker and product-demo proposal details with pending/selected/not-selected filters, presenter contact and supporting links, plus confirmation-safe select and not-select actions.
- Kept advanced setup, bulk operations, guest cancellation, and destructive administration on tablet/desktop; the phone workspace uses 44px targets, safe-area padding, and reduced-motion-aware tab transitions.
- Standardized every phone quick-action row on the same right-arrow treatment so internal and externally opened actions scan as one consistent control family.
- Added a dedicated phone **Email guests** flow with the shared Reminder/Event update/Venue change starters, optional scheduling, mandatory rendered preview, capacity protection, delivery history, prepared-failure retry, and a warning before abandoning an unsent draft.

## 2026-08-21 — Registration-page review workspace

- Reorganized monitor findings into a compact status strip, a readable approved-versus-source comparison, and an ordered next-steps rail so evidence and actions no longer compete across the page.
- Formatted detected event dates in Accra time, grouped source verification with organizer/listing actions, and made every review control consistently full-width on mobile.

## 2026-08-21 — Registration-page monitor review actions

- Added a visible review-action area for changed or unavailable external registration pages, with a prefilled organizer message, direct listing edit, and confirmed temporary unpublish choices.
- Restricted organizer contact lookup to authenticated monitor endpoints and the approved submission linked to the canonical event.

## 2026-08-21 — External registration-page monitoring

- Added read-only monitoring for future published community events using the organizer-supplied registration page, with public-HTTPS validation, manually validated redirects, bounded HTML reads, and structured event metadata extraction.
- Added date-aware checks (fortnightly beyond 30 days, every three days from 8–30 days, every 12 hours from 2–7 days, and every two hours in the final day), with an earlier retry after transient failures and no checks after the event ends.
- Added the Community event overview status panel with **Last checked**, **Next check**, detected field differences, source-page access, and an audited **Check now** action with a five-minute cooldown.
- Added deduplicated private submission-channel Slack alerts for detected changes or persistent availability problems without automatically editing or unpublishing the canonical event.

## 2026-08-21 — Community amendment Slack alerts

- Alerted the existing private submission/review Slack channel as soon as an approved community organizer submits an event amendment, with the requested schedule, location, organizer identity, and a direct Updates-review link.
- Kept amendment submission independent of Slack availability and deliberately added no email notification or new deployment variable.

## 2026-08-20 — Evergreen volunteer sign-up

- Repositioned the public intake and QR display as a simple, year-round invitation to volunteer with DevCongress, removing December Mega Meetup and conference campaign language and adding the established DevCongress wordmark above the form.
- Reduced the public form to a calmer single-column page with one clear action, while retaining its responsive contact-field grid and accessible submission states; on wider screens, the human check and submit button now share one aligned action row.
- Made X and DevCongress Slack names optional so people can join with only their name and email.
- Kept the public logo on its runtime asset URL so the Vite/Hono development stack no longer rewrites it as a JavaScript import and leaves the volunteer route blank.
- Made `/volunteer` the canonical form URL, kept `/volunteer/december-mega-meetup` as a compatibility redirect, and added one database-backed `go.devcongress.org` short link used by volunteer copy and QR actions.
- Kept the shared volunteer paths independent of frontend-only Vite configuration so the Cloudflare Worker can validate and upload the server bundle.
- Preserved the submission API, legacy `december-mega-meetup` campaign identity, existing applications, Turnstile verification, rate limits, and Annual Conference organizer directory.

## 2026-08-18

- Fixed the finished System Design presenter leaderboard so a participant's correct-answer total is retained even when the room has no active question. This prevents a scored answer from appearing as `0 / total` after the room ends.

## 2026-08-18 — System Design reveal stability and skip progression

- Kept the presenter question stage fixed across answer reveal: the teaching explanation now fades into reserved space, while the response chart alone slides in and out at the right edge.
- Gave post-reveal chart columns distinct option colours and legible matching labels, while retaining the yellow correct-answer cue.
- Made **Skip question** atomically discard its answers and immediately schedule the next prepared question through the same three-second shared runway, without a separate start action.
- Added an application-clock anchor to live quiz state so the presenter and attendee timers count down against the same server time instead of their individual device clocks.

## 2026-08-18 — System Design draft saving and presenter state clarity

- Made **Generate draft** persist the generated brief and recap immediately, removing the redundant separate Save action.
- Removed the misleading fixed `3` from attendee phones when no shared question-start timestamp exists; the waiting state now accurately says the question is being prepared.
- Kept the presenter explanation out of view until the answer is revealed, and anchored the runtime controls directly above the skipped-question recovery area at the bottom of the question panel.

## 2026-08-18 — System Design automatic shared countdown

- Removed the second **Start timer** action: showing a question now schedules one server-owned three-second runway immediately.
- Made presenter and attendee countdowns derive from the same scheduled timestamp, then transition automatically into the question's configured answer timer.
- Replaced the live answer split on the shared presenter screen with neutral voting progress; option-by-option bars now appear only after the facilitator reveals the answer, preventing late voters from being influenced.
- Redesigned the presenter stage into a bounded question workspace and compact live-status rail, reserving identical answer-progress, chart, and explanation regions so reveal state does not reflow the presentation.
- Removed the manually editable System Design description field; generated material remains the saved session and recap description.
- Simplified the System Design setup card to a single **Session** label and removed its redundant program-outline link.
- Let the live question span the presenter stage and use Inter at a calmer reading weight instead of the display-heavy treatment.
- Made the final leaderboard scroll within its own table instead of overflowing the presentation, and award gold, silver, and bronze only to the first three participants with points.
- Replaced the oversized points banner on the final board with a compact scoring note that separates speed-based answer points from the streak scale.

## 2026-08-17 — System Design presenter-first question start

- Split the live-question flow into a private presenter preview and a separate **Start timer** action, so attendees cannot see a question or answer choices before the shared screen does.
- Made the server schedule every opened question three seconds ahead, giving polling phones a short common runway before that question's own configured timer begins; early answer submissions are rejected.
- Restricted the detailed learning-room session API to organizers, preventing a participant who knows a room ID from bypassing the presenter-preview boundary.

## 2026-08-17 — System Design removal and presenter stability

- Made removal of a saved System Design session delete its linked learning-room record, ending any live presentation and cascading its questions, responses, and room participants so a later brief starts fresh.
- Reduced presenter question type scale and reserved a fixed explanation panel, preventing answer reveal from changing the two-column presentation layout.
- Added the server-timed presenter countdown and an explained final board with correct-answer progress beside points.

## 2026-08-17 — System Design session lifecycle

- Reframed System Design as one event-scoped session brief with multiple facilitators, docs URL, description, manual MCQ authoring, and a ten-question lifetime generation allowance.
- Made end-of-event-day archival the only System Design lock boundary: presenters can open a prepared room without a manual lock, while the organizer workspace becomes read-only and its public recap becomes available automatically after the event day.

## 2026-08-17 — Discoverable Supabase local entry point

- Made `pnpm dev` explicitly start EMS in Supabase mode on strict port `5173`, giving Runway and other package-script-aware launchers one stable organizer-capable command to discover; the Atlas script now advertises its fixed `4178` port as well.
- Kept Supabase credentials in `.env.local`, retained fail-closed behavior when they are missing, and left the production `pnpm start` entry point unchanged.

## 2026-08-16 — Restored local Vite styling

- Allowed Vite's inline development bootstrap and generated style elements only when `NODE_ENV=development`, fixing the unstyled organizer UI while retaining the strict production CSP and disabled inline style attributes.
- Added a security-boundary regression test covering both the local development exception and the unchanged production policy.

## 2026-08-16 — Local Scenario Atlas foundation

- Promoted the approved Scenario Atlas interaction study into a loopback-only companion launched with `pnpm atlas`, without adding it to the EMS application or production build.
- Added a validated, tracked catalog for external-event submission and organizer moderation; every declared coverage dimension must be covered or explicitly excluded.
- Added ignored SQLite persistence for local scenario results and notes, first-unresolved checkpoint propagation, full-page drill-down, and Coverage backed by live local state.
- Added production/Cloudflare refusal, same-origin mutation checks, strict local CSP, catalog and propagation tests, and a production-entrypoint isolation guard.

## 2026-08-15 — Scenario Atlas interaction prototype

- Added a standalone Scenario Atlas proof of concept for the external-event submission and organizer-moderation workflows.
- Made workflows, checkpoint-derived scenarios, and individual scenario paths replace the full graph as users drill down, with breadcrumb and one-level Back navigation.
- Applied Inter interface typography, JetBrains Mono graph metadata, light/dark themes, first-unresolved-checkpoint semantics, and a compact Coverage view.

## 2026-08-15 — Owner email preview catalog

- Added an Owner-only **Email previews** subsection beside **Email delivery** inside Audit Log, covering all 12 active registration, event-update, community-listing, and speaker-archive recipient scenarios with safe sample content.
- Rendered visual previews from the same production template functions used by delivery, with sender/recipient/subject context, plain-text fallback inspection, and desktop/mobile email widths; the workspace has no send action.
- Listed five planned Annual Conference scenarios separately without inventing templates for emails EMS does not send yet.
- Added a sandboxed, non-cacheable preview-document endpoint with a narrow CSP for email inline styles while preserving the organizer app's strict default CSP and Owner-only API admission.

## 2026-08-14 — Moved email-domain validation to Workers-native DNS

- Replaced outbound JSON DNS-over-HTTPS fetches, which remained inconclusive in the deployed Worker, with Cloudflare Workers' supported `node:dns` MX/A/AAAA resolution under the existing `nodejs_compat` configuration.
- Preserved null-MX rejection, address-record fallback, domain-only caching, bounded lookup time, safe resolver diagnostics, and fail-open behavior when native DNS is unavailable.
- Added native resolver tests for MX, null MX, no-MX address fallback, confirmed NXDOMAIN, malformed records, timeout, unavailable DNS, diagnostics isolation, and caching.

## 2026-08-14 — Restored production mail-domain DNS validation

- Added an ordered Google Public DNS JSON fallback when the primary Cloudflare DNS-over-HTTPS request is unavailable, while preserving definite NXDOMAIN/null-MX rejection and the all-resolvers-down fail-open policy.
- Added bounded per-resolver timeouts and structured failure diagnostics containing only resolver, record type, failure class/status, duration, and request correlation; attendee email addresses and domains are not logged.
- Added regression coverage for primary failure plus fallback success and for diagnostics that cannot interrupt a public submission.

## 2026-08-14 — Frictionless public email preflight

- Added an in-process email-quality check for registration, volunteer, monthly/conference CFP, and community-event submissions covering syntax, common provider typos, maintained disposable domains, and MX/A/AAAA mail-domain availability.
- Kept public forms as one fill-and-submit flow with a disabled **Checking email** then **Submitting** button state and reduced-motion-safe dot feedback; no email confirmation click or account was introduced.
- Rechecked every final submission endpoint, rate-limited the browser preflight, cached domain-only results, and allowed inconclusive DNS outcomes to continue so a resolver failure cannot take public intake offline.
- Left all historical registrations, check-in behavior, capacity allocation, persistence schemas, public data feeds, and transactional email contracts unchanged.
- Patched the repository-wide `nanoid` override from `3.3.17` to `3.3.18` to resolve the current high-severity advisory inherited through PostCSS.

## 2026-08-13 — Restored short-link fallback styling

- Allowed the isolated Pages catch-all to pass the known `unavailable.css` and `robots.txt` files through to static hosting instead of treating their filenames as invalid short-link codes.
- Kept every other non-code path on the branded fail-closed `404` response and added function-boundary regression coverage for both static assets.

## 2026-08-13 — OWASP public API and upload hardening

- Moved new event-management bearer capabilities out of HTTP paths into URL fragments plus same-origin authorization headers, retained legacy links, and redacted legacy capability segments from application logs.
- Added pre-parse limits for public cover uploads, reordered Turnstile/rate checks ahead of image inspection, and enforced bounded JPEG/PNG/WebP/AVIF dimensions.
- Replaced wildcard public API CORS with exact website origins while keeping capability routes same-origin only.
- Added explicit five-minute Pages edge caching for queryless public reads, rejected unsupported cache-key queries, and bounded event/archive collections.
- Confirmed the production Turnstile hostname hardening was already merged in commit `4d20098` through PR #112; no duplicate configuration change was needed.

## 2026-08-13 — Post-feature security audit

- Audited the 272-file change set since the prior security review against OWASP Top 10:2025, including finance, delegated conference access, public event amendments/uploads, inbound email, Slack, short links, backups, and public event delivery.
- Verified 505 tests, a production build, dependency and history secret scans, 31 live perimeter checks, and production RLS/ACL state for newly introduced sensitive tables.
- Recorded two medium remediation items for the production Turnstile hostname allowlist and an overloaded finance RPC's default execute privilege, plus lower-severity configuration and defense-in-depth follow-ups.
- Removed local hostnames from the production Turnstile binding and added a regression guard for the committed production configuration.
- Added a forward-only migration that makes the audited finance RPC service-role-only and removes PostgreSQL's default public execution grant for future functions.
- Enforced 32-byte minimum shared secrets with owner-only readiness preflight, normalized environment guidance, mapped OAuth provider failures to an internal code, and removed inline-style CSP allowances from the app and isolated short-link response.

## 2026-08-12 — Owner-only recoverable event deletion

- Replaced direct event removal with an Owner-only deletion choice: soft archive hides the event from EMS/public surfaces and keeps a 30-day restore window, while hard delete immediately removes test or junk event records.
- Added an Owner-only **Archived events** area in Audit Log where viable archived events can be restored and expired/test records can be permanently deleted.
- Updated event reads and public feeds to ignore archived events, and archive now revokes public short links and closes native registration campaigns instead of failing on dependent records.

## 2026-08-12 — Management links use live event details

- Seeded signed organizer management links from the current approved community event after an amendment is accepted, instead of falling back to the original submitted venue, schedule, registration, and cover details.
- Kept the original event submission immutable as review history while returning a narrow current-event snapshot for the edit form.

## 2026-08-12 — Community submission update queue

- Added an **Updates** queue and counter for approved community listings with a submitted organizer amendment, keeping normal Approved listings free of outstanding change requests.
- Kept Updates derived from amendment state rather than changing the public event's approved moderation state; approving or declining the amendment removes it from Updates automatically.
- Replaced the duplicated proposal-and-amendment layout with a focused comparison workspace that shows only changed fields, the current public value, the requested value, and one clear decision area.
- Kept an event's existing cover out of the comparison when the organiser did not upload a replacement; an empty amendment cover means "leave unchanged," matching the approval function.
- Corrected amendment approval to update the canonical community-event location fields, with safe non-blank names for physical, online, and hybrid events.

## 2026-08-12 — Restored public submissions with cover images

- Marked the dedicated public multipart cover-upload route as unauthenticated so community proposals with an optional cover can reach their existing validation, Turnstile, rate-limit, storage, and moderation checks.
- Restored the same intended public boundary for signed organizer management links, while preserving their capability-token verification and existing abuse controls.
- Added regression coverage that fails if organizer authentication is invoked for a public cover submission or signed management request.

## 2026-08-12 — Safe public registration links and non-interactive Slack event links

- Prevented local EMS development origins from being persisted into shared Supabase event registration URLs; shared events now use the configured public EMS origin even when created from a local organizer session.
- Repaired the affected DevCongress August Meetup registration URL in production.
- Replaced the Slack Events-channel **Open event** button with a normal link, avoiding Slack’s interactive-response requirement while retaining the public event destination.

## 2026-08-11 — Dedicated website readiness check for Slack

- Slack now checks the event route’s explicit `?readiness=1` signal before posting, rather than relying on the visitor-facing page response.
- This keeps the no-early-announcement rule while allowing the website to serve its dynamic event shell immediately.

## 2026-08-11 — Preserved public event media semantics

- Added safe `stream_url` and `embed_stream` fields to the generic public-events DTO across local JSON and Supabase sources.
- Kept `online_url`, registration, and past-event recording media distinct for website event-detail rendering.

## 2026-08-11 — Restored unauthenticated public event detail reads

- Added slug-scoped public event GET requests to the unauthenticated API allowlist so production event detail pages no longer receive organizer authentication handling.
- Added regression coverage that fails if `requireAdmin` is invoked for the public detail route.

## 2026-08-11 — Dynamic public event detail lookup

- Added `GET /api/public/events/:slug` for the website’s dynamic event routes and Slack public-link readiness checks.
- Applied the existing fail-closed public-submission discovery gate and bounded slug validation to the new endpoint.

## 2026-08-11 — CFP asset and preview efficiency

- Replaced the CFP’s oversized PNG logo with a resized WebP asset, reducing the initial brand image from 62 KB to 32 KB while preserving the existing visual treatment.
- Reused the validated proposal resource URL in the organizer preview instead of parsing the same value twice during one render.

## 2026-08-11 — Clarified CFP form action

- Restyled the active **Open form** control with a strong border, dark label, and tactile shadow so it no longer reads as disabled beside **Copy link**.

## 2026-08-11 — Simplified speaker proposal header

- Consolidated the CFP logo and “Call for Speakers” label into one compact brand row, reducing repetition and vertical weight above the form.

## 2026-08-11 — Branded speaker proposal form

- Added the DevCongress logo to the open and closed speaker proposal states, with an accessible link back to the public website.

## 2026-08-11 — Optional speaker resource links

- Added an optional secure presentation/demo resource link to monthly and annual speaker proposals.
- Kept submitted links private and organizer-reviewable, then prefilled the one-time presenter form so speakers can confirm, replace, or remove them before archive publication.
- Added HTTPS-only URL validation, local/private-host rejection, database shape constraints, and regression coverage for unsafe schemes and resource carry-forward.

## 2026-08-10 — Redesigned event-submission Slack review card

- Reworked private submission notifications into a focused review card with the cover image, human-formatted date/details, organizer attribution, bounded summary, and a single primary **Review submission** action.
- Submission cards use the neutral event-announcement fallback when no cover was supplied, keeping the review channel visually consistent with Events-channel announcements.

## 2026-08-10 — Wait for the public event page before Slack delivery

- Slack announcement sends now verify that the matching `devcongress.org/events/...` page returns successfully before claiming or posting an announcement.
- Added a 15-minute Cloudflare Worker retry drain for eligible announcements that were not claimed while the website was unavailable, covering variable daily website build completion times without duplicate successful posts.
- Added organizer-facing event-detail guidance explaining the wait and preserved the existing manual send/retry controls.

## 2026-08-10 — Corrected community no-cover fallback

- Community submissions without an uploaded cover now use `/images/event-announcement-fallback.png` for physical, online, and hybrid events.
- Existing promoted submissions that used the retired Google Meet or other placeholder covers are normalized by a forward-only migration.

## 2026-08-10 — Recoverable Slack event announcements

- Added durable, one-send state for public event announcements in the Slack events channel. A successful post cannot be resent accidentally; a failed post is explicitly retryable.
- Added Organizer controls in both the standard Event and compact Community event overviews: **Send to Slack** appears for an eligible event that has never been announced, and **Retry Slack** appears only after a saved failure.
- Added forward-only migration `20260810230000_event_slack_announcements.sql`, including atomic claim/lease functions so concurrent clicks cannot duplicate a Slack post.

## 2026-08-10 — Slack event announcement cards

- Redesigned Events-channel notifications into a compact, readable card with a cover image, human-formatted Accra date/time, concise event metadata, and one public event action.
- Added a neutral DevCongress announcement cover for events without their own image, avoiding unrelated meetup photography in Slack.

## 2026-08-10 — Community listing overview and reviewed cover amendments

- Routed approved community-submission events to a dedicated, compact organizer overview instead of the DevCongress workspace for talks, attendance, registrations, quiz, System Design, feedback, speakers, and finance.
- Added an administrator editor for the live community listing, including direct cover replacement with the existing authenticated media upload and audit trail.
- Let external organizers stage a replacement cover through their signed management link; the image becomes public only when the organizer approves the submitted amendment. Added forward-only migration `20260810220000_event_submission_amendment_covers.sql`.

## 2026-08-10 — Public community-event covers and preview

- Added an optional, validated cover-image path for public community-event submissions, with a dedicated multipart endpoint that leaves the normal anonymous JSON body limit unchanged.
- Added a forward-only approval migration so submitted covers become canonical public-event covers, while legacy placeholder covers now resolve to a real fallback instead of rendering as broken images.
- The public website adds a final event preview before submission; its image picker accepts AVIF, JPEG, PNG, and WebP images up to 5MB.

## 2026-08-10 — Slack event announcements open public event details

- Changed the `#events` Slack announcement action from the EMS registration/details URL to the matching public event-detail page on `devcongress.org`, so **Open event** lands on the actual event page visitors use.

## 2026-08-10

- Fixed community event approval and rejection after the amendment-delivery migration split email-outbox uniqueness into partial indexes. Moderation now targets the root-delivery index explicitly, so the canonical event promotion and durable decision email are committed atomically again.

## 2026-08-10 — Deepened organizer-domain boundaries

- Moved community-event submission decisions, management-link amendments, audit intent, and delivery intent behind a typed lifecycle with a dedicated Supabase repository adapter; existing public and organizer API contracts remain unchanged.
- Consolidated authenticated mutation audit recording behind one server boundary, and moved the Audit Log’s combined ledger/delivery/quota snapshot into a dedicated operations read model.
- Added a shared event-workspace query composable so Overview, Talks, and persistent event navigation use the same Event and checklist cache boundary rather than recreating that data contract per view.
- Added focused lifecycle, protected-audit, and operational-read-model boundary tests alongside the existing API contract suite.

## 2026-08-10 — Branded short-link fallback tab

- Aligned unavailable `go.devcongress.org` links with the DevCongress browser identity: the standard title format and shared favicon assets now render in browser tabs and saved mobile shortcuts.
- Refined the unavailable-link page into a lighter, compact card so the playful route artwork remains the emphasis rather than an overly heavy error headline.

## 2026-08-10 — Improved mobile CFP receipt

- Reworked the post-submission phone layout around the actual DevCongress wordmark, a short confirmation, and the submitted presentation title.
- On ordinary mobile viewports, the event image and receipt each take half of the card; compact phones use a smaller image so all receipt details remain visible without scrolling.

## 2026-08-10 — Simplified monthly CFP review

- Replaced the older grouped monthly proposal cards with the compact Community-submissions review table: Pending opens by default, with Approved and Rejected filters, pagination, and concise scan rows.
- Kept the existing right-side proposal drawer for the full submission and decision, while moving selected-presenter completion-link preparation into the Approved view.

## 2026-08-10 — Playful, safe short-link fallback

- Replaced the bare `go.devcongress.org` unavailable response with a responsive, playful DevCongress fallback for phones and desktops, including a single path back to the public site.
- Kept revoked, malformed, unknown, and temporarily unresolvable codes indistinguishable behind the same generic 404 response.

## 2026-08-09 — Canonical flyer links from their public form workspaces

- Changed flyer links from a manually-created Audit Log item into a destination-owned public sharing capability: every open monthly CFP, event registration, and Annual Conference CFP receives or reuses one live opaque code; copying from its workspace returns that same code.
- Turned Audit Log → Short links into the owner registry for copying, viewing reach, regenerating, and revoking codes; revoked links are retained as history but cannot be copied.
- Added a forward-only short-link invariant migration that serializes concurrent creation/regeneration and ensures one active code per eligible destination.

## 2026-08-09 — Pages-based short-link routing

- Replaced the standalone short-link Worker with a small Pages Function project, matching the existing CNAME-style `em.devcongress.org` deployment.
- The redirect function calls EMS through its authenticated HTTPS resolver, preserving the shared server-only resolver secret while allowing `go.devcongress.org` to point to the Pages hostname.

## 2026-08-09 — Decoupled Annual Conference speakers from Events

- Replaced the hidden Annual Conference backing Event with edition-owned Call for Speakers state, proposals, secure presenter links, and confirmed conference sessions.
- Kept the monthly speaker workflow unchanged; conference proposals, reviews, and archive materials now remain exclusively inside their Annual Conference edition.
- Added forward-only migration `20260809110000_annual_conference_speaker_scope.sql`, which migrates existing conference speaker records before removing the obsolete private Event bridge.

## 2026-08-09 — Protected transactional email capacity from event blasts

- Added a quota-aware blast preflight that subtracts queued transactional work and a configurable daily reserve from Resend's latest observed capacity.
- Immediate blasts that would consume the protected capacity are saved as **Needs email capacity** without contacting the provider; the Blasts workspace now shows safe-today capacity and directs organizers to schedule the update instead.
- Added the same owner-only allocation equation and recent broadcast state history to Audit Log → Email delivery, keeping provider acceptance distinct from inbox delivery.

## 2026-08-09 — Reviewed updates for approved community listings

- Replaced receipt-email correspondence for public community submissions with an on-page confirmation, reducing repeated-submission email consumption.
- Approved organizers now receive a private, revocable management link for schedule, venue, online-link, and registration-link amendments; each submitted amendment remains pending until an organizer accepts or declines it.
- Organizers can copy the existing active management link from an approved submission without sending email or spending quota; copies are audit-recorded without storing the bearer URL, and links close at the canonical event end time.
- Added amendment review in the existing EMS submission drawer, transactional canonical-event updates, durable decision emails, and forward-only migrations `20260809100000_reviewed_event_amendments.sql` and `20260809103000_event_submission_management_links_expire_at_event_end.sql`.

## 2026-08-08 — Shared pagination across organizer workspaces

- Added one accessible Previous / Page / Next pagination component, with a quiet full-width footer and automatic hiding when a result fits on one page.
- Replaced the divergent pagination controls in events, attendance, People & Access, audit activity and email delivery, annual-conference work planning and timeline gaps, and the public leaderboard.
- Added the same bounded queue to conference speaker proposals so a larger Call for Speakers stays easy to review without changing the existing status filters.

## 2026-08-09 — Standardized organizer detail drawers

- Made desktop review and detail drawers consistently 48rem wide across community submissions, talks, Annual Conference tasks and speakers, finance, People & Access, and Audit Log.
- Kept narrow dialogs, bottom sheets, and mobile full-screen workflows unchanged; detail drawers still fill the available viewport on small screens.

## 2026-08-09 — Made Slack submission alerts open the exact review record

- Slack notifications for new community submissions, inbound replies, and Slack retries now link to the specific EMS submission.
- Opening that link selects the matching queue state and opens the existing review drawer; closing it removes the deep-link parameter without changing the submission.

## 2026-08-09 — Refined the Annual Conference speaker review queue

- Replaced large proposal cards and status tiles with one compact directory table: its Review queue header has a live Pending-button counter, default Pending view, and clear Approved and Rejected filters; rows use compact status icons for faster scanning.
- Made table rows open a focused right-side proposal drawer, where authorized organizers review the full submission and approve or reject it.
- Removed the browser-only sample queue and all fabricated speaker proposals, so the workspace renders only persisted conference submissions.

## 2026-08-08 — Separated monthly and Annual Conference Calls for Speakers

- Added short public Call for Speakers routes for monthly events and Annual Conference editions, with one concise first-submission form.
- Kept monthly proposals in each Event's Talks review and added an Annual Conference Speakers workspace so the queues never mix.
- Reused the existing selected-speaker secure follow-up lifecycle through a private programme Event per conference edition; it is excluded from public event feeds.
- Added organizer-only conference speaker capabilities, Call open/close controls, proposal selection, and audited state changes.
- Added forward-only migration `20260808180000_annual_conference_speaker_calls.sql` for the edition-to-programme relationship and speaker-query index.

## 2026-08-08 — Made annual-conference workload visible at a glance

- Removed the standalone Volunteer Intake callout from the Annual Conference Overview.
- Added a compact, clickable **Completion by assignee** view for Owners and Organizers, grouped by accountable owner and ordered by pending workload with completed-versus-total task progress.
- Selecting a person opens Work plan filtered to their owner value across the full conference; matching legacy aliases resolve through the active member directory.
- Kept volunteer sessions assignment-only: they do not fetch or render the team-wide workload summary.

## 2026-08-08 — Condensed Community submissions rows

- Removed proposal summaries from the review queue so each event occupies a single compact scan row; full proposal context remains in the existing right-side drawer.
- Replaced in-row status text with accessible status icons while keeping each icon's status available on hover and to screen readers; the queue toolbar now contains only its count and filters.

## 2026-08-08 — Added owner-facing email delivery health to the Audit Log

- Added icon-led **Activity** and **Email delivery** Audit Log sections, keeping daily Resend capacity, monthly plan capacity, recoverable outbox work, and a compact, paginated accepted/queued/failed history for registration, community-listing, and speaker-archive messages in one focused delivery view. Delivery rows use a concise date stamp and status icons, with a clear legend above the log.
- Tightened the Audit Log header so its supporting copy and divider form one compact visual unit before the section tabs.
- Simplified Activity into concise, selectable rows and moved record IDs, metadata, target details, and request context into an accessible right-side audit drawer.
- Tightened Activity rows into a compact, single-line scan path and separated the actor role into an icon-led column, leaving email and action as distinct readable columns.
- Kept the shared Annual Conference workspace navigation visible while desktop users scroll through Overview, Work plan, Timeline, Volunteers, or Finance; mobile keeps its existing horizontal-scroll treatment.
- Removed the app-wide loading-shell clipping and aligned shared skeleton headers with the loaded editorial layout; the Audit Log skeleton now mirrors its current tabs, filters, and four-column activity table. Replaced the remaining generic loading blocks in Community submissions, Registration, Monthly finance, and System Design with matching route previews.
- Captured Resend quota headers after accepted transactional sends and added a system audit row only when capacity crosses a warning threshold, avoiding noisy per-email audit entries.
- Added the private singleton health record and documented the optional quota-limit settings, with an explicit distinction between provider acceptance and future delivery/bounce webhook evidence.

## 2026-08-08 — Added presenter follow-up for missing archive materials

- Owners can select missing abstracts, bios, and resource links in an archive preview and email the presenter a secure one-time update link.
- The presenter updates the existing archive record only, preserving publication state and preventing duplicate Talks; unrequested fields are rejected server-side.
- Added durable delivery, retry, expiry, and completion history to the existing private-link model, plus Owner-versus-Organizer and existing-record regression coverage.
- Added forward-only migration `20260808150000_archive_materials_follow_up.sql` for the target-record binding and requested-field contract.

## 2026-08-08 — Let Owners remove an archive item from public visibility

- Added an **Unpublish** action to the published archive-item preview for Owners only.
- Restores items with a resource link to **Resource received**, otherwise **Ready to publish**, so they leave public endpoints without being excluded or losing their stored details.
- Enforced the same rule on the server, recorded unpublishing separately in the audit log, and added Owner-versus-Organizer regression coverage.

## 2026-08-08 — Refreshed production posture and technical-debt documentation

- Updated the README to describe the deployed Cloudflare/Supabase path accurately while keeping compatibility-storage and operations limits explicit.
- Reframed the active technical-debt register around evidence, impact, exit criteria, and ownership between repository and platform operations; retained the previous register as historical provenance.
- Corrected the migration status: both hardening migrations are applied, and future scale/observability work is documented as optional evolution rather than open implementation debt.

## 2026-08-08 — Hardened concurrent Conference and shared-data writes

- Added a forward-only integrity migration: receipt recording is idempotent, active-owner and membership/grant eligibility rules are enforced in PostgreSQL, and task dependency / phase scheduling validation serializes concurrent edits.
- Added versioned compare-and-swap storage for the remaining shared JSON documents, so a competing hosted write reports a refresh-and-retry conflict instead of silently replacing newer data.
- Kept inbound Resend webhook bodies under the public-write size cap before raw-body signature verification.
- Batched the Monthly Feedback hub's hosted campaign, question, and submission reads; recorded immutable question snapshots for submissions; and blocked question-set replacement after public responses exist.
- Returned registration success immediately after persistence while confirmation email delivery continues through the Worker lifetime, and stopped hidden or overlapping System Design polling.
- Changed the Monthly Attendance overview into a summary/read-model response: historical raw CSV rows remain event-scoped while the overview receives only aggregates and compact repeat-attendee trails.
- Moved Event Overview and Talks onto the shared event/checklist query keys already used by persistent workspace navigation, removing duplicate tab-load reads.

## 2026-08-08 — Made Annual Conference task dependencies actionable

- Replaced the Annual Conference task form's free-text **Dependency** and **Internal note** fields with explicit **Depends on** prerequisite-task links.
- Validated every link at the service boundary, rejecting duplicate, self-referential, cross-edition, and circular task chains while preserving legacy note data without guessing its meaning.
- Added the Overview **Dependency pulse** with a concise status summary, link/waiting/ready totals, and direct prerequisite-to-downstream paths.

## 2026-08-08 — Removed the duplicate Annual Conference section divider

- Removed the Overview page's redundant black-and-pink masthead divider beneath the Annual Conference navigation.
- Kept the shared navigation's active tab underline as the single section indicator.

## 2026-08-08 — Aligned Annual Conference navigation with Registration

- Replaced the boxed Annual Conference section buttons with the Registration workspace's icon-led, underline tab treatment.
- Preserved capability-aware links and routes while adding a mobile horizontal scroll affordance, focus treatment, and reduced-motion-safe press feedback.

## 2026-08-08 — Kept People & Access action failures non-blocking

- Moved People & Access validation and update failures into the shared dismissible app toast, so a failed delegation or role update does not take over the page layout.
- Kept directory-load failures inline because the page content itself may be incomplete in that state.
- Removed the static Access levels explainer so People & Access stays focused on the team directory and editable access controls.

## 2026-08-08 — Made Annual Conference income commitments auditable

- Kept the existing edition-specific **Finance** access toggle in People & Access as the Owner-controlled, Organizer-view-only finance boundary.
- Added a manual-income lifecycle: Owners can amend a GHS expectation with a reason, record partial receipts, or cancel an unpaid expectation with a reason.
- Preserved the original commitment, revision/cancellation history, receipts, received total, and outstanding balance instead of overwriting expected income.
- Reserved source-linked finance records for future ticketing and sponsorship integrations, keeping derived revenue read-only in Finance to prevent double counting.

## 2026-08-08 — Standardized community-event review criteria

- Added a compact, four-point **Before you decide** checklist above pending-submission actions so every reviewer considers community fit, event clarity, credibility, and calendar value before approving or rejecting a listing.

## 2026-08-08 — Made talk review and archive records inspectable

- Added an explicit right-side **Review proposal** drawer with the complete abstract, presenter bio, topic, contact details, and submission time before an organizer can select or decline a presenter.
- Added the same full-record preview to **Talks Archive**, including already published talks and product demos, so organizers can always inspect the submitted content after review.
- Moved archive status actions into the preview drawer to make content review precede acceptance, publication, exclusion, or a resource reminder.
- Added regression coverage that selected-speaker archive records retain the original proposal title, topic, abstract, bio, and presenter identity.

## 2026-08-08 — Made failed submission-reply Slack alerts actionable

- Preserved Slack's bounded HTTP rejection detail with each captured organizer reply instead of showing an unexplained **Slack failed** state.
- Added an Organizer-only **Retry Slack** action for one saved reply; retries are audited and do not reprocess the inbound email.
- Kept Slack best-effort: a failed retry preserves the EMS reply and its latest safe failure reason.
- Updated the reply count badge to the app pink token with white text.
- Made new organizer replies the primary reading surface and moved cleaned quoted originals into an optional **Original email** disclosure.

2026-08-07 — Fixed signed submission Reply-To delivery

- Replaced oversized signed Reply-To local parts with a compact 120-bit HMAC format that Resend accepts.
- Kept compatibility for replies addressed to the prior token format.
- Made each submission-email retry button show its own retry state instead of marking every failed delivery as retrying.

2026-08-07 — Unified reply routing and exposed safe provider details

- Pointed speaker, registration, event-blast, and community-submission Reply-To configuration at `updates.devcongress.org`.
- Preserved the email provider's bounded rejection reason so organizers can see which sender or recipient detail needs correction.

## 2026-08-07 — Preserved email failure reasons on retry

- Returned the classified provider failure from the email retry endpoint so the organizer toast explains the same actionable reason shown in the delivery row instead of only displaying `Request failed: 502`.

## 2026-08-07 — Events channel announcements

- Added an optional server-only Slack webhook for the `#events` channel.
- Published organizer-created events and approved public-submission events now post a compact event card with a link to the public event page.
- Slack delivery is best-effort: an unavailable webhook is logged without failing or rolling back event publication.

## 2026-08-07 — Refined the community-submission review drawer

- Reorganized proposal details into a calm, responsive review card with a clearer event summary, schedule, location, submitter, and supporting links.
- Replaced repeated pink section labels with the app's neutral surface, text, border, success, and destructive tokens; destructive styling is confined to actual failure or rejection states.
- Kept delivery retry, captured replies, rejection context, and the sticky approve/reject workflow intact while making supporting information easier to scan; the decision controls now reuse the app's shared action primitives.
- Classified receipt and decision-email failures into actionable provider categories so organizers can distinguish quota, configuration, invalid-request, outage, and connectivity problems.

## 2026-08-07 — Routed new submissions into the review channel

- New public event submissions now post a bounded review card to the same private Slack channel used for submission replies.
- Slack delivery remains best-effort and does not change the existing `202 Accepted` intake behavior.

## 2026-08-07 — Routed community-submission replies into EMS and Slack

- Added signed, submission-specific Reply-To addresses for new community-submission emails, preserving the existing mailbox fallback until Resend receiving is configured.
- Added a signature-checked, idempotent Resend `email.received` webhook that retrieves and stores sanitized organizer replies in Supabase and displays them in the EMS submission drawer.
- Added optional Slack incoming-webhook notifications with bounded reply excerpts and explicit Slack pending/sent/failed state; EMS remains the source of truth when Slack is unavailable.
- Added the reply table migration, environment reference, provider setup checklist, and architectural decision record.

## 2026-08-07 — Fixed the router bootstrap deadlock

- Started the initial Vue Router navigation before awaiting readiness, so local and deployed app loads now mount the organizer login/workspace or the appropriate public shell instead of leaving the static boot screen visible indefinitely.

## 2026-08-07 — Split public and organizer loading shells

- Added a separate `PublicApp` root so registration, CFP, feedback, speaker-intake, volunteer, and System Design participant links do not instantiate the organizer shell or organizer session bootstrap.
- Added route-specific first-paint skeletons for each public link family, with the Cloudflare Pages worker, Bun fallback, Hono fallback, and Vite dev shell selecting the same variant before Vue mounts.
- Replaced the registration blank loading card, speaker-intake CFP-shaped loader, and System Design spinner with page-shaped public skeletons while preserving existing API, route, and authorization behavior.

## 2026-08-06 — Clarified talks navigation labels

- Renamed the event-level Archive tab to **Talks**.
- Renamed the proposal review tab to **Talks review** and the confirmed-talks tab to **Talks Archive**.

## 2026-08-06 — Kept the CFP introduction on one desktop line

- Removed the overly narrow width cap from the CFP description so it stays one line on wider screens while remaining responsive on phones.

## 2026-08-06 — Added a simple CFP introduction

- Added a concise description below the event details to clarify what speakers can share through the Call for Presentations form.

## 2026-08-06 — Simplified the Call for Presentations form

- Removed the event-description card from the public speaker proposal form so the page moves directly from the event heading into the proposal fields.

## 2026-08-06 — Centered CFP verification and submission actions

- Placed the Cloudflare Turnstile check and **Submit proposal** action in one centered responsive row on wider screens.
- Kept the controls stacked and centered on narrow screens so the proposal form remains usable on phones.

## 2026-08-06 — Aligned monthly finance drawer fields

- Kept the monthly expense form in consistent two-column pairs for Category/Status and Amount/Date.
- Matched the Date picker’s field height and border weight to the Amount input while preserving the stacked mobile layout.

## 2026-08-06 — Added a shared monthly finance category catalog

- Kept monthly meetup categories independent from the Annual Conference finance taxonomy.
- Added a shared monthly category catalog so a category created for one meetup can be reused in every other monthly meetup.
- Added secure Owner/Organizer category creation with validation, persistence, audit coverage, and legacy-category preservation.

## 2026-08-06 — Removed the registration title divider

- Removed the horizontal divider between the public event title and its `When / Where` details while preserving the existing metadata spacing and responsive layout.

## 2026-08-06 — Restricted test guest removal to Owners

- Hid the local-only **Remove test guest** control from Organizers and Volunteers.
- Restricted the delete route at the server authorization boundary to Owner sessions while retaining the development/test runtime gate.
- Added authorization coverage so non-Owners cannot permanently delete registrations or linked delivery/check-in data.

## 2026-08-06 — Gave desktop registration titles room to breathe

- Widened the desktop event-information side of the registration split and kept the RSVP panel as the focused action column.
- Let meetup titles wrap naturally on desktop instead of clipping them with a line clamp; mobile keeps a compact two-line limit for scanability.
- Added safe long-word wrapping so unusually long event names cannot push the registration page sideways.

## 2026-08-06 — Truncated long event preview labels

- Kept preview-card event names on one line with an ellipsis while preserving the full value in the underlying event and a hover title.
- Applied the same constrained, one-line treatment to long venue labels so preview cards stay within their layout instead of widening or overflowing.
- Matched the public website’s event and meetup list cards to the same title and venue behavior.

## 2026-08-06 — Added mistaken-check-in undo and hardened registration cancellation

- Added a confirmed-guest **Undo check-in** action to the desktop guest list and phone check-in screen; it removes only the check-in record and leaves the registration active.
- Protected the undo mutation at the Owner/Organizer API boundary and added an independent audit action plus local/Supabase persistence coverage.
- Moved cancellation auditing before promotion-email follow-up and kept a persisted cancellation successful when that non-critical follow-up path is temporarily unavailable.

## 2026-08-06 — Added on-site registration QR display

- Added a protected QR display that opens the existing public registration form for walk-in guests without creating a second registration flow.
- Added **Show QR code** to the registration overview and **Show registration QR** to the phone Events workspace, with a direct-form and copy-link fallback.
- Kept the public form’s existing validation, capacity, waitlist, duplicate-email, and confirmation behavior unchanged.

## 2026-08-06 — Made monthly finance editable by Owners and Organizers

- Monthly finance is now available to every Owner and Organizer across all monthly meetups.
- Both Owners and Organizers can add monthly expenses; Volunteers remain excluded.
- Removed the redundant named-viewer selector and its access-grant persistence/API layer; Volunteers remain excluded at the route and server boundaries.

## 2026-08-06 — Removed test decoration from real organizer events

- Organizer-created events now retain their real names even when the legacy test-mode variable is present.
- Existing `[TEST]` records remain identifiable for the cleanup workflow; public-submission discovery continues to use its independent source and launch gates.

## 2026-08-06 — Added monthly meetup actual-expense finance

- Added an Owner/Organizer Finance tab for monthly meetup events with a dedicated GHS ledger for actual expenses incurred during that meetup.
- Kept budget lines out of the monthly workflow; the summary shows actual spend, paid, unpaid, cancelled, and category totals instead.
- Added a right-side Add expense drawer using the shared compact date picker, protected API routes, audit events, Supabase persistence, and a local JSON fallback.

## 2026-08-06 — Matched Finance header action buttons

- Aligned the Add budget line and Add record actions to the same height, width rhythm, border treatment, focus state, and press behavior while retaining their secondary/primary visual hierarchy.

## 2026-08-06 — Moved Finance owner actions into a drawer

- Replaced the always-visible budget and financial-record forms with compact header actions that open the relevant form in a right-side Owner action drawer.
- Preserved focus restoration, Escape/backdrop dismissal, background interaction locking, reduced-motion handling, and the existing mutation contracts.

## 2026-08-06 — Fixed Finance notes field sizing

- Disabled manual resizing on the Finance notes field so the form keeps a stable layout.

## 2026-08-06 — Finance date field uses the shared app picker

- Replaced the Finance form’s native browser date input with the shared compact app-centric date picker, so finance now gets the same capped calendar popover, `DD/MM/YYYY` display, and keyboard behavior as the rest of the organizer console.

## 2026-08-06 — Compact app-centric date picker

- Reworked the shared calendar popover into a quieter, compact app surface capped at 344px instead of letting wide form fields dictate its size.
- Switched the calendar to Monday-first weeks, numeric `DD/MM/YYYY` field values, lighter navigation chrome, and tighter day/footer controls to match the supplied reference while preserving keyboard navigation and viewport-aware placement.

## 2026-08-05 — Added restricted Annual Conference finance workspace

- Added an edition-scoped GHS Finance workspace with separate budget lines, expense records, income records, and dashboard totals for planned, committed, paid, remaining, unpaid committed, and received income.
- Added relational Supabase finance tables with service-role-only access, RLS enabled, explicit GHS currency constraints, integer minor-unit amounts, and a local JSON adapter for development.
- Added Owner-only finance record creation with explicit expense/income states and audit events, while keeping financial data out of public event responses.
- Added the finance.view capability so Owners can grant read-only finance visibility to selected active Organizers per conference edition; Volunteers remain ineligible.
- Added a protected Annual Conference Finance route, navigation link, People & Access controls, empty states, category variance table, and recent-record ledger.
- Deferred receipts, reimbursements, approval thresholds, payment-provider integrations, reconciliation, and multi-currency support to a later finance workflow slice.

## 2026-08-05 — Volunteer intake and display refinement

- Refined the standalone volunteer intake into a calmer, more legible two-column sign-up flow with a concise **Your details** introduction, consistent field hierarchy, touch-friendly controls, and clearer conference-focused language.
- Kept the existing four-field submission contract and Turnstile verification intact while improving focus, error, disabled, and submit states.
- Reworked the protected QR display into a quiet, room-facing invitation with event context, a single clear scan action, and responsive QR-first composition for both presentation screens and phones.

## 2026-08-05 — Edition-scoped conference responsibility delegation

- Added an explicit Owner-only **Delegation → Conference responsibilities** section to People & Access, with member selection plus edition-scoped Work Plan, Timeline, phase, volunteer-team, intake-sharing, and application-review grants.
- Limited delegation targets to active Volunteers in both the interface and API, keeping Organizer and Owner access governed exclusively by their roles.
- Added Owner-only re-enable and confirmed permanent-removal actions for disabled memberships; permanent removal requires prior disablement, deletes sessions and delegation grants, and preserves historical audit/task records.
- Consolidated the Volunteer team and applications into one deduplicated directory with clear Active and Applicant states, while keeping applicant contact details behind the separate application-review responsibility.
- Tightened the directory into a compact operational table with segmented counts, status pills, single-line dates, and one clear **Added directly** state instead of repeated empty application fields.
- Redesigned the Volunteer QR display as a minimal room-facing invitation with a single scan action, a high-contrast QR stage, concise event context, mobile-safe stacking, and a reduced-motion-safe QR reveal.
- Presented responsibility delegation in an accessible side drawer with focus trapping, Escape and backdrop dismissal, trigger-focus restoration, page scroll locking, and reduced-motion-safe transitions.
- Kept Volunteers assigned-task-only by default, including internal-note redaction and status-only updates, while allowing explicit edition grants to reveal the matching desktop routes and mobile tabs.
- Split volunteer operations into separately authorized team, intake-sharing, and applicant-review responsibilities so access to the Volunteers tab does not automatically reveal applicant email addresses or social handles.
- Enforced every grant at the API boundary, audited grant and removal actions, cleared grants on membership role/status changes, and added RLS-protected relational persistence.
- Centralized the capability catalogue and effective-access resolver so navigation, response shaping, task/phase mutations, and volunteer APIs use the same policy.
- Corrected the People & Access setup order so the responsibility queries cannot evaluate the signed-in role before its computed state exists, and added component-mount regression coverage.

## 2026-08-05 — Event creation field behavior

- Kept the DevCongress-series guidance inside its own field so the location type and online event link share one desktop row while retaining the mobile stack.
- Kept event start and end times synchronized by defaulting new events to two hours and preserving their duration when the start changes.
- Added immediate, accessible end-time feedback and prevented submission when the end is not after the start.

## 2026-08-04 — Removed obsolete Luma page importer

- Removed the unreachable public Luma page scraper and its isolated test after confirming no production code imports it.
- Eliminated its hand-written HTML entity decoder, closing the double-unescaping CodeQL alert at the source instead of preserving dead functionality already replaced by native event creation.

## 2026-08-04 — Current Annual Conference for unassigned volunteers

- Kept volunteers on the current Accra-year Annual Conference by default instead of relying on a permanently hard-coded edition year.
- Populated the volunteer edition control from the authorized work-plan response and locked edition switching, so a volunteer with no assigned tasks sees the current edition label instead of an empty **Select** control.
- Avoided the organizer-only edition-list request in volunteer sessions while preserving the existing assignment-scoped task visibility and status-only permissions.
- Admitted Volunteers to the exact authenticated logout route while retaining the existing request-origin validation, so sign-out now revokes their app session locally and in production.

## 2026-08-04 — Encrypted Supabase backup tooling

- Added a fail-closed backup command for database roles, schema, data, migration history, and Supabase Storage objects, packaged with a SHA-256 manifest and encrypted using an external `age` recipient.
- Added preflight validation, repository-local destination protection, plaintext cleanup, focused safeguards tests, and an operational restore and retention runbook.

## 2026-08-04 — Bodyless API request reliability

- Scoped API request-size parsing to payload methods (`POST`, `PUT`, and `PATCH`) so bodyless `DELETE` requests no longer reconstruct an empty local adapter stream before their route handlers run; existing size limits remain in force for every payload-bearing API write.

## 2026-08-04 — Community event submission launch boundary

- Added an independent, fail-closed EMS runtime switch for the public proposal endpoint so hiding the Astro form cannot leave a directly callable write path open.
- Added event format to organizer event creation and Event Profile editing, kept it independent from the DevCongress series, and retained `meetup` as the compatibility default.
- Standardized `conference` as the stored taxonomy value while displaying it as **Conference / congress**.
- Added a fail-closed discovery switch that keeps every promoted public submission out of the unauthenticated events feed during private beta while retaining normal titles, emails, and authenticated EMS preview access.
- Added a dry-run-first private-beta cleanup scope that deletes promoted events before their submissions and requires a separate explicit destructive confirmation.

## 2026-08-04 — Organizer role clarity

- Replaced redundant role-label chips in the People & Access reference with compact semantic icons, while keeping text badges in the organizer table and signed-in desktop header where they identify a person’s current access.

## 2026-08-04 — Focused registration editing

- Made the Event Profile series-type control visually match the adjacent About editor and enabled its compact save action only after the selected series type differs from the persisted value.
- Matched the About page and Event Profile panel heights within their shared Overview row, removing the visual gap beneath shorter About copy.
- Routed **Manage cover** from Registration directly to the loaded Overview Media section and renamed the cover action to **Re-upload cover** whenever a cover already exists.
- Condensed the Registration workspace header into a compact event context and tab rail, removing the redundant divider and excess vertical space before the active workspace.
- Matched Registration’s top page spacing to the compact Event Overview rhythm instead of the generic, oversized workspace padding.
- Added quiet semantic icons to the Registration workspace tabs so Summary, Guests, Form & capacity, Emails, and Blasts scan more quickly without replacing their text labels.
- Made the Events lifecycle explicitly read as a path from draft to completed, with connected stage markers and restrained hover/focus feedback for each stage's existing guidance.
- Collapsed guest-facing registration-page details by default behind an explicit **Edit details** control, while keeping **Open form**, **Copy form**, availability, capacity, timing, and the public link immediately visible.
- Added immediate Google Maps share-link recognition to event creation and disabled **Create event + registration** until a physical Maps location is a supported HTTPS Google Maps URL.
- Removed the redundant Registration open pill from the registration overview, limited manual refresh to campaigns that are actually accepting guests, and added a confirmed immediate-reopen action for closed or expired campaigns.
- Hid the Guests first-letter filter until at least one registration exists, removing the inert **All** control from the empty state while preserving a short, reduced-motion-safe entrance when guests first arrive.
- Made Archive Requests an explicit per-event opt-in: every monthly event starts with private archive requests off, the Archive workspace offers one clear enable action, existing links remain manageable, and both link-creation APIs reject new requests until enabled.

## 2026-08-04 — Default native event publication

- Removed the confusing “Publish event shell now” choice from native event creation: normal organizer-created events now publish as upcoming and open registration immediately unless a future registration opening time is supplied.

## 2026-08-04 — Fixed Annual Conference task-drawer actions

- Kept task create and edit actions in the drawer’s fixed footer, so Cancel and Save remain available while long forms scroll independently.
- Prevented non-teleported dropdown menus from inheriting a taller neighbouring grid item’s height, keeping each menu close to its selector.
- Consolidated desktop guest search, status filters, and result count into one registration-toolbar row while retaining a compact stacked layout on smaller screens.

## 2026-08-03 — Registration opens with event creation

- Made newly created event registration campaigns open immediately by default instead of requiring a second organizer action.
- Kept optional future opening and closing timestamps authoritative, so scheduled registration remains unavailable until its configured opening time.
- Updated the event-creation interface to explain the default and distinguish immediate from scheduled opening.
- Removed the redundant post-creation settings confirmation so **Save settings** enables only after the persisted campaign values actually change.
- Clarified that the location field expects a complete HTTPS Google Maps share link and render valid saved links directly in the public registration ticket instead of the generic “Google Maps location” text.
- Added a Registration-workspace editor for the guest-facing event name, description, dates, and venue or Maps link, with independent dirty-state saving and a direct cover-management path.
- Reused the Ghana-restricted Google Places autocomplete when organizers update a registration page venue instead of falling back to a plain text field.
- Made organizer event removal proceed even when its optional pre-delete audit-metadata lookup fails, while preserving not-found responses and recording the available audit context.
- Updated Hono and pinned the patched Undici release used by the local Worker development stack after newly published dependency advisories.
- Aligned newly published events with the upcoming lifecycle while retaining draft status for unpublished planning shells.
- Added a blank-by-default registration introduction that is stored separately from event About copy, editable after opening, length-constrained in the API and database, and shown only on the RSVP form.
- Removed invented public-meetup description fallbacks so public copy always comes from an organizer-owned field.

## 2026-08-03 — Compact date and time picker

- Capped shared calendar popovers at a focused 360px width instead of stretching them to match wide event-form inputs.
- Reduced calendar spacing and moved datetime controls above the date grid so the time remains immediately visible in constrained viewports.
- Added positioning coverage for wide trigger controls while preserving responsive viewport clamping.

## 2026-08-03 — Phase editor field alignment

- Bottom-aligned the desktop phase name and date controls, normalized their 50px control height, and retained full-width stacking at smaller breakpoints.
- Matched the mobile phase-name input height to the shared date-picker controls.

## 2026-08-03 — Mobile Annual Conference operations

- Added Annual Conference to Mobile Ops with live attention and completion context instead of hiding the workspace from phone organizers.
- Added a dedicated phone Annual Conference workspace with Overview, filtered Work Plan, Timeline, phase management, planning gaps, Volunteers, edition controls, and full-screen task create/edit flows.
- Gave volunteers a separate Overview and My Tasks interface while preserving assignment-scoped visibility, internal-note redaction, and status-only permissions.
- Routed phone visits from desktop Annual Conference pages into Conference Ops and routed tablet/desktop visits back to the full work plan, without loading the desktop planner behind the mobile view.
- Replaced desktop tables with mobile lists and stacked forms while retaining organizer feature parity; added safe-area-aware fixed navigation, thumb-sized controls, short transform/opacity transitions, and reduced-motion handling.
- Added a platform-owner override for edition, phase, and task administration; retained assignment-scoped organizers and status-only volunteers, backfilled uniquely matched legacy name assignments to membership emails, and replaced blank read-only task footers with an explicit permission explanation.
- Split the phone organizer landing experience into a lightweight Home plus dedicated Events and Conference destinations in the mobile menu; event-day actions now live on `/organizer-console/mobile/events` instead of loading on Home.

## 2026-08-03 — Deployed security verification and staging DAST guardrails

- Added a read-only deployed-security verifier for browser headers, private/public caching, request IDs, authentication denial, and allowed/rejected CORS behavior.
- Verified the canonical production origin and recorded 24 passing checks plus seven failed assertions across four release/configuration gaps: missing private `no-store`, missing cross-domain-policy headers, narrower Pages CSP, and unexpected credentialed localhost CORS.
- Aligned the Pages proxy CSP with the app's allowlisted YouTube/Vimeo frames and added `X-Permitted-Cross-Domain-Policies: none` at that outer response layer.
- Confirmed the deployed app/frontend origins were already canonical, then fixed the actual localhost CORS cause by requiring explicit development mode and declaring `NODE_ENV=production` for the Worker.
- Deployed Worker version `f3b487a8-3971-4cb2-8bde-a1a3b1cadd30`, preserving all secrets and the intentional community Turnstile host list; production now rejects credentialed localhost CORS and sends private `no-store` plus API cross-domain headers.
- Added a staging DAST runner that hard-denies every known production hostname, requires exact hostname confirmation, and gates low-impact mutation probes behind a second explicit switch.
- Documented the isolated staging data/secret requirements and authenticated authorization matrix; no staging scan was run because a safe staging deployment is not currently configured or discoverable with the available Cloudflare permissions.

## 2026-08-03 — OWASP and MITRE security hardening

- Re-audited the current worktree against OWASP Top 10:2025 and mapped credible internet-facing threats, mitigations, detections, and operational gaps to MITRE ATT&CK Enterprise techniques.
- Required public quiz answer and personal-state requests to prove ownership with the participant's random device identifier, closing user-ID-only answer impersonation.
- Added strict quiz join, answer, state, rename, and session-update schemas; applied the 64 KiB public body limit and distributed join/answer abuse controls.
- Preserved the intentional community-submission Turnstile allowance for `localhost` and `127.0.0.1`; the audit records it as a narrowly scoped exception because token, action, and distributed rate-limit checks remain enforced and other forms retain their production hostname boundary.
- Made API responses non-cacheable by default, added the cross-domain policy header, and replaced underlying 500-level exception text with request-ID-correlated generic responses on audited routes.
- Verified RLS/service-role boundaries, current dependencies, ignored local credentials, browser-bundle secret exclusion, and reachable Git history; added a deployment verification gate for platform-owned controls.

## 2026-08-03 — Phase-first work planning

- Made the active delivery phase the primary scope for Work plan and Timeline, defaulting to Phase 1 during its window and allowing organizers to switch to another phase, No phase, or the entire conference.
- Recalculated task status, completion, ownership gaps, schedule health, and planning gaps from the selected phase instead of mixing a phase-filtered ledger with conference-wide statistics.
- Made the timeline runway selectable, changed its countdown to the selected phase end, scoped planning gaps to the selected phase, and preselected the active phase when creating a task from its work plan.
- Consolidated phase context, completion, status, owner filtering, and filter clearing into one Work Plan control panel and removed the separate task search strip.
- Replaced the ledger's internal scrolling with six-row pagination so larger phase plans stay bounded without extending the task table down the page.
- Teleported the phase and owner dropdown menus outside the merged panel so its rounded overflow boundary cannot clip open options.
- Removed the Timeline's workstream-progress, delivery-threat, and upcoming-deadline panels, leaving phase summary, runway, and planning gaps as its focused operating view.
- Replaced the Timeline's planning-gap card lanes with one compact eight-row table showing each task, owner, status, phase, and target date, with missing values highlighted in place, direct editing, and simple pagination.
- Deferred the organizer-directory request until an authorized planning owner opens the future-edition form, removing an unused authenticated request from normal conference overview loads without changing cached data or form behavior.
- Moved Annual Conference authorization, presentation/redaction, persistence selection, and edition/phase/task orchestration behind shared policy, repository, and application-service boundaries while preserving the existing HTTP contract.
- Replaced repeated phase/task summary scans with one indexed read model shared by Work Plan and Timeline, moved their common query/scope/task lifecycle into a testable workspace controller, and fetched independent Supabase phase/task collections concurrently after edition lookup.

## 2026-08-03 — Initial Phase 1 responsibilities

- Assigned the confirmed keynote, venue, website/registration, sponsorship, graphics, media coverage, and conference-call work to Phase 1 without adding duplicate umbrella tasks.
- Moved Venue accountability to Elijah, left graphics and call ownership unassigned where requested, and retained the existing specific design, media, and call tasks.
- Added Volunteer recruitment as a separate unassigned Phase 1 task for finding new volunteers and promoting the volunteer call.

## 2026-08-03 — Conference health layout refinement

- Removed the standalone Phase Health panel and placed delivery threats and upcoming deadlines in its column as two stacked, action-oriented panels beside workstream progress.
- Removed presentation-only task examples from those panels, limited each to two live tasks, prevented near-term tasks from repeating in later deadlines, and added 30-second plus window-focus work-plan refresh so organizer updates automatically change the visible rows.
- Made the Accra-local day value refresh every minute and whenever the window regains focus, keeping the conference countdown, Today marker, overdue state, due-soon state, and preview dates current across midnight.
- Simplified annual-conference owner and collaborator selectors to display organizer names while preserving email-backed values, summarized longer selections as “+N more” without a duplicate count badge, and replaced yellow/black multi-select checks with soft pink selected rows and pink check controls.
- Kept the collaborator menu within the task drawer's content inset by sizing it to its field instead of forcing it wider toward the left edge.
- Joined adjacent selected collaborators into a single softly divided selection group, removing the scalloped corners between consecutive rows while retaining rounded outer edges.
- Consolidated the duplicated annual-conference edition label and selector into one compact header control, moved workspace navigation to a dedicated row, and restyled future-edition creation as a secondary action.
- Fixed the shared date picker so its teleported calendar opens above task drawers and other application overlays instead of appearing unresponsive behind them.
- Replaced the long planning-gap repair list with a bounded three-lane exception board for tasks missing both fields, a phase, or a target date; each lane has independent scrolling and pagination, a header-level status filter, direct editing, and organizer display names instead of raw email labels. Removed the search bar and decorative lane labels/colors, and made the empty-board goal explicit.
- Made planning-gap lane titles self-contained and upgraded each clickable card with status, workstream, ownership, collaborator count, phase, target date, and conditional dependency context, plus restrained hover, focus, movement, and reduced-motion states.
- Simplified planning-gap cards by removing priority badges, animated left rails, accent hover borders, dependency side borders, and all card movement; hover motion is limited to the **Open task** arrow while keyboard focus remains explicit.
- Consolidated conference completion, countdown, current phase, planning confidence, overdue, blocked, and due-soon signals into one responsive summary, removing the six duplicate statistic cards and the repeated no-phase count.
- Tightened the conference summary into a clearer metric, status, progress, facts, and countdown hierarchy, and replaced planning-lane count pills with circular number-only counters.
- Kept the shared annual-conference navigation spatially fixed when switching between Overview, Work Plan, Timeline, and Volunteers by replacing the whole-page directional movement with a short opacity-only transition.
- Reserved a stable scrollbar gutter on the desktop application scroll container, preventing route content from changing width when switching between pages with and without vertical overflow.
- Replaced the oversized volunteer application cards with a compact, horizontally scrollable table for names, email addresses, X handles, Slack names, and sign-up times.
- Stabilized the pre-JavaScript workspace loading screen with system fonts so webfont loading cannot resize its message, reduced the loading headline's scale and weight, and softened the shared application heading/display weights from 700/800 to 600/700.

## 2026-08-02 — Edition-scoped conference phases and timeline

- Added a dynamic annual-conference edition switcher and planning-owner-controlled future-edition creation, with the next owner selected from active organizers or inherited from the previous edition.
- Added fixed 2026 Phase 1 and Phase 2 windows, unlimited phases for later editions, safe phase editing/reordering/deletion, and a No phase state that preserves all existing tasks.
- Added task phase assignment, target-date attention, and server/database validation preventing assigned dates from exceeding phase end dates.
- Added a conference-health Timeline with overall and workstream completion, planning confidence, phase time-versus-work comparisons, overdue/blocked/due-soon signals, upcoming deadlines, and a proportional phase runway.
- Kept unclassified and undated work actionable in a fixed-height planning-repair queue with search, status filtering, explicit missing-field labels, direct task editing, and ten-item pagination so planning gaps never lengthen the whole page.
- Refined the dashboard to a light app-native treatment without dark or yellow feature panels, sorted workstreams by completion percentage, replaced the native status select with the shared dropdown, and added clearly labelled non-persistent example rows to otherwise empty attention and deadline panels.

## 2026-08-03 — Assigned-work access for Annual Conference volunteers

- Added **Volunteer** to People & Access so owners and organizers can grant conference-only sign-in without organizer-wide privileges.
- Redesigned People & Access around a compact member directory, a focused side-panel invite form, concise role definitions, name-first rows, and a matching bounded loading skeleton.
- Added Navii avatars, hid directory emails by default, limited the email reveal control to signed-in owners, and made display names mandatory in both client and server validation.
- Added an owner-only inline role selector for switching active members between Organizer and Volunteer, with server-side owner enforcement, audit logging, and session revocation after a change.
- Removed the redundant global Annual Conference navigation tab and organizer-only ownership-gap counter from volunteer views, restricted full task editing to the edition planning owner or the task's accountable owner/collaborators, and replaced the black In progress badge with a restrained teal treatment.
- Routed volunteer sessions directly into Annual Conference and limited navigation to the edition overview and work plan.
- Filtered volunteer work-plan responses to tasks where their email is accountable or collaborating, removed organizer-only internal notes, and added a clear no-assignment state.
- Allowed volunteers to update only the status of assigned tasks while keeping Events, hubs, access management, applicant records, task creation, reassignment, and task-detail changes server-denied.
- Added the Supabase role migration plus focused route, API-policy, assignment, redaction, and real Hono authorization tests.

## 2026-08-02 — Rejection reason dropdown consistency

- Replaced the browser-native rejection-reason select with the shared organizer app dropdown and aligned both rejection text areas with the non-resizable editorial input treatment, retaining the required reason, existing moderation payload, and compact drawer layout.

## 2026-08-02 — Manual event acceptance-test cleanup

- Added a dry-run-first cleanup command for pre-launch event testing, narrowly selecting submissions and events whose titles begin with `[TEST]` and also tracing canonical events promoted from those submissions.
- Added a server-only `EVENT_TEST_MODE` switch for the former pre-launch workflow that marked organizer-created events and public submissions, preserved the marker through approval, and placed `[TEST]` first in related transactional email subjects.
- Required an explicit destructive confirmation, deleted canonical events before submissions, verified that matching records no longer remain, and retained admin audit history and already-delivered provider email.
- Documented the temporary same-database testing convention and its retirement trigger before general public submissions begin.

## 2026-08-02 — Durable community submission notifications

- Added transactional receipt, approval, and rejection email outbox records with stable per-submission idempotency keys, provider acceptance/failure state, and safe retries that never repeat a moderation decision.
- Activated the three community submission subjects under the code-owned **DevCongress Events** sender and added escaped HTML/plain-text templates for each recipient moment.
- Kept **Approve & publish** as one action while automatically queuing its notification; split rejection into a required reason category, optional organizer-facing message, and private internal note with an inline outgoing-email preview.
- Added organizer delivery-state visibility and failed-email retry controls, while labeling provider acceptance honestly and deferring delivered/bounced state until verified Resend webhooks exist.
- Recorded the durable-notification and private-note boundary in ADR-038.

## 2026-08-02 — Code-owned email identity and subject policy

- Standardized outbound mail on two role-based identities: **DevCongress Events** for attendee/event communication and **DevCongress Speakers** for monthly and annual speaker communication.
- Replaced the meetup-specific speaker display name and vague archive-link subject with `DevCongress Speakers` and `Share your talk resources: {event name}`.
- Centralized active and planned email scenarios, sender assignments, subject builders, one-line normalization, and length limits in a tested policy registry; sender identities can no longer drift through deployment variables.
- Recorded the controlled sender/subject change procedure in ADR-037; ADR-038 and the durable-notification slice later activated the community receipt and decision scenarios.

## 2026-08-02 — Events workspace submission inbox

- Moved community event submissions out of the global organizer navigation and into a local Events workspace switcher beside the canonical event collection.
- Made **Pending** the default review filter, placed its outstanding-proposal counter directly on that control, removed the redundant All filter, and added a polished empty inbox state with reduced-motion-safe transitions.
- Replaced the always-open split submission view with a compact filtered table and a keyboard-accessible right-side review drawer, preserving queue context while progressively revealing proposal details and actions.
- Kept the Events workspace switcher mounted between All events and Community submissions, added a transform-only sliding selection indicator, and limited route motion to a short non-overlapping content transition with a reduced-motion fallback.
- Preserved existing submission bookmarks through a compatibility redirect from `/organizer-console/event-submissions` to `/organizer-console/events/submissions`.

## 2026-08-02 — Temporary local Turnstile submissions

- Temporarily allowed real event-submission Turnstile tokens from `localhost` and `127.0.0.1` so the local public website can exercise the deployed moderation and Supabase flow without weakening action checks, token validation, or rate limits.

## 2026-08-01 — Community event submission and moderation

- Added a strict, Turnstile-protected and distributed-rate-limited public proposal API backed by a service-role-only relational moderation queue.
- Added a current-design organizer inbox with simple approve-and-publish or reject decisions, transactional idempotent promotion, and private audit actions.
- Separated event ownership, series, format, source, moderation, and publication in the canonical event model, while preserving the official-only meetup compatibility feed.
- Added a generic public events feed for published DevCongress programming and approved external community listings, retaining the external organizer identity.
- Recorded the dedicated `devcongress.org` Turnstile hostname allowlist and deferred notification email until it has a durable delivery ledger.

## 2026-08-01 — Database-owned quiz runtime

- Moved hosted quiz sessions, questions, and responses from whole-array compatibility documents into constrained relational Supabase tables, retaining JSON only for local development and rollback evidence.
- Made answer acceptance, score/streak updates, presenter reset/release/reveal, timed quiz advancement, and question reordering atomic PostgreSQL operations.
- Moved participant counts, answer counts, answer distribution, leaderboard ranking, and requesting-player response lookup into one database aggregation function.
- Added relational backfill, foreign keys, unique join codes, one-answer-per-user/question enforcement, question-order constraints, RLS, and service-role-only function access.

## 2026-08-01 — Unique System Design room names

- Moved hosted quiz participant records from the whole-array compatibility document to a dedicated Supabase table while preserving the local JSON development fallback.
- Added database-enforced room-level uniqueness for normalized System Design names and one participant per user/session, preventing simultaneous Worker requests from accepting duplicate labels.
- Made generated aliases retry after a database conflict, preserved the existing friendly duplicate-name response for participant edits, and backfilled historical participants without deleting rollback data.

## 2026-08-01 — System Design presenter redesign

- Rebuilt the organizer's shared System Design screen with the current DevCongress cream, paper, ink, pink, and yellow visual system while leaving the participant phone experience unchanged.
- Replaced the legacy horizontal response meters with a four-column vertical bar chart that shows counts and percentages and distinguishes the correct answer after reveal.
- Aligned the lobby, question, reveal, completion, loading, and unavailable states around the same editorial typography, compact radii, restrained borders, and accessible reduced-motion behavior.

## 2026-08-01 — Registration operations polish

- Made uploaded event covers cache-safe by assigning each upload an immutable storage path and versioning existing Supabase cover requests with the event revision; aligned the public registration ticket with the uploader's 16:9 preview.
- Added foreground 15-second registration polling, focus refresh, an immediate manual **Refresh** action, and last-updated feedback while preserving loaded figures during a transient refresh failure.
- Kept the shared branded boot screen visible until the initial route is ready and reused it while protected organizer access resolves, giving hard refreshes one consistent loading state.
- Removed the renderer-added blast salutation so the organizer's editable greeting appears once, and made **Reminder** the default new-blast template.

## 2026-08-01 — Organizer session safety

- Added a server-enforced 30-minute organizer inactivity limit alongside the existing 12-hour absolute session lifetime.
- Added a two-minute, context-preserving session pause layer with a single **Stay signed in** action, immediate focus revalidation, and a locked re-entry state.
- Cleared cached organizer data and local Supabase session state whenever a session ends, so an unattended tab cannot continue showing protected information.

## 2026-07-31

- Made event location entry mutually exclusive: organizers now choose a verified Ghana venue from an autocomplete dropdown, a Google Maps location, or required online joining details instead of combining unrelated location fields.
- Shortened the public registration receipt greeting to the attendee's first submitted name while preserving their full name on the registration record.
- Activated System Design learning rooms on top of the existing saved-artifact workspace: organizers generate and review five source-based questions in place, then open a separate QR-first presentation view. Participation is account-free and device-only; facilitators release and reveal questions and see the aggregate room pulse.
- Added required reveal explanations to System Design learning questions so every interaction teaches the underlying decision rather than acting as trivia.
- Kept learning questions and presentation runs available to every previous meetup with a saved System Design link. Completed rooms start a fresh room-scoped run without losing the persistent scenario or reviewed questions.
- Moved the presenter onto an organizer-protected standalone route that opens in a new tab, preserves the original admin workspace, and removes admin navigation and editing controls from the shared screen.
- Preserved reviewed question order during presentation and kept pre-reveal answer percentages exclusive to the protected presenter state.
- Registered the QR destination as a dedicated public System Design attendee route, restricted it to learning-room codes, and removed its organizer-only active-session precheck while keeping presenter controls authenticated.
- Every participant now receives a unique default room name and fixed Navii avatar immediately after scanning. Participants may edit only their name on their phone while waiting; identity editing closes when the facilitator starts, and the organizer no longer manages a naming mode.
- Replaced the unbounded per-answer participant cards with four compact response bars showing the number and percentage of people who chose each option; participant identities remain in the final leaderboard instead of the question chart.
- Added a visible answer-timer control to every reviewed System Design question so organizers can save question-specific durations before opening the presentation.
- Added a dedicated participant **Time's up** state that removes answer controls at zero and waits for the facilitator's reveal; late submission errors no longer appear as room-unavailable failures.
- Added a final presenter leaderboard and personal phone finish cards. Each attendee phone receives only its participant's avatar, name, and position; a one-shot, reduced-motion-safe confetti burst is limited to the top five.

## 2026-07-31 — Performance and blast delivery hardening

- Coalesced the organizer-login session lookup through the shared query client, removing the duplicate `/api/auth/session` request observed in the production login journey.
- Marked fingerprinted `/assets/*` responses immutable for one year, preserving the stale-module fallback while avoiding routine revalidation of a deploy-specific asset URL.
- Split Resend blast preparation from delivery: the event-specific segment and provider broadcast are durably recorded before the send/schedule operation. Failed final sends retain that provider ID and can be retried safely from blast history instead of creating another audience.
- Bounded contact preparation to eight concurrent provider requests, replacing the previous 100-contact serial wait while retaining the 100-recipient safety limit.

## 2026-07-30

- Fixed the native event-blasts database migration path by granting the server-only Supabase `service_role` access to `event_blasts` and its status enum. Browser roles remain denied by RLS, while the Worker can load history and persist blasts.
- Restored the registration-email visual system for event blasts: header wordmark, event detail cards, calendar links, and compact unsubscribe footer. Calendar actions stay side-by-side in both receipt and blast emails.
- Refined receipt and blast event details into a compact **When / Where** itinerary card with a map-pin icon; Google Calendar is now the visually primary action and both templates provide deliberate near-black dark-mode rendering.

_Update this file at natural checkpoints: before a commit, before a PR, or when explicitly asked._
_Format: `## YYYY-MM-DD — [Feature / Fix / Refactor]` followed by bullet points._

---

## 2026-07-30 — Blast storage clarity

- Replaced the oversized empty blast-history panel with a compact state, and surfaced unavailable blast storage with a retry action and safe migration guidance rather than an opaque generic error.
- Added a safe storage-error code to Worker logs so deployment configuration can be diagnosed without exposing database details to organizers.

## 2026-07-30 — Registration email wordmark

- Replaced the text-only DevCongress label in the registration email header with the official compact wordmark, while retaining accessible text as the image fallback.

## 2026-07-30 — Registration sender identity

- Gave registration receipts and event blasts their own `DevCongress Events <events@updates.devcongress.org>` sender, rather than presenting them as Monthly Speakers mail.
- Removed the registration-to-speaker sender fallback so a missing attendee identity holds delivery as unconfigured instead of sending under the wrong program.

## 2026-07-30 — Blast templates and delivery preview

- Prefilled new event blasts with editable Event update, Reminder, and Venue change drafts instead of an empty composer.
- Added one modal preview that uses the same escaped HTML email template as Resend delivery; its primary action directly sends or schedules the blast, replacing the duplicate review step.

## 2026-07-30 — Blast composer sizing

- Locked the custom-message field to its intended composed height so organizers cannot distort the blast workspace by resizing it.

## 2026-07-30 — Confirmation email event-details destination

- Changed the confirmation and promotion email’s **View event details** URL from the RSVP form to a read-only event-details state.
- Kept the ticket’s familiar event context and safe map action, while removing the registration fields so confirmed guests are not invited to register again.

## 2026-07-30 — Native event email blasts

- Added a dedicated **Blasts** workspace for custom, email-only event updates to confirmed guests, with a composed send-now or schedule-later flow and a concise sent/scheduled history.
- Enforced a 100-recipient hard stop, excluded waitlisted and cancelled registrations, and avoided partial sends.
- Added a safe capacity outcome: missing Broadcast configuration and provider plan/quota rejections remain visible as **Needs email capacity** instead of a raw provider error.
- Added an event-scoped Resend Segment and separate least-privilege Broadcast API key boundary so each blast is isolated to the intended event and uses provider unsubscribe/scheduling support.

## 2026-07-30 — Quieter registration page heading

- Removed the duplicated **Registration** eyebrow and reduced the view-specific title scale so the page intro matches the calmer workspace hierarchy.
- Kept the event context and historical-registration wording while leaving the shared editorial heading system unchanged.
- Replaced the black selected guest-status filter with the existing brand-pink active treatment used by registration controls.

## 2026-07-30 — No-series event badge cleanup

- Kept **None of these** as the explicit event-creation choice and nullable stored series value, but stopped rendering it as a category badge in desktop and phone organizer event cards.
- Preserved Monthly, Quarterly, Special, legacy series inference, and the existing event-type filters.

## 2026-07-30 — Registration overview visual hierarchy

- Replaced the Registration workspace’s black navigation slab with a quiet paper-aligned tab rail, sentence-case labels, and a restrained pink active indicator.
- Consolidated confirmed registrations, capacity, places left, and percentage filled into one synchronized overview instead of disconnected cards; zero registrations now presents a clear empty state with one contextual form-sharing action.
- Made the overview follow the event lifecycle: upcoming events show capacity, live events show check-in progress and guests still to arrive, and completed events show attendance and no-shows.
- Revealed waitlisted and cancelled counts only when they exist, removed the pre-event no-show placeholder, and added short transform-and-opacity transitions with reduced-motion fallbacks.

## 2026-07-29 — Canonical production domain alignment

- Standardized active public API verification, website-integration guidance, and Turnstile hostname fixtures on `https://em.devcongress.org`.
- Retained dated `events-management.pages.dev` references only where they document historical deployment and migration checks.
- Re-ran the public meetup API contract verifier through the canonical domain and confirmed `ok: true`, 9 published meetups, the expected detail lookup, and `talks: 0`.

## 2026-07-29 — Production organizer sign-out repair

- Fixed hosted organizer sign-out returning `500` by preserving the mandatory `Secure` attribute while expiring the `__Host-devcon_admin` cookie.
- Kept the legacy/local `devcon_admin` cookie cleanup so sessions created before the secure-cookie migration are still removed.
- Added an HTTPS logout regression test that verifies the successful response and both cookie-expiry headers.

## 2026-07-29 — Focused registration operations workspace

- Split native registration into Summary, Guests, Form & Capacity, and Emails so capacity context, attendee actions, campaign configuration, and transactional delivery are no longer mixed on one page.
- Added contextual waitlist visibility, post-event-only no-shows, guest status filters, and distinct accepted/queued/failed delivery counts while preserving name/email and first-letter check-in.
- Removed organizer-facing auto-confirm and waitlist toggles from event creation and campaign updates: free registrations receive places immediately until capacity, then overflow joins the waitlist automatically.
- Added concurrency-safe oldest-first waitlist promotion when a confirmed guest is cancelled, including a durable promotion-notice outbox record, automatic delivery attempt, failed retry support, and promotion metadata in the organizer audit event.
- Kept Emails transactional-only, explicitly excluding broadcasts, bulk messages, exports, and marketing analytics.

## 2026-07-29 — Reviewable Dependabot updates

- Disabled routine npm and GitHub Actions version-update pull requests so outdated-but-not-vulnerable packages no longer create repository noise.
- Retained automated vulnerability remediation and grouped every available npm security fix into one npm pull request.
- Grouped every available GitHub Actions security fix—including all CodeQL components—into one Actions pull request; GitHub does not combine security fixes across package ecosystems.

## 2026-07-29 — Honest historical registration state

- Removed the development-only fictional 64-guest registration simulation from both the full organizer Registration tab and focused phone check-in screen.
- Changed the authenticated registration read contract to distinguish a real native campaign from an existing event whose registration was not managed internally; unknown events remain `404`.
- Replaced the legacy campaign error with a calm, non-interactive explanation that no internal guest list, registration-email history, or native check-in record exists, while pointing organizers to imported historical Attendance data when available.
- Preserved the future-event invariant: native event creation still provisions a private draft registration campaign and compensates by deleting the event if campaign creation fails.

## 2026-07-29 — Unified organizer authentication surface

- Reused the Programme Cover login surface for direct protected-route session checks and the Google OAuth callback, keeping `Checking session…` and `Confirming organizer access…` inside the existing action panel instead of navigating through standalone access pages.
- Kept non-organizer, provider failure, rate-limit, service failure, and retry states on that same page with bounded generic copy and an explicit **Use another Google account** action.
- Hardened intended-destination handling to reject external, protocol-relative, and backslash-based redirect values; callback failures now map HTTP statuses to allowlisted UI states rather than rendering provider or server error text.
- Preserved the fail-closed boundary: organizer navigation and routed workspace content remain unmounted until the app-owned session and active membership are confirmed.
- Added focused tests for auth-state mapping, non-sensitive denial copy, and safe internal redirect validation, plus desktop and phone browser checks for sign-in, delayed session, callback, and denied-account layouts.

## 2026-07-29 — Public event consumer preview

- Added an authenticated **Preview Website Events** flow from Event Management so organizers can inspect only the published events exposed to external consumers.
- Added collection and event-detail previews backed by the exact `/api/public/meetups` and `/api/public/meetups/:slug` responses, with card-to-detail navigation, endpoint context, direct JSON inspection, and a return to Event Management.
- Kept the preview available on phones without exposing the wider desktop organizer console, and verified responsive layouts without horizontal overflow.
- Restricted third-party iframe previews to exact HTTPS YouTube and Vimeo player hosts, matched them with the production Content Security Policy, sandboxed embedded media, encoded route slugs at the shared API boundary, and kept all other validated media as external links.

## 2026-07-29 — Distributed rate-limit runtime repair

- Added an additive Supabase migration that recreates `consume_public_rate_limit` with an unambiguous `timestamptz` variable, fixing PostgreSQL `42883` failures that blocked organizer OAuth exchange and other rate-limited forms after the security migration.
- Kept the limiter fail-closed and retained its validation, expiry cleanup, atomic upsert, retry calculation, and service-role-only execution boundary.

## 2026-07-28 — OWASP 2025 security hardening

- Removed attendee identity and attendance history from the public home API, made it non-cacheable, and revoked the direct anonymous Supabase feedback paths that bypassed server controls.
- Stopped draft registration links/calendars from exposing unpublished event details and removed unauthenticated feedback GET/POST side effects.
- Made organizer authorization use live membership roles, revoke sessions on role/status changes, require an origin on authenticated mutations, and use secure same-origin `__Host-` cookies in hosted environments.
- Replaced recoverable speaker bearer tokens with hash-only relational records and atomic cross-Worker claim/consume/release transitions.
- Moved CFP proposals out of whole-document JSON into private relational rows with database-enforced active-proposal uniqueness, preventing concurrent Workers from overwriting or duplicating submissions.
- Added production-fail-closed Turnstile checks and distributed Supabase rate limits to registration, CFP, feedback, volunteer, token exchange, and private intake boundaries; duplicate registration/CFP responses no longer enumerate emails.
- Added strict update/input schemas, public URL revalidation, image signature checks, request body limits, bounded external fetches, generic exception responses, token-redacted structured security events, fail-closed configured data stores, and browser security headers.
- Upgraded vulnerable dependencies to a zero-advisory lockfile and added pinned CI dependency audit, Gitleaks, CodeQL, and Dependabot coverage.
- Added the complete OWASP Top 10:2025 scenario/prevention audit and production release gate in `docs/security-audit-2026-07-28.md`.

## 2026-07-28 — Native free-event registration

- Moved phone guest check-in out of expandable event cards and onto a dedicated event route with a visible **Back to events** action, event identity/progress, focused filters, and no competing organizer chrome; 768px-and-wider visits resolve to the event’s full Registration tab.
- Added a development-only 64-person guest-list simulation for realistic high-volume review without creating registrations, sending email, consuming capacity, or writing audit data; simulated check-ins reset when the preview closes and the fixture is dynamically excluded from normal production use.
- Fixed that simulation so it can open for legacy events with no registration campaign instead of remaining trapped behind the campaign `404`; exiting the simulation restores the original setup error.
- Removed the misleading **Confirmed** badge from ordinary guest rows because registration does not promise attendance; waitlisted, cancelled, and checked-in states remain visible, and the capacity summary now says **Has a place**.
- Contained long guest lists inside their own momentum-scroll region on tablets and desktops so search and first-letter filters remain visible; phone Mobile Ops keeps a single natural page scroll to avoid nested touch scrolling.
- Added thumb-first first-letter guest filtering to phone Mobile Ops and the full Registration tab. The rail shows only represented initials, keeps every target at least 44px, combines with name/email search, and was browser-verified without horizontal page overflow at 320, 390, 430, 744, and 768px.
- Added focused native guest check-in to phone Mobile Ops while preserving the limited-phone boundary: organizers can open an event card, search registrations by name/email, and check in confirmed guests with full-width touch controls; tablets retain the full Registration tab with 44px minimum row actions.
- Added a confirmation-protected **Remove test guest** action for local development; permanent deletion clears the registration plus linked check-in/email-delivery data, while production hides the control and returns `404` from the delete endpoint.
- Added a restrained brand-colour confetti burst to confirmed registrations, removed redundant QR/confirmation-code wording, and preserved a static reduced-motion treatment; waitlist receipts remain non-celebratory.
- Upgraded native event creation to collect real start/end times and a validated HTTPS Google Maps share link for Ghana venues, so public details, email confirmations, and calendar exports no longer fall back to midnight or an unlinked address.
- Rebuilt registration email as a responsive DevCongress confirmation with prominent date/time and location rows, sink-validated Google Maps links, matching plain text, and confirmed-only Google Calendar plus downloadable `.ics` actions; waitlist messages retain their distinct status without implying a reserved place.
- Fixed live Supabase registrations failing with PostgreSQL `42702` by removing an ambiguous `normalized_email` function variable, added an additive repair migration for projects that already ran the original schema, and recorded unexpected registration errors in server logs without attendee details.
- Shortened the public form action from **Register for free** to **Register**.
- Reframed the public registration page as one cohesive event ticket with a perforated RSVP stub instead of two separate panels; the ticket unfolds vertically on phones with a lighter event title, roomier content groups, and stacked date/location details.
- Split the open-campaign sharing action into **Open form** and **Copy form**, added a temporary **Copied** confirmation, and shortened new public links to the unique event-slug route `/r/:eventSlug` while keeping existing UUID links valid.
- Removed Turnstile from free meetup registration after verifying that a baked-in browser site key could conflict with a missing server secret and reject a successfully completed form; retained validated input, campaign/email uniqueness, atomic capacity allocation, RLS, and tightened per-client request throttling.
- Matched the desktop event and form card heights, kept long event descriptions to a three-line registration summary without changing stored copy, and vertically centered the complete composition when space is available.
- Reworked phones into a relaxed top-down page with natural scrolling, warm page separation, clearer type hierarchy, persistent context, comfortable form spacing, safe-area padding, and full-size touch targets.
- Disabled **Save settings** on ordinary registration-campaign visits until the organizer makes a real change, retained a one-time active confirmation immediately after event creation, and added a pre-save dialog that lists every changed value.
- Reworked public registration into balanced desktop columns with safe-area padding and bounded event copy.
- Removed the redundant registration preview and exposed the copy-link action only for saved Open campaigns; draft and closed campaigns retain server-side submission rejection.
- Fixed the standalone registration route’s blank canvas by keeping its public logo URL as an image request instead of a failed JavaScript module import, restoring both unavailable-link messaging and the open name/email form.
- Moved the campaign status dropdown into a viewport-aware overlay layer so its options are no longer clipped by the registration settings panel.
- Made today a persistent visual anchor in the custom date picker with a pink outline and dot, distinct from the yellow selected-date state.
- Added an optional validated video conference link to native event creation for online and hybrid meetups, backed by the existing event stream field.
- Locked the create-event description textarea to its designed height so organizers cannot resize and distort the form layout.
- Replaced the blocked Luma URL preview/import workflow with the sole native event form, retaining monthly/quarterly/special classification or an explicit no-series choice and creating a private draft registration campaign alongside every event.
- Added relational Supabase campaigns, registrations, check-ins, and confirmation-email deliveries with RLS, atomic capacity allocation, duplicate prevention, waitlisting, and cascading event cleanup.
- Added the standalone `/register/:eventId` name/email form with rate limiting, confirmed/waitlisted receipts, and explicit delayed-email messaging.
- Added an organizer Registration tab for campaign opening/closing, capacity/windows, public-link copying, guest search by name/email, check-in, cancellation, and queued Resend retries.
- Replaced browser-native date and date-time controls with the themed app calendar, including 24-hour time entry, viewport-aware upward/downward placement, narrow-screen clamping, and constrained-height scrolling.
- Made the website slug follow the event name automatically until an organizer edits it, with normalization and a one-click return to the generated value.
- Added cover selection from the organizer’s computer with an immediate preview, replace/remove controls, a 15MB source limit, browser compression, server-side 5MB/type enforcement, and URL fallback.
- Added **None of these** to event-series selection and filtering, storing it as a true nullable series instead of misclassifying independent events as Special or Monthly.
- Preserved historical Luma metadata and CSV attendance readouts while removing all active Luma preview/import UI and API routes.
- Added policy and API tests for campaign windows, capacity/waitlist behavior, native event provisioning, duplicates, and delayed confirmation email state.

## 2026-07-28 — Quieter Archive Details form focus

- Replaced the yellow focus halo around Archive Details inputs, textareas, and the Topic trigger with a subtle neutral ink ring.
- Replaced the Topic menu's solid yellow selected row with a restrained pink tint and pink checkmark, scoped to the private speaker form.

## 2026-07-28 — Transient organizer access feedback

- Replaced the persistent inline login alert shown after an unapproved Google account attempts organizer sign-in with the shared app error toast.
- Removed the consumed callback error from the login URL so refreshing the page does not repeat stale access feedback, while configuration and connectivity failures remain inline because they block sign-in.

## 2026-07-28 — Readable Archive Request email action

- Replaced the dark-mode-fragile boxed form action with a high-contrast underlined pink text link, which avoids Gmail repainting its background and label into the same colour.
- Shortened personalized greetings to the first word of the invited speaker name in both HTML and plain-text email.

## 2026-07-27 — Stable Archive Request email contrast

- Removed all live text from yellow email surfaces, replacing the presentation area with a neutral session card and the yellow CTA with a high-contrast action button.
- Retained DevCongress yellow only in image-based brand accents so Gmail mobile dark mode cannot create white-on-yellow copy.

## 2026-07-27 — Resend-powered Archive Request emails

- Replaced one-at-a-time link generation and the obstructive speaker dropdown with an inline program roster that keeps selection, topic context, and per-speaker email entry in the same row, with bulk select/clear controls and up to 100 personalized sends per organizer action.
- Added a required email field for each selected program speaker because the one-off July outline does not store recipient addresses; those addresses stay scoped to the private requests and are not written back into the program or speaker allowlist.
- Embedded each private, topic-bound form URL behind a branded email call-to-action, retained a plain-text fallback, and kept all dynamic HTML escaped.
- Added an authenticated Worker endpoint that validates organizer-supplied addresses, derives the program identity server-side, creates or reuses one-time links, calls Resend Batch with idempotency, and records pending, accepted, or retryable failed states without logging addresses or private tokens.
- Disabled accepted program rows to prevent repeat sends from the UI, enforced the same duplicate suppression on the server, and added count-aware success plus non-blocking send-failure toasts.
- Added contract coverage for multi-recipient sends, organizer-address validation, provider retries, duplicate suppression, delivery persistence, program identity matching, and template/client behavior.
- Removed the private intake page's nested viewport-height constraint, widened its desktop canvas, and moved the abstract, bio, resource URL, and submit action into responsive grids so the default desktop form fits without avoidable inner-page overflow.
- Reduced the private form's final action to a field-aligned 48px control, fixed the abstract and bio textareas so they cannot be resized, and added live 500/300-character limits enforced by both the browser and API.
- Redesigned the archive email as a responsive DevCongress editorial invitation with the hosted wordmark, a gender-neutral presentation-kit illustration, canonical `#F5E642` yellow, the project's self-hosted Inter/IBM Plex Mono type hierarchy, a shorter archive-link subject, explicit dark-mode styling, and yellow-preservation fallbacks for clients that force dark palettes; unusually long card titles are truncated without shortening the plain-text fallback.
- Hardened the mobile email against Gmail dark-mode inversion by preserving the near-black header/content/footer surface system, forcing black text and borders on yellow cards and actions, and tightening only the dark 390px composition without changing the approved light-mode layout or introducing horizontal overflow.
- Added a Gmail-safe black gradient text lock inside yellow session cards and call-to-action buttons, preventing dark-mode colour inversion from turning those yellow-surface labels white.
- Reduced the private archive form to three layers: the DevCongress wordmark, a purposeful two-line introduction, and the form itself. Removed the archive eyebrow, display heading, date/expiry metadata, generic meetup copy, duplicate instructions, identity card, speaker name, and visible recipient email; unboxed the form and aligned text fields, dropdowns, radii, borders, and focus treatment so the page reads as one interface.
- Locked the program-selected talk title as invitation context, removed it from the browser submission, and made the API restore it from the one-time link so request tampering cannot rename the archived session.
- Removed the mobile shell's organizer-header offset from standalone routes, eliminating the empty `3.65rem` band above public forms that do not render the organizer header.
- Renamed the transactional sender to `DevCongress Monthly Speakers`, leaving `DevCongress Conference Speakers` as the distinct display identity for future annual-conference outreach. ADR-037 later superseded both programme-specific names with the stable `DevCongress Speakers` identity.

## 2026-07-27 — Unified Event Archive workflow

- Reframed the organizer's lasting event content as one **Event Archive**, with `talk` and `product_demo` item kinds stored through the existing Talk compatibility model; records without a kind continue to resolve as talks.
- Aligned July manual **Archive Requests** and the later selected-proposal completion flow so both produce the same archive record instead of maintaining separate speaker/backfill outcomes.
- Locked each one-time intake link to its event, recipient identity, and item kind, while keeping publication as an explicit organizer decision after form completion.
- Mounted the organizer-generated `/cfp/:eventId` link in the active Vue router, added the same Talk/Product demo choice to proposals, and kept the proposal form focused by removing the GitHub username field.
- Kept the Speakers allowlist separate as an event-access mechanism, preserved existing `/talks` public names with additive `kind` and `archive_items` fields, and recorded the separate hosted `community_events` projection as a known archive-enrichment limitation.
- Replaced per-instance-reset field counters with Vue-generated IDs across app dropdowns, multi-selects, and date pickers so forms with several custom controls retain correct accessible labels.
- Hardened the public CFP and private intake states with connected topic labels, non-blocking native validation, clear network errors, neutral proposal confirmation, and no exit links into the organizer console.
- Invalidated selected-presenter links after deselection or event/type drift, restricted archive resource links to HTTP(S), and serialized same-token submissions with atomic duplicate checks so retries cannot create a second archive record in one runtime.
- Simplified Archive Requests into one full-width form, sourced its topic/speaker selector from eligible presenter-led rows in the event's saved program outline, excluded welcome-address and system-design rows, and removed the duplicate presenter-name field while preserving the locked identity required by private links.

## 2026-07-27 — Uniform application typography hierarchy

- Preserved the existing Inter and IBM Plex Mono pairing, DevCongress palette, spacing, borders, and motion while replacing the app's scattered 650–950 weights with one body-to-display scale from 400 through 800.
- Reserved Inter 800 for page and hero display, Inter 700 for section titles and major metrics, Inter 500 for form values and supporting emphasis, and IBM Plex Mono 600 for labels, navigation, statuses, and controls.
- Removed the unused Inter 900 asset and disabled synthetic font weights so IBM Plex Mono can no longer be artificially emboldened beyond its loaded 700 face.
- Normalized shared fields, dropdowns, calendars, public feedback, speaker intake, monthly meetup organizer routes, Annual Conference views, and retained public views without changing their color or layout treatment.
- Added a regression test that rejects `font-black`, unsupported one-off weights, and synthetic monospace display combinations; all 96 tests, typecheck, production build, and source consistency checks pass.

## 2026-07-27 — Phased Resend speaker email plan

- Expanded the planned speaker-link delivery design into two deliberate email paths: transactional monthly archive requests with unique private links, and annual-conference Call for Speakers outreach through Resend Broadcasts with unsubscribe handling.
- Defined the July manual single-recipient pilot, later selected-speaker multi-send, safe custom-note boundary, delivery ledger, idempotency, webhook states, Resend/Cloudflare setup, testing, and ownership checklist.
- Recorded the prerequisites that email delivery must not hide: the canonical monthly CFP route must be settled, product-demo submissions need a source model, and the annual-conference CFP form must be live before outreach begins.

## 2026-07-27 — Organizer feature handoff hardening

- Made the committed local environment example organizer-capable by selecting the required Supabase data source, while retaining `local-json` as an explicit public-only development mode.
- Added an explicit organizer access-check failure state with retry and return-to-sign-in actions so a failed session request cannot leave the branded first-load gate onscreen indefinitely.
- Switched new Annual Conference owner and collaborator selections to stable organizer emails while continuing to display friendly names and preserving legacy Excel assignments.
- Enforced the same ownership rules at the API boundary by validating changed assignments against active organizer memberships, deduplicating collaborators, and rejecting accountable/collaborator overlap.
- Removed the retired floating website-feedback toggle from current environment and migration guidance, and corrected the remaining password-era verification note.

## 2026-07-27 — Compact attendance pattern charts

- Replaced the Attendance Hub's four stacked planning cards with one compact two-view panel so the monthly ledger remains the primary surface without adding more page height.
- Added a grouped bar chart for approved RSVPs versus check-ins across the latest six uploaded events and a selected-year pie chart for approved attendees versus no-shows.
- Kept chart populations honest by excluding missing CSVs and pending or declined registrations, while retaining CSV coverage, median turnout, P80 turnout, and the room-capacity guide in the same panel.
- Removed the repeat-RSVP histogram because its grouped percentages were not clear enough to support an organizer decision; the chronological came/missed table remains the repeat-attendance view.
- Verified both accessible chart summaries, zero horizontal overflow, and no browser errors at 1440px and 768px.

## 2026-07-27 — Regular attendance and repeat no-show tracking

- Restored the regular-attendee table's straightforward Registered, Came, Rate, and Last seen columns for people with at least two check-ins, ranked by actual check-ins and attendance rate.
- Added a separate **Never came** view for people with at least two approved RSVPs and zero recorded check-ins, showing their RSVP count, missed count, no-show rate, and latest RSVP.
- Kept pending and declined registrations outside the no-show signal so only approved commitments are tracked.
- Capped the people table to a viewport-aware height with its own scrollbar and sticky column headings, keeping long no-show lists from stretching the full page.

## 2026-07-26 — Simpler speaker archive form

- Removed GitHub username from the speaker archive intake UI, its local form state, and the browser-submitted payload; existing backend records and the separate CFP/admin talk contracts remain compatible.

## 2026-07-26 — Content-sized Work Plan ledger

- Replaced the Work Plan ledger’s fixed viewport height with an auto-sized task area that grows with its rows and becomes scrollable only after reaching the existing viewport cap.
- Added a 220ms transform-and-opacity View Transition for status, workstream, owner, and clear-filter changes so the ledger morphs between result sizes without animating layout properties or wobbling the page.
- Kept keyboard search immediate, disabled the transition for reduced-motion users, and prevented scroll anchoring from moving the page while results change.

## 2026-07-26 — Editorial Annual Conference briefing

- Replaced the boxed Annual Conference snapshot with an unboxed editorial edition brief: the provisional date anchors the page, delivery progress stays immediately visible, and Work Plan is the only filled action.
- Moved venue and keynote facts behind a compact anchored Planning notes disclosure, while Volunteers remains a quiet utility route so secondary information does not compete with the next operational action.
- Removed the redundant overview-only “Conference workspace” title and divider, preserving the shared edition navigation while letting the conference date become the page heading.
- Preserved the deployed DevCongress cream, saturated pink, yellow, and ink palette; the disclosure uses transform-and-opacity motion, focus restoration, outside-click and Escape dismissal, and reduced-motion support.
- Replaced the Work Plan ledger’s ambiguous plus/minus controls with eye icons and explicit “View details” labels so task inspection no longer resembles task creation.

## 2026-07-26 — Clear attendance turnout denominators

- Expanded each imported event's Attendance Hub readout from a standalone check-in count and rate to `checked in out of total registrations`, with the displayed percentage calculated from that same total so the values cannot contradict one another.

## 2026-07-26 — Original organizer UI restored

- Rebuilt the Annual Conference overview as one compact planning snapshot: the provisional date and Work Plan progress stay visible, Volunteers is a quiet secondary action, and venue/keynote notes open from an animated Edition details disclosure instead of occupying a permanent second card.
- Replaced free-text accountable-owner entry with the shared app dropdown, populated from active organizer memberships and labelled with each organizer's name and email. Older assignments remain visible until an active organizer is selected.
- Replaced comma-separated collaborator entry with an organizer multi-select that stays open for multiple choices, shows selected counts and checkmarks, and prevents the accountable owner from also being selected as a collaborator.
- Aligned Priority and Target date as equal-height drawer controls, replacing the browser date field with the shared DevCongress calendar, day-first dates, coordinated dropdown dismissal, arrow-key navigation, focus restoration, and viewport-contained scrolling.
- Kept the Add task action visible for every organizer instead of silently removing it: Angela sees the active create action, while other organizers see a clearly locked control that explains the named-creator restriction without weakening server authorization.
- Consolidated the Annual Conference edition label, workspace navigation, page title, description, and page actions into one shared header so Work Plan, Volunteers, and Overview no longer repeat the same context.
- Removed the duplicate Delivery Map from the Annual Conference overview; workstream progress remains available in the Work Plan.
- Moved task creation, details, and editing into one accessible right-side drawer with a transform-only Slide in, a subtle left-origin content entrance, Escape/backdrop dismissal, focus trapping and restoration, scroll locking, and reduced-motion support.
- Removed organizer breadcrumbs and their event-name lookup so pages begin directly beneath the primary or event navigation without an extra context strip.
- Rolled back the route-wide minimalist/editorial redesign to the earlier DevCongress presentation: cream canvas and header, saturated yellow and pink accents, ink borders and offset shadows, and boxed tabs.
- Restored the established route compositions for Events, Attendance, Feedback, Annual Conference, Organizers, Audit Log, and event-scoped work instead of applying one flattened surface and progressive-disclosure pattern everywhere.
- Kept the approved functional work: Supabase-only organizer authentication, the branded first-load gate, event-only Feedback Hub, compact Annual Conference Work Plan and Volunteers actions, four task statuses, one accountable owner, collaborators, and named task-creation permission.
- Returned lifecycle guidance, organizer access rules, event-feedback analytics, and Annual Conference workstreams to the earlier visible interaction patterns without the resize wobble introduced by the redesign.
- Verified nine organizer routes at 1440px, 900px, and 768px, plus Mobile Ops at 390px, with no browser errors or horizontal overflow.
- Verified all 88 tests, `pnpm typecheck`, `pnpm build`, and `git diff --check`.

## 2026-07-26 — Event-only Feedback Hub

- Changed the organizer Feedback Hub to open event feedback reports directly instead of presenting website and event feedback as two separate streams.
- Removed the website-notes card, website-feedback inbox, and app-shell website-feedback badge from the active organizer UI.
- Simplified each event row to Responses, Rating, and Attend again; missed-session analysis remains in the detailed event report.
- Replaced the response download button's heavy black fill with the app's yellow action treatment.
- Preserved event campaign, response, preview, QR-display, and month-aware return links while leaving the legacy app-feedback storage and API contract untouched.

## 2026-07-26 — Annual conference overview and shared work plan

- Replaced the static annual-conference overview with live progress, provisional 19 December edition facts, current venue/keynote decisions, and per-workstream delivery counts.
- Added a searchable, filterable Work plan with exactly Not started, In progress, Blocked, and Done; all organizers can edit task details, accountability, collaborators, dates, dependencies, and notes.
- Replaced the full-card task stack with a compact status strip, eight-workstream snapshot, and bounded task ledger so organizers can scan the conference on one screen and disclose task details or editing only when needed.
- Imported the 26 non-empty Excel rows as a one-time December 2026 seed, assigning the first listed person as accountable and the remaining names as collaborators while leaving `All`, `TBD`, and blank owners unassigned.
- Defined the live volunteer form as Done without treating review, assignment, briefing, or communications as complete.
- Added relational Supabase edition/task tables with a local JSON fallback, authenticated API routes, audit entries, input validation, and server-enforced task creation restricted to `angelateyvi@gmail.com`.
- Kept finance as a later restricted module and left reminders out of this release.
- Verified all 86 tests, `pnpm typecheck`, `pnpm build`, authenticated local API reads/authorization, and zero horizontal overflow at 1440px and 900px.

## 2026-07-26 — Optional monthly system design sessions

- Added an explicit `Not this month` choice to the incomplete `Prepare system design session` checklist milestone, including for events that have already been published.
- Persisted that per-event choice through the existing checklist `disabled_at` state, so no database or event-schema migration is required.
- Made the event tab bar consume the shared checklist query and render System Design as a genuinely non-interactive tab with no link when that month excludes the session.
- Added `Include this month` to reverse the choice, restore the tab immediately, and keep other published checklist milestones protected from availability changes.
- Added focused policy tests and verified both directions in a 1280×900 browser run against a published monthly-event fixture.
- `pnpm typecheck`, all 80 tests, `pnpm build`, and `git diff --check` pass.

## 2026-07-26 — Clear Luma rate-limit messaging

- Preserved Luma's upstream rate-limit failure as an HTTP 429 and now tell organizers that Luma is temporarily limiting DevCongress imports instead of collapsing the failure into a generic 502.
- Applied the message consistently to event preview, public-page preview, and confirmed import.

## 2026-07-26 — Generated speaker links open the private intake form

- Registered the generated `/speaker-talks/:eventId/:token` URL with the active Vue router so private backfill and selected-speaker links no longer fall through to the Events page.
- Kept speaker intake as a standalone public exception without organizer navigation and added focused route coverage for event and token matching.

## 2026-07-26 — Bounded monthly feedback windows and downloadable reports

- Restored a real server-enforced feedback window for monthly meetups: forms without an explicit deadline now close 24 hours after `end_date`, or after `event_date` when no end time exists.
- Kept late feedback recoverable without leaving forms open indefinitely by adding `Reopen for 24 hours`, plus an explicit `Close now` action for organizers.
- Updated published feedback screens to show accurate Scheduled, Open, Auto-closed, or Closed status and expose attendee links/QR controls only while submissions are accepted.
- Added an aggregate response dashboard with rating-distribution bars, a return-intent donut, and per-session score bars that keep missed-session counts separate from averages.
- Removed the individual-response inbox from the organizer page and replaced it with one header-level CSV download containing every submission, one response per row, and all configured questions as columns.
- Extracted the export into a pure tested helper and neutralized formula-like attendee answers before they reach spreadsheet software.
- Kept the reporting surface dependency-free and extracted its aggregate calculations into a pure tested module.
- Added six focused feedback-window tests covering monthly automatic windows, manual publishing, explicit reopening, manual closure, and unchanged quarterly behavior.
- Added five focused reporting tests covering distributions, per-session averages, missed-session exclusion, yes/no summaries, comments, and empty states.
- Verified both close/reopen UI states in a local 1280×900 browser run, then exercised the aggregate dashboard and zero-overflow tablet layout with 200 mocked responses.
- `pnpm typecheck`, all 77 tests, `pnpm build`, and `git diff --check` pass.

## 2026-07-26 — Organizer responsive and performance hardening

- Added one canonical authenticated Mobile Ops route and shared viewport policy, so phones resolve to the limited organizer surface before desktop route components load while tablets and desktops retain the full console.
- Limited the phone surface to at most three priority events and three grouped unavailable-work categories, with no bypass into setup, editing, attendance/feedback operations, access, audit, reporting, or bulk-table tools.
- Kept full organizer capability from 768px upward and made the primary organizer navigation adapt into a zero-overflow grid across tablet widths.
- Added five focused viewport-policy tests covering phone redirects, safe standalone routes, unauthenticated routes, and tablet/desktop return behavior.
- Deferred event tabs and optional browser Supabase sign-out cleanup, removed unused Pinia and Fontshare payloads, hoisted repeated Mobile Ops formatting work, and replaced dynamic viewport-height dependencies with stable small-viewport units.
- Reduced the built main JavaScript chunk from 127.46 kB to 71.42 kB gzip (about 44%) while moving optional Supabase browser code behind a dynamic import.
- Verified phone and tablet routing/overflow in an emulated browser; `pnpm typecheck`, all 61 tests, `pnpm build`, and `git diff --check` pass. A live Chrome DevTools Core Web Vitals trace remains outstanding because that browser integration is not configured in this workspace.

## 2026-07-26 — Anonymous event feedback and honest session ratings

- Removed name and email collection from attendee event-feedback forms and stopped event-feedback submissions from storing page paths or browser user agents.
- Kept the existing per-event random browser token as a soft duplicate guard; the server hashes it before storage and does not use attendee identity to enforce one response.
- Added a distinct `Did not attend this session` answer beside every 1–5 session rating, with generated session questions requiring either a rating or the non-attendance choice.
- Whitelisted feedback values server-side by question type, including 1–5-only rating validation and event-talk validation, so arbitrary browser payloads cannot contaminate organizer reports.
- Excluded non-attendance from all rating averages while adding separate missed-session counts to event response reviews and monthly feedback summaries.
- Removed attendee identity from the organizer response API and UI, including historical event-feedback rows shown through the console.
- Added focused answer-contract tests and confirmed that the existing JSON answer storage supports the sentinel without a Supabase migration.

## 2026-07-26 — App-wide physical button feedback

- Added one delegated pointer-feedback system for every enabled native button, so pressable controls move down 2px and compress subtly before releasing with a fast ease-out.
- Kept the feedback pointer-only, interruptible, transform-only, disabled-button safe, multi-touch safe, and compatible with existing button hover/color transitions.
- Disabled the physical movement under `prefers-reduced-motion` while preserving normal button activation and keyboard behavior.

## 2026-07-26 — Organizer sign-in concept redesign

- Replaced the existing split credential page with the selected editorial Programme Cover design on the real organizer login route.
- Removed the design-preview switcher, query-parameter selection logic, Night Pass, Welcome Table, and their unused responsive styling so the chosen direction is the sole production sign-in experience.
- Expanded the decorative year from the ambiguous `26` shorthand to `2026` and kept it explicitly labeled as the organizer-edition programme year.
- Preserved Google OAuth, intended-destination storage, callback errors, and the local-password fallback while adding an explicit session-checking state that prevents Google/local controls from flashing incorrectly.
- Kept authentication errors persistently visible beside the controls, added provider and security iconography, strengthened focus and loading semantics, and removed automatic password focus on phones.
- Applied the shared Inter/IBM Plex Mono type system, DevCongress brand tokens, 8px spacing rhythm, restrained 6/8/12px radii, purposeful transform-only interaction feedback, and reduced-motion fallbacks.
- Refined the Programme Cover Google action from a heavy solid-black block to a paper-white editorial control with ink text, a crisp border, and a restrained yellow edge.
- Verified the Google and local-password layouts at desktop and phone widths, including mobile scroll containment and horizontal overflow; `pnpm build` and all 56 tests pass.

## 2026-07-26 — Product operating model and domain decisions

- Added the first Annual Conference workspace at `/organizer-console/annual-conference/2026`, with a December 2026 overview and a working Volunteers section nested inside it.
- Replaced the global Volunteer Hub navigation item with Annual Conference so volunteer operations are no longer presented as a year-round top-level organizer domain.
- Preserved `/volunteer/december-mega-meetup`, its QR destination, the `december-mega-meetup` campaign identity, existing application storage, and both volunteer APIs; no Supabase migration is required for this workspace slice.
- Redirected the former organizer volunteer and QR-display routes to their new conference locations so bookmarks and internal links remain compatible.
- Added a single product operating model for the year-round DevCongress operations platform, covering system boundaries, official and external event classification, the annual December conference, people and event-scoped access, public API compatibility, moderation, persistence, and delivery sequencing.
- Recorded the accepted architecture decision to separate event ownership, DevCongress series, format, submission source, moderation, and publication instead of overloading the existing meetup category.
- Documented that `events-management` remains the operational source of truth, `devcongress.org` remains the public surface, and the existing meetup API will be extended additively before public external-event submissions are introduced.
- Marked annual conference operations and community submissions as confirmed direction rather than already implemented features, and captured the remaining role, ticketing, sponsor, moderation, and retention questions explicitly.
- Added a living December 2026 conference plan covering event decisions, speakers, volunteers, task assignments, registration, sponsors, venue/production, creative, media, feedback, and finance, with accountable-owner and target-date placeholders for the organizer team to complete.
- Recorded expenses as an explicit annual-conference workstream, including budgets, approvals, purchases, receipts, reimbursements, sponsor income, audit history, and actual-versus-budget reporting while leaving the financial capability model open for design.
- Defined the annual conference as an edition-scoped workspace inside the existing organizer console, with overview, work plan, programme, volunteers, registration, sponsors, logistics, marketing/media, finance, feedback/reporting, and access modules that can ship incrementally while monthly, quarterly, and special event operations continue.
- Protected the existing December 2026 volunteer form as a compatibility contract: the current link and QR remain valid, any new 2026 link feeds the same campaign/list, existing applications survive relational migration, and future annual editions receive separate campaign identities.
- Refreshed the repository planning files so ongoing work tracks the current year-round operations direction instead of the completed prototype community-hub phase.

## 2026-07-25 — Organizer sign-in pass and session cleanup

- Constrained the December volunteer-form headline to its desktop grid column so the DevCongress word wraps cleanly rather than sitting underneath the form at mid-sized desktop widths.
- Added a standalone December Mega Meetup volunteer form for name, email, X handle, and Slack name, plus a private Volunteer Hub and TV-safe QR display for organizers. Applications use the existing Supabase shared-document compatibility store, enforce per-campaign email de-duplication, and add optional Turnstile plus per-client rate limits; no new Supabase migration is required.
- Made the protected organizer feedback QR display a dedicated standalone surface, removing inherited organizer navigation, breadcrumbs, and phone-ops replacement while keeping the route protected. Added restrained pink and yellow structural accents to improve at-a-distance readability without changing the attendee feedback form.
- Documented the planned Supabase-plus-Resend speaker-link email feature: DevCongress sending-subdomain setup, code-owned templates, safe server-side delivery contract, audit/delivery records, and later test/release checks. No email sending behavior was added.
- Restored organizer-only event-feedback distribution tools: draft preview, live attendee-link copying, and a protected QR display route. The QR display now becomes available as soon as a campaign is open, including manually published campaigns.
- Added accessible move-up and move-down controls to every editable program-outline row. Reordering is immediate in the draft and persists through the existing Save outline action, so organizers can adapt the run of show when speakers or sessions change on the day.
- Corrected the deployed Worker origin contract for the `em.devcongress.org` custom domain. `PUBLIC_APP_URL` and `PUBLIC_FRONTEND_ORIGIN` now allow the actual browser origin, so authenticated state-changing requests such as sign-out are no longer rejected with `Invalid request origin`.
- Pinned the Worker to the DevCongress Cloudflare account in `wrangler.toml`, preventing local deploys from stopping when more than one Cloudflare account is authenticated.
- Updated the Cloudflare, Google OAuth, and environment-variable documentation to use the organizer console's custom production hostname rather than the historical Pages hostname.
- Reworked the organizer sign-in into the selected “Pass” design: a responsive DevCongress credential surface with component-level ink, warm-paper, ticket-yellow, and pink tokens, one clear Google action, and the existing local-password fallback for development.
- Hardened sign-out across both authentication layers: a successful server logout now immediately clears the client session cache, tab-scoped Supabase browser session, and pending OAuth redirect before replacing the route with the organizer sign-in screen.
- Made the optional browser Supabase cleanup non-blocking, so a browser-side provider failure cannot prevent a confirmed app logout from reaching the organizer sign-in screen.
- Kept a failed sign-out on the current screen with explicit error feedback, avoiding a misleading redirect while the session state is uncertain.
- Verified a complete local password sign-in/sign-out cycle: the server session became unauthenticated, the app returned to `/organizer-console/login`, and all organizer navigation/sign-out controls disappeared. Also verified `pnpm build` and whitespace checks.

## 2026-07-25 — Admin-only organizer surface

- Made legacy archive backfill links speaker-bound: organizers now issue each one to a named email, can create multiple links with the same expiry for different speakers, and the public form locks identity to the invitation instead of trusting submitted name/email fields. Older anonymous backfill links now close and must be reissued.
- Restored the organizer login to the established DevCongress editorial system: shared cream/paper/ink/pink tokens, the existing panel/input/action primitives, and a compact viewport-fitting form rather than a separate marketing-style split screen. Navigation now stays hidden until the organizer session is authenticated.
- Refined the Google-only organizer sign-in into a clearer private-console entry point and removed redundant allowlist copy from the screen.
- Made the desktop organizer sign-in a two-column console entry, with the operational context separate from the single Google sign-in action; it remains compact and stacked on smaller screens.
- Fixed the local login page module load by binding the public brand asset at runtime, preventing Vite from requesting it as a JavaScript import through the Hono fallback.
- Replaced the native program-outline type picker with the shared app dropdown, so the editor uses the same controlled menu, selected state, focus treatment, and compact field sizing as the rest of the organizer console.
- Redirected the root and former public Vue routes into the protected organizer console, so this deployment no longer competes with `devcongress.org` as a community website; the standalone event-feedback form remains the intentional attendee-facing exception.
- Removed public feedback preview, share-link, and attendee QR controls from the organizer UI; feedback setup and response review remain private operations while public experiences move to the Astro website.
- Removed the feedback-display browser route and its mobile shortcut, keeping the phone surface focused on organizer actions.
- Redesigned organizer sign-in around the actual authorization model: an approved Google account is required, and a valid Google identity alone is not sufficient. The page now has clearer error feedback, accessible alert semantics, responsive layout, focused typography, and restrained motion with reduced-motion support.

## 2026-07-25 — Organizer performance and debt pass

- Cut organizer auth overhead per API request: `requireAdmin` now reuses the middleware-resolved session from the Hono context instead of re-querying Supabase in every handler, and `auditAdminAction` consumes that same cached session instead of a third lookup.
- Throttled the `admin_sessions.last_seen_at` bump to at most once per minute and made it non-blocking; it was an awaited write on every authenticated request.
- Removed the artificial 300ms `SIMULATED_DELAY_MS` sleep from the Hono `GET /api/quiz/state` route, which every client poll paid every 1.5s.
- Parallelized the whole-document reads behind quiz state build/advance and dropped a duplicate full `responses` collection read per poll.
- Made `reorderQuestions` O(n) via an id map instead of a `find` per question id.
- Organizer client: deduped background session revalidation on navigation (30s staleTime instead of forced refetch per route change); scoped checklist-toggle invalidation to the event+checklist keys unless the milestone changed the event itself; parallelized selected-speaker link generation PATCHes; replaced per-row filter+sort speaker-link lookups and feedback question lookups with precomputed id maps; debounced and hoisted the attendance ledger search; cached event-date timestamps in the attendance consistency aggregator; stable-keyed program outline edit rows; lazy-loaded the `qrcode` chunk and skipped QR regeneration outside live mode.

## 2026-07-10 — Website integration architecture plan

- Audited the current Astro/GitHub Pages website, Events Management Worker/Supabase runtime, organizer auth flow, and live deployment boundaries without changing the website repository.
- Defined a static-first Cloudflare Worker with Static Assets target that keeps public pages prerendered while moving organizer and community routes behind the `devcongress.org` origin.
- Documented the staged parity cutover, private Service Binding bridge, Hono route-group extraction, Supabase persistence risks, organizer UI seam, vertical feature order, and rollback requirements in `docs/website-integration/`.
- Made Supabase Postgres the explicit durable system of record for every dynamic organizer/community domain, with Auth for organizer identity, Storage for media, and Durable Objects limited to transient live coordination.
- Audited the live Supabase project read-only, recorded aggregate row/storage baselines, identified live-vs-`main` schema drift and migration-version collision, and mapped every JSON compatibility domain to its relational migration wave.
- Left the proposed platform/repository decisions uncommitted as ADRs until user approval.

## 2026-07-09 — Speaker intake topic dropdown fix

- Replaced the speaker talk intake Topic text field with the shared app dropdown, using the same Frontend, Backend, DevOps, AI/ML, and related topic choices as the public CFP flow.
- Preserved already-prefilled custom topics as selectable current values so existing intake links keep showing their stored topic accurately.
- Summarized long Program abstracts in organizer talk cards by default, with an explicit toggle to review the full submitted abstract without changing stored speaker content.
- Summarized long published talk descriptions on public event and archive pages so detailed speaker submissions do not overwhelm attendee-facing pages.
- Collapsed duplicate Accept and Publish controls on Program talk cards into one primary status action with visible saving and success/error feedback.

## 2026-07-06 — Organizer allowlist pagination fit

- Reworked Organizer Access pagination so the allowlist keeps five row slots without the oversized blank min-height that caused the page scrollbar and empty space on shorter pages.
- Tightened Organizer Access vertical spacing so the five-row allowlist and pagination controls fit the intended desktop viewport more cleanly.

## 2026-07-06 — Speaker intake standalone fix

- Made one-time speaker talk intake links render as standalone forms without the public app navigation, breadcrumbs, feedback launcher, or organizer/community chrome.
- Removed the manual talk-entry form and on/off speaker-form toggle from Legacy Backfill so the page focuses on generated speaker archive links.
- Added a persistent Backfill Link Shelf: newly generated links remain copyable/openable from Legacy Backfill, show active/used/expired status, and can be removed by organizers.
- Disabled expiry-duration options that already have active backfill links, and blocked duplicate active links for the same duration on both the UI and API.
- Blocked CFP opening and direct public CFP submissions for past or non-monthly events, keeping CFP available only for upcoming monthly meetups.
- Paginated the Organizer Access allowlist at five rows per page with a stable page height so long access lists no longer stretch or jump the admin security page.
- Moved selected-speaker slides links into one Proposals shelf: links are still private per speaker, but organizers can generate missing links and copy/open them from one place once speakers are selected.
- Removed the public My Talks/Speaker Desk route and unauthenticated talk lookup/update surface so slide collection now runs through organizer-issued private speaker links.

## 2026-07-05 — Quarterly recap media fix

- Added archive event media to the public recap payload so uploaded meetup photos appear on `/archive/:eventId`, not only on `/events/:slug`.
- Hid the empty Published Talks section for quarterly recap pages when there are no published talks, since quarterly meetups are recap/media-first.
- Added raw `shared_links` support for quarterly meetup recap links, gave organizers a quarterly-only Shared links editor on the event overview page, and seeded the July quarterly recap with the six links shared during the room.
- Routed completed quarterly meetups to Feedback instead of Attendance and hid attendance checklist/access points from quarterly event workspaces for now.
- Replaced the monthly CFP/program checklist with a two-item quarterly meetup checklist: create the event shell, then update it with the G-Meet link from Edem.
- Removed Back to Home navigation from closed/submitted speaker one-off links so the flow ends without sending speakers into the app.
- Pinned local Google organizer sign-in to `http://localhost:5173`, blocking OAuth launches from other local origins so testing ports do not bounce organizers into the deployed console.

## 2026-07-03 — Talk Management workflow split

- Split Talk Management into nested CFP, Proposals, Program, and Legacy Backfill routes under the existing Talks event tab.
- Made `/talks` redirect to the CFP setup step so the permanent CFP-to-program flow is the default path.
- Kept Legacy Backfill separate and explicitly temporary so last-month cleanup no longer competes with the lasting CFP workflow.
- Stabilized switching between Talk Management workflow sections and replaced the nested pills with a wide sliding segmented control.
- Refined expanded proposal details into readable abstract/bio sections with a separate metadata panel for submitted date, email, and GitHub.
- Added per-row selected-speaker slides link generation so organizers can create, copy, and open the confirmation link from the selected speaker list.
- Changed speaker-link copy feedback from a toast to a temporary inline Copied/checkmark button state.

## 2026-07-02 — CFP speaker selection workflow

- Split public CFP interest from confirmed talks so proposals land in a speaker-submissions inbox before organizers select or reject them.
- Added selected-speaker confirmation links that reuse the expiring one-time intake form without confusing them with archive backfill links.
- Stopped requiring public CFP submitters to already be on the approved speaker list.
- Moved CFP open/close controls into Talk Management, kept checklist CFP rows as process visibility, and collapsed the empty Talks page into one combined program empty state.
- Reworked the CFP control panel into a compact status-and-share strip with copy/open actions and grouped state controls.
- Improved the public CFP form with required field validation, red required markers, side-by-side contact/topic fields, searchable custom topics, and word-count limits for abstracts and speaker bios.
- Kept CFP URLs public and shareable after organizers close submissions, showing visitors a polished closed-state message instead of an unavailable form.
- Made the public CFP route standalone by hiding the app navigation/feedback chrome and replacing the plain submitted state with a more polished proposal receipt.
- Added a manual refresh action to the organizer CFP inbox and compressed speaker proposals into single-open list rows with slim accordion detail previews.
- Removed the redundant proposal Details button so the row itself opens the inline proposal detail.
- Changed selected-speaker links into a slides-only flow that creates the confirmed talk from the original CFP proposal, while archive-backfill links keep the full details form.
- Split generated link output so archive-backfill links stay in the archive panel and selected-speaker slides links appear in the CFP inbox context.

## 2026-07-02 — Header reload scrollbar fix

- Hid the primary header nav's internal scrollbar and clipped vertical overflow so organizer reloads no longer flash a black scrollbar thumb beside the mode/sign-out actions.

## 2026-07-02 — Mobile paused-state centering fix

- Vertically centered the paused My Talks and Leaderboard content on normal-height phone screens while keeping short phone screens top-safe.
- Reworked page skeleton loaders into first-viewport previews on mobile so they show useful structure without creating fake loading-page scroll.
- Prevented organizer route skeletons from making the desktop organizer work area scroll while loading, then restored normal scrolling after content loads.

## 2026-07-01 — Organizer mobile ops and route perf

- Added a mobile-only 45-degree coming-soon ribbon to the speaker My Talks form so the paused state remains visible when the compact phone layout hides the larger masthead.
- Centered the admin sign-in card in the mobile viewport instead of pinning it near the top below the app header.
- Gated feedback QR access by event date so future events no longer expose the QR action even when their feedback window is already open.
- Removed the remaining inline success banner from Talk Management so speaker-link generation, copy, manual talk creation, and reminders all use app toasts.
- Added a phone-only organizer ops surface that shows current/next event cards, public/registration/source links, and feedback QR access when feedback is open.
- Blocked full organizer workspaces on phone-width routes while keeping organizer login/auth and feedback QR display available.
- Aligned the mobile app-shell breakpoint with the organizer phone-view breakpoint so community and organizer routes use the same compact header/menu treatment through 767px.
- Added mobile tap-action handling for pressable controls so phone interactions feel immediate without changing desktop behavior.
- Lazy-loaded Vue route components so public visitors and mobile organizers do not download every page workspace in the initial app bundle.
- Reused cached event data for organizer breadcrumbs and fell back to a single-event fetch, avoiding repeated full event-list requests while moving between event workspaces.
- Added follow-up technical-debt notes requiring the `$thumb-first` suite for mobile/header artifact investigation, performance QA, and the structured organizer code-review/audit checklist.

## 2026-07-01 — Talk Management toast fix

- Moved the one-time speaker-link generated confirmation from the full-width inline success banner to the app toast system, keeping the generated link card focused on copy/open actions.
- Moved the speaker-link copied confirmation to the same toast system and kept the copy button label stable so the Talk Management panel does not shift after copying.
- Added `APP_DATA_SOURCE` so local/dev runs default to JSON data and local password auth even when Supabase credentials exist, while the deployed Worker explicitly keeps Supabase enabled.

## 2026-06-30 — Attendance event gate fix

- Kept event attendance CSV import locked until the actual meetup has ended, so next-month events no longer become uploadable just because the previous month reached its last Saturday.
- Applied the same event-completion gate to Attendance Hub rows so future meetup months show as not open and do not expose upload actions early.

## 2026-06-30 — Audit log page polish

- Scoped Supabase organizer OAuth PKCE storage to the current browser tab so parallel organizer sign-in attempts cannot overwrite each other's verifier before callback.
- Removed the redundant open-state badge from Feedback Hub event rows while keeping preview and QR actions as the explicit ways to access forms.
- Routed upcoming-event `Prepare` actions to the event overview instead of the paused quiz page so the Overview tab is highlighted after navigation.
- Increased spacing between event-list primary actions and the destructive Remove control so organizers are less likely to misclick while reviewing events.
- Let organizers disable incomplete milestones on unpublished event checklists while keeping those rows visible and excluded from progress.
- Replaced the audit log filter selects with the shared app dropdown component, removed the actor email search field, and added a grouped-by-email view toggle.
- Kept the audit log filter bar sticky inside the organizer scroll area and paginated recent audit rows into compact pages for dense owner-only activity reviews.
- Kept the audit activity summary and table header sticky under the filter controls while reviewing long owner-only logs.
- Reduced audit-log page height with a smaller page size, compact row spacing, fixed table columns, and truncated summaries so pagination remains visible without horizontal overflow.
- Aligned Feedback Hub event-row actions beside the response metrics on wide screens so the buttons no longer drop beneath the `Attend again` stat.
- Removed the unused Feedback Hub reports side column so event rows get the full card width and their action buttons stay beside the metrics.
- Disabled `View responses` on published event feedback rows with zero responses while leaving Configure and QR actions available where relevant.
- Preserved the selected event-feedback month when drilling into an event's responses, so `Back to Feedback Hub` returns to the same period.
- Reduced the attendance ledger page height with compact rows, truncated cells, and smaller pages so its pagination stays visible in the viewport.
- Moved the feedback form remove action into the Community Link controls and removed the separate rare-action card.
- Removed the duplicate Recent Responses sidebar card from the feedback form setup page because response review already lives in the main responses view.
- Restored the public home Top Regulars card by including attendance regulars in `/api/public/home` and wiring the dashboard to that payload.
- Ranked attendance regulars by check-ins first, then attendance rate, registration count, recency, and name so perfect repeat attendance wins tied check-in counts.
- Removed organizer-only check-in counts and attendance percentages from the public Top Regulars card.
- Added the original Luma source link to the organizer About Page card when an event was imported from Luma.
- Matched the Audit Log skeleton loader to the current sticky filters, activity summary, fixed-column table, and pagination layout.
- Capped and compacted organizer and community skeleton loaders so loading states no longer create their own page scrollbars.

## 2026-06-30 — Attendance upload window fix

- Opened attendance CSV import for same-month events once the specific event has ended, while keeping future current-month events locked.
- Clarified the public archive system-design source action so the prompt deck or source sheet link reads as a clickable action instead of a decorative label.
- Added a data-source health endpoint so local and deployed runtimes can confirm whether Supabase-backed domains share the same project and which remaining domains still use runtime-local JSON.
- Fixed the Feedback Hub monthly response counts to use the same configured event-feedback store as the event detail page, so Supabase attendee submissions are counted in both places.
- Smoothed Feedback Hub state changes with coordinated pane, row, and count transitions so stream switches, period changes, and response-count updates feel less abrupt.

## 2026-06-30 — Speaker talk backfill

- Added an organizer manual talk form for confirmed or past talks, with optional slide links and immediate archive publishing.
- Added public speaker archive form links from Talk Management so organizers can generate month-scoped, expiring, one-time links for speakers to fill the same post-event details form.
- Made the speaker form the default backfill mode and collapsed manual entry behind a toggle, with disabled controls and a short accordion/collapse transition.
- Slowed the manual-entry collapse state and moved the speaker-link validity picker onto the shared app dropdown component.
- Kept the event-admin tab rail sticky while organizer pages scroll, including the mobile fixed-header offset.
- Kept manual talk entry aligned with speaker access by creating the speaker allowlist row when needed.
- Kept the speaker My Talks lookup and event speaker-access management surfaces visually present but disabled with the coming-soon treatment.
- Made the event checklist derive visible milestones from currently available features, hiding paused CFP, speaker-access, talk-material, quiz, and manual event-day-start work while keeping event creation, publishing, system design, completion, attendance, feedback, and archive tasks available.
- Made the `Publish archive` checklist milestone explicitly publish the event to the public site and mark it completed, so published talks from speaker-intake links appear in the public archive without relying on paused workflows.
- Documented the active URL-only slide-link flow and the backfill workflow for pre-app events.

## 2026-06-30 — Quiz creation pause

- Disabled the empty-state quiz creation button in the organizer quiz builder and marked the action with a coming-soon tag while the quiz workflow remains paused.
- Standardized coming-soon labels onto the diagonal yellow corner-ribbon treatment used by paused panels and mastheads.
- Gave paused event tabs such as Speakers and Quiz a disabled visual state instead of active or badge-style treatment.

## 2026-06-30 — Local organizer auth redirects

- Made non-production auth redirects prefer the current localhost request origin over deployed public origins, so local Google sign-in callbacks stay on the dev server instead of jumping to the Pages URL.
- Documented the Supabase redirect allowlist entries needed when local development runs on a non-default port.

## 2026-06-26 — System design prompt links

- Extended the organizer Program outline editor with a one-click monthly system-design scenario row.
- Added outline description and primary resource fields so organizers can save Google Slides prompt decks as structured `system_design` schedule resources.
- Show saved outline descriptions and resource links in the event overview before publishing them to the public meetup page.
- Kept timing ownership in the Program outline by removing the time field from the dedicated System Design artifact editor while preserving existing outline times on save.
- Added a full-width draft generator for public system-design notes so organizers can prefill readable scenario copy from the title, facilitator, and prompt link before replacing it with the actual post-event recap.
- Replaced the generic system-design draft placeholder with a server-backed Google Slides parser that reads public presentation text exports, infers a title, and generates a concrete recap draft from the actual deck content.
- Simplified the dedicated System Design editor by removing the separate prompt-label field and making public/archive scenario titles themselves open the linked prompt deck.
- Tightened shared button disabled states so in-progress actions stop showing hover/press affordances, and locked the System Design editor's sibling actions while draft generation is running.
- Added a proper saved state to the dedicated System Design page so saved scenarios show a clear stored indicator plus explicit edit and remove actions instead of leaving organizers in an always-open form.
- Kept public system-design discovery inside each meetup archive entry: public meetup system-design links now return to the parent archive page, archive search stays event-based, and archive meetup pages show the recap copy plus prompt-deck links inline.
- Synced the dedicated System Design editor back into existing outline slots, so when an event already has a `System Design session` row the scenario title, recap, facilitator, and prompt-deck link now attach to that row instead of creating a duplicate `TBD` system-design entry.
- Sent past-meetup `View recap` CTAs directly to the monthly archive entry and removed the duplicate standalone system-design recap block from the public meetup page so recap content now lives in one place.
- Normalized stale event lifecycle statuses from event dates on server reads, so published meetups that already ended now show up in archive/dashboard flows as `completed` even if an organizer left the stored row on `live` or another earlier phase.
- Gated non-public API routes behind organizer authentication so only `/api/public/meetups*` remains open for unauthenticated website consumption, with auth routes left available for sign-in.
- Added narrow public home and archive APIs, moved the public dashboard/archive pages off `/api/overview`, and reduced public feedback form responses to attendee-safe event, campaign, and talk labels.

## 2026-06-25 — Migration closeout

- Archived the old `Elvis020/devCon-comm` GitHub repository now that `devcongress/events-management` is the active home.
- Confirmed Cloudflare Pages production deployments are still coming from `main`, with the latest listed source commit present in the new repository, while documenting the historical `devcon-comm` Pages project name.
- Updated the contributor setup path from the old local folder name to `events-management` and re-ran the deployed public meetup API verifier against the final Pages URL.

## 2026-06-22 — Migration verification wrap-up

- Switched this checkout's `origin` remote and branch tracking to `devcongress/events-management` now that the new repo is the active home.
- Re-ran the public meetup API contract verifier against `https://events-management.pages.dev` and confirmed the deployed Cloudflare app passes.
- Cleared the remaining Turnstile migration blocker after verifying both the floating feedback bot and the standalone `/feedback` route can submit on the final Pages hostname.

## 2026-06-21 — Cloudflare migration wiring

- Updated repository configuration and docs to point at the new DevCongress Cloudflare Pages and Worker deployment URLs.
- Renamed the Wrangler Worker target from `devcongress-comm-api` to `events-management` and updated the Pages API proxy origin.
- Marked the completed GitHub, Pages, Worker URL, Worker secrets, Supabase Auth, Google OAuth, health-check, auth-mode, Turnstile hostname, and README-link migration tasks in the repository migration checklist.
- Recorded the remaining Turnstile feedback-form blocker: the live `/feedback` widget returns client error `110200` for the compiled site key on the new Pages hostname.
- Renamed the package metadata to `events-management` and restored the public meetup API's cache/CORS headers so the website integration verifier can pass after redeploy.
- Collapsed both the floating feedback bot and the standalone `/feedback` route into a high-contrast receipt-only state after a browser sends feedback or enters the cooldown window.

## 2026-06-21 — Repository migration checklist

- Added a central checklist for moving active development from `Elvis020/devCon-comm` to `devcongress/events-management`, covering GitHub, Cloudflare, Supabase Auth, Google OAuth, Turnstile, docs, and final smoke checks.
- Linked the checklist from the documentation map for integrators and maintainers.

## 2026-06-21 — README documentation gateway

- Shortened the root README into a contributor-friendly entry point that links into the centralized `docs/` folder instead of duplicating detailed product, setup, and feature guidance.
- Kept quick-start commands, key capabilities, documentation tables, technology stack, contribution guidance, security, and license information in the root file.

## 2026-06-20 — Android mobile scroll fix

- Released the mobile app shell from the desktop inner-scroll layout on every route, including organizer/admin pages, so Android Chrome can scroll the document normally.
- Added a coarse-touch fallback so Pixel/Android devices still get document scrolling even when Chrome reports a viewport wider than the small-screen breakpoint.
- Kept the desktop fixed-shell behavior intact while adding a minimum-height guard to the main scroll container.

## 2026-06-20 — Monthly system design sessions

- Added `System design` as a first-class program outline item type so monthly architecture scenarios can sit alongside talks, panels, workshops, and discussion slots.
- Added an organizer System Design tab for each full event workflow, letting organizers maintain the monthly scenario title, facilitator, public recap notes, and prompt link over time.
- Exposed system design rows on public meetup and archive pages so people who missed the in-person event can still read what was discussed and open the original scenario prompt.
- Added a checklist milestone for preparing the monthly system design scenario, with existing checklists backfilled when they are loaded.

## 2026-06-20 — Optional event program outlines

- Added an optional Program outline editor to the organizer event overview so events can store structured time/title/type/lead rows when a run of show exists, while leaving events with no outline unchanged.
- Saved outlines into the existing `event.schedule` field so public meetup schedules and feedback activity drafts can reuse the same structured event flow.
- Added a paste parser for plain text program outlines, including `PROGRAM OUTLINE` headings, final time ranges, `by Speaker`, and `- Speaker` lead formats.
- Updated fresh event feedback campaigns to generate and persist per-activity questions from the saved program outline instead of leaving organizers on the generic default campaign.
- Moved event feedback campaign, question, and submission persistence onto Supabase in deployed environments so Luma-imported Supabase events can create feedback forms without hitting the JSON mock store.

## 2026-06-20 — Pages asset fallback fix

- Updated the Cloudflare Pages worker so stale `/assets/*.js` requests no longer receive `index.html` as `text/html`, preventing strict module MIME failures after a deploy or during organizer sign-in redirects.
- Refreshed the shared admin-session query immediately after local or Google organizer sign-in completes, preventing stale unauthenticated cache state from sending admins back through sign-in a second time.

## 2026-06-20 — Event lifecycle stage details

- Added hover and keyboard-focus detail popovers to the organizer event lifecycle legend so each status explains the stage purpose, expected organizer move, and next action without expanding the page chrome.

## 2026-06-20 — Explicit event series type

- Added an explicit event `series_type` (`monthly`, `quarterly`, or `special`) across the organizer flow so event behavior no longer depends on whether the word `quarterly` appears in the title.
- Updated the Luma import review step to ask organizers which series the event belongs to before import, and threaded that choice into both organizer-side import and public preview payloads.
- Added a simple series-type editor on the organizer event overview page so an imported event can be corrected later without renaming it.
- Replaced the old title-based monthly/quarterly checks in organizer tabs and attendance logic with the new shared field, while keeping a safe fallback for older rows until the Supabase migration is applied.
- Added an organizer feedback QR display page plus a `Show QR` action on live event-feedback rows, so organizers can open a TV-safe screen that attendees can scan directly into the published feedback form.

## 2026-06-20 — Feedback Hub redesign

- Reworked the organizer Feedback Hub around two clear categories: website feedback from the floating widget, and event feedback from monthly, quarterly, or one-off event forms.
- Replaced the heavy yellow route-feedback block with quieter paper-toned panels, restrained metrics, and simpler empty/loading states that match the existing DevCongress palette without dominating the page.
- Made the two feedback category cards the primary entry points, hiding detailed website and event feedback sections until an organizer explicitly opens one.
- Disabled automatic website-feedback inbox fetching on the Feedback Hub; organizers now load or refresh that inbox manually.
- Loosened the event report header layout so the explanatory copy and period/configuration controls no longer crowd each other.
- Removed the redundant selected-month banner from event feedback reports so the event rows start immediately after the period summary.
- Simplified the event report body by showing only active event periods, labeling period buttons by event count instead of response count, and removing aggregate month metrics from the hub so per-event rows carry the work.
- Smoothed event-period switching with a keyed fade/slide transition while letting the report container resize to the selected month.
- Changed the desktop event-period picker to six columns so a complete year stays within two rows.
- Removed the redundant report-level configure action because each event row already links to its own feedback configuration.
- Defaulted event reports to the current month when it exists, and redesigned each event row into a calmer summary with inline status, a compact response stat strip, and cleaner right-aligned actions.
- Trimmed event rows again so the left column stays lighter, the stats own a full desktop strip, and the action sits in a dedicated far-right slot instead of compressing the summary.
- Split event feedback row status tags into their own left-aligned column and muted zero-response counts for draft or unconfigured forms that have not been published.
- Generated event-aware draft questions for the June 2026 feedback campaign, using optional per-session 1-5 ratings for the Fido talks, discussions, and demos instead of the generic default copy.
- Added a final-activity workspace to the event feedback configure screen so organizers can remove skipped sessions, add last-minute activities, generate per-activity rating questions, and preview the draft form before saving.
- Added a standard `Other comments` text question as the final prompt on event feedback forms, with a conservative comment-length cap to stay inside the current Supabase submission limit.
- Reworked public event-feedback question cards so prompts sit fully inside each card as readable sans titles with a two-line cap, giving long talk, demo, and session labels a consistent layout without relying on border text treatment.
- Changed published event-feedback rows to send organizers straight into a dedicated responses workspace, removing the old configure/preview actions once a form is live and replacing the cramped sidebar summary with full submission cards.

## 2026-06-20 — Nav route warmup

- Removed the navbar prefetch path and kept route changes immediate, letting pages swap on-screen first and then show their own skeleton loaders while data resolves.
- Reworked organizer route protection to reuse the cached admin session for in-console navigation, then refresh `/api/auth/session` in the background so organizer nav no longer waits on that request before switching pages.
- Moved the public Events page onto the shared TanStack Query cache so later revisits can reuse the same meetup payload instead of always waiting for a fresh mount-time fetch.
- Added a dedicated audit-log skeleton so every top-level organizer destination now has an on-route loading state instead of a text-only wait message.

## 2026-06-20 — Organizer event removal

- Added a clearer organizer remove flow for event rows, including imported-event labeling plus confirmation copy that makes it obvious an imported Luma event can be removed and re-imported if it came in wrong.
- Fixed organizer event list pagination after a removal so deleting the last row on a page snaps back to a valid page instead of leaving the list on an empty page.
- Made organizer event rows themselves the primary next-step navigation target, so hovering anywhere on a row signals clickability and clicking or pressing Enter/Space opens the event's next organizer page without needing the far-right action text.
- Limited quarterly meetup event tabs to Overview and Feedback so the organizer surface matches the lighter quarterly workflow instead of showing monthly-only sections.
- Reworked Luma import preview so organizers can open the real public meetup page shell before import, while the preview page clearly explains that schedule, speakers, gallery, and recap details can be added later.
- Added an organizer-side About editor on the event overview page so organizers can update the public meetup description copy in place without leaving the control screen.
- Removed the back-link affordance from Luma preview mode so the public preview opens as a clean standalone page in its own tab, without import-flow navigation copy.
- Locked the top Luma URL field and `Preview event` action once a preview is available, so the import flow stays focused on `Preview event page`, `Import event`, or `Clear`.
- Changed Luma import so it creates an organizer-only draft instead of publishing immediately, and added an explicit publish action on the draft event overview that pushes the event into the public community meetup list.
- Updated the shared confirmation dialog so event deletion can show `Removing...` instead of the generic `Working...` while the request is in flight.
- Added lightweight cross-tab refresh for the public Events list so community tabs refetch after organizer-side publish and About-copy updates, without needing a manual sync button.
- Moved the public meetup detail page onto TanStack Query as well, added same-tab refresh signaling for organizer-side publish and About-copy edits, and disabled browser caching on public meetup API reads so description and publish changes appear immediately instead of hanging on stale responses.
- Made imported-event removal final for Luma matches by deleting every Supabase row tied to the same external id or registration URL, and changed Luma import to refuse silent reuse of published matches in favor of an explicit `Remove and re-import` organizer path that creates a fresh draft.
- Simplified the organizer event lifecycle guide into a compact status legend so the event list gets priority and the page no longer spends a full panel explaining the workflow.
- Added compact month and event-type filters to the organizer event table, covering monthly, quarterly, and special events while keeping pagination counts in sync with the filtered rows.
- Refined the shared dropdown treatment with a compact density for table filters, softer menus, lighter trigger borders, and quieter scrollbars.

## 2026-06-19 — Organizer Google sign-in

- Replaced hosted organizer magic-link sign-in with Supabase Google OAuth while keeping the existing app-owned `admin_sessions` cookie model and `admin_memberships` allowlist.
- Changed the organizer login screen to launch Google directly and disabled the hosted `/api/auth/admin/login` magic-link path, while preserving the local shared-password fallback for non-Supabase environments.
- Moved the hosted organizer callback completion fully onto `/api/auth/admin/callback`, and repurposed the old frontend callback route as a safe recovery page for stale magic-link returns.
- Fixed the PKCE callback handoff so the browser keeps the Supabase code verifier across the Google redirect, exchanges the code, then clears the browser Supabase session after the app-owned cookie is created.
- Fixed split-origin Cloudflare callbacks so the API Worker forwards browser-facing OAuth returns to the Pages frontend origin from `PUBLIC_APP_URL` instead of its own Worker origin.
- Reused the organizer session fetched by the route guard so owner-only nav items render immediately for owners, and redirected non-owners away from owner-only organizer routes.
- Relaxed organizer access management so organizers can add or disable other organizers, while owner creation, owner updates, owner disablement, and audit log access remain owner-only.
- Softened the shared skeleton system with quieter paper-tone fills, lower-contrast surfaces, and a slower pulse so loading states feel calm across both light and dark views.
- Changed the shared toast layer to reuse a single app-status toast by default, so follow-up success and error messages replace the current toast instead of stacking multiple alerts.
- Added a router recovery path for OAuth codes that land on the public Site URL and tightened organizer route guards so protected pages re-check the app session instead of trusting prior organizer navigation.
- Updated the auth and deployment docs with Google provider setup requirements, and removed the obsolete email-link flow references.

## 2026-06-17 — Cloudflare organizer auth deploy drift

- Added Cloudflare Worker public origin bindings to `wrangler.toml` so deploys preserve the Pages callback origin used by Supabase organizer magic links.
- Added targeted Worker logging and machine-readable response codes for Supabase OTP send failures so hosted organizer sign-in errors expose the upstream status, code, and redirect origin in Cloudflare logs without leaking secrets.
- Mapped Supabase email-send rate limits to a clearer organizer sign-in message with `429` and `Retry-After` instead of the generic send-link failure.
- Clarified Worker Supabase auth environment docs, including the required anon key and the split between secret keys and public origin bindings.

## 2026-06-17 — Event removal and Luma preview

- Added an organizer event removal flow with a simple reusable confirmation dialog and server-side audit logging for successful deletions.
- Split public Luma event imports into preview and explicit import steps, so organizers can inspect the scraped event shell before it is added.
- Differentiated monthly and quarterly events in the organizer event list while showing the real imported event name instead of a generic meetup label.
- Added a soft anonymous one-response guard for public event feedback forms using per-event browser tokens and server-side token hashes.
- Documented the new Luma preview route and clarified that event APIs can now remove events as an admin mutation.

## 2026-06-17 — Meetup CTA polish

- Updated public meetup CTAs so upcoming meetups use `Register`, past meetups use `View recap`, and action buttons now carry a clearer right-arrow affordance.
- Made the public meetup list CTA destinations match their labels, so registration buttons open the registration URL directly when one exists instead of always routing through the detail page.
- Reworked the meetup detail hero content treatment with a taller cover, bottom-left layout, outlined status pill, app-consistent typography, and clearer metadata contrast.

## 2026-06-17 — Skeleton motion softening

- Added owner-only audit log review at `/organizer-console/audit-log`, backed by Supabase `admin_audit_log` with request context columns and filters for actor, action, and target type.
- Extended server-side audit logging across organizer mutations including logout, Luma imports, event/checklist/media changes, feedback management, attendance CSV import/removal, speaker access, talk review/reminders, and quiz builder changes.
- Reworked shared skeleton loaders to use neutral grayscale surfaces instead of yellow-accented placeholders.
- Replaced the sweeping shimmer with a softer pulse animation and disabled that pulse for reduced-motion users.
- Moved the meetup detail loading state onto the shared skeleton system so it matches the rest of the app.

## 2026-06-16 — Supabase admin auth and organizer allowlist

- Replaced hosted admin sign-in with Supabase email OTP, a token exchange endpoint, and an app-owned HTTP-only admin session cookie, while preserving the shared `ADMIN_PASSWORD` fallback for local development without Supabase auth.
- Added Supabase `admin_memberships`, `admin_sessions`, and `admin_audit_log` tables for organizer email allowlisting, opaque session validation, and security-sensitive action logs.
- Added owner-only organizer email management at `/organizer-console/organizers`, including role assignment and disable access actions.
- Locked the organizer sign-in email field during link-send cooldowns and kept the submitted address visible so valid sign-in attempts cannot be edited mid-countdown.
- Moved hosted organizer magic-link returns onto a dedicated `/organizer-console/auth/callback` route so sign-in completes before the login form can flash its resend countdown state.
- Added cover-image file picking to the organizer create-event form, reusing the shared browser compression flow before the uploaded image is written to Supabase Storage.
- Added shared Zod validation for organizer event creation, disabled the create action until required fields are valid, and marked required fields with red asterisks in the form UI.
- Split public meetup viewing from the archive by adding a dedicated `/events/:slug` meetup detail route, so event cards now open the website-style meetup context while archive pages stay focused on published talks and slide links.
- Reworked meetup detail photo sections from a flat grid into the homepage-style stacked print treatment, including rotating front-photo shuffles and a separate gallery action rail.
- Simplified the organizer access management screen with lighter form chrome, quieter access rows, and plain text role/status treatment.
- Replaced the organizer role picker native select with the app-native dropdown component so the menu styling stays inside the DevCongress UI system.
- Replaced the old shared page loader with route-specific skeleton components across public and organizer pages, plus a dedicated feedback inbox section skeleton where that page has nested loading states.
- Reworked the organizer route-feedback inbox into grouped New, Reviewing, and Resolved sections with quieter shared row styling, compact metadata, expandable long notes, one status dropdown per item, auto-refresh plus focus-refresh behavior with a visible manual refresh control, and a soft-archive `Clear resolved` action that removes closed items from the active inbox without deleting them.
- Fixed shared dropdown closing so archive Topic and Speaker filters cannot remain open together, and tightened the archive filter menu widths/alignment.
- Refactored the attendance overview from event rows into true month buckets, so each month appears once, empty months remain visible, and same-month events render inside that month instead of duplicating the month label.
- Tightened the attendance overview into a narrower monthly ledger with a slimmer vertical stack of visual planning cards for peak month, expected turnout, room-capacity buffer, and CSV coverage.
- Hardened organizer magic-link requests with generic success responses that no longer reveal allowlist membership, added IP/email rate limiting and resend cooldowns, and deduped login toasts so repeated attempts do not stack noisy errors.
- Disabled the Organizer Access add-email action until the email field passes Zod email validation, and mirrored the same validation on the admin organizer API.
- Added DevCongress-branded Supabase confirmation and magic-link email templates with logo, app copy, and production-safe `{{ .ConfirmationURL }}` links.
- Reworked the organizer create-event schedule fields into a compact two-column row and replaced the native browser date inputs with a shared app-themed calendar picker.
- Added free-tier Luma event import for organizers: public Luma event URLs can be pasted from the create-event page, imported into Supabase-backed `community_events`, marked with source metadata, and deduplicated by Luma event id without requiring Luma Plus or an API key.
- Split the organizer create-event screen into an active Luma URL import path and a disabled manual Event Form preview with a coming-soon badge.
- Compressed the disabled manual Event Form preview so the create-event page fits in a desktop viewport, with the coming-soon ribbon rotated across the top-left corner.
- Added a compatibility fallback so public Luma URL import still works before the `external_*` metadata migration is applied, using the registration URL to detect existing imports.
- Aligned meetup schedule type tags into a dedicated column and changed them from pill chips to small-radius labels so rows line up consistently without the capsule look.
- Moved the meetup detail `All meetups` back link below the hero and simplified the about section CTA to match the selected-event structure on `devcongress.org`.
- Replaced the feedback campaign inline saved banner with the shared app toast so successful saves do not push the form layout down.
- Documented the admin auth flow, first-owner bootstrap SQL, local fallback, role model, and deployment security notes in `docs/auth.md`.

## 2026-06-16 — Feedback form gating and iOS admin input fix

- Disabled route-feedback submission until the form has a name, an explicitly selected feedback type, a sufficiently detailed note, and a resolved Turnstile token.
- Moved public route-feedback validation into a shared Zod schema so the floating feedback bot and standalone `/feedback` route enforce the same requirements and reset state consistently.
- Raised the organizer sign-in password input back to the iOS-safe 16px mobile text size so Safari no longer zooms the admin login form on focus.

## 2026-06-16 — TanStack Query cache foundation

- Added `@tanstack/vue-query` with a shared query client so client-side API reads can reuse cached results instead of each view re-fetching in isolation.
- Centralized common `/api/overview`, `/api/feedback/monthly`, and `/api/feedback/inbox` fetchers plus shared response typing in `src/lib/api.ts`.
- Moved the Home and Archive routes onto the shared overview query so those screens can reuse the same cached event/talk payload and avoid duplicate loading logic.
- Moved the organizer Feedback Hub route feedback inbox onto TanStack Query with optimistic status updates and cache invalidation instead of a manual re-fetch loop.
- Replaced the app-shell route-feedback badge sync event with the shared feedback inbox query so the Feedback Hub badge and inbox stay aligned through one cache entry.
- Added optional Cloudflare Turnstile support for the feedback bot and `/feedback`, including server-side Siteverify enforcement when the Worker secret is configured.
- Invalidated shared event and overview queries after organizer event creation plus event-level checklist/media updates so newly created or updated meetups appear immediately instead of waiting for cache expiry.

## 2026-06-15 — Mobile route fit and feedback UX

- Kept the floating feedback bot visible after a successful submission with a "Feedback received" thank-you bubble and happy face state, plus browser-side cooldown and daily caps to discourage repeat spam from the same device.
- Added a server-side route-feedback rate limiter keyed to client network/user-agent context, returning `429` plus retry timing for repeat submissions that bypass the browser cooldown.
- Added an app-wide mobile keyboard dismiss control for focused inputs, textareas, and selects so iOS users can intentionally blur fields without relying on Safari's form accessory behavior.
- Refined mobile keyboard dismissal with tap-outside blur behavior and a smaller 44px edge fallback button so the control no longer blocks active form content.
- Compactly redesigned the mobile archive event detail page, including the detail card, description copy, presentation count, and empty state.
- Restored the floating public feedback bot now that mobile community pages use document scrolling.
- Tightened public mobile typography, cards, header controls, and My Talks placement so phone routes feel less oversized and the speaker email form starts in the first viewport.
- Moved mobile community pages back to normal document scrolling instead of the nested app `<main>` scroller so real phone browsers own visual-viewport and address-bar scroll behavior.
- Locked the app shell to the visual viewport so document/body overscroll no longer creates phantom vertical scrolling after route content ends.
- Tightened the route-stack height contract so short mobile pages fill the app scroll area instead of leaving blank space below their content.
- Replaced the desktop-style mobile nav strip with a compact hamburger header and full-screen mobile menu while preserving accessible 44px+ navigation targets.
- Tightened the full-screen mobile menu with denser navigation rows and a bottom feedback/footer area so the panel no longer ends with unused empty space.
- Compactly fitted the mobile My Talks and empty Leaderboard routes within common small-device heights, with My Talks centered on roomy phones and kept top-safe on short screens.
- Made the mobile route-feedback page center after launcher taps on roomy phones while falling back to top-safe placement when the form is taller than the viewport.
- Simplified the mobile 404 route into a centered recovery card without the desktop suggestion stack, keeping unknown routes non-scrollable on common phone sizes.
- Hard-paused the public leaderboard for phase one so seeded prototype rows and account tools cannot appear from hosted environment drift.
- Reset the internal app scroll container on route changes so feedback opens at the form instead of inheriting scroll position from a previous long page.
- Reduced feedback launcher prominence with route-view interval gating and mobile routing to a standalone `/feedback` page instead of an overlay.
- Added the `/feedback` route to documentation and noted the mobile feedback behavior for community testers.
- Made the header sticky at the top on mobile viewports only, leaving larger layouts non-sticky.
- Hardened organizer sign-in so failed JSON checks no longer leave the button stuck, compacted the mobile sign-in card typography and password field, and kept the mobile topbar fixed/reachable across routes.
- Gated attendance CSV uploads by meetup cycle: current-month uploads stay locked, next-month uploads open from this month’s last Saturday, and locked months show why in the Attendance Hub and event readout.
- Clarified that removing an attendance CSV drops that meetup from aggregate attendance statistics until a replacement is uploaded.
- Replaced the Attendance Hub's locked-month text treatment with a disabled row/action state and compact padlock icon.

## 2026-06-15 — CI badge and workflow

- Added a GitHub Actions CI workflow that runs typecheck, tests, and production build on pushes to `main` and pull requests.
- Split the README badge block into clearer groups and added the real CI workflow badge plus Cloudflare Pages and Worker deployment badges.

## 2026-06-15 — Cloudflare Worker API deploy path

- Added a Cloudflare Worker entrypoint for the Hono API with Wrangler config and a `pnpm deploy:worker` script.
- Added `VITE_API_BASE_URL` support so the Cloudflare Pages frontend can call a separate Worker API origin before same-domain `/api/*` routing exists.
- Added a Cloudflare Pages `_worker.js` `/api/*` proxy and made same-origin API calls the default again so mobile organizer auth can use first-party cookies.
- Added credentialed API CORS support for split Pages/Worker origins, controlled by `PUBLIC_FRONTEND_ORIGIN`.
- Deferred hosted PDF-to-quiz generation behind `ENABLE_PDF_QUIZ_UPLOADS` and removed the PDF parser from the Worker top-level import path so Cloudflare can validate the API bundle.
- Documented the split Cloudflare Pages + Worker deploy steps and clarified that server-only secrets belong on the Worker, not in the Pages frontend environment.

## 2026-06-15 — Open-source documentation foundation

- Added a concise open-source README that explains the product, quick start, documentation map, project status, stack, contribution path, security posture, and license without overcrowding the landing page.
- Added root contribution, security, code-of-conduct, and MIT license files for public collaboration readiness.
- Added structured contributor docs under user guides, technical docs, reference docs, and feature docs so community members, organizers, integrators, and maintainers can enter at the right level of detail.
- Added a technical debt register and linked it from the README and documentation map so open-source contributors can see production-readiness risks without crowding the README.
- Added `VITE_SHOW_ORGANIZER_LINK` so public deployments can hide the Organizer header button without changing route or auth behavior.
- Hardened JSON mock persistence so missing files still behave as empty collections, invalid/non-array JSON fails loudly, and writes replace files through temp-file rename.
- Moved quiz phase advancement out of `GET /api/quiz/state` into explicit `POST /api/quiz/state/advance`, with shared quiz-state helpers and focused tests.
- Added focused tests for mock DB persistence, Luma attendance parsing/summarization, and quiz state advancement/read behavior.

## 2026-06-15 — Browser metadata polish

- Added standard 16px and 32px favicon assets so browser tabs can render the DevCongress icon instead of falling back to the default icon.
- Updated the static and production HTML titles to `DevCongress | Community`.
- Added route-aware document titles so organizer-console routes show `DevCongress | Organizers`.

## 2026-06-15 — Archive header polish

- Removed the event, talk, and year count cards from the public archive masthead.
- Removed the masthead count cards from the public leaderboard and My Talks pages for the same cleaner header treatment.
- Constrained the leaderboard mode-switch underline to the same width as the leaderboard table.
- Replaced the separate leaderboard coming-soon banner with a small angled masthead ribbon.
- Matched the homepage Top Members preview to the same angled coming-soon ribbon treatment.
- Removed the homepage Players coming-soon summary card and moved the Top Members preview higher.
- Removed Praise from the route feedback kind picker, replaced tester-name selection with a typed name plus Anonymous checkbox, and improved route-path contrast.
- Added capped auto-growth, internal textarea overflow, and a character counter to the route feedback textarea so longer notes are easier to write without scrolling the whole feedback panel.
- Hid the feedback launcher while the feedback panel is open so its bubble cannot overlap the submit button.
- Added a Supabase-backed App Feedback Inbox to the organizer Feedback Hub, including route-feedback tagging and admin-only status updates.

## 2026-06-15 — Community events UI polish

- Removed the count tiles from the public Events masthead so the page opens with a simpler archive-style header.

## 2026-06-15 — Supabase community events source

- Added a Supabase `community_events` migration modeled from the current `devcongress.org` Astro meetup schema and seeded it with the existing website meetup YAML content.
- Added a Supabase community-event repository so `/api/events` can read/write Supabase events when configured while preserving JSON fallback during local development.
- Updated `/api/public/meetups*` to prefer Supabase-published community events before falling back to the local JSON event stream.
- Updated fallback public meetup mapping so event photo links flow through as website-compatible `photos[]` instead of substituting the cover image.
- Added `/api/health/supabase/community-events` as a focused readiness check for the new event-source table.
- Extended organizer event creation with website-facing fields and a publish toggle so new rows can be tested through the public meetup endpoint.
- Added organizer event media management for direct photo links and shared gallery/folder links.
- Added Supabase Storage support for organizer-uploaded event covers and selected event photos through a public `meetup-media` bucket.
- Added browser-side image compression before Supabase Storage uploads, targeting 1600px/WebP/2MB while keeping the server-side 5MB validation cap.
- Added `/api/health/supabase/storage` for checking the media bucket before testing uploads.
- Documented the Supabase event-source contract and recorded the decision to make this app the meetup data owner before the Astro website repo consumes it.

## 2026-06-15 — Free-first launch scope

- Marked quiz and leaderboard as phase-one coming-soon features while preserving their route/UI paths for later rollout.
- Kept the homepage leaderboard preview visible but de-emphasized it with coming-soon treatment.
- Kept attendance CSV imports active and added a 2MB file-size policy for Luma exports.
- Reframed speaker slide handling as link-only so the app stores public slide URLs instead of files.
- Revised the hosting recommendation around the reduced phase-one scope: Cloudflare Pages/Worker plus Supabase as target, Render plus Supabase as a temporary bridge, and Durable Objects reserved for future quiz work.

## 2026-06-14 — Cloudflare/Supabase deployment planning

- Added a deployment runbook for the proposed Cloudflare Pages/Workers, Durable Objects, and Supabase production shape.
- Documented the current app blockers before Cloudflare deployment: JSON persistence, Bun-specific serving, local filesystem assumptions, and in-request PDF processing.
- Captured a starter cost posture showing that early testing can begin on free tiers, while public launch should budget for Cloudflare Workers Paid and Supabase Pro.
- Added a free-first deployment posture for a non-funded community group, including upload caps, delayed quiz realtime, and a Firebase cost/fit comparison.

## 2026-06-14 — Organizer attendance analysis

- Added a reusable `ViewSkeleton` loader system with page-shaped variants for dashboards, tables, cards, forms, ledgers, event overview, quiz builder, and quiz entry states.
- Replaced full-page `LOADING...` placeholders across active public and organizer Vue views with layout-preserving skeletons that respect reduced-motion preferences.
- Added contextual breadcrumbs under the app shell navigation for public and organizer routes, including event-level organizer pages, so deep pages have a clear way back without relying only on the top navbar.
- Added restrained breadcrumb hover, press, and current-route motion that respects reduced-motion preferences.
- Added directional organizer event subsection transitions and a gliding active tab indicator so Overview, Talks, Speakers, Attendance, Quiz, and Feedback behave like one continuous tabbed workspace.
- Reworked the organizer event overview into a compact dashboard layout so the overview subsection fits the desktop viewport without requiring page scroll at the target wide layout.
- Refined the organizer event overview workstream UI into a compact operations list with calmer sans-serif numeric stats.
- Added a compact event lifecycle key to the organizer event list with plain-language speaker-submission and program-set stages instead of unexplained CFP/upcoming labels.
- Reworked pagination footers into a shared compact control pattern so page counts read as status text instead of a third button.
- Added a monthly attendance ledger at `[adminBase]/attendance` with import coverage, month-by-month metrics, best-month readouts, and venue-planning guidance.
- Added an organizer-only attendance page at `[adminBase]/events/[eventId]/attendance` for post-event Luma attendance readouts.
- Added a Vue Sonner toast foundation with a globally mounted DevCongress-themed toaster and typed `notify` helper for future view-level usage.
- Added a single-action CSV import control with real file-read and upload progress states for replacing an event's Luma guest export.
- Added a remove-file action for clearing a stored Luma attendance import from an event.
- Added JSON-backed Luma CSV import storage and summary metrics for approved registrations, check-ins, approved no-shows, check-in rate, source breakdowns, and ticket breakdowns.
- Added admin-only Hono routes for monthly attendance insights plus fetching, importing, and removing per-event Luma attendance data.
- Kept the top organizer nav focused on global sections, and moved event-specific navigation back into nested event tabs with Attendance and Feedback included.
- Preserved Attendance Hub and Feedback Hub return context when organizers open event subpages from monthly hub actions, breadcrumbs, tabs, and nested event links.
- Added Attendance to organizer event overview action rows.
- Polished the event overview operations area with consistent ops panels, aligned card tops, fixed metric/action columns, and tighter typography hierarchy.
- Moved app toasts to the bottom-right corner.
- Fixed event sub-section route changes so the event tab strip stays mounted and routed content transitions in a stacked slot instead of collapsing through a loading placeholder.
- Reworked the attendance hub ledger around the selected year, month filters, status filters, and paginated full-width rows so monthly CSV actions stay visible.
- Simplified attendance hub month rows so CSV state, action, and attendance summary read as one compact decision instead of repeated metric cards.
- Added an organizer event checklist with chronological milestones, shared JSON persistence, progress state, and milestone-driven event status updates.
- Reframed the event status dropdown as a manual correction control while the checklist becomes the primary coordination surface for monthly event work.

## 2026-06-13 — Event feedback campaigns

- Added event-scoped feedback campaigns with default post-event questions, local JSON persistence, and Supabase migration support.
- Added organizer feedback management at `[adminBase]/events/[eventId]/feedback` with campaign status, auto-open behavior, question editing, public link copy, and recent response review.
- Added a rare organizer remove action for event feedback forms, backed by `DELETE /api/events/:eventId/feedback-campaign`, so organizers can reset a form while keeping existing responses available for reports.
- Added public community feedback forms at `/feedback/[eventId]` that render campaign questions and submit structured event answers.
- Added Hono routes for feedback campaign management, public campaign lookup, and event feedback submission.
- Added feedback to the event overview and organizer event navigation.
- Time-boxed event feedback so forms auto-open from the event date and close after 3 days by default.
- Added a community archive CTA that appears only while feedback is open, and kept manual `active` campaigns open for testing regardless of the auto window.
- Polished the feedback form UI by replacing native selects with the app dropdown and adding trigger-origin dropdown motion plus question-card enter/hover motion.
- Added restrained info/success design tokens and applied them to secondary status surfaces, archive stats, feedback state chips, and form focus rings.
- Added lighter operational panel/table primitives and applied them to dense organizer event, talk, speaker, and attendance surfaces.
- Reworked the organizer quiz builder and live-host screens with stronger control grouping, option labels, stage contrast, and a dedicated finished-session view.
- Added an organizer Feedback Hub with month-by-month switching, combined monthly response metrics, and event-level form status links.

## 2026-06-13 — DevCongress.org integration notes

- Recorded the decision to align public app surfaces with the `devcongress.org` light theme instead of keeping the dark companion theme.
- Added the initial website palette notes to the design-token usage guidance.
- Added read-only `/api/public/meetups*` endpoints for the `.org` website integration contract.
- Added `pnpm verify:public-api` to validate the read-only meetup API before touching the `devcongress.org` Astro integration.
- Added `docs/public-meetups-api.md` as the local contract note for future website consumption.
- Tightened the public meetup DTO against the current `devcongress.org` Astro meetup schema: offset datetimes, `location.url`, full CTA/archive URLs, non-null speaker images, and draft-event exclusion.
- Added a public `/events` page that lists all website-publishable meetups from `/api/public/meetups`.
- Aligned the public `/events` page with the `devcongress.org` All Meetups layout: listing header, two-column cards, cover images, status badges, photo counts, date/location meta, and meetup CTAs.
- Synced organizer pages to the `.org` light theme across event management, event overview, talks, speakers, quiz builder/live host, login, tabs, and shared number steppers.
- Switched the active design tokens, app shell, feedback UI, and landing page foundation to the `.org` light palette.
- Updated public dynamic routes so archive detail, CFP, and quiz-code pages use the `.org` light palette instead of legacy dark accents.
- Added Inter font assets for the light-theme UI pass.
- Added a shared archive-style community masthead and applied it to Events, Leaderboard, My Talks, and Play while leaving Home distinct.

## 2026-05-30 — Supabase feedback foundation

- Added Supabase JS client configuration with browser anon and server service-role helpers.
- Loaded `.env.local` into the Hono dev server so server routes can access Supabase secrets locally.
- Added environment placeholders for Supabase URL, anon key, and server-only service role key.
- Added a Supabase migration for name-selected tester feedback without Supabase sessions or user auth.
- Added `/api/health/supabase` to verify server-side Supabase connectivity.
- Added a public feedback bot that loads tester names from Supabase and submits route-aware feedback without tester sessions.

## 2026-05-30 — Temporary mode switch

- Added a simple masthead switch for testing between the public community experience and the organizer console.

## 2026-05-30 — Admin overview polish

- Reworked the event overview operations area into a calmer program pulse and compact next-action rail.
- Reduced the stretched metric-card feel so counts, status, and actions scan together on wide screens.
- Replaced remaining native Vue dropdowns with the shared app-themed dropdown component across archive filters, event status, and quiz answer selection.
- Added an app-themed number stepper and replaced native quiz builder number inputs.
- Softened generated quiz question cards with calmer typography, lighter answer rows, and quieter edit/delete controls.
- Fixed admin shell nav highlighting so only the deepest matching event section is marked active.
- Removed redundant event back links from admin event child pages now covered by shell navigation.

## 2026-05-29 — Quieter admin event overview

- Replaced the dominant event lifecycle panel with a compact header status selector.
- Added a calmer organizer overview for talk pipeline, speaker access, quiz state, and event-specific next actions.

## 2026-05-29 — Editorial page scroll fix

- Changed shared editorial pages to fill the available app shell height instead of forcing full viewport height inside the header-offset scroll area.
- Removed the phantom vertical scrollbar on admin pages when content fits the visible area.
- Added contextual admin shell navigation so event routes and the event list expose Overview, Talks, Speakers, Quiz, and Live links for the current/default event.
- Removed duplicate in-page admin event tabs now that event operations live in the admin shell navigation.
- Hid the admin Live nav item unless the selected/default event has a waiting or active quiz session.

## 2026-05-29 — Live quiz nav visibility

- Updated the app header to show the public `Play` navigation item only when `/api/quiz/active` reports a waiting or active quiz session.
- Added periodic quiz availability refresh so the `Play` link can appear during a meetup without reloading the page.
- Removed the redundant "Back to events" link from the admin event detail page because Events is already reachable from the admin navbar.

## 2026-05-29 — Local Navii leaderboard avatars

- Added `@usenavii/core` and a Vue `NaviiAvatar` component so leaderboard avatars render locally as deterministic data URI images.
- Seeded avatars from stable leaderboard identifiers (`user_id`, `device_id`, then nickname/rank fallback) instead of using display names alone.
- Added static 48px mascot avatars to leaderboard rows without enabling repeated avatar animation.

## 2026-05-29 — Motion system pass

- Switched the app motion standard to `$ui-animations` and added shared spring, smooth, and fast motion tokens.
- Replaced active Vue `transition-all` usage with transform/opacity-only motion utilities for press, surface, icon, page, spinner, and quiz answer interactions.
- Removed repeated decorative pulse motion, avoided layout-property transitions, and kept hover movement pointer-gated with reduced-motion fallbacks.

## 2026-05-29 — Landing hero meetup photo

- Replaced the single landing hero image with a three-photo automatic meetup stack.
- Refined the meetup stack into a contact-sheet style zig-zag pile with paper borders, staggered rear prints, external captioning, and transform-only motion.
- Simplified the automatic photo rotation so only the front print shifts to the back before the stack order advances.
- Added a previous meetup photo to the landing hero's "Right now" feature panel.
- Removed the redundant current-event summary from the photo panel so the hero only shows one meetup image.
- Updated the hero photo caption to identify it as the April meetup.
- Renamed the landing leaderboard eyebrow from "Community board" to "Community Kahoot board".

## 2026-05-29 — Configurable organizer route

- Moved organizer-facing Vue routes from the predictable `/admin` prefix to a configurable `VITE_ADMIN_BASE_PATH`, defaulting to `/organizer-console`.
- Updated admin navigation, auth redirects, event tabs, and admin back links to build URLs through the shared route helper.
- Added a catch-all client route so old or unknown paths recover through the branded 404 instead of exposing an admin entry point.

## 2026-06-20 — Always-open event feedback default

- Removed the event-completion gate from event feedback so campaigns can exist and stay reachable before the event ends.
- Updated the public feedback status and submission APIs to create campaigns for any event instead of waiting for completed status.
- Reworded organizer feedback surfaces so they describe always-open draft access instead of an automatic completion window.

## 2026-06-20 — TV-safe feedback QR cleanup

- Simplified the organizer feedback display route by removing the visible URL and campaign-settings actions from the live QR screen.
- Increased the QR code size and widened the display layout so the screen reads better from across a room.
- Kept the unavailable state focused on returning to the feedback hub instead of exposing extra controls on the display surface.

## 2026-05-29 — Branded 404 page

- Added a Vue catch-all route for unknown client paths.
- Added a branded 404 page with the missing path, quick recovery links, and organizer-aware primary navigation.
- Removed the oversized hero glow so the 404 background stays quiet at wide viewport sizes.

## 2026-05-29 — Softer interaction states

- Reworked the app header into a compact app bar with grouped navigation and aligned status/actions.
- Simplified the header into an editorial masthead with plain text navigation and subtle active underlines.
- Removed the public "Community" header label; the masthead now only shows an organizer indicator on admin routes.
- Removed the decorative nav group separator from the public masthead.
- Reworked the public navigation active state from a solid yellow fill to a lighter tinted selection with subtler hover, press, and focus states.
- Reduced the intensity of shared editorial action button hover/active states while preserving the yellow DevCon-Comm accent.
- Removed the nav item hover lift that could clip the selected border inside the horizontal scroller.

## 2026-05-29 — Archive redesign

- Redesigned the public archive from a sparse timeline into event cards with clear titles, descriptions, topic chips, and talk previews.
- Reworked year selection, summary metrics, and filters so desktop and mobile archive browsing are easier to scan.
- Replaced native archive topic/speaker selects with app-themed custom dropdown popovers.
- Removed the redundant "View issue" chip from archive cards because the full card already opens the event.

## 2026-05-29 — Softer admin UI polish

- Reduced hard-edged admin chrome with softer shared panels, controls, tabs, and inputs.
- Removed terminal-style event status decoration from the admin event overview.
- Softened quick action cards and top navigation while keeping the editorial DevCon-Comm identity.
- Simplified the event overview so tabs stay in a consistent position across Overview/Talks/Speakers and the overview no longer repeats navigation as cards.
- Simplified talk review cards into a quieter list with muted metadata and one primary action.
- Redesigned archive event details as a quieter editorial list with restrained slide links and no terminal symbols.
- Added pagination to the public leaderboard table.

## 2026-05-29 — Kahoot-from-paper prototype

- Added an admin-only PDF upload endpoint for quiz sessions that validates PDF type/size, extracts text locally, and appends rule-based draft questions to the existing quiz flow.
- Added Quiz Builder UI for uploading a paper/resource PDF, choosing draft count, viewing generation status, and editing generated questions before opening the lobby.
- Added local PDF extraction dependency and documented the new quiz-generation API surface.

## 2026-05-29 — Community product hardening

- Reframed the Vue landing page as a community hub with CFP/live quiz actions, recent published talks, and top members.
- Added archive search and filters across event text, talk titles, topics, and speakers.
- Improved speaker slide workflow with visible deadlines, upload state, and organizer reminder logging.
- Added local QR-code generation to the live quiz lobby.
- Updated reputation tracking so new quiz participation increments event counts and answers add to user totals.
- Added all-time/monthly leaderboard modes and claimed-profile badges.
- Added same-origin prototype admin cookie auth with `/admin/login`, route redirects, logout, and server-side guards for organizer mutations.
- Added planning/status files for the autonomous community-product pass.

## 2026-05-29 — Stack migration foundation

- Added Satoshi + IBM Plex Mono typography direction and removed the old Lato/JetBrains Mono pairing.
- Introduced editorial UI primitives for page headers, panels, labels, inputs, and actions.
- Made top navigation role-aware and added event-level admin tabs for Overview/Talks/Speakers/Quiz/Live.
- Refined major public/admin surfaces toward a more cohesive editorial tech-conference look.
- Switched package management from npm lockfile to pnpm and added `pnpm-lock.yaml`.
- Added Vue 3 + Vite app shell under `src/` and restored the DEV::CON[] branded landing page with Lato/JetBrains Mono fonts.
- Added Hono API app and Bun production server under `server/` so the UI and `/api/*` run on one same-origin port.
- Ported public Vue routes for archive, event talks, leaderboard, CFP, My Talks, quiz join, and live player gameplay.
- Ported admin Vue routes for event management, event status, talks, speakers, quiz builder, and live quiz controls.
- Added matching Hono endpoints for event CRUD, speaker allowlists, CFP, talks/slides, leaderboard/account tools, quiz sessions/questions, join/state/answer.
- Updated TypeScript, Vite, Tailwind, and docs for the new migration target while keeping the legacy Next implementation as reference.

## 2026-05-01 — Docs sync to current app/api surface

- Updated architecture docs with current public/admin route inventory and complete API route list.
- Updated implementation docs to reflect active route-to-module mappings for CFP, speakers, talks/slides, and quiz workflows.
- Corrected API contract examples to current snake_case payloads (`/api/cfp`, `/api/quiz/join`, `/api/quiz/answer`).
- Added missing major endpoint coverage in docs: speaker management endpoints, quiz question `PATCH`/`DELETE`/`reorder`, and `/api/talks/[talkId]/upload`.

## 2026-03-23 — Initial index

- First scan of codebase; generated all 5 docs
- Project: DevCon-Comm (Next.js 14, JSON mock DB, quiz system)

---

_Future entries go above this line._

## 2026-08-09 — Owned flyer short links

- Added opaque, DevCongress-owned short links for open monthly CFPs, event registration, and Annual Conference CFPs.
- Added the owner-only Audit Log → Short links operational view with creation, copy, visit totals, last-use time, and revocation.
- Isolated public redirects in a small `go.devcongress.org` Worker with a private EMS resolver boundary; arbitrary destinations and private bearer links are not supported.

## 2026-08-12 — Amendment decision enum fix

- Fixed approved-event change requests failing during the durable email insert because PostgreSQL treated the approval/rejection `CASE` result as text instead of the email-kind enum.
- Applied the explicit enum conversion to the shared decision path so both approving and rejecting amendments can commit atomically.

### 2026-10-21 — Complete-test checkout review safeguards

- Require preview-bound human verification and durable IP, recipient, and shared quotas before creating test holds.
- Render test-specific email wording and visibly labeled, scannable test QR PNGs; organizer amounts distinguish simulation from real charges.
- Block public lifecycle activation until separately authorized test-data cleanup; test holds require the internal lifecycle under the same edition lock. The user applied the reviewed migrations separately; test-data cleanup remains separately authorized.

### 2026-10-21 — Isolated preview delivery and deployed CSP diagnosis

- Verified the applied complete-test migration against the live catalog and uploaded versioned EMS/website previews without changing active production versions.
- Fixed the feature website CSP to allow its exact EMS preview backend only in the explicit test build; checkout now opens Paystack TEST mode.
- Added the user-applied preview-only email leasing migration so the older queued badge message remains untouched; the new functions isolate every lease and terminal update by approved test provenance and preview origin.
- A separate minute-based preview relay invokes only test-scoped delivery endpoints. Full-flow acceptance remains with the user; successful payment and new email delivery are not yet claimed.

## 2026-10-24 — Preview checkout testing allowance

- Increased complete-test checkout limits to 20 attempts per five minutes, 50 per recipient/day, 100 per IP/day and 500 shared/day. Live checkout limits are unchanged.

## 2026-10-24 — Preview checkout failure guidance

- Distinguish unapproved buyer and gift-recipient emails with directions to the relevant checkout step.
- Report reservation/storage failures separately with HTTP 503 instead of blaming tester approval.
- Verified 20 focused checkout tests and ESLint. Preview-only route; no migration or production deployment.
