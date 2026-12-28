---
phase: 100-partner-location-lodgement-scan-monitor
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/partner-lodgement-scans.ts
  - src/app/scans/partner-lodgements/page.tsx
  - src/components/scans/partner-lodgements-client.tsx
  - src/lib/navigation-config.ts
  - src/lib/page-titles.ts
  - src/app/app-layout.tsx
  - src/hooks/use-permissions.tsx
autonomous: true
requirements:
  - PLS-DATA-01
  - PLS-HIGHLIGHT-01
  - PLS-FILTER-01
  - PLS-SYNC-01
  - PLS-EXPORT-01
  - PLS-NAV-01
  - PLS-DESIGN-01
must_haves:
  truths:
    - "Users can view /scans/partner-lodgements showing barcodes lodged at a Partner Location (depot_id matching partner_locations or Lodgement scan at a partner location) where courier is TGE or StarTrack"
    - "Each barcode displays whether a real-time external carrier scan event exists from TGE/StarTrack, with barcodes missing external scan events (no real_time_status, 'Unknown', or 'Shipping information approved...') highlighted in a distinct amber row tint (bg-amber-50/85 + border-l-4 border-l-amber-500) and status badge"
    - "Users can filter using staged filters (useStagedFilters + ApplyFiltersButton) by Partner Location (searchable), Courier (TGE / StarTrack), Franchisee (alphabetical + searchable), Date Range, Barcode/Connote, and Missing External Scan Only"
    - "Users can trigger single-row or bulk real-time tracking syncs via /api/tracking and export filtered/un-scanned rows to CSV"
    - "The page follows MailPlus UI/UX rules (#d0dfcd sage green canvas, crisp white cards, #095c7b navy accents, <PageHeader />, <FullScreenLoader />) and is registered in Products & Usage navigation with Franchisee scoping"
  artifacts:
    - path: "src/lib/partner-lodgement-scans.ts"
      provides: "Pure helpers for detecting partner-location lodgements, normalizing TGE/StarTrack courier names, and classifying missing external carrier scan events"
    - path: "src/app/scans/partner-lodgements/page.tsx"
      provides: "Next.js Server Component route with metadata.title = 'Partner Location Lodgements' rendering PartnerLodgementsClient"
    - path: "src/components/scans/partner-lodgements-client.tsx"
      provides: "Operate-mode client view with KPI strip, staged filters, highlighted barcode table, expandable scan history, single/bulk /api/tracking sync, and CSV export"
  key_links:
    - from: "src/components/scans/partner-lodgements-client.tsx"
      to: "/api/tracking"
      via: "Single-row and bulk real-time status refresh calls updating package real_time_status in state and Firestore"
    - from: "src/lib/navigation-config.ts"
      to: "src/app/app-layout.tsx"
      via: "Registers /scans/partner-lodgements under Products & Usage with scans/partnerLodgements permission and Franchisee scoping"
---

# Phase 100: Partner Location Lodgements & External Scan Monitor (`/scans/partner-lodgements`)

## Goal
Build a dedicated Operate-mode operational monitoring page at `/scans/partner-lodgements` that surfaces all **TGE** and **StarTrack** barcodes lodged at a **Partner Location** (`depot_id` matching `partner_locations` or a `Lodgement` scan at a partner location), displays their real-time external carrier scan status, and **visually highlights barcodes with no external scan events** so Operations, Support, and Franchisees can immediately triage, sync live tracking, and export stalled parcels.

---

## Wave 1: Pure Classification Helpers & Data Model

### Task 1: Partner Lodgement & External Scan Classification Helpers
- **File:** `src/lib/partner-lodgement-scans.ts`
- **Details:**
  - Define normalized courier matcher `normalizePartnerCourier(courierName?: string): 'StarTrack' | 'TGE' | null`:
    - Matches `startrack` / `star track` -> `'StarTrack'`
    - Matches `tge` / `toll` / `team global express` -> `'TGE'`
  - Define `getPartnerLodgementInfo(pkg, partnerLocationMap)`:
    - Inspects `pkg.scans` (prioritizing `scan_type` containing `'lodgement'`, falling back to any scan with `depot_id` present in `partnerLocationMap`).
    - Returns `{ isPartnerLodged: boolean, partnerLocationId: string, partnerLocationName: string, lodgementDate: string | null, courier: 'StarTrack' | 'TGE' | null }`.
  - Define `hasExternalCarrierScan(pkg)`:
    - Returns `false` when `!pkg.real_time_status || !pkg.real_time_status.status` or when status lowercased is `'unknown'` or includes `'shipping information approved'` (mirroring and extending `isMissingRealTimeStatus` from `src/components/scans/scans-client.tsx`).
    - Returns `true` when a real-time external scan status exists (e.g., `In transit`, `Picked up`, `On board for delivery`, `Delivered`, `Futile`, etc.).
  - Add unit tests in `src/lib/partner-lodgement-scans.test.ts` covering TGE/StarTrack matching, partner location matching, and missing-vs-confirmed external scan classification.

---

## Wave 2: Page Route, Operate UI & Real-Time Sync Workflows

### Task 2: Next.js Route & Metadata
- **File:** `src/app/scans/partner-lodgements/page.tsx`
- **Details:**
  - Server Component exporting `metadata: Metadata = { title: 'Partner Location Lodgements' }` (aligning 1:1 with `<PageHeader title="Partner Location Lodgements" />`).
  - Renders `<PartnerLodgementsClient />`.

### Task 3: Partner Lodgements Client Component (Impeccable Operate Design)
- **File:** `src/components/scans/partner-lodgements-client.tsx`
- **Design & UX Specifications:**
  - **Page Canvas & Chrome:**
    - Outer wrapper uses MailPlus light sage green (`bg-[#d0dfcd]` / inherited `bg-background`).
    - `<PageHeader title="Partner Location Lodgements" subtitle="Monitor TGE & StarTrack barcodes lodged at partner locations and identify parcels missing external carrier scans." />`.
    - Initial load and auth/permission gate use `<FullScreenLoader />` from `@/components/ui/loader` (never full-page skeletons).
  - **Summary KPI Strip (4 crisp white cards):**
    1. `Partner Lodgements` — total TGE/StarTrack barcodes lodged at partner locations in current scope (`tabular-nums`).
    2. `No External Scan` — amber-accented card (`border-amber-300 bg-amber-50/40`) showing count and `%` of lodged barcodes missing TGE/StarTrack external scan events.
    3. `External Scan Confirmed` — emerald/navy count of barcodes with active carrier tracking events.
    4. `Partner Locations` — count of distinct partner locations represented.
  - **Staged Filter Bar (`useStagedFilters` + `ApplyFiltersButton` + `onFilterKeyDown`):**
    - **Search:** Barcode or Connote number input (supports Enter key via `onFilterKeyDown`).
    - **Partner Location:** `SearchableSelect` / `MultiSelectCombobox` populated from `partner_locations` (alphabetical, "All Partner Locations" pinned).
    - **Courier:** `SearchableSelect` (`All (TGE & StarTrack)`, `StarTrack`, `TGE`).
    - **Franchisee:** `SearchableSelect` sorted alphabetically with `localeCompare(..., { numeric: true })`, "All Franchisees" pinned at top (auto-locked/scoped when logged in as Franchisee).
    - **Date Range:** Preset selector (`Today`, `Yesterday`, `This Week`, `Last Week`, `This Month`, `Last 6 Months`, `Custom`) + custom date input.
    - **Missing External Scan Only:** Explicit toggle/checkbox staged with filters.
  - **Highlighted Barcode Table (Crisp white card `bg-white rounded-xl border border-slate-200/80`):**
    - **Row Highlighting Rule:**
      - Barcodes with **no external scan events from TGE/StarTrack** (`!hasExternalCarrierScan(pkg)`) render with `bg-amber-50/85 hover:bg-amber-100/80 border-l-4 border-l-amber-500` and a distinct amber pill (`No External Scan` + `AlertTriangle` icon, showing `Unknown` / `Approved Only` sub-label).
      - Barcodes **with external scan events** render on `bg-white hover:bg-slate-50/80` with a sky/navy pill (in-transit) or emerald pill (delivered), plus `last_location` and `updated_at`.
    - **Columns:** Select checkbox, Expand chevron, `Barcode` (monospace + copy), `Connote`, `Partner Location` (name + `depot_id`), `Lodged Date`, `Courier & Speed`, `MailPlus Scan`, `External Carrier Status (TGE / StarTrack)`, `Customer`, `Franchisee`, `Actions` (inline `Sync` button).
    - **Expandable Row Detail:** Package Details, Delivery & Partner Location Details, Recipient Details, and Scan History sub-table (consistent with `scans-client.tsx`).
  - **Bulk & Single Real-Time Sync + CSV Export:**
    - Row-level `Sync` button and bulk `Sync Selected` action calling `/api/tracking?identifier=...&packageId=...` (with per-row loading state and progress toast).
    - `Export CSV` button gated via `useExportAccess('marketing_scans', 'Partner Location Lodgements')`, exporting barcode, connote, partner location, courier, MailPlus scan, external scan status, last location, customer, and franchisee.

---

## Wave 3: Navigation, Permissions & Verification

### Task 4: Navigation, Page Titles & Permissions Registration
- **Files:** `src/lib/navigation-config.ts`, `src/lib/page-titles.ts`, `src/app/app-layout.tsx`, `src/hooks/use-permissions.tsx`
- **Details:**
  - Add `/scans/partner-lodgements` (`Partner Location Lodgements`) to `Products & Usage` in `navigation-config.ts` and `app-layout.tsx` (using `MapPin` or `ScanLine` icon), accessible to Admin, Operations, Customer Service/Success, and Franchisee roles (`canView('scans')` / `isFranchiseeRole`).
  - Register `'/scans/partner-lodgements': 'Partner Location Lodgements'` in `src/lib/page-titles.ts`.

### Task 5: Verification
- Run unit tests for `src/lib/partner-lodgement-scans.test.ts`.
- Run `npm run typecheck` / `npx tsc --noEmit` and `npm run lint` to confirm zero TypeScript or lint errors.
- Once implemented, run `/Users/ankithravindran/.gemini/config/skills/impeccable/scripts/impeccable detect --json src/app/scans/partner-lodgements/page.tsx src/components/scans/partner-lodgements-client.tsx` and visually verify the rendered page on desktop and mobile viewports.
