# Standard Operating Procedure: Closed-Period & Sent Invoice Amendments

**Audience:** Executive Management, Finance, Finance Manager, Operations, Debt Management, Account Managers, Customer Service  
**System:** ProspectPlus & NetSuite  
**Compliance Scope:** ATO BAS / GST Reporting, Management Month-End Reporting, Year-End Financial Statements & External Audit  

---

## 1. Purpose & Accounting Principle

Once an invoice has been **sent to a customer** or belongs to an accounting period that has been **locked** (after month-end close, BAS lodgement to the ATO, management reporting, or year-end audit), **the original invoice must never be edited or overwritten directly**.

Directly modifying a historical invoice alters previously reported figures:
- **ATO / BAS:** Changes **G1 (Total Sales)** and **1A (GST on Sales)** for a period already lodged with the ATO.
- **Management & Year-End:** Breaks reconciliation against closed P&L, Balance Sheet, and Accounts Receivable ageing snapshots.
- **Auditors:** Violates audit trail integrity if historical revenue or tax documents change after sign-off.
- **Franchisees:** Alters historical commission bills and statements that have already been settled.

### The Golden Rule: **Immutable History + Current-Period Delta Posting**
To allow the team to fix mistakes (wrong rates, wrong quantities, missed services, or services not performed) **without** touching closed periods:
1. The **original invoice** remains **100% unchanged** in its original billing month.
2. Any financial correction is posted **only as the net difference (delta)** into the **current open accounting period** (Australia/Sydney date) via a **Tax Credit Note (Credit Memo)** and/or an **Adjustment Tax Invoice**.
3. **Franchisee commissions** and **future customer service rates** are adjusted cleanly in the current open period and moving forward.

---

## 2. How Each Scenario Is Handled Automatically

When a user edits a locked or sent invoice using the **Amend Invoice (Current Period)** workflow, the system compares the **Original Invoice** against the **Corrected Version** line by line and applies the appropriate Australian GST & accounting treatment:

| Scenario | Example | User Action in ProspectPlus | Document Generated (Current Open Period) | Effect on Closed Period | Effect on Customer & Franchisee |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A. Over-Billed (Net Decrease)** | Rate charged at \$15 instead of \$12; qty billed as 20 instead of 15; service not performed | **Raise Credit Memo** *(Finance/Debt Mgmt standalone credit, no future rate change)* **OR** **Request Invoice Amendment** *(if approval or future rate update needed)* | **Tax Credit Note (Credit Memo)** (`CM-...`) dated today in the open period | **\$0.00 change** (Original invoice untouched) | Reduces customer balance due (or creates unapplied credit if already paid). Issues a **Franchisee Bill Credit** in the open period. |
| **B. Under-Billed (Net Increase)** | Rate charged at \$10 instead of \$12; missed daily service or pickup line item | **Request Invoice Amendment** *(Required — Credit Memos cannot increase charges)* | **Adjustment Tax Invoice** (`Adjustment` type, linked to original invoice) dated today in the open period | **\$0.00 change** (Original invoice untouched) | Adds the missed charge + GST to customer AR in the current period. Issues a **Franchisee Commission Bill** in the open period. |
| **C. Mixed Changes (Some Up, Some Down)** | Wrong service billed (\$100 removed) and correct service added (\$130 added) | **Request Invoice Amendment** *(Required — splits reductions & additions)* | **Credit Memo** for the removed/over-billed lines (`-$100`) **+ Adjustment Tax Invoice** for the added/under-billed lines (`+$130`) | **\$0.00 change** (Original invoice untouched) | Preserves exact service-code revenue & GST reporting per item in NetSuite and ProspectPlus, with matching Franchisee Bill / Bill Credit. |
| **D. Future Rate Correction Only** | Historical invoice was correct or adjusted, and future months must use the new rate | **Request Invoice Amendment** *(with "Update moving forward" ticked)* **OR** update on Company profile | Updates `companies/{id}.services` (logged in **Invoice Rate Changes**) | **\$0.00 change** | Future monthly invoices automatically bill at the corrected rate. |
| **E. Settling Invoice with Existing Credit** | Customer already has an unapplied credit or overpayment on account | **Apply Existing Credit** *(Do NOT raise a new Credit Memo or Amendment)* | Allocates existing Credit Memo to open invoice | **\$0.00 change** | Reduces `Balance Due` on the open invoice with **no new GST/Revenue adjustment**. |

---

## 3. Roles & Responsibilities (Segregation of Duties)

To maintain strong internal financial controls for management and auditors, **proposing** an amendment is separated from **approving & posting** it:

| Role | What They Can Do | What They Cannot Do |
| :--- | :--- | :--- |
| **Operations / Account Managers / Debt Management / Customer Service** *(with invoicing access)* | • Open any locked or sent invoice<br>• Propose rate, quantity, or service line corrections<br>• Select a mandatory **Reason Code** and enter audit notes<br>• Submit the amendment request for Finance review | • Cannot post adjustments directly to the ledger or NetSuite<br>• Cannot unlock a closed billing period<br>• Cannot approve their own amendment requests |
| **Finance / Finance Manager / Admin / SuperAdmin** | • Review all pending requests in **Admin → Invoice Amendments**<br>• Inspect side-by-side **Original vs. Corrected vs. Delta** (including GST, BAS period, and Franchisee Commission impact)<br>• **Approve & Post to Current Period** or **Reject** with a reason | • Historical closed-period totals remain locked and protected by system guardrails |
| **Franchisees** | • View posted Credit Memos, Adjustment Invoices, and corresponding Commission Bill / Bill Credit adjustments on their statements | • Cannot edit closed-period invoices or approve amendments |

---

## 4. Amendment Eligibility, Time Limits & Cutoffs

### A. Direct Edit vs. Amend Invoice Cutoff
- **Direct Edit (Current Open Period):** Allowed **only** while the invoice's billing month is still open (before Finance locks the month or the auto-lock cutoff passes on the **10th of the following month**) and the invoice is not locked. *(Once an invoice is sent to a customer or Paid, teams should use **Amend Invoice** rather than direct edits so customer and ledger copies match.)*
- **Amend Invoice (Current-Period Adjustment):** Available as soon as the invoice's period is locked (or the invoice is locked/sent), posting only the delta into the current open period.

### B. Tiered Time-Window Rules (Governance & ATO Compliance)

| Invoice Age | Who Can Propose / Initiate | Accounting & Governance Rationale |
| :--- | :--- | :--- |
| **0 – 90 Days (Current BAS Quarter)** | **Operations, Account Managers, Debt Management, CS, Finance** | **Standard Amendment Window.** Routine billing corrections (wrong rate, missed pickup, wrong qty) are caught and adjusted within the same or next BAS quarter. |
| **91 Days – 12 Months (Same / Recent Financial Year)** | **Finance / Finance Manager / Admin only** | **Restricted Window.** Prevents silent adjustments to aged invoices (6–10 months old) without Finance Manager oversight of aged AR, bad debt provisions, and franchisee clawbacks. |
| **Prior Financial Year (> 12 Months / Post-Audit Sign-Off)** | **Finance Manager / CFO / SuperAdmin only** | **Prior-Year / Audit Gate.** Material adjustments to prior financial years may require specific P&L disclosure or a manual NetSuite journal rather than a self-service amendment. |
| **> 4 Years (ATO Period of Review)** | **Blocked** | Under Australian tax law, the ATO general period of review for GST/BAS amendments is **4 years** from the date of assessment. |

### C. Status-Based Blocks (When Amendment Is Not Permitted)
Regardless of invoice age, **Amend Invoice** is blocked when:
1. The invoice status is **Voided / Cancelled**.
2. A **Pending Approval** amendment already exists on that invoice (prevents conflicting deltas).
3. Proposed reductions exceed the original/remaining billable amount on a line.

---

## 5. Raising a Credit Memo vs. Applying Credits vs. Amending an Invoice

Understanding the difference between **raising a credit**, **applying an existing credit**, and **amending an invoice** prevents duplicate GST adjustments and keeps customer AR accurate:

| Action | When to Use | Accounting / GST Impact | Effect on Customer Balance & Invoice |
| :--- | :--- | :--- | :--- |
| **Raise Credit Memo** | Creating a **new** reduction on an invoice (e.g. duplicate charge, service not performed, goodwill credit) with **no** rate/line additions and **no** moving-forward rate change. | Reduces Revenue and **GST (`1A`)** in the **current open period**. | • If original invoice is **Open / Partial**: Credit is **applied directly** to that invoice, reducing `Balance Due`.<br>• If original invoice is **Already Paid**: Creates an **Unapplied Customer Credit** on the account. |
| **Apply Existing Credit** | The customer **already has** an unapplied Credit Memo or overpayment on their account, and Finance/Debt Management is allocating it to pay down an open invoice. | **No new Revenue or GST impact** (GST was already adjusted when the Credit Memo was raised). | Reduces `Balance Due` on the target open invoice and consumes the unapplied credit balance (or issue a bank refund in NetSuite if the customer is closed). |
| **Amend Invoice (Current Period)** | Correcting an invoice where **rates increased/decreased**, **quantities changed**, **services were missed or swapped**, **future service rates** need updating, or **Operations/AMs** are requesting a correction requiring **Finance approval**. | Posts **only the net delta** in the **current open period** as a Credit Memo (for reductions), Adjustment Tax Invoice (for increases), or both. | Protects the closed original invoice, syncs Credit Memo / Adjustment Invoice to NetSuite, adjusts Franchisee Commission, and optionally updates future rates. |

### Key Rule for Paid Invoices
If a customer has **already paid** the original invoice in full and is owed a reduction:
1. Raising a Credit Memo (or approving a credit-producing Amendment) **does not** alter the prior bank deposit or closed-period cash receipt.
2. Instead, the credit sits as an **Unapplied Credit** on the customer's AR account, which Finance then **applies to the customer's next open invoice** (or refunds via EFT if the account is cancelled).

---

## 6. Step-by-Step Process in ProspectPlus

### Step 1: Proposing an Amendment (Proposer / Operations / Debt Management / Account Manager)
1. **Locate the Invoice:** Open the customer's invoice record (`/companies/[id]/invoices/[invoiceId]`).
2. **Start the Amendment:** Because the invoice is in a locked/reported period, click **Amend Invoice (Current Period)**. *(Direct editing of the historical invoice is disabled.)*
3. **Make the Corrections in the Working Copy:**
   - **Fix a Rate:** Update the unit rate on the relevant service line.
   - **Fix a Quantity:** Update the quantity on the relevant service line.
   - **Add a Missed Service:** Click **Add Service Line**, select the service from the catalog, and enter quantity and rate.
   - **Remove a Wrongly Billed Service:** Remove the line (or set quantity to `0`).
   - *(Fuel Surcharge and Account Administration Fee recalculate automatically based on the corrected lines.)*
4. **Review the Live Accounting Impact Preview:**
   - **Closed Period (`YYYY-MM`):** Confirms `$0.00 change (Immutable — BAS & Audit Safe)`.
   - **Current Open Period (`YYYY-MM`):** Shows the exact Credit Note and/or Adjustment Invoice amount (Ex GST, GST, and Inc GST) that will be posted.
5. **Complete Governance Details:**
   - Select a **Reason Code** (`Rate Correction`, `Quantity Correction`, `Missed Service`, `Service Not Performed`, `Duplicate Charge`, `Customer Dispute`, or `Other`).
   - Enter clear **Audit Notes** explaining why the correction is required (e.g., *"Customer agreed rate of $12.00 per signed quote; billed $15.00 in error"*).
   - *(Optional)* Tick **Update customer service rates moving forward** if future monthly invoices should also adopt the corrected rate.
   - *(Optional)* Tick **Notify customer upon approval** to email the resulting Tax Credit Note or Adjustment Tax Invoice to the customer once Finance approves.
6. **Submit:** Click **Submit Amendment for Finance Approval**. The request enters `Pending Approval`, and an audit note is recorded on the invoice's Activity Timeline.

---

### Step 2: Reviewing & Posting (Finance / Finance Manager / Admin)
1. **Open the Approval Queue:** Navigate to **Admin → Invoice Amendments** (`/admin/invoice-amendments`).
2. **Filter & Select:** Filter by status (`Pending Approval`), Franchisee, or search by Customer / Invoice Number.
3. **Inspect the Side-by-Side Diff:** Open the request to review:
   - **Original Lines vs. Proposed Lines** (highlighted line-by-line changes)
   - **Reason Code, Audit Notes & Proposer Identity**
   - **BAS / GST Impact:** Confirms the adjustment posts into the **current open BAS period**
   - **Franchisee Commission Impact:** Shows the exact Bill or Bill Credit adjustment
   - **Moving-Forward Rate Flag:** Whether `companies/{id}.services` will be updated for future months
4. **Decide:**
   - **Approve & Post to Current Period:** Posts the adjustment immediately.
   - **Reject:** Returns the request without posting; requires a rejection reason (logged on the original invoice).

---

### Step 3: Automated System Actions Upon Approval
The moment Finance clicks **Approve & Post to Current Period**, ProspectPlus executes the following atomically:
1. **Original Invoice Protected:** The original invoice's line items, subtotal, GST, and `billingMonth` remain untouched. A badge/link (**Amendments & Adjustments**) is attached for full traceability.
2. **Current-Period Documents Created & Synced:**
   - **If reductions exist:** Creates a **Credit Memo** dated today in the open period, syncs to **NetSuite**, updates the original invoice's `creditedAmount` / `amountRemaining` (or holds as unapplied credit if already `Paid`), and posts the Credit Memo GL journal entry.
   - **If increases exist:** Creates an **Adjustment Tax Invoice** dated today in the open period (linked to `adjustedFromInvoiceId`), syncs to **NetSuite**, and posts the AR & Revenue/GST entries.
3. **Franchisee Commission Adjusted:** Creates the matching **Franchisee Bill** or **Franchisee Bill Credit** in the current open period so commission payouts stay accurate without touching prior months.
4. **Future Rates & Rate-Change Audit:** If **Update moving forward** was selected, updates `companies/{id}.services` for future billing runs and logs an entry in **Invoice Rate Changes** (`/admin/invoice-rate-changes`).
5. **Customer Communication (if selected):** Sends a branded MailPlus email with the Tax Credit Note or Adjustment Tax Invoice referencing the original invoice number.
6. **Immutable Audit Trail:** Logs who proposed, who approved, what changed, and links to all generated document IDs on both the original invoice and company activity timelines.

---

## 7. Audit & BAS Reconciliation Summary

For **ATO BAS reviews**, **Management Month-End**, and **External Auditors**:
- **Closed Period Tie-Out:** Sum of invoices in any locked month (`YYYY-MM`) **never changes** after close.
- **Current Period Tie-Out:** All post-close corrections appear cleanly as dated **Credit Memos** and **Adjustment Tax Invoices** in the month they were approved, with `adjustedFromInvoiceId` / `appliedToInvoiceId` cross-references.
- **Full Traceability:** Every adjustment carries:
  - Proposer name, role, timestamp, reason code, and notes
  - Finance approver name, role, and timestamp
  - Exact before/after line-item diff
  - NetSuite document IDs and Franchisee Bill / Bill Credit references
