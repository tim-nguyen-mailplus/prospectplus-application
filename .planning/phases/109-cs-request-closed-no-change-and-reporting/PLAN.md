# Phase 109 Plan: CS Request "Closed (No Change / Enquiry Answered)" Process & Reporting

**Goal:** Enable Customer Success reps to resolve/close a CS Request (cancellation or service change, including requests escalated from Account Enquiries) when the customer's enquiry was answered and **no changes were made / not saved**, while accurately surfacing the outcome in both **Account Enquiries Reporting** and **Cancellation Reporting** without counting it as `Saved` or `Cancelled`.

---

## Tracer Slice (End-to-End Vertical Path)

### Task 1: Extend CS-to-Accounts-Enquiry Outcome Sync for `closed_no_change`
- **Files:**
  - `src/lib/accounts-enquiry-server.ts` (`syncCsOutcomeToAccountsEnquiry`)
  - `src/app/api/accounts-enquiries/sync-cs-outcome/route.ts`
- **Changes:**
  - Add `'closed_no_change'` to `outcome` union type in `syncCsOutcomeToAccountsEnquiry` and the API route validation.
  - When `input.outcome === 'closed_no_change'`, set `nextStatus = 'closed_no_change'`, update `csTrack` (`status: 'resolved'`, `outcome: 'closed_no_change'`), and record `closedAt` / `resolvedAt` / `notes` without recording any fuel concession or MRR reduction.
- **Verification:**
  - Unit/type check (`npm run typecheck` or `tsc --noEmit`) and verify `accounts-enquiry-helper.test.ts` passes.

### Task 2: Add Server-Side "Close (No Change)" CS Request Resolution Endpoint/Action
- **Files:**
  - `src/app/api/cs-requests/close-no-change/route.ts` (or action handler in `src/app/api/cs-requests/route.ts`)
- **Changes:**
  - Accept `{ requestId, leadId, notes, actorName, actorEmail, sendNotificationEmail?, customTo?, customCc? }`.
  - Validate `notes` is non-empty (required to document what enquiry was answered).
  - Update the `cs_requests` doc (and any mirrored `cancellations` doc) to:
    - `status: 'Closed (No Change)'`
    - `closedReason: 'enquiry_answered_no_change'`
    - `notes` (appended/saved), `processedBy`, `processedAt`
    - `mrrSaved: 0`, `originalMRR` preserved for reference only
  - Clean up pending request flags on `companies/{leadId}` and `leads/{leadId}`:
    - Set `cancellationRequested: false`, `serviceChangeRequested: false`
    - Delete pending `cancellationReason`, `cancellationDate`, etc. fields (same cleanup as withdrawal, **without** deleting the `cs_requests` doc so it stays in reporting).
    - If `customerStatus` / `status` is `'Cancellation Requested'` or `'Service Change Requested'`, restore to `'Signed'`.
    - Do **not** modify `services`, `MRR`, or `fuelSurchargeRate`.
  - Add an `activity` entry on the company/lead documenting the answered enquiry / no-change closure.
  - Call `syncCsOutcomeToAccountsEnquiry({ leadId, csRequestDocId, cancellationDocId, outcome: 'closed_no_change', actor, notes })`.
- **Verification:**
  - Verify Firestore doc updates, company/lead status restoration, and `accounts_enquiries` sync.

---

## UI & Reporting Expansion

### Task 3: Add "Close (No Change / Enquiry Answered)" Action to CS Request UIs
- **Files:**
  - `src/components/customer-success/cs-request-detail-workspace.tsx`
  - `src/components/customer-success/cs-requests-dashboard.tsx`
- **Changes:**
  - In **Cancellation** mode: add a 3rd mode tab/button **"No Change (Enquiry Answered)"** alongside *Save Customer (Retention)* and *Confirm Cancellation*.
  - In **Service Change** mode: add **"Close (No Change)"** button alongside *Apply Service Changes* and *Dismiss*.
  - Require resolution notes explaining the enquiry answer; show clear helper text: *"Use when the request was an enquiry that has been answered with no service, rate, or cancellation changes. Logged in reporting as Closed (No Change), not as Saved."*
  - Call `POST /api/cs-requests/close-no-change` on submit, toast confirmation, and refresh/redirect.
- **Verification:**
  - Manual/UI verification of both Cancellation and Service Change CS requests in detail workspace and dashboard modal.

### Task 4: Support `Closed (No Change)` in Cancellation Reporting
- **Files:**
  - `src/components/customer-success/cancellation-reporting-client.tsx`
- **Changes:**
  - Add `isClosedNoChange(status?: string): boolean` helper matching `'closed (no change)'` / `'closed_no_change'`.
  - Update `formatStatusBadge` to return `{ label: 'Enquiry (No Change)', badgeClass: 'bg-slate-600 text-white' }` instead of falling back to `'Cancelled'`.
  - Update `metrics` in `useMemo`:
    - Exclude `Closed (No Change)` from `savedRequests`, `cancelledRequests`, and `serviceChangeRequests`.
    - Add `noChangeRequests` / `noChangeCustomerGroups` / `uniqueNoChangeCount`.
    - Ensure `mrrLost = 0` and `mrrSaved = 0` for `Closed (No Change)` records.
  - Add `'Closed (No Change)'` option to the status filter dropdown and display a dedicated tab/summary pill for **No Change (Enquiry)** alongside Saved, Cancelled, and Service Changes.
- **Verification:**
  - Verify `Closed (No Change)` records appear in Cancellation Reporting under their own status/tab, do **not** increment `Saved` or `Cancelled` counts or MRR Saved/Lost, and appear in Account Enquiries Weekly Report as `Closed (No Change)`.

### Task 5: Tests & Typecheck
- **Files:**
  - `src/lib/accounts-enquiry-helper.test.ts` (if helper updates needed)
- **Checks:**
  - Run `npx tsc --noEmit` and existing unit tests (`node --test src/lib/accounts-enquiry-helper.test.ts`).
