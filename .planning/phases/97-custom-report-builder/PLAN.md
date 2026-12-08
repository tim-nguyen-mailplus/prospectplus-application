---
phase: 97-custom-report-builder
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/report-builder-registry.ts
  - src/lib/report-builder-types.ts
  - src/lib/report-builder-engine.ts
  - src/lib/report-builder-server.ts
  - src/app/api/report-builder/collections/route.ts
  - src/app/api/report-builder/reports/route.ts
  - src/app/api/report-builder/reports/[reportId]/route.ts
  - src/app/api/report-builder/run/route.ts
  - src/app/api/report-builder/export/route.ts
  - src/app/api/report-builder/audience/route.ts
  - src/app/api/cron/run-scheduled-reports/route.ts
  - src/app/report-builder/page.tsx
  - src/app/report-builder/[reportId]/page.tsx
  - src/components/report-builder/report-library-client.tsx
  - src/components/report-builder/report-builder-workspace.tsx
  - src/components/report-builder/criteria-builder-tab.tsx
  - src/components/report-builder/results-columns-tab.tsx
  - src/components/report-builder/highlighting-tab.tsx
  - src/components/report-builder/available-filters-tab.tsx
  - src/components/report-builder/audience-sharing-tab.tsx
  - src/components/report-builder/schedule-email-tab.tsx
  - src/components/report-builder/report-results-table.tsx
  - src/lib/navigation-config.ts
  - src/hooks/use-permissions.tsx
  - firestore.rules
autonomous: true
requirements:
  - RB-ACCESS-01
  - RB-CRITERIA-01
  - RB-RESULTS-01
  - RB-ENTERPRISE-01
  - RB-SHARE-01
  - RB-SCHEDULE-01
must_haves:
  truths:
    - "Logged-in users only see Firestore collections and subcollections in the Report Builder that map to features they already have access to via roleAccessMatrix + userOverrides, with Franchisee users automatically scoped to their own franchisee records"
    - "Users can build NetSuite-style Saved Reports with AND/OR Criteria groups, operator-aware value inputs, reorderable Results Columns, custom labels, sort order, Summary aggregations (Group, Count, Sum, Avg, Min, Max), and Formula columns"
    - "Users can configure Conditional Row Highlighting rules, Runtime Available Filters (staged with ApplyFiltersButton), and export results to CSV"
    - "Users can share saved reports with specific Users and/or Roles, and the system enforces that chosen recipients/roles also have access to the underlying collection (both in the Audience UI and server-side on save/run)"
    - "Users can configure Scheduled Email Delivery (Daily/Weekly/Monthly) executed by a dedicated cron endpoint dispatching HTML summary + CSV attachment via sendPhysicalEmail"
    - "All Report Builder pages strictly follow MailPlus Design System: light sage green (#d0dfcd) canvas, shared <PageHeader />, crisp white (#ffffff) cards, #095c7b primary actions, searchable dropdowns, and tabular-nums"
  artifacts:
    - path: "src/lib/report-builder-registry.ts"
      provides: "Curated registry of Firestore collections & collectionGroup subcollections mapped to use-permissions featureIds, typed field schemas, operators, and Franchisee scoping rules"
      exports: ["REPORT_COLLECTION_REGISTRY", "getAccessibleCollectionsForUser", "canRoleAccessCollection"]
    - path: "src/lib/report-builder-engine.ts"
      provides: "Pure evaluation engine for Criteria AND/OR groups, Formula evaluation, Summary Group/Aggregations, Conditional Highlighting, and CSV serialization"
      exports: ["executeReportPipeline", "evaluateCriteriaGroup", "evaluateFormulaColumn", "serializeReportToCsv"]
    - path: "src/lib/report-builder-server.ts"
      provides: "Server-side Firestore Admin query runner, saved_reports CRUD, audience access intersection validator, and scheduled email dispatcher"
    - path: "src/app/report-builder/page.tsx"
      provides: "Saved Reports Library route (/report-builder)"
    - path: "src/app/report-builder/[reportId]/page.tsx"
      provides: "NetSuite-style Report Builder & Live Results workspace (/report-builder/new and /report-builder/[reportId])"
    - path: "src/app/api/cron/run-scheduled-reports/route.ts"
      provides: "Cron endpoint for scheduled report email delivery"
      exports: ["GET"]
  key_links:
    - from: "src/lib/report-builder-registry.ts"
      to: "src/hooks/use-permissions.tsx"
      via: "Maps each collection/subcollection to a featureId in DEFAULT_ROLE_ACCESS / roleAccessMatrix"
    - from: "src/components/report-builder/audience-sharing-tab.tsx"
      to: "/api/report-builder/audience"
      via: "Fetches eligible users & roles annotated with collection access eligibility"
    - from: "src/app/api/report-builder/run/route.ts"
      to: "src/lib/report-builder-server.ts"
      via: "Verifies user access to report + base collection, runs scoped Admin Firestore query, applies engine pipeline"
---

# Phase 97: NetSuite-Style Custom Report Builder & Enterprise Saved Searches

## Goal
Build a dedicated **Custom Report Builder (`/report-builder`)** modeled after **NetSuite Saved Searches**, allowing authenticated ProspectPlus users to create, run, export, share, and schedule reports on Firestore collections and subcollections they already have permission to access.

---

## Architecture & Tracer-First Execution Plan

### Wave 1 — Tracer Slice: Collection Registry, Types, Engine & End-to-End Run API
1. **Types & Collection Registry (`src/lib/report-builder-types.ts`, `src/lib/report-builder-registry.ts`)**
   - Define `SavedReportDefinition`, `CriteriaGroup` (nested `AND` / `OR` rules), `CriteriaRule`, `ResultColumn` (field, customLabel, summaryType: `'none' | 'group' | 'count' | 'sum' | 'avg' | 'min' | 'max'`, sortDirection, formula), `HighlightingRule`, `AvailableFilter`, `ReportAudience` (`visibility: 'private' | 'shared' | 'public'`, `roles: string[]`, `userIds: string[]`), and `ReportSchedule` (`enabled`, `frequency`, `dayOfWeek`, `dayOfMonth`, `timeAest`, `recipients`, `format`).
   - Curate `REPORT_COLLECTION_REGISTRY` covering ProspectPlus's core collections & subcollections with their exact `featureId` from `use-permissions.tsx`, Firestore path (`collection` vs `collectionGroup`), `franchiseeField` (for automatic Franchisee-role scoping), and typed field schemas (`string | number | currency | boolean | date | array`):
     - `companies` (`featureId: 'companyProfile'`) — Name, ABN, Franchisee, Status, Account Type, MRR, Fuel Surcharge Rate, State, Created At, etc.
     - `companies/{companyId}/invoices` (`collectionGroup: 'invoices'`, `featureId: 'customerInvoicing'`) — Invoice Number, Company Name, Franchisee, Status, SubTotal, Tax, Total, Balance Due, Due Date, Issue Date, Paid Date.
     - `leads` (`featureId: 'outboundLeads'`) — Company Name, Contact Name, Email, Phone, Status, Lead Source, Franchisee, Sales Rep, Created At, Last Contacted.
     - `leads/{leadId}/notes` (`collectionGroup: 'notes'`, `featureId: 'historyAppointments'`) — Author, Category, Content, Created At, Lead ID.
     - `leads/{leadId}/appointments` (`collectionGroup: 'appointments'`, `featureId: 'appointmentReporting'`) — Appointment Date, Status, Outcome, Assigned Rep, Franchisee.
     - `franchisees` (`featureId: 'franchisees'`) — Internal ID, Name, Email, State, Commission Rate, Is Company Owned, MP Express Activated, StarTrack Activated.
     - `cs_requests` (`featureId: 'customerSuccessPipeline'`) — Company Name, Request Type, Status, Franchisee, Current MRR, New MRR, Requested Date, Reason.
     - `accounts_enquiries` (`featureId: 'accountsEnquiriesReporting'`) — Company Name, Enquiry Type, Status, Franchisee, Straight To Sarah, Created At, Closed At.
     - `visitnotes` (`featureId: 'visitNotes'`) — Company Name, Captured By, Franchisee, Outcome, Created At.
     - `upsells` (`featureId: 'signedCustomers'`) — Company Name, Franchisee, Service Name, Value, Created At.
     - `tickets` (`featureId: 'tickets'`) — Subject, Category, Status, Priority, Assigned To, Created At.
   - Implement server & client helper `canAccessCollection(userRoles, userOverrides, roleAccessMatrix, collectionKey)` using the exact `roleAccessMatrix` + `userOverrides` logic from `use-permissions.tsx`.

2. **Query, Aggregation & Formula Engine (`src/lib/report-builder-engine.ts`)**
   - Implement pure, unit-testable functions:
     - `evaluateCriteriaGroup(doc, group)`: Supports nested `AND` / `OR` groups and operators (`equals`, `not_equals`, `contains`, `starts_with`, `gt`, `gte`, `lt`, `lte`, `between`, `in`, `is_empty`, `is_not_empty`, `date_preset` such as `today`, `this_week`, `this_month`, `last_month`, `last_30_days`).
     - `evaluateFormulaColumn(doc, expression)`: Safe arithmetic (`+`, `-`, `*`, `/`), string `CONCAT(...)`, and `CASE WHEN <field> = <val> THEN ... ELSE ... END` evaluator (no `eval()` or `new Function()`).
     - `executeReportPipeline(docs, definition, runtimeFilters)`: Applies Criteria + Runtime Filters → computes Formula columns → applies `Group By` + `Sum / Count / Avg / Min / Max` aggregations when any column has a summaryType → applies Multi-column Sort → evaluates `HighlightingRule`s per output row → returns `{ rows, columns, totalMatched, truncated, executionMs }`.
     - `serializeReportToCsv(columns, rows)`: RFC-4180 compliant CSV export.

3. **Server Layer & API Routes (`src/lib/report-builder-server.ts`, `src/app/api/report-builder/...`)**
   - `GET /api/report-builder/collections`: Returns only collections from `REPORT_COLLECTION_REGISTRY` that the authenticated caller has access to.
   - `GET /api/report-builder/audience?collectionKey=...`: Returns all active users and roles, each tagged with `hasCollectionAccess: boolean` and `reason` (e.g., `"Role lacks Customer Invoicing access"`), so the Audience tab enforces intersection.
   - `GET / POST /api/report-builder/reports`: Lists reports created by the user OR shared with the user/their roles (filtered to those whose base collection the user can still access); creates new saved report after validating base collection access & audience access intersection.
   - `GET / PATCH / DELETE /api/report-builder/reports/[reportId]`: Owner-only edit/delete; read access for owner + eligible shared audience.
   - `POST /api/report-builder/run`: Accepts either `reportId` or an unsaved draft `SavedReportDefinition` + optional `runtimeFilters`. Verifies caller access to the base collection, applies Franchisee scoping if caller's active role is `Franchisee`, pushes equality/range Firestore `where()` clauses where index-safe, fetches up to 2,000 docs, runs `executeReportPipeline`, and returns results.
   - `POST /api/report-builder/export`: Runs the same validated pipeline and streams a downloadable `.csv` file.
   - `GET /api/cron/run-scheduled-reports`: Protected by `CRON_SECRET`; evaluates enabled `saved_reports` schedules due in the current AEST window, filters recipients to those who still have collection access, executes the report, and sends branded MailPlus HTML summary + CSV attachment via `sendPhysicalEmail`.

### Wave 2 — UI/UX: Saved Reports Library & NetSuite-Style Builder Workspace
4. **Navigation & Permissions (`src/lib/navigation-config.ts`, `src/hooks/use-permissions.tsx`, `firestore.rules`)**
   - Add `reportBuilder` feature key to `DEFAULT_ROLE_ACCESS` in `use-permissions.tsx` (accessible to all roles that have any reporting/CRM access, since collections themselves are gated per-user!).
   - Register `{ id: '/report-builder', defaultLabel: 'Report Builder', defaultHref: '/report-builder', defaultGroup: 'analytics-reports', iconName: 'ListFilter', featureId: 'reportBuilder' }` in `src/lib/navigation-config.ts`.
   - Update `firestore.rules` (delegating to `firestore-rules-author` subagent during execution) for `saved_reports/{reportId}`.

5. **Saved Reports Library (`src/app/report-builder/page.tsx`, `src/components/report-builder/report-library-client.tsx`)**
   - Follows `.impeccable/surfaces/report-builder.md`: `bg-[#d0dfcd]` canvas, `<PageHeader title="Report Builder" />` with `+ New Saved Report` CTA (`#095c7b`), segmented tabs (`All Accessible`, `My Reports`, `Shared With Me`, `Scheduled`), staged search/collection filter with `ApplyFiltersButton`, and white table card with starter templates on empty state.

6. **NetSuite-Style Builder & Results Workspace (`src/app/report-builder/[reportId]/page.tsx`, `src/components/report-builder/...`)**
   - `report-builder-workspace.tsx`: Header with inline report title, Base Collection `SearchableSelect` (filtered to user's accessible collections), `Run Preview`, `Save`, `Save As`, `Export CSV`, and 6-tab NetSuite workbench:
     - `criteria-builder-tab.tsx`: Nested AND/OR Criteria groups, field `SearchableSelect`, operator selector, date preset / typed value input.
     - `results-columns-tab.tsx`: Ordered column list with ↑/↓ reorder, Custom Label, Summary Type (`None`, `Group`, `Count`, `Sum`, `Avg`, `Min`, `Max`), Sort Priority & Direction, and Formula Column modal/inline editor with syntax helper.
     - `highlighting-tab.tsx`: Conditional Row Highlighting rules (condition + MailPlus semantic color swatch).
     - `available-filters-tab.tsx`: Pick fields to surface as runtime quick-filters on the report view.
     - `audience-sharing-tab.tsx`: Visibility (`Private`, `Shared with Users/Roles`, `Public to Eligible Roles`), searchable `MultiSelectCombobox` for Roles and Users with collection-access eligibility badges and validation blocking ineligible selections.
     - `schedule-email-tab.tsx`: Recurring schedule (`Daily`, `Weekly`, `Monthly`), AEST time, eligible recipient picker, format selector.
   - `report-results-table.tsx`: Runtime Available Filters bar (using `useStagedFilters` + `ApplyFiltersButton`), summary KPI strip (`tabular-nums`), sticky-header results table with conditional row highlighting, truncation notice if >2,000 raw docs, and client pagination.

---

## Verification Plan
- **Unit Tests (`src/lib/report-builder-engine.test.ts`)**:
  - Test nested `AND`/`OR` criteria evaluation, date presets, formula evaluation (`CASE WHEN`, arithmetic), `Group By` + `Sum`/`Count`/`Avg` aggregation, conditional highlighting, and CSV serialization.
  - Test `canAccessCollection` and audience intersection validation (ensuring a `Franchisee` or `Outbound` user cannot be granted access to `customerInvoicing` / `invoices` via a shared report).
- **Static & Build Checks**:
  - `npm run typecheck` (or `npx tsc --noEmit`)
  - `npm test` on `report-builder-engine.test.ts`
  - Run Impeccable detector (`/Users/ankithravindran/.gemini/config/skills/impeccable/scripts/impeccable detect --json ...`) on all created UI files.
