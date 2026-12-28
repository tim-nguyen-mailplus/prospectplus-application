---
phase: 102-multi-day-avg-sweep-and-date-range-ux
plan: 01
type: execute
wave: 1
depends_on:
  - 101-partner-location-carrier-sweep-and-late-lodgement
files_modified:
  - src/lib/partner-lodgement-scans.ts
  - src/lib/partner-lodgement-scans.test.ts
  - src/app/api/scans/partner-lodgements/route.ts
  - src/components/scans/partner-lodgements-client.tsx
autonomous: true
requirements:
  - PLS-AVG-SWEEP-01
  - PLS-MULTI-DATE-01
  - PLS-UI-SWEEP-01
  - PLS-DRAWER-DAY-01
must_haves:
  truths:
    - "When a single day is selected (Today, Yesterday, or Custom Range with Start === End), the Grouped Table shows that exact day's Sweep Time (or Missed Sweep / Awaiting Sweep)"
    - "When multiple days are selected (This Month, This Week, Last Week, Last Month, Last 6 Months, or Custom Range with Start < End), the Grouped Table shows the Average Sweep Time across all swept days in the selected range, plus swept-day count"
    - "Late Lodgements are always calculated per-day against each day's own sweep time and summed across the selected dates"
    - "Missed Sweeps count the number of location-days with zero external scans across the selected dates"
    - "Users can select a multi-day Custom Date Range (Start Date to End Date) in the staged filter bar, and click any day chip inside the Slide-Over Drawer to filter barcodes to that specific day"
  artifacts:
    - path: "src/lib/partner-lodgement-scans.ts"
      provides: "calculateAverageSweepTimeOfDay helper computing mean time-of-day (in Australia/Sydney) across swept days for a location"
    - path: "src/app/api/scans/partner-lodgements/route.ts"
      provides: "Supports startDate & endDate query params for multi-day custom date ranges (in addition to single customDate and preset ranges)"
    - path: "src/components/scans/partner-lodgements-client.tsx"
      provides: "Single-day vs Multi-day adaptive Sweep Time column, Start/End custom date range inputs, and clickable day-filter chips in the Slide-Over Drawer"
  key_links:
    - from: "src/components/scans/partner-lodgements-client.tsx"
      to: "/api/scans/partner-lodgements"
      via: "Sends dateRange + startDate/endDate when Custom Range is selected"
---

# Phase 102: Multi-Day Average Sweep Time, Custom Date Range & Day-Level Drill-Down

## Goal
Align the Sweep Time, Late Lodgement, and Missed Sweep UX across **single-day** vs. **multi-day** views (defaulting to `This Month` and supporting custom multi-date ranges):
- **Single-Day View:** Shows that specific day's **Sweep Time** (or `Missed Sweep` / `Awaiting Sweep`).
- **Multi-Day View (`This Month`, `This Week`, Custom Range):** Shows the **Average Sweep Time** across all swept days in the selected range, while **Late Lodgements** and **Missed Sweeps** remain strictly evaluated **per day** and aggregated across the range.

---

## Behavioral Matrix: Single-Day vs. Multi-Day

| Metric | Single Day (`Today`, `Yesterday`, `Start === End`) | Multiple Days (`This Month`, `This Week`, `Start < End`) |
|---|---|---|
| **Grouped Table Header** | `Sweep Time` | `Avg Sweep Time` |
| **Grouped Table Cell** | `Sweep 04:15 pm` (or `Missed Sweep` / `Awaiting Sweep`) + `Lodged <latest>` | `Avg 04:12 pm` (`18 swept days · Latest 05:21 pm`) |
| **Late Lodgements** | Barcodes lodged after that day's sweep time | Sum of barcodes lodged after each respective day's own sweep time |
| **Missed Sweeps** | `Missed` (if 0 external scans on that day) or `None` | Count of days in range with 0 external scans (e.g. `1 Day` of `14`) |
| **Drawer Day Strip** | Shows that single day's sweep status | Shows all days in range as clickable chips (`All Days` or click `2026-12-23` to filter drawer to that day's barcodes) |

---

## Wave 1: Average Sweep Helper & Multi-Date API Support

### Task 1: Average Sweep Time Helper
- **File:** `src/lib/partner-lodgement-scans.ts`
- **Details:**
  - Add `calculateAverageSweepTime(summaries: DailyPartnerSweepSummary[]): { avgTimeLabel: string | null; sweptDaysCount: number; earliestTimeLabel: string | null; latestTimeLabel: string | null }`:
    - Extracts `Australia/Sydney` minutes-since-midnight for each `DailyPartnerSweepSummary` where `sweepTime !== null`.
    - Computes the arithmetic mean (`Math.round(sum / count)`) and formats as `hh:mm am/pm`.
    - Also returns `sweptDaysCount` and `earliestTimeLabel` / `latestTimeLabel` for tooltip/sub-label context.
  - Add unit tests in `src/lib/partner-lodgement-scans.test.ts` verifying mean calculation across multiple days (e.g., `15:00` + `16:00` -> `03:30 pm`).

### Task 2: Multi-Day Custom Date Range in API
- **File:** `src/app/api/scans/partner-lodgements/route.ts`
- **Details:**
  - Support `startDate` and `endDate` (`YYYY-MM-DD`) when `dateRange === 'custom'` (falling back to single `customDate` if only one date is provided).
  - Resolve `actualStart` (`00:00:00` in `Australia/Sydney` / UTC margin) and `actualEnd` (`23:59:59.999`), and trim `cls.lodgementDate` to `[actualStart, actualEnd]`.

---

## Wave 2: Adaptive Sweep UX & Drawer Day-Chip Filtering

### Task 3: Single-Day vs. Multi-Day UI & Drawer Day Filter
- **File:** `src/components/scans/partner-lodgements-client.tsx`
- **Details:**
  - **Staged Filter Bar:** When `Date Range` is `Custom`, show `From` (`startDate`) and `To` (`endDate`) date inputs (supporting single-day `From === To` or multi-day `From < To`).
  - **Adaptive Column Header & Cell:**
    - Detect `isSingleDayView` (`dateRange === 'today' || dateRange === 'yesterday' || (dateRange === 'custom' && startDate === endDate)`).
    - Header switches between `Sweep Time` (single-day) and `Avg Sweep Time` (multi-day).
    - Multi-day cell displays `Avg <avgTimeLabel>` with `<sweptDaysCount> swept days` (or `Missed Sweep` if `sweptDaysCount === 0` and missed days > 0).
  - **Slide-Over Drawer Day-Chip Filter:**
    - Add `drawerSelectedDay: string | null` state (`null` = All Days).
    - Make each day chip in the **Daily Carrier Sweep Times** strip clickable (active chip styled in `#095c7b` navy, missed-sweep chips in red, with an `All Days` reset chip) so clicking `2026-12-23` immediately filters the drawer's barcode table to that day!

---

## Wave 3: Verification
- Run unit tests for `calculateAverageSweepTime` via `npx tsx`.
- Run `npx tsc --noEmit` and `impeccable detect --json` on modified UI files.
