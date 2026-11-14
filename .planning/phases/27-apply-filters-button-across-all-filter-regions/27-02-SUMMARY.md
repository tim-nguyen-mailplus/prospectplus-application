---
phase: 27-apply-filters-button-across-all-filter-regions
plan: 02
subsystem: ui
tags: [filters, staged-filters, leads, crm, react]
requires:
  - phase: 27-01
    provides: useStagedFilters hook, ApplyFiltersButton component, onFilterKeyDown helper
provides:
  - Staged draft-vs-applied filtering with Apply Filters button across all 10 Leads & CRM components
affects: [leads, inbound-leads, admin/all-leads, admin/in-review-leads, admin/unassigned-leads, leads/archive, leads/map, franchisee-leads, signed-customers, lpo-leads, lpo-opportunities]
tech-stack:
  added: []
  patterns: [useStagedFilters + ApplyFiltersButton + onFilterKeyDown]
key-files:
  created: []
  modified:
    - src/components/leads-client.tsx
    - src/app/admin/all-leads/master-all-leads-client.tsx
    - src/app/admin/in-review-leads/in-review-leads-client.tsx
    - src/app/admin/unassigned-leads/unassigned-leads-client.tsx
    - src/components/archived-leads-client.tsx
    - src/components/leads-map-client.tsx
    - src/components/franchisee-leads-client.tsx
    - src/components/signed-customers/page.tsx
    - src/app/lpo-leads/page.tsx
    - src/app/lpo-opportunities/page.tsx
key-decisions:
  - Kept `selectedCategoryTab` in `FranchiseeLeadsClient` as an immediate top-level view tab while staging `searchQuery`, `selectedSpecificStatus`, `selectedLeadSource`, `selectedBucket`, and `selectedCustomerSource` in `useStagedFilters`.
  - Synced URL `aiEnriched`/`enriched` query params in `LeadsClient` via `applyFilters(prev => ...)` so deep-linked enrichment filters apply on initial load.
  - Preserved `resetFilters(getDefaultFilters(userProfile.activeRole))` in `ArchivedLeadsClient` so role-dependent default date filters remain intact.
patterns-established:
  - All filter inputs bind to `draftFilters`, text inputs support Enter-to-apply via `onFilterKeyDown`, and `useMemo`/list filtering reads exclusively from `appliedFilters`.
status: complete
duration: 7m
completed: 2026-11-13
---

# Phase 27 Plan 02: Leads & CRM Filter Regions Summary

**Converted all 10 Leads & CRM tables, maps, and LPO pipeline views to staged draft-vs-applied filtering using `useStagedFilters`, `ApplyFiltersButton`, and `onFilterKeyDown`.**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-11-13T23:34:37Z
- **Completed:** 2026-11-13T23:42:02Z
- **Tasks:** 2
- **Files modified:** 10

## Accomplishments

### Task 1: Core Outbound, Inbound & Admin Lead Tables
- **`src/components/leads-client.tsx`:** Replaced `filters` `useState` with `useStagedFilters`, bound all 14 filter controls to `draftFilters`, updated `filteredLeads` and `bucket` checks to `appliedFilters`, wired `onFilterKeyDown` on text inputs, and added `<ApplyFiltersButton>` with reset and pending hint.
- **`src/app/admin/all-leads/master-all-leads-client.tsx`:** Consolidated 14 separate filter `useState` hooks into `useStagedFilters`, updated `filteredLeads` and page-reset `useEffect` to depend on `appliedFilters`, wired `onFilterKeyDown` on search input, and placed `<ApplyFiltersButton>` in the filter card header.
- **`src/app/admin/in-review-leads/in-review-leads-client.tsx`:** Migrated 10 filter fields to `useStagedFilters`, updated `filteredLeads` and pagination reset to `appliedFilters`, wired `onFilterKeyDown` on text inputs, and added `<ApplyFiltersButton>` in the filter header.
- **`src/app/admin/unassigned-leads/unassigned-leads-client.tsx`:** Migrated `searchCompanyName`, `filterFranchisee`, and `filterSource` to `useStagedFilters` (before early auth returns to preserve hook order), updated `filteredLeads` to `appliedFilters`, wired `onFilterKeyDown`, and added `<ApplyFiltersButton>`.

### Task 2: Archived Leads, Leads Map, Franchisee Leads, Signed Customers & LPO Pages
- **`src/components/archived-leads-client.tsx`:** Migrated `filters` (13 fields with role-based defaults) to `useStagedFilters`, updated `baseFilteredLeads` to `appliedFilters`, wired `onFilterKeyDown` on company search, and added `<ApplyFiltersButton>`.
- **`src/components/leads-map-client.tsx`:** Migrated `mapFilters` to `useStagedFilters`, updated `filteredMapData` to `appliedMapFilters`, wired `onFilterKeyDown` on company name input, and added `<ApplyFiltersButton>` in the map controls panel.
- **`src/components/franchisee-leads-client.tsx`:** Migrated `searchQuery`, `selectedSpecificStatus`, `selectedLeadSource`, `selectedBucket`, and `selectedCustomerSource` to `useStagedFilters` (keeping `selectedCategoryTab` as an immediate top-level view tab), updated `filteredLeads` and pagination reset to `appliedFilters`, wired `onFilterKeyDown`, and added `<ApplyFiltersButton>`.
- **`src/components/signed-customers/page.tsx`:** Migrated `filters` (`companyName`, `franchisee`, `prospectedStatus`, `prospectedDate`) to `useStagedFilters`, updated `filteredCompanies` to `appliedFilters`, wired `onFilterKeyDown`, and added `<ApplyFiltersButton>`.
- **`src/app/lpo-leads/page.tsx`:** Migrated `searchTerm`, `statusFilter`, and `franchiseeFilter` to `useStagedFilters`, updated `filterLeadsList` to `appliedFilters`, wired `onFilterKeyDown`, and added `<ApplyFiltersButton>`.
- **`src/app/lpo-opportunities/page.tsx`:** Migrated `searchQuery` to `useStagedFilters`, updated `filterByQuery` and empty-state text to `appliedFilters.searchQuery`, wired `onFilterKeyDown`, and added `<ApplyFiltersButton>`.

## Verification

- Ran `npx tsc --noEmit`: 0 TypeScript errors in any of the 10 modified files (45 pre-existing/in-progress errors reported only in 4 unrelated files: `territory-map-client.tsx`, `user-management-table.tsx`, `appointment-reporting-client.tsx`, and `cancellation-reporting-client.tsx`).

## Deviations from Plan

None - plan executed as written.

## Self-Check: PASSED

- All 10 modified files exist and were verified with `npx tsc --noEmit` (0 errors in any Plan 27-02 file).
- `27-02-SUMMARY.md` created on disk.
