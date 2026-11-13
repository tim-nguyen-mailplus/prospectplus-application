---
phase: 24-invoicing-gated-franchisee-finance-access
plan: 01
status: complete
---

# Phase 24 Plan 01 Summary

## Implemented Changes
1. **Permission Gating (`src/lib/lead-permissions.ts`)**:
   - Updated `canAccessFranchiseeCommission` so franchisee users only have access when `hasFranchiseeCustomerInvoicingAccess(userProfile)` returns `true` (respecting the `customerInvoicingAccess` User Settings toggle).
   - Added `canAccessFinancialReporting` delegating to `canAccessAccountingAndFinance(...) || canAccessFranchiseeCommission(...)`.
   - Admins, SuperAdmins, Finance, and Finance Managers remain unaffected via `canAccessAccountingAndFinance`.

2. **Sidebar & Route Guards (`src/app/app-layout.tsx`, `src/app/financial-reporting/page.tsx`)**:
   - Wired `canAccessFinancialReporting` into `AppLayout` (`getFlyoutItemsForGroup`, collapsed flyout, expanded `Finance & Accounting` group, and `isBlockedForUserRole`) and `FinancialReportingPage`.
   - Franchisees without invoicing enabled no longer see **Finance & Accounting**, **Franchisee Commission**, or **Financial Reporting** in the sidebar and are blocked on direct navigation.
   - Franchisees with invoicing enabled see **Franchisee Commission** and **Financial Reporting** under **Finance & Accounting**, with both pages displaying their Coming Soon views.

## Verification
- `npx tsc --noEmit` exited with code 0 (zero TypeScript errors).
