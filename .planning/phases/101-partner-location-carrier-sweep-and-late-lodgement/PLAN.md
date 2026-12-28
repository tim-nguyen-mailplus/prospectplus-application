---
phase: 101-partner-location-carrier-sweep-and-late-lodgement
plan: 01
type: execute
wave: 1
depends_on:
  - 100-partner-location-lodgement-scan-monitor
files_modified:
  - src/lib/partner-lodgement-scans.ts
  - src/lib/partner-lodgement-scans.test.ts
  - src/app/api/tracking/route.ts
  - src/components/scans/partner-lodgements-client.tsx
  - scripts/backfill-partner-sweeps.ts
autonomous: true
requirements:
  - PLS-SWEEP-01
  - PLS-LATE-01
  - PLS-MISSED-01
  - PLS-BACKFILL-01
  - PLS-TRACKING-01
  - PLS-UI-01
  - PLS-EXPORT-02
must_haves:
  truths:
    - "For each (partnerLocationId, calendar day in Australia/Sydney), the system calculates the external carrier's sweep time using first_external_scan_at (or same-day real_time_status.updated_at), falling back to last_collected_lodgement when later delivery scans overwrote updated_at"
    - "Going forward, /api/tracking preserves first_external_scan_at on real_time_status (set once on the first non-Unknown external scan and never overwritten by subsequent Delivered updates)"
    - "If a past (partnerLocationId, day) has lodged barcodes and zero external carrier scans (excluding manual/ghost overrides), that location-day is flagged as a Missed Sweep; for the current day before end-of-day/expected sweep, it shows 'Awaiting Sweep' instead of prematurely flagging Missed Sweep"
    - "Any barcode lodged at a partner location after that day's calculated sweep time is marked as 'Late Lodgement' with minutes-after-sweep context"
    - "A one-off backfill script (scripts/backfill-partner-sweeps.ts) can backdate historical sweep times, Missed Sweep days, and Late Lodgement flags into Firestore (partner_location_daily_sweeps + packages.sweep_evaluation) with --dry-run support"
  artifacts:
    - path: "src/lib/partner-lodgement-scans.ts"
      provides: "Pure daily sweep calculation engine (calculateDailyPartnerSweeps), Late Lodgement classification, and Missed Sweep / Awaiting Sweep detection"
    - path: "src/lib/partner-lodgement-scans.test.ts"
      provides: "Unit tests covering first_external_scan_at, same-day sweep inference, last_collected_lodgement fallback, Late Lodgement flagging, and Missed Sweep vs Awaiting Sweep"
    - path: "src/app/api/tracking/route.ts"
      provides: "Preserves real_time_status.first_external_scan_at moving forward when external carrier scans arrive"
    - path: "scripts/backfill-partner-sweeps.ts"
      provides: "One-off historical backfill script (--dry-run, --from YYYY-MM-DD) writing partner_location_daily_sweeps and packages.sweep_evaluation"
    - path: "src/components/scans/partner-lodgements-client.tsx"
      provides: "UI displaying Missed Sweeps & Late Lodgements in the reporting strip, grouped table, slide-over drawer daily sweep headers, and CSV export"
  key_links:
    - from: "src/app/api/tracking/route.ts"
      to: "src/lib/partner-lodgement-scans.ts"
      via: "Stores first_external_scan_at on packages.real_time_status so future sweep calculations have exact pickup/first-scan timestamps"
    - from: "scripts/backfill-partner-sweeps.ts"
      to: "src/lib/partner-lodgement-scans.ts"
      via: "Reuses calculateDailyPartnerSweeps to backdate historical packages and partner_location_daily_sweeps"
---

# Phase 101: Partner Location Carrier Sweep Time, Late Lodgement & Missed Sweep Detection

## Goal
Extend `/scans/partner-lodgements` and tracking persistence so Operations and Franchisees can see, for every Partner Location and each day:
1. The **calculated external carrier sweep time** at that partner location on that day,
2. Whether any barcode was lodged **after** the sweep time (**"Late Lodgement"**), and
3. Whether the external carrier **missed the sweep** entirely for that location on that day (**"Missed Sweep"**),
4. With **one-off historical backdating** (`scripts/backfill-partner-sweeps.ts`) and **accurate forward-looking sweep calculation** (`/api/tracking` preserving `first_external_scan_at`).

---

## How Sweep Time Is Calculated Moving Forwards

1. **Preserving `first_external_scan_at` Alongside Latest Carrier Scan in `/api/tracking`:**
   - `real_time_status.status`, `real_time_status.delivered`, `real_time_status.last_location`, and `real_time_status.updated_at` **continue to store and display the latest external carrier scan** (including `Delivered`) — this existing behavior is untouched.
   - Moving forwards, `/api/tracking/route.ts` adds `real_time_status.first_external_scan_at` as an **additional field** alongside `updated_at`: set once on the first real external scan (not `Unknown` and not `"Shipping information approved..."`) and never overwritten when later `In transit` or `Delivered` updates arrive.
2. **Per-Location, Per-Day Sweep Time Resolution (`Australia/Sydney`):**
   - For each `(partnerLocationId, dayKey)`:
     - **Tier 1 (`same_day_external_scan`):** Use the earliest same-day external scan timestamp (`first_external_scan_at` or `real_time_status.updated_at` whose `Australia/Sydney` date equals `dayKey`, excluding `manual` and `ghost_parcel`).
     - **Tier 2 (`last_collected_lodgement` fallback for older/already-delivered parcels without `first_external_scan_at`):** Use the **latest `lodgementDate`** among parcels lodged on `dayKey` that received a real external carrier scan — representing the latest known lodgement collected in that day's sweep.
     - **Tier 3 (`none`):** Zero real external scans on that `(partnerLocationId, dayKey)`.
3. **Missed Sweep vs. Awaiting Sweep:**
   - If `externallyScannedCount === 0` (and there is at least 1 unresolved non-ghost, non-manual parcel):
     - For **past days** (`dayKey < todaySydney`), or **today after 18:00 `Australia/Sydney`**, flag as **`Missed Sweep`**.
     - For **today before 18:00 `Australia/Sydney`**, show **`Awaiting Sweep`** so morning/midday lodgements are not prematurely flagged as missed.
4. **Late Lodgement:**
   - Any barcode on `(partnerLocationId, dayKey)` with `lodgementDate > sweepTime` is marked **`Late Lodgement`** (`isLateLodgement: true`, `minutesAfterSweep`).

---

## Wave 1: Pure Sweep Calculation Engine & Tracking Timestamp Preservation

### Task 1: Daily Sweep Time, Late Lodgement & Missed Sweep Helpers
- **File:** `src/lib/partner-lodgement-scans.ts`
- **Details:**
  - Add `toSydneyDateKey(isoDate?: string | null): string | null` (`YYYY-MM-DD` in `Australia/Sydney`).
  - Add `DailyPartnerSweepSummary` (`partnerLocationId`, `dayKey`, `sweepTime`, `sweepTimeSource`, `sweepStatus: 'swept' | 'missed' | 'awaiting'`, `totalLodged`, `externallyScannedCount`, `lateLodgementCount`).
  - Implement `calculateDailyPartnerSweeps(items, referenceNow?)` returning per-location-day sweep summaries and per-item `{ isLateLodgement, minutesAfterSweep, sweepSummary }`.

### Task 2: Add `first_external_scan_at` While Keeping Latest Carrier Scan Untouched
- **File:** `src/app/api/tracking/route.ts`
- **Details:**
  - Read existing `real_time_status.first_external_scan_at` on `packages/{packageId}` before writing.
  - Keep `status`, `delivered`, `last_location`, and `updated_at` updating to the **latest** carrier scan (including `Delivered`) exactly as before.
  - If `first_external_scan_at` is not yet set and the incoming status is a real external scan (not `Unknown`, not `Shipping information approved...`), also persist `first_external_scan_at = updated_at` (and preserve it on all subsequent updates).

### Task 3: Unit Tests
- **File:** `src/lib/partner-lodgement-scans.test.ts`
- **Details:**
  - Test `first_external_scan_at` / same-day sweep inference and `Late Lodgement` flagging.
  - Test `last_collected_lodgement` fallback when `updated_at` moved to a later day.
  - Test `Missed Sweep` on past days vs `Awaiting Sweep` on current day before 18:00.

---

## Wave 2: One-Off Historical Backfill Script

### Task 4: Backdate Historical Sweeps & Late Lodgements
- **File:** `scripts/backfill-partner-sweeps.ts`
- **Details:**
  - CLI flags: `--from YYYY-MM-DD` (default: 60 days ago), `--dry-run` (default: prints summary without writing), `--write` (commits batched Firestore writes).
  - Loads `partner_locations` and `packages` from `--from` onward, classifies via `classifyPartnerLodgementPackage`, and runs `calculateDailyPartnerSweeps`.
  - Writes:
    1. `partner_location_daily_sweeps/{partnerLocationId}_{dayKey}` with daily sweep time, source, status (`swept` / `missed`), and counts.
    2. `packages/{code}.sweep_evaluation` with `{ dayKey, partnerLocationId, sweepTime, sweepTimeSource, isLateLodgement, minutesAfterSweep, isMissedSweepDay, evaluatedAt }`.

---

## Wave 3: UI Integration & Reporting

### Task 5: Reporting Strip, Grouped Table & Slide-Over Drawer Updates
- **File:** `src/components/scans/partner-lodgements-client.tsx`
- **Details:**
  - **Operational Reporting Strip:** Display `Late Lodgements` count and `Missed Sweep Days` count.
  - **Grouped Partner Locations Table:** Add `Late Lodgements` and `Missed Sweeps` columns (`tabular-nums`), surfacing locations with missed sweeps or missing external scans at the top.
  - **Slide-Over Drawer (per Partner Location):**
    - Keep the **External Carrier Scan** column displaying the **latest** carrier scan (`Delivered`, `In transit`, `last_location`, `updated_at`) unchanged.
    - Show per-day sweep summary headers (`YYYY-MM-DD` · `Sweep: 3:42 PM` or `Missed Sweep` / `Awaiting Sweep`).
    - Show **`Late Lodgement`** badge (`bg-orange-100 text-orange-900 border-orange-300`) with `+<N>m after sweep` on late barcodes.
    - Add a `Late Lodgement Only` filter toggle and include `Calculated Sweep Time`, `Late Lodgement`, and `Sweep Status` in CSV export.

---

## Wave 4: Verification
- Run unit tests via `npx tsx`.
- Run `scripts/backfill-partner-sweeps.ts --dry-run` against Firestore to verify historical sweep counts before writing.
- Run `npx tsc --noEmit` and `impeccable detect --json` on modified UI files.
