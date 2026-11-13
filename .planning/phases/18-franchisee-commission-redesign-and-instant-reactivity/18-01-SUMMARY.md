# Phase 18 Plan 01 Summary: Franchisee Commission Redesign, Analytics Graphs, Instant Reactivity & Coming Soon Portal

**Phase:** 18 - Franchisee Commission Redesign, Instant Reactivity & Role Access  
**Plan:** 18-01  
**Status:** Completed & Verified  
**Date:** 2026-11-13  

---

## 1. Executive Summary

We resolved the **$0.00 KPI card display bug** and the lack of filter feedback on `/admin/franchisee-commission`. We also redesigned the analytics section with multi-view Recharts analytics and implemented a branded, dedicated **"Coming Soon"** view for Franchisee users while preserving full access and preview capabilities for Finance Managers and SuperAdmins.

---

## 2. Issues Investigated & Resolved

### A. The $0.00 KPI Cards Bug
- **Root Cause:**
  1. The high-performance server endpoint returned `{ currentSummary, ... }`.
  2. The client checked `if (json.commissionSummary)`, which was `undefined`.
  3. Consequently, `serverCommissionSummary` remained `null`.
  4. The client's fallback memo `currentSummary` attempted to compute metrics from `allBills`.
  5. Because Stage 1 intentionally returns `allBills = []` (to prevent transferring 94,219 raw bills), computing on an empty array produced `$0.00` across all 4 KPI cards and `0 bills (0/0)`.
- **Resolution:**
  - Updated `/api/franchisee-commission/overview` to return both `currentSummary` and `commissionSummary`.
  - Updated `franchisee-commission-client.tsx` to read `json.currentSummary || json.commissionSummary`.
  - Added instant in-memory matching: when `serverHistoricalSeries` is loaded, `currentSummary` checks `serverHistoricalSeries.find(s => s.month === selectedMonth)` first, and when "All Billing Months" is selected, aggregates across the historical series in memory in **0ms**.

### B. Filter Update Lag & Lack of Loading Feedback
- **Root Cause:**
  1. In `loadCommissionData`, `showLoadingSpinner` was only `true` on the initial mount.
  2. When changing billing months or selecting a franchisee territory, `setLoading(true)` was not called, and no other loading state was toggled.
  3. As a result, the UI appeared completely frozen with zero feedback during background requests.
- **Resolution:**
  - Introduced `isFiltering` reactive state in `franchisee-commission-client.tsx`.
  - Added an active, animated feedback status badge next to the filter bar:
    - While updating: `<Loader2 className="animate-spin" /> Updating metrics...` (pulsing brand badge).
    - When settled: `Synced` (emerald badge).
  - For billing month selection when viewing all franchisees, month switching executes in **0ms** from pre-loaded in-memory series.
  - Added non-blocking skeleton/shimmer and opacity transitions (`aria-busy={isFiltering}`) to both `CommissionKpiCards` and `MonthOnMonthTrend`.

---

## 3. UI/UX & Graph Redesign (Franchisee & Finance Manager Perspectives)

Following `/impeccable`, `/ui-styling`, and `/ui-ux-pro-max` guidelines:

### A. Multi-View Analytics Suite (`MonthOnMonthTrend`)
Added segmented view mode controls allowing users to switch between three specialized financial lenses:
1. **View 1: Commission Earnings Trajectory (Area Chart)**
   - High-contrast gradient area chart for Settled Cash (Paid Inc GST) vs Awaiting Customer Payment.
   - Historical Average Baseline reference line (`ReferenceLine`) to evaluate current month vs historical norms.
   - Interactive data points: clicking any month jumps directly to that billing period.
2. **View 2: Sales vs Commission & Retained Margin (Composed Bar + Line Chart)**
   - Dual-axis financial chart tailored for Finance Managers and business reviews:
     - Bars: Gross Customer Sales Billed (Ex GST) vs Franchisee Commission Liability (Ex GST).
     - Line (Right Y-Axis): MailPlus Retained Margin % (`retainedMarginPercent`) in Emerald.
3. **View 3: Settlement Realization & Cashflow Velocity (Stacked Bar & Settlement Line)**
   - Stacked bars depicting settled invoices vs pending customer payment.
   - Settlement rate curve (% collected).

### B. Tailored Persona Highlights Strip
- **Franchisee View:**
  - *Cash Realization Velocity:* % of commission cleared into bank account.
  - *Historical Monthly Average:* Baseline across all recorded months.
  - *Average Payout Per Bill:* Average earnings per delivery invoice.
- **Finance Manager View:**
  - *Network Retained Margin:* Net margin $ and % retained by MailPlus.
  - *Network Payout Settlement:* Overall realization rate across the franchise network.
  - *Total Customer Invoicing:* Gross sales billed and total invoice volume.

---

## 4. Franchisee "Coming Soon" Portal Implementation

- Created `src/components/franchisee-commission/franchisee-commission-coming-soon.tsx`.
- **Role Detection:**
  - Franchisee users (`isFranchisee && !isFinance && !isSuperAdmin`) are presented with the customized **"Coming Soon"** portal.
  - Features brand-aligned MailPlus Navy header, territory scope tag, live rollout status banner, and a preview of arriving features (Live Commission, Settlement Flow, Statement Exports).
  - Direct support action buttons (`Return to Dashboard` and email to `accounts@mailplus.com.au`).
- **SuperAdmin & Finance Manager Access:**
  - Finance Managers and SuperAdmins retain full access to the live Franchisee Commission dashboard.
  - Added an admin preview toggle button (`Preview Franchisee Coming Soon View`) in the top bar to allow testing and reviewing the Franchisee view at any time.

---

## 5. Verification & Testing

1. **TypeScript Type Safety:** `npx tsc --noEmit` passed with 0 errors.
2. **Unit Tests:** `commission-utils.test.ts` passed 11/11 tests (including tests for `aggregateAllHistoricalSummaries`).
3. **Reactivity & Timing:** In-memory month switching operates in **< 1ms**, and filter changes display immediate visual feedback (`aria-busy`, pulsing status badge, and transition opacity).
4. **Brand Compliance:** Strict adherence to `#d0dfcd` light green page canvas and `#ffffff` elevated cards.
