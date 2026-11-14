# Phase 27: Enforce "Apply Filters" Button & Deferred Reload Across All Filter Regions — Research

**Researched:** 2026-11-14
**Scope:** Full codebase audit of `src/app/` (~152 `page.tsx` routes) and `src/components/`

---

## Executive Summary

Across the application, **10–12 reporting/dashboard views** already implement a staged `draft/pending` vs `applied` filter pattern with an explicit **Apply Filters** (or **Apply Filter**) button (e.g., `ScansReportingClient`, `FranchiseeCommissionClient`, `MissedCallsClient`, `MyInboundCallsClient`, `TopUsersClient`, `CallsClient`, `LostCustomersClient`, `RevenueAnalysisClient`, `ReportsClient`, `InboundReportsClient`, `AmReportsDashboard`, `SalesSnapshotClient`).

However, **~60+ other filter regions** across the application still apply filters or trigger API/Firestore data reloads **immediately** on every dropdown selection, date change, checkbox toggle, or search keystroke:
- **High-impact API/Firestore auto-reloaders (9 pages/components):** Pages like `/financial-reporting`, `/scans`, `/scans/top-users/contact-report`, `/admin/login-report`, `/tasks`, `/operations/run-schedules`, `/admin/chart-of-accounts`, `/admin/customer-invoicing`, and `/admin/franchisee-invoicing` fire network/Firestore requests or expensive re-computations on every filter change.
- **Live client-side auto-filtering pages (~50+ pages/components):** Pages across Leads & CRM, Reporting & Analytics, Field/Operations, Customer Success, Account Management, Franchisee Portal, Admin Directories, Tickets, and Marketing re-filter datasets immediately via `useMemo` or render-time filtering on every control change without an **Apply Filters** button.
- **Minor inconsistencies in existing Category C components:** Button labels vary (`"Apply Filter"`, `"Apply Filters"`, `"Apply Filter Range"`), and `ReportsClient.hasUnappliedFilters` omits `campaign`.

---

## Architecture & UX Pattern

### 1. Standard Staged Filter Pattern
Every filter region must separate:
1. **Draft / Pending State** (`draftFilters` or `pending*`): Bound to the UI controls (inputs, `SearchableSelect`, `MultiSelectCombobox`, date pickers, toggles). Changing any control **only** updates draft state and **never** triggers API calls, Firestore queries, router navigation, or table/chart data reloads.
2. **Applied State** (`appliedFilters` or `applied*`): Only updated when the user clicks **"Apply Filters"** (or presses `Enter` inside a filter text input, or clicks **"Reset Filters"**).
3. **Data Fetching & Filtering:** All `useEffect` data-fetchers and `useMemo` filtered datasets must depend **exclusively** on `appliedFilters` (never on draft state).

### 2. Shared Primitives to Introduce (Wave 1)
- **`src/hooks/use-staged-filters.ts`** (`useStagedFilters<T>`):
  - Manages `draft`, `applied`, `hasUnappliedFilters` (deep equality or custom comparator), `setDraft`, `updateDraftField`, `applyFilters`, `resetFilters`.
- **`src/components/ui/apply-filters-button.tsx`** (`ApplyFiltersButton` & `FilterActionBar`):
  - Consistent primary button labeled **`Apply Filters`** with `Filter` icon.
  - Visual pending indicator when `hasUnappliedFilters` is `true` (e.g., amber/highlight badge or `"Apply Filters (Pending)"` / dot indicator, plus optional subtle `"Filters modified — click Apply Filters to reload"` cue).
  - Optional `Reset` button when filters differ from defaults.
  - Supports `isLoading` / `isApplying` spinner state.

### 3. Important Guardrails
- **Tab Navigation vs Filter Controls:** Primary view tabs (e.g., `"Overview"` vs `"Journal Entries"` in `ChartOfAccountsClient`, or `"Active"` vs `"Archived"` route tabs) that switch distinct views remain immediate; filter chips/dropdowns inside a filter region are staged.
- **Project Rules Compliance:** Preserve `#d0dfcd` page backgrounds, white (`bg-white`) cards/filter panels, and searchable/alphabetically sorted franchisee dropdowns (`SearchableSelect` / `MultiSelectCombobox`).

---

## Complete Inventory by Plan Wave

### Wave 1 (`27-01-PLAN.md`): Shared Primitives + High-Impact API/Firestore Auto-Reloaders
1. `src/hooks/use-staged-filters.ts` (new)
2. `src/components/ui/apply-filters-button.tsx` (new)
3. `src/components/financial-reporting/financial-reporting-client.tsx` (`/financial-reporting`)
4. `src/components/scans/scans-client.tsx` (`/scans`)
5. `src/components/scans/contact-report-client.tsx` (`/scans/top-users/contact-report`)
6. `src/components/admin/login-report.tsx` (`/admin/login-report`)
7. `src/components/tasks-client.tsx` (`/tasks`)
8. `src/components/operations/run-schedule-workbench.tsx` (`/operations/run-schedules`)
9. `src/components/admin/chart-of-accounts-client.tsx` (`/admin/chart-of-accounts`, `/admin/accounting`)
10. `src/components/admin/customer-invoicing-client.tsx` (`/admin/customer-invoicing`)
11. `src/components/admin/franchisee-invoicing-client.tsx` (`/admin/franchisee-invoicing`)

### Wave 2A (`27-02-PLAN.md`): Leads & CRM Filter Regions
1. `src/components/leads-client.tsx` (`/leads`, `/inbound-leads`)
2. `src/app/admin/all-leads/master-all-leads-client.tsx`
3. `src/app/admin/in-review-leads/in-review-leads-client.tsx`
4. `src/app/admin/unassigned-leads/unassigned-leads-client.tsx`
5. `src/components/archived-leads-client.tsx` (`/leads/archive`)
6. `src/components/leads-map-client.tsx` (`/leads/map`)
7. `src/components/franchisee-leads-client.tsx` (`/franchisee-leads`)
8. `src/components/signed-customers/page.tsx` (`/signed-customers`)
9. `src/app/lpo-leads/page.tsx`
10. `src/app/lpo-opportunities/page.tsx`

### Wave 2B (`27-03-PLAN.md`): Reporting, Analytics & Field/Operations Filter Regions
1. `src/components/appointment-reporting-client.tsx`
2. `src/components/lpo-reporting-client.tsx`
3. `src/components/multisite-reporting-client.tsx`
4. `src/components/posthog-reporting-client.tsx`
5. `src/components/executive-dashboard-client.tsx`
6. `src/components/admin/lifecycle-dashboard.tsx`
7. `src/app/door-to-door-reporting/page.tsx`
8. `src/app/field-activity-report/page.tsx`
9. `src/app/field-sales/page.tsx` (Proximity Filters)
10. `src/components/operations/franchise-prospects-client.tsx`
11. `src/components/training-appointments-client.tsx`
12. `src/components/check-ins-client.tsx`
13. `src/components/visit-notes-client.tsx`
14. `src/components/appointments/page.tsx`
15. `src/app/transcripts/page.tsx`
16. `src/app/saved-routes/page.tsx` (Stop filters & Route filters)

### Wave 2C (`27-04-PLAN.md`): Customer Success, Account Management & Franchisee Portal
1. `src/components/customer-success/cancellation-reporting-client.tsx`
2. `src/components/customer-success/cs-requests-dashboard.tsx`
3. `src/components/customer-success/onboarding-requests-client.tsx`
4. `src/components/customer-success/pipeline-dashboard.tsx`
5. `src/components/customer-success/reporting-client.tsx`
6. `src/components/account-manager/multisites-dashboard.tsx`
7. `src/components/account-manager/pipeline-dashboard.tsx`
8. `src/components/franchisee/franchisee-leave-coverage-client.tsx`
9. `src/components/franchisee/franchisee-leave-register-client.tsx`
10. `src/components/franchisee/franchisee-operators-directory-client.tsx`
11. `src/components/franchisee-home-client.tsx`

### Wave 2D (`27-05-PLAN.md`): Admin Directories, Finance, Tickets, Marketing & Consistency Polish
1. `src/components/debt-management/debt-management-dashboard.tsx`
2. `src/components/admin/franchisee-directory-client.tsx`
3. `src/components/admin/operators-directory-client.tsx`
4. `src/components/admin/partner-locations-client.tsx`
5. `src/components/admin/territory-map-client.tsx`
6. `src/components/admin/products-catalog-manager.tsx`
7. `src/components/admin/service-line-items-manager.tsx`
8. `src/components/admin/user-management-table.tsx`
9. `src/app/admin/deployments/page.tsx`
10. `src/app/admin/franchisees/presales/page.tsx`
11. `src/app/admin/mass-link-customers/mass-link-customers-client.tsx`
12. `src/app/admin/tickets/page.tsx`
13. `src/app/admin/tickets/it/page.tsx`
14. `src/app/admin/tickets/operations/page.tsx`
15. `src/app/admin/tickets/archived/page.tsx`
16. `src/app/admin/tickets/reporting/page.tsx`
17. `src/app/admin/tickets/extract/page.tsx`
18. `src/app/admin/app-tickets/page.tsx`
19. `src/app/app-tickets/page.tsx`
20. `src/app/admin/marketing/nurture-report/page.tsx`
21. `src/components/marketing/campaign-analytics.tsx`
22. `src/components/marketing/marketing-lists-client.tsx`
23. `src/components/marketing/nurture-journeys.tsx`
24. Consistency polish on `scans-reporting-client.tsx`, `commission-filters.tsx`, `calls-client.tsx`, `sales-snapshot-client.tsx`, `reports-client.tsx`.
