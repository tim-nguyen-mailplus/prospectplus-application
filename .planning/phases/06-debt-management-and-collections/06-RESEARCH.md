# Phase 06: Debt Management & Collection System — Research & Architectural Design

## 1. Executive Summary & Business Objectives

The MailPlus finance and debt management operations require a dedicated, systematized **Debt Management & Collection Workbench**. When customer invoices pass their payment due dates, debt collection team members must systematically call down accounts, negotiate payments, capture call notes, record payment commitments, adjust rates/fees where appropriate to secure payment, and escalate terminal churn risks to Customer Success.

### Core Business Requirements
1. **Due Date Gate**: Invoices must appear in the debt collection queue **strictly after their invoice due date** (`dueDate < today` and `status !== 'Paid'`). Non-overdue or draft invoices must never appear.
2. **Workload Distribution (Even Split)**: The Finance Manager or Admins must have the ability to **evenly distribute/split** overdue customer accounts or invoices across selected debt collection team members (using balanced round-robin allocation).
3. **Call Down & Workflow Tracking**:
   - Log call outcomes (e.g. *Spoke – Payment Promised*, *Left Voicemail*, *No Answer / Sent Reminder*, *Invoice Disputed*, *Escalated*).
   - Record comprehensive **call notes**.
   - Set **Next Call Back Date** for follow-up reminders.
   - Record **Customer Promised Payment Date** (Promise-to-Pay / Commitment Date) and committed payment amount.
   - View chronological history of all collection notes and contact attempts.
4. **Rate & Fee Concessions**:
   - Ability to **reduce the Fuel Surcharge rate** (or toggle fuel surcharge off) directly on the customer account to overcome price sensitivity and secure payment.
   - Ability to **mark that the Admin Fee is not to be charged to the customer** (`accountAdminFeeNotApplicable = 'Yes'`) to eliminate disputed administrative charges.
5. **Customer Success Cancellation Request**:
   - Direct escalation button to send a formal **Cancellation Request to Sarah Hart** (`sarah.hart@mailplus.com.au`) from Customer Success (CC `alexandra.bathman@mailplus.com.au`), packaging the customer details, overdue balance, aging, and collection call history.
6. **Strict MailPlus UI/UX Guidelines**:
   - Page canvas background must strictly be the MailPlus light sage green (`#d0dfcd` / `bg-[#d0dfcd]`).
   - Cards, tables, drawers, and modal containers must be crisp white (`bg-white`) on top of the sage canvas.

---

## 2. Existing Codebase Analysis & Data Architecture

### A. Customer Invoices Structure
Invoices in Firestore are stored primarily under the company document:
`companies/{companyId}/invoices/{invoiceId}`.
Key invoice fields identified in [`src/lib/types.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/types.ts#L465-L514):
- `id` / `invoiceDocumentID`: Unique invoice document identifier (e.g. `INV-2026-10023`).
- `invoiceDate`: String date (`YYYY-MM-DD`).
- `dueDate`: String date (`YYYY-MM-DD`).
- `invoiceTotal` / `totalIncGst`: Total invoice amount payable.
- `subtotalExGst`: Subtotal before GST.
- `gstTotal`: Total GST amount.
- `status` / `invoiceStatus`: `'Open'`, `'Draft'`, `'Pending'`, or `'Paid'`.
- `paidAt`: Timestamp or ISO date when paid.
- `companyId` / `customerId`: Reference to parent company.
- `companyName` / `customerName`: Company name.
- `franchiseeId` / `franchiseeName`: Servicing franchisee.
- `includeFuelSurcharge`: Boolean indicator.
- `fuelSurchargePercent`: Surcharge percentage (e.g. `10.5`).
- `fuelSurchargeAmount`: Total fuel surcharge applied.
- `includeAdminFee`: Boolean indicator.
- `adminFeeRows`: Array of admin fee charges.

### B. Company / Customer Account Structure
Stored in `companies/{companyId}`:
- `companyName`: Name of account.
- `accountNumber` / `netsuiteId` / `customerEntityId`: Account identifiers.
- `phone` / `companyPhone`: Primary contact phone.
- `email` / `billingEmail`: Accounts payable email.
- `contactName` / `primaryContact`: Key contact person.
- `serviceFuelSurcharge`: `'Yes'` or `'No'`.
- `serviceFuelSurchargeValue`: Custom rate percentage (e.g. `8.5%` or `0`).
- `accountAdminFee`: `'Yes'` or `'No'`.
- `accountAdminFeeNotApplicable`: `'Yes'` or `'No'`.

### C. Cancellation Request Notification System
Located in [`src/lib/cancellation-email.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/cancellation-email.ts) and [`src/app/api/cancellations/route.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/app/api/cancellations/route.ts):
- Primary recipient: `sarah.hart@mailplus.com.au` (Sarah Hart - Customer Success Lead).
- CC: `alexandra.bathman@mailplus.com.au`.
- Central collection: `cancellations` in Firestore.
- Activity log subcollection: `companies/{companyId}/activity` or `leads/{leadId}/activity`.

### D. User Assignment & Team Members
Stored in `users` collection in Firestore:
- `uid`: User ID.
- `displayName` / `firstName` + `lastName`: Agent name.
- `email`: User email.
- `role` / `activeRole`: e.g. `'Finance Manager'`, `'Admin'`, `'Debt Collector'`, `'Customer Service'`.
- Even distribution algorithm:
  Given an array of overdue accounts and $N$ selected team members:
  `assignedUser = selectedTeamMembers[index % selectedTeamMembers.length]`.

---

## 3. Debt Management Data Modeling

To ensure optimal performance and real-time responsiveness without costly cross-collection rescanning on every note update:

1. **`debt_accounts` collection (or `companies/{companyId}/debt_metadata`):**
   - `companyId`: string
   - `companyName`: string
   - `accountNumber`: string
   - `assignedTo`: `{ uid: string, name: string, email: string, assignedAt: string, assignedBy: string }`
   - `debtStatus`: `'Pending Call' | 'Callback Scheduled' | 'Promise to Pay' | 'Disputed' | 'Escalated to CS' | 'Resolved'`
   - `nextCallbackDate`: string (`YYYY-MM-DD`) or null
   - `promiseToPayDate`: string (`YYYY-MM-DD`) or null
   - `promisedAmount`: number or null
   - `totalOverdueBalance`: number
   - `overdueInvoicesCount`: number
   - `oldestDueDate`: string
   - `maxDaysOverdue`: number
   - `lastContactedAt`: string or null
   - `lastContactOutcome`: string or null
   - `lastNoteSnippet`: string or null
   - `cancellationRequested`: boolean
   - `updatedAt`: ISO date string

2. **`companies/{companyId}/debt_notes` subcollection:**
   - `id`: string
   - `note`: string
   - `outcome`: `'Spoke - Payment Promised' | 'Spoke - Payment Disputed' | 'Spoke - Customer Hardship' | 'Left Voicemail' | 'Sent Email / SMS' | 'No Answer' | 'Escalated to CS' | 'General Note'`
   - `nextCallbackDate`: string | null
   - `promiseToPayDate`: string | null
   - `promisedAmount`: number | null
   - `authorUid`: string
   - `authorName`: string
   - `authorEmail`: string
   - `createdAt`: ISO date string

---

## 4. Key Architectural Decisions

1. **Filtering on Due Date**:
   Query overdue invoices using Firestore query:
   `db.collectionGroup('invoices').where('dueDate', '<', todayStr).get()`.
   Filter out `status === 'Paid'` and invoices lacking a company reference.
2. **Account-Centric Grouping with Invoice Drilldown**:
   Debt collectors call companies, not isolated invoices. Invoices are grouped by `companyId` so a collector sees the total overdue exposure and all delinquent invoices in one unified drawer/dossier.
3. **Round-Robin Even Workload Splitting**:
   Finance Managers can choose:
   - Select all unassigned accounts, or select specific aging tiers.
   - Choose which team members participate in the pool.
   - System distributes accounts evenly: $K$ accounts divided across $N$ collectors.
4. **Instant In-Place Rate Adjustments**:
   Debt team can update:
   - `serviceFuelSurchargeValue` on the company document, with immediate UI feedback and audit logging in notes.
   - `accountAdminFeeNotApplicable = 'Yes'`, immediately waiving administrative fees on future billing.
5. **Integrated Sarah Cancellation Trigger**:
   Clicking "Request Cancellation" opens a pre-filled dialog with account stats, allows specifying the exact churn reason and debt situation, creates a record in `cancellations`, and dispatches the high-priority notification to `sarah.hart@mailplus.com.au`.

---

## 5. Risk Analysis & Mitigation

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| Large number of invoices across multiple years | Slow queries / Firestore limits | Add query bounds (`dueDate >= '2025-01-01' && dueDate < todayStr`) and memory cache / pagination. |
| Duplicate collector assignments | Collectors calling the same client | Optimistic UI locking with assigned collector badges and single-click reassignment. |
| Accidental rate tampering | Unauthorized discounts | Restrict rate adjustments to authorized roles and record all adjustments in audit notes. |
| Email delivery failures to Sarah | Missed cancellations | Graceful error handling: log cancellation record in Firestore `cancellations` regardless of SMTP/API transient failure, and provide success confirmation toast. |

