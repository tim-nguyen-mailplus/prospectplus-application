---
phase: 119-scans-performance-and-full-history-pagination
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/app/api/scans/list/route.ts
  - src/app/api/scans/summary/route.ts
  - src/components/scans/scans-client.tsx
  - firestore.indexes.json
autonomous: true
requirements:
  - SCANS-PERF-01
  - SCANS-FULL-HISTORY-02
  - SCANS-DEFAULT-VIEW-03

must_haves:
  truths:
    - "/scans loads in <1.5s by defaulting to 'This Month' instead of fetching 5,000 full package documents from the last 6 months"
    - "KPI strip displays accurate 'Current Month' and 'All Time' package counts using Firestore aggregation (getCountFromServer) rather than counting only client-loaded rows"
    - "Users can switch to 'All Time (From Beginning)' and browse every historical package without hitting a hard 5,000-record ceiling"
    - "Expanding a row lazy-loads full scan history on demand if projected table rows omit the full scans array"
  artifacts:
    - path: "src/app/api/scans/list/route.ts"
      provides: "Authenticated, role-scoped server endpoint with Firestore cursor pagination (startAfter), field projection (.select), and filter support"
    - path: "src/app/api/scans/summary/route.ts"
      provides: "Cached aggregation endpoint returning Current Month total, All-Time total, and status breakdown counts via count()"
    - path: "src/components/scans/scans-client.tsx"
      provides: "Default 'this_month' view, cursor-backed pagination / 'Load More', and server-backed All-Time browsing"
---

# Phase 119: `/scans` Fast Default View & Full-History Pagination

## Why `/scans` Currently Caps at 5,000 Packages ("All Time")

In `src/components/scans/scans-client.tsx`:
1. `useStagedFilters` sets `fetchLimit: 5000` by default.
2. When `filterDateRange === 'all'`, `fetchData()` sets `actualStart = new Date(now.getFullYear(), now.getMonth() - 6, 1)` (only the last 6 months) and runs `query(..., orderBy('latest_scan_at', 'desc'), limit(5000))`.
3. Every filter change re-fetches all `partner_locations` and downloads up to 5,000 full `PackageRecord` documents (including every nested `scans[]` array) directly in the browser, then batches `companies`, `leads`, and `operators` lookups in chunks of 30.

## Recommended Default View Strategy

**Default to `This Month` (`this_month`) + Show Accurate `All Time` & `This Month` Counts:**
- **Fast initial load:** Most operational triage (missing live status, in-transit exceptions, today's/this week's lodgements) happens in the current month. Defaulting `filterDateRange` to `'this_month'` immediately cuts initial Firestore reads and JSON payload size dramatically.
- **No blind spots:** Display a **Current Month** package count and an **All Time** package count in the KPI header using Firestore `count()` aggregation (`getCountFromServer` / Admin `.count().get()`), cached for 5 minutes—costing 1 aggregation read instead of downloading thousands of documents.
- **True "All Time" without the 5,000 ceiling:** When the user selects `All Time`, remove the 6-month cutoff and the 5,000-doc client cap by switching to **server-side cursor pagination** (`pageSize = 100` or `250` with `startAfter(lastLatestScanAt, lastDocId)`).

---

## Execution Plan

### Task 1: Server-Side Summary Aggregation Endpoint (`src/app/api/scans/summary/route.ts`)
- Authenticate caller via Firebase ID token (`getAuth().verifyIdToken`) and enforce franchisee scoping (`isFranchiseeRole` + `getActiveFranchiseeForUser`).
- Use Firestore `.count().get()` for:
  - `allTimeTotal`: total `packages` (scoped to franchisee when applicable).
  - `currentMonthTotal`: `packages` where `latest_scan_at >= startOfCurrentMonth`.
- Cache results in-memory for 5 minutes keyed by `scopeKey` (`admin` vs `franchisee:<name>`).

### Task 2: Cursor-Paginated & Projected List Endpoint (`src/app/api/scans/list/route.ts`)
- Accept query params: `dateRange` (`this_month`, `all`, `today`, `yesterday`, `this_week`, `last_week`, `last_month`, `custom`), `customDate`, `barcode`, `connote`, `customer`, `franchisees`, `statusFilter`, `cursor` (`latest_scan_at` + `docId`), and `pageSize` (default `100`, max `250`).
- Use Firebase Admin `.select(...)` to return only table-level fields (`code`, `connote_number`, `connote_numbers`, `latest_scan_at`, `sync_date`, `weight`, `manifested_at`, `real_time_status`, `customer_ns_id`, `customer_name`, `franchisee_name`, `operator_ns_id`, and latest scan metadata) — reducing payload size by ~70–85%.
- Reuse a 15-minute server-side metadata cache for `partner_locations`, `companies`, `leads`, and `operators` (same pattern as `src/app/api/scans/report/route.ts`) so the browser never re-fetches `partner_locations` on every filter change.
- Return `{ items, nextCursor, hasMore, totalInRange }`.
- Add a lightweight `GET /api/scans/package?code=<barcode>` (or `?detail=1`) to lazy-load full `scans[]` history when a user expands a row.

### Task 3: Update `ScansClient` (`src/components/scans/scans-client.tsx`)
- Change initial `filterDateRange` from `'all'` to `'this_month'` so initial load is fast.
- Update `All Time` option to query from the beginning of time (no 6-month cutoff, no 5,000 cap) using cursor pagination (`Next Page` / `Load More`) backed by `/api/scans/list`.
- Fetch `/api/scans/summary` in parallel on mount to display true **Current Month** and **All Time** totals on the KPI strip.
- Keep `Export CSV` supported by streaming/fetching the active filtered range (with an explicit confirmation if exporting >5,000 rows).

### Task 4: Verify Indexes & Performance
- Confirm `firestore.indexes.json` has composite indexes for `franchisee_name + latest_scan_at` and `customer_name + latest_scan_at` (for franchisee-scoped cursor pagination).
- Verify `npx tsc --noEmit` and test `/scans` with `This Month`, `All Time`, barcode lookup, and franchisee-scoped roles.
