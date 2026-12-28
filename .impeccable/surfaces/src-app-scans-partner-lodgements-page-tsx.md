---
version: 1
slug: "src-app-scans-partner-lodgements-page-tsx"
primary_target: "src/app/scans/partner-lodgements/page.tsx"
related_targets: ["src/components/scans/partner-lodgements-client.tsx"]
---

# Partner Location Lodgements & External Scan Monitor

## Scope and Mode
- **Surface:** `src/app/scans/partner-lodgements/page.tsx` (`src/components/scans/partner-lodgements-client.tsx`)
- **Mode:** Operate (high-frequency operational triage and carrier exception monitoring)
- **Visual Authority:** Inherited MailPlus Australia Design System (`#d0dfcd` sage green canvas, `#ffffff` elevated cards/tables, `#095c7b` brand navy, `#f59e0b` amber alert, `#10b981` emerald delivered, `tabular-nums` for barcodes/counts/dates).

## Job and Audience
- **Audience:** Operations Managers, Customer Support, SuperAdmins, and Franchisees (automatically scoped to their own franchisee/customers).
- **Primary Task:** Identify barcodes lodged at Partner Locations (`depot_id` matching `partner_locations` or `Lodgement` scan at a partner location) for **TGE** and **StarTrack**, verify whether each barcode has received a real-time external carrier scan event, triage un-scanned parcels highlighted in amber, and trigger single or bulk `/api/tracking` syncs or CSV exports.

## Selected Direction & Layout
- **KPI Strip:** 4-card summary row (`Total Partner Lodgements`, `Missing External Scan`, `External Scan Confirmed`, `Active Partner Locations`) with `tabular-nums` counts.
- **Staged Filter Bar:** `useStagedFilters` + `ApplyFiltersButton` + `onFilterKeyDown` with searchable `SearchableSelect` / `MultiSelectCombobox` controls for Partner Location, Courier (`TGE`, `StarTrack`), Franchisee (alphabetically sorted, "All Franchisees" pinned), Date Range, Barcode/Connote search, and "Missing External Scan Only" toggle.
- **Highlighted Data Table:**
  - Rows **missing external TGE/StarTrack scan events** (`real_time_status` absent, `Unknown`, or `"Shipping information approved..."`) are highlighted with `bg-amber-50/85 hover:bg-amber-100/80` and a `border-l-4 border-l-amber-500` left accent, paired with an amber `No External Scan` badge.
  - Rows with confirmed external carrier scans sit on crisp `bg-white` with sky/navy (in-transit) or emerald (delivered) status badges, last location, and timestamp.
  - Expandable row drawer shows Package, Partner Location/Delivery, Recipient, and Scan History details.
- **Loading & States:** `<FullScreenLoader />` on initial load; localized table `<Skeleton>` on filter refreshes; clear empty state explaining active filter scope.

## Direction contract
- **THESIS:** An operational exception-first lodgement ledger that surfaces un-scanned TGE and StarTrack partner-location parcels through unmistakable amber row highlighting rather than burying carrier gaps inside generic scan logs.
- **OWN-WORLD:** MailPlus `#d0dfcd` sage green canvas, crisp `#ffffff` cards, `#095c7b` navy primary actions, `#f59e0b` amber row-wash + left-border accent for missing external scans, and `#10b981` emerald for confirmed deliveries.
- **STORY:** Ops or a Franchisee opens `/scans/partner-lodgements`, sees the exact count of partner-lodged TGE/StarTrack parcels awaiting an external carrier scan, filters to a depot or franchisee, syncs live tracking in bulk or per-row, and exports or tickets stalled parcels.
- **FIRST VIEWPORT:** `<PageHeader title="Partner Location Lodgements" />`, 4-column KPI strip, staged filter toolbar with `ApplyFiltersButton`, and the highlighted barcode table with bulk sync and CSV export controls.
- **FORM:** Established MailPlus Operate Table & Filter Ledger; `seed: none (established-world)`.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
