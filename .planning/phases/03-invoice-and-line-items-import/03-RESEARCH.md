# Phase 03: Import Invoices and Line Items Linked to Companies Subcollection — Research & Architecture

## 1. Domain & Codebase Analysis

### Objective & User Requirements
1. **Import Capability:** Add the ability to import customer invoices and their line items from a CSV file (such as `/Users/ankithravindran/Downloads/ProspectPlusSyncUpdateInvoicesResults809.csv`).
2. **Company Linking:** The column **`Customer Internal ID`** in the CSV must be the `companies` collection ID the invoice links to.
3. **Invoice Document ID:** The column **`Document Number`** in the CSV must be the document ID of the `invoices` subcollection document in Firebase (e.g. `companies/{Customer Internal ID}/invoices/{Document Number}`).
4. **Subcollection Formatting:** The imported invoices and their line items must strictly conform to ProspectPlus's existing `invoices` subcollection formatting, types (`Invoice`, `InvoiceItem`), and line item normalization (`getInvoiceLineItems`).

---

## 2. CSV Schema & Data Profile

The sample file `/Users/ankithravindran/Downloads/ProspectPlusSyncUpdateInvoicesResults809.csv` contains **208,720 rows** (~34 MB) spanning **59,573 unique invoices** across **3,408 unique companies**.

### Column Mapping Matrix

| CSV Column Header | Index | Sample Value | Target Firestore Field | Type | Description / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Customer Internal ID`** | 0 | `410620` | Parent Doc ID (`companies/{Customer Internal ID}`) & `companyId` / `customerId` | `string` | **Mandatory linking key.** Used as the company document ID in `companies/{id}`. |
| **`ID`** | 1 | `71157815` | `entityId` / `customerEntityId` | `string` | Customer NetSuite Entity ID. |
| **`Company Name`** | 2 | `Forvis Mazars (NSW) Pty Limited - North Sydney` | `companyName` & `customerName` | `string` | Customer business name. |
| **`Franchisee`** | 3 | `North Sydney` | `franchiseeName` | `string` | Servicing franchisee name. |
| **`Status`** *(Company Status)* | 4 | `CUSTOMER-Signed` | *(Optional reference)* | `string` | Customer company lifecycle status in NetSuite. |
| **`Invoice Internal ID`** | 5 | `5358501` | `invoiceInternalID` | `string` | NetSuite internal record ID for the invoice. |
| **`Last Invoice Date`** | 6 | `30/4/2026` | `invoiceDate` | `string` | Date of invoice. Formatted in Australian format (`DD/MM/YYYY`). Must be parsed to `YYYY-MM-DD` ISO date string for Firestore query sorting compatibility. |
| **`Document Number`** | 7 | `INV1330942` | Subcollection Doc ID (`invoices/{Document Number}`) & `invoiceDocumentID` / `documentId` / `id` | `string` | **Mandatory subcollection document ID.** E.g., `INV1330942`. |
| **`Invoice Type`** | 8 | `- None -`, `MP Products`, `MP Shop` | `invoiceType` | `string` | Normalized invoice type. `- None -`, `service invoice`, etc. normalize to `'Service'`. |
| **`Item`** | 9 | `Fuel Surcharge`, `Parcel Collection` | `items[].service` & `items[].itemName` & `items[].item` | `string` | Line item description / service name. |
| **`Item Rate`** | 10 | `67.82`, `2.00`, `13.00` | `items[].rate` & `items[].itemRate` | `number` | Unit rate for this line item. |
| **`Quantity`** | 11 | `1`, `2`, `19` | `items[].qty` & `items[].quantity` | `number` | Quantity for this line item. |
| **`Amount`** | 12 | `67.82`, `4.00`, `247.00` | `items[].totalAmount` & `items[].amount` | `number` | Line item total amount (Rate × Qty). |
| **`Status`** *(Invoice Status)* | 13 | `Paid In Full`, `Open`, `Voided` | `invoiceStatus` & `status` | `string` | Status of the invoice in NetSuite / accounting. |

> [!IMPORTANT]
> **Duplicate Header Alert:** The CSV header contains two columns named `Status`:
> - Index 4 is the **Company Status** (`CUSTOMER-Signed`).
> - Index 13 is the **Invoice Status** (`Paid In Full`, `Open`, `Voided`).
> Standard dictionary parsers will collide if parsed naively. The CSV parser must distinguish them by position (Index 4 vs Index 13) or header transform (`status_company` vs `status_invoice`).

---

## 3. Firestore Subcollection Path & Document Structure

### Subcollection Path
```text
companies/{Customer Internal ID}/invoices/{Document Number}
```
Example:
```text
companies/410620/invoices/INV1330942
```

### Fallback Company Resolution
When importing:
1. First, check if `companies/{Customer Internal ID}` exists directly in Firestore.
2. If not found, query `companies` where `internalid == Customer Internal ID` (string or number) or `internalId == Customer Internal ID`.
3. If still not found, record the invoice in `skippedCompanies` with the reason `"Company with Customer Internal ID ${id} does not exist in CRM"`.

### Invoice Document Schema
```typescript
interface FirestoreInvoiceDocument {
  id: string; // Document Number (e.g. "INV1330942")
  documentId: string; // "INV1330942"
  invoiceDocumentID: string; // "INV1330942"
  invoiceInternalID: string; // "5358501"
  invoiceDate: string; // "2026-04-30" (normalized YYYY-MM-DD for orderBy queries)
  rawInvoiceDate?: string; // "30/4/2026" (original CSV date preserved)
  invoiceType: string; // "Service" (normalized from "- None -") or "MP Products"
  invoiceStatus: string; // "Paid In Full" or "Open"
  status: string; // "Paid In Full" or "Open"
  invoiceTotal: string; // e.g. "322.05"
  companyId: string; // "410620"
  customerId: string; // "410620"
  customerName: string; // "Forvis Mazars (NSW) Pty Limited - North Sydney"
  companyName: string; // "Forvis Mazars (NSW) Pty Limited - North Sydney"
  entityId?: string; // "71157815"
  franchiseeName?: string; // "North Sydney"
  syncedWithNetSuite: boolean; // true
  items: Array<{
    service: string; // "Fuel Surcharge"
    itemName: string; // "Fuel Surcharge"
    item: string; // "Fuel Surcharge"
    rate: number; // 67.82
    itemRate: number; // 67.82
    qty: number; // 1
    quantity: number; // 1
    totalAmount: number; // 67.82
    amount: number; // 67.82
    gstApplicable?: string; // "Yes"
  }>;
  createdAt: any; // Firestore serverTimestamp or ISO string
  updatedAt: any; // Firestore serverTimestamp or ISO string
  lastUpdatedAt?: any;
}
```

### Line Item Normalization & Sorting
In ProspectPlus, [`getInvoiceLineItems`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/utils.ts#L784-L924) and `company-profile.tsx` expect line items to have:
- `service` (string)
- `rate` (number)
- `qty` (number)
- `totalAmount` (number)
- Line items sorted with services first, then **Account Administration Fee**, and **Fuel Surcharge** as the final line items via [`getInvoiceLineItemSortPriority`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/utils.ts).

---

## 4. Large-Scale (34MB / 208k Rows) Import Architecture

Attempting to upload 208,720 rows in a single HTTP request or Firebase Callable function will crash due to:
- Browser JSON stringification out-of-memory errors.
- Firebase Callable payload limit (~10–32 MB).
- Vercel / Next.js default API body limit (4 MB).
- Cloud Functions 300-second execution timeout.

To make the import fast, rock-solid, and failure-proof, we implement a **two-pronged solution**:

```mermaid
flowchart TD
    subgraph UI["1. Web UI (Admin Data Page)"]
        A["User selects CSV file\n(/admin/data)"] --> B["PapaParse Chunk / Worker Streaming\n(Streaming parser)"]
        B --> C["Aggregate Rows into Invoices\n(Groups 250-500 invoices per batch)"]
        C --> D["POST /api/admin/invoices/bulk-import\n(Batch 1..N with Progress Bar & ETA)"]
        D --> E["Interactive Results Summary\n(Imported, Updated, Skipped list, CSV export)"]
    end

    subgraph CLI["2. Standalone Node CLI Script"]
        F["scripts/import-invoices-csv.ts\n(npx tsx scripts/import-invoices-csv.ts --file=...)"] --> G["Streaming CSV Reader\n(Zero memory overhead stream)"]
        G --> H["Batch Firestore Writes\n(Concurrent 400-doc batches)"]
        H --> I["Terminal Progress Bar & Summary Report"]
    end
```

### A. Web UI Batch Pipeline (`src/components/admin/bulk-import-invoices.tsx`)
1. **PapaParse Streaming / Chunk Processing:** Reads file in sequential chunks or streams, avoiding loading all 34MB as a single monolithic JSON object in React state.
2. **Invoice Aggregator:** Consolidates multi-line invoices by `(Customer Internal ID + Document Number)`.
3. **Chunked API Dispatch:** Sends batches of 250–500 invoices per request to `/api/admin/invoices/bulk-import`.
4. **Live Progress UI:**
   - Real-time progress bar (Rows parsed, Invoices compiled, Batches processed, Total % complete).
   - Time elapsed & estimated remaining time.
   - Pause / Resume / Cancel controls.
   - Live counter: New Invoices, Updated Invoices, Skipped Companies.
5. **Brand-Compliant Design:** Strictly adheres to MailPlus `#d0dfcd` light green page background and crisp white cards.

### B. High-Performance API Endpoint (`/api/admin/invoices/bulk-import`)
1. **Authentication & Authorization:** Checks session and requires Admin, Superadmin, or Finance role.
2. **Batched Company Verification:** Uses `db.getAll(...companyRefs)` (in 100-doc chunks) to rapidly verify company existence without making 500 individual round trips.
3. **Atomic Subcollection Batch Writes:** Commits invoices in Firestore batches of up to 400 operations per commit.
4. **Deduplication / Merge Logic:**
   - If an invoice document already exists at `companies/{Customer Internal ID}/invoices/{Document Number}`:
     - Updates invoice header fields.
     - Merges or updates line items.
     - Recomputes `invoiceTotal`.
     - Increments `updatedCount`.
   - If new:
     - Creates invoice document with `createdAt` and `updatedAt`.
     - Increments `importedCount`.
5. **Returns Detailed Batch Metric:** Processed count, created count, updated count, skipped count, and list of skipped customer IDs with reasons.

### C. Direct CLI Script (`scripts/import-invoices-csv.ts`)
A dedicated Node script that can process the entire 208,720 rows file locally using the Firebase Admin SDK in ~2–3 minutes without browser memory limits or browser tab timeouts.
Usage:
```bash
npx tsx --env-file=.env.local scripts/import-invoices-csv.ts --file="/Users/ankithravindran/Downloads/ProspectPlusSyncUpdateInvoicesResults809.csv"
```
Supports `--dry-run` to preview and validate before committing.

