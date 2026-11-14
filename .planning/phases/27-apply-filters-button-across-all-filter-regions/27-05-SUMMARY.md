---
phase: 27
plan: 05
subsystem: ui-filters
tags: [filters, staged-filters, apply-filters-button, admin, tickets, marketing, consistency]
requires:
  - 27-01
provides:
  - Staged draft-vs-applied filtering with ApplyFiltersButton across Admin Directories, Finance, Catalogs, System, Tickets, App Tickets, and Marketing views
  - Standardized "Apply Filters" button labels across Scans, Commission, Calls, and Sales Snapshot
  - Fixed campaign filter dirty-state tracking in ReportsClient
affects:
  - src/components/debt-management/debt-management-dashboard.tsx
  - src/components/admin/franchisee-directory-client.tsx
  - src/components/admin/operators-directory-client.tsx
  - src/components/admin/partner-locations-client.tsx
  - src/components/admin/territory-map-client.tsx
  - src/components/admin/products-catalog-manager.tsx
  - src/components/admin/service-line-items-manager.tsx
  - src/components/admin/user-management-table.tsx
  - src/app/admin/deployments/page.tsx
  - src/app/admin/franchisees/presales/page.tsx
  - src/app/admin/mass-link-customers/mass-link-customers-client.tsx
  - src/app/admin/tickets/page.tsx
  - src/app/admin/tickets/it/page.tsx
  - src/app/admin/tickets/operations/page.tsx
  - src/app/admin/tickets/archived/page.tsx
  - src/app/admin/tickets/reporting/page.tsx
  - src/app/admin/tickets/extract/page.tsx
  - src/app/admin/app-tickets/page.tsx
  - src/app/app-tickets/page.tsx
  - src/app/admin/marketing/nurture-report/page.tsx
  - src/components/marketing/campaign-analytics.tsx
  - src/components/marketing/marketing-lists-client.tsx
  - src/components/marketing/nurture-journeys.tsx
  - src/components/scans/scans-reporting-client.tsx
  - src/components/franchisee-commission/commission-filters.tsx
  - src/components/calls-client.tsx
  - src/components/sales-snapshot-client.tsx
  - src/components/reports-client.tsx
tech-stack:
  added: []
  patterns:
    - "useStagedFilters + ApplyFiltersButton + onFilterKeyDown for staged draft-vs-applied filtering"
    - "Immediate workflow tabs and KPI summary card clicks synced via applyFilters((prev) => ...)"
decisions:
  - "Kept primary workflow/outcome tabs and interactive KPI card/legend clicks immediate while staging all search inputs, dropdowns, multi-selects, and checkboxes in draftFilters -> appliedFilters."
  - "Enabled searchable={true} on status CompactMultiSelect in operators-directory-client.tsx and numeric localeCompare franchisee sorting in marketing-lists-client.tsx."
  - "Standardized existing Apply Filter / Apply Filter Range labels to 'Apply Filters' and added missing filters.campaign !== appliedFilters.campaign check in reports-client.tsx."
status: complete
completed: 2026-11-14
---

# Phase 27 Plan 05: Admin Directories, Finance, Tickets, Marketing & Consistency Polish Summary

Converted all 23 remaining Admin Directories, Finance, Catalogs, System, Tickets, App Tickets, and Marketing filter regions to staged draft-vs-applied filtering via `useStagedFilters` + `ApplyFiltersButton` + `onFilterKeyDown`, and applied consistency polish to 5 existing apply-filter components.

## Tasks Completed

### Task 1: Admin Directories, Finance, Catalogs & System (11 files)
- `src/components/debt-management/debt-management-dashboard.tsx`: Staged `search`, `assigneeFilter`, `agingFilter`, `statusFilter`; kept `activeTab` and KPI card clicks immediate (`applyFilters((prev) => ...)`).
- `src/components/admin/franchisee-directory-client.tsx`: Staged `searchQuery`, `territoryQuery`, `campaignQuery`, `ownershipFilter`.
- `src/components/admin/operators-directory-client.tsx`: Staged `searchQuery`, `selectedFranchisees`, `emailFilter`, `phoneFilter`, `selectedStatuses`; enabled `searchable={true}` on status `CompactMultiSelect`.
- `src/components/admin/partner-locations-client.tsx`: Staged `searchQuery`, `stateFilter`, `typeFilter`.
- `src/components/admin/territory-map-client.tsx`: Staged `selectedFranchiseeId`, `selectedCategory`; kept legend and InfoWindow/card territory focus clicks immediate via `applyFilters((prev) => ...)`.
- `src/components/admin/products-catalog-manager.tsx`: Staged `searchQuery`, `speedFilter`, `pricePlanFilter`, `carrierFilter`, `productTypeFilter`, `statusFilter`; kept KPI cards and segmented speed pills immediate.
- `src/components/admin/service-line-items-manager.tsx`: Staged `searchQuery`, `typeFilter`, `categoryFilter`, `commissionModelFilter`, `statusFilter`; kept KPI cards and segmented type pills immediate.
- `src/components/admin/user-management-table.tsx`: Staged `selectedRoles`, `nameFilter`, `emailFilter`, `emailVerifiedFilter`, `twoFactorFilter`, `franchisee2FAFilter`, `searchTerm`; kept `quickFilter` prop sync, role sub-pills, and active filter chip removals immediate.
- `src/app/admin/deployments/page.tsx`: Staged `nameFilter`, `userFilter`.
- `src/app/admin/franchisees/presales/page.tsx`: Staged `searchQuery`, `statusFilter`.
- `src/app/admin/mass-link-customers/mass-link-customers-client.tsx`: Staged `candidateSearch`, `stateFilter`, `bucketFilter`, `linkStatusFilter`, `matchDomainOnly`.

### Task 2: Tickets, App Tickets & Marketing (12 files)
- `src/app/admin/tickets/page.tsx`: Staged `searchQuery`, `selectedPriority`, `selectedAssignee`, `selectedSource`; kept `activeStatusTab`, `savedView`, `showStatusFilterChip` immediate.
- `src/app/admin/tickets/it/page.tsx`: Staged `searchQuery`, `statusFilter`, `typeFilter`, `priorityFilter`.
- `src/app/admin/tickets/operations/page.tsx`: Staged `searchQuery`, `statusFilter`, `typeFilter`, `depotFilter`, `assigneeFilter`.
- `src/app/admin/tickets/archived/page.tsx`: Staged `searchQuery`, `selectedDateRange`, `selectedEnquiryType`, `selectedAssignee`, `selectedDepot`; kept `activeOutcomeTab` immediate.
- `src/app/admin/tickets/reporting/page.tsx`: Staged `searchQuery`, `selectedSource`, `selectedSlaFilter`; kept KPI card clicks immediate.
- `src/app/admin/tickets/extract/page.tsx`: Staged results filter bar (`resultSearchQuery`, `statusFilter`, `priorityFilter`).
- `src/app/admin/app-tickets/page.tsx`: Staged `typeFilter`, `userFilter`; kept `statusFilter` tabs and KPI cards immediate (including `Total` and `Bugs` cards synced via `applyFilters`).
- `src/app/app-tickets/page.tsx`: Staged `typeFilter`, `platformFilter`, `searchQuery`; kept `statusFilter` tabs immediate.
- `src/app/admin/marketing/nurture-report/page.tsx`: Staged `searchQuery`, `selectedCampaignId`.
- `src/components/marketing/campaign-analytics.tsx`: Staged top attribution filters (`selectedCampaignId`, `selectedCompany`) and recipient table quick search (`searchTerm`); kept `statusFilter` tabs/KPI cards and `selectedButtonFilter` immediate.
- `src/components/marketing/marketing-lists-client.tsx`: Staged `statusFilter`, `franchiseeFilter`, `amFilter` with `numeric: true` `localeCompare` franchisee sorting.
- `src/components/marketing/nurture-journeys.tsx`: Staged `searchQuery`, `selectedCampaignId`.

### Task 3: Consistency Polish & Regression Fixes (5 files)
- `src/components/scans/scans-reporting-client.tsx`: Updated button and helper copy from `"Apply Filter"` to `"Apply Filters"`.
- `src/components/franchisee-commission/commission-filters.tsx`: Updated button, pending label, and banner copy from `"Apply Filter"` / `"Apply Filter (Pending)"` to `"Apply Filters"` / `"Apply Filters (Pending)"`.
- `src/components/calls-client.tsx`: Updated button label from `"Apply Filter"` to `"Apply Filters"`.
- `src/components/sales-snapshot-client.tsx`: Updated button label from `"Apply Filter Range"` to `"Apply Filters"`.
- `src/components/reports-client.tsx`: Added `filters.campaign !== appliedFilters.campaign` to `hasUnappliedFilters`.

## Deviations from Plan

None — plan executed as written.

## Verification

- `npx tsc --noEmit`: Passed with 0 errors (exit code 0).

## Self-Check: PASSED

- All 28 target files modified and verified via `npx tsc --noEmit`.
- `27-05-SUMMARY.md` created on disk.
