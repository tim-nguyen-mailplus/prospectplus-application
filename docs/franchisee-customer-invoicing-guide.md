# MailPlus Franchisee Customer Invoicing — Standard Operating Procedure & User Guide

- **Word Document (`.docx`):** `docs/ProspectPlus_Franchisee_Customer_Invoicing_Guide.docx`
- **Target Audience:** MailPlus Franchisees, Territory Partners & Franchise Operations Support
- **Portal Route:** `/admin/customer-invoicing` (Left Navigation Sidebar → **Customer Invoicing**)

---

## Overview: The 6-Step Monthly Invoicing Process

| Stage | Process Step | What You Need to Do |
| :--- | :--- | :--- |
| **Step 1** | **Open Customer Invoicing Hub** | Navigate to **Customer Invoicing**, verify the active **Billing Month**, and review your territory KPIs (*Signed Customers*, *Needs Invoicing*, *Invoiced*). |
| **Step 2** | **Launch Your Customer Queue** | Click **Start / Continue Invoicing Queue** (or **+ Create Invoice** on a row) and use the Top Queue Switcher or **Auto-Next** to move through your customer list. |
| **Step 3** | **Verify Customer & Billing Details** | Check **Customer PO#**, **Location/Dept**, and **Billing Address**. Select a saved company branch/PO Box address or click **Edit Fields** to override. |
| **Step 4** | **Configure Services, Schedule & Fees** | Use your **Saved Customer Template** or add **Services / Extras**. Select weekday schedules (`M T W T F`); state public holidays are automatically deducted. |
| **Step 5** | **Preview Tax Invoice & Submit** | Review the live **NetSuite Tax Invoice Preview** on the right and click **Submit Invoice**. Submitted invoices are immediately locked for the month. |
| **Step 6** | **Complete Month & Reconcile** | Click **Complete Invoicing for [Month]**, mark any uninvoiced customers as **No Services for Month** or **Need to Cancel**, and click **Confirm & Notify Accounts**. |

---

## Step 1: Accessing the Customer Invoicing Hub & Selecting Your Billing Period

![Step 1: Franchisee Customer Invoicing Hub](images/franchisee_invoicing_step1_hub.png)

1. **`[1]` Customer Invoicing Menu Item:** Click **Customer Invoicing** in the left-hand navigation sidebar under your Franchise Workspace.
2. **`[2]` Billing Month Switcher (First 2 Weeks Automatic Rule):**
   - If you log in between the **1st and 14th** of a month, ProspectPlus automatically selects the **previous month** (e.g., logging in 1–14 October defaults to *September 2026*).
   - From the **15th onward**, it defaults to the **current month**.
   - Use the `<` / `>` arrows or dropdown to switch to any billing period.
3. **`[3]` Start / Continue Invoicing Queue Button:** Opens the first uninvoiced customer in your territory so you can step sequentially through your pending customer queue.
4. **`[4]` Complete Invoicing for [Month] Button:** Once you have finished creating invoices for all active customers who received services during the month, click this yellow button to reconcile any remaining uninvoiced accounts and notify Accounts.
5. **`[5]` Interactive KPI Filter Cards:** Click **Needs Invoicing** (Amber) to filter down to pending customers, or click **Invoiced** (Green) to view completed invoices and your running monthly total.
6. **`[6]` Create Invoice / View Submitted Action Button:** Click **+ Create Invoice** on any customer row to open their Invoicing Workbench. Once submitted, the row turns green and changes to **View Submitted** with a lock badge.

---

## Step 2: Navigating Your Customer Queue in the Invoicing Workbench

![Step 2: Sticky Top Command Bar & Queue Switcher](images/franchisee_invoicing_step2_queue.png)

1. **`[1]` Return to Customer Invoicing Hub:** Click **← Customer Invoicing** at any time to return to your main territory table.
2. **`[2]` Customer Queue Dropdown & Progress Tracker:** Shows your current position (e.g., `3/28`). Click it to open the Queue Popover where you can filter by **All**, **Pending**, or **Done**, view your completion percentage, or search by customer name or ID.
3. **`[3]` Next Uninvoiced Button:** Skips over already-invoiced accounts and jumps directly to the next customer still awaiting an invoice for the month.
4. **`[4]` Auto-Next Toggle (`ON` / `OFF`):** Turn **Auto-Next** `ON` for hands-free progression—1.5 seconds after submitting an invoice, ProspectPlus automatically advances to your next uninvoiced customer.
   - **Keyboard Shortcuts:** `Alt + Left Arrow` (Previous Customer), `Alt + Right Arrow` (Next Customer), `Alt + N` (Jump to Next Uninvoiced Customer).

---

## Step 3: Verifying Customer Information, Address & Billing Period

![Step 3: Customer Information & Billing Period Cards](images/franchisee_invoicing_step3_customer_details.png)

1. **`[1]` Franchisee / Territory & Invoice Type (Locked):** Automatically populated and locked to your Franchisee ID and the **Service** invoice type.
2. **`[2]` Customer PO# & Location / Department (Editable):** Enter optional Purchase Order numbers (e.g., `PO-98421`), Location, or Department codes to appear on the customer's Tax Invoice.
3. **`[3]` Billing Address Selector & Custom Override:** Click **Select Company Address** to switch between saved Primary Billing, Head Office, PO Box, or Site/Branch addresses. Click **Edit Fields** to customize the Attention line, street, suburb, state, postcode, or ABN.
4. **`[4]` Billing Period, Invoice Date & Payment Terms:** Start Date, End Date, and Invoice Date are automatically defaulted and locked to the monthly billing cycle. Payment Terms (default *Net 15 Days*) automatically calculate the Payment Due Date.

---

## Step 4: Configuring Services, Weekday Schedules, Templates & Surcharges

![Step 4: Line Items Editor, Weekday Frequency, Holiday Deduction & Surcharges](images/franchisee_invoicing_step4_line_items.png)

1. **`[1]` + Add Service & + Add Extra Buttons:** Click **+ Add Service** to add recurring services (*AMPO*, *PMPO*, *D2D*, *BNK*) or **+ Add Extra** to add ad-hoc/ancillary charges (*Additional Pick Up*, *Extra Bags*, *Wait Time*).
2. **`[2]` Save / Update Customer Invoice Template:** Click **Save as Template** (or **Update Template**) to save a customer's recurring services, weekday schedule, rates, and fee preferences. Next month, the **Saved Customer Invoice Template Applied** banner will load everything automatically.
3. **`[3]` Interactive Weekday Schedule & Automatic Public Holiday Deduction:** Toggle the weekday buttons (**M**, **T**, **W**, **T**, **F**) or choose from **Presets** (*Daily Mon–Fri*, *3 Days Mon/Wed/Fri*, *2 Days Tue/Thu*). ProspectPlus automatically calculates the working days in the month and **deducts state public holidays** based on the customer's state (displaying a badge such as `⚡ -1 NSW holiday(s) deducted`).
4. **`[4]` Days / Qty, Rate (ex GST), GST Toggle & Memo:** Verify or override the Days/Qty, unit Rate (ex GST), GST Toggle (`10%` Taxable vs `Free`), and optional **+ Memo** line notes.
5. **`[5]` Account Administration Fee ($9.00 ex GST / $9.90 inc GST):** Included by default unless exempt in the company profile. *(Note: Invoices cannot be submitted with only an administration fee—at least one service or extra line item is required).*
6. **`[6]` Include Fuel Surcharge:** Tick **Include Fuel Surcharge** to apply the customer's profile fuel rate or the official MailPlus monthly fuel surcharge rate.

---

## Step 5: Live Tax Invoice Preview, Special Customers & Submitting to NetSuite

![Step 5: Live Tax Invoice Preview, Submit & Post-Submission Lock](images/franchisee_invoicing_step5_preview_submit.png)

1. **`[1]` Live Tax Invoice Preview:** Updates in real time on the right side of the screen, showing the Bill To address, Customer PO#, Terms, working day counts, GST breakdown, Subtotal (Ex GST), Total (Inc GST), and Direct Deposit remittance details.
2. **`[2]` Submit Invoice Button:** Click **Submit Invoice ($XXX.XX AUD)** to create the Tax Invoice live in NetSuite.
3. **`[3]` Post-Submission Read-Only Lock Banner:** Once submitted, NetSuite returns an official Invoice Document ID (e.g., `#INV-409281`) and permanently locks the customer's invoice for that billing period to prevent duplicate billing.
4. **`[4]` Special Customer Rule — Secure Cash Multi-Account Billing:** For **Secure Cash** parent accounts, **Section A** bills *Counter Banking* only to the Secure Cash Parent Account, while **Section B** automatically routes all other services, extras, Admin Fee, and Fuel Surcharge to the Linked End-Customer Account (**Submit 2 Invoices**).

---

## Step 6: Completing Monthly Invoicing & Reconciling Uninvoiced Customers

![Step 6: Complete Monthly Invoicing & Uninvoiced Reconciliation Dialog](images/franchisee_invoicing_step6_complete_month.png)

1. **`[1]` Bulk "Mark Unselected as No Services" Shortcut:** Assigns all remaining unselected uninvoiced accounts to *No Services for Month* in one click.
2. **`[2]` Option A — "No Services for Month" (Customer Remains Active):** Select this when an active customer had no billable activity during the month (e.g., ad-hoc account, holiday closure, seasonal pause) and add an optional note.
3. **`[3]` Option B — "Need to Cancel" (Raises Formal CS Cancellation Request):** Select this if the customer has permanently ceased service or closed their business. Enter the **Cancellation Reason**, **Effective Last Service Date**, and **Additional Notes**—this automatically creates a formal **Cancellation Request** in the **CS Requests** page for Customer Success to process.
4. **`[4]` Confirm & Notify Accounts Button:** Once all uninvoiced customers have a reason selected (`0 remaining`), click **Confirm & Notify Accounts** to dispatch your official monthly completion summary to `accounts@mailplus.com.au`.

