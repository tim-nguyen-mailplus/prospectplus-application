---
phase: 104-manager-approvals-center-and-pdf-notifications
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/invoice-pdf-email.ts
  - src/app/api/invoices/pdf-permission/route.ts
  - src/app/api/approvals/pending/route.ts
  - src/components/notification-center.tsx
  - src/app/approvals/page.tsx
  - src/components/approvals/approvals-center-client.tsx
  - src/lib/navigation-config.ts
  - src/app/app-layout.tsx
  - src/hooks/use-permissions.tsx
autonomous: true
requirements:
  - APR-EMAIL-01
  - APR-NOTIF-01
  - APR-BELL-01
  - APR-PAGE-01
  - APR-NAV-01
must_haves:
  truths:
    - "When an Invoice PDF Download request is submitted (POST /api/invoices/pdf-permission), the requester's assigned manager (users/{uid}.managerId) is stamped on the request and receives an in-app notification linking directly to /approvals?tab=invoice-pdf (falling back to Admins if no managerId is assigned)"
    - "Managers see ONLY requests from their own direct reports (managerId === managerUid) across both /approvals and /admin/invoice-pdf-requests, and cannot view or action another manager's team requests; Admins and Super Admins see all requests across all teams"
    - "When an Invoice PDF Download request is approved (one-off or always) or rejected (PATCH /api/invoices/pdf-permission), the requesting user receives both an HTML email (via sendPhysicalEmail following MailPlus outbound email rules) and an in-app notification (users/{userId}/notifications) with a direct link to the invoice/company"
    - "The header Bell icon (NotificationCenter) automatically displays a live pending-approvals reminder banner and increments the unread/action badge for managers/admins whenever their team (or global, for admins) has unactioned approvals"
    - "Managers and Admins/Super Admins see 'Approvals Center' (/approvals) in the 'Dashboards' section at the top of the left sidebar (with a live pending count badge), consolidating Invoice PDF Downloads, Data Export Requests, and (for Admins) Admin Access & Prospecting Area Approvals"
    - "The Approvals Center follows MailPlus UI rules: #d0dfcd light sage green canvas, crisp white cards, and the shared <PageHeader /> component"
  artifacts:
    - path: "src/lib/invoice-pdf-email.ts"
      provides: "Table-based MailPlus HTML email builders for Invoice PDF request decision notifications (approved_once, approved_always, rejected) and optional manager request alerts"
    - path: "src/app/api/approvals/pending/route.ts"
      provides: "Authenticated GET endpoint returning role-scoped pending approval counts and summaries across invoicePdfRequests, exportRequests, adminApprovalRequests, and prospectingAreas"
    - path: "src/app/approvals/page.tsx"
      provides: "Unified Manager Approvals Center page (/approvals)"
    - path: "src/components/approvals/approvals-center-client.tsx"
      provides: "Interactive unified approvals queue with category tabs, pending counts, inline approve/reject actions, and links to individual detail pages"
  key_links:
    - from: "src/app/api/invoices/pdf-permission/route.ts"
      to: "src/lib/invoice-pdf-email.ts"
      via: "Dispatches requester decision email + in-app notification on PATCH (approve_once, approve_always, reject) and manager in-app notifications on POST"
    - from: "src/components/notification-center.tsx"
      to: "src/app/api/approvals/pending/route.ts"
      via: "Polls/fetches pending approval summary for managers/admins, increments Bell badge count, and renders a pinned Action Required card linking to /approvals"
---

# Phase 104: Manager Approvals Center & Invoice PDF Decision Notifications

## Objective

Close the communication and visibility gaps in the approval workflow:
1. **Requester Notifications on Invoice PDF Decisions:** Currently `PATCH /api/invoices/pdf-permission` updates Firestore without emailing or notifying the requester. Add both a MailPlus-branded HTML email (via `sendPhysicalEmail`) and an in-app notification (`users/{userId}/notifications`) whenever a request is approved (`approved_once` / `approved_always`) or rejected.
2. **Manager Notifications on New Invoice PDF Requests:** Currently `POST /api/invoices/pdf-permission` only writes to `invoicePdfRequests`. Dispatch in-app notifications to eligible managers (`isInvoicePdfManager`) when a new request is submitted.
3. **Header Bell Reminder (`NotificationCenter`):** Surface unactioned approvals directly on the header notification bell (badge count + pinned "Action Required: Pending Approvals" card at the top of the popover), mirroring the existing `pendingInvoicingAlert` pattern.
4. **Unified Manager Approvals Center (`/approvals`):** Give managers and admins one place to see and action every pending approval across the app (Invoice PDF Downloads, Data Export Requests, Admin Access Approvals, and Prospecting Area Approvals) instead of checking four separate pages.

## End-to-End Process Design

```
[1. User requests access] (e.g., Invoice PDF Download / Data Export)
        │
        ▼
[2. Backend saves 'pending' doc + notifies eligible managers]
   ├── In-app notification written to users/{managerUid}/notifications
   └── Header Bell badge increments via /api/approvals/pending
        │
        ▼
[3. Manager clicks Bell reminder or opens /approvals]
   ├── Sees unified queue of all pending items they can action
   └── Clicks Approve (One-off / Always) or Reject
        │
        ▼
[4. Backend updates status + notifies requester]
   ├── Sends HTML email (sendPhysicalEmail) with status, reviewer, & direct link
   ├── Writes in-app notification to users/{requesterUid}/notifications
   └── Header Bell pending count decrements automatically
```

## Tasks

### Wave 1: Notifications, API & Unified Approvals UI

#### Task 1: Invoice PDF Team Scoping, Decision Emails & In-App Notifications
- **Files:** `src/lib/invoice-pdf-email.ts`, `src/app/api/invoices/pdf-permission/route.ts`
- **Details:**
  - **Team Scoping (`managerId`):**
    - On `POST /api/invoices/pdf-permission`, resolve `userProfile.managerId` (mirroring `POST /api/export-requests`) and stamp `managerId`, `managerName`, `managerEmail` onto the `invoicePdfRequests` document.
    - On `GET /api/invoices/pdf-permission?mode=list`, if the caller is **not** an Admin/Super Admin, filter `requests` (and `alwaysAllowedUsers`) to **only** users whose `managerId === requestorUid` (checking `req.managerId` and falling back to `users/{req.userId}.managerId` for legacy requests). Admins & Super Admins continue to see all requests.
    - On `PATCH /api/invoices/pdf-permission`, reject (`403`) if a non-admin manager attempts to approve/reject/revoke a user who does not report to them (`managerId !== requestorUid`).
  - **Email & In-App Notifications:**
    - Create `src/lib/invoice-pdf-email.ts` using `sendPhysicalEmail` (`@/lib/email-dispatcher`) and strict table-based HTML email rules (`#f4f7f8` outer table, `600px` white inner table, `#095c7b` MailPlus logo banner, standardized footer).
    - Add `sendInvoicePdfDecisionEmail(...)` supporting `approved_once`, `approved_always`, and `rejected`, including customer name, invoice number, reviewer name, optional review note, and a direct button linking to the customer/invoice page.
    - In `PATCH /api/invoices/pdf-permission`, after updating `invoicePdfRequests`, fire-and-forget (`Promise.allSettled`) both `sendInvoicePdfDecisionEmail` to `reqData.userEmail` and an in-app notification in `users/{reqData.userId}/notifications` (`type: 'invoice_pdf_decision'`).
    - In `POST /api/invoices/pdf-permission`, write an in-app notification to `users/{managerId}/notifications` (`type: 'approval_pending'`, `link: '/approvals?tab=invoice-pdf'`) for the requester's assigned manager (or Admins if `managerId` is unset).

#### Task 2: Unified Pending Approvals Summary API (`/api/approvals/pending`)
- **Files:** `src/app/api/approvals/pending/route.ts`
- **Details:**
  - Create `GET /api/approvals/pending?requestorUid=...` (using `adminDb` / `getFirestore(adminApp)`).
  - Determine role & scope:
    - `isAdmin = isAdminOrSuperAdmin(userProfile)`
    - `canApproveInvoicePdf = isInvoicePdfManager(userProfile)`
    - `canApproveExports = isAdmin || isManager`
  - Query **only** the requests the user is authorized to see:
    - `invoicePdfRequests` (`status == 'pending'`): all if `isAdmin`, otherwise filtered to `managerId == uid` (with fallback to `users/{userId}.managerId == uid`).
    - `exportRequests` (`status == 'pending'`): all if `isAdmin`, otherwise `.where('managerId', '==', uid)`.
    - `adminApprovalRequests` (`status == 'pending'`) & `prospectingAreas` (`status == 'Pending Approval'`): **Admins/Super Admins only**.
  - Return `{ success: true, totalPending, counts: { invoicePdf, exports, adminAccess, prospectingAreas }, items: { ... } }` (lightweight summary for the Bell, plus full list when `?includeItems=true` is passed by `/approvals`).

#### Task 3: Header Notification Bell Reminder (`NotificationCenter`)
- **Files:** `src/components/notification-center.tsx`
- **Details:**
  - Mirror the existing `pendingInvoicingAlert` pattern in `NotificationCenter`:
    - Fetch `/api/approvals/pending?requestorUid=${user.uid}` on mount, route change (`pathname`), and popover open (`open`).
    - Add `pendingApprovals.totalPending` (or `1` summary item / exact count) to `unreadCount` so the Bell icon turns `#eaf143` and displays the red badge count.
    - At the top of the popover `<ScrollArea>`, render a pinned **Action Required** card whenever `totalPending > 0`:
      - Shows total pending count + breakdown chips (e.g., `2 Invoice PDF`, `1 Export`).
      - Clicking navigates to `/approvals` and closes the popover.

#### Task 4: Unified Manager Approvals Center Page (`/approvals`)
- **Files:** `src/app/approvals/page.tsx`, `src/components/approvals/approvals-center-client.tsx`, `src/lib/navigation-config.ts`, `src/app/app-layout.tsx`, `src/hooks/use-permissions.tsx`
- **Details:**
  - Build `/approvals` with `<PageHeader title="Approvals Center" description="Review and action pending team requests across the platform." />` on `min-h-screen bg-[#d0dfcd]`.
  - Render category tabs with live pending badges:
    - **All Pending**
    - **Invoice PDF Downloads** (inline **Approve One-off**, **Approve Always**, **Reject** calling `PATCH /api/invoices/pdf-permission`)
    - **Export Requests** (inline **Approve One-time**, **Approve Permanent**, **Reject** calling existing `/api/export-requests/action` or `/export-requests` API)
    - **Admin Access** & **Prospecting Areas** (for Admins, with inline actions or quick links to the respective management views).
  - Register `/approvals` in `src/lib/navigation-config.ts`, `src/app/app-layout.tsx`, and `src/hooks/use-permissions.tsx`:
    - Place **Approvals Center** (`/approvals`) in the **Dashboards** (`dashboards`) group at the top of the left sidebar with a live pending count badge, visible to **Admins, Super Admins, and Managers** (`isAdmin || isSuperAdmin || isInvoicePdfManager || hasDirectReports`).
    - Keep **Invoice PDF Approvals** (`/admin/invoice-pdf-requests`) in **Finance & Accounting** for direct access, also enforcing the same `managerId` team-scoping rule.

## Verification

1. Submit an Invoice PDF Download request as a non-exempt user (`POST /api/invoices/pdf-permission`):
   - Verify manager's Bell icon updates with the pending count and shows the **Action Required** card.
2. Open `/approvals` as the manager and click **Approve One-off** or **Approve Always**:
   - Verify `PATCH /api/invoices/pdf-permission` returns `200`, sends an HTML email to the requester, and creates an in-app notification in `users/{requesterUid}/notifications`.
   - Verify the Bell pending count decrements immediately after actioning.
3. Run `npx tsc --noEmit` (or project build check) to confirm zero TypeScript errors.
