---
phase: 108-revenue-analysis-commission-attribution-and-am-review
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/types.ts
  - src/lib/sales-commission-helper.ts
  - src/lib/sales-commission-helper.test.ts
  - src/app/api/sales-commission/route.ts
  - src/app/api/reports/revenue-analysis/attribution/route.ts
  - src/components/reports/revenue-analysis-client.tsx
autonomous: true
requirements:
  - REV-COMM-01
  - REV-COMM-02
  - REV-COMM-03
  - REV-COMM-04

must_haves:
  truths:
    - "Sales Manager (and Admin/Superadmin) can mark any signed customer in the Revenue Analysis 'List of Signed Leads & Customers' table as either 'AM Signed (Commission)' or 'Head Office (No Commission)'"
    - "Sales Manager can 1-click confirm the displayed Account Manager is correct (recording amConfirmedBy and amConfirmedAt) or update the Account Manager via a searchable dropdown (saving signedUpAccountManager + signedUpAccountManagerUpdatedAt, and optionally updating accountManagerAssigned)"
    - "When a Sales Manager updates the Account Manager (signedUpAccountManagerUpdatedAt set), resolveRevenueEffectiveAm displays the Sales Manager's confirmed/updated AM ahead of the SCF creator"
    - "The 'List of Signed Leads & Customers' table clearly indicates whether the displayed AM came from the SCF sender, Sales Manager confirmation/override, or company profile fallback, and displays 'Profile AM: <name>' whenever accountManagerAssigned differs from the displayed AM"
    - "Customers marked 'Head Office (No Commission)' are excluded/flagged as non-commissionable in Sales Commission calculations so Revenue Analysis and Sales Commission remain aligned"
  artifacts:
    - path: "src/app/api/reports/revenue-analysis/attribution/route.ts"
      provides: "Authenticated PATCH endpoint for Sales Managers/Admins to mark commission attribution (am_signed vs head_office), confirm AM, and update signedUpAccountManager (and optionally accountManagerAssigned)"
      exports: ["PATCH"]
    - path: "src/components/reports/revenue-analysis-client.tsx"
      provides: "Updated Signed Revenue & Customers Analysis table, summary pills (AM Commission vs Head Office MRR), inline/popover Sales Manager review controls, and updated CSV export"
    - path: "src/lib/sales-commission-helper.ts"
      provides: "Respects commissionAttribution === 'head_office' in commission eligibility / exclusion"
  key_links:
    - from: "src/components/reports/revenue-analysis-client.tsx"
      to: "/api/reports/revenue-analysis/attribution"
      via: "Sales Manager clicks Confirm AM, selects new AM, or toggles AM Signed vs Head Office"
    - from: "src/components/reports/revenue-analysis-client.tsx"
      to: "resolveRevenueEffectiveAm"
      via: "Prioritizes Sales Manager override (signedUpAccountManagerUpdatedAt) -> valid SCF author -> signedUpAccountManager -> accountManagerAssigned"
    - from: "src/app/api/sales-commission/route.ts"
      to: "src/lib/sales-commission-helper.ts"
      via: "Checks commissionAttribution === 'head_office' so head-office signups do not accrue AM commission"
---

# Phase 108: Revenue Analysis Commission Attribution & Sales Manager AM Review

## Objective
Empower Sales Managers directly on the **Revenue Analysis** page (`Signed Revenue & Customers Analysis` -> `List of Signed Leads & Customers`) to:
1. Mark whether each signed customer was **AM Signed (Commission Eligible)** or **Created by Head Office (No AM Commission)**.
2. **Confirm** that the Account Manager shown (resolved from the SCF sender) is correct, or **Update the Account Manager** if incorrect — with changes immediately reflected in Revenue Analysis and synced with the Sales Commission system (`signedUpAccountManager`).
3. Surface any mismatch between the **SCF / Effective AM** and the **Company Profile AM (`accountManagerAssigned`)** directly in the table.

---

## Wave 1: Data Model, Precedence Logic & Backend API

### Task 1.1: Extend Types & Update Attribution Precedence
- **Files:** `src/lib/types.ts`, `src/lib/sales-commission-helper.ts`, `src/lib/sales-commission-helper.test.ts`
- **Changes:**
  - Add optional fields to `Lead` (and company-shaped records) in `src/lib/types.ts`:
    - `commissionAttribution?: 'am_signed' | 'head_office'`
    - `commissionAttributionUpdatedBy?: string`
    - `commissionAttributionUpdatedAt?: string`
    - `amConfirmedBy?: string`
    - `amConfirmedAt?: string`
    - `signedUpAccountManager?: string`
    - `signedUpAccountManagerUpdatedBy?: string`
    - `signedUpAccountManagerUpdatedAt?: string`
  - Update `isExcludedCommissionCustomer` / commission eligibility in `src/lib/sales-commission-helper.ts` so records with `commissionAttribution === 'head_office'` are treated as non-commissionable (`commissionEligible: false` / excluded from AM commission payout).
  - Add unit tests in `src/lib/sales-commission-helper.test.ts` verifying `head_office` attribution behavior and manual AM override precedence.

### Task 1.2: Create Sales Manager Attribution & AM Review API Route
- **File:** `src/app/api/reports/revenue-analysis/attribution/route.ts`
- **Changes:**
  - Implement `PATCH /api/reports/revenue-analysis/attribution`:
    - Authenticate request and verify user role is `Sales Manager`, `admin`, `superadmin`, or `super user` (return `403` otherwise).
    - Validate payload:
      - `recordId: string` (required)
      - `isCompany: boolean`
      - `commissionAttribution?: 'am_signed' | 'head_office'`
      - `confirmAm?: boolean`
      - `signedUpAccountManager?: string`
      - `updateProfileAm?: boolean` (optional: if true, also updates `accountManagerAssigned` on the company/lead doc)
    - Resolve target Firestore document (`companies/{recordId}` or `leads/{recordId}`, checking existence; if `isCompany` and `leads/{recordId}` also exists, optionally sync `signedUpAccountManager` / `commissionAttribution` so both stay consistent).
    - Write audit timestamps & actor (`updatedBy`, `updatedAt`).
    - Return `{ success: true, updatedFields }` so the client can optimistically/immediately update local state without a full page reload.
- **Also check `src/app/api/sales-commission/route.ts`:**
  - Ensure `commissionAttribution` is included in any projected fields / record mapping so `head_office` records are respected.

---

## Wave 2: Revenue Analysis UI & Sales Manager Controls

### Task 2.1: Fix `resolveRevenueEffectiveAm` Precedence & Source Metadata
- **File:** `src/components/reports/revenue-analysis-client.tsx`
- **Changes:**
  - Update `resolveRevenueEffectiveAm(lead)` so that if `lead.signedUpAccountManagerUpdatedAt && lead.signedUpAccountManager` is present (explicit Sales Manager override), it returns `lead.signedUpAccountManager` **before** checking `lead.scfs`.
  - Add a companion helper `resolveRevenueAmDetails(lead)` returning:
    - `effectiveAm: string`
    - `source: 'sm_override' | 'scf_author' | 'signed_up_field' | 'profile_assigned' | 'unassigned'`
    - `scfAuthor: string | null`
    - `profileAm: string | null`
    - `hasProfileMismatch: boolean` (`Boolean(profileAm && effectiveAm !== 'Unassigned' && profileAm !== effectiveAm)`)

### Task 2.2: Add Sales Manager Review & Commission Attribution Controls to `Signed Revenue & Customers Analysis`
- **File:** `src/components/reports/revenue-analysis-client.tsx`
- **Changes:**
  - Determine `canReviewRevenueAttribution` from `userProfile?.role` (`Sales Manager`, `sales manager`, `sales_manager`, `admin`, `superadmin`, `super user`).
  - **Summary & Filter Enhancements in `Signed Revenue & Customers Analysis`:**
    - Add summary pills in the card header or above the table showing:
      - `AM Commission` (count & MRR)
      - `Head Office` (count & MRR)
      - `Unreviewed` (count)
    - Add a quick filter toggle above the table: `All` | `AM Commission` | `Head Office` | `Unreviewed` | `AM Mismatch`.
  - **Table Columns in `List of Signed Leads & Customers`:**
    - **Account Manager column:**
      - Show `effectiveAm` + subtle source tag (`SCF` / `SM Updated` / `Confirmed` / `Profile`).
      - If `hasProfileMismatch`, show `Profile AM: {profileAm}` in amber below.
      - For Sales Managers (`canReviewRevenueAttribution`):
        - If not yet confirmed (`!lead.amConfirmedAt` and `!lead.signedUpAccountManagerUpdatedAt`), show a compact **Confirm** check button (`1-click` confirms the displayed AM and saves `amConfirmedBy`/`amConfirmedAt` + locks `signedUpAccountManager`).
        - Show an **Edit / Change AM** button opening a searchable popover/select of alphabetically sorted `accountManagers` (plus option to also update Company Profile `accountManagerAssigned`), calling `PATCH /api/reports/revenue-analysis/attribution`.
    - **Commission / Origin Type column (`Commission`):**
      - Display status badge: `AM Commission` (emerald), `Head Office` (slate/indigo), or `Unreviewed` (amber).
      - For Sales Managers, provide a 2-option segmented toggle or dropdown (`AM Signed` vs `Head Office`) that calls `PATCH /api/reports/revenue-analysis/attribution` and updates local state immediately.
  - **CSV Export (`Export Signed CSV`):**
    - Include `Commission Attribution`, `AM Source`, `Profile AM`, and `AM Confirmed` columns.

---

## Wave 3: Verification

### Task 3.1: Automated & Manual Verification
- Run unit tests: `npx tsx src/lib/sales-commission-helper.test.ts` (or `npm test` / project test runner).
- Run typecheck: `npx tsc --noEmit`.
- Verify UI flow:
  1. Confirm `resolveRevenueEffectiveAm` shows SCF author by default, and switches to Sales Manager's updated AM once overridden.
  2. Confirm Sales Manager can mark a signed customer as `AM Signed` vs `Head Office`, confirm AM, and update AM, with state persisting across page refresh.
  3. Confirm non-Sales-Manager roles (e.g. Account Manager) see read-only badges without edit controls and receive `403` if calling the PATCH endpoint directly.
