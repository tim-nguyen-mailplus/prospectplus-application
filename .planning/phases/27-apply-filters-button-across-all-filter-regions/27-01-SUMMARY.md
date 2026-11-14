---
phase: 27-apply-filters-button-across-all-filter-regions
plan: 01
subsystem: ui-filters
tags: [filters, react-hooks, ux, performance, staged-filters]
dependency-graph:
  requires: []
  provides:
    - src/hooks/use-staged-filters.ts
    - src/components/ui/apply-filters-button.tsx
  affects:
    - src/components/financial-reporting/financial-reporting-client.tsx
    - src/components/scans/scans-client.tsx
    - src/components/scans/contact-report-client.tsx
    - src/components/admin/login-report.tsx
    - src/components/tasks-client.tsx
    - src/components/operations/run-schedule-workbench.tsx
    - src/components/admin/chart-of-accounts-client.tsx
    - src/components/admin/customer-invoicing-client.tsx
    - src/components/admin/franchisee-invoicing-client.tsx
tech-stack:
  added: []
  patterns:
    - "useStagedFilters<T> hook separating draftFilters vs appliedFilters with stable deep serialization"
    - "ApplyFiltersButton + FilterActionBar + onFilterKeyDown shared UI primitives"
key-files:
  created:
    - src/hooks/use-staged-filters.ts
    - src/components/ui/apply-filters-button.tsx
  modified:
    - src/components/financial-reporting/financial-reporting-client.tsx
    - src/components/scans/scans-client.tsx
    - src/components/scans/contact-report-client.tsx
    - src/components/admin/login-report.tsx
    - src/components/tasks-client.tsx
    - src/components/operations/run-schedule-workbench.tsx
    - src/components/admin/chart-of-accounts-client.tsx
    - src/components/admin/customer-invoicing-client.tsx
    - src/components/admin/franchisee-invoicing-client.tsx
decisions:
  - "Kept explicit drill-down actions (e.g. clicking a customer Daily button, KPI filter card, GL account row drilldown, or removing an active filter pill) as immediate applyFilters updates while staging all filter bar controls in draftFilters."
  - "Removed debounced auto-fetch in ScansClient (/scans) so Firestore queries and client filtering run exclusively on Apply Filters or Enter."
metrics:
  completed_date: "2026-11-13"
status: complete
---

# Phase 27 Plan 01: Shared Filter Staging Primitives & High-Impact Auto-Reloading Pages Summary

Implemented the shared `useStagedFilters` hook and `ApplyFiltersButton` UI component, and converted all 9 high-impact API/Firestore auto-reloading filter regions to staged draft vs. applied filter state so data only reloads when the user clicks **Apply Filters** (or presses `Enter` in a filter text input).

## What Was Built

### Task 1: Shared Filter Staging Primitives
- **`src/hooks/use-staged-filters.ts`**: Created `useStagedFilters<T>(initialFilters)` returning `draftFilters`, `appliedFilters`, `setDraftFilters`, `updateDraftFilter`, `applyFilters`, `resetFilters`, `hasUnappliedFilters`, and `hasActiveFilters` using a deterministic `stableSerialize` comparator (supporting `Date`, `Set`, arrays, and plain objects).
- **`src/components/ui/apply-filters-button.tsx`**: Created `ApplyFiltersButton`, `FilterActionBar`, and `onFilterKeyDown` helper with `"Apply Filters"` label, loading spinner state (`"Applying..."`), amber pending-changes ring/dot indicator + optional `"Pending changes"` hint when `hasUnappliedFilters` is true, and optional `Reset` button.

### Task 2: Financial Reporting & Scans Auto-Reloaders
- **`src/components/financial-reporting/financial-reporting-client.tsx`**: Staged `selectedMonth`, `selectedStates`, `selectedFranchisees`, `selectedCustomer`, `selectedCustomerName`, `selectedInvoiceType`, `selectedStatus`, `selectedPartnerChannel`, `fuelSurchargeMode`, and `comparisonMode`; updated `fetchReport` and `useEffect` to depend exclusively on `appliedFilters`; added `ApplyFiltersButton` in the filter bar.
- **`src/components/scans/scans-client.tsx`**: Staged all 15 scan filter controls (`filterBarcode`, `filterCustomer`, `filterUnlinked`, `filterMissingStatus`, `filterNotDelivered`, `filterDate`, `filterDateRange`, `filterRecipient`, `filterConnoteNumber`, `selectedSpeed`, `selectedScanType`, `selectedCourier`, `selectedFranchise`, `selectedProductType`, `fetchLimit`), removed `debouncedBarcode` / `debouncedConnoteNumber` auto-fetchers, and added `ApplyFiltersButton` + `onFilterKeyDown`.
- **`src/components/scans/contact-report-client.tsx`**: Staged `searchTerm`, `selectedFranchise`, `filterDateRange`, `customStartDate`, `customEndDate`, `contactStatusFilter`, and `contactedByFilter`; updated `fetchData` and `filteredStats` to depend only on `appliedFilters`; added `ApplyFiltersButton` + `onFilterKeyDown`.

### Task 3: Accounting, Invoicing, Tasks, Login Report & Run Schedules
- **`src/components/admin/login-report.tsx`**: Staged `selectedDate`, `searchQuery`, `selectedRole`, and `sortOption`; updated `fetchLogins`, `filteredRecords`, and `groupedRecords` to depend on `appliedFilters`; added `ApplyFiltersButton` + `onFilterKeyDown`.
- **`src/components/tasks-client.tsx`**: Staged `selectedUser`, `timeFrame`, `customStartDate`, `customEndDate`, and `searchQuery`; updated `fetchFilteredTasks` and `filteredTasks` to depend on `appliedFilters`; added `ApplyFiltersButton` + `onFilterKeyDown`.
- **`src/components/operations/run-schedule-workbench.tsx`**: Staged `selectedFranchiseeId`, `selectedFranchiseeName`, `selectedDay`, `selectedShift`, `selectedOperatorId`, `searchQuery`, and `selectedDateStr`; updated `loadFranchiseeSchedule` and `dailyStops` to depend on `appliedFilters`; added `ApplyFiltersButton` + `onFilterKeyDown`.
- **`src/components/admin/chart-of-accounts-client.tsx`**: Staged `selectedMonth`, `selectedClassification`, `searchQuery`, and `selectedGlAccountFilter` (keeping `activeTab` switching immediate); updated `loadAccountingData`, `filteredAccountBalances`, and `filteredJournalEntries` to depend on `appliedFilters`; added `ApplyFiltersButton` + `onFilterKeyDown`.
- **`src/components/admin/customer-invoicing-client.tsx`**: Staged `selectedMonth`, `filters` (`franchisee`, `customerId`, `companyName`, `companyId`, `invoiceStatus`, `invoiceType`), and `trackerStatusFilter`; URL sync, persistence, and data loading/filtering now update only on `Apply Filters`; added `ApplyFiltersButton` + `onFilterKeyDown`.
- **`src/components/admin/franchisee-invoicing-client.tsx`**: Staged `timeframe`, `selectedFranchisee`, and `searchQuery`; updated `filteredSummaries` and `filteredInvoices` to depend on `appliedFilters`; added `ApplyFiltersButton` + `onFilterKeyDown`.

## Verification
- Ran `npx tsc --noEmit`: passed with 0 TypeScript errors.

## Deviations from Plan
None - plan executed as written.

## Self-Check: PASSED
- Created `src/hooks/use-staged-filters.ts` and `src/components/ui/apply-filters-button.tsx`.
- Modified all 9 target components.
- Verified `npx tsc --noEmit` exits with code 0.
