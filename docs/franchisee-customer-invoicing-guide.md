# MailPlus Franchisee Customer Invoicing — User Guide

- **Word Document (`.docx`):** [ProspectPlus_Franchisee_Customer_Invoicing_Guide.docx](ProspectPlus_Franchisee_Customer_Invoicing_Guide.docx) (also at [MailPlus_Franchisee_Customer_Invoicing_Guide.docx](../MailPlus_Franchisee_Customer_Invoicing_Guide.docx))
- **Who this guide is for:** MailPlus Franchisees & Territory Partners
- **Where to find it:** Open **Customer Invoicing** from the left menu (`/admin/customer-invoicing`)

---

## Step 1: Open Your Customer Invoicing Hub

![Customer Invoicing Hub](images/live_step1_hub.png)

1. **Customer Invoicing:** Select **Customer Invoicing** under **Finance & Accounting** in the left navigation menu to see all of your signed customers for the month.
2. **Billing Month:** From the **1st to the 14th** of the month, ProspectPlus opens **last month** by default so you can wrap up the prior period. From the **15th onward**, it opens the **current month**. You can use the `<` and `>` arrows in **Filter Signed Customers & Billing Status** anytime to switch months.
3. **Start Invoicing Queue:** Click **Start Invoicing Queue** to jump straight to your first customer who still needs an invoice and work through your list one by one. Clicking this—or clicking **+ Create Invoice** on any row—opens the invoice screen in a **new browser tab**, keeping your main list open in the background.
4. **Needs Invoicing Summary:** Click **Needs Invoicing** in the summary bar to filter your list down to customers who are still waiting on an invoice.
5. **+ Create Invoice:** Click **+ Create Invoice** next to any customer to open their invoice in a new tab. If a customer has a green **Template Saved** badge, your usual services, days, and rates will load automatically. *(Tip: If a customer already has an **MP Products** invoice for the month, you'll see an **MP Products** badge—you only need to raise an invoice if they also received courier or postal services.)*
6. **Complete Invoicing:** Once you've invoiced everyone who had services this month, click **Complete Invoicing for [Month]** to review your monthly numbers, account for any customers you didn't invoice, notify Accounts, and lock the month.

---

## Step 2: Create & Submit Your Customer Invoice

![Create Invoice Workbench](images/live_step2_create_invoice.png)

### Move Smoothly Through Your Customer List
- **Back to Customer Invoicing:** Click **← Customer Invoicing** in the top bar anytime to return to your main customer list.
- **Customer Switcher (`1 / 49`):** Quickly switch between customers in your list, or click **Next Uninvoiced** to skip past customers you've already invoiced.
- **Auto-Next (`ON` / `OFF`):** Turn **Auto-Next** `ON` if you want ProspectPlus to move on for you—1.5 seconds after you submit an invoice, it automatically opens the next customer in your queue.
  - **Keyboard Shortcuts:** `Alt + Left` (Previous customer), `Alt + Right` (Next customer), `Alt + N` (Next uninvoiced customer).

### Check Customer Details
- **Customer Name & Territory:** Your customer's name and territory are already filled in and locked for you.
- **Customer PO#:** If the customer has a purchase order number saved on their profile, it appears here automatically—or you can type one in if they need a PO on their invoice.

*Everything else—their billing address, the billing period, the invoice date, and payment terms—is set up and locked automatically, so you don't need to touch any of it.*

### Add Services, Pick Service Days & Save Templates
- **+ Add Service / + Add Extra:** Use the search box inside **+ Add Service** to find regular services (*AMPO*, *PMPO*, *D2D*, *BNK*), or **+ Add Extra** for one-off items (*Additional Pick Up*, *Extra Bags*, *Wait Time*).
- **Save as Template:** For your regular customers, click **Save as Template** (or **Update Template**) so their services, days, rates, and fee settings load in one click next month.
- **Weekday Schedule & Public Holidays:** Tap **M, T, W, T, F** (or choose a preset) to match the days you serviced the customer. ProspectPlus counts the working days in the month and **automatically deducts state public holidays**.
- **Days / Qty, Rate & Memo:** Adjust the number of days or quantity if needed, click any Rate (ex GST) to update it, or click `+ Memo` to add a note to that line.
- **Account Administration Fee & Fuel Surcharge:** Applied automatically based on the customer's profile settings and the current MailPlus monthly fuel surcharge rate. *(Every invoice needs at least one service or extra—you can't submit an invoice with only the Admin Fee.)*

### Preview the Tax Invoice & Submit
- **Live Tax Invoice Preview:** As you make changes on the left, the Tax Invoice preview on the right updates straight away so you can double-check everything before sending.
- **Submit Invoice:** When everything looks right, click **Submit Invoice ($XXX.XX AUD)** to send the invoice to NetSuite.
- **Saved & Submitted:** Once submitted, you'll see the official NetSuite invoice number (for example, `#INV-409281`). If you spot something you need to tweak before wrapping up the month, you can still click **View / Edit** from the hub—until you complete and lock the month in Step 3.

*(If NetSuite ever returns an error, you'll see a red banner at the top with **Copy Error**, **Screenshot**, and **Send Email** buttons so you can send the details straight to Support.)*

---

## Step 3: Wrap Up, Compare & Lock the Month

When you've finished invoicing your active customers, click **Complete Invoicing** to walk through a quick 2-step check before closing off the month:

### Step 1 of 2: Compare This Month Against Your 3-Month Average

![Complete Monthly Invoicing — Step 1: Rate Comparison](images/live_step3_complete_step1.png)

- Check your **Monthly Total Invoiced**, **Avg Rate / Customer**, and **Customers Invoiced** against your **past 3 months average**, along with the customer-by-customer table below, so you can spot any unusual jumps or drops before locking things in.
- When everything looks good, click **Next: Uninvoiced Customers**.

### Step 2 of 2: Account for Uninvoiced Customers & Lock the Month

![Complete Monthly Invoicing — Step 2: Uninvoiced Customers & Lock](images/live_step4_complete_step2.png)

1. **Missing a Customer?** If you serviced a customer this month who isn't showing in your list, expand **Can't find a customer in your list?**, type their name and any helpful details, and add them so Accounts can follow up.
2. **Quick Bulk Options:** If your remaining uninvoiced customers are ad-hoc accounts with no pickups this month (or only have an MP Products invoice), you can clear them in one click using **Mark MP Products as "No Services"** or **Mark Unselected as "No Services"**.
3. **Choose an Option for Each Remaining Customer:**
   - **No Services for Month:** The customer is still active, they just didn't have any billable pickups this month.
   - **Need to Cancel:** The customer has permanently stopped or closed—pick a reason and effective date, and ProspectPlus will raise a Cancellation Request for Customer Success.
   - *(Need to invoice someone you missed? Click **Invoice Now** on their row to open their invoice in a new tab.)*
4. **Confirm, Lock & Send:** Click **Confirm, Lock & Send** to email your monthly summary to `accounts@mailplus.com.au` and **lock all invoices for that month**. Once locked, invoices can't be edited or changed, and your hub will show **View Summary (Locked)**. *(If something needs to be adjusted after locking, just reach out to Head Office Finance to raise a Credit Memo.)*
