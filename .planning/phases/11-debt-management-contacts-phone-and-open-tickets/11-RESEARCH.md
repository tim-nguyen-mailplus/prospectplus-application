# Phase 11: Debt Management Phone Number Resolution, Linked Contacts & Open Tickets — Research & Architecture

## 1. Executive Summary & Problem Analysis

In the Debt Management workbench (`/admin/debt-management`), collectors resolve overdue accounts. Following user testing with live accounts (e.g. Coastal MCC, Customer ID `71197894`), three critical functional gaps were identified:

1. **Missing Phone Number in "Work Account" Drawer**:
   - In the company profile (`/admin/leads/[id]` or `/admin/companies/[id]`), the customer's phone number is clearly displayed (`PHONE: 0243248916`).
   - However, when clicking **"Work Account"** in the Debt Management table, the drawer displays `"No phone number on record"`.
   - **Root Cause**:
     - The company profile renders phone via `<DetailItem icon={Phone} label="Phone" value={lead.customerPhone} />`. The primary field on company documents is `customerPhone`.
     - In `src/lib/debt-management-server.ts` (`fetchOverdueDebtAccounts`), `resolvedPhone` only checked:
       ```typescript
       comp.phone || comp.companyPhone || comp.billingPhone || comp.mobile || rawInvoices[0]?.phone || rawInvoices[0]?.contactPhone || ''
       ```
       Notice `comp.customerPhone` was completely omitted!
     - In addition, if invoices were grouped using an ID that matches NetSuite ID (`1887522`) or Customer ID (`71197894`) while the Firestore document in `companies` is keyed by an auto-generated ID, `companyDataMap.get(companyId)` returns empty `{}`.

2. **Absence of Linked Contacts**:
   - Companies maintain multiple contacts (`contacts?: Contact[]`) representing different roles (e.g. Accounts Payable, General Manager, Workshop Foreman, Purchasing).
   - In debt recovery, calling the main switchboard or sales contact is ineffective; collectors specifically need the **Accounts Payable** or **Finance Contact**.
   - Currently, the Debt Action Drawer only displays a single `contactName` string with no ability to view or dial other linked contacts.

3. **Blind Debt Collection (No Visibility into Open Support & Delivery Tickets)**:
   - When calling a customer to demand payment for overdue freight or service invoices, customers frequently state: *"I'm withholding payment because you lost my $3,000 pallet two weeks ago and nobody replied to my inquiry!"*
   - Currently, debt collectors have zero visibility into open customer support, courier delivery, or lost-in-transit tickets stored in the `tickets` collection.
   - Without this context, collectors damage client relationships and cannot distinguish legitimate delivery disputes from cash-flow avoidance.

---

## 2. Phone Resolution & Multi-Identifier Company Matching

### A. Phone Number Fallback Cascade
To guarantee that the phone number always resolves across all legacy schemas and NetSuite sync variations:
```typescript
export function resolveCompanyPhoneNumber(comp: any, rawInvoice?: any): string {
  const candidates = [
    comp?.customerPhone,
    comp?.phone,
    comp?.companyPhone,
    comp?.billingPhone,
    comp?.mobile,
    comp?.telephone,
    comp?.mainPhone,
    comp?.directPhone,
    comp?.accountsPhone,
    comp?.contactPhone,
    // Accounts payable contact phone
    Array.isArray(comp?.contacts)
      ? comp.contacts.find((c: any) => c.isAccountsPayable && (c.phone || c.mobile))?.phone ||
        comp.contacts.find((c: any) => c.isAccountsPayable && (c.phone || c.mobile))?.mobile
      : null,
    // Primary contact phone
    Array.isArray(comp?.contacts)
      ? comp.contacts.find((c: any) => c.isPrimary && (c.phone || c.mobile))?.phone ||
        comp.contacts.find((c: any) => c.isPrimary && (c.phone || c.mobile))?.mobile
      : null,
    // Any contact phone
    Array.isArray(comp?.contacts) && comp.contacts[0]?.phone ? comp.contacts[0].phone : null,
    Array.isArray(comp?.contacts) && comp.contacts[0]?.mobile ? comp.contacts[0].mobile : null,
    // Invoice fallbacks
    rawInvoice?.customerPhone,
    rawInvoice?.phone,
    rawInvoice?.contactPhone,
    rawInvoice?.mobile,
  ];

  for (const cand of candidates) {
    if (cand && typeof cand === 'string' && cand.trim().length >= 6) {
      return cand.trim();
    }
  }
  return '';
}
```

### B. Company Document Resolution (Handling NetSuite ID & Customer ID Mismatches)
Invoices can be keyed by:
- Firestore Document ID (e.g. `2yJ2vP4m...`)
- Customer Entity ID / Account Number (e.g. `71197894`)
- NetSuite Internal ID (e.g. `1887522`)

When fetching company metadata in `debt-management-server.ts`, if `db.collection('companies').doc(id).get()` returns `exists: false`, the server must perform a fallback lookup across indexed fields:
1. `where('customerEntityId', '==', id)`
2. `where('accountNumber', '==', id)`
3. `where('internalid', '==', id)`
4. `where('netsuiteId', '==', id)`
5. `where('entityId', '==', id)`

In addition, inside `debt-action-drawer.tsx`, when an account is opened, it should trigger a fast client-side/server refresh for `compData` if contacts or tickets are not yet loaded.

---

## 3. Linked Contacts Data Model & Interactive Calling

### A. Contact Structure in ProspectPlus
In `src/lib/types.ts`:
```typescript
export interface Contact {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  title: string;              // e.g. "Accounts Payable", "CFO", "Director"
  email: string;
  phone: string;
  mobile?: string;
  isPrimary?: boolean;
  isAccountsPayable?: boolean;
  verificationStatus?: string;
}
```

### B. Interaction Design in Debt Action Drawer
1. **Interactive Contact Cards in Call Tab & dedicated Contacts sub-panel**:
   - Displays all linked contacts with their full name, job title, and badges (`Accounts Payable` in emerald, `Primary` in blue).
   - Dedicated **Click-to-Call** button for each contact's `phone` and `mobile` (if distinct).
   - Calling via `handleInitiateCall(contactPhone, contactName)` launches the preferred telephony provider (AirCall or Dialpad) and tags the call activity with the contact's name and title.
   - Dedicated **Email** link opening a pre-populated email client (`mailto:`) or debt statement dispatcher.
2. **"Spoke With" Auto-Selector in Call Notes**:
   - Above the call outcome selector, a radio pill list or dropdown lists all linked contacts.
   - Selecting a contact automatically includes their name and title in the structured call notes (e.g. `Spoke with: Sarah Jenkins (Accounts Payable)`).

---

## 4. Open Customer Support & Delivery Tickets Integration

### A. Ticket Schema in Firestore (`tickets` collection)
In `src/lib/ticket-extractor.ts` and `src/app/api/tickets/route.ts`:
```typescript
export interface ExtractedTicket {
  ticketId: string;
  ticketNumber: string;             // e.g. "MP-K92A81"
  status: string;                   // "Open", "In Progress", "Pending", "Escalated", "Resolved", "Closed"
  priority: string;                 // "Urgent", "High", "Standard", "Low"
  enquiryType: string | string[];   // "Damaged Item", "Lost In Transit", "POD Request", "Billing Dispute"
  customerCompany: string;          // e.g. "Coastal MCC"
  customerAccountNumber: string;    // e.g. "71197894"
  customerId?: string;              // Company Firestore ID
  assignedUser?: string;            // e.g. "Kaley Drummond"
  issueDescription?: string;
  createdAt: string | any;
  updatedAt?: string | any;
}
```

### B. Open Tickets Identification Criteria
A ticket is classified as **OPEN** if:
`!['closed', 'resolved', 'cancelled', 'completed', 'declined'].includes(ticket.status?.toLowerCase().trim())`

### C. Correlation Logic
To find all open tickets for a delinquent customer account, query by:
1. `customerAccountNumber == account.accountNumber`
2. `customerId == account.companyId` or `companyId == account.companyId`
3. `customerCompany == account.companyName`

### D. UI/UX Workflow in Debt Action Drawer
1. **Header Open Tickets Warning Pill**:
   - If `openTicketsCount > 0`, render a pulsating warning badge in the drawer header:
     ```tsx
     <Badge variant="destructive" className="bg-rose-500 hover:bg-rose-600 text-white font-bold gap-1.5 cursor-pointer animate-pulse">
       <AlertCircle className="w-3.5 h-3.5" />
       {openTicketsCount} Open {openTicketsCount === 1 ? 'Ticket' : 'Tickets'}
     </Badge>
     ```
   - Clicking the pill switches active tab directly to `open_tickets`.
2. **Dedicated "Open Tickets" Tab**:
   - Tab header: `Tickets ({openTickets.length})` with amber/red notification dot if > 0.
   - List of open tickets with:
     - Ticket Number (e.g. `MP-48291`) with link to `/admin/tickets/[id]`.
     - Status & Priority badges.
     - Category / Enquiry type (e.g. `Damaged Item`, `Lost In Transit`).
     - Summary snippet & creation date.
     - Assigned CS agent name.
   - **One-Click "Reference in Note" Action**:
     - Inserts: `Customer raised dispute regarding open ticket MP-48291 (Damaged Item) under investigation by Kaley Drummond.` into the call note!

---

## 5. Security, Permissions & Performance

- **Franchisee Access Isolation**:
  - Franchisees can only see debt accounts, contacts, and tickets for companies assigned to their territory (`canFranchiseeAccessLead`).
  - Full debt management staff (`canAccessDebtManagement`) have unrestricted company, contact, and ticket visibility.
- **Performance & Batching**:
  - Ticket queries are performed efficiently in batches and cached per company during the drawer session.
  - Adding `contacts` and `openTicketsCount` to the initial account payload prevents multiple round-trip waterfalls.
