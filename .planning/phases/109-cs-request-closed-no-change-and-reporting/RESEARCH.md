# Phase 109 Research: CS Request "Closed (No Change / Enquiry Answered)" & Reporting

## Question / Goal
Determine what process exists (or needs to exist) when a Customer Success (CS) Request (including one escalated from Account Enquiries) is resolved/answered with **no changes** and **not saved** (e.g., it was only an enquiry that was answered rather than a retention save, cancellation, or service change), while still appearing in both **Account Enquiries Reporting** and **Cancellation Reporting**—explicitly **not** as `Saved` or `Cancelled`.

## Current State Findings

### 1. Account Enquiries (`accounts_enquiries`) — Partial Support Already Exists
- **Status already exists**: `AccountsEnquiryStatus` in `src/lib/accounts-enquiry-types.ts` (line 97) already includes `'closed_no_change'`.
- **Metadata & closed state**: `src/lib/accounts-enquiry-helper.ts` defines `closed_no_change` as `{ label: 'Closed (No Change)', owner: 'Accounts', colorCode: 'slate', ... }` and includes it in `FINAL_CLOSED_STATUSES` (line 213), so `isOpenEnquiry()` returns `false`.
- **Weekly report**: `src/lib/accounts-enquiry-helper.ts` (lines 992, 1052) and `src/components/accounts-enquiries/weekly-report-panel.tsx` (line 60) already recognize `closed_no_change` as `'Closed (No Change)'` with 0 fuel concession / 0 MRR reduction.
- **Gap in CS-to-Enquiry sync**: `syncCsOutcomeToAccountsEnquiry` in `src/lib/accounts-enquiry-server.ts` (lines 3251–3350) and `POST /api/accounts-enquiries/sync-cs-outcome` (`src/app/api/accounts-enquiries/sync-cs-outcome/route.ts`) only accept `outcome: 'cancelled' | 'saved' | 'service_change'`. They cannot sync `'closed_no_change'`.

### 2. CS Request Processing (`cs_requests` & `cancellations`) — Missing Outcome
- **Detail Workspace (`src/components/customer-success/cs-request-detail-workspace.tsx`)**:
  - Service Change mode only offers: **Apply Service Changes** (`Service Change Processed`), **Cancel Customer Instead**, and **Dismiss** (which sets `status: 'Cancelled'`).
  - Cancellation mode only offers: **Save Customer (Retention)** (`status: 'Saved'`) and **Confirm Cancellation** (`status: 'Cancelled'`).
- **CS Requests Dashboard (`src/components/customer-success/cs-requests-dashboard.tsx`)**:
  - Same limitation: only `Saved`, `Cancelled`, `Service Change Processed`, or `Dismiss Request` (`Cancelled`).
- **API (`src/app/api/cs-requests/route.ts`)**:
  - `DELETE` / withdrawal flow (lines 681–775) deletes non-Saved cancellation docs and syncs `outcome: 'saved'` to `accounts_enquiries`. There is no `close_no_change` action that preserves the CS request record for reporting while clearing active cancellation/service-change flags on the company/lead.

### 3. Cancellation Reporting (`src/components/customer-success/cancellation-reporting-client.tsx`) — Missing Bucket
- Currently reads `cs_requests` and `cancellations`, excluding `status === 'Pending'` (lines 907–910).
- `formatStatusBadge` (lines 268–281) only checks `pending`, `saved`, and `isServiceChangeProcessed(status)`, falling back to **`Cancelled`** for anything else.
- `metrics` (lines 1478–1488) only buckets `pendingRequests`, `savedRequests`, `cancelledRequests`, and `serviceChangeRequests`.
- Any new `Closed (No Change)` status must be recognized by `formatStatusBadge`, excluded from `Saved` / `Cancelled` / `Pending` KPIs, and displayed in its own **Enquiry Answered / No Change** bucket (and filterable in Status Filter & All Records).

## Key Design Decisions
1. **CS Request Status Value**: Use `'Closed (No Change)'` on `cs_requests` (and mirrored `cancellations` doc if present) so it is unambiguous, human-readable, and excluded from `Pending`, `Saved`, and `Cancelled`.
2. **Company / Lead Record Cleanup**: Clear `cancellationRequested`, `serviceChangeRequested`, and pending cancellation/service-change fields, and restore `customerStatus` / `status` from `'Cancellation Requested'` or `'Service Change Requested'` back to `'Signed'`—without modifying `services`, `MRR`, or `fuelSurchargeRate`, and without setting `Won` or `Lost Customer`.
3. **Required Notes**: Require resolution notes explaining what enquiry was answered / why no changes were needed (matching `closed_no_change` validation in `accounts-enquiry-server.ts` line 2889).
4. **Account Enquiries Sync**: Extend `syncCsOutcomeToAccountsEnquiry` and `/api/accounts-enquiries/sync-cs-outcome` to accept `'closed_no_change'`, setting the linked `accounts_enquiries` doc to `status: 'closed_no_change'`, `csTrack.outcome: 'closed_no_change'`, and `csTrack.status: 'resolved'`.
5. **Cancellation Reporting**: Add `isClosedNoChange(status)` helper in `cancellation-reporting-client.tsx` so `'Closed (No Change)'` records:
   - Render with a neutral slate badge (`Enquiry Answered (No Change)` / `Closed (No Change)`), not `Cancelled` or `Saved`.
   - Have `$0` MRR Lost and `$0` MRR Saved.
   - Are counted in a dedicated `No Change / Enquiry` KPI/tab rather than inflating `Saved` or `Cancelled` counts.
