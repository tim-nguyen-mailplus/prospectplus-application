# Phase 23: Financial Management Report Load Time & Performance Optimization - Research

**Date:** 2026-11-14
**Target Route:** `/financial-reporting`
**Primary Files:**
- `src/app/financial-reporting/page.tsx`
- `src/components/financial-reporting/financial-reporting-client.tsx`
- `src/app/api/financial-reporting/route.ts`
- `src/lib/financial-reporting-helper.ts`

---

## 1. Current Architecture & Observed Bottlenecks

### A. Uncached Full-Collection Firestore Reads on Every Request (`src/app/api/financial-reporting/route.ts`)
Every `GET /api/financial-reporting` request executes `Promise.all` (lines 145–176) that unconditionally queries:
1. **Entire `companies` collection** (`.collection('companies').select(...22 fields).get()`) — thousands of documents read on every page load and every filter change.
2. **Entire `franchisees` collection** (`.collection('franchisees').get()`) — fetched without `.select(...)`, pulling all fields including large territory blobs.
3. **Entire `franchisee_bills` collection** (`.collection('franchisee_bills').get()`) — fetched without `.where(...)` or `.select(...)`, pulling every bill across all historical months and all fields.
4. **Target + Baseline `collectionGroup('invoices')` queries** — includes the `'items'` array field on every invoice document, significantly increasing Firestore egress and JSON deserialization cost.

### B. Zero Server-Side In-Memory Caching
Unlike `src/lib/accounting-server.ts` (which uses a 10-minute `OVERVIEW_CACHE_TTL_MS = 600_000` in-memory cache), `/api/financial-reporting` has **no** server-side cache.
- Changing any filter (`state`, `franchiseeId`, `invoiceType`, `status`, `partnerChannel`, `customerId`, `fuel`) re-runs all 4 Firestore collection/collectionGroup queries from scratch, even though the underlying month's raw records have not changed.
- `computeFinancialReport(...)` in `src/lib/financial-reporting-helper.ts` runs in pure memory (~10–40ms), meaning **95%+ of the load latency** is Firestore network I/O and document deserialization.

### C. Missing `fuel` Parameter Wiring
`financial-reporting-client.tsx` (line 208) sends `queryParams.set('fuel', fuel)` and includes `fuelSurchargeMode` in the `useEffect` dependency array (line 258), triggering a full server re-fetch whenever the user toggles **With Fuel / Without Fuel (Base)**. However, `src/app/api/financial-reporting/route.ts` never reads `searchParams.get('fuel')` into `filters.fuelSurchargeMode`.

### D. No Client-Side SWR / `sessionStorage` Hydration
`FinancialReportingClient` initializes `loading = true` and `data = null` on every mount. Even if the user just navigated away and came back, the UI blocks behind `<FullScreenLoader />` until the full `/api/financial-reporting` roundtrip completes.
By contrast, Phase 17 (`franchisee-commission`) and Phase 21 (`chart-of-accounts`) use `sessionStorage` SWR caching for **0ms** instant render on repeat visits with silent background revalidation.

### E. Heavy Eager Client Render (`src/components/financial-reporting/financial-reporting-client.tsx`)
`financial-reporting-client.tsx` is 4,450+ lines with multiple Recharts charts (`AreaChart`, `BarChart`, `PieChart`, `ComposedChart`, `LineChart`) and large tables (`byCustomer` returns the full un-truncated customer list).

---

## 2. Optimization Strategy

1. **Server-Side Layered In-Memory Cache (`src/lib/financial-reporting-server.ts` or `route.ts`)**:
   - Cache master lookups (`companiesMap`, `franchiseesMap`, `franchiseeStateMap`) for **10 minutes** (`600_000ms`), with an explicit `invalidateFinancialReportingCache()` / `?refresh=1` bypass.
   - Cache per-month raw invoices (`YYYY-MM` -> `RawInvoiceData[]`) and `rawBills` (`RawFranchiseeBillData[]`, using `.select(...)` to fetch only required fields) for **5–10 minutes**.
   - When filters (`state`, `franchiseeId`, `invoiceType`, `status`, `partnerChannel`, `customerId`, `fuel`) change on an already-cached month, `computeFinancialReport(...)` executes directly against cached arrays in **< 20ms** with **0 Firestore reads**.
2. **Client-Side SWR Caching + `AbortController` (`src/components/financial-reporting/financial-reporting-client.tsx`)**:
   - Hydrate immediately from `sessionStorage` (`prospectplus_financial_report_cache_v1`) when a matching cached payload exists for the default/selected filter key, rendering in **0ms** and refreshing silently in the background.
   - Show `<FullScreenLoader />` only on cold cache misses (`loading && !data`).
   - Abort superseded in-flight `fetch()` calls when filters change rapidly.
   - Add `?refresh=1` on manual Refresh button clicks so users can always force fresh Firestore reads.
3. **Wire `fuel` Query Parameter**:
   - Read `searchParams.get('fuel')` in `src/app/api/financial-reporting/route.ts` and pass `fuelSurchargeMode` into `filters`.
4. **Defer Off-Screen Tab Work**:
   - Ensure inactive `<TabsContent>` panels do not mount heavy Recharts SVG trees until their tab is selected (or keep `forceMount` off, which is Radix Tabs default, and memoize derived tab datasets).
