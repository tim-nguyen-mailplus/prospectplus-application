# Phase 05: Barcode Ticket & Notes Extractor — Research & Architectural Design

## 1. Executive Summary & Objective

Customer service representatives, operations managers, and franchise liaisons frequently need to investigate and pull complete history for shipments — specifically retrieving all **tickets**, their associated **investigation notes** (internal staff notes and action logs), and **scan milestones** for given barcodes/connotes.

The extraction workbench must enable users to pull out tickets and notes using three flexible, independent, or combined criteria:
1. **Customer:** Filter by Customer Account Number, Company Name, or Company ID.
2. **Ticket Date:** Filter by ticket creation or modification date range (`createdAt` / `updatedAt`).
3. **Barcode Scan Date:** Filter by the exact date when physical barcode scan events occurred (inspecting `enrichedScans` and `package.scans` event timestamps).
4. **Direct Barcode Batch Input (Bonus/Power Feature):** Allow pasting one or multiple barcodes/connotes directly to extract their complete ticket dossier instantly.

The extracted dossier must include:
- Barcode / Connote / Tracking Identifier.
- Ticket Core Details: Ticket ID, Ticket Number, Status, Priority, Enquiry Type, Assigned Agent, Created Date.
- Customer & Receiver Information: Company Name, Account Number, Contact Name, Receiver Name & Address.
- Scan Milestones: Scanned dates, latest status, carrier scan depot/location, and operator details.
- Comprehensive Notes Timeline:
  - Initial Ticket Summary / Customer Issue Notes (`description`, `notes`).
  - Internal Staff Notes (`tickets/{ticketId}/staffNotes`: content, author, timestamp, edits).
  - Investigation Action Logs (`tickets/{ticketId}/actions`: action type, user, date, status, notes).
- One-Click Exports: Audit-ready CSV file download, JSON payload copy, and printable view for StarTrack/carrier dispute submissions and customer proof-of-service reviews.

---

## 2. Existing Data Sources & Firestore Models

### A. Root `tickets` Collection
Tickets are stored at `tickets/{ticketId}`.
Key fields identified in [`src/lib/ticket-schema.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/ticket-schema.ts):
- `trackingIdentifier`: Barcode string (e.g. StarTrack barcode `ABC1234567` or internal package code).
- `connoteNumber`: Optional associated consignment note number.
- `ticketNumber`: Friendly alphanumeric ticket identifier (e.g. `TCK-10842`).
- `status`: Ticket status (`Open`, `In Progress`, `Awaiting Customer`, `Resolved`, `Closed`, `Lost in Transit`, `Damaged`).
- `priority`: `Standard`, `High`, `Urgent`.
- `enquiryType`: Array or string of enquiry categories (e.g. `Dispute of Delivery`, `Delayed in Transit`, `Damaged Goods`).
- `customerAccountNumber`: Unique customer account code (e.g. `MP-10294` or NetSuite ID).
- `customerCompany` / `companyName`: Name of the sender / corporate client.
- `customerId` / `companyId`: Linked Firestore company document ID.
- `customerContactName`, `customerEmail`, `customerPhone`: Sender contact details.
- `receiverName`, `receiverCompanyName`, `receiverAddress`, `receiverEmail`, `receiverPhone`: Delivery destination details.
- `description`: Primary issue description logged when ticket was raised.
- `notes`: Root customer notes or additional intake context.
- `assignedUser`: Staff member assigned to resolve the ticket.
- `createdAt`: ISO 8601 string or Firestore Timestamp (`{ seconds, nanoseconds }`).
- `updatedAt`: ISO 8601 string or Firestore Timestamp.
- `enrichedScans`: Array of historical scan events persisted directly on the ticket.

### B. Subcollections Under `tickets/{ticketId}`
As observed in [`src/app/admin/tickets/[ticketId]/page.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/app/admin/tickets/%5BticketId%5D/page.tsx#L320-L352):
1. **`staffNotes` Subcollection (`tickets/{ticketId}/staffNotes`):**
   - Document fields:
     - `content`: string (staff remarks, carrier communication notes, investigation findings).
     - `author`: string (agent name or email).
     - `timestamp`: ISO 8601 date string.
     - `editedAt`: Optional ISO string.
     - `editedBy`: Optional editor name.
2. **`actions` Subcollection (`tickets/{ticketId}/actions`):**
   - Document fields:
     - `action`: string (e.g. `Contact depot`, `Driver inquiry`, `Proof of Delivery requested`, `Enquirer Details Updated`).
     - `user`: string (agent name).
     - `date` or `createdAt`: ISO 8601 date string.
     - `status`: string (`Pending`, `In Progress`, `Complete`).
     - `notes`: string (specific notes on the action taken).
3. **`communications` Subcollection (`tickets/{ticketId}/communications`):**
   - Audit trail of emails sent to enquirers, customers, and depots with subject and body previews.

### C. Linked Package Data (`packages` Collection)
For tickets where `enrichedScans` is empty or older:
- Look up `packages` where `code == barcode`, `order_number == barcode`, or `connote_numbers array-contains barcode`.
- Each package document contains:
  - `scans`: Array of `{ date, time, status, location, event, description, operator_ns_id }`.
  - `real_time_status`: `{ status, delivered, estimated_delivery_date, last_location }`.

---

## 3. Querying & Filtering Architecture

To guarantee rapid query response times and avoid full-table scans across tens of thousands of Firestore records:

### Strategy 1: Multi-Vector Search & Indexing
1. **Primary Index Filter (Customer or Ticket Date):**
   - If **Customer** is specified (e.g. Account Number `MP-10023` or Company ID):
     - Query `tickets.where('customerAccountNumber', '==', accountNumber)` or `tickets.where('customerId', '==', companyId)` ordered by `createdAt desc`.
   - If **Ticket Date Range** is specified (e.g. `2026-11-01` to `2026-11-10`):
     - Query `tickets.where('createdAt', '>=', startIso).where('createdAt', '<=', endIso)`.
   - If **Specific Barcode(s)** are provided:
     - Query `tickets.where('trackingIdentifier', 'in', barcodeBatch)` (chunks of 30 for Firestore `in` limitation) or `connoteNumber in barcodeBatch`.
2. **Secondary In-Memory Filter (Scan Date & Customer Text Fuzzy Match):**
   - If a **Barcode Scan Date Range** is specified:
     - Inspect `ticket.enrichedScans` (and linked package scans if needed).
     - Keep the ticket if at least one scan event occurred on or between the target scan dates.
     - Highlight the specific matching scan events in the results.
   - If Customer Name is typed as free text (partial match):
     - Filter candidate documents where `customerCompany.toLowerCase().includes(query.toLowerCase())`.

### Strategy 2: High-Performance Concurrent Subcollection Resolution
- Extracting notes requires fetching `staffNotes` and `actions` for every matched ticket.
- Naive sequential fetching would cause unacceptable latency (e.g. 50 tickets × 2 subcollections = 100 round-trips).
- **Solution:** Use chunked batched `Promise.all` with a concurrency cap (e.g. 15 simultaneous requests):
  ```typescript
  const fetchNotesForTicket = async (ticketId: string) => {
    const [staffNotesSnap, actionsSnap] = await Promise.all([
      db.collection('tickets').doc(ticketId).collection('staffNotes').orderBy('timestamp', 'desc').get(),
      db.collection('tickets').doc(ticketId).collection('actions').orderBy('date', 'desc').get(),
    ]);
    return {
      staffNotes: staffNotesSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      actions: actionsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    };
  };
  ```

---

## 4. UI/UX Specifications (Adhering to Brand Rules)

- **Canvas Background:** Mandatory MailPlus brand light sage green (`#d0dfcd` / `bg-[#d0dfcd]`). No off-white or gray background on the page canvas.
- **Card Elements:** Crisp white (`bg-white` or `bg-white/95`) cards and panels with soft borders (`border-[#C3D2C2]` or `border-slate-200`) and subtle shadows.
- **Filter Controls:**
  - **Customer Selector:** Autocomplete dropdown searching active companies by name or account number, plus manual account number input.
  - **Ticket Date Range Picker:** From / To date inputs with quick-select pills: "Today", "Yesterday", "Last 7 Days", "Last 30 Days", "This Month", "Clear".
  - **Barcode Scan Date Range Picker:** From / To date inputs targeting physical scan events.
  - **Barcode Bulk Paste Textarea:** Collapsible or dedicated input for pasting multiple barcodes/connotes (separated by newlines, commas, or spaces).
- **Results Table:**
  - Columns: `Barcode / Connote`, `Ticket #`, `Customer`, `Ticket Date`, `Status`, `Latest Scan Date & Location`, `Notes Count`, `Actions`.
  - Expandable row or slide-out drawer providing full chronological feed of:
    - Root issue description & notes.
    - Staff notes with author and timestamp.
    - Action items with status and remarks.
    - Scan event timeline.
- **Export Toolbar:**
  - "Export to CSV": Formatted spreadsheet containing one row per ticket with concatenated notes, or multi-row with line-by-line note breakdowns.
  - "Export to JSON": Full structured payload for developer / integration use.
  - "Copy Barcode List": Quick copy of all distinct barcodes.

---

## 5. Security & Access Control

- Requires user authentication with session check.
- Role-based permissions: `canView("tickets")` or role `customer service`, `admin`, `super-admin`, or `operations`.
- Franchisee scoping: If the logged-in user has role `franchisee`, restrict extracted tickets and barcodes to their linked franchisee territories / franchisee IDs.

