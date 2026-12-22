---
phase: 115-sales-commission-sm-filter-and-review
plan: 01
type: execute
waves: 3
depends_on: [108-revenue-analysis-commission-attribution-and-am-review]
files_modified:
  - src/lib/sales-commission-types.ts
  - src/lib/sales-commission-helper.ts
  - src/app/api/sales-commission/route.ts
  - src/app/api/sales-commission/request-sm-review/route.ts
  - src/components/sales-commission/sales-commission-client.tsx
  - src/components/sales-commission/commission-signups-table.tsx
autonomous: true
---

# Phase 115 Plan: Sales Commission SM Confirmation Filter & Send-to-SM Review Workflow

**Phase:** 115
**Goal:** Add a staged, searchable **SM Confirmation** filter (SM Confirmed vs Not Confirmed vs Sent for Review) to the Sales Commission Signups page (`/sales-commission`), and enable users to send single or bulk signup records to a **Sales Manager** for approval/review (via in-app notification + branded HTML email) with direct Sales Manager confirmation on `/sales-commission`.

---

## End-to-End Flow: Sending to SM & How SM Views and Approves

### 1. How It Is Sent to the Sales Manager
1. **Trigger in UI (`/sales-commission`):**
   - **Single row:** User clicks **"Send to SM"** in the **SM & Finance Sign-Off** column of any unconfirmed row.
   - **Bulk:** User checks one or more rows and clicks **"Send to Sales Manager"** in the bulk action bar.
   - A compact popover/modal opens where the user can:
     - Select a specific Sales Manager from an alphabetically sorted, searchable `SearchableSelect` (or leave as **"All Sales Managers"** pinned at the top), and
     - Enter an optional review note (e.g. *"Please confirm AM attribution for this resell"*).
2. **Server Dispatch (`POST /api/sales-commission/request-sm-review`):**
   - Resolves active `Sales Manager` users from Firestore `users` (filtered to the chosen `salesManagerUid` if specified, or all active Sales Managers).
   - Updates each `companies/{id}` (and `leads/{id}` if present) with `smReviewRequestedAt`, `smReviewRequestedBy`, `smReviewRequestedNote`, `smReviewTargetUid`, and `smReviewTargetName`.
   - **In-App Bell Notification:** Writes a notification document to `users/{smUid}/notifications` (`type: 'sales_commission_sm_review'`) with the requester name, account count/names, note, and deep-link `/sales-commission?smStatuses=review_requested`.
   - **Email Notification:** Sends a MailPlus table-based, inline-CSS HTML email via `sendPhysicalEmail` (`@/lib/email-dispatcher`) to the targeted Sales Manager email(s) listing each company (Company Name, Service Start, Signed-Up AM, MRR, Current Status) and a **"Review & Approve in ProspectPlus"** CTA button linking to `/sales-commission?smStatuses=review_requested`.

### 2. How the Sales Manager Views & Approves
1. **Entry & Pre-Filtered View:**
   - The Sales Manager clicks either the **Bell Notification** in the app header or the **CTA button** in the email.
   - Both open `/sales-commission?smStatuses=review_requested`, which hydrates the staged `SM Confirmation` filter to `Sent to SM for Review` (and the Sales Manager can also switch to `Not SM Confirmed` or the **"Sent to SM"** / **"Not SM Confirmed"** quick-tabs).
   - Each requested row displays a **"Sent to SM"** badge with a tooltip/subtext showing who requested the review, when, and any review note.
2. **Approval / Resolution Actions (directly on `/sales-commission`):**
   - **Approve as-is (Single or Bulk):** Clicking **"Confirm SM"** on a row (or selecting multiple rows and clicking **"Confirm SM"** in the bulk bar) calls `PATCH /api/sales-commission` with `smConfirm: true`. This sets `commissionAttribution: 'am_signed'`, `amConfirmedBy`, and `amConfirmedAt` (marking `smConfirmed: true` and clearing it from the pending review queue).
   - **Reassign AM & Approve:** If the credited AM is wrong, the Sales Manager edits **Signed-Up AM** inline using the existing AM selector and saves with `smConfirm: true`, locking the corrected `signedUpAccountManager` and confirming SM sign-off in one step.
   - **Mark as Head Office (No AM Commission):** If the signup belongs to Head Office rather than an AM, the Sales Manager can choose **"Head Office"** (setting `commissionAttribution: 'head_office'`, `amConfirmedBy`, `amConfirmedAt`), resolving the review request without attributing commission to an AM.
   - **Requester Notification (Optional Feedback Loop):** When the SM confirms or resolves a requested record, write a completion notification to `users/{requesterUid}/notifications` if `smReviewRequestedByUid` is recorded so Finance/Admin knows the review is complete.

---

## Wave 1: Tracer Slice — Data Model, SM Confirmation Filter (`GET`) & SM Confirm (`PATCH`)

Goal: Support `smReviewRequested*` metadata in `SalesCommissionRecord`, filter by SM confirmation status on the server, and allow Sales Managers/Admins to confirm SM attribution directly from `/sales-commission`.

### Task 1.1: Extend Commission Types & Record Builder
- **Files:** `src/lib/sales-commission-types.ts`, `src/lib/sales-commission-helper.ts`
- **Actions:**
  1. Add optional SM review request fields to `SalesCommissionRecord`:
     - `smReviewRequestedAt?: string | null`
     - `smReviewRequestedBy?: string | null`
     - `smReviewRequestedNote?: string | null`
     - `smReviewTargetName?: string | null`
  2. Add `notSmConfirmedCount: number` and `smReviewRequestedCount: number` to `SalesCommissionSummary`.
  3. In `buildSalesCommissionRecord` (`src/lib/sales-commission-helper.ts`), map `smReviewRequestedAt`, `smReviewRequestedBy`, `smReviewRequestedNote`, and `smReviewTargetName` from `companyData` using `toIsoDateString` where appropriate.
  4. Update `summarizeCommissionRecords` and `buildCommissionCsv` to include `notSmConfirmedCount`, `smReviewRequestedCount`, and SM review request metadata.
- **Reversibility:** Two-way.

### Task 1.2: Add `smStatuses` Filter & `smConfirm` Action to `/api/sales-commission`
- **Files:** `src/app/api/sales-commission/route.ts`
- **Actions:**
  1. In `GET /api/sales-commission`:
     - Include `'smReviewRequestedAt'`, `'smReviewRequestedBy'`, `'smReviewRequestedNote'`, `'smReviewTargetName'` in the `companies` `.select(...)` list.
     - Parse `smStatuses` query param (comma-separated values: `confirmed`, `not_confirmed`, `review_requested`).
     - Filter `allRecords` when `selectedSmStatuses.size > 0`:
       - `confirmed` matches `r.smConfirmed === true`
       - `not_confirmed` matches `!r.smConfirmed`
       - `review_requested` matches `!r.smConfirmed && Boolean(r.smReviewRequestedAt)`
  2. In `PATCH /api/sales-commission`:
     - Support `smConfirm: true` and `commissionAttribution: 'am_signed' | 'head_office'` (in single or bulk `companyIds[]`) restricted to `Sales Manager`, `Admin`, and `SuperAdmin` roles.
     - When `smConfirm === true`, set `commissionAttribution` (default `'am_signed'`), `amConfirmedBy: updatedBy`, `amConfirmedAt: updatedAt`, and if `signedUpAccountManager` is provided, also lock `signedUpAccountManager`, `signedUpAccountManagerUpdatedBy`, `signedUpAccountManagerUpdatedAt`.
     - If `smReviewRequestedByUid` was set on the record, optionally write a completion bell notification to `users/{smReviewRequestedByUid}/notifications`.
- **Reversibility:** Two-way.

---

## Wave 2: Send to Sales Manager API (`POST /api/sales-commission/request-sm-review`)

Goal: Allow authorized `/sales-commission` users to send one or more unconfirmed signup records to Sales Manager(s) for review/approval, persisting audit state and delivering both an in-app notification and a MailPlus HTML email.

### Task 2.1: Create `POST /api/sales-commission/request-sm-review`
- **Files:** `src/app/api/sales-commission/request-sm-review/route.ts`
- **Actions:**
  1. Authenticate via the same role check as `/api/sales-commission` (`Admin`, `SuperAdmin`, `Sales Manager`, `Finance Manager`).
  2. Validate body: `companyIds: string[]` (non-empty), optional `salesManagerUid?: string`, optional `note?: string`.
  3. Look up active users in `users` collection where `disabled !== true` and role includes `Sales Manager`.
     - If `salesManagerUid` is provided, target that specific Sales Manager; otherwise target all active Sales Managers.
  4. Update each existing `companies/{id}` (and `leads/{id}` if present) with:
     - `smReviewRequestedAt: nowIso`
     - `smReviewRequestedBy: actorName`
     - `smReviewRequestedNote: note || null`
     - `smReviewTargetUid: targetUid || null`
     - `smReviewTargetName: targetName || 'All Sales Managers'`
  5. Write an in-app notification to `users/{uid}/notifications` for each targeted Sales Manager:
     - `type: 'sales_commission_sm_review'`
     - `title`: e.g. `Sales Commission Review Requested (${updatedCount} ${updatedCount === 1 ? 'account' : 'accounts'})`
     - `message`: includes requester name, company name(s) summary, and optional note
     - `link`: `/sales-commission?smStatuses=review_requested`
  6. Send a table-based, inline-CSS MailPlus HTML email via `sendPhysicalEmail` (`@/lib/email-dispatcher`) (following Outbound Email Templates rules: `#f4f7f8` outer wrapper, `#ffffff` 600px inner card, `#095c7b` logo banner, standardized footer) with a summary table of the requested companies and a CTA button linking to `/sales-commission?smStatuses=review_requested`. Gracefully degrade if email delivery fails so the request & in-app notification still succeed (`emailSent: boolean`).
  7. Add `GET /api/sales-commission/request-sm-review` (or include `salesManagers: { uid, name, email }[]` in `GET /api/sales-commission` `filterOptions`) so the UI can populate an alphabetically sorted, searchable Sales Manager selector.
- **Reversibility:** Two-way.

---

## Wave 3: Staged Filter Bar & Table Review Actions UI

Goal: Expose the SM Confirmation filter, deep-link query param hydration, single/bulk "Send to Sales Manager" actions, and direct "Confirm SM" action in `/sales-commission`.

### Task 3.1: Add SM Confirmation Staged Filter & URL Param Hydration
- **Files:** `src/components/sales-commission/sales-commission-client.tsx`
- **Actions:**
  1. Add `smStatuses: string[]` to `CommissionFilterState` (default `[]`).
  2. Read initial `?smStatuses=...` from `useSearchParams()` on mount so notification/email links open directly on the requested review list.
  3. Pass `smStatuses` in `fetchCommissionData` query params.
  4. Add a searchable `MultiSelectCombobox` in the staged filter bar labeled `SM Confirmation` (`ShieldCheck` icon, `text-xs font-semibold text-slate-700 flex items-center gap-1.5`) with options:
     - `SM Confirmed` (`confirmed`)
     - `Not SM Confirmed` (`not_confirmed`)
     - `Sent to SM for Review` (`review_requested`)
  5. Compute `canConfirmSm` (`Sales Manager`, `Admin`, `SuperAdmin`) and wire `handleRequestSmReview` + `handleSmConfirm` callbacks down to `CommissionSignupsTable`.
- **Reversibility:** Two-way.

### Task 3.2: Table Quick-Tabs, Row Badges & Bulk/Single "Send to SM" Controls
- **Files:** `src/components/sales-commission/commission-signups-table.tsx`
- **Actions:**
  1. Add `'not_sm_confirmed'` (`Not SM Confirmed`) and `'sm_review_requested'` (`Sent to SM`) quick-tabs alongside `'sm_confirmed'` (`SM Confirmed`) with live counts.
  2. Allow row selection checkboxes for sending to SM (and SM confirmation) in addition to Finance confirmation.
  3. In the bulk action bar when rows are selected:
     - Add **"Send to Sales Manager"** button with a popover containing a searchable, alphabetically sorted `SearchableSelect` for Sales Manager (pinned `"All Sales Managers"` at top) and an optional review note input.
     - For `canConfirmSm`, add **"Confirm SM"** bulk button.
  4. In each row's **SM & Finance Sign-Off** cell:
     - If `!row.smConfirmed`:
       - Show `"Sent to SM"` badge with tooltip (`Requested by {smReviewRequestedBy} on {date}` + note) when `row.smReviewRequestedAt` is present, otherwise `"Pending SM Review"`.
       - Show compact **"Send to SM"** button (and **"Confirm SM"** button when `canConfirmSm`).
- **Reversibility:** Two-way.

---

## Verification Plan
1. Run `npm run typecheck` (or `npx tsc --noEmit`) to verify all TypeScript types across API routes, helpers, and UI components.
2. Run existing commission tests (`npm test -- src/lib/sales-commission-helper.test.ts` or `npx vitest run src/lib/sales-commission-helper.test.ts`) and add unit tests covering `smConfirmed`, `smReviewRequested*` mapping, and `summarizeCommissionRecords` counts.
3. Verify staged filter behavior (`SM Confirmation` dropdown updates `draftFilters` only until **Apply Filters** is clicked) and URL hydration (`/sales-commission?smStatuses=not_confirmed` and `?smStatuses=review_requested`).
