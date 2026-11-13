# Phase 14 Summary: Purge Automated-Cascade Bills & Scope Franchisee Bill Display

## What Was Done

### 1. Data Model & Origin Scoping
* **Source Definition:** Defined `FranchiseeBillSource` (`'csv_bulk_import' | 'csv_import' | 'prospectplus_app' | 'legacy_cascade'`) in `src/lib/accounting-types.ts`.
* **Strict Validation Rule:** Updated `hasValidLinkedFranchiseeBill` in `src/lib/accounting-types.ts` so that ONLY bills from:
  1. `source === 'csv_bulk_import' | 'csv_import'` or `importedFromCsv === true`, OR
  2. `source === 'prospectplus_app'` or `appCreated === true`
  are considered valid. All legacy cascade backfill records (`source === 'legacy_cascade'` or generic unverified imports) are strictly filtered out.
* **ProspectPlus App Invoice Tagging:** In `src/app/api/invoices/create/route.ts` and `src/lib/accounting-server.ts`, whenever an invoice is created directly in the ProspectPlus application, both the invoice and the linked franchisee bill are stamped with `source: 'prospectplus_app'`.
* **Scoped Backfill Sync:** In `src/lib/accounting-server.ts`, updated `isValidApplicationInvoiceForBill` so that any future backfill operations strictly ignore legacy NetSuite bulk invoices and only process genuine ProspectPlus app-created invoices.

### 2. Purge API Endpoint
* **Created `POST /api/admin/bills/purge-auto-cascade`:**
  - Role-protected: SuperAdmins and Finance Managers only.
  - Supports `dryRun: true` (preview mode, calculates how many will be purged vs retained) and `dryRun: false` (atomic batch deletion).
  - Deletes target cascade bills from `franchisee_bills` and removes corresponding `JE-INV-*` and `JE-PAY-*` entries from `gl_journal_entries`.
  - Automatically invalidates the accounting overview cache on execution.
* **Unit Tests:** Created and verified `src/app/api/admin/bills/purge-auto-cascade/route.test.ts`.

### 3. CLI Purge Migration Script
* **Created `scripts/purge-auto-cascade-bills.ts`:**
  - Terminal-based utility supporting both `--dry-run` and `--apply`.
  - Analyzes `franchisee_bills`, retains CSV bills and ProspectPlus app bills, and batch-deletes all automated-cascade records.

### 4. Accounting Dashboard UI Updates
* **Updated UI Copy:**
  - Replaced badge `"AR 1200 → AP 2100 Auto-Cascade"` with `"AR 1200 • AP 2100 Franchisee Commissions"`.
  - Updated description to: *"Tracks Franchisee Bills imported via CSV and bills generated from customer invoices created in ProspectPlus. Settlement cascades automatically pay linked franchisee bills and post General Ledger entries."*
  - Updated card description: *"Showing franchisee vendor commission bills imported via CSV or generated from invoices created in ProspectPlus."*
* **Added "Purge Auto-Cascade Data" Action Button & Modal:**
  - Added an administrative action button with a confirmation dialog on `/admin/accounting`.
  - The modal automatically runs a dry-run preview displaying:
    - Total bills examined
    - CSV bills retained
    - ProspectPlus app bills retained
    - Bills to be purged
  - Admin can review the breakdown and click *"Confirm & Purge"* to clean up the synthetic cascade data in one click.

---

## Verification
- `npx tsc --noEmit` passed with 0 errors.
- `npx tsx src/app/api/admin/bills/purge-auto-cascade/route.test.ts` passed.

