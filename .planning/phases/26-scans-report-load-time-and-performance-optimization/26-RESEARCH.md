# Phase 26: Scans Report (`/scans/report`) Load Time & Performance Optimization — Research

**Researched:** 2026-11-14
**Target Route:** `/scans/report` (`src/app/scans/report/page.tsx`)
**Primary Files:**
- `src/app/scans/report/page.tsx`
- `src/components/scans/scans-reporting-client.tsx` (1,673 lines)
- `src/app/api/scans/report/route.ts` (1,499 lines)

---

## Root-Cause Bottleneck Analysis

### 1. Server-Side (`src/app/api/scans/report/route.ts`)

1. **14-Month Full `packages` Stream on Every Cache Miss (Lines 409–417, 551, 608–612)**
   - Even when `filterDateRange === 'this_month'` (the default), `this_week`, or `last_7`, `chartHistoryStart` forces `queryDateLimit` back 14 months (`new Date(now.getFullYear() - 1, now.getMonth() - 2, 1)`).
   - On every cache miss, `db.collection('packages').where('latest_scan_at', '>=', requiredLimitIso).select(...).stream()` streams **14 months of package documents** (including full `scans[]` arrays) from Firestore and aggregates them on the fly.
   - Because `responseCache` only keys by the exact filter string, **any** filter change (`selectedCourier`, `selectedFranchise`, `selectedSpeed`, `selectedScanType`, `filterCustomer`, etc.) misses `responseCache` and **re-streams 14 months of `packages` from Firestore**.

2. **No Server-Side SWR on Firestore `reports/scans_summary/ranges/{range}` Cache (Lines 366–395)**
   - `reports/scans_summary/ranges/{range}` only caches `isDefaultPreset` (non-franchisee, no filters) for **30 minutes**.
   - Once `ageMs >= 30 * 60 * 1000`, the next visitor blocks synchronously for the entire 14-month Firestore stream + aggregation + `await db.collection('reports')...set(...)` write.
   - Adding **Stale-While-Revalidate (SWR)** (e.g., fresh < 30 min, stale-but-servable < 6 hours with non-blocking background refresh + in-flight deduplication promise) ensures preset loads almost never block on a cold 14-month stream.

3. **Blocking Firestore Cache Write Before Response (Lines 1454–1469)**
   - `await db.collection('reports').doc('scans_summary').collection('ranges').doc(filterDateRange).set(...)` blocks `NextResponse.json(responseData)` until the large payload is written to Firestore. Making this fire-and-forget shaves write latency off the response.

4. **Missing Shared In-Memory Raw/Projected Package Cache for Admin Filter Changes**
   - Unlike Phase 23 (`src/lib/financial-reporting-server.ts`), `route.ts` has no shared in-memory cache of the 14-month projected `packages` dataset.
   - Caching a compact, pre-projected array of package records in memory (e.g., 5-minute TTL, deduplicated in-flight promise, bypassed on `?refresh=true`) allows all admin filter changes (`selectedCourier`, `selectedFranchise`, `selectedSpeed`, `selectedScanType`, `filterDateRange`, `filterCustomer`, etc.) to execute in **< 50ms** in memory with **0 Firestore reads**.

5. **Step B N+1 `packages` Queries for `unconfirmedCandidates` (Lines 1035–1068)**
   - Runs up to 3 sequential batches of 5 parallel `db.collection('packages').where('customer_name', '==', cu.name).limit(5).get()` queries on top of the main stream.
   - When the 14-month package dataset is already loaded in memory, any customer with a scan in the 14-month window prior to `currentStart` is already known — eliminating most/all of these N+1 queries, and any remaining check can be bounded/skipped or cached.

6. **Franchisee Requests Bypass All Persistent Caching & Run Redundant `users` Lookup (Lines 303–312, 352–363, 556–606)**
   - `isDefaultPreset` excludes `effectiveIsFranchisee`, so every franchisee visit hits Firestore (`users` doc + `partner_locations`/`companies` if cold + `packages` chunked by 30 customer names + `franchisee_name`).
   - When `franchisee` and `franchiseeId` are already passed in query params, the extra `db.collection('users').doc(uidParam).get()` read is unnecessary unless profile fields are missing.
   - Furthermore, if the 14-month projected package dataset is already warm in server memory (or via a franchisee-scoped response cache / `scans_summary` per-franchisee doc), franchisee requests can also resolve in **< 50ms**.

---

### 2. Client-Side (`src/components/scans/scans-reporting-client.tsx`)

1. **No `sessionStorage` SWR Hydration (Lines 385, 511–573)**
   - Every navigation to `/scans/report` initializes `loading = true` and `reportData = null`, forcing `<PercentageLoader label="Aggregating Scan Reports" />` to block the entire view until `/api/scans/report` responds.
   - Following the established pattern in Phase 17 (`/franchisee-commission`) and Phase 23 (`/financial-reporting`), hydrating from `sessionStorage` on mount (scoped by user/franchisee + filter key) gives **0ms instant render** on repeat visits while silently revalidating in the background.

2. **No `AbortController` in `fetchData()` (Lines 511–573)**
   - Rapid filter changes or unmount/remount can trigger overlapping `/api/scans/report` requests with race conditions. Adding `AbortController` prevents stale responses from overwriting newer filter state.

3. **Unnecessary Re-fetch When `refresh` Is Triggered Without Cache-Bust Clarity**
   - `isRefreshing` is in the `useEffect` dependency array; ensuring manual Refresh passes `refresh=true` and bypasses both `sessionStorage` and server caches cleanly without flickering back to `<PercentageLoader />` when `reportData` already exists.
