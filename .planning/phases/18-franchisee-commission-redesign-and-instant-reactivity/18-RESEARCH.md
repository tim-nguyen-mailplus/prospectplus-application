# Phase 18 Research: Franchisee Commission Redesign, Graph Analytics & Instant Reactivity

## 1. Problem Investigation

### A. Why the KPI Cards Showed All $0.00
- **Client/Server Key Mismatch:**
  In `src/lib/commission-server.ts`, the endpoint response is typed as:
  ```typescript
  export interface CommissionOverviewResponse {
    success: boolean;
    currentSummary: MonthlyCommissionSummary;
    historicalSeries: MonthlyCommissionSummary[];
    leagueRows: FranchiseeLeagueRow[];
    ...
  }
  ```
  However, in `src/components/franchisee-commission/franchisee-commission-client.tsx` (lines 169-171):
  ```typescript
  if (json.commissionSummary) {
    setServerCommissionSummary(json.commissionSummary);
  }
  ```
  Because `json.commissionSummary` was undefined (the server passed `currentSummary`), `serverCommissionSummary` remained `null`.
  When `currentSummary` was computed on line 220:
  ```typescript
  const currentSummary = useMemo(() => {
    if (serverCommissionSummary && serverCommissionSummary.month === selectedMonth) {
      return serverCommissionSummary;
    }
    return computeMonthlyCommissionSummary(allBills, selectedMonth, effectiveFranchiseeFilter);
  }, ...);
  ```
  Since `serverCommissionSummary` was null, it fell back to `computeMonthlyCommissionSummary(allBills, ...)`.
  In Stage 1 (fast load), `allBills` is purposely `[]` (empty array to avoid transferring 94,219 records). Computing over an empty array returned `$0.00` for all metrics.

- **Fix:**
  1. Have `/api/franchisee-commission/overview` return both `currentSummary` and `commissionSummary`.
  2. Have `franchisee-commission-client.tsx` check `json.currentSummary || json.commissionSummary`.
  3. Ensure `currentSummary` memo checks `serverHistoricalSeries.find(s => s.month === selectedMonth)` first. Because `serverHistoricalSeries` contains the monthly rollups for *every* month, changing the billing month in the dropdown updates the KPI cards **instantly (0ms)** without waiting on any network request.

### B. Why Changing Filter Values Took Time with No Feedback
- In `loadCommissionData`, `showLoadingSpinner` is only `true` on initial page mount.
- When `onSelectMonth` or `onValueChange` for franchisee was called, `showLoadingSpinner` was `false`, leaving `loading = false`.
- The user clicked a filter option, the dropdown closed, and the UI sat completely frozen and unchanged for 2-3 seconds with zero loading indicator, zero spinner, and zero visual feedback.
- **Fix:**
  1. Add an `isUpdatingFilters` reactive state.
  2. Display an active shimmering skeleton or subtle loading indicator over the KPI cards and charts during background refreshes.
  3. For billing month changes when Franchisee is "all", update state synchronously from in-memory `serverHistoricalSeries` in 0ms!

## 2. Personas & Graph Design

### Franchisee Persona Needs:
1. **Commission Velocity & Realization:**
   - How much commission have I earned ($ ex GST & inc GST)?
   - How much has actually cleared and been paid into my bank account vs what is still awaiting customer invoice payment?
   - Settlement rate percentage gauge / progress bar.
2. **Earnings Trajectory & Volume:**
   - Interactive Area/Bar chart of monthly earnings over time with trend baseline.
   - Number of customer delivery invoices and average payout per invoice.

### Finance Manager Persona Needs:
1. **Network Retained Margin & Sales Split:**
   - Gross Customer Invoicing vs Franchisee Commission Liability vs MailPlus Retained Margin ($ and %).
   - Composed Chart comparing Sales vs Commission with Retained Margin % line.
2. **Settlement Velocity Across Network:**
   - Network Paid % vs Awaiting Customer Payment.
3. **Franchisee League & Territory Leaderboard:**
   - Visual comparison of top territories and performance distribution.

## 3. Mandatory Rules Compliance
- **Page Background:** Must remain `#d0dfcd` (light sage green). Elevated cards must be `#ffffff`.
- **Franchisee Dropdown:** Must remain sorted alphabetically and searchable.

