# Phase 08: Franchisee Operator Directory & Management — Research & Architecture

## 1. Executive Summary & Problem Diagnosis

Franchisees operating MailPlus territories need clear, real-time visibility and operational control over the van operators/drivers delivering within their assigned franchise territory. 

Currently:
1. **No Direct Operator Directory for Franchisees**:
   - The CRM has an Operators Directory at `/admin/franchisees/operators`, but this route is strictly locked down to administrators and is blocked for users with the `Franchisee` active role (`isBlockedForUserRole` in `src/app/app-layout.tsx`).
   - When franchisee users log into ProspectPlus (landing on `/franchisee-home`), there is no direct link to view their team of operators.
2. **Missing Inactivation Workflow with Dispatcher Notifications**:
   - When an operator leaves, resigns, or is taken off the road, the franchisee cannot directly mark them as Inactive from their portal.
   - MailPlus Dispatch (`dispatcher@mailplus.com.au`) relies on accurate operator roster status for run allocations, scanner authorizations, and network coverage. Changes in operator status must immediately alert the Dispatch team with complete context.
3. **Missing "Add Operator" Capability with Dispatcher Notifications**:
   - Franchisees onboarding new drivers have no self-service mechanism in their portal to add an operator to their territory roster.
   - Adding a new operator must automatically alert `dispatcher@mailplus.com.au` with full contact and employment details so dispatchers can configure run scheduling, scanner permissions, and lodgement point badges.

---

## 2. Franchisee Experience & Navigation Architecture

### A. Franchisee Login & Landing Flow
- When a user with the `Franchisee` role signs into the application, `src/app/page.tsx` routes them directly to `/franchisee-home`.
- On `/franchisee-home`, franchisees manage daily operations, active leads, signed customers, and customer invoicing.
- **Enhancement 1**: Add an **"Operators Directory"** quick-access management card to `/franchisee-home` with current active operator count, status summary, and direct CTA button `Manage Operators →`.

### B. Global Navigation Sidebar (`src/app/app-layout.tsx`)
- In `src/app/app-layout.tsx`, the `my-franchise-group` sidebar menu contains:
  - Franchisee Home (`/franchisee-home`)
  - My Franchise Profile (`/my-franchise`)
  - Customer Run Schedules (`/operations/run-schedules`) — **REMOVED from My Franchise**
  - Franchisee Leave Register (`/franchisee/leave-register`)
  - Contact & 2FA Settings (`/franchisee/update-details`)
- **Menu Hierarchy Requirement**:
  - The **"Customer Run Schedules"** link must **only** be placed below the **"Operations & History"** (`ops-history`) main menu item and **must not** appear under the **"My Franchise"** main menu item.
  - In its place under **"My Franchise"**, add **"Operators Directory"** (`/franchisee/operators`, using Lucide `Users` icon).
- **Enhancement 2**:
  1. Remove `/operations/run-schedules` from `my-franchise-group` (both expanded and collapsed flyout).
  2. Verify `/operations/run-schedules` remains rendered in Group 10 **"Operations & History"** (`ops-history`), which is visible to franchisee users since `canManageRunSchedules` includes the `Franchisee` role.
  3. Add **"Operators Directory"** (`/franchisee/operators`, using Lucide `Users` icon) into `my-franchise-group` expanded menu and collapsed flyout list.
  4. Map `getNavGroupIdForPath` to return `'my-franchise-group'` for `/franchisee/operators`.
  5. Ensure `isBlockedForUserRole` allows `/franchisee/operators` for franchisees.
  6. Add redirect logic in `/admin/franchisees/operators` to route franchisee users to `/franchisee/operators`.

---

## 3. Data Model & Existing Query Infrastructure

### A. Firestore `operators` Collection
The `operators` collection stores operator profiles with the following schema (`src/lib/franchisee-schema.ts`):
```typescript
export interface Operator {
  internalId: string;             // e.g., "OP-10482"
  mainFranchiseeId: string;       // Primary franchise ID (e.g. "124")
  linkedFranchiseeIds?: string[]; // Array of additional linked franchise IDs
  title?: string;                 // "Mr", "Mrs", "Ms"
  givenNames: string;             // First name(s)
  surname: string;                // Last name
  contactPhone?: string;          // Mobile number
  contactEmail?: string;          // Email address
  operatorStatus?: string;        // "Active" | "Inactive" | "On Leave" | "Suspended" | "Terminated"
  employment?: string;            // "Full Time" | "Part Time" | "Casual" | "Contractor"
}
```

### B. Querying Franchisee Operators
`src/services/firebase.ts` already provides an optimized query function `getOperatorsForFranchisee(franchiseeId)` that queries:
1. `operators` where `mainFranchiseeId == franchiseeId`
2. `operators` where `linkedFranchiseeIds array-contains franchiseeId`
3. Merges and deduplicates operators into an array sorted by name.

Multi-unit franchisees who manage multiple territories will be supported seamlessly via the application's `FranchiseeSwitcher` and `userProfile.linkedFranchisees`.

---

## 4. Email Notification Architecture (`dispatcher@mailplus.com.au`)

### A. Strict Compliance with `AGENTS.md` Rules
Outbound email templates must strictly adhere to project rules:
1. **Table-Based Layout Structure**:
   - Outer container: `<table width="100%" style="background-color: #f4f7f8; padding: 20px 0;">`
   - Inner box: `<table align="center" width="600" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0;">`
2. **Inline CSS Styles**: All typography, margins, paddings, borders, and colors must be inline `style="..."` attributes.
3. **Brand Banner**: Navy blue banner (`#095c7b`) with official logo `https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD`.
4. **Brand Footer**: Standardized MailPlus legal and copyright footer.

### B. Email Sender Utility: `src/lib/operator-notification-email.ts`
- Utilizes `sendPhysicalEmail` from `@/lib/email-dispatcher.ts`.
- **Recipient**: `dispatcher@mailplus.com.au` (configurable via constants with CC to the submitting franchisee contact).
- **Template 1: Inactivate Operator Notification**:
  - Subject: `[Operator Status: Inactive] ${operatorName} (${internalId}) — ${franchiseeName}`
  - Highlighting banner: Amber/Slate badge indicating `Operator Deactivated / Inactive`.
  - Details Table:
    - Operator Name (Title + Given Names + Surname)
    - Internal ID
    - Contact Phone & Email
    - Territory / Franchisee Name & ID
    - Employment Type
    - New Status: `Inactive` (with previous status)
    - Effective Date & Deactivation Reason / Notes
    - Submitted By: User Display Name, Email & Timestamp (AEDT/AEST)
- **Template 2: New Operator Added Notification**:
  - Subject: `[New Operator Added] ${operatorName} (${internalId}) — ${franchiseeName}`
  - Highlighting banner: Teal/Emerald badge indicating `New Operator Added`.
  - Details Table:
    - Operator Name
    - Internal ID
    - Contact Phone & Email
    - Territory / Franchisee Name & ID
    - Employment Type
    - Initial Status: `Active` (or `Onboarding`)
    - Added By: User Display Name, Email & Timestamp (AEDT/AEST)

---

## 5. Secure Backend API Architecture

To guarantee data integrity and ensure email notifications are guaranteed to fire, we introduce dedicated API routes:

1. **`GET /api/franchisee/operators`**:
   - Authenticates user session (Bearer token).
   - Validates that user has Franchisee or Admin role.
   - Fetches operators belonging to the user's active franchisee ID (or linked franchisee IDs).
2. **`POST /api/franchisee/operators`** (Add Operator):
   - Validates payload with Zod schema (`givenNames`, `surname`, `contactPhone`, `contactEmail`, `employment`, `mainFranchiseeId`).
   - Ensures `mainFranchiseeId` is authorized for the logged-in user.
   - Generates unique `internalId` (e.g., `OP-${Date.now().toString().slice(-6)}`).
   - Writes document to Firestore `operators/{internalId}`.
   - Dispatches notification email to `dispatcher@mailplus.com.au`.
3. **`PATCH /api/franchisee/operators/[internalId]/status`** (Update Status / Inactivate):
   - Validates target operator belongs to user's authorized franchisee.
   - Updates `operatorStatus` (e.g. `'Inactive'`) and sets `statusUpdatedAt`, `statusUpdatedBy`, and optional `inactivationReason`.
   - Dispatches notification email to `dispatcher@mailplus.com.au`.

---

## 6. Frontend UI/UX Design Contract

In strict compliance with `AGENTS.md`:
1. **Mandatory Page Canvas Background**: Light sage green `#d0dfcd` (`min-h-screen bg-[#d0dfcd]`).
2. **Elevated Card / Table Surfaces**: Crisp white (`bg-white rounded-xl shadow-sm border border-slate-200/80`).
3. **Franchisee Territory Filtering**:
   - If multi-unit franchisee, includes `SearchableSelect` or `FranchiseeSwitcher` sorted alphabetically.
4. **Operator Directory Table / Grid**:
   - Operator Name, Title, and ID badge.
   - Status badge using standardized MailPlus colors (`Active` = emerald, `Inactive` = slate, `On Leave` = amber).
   - Phone and Email with click-to-dial / click-to-email.
   - Employment badge.
   - Action dropdown / buttons:
     - `Deactivate / Mark Inactive` button (triggers confirmation modal with optional reason notes).
     - `Reactivate` button (if already inactive).
5. **Add Operator Dialog**:
   - Modal with clean validation, phone auto-formatting, employment select, and submission state loading spinner.
