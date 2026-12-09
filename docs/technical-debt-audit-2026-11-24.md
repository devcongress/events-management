# Technical Debt Audit — 2026-11-24

Snapshot of verified technical debt in `events-management` on `main` (`1a6af10`). This complements the ongoing register in [technical-debt.md](./reference/technical-debt.md) and updates measurements from the earlier [architecture-audit-2026-09-07.md](./architecture-audit-2026-09-07.md).

## Baseline Checks Observed

- `pnpm typecheck`: passed (`vue-tsc --noEmit && tsc -p scripts/tsconfig.migration-gate.json`)
- `pnpm lint`: passed (`eslint . --max-warnings 0`)
- `pnpm verify:migrations:offline`: passed (`168 files; 76 explicitly verified contracts`, `92 historical files are hash-inventoried, NOT fully verified`)
- `pnpm build`: passed (`vue-tsc --noEmit && vite build`), emitting a `> 500 kB` chunk warning for `BoneyardPageSkeleton` (`670.53 kB` / `151.80 kB` gzip)
- `pnpm test` (excluding `.codex/**` and `output/**`): `357/366` files passed (`2,387/2,399` tests); the 9 failures under sandboxed parallel execution were `scripts/vite-asset-import.test.ts` (sandbox `EPERM` connecting to localhost) and 8 `server/*` suites timing out at `5000ms` during concurrent `await import('./app')` calls (`server/event-submissions.test.ts` passed `30/30` in `1.86s` when run in isolation).

---

## High Impact / Active Friction

### 1. Vitest configuration does not ignore `.codex/**` or `output/**`

- **Evidence:** [eslint.config.js](../eslint.config.js#L21-L32) ignores `.codex/**`, whereas [vitest.config.ts](../vitest.config.ts#L8-L9) only excludes `**/node_modules/**`, `**/dist/**`, and `tools/scenario-atlas/engine/database.bun.test.ts`.
- **Impact:** Running `pnpm test` locally when `.codex/worktrees/` or `output/` artifacts exist discovers **1,092** test files instead of the **366** repository test files (`src/`, `server/`, `lib/`, `scripts/`), executing stale worktree tests and report artifacts.
- **Suggested direction:** Add `**/.codex/**` and `output/**` (or scope `include`) in `vitest.config.ts`.

### 2. `server/app.ts` has regrown into a 13,309-line monolith

- **Evidence:** After the `2026-09-07` extraction reduced `server/app.ts` from `12,453` to `11,627` lines, [server/app.ts](../server/app.ts) is now **13,309 lines**, with **148 imports** and **190 inline `app.<method>` routes** (including 49 under `/api/events/:eventId`, 19 under `/api/annual-conference/:year`, 13 under `/api/quiz/*`, 17 event-submission routes, and 11 auth/organizer routes).
- **Related growth:** Several extracted route files are also large: [volunteer-follow-up.ts](../server/routes/volunteer-follow-up.ts) (`1,851` lines), [annual-conference-speakers.ts](../server/routes/annual-conference-speakers.ts) (`1,145` lines), and [annual-conference-ticketing.ts](../server/routes/annual-conference-ticketing.ts) (`1,003` lines).
- **Impact:** Beyond review friction, concurrent Vitest suites that run `vi.resetModules()` + `await import('./app')` contend heavily on module evaluation and hit the `5000ms` test timeout.
- **Suggested direction:** Continue the extraction sequence in [architecture-audit-2026-09-07.md](./architecture-audit-2026-09-07.md) (remaining Annual Conference routes, quiz runtime routes, event-submission transport handlers, feedback, and core event/archive/attendance routes) so tests can mount domain routers directly.

### 3. Compatibility JSON documents (`app_json_documents`) still back core domains

- **Evidence:** [lib/mock-db/index.ts](../lib/mock-db/index.ts#L8-L15) (`SHARED_DOCUMENT_FILES`) still persists `event-attendance-imports`, `event-checklists`, `speakers`, `talks`, `users`, and `volunteer-applications` as whole-array JSON documents via `replace_app_json_document` CAS RPC and retains local filesystem fallback (`readDataFile` / `writeDataFile`). [server/app.ts](../server/app.ts#L4283) also queries `.from('app_json_documents')` directly.
- **Impact:** Coarse whole-array document locking/rewrites remain slower and more conflict-prone than normalized relational tables.
- **Suggested direction:** Migrate the remaining `SHARED_DOCUMENT_FILES` domains to relational Supabase tables and retire `app_json_documents` once writers are switched over.

---

## Medium Impact / Maintainability & Bundle Debt

### 4. Oversized Vue SFCs, root shell, API client, and global stylesheet

- **Large multi-workflow views & panels:**
  - [AdminMobileAnnualConferenceView.vue](../src/views/admin/AdminMobileAnnualConferenceView.vue): `3,246` lines (`988` script / `~898` template / `1,360` style)
  - [VolunteerFollowUpPanel.vue](../src/components/VolunteerFollowUpPanel.vue): `2,986` lines (`813` script / `~870` template / `1,303` style)
  - [AdminAuditLogView.vue](../src/views/admin/AdminAuditLogView.vue): `2,810` lines (`606` script / `~823` template / `1,381` style)
  - [AdminRegistrationsView.vue](../src/views/admin/AdminRegistrationsView.vue): `2,261` lines (`1,118` script)
  - [AdminTalksView.vue](../src/views/admin/AdminTalksView.vue): `2,055` lines (`1,268` script)
  - [AdminEventView.vue](../src/views/admin/AdminEventView.vue): `1,828` lines (`1,219` script)
  - [AdminOrganizersView.vue](../src/views/admin/AdminOrganizersView.vue): `1,411` lines (`732` script)
- **Root shell & transport surface growth:**
  - [App.vue](../src/App.vue) grew from `937` lines (`2026-09-07`) to **1,715 lines** (`1,408` script lines).
  - [api.ts](../src/lib/api.ts) grew from `1,222` lines to **1,408 lines**.
- **Global stylesheet sprawl:**
  - [styles.css](../src/styles.css) is **9,888 lines** (`270K` compiled CSS) and contains **198 `!important` declarations** (`236` across `src/`).
- **Suggested direction:** Split [api.ts](../src/lib/api.ts) by domain behind a compatibility barrel, extract panel components from the largest admin views and session/viewport controllers from `App.vue`, and modularize `styles.css` to eliminate specificity wars (`!important`).

### 5. Large `BoneyardPageSkeleton` bundle chunk & embedded base64 assets

- **Evidence:** `vite build` outputs `BoneyardPageSkeleton` at **670.53 kB** (`655K` on disk, `151.80 kB` gzip), triggering Vite's `> 500 kB` chunk-size warning. [BoneyardPageSkeleton.vue](../src/components/ui/BoneyardPageSkeleton.vue) eagerly bundles [general.ts](../src/boneyard/sections/general.ts) (`2,684` lines), [conference.ts](../src/boneyard/sections/conference.ts) (`2,360` lines), and all `105` `src/bones/*.bones.json` fixtures into one chunk via `@/src/bones/registry`.
- **Server asset bloat:** [conference-ticket-assets.ts](../server/assets/conference-ticket-assets.ts) embeds a `257K` base64 PNG directly in TypeScript source.
- **Suggested direction:** Lazy-load `bones/*.bones.json` fixtures and section metadata per route/skeleton ID instead of eagerly importing all 105 fixtures in `BoneyardPageSkeleton`.

### 6. Inconsistent client data fetching (`useQuery` vs `onMounted` + raw `fetch`)

- **Evidence:** **24** admin views use `useQuery`, while **17** do not (including `AdminAttendanceView.vue`, `AdminAttendanceOverviewView.vue`, `AdminFeedbackView.vue`, `AdminSpeakersView.vue`, `AdminCommunityEventView.vue`, and `AdminEventView.vue` which still use `onMounted` loaders or manual `protectedFetch` calls).
- **Components bypassing the typed API layer:** Raw `fetch(...)` calls remain in [SystemDesignLearningRoomPanel.vue](../src/components/SystemDesignLearningRoomPanel.vue), [SpeakerMaterialsUpload.vue](../src/components/SpeakerMaterialsUpload.vue), [SpeakerMaterialsOrganizer.vue](../src/components/SpeakerMaterialsOrganizer.vue), [SpeakerBadgeEditor.vue](../src/components/SpeakerBadgeEditor.vue), [SpeakerHeadshotEditor.vue](../src/components/SpeakerHeadshotEditor.vue), [SpeakerBlastPanel.vue](../src/components/SpeakerBlastPanel.vue), [AnnualConferencePaymentModeSettings.vue](../src/components/AnnualConferencePaymentModeSettings.vue), [AnnualConferenceSpeakerDrawer.vue](../src/components/AnnualConferenceSpeakerDrawer.vue), and [AdminAccessRequestView.vue](../src/views/admin/AdminAccessRequestView.vue).
- **Suggested direction:** Consolidate remaining admin reads/mutations onto `src/lib/api.ts` + `@tanstack/vue-query` `queryKeys` and cache updates.

### 7. GET handlers with write side-effects

- **Evidence:** `GET /api/events/:eventId/feedback-campaign` in [server/app.ts](../server/app.ts#L4855) still invokes `getOrCreateFeedbackCampaignStore` on read. (Note: `GET /api/feedback/monthly` at [server/app.ts](../server/app.ts#L4713) has already been updated to bulk-fetch via `getSupabaseFeedbackHubData`.)
- **Suggested direction:** Create default campaigns on event creation or return computed defaults on `GET` without persisting.

### 8. Untyped Supabase client casts (`as any`)

- **Evidence:** `getSupabaseAdminClient(c) as any` appears 8 times across [event-slack-announcements.ts](../lib/supabase/event-slack-announcements.ts#L80) (4 casts) and [event-page-monitors.ts](../lib/supabase/event-page-monitors.ts#L84) (4 casts).
- **Suggested direction:** Regenerate/update `types/supabase.ts` for those tables and remove the `as any` casts.

### 9. Partial contract coverage on legacy SQL migrations

- **Evidence:** `pnpm verify:migrations:offline` reports `168 files; 76 explicitly verified contracts` and `92 historical files are hash-inventoried, NOT fully verified`.
- **Suggested direction:** Backfill explicit verification contracts for high-value historical schema tables as domains are touched.

---

## Low Impact / Cleanup & Hygiene

### 10. Legacy Next.js/React code, unreferenced Vue components, and root scratch files

- **Legacy Next.js/React:** **38 files** remain under `app/`, `components/`, and `hooks/` alongside `next.config.mjs`. They are excluded in `tsconfig.json` and `eslint.config.js` and have zero imports from `src/`, `server/`, or `lib/`.
- **Unreferenced Vue components:** [FeedbackBot.vue](../src/components/FeedbackBot.vue) (retained for compatibility per `docs/implementation.md`), [Devcon26IdentityCard.vue](../src/components/Devcon26IdentityCard.vue), and [AppNumberStepper.vue](../src/components/AppNumberStepper.vue) have no active callers in `src/router.ts` or active views.
- **Root-level clutter:** Historical delivery/planning files (`notes.md`, `task_plan.md`, `architecture-delivery.md`, `feature-completion-summary.md`, `follow-up-delivery.md`, `hardening-delivery.md`, `speaker-call-delivery.md`, `prototypes/`, `artifacts/`) live alongside active documentation.

### 11. Per-render `Intl.DateTimeFormat` and `.toLocaleString()` allocations

- **Evidence:** Numerous admin views and components instantiate fresh `Intl.DateTimeFormat` objects or call `.toLocaleString()` inside row/helper functions on every render (e.g., `AdminAnnualConferenceView.vue`, `AdminEventsView.vue`, `AdminEventView.vue`, `AdminAuditLogView.vue`, `AdminMobileAnnualConferenceView.vue`).
- **Suggested direction:** Centralize hoisted module-level formatters in a shared date-formatting utility.

### 12. Deferred form polish backlog

- **Evidence:** [form-polish-backlog.md](./form-polish-backlog.md) tracks deferred accessibility and form consistency improvements (e.g., `#aaa79f` border contrast at `~2.40:1`, fieldset legends in public feedback, opt-in dropdown viewport clamping). Native `<select>` adoption is clean (`0` occurrences in `src/views` and `src/components`).
