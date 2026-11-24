# Other Accounts & Invoice Enquiries — Finance Team SOP

**MailPlus Australia** • Standard Operating Procedure for Non-Fuel Invoice Enquiries

| Document Control | Details |
| :--- | :--- |
| **Last Updated** | 24 November 2026 |
| **Audience** | Finance / Accounts Team |
| **System Workspace** | `ProspectPlus -> Accounts Enquiries`, `Invoices & Credits` & `Accounts Enquiries Report` |
| **First Reply SLA** | **< 4 working days** (Mon–Fri) from 1st Customer Contact to Accounts Reply |
| **Type Management** | Restricted strictly to **Admins & Finance Managers** |
| **Enquiry Deletion** | Restricted strictly to **Admins & SuperAdmins** |

> **Scope of This Guide:** This SOP covers all invoice and billing enquiries other than Fuel Surcharge — including missed service credits, extra bag/ad-hoc charges, rate queries, $9.00 admin fees, invoice copies/PO numbers, duplicate/post-cancellation billing, short-pays, and payment arrangements.

---

## 1. Enquiry Types & Default Routing

You may select one or multiple Enquiry Type(s) when logging an enquiry. The system routes each enquiry automatically:

| Enquiry Type | Default Track | Required Finance Action |
| :--- | :--- | :--- |
| **Account Admin Fee ($9.00)** | Accounts (Finance) | Explain fee structure or issue one-off credit if waived. |
| **Invoice Copy / PO# / Billing Details** | Accounts (Finance) | Attach updated invoice PDF / add PO# in NetSuite and email customer. |
| **Payment Terms / Arrangement** | Accounts (Finance) | Confirm payment schedule or escalate to CS if retention risk exists. |
| **Billed After Cancellation / Duplicate** | Accounts (Finance) | Verify cancellation date, issue credit note, record One-Off Credit ($). |
| **General Invoicing Question / Other** | Accounts (Finance) | Investigate NetSuite invoice lines, reply with attachments, and close. |
| **Missed Service / Credit Request** | Franchisee Chase | Chase assigned Franchisee to verify missed pickup before issuing credit. |
| **Extra Bag / Package / Ad-hoc Charge** | Franchisee Chase | Chase Franchisee for manifest/POD confirmation; share proof with customer. |
| **Service Rate / Pricing Query** | Franchisee Chase | Confirm agreed rate with Franchisee / Account Manager; adjust if needed. |
| **Short-Pay / Partial Payment** | CS / Sarah Escalation | Routes to CS for retention/terms alignment while Finance tracks balance. |
| **Multiple Types (e.g. Missed Service + Short-Pay)** | Parallel Dual-Track | **Shared Ownership:** Finance runs Franchisee Chase while CS runs Retention concurrently. |

---

## 2. Detail Drawer Navigation & Smart Default Tabs

The Enquiry Detail Drawer organizes actions into three workflow-aligned tabs and automatically selects the best starting tab:

- **Tab 1 — Email Customer** *(Default for Initial / Open Enquiries)*: Compose and preview customer emails using the shared template compiler and **live iframe preview** (supporting `{{Invoice.Month}}` and `{{CurrentUser.*}}` placeholders), Company Contact Chips (including `customerEmail` and `accountsEmail` from company records), CC recipients, and multi-file attachments.
- **Tab 2 — Escalate / Follow-up** *(Default for Active CS / Franchisee Tracks)*: Renamed from *Franchisee & CS*. Automatically opens when status is `franchisee_followup`, `sarah_followup`, or `sarah_cancellation_risk`, and displays an amber active-track indicator dot whenever a Franchisee or CS follow-up track is active.
- **Tab 3 — Close & Resolve** *(Final Tab)*: Record final outcome (`Saved`, `Saved — Service Change`, `Service Change Completed`, `Closed (No Change)`, or `Cancelled`) and optionally send a customizable **Customer Resolution Email** at the same time.

---

## 3. Step-by-Step Finance Handling Process

### Step 1: Log the Enquiry
1. Click **+ Log Enquiry** in **Accounts Enquiries** (or log directly from **Debt Management**).
2. Search and select the Customer. Confirm NetSuite ID, Franchisee, Contact Person, Email (including Company `customerEmail` / `accountsEmail` chips), Phone, and AVE Inv Value (Ex Fuel & GST).
3. Select Channel (**Phone** or **Email**) and select all applicable Enquiry Type(s). *(Fuel surcharge rate panels are automatically hidden when Fuel Surcharge is not selected.)*
4. Enter Invoice #, Date of 1st Customer Contact, and concise notes in **Next Step / Comments**.

### Step 2: Respond to Customer (SLA < 4 Working Days)
1. Open the enquiry (opens on **Tab 1: Email Customer** by default).
2. Select recipient via Company Contact Chips, add any CC recipients, write your response or select a template with **live iframe preview**, and attach supporting files (invoice PDFs, credit notes, PODs, statements) using the multi-file **Attachments** uploader.
3. Sending the first email automatically stamps **Date Accounts Replied** and calculates **Working Days to Reply (Mon–Fri)**. Keep this under 4 working days to avoid amber SLA flags.

### Step 3: Franchisee Chase Workflow (Missed Service, Extra Charges, Rate Queries)
1. Open **Tab 2: Escalate / Follow-up -> Franchisee Chase**.
2. Click **Chase Franchisee** to email the assigned franchisee for verification (missed pickup confirmation, extra bag POD, or rate check).
3. Each chase increments **Franchisee Chase Count**, stamps **Last Chased Date**, and moves the enquiry to the **Franchisee Follow-up** queue tab (marked by an amber indicator dot on Tab 2).
4. Once the franchisee responds, log the **Franchisee Outcome** (e.g., `Credit Approved`, `Charge Confirmed Valid`, `Rate Adjusted`) and update the customer.

### Step 4: Parallel Dual-Track Handling (Shared CS + Finance Ownership)
- When both a **Finance / Franchisee Track** and a **CS / Sarah Track** are active, both teams work concurrently without overwriting each other's notes or status.
- Finance resolves its billing/franchisee verification track independently while Sarah resolves the customer retention/terms track.

### Step 5: Issuing Credit Memos & Recording Adjustments
1. When a credit is approved (e.g., missed service, duplicate/post-cancellation billing, or admin fee waiver), raise the credit note via **Raise Credit Memo** or the **Invoices & Credits Workbench**.
2. If the linked invoice includes a fuel surcharge line, the **Fuel Surcharge Rate** card automatically resolves the historical surcharge rate for that invoice and allows a credit-only override (**Custom Rate (This Credit Only)**) if needed.
3. Open **Edit Enquiry** (or **Tab 3: Close & Resolve**) to record financial resolution figures:
   - **One-Off Credit / Adjustment Issued ($):** Record total credit issued for missed services, admin fee waivers, or duplicate/post-cancellation billing.
   - **Other Price / Service Reduction ($/mo):** Record any recurring monthly reduction if service pricing changed.
   - **Date Invoice Paid:** Auto-synced when the linked invoice is marked Paid (or enter manually).
   - **Email Link, PP PIC & Next Step / Comments:** Ensure the audit trail is complete for reporting.
4. Close the enquiry in **Tab 3: Close & Resolve** as `Saved`, `Saved — Service Change`, `Service Change Completed`, `Closed (No Change)` (requires mandatory resolution notes; clears parallel ownership; excluded from saved counts in weekly metrics), or `Cancelled` (using the inline confirmation guard). You may optionally send a customizable **Customer Resolution Email** (with attachments) when closing.

---

## 4. Reporting & Permissions

- **Other Invoice Enquiries Report:** Go to **Accounts Enquiries Report -> Other Invoice Enquiries** tab to track One-Off Credits Issued, Recurring Reductions, Franchisee Chases, Shared CS + Finance cases, Working Days SLA, and Date Invoice Paid.
- **Excel CSV Export:** Click **Export Excel CSV** to download the full master spreadsheet scoped to your active filters.
- **Manage Enquiry Types:** Adding, renaming, or toggling invoice enquiry types is restricted strictly to **Admins and Finance Managers**.
- **Delete Enquiry:** Deleting an enquiry is restricted strictly to **Admins and SuperAdmins** via the header Delete button and confirmation dialog.
