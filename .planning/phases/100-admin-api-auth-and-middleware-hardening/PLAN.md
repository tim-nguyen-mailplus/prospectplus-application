---
phase: 100-admin-api-auth-and-middleware-hardening
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/middleware.ts
  - src/lib/api-auth.ts
  - src/app/api/admin/assign-lpo-account-manager/route.ts
  - src/app/api/admin/daily-call-audit/run/route.ts
  - src/app/api/admin/executive-dashboard/route.ts
  - src/app/api/admin/outbound-reporting/route.ts
  - src/app/api/admin/special-customers/backfill/route.ts
  - src/app/api/admin/telephony/provision-dialpad-webhook/route.ts
  - src/app/api/admin/telephony/settings/route.ts
  - src/app/api/admin/telephony/test-connection/route.ts
  - src/app/api/admin/bills/bulk-import/route.ts
  - src/app/api/admin/bills/purge-auto-cascade/route.ts
  - src/app/api/admin/invoices/bulk-import/route.ts
  - src/app/api/admin/leads/batch-enrich/route.ts
  - src/app/api/admin/leads/batch-enrich/job/route.ts
  - src/app/api/admin/non-customer-items/route.ts
  - src/app/api/admin/non-customer-items/[id]/route.ts
  - src/app/api/admin/products/route.ts
  - src/app/api/admin/products/[id]/route.ts
  - src/app/api/admin/products/bulk-import/route.ts
  - src/app/api/admin/services/route.ts
  - src/app/api/admin/services/[id]/route.ts
  - src/app/api/admin/services/bulk-import/route.ts
  - src/app/api/admin/surcharges-fees/route.ts
  - src/app/api/admin/surcharges-fees/[id]/route.ts
  - src/app/api/admin/companies/bulk-import-fee-rules/route.ts
  - src/app/api/admin/debt-management/bulk-import/route.ts
  - src/app/api/admin/tickets/extract/route.ts
  - src/app/api/admin/bill-credits/bulk-import/route.ts
  - src/app/api/admin/credit-memos/bulk-import/route.ts
  - src/app/api/admin/journals/bulk-import/route.ts
  - src/app/api/admin/payments/bulk-import/route.ts
  - src/app/admin/settings/page.tsx
  - src/app/admin/settings/telephony/page.tsx
  - src/app/admin/tickets/extract/page.tsx
  - src/components/executive-dashboard-client.tsx
  - src/components/reports-client.tsx
  - src/components/service-selection-dialog.tsx
  - src/components/lead-profile.tsx
  - src/components/lead-products.tsx
  - src/components/leads-client.tsx
  - src/components/leads/admin-enrichment-batches-dialog.tsx
  - src/components/leads/batch-enrichment-dialog.tsx
  - src/components/admin/bulk-import-bill-credits.tsx
  - src/components/admin/bulk-import-bills.tsx
  - src/components/admin/bulk-import-company-fee-rules.tsx
  - src/components/admin/bulk-import-credit-memos.tsx
  - src/components/admin/bulk-import-debt-assignments.tsx
  - src/components/admin/bulk-import-invoices.tsx
  - src/components/admin/bulk-import-journals.tsx
  - src/components/admin/bulk-import-payments.tsx
  - src/components/admin/bulk-import-products.tsx
  - src/components/admin/bulk-import-services.tsx
  - src/components/admin/create-user-dialog.tsx
  - src/components/admin/non-customer-items-manager.tsx
  - src/components/admin/products-catalog-manager.tsx
  - src/components/admin/service-line-items-manager.tsx
  - src/components/admin/surcharges-fees-manager.tsx
  - src/components/admin/user-management-table.tsx
  - src/app/api/admin/bills/bulk-import/route.test.ts
  - src/app/api/admin/bills/purge-auto-cascade/route.test.ts
  - src/app/api/admin/invoices/bulk-import/route.test.ts
  - src/app/api/admin/tickets/extract/route.test.ts
autonomous: true
requirements:
  - ADMIN-AUTH-01
  - ADMIN-AUTH-02
  - ADMIN-AUTH-03
  - ADMIN-AUTH-04
must_haves:
  truths:
    - "src/middleware.ts enforces default-deny (401 Unauthorized) on /api/admin/:path* when Authorization: Bearer <token> (or explicitly permitted machine header x-cron-key / x-api-key where required) is absent"
    - "Zero /api/admin/* routes accept or trust requestorUid, fallbackUid, or query ?uid= for authentication or identity resolution"
    - "All 58 /api/admin/* routes cryptographically verify Firebase ID tokens via requireAdminOrSuperAdmin, requireSuperAdmin, requireCronOrAdmin, or role-scoped requireUser"
    - "All client callers of /api/admin/* attach Authorization: Bearer <idToken> via authFetch (src/lib/auth-fetch.ts) so legitimate UI workflows do not break"
  artifacts:
    - path: "src/middleware.ts"
      provides: "Edge default-deny perimeter for /api/admin/:path*"
      exports: ["middleware", "config"]
    - path: "src/lib/auth-fetch.ts"
      provides: "Existing client fetch wrapper attaching Firebase ID token"
      exports: ["authFetch"]
---

# Phase 100: Admin API Auth & Middleware Hardening

## Objective
Audit and harden all 58 `/api/admin/*` route handlers to enforce cryptographic Firebase ID token verification (`requireAdminOrSuperAdmin` / `requireSuperAdmin` / role-scoped `requireUser` from `src/lib/api-auth.ts`), completely delete all `requestorUid` / `fallbackUid` / query-param `uid` trust patterns, add a default-deny `src/middleware.ts` perimeter for `/api/admin/:path*`, and migrate all client `fetch('/api/admin/...')` callers to `authFetch`.

---

## Current Audit Summary (58 Routes in `src/app/api/admin/`)

| Category | Count | Routes |
|---|---|---|
| Already using `requireAdminOrSuperAdmin` or `requireSuperAdmin` | 26 | `admin-approval`, `companies/[id]/revert-services`, `external-api-logs`, `franchisees/generate-link`, `franchisees/send-contact-update-links`, `revisions`, `revisions/revert`, `scans/send-test-*` (10), `settings/security`, `transfer-franchisee-ownership`, `users/delete`, `users/email-verification`, `users/reset-2fa`, `users/reset-password-direct`, `users/send-password-reset`, `users/unlink-franchisee`, `users/update-email` |
| Special token-gated | 2 | `backfill-fuel-surcharge` (`requireCronOrAdmin`), `impersonate` (`requireUser` + strict `admin`/`super user` check) |
| Custom `verifyIdToken` (no `requestorUid`) | 4 | `bill-credits/bulk-import`, `credit-memos/bulk-import`, `journals/bulk-import`, `payments/bulk-import` |
| Custom `verifyIdToken` + `requestorUid`/`fallbackUid` bypass | 3 | `companies/bulk-import-fee-rules`, `debt-management/bulk-import`, `tickets/extract` |
| `requestorUid`-only (ZERO token check — spoofable) | 15 | `bills/bulk-import`, `bills/purge-auto-cascade`, `invoices/bulk-import`, `leads/batch-enrich`, `leads/batch-enrich/job`, `non-customer-items`, `non-customer-items/[id]`, `products`, `products/[id]`, `products/bulk-import`, `services`, `services/[id]`, `services/bulk-import`, `surcharges-fees`, `surcharges-fees/[id]` |
| Completely unauthenticated | 8 | `assign-lpo-account-manager`, `daily-call-audit/run`, `executive-dashboard`, `outbound-reporting`, `special-customers/backfill`, `telephony/provision-dialpad-webhook`, `telephony/settings`, `telephony/test-connection` |

---

## Wave 1: Add `src/middleware.ts` Default-Deny Perimeter

### Task 1.1: Create `src/middleware.ts`
- Configure `export const config = { matcher: ['/api/admin/:path*'] };`.
- Note: Next.js Middleware runs on the Edge Runtime and **cannot** import `firebase-admin`. Its job is **fail-closed perimeter enforcement**, not cryptographic verification (which happens inside each route handler).
- Allow `OPTIONS` preflight if needed, otherwise require:
  - `Authorization: Bearer <non-empty-token>`, OR
  - `x-cron-key` (non-empty) for Cloud Scheduler / cron routes (`backfill-fuel-surcharge`, `daily-call-audit/run`), OR
  - `x-api-key` (non-empty) for NetSuite / external script routes (`bills/bulk-import`, `bills/purge-auto-cascade`, `invoices/bulk-import`, `tickets/extract`).
  - **Never** accept query parameters (`?api_key=`, `?requestorUid=`, `?uid=`) as credentials in middleware.
- If none of those headers are present, immediately return `NextResponse.json({ success: false, error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 })`.

---

## Wave 2: Harden All Unauthenticated & `requestorUid`/`fallbackUid` Routes (Role-Preserving)

> **Design Principle:** Keep `requireAdminOrSuperAdmin` and `requireSuperAdmin` strict for true admin-only routes (users, settings, scans, telephony, revisions, impersonate, backfills, batch-enrich). For Finance, Catalog, Reporting, Executive Dashboard, and Ticket Extract routes that legitimately serve non-admin roles (`finance`, `finance manager`, `debt management`, `sales manager`, `operations manager`, `franchisee`, sales reps), use **token-verified `requireUser(request, { allowedRoles / disallowedRoles })`** from `src/lib/api-auth.ts` (plus `EXCLUDED_ACCOUNTING_UIDS` where applicable) and **delete all `requestorUid` / `fallbackUid` / `?uid=` fallbacks**.

### Task 2.1: Lock down the 8 completely unauthenticated routes
- **Strict Admin (`requireAdminOrSuperAdmin` / `requireCronOrAdmin`):**
  - `src/app/api/admin/assign-lpo-account-manager/route.ts` (`GET`, `POST`) → `requireAdminOrSuperAdmin(request)`
  - `src/app/api/admin/daily-call-audit/run/route.ts` (`POST`) → `requireCronOrAdmin(request)` (supports both scheduled cron and Admin UI triggers)
  - `src/app/api/admin/special-customers/backfill/route.ts` (`GET`, `POST`) → `requireAdminOrSuperAdmin(request)`
  - `src/app/api/admin/telephony/settings/route.ts` (`GET`, `POST`) → `requireAdminOrSuperAdmin(request)` (derive `updatedBy` from `authResult.user.email || authResult.user.uid` instead of `body.updatedBy`)
  - `src/app/api/admin/telephony/test-connection/route.ts` (`POST`) → `requireAdminOrSuperAdmin(request)`
  - `src/app/api/admin/telephony/provision-dialpad-webhook/route.ts` (`POST`) → `requireAdminOrSuperAdmin(request)`
- **Role-Preserving (`requireUser`):**
  - `src/app/api/admin/executive-dashboard/route.ts` (`GET`) → `requireUser(request, { disallowedRoles: ['user'] })`. **Delete `?uid=` trust** and derive `uid = authResult.user.uid`. Franchisees remain scoped to their own franchisee; Finance and Admins retain full access.
  - `src/app/api/admin/outbound-reporting/route.ts` (`GET`) → `requireUser(request, { disallowedRoles: ['user', 'franchisee'] })` (preserves access for Sales Managers, Outbound Admins, Admins, and Sales/Marketing staff using `reports-client.tsx`).

### Task 2.2: Delete `requestorUid` & `fallbackUid` from the 3 hybrid routes (Role-Preserving)
- `src/app/api/admin/companies/bulk-import-fee-rules/route.ts`: Remove `fallbackUid` parameter and `requestorUid` body extraction; enforce `requireUser` with `['admin', 'super_admin', 'super admin', 'super user', 'superadmin', 'finance manager', 'finanace manager', 'finance', 'debt management', 'debt_management', 'debt-management']` + `EXCLUDED_ACCOUNTING_UIDS` check.
- `src/app/api/admin/debt-management/bulk-import/route.ts`: Remove `fallbackUid` and `requestorUid` completely; enforce token-only `requireUser` with the same finance/debt/admin role list + `EXCLUDED_ACCOUNTING_UIDS`.
- `src/app/api/admin/tickets/extract/route.ts`: Remove `explicitUid` / `requestorUid` fallback completely; verify Firebase ID token via `verifyIdToken` (or valid `x-api-key` header, retiring `?api_key=`), keeping its existing `allowed` roles + `roleAccessMatrix` + Franchisee scoping intact.

### Task 2.3: Replace `requestorUid`-only auth in the 15 spoofable routes (Role-Preserving)
- **Lead enrichment (2 routes — strict admin):**
  - `src/app/api/admin/leads/batch-enrich/route.ts` (`POST`) → `requireAdminOrSuperAdmin(request)` (delete `requestorUid`)
  - `src/app/api/admin/leads/batch-enrich/job/route.ts` (`GET`, `POST`) → `requireAdminOrSuperAdmin(request)` (delete `requestorUid`)
- **Bills & Invoices (3 routes — preserve Finance/Ops/Sales Manager + `x-api-key`):**
  - `src/app/api/admin/bills/bulk-import/route.ts` (`POST`) → Valid `x-api-key` header OR `requireUser` with `['admin', 'superadmin', 'super_admin', 'super admin', 'super user', 'finance', 'debt management', 'finance manager', 'operations manager', 'operations', 'sales manager']` + `EXCLUDED_ACCOUNTING_UIDS`; delete `requestorUid` and `?api_key=`.
  - `src/app/api/admin/bills/purge-auto-cascade/route.ts` (`POST`) → Valid `x-api-key` header OR `requireUser` with the same finance/ops/admin role list; delete `requestorUid` and `?api_key=`.
  - `src/app/api/admin/invoices/bulk-import/route.ts` (`POST`) → Valid `x-api-key` header OR `requireUser` with the same finance/ops/admin role list + `EXCLUDED_ACCOUNTING_UIDS`; delete `requestorUid` and `?api_key=`.
- **Catalog & Pricing (10 routes — preserve Sales/AM reads + Finance Manager edits):**
  - `products/route.ts`, `products/[id]/route.ts`, `products/bulk-import/route.ts`
  - `services/route.ts`, `services/[id]/route.ts`, `services/bulk-import/route.ts`
  - `non-customer-items/route.ts`, `non-customer-items/[id]/route.ts`
  - `surcharges-fees/route.ts`, `surcharges-fees/[id]/route.ts`
  - **Split `GET` vs Write:**
    - `GET` on `products/route.ts` and `services/route.ts` (and `[id]` if needed): `requireUser(request, { disallowedRoles: ['user'] })` so Sales Reps, Account Managers, Operations, and Finance continue loading products/services in `service-selection-dialog.tsx`, `lead-profile.tsx`, and `lead-products.tsx`.
    - `GET` on `surcharges-fees` / `non-customer-items`: `requireUser` with `['admin', 'super_admin', 'super admin', 'super user', 'superadmin', 'finance', 'debt management', 'finance manager', 'finanace manager']` + `EXCLUDED_ACCOUNTING_UIDS`.
    - `POST`/`PUT`/`PATCH`/`DELETE`/`bulk-import` on all 10 routes: `requireUser` with `['admin', 'super_admin', 'super admin', 'super user', 'superadmin', 'finance manager', 'finanace manager']` + `EXCLUDED_ACCOUNTING_UIDS` (strictly excluding `finance` from edits, matching existing `checkCatalogEditAuth`).
    - Delete all `requestorUid` query/body parameters and derive `updatedBy` / `createdBy` from `authResult.user.uid`.

### Task 2.4: Standardize the 4 custom-Bearer accounting bulk-import routes (Role-Preserving)
- `bill-credits/bulk-import/route.ts`, `credit-memos/bulk-import/route.ts`, `journals/bulk-import/route.ts`, `payments/bulk-import/route.ts`:
  - Replace duplicated `isAuthorizedRequest` + `ALLOWED_ROLES` boilerplate with `requireUser(request, { allowedRoles: ['admin', 'super user', 'superadmin', 'super_admin', 'super admin', 'owner', 'finance', 'debt management', 'debt_management', 'finance_manager', 'finance manager', 'manager'] })` + `EXCLUDED_ACCOUNTING_UIDS` check.

---

## Wave 3: Migrate Client Callers to `authFetch`

Update all client-side `fetch('/api/admin/...')` calls to use `authFetch` from `@/lib/auth-fetch` (and remove `requestorUid` from payloads/query strings):
- **Pages:** `src/app/admin/settings/page.tsx`, `src/app/admin/settings/telephony/page.tsx`, `src/app/admin/tickets/extract/page.tsx`
- **Admin Components:** `user-management-table.tsx`, `create-user-dialog.tsx`, `products-catalog-manager.tsx`, `service-line-items-manager.tsx`, `surcharges-fees-manager.tsx`, `non-customer-items-manager.tsx`, `bulk-import-bills.tsx`, `bulk-import-invoices.tsx`, `bulk-import-payments.tsx`, `bulk-import-products.tsx`, `bulk-import-services.tsx`, `bulk-import-bill-credits.tsx`, `bulk-import-credit-memos.tsx`, `bulk-import-debt-assignments.tsx`, `bulk-import-journals.tsx`, `bulk-import-company-fee-rules.tsx`
- **Shared / Non-Admin Components:** `executive-dashboard-client.tsx`, `reports-client.tsx`, `service-selection-dialog.tsx`, `lead-profile.tsx`, `lead-products.tsx`, `leads-client.tsx`, `admin-enrichment-batches-dialog.tsx`, `batch-enrichment-dialog.tsx`

---

## Wave 4: Update Unit Tests & Verify

- Update route tests that pass `{ requestorUid: ... }` without a Bearer token:
  - `src/app/api/admin/bills/bulk-import/route.test.ts`
  - `src/app/api/admin/bills/purge-auto-cascade/route.test.ts`
  - `src/app/api/admin/invoices/bulk-import/route.test.ts`
  - `src/app/api/admin/tickets/extract/route.test.ts`
- Run `npm run typecheck` and `npm test` (or vitest/jest) on updated route tests.
- Smoke-test unauthenticated `curl` requests to `/api/admin/*` returning `401` at middleware.
