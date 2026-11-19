# Phase 58 Research: Non-Customer Line Items & GL Mapping

## Findings from Firestore & Codebase

1. **Unmatched Non-Customer Line Items Observed in Firestore:**
   - `Approved Credits for Customer Goods`: 50 credit memos (54 lines) in `customer_credit_memos`, 0 invoices. NetSuite Account: `31133 COGs`.
   - `Resource`: 30 invoices (30 lines) in `companies/*/invoices`, 0 credit memos. NetSuite Account: `42110 Franchise Territory Income : Franchise Income - On Charges`.

2. **Chart of Accounts & GL Mapping (`src/lib/accounting-types.ts`, `src/lib/accounting-server.ts`):**
   - `DEFAULT_CHART_OF_ACCOUNTS` uses 4-digit GL codes (`1100`–`5110`).
   - `resolveServiceAccountingCodes` maps line items to `revenueAccountCode` and `commissionAccountCode`.
   - `buildFranchiseeBillFromInvoice` (around `src/lib/accounting-types.ts:1025-1155`) determines `effectiveModel` (e.g. `'No Franchisee Commission'`) and computes `billLineTotalExGst` and `franchisorRetainedExGst`.
   - `buildCreditMemoJournalEntry` (`src/lib/accounting-server.ts:1698`) currently hardcodes `accountCode: '4100'` (`Postal Services Revenue`) for all credit memo revenue reversals instead of resolving per-line GL accounts (e.g., `5200` for `Approved Credits for Customer Goods`).

3. **Financial Management (`src/lib/financial-reporting-helper.ts`):**
   - Both `/financial-reporting` and `/admin/financial-dashboard` (`src/app/api/admin/executive-dashboard/route.ts`) compute metrics via `computeFinancialReport` and ledger builders in `src/lib/financial-reporting-helper.ts`.
   - Currently, `src/services/firebase.ts:5283` excludes `"Resource"` from customer invoice completion checks, but `financial-reporting-helper.ts` does not exclude `"Resource"` or `"Approved Credits for Customer Goods"` from customer revenue/credit metrics or invoice/credit memo ledgers.

4. **Catalog UI & Navigation (`src/app/admin/services/page.tsx`, `src/app/admin/products/page.tsx`, `src/app/app-layout.tsx`, `src/lib/navigation-config.ts`):**
   - `/admin/services` and `/admin/products` share a segmented switcher (`Invoicing Services` | `Invoicing Products`) and `accountingAndFinance` permission.
   - Sidebar & breadcrumbs are configured in `src/lib/navigation-config.ts` and `src/app/app-layout.tsx`.
