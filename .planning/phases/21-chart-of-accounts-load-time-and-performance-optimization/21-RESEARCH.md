# Phase 21: Chart of Accounts & General Ledger Performance Optimization — Research & Architecture Analysis

**Date:** 2026-11-14  
**Status:** In Progress / Planning  
**Scope:** Performance profiling, server route decoupling, pre-aggregated caching, lean payload projection, and client-side instant hydration for `/admin/chart-of-accounts`.

---

## 1. Executive Summary & Problem Statement

Users have reported that the **Chart of Accounts & General Ledger** page (`/admin/chart-of-accounts`) takes too long to load on first visit and filter changes, triggering the full-screen loading screen (`FullScreenLoader`) for several seconds.

Upon code profiling, the root cause is **monolithic server-side overfetching and redundant compute in `/api/accounting/overview`**:
1. When `/admin/chart-of-accounts` requests data, it calls `/api/accounting/overview?month=all&includeBills=false`.
2. Even with `includeBills=false`, the server executes **full Firestore collection scans** across `franchisee_bills`, `gl_journal_entries`, `franchisees`, and `franchisee_commission_summaries`.
3. The server then runs heavy CPU operations for unrelated features:
   - Computing Month-over-Month historical series (`buildHistoricalMoMSeries`).
   - Computing Franchisee Network League tables (`buildFranchiseeLeagueRows`).
   - Calculating itemized bill totals and customer payment summaries across every bill in history.
4. The server in-memory cache has a short TTL of **60 seconds**, meaning almost every user visit or serverless function cold boot performs the full multi-thousand document scan from scratch.
5. In the client (`ChartOfAccountsClient`), `loading` starts as `true`, completely unmounting the view and blocking the user behind a full-screen loader instead of rendering an immediate optimistic view or cached state.

---

## 2. Deep Dive: Bottleneck Breakdown

### 2.1 Backend / API Bottlenecks (`src/app/api/accounting/overview/route.ts` & `src/lib/accounting-server.ts`)

| Bottleneck | Current Behavior | Latency Impact |
| :--- | :--- | :--- |
| **Monolithic Firestore Scan** | `Promise.all` fetches all docs from `franchisee_bills` (thousands of docs), `gl_journal_entries`, `franchisees`, and `franchisee_commission_summaries`. | **2,500ms – 5,000ms** on cold start / cache miss |
| **Unrelated Heavy Compute** | Loops through all bills to calculate Franchisee League rows, MoM series, and franchisee summaries (none of which are displayed on the COA page). | **300ms – 800ms** |
| **Volatile In-Memory Cache** | Cache TTL is only 60 seconds (`OVERVIEW_CACHE_TTL_MS = 60_000`). In serverless environments (Vercel/Cloud Functions), cold instances have no shared cache. | Forces frequent cache misses |
| **Heavy Journal Entry Serialization** | Serializes hundreds of journal entries with nested line items into JSON, creating a multi-megabyte payload. | **400ms – 1,200ms** transfer & parse time |

### 2.2 Frontend / Client Bottlenecks (`src/components/admin/chart-of-accounts-client.tsx`)

| Bottleneck | Current Behavior | User Experience Impact |
| :--- | :--- | :--- |
| **Blocking Initial Load** | `loading` is set to `true` on mount, displaying `<FullScreenLoader />` and blocking all UI until the heavy API request finishes. | User stares at a loading screen for 3–6 seconds |
| **Zero Client-Side Caching** | No `sessionStorage` or SWR cache. Navigating away to another page and returning forces another blocking load. | Every navigation triggers a new loading screen |
| **Eager Full-Ledger Fetch** | Fetches all journal vouchers up front even though the user is viewing the "Chart of Accounts & Trial Balance" tab, not the "General Ledger Journal Entries" tab. | Wastes bandwidth and compute on data not currently visible |

---

## 3. Optimization Architecture & Strategic Solutions

We can reduce load time from **>4,000ms** to **< 150ms** (and **0ms** on subsequent visits) through five synergistic strategies:

### Strategy 1: Dedicated Lightweight COA Endpoint (`mode=coa` or `/api/accounting/chart-of-accounts`)
- Provide a specialized, lean endpoint query parameter: `?mode=coa`.
- When `mode=coa` is requested:
  - Skip `buildHistoricalMoMSeries`, `buildFranchiseeLeagueRows`, `computeMonthlyCommissionSummary`, and `franchiseeSummaries`.
  - Only return `accountBalances`, `glSummary`, and `availableMonths`.
  - Defer journal entries or fetch only the first 25 vouchers for the active filter.
- **Estimated Latency Reduction:** **-70% execution time**.

### Strategy 2: Pre-Aggregated Trial Balance & Extended Cache (TTL: 10 minutes)
- Increase server memory cache TTL from 60 seconds to **600 seconds (10 minutes)** for overview data.
- Add an explicit cache tag/invalidation hook (`revalidateTag` / `invalidateAccountingOverviewCache`) that only clears when new invoices or bills are created/imported.
- Compute the 14 master account balances directly from pre-aggregated monthly commission summaries when individual bills haven't changed.
- **Estimated Latency Reduction:** **-90% for warm requests (< 50ms)**.

### Strategy 3: Tab-Deferred Lazy Loading (Two-Stage Progressive Fetch)
- The page has two primary tabs:
  1. `Chart of Accounts & Trial Balance` (active by default)
  2. `General Ledger Journal Entries` (secondary tab)
- **Stage 1 (Instant):** Load master accounts (`accountBalances`) and Trial Balance KPI summary (`glSummary`).
- **Stage 2 (Deferred / On-Demand):** Only fetch detailed journal entries when the user clicks the "General Ledger Journal Entries" tab or clicks "View GL >" drilldown on a specific account code.
- **Estimated Latency Reduction:** Eliminates transfer of hundreds of multi-line journal vouchers on initial load.

### Strategy 4: Client-Side Instant Hydration via `sessionStorage` (SWR Pattern)
- When `ChartOfAccountsClient` mounts:
  - Check `sessionStorage.getItem('prospectplus_coa_cache')`.
  - If cached data exists from a previous visit within the last 15 minutes:
    - **Instantly render** the 14 accounts and Trial Balance cards (**0ms perceived load time!**).
    - Silently trigger `loadAccountingData(true)` in the background (showing the subtle spinning icon on the "Refresh" button rather than a blocking full-screen loader).
    - When fresh data arrives, seamlessly update the state and update `sessionStorage`.
  - If no cache exists: show the unified `<FullScreenLoader>` during the initial fast fetch.

### Strategy 5: Lean Payload & Voucher Pagination
- For the General Ledger view, paginate vouchers (25 per page) and lazy-expand journal entry line items instead of serializing entire voucher trees across all billing months.

---

## 4. Expected Performance Gains

| Metric | Before Optimization | After Optimization | Improvement |
| :--- | :--- | :--- | :--- |
| **First Page Visit (Cold)** | ~3,500ms – 6,000ms | ~350ms – 600ms | **~85% faster** |
| **Subsequent Visits (SWR Cache)** | ~3,500ms (blocking loader) | **0ms (Instant Render)** | **100% perceived elimination** |
| **Payload Size** | ~1.5 MB – 4 MB JSON | ~18 KB – 45 KB JSON | **~98% smaller payload** |
| **Firestore Document Reads** | Thousands per request | 1–15 docs (or cached memory) | **~99% fewer reads** |

---

## 5. Risk Assessment & Mitigations

- **Data Staleness Risk:** If another admin creates an invoice, will the user see stale balances?
  - *Mitigation:* Background SWR revalidation automatically runs on mount and when filters change; the manual "Refresh" and "Sync & Rebuild GL" buttons immediately force a fresh bypass (`refresh=1`).
- **Mathematical Accuracy:** Double-entry debits must equal credits ($0.00 variance) at all times.
  - *Mitigation:* The Trial Balance validation logic remains authoritative and checks debit/credit equality before caching or serving.
