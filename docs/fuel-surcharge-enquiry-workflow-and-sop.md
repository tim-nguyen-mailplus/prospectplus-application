# Fuel Surcharge Enquiry — End-to-End Workflow & SOP

**MailPlus Australia** • Standard Operating Procedure for Finance (Accounts), Sarah (Customer Success) & IT

| Document Control | Details |
| :--- | :--- |
| **Last Updated** | 24 November 2026 |
| **Audience** | Finance / Accounts Team, Sarah (Customer Success) & MailPlus IT |
| **System Workspace** | `ProspectPlus -> Accounts Enquiries`, `CS Requests`, `Invoices & Credits` & `Accounts Enquiries Report` |
| **Standard Rate / Offer** | Current Rate: **32.8%** \| One-Time Accounts Offer: **22.8%** |
| **High-Value Threshold** | **$500+ Monthly Spend** (Auto-escalates Straight to Sarah) |
| **IT Rate Update Email** | `mailplusit@mailplus.com.au` (Automated on rate acceptance / CS retention save) |

> **Core Operating Principle:** Accounts makes one offer (**22.8%**), then Sarah owns every exception. Accounts handles initial explanation and at most one 22.8% retention offer for standard (<$500) accounts. Any customer with $500+/month spend, cancellation intent, competitor mention, or a declined 22.8% offer is owned by Sarah (Customer Success). Whenever a new fuel surcharge rate is agreed in Accounts Enquiries or CS Requests, ProspectPlus automatically notifies MailPlus IT to update the company profile.

---

## 1. Roles & Ownership Matrix

| Role | Primary Responsibilities | System Queue / Access |
| :--- | :--- | :--- |
| **Finance / Accounts Team** | Log inbound phone/email fuel surcharge enquiries; send initial explanation email; record full-rate agreements (32.8%) or Closed (No Change) outcomes; issue at most one 22.8% offer; escalate $500+ or cancellation-risk accounts to Sarah; apply historical/override surcharge rates on Credit Memos; record invoice payment dates. | `Finance Action` tab; `Log Enquiry`; `Email Customer`; `Escalate / Follow-up`; `Close & Resolve`. |
| **Sarah (Customer Success)** | Own all $500+ accounts and all escalated cancellation-risk / declined-offer enquiries; execute up to 3 follow-up attempts (Phone/Email); negotiate retention outcomes (32.8%, custom rate, or service change) in Accounts Enquiries or CS Requests; trigger automated IT rate-update email when saving a customer on a new fuel surcharge rate; process cancellations if unsaved. | `With CS / Sarah` tab; `Escalate / Follow-up` (`1/3` – `3/3` attempts); `CS Requests` Retention Flow. |
| **MailPlus IT (`mailplusit@mailplus.com.au`)** | Receive automated notification emails (CC'ing the confirming user) with a direct link to the ProspectPlus Company Profile whenever a new fuel surcharge rate is accepted via Accounts Enquiries or saved via CS Requests, and update the rate on the company profile. | Automated IT Notification Email + Direct Company Profile Link. |
| **Admin / Finance Manager / SuperAdmin** | Manage invoice enquiry types and default routing; perform Admin Overrides when needed; review weekly retention & 30-column Excel Master CSV reports; delete erroneous enquiries (Admin & SuperAdmin only). | `Manage Enquiry Types`; `Admin Override`; `Delete Enquiry`; `Reporting & Export Excel CSV`. |

---

## 2. Key Rates, Thresholds & SLAs

| Rule / Metric | Value | System Behaviour |
| :--- | :--- | :--- |
| **Current Fuel Surcharge Rate** | **32.8%** | Default rate on customer accounts. Retaining at 32.8% is a **Green** save. |
| **Standard One-Time Offer** | **22.8%** | Maximum single offer Accounts can send. Accepting 22.8% is a **Teal** save. |
| **Large Account Threshold** | **$500+ / month** | Auto-flags `Large account ($500+)` and triggers **Straight to Sarah** escalation on log. |
| **First Reply SLA** | **< 4 working days** | Mon–Fri business days from *Date of 1st Customer Contact* to *Date Accounts Replied*. Flagged amber at >= 4 days. |
| **Automated 72-Hour Reminder** | **72 hours (3 days)** | If an initial explanation or offer email receives no follow-up action within 72 hours, the system sends a 3-day reminder. |
| **CS Follow-Up Cadence** | **Up to 3 attempts (1/3 – 3/3)** | Sarah logs each Phone/Email attempt and outcome (`No Answer`, `Voicemail`, `Callback Requested`, `Accepted`, `Declined`). |

---

## 3. Detail Drawer Navigation & Smart Default Tabs

The Accounts Enquiry Detail Drawer orders its action tabs to match the natural resolution lifecycle, and automatically opens the most relevant tab based on the enquiry's current status:

- **Tab 1 — Email Customer** *(Default for New / Open Enquiries)*: Send initial explanation emails, 22.8% interactive offers, or campaign templates with **live iframe preview**, dynamic placeholders (`{{Invoice.Month}}`, `{{FuelSurcharge.Rate}}`, `{{CurrentUser.*}}`), Company Contact Chips (including `customerEmail` and `accountsEmail`), CC recipients, and multi-file attachments.
- **Tab 2 — Escalate / Follow-up** *(Default for Active CS / Franchisee Tracks)*: Renamed from *Franchisee & CS*. Automatically opens when status is `sarah_followup`, `franchisee_followup`, or `sarah_cancellation_risk`, and displays an amber active-track indicator dot whenever a CS or Franchisee follow-up track is active.
- **Tab 3 — Close & Resolve** *(Default when Offer Sent)*: Final resolution tab. Automatically opens when status is `offer_sent`. Supports closing at **Current Rate (32.8%)**, **New / Offered Rate**, or **Closed (No Change)** with an optional customizable customer resolution email.

---

## 4. End-to-End Workflow

### Step 1: Log the Enquiry (Finance / Accounts)
1. Open **Accounts Enquiries** and click **+ Log Enquiry** (or log directly from **Debt Management**).
2. Search and select the Customer. Confirm auto-populated NetSuite ID, Franchisee, Contact Person, Email (including Company `customerEmail` / `accountsEmail` chips), Phone, Monthly Spend, and AVE Inv Value (Ex Fuel & GST). Update the caller's phone number mid-call if missing.
3. Select Channel (**Phone** or **Email**), choose **Fuel Surcharge** under Enquiry Type(s), enter Date of 1st Customer Contact (defaults to today), Invoice #, and concise call/email notes.
4. Check **Straight-to-Sarah Escalation Triggers**:
   - Monthly Spend >= $500/month (`$500+ Account` — auto-flagged)
   - Customer requested cancellation or service change
   - Customer mentioned a competitor, payment terms issue, or short-paying an invoice

   If any trigger applies, escalate immediately to Sarah (CS). Otherwise, proceed to Step 2.

### Step 2: Initial Explanation & First Response (Finance / Accounts)
1. Open the enquiry (opens on **Tab 1: Email Customer** by default) or compose directly during Log Enquiry.
2. Select a template from the Fuel Surcharge Templates bucket (e.g., Explanation or Calculation) and review the **live iframe email preview** (with automatic substitution of `{{Invoice.Month}}`, `{{FuelSurcharge.Rate}}`, and `{{CurrentUser.*}}`). Use Company Contact Chips, add CC recipients if required, and attach any supporting PDFs or linked invoices using the multi-file attachment uploader.
3. Sending the first email automatically stamps **Date Accounts Replied** and calculates **Working Days to Reply**.
4. **If the customer accepts 32.8%:** Go to **Tab 3: Close & Resolve**, select **Current Rate (32.8%)**, enter Agreement Date and Agreed Via (`Phone` / `Email` / `Franchisee`), optionally send a customer resolution email, and submit. Status becomes **Saved (Current Rate)** `[Green]`.
5. **If the enquiry is resolved without any rate/service change** (e.g., general clarification only): Select **Closed (No Change)** in **Tab 3: Close & Resolve**, enter **mandatory resolution notes**, optionally send a customer resolution email, and submit. Status becomes **Closed (No Change)** `[Slate]` (clears parallel ownership and is excluded from saved counts in weekly metrics).

### Step 3: One-Time 22.8% Offer & Automated IT Notification (Finance / Accounts)
1. If a standard (<$500) customer pushes back after explanation, Accounts may send one interactive **22.8% Offer** email from **Tab 1: Email Customer**.
2. Status moves to **Offer Sent** `[Amber]` and stamps **Date 22.8% offer sent**.
3. **Interactive Customer Response & Resolution:**
   - **Accept 22.8% Rate clicked (or recorded in Tab 3: Close & Resolve):** System updates rate to 22.8% in Firebase & NetSuite, records monthly concession, sends an optional customizable confirmation email to the customer, automatically emails `mailplusit@mailplus.com.au` (CC'ing the confirming user with a direct Company Profile link) to update the ProspectPlus profile, and closes as **Offer Applied / Rate Reduced** `[Teal]`.
   - **Decline Offer clicked:** System automatically escalates to Sarah (**Cancellation Risk** `[Red]`) and sends an escalation alert.
   - **No reply within 72 hours:** System sends an automated 3-day reminder email.

### Step 4: CS / Sarah Escalation & Retention (Sarah)
1. Sarah monitors the **With CS / Sarah** queue tab. High-value ($500+) accounts and declined offers appear with Red badges.
2. Open the enquiry (opens on **Tab 2: Escalate / Follow-up** by default) -> **Sarah / CS Follow-up**.
3. Log each outreach attempt (`Attempt 1/3`, `2/3`, `3/3`), method (`Phone`/`Email`), outcome (`No Answer`, `Voicemail`, `Callback Requested`, `Accepted`, `Declined`), and notes.
4. **Record Final Retention Outcome:**
   - **Saved (Same Rate — 32.8%):** Customer retained at full rate.
   - **Saved (Lower Rate / Custom %):** Enter agreed Final Surcharge %; system updates NetSuite, calculates Fuel surcharge conceded/mo, and emails `mailplusit@mailplus.com.au` to update the ProspectPlus company profile.
   - **CS Requests Retention Save with New Fuel Surcharge Rate:** When Sarah saves a customer in **Customer Success -> CS Requests** with a negotiated **New Fuel Surcharge Rate (%)**, ProspectPlus automatically sends an email to `mailplusit@mailplus.com.au` (CC'ing the confirming CS user) containing the new rate, effective date, retention strategy, notes, and a direct link to the Company Profile.
   - **Saved — Service Change / Change of Service:** Enter new service pricing; system calculates Other price / service reduction ($/mo).
   - **Cancelled:** Only when all retention options are exhausted; confirm cancellation via the inline confirmation step.

### Step 5: Credit Memos & Historical Fuel Surcharge Handling
- **Automatic Historical Rate Resolution:** When raising a Credit Memo on an invoice that includes a fuel surcharge line (via **Raise Credit Memo** or the **Invoices & Credits Workbench**), the **Fuel Surcharge Rate** card automatically resolves the historical surcharge rate for that invoice's billing period (from MailPlus website history, invoice snapshot, or custom override).
- **Credit-Only Rate Override:** Finance staff can adjust the fuel surcharge percentage for that specific credit memo (**Custom Rate (This Credit Only)**) without modifying the customer's ongoing profile rate. The applied rate and source are recorded on the credit memo (`fuelSurchargePercent` / `fuelSurchargeSource`).

### Step 6: Post-Resolution Tracking, Permissions & Weekly Reporting
- **Date Invoice Paid:** Auto-synced when the linked invoice is marked Paid (or editable in **Edit Enquiry**).
- **Audit Fields:** Keep `Email Link`, `PP PIC` (person in charge), and `Next Step / Comments` updated in **Edit Enquiry**.
- **Delete Enquiry:** Deleting an enquiry from the header is restricted strictly to **Admins and SuperAdmins** (with confirmation dialog).
- **Weekly & Excel Master Report:** Open **Accounts Enquiries Report -> Fuel Surcharge** tab -> click **Export Excel CSV** for the full 30-column Excel Master Report.
