# Phase 19: Bill Data Architecture Redesign & Decoupled Storage — Research & Architecture

## 1. Executive Summary & Problem Analysis

In the current ProspectPlus implementation, customer invoices are stored in nested subcollections under companies:
```
companies/{companyId}/invoices/{invoiceId}
```
When Franchisee Bills (Vendor Bills) are imported or generated:
1. A record is created in the root collection `franchisee_bills/{billId}`.
2. The system simultaneously locates the parent customer invoice (which often requires traversing `collectionGroup('invoices')` if `companyId` is not provided in the CSV) and **mutates the customer invoice document** by stamping denormalized bill fields:
   - `linkedBillId`
   - `linkedBillNumber`
   - `linkedBillSubtotalExGst`
   - `linkedBillGstTotal`
   - `linkedBillTotalIncGst`
   - `billStatus`
3. In legacy or prototype implementations, bill line items or full bill payloads were either considered or stored directly within the invoice subcollection or as an embedded array on the invoice document.

### Architectural Pain Points with Current Coupling:

| Pain Point | Technical Impact | Business & Operational Consequence |
| :--- | :--- | :--- |
| **Dual-Write Penalty & Split Brain** | Every bill ingestion requires 2 writes: one to `franchisee_bills`, one to `companies/{cId}/invoices/{invId}`. | If the batch fails mid-way, or parent invoice is not found, data becomes inconsistent (unlinked bills, phantom bills, out-of-sync financial status). |
| **Subcollection Traversal Bottleneck** | Invoices live 2 levels deep (`companies/{cId}/invoices/{invId}`). Without `cId`, resolution requires expensive `collectionGroup('invoices')` queries. | Slower ingestion throughput (5-10x slower), timeouts during bulk CSV imports, and higher Firestore index maintenance costs. |
| **Domain & Cardinality Mismatch** | Invoices represent **Accounts Receivable (AR)** (Customer owes MailPlus). Bills represent **Accounts Payable (AP)** (MailPlus owes Franchisee). | In real-world logistics, AR and AP do not always map 1:1 (e.g., multi-territory shared jobs, contractor handoffs, franchisor fee adjustments, consolidated statements). |
| **Firestore 1MB Limit & Bloat** | Storing bill line items, tax breakdowns, and audit trails inside the invoice document increases document size. | Risk of hitting Firestore's 1MB limit. Incurring higher network payload and read costs on every invoice lookup. |
| **Tight Coupling of Permissions** | In Firestore security rules, access to invoices is often scoped to customer/lead management, while bills contain sensitive franchisee payout & margin data. | Exposing bill payout amounts directly on the customer invoice document complicates role-based security (RBAC). |

---

## 2. Architectural Storage Patterns Evaluated

### Pattern 1: Pure Decoupled Root Collections with Foreign Key Indexing (Normalized Hub-and-Spoke)
* **Architecture:**
  - `companies/{companyId}/invoices/{invoiceId}` remains pure AR (Customer Invoicing).
  - `franchisee_bills/{billId}` remains pure AP (Vendor Bills).
  - Bills reference invoices via indexed scalar fields: `invoiceId: string`, `invoiceDocumentNumber: string`, `companyId: string`.
  - Invoices **do NOT** store mutable bill financial totals (`linkedBillSubtotalExGst`, etc.).
  - At most, invoices store an immutable reference pointer or boolean (`hasLinkedBill: boolean`, `billId: string`), or no bill state at all.
* **Pros:**
  - Ingestion of 10,000 bills writes **only** to `franchisee_bills`. Ingestion is 2x–5x faster and 100% idempotent.
  - Zero risk of split-brain financial discrepancies.
  - Clean separation of concerns between AR (Revenue) and AP (Cost of Sales / Franchisee Commission).
* **Cons:**
  - If a screen requires both invoice items and bill details simultaneously, it performs a targeted lookup on `franchisee_bills` using `invoiceId`.

---

### Pattern 2: Tiered Storage Architecture (Hot Firestore Metadata + Cold Object Storage)
* **Architecture:**
  - **Hot Store (Firestore `franchisee_bills/{billId}`):** Stores summary metadata (bill number, dates, totals, status, franchiseeId, invoiceId) (~1.5 KB per document).
  - **Cold Store (Google Cloud Storage / Firebase Storage):** Detailed row-level line items, NetSuite CSV dumps, and raw service audit logs stored as compressed JSON in GCS:
    `gs://mailplus-billing-archives/{YYYY}/{MM}/bills/{billId}.json.gz`
  - In Firestore, the bill document stores `lineItemsStorageUri: "gs://..."`.
* **Pros:**
  - Completely eliminates Firestore document size constraints.
  - Massive cost savings: querying 50,000 bills for commission analytics reads only lean 1.5 KB documents.
  - Full raw fidelity preserved forever in GCS for auditing and re-processing.
* **Cons:**
  - Fetching line items for single-bill deep inspection requires reading the GCS blob (or an API endpoint that streams it).

---

### Pattern 3: Franchisee-Centric Subcollection Hierarchy (`franchisees/{franchiseeId}/bills/{billId}`)
* **Architecture:**
  - Bills are organized under the Franchisee entity: `franchisees/{franchiseeId}/bills/{billId}`.
* **Pros:**
  - Clean multi-tenant security rules: Franchisees can only listen/read their own subcollection directly from client SDKs without risk of data leakage.
  - Monthly billing cycle statements map cleanly to subcollection queries.
* **Cons:**
  - Head Office / Finance Manager queries across all franchisees require `collectionGroup('bills')`.
  - Reassigning a bill from one franchisee to another requires deleting and re-creating the document in a different subcollection.

---

### Pattern 4: Materialized Ledger / Pre-Aggregated Rollups (`commission_rollups/{period}_{franchiseeId}`)
* **Architecture:**
  - Instead of computing franchisee commission and margins dynamically by scanning thousands of bills or invoices on every page load, maintain pre-aggregated monthly summary documents.
  - Rollups update incrementally on bill ingestion or via scheduled Cloud Function.
* **Pros:**
  - 0ms dashboard load times, even with 1,000,000 historical bills.
  - Deterministic accounting reconciliation.
* **Cons:**
  - Requires maintaining an aggregation engine or reconciliation script.

---

## 3. Comparison & Decision Matrix

| Evaluation Criteria | Current Coupled Subcollection | Pattern 1: Decoupled Root (`franchisee_bills`) | Pattern 2: Tiered Firestore + GCS Blob | Pattern 3: `franchisees/{id}/bills` | Pattern 4: Materialized Rollups |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Ingestion Throughput** | Low (O(2N) writes + queries) | **High (O(N) direct writes)** | **Very High (Lean writes + bulk blob)** | Medium | High |
| **Data Consistency** | Risky (Partial dual-writes) | **High (Single source of truth)** | **High** | High | High (Eventual) |
| **Document Size Safety** | Poor (Risk of >1MB bloat) | Good (< 50KB) | **Optimal (< 2KB hot)** | Good | **Optimal** |
| **Commission Reporting Speed** | Slow (Dynamic scans) | Medium-Fast (Index scans) | Fast (Lean documents) | Medium | **Instant (0ms)** |
| **RBAC Security** | Complicated (AR/AP mixed) | **Clean (Collection rules)** | Clean | **Native (Subcollection rules)**| Clean |
| **Migration Effort** | Existing | **Low (Incremental / Non-breaking)** | Medium | High | Low-Medium |

---

## 4. Recommended Target Architecture: The "Lean Decoupled AP/AR" Standard

We recommend a **hybrid architecture** combining **Pattern 1 (Decoupled Root Collections)**, **Pattern 2 (Hot Metadata + Cold Line Item Payloads)**, and **Pattern 4 (Pre-Aggregated Monthly Rollups)**:

```mermaid
flowchart TD
    subgraph Ingestion["High-Throughput Ingestion"]
        CSV["NetSuite Vendor Bills CSV"] --> IngestWorker["Bill Ingestion API / Worker"]
    end

    subgraph StorageLayer["Decoupled Storage Layer"]
        IngestWorker -- "1. Write Lean Metadata" --> FB["franchisee_bills/{billId}\n(Root Collection: Hot Metadata)"]
        IngestWorker -- "2. Write Line Items (>10 lines)" --> GCS["Cloud Storage / Subcollection\n(Cold Line Items Blob)"]
        IngestWorker -. "3. Optional FK Pointer Only\n(hasBill=true, billId)" .-> INV["companies/{cId}/invoices/{invId}\n(Customer Invoices: Pure AR)"]
    end

    subgraph RollupLayer["Analytics & Reporting Layer"]
        FB -- "Trigger / Ingestion Batch" --> Rollup["commission_summaries/{YYYY-MM}_{franchiseeId}\n(Materialized Ledger)"]
        Rollup --> Dashboard["Franchisee Commission & Accounting Dashboards\n(Instant 0ms Load)"]
    end
```

### Key Principles of the Redesign:
1. **Never mutate invoice financial figures when importing bills.** An invoice's total is determined by the customer agreement, not the vendor payout.
2. **`franchisee_bills` is the definitive source of truth for all bill data.**
3. **Line items are stored either in a dedicated subcollection (`franchisee_bills/{billId}/lines`) or external blob** if exceeding threshold, keeping the main bill document under 3KB.
4. **Lightweight cross-referencing:** The invoice only stores `linkedBillId` (or none at all, using an indexed query `where('linkedInvoiceId', '==', invId)`).



## 5. Migration Strategy for Option 1: Data Extraction & Schema Recreation

To transition to Option 1 without downtime or data loss, an automated migration script (`scripts/migrate-decouple-bill-storage.ts`) will execute a 4-phase pipeline:

```mermaid
flowchart TD
    A["Scan collectionGroup('invoices')"] --> B{"Invoice has Bill fields\nor linkedBillId?"}
    B -- No --> C["Skip (Clean AR Invoice)"]
    B -- Yes --> D["Check franchisee_bills/{BILL-id}"]
    D -- "Missing / Incomplete" --> E["Recreate / Upsert in franchisee_bills\nwith Normalized Foreign Keys"]
    D -- "Exists & Complete" --> F["Verify Financial Parity"]
    E --> F
    F --> G["Audit & Reconciliation Check (100% Match)"]
    G --> H["Batch Cleanup on Invoice:\nDelete redundant bill totals & items,\nRetain lightweight pointer linkedBillId"]
```

### Migration Safety Controls:
1. **Pre-Flight Snapshot:** Creates a timestamped local JSON backup of all touched documents before modifications.
2. **Dry-Run Mode (`--dry-run`):** Performs full extraction, schema compilation, and reconciliation in memory, printing a diff table without writing to Firestore.
3. **Chunked Batch Execution:** Commits in 400-doc Firestore batches with rate limiting to prevent hitting write limits.
4. **Idempotency:** Re-running the script multiple times is completely safe and produces identical results.
