# Parcel Statistics & Top Customers Wrapped

<!-- impeccable:surface-schema 1 -->

## Target

- Primary: `src/components/parcel-statistics/parcel-statistics-client.tsx`
- Route: `src/app/scans/parcel-insights/page.tsx`
- Related:
  - `src/components/parcel-statistics/australia-parcel-map.tsx`
  - `src/components/parcel-statistics/customer-wrapped-card.tsx`
  - `src/components/parcel-statistics/parcel-bar-charts.tsx`

## Mode

**Operate** — Executive & operational parcel analytics surface for Operations, Account Managers, Marketing, Customer Success, and Franchisees. Scanability, mathematical precision, and immediate visual hierarchy outrank decorative flair.

## Job & Audience

- **Who arrives:** Operations Managers, Account Managers, Marketing, Customer Success, and Franchisees reviewing parcel shipping patterns, destination state mix, lodgement day-of-week peaks, and weight-band distribution.
- **Primary task:** Inspect network-wide ("Top N Combined") and per-customer parcel statistics for the selected period (defaulting to **Monthly**, switchable to **Weekly**, **Monthly**, **Quarterly**, **Yearly**, or **Custom**), optionally scoped by Franchisee or Customer.
- **Success:** Within one glance, the user sees the top destination state, peak shipping day, interstate % crossed, and dominant weight band — then drills into any of the ranked Top 20 customers via the jump index.

## Visual Authority & Palette (MailPlus Light Theme)

Re-skins the dark "Wrapped" HTML reference into the established MailPlus Australia executive reporting palette:

- **Page Canvas:** MailPlus light sage green (`#d0dfcd` / `bg-[#d0dfcd]`), matching `body.logged-in` and `PageHeader` (`text-[#1A3D33]`).
- **Elevated Surfaces (Cards, Filter Bar, Jump Index):** Crisp white (`#ffffff` / `bg-white`) with `border-slate-200/80` and subtle `shadow-sm`.
- **Primary Brand Accent:** MailPlus Navy (`#095c7b`) for active period pills, primary chart bars, state choropleth fills (scaled opacity `0.15`–`0.78`), and `ApplyFiltersButton`.
- **Peak / Highlight Accent:** Amber (`#f59e0b`) for peak day-of-week / peak weight-band bars and callout borders, plus Emerald (`#10b981`) for positive growth/interstate badges.
- **Typography:** Clean sans-serif (`Inter` / system sans) with `tabular-nums` on all percentages, parcel counts, and kilogram figures.

## Layout & Interaction Topology

1. **Page Header (`<PageHeader />`):** Title `"Parcel Statistics & Top Customers"` with subtitle showing the active period range and scope (e.g., `"Monthly view · Dec 2026 · Top 20 customers by parcels sent"`).
2. **Staged Filter & Period Bar (White Card):**
   - **Granularity Segmented Control:** `Weekly` | `Monthly` (default) | `Quarterly` | `Yearly` | `Custom`
   - **Period Selector:** Contextual month/quarter/year/week picker (or start/end date inputs for `Custom`)
   - **Franchisee Filter:** Alphabetically sorted `SearchableSelect` (pinned `"All Franchisees"` at top; auto-locked for Franchisee role)
   - **Top N Selector:** `Top 10` | `Top 20` (default) | `Top 50`
   - **Explicit `<ApplyFiltersButton />`:** Staged via `useStagedFilters` + `onFilterKeyDown` (no reload on every keystroke/select).
3. **Top N Customer Jump Index (White Card):**
   - 2-column (mobile) / 4-column (desktop) compact pill grid (`#1`–`#20` with `#095c7b` rank circle + customer name + share %) that smooth-scrolls to the customer's card, plus a quick customer search filter.
4. **Network / Top N Combined Hero Card (`ALL`) + Ranked Customer Cards (`#1`..`#N`):**
   - **Header:** Rank badge (`ALL` in `#095c7b` or `#1`..`#N` in `#f59e0b` / `#095c7b`), Customer Name, Industry/Franchisee subtitle, and total parcel share badge.
   - **Headline Insight Strip:** Left-bordered (`border-l-4 border-[#095c7b]`) summary sentence in `bg-slate-50` highlighting top state, peak day, % interstate, and most common weight band.
   - **3-Section Responsive Grid:**
     - **Where the Parcels Went:** Interactive Australia SVG Choropleth Map (8 states: WA, NT, SA, QLD, NSW, VIC, TAS, ACT) with hover tooltips, state % labels, hotspot dots, unique suburbs count, and **Top 5 Destinations** horizontal bar list.
     - **Days of the Week:** Vertical column chart (`Mon`–`Sun`) with peak day highlighted in Amber (`#f59e0b`) and others in Navy (`#095c7b`), plus busiest-period note.
     - **Weight Distribution:** **Parcels by Size Booked** vertical bar chart (`≤500g`, `1kg`, `3kg`, `5kg`, `10kg`, `20kg+`) + **Where the Kilograms Went** horizontal state bars + average kg/parcel note.
5. **States:**
   - **Loading:** Skeleton cards matching the 3-section layout (no centered spinner).
   - **Empty:** Helpful empty state explaining no manifested/scanned parcels matched the selected period/franchisee, with a one-click reset to current month.
   - **Print / Export:** Clean `@media print` card break rules (`break-inside: avoid`) and CSV/JSON summary export button.

## Anti-Goals

- No dark-mode `#0d1b2e` background; strictly MailPlus `#d0dfcd` canvas + `#ffffff` cards.
- No un-staged auto-fetching on dropdown/date change; always use `useStagedFilters` + `ApplyFiltersButton`.
- No hardcoded static HTML data; all metrics computed live from Firestore `packages` + `companies` metadata.
