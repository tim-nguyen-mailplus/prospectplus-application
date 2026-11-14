---
phase: 27-apply-filters-button-across-all-filter-regions
plan: 03
subsystem: ui-filters
tags: [filters, staged-filters, reporting, analytics, field-sales, operations, react, typescript]
requires:
  - phase: 27-apply-filters-button-across-all-filter-regions
    plan: 01
    provides: useStagedFilters hook and ApplyFiltersButton / onFilterKeyDown components
provides:
  - Staged draft vs applied filter state with Apply Filters button across all 16 Reporting, Analytics, Field Sales, and Operations filter regions
affects:
  - Reporting & Analytics pages
  - Field Sales, Operations & Workspace pages
tech-stack:
  added: []
  patterns:
    - "useStagedFilters + ApplyFiltersButton + onFilterKeyDown pattern for deferred chart/KPI/list recomputation"
    - "Independent staged filter instances per filter region (e.g. Stops vs Routes in SavedRoutesPage)"
key-files:
  created: []
  modified:
    - src/components/appointment-reporting-client.tsx
    - src/components/lpo-reporting-client.tsx
    - src/components/multisite-reporting-client.tsx
    - src/components/posthog-reporting-client.tsx
    - src/components/executive-dashboard-client.tsx
    - src/components/admin/lifecycle-dashboard.tsx
    - src/app/door-to-door-reporting/page.tsx
    - src/app/field-activity-report/page.tsx
    - src/app/field-sales/page.tsx
    - src/components/operations/franchise-prospects-client.tsx
    - src/components/training-appointments-client.tsx
    - src/components/check-ins-client.tsx
    - src/components/visit-notes-client.tsx
    - src/components/appointments/page.tsx
    - src/app/transcripts/page.tsx
    - src/app/saved-routes/page.tsx
decisions:
  - "KPI card click handlers and quick presets (e.g. AppointmentReportingClient Match Outbound Report / KPI cards, CheckInsClient URL searchParams init) use applyFilters(...) to keep draft and applied state synchronized."
  - "SavedRoutesPage uses two independent useStagedFilters instances for Stop filters and Route filters."
metrics:
  duration: 10m 39s
  completed: 2026-11-13T23:45:18Z
status: complete
---

# Phase 27 Plan 03: Reporting, Analytics & Field/Operations Filter Regions Summary

Converted all 16 Reporting, Analytics, Field Sales, and Operations filter regions to staged draft-vs-applied filter state using `useStagedFilters`, `ApplyFiltersButton`, and `onFilterKeyDown` so charts, KPIs, iframes, and tables only recompute or reload when **Apply Filters** is clicked (or `Enter` is pressed in text inputs).

## Completed Tasks

### Task 1: Reporting & Analytics Filter Regions (8 files)
1. **`src/components/appointment-reporting-client.tsx`** (`AppointmentReportingClient`): Staged `companySearch`, `selectedAMs`, `selectedBookedBy`, `selectedBookerRoles`, `selectedBuckets`, `selectedStatuses`, `selectedLeadStatusChange`, `selectedAppointmentNature`, `selectedHandoverTrigger`, `bookedDateRange`/`bookedDatePreset`, and `apptDateRange`/`apptDatePreset`. `filteredAppointments` reads `appliedFilters`; KPI card clicks and "Match Outbound Report" use `applyFilters(...)`; added `<ApplyFiltersButton />` and `onFilterKeyDown` on company search input.
2. **`src/components/lpo-reporting-client.tsx`** (`LpoReportingClient`): Staged `searchTerm`, `lpoStatusFilter`, `subcustStatusFilter`, and `billingFilter`; `filteredLpoLeads` and `filteredSubcustomers` read `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown` on search input.
3. **`src/components/multisite-reporting-client.tsx`** (`MultisiteReportingClient`): Staged `dateRange`, `stateFilter`, `amFilter`, `statusFilter`, and `searchQuery`; `filteredLeads` reads `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown` on search input.
4. **`src/components/posthog-reporting-client.tsx`** (`PosthogReportingClient`): Staged `channelFilter` and `dateRange`; PostHog embedded iframes and `filteredLeads` read `appliedFilters`; added `<ApplyFiltersButton />` to all 3 date range toolbars and the channel filter bar.
5. **`src/components/executive-dashboard-client.tsx`** (`ExecutiveDashboardClient`): Staged `dateRange`; `outboundData`/`fieldData`/`inboundData` `useMemo` and `externalDateRange` props passed to `ScansReportingClient`, `ReportsClientPage`, and `InboundReportsClientPage` read `appliedFilters.dateRange`; added `<ApplyFiltersButton />`.
6. **`src/components/admin/lifecycle-dashboard.tsx`** (`LifecycleDashboard`): Staged `searchQuery`, `selectedStatus`, `selectedFranchisee` (preserving `SearchableSelect` with `sortAlphabetically={true}`), `selectedRep`, `dateEnteredFrom`, `dateEnteredTo`, and `selectedActivityType`; `filteredLifecycleLeads` and activity lazy-load `useEffect` read `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown`.
7. **`src/app/door-to-door-reporting/page.tsx`** (`DoorToDoorReportingPage`): Staged `filters` (`date`, `user`, `campaign`); `filteredRoutes`, `filteredActivities`, and `filteredLeads` read `appliedFilters`; added `<ApplyFiltersButton />`.
8. **`src/app/field-activity-report/page.tsx`** (`FieldActivityReportPage`): Staged `filters` (`date`, `user`, `outcome`, `franchisee`, `dashbackOnly`); `filteredVisitNotes` and `filteredUpsells` read `appliedFilters`; added `<ApplyFiltersButton />`.

### Task 2: Field Sales, Operations & Workspace Filter Regions (8 files)
1. **`src/app/field-sales/page.tsx`** (`DoorToDoorDashboard`): Staged `proximityFilters` (`name`, `dateRange`, `rep`, `outcome`); `nearbyRecentVisits` `useMemo` reads `appliedProximityFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown`.
2. **`src/components/operations/franchise-prospects-client.tsx`** (`FranchiseProspectsClient`): Staged `searchTerm`, `statusFilter`, and `stateFilter`; `filteredProspects` reads `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown`.
3. **`src/components/training-appointments-client.tsx`** (`TrainingAppointmentsClient`): Staged `searchTerm`, `selectedStatus`, and `dateFilter`; `filteredAppointments` reads `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown`.
4. **`src/components/check-ins-client.tsx`** (`CheckinsClientPage`): Staged `filters` (`date`, `user`, `franchisee`, `status`); URL search param initialization calls `applyFilters(newFilters)`; `filteredLeads` reads `appliedFilters`; added `<ApplyFiltersButton />`.
5. **`src/components/visit-notes-client.tsx`** (`VisitNotesClient`): Staged `filters` (`capturedBy`, `date`, `outcome`, `status`, `companyName`, `fieldSales`, `dashbackOnly`); `filteredNotes` reads `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown`.
6. **`src/components/appointments/page.tsx`** (`AllAppointmentsPage`): Staged `filters` (`user`, `leadAssignedTo`, `date`, `createdDate`, `leadName`, `status`, `appointmentStatus`); `filteredAppointments` reads `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown`.
7. **`src/app/transcripts/page.tsx`** (`TranscriptsPage`): Staged `filters` (`leadName`, `phoneNumber`, `callId`, `date`); `filteredTranscripts` reads `appliedFilters`; added `<ApplyFiltersButton />` and `onFilterKeyDown`.
8. **`src/app/saved-routes/page.tsx`** (`SavedRoutesPage`): Staged Stop filters (`stopNameFilter`, `stopAddressFilter`) and Route filters (`routeNameFilter`, `routeDateFilter`, `routeUserFilter`) independently; `filteredSortedRouteLegs` and `filteredAllRoutes` read their respective `applied*` states; each region has its own `<ApplyFiltersButton />` and `onFilterKeyDown`.

## Verification

- Ran `npx tsc --noEmit` filtered to all 16 modified files: **0 errors** (`NO_ERRORS_IN_MODIFIED_FILES`).
- Note: `git commit` could not be executed from within the sandboxed environment (`.git/index.lock: Operation not permitted`), so changes are left unstaged in the working tree for the orchestrator to commit.

## Self-Check: PASSED
- All 16 files in `files_modified` verified modified and type-checked with 0 errors.
- `27-03-SUMMARY.md` created on disk.
