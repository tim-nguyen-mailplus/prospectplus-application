---
phase: 27-apply-filters-button-across-all-filter-regions
plan: "04"
subsystem: customer-success, account-management, franchisee-portal
tags: [filters, staged-filters, apply-filters-button, ux, performance]
status: complete
commits: 0
plan_head_before: d81b25c0f71ccf8be837b0c3117133c518687607
key-files:
  modified:
    - src/components/customer-success/cancellation-reporting-client.tsx
    - src/components/customer-success/cs-requests-dashboard.tsx
    - src/components/customer-success/onboarding-requests-client.tsx
    - src/components/customer-success/pipeline-dashboard.tsx
    - src/components/customer-success/reporting-client.tsx
    - src/components/account-manager/multisites-dashboard.tsx
    - src/components/account-manager/pipeline-dashboard.tsx
    - src/components/franchisee/franchisee-leave-coverage-client.tsx
    - src/components/franchisee/franchisee-leave-register-client.tsx
    - src/components/franchisee/franchisee-operators-directory-client.tsx
    - src/components/franchisee-home-client.tsx
---

# Phase 27 Plan 04: Staged Filters & Apply Filters Button Across CS, AM & Franchisee Components Summary

Converted all 11 Customer Success, Account Management, and Franchisee Portal components to staged draft vs. applied filter state using `useStagedFilters`, `ApplyFiltersButton`, and `onFilterKeyDown`.

## Changes Made

### Customer Success Components
1. **`src/components/customer-success/cs-requests-dashboard.tsx`**
   - Staged `statusFilter`, `typeFilter`, `commissionOnly`, and `searchQuery` via `useStagedFilters` (keeping `activeTab` immediate).
   - Wired `filteredRequests` to `appliedFilters`, KPI card quick-filters to `applyFilters(...)`, search input to `onFilterKeyDown`, and rendered `<ApplyFiltersButton />` in the toolbar.
2. **`src/components/customer-success/onboarding-requests-client.tsx`**
   - Staged `searchQuery`, `statusFilter`, `priorityFilter`, `dateRangeFilter`, and `assigneeFilter`.
   - Updated `dateFilteredRequestsForMetrics` and `filteredRequests` to read `appliedFilters`, wired `onFilterKeyDown`, and rendered `<ApplyFiltersButton />`.
3. **`src/components/customer-success/pipeline-dashboard.tsx`**
   - Staged `selectedCs`, `searchQuery`, `status`, `campaign`, `origin`, `franchisee`, `state`, `suburb`, and `postcode`.
   - Updated `fetchPipeline` `useEffect` and `filteredLeads` `useMemo` to read `appliedFilters`, wired `onFilterKeyDown`, and rendered `<ApplyFiltersButton />` in the top filter bar and filter popover.
4. **`src/components/customer-success/reporting-client.tsx`**
   - Staged `searchQuery`, `selectedCsRep`, `selectedCampaign`, `quickDateRange`, and `dateRange`.
   - Updated `handleQuickDateChange`, `filteredCalls`, `filteredLeads`, and active range summary to read `appliedFilters`, wired `onFilterKeyDown`, and rendered `<ApplyFiltersButton />`.
5. **`src/components/customer-success/cancellation-reporting-client.tsx`**
   - Staged all 16 filter fields (`searchQuery`, `statusFilter`, `cancellationTypeFilter`, `themeFilter`, `whyFilter`, `reasonFilter`, `strategyFilter`, `selectedFranchisees`, `commissionOnlyFilter`, `multiRequestOnlyFilter`, `dateBasis`, `quickDateRange`, `dateRange`, `requestedDateRange`, `processedDateRange`, `effectiveDateRange`) while keeping `franchiseeSearch` local to the popover.
   - Updated `filteredRequests`, `metrics`, AI summary period label, badge removals, and KPI card clicks to use `appliedFilters` / `applyFilters`, wired `onFilterKeyDown`, and rendered `<ApplyFiltersButton />`.

### Account Management Components
6. **`src/components/account-manager/multisites-dashboard.tsx`**
   - Staged `selectedAm`, `searchQuery`, `statusFilter`, `stateFilter`, `franchiseeFilter`, and `typeFilter`.
   - Updated role-default `useEffect` to call `resetFilters(...)`, updated `filteredLeads` and `openParents` auto-expand to read `appliedFilters`, wired `onFilterKeyDown`, and rendered `<ApplyFiltersButton />`.
7. **`src/components/account-manager/pipeline-dashboard.tsx`**
   - Staged `selectedAm`, `searchQuery`, and all `filters` fields.
   - Updated `fetchPipeline`, `baseAmPipelineLeads`, `filteredLeads`, `activeFilterChips`, and Transferred Origins quick buttons to use `appliedFilters` / `applyFilters`, wired `onFilterKeyDown` on all text inputs, and rendered `<ApplyFiltersButton />`.

### Franchisee Portal Components
8. **`src/components/franchisee/franchisee-operators-directory-client.tsx`**
   - Staged `searchQuery` and `statusFilter`.
   - Updated `filteredOperators`, search input + status pills, empty state reset, and rendered `<ApplyFiltersButton />`.
9. **`src/components/franchisee/franchisee-leave-coverage-client.tsx`**
   - Staged `triageFilter`, `searchQuery`, `stateFilter`, `cycleFilter`, and `statusFilter`.
   - Updated `filteredEntries`, `filteredNoLeave`, `timelineTerritories`, `WORKING_NORMAL` view condition, KPI cards, and cycle banner quick actions, and rendered `<ApplyFiltersButton />` in the toolbar.
10. **`src/components/franchisee/franchisee-leave-register-client.tsx`**
    - Staged `selectedCycleFilter`, `selectedFranchiseeFilter`, `statusFilter`, `coverageFilter`, `customerNoticeFilter`, and `searchQuery`.
    - Updated `loadLeaveData`, `resetForm`, `handleFormFranchiseeChange`, `filteredEntries`, `filteredNoLeaveRecords`, and both tab filter bars (`onFilterKeyDown` + `<ApplyFiltersButton />`).
11. **`src/components/franchisee-home-client.tsx`**
    - Staged `selectedInvoiceTypeFilter` and `invoiceSearchQuery` via `useStagedFilters`.
    - Updated the month-change reset `useEffect` and `filteredMonthInvoices` `useMemo` to read `invoiceAppliedFilters`, updated invoice type KPI cards and clear badge to call `applyInvoiceFilters`, wired `onFilterKeyDown` on the invoice search input, and rendered `<ApplyFiltersButton />`.

## Verification

- Ran `npx tsc --noEmit`:
  - **0 TypeScript errors** across all 11 modified files.
  - 2 pre-existing/unrelated errors remain in `src/components/admin/territory-map-client.tsx` (lines 891 and 1064, outside Plan 27-04 scope).
- Note on git commits: Execution ran on `main` alongside other wave changes; per repository safety rules, changes were left unstaged/uncommitted on disk rather than committing directly to `main`.

## Deviations from Plan

None - all 11 components converted as specified, preserving `#d0dfcd` page backgrounds, white cards, and searchable/alphabetically sorted franchisee dropdowns.

## Self-Check: PASSED
