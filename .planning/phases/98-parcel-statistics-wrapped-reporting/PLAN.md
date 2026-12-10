---
phase: 98-parcel-statistics-wrapped-reporting
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/parcel-statistics-types.ts
  - src/lib/parcel-statistics-helper.ts
  - src/app/api/scans/parcel-statistics/route.ts
  - src/app/scans/parcel-insights/page.tsx
  - src/components/parcel-statistics/parcel-statistics-client.tsx
  - src/components/parcel-statistics/australia-parcel-map.tsx
  - src/components/parcel-statistics/customer-wrapped-card.tsx
  - src/components/parcel-statistics/parcel-bar-charts.tsx
  - src/lib/navigation-config.ts
  - src/app/app-layout.tsx
  - src/hooks/use-permissions.tsx
autonomous: true
requirements:
  - PS-API-01
  - PS-PERIOD-01
  - PS-MAP-01
  - PS-CHARTS-01
  - PS-NAV-01
  - PS-DESIGN-01
must_haves:
  truths:
    - "Users can view a live Parcel Statistics & Top Customers reporting page (/scans/parcel-insights) modeled on the Top 20 Wrapped HTML layout, styled in the MailPlus light sage green (#d0dfcd) + crisp white (#ffffff) + Navy (#095c7b) theme"
    - "The report defaults to the current Month (Monthly granularity) and lets users switch between Weekly, Monthly, Quarterly, Yearly, and Custom date ranges using staged filters + ApplyFiltersButton"
    - "Each summary card (Top N Combined + #1..#N customers) displays: headline insight strip, Australia 8-state choropleth SVG map with hotspot dots and Top 5 destination suburbs, Days of the Week vertical bar chart, and Weight distribution (size booked + kg by state)"
    - "The page is accessible from BOTH the 'Products & Usage' main menu and the 'Analytics & Reports' menu item in the sidebar, with role-based permissions and automatic Franchisee scoping"
  artifacts:
    - path: "src/lib/parcel-statistics-types.ts"
      provides: "TypeScript interfaces for granularity (weekly/monthly/quarterly/yearly/custom), customer wrapped stats, state shares, hotspot coordinates, weekday distribution, and weight bands"
    - path: "src/lib/parcel-statistics-helper.ts"
      provides: "Pure aggregation engine: period date-range resolution, postcode-to-state inference, interstate border detection, weight-band bucketing (<=500g, 1kg, 3kg, 5kg, 10kg, 20kg+), and Top N customer ranking"
    - path: "src/app/api/scans/parcel-statistics/route.ts"
      provides: "Authenticated GET endpoint querying Firestore packages (with in-memory + SWR caching and Franchisee scoping) and returning aggregated Parcel Statistics"
    - path: "src/components/parcel-statistics/australia-parcel-map.tsx"
      provides: "Interactive SVG Map of Australia (8 states/territories using clean state paths) with MailPlus Navy choropleth shading, hotspot dots, state % labels, and hover tooltips"
    - path: "src/components/parcel-statistics/customer-wrapped-card.tsx"
      provides: "Wrapped-style analytics card for ALL combined and #1..#N customers with headline callout, map, top 5 destinations, weekday chart, and weight charts"
    - path: "src/app/scans/parcel-insights/page.tsx"
      provides: "Next.js App Router page for Parcel Statistics"
  key_links:
    - from: "src/lib/navigation-config.ts"
      to: "src/app/app-layout.tsx"
      via: "Registers /scans/parcel-insights under both 'products-usage' and 'analytics-reports' navigation groups"
    - from: "src/app/api/scans/parcel-statistics/route.ts"
      to: "src/lib/parcel-statistics-helper.ts"
      via: "Aggregates Firestore packages + companies metadata for the requested granularity/period and franchisee scope"
---

# Phase 98: Parcel Statistics & Top Customers Wrapped Reporting (`/scans/parcel-insights`)

## Goal
Incorporate a live, interactive **Parcel Statistics & Top Customers** reporting page modeled after `2026-12-09-top-20-customer-wrapped_0153.html`, re-themed to the MailPlus Australia light design system (`#d0dfcd` canvas, `#ffffff` cards, `#095c7b` Navy, `#f59e0b` / `#10b981` accents), defaulting to **Monthly** granularity with **Weekly / Monthly / Quarterly / Yearly / Custom** switching, and surfaced in **both** the **Products & Usage** and **Analytics & Reports** menus.

---

## Wave 1: Data Model, Aggregation Engine & API

### Task 1: Types & Pure Aggregation Engine
- **Files:** `src/lib/parcel-statistics-types.ts`, `src/lib/parcel-statistics-helper.ts`
- **Details:**
  - Define `ParcelGranularity = 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom'`.
  - Implement `resolvePeriodRange(granularity, periodKey, customStart, customEnd)` defaulting to the current calendar month (`YYYY-MM`).
  - Support period selectors:
    - `weekly`: ISO week / Monday–Sunday selector
    - `monthly`: Month + Year selector (default)
    - `quarterly`: `Q1`–`Q4` + Year selector
    - `yearly`: Full calendar year selector
    - `custom`: Start Date & End Date inputs
  - Implement destination state normalization from `latestScan.state` with Australian postcode prefix fallback (`2xxx` -> NSW/ACT, `3xxx` -> VIC, `4xxx` -> QLD, `5xxx` -> SA, `6xxx` -> WA, `7xxx` -> TAS, `08xx` -> NT).
  - Compute interstate border crossing % by comparing destination state against the customer/franchisee origin state.
  - Bucket parcel weights into `≤500g`, `1kg`, `3kg`, `5kg`, `10kg`, `20kg+` and compute kg share by destination state + average kg/parcel.
  - Compute lodgement day-of-week (`Mon`–`Sun`) shares, top 5 destination suburbs (`Suburb, STATE`), unique suburb count, and busiest sub-period note.

### Task 2: Authenticated Parcel Statistics API Route
- **Files:** `src/app/api/scans/parcel-statistics/route.ts`
- **Details:**
  - Reuse the auth, role, and Franchisee scoping pattern from `src/app/api/scans/report/route.ts` (`isFranchiseeRole`, `getActiveFranchiseeForUser`, `isCustomerLinkedToLoggedInFranchisee`).
  - Query `packages` within the resolved date window (`latest_scan_at` / `manifested_at` / `sync_date`) using `.select(...)` projection for low memory overhead and 5-minute in-memory response caching.
  - Join `companies` metadata for customer names, industry/category, and origin state, plus `franchisees` list (sorted alphabetically) for the filter dropdown.
  - Return `{ summaryAll, customers, meta: { periodLabel, totalParcels, topSharePct, franchisees, generatedAt } }`.

---

## Wave 2: Impeccable UI Components & Australia SVG Map

### Task 3: Australia SVG Choropleth & Hotspot Map Component
- **Files:** `src/components/parcel-statistics/australia-parcel-map.tsx`
- **Details:**
  - Extract the clean 8-state Australia SVG (`viewBox="0 0 600 556"`) from the reference HTML.
  - Re-theme fills to MailPlus Navy (`#095c7b`) with dynamic `fillOpacity` proportional to each state's parcel share, crisp `#ffffff` / `#cbd5e1` state borders, and accessible contrast labels (`WA 11%`, `QLD 30%`, etc.).
  - Render delivery hotspot circles using Amber (`#f59e0b`) / Navy (`#095c7b`) with interactive hover tooltips showing state/suburb share.

### Task 4: Wrapped Customer Card & Bar Charts
- **Files:** `src/components/parcel-statistics/parcel-bar-charts.tsx`, `src/components/parcel-statistics/customer-wrapped-card.tsx`
- **Details:**
  - `HorizontalShareBars`: Clean horizontal progress bars for Top 5 Destinations and Where the Kilograms Went, with `tabular-nums` right-aligned percentages.
  - `VerticalPeakChart`: 7-day (`Mon`–`Sun`) and 6-band Weight (`≤500g`–`20kg+`) vertical column charts where the peak column is highlighted in Amber (`#f59e0b`) and other columns in MailPlus Navy (`#095c7b`).
  - `CustomerWrappedCard`: Renders the rank badge (`ALL` or `#1`..`#N`), customer name & industry, headline insight strip, Australia map + Top 5 destinations, Days of the week chart, and Weight section, with a "Back to top" anchor link and print-friendly layout (`break-inside: avoid`).

### Task 5: Main Client Workspace & Page Route
- **Files:** `src/components/parcel-statistics/parcel-statistics-client.tsx`, `src/app/scans/parcel-insights/page.tsx`
- **Details:**
  - Wrap with `<PageHeader title="Parcel Statistics" subtitle="..." />` on the `#d0dfcd` page canvas.
  - Implement staged filters (`useStagedFilters`) + `<ApplyFiltersButton />` + `onFilterKeyDown`:
    - Granularity switcher (`Weekly` / `Monthly` [default] / `Quarterly` / `Yearly` / `Custom`)
    - Period picker + Top N selector (`10` / `20` [default] / `50`)
    - Alphabetically sorted, searchable Franchisee dropdown (`SearchableSelect` with `"All Franchisees"` pinned at top)
    - Optional Customer search filter + CSV export / Print view button
  - Render the `#1`–`#N` Jump Index card, followed by the `ALL` Combined Hero card and ranked `#1`..`#N` cards, plus skeleton loading states and empty state.

---

## Wave 3: Dual-Menu Navigation & Permissions Integration

### Task 6: Register in Both "Products & Usage" and "Analytics & Reports" Menus
- **Files:** `src/lib/navigation-config.ts`, `src/app/app-layout.tsx`, `src/hooks/use-permissions.tsx`
- **Details:**
  - Add feature `{ id: 'parcelStatistics', label: 'Parcel Statistics', category: 'Products & Usage', route: '/scans/parcel-insights', parentFeatureId: 'scans' }` in `APP_FEATURES` (`src/lib/navigation-config.ts`).
  - Add **two** navigation entries in `DEFAULT_NAV_ITEMS` (`src/lib/navigation-config.ts`) pointing to `/scans/parcel-insights`:
    1. Under `defaultGroup: 'products-usage'` (`id: '/scans/parcel-insights'`, `label: 'Parcel Statistics'`, `iconName: 'BarChart3'`, `featureId: 'parcelStatistics'`)
    2. Under `defaultGroup: 'analytics-reports'` (`id: '/scans/parcel-insights#analytics'` or unique nav id with `defaultHref: '/scans/parcel-insights'`, `label: 'Parcel Statistics'`, `iconName: 'BarChart3'`, `featureId: 'parcelStatistics'`)
  - Register `/scans/parcel-insights` in `app-layout.tsx` route metadata (`PAGE_TITLES` / category mapping) and ensure `DEFAULT_ROLE_ACCESS` in `use-permissions.tsx` grants access to the appropriate roles (Superadmin, Marketing, Operations, Account Managers, Customer Success, Sales Manager, Franchisee).

---

## Verification
1. Run `npm run typecheck` (or `npx tsc --noEmit`) to verify zero TypeScript errors.
2. Run unit tests for `src/lib/parcel-statistics-helper.ts` covering granularity date ranges (`weekly`, `monthly`, `quarterly`, `yearly`, `custom`), postcode-to-state fallback, weight-band bucketing, and Top N ranking.
3. Run `/Users/ankithravindran/.gemini/config/skills/impeccable/scripts/impeccable detect --json` on the new UI files after implementation.
4. Visually verify `/scans/parcel-insights` in the browser:
   - Light sage green `#d0dfcd` background + crisp white `#ffffff` cards + `#095c7b` Navy accents.
   - Defaults to current month (`Monthly`), switches cleanly to `Weekly`, `Quarterly`, `Yearly`, `Custom` on **Apply Filters**.
   - Appears in **both** `Products & Usage` and `Analytics & Reports` sidebar menus (expanded and collapsed flyouts).
