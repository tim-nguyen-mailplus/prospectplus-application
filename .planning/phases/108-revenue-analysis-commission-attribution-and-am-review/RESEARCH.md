# Phase 108 Research: Revenue Analysis Commission Attribution & Sales Manager AM Review

**Date:** 2026-12-15
**Phase:** 108-revenue-analysis-commission-attribution-and-am-review

## 1. Current Behavior in `Signed Revenue & Customers Analysis`

Checked `src/components/reports/revenue-analysis-client.tsx`:

- **Account Manager column (`LIST OF SIGNED LEADS & CUSTOMERS`, line 3117):**
  - Populated at line 1471 via `resolveRevenueEffectiveAm(l)` (lines 42–74).
  - **What `resolveRevenueEffectiveAm(l)` actually does:**
    1. Reads `lead.scfs` (fetched via `collectionGroup(firestore, 'scfs')` at line 795 and attached to each lead/company by parent doc ID at lines 829–846).
    2. Filters out `cancelled` / `superseded` SCFs, service-change / entity-change SCFs (`service change`, `change of service`, `adding new service`, `change of entity`), and SCFs authored by Sarah (`/\bsarah\b/i`).
    3. Sorts remaining valid SCFs with a `createdByName` or `createdByEmail` by accepted/signed status first, then most recent timestamp (`acceptedAt || signedAt || createdAt`), and returns `best.createdByName || best.createdByEmail` (the **AM who created/sent out the SCF**).
    4. Falls back to `lead.signedUpAccountManager || lead.accountManagerAssigned || 'Unassigned'` only if no valid SCF author exists.
  - **Comparison with Company Profile AM (`accountManagerAssigned`):**
    - In the **drill-down modal** (lines 3503–3509), if `lead.accountManagerAssigned` differs from `resolveRevenueEffectiveAm(lead)`, it renders `Assigned: {lead.accountManagerAssigned}` underneath.
    - In the **main Signed Leads & Customers table** (line 3117), it currently only renders `{item.accountManager}` without showing `accountManagerAssigned` when they differ.

## 2. Precedence Gap Discovered

- In `src/lib/sales-commission-helper.ts` (`resolveSignupAccountManager`, lines 318–390) and `src/app/api/sales-commission/route.ts` (`PATCH`, lines 663–709), the Sales Commission system already stores manual AM overrides on `companies/{companyId}` using:
  - `signedUpAccountManager`
  - `signedUpAccountManagerUpdatedBy`
  - `signedUpAccountManagerUpdatedAt`
- **Gap:** `resolveRevenueEffectiveAm` in `revenue-analysis-client.tsx` currently checks `lead.scfs` *before* `lead.signedUpAccountManager` (and ignores `signedUpAccountManagerUpdatedAt`). Thus, if a Sales Manager updates `signedUpAccountManager`, `resolveRevenueEffectiveAm` would still display the SCF creator instead of the Sales Manager's updated AM.
- **Fix:** Give `lead.signedUpAccountManagerUpdatedAt && lead.signedUpAccountManager` highest precedence in `resolveRevenueEffectiveAm`, aligning Revenue Analysis with `resolveSignupAccountManager`.

## 3. Role Permissions

- `src/hooks/use-permissions.tsx` line 100 grants `revenueAnalysis` view access to:
  `['admin', 'superadmin', 'super user', 'Sales Manager', 'sales manager', 'sales_manager', 'Account Managers', 'Account Manager', 'account managers', 'Marketing Specialist']`.
- Only `Sales Manager` (and `admin` / `superadmin` / `super user`) should be permitted to mark commission attribution (`am_signed` vs `head_office`), confirm the AM, or update the AM on signed customers.

## 4. Integration with Sales Commission System

- Marking a signed customer as `head_office` ("Created by Head Office — No AM Commission") vs `am_signed` ("AM Signed / Commission Eligible") should persist on the `companies` (or `leads`) document and be respected by `src/lib/sales-commission-helper.ts` / `src/app/api/sales-commission/route.ts` so both Revenue Analysis and Sales Commission stay consistent.
