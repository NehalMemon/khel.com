# Khel.com Partner / Owner Portal — Comprehensive Audit Report

- **Audit Date:** 2026-12-30
- **Branch Audited:** `staging`
- **Code Audit Scope:** `frontend/src/**`, `supabase/functions/**`, `supabase/migrations/**`, `supabase/config.toml`
- **Live Browser Audit Status:** **BLOCKED** — `chrome_devtools` timed out after 60s waiting for remote debugging approval (`mcp_chrome_devtools_list_pages: context deadline exceeded`). Per troubleshooting rules, the call was not retried so no duplicate prompts were opened. Enable remote debugging at `chrome://inspect/#remote-debugging`, approve the **Allow remote debugging?** dialog in Chrome, and re-run the browser pass to populate live console/network captures below.
- **Files Modified During Audit:** **None** (only this report, `audit_docs/OWNER_PORTAL_AUDIT.md`, was created).

---

## Executive Summary

| # | Feature Area | Status | Overall Severity | Top Risk |
|---|---|---|---|---|
| 1 | Multi-Branch Onboarding & Switching | `Working with Issues` | **High** | Local-only branch creation (`localStorage`) + 3-way publish readiness contradiction (overnight preset rejected by DB trigger) |
| 2 | Rooms, Units & Visual Layouts | `Working with Issues` | **High** | "Duplicate Room" renders for individual units; failed layout save silently clears unsaved state; missing `Occupied / Total Operational` counts |
| 3 | Pricing & Rules Engine | `Working with Issues` | **Critical** | Templates/stock/max-per-booking are `localStorage`-only; `%` discounts render as `-Rs`; effective price ignores schedule windows |
| 4 | Active Walk-Ins & Session Operations | `Working with Issues` | **Critical** | Walk-in occupancy is 100% `localStorage`-only; non-owner staff see zero bookings on `/partner/dashboard/bookings` |
| 5 | Live Venue Feed | `Working with Issues` | **Critical** | `sign-cloudinary-upload` has `verify_jwt = false` + zero auth + `folder` parameter injection; `scheduledForInput` render crash risk; modal errors hidden behind dialogs |
| 6 | Venue Reviews Inbox | `Working with Issues` | **High** | No verified-play guard (contradicts UI copy; owners can review their own venue); missing `Unreplied` filter; `Edit Reply` shown to non-authors |
| 7 | Error Handling, Auth & UI Standards | `Working with Issues` | **Critical** | `verify_jwt = false` across all 5 Edge Functions; legacy partner pages bypass `ErrorAlert`/`normalizeError`; mis-keyed `localStorage` staff branch scopes |

### Repo-Wide Structural Blocker
`supabase/migrations/20261229135048_partner_operational_persistence.sql` is **empty (0 bytes)**. Consequently, critical operational state—local branches, `areaLabel`s, brand profile, staff branch access scopes, pricing rule templates, extra stock/max-per-booking/mount configs, active walk-in sessions, out-of-service policy, and partner profile edits—lives solely in `localStorage`.

### Code Hygiene Snapshot (`frontend/src/components/partner/**`)
- Native `alert()` / `confirm()` / `prompt()`: **0**
- Native `<select>`: **0**
- `: any` / `as any` / `TODO` / `FIXME` / `console.log`: **0**
- Empty `catch {}` blocks: **0**
- Unsafe `as never` casts: **3** (`branch-editor-view.tsx:511, 516`, `hours-panel.tsx:399`)
- Raw native `<input type="checkbox">` (excluding `sr-only` custom checkboxes): **5** (`resources-panel.tsx:2346, 2561`, `resource-designer.tsx:660`, `venue-extras-manager.tsx:291, 311`)

---

## Live Browser Pass (Pending)

| Check | Result | Notes |
|---|---|---|
| Reachability (`http://localhost:3000/partner/dashboard`) | `BLOCKED` | `chrome_devtools` timed out after 1m0s (`context deadline exceeded`). |
| Console errors & HTTP 4xx/5xx capture | `Pending` | Re-run after clicking **Allow** on Chrome's remote debugging prompt. |
| Visual / responsive layout sweep (Overview, Bookings, Venue tabs, Team, Settings, Profile) | `Pending` | Re-run after browser connection is approved. |
| Live Feed create/edit/delete + Cloudinary `sign-cloudinary-upload` check | `Pending` | Note: earlier CLI check in this session confirmed `supabase functions serve --env-file supabase/.env.local` returns HTTP `200` on `POST http://127.0.0.1:54321/functions/v1/sign-cloudinary-upload`. |

---

## 1. Multi-Branch Onboarding & Switching

- **Status:** `Working with Issues`
- **Severity:** `High`
- **Files Involved:**
  - `frontend/src/lib/partner-branches.ts`
  - `frontend/src/lib/partner-readiness.ts`
  - `frontend/src/lib/maps-location.ts`
  - `frontend/src/app/api/resolve-map-link/route.ts`
  - `frontend/src/components/partner/venue-permissions-provider.tsx`
  - `frontend/src/components/partner/new-location-modal.tsx`
  - `frontend/src/components/partner/branch-selector.tsx`
  - `frontend/src/components/partner/branch-editor-view.tsx`
  - `frontend/src/components/partner/branch-readiness-modal.tsx`
  - `frontend/src/components/partner/branch-media-manager.tsx`
  - `frontend/src/components/partner/hours-panel.tsx`
  - `frontend/src/app/(partner)/partner/dashboard/venues/page.tsx`
  - `frontend/src/app/(partner)/partner/dashboard/venues/[branchId]/page.tsx`
  - `supabase/migrations/20261211140000_enforce_venue_publish_prerequisites.sql`

### What Works
- Single-venue vs. multi-branch mode derives cleanly from `venues.length > 1` (`venue-permissions-provider.tsx:216`).
- `NewLocationModal` collects `existingAreaLabel` when expanding 1 → 2 branches, validates coordinates (`-90..90`, `-180..180`), supports geolocation, and resolves short Google Maps URLs via `/api/resolve-map-link` with SSRF allowlisting (`maps-location.ts:78-97`, `route.ts:60-118`).
- `BranchSelector` hides automatically in single-venue mode, supports `Consolidated View` when `canUseCombined && venues.length > 1`, and renders status dots + room/unit counts.
- `HoursPanel` supports `Open / 24 Hours / Closed` modes, duration stepper, presets (`Standard 10 AM – 10 PM`, `Evening Peak 4 PM – 2 AM`, `Set All Days 24/7`), and custom checkbox day-copy dialog.
- `BranchEditorView` handles identity, read-only public shareable link + Copy, contact, amenities, sticky media/gallery snapshot, and `?tab=` deep-linking across `Details`, `Hours`, `Layout`, `Pricing & Extras`, `Feed`, and `Reviews`.

### Issues / Bugs Found
1. **[Critical] Local-only branch provisioning & metadata:** `createBranch` persists only to `localStorage` (`khel:partner-branches:<ownerId>` with `local-branch-` IDs) (`partner-branches.ts:98, 274-295`, `venue-permissions-provider.tsx:365-398`). Local branches block Layout (`resources-panel.tsx:555`), Media (`branch-media-manager.tsx:37`), and Team (`team/page.tsx:218`). `areaLabels`, `brandProfile`, `staffAssignments`, and `activeBranchId` are also `localStorage`-only.
2. **[High] Three-way publish readiness contradiction (overnight hours & standalone venues):**
   - Built-in preset **"Evening Peak 4 PM – 2 AM"** (`16:00`–`02:00`, `hours-panel.tsx:501`) saves via direct `.update({ operating_hours: payload as never })` (`hours-panel.tsx:399`) instead of `updateVenueOperatingHours` (`queries/partner.ts:223`).
   - `hasConfiguredOperatingHours` (`partner-branches.ts:415-433`) and `evaluateBranchReadiness` (`partner-readiness.ts:59`) accept overnight `open >= close`, **but Postgres trigger `has_valid_operating_hours` rejects `open >= close`** (`20261211140000_enforce_venue_publish_prerequisites.sql:40-47`). Publishing after applying the preset fails at DB level.
   - `getBranchPublishReadiness` (`partner-branches.ts:436-468`, Venues cards) allows any single active resource (even an empty room), whereas `evaluateBranchReadiness` (`partner-readiness.ts:71-86`, `BranchEditorView`) requires **at least 1 room with ≥ 1 unit**, blocking standalone-only Padel/Turf venues.
3. **[High] Feed & Reviews tabs mount for non-UUID local branches:** `branch-editor-view.tsx:734-742` mounts `PartnerFeedPanel` and `PartnerReviewsPanel` even when `isLocalBranchId(branch.id)` is `true`, firing failing UUID queries against Postgres.
4. **[Medium] `BranchReadinessModal` jump button drops `?tab=` query sync:** `branch-editor-view.tsx:1442-1445` calls `setActiveTab(tab)` instead of `handleTabChange(tab)`, leaving URL state stale on refresh.
5. **[Medium] `http://` short Google Maps link mismatch:** `isShortGoogleMapsLink` (`maps-location.ts:68`) accepts `http:`, while `parseAllowedGoogleMapsUrl` (`maps-location.ts:84`) requires `https:`.
6. **[Medium] `BranchSelector` search omits `areaLabel`:** Filtering (`branch-selector.tsx:41-50`) matches `name`, `address`, and `status`, ignoring `branchesById[b.id]?.areaLabel`.
7. **[Low] Unsafe `as never` casts & minor hygiene:** `branch-editor-view.tsx:511, 516` and `hours-panel.tsx:399` cast Supabase payloads `as never`; `branch-editor-view.tsx:416` falls back to hardcoded `"https://khel.com"`; `api/resolve-map-link/route.ts:154` swallows caught errors without structural logging; `BranchEditorView` and `venues/page.tsx:110` update `status` directly instead of calling the `publishVenue` helper.

---

## 2. Rooms, Units & Visual Layouts

- **Status:** `Working with Issues`
- **Severity:** `High`
- **Files Involved:**
  - `frontend/src/components/partner/resources-panel.tsx`
  - `frontend/src/components/partner/resource-layout-editor.tsx`
  - `frontend/src/components/partner/resource-inspector-drawer.tsx`
  - `frontend/src/components/partner/duplicate-room-modal.tsx`
  - `frontend/src/lib/partner-room-duplication.ts`
  - `supabase/migrations/20261221120000_resources_layout_position_and_indexes.sql`
  - `supabase/migrations/20261214140000_venue_space_builder.sql`
  - `supabase/migrations/20261214150000_harden_space_builder.sql`

### What Works
- Visual Layout canvas implements `20px` snap grid (`GRID_SIZE = 20`), bottom clearance (`CANVAS_BOTTOM_MARGIN = 40px`), drag-vs-click guard (`DRAG_CLICK_THRESHOLD_PX = 5`, `MAX_CLICK_DURATION_MS = 250`), room resize handles, `Auto-Arrange`, and drag-to-reassign parent room (`resource-layout-editor.tsx`).
- `DuplicateRoomModal` uses a custom styled checkbox, supports 1–20 copies, generates collision-free names, copies room/unit metadata cleanly (stripping `maintenance_reason`), optionally clones pricing rules & extra mounts, and never copies walk-in sessions.
- `detectRoomNameWarnings` catches exact duplicates (blocking readiness check) and Levenshtein-similar names (advisory warning), displaying badges across Visual Layout, List/Grid, and Inspector.
- Sliding `ResourceInspectorDrawer` renders pricing rules, extras, room booking modes, walk-in controls, and Escape/outside-click dismissal.

### Issues / Bugs Found
1. **[High] "Duplicate Room" action renders and fires on individual Units/Courts:** `resources-panel.tsx:2033` passes `onDuplicateRoom={canManage ? setDuplicateTarget : undefined}` unconditionally, and `resource-inspector-drawer.tsx:793-804` renders **"Duplicate Room"** inside the unit branch (`!selectedResource.is_zone`). Clicking it opens `DuplicateRoomModal` with a unit and clones it as `is_zone: true`.
2. **[High] Failed layout save silently clears unsaved changes:** `handleSaveLayoutPositions` (`resources-panel.tsx:1303-1321`) loops sequentially (`await updateMutation.mutateAsync(...)`) and catches errors without rethrowing. `ResourceLayoutEditor.handleSave` (`resource-layout-editor.tsx:557-560`) then unconditionally clears `dirtyIds`, `draftPositions`, and `draftParents`, silently discarding user edits on failure (and leaving partial DB writes when one update fails mid-loop).
3. **[High] Live `Occupied / Total Operational` counts missing in Rooms/Layout views:** Visual Layout room headers show `{activeCount}/{children.length} active` (`resource-layout-editor.tsx:733-736`), and List/Grid room cards show only `{children.length} units` (`resources-panel.tsx:1680`). Only Overview (`dashboard/page.tsx:266`) displays `Occupied / Total Operational`.
4. **[Medium] Child unit drag lacks visual ghost feedback:** `resource-layout-editor.tsx:444` returns early when dragging a child unit (`if (isChild && drag.mode === "move") return`), so only the hovered target room highlights with no moving preview.
5. **[Low] Raw native `<input type="checkbox">` controls:** `resources-panel.tsx:2346` (Bulk Add zero-pad) and `resources-panel.tsx:2561` (Apply-to-all siblings confirm). Legacy `resource-designer.tsx:660` also uses a raw checkbox.
6. **[Low] Read-only Visual Layout drops unpositioned rooms:** `resource-layout-editor.tsx:314-316` filters out resources where `layout_position === null` in `readOnly` mode, hiding newly created rooms from staff without `manage_zones`.

---

## 3. Pricing & Rules Engine

- **Status:** `Working with Issues`
- **Severity:** `Critical`
- **Files Involved:**
  - `frontend/src/components/partner/pricing-panel.tsx`
  - `frontend/src/components/partner/mount-badges.tsx`
  - `frontend/src/components/partner/venue-extras-manager.tsx`
  - `frontend/src/lib/partner-pricing.ts`
  - `frontend/src/components/partner/resource-inspector-drawer.tsx`

### What Works
- Single 4-item sub-tab bar (`Discounts | Peak Rates | Bundles | Add-On Extras`) with decoupled Create → Mount flow (`pricing-panel.tsx:1152-1220`).
- Custom styled checkbox (`CustomCheckbox` with `sr-only` + visual box) and shadcn `<Checkbox>` across rule and extra mount dialogs.
- Supports Fixed (Rs) & Percentage (%) discounts, Peak/Weekend overrides, Bundle deals, two-step Extra mounting (`Whole room` vs. `Individual units`), and live `MountBadges` affected-scope previews.
- `findPricingRuleOverlaps` detects overlapping days/times (with overnight segment helper) and shared room/unit targets (including parent→child expansion).

### Issues / Bugs Found
1. **[Critical] Templates, stock limits, and max-per-booking are `localStorage`-only:**
   - `PricingRuleTemplate`s live in `khel:pricing-rule-templates:<venueId>` (`partner-pricing.ts:56, 126, 171`); only mounted rule snapshots in `resources.metadata.pricing_rules` reach Supabase.
   - `totalStock`, `maxPerBooking`, and two-step `mounts` live in `khel:extra-config:<venueId>` (`partner-pricing.ts:397, 427, 475`).
   - `getAvailableExtraStock` (`partner-pricing.ts:399-410`) is **defined but never called anywhere**; stock pooling and max-per-booking are not enforced server-side during checkout.
2. **[High] Percentage discounts display as fixed `-Rs` in `ResourceInspectorDrawer`:** `resource-inspector-drawer.tsx:328` (room branch) and `748` (unit branch) render `-${formatCompactPkr(rule.rate)}` for all discount rules without checking `isPercentDiscountRule(rule)`. A `10%` discount displays as `-Rs 10`.
3. **[High] Effective price calculator ignores rule schedule (days/times):** `getEffectiveUnitPrice` (`partner-pricing.ts:303-359`) checks only `rule.isActive` and target matching, ignoring `days`, `startTime`, and `endTime`—rules look applied 24/7.
4. **[High] No rollback on rule toggle/delete failure:** `toggleRuleActive` (`pricing-panel.tsx:736-749`) and `confirmDeleteRule` (`pricing-panel.tsx:751-770`) mutate React state and `localStorage` before awaiting Supabase sync and **do not revert** on failure.
5. **[Medium] Overlap detection ignores cross-type conflicts:** `findPricingRuleOverlaps` (`partner-pricing.ts:625`) skips `other.type !== candidate.type`, so Peak vs. Bundle or Peak vs. Discount overlaps produce no warning.
6. **[Medium] Overnight rule windows rejected in form validation:** `handleSaveRule` (`pricing-panel.tsx:565`) blocks `ruleEnd <= ruleStart`, even though `toMinuteSegments` (`partner-pricing.ts:555`) supports overnight windows.
7. **[Medium] Minor UX/label mismatches & legacy file:**
   - Bundle cards label value as `pkg` (`pricing-panel.tsx:1318`), while `formatTemplateValueBadge` returns `Rs X/hr` (`partner-pricing.ts:86`) inside edit/mount dialogs.
   - `pricing-panel.tsx:1886`: raw `<input id="ex-max" type="number">` permits out-of-range typing until submit.
   - Legacy `venue-extras-manager.tsx` still exists with hardcoded dark hex surfaces (`#18181B`, `#121212`, `#222226`) and raw checkboxes (`lines 291, 311`).

---

## 4. Active Walk-Ins & Session Operations

- **Status:** `Working with Issues`
- **Severity:** `Critical`
- **Files Involved:**
  - `frontend/src/lib/partner-occupancy.ts`
  - `frontend/src/components/partner/partner-bookings-page.tsx`
  - `frontend/src/components/partner/resources-panel.tsx`
  - `frontend/src/components/partner/resource-inspector-drawer.tsx`
  - `frontend/src/app/(partner)/partner/dashboard/page.tsx`
  - `frontend/src/lib/queries/partner.ts`
  - `frontend/src/hooks/use-partner-data.ts`

### What Works
- Shared `useOccupancyStore` (`useSyncExternalStore` + custom event + `storage` listener) keeps Overview, Bookings, List/Grid, Visual Layout, and Inspector synchronized in real time across tabs.
- Walk-In modal supports `Entire Room` batch occupation and smart auto-selection of the first available room/unit (`pickSmartRoomAndUnit`).
- Supports `+15m / +30m / +60m` extensions, overlap warnings against upcoming confirmed/pending bookings, manual End Session, 10-minute grace period (`WALK_IN_GRACE_MINUTES = 10`) with auto-release sweep, and rollback (`restoreOccupancySession`) on extend/release errors.
- Bookings Active Walk-Ins card distinguishes `Ending Soon` (amber, `<= 10m`) vs. `Grace` (red, overdue inside 10m window), with `?filter=ending-soon` deep-linking from Overview.

### Issues / Bugs Found
1. **[Critical] Walk-in occupancy is 100% `localStorage`-only:** `partner-occupancy.ts:47` stores all sessions in `khel:unit-occupancy:v1`. `createWalkInBooking` (`queries/partner.ts:782`) and `useCreateWalkInBookingMutation` (`hooks/use-partner-data.ts:220`) exist but are **never wired** into Bookings or Layout. Active walk-ins are invisible across devices, invisible to player availability checks, and excluded from revenue/analytics.
2. **[High] Non-owner staff see zero bookings on Bookings page:** `partner-bookings-page.tsx:167` calls `usePartnerBookings(profile?.id ?? null)` → `fetchOwnedBookings` (`queries/partner.ts:386`) → `fetchOwnedVenues(ownerId)` which filters `.eq("owner_id", ownerId)`. Assigned Branch Managers, Cashiers, and Operators see an empty reservation ledger.
3. **[Medium] Transient 0–30s KPI mismatch during expiry:** `useOccupancyStore` sweeps expired sessions every `30_000` ms (`partner-occupancy.ts:314`). Between ticks, `partner-bookings-page.tsx:287` hides `remaining.isExpired` rows, **while Overview (`dashboard/page.tsx:247`) continues counting them as both `occupied` and `endingSoon`**. Overview also combines `Ending Soon` and `Grace / Overdue` into one counter (`dashboard/page.tsx:249`).
4. **[Medium] Missing `try/catch` on Walk-In creation in Bookings modal:** `partner-bookings-page.tsx:480, 513` invokes `occupancy.startWalkIn` / `startWalkInBatch` without `try/catch` (unlike `resources-panel.tsx:1975`). Storage quota errors throw unhandled exceptions.
5. **[Low] Store-level validation & missing booking actions:** `startWalkInBatch` (`partner-occupancy.ts:104-129`) does not guard against already-occupied or maintenance units directly; Reservation Ledger exposes only `No-show` (`partner-bookings-page.tsx:973`) even though `useMarkPartnerBookingCompletedMutation` and `useCancelPartnerBookingMutation` exist in `hooks/use-partner-data.ts`.

---

## 5. Live Venue Feed

- **Status:** `Working with Issues`
- **Severity:** `Critical`
- **Files Involved:**
  - `frontend/src/components/partner/partner-feed-panel.tsx`
  - `frontend/src/components/feed/live-feed-page.tsx`
  - `frontend/src/app/(customer)/feed/page.tsx`
  - `frontend/src/lib/queries/feed.ts`
  - `frontend/src/lib/venue-feed.ts`
  - `frontend/src/lib/queries/partner.ts` (lines 930–1005)
  - `frontend/src/components/partner/branch-editor-view.tsx` (lines 734–740)
  - `supabase/functions/sign-cloudinary-upload/index.ts`
  - `supabase/config.toml` (lines 420–423)
  - `supabase/migrations/20261230112350_live_venue_feed.sql`
  - `supabase/migrations/20261230114356_venue_posts_scheduling.sql`

### What Works
- Full CRUD in `partner-feed-panel.tsx` + `lib/queries/feed.ts` with immediate cache updates using returned normalized `VenuePostRecord` rows (`VENUE_POST_SELECT`), optimistic create/delete/status rollback, and `router.refresh()`.
- Save Draft & Schedule Posting backed by DB check constraint `status IN ('draft', 'scheduled', 'published')` and RLS hiding drafts/future posts from non-members (`20261230114356_venue_posts_scheduling.sql:8-41`), plus 30s client promotion interval.
- Filter pills (`All` / `Published` / `Scheduled` / `Drafts`) with live counts, 3-column composer option cards, 2-column post card grid (`lg:grid-cols-2`), `#a21c78` accent, and 5s auto-dismissing `#a21c78` `Notice`.
- Custom `jsonb` registration form builder (`text`, `phone`, `number`, `dropdown` with validation, reorder, `peer sr-only` required checkbox) + player submission flow in `live-feed-page.tsx`.
- Anti-censorship Reply/Report only verified in both UI (`partner-feed-panel.tsx:1441-1556`) and RLS (`20261230112350_live_venue_feed.sql:200-221`: UPDATE/DELETE strictly restricted to `auth.uid() = user_id`).

### Issues / Bugs Found
1. **[Critical] Unauthenticated Cloudinary signing & parameter injection** (`supabase/config.toml:422`, `supabase/functions/sign-cloudinary-upload/index.ts:11-97`): `verify_jwt = false` with zero `Authorization`/JWT/venue ownership checks. Anyone can mint valid upload signatures. `folder` only checks `min(1).max(100)` with no allowlist or stripping of `&`/`=`, allowing injection of arbitrary signed Cloudinary params into `paramsToSign` (`line 84`).
2. **[High] `venue_post_registrations_insert_own` omits `vp.status = 'published'`** (`20261230112350_live_venue_feed.sql:237-249`): Authenticated players who know a draft/scheduled post UUID can submit registrations early.
3. **[High] `View Submissions (N)` modal hides fetch errors behind backdrop, omits player identity, and drops orphaned keys** (`partner-feed-panel.tsx:778-791, 1765-1819`, `queries/feed.ts:370-393`): Failed fetches write to page-level `error` behind the open `Dialog` and display `"No player registrations submitted yet."`; no `profiles` join (shows generic `"Submission #1"`); keys from renamed/removed fields are silently dropped; implemented as a modal card stack rather than a drawer/table.
4. **[High] Runtime crash risk in schedule preview** (`partner-feed-panel.tsx:1016`): `new Date(scheduledForInput).toISOString()` runs unguarded during render; an incomplete/invalid `datetime-local` value throws `RangeError: Invalid time value`.
5. **[High] Delete & Report modal errors render behind open dialogs** (`partner-feed-panel.tsx:711-716, 772-774, 1697-1761`): Neither modal renders an `ErrorAlert`, hiding validation and duplicate-flag errors behind the backdrop.
6. **[Medium] Silent promotion failures & false optimistic publish** (`queries/feed.ts:56-66`, `partner-feed-panel.tsx:253-269`): `promoteDueScheduledPostsOnServer()` swallows RPC errors (`return 0`), and the 30s interval never awaits or rolls back local status promotion. `promote_due_scheduled_posts()` is `SECURITY DEFINER` granted to `anon, authenticated, service_role`.
7. **[Medium] No instant state sync for replies/comments/registrations** (`partner-feed-panel.tsx:722-745`, `live-feed-page.tsx:139-144, 158-163, 173-177, 250-254`): Uses non-awaited `invalidateQueries` instead of immediate cache updates.
8. **[Medium] Wrong author/owner labeling in comment threads** (`venue-feed.ts:241-251`): `isOwnerReply` checks `row.user_id === postAuthorId` instead of venue membership, mislabeling teammate staff replies as `"Player"`. All non-author players render generically as `"Player"`.
9. **[Medium] Client-generated `published_at` clock skew risk** (`queries/feed.ts:189, 232, 255`): Client `new Date().toISOString()` is checked against Postgres `now()`, so a fast client clock can briefly hide a just-published post from players.
10. **[Medium] Mounted on non-UUID local branches** (`branch-editor-view.tsx:734-740`): Triggers failing UUID queries on `local-branch-*` IDs.
11. **[Medium] Orphaned Cloudinary assets & no registration editing** (`partner-feed-panel.tsx:480, 615, 1571-1693`): Failed post creation, photo replacement/removal, and post deletion never delete uploaded Cloudinary files. Edit Post modal cannot modify registration fields even for drafts.
12. **[Medium] Write RLS ignores granular permissions; likes/comments SELECT ignore draft status** (`20261230112350_live_venue_feed.sql:145-205`): Any `venue_member` can write/delete posts without `has_venue_permission`; `venue_post_likes_public_select` and `venue_post_comments_public_select` use `USING (true)`.
13. **[Low] Owners cannot edit/delete their own replies in UI** (`partner-feed-panel.tsx:1441-1556`): Hidden whenever `comment.isOwnerReply` is true even though RLS allows own-reply edit/delete.
14. **[Low] `fetchLiveFeed` player registration count relies on RLS filtering** (`queries/feed.ts:113-116`): Players see `0` or `1` instead of total count (fine if intentional, undocumented).

---

## 6. Venue Reviews Inbox

- **Status:** `Working with Issues`
- **Severity:** `High`
- **Files Involved:**
  - `frontend/src/components/partner/partner-reviews-panel.tsx`
  - `frontend/src/components/booking/venue-reviews-section.tsx`
  - `frontend/src/lib/venue-reviews.ts`
  - `frontend/src/components/partner/branch-editor-view.tsx` (lines 741–742)
  - `supabase/migrations/20261230103650_venue_reviews.sql`
  - `supabase/migrations/20261230114040_venue_reviews_replies_and_reports.sql`

### What Works
- KPIs (Average rating, Total Reviews, Unreplied, `≤ 3★`) and 5★→1★ distribution bars compute cleanly via `computeReviewSummary` (`venue-reviews.ts:107-130`).
- Star filter pills (`All`, `5★`, `4★`, `≤3★`) and sort (`Newest`, `Highest`, `Lowest`) work via `filterAndSortReviews`.
- Reply / Edit Reply persistence via `useVenueReviews` (`venue-reviews.ts:431-484`) includes optimistic updates with rollback on error.
- Flag / Report modal persists to `venue_review_reports` (`1–500` chars, unique `(review_id, reporter_id)`).
- Anti-censorship enforced in UI and RLS: **zero** owner delete button; RLS restricts `venue_reviews` `UPDATE`/`DELETE` to `author_id` (and `is_admin()` for delete).
- `recalculate_venue_avg_rating()` safely updates `venues.avg_rating` via scoped GUC `khel.recalculating_avg_rating`.

### Issues / Bugs Found
1. **[High] Verified-play guard is MISSING (contradicts UI copy)** (`20261230103650_venue_reviews.sql:63-75`, `venue-reviews-section.tsx:333`): `venue_reviews_insert_own` only checks `auth.uid() = author_id` and `v.status = 'published'`. There is no completed-booking check and no `NOT is_venue_member(venue_id)` guard (owners can review their own venues), while UI copy claims `"post a verified review"`.
2. **[Medium] Missing "Unreplied" filter** (`partner-reviews-panel.tsx:32-38`, `venue-reviews.ts:18`): `ReviewFilter` only supports `"all" | "5" | "4" | "lte3"`; Unreplied is a static KPI card only.
3. **[Medium] Report modal renders errors behind open dialog** (`partner-reviews-panel.tsx:131-158, 497-545`): Missing `ErrorAlert` inside the Flag `Dialog`, hiding validation and duplicate-flag errors.
4. **[Medium] `Edit Reply` shown to all team members though RLS restricts edits to original `author_id`** (`partner-reviews-panel.tsx:405-413`, `20261230114040_venue_reviews_replies_and_reports.sql:69-94`): Staff B editing Owner A's reply hits `FORBIDDEN_RLS`. No `DELETE` policy/grant exists for `venue_review_replies`.
5. **[Medium] Client-supplied `author_name` trusted on insert/update** (`20261230103650_venue_reviews.sql:63-90`, `venue-reviews.ts:218`): Allows spoofing arbitrary display names via direct PostgREST insert.
6. **[Medium] Mounted on non-UUID local branches** (`branch-editor-view.tsx:741-742`): Triggers failing UUID queries on `local-branch-*` IDs.
7. **[Low] Minor return/optimistic quirks** (`venue-reviews.ts:234, 446`): `upsertVenueReview` passes `null` for `ownerReply` on return; optimistic reply uses placeholder `authorId: "me"`.
8. **[Low] Default green `Notice` styling instead of `#a21c78` accent** (`partner-reviews-panel.tsx:228-235`).

---

## 7. Error Handling, Auth & UI Standards

- **Status:** `Working with Issues`
- **Severity:** `Critical`
- **Files Involved:**
  - `frontend/src/lib/errors/{index,types,normalize,invoke}.ts`
  - `frontend/src/components/app/error-alert.tsx`
  - `frontend/src/components/app/notice.tsx`
  - `frontend/src/components/partner/*.tsx`
  - `frontend/src/components/partner/venue-permissions-provider.tsx`
  - `frontend/src/app/globals.css`
  - `frontend/src/app/api/resolve-map-link/route.ts`
  - `frontend/src/app/api/partner/venue-branding/route.ts`
  - `frontend/src/app/api/partner/applications/route.ts`
  - `supabase/config.toml`
  - `supabase/functions/{sign-cloudinary-upload,approve-venue,initiate-checkout,invite-team-member,safepay-webhook}/index.ts`

### What Works
- Centralized `lib/errors/normalize.ts` sanitizes unsafe SQL/stack/token details, classifies errors cleanly, logs `[KHEL_ERR]` prefixes, and extracts soft envelopes via `invoke.ts`.
- `ErrorAlert` shows diagnostic tag + Copy diagnostic button + retry/dismiss; `Notice` defaults `autoDismissMs` to `5000` for `success` and `info`.
- Theme tokens in `globals.css` map `--primary`, `--volt`, `--ring`, and `--sidebar-primary` to `#a21c78` (no leftover lime `#c8fa`/`#d4ff` highlights).
- `safepay-webhook/index.ts` uses timing-safe HMAC-SHA256 verification; `initiate-checkout/index.ts` validates JWT, hold ownership, expiry, pricing, and extras server-side.
- `resolve-map-link/route.ts` enforces strict Google Maps host allowlist, 6-hop cap, 6s timeout, and 60 KB snippet cap.

### Issues / Bugs Found
1. **[Critical] `verify_jwt = false` on all 5 Edge Functions + handler defects:**
   - `sign-cloudinary-upload`: zero auth + `folder` parameter injection (Area 5 #1).
   - `invite-team-member/index.ts`: checks `venue.owner_id !== user.id` (`line 72`) instead of `venue_members`; `auth.admin.listUsers()` (`lines 94-95`) defaults to 50 users max; returns HTTP `400` for `401`/`403` (`lines 138-143`); uses legacy `deno.land/std@0.168.0` and `esm.sh/@supabase/supabase-js@2.38.0`.
   - `approve-venue/index.ts`: checks `profiles.role IN ('admin','super_admin')` (`lines 139-147`) instead of `has_platform_permission('review_applications')`; uses `Math.floor(Math.random() * 10000)` (`line 194`) for slugs; hardcodes `POINT(67.0000 24.8600)` (`line 209`).
   - `safepay-webhook/index.ts`: appropriately `verify_jwt = false` with HMAC, though falls back to `SAFEPAY_SECRET_KEY` if `SAFEPAY_WEBHOOK_SECRET` is unset (`line 119`).
2. **[High] Staff branch scopes mis-keyed & bypassable (`team/page.tsx` + `venue-permissions-provider.tsx`):** `handleInviteSubmit` (`team/page.tsx:261`) writes `staffAssignments` keyed by email in `localStorage`, while `venue-permissions-provider.tsx:157` reads `staffAssignments[ownerId]` (auth UUID). Real enforcement must move to Postgres RLS.
3. **[High] Legacy partner components bypass `ErrorAlert`/`normalizeError` and leak raw `.message`:** `court-manager.tsx:79`, `draft-venue-setup-wizard.tsx:156`, `partner-courts-page.tsx:28-29`, `partner-dashboard.tsx:89, 123-124, 129-130`, `partner-profile-view.tsx:101`, `partner-resources-page.tsx:29-30`, `partner-schedule-page.tsx:109, 113`, `partner-slot-manager.tsx:57`, `resource-designer.tsx:429`, `team-dashboard.tsx:85-86, 106`, `venue-extras-manager.tsx:174`, `venue-manager.tsx:273`, plus raw error strings in `app/api/partner/venue-branding/route.ts` and `app/api/partner/applications/route.ts:88`.
4. **[Medium] Unhandled mutations & modal bug in `team/page.tsx`:** Lines `708, 754, 766, 836` call `void ...mutateAsync(...)` with no `try/catch` or `ErrorAlert`; "New Custom Role" modal (`lines 479-520`) mistakenly renders `Branch Access Scope` bound to `inviteScope` / `inviteBranchIds` which `handleRoleSubmit` ignores.
5. **[Medium] Partner Profile edits stay in `localStorage`:** `dashboard/profile/page.tsx:62-63` saves name, phone, and base64 avatar locally instead of calling `useUpdateProfileMutation()`.
6. **[Medium] Audit Logs missing local/combined guard, selector & error UI (`logs-panel.tsx:39`):** Sends `local-branch-*` IDs to UUID query, never renders `logsQuery.isError`, and lacks `<BranchSelector />`.
7. **[Medium] Raw native checkboxes:** `resources-panel.tsx:2346, 2561`, `resource-designer.tsx:660`, `venue-extras-manager.tsx:291, 311`.
8. **[Medium] Public API rate-limiting gaps:** `/api/resolve-map-link` has no auth or rate limit; `/api/partner/applications` uses an in-memory `Map` that resets across serverless cold starts.
9. **[Medium] Off-brand `#10B981` action highlights & stale comment:** `venue-application-form.tsx:507-517` and `resources-panel.tsx:1485` use `#10B981` as action/feature highlights; `globals.css:76` comment still mentions `"Acid Volt"`.
10. **[Low] Orphaned storage objects & `Notice` reuse quirk:** `venue-branding/route.ts:56-70, 127-138` never deletes replaced/removed bucket files; callers omitting `onDismiss` on `<Notice>` prevent identical repeat messages from reappearing; legacy `(portal)/*` routes (`partner-shell.tsx`), `partner-dashboard.tsx`, `resource-designer.tsx`, and `venue-extras-manager.tsx` still use older dark-hex stacked layouts; `settings/page.tsx:550-559` still shows a Permissions placeholder stub.

---

## Export Readiness Inventory (CSV + Excel `.xlsx`)

No reusable CSV or `.xlsx` export utility currently exists in the Owner Portal. When implementing the shared exporter:
- Sanitize CSV formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
- Preserve phone numbers/IDs as text and include PKT-formatted timestamps (plus raw ISO in `.xlsx` if useful).

| # | Dataset / View | Source Files | Exact Recommended Columns |
|---|---|---|---|
| 1 | **Branches** | `venues/page.tsx`, `partner-branches.ts` | `Branch ID`, `Name`, `Area Label`, `City`, `Slug`, `Status`, `Readiness (Passed/Total)`, `Rooms Count`, `Units Count`, `Active Units`, `Street Address`, `Latitude`, `Longitude`, `Business Email`, `Business Phone`, `WhatsApp`, `Sync Status (DB/Local)`, `Created At`, `Updated At` |
| 2 | **Operating Hours** | `hours-panel.tsx` | `Branch`, `Day`, `Mode (open/24h/closed)`, `Open Time`, `Close Time`, `Duration (hrs)`, `Wraps Next Day` |
| 3 | **Rooms / Zones** | `resources-panel.tsx`, `resource-layout-editor.tsx` | `Room ID`, `Branch`, `Room Name`, `Category`, `Booking Mode`, `Operational Status`, `Total Units`, `Active Units`, `Maintenance Units`, `Occupied Now`, `Active Rules Count`, `Layout X`, `Layout Y`, `Layout W`, `Layout H`, `Name Warning`, `Updated At` |
| 4 | **Units / Courts** | `resources-panel.tsx`, `resource-layout-editor.tsx` | `Unit ID`, `Branch`, `Parent Room`, `Unit Name`, `Category`, `Base Hourly Rate (PKR)`, `Effective Rate (PKR)`, `Operational Status`, `Occupancy Status`, `Active Guest / Label`, `Session Ends At`, `Capacity`, `Notes`, `Maintenance Reason`, `Layout X`, `Layout Y`, `Sort Order`, `Updated At` |
| 5 | **Add-On Extras** | `pricing-panel.tsx`, `queries/partner.ts` | `Extra ID`, `Branch`, `Name`, `Description`, `Price (PKR)`, `Billing Type (flat/per_hour)`, `Scope`, `Total Stock`, `Max Per Booking`, `Active`, `Mounted Rooms / Units`, `Created At` |
| 6 | **Pricing Rules** | `pricing-panel.tsx`, `partner-pricing.ts` | `Rule ID`, `Branch`, `Rule Name`, `Type (discount/peak/bundle)`, `Discount Mode (fixed/percent)`, `Value`, `Formatted Badge`, `Target Scope (room/unit)`, `Days`, `Start Time`, `End Time`, `Active`, `Assigned Count`, `Assigned Targets`, `Overlap Warnings`, `Updated At` |
| 7 | **Active Walk-In Sessions** | `partner-bookings-page.tsx`, `partner-occupancy.ts` | `Session Key`, `Branch`, `Room`, `Unit`, `Player / Guest Note`, `Source`, `Lifecycle Phase (active/grace)`, `Duration (min)`, `Started At`, `Ends At`, `Minutes Left / Overdue`, `Grace Minutes Left`, `Next Booking At`, `Overlaps Next Booking` |
| 8 | **Past Walk-In Sessions** *(requires DB history table)* | *Not yet persisted* | `Session ID`, `Branch`, `Room`, `Unit`, `Player / Guest Note`, `Started At`, `Scheduled End`, `Actual End`, `Total Duration (min)`, `End Reason (manual/auto_grace_release)`, `Rate Applied (PKR/hr)`, `Estimated Charge (PKR)` |
| 9 | **Bookings / Reservation Ledger** | `partner-bookings-page.tsx`, `queries/partner.ts` | `Booking Ref`, `Booking ID`, `Branch`, `Resource ID / Name`, `Start Time`, `End Time`, `Booking Status`, `Payment Status`, `Total Charged (PKR)`, `Venue Payout (PKR)`, `Manual Discount (PKR)`, `Created At`, `Updated At` |
| 10 | **Overview Top Performing Resources** | `dashboard/page.tsx` | `Branch`, `Date Range Start`, `Date Range End`, `Resource ID`, `Resource Name`, `Category`, `Type (Zone/Unit)`, `Bookings Count`, `Booked Hours`, `Earnings (PKR)` |
| 11 | **Staff & Team Roster** | `team/page.tsx`, `queries/partner.ts` | `Member ID`, `User ID`, `Branch`, `Name`, `Email`, `Role Name`, `Role Type (Preset/Custom)`, `Branch Access Scope`, `Assigned Branches`, `Permissions`, `Active Status`, `Joined At` |
| 12 | **Venue Audit Logs** | `logs-panel.tsx`, `queries/partner.ts` | `Log ID`, `Branch`, `Timestamp`, `Actor Name`, `Actor Email`, `Action`, `Entity Type`, `Entity ID`, `Metadata JSON` |
| 13 | **Feed Posts** | `partner-feed-panel.tsx`, `queries/feed.ts` | `Post ID`, `Venue Name`, `Status`, `Content`, `Has Image`, `Image URL`, `Has Registration`, `Registration Title`, `Registration Field Count`, `Likes`, `Comments`, `Registrations`, `Scheduled For`, `Published At`, `Created At`, `Updated At`, `Author ID` |
| 14 | **Feed Post Submissions** | `partner-feed-panel.tsx`, `queries/feed.ts` | `Submission ID`, `Post ID`, `Registration Title`, `Submitted At`, `Player User ID`, `Player Name` *(needs profiles join)*, `Player Email` *(needs profiles join)*, `Player Phone` *(needs profiles join)*, `<Field Label 1..N>` (ordered dynamic columns), `<Orphaned Key>` (fallback for historical keys) |
| 15 | **Venue Reviews** | `partner-reviews-panel.tsx`, `venue-reviews.ts` | `Review ID`, `Venue Name`, `Reviewer Name`, `Reviewer User ID`, `Rating`, `Tags`, `Comment`, `Verified Booking` *(once guard added)*, `Has Owner Reply`, `Owner Reply`, `Owner Reply Author ID`, `Owner Replied At`, `Created At`, `Updated At` |
| 16 | **Comment & Review Reports** *(scoped by RLS; full set for Admin)* | `queries/feed.ts`, `venue-reviews.ts` | `Report ID`, `Report Type (feed_comment/venue_review)`, `Status`, `Venue Name`, `Target ID`, `Parent Post ID`, `Target Rating`, `Target Author ID`, `Target Text Snapshot`, `Reporter User ID`, `Reason`, `Reported At` |

---

## Remediation Applied (2026-12-30 Stabilization Pass)

> **Migration hygiene:** `20261230103650_venue_reviews.sql`, `20261230112350_live_venue_feed.sql`, and `20261230114356_venue_posts_scheduling.sql` were **not modified**. The empty 0-byte `20261229135048_partner_operational_persistence.sql` was also left untouched; instead, a new append-only companion migration (`20261230132231_partner_operational_persistence_and_hours.sql`) was added so migration timestamps remain strictly monotonic.

### 1. Security & Edge Functions
- **`supabase/functions/sign-cloudinary-upload/index.ts` & `deno.json`:**
  - Now requires a valid `Authorization: Bearer <jwt>` verified via `supabaseAuth.auth.getUser(jwt)` (`401` on missing/invalid tokens).
  - Enforces strict `folder` regex (`/^[a-zA-Z0-9][a-zA-Z0-9/_-]*$/`), rejecting `..`, `//`, `&`, `=`, `?`, `#`, whitespace, and trailing `/` to prevent Cloudinary parameter injection.
  - Accepts optional `venue_id` UUID; verifies `is_venue_member(p_venue_id)` (or `is_admin()`) for explicit `venue_id` or `khel/feed/<uuid>` folders (`403` otherwise), and verifies `user.id` ownership (or `is_admin()`) for `khel/avatars/<uuid>` folders.
  - **Verified live:** unauthenticated `POST http://127.0.0.1:54321/functions/v1/sign-cloudinary-upload` returned `401 {"error":"Missing Authorization header"}`.
- **`supabase/config.toml`:**
  - Documented the explicit auth policy on all 5 Edge Functions: `safepay-webhook` uses timing-safe HMAC-SHA256 verification (`x-sfpy-signature`); the 4 user-facing functions verify Bearer JWTs in-handler via `auth.getUser(jwt)` so ES256/RS256 tokens validate consistently across local CLI and hosted gateways.
- **`frontend/src/lib/queries/partner.ts`:**
  - `requestUploadSignature(folder, venueId?)` and `uploadImageToCloudinary(file, folder, venueId?)` now accept and forward `venue_id`.

### 2. Feed & Reviews Stability
- **`frontend/src/components/partner/partner-feed-panel.tsx`:**
  - Guarded `scheduledForInput` preview formatting against invalid/incomplete `datetime-local` values (prevents `RangeError: Invalid time value` during render).
  - Added dedicated `deleteError`, `reportError`, and `submissionsError` states and rendered `<ErrorAlert />` inside Delete Post, Flag Comment, and View Submissions dialogs.
  - Passes `venueId` to `uploadImageToCloudinary`.
- **`frontend/src/lib/venue-feed.ts` & `frontend/src/lib/queries/feed.ts`:**
  - Updated `buildCommentThreads` to accept `venueMemberUserIds` and fetch active `venue_members` (plus `venues.owner_id`) in `fetchLiveFeed`, so `isOwnerReply` recognizes teammate staff replies instead of only `postAuthorId`.
- **`frontend/src/components/partner/partner-reviews-panel.tsx`:**
  - Restricted `Edit Reply` strictly to `user?.id === review.ownerReply.authorId`.
  - Added dedicated `reportError` state with `<ErrorAlert />` inside the Flag Review dialog.
  - Applied `#a21c78` accent styling to the 5-second auto-dismissing `Notice` banner.
- **`frontend/src/components/partner/branch-editor-view.tsx` & `frontend/src/components/partner/logs-panel.tsx`:**
  - Skipped mounting `PartnerFeedPanel` / `PartnerReviewsPanel` and skipped UUID audit-log queries when `branch.id` is a local non-UUID ID (or when `logs-panel.tsx` is in `isCombinedView`), replacing silent failures with clear `<Notice />` cards.
  - Added `<ErrorAlert />` for `logsQuery.isError` in `logs-panel.tsx`.

### 3. Pricing, Layout & Bookings Fixes
- **`frontend/src/components/partner/resource-inspector-drawer.tsx`:**
  - Switched both room and unit active-rule badges to `formatRuleValueBadge(rule)` so `%` discounts render `-X% off` instead of `-Rs X`.
  - Gated the **"Duplicate Room"** button strictly behind `selectedResource.is_zone && onDuplicateRoom` so individual units cannot be cloned as rooms.
- **`frontend/src/components/partner/resources-panel.tsx` & `frontend/src/components/partner/resource-layout-editor.tsx`:**
  - Rethrew errors from `handleSaveLayoutPositions` and caught them in `ResourceLayoutEditor.handleSave()` so `dirtyIds`, `draftPositions`, and `draftParents` are preserved when saving fails.
  - Gated `onDuplicateRoom` passed to `ResourceInspectorDrawer` to `canManage && selectedResource?.is_zone` while preserving canvas-level room card duplication.
- **`frontend/src/lib/queries/partner.ts`, `frontend/src/hooks/use-partner-data.ts`, `frontend/src/components/partner/partner-bookings-page.tsx`:**
  - Added `fetchBookingsForVenues(venueIds)` and updated `usePartnerBookings(ownerId, venueIds?)` to query all UUID branch IDs accessible to the signed-in user (fixing empty booking ledgers for non-owner `venue_members`). Renamed the new array `bookingVenueIds` to avoid colliding with the existing `accessibleVenueIds` `Set`.

### 4. Operational Persistence & Overnight Hours Migration
- **Added & applied locally:** `supabase/migrations/20261230132231_partner_operational_persistence_and_hours.sql` (recorded in `supabase_migrations.schema_migrations`).
  - Added `venues.area_label` and `venues.out_of_service_policy` with `CHECK` constraints.
  - Added `venue_extras.total_stock` and `venue_extras.max_per_booking` with `CHECK` constraints.
  - Created `public.walk_in_sessions` (partial unique active index per resource, RLS for `is_venue_member` / `has_venue_permission(..., 'manage_bookings')`, `handle_updated_at` trigger, and `sweep_expired_walk_in_sessions()` RPC).
  - Created `public.venue_pricing_rule_templates` (RLS for `is_venue_member` / `has_venue_permission(..., 'manage_zones')` and `handle_updated_at` trigger).
  - Updated `public.has_valid_operating_hours(JSONB)` to accept overnight windows (`open > close`, e.g., `16:00`–`02:00`) and explicit `is_24h` entries while still rejecting zero-length non-24h windows (`t`, `t`, `f` verified in Postgres).
- *Follow-up note:* Frontend `localStorage` adapters (`partner-occupancy.ts`, `partner-pricing.ts`, `partner-branches.ts`) can now be cut over to these persisted tables in a dedicated wave, and `database.types.ts` can be extended when those queries are wired.

### Verification Results
- `supabase/migrations/20261230132231_partner_operational_persistence_and_hours.sql`: applied locally with `SQL_EXIT=0`; `has_valid_operating_hours` verified (`overnight_ok=t`, `h24_ok=t`, `same_time_rejected=f`).
- `POST http://127.0.0.1:54321/functions/v1/sign-cloudinary-upload` (no auth header): `401 {"error":"Missing Authorization header"}`.
- `npx tsc --noEmit --incremental false` (in `frontend/`): exit `0`.
- `npx eslint` on all 12 modified frontend TS/TSX files: exit `0`.
- Forbidden migrations (`20261230103650`, `20261230112350`, `20261230114356`): **0** content changes.

---

## Cleanup Pass Status (2026-12-30 Medium/Low Pass)

> **Migration hygiene:** `20261230103650_venue_reviews.sql`, `20261230112350_live_venue_feed.sql`, and `20261230114356_venue_posts_scheduling.sql` remain **untouched** (0 content changes).

| Area | Item | Status | Files / Notes |
|---|---|---|---|
| Edge Functions | `invite-team-member` RBAC (`has_venue_permission`), paginated `listUsers()`, `401`/`403` statuses, modern imports | **Closed** | `supabase/functions/invite-team-member/index.ts` |
| Edge Functions | `approve-venue` `has_platform_permission('review_applications')`, UUID-based unique slug, removed hardcoded `POINT(67.0000 24.8600)` (fails `422` pre-invite if coords missing since `venues.coordinates` is `NOT NULL`) | **Closed** | `supabase/functions/approve-venue/index.ts` |
| Edge Functions | `safepay-webhook` fail-closed when `SAFEPAY_WEBHOOK_SECRET` is unset (removed `SAFEPAY_SECRET_KEY` fallback) | **Closed** | `supabase/functions/safepay-webhook/index.ts` |
| Maps API | Aligned `http:`→`https:` short-link handling, structured catch logging, bounded per-IP `429` rate limit | **Closed** | `frontend/src/lib/maps-location.ts`, `frontend/src/app/api/resolve-map-link/route.ts` |
| Multi-Branch | `BranchReadinessModal` URL sync (`handleTabChange`), removed `"https://khel.com"` fallback, removed `as never` casts | **Closed** | `frontend/src/components/partner/branch-editor-view.tsx` |
| Multi-Branch | `BranchSelector` search includes `areaLabel` | **Closed** | `frontend/src/components/partner/branch-selector.tsx` |
| Hours | Removed `as never` cast, routed through `updateVenueOperatingHours`, aligned `hasValidOperatingHours` with overnight + `is_24h` | **Closed** | `frontend/src/components/partner/hours-panel.tsx`, `frontend/src/lib/queries/partner.ts` |
| Layout | Live `{occupied}/{active} occupied` badges, unpositioned rooms visible in `readOnly`, child-unit drag ghost preview, replaced 2 raw checkboxes | **Closed** | `frontend/src/components/partner/resource-layout-editor.tsx`, `frontend/src/components/partner/resources-panel.tsx` |
| Pricing | Schedule-aware `getEffectiveUnitPrice` (days/times/overnight), rollback on toggle/delete failure, cross-type overlap warnings, overnight validation, unified `pkg` badge, `#ex-max` clamping | **Closed** | `frontend/src/lib/partner-pricing.ts`, `frontend/src/components/partner/pricing-panel.tsx` |
| Feed | `profiles` join on submissions (graceful fallback), `Sheet` drawer + compact `Table` + orphaned `Legacy` keys + `<ExportMenu />`, immediate reply/comment/registration sync, awaited `promoteDueScheduledPostsOnServer()`, omitted client-clock `published_at` | **Closed** | `frontend/src/lib/venue-feed.ts`, `frontend/src/lib/queries/feed.ts`, `frontend/src/components/partner/partner-feed-panel.tsx`, `frontend/src/components/feed/live-feed-page.tsx` |
| Reviews | Added `Unreplied` filter pill + count, `#a21c78` `Notice` toast styling | **Closed** | `frontend/src/lib/venue-reviews.ts`, `frontend/src/components/partner/partner-reviews-panel.tsx` |
| Bookings & Overview | `try/catch` around `startWalkIn`/`startWalkInBatch`, expired-session alignment, split `Ending Soon` vs `Grace / Overdue`, wired `Complete` / `Cancel` / `No-show` ledger actions | **Closed** | `frontend/src/components/partner/partner-bookings-page.tsx`, `frontend/src/app/(partner)/partner/dashboard/page.tsx` |
| Team | Wrapped 4 unhandled `mutateAsync` calls in `try/catch` + `ErrorAlert`, removed misplaced `Branch Access Scope` from New Custom Role modal | **Closed** | `frontend/src/app/(partner)/partner/dashboard/team/page.tsx` |
| Profile | Persists name & phone edits via `useUpdateProfileMutation()` instead of `localStorage` | **Closed** | `frontend/src/app/(partner)/partner/dashboard/profile/page.tsx` |
| Legacy UI | Replaced 3 remaining raw checkboxes + migrated all 9 live legacy components to `normalizeError` + `ErrorAlert` + 5s dismissible `Notice` | **Closed** | `resource-designer.tsx`, `venue-extras-manager.tsx`, `court-manager.tsx`, `partner-courts-page.tsx`, `partner-profile-view.tsx`, `partner-resources-page.tsx`, `partner-schedule-page.tsx`, `partner-slot-manager.tsx`, `team-dashboard.tsx` |
| Dead Legacy Files | Confirmed zero imports across `frontend/src/**` (safe to delete in a separate PR) | **Skipped (Dead)** | `draft-venue-setup-wizard.tsx`, `partner-dashboard.tsx`, `venue-manager.tsx` |
| Exports | Reusable `export-data.ts` + `<ExportMenu />` (CSV UTF-8 BOM + lazy `.xlsx`) wired across Feed Submissions, Reviews, Bookings/Walk-Ins, Rooms/Units, Pricing/Extras, and Branches | **Closed** | `export-data.ts`, `export-menu.tsx`, 6 portal surfaces (`xlsx@^0.18.5`) |

### Remaining Follow-Ups (Outside This Pass)
1. **New follow-up SQL migration:** tighten `venue_post_registrations_insert_own` with `vp.status = 'published'`, add verified-play guard + `NOT is_venue_member(venue_id)` on `venue_reviews_insert_own`, constrain `venue_reviews.author_name` server-side, and optionally relax `venues.coordinates NOT NULL` if coordinate-less venue approvals are desired.
2. **DB cutover wave:** wire `partner-occupancy.ts`, `partner-pricing.ts`, `partner-branches.ts`, and `staffAssignments` (fixing email-vs-UUID keying) to the persisted tables created in `20261230132231_partner_operational_persistence_and_hours.sql`, and regenerate `database.types.ts` + call `getAvailableExtraStock` in `initiate-checkout`.
3. **Cloudinary media cleanup:** add a signed server-side delete Edge Function to delete orphaned assets on failed post creation, photo replacement, or post deletion.
4. **Live browser QA pass:** re-run once Chrome remote debugging is approved at `chrome://inspect/#remote-debugging`.
5. **Cleanup PR:** optionally delete the 3 unimported legacy files (`draft-venue-setup-wizard.tsx`, `partner-dashboard.tsx`, `venue-manager.tsx`) and remove stale `"Acid Volt"` comment in `globals.css:76`.

### Final Cleanup Verification
- `npx tsc --noEmit --incremental false` (in `frontend/`): **exit `0`**
- `npx eslint` on all 29 modified frontend TS/TSX files (after fixing `supabase_auth` in `profile/page.tsx` and unused `Building2` in `resource-designer.tsx`): **exit `0` (0 errors, 0 warnings)**
- Forbidden migrations (`20261230103650`, `20261230112350`, `20261230114356`): **0** content changes.
