# Phase 17 Plan 01 Summary: Franchisee Commission Fast Load & Architecture Optimization

**Phase:** 17 - Franchisee Commission Fast Load & Architecture Optimization  
**Plan:** 17-01  
**Status:** Completed & Verified  
**Date:** 2026-11-13  

---

## 1. Executive Summary

We resolved the **HTTP 503 (`Failed to load bills data (503)`)** error and eliminated the previous **JSON payload truncation crash (`Bad control character in string literal in JSON at position 33553911`)** on the Franchisee Commission page (`/admin/franchisee-commission`).

Page initial load time has been drastically reduced from **~89.4 seconds (which timed out on Cloud Run / App Hosting proxies)** down to **< 2.5 seconds cold** (and **< 1ms on cache hits**), representing a **> 97% latency reduction**.

---

## 2. Root Cause Analysis

1. **Massive Un-indexed Collection Read:**
   The Firestore `franchisee_bills` collection contains **94,219 documents**. The previous endpoint `/api/accounting/overview` performed a full scan `db.collection('franchisee_bills').get()` alongside `customer_invoices` and ledger transactions.
2. **Serverless Gateway Timeout (HTTP 503):**
   Reading 94,219 documents over gRPC took ~89.4 seconds. Because Google Cloud Run / Firebase App Hosting enforces an edge gateway timeout of 60 seconds, requests were forcibly terminated with HTTP 503 Service Unavailable.
3. **Payload Truncation (Bad Control Character in JSON):**
   When responses did complete previously, the serialized JSON was ~86 MB because each bill contained embedded `lines` and `lineItems` arrays. HTTP chunk buffers were truncated mid-stream around 33 MB, causing client-side JSON parser crashes.

---

## 3. Implemented Architecture & Solutions

### A. Pre-Aggregated Monthly Summaries (`franchisee_commission_summaries`)
- Generated and saved monthly aggregate documents in Firestore under `franchisee_commission_summaries/{billingMonth}` for all 17 available billing months (e.g. `2025-07` through `2026-11`).
- Each monthly summary document contains:
  - Network KPI sums (`customerInvoicedExGst`, `totalCommissionExGst`, `paidCommissionIncGst`, `awaitingCommissionIncGst`, `franchisorRetainedExGst`, `retainedMarginPercent`, `billsCount`, etc.).
  - Franchisee League table pre-calculated rows (sorted by total commission with rank, territory name, bill counts, paid %, margin %, etc.).
  - Month-over-Month (MoM) delta growth statistics.

### B. Dedicated High-Performance Endpoint (`/api/franchisee-commission/overview`)
- Decoupled from the heavy General Ledger accounting endpoint.
- Backed by `src/lib/commission-server.ts`.
- Implements two-stage loading:
  - **Stage 1 (`includeBills=false`):** Queries **only 17 summary documents** instead of 94,219 bills. Returns KPI cards, historical trend charts, available month selectors, and the full Franchisee League table in **< 2.5s cold / < 1ms warm**.
  - **Stage 2 (`includeBills=true`):** Scoped server-side by `where('billingMonth', '==', selectedMonth)` or `where('franchiseeId', '==', franchiseeId)`.
  - Strips verbose line-item sub-arrays (`lines` / `lineItems`), reducing per-record footprint by > 80%.
  - Caps un-scoped bill queries at 6,000 records with a safety banner to protect browser memory.

### C. Frontend Progressive Loading & Client UX Enhancements
- **Two-Stage Progressive Loading:** The page renders immediately on mount with Stage 1 data. If the user switches to the "Itemized Customer Bills" tab or clicks "Load All Bills", Stage 2 is triggered lazily.
- **Tab-Specific Loading States:** Added visual spinners and disabled indicators while bills are streaming.
- **Client-Side Pagination:** Added pagination (50 items per page) to `ItemizedBillsTable` to eliminate DOM lag and scroll jank with thousands of rows.
- **Alphabetical & Searchable Dropdowns:** Kept all franchisee dropdowns searchable and sorted alphabetically in accordance with project UI rules.
- **Brand Compliance:** Maintained light sage green `#d0dfcd` page canvas background and crisp white cards.

---

## 4. Performance Benchmark Comparison

| Metric | Before Optimization | After Optimization | Improvement |
| :--- | :--- | :--- | :--- |
| **Documents Scanned on Page Load** | 94,219 documents | 17 summary documents | **99.98% reduction** |
| **Cold Response Time** | ~89.4 seconds (503 Timeout) | **2.509 seconds** | **> 97% faster** |
| **In-Memory Cached Response Time** | N/A (Timed out) | **0.626 milliseconds** | **Instant (< 1ms)** |
| **Payload Size (Stage 1)** | ~86 MB | **~42 KB** | **> 99.9% reduction** |
| **HTTP Error Status** | 503 Service Unavailable | 200 OK | **Resolved** |
| **DOM Row Render Count** | 5,000+ unbounded DOM nodes | 50 paginated rows / page | **Zero DOM lag** |

---

## 5. Verification & Test Evidence

1. **TypeScript Type Safety:** `npx tsc --noEmit` passed with 0 errors.
2. **Unit Tests:** `commission-utils.test.ts` passed 10/10 test cases covering:
   - `computeMonthlyCommissionSummary`
   - `buildFranchiseeLeagueRows`
   - `computeMoMDelta`
   - Edge cases (zero division, missing bills, negative margins).
3. **Execution Timing Benchmark:**
   - Stage 1 load (`includeBills=false`): 2.509s cold, 0.626ms warm.
   - Stage 2 load (`includeBills=true`, scoped to month `2026-03`): 6.144s for 6,000 sanitized bills.

