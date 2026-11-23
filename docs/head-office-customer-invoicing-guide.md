# MailPlus Head Office Customer Invoicing — Admin & Finance Guide

- **Target Audience:** Head Office Administrators, Super Admins, Finance Team, Finance Managers, and Debt Management
- **Primary Portal Routes:**
  - **Customer Invoicing Hub:** `/admin/customer-invoicing` (Sidebar → *Finance & Accounting* → **Customer Invoicing**)
  - **Invoicing Completion Tracker:** `/admin/invoicing-completion` (Sidebar → *Finance & Accounting* → **Invoicing Completion**)
  - **Invoices & Credits Workbench:** `/admin/invoices` (Sidebar → *Finance & Accounting* → **Invoices & Credits**)
  - **Invoicing Catalog & Bulk Tools:** `/admin/services`, `/admin/products`, `/admin/surcharges-fees`, `/admin/non-customer-items`, and `/admin/data`

---

## Overview & Role Permissions

Head Office users manage, monitor, and reconcile customer invoicing across **all territories** in ProspectPlus and NetSuite. Access is governed by role permissions:

| Portal Page | Route | Allowed Roles | Primary Purpose |
| :--- | :--- | :--- | :--- |
| **Customer Invoicing** | `/admin/customer-invoicing` | Admin, Super Admin, Finance, Finance Manager, Debt Management | View/manage any territory's invoicing queue, create/edit unlocked invoices, send completion reminders |
| **Invoicing Completion** | `/admin/invoicing-completion` | Admin, Super Admin, Finance, Finance Manager | Track monthly completion rates across all active franchisees, inspect reconciliation details, export CSV |
| **Invoices & Credits** | `/admin/invoices` | Admin, Super Admin, Finance, Finance Manager, Debt Management | Search all customer invoices across territories, inspect AR balances, raise NetSuite Credit Memos |
| **Invoicing Catalog** | `/admin/services`, `/admin/products`, `/admin/surcharges-fees`, `/admin/non-customer-items` | Admin, Super Admin, Finance, Finance Manager *(via `invoicingCatalog`)* | Maintain NetSuite-mapped services, products, surcharges, and non-customer items |

---

## End-to-End Monthly Head Office Workflow

```
1. Monitor Franchisee Progress (/admin/invoicing-completion & /admin/customer-invoicing)
        │
        ├─► Send Reminders to Pending Franchisees (Email + In-App Notification)
        │
        ▼
2. Franchisees Complete & Lock Their Month
        │
        ├─► Accounts receives wrap-up email (accounts@mailplus.com.au)
        ├─► IT receives missing-company requests (mailplusit@mailplus.com.au)
        ├─► Territory invoices for that billing month are LOCKED (isLocked: true)
        │
        ▼
3. Audit Reconciliations & Follow-Ups (/admin/invoicing-completion)
        │
        ├─► Review Accounts Assistance, Sales Follow-Up, No Services, and Cancellations
        ├─► Export monthly completion CSV for finance reporting
        │
        ▼
4. Manage Invoices & Issue Credit Memos (/admin/invoices)
        │
        └─► Search Open/Partial/Paid invoices and raise NetSuite Credit Memos
```

---

## 1. Monitoring Monthly Completion (`/admin/invoicing-completion`)

The **Monthly Invoicing Completion** dashboard is Finance and Admin's central control tower for tracking franchisee sign-off each billing month.

### KPI Summary Strip
- **Completed Franchisees:** Count of completed territories out of total active franchisees (`X / Y active`).
- **Completion Rate:** Overall percentage complete with a progress bar and remaining `pending` count.
- **Customers Invoiced:** Total customers invoiced vs. total signed customers network-wide.
- **Total Invoiced (Inc GST):** Aggregate AUD value invoiced for the selected billing month.

### Staged Filters & CSV Export
1. Use the filter toolbar to select **Billing Month** (last 14 months), **Status** (`Completed`, `Pending`, or `All Franchisees`), **Franchisee** (alphabetically sorted & searchable), or **Search** by territory/ID/state.
2. Click **Apply Filters** (or press `Enter` in the search box) to update the table.
3. Click **Export CSV** in the top-right to download `franchisee-invoicing-completion-YYYY-MM.csv` for the currently filtered view.

### Inspecting a Franchisee's Reconciliation Drawer
Click any franchisee row to open the **Completion Detail Drawer**:
- **Status & Lock Badges:** Shows `Completed` or `Pending` along with a `Locked` badge once the month is finalized.
- **Metrics Strip:** Customers Invoiced (`X / Y`), Total Invoiced (AUD), and Reconciled count.
- **Completion Audit Trail:** Displays who submitted the completion (`Submitted By`), timestamp (`Completed At`), and email—or, if pending, shows how many reminders have been sent and when the last reminder went out.
- **Uninvoiced Customer Reconciliations:** Grouped into clear action buckets:
  1. **Accounts Assistance Requested** *(amber)* — Accounts team action required.
  2. **Sales Follow-Up (Service Not Started)** *(sky)* — Assigned Sales Rep details shown for follow-up.
  3. **No Services This Month** *(slate)* — Ad-hoc or paused customers with no billable pickups.
  4. **Cancelled Customers** *(red)* — Linked to formal Cancellation Requests in CS Requests.
- **Open Customer Invoicing:** Jumps directly to `/admin/customer-invoicing?month=YYYY-MM&franchisee=...` for that territory.

---

## 2. Territory Management & Reminders (`/admin/customer-invoicing`)

Head Office users can access the **Customer Invoicing** page in two ways:
- **Specific Territory Mode:** Select a franchisee from the header territory switcher (or arrive via a deep link `?month=...&franchisee=...`). You can view that territory's queue, create invoices on their behalf, or edit **unlocked** invoices.
- **All Territories Mode:** View network-wide invoicing progress and use the **Admin Franchisee Tracker** to:
  - Identify territories that are **Pending** or **Ready but Unmarked** (have invoiced customers but haven't clicked *Complete Invoicing*).
  - Click **Remind** on a single territory, or **Bulk Remind All Pending** to send both an email and an in-app notification to pending franchisees.

### Month Locking Rules
- When a franchisee (or Admin) submits **Complete Invoicing** for a territory and billing month, **all invoices for that territory and billing month are locked** (`isLocked: true`).
- Locked invoices cannot be edited or re-submitted from the Customer Invoicing workbench.
- If a billing error is discovered after a month is locked, do **not** edit the invoice—instead, issue a **Credit Memo** from the **Invoices & Credits** workbench (`/admin/invoices`).

### Missing Company Requests (IT Escalation)
- When franchisees report missing companies in the **Complete Monthly Invoicing** dialog, clicking **Send to IT** emails `mailplusit@mailplus.com.au` and logs the submission in `missing_company_it_notifications`.
- Once IT creates/assigns the company in ProspectPlus/NetSuite, the franchisee (or Head Office) can invoice it.

---

## 3. Invoices & Credits Workbench (`/admin/invoices`)

The **Invoices & Credits** page is Head Office's ledger for searching all customer invoices across every territory and raising NetSuite Credit Memos.

### Summary KPIs
- **Total Invoices** (matching current filters)
- **Open / Partial** count
- **Credited** count
- **Total Invoiced (Inc GST)**
- **Total Credited (Inc GST)**
- **Total Balance Due** (remaining Accounts Receivable)

### Searching & Filtering Invoices
1. **Search Invoices** *(shortcut `/` to focus)*: Search by Invoice #, Customer Name, Account #, or NetSuite Internal ID.
2. **Franchisee:** Searchable, alphabetically sorted territory dropdown.
3. **Status:** Defaults to `Open`. Options: `Open`, `Partial`, `Credited`, `Paid`, `Voided`, `All Statuses`.
4. **Date Range:** `All Time (Default)`, `Last 60 Days`, `This Billing Month`, `Last Billing Month`, `Last 90 Days`, or `Custom Date Range` (From/To date pickers).
5. Click **Apply Filters** (or press `Enter`) to execute the query. Columns in the ledger table can be sorted ascending/descending.

### Raising a NetSuite Credit Memo
1. Click any invoice row in the table to open the **Credit Memo Drawer**.
2. Review the invoice header (Invoice #, Status badge, Customer, Territory, NetSuite ID `#...`, and direct link to the Customer Profile).
3. **Select & Adjust Line Items:**
   - For uncredited `Open` invoices, line items are pre-selected automatically.
   - Adjust **Qty** or **Rate** per line for partial credits, or uncheck lines you do not want to credit.
   - *(Note: Invoices with status `Credited` or `Voided` are locked and cannot be credited further.)*
4. **Add Reason / Memo:** Pick a quick reason chip (*Service not performed*, *Billing rate adjustment*, *Duplicate charge*, *Customer goodwill credit*) or enter a custom memo.
5. **Validation & Safeguards:**
   - The drawer prevents duplicate NetSuite item IDs in a single credit memo.
   - If the credit total exceeds the remaining creditable balance (`Total Inc GST - Already Credited`), an explicit over-credit warning/override check is enforced.
6. **Two-Step Confirmation & NetSuite Sync:**
   - Click **Review Credit Memo**, verify the ex-GST, GST, and inc-GST totals, and click **Confirm & Create Credit Memo**.
   - ProspectPlus creates the Credit Memo in NetSuite (`/api/credit-memos/create`) and immediately updates the invoice's `creditedAmount`, `balanceDue`, and `status` in Firestore.

---

## 4. Invoicing Catalog & Bulk Data Tools

### Invoicing Catalog
Finance and Admin users with `invoicingCatalog` permission manage the master items available during invoicing:
- **Invoicing Services** (`/admin/services`) — Regular scheduled services (e.g., *AMPO*, *PMPO*, *D2D*, *BNK*) and NetSuite item mappings.
- **Invoicing Products** (`/admin/products`) — MP Products catalog and pricing plans.
- **Surcharges & Fees** (`/admin/surcharges-fees`) — Monthly Fuel Surcharge rates and Account Admin Fees.
- **Non-Customer Items** (`/admin/non-customer-items`) — Internal/non-customer billing items.

### Bulk Import & Export (`/admin/data`)
Under **Admin Data Management** (`/admin/data`), Admins can:
- **Bulk Export Invoices** — Export invoice records to CSV.
- **Bulk Import Invoices** — Import historical or external invoice records via CSV.
- **Bulk Import Invoice Templates** — Batch-upload recurring customer service templates via CSV so franchisees have pre-populated line items.
