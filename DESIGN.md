---
name: DevCongress EMS
description: A calm operations console sharing the DevCongress website typography and navigation.
colors:
  accent: "#E8117F"
  selected: "#F5E642"
  canvas: "#F5F2E8"
  paper: "#FFFFFF"
  warm: "#FEFCE8"
  ink: "#111111"
  subtle: "#555555"
  border: "#E0DDD4"
typography:
  display:
    fontFamily: "Bricolage Grotesque Variable, system-ui, sans-serif"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Source Sans 3 Variable, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0px"
rounded:
  control: "6px"
  panel: "8px"
spacing:
  small: "8px"
  medium: "16px"
  large: "24px"
components:
  dropdown:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "50px"
  navbar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    height: "69px"
---

# EMS Design System

## Overview

The console is calm, capable, and direct, as defined in `PRODUCT.md`. Use the
cream canvas, paper panels, restrained borders, and compact operational layouts.
The public website's main branch supplies typography and navbar styling; EMS owns
its destinations and permissions. Runtime tokens live in `src/styles.css`,
`tailwind.config.ts`, and `lib/design-system.ts`. Update this document alongside
deliberate token changes. Reuse components before inventing another pattern.

## Colors

Pink identifies active navigation and focus. Yellow marks selected options and
existing primary actions. Cream separates the canvas from paper work surfaces;
warm paper provides contextual emphasis. Ink carries primary text and subtle gray
supporting text. Preserve existing semantic success, information, and error colors.

## Typography

Use self-hosted Source Sans 3 for body text, forms, navigation, and labels, and
Bricolage Grotesque with optical sizing for headings. Preserve mixed-case navbar
labels. Semantic code uses the separate IBM Plex Mono code token; ordinary UI
text must not inherit a monospace face. On phones, native editable fields remain
at least 16px to avoid focus zoom. Long labels must not widen the page.

## Elevation

Panels primarily use borders and surface contrast. Dropdowns use the existing
soft floating shadow. Preserve shared stacking tokens: the application header sits
above event tabs and below application dialogs. Sticky regions reuse the measured
header offset, including the safe-area inset.

## Components

**Conference access:** Group sub-tabs in expandable major sections with enabled and limited counts. Use one full-row 44px-target switch per sub-tab with a dark pink accent for enabled and limited states, keep off neutral, show available provenance, and explain that changes save immediately.

**Application navigation:** At widths above 960px, keep the horizontal navbar and
place destinations that do not fit in an anchored More disclosure. Measure the
permission-filtered labels after fonts settle; retain their order and highlight
More when it contains the current section. Reserve the full-width menu for
viewports at or below 960px. Preserve keyboard focus when resizing moves a link.
Sign out is a quiet secondary control with a thin warm-gray border, 6px corners,
a cap-height exit icon, and a white hover surface without positional movement.
Keep its 44px target and focus outline.

**Session recovery:** On desktop, center a paper dialog over the private workspace’s blurred layout. On phones, use a bottom sheet with safe-area spacing. Keep private records out of the backdrop. Use a filled pink primary button and a quiet, filled **Sign out** button, each with an icon and a label. Both are borderless at rest and on hover; keyboard focus stays visible. An expired session offers **Sign in again**; a temporary session-check failure offers **Try again**.

**Button hover:** Keep the button's role stable on fine-pointer hover. Pink primary actions retain white text and darken modestly; neutral secondary actions retain dark text and gain a soft cream background. Preserve meaningful yellow and destructive variants. Keep borders stable, omit extra inset outlines and upward movement on ordinary actions, and leave disabled controls unchanged. Text-like actions use text cues such as an underline without a surrounding box. Keyboard focus remains clearly visible in pink. Form fields, dropdown triggers and options retain their own control styles. In Programme, underline only the description and resource disclosure label. Keep the preview plain and preserve keyboard focus.

**Forms:** Use `AppDropdown.vue` for single choice and `AppMultiSelectDropdown.vue`
for multiple choice, including loading fixtures. Native select menus are
prohibited. Default fields are 50px high; compact and slim variants support dense
toolbars. Coarse-pointer dropdown triggers and options are at least 44px high.
Use teleported menus inside clipped containers. Preserve shared keyboard
navigation, labels, focus return, disabled behavior, and viewport positioning.

**Sibling navigation:** Use `WorkspaceSectionNav.vue`, as in Ticketing and
Registration. Store selection in URL query state so direct links and browser Back
restore it. Preserve the workspace across query changes so drafts survive; close
inactive overlays without clearing forms. On phones, use the labelled
`MobileSectionPicker.vue` for long lists or when a short row cannot fit. Keep two
or three short tabs visible when they fit; subsection navigation must not require
horizontal scrolling. Reuse `AppDropdown.vue` for selection, keyboard behavior,
and teleported menu placement. Desktop links retain their underline row and are
at least 44px wide and 46px high.

**Underline rows:** Reuse `src/styles/underline-section-nav.css` for workspace,
Annual Conference, event Registration, and Audit Log underline navigation. Align
labels near the divider with 5px bottom padding and a single 2px pink active
indicator on that divider. Keep the full 46px target above the label; do not add
another active border or turn segmented controls into underline tabs.

**Parents:** Use `OrganizerBreadcrumbs.vue`. Resolve labels from cached records
without extra reads; use neutral fallbacks while names load. Only the current
leaf has current-page semantics. On phones, keep a compact trail through the
current subsection, such as Overview, Speakers, Participation. Parents remain
tappable and retain the conference year; the current leaf is plain text. Wrap
the trail at narrow widths instead of requiring horizontal scrolling. Pair it
with the aligned phone workspace header. Center linked and current text on the
same line while preserving touch targets, wrapping, and desktop truncation.

**Programme outline:** Present and edit the conference schedule in one unified high-level table (`Time`, `Main Hall`, `Room 2`, `Room 3`) so organizers see how the programme looks as they edit. A session in Main Hall and Room 2 occupies one cell across both columns and one labelled entry on phones. Room 3 stays available for a simultaneous session. Span `All rooms` breaks, transitions, and plenaries across all three room columns; display `—` in empty room cells at rest and reveal `+ Room 2` / `+ Room 3` on hover or focus in edit mode; stack slots cleanly on phones without horizontal overflow. Keep the drag handle and move arrows together in the time column. Reordering moves the entire time slot, including parallel sessions, and preserves the entered times. Keep room span controls in the same column; edit session speaker, title, and type inline inside each cell; disclose speaker proposals, descriptions, and resources in an anchored details panel on demand; and offer schedule table paste from Google Docs or Sheets. During the initial load, retain the programme heading and show a skeleton with the populated schedule’s time, room and session fields. On desktop, pin the four column labels immediately below the programme heading while the table scrolls. Keep the programme heading and top editing controls (`Add row`, `Save outline`, `Cancel`) sticky beneath conference navigation on desktop and at the top of the phone scroll region. Keep whole-slot removal in the time column and individual session removal in the room cell. Confirm whole-slot removal with its time and session count in a desktop dialog or phone bottom sheet; destructive actions use the shared destructive color token.

Both outline editors show an inline status near the heading so organizers can tell when their work is saved on this device, restored, or confirmed by the server. When a newer event outline conflicts with a draft, keep the draft visible while the organizer reviews the saved version and chooses which edits to keep.

**Attendance counter:** Place the independent counter on the 2026 Registration
summary as one compact row. Keep the total and starting-count/net-purchases
breakdown legible at phone widths. Owners reveal the inline starting-count field
with a quiet Edit action; keep the total visible while editing.

**Conference scrolling:** On desktop, breadcrumbs stay at the top of the main
scroll container. The conference header sticks beneath their measured height.
The work-plan phase controls sit below both breadcrumbs and the conference
header at their full measured height; board column headings sit below those
controls. On pages with subsection navigation, only breadcrumbs remain sticky;
expanded edition forms scroll normally.
The Speakers workspace keeps its call heading, actions, logistics deadline, and
subsection navigation sticky beneath the breadcrumbs on desktop and the app
header on phones. On very short or narrow screens, place the call controls and
deadline in a keyboard-accessible disclosure so content remains visible.
Proposals, Participation, and Delivery use a single thin neutral border, flat
row dividers, and the shared pagination controls at six entries per page.

**Ticketing and Guests:** Keep Ticketing section navigation sticky below the breadcrumbs on desktop and below the app header on phones; the conference navigation and Ticketing heading scroll away. Use a compact neutral Add tickets action for complimentary admissions. Use yellow for the selected order or guest-status filter and pink for keyboard focus. The pre-event check-in notice is compact and shows the conference date in Accra time; a missing or invalid date has a clear unavailable state.

**Phones:** Keep Ticketing on its existing responsive route. Its Mobile Conference
entry follows existing role/capability rules. Orders use cards below the desktop
table breakpoint and the same Paid orders, Checkout attempts, and Test orders
filters at each size. Show when an unpaid checkout started; attendance belongs
in Registration. Forms stack, drawer Close controls remain visible, safe areas
are respected, and scrolling stays in the intended region.

At phone widths, prioritize the current task over persistent setup controls.
`OrganizerPhoneShell.vue` supplies a single aligned header and a small bottom
navigation for conference destinations and organizer tools. Use one footer menu:
More opens a bottom drawer containing remaining permitted destinations, edition
selection, edition creation, and sign out. Use aligned slate icons for each drawer
action and a distinct Sign out button at the bottom. On phones, Ticketing keeps
the shell heading and section picker without repeating its desktop hero. When sign out is the only extra action,
show it directly in the footer. Keep at most four destination links plus More;
move additional destinations into the drawer without duplicating visible links.
Intersect conference capabilities with existing role restrictions; navigation
does not grant access. Keep existing route components and query-state keys so
section changes do not discard drafts. Use a local section picker when needed,
while expanded call controls scroll with the page. Put advanced task filters and saved
volunteer email copy behind labeled disclosures that retain their values.
Programme editing opens one session at a time on phones and keeps the other
session drafts intact.

Use labeled lists for speaker delivery, team access, attendance records, and
contextual event activity instead of horizontally scrolling desktop tables.
Owner Audit Log records use labelled phone cards with their existing actions;
Present forms uses a single-column choice and preview layout.
Retain useful status, counts, dates, and permission-gated actions in each row.
Phone email previews use a recipient picker and position count, with a viewport
height layout and safe-area spacing. Body and control text must remain readable;
do not force every phone action to full width or shrink labels to fit desktop
groups. Size primary actions to their context.

**Pagination:** Use `AppPagination.vue` for paginated lists and tables. Supply the real total when available; for offset APIs without a total, use its next-page mode without inferring a last page. Preserve each list’s page size and loading state.

**Loading:** Resolve by the stable section ID in `src/boneyard/sections/`. Match
the loaded layout, role, tab, and container. Reuse loaded presentation components
or styles for complex shapes. Synthetic fixtures remain inert. Page previews fit
available viewport space; loaded content stays visible on background refresh.
Nested panels below the fold use an explicit capped preview when needed so their
skeleton content remains visible when scrolled to; zero overflow alone is not a
successful loading state.
Capture list cards and table cells through their children so labels, values, and
actions remain distinct. Verify visible field bones rather than accepting a
single solid block with the correct outer dimensions.
Completed captures require an explicit refresh to replace them.
For a phone-only layout change, refresh the named sections with
`pnpm skeletons:capture --refresh --phone-only <section IDs>`. This replaces only
existing phone breakpoint snapshots and preserves desktop captures. Verify the
field spacing at phone widths, including content below the fold.

**Motion:** Follow `AGENTS.md`: use opacity and transform only when useful, exact
transition properties, and reduced-motion support. Query section changes must not
trigger full-page route entrances.

## Do's and Don'ts

- Do reuse shared tokens and controls and verify both phone and desktop layouts.
- Do preserve visible keyboard focus, meaningful parent links, and readable labels.
- Don't use generic SaaS dashboard tropes with oversized KPI tiles, decorative
  gradients, and fake “insight” language.
- Don't make cluttered admin tools that force organizers to scan dense tables
  before they understand the next step.
- Don't add fancy overlay-heavy UI that hides the core record or makes response
  review feel theatrical instead of useful.
- Don't introduce marketing-style surfaces inside the organizer console.
- Don't replace a source-specific loading layout with generic placeholder lines.
