# Phase 13: Franchisee Bills Import and Invoice Linking — Research & Architecture

## 1. Domain & Codebase Analysis

### Objective & User Requirements
1. **Import Capability in Data Management (`/admin/data`):** Add a dedicated bulk import tool for **Franchisee Bills** (Vendor Bills in NetSuite) that links each imported bill to its corresponding **Customer Invoice**.
2. **Invoice Linking:** Match each bill row to its parent customer invoice using `Invoice Document Number` (e.g., `INV1307228`, `Document Number`, `Created From`), `Invoice Internal ID`, or `Customer Internal ID` + `Invoice Document ID`.
3. **Data Model Synchronization:**
   - Store or update the bill in the root `franchisee_bills` Firestore collection (`BILL-{invoiceId}` or `{billDocumentNumber}`).
   - Update the parent invoice in `companies/{companyId}/invoices/{invoiceId}` with linked bill summary fields (`linkedBillId`, `linkedBillNumber`, `linkedBillSubtotalExGst`, `linkedBillGstTotal`, `linkedBillTotalIncGst`, `billStatus`).
   - Optionally update the General Ledger journal entries (`gl_journal_entries`) to maintain audit trails.
4. **Data Management UI:** Add a new card in the **CSV Import & Export Center** of `/admin/data` featuring:
   - 4-step wizard: File Upload -> Intelligent Column Mapping with Auto-Detection -> Chunked Upload with Progress Bar -> Summary & Reconciliation Report.
   - Downloadable sample CSV template.
   - Visual compliance: Light sage green (`#d0dfcd`) canvas with crisp white (`#ffffff`) cards, alphabetical & searchable selectors.

---

## 2. Mandatory vs. Optional CSV Fields

When importing NetSuite or standard CSV bill records, the system must accurately associate the bill with the franchisee and the parent customer invoice.

### Mandatory Fields (Required to Import & Link)

| Field Name | Accepted Aliases / Headers | Description & Why Mandatory |
| :--- | :--- | :--- |
| **`Invoice Document Number`** *(or Invoice Internal ID)* | `Invoice Document Number`, `Document Number (Invoice)`, `Created From`, `Invoice Number`, `Invoice No`, `Linked Invoice`, `Invoice Internal ID` | **The Primary Linking Key.** Specifies which customer invoice this bill corresponds to. Without this key, the bill cannot be linked to any customer invoice in the CRM. |
| **`Bill Document Number`** *(or Bill Internal ID)* | `Bill Document Number`, `Bill Number`, `Bill No`, `Document Number`, `Tran ID`, `Transaction Number`, `Bill Internal ID`, `Internal ID` | **Unique Bill Identifier.** The NetSuite or accounting transaction ID for this vendor bill (e.g. `BILL1330942`, `VB-2026-10`). |
| **`Franchisee`** | `Franchisee`, `Franchisee Name`, `Vendor`, `Vendor Name`, `Entity`, `Franchisee ID` | **Franchisee Identification.** Identifies which franchisee territory or vendor is payable for the service commission. |
| **`Bill Date`** | `Bill Date`, `Date`, `Transaction Date`, `Date Created`, `Period Date` | **Transaction Date.** Australian date (`DD/MM/YYYY`) or ISO date (`YYYY-MM-DD`). Establishes the billing month (`YYYY-MM`) and accounting period. |
| **`Amount (Ex GST)`** *(or Total Amount)* | `Amount`, `Amount (Ex GST)`, `Subtotal`, `Subtotal (Ex GST)`, `Net Amount`, `Total Amount (Inc GST)`, `Gross Amount` | **Financial Value.** The bill payable amount. If line items are supplied, line item amounts are aggregated. |

---

### Highly Recommended / Optional Fields

| Field Name | Accepted Aliases / Headers | Purpose & Benefit |
| :--- | :--- | :--- |
| **`Customer Internal ID`** | `Customer Internal ID`, `Customer ID`, `Company ID`, `Client ID` | **Accelerated Lookup.** If present, allows direct lookup at `companies/{Customer Internal ID}/invoices/{Invoice Document Number}` without having to scan across all companies or query `collectionGroup('invoices')`. |
| **`Company Name`** | `Company Name`, `Customer Name`, `Customer` | Cross-verification against the parent invoice to prevent erroneous linking if invoice numbers collide. |
| **`GST Amount`** | `GST`, `GST Amount`, `Tax Amount`, `Tax` | Tax amount. If omitted, automatically computed as 10% (standard Australian GST) or `Total Inc GST - Amount Ex GST`. |
| **`Total Amount (Inc GST)`** | `Total`, `Total Amount`, `Amount (Inc GST)`, `Gross Total` | Total bill amount including GST. If omitted, computed as `Amount Ex GST + GST Amount`. |
| **`Bill Status`** | `Bill Status`, `Status`, `Payment Status` | Current status (e.g. `Paid In Full`, `Paid`, `Open`, `Awaiting Payment`). Defaults to `Open` (or syncs from customer invoice). |
| **`Due Date`** | `Due Date`, `Payment Due Date`, `DueDate` | Terms due date (e.g. 14 days or 30 days from bill date). Defaults to 14 days after bill date if omitted. |
| **`Billing Month`** | `Billing Month`, `Month`, `Period` | E.g. `2026-10`. Automatically derived from `Bill Date` if omitted. |
| **`Item / Service`** | `Item`, `Service`, `Description`, `Line Item` | If CSV contains line-item level bill records, maps each row to a service in the bill's `lines` array. |
| **`Item Rate & Quantity`** | `Rate`, `Item Rate`, `Quantity`, `Qty` | Unit rate and quantity for line-item level bill CSVs. |

---

## 3. Invoice Linking Architecture & Resolution Strategy

When processing each CSV row / bill record, the backend resolves the customer invoice using a multi-tier fallback pipeline:

```mermaid
flowchart TD
    A["CSV Bill Record"] --> B{"Has Customer Internal ID?"}
    B -- Yes --> C["Check companies/{Customer Internal ID}/invoices/{Document Number}"]
    C -- Found --> G["Link Bill to Invoice"]
    C -- Not Found --> D["Query companies/{Customer Internal ID}/invoices by Invoice Internal ID"]
    D -- Found --> G
    D -- Not Found --> E["Fallback: collectionGroup('invoices')"]
    B -- No --> E
    E --> F{"Matched Invoice Doc?"}
    F -- Found --> G
    F -- Not Found --> H["Record in skippedInvoices: Unmatched Invoice Reference"]
    G --> I["Write to franchisee_bills/{billId}"]
    I --> J["Update companies/{companyId}/invoices/{invoiceId}"]
    J --> K["(Optional) Update gl_journal_entries"]
```

### 1. Direct Subcollection Path (Fastest)
If `Customer Internal ID` and `Invoice Document Number` (or `Invoice Internal ID`) are provided:
- Directly fetch `companies/{customerInternalId}/invoices/{invoiceDocNumber}`.
- If found, retrieve `companyId`, `companyName`, and existing invoice data immediately.

### 2. Parent Company Query
If `customerInternalId` is provided but document ID differed:
- Query `companies/{customerInternalId}/invoices` where `invoiceDocumentID == targetId` or `invoiceInternalID == targetId`.

### 3. Batched In-Memory / collectionGroup Preload
For large imports where `customerInternalId` is missing:
- Pre-index invoice candidates by `documentNumber` and `invoiceInternalID` in chunks or cache, ensuring high-throughput batch writes.

---

## 4. Subcollection and Root Collection Payload Schema

### Root `franchisee_bills` Document (`BILL-{invoiceId}` or `{billDocumentNumber}`):
```typescript
{
  id: "BILL-INV1330942",
  billNumber: "BILL1330942", // or CSV Bill Document Number
  lpoInvoiceId: "5358501", // NetSuite internal ID
  linkedInvoiceId: "INV1330942",
  linkedInvoiceDocumentId: "INV1330942",
  linkedCompanyId: "410620",
  customerId: "410620",
  customerName: "Forvis Mazars (NSW) Pty Limited",
  franchiseeId: "north-sydney",
  franchiseeName: "North Sydney",
  billingMonth: "2026-04",
  billDate: "2026-04-30",
  dueDate: "2026-05-14",
  billSubtotalExGst: 147.50,
  billGstTotal: 14.75,
  billTotalIncGst: 162.25,
  status: "Paid", // or "Open"
  customerInvoiceStatus: "Paid In Full",
  lines: [
    {
      lineNumber: 1,
      itemName: "Parcel Collection",
      qty: 10,
      billUnitRate: 14.75,
      billLineTotalExGst: 147.50,
      gstApplicable: "Yes",
      billLineGstAmount: 14.75,
      billLineTotalIncGst: 162.25
    }
  ],
  createdFromImport: true,
  createdAt: "2026-11-13T07:45:00.000Z",
  updatedAt: "2026-11-13T07:45:00.000Z"
}
```

### Parent Invoice Update (`companies/{companyId}/invoices/{invoiceId}`):
```typescript
{
  linkedBillId: "BILL-INV1330942",
  linkedBillNumber: "BILL1330942",
  linkedBillSubtotalExGst: 147.50,
  linkedBillGstTotal: 14.75,
  linkedBillTotalIncGst: 162.25,
  billStatus: "Paid",
  lastUpdatedAt: FieldValue.serverTimestamp()
}
```

---

## 5. UI/UX Design System Compliance

In accordance with project rules in `.agents/AGENTS.md`:
- **Canvas Color:** Strictly light sage green (`#d0dfcd` / `bg-[#d0dfcd]`). No off-white (`#FFFDF6`, `bg-slate-50`, `bg-gray-50`) page wrappers.
- **Card Styling:** Crisp white (`bg-white`) container cards with subtle slate borders and shadows.
- **Franchisee & Filter Dropdowns:** Searchable (`SearchableSelect`) and sorted alphabetically (`localeCompare`).
- **Feedback & Resilience:** PapaParse streaming/chunked reading, live progress metrics, error isolation for unmatched rows, and CSV template download.
