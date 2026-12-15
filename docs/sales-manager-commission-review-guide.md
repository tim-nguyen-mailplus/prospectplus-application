# Sales Manager Guide: Signed Customer Commission Approval & AM Attribution

**Applies to:** Sales Manager, Admin, Finance Manager  
**Pages Used:**
- **Revenue Analysis** (`/revenue-analysis`)
- **Sales Commissions** (`/sales-commission`)

---

## 1. Overview: How the Commission Workflow Works

Signed customers move through a clear **2-stage sign-off** before commissions are paid out:

1. **Stage 1 — Sales Manager Review (`Revenue Analysis`):**
   - You review newly signed customers, confirm who the **Account Manager (AM)** is (or update it if incorrect), and mark whether the customer was **AM Signed** (eligible for AM commission) or created by **Head Office** (no AM commission).
2. **Stage 2 — Finance Manager Verification (`Sales Commissions`):**
   - Customers marked **AM Signed** and **AM Confirmed** appear on the **Sales Commissions** page with an **`SM Confirmed`** badge.
   - Customers marked **Head Office** are automatically excluded from AM commission calculations.
   - The **Finance Manager** then checks generated invoices (1st invoice timing, 1–3 month invoicing window, and MRR match) and marks each record as **Approve**, **Hold**, or **Ineligible**.

---

## 2. Reviewing & Approving Signed Customers on Revenue Analysis

Go to **Reports → Revenue Analysis** (`/revenue-analysis`) and scroll to **Signed Revenue & Customers Analysis → List of Signed Leads & Customers**.

### A. Understanding the Account Manager Column
- By default, the **Account Manager** column shows **the AM who sent out the SCF** (tagged `SCF`), rather than just the AM linked to the company profile.
- If no valid SCF author exists, it falls back to the signed-up AM (`Signed Up`) or the company profile's assigned AM (`Profile`).
- If the SCF/effective AM differs from the AM on the company profile, an amber **`Profile AM: <Name>`** note appears underneath, and the customer is counted in the **`AM Mismatch`** filter pill.

### B. Confirming or Updating an Account Manager (Single Customer)
1. **If the displayed AM is correct:** Click **Confirm** under the AM's name. A green **`Confirmed`** badge will appear with your name and timestamp.
2. **If the displayed AM is wrong:**
   - Click **Edit AM**.
   - Search and select the correct Account Manager from the alphabetical dropdown.
   - Leave **"Also update Company Profile AM"** ticked if you want the customer's main profile (`accountManagerAssigned`) updated at the same time.
   - Click **Save AM**. This locks the AM (tagged **`SM Updated`**) and marks it **`Confirmed`**.

> **Tip:** You can also click **Edit AM** inside the **List of Lost Leads & Churned Accounts** table if you need to correct AM attribution on lost opportunities for accurate reporting.

### C. Marking AM Signed vs. Head Office
In the **Commission** column for each signed customer:
- Click **AM Signed** if an Account Manager signed up the customer and should receive commission.
- Click **Head Office** if the customer was created by Head Office / non-commissionable staff and should **not** earn AM commission.

### D. Using Bulk Select (Fastest for Weekly/Monthly Sign-Off)
1. Use the checkboxes on the left of the **List of Signed Leads & Customers** table (or the top-left checkbox to select all visible rows).
2. A bulk action bar will appear showing the selected count and total MRR, with one-click actions:
   - **Mark AM Signed** — marks all selected customers as AM commission eligible.
   - **Mark Head Office** — marks all selected customers as Head Office (excluded from AM commission).
   - **Confirm Shown AM** — confirms the currently displayed AM for all selected customers in one click.
   - **Assign AM → Apply AM** — reassigns all selected customers to a chosen AM (with optional **Profile AM** sync).

### E. Quick Filter Pills
Use the filter pills at the top-right of the table to focus your review:
- **All** — all signed customers in the selected date range
- **AM Commission** — marked `AM Signed` (shows count & total MRR)
- **Head Office** — marked `Head Office` (shows count & total MRR)
- **Unreviewed** — not yet marked as `AM Signed` or `Head Office`
- **AM Mismatch** — where the SCF/effective AM differs from the Company Profile AM

---

## 3. How It Flows into the Sales Commissions Page

Once you mark a customer **AM Signed** and confirm/update their **Account Manager**:
1. **Head Office exclusions:** Any customer marked **Head Office** is automatically excluded from the **Sales Commissions** page (`/sales-commission`).
2. **`SM Confirmed` status:** Any **AM Signed** customer with a confirmed AM displays a green **`SM Confirmed`** badge in the **SM & Finance Sign-Off** column on `/sales-commission` (and appears under the **SM Confirmed** quick-tab).
3. **Locked AM owner:** The AM you confirmed or updated flows directly into **Commission Owner** on the Sales Commissions page so Finance sees the exact AM who earned the commission.
4. **Finance Manager Final Sign-Off:**
   - The Finance Manager filters to **SM Confirmed** / **Pending Finance**, checks the **1st Invoice & 1–3 Mo Rule** column (confirming invoices have been generated and match MRR), and clicks **Approve**, **Hold**, or **Ineligible** (single or bulk).
   - Exported CSVs from **Sales Commissions** include **Sales Manager Status**, **SM Confirmed By**, **Finance Commission Status**, **Finance Confirmed By**, and **Finance Notes**.
