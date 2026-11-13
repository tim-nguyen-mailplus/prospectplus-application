# Phase 24 Research: Invoicing-Gated Franchisee Finance Access

## Objective
Ensure **Financial Reporting** (`/financial-reporting`) and **Franchisee Commission** (`/admin/franchisee-commission`) are only visible and accessible to franchisee users who have Customer Invoicing enabled in User Settings (`customerInvoicingAccess`).

## Findings in Existing Codebase

1. **User Settings Invoicing Flag (`customerInvoicingAccess`)**:
   - Defined on `UserProfile` in `src/lib/types.ts` (`customerInvoicingAccess?: boolean`).
   - Managed in Admin User Settings (`src/components/admin/user-management-table.tsx` and `src/components/admin/create-user-dialog.tsx`) and hydrated in `src/hooks/use-auth.tsx`.
   - Evaluated via `hasFranchiseeCustomerInvoicingAccess(userProfile)` in `src/lib/lead-permissions.ts` (lines 513–521), which checks `userProfile.customerInvoicingAccess` when boolean, falling back to `isDefaultCustomerInvoicingFranchisee(userProfile)`.

2. **Current Permission Gap (`src/lib/lead-permissions.ts`)**:
   - `canAccessFranchiseeCommission` (lines 1015–1052) currently returns `true` for any user with `activeRole === 'franchisee'`, `isFranchiseeRole(userProfile)`, or `userProfile.franchiseeId`, without checking `hasFranchiseeCustomerInvoicingAccess(userProfile)`.
   - `canAccessAccountingAndFinance` (lines 932–1009) already returns `true` for Admins, SuperAdmins, Finance, and Finance Managers, and `false` when `activeRole` is switched to `'franchisee'`.

3. **Sidebar & Route Guards (`src/app/app-layout.tsx`)**:
   - `canAccessCommission` (`canAccessFranchiseeCommission(userProfile, isSuperAdmin, user?.uid)`) controls:
     - Collapsed flyout visibility for `finance-accounting` (`canAccessAccounting || canAccessCommission`)
     - Expanded `Finance & Accounting` sidebar group visibility (`canAccessAccounting || canAccessCommission`)
     - Flyout and expanded menu items for `/admin/franchisee-commission` and `/financial-reporting`
   - `isBlockedForUserRole` (lines 4025–4038) checks `canAccessAccountingAndFinance(...) || canAccessFranchiseeCommission(...)` for `/admin/franchisee-commission` and `/financial-reporting`.
   - Therefore, once `canAccessFranchiseeCommission` (and an explicit `canAccessFinancialReporting` or shared helper) enforces `hasFranchiseeCustomerInvoicingAccess(userProfile)` for franchisee users:
     - Franchisees with invoicing OFF will not see **Franchisee Commission**, **Financial Reporting**, or the **Finance & Accounting** group in the sidebar, and direct URL navigation will be blocked.
     - Franchisees with invoicing ON will see **Finance & Accounting** → **Franchisee Commission** and **Financial Reporting** (both rendering their Coming Soon views).

4. **Page-Level Guards**:
   - `src/app/admin/franchisee-commission/page.tsx` checks `canAccessFranchiseeCommission(userProfile, isSuperAdmin, user?.uid)`.
   - `src/app/financial-reporting/page.tsx` checks `canAccessAccountingAndFinance(...) || canAccessFranchiseeCommission(...)`.
   - Updating `canAccessFranchiseeCommission` (and optionally introducing `canAccessFinancialReporting` in `src/lib/lead-permissions.ts` for clarity) automatically enforces the gate at both sidebar and page levels.
