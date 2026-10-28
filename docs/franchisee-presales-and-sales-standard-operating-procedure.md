# MailPlus ProspectPlus CRM
## Standard Operating Procedure (SOP): Franchisee Presales and Franchise Sales Process

**Document ID:** `SOP-OPS-FPS-001`  
**Version:** `1.0`  
**Effective Date:** October 2026  
**Department:** Operations & Franchise Network Management  
**Author:** Operations Architecture & Systems Team  
**Reviewers:** Operations Director, Franchise Sales Director, Legal Counsel  
**App Reference:** MailPlus Outbound Leads CRM (*ProspectPlus*)

---

## 1. Document Overview & Executive Summary

### 1.1 Purpose
This Standard Operating Procedure (SOP) defines the mandatory, end-to-end processes that the MailPlus Operations Team must execute to manage **Franchisee Presales** (existing franchisees preparing and listing their territories for sale/exit) and **Franchise Sales** (vetting, legal processing, contract execution, and onboarding of prospective franchise buyers) within the ProspectPlus platform.

### 1.2 Scope
This procedure applies to:
1. **Franchisee Presales Lifecycle**: Onboarding existing franchisees into the territory exit assistance program, validating legal entities and ABNs, executing Deeds of Variation, structuring financial schedules, capturing territory maps, and obtaining franchisee Information Memorandum (IM) sign-offs.
2. **Franchise Sales Pipeline**: Moving candidate prospects through the 9-stage operational sales funnel—from initial Confidentiality Deed execution through Information Memorandum release, Expression of Interest (EOI) application, 5–10% deposit tracking, NAB accreditation funding checks, legal instruction dispatch, mandatory 14-day statutory disclosure cooling locks, contract execution, NetSuite synchronization, to sequenced operational training.
3. **The Presale-to-Sales Synchronization Bridge**: Connecting "Active Presales" to buyer prospects so that verified territory revenues, sale prices, shift schedules, and route maps automatically prefill into the candidate's Information Memorandum and Legal Instruction packs.

---

## 2. Key Stakeholder Roles & Responsibility Matrix (RACI)

| Stakeholder / Role | Key Personnel / System Code | Responsibilities in Presales & Sales |
| :--- | :--- | :--- |
| **Operations Team / Ops Manager** | `isAdminOrOps` / Operations Team | Manages presale listings, validates ABNs, verifies addresses via Google Places, uploads territory maps, reviews schedules, logs deposits, dispatches legal briefs, and coordinates training. |
| **Exiting Franchisee (Seller)** | Territory Owner | Completes/reviews Step 1 details, executes Deed of Variation (Dual execution), reviews and signs off on the Franchisee IM confirmation online. |
| **Franchise Candidate (Buyer)** | Franchise Prospect | Executes Confidentiality Deed, completes EOI application (financials, background, references), pays 5–10% deposit, acknowledges Disclosure Document, executes Franchise Agreement. |
| **Mail Plus Pty Ltd Director** | **Chris Burgess** (`directorSignerName`) | Executes the Deed of Variation on behalf of Mail Plus Pty Ltd (ACN 609 801 195) under s 127(1) of the Corporations Act 2001. |
| **Internal Legal & Ops Review** | **Matt** (`reviewedByMatt`) | Reviews and signs off on the "Request for Docs" legal instruction sheet prior to solicitor dispatch. |
| **Legal & Admin Chaser** | **Maddie** (`chasedByMaddie`) | Tracks and chases outstanding legal instructions, receipt acknowledgments, and contract return dates. |
| **Franchisor Solicitor** | **Lawyer Anna Trist** (`Lawyer Anna`) | Company solicitor receiving formal legal instructions to draft customized Franchise Agreements and transfer documents. |
| **NAB Accreditation Finance Liaison** | **Michael McDaid** (`pending_michael_confirmation`) | Reviews prospective buyer accreditation finance requests and issues mandatory credit approval before legal documents can be dispatched. |
| **Sales Training Lead** | **Aleyna** (`salesTraining`) | Schedules and conducts module 1: Sales, territory prospecting, and customer acquisition training. |
| **App & Operations Training Lead** | **Operational Lead** (`appPustraining`) | Schedules and conducts module 2: AppPlus scanner usage, barcode handling, run route navigation, and operational compliance. |
| **Billing & Financials Training Lead** | **Popie** (`billingTraining`) | Schedules and conducts module 3: Customer invoicing, billing portal management, rates, and credit rules. |
| **National Operations Scheduling** | **Greg** (`gregCalendarSynced`) | Central operations calendar synchronization for candidate launch dates and territory handovers. |

---

## 3. High-Level Process Architecture

```mermaid
flowchart TD
    subgraph PartA["PART A: FRANCHISEE PRESALES (TERRITORY EXIT)"]
        P1["Step 1: Main Details & ABN Validation"] --> P2["Step 2: Deed of Variation Execution (Dual Signatures)"]
        P2 --> P3["Step 3: Signed Status & Lead Verification"]
        P3 --> P4["Step 4: Presales Details, Schedules & Map Upload"]
        P4 --> P5["Franchisee Signs IM Confirmation Online"]
        P5 --> P6["Status: Active Presale"]
    end

    subgraph Bridge["THE SYNCHRONIZATION BRIDGE"]
        P6 -.->|"Auto-Sync Revenue, Shifts, Map, Price"| S2
    end

    subgraph PartB["PART B: FRANCHISE SALES PIPELINE (BUYER CONVERSION)"]
        S1["Step 1: Confidentiality Deed (NDA)"] --> S2["Step 2: Information Memorandum (IM) Dispatch"]
        S2 --> S3["Step 3: Expression of Interest (EOI Application)"]
        S3 --> S4["Step 4: 5–10% Franchise Deposit Tracking"]
        S4 --> S5{"Step 5: NAB Accreditation Funding?"}
        S5 --"Yes"--> S5A["Michael McDaid Approval Gate"] --> S6["Step 6: Request for Docs (Lawyer Anna Trist)"]
        S5 --"No (Self-Funded)"--> S6
        S6 --> S7["Step 7: Disclosure Document Dispatch & 14-Day Statutory Lock"]
        S7 --> S8["Step 8: Franchise Agreement Execution & NetSuite Sync"]
        S8 --> S9["Step 9: Role-Sequenced Operational Training Module"]
        S9 --> S10["Status: Converted / Active Franchisee"]
    end
```

---

## 4. PART A: Detailed Franchisee Presales Process (4-Step Wizard)

### 4.1 Accessing the Presales Management Console
1. Log in to **ProspectPlus** with an authorized role (`admin`, `operations`, `Operations Manager`, or `Sales Manager`).
2. In the navigation sidebar, navigate to **Franchisees** &rarr; **Presales & Exit Program** (`/admin/franchisees/presales`).
3. To start a presale for an existing franchisee, select their territory from the top dropdown: **"Select Territory to Mark for Sale..."**.
4. The system opens the dedicated wizard: `/admin/franchisees/presales/[franchiseeId]`.

---

### 4.2 Step 1: Main Details & Territory Identification
**Purpose:** Establish verified corporate entity, contact, and contract timeline data for the territory being put up for sale.

#### Action Steps for Operations:
1. **Franchisee Name & Trading Entity:**
   - Verify the operating business name (e.g. `MailPlus Waterloo Alexandria`) and corporate trading entity (e.g. `Sydney Parcel Express Pty Ltd`).
2. **Main Contact & Mobile / Email:**
   - Enter the primary contact person, mobile number, primary email, and secondary/personal email.
3. **ABN Verification via ATO Modulus 89 Checksum:**
   - Enter the 11-digit Australian Business Number (ABN).
   - Click the **"Verify ABN"** button.
   - The system calls `/api/abn-lookup`, which performs an ATO Modulus 89 checksum verification and queries the Australian Business Register (ABR).
   - Upon success, the system formats the ABN and auto-populates the official legal entity name into the Trading Entity field.
4. **Address Breakdown (Google Places Autocomplete):**
   - Begin typing the street address into the **"Street No & Name"** input.
   - Select the matching Australian address from the Google Places dropdown.
   - The system automatically segments the address into:
     * Street Number & Street Name
     * Suburb (Locality)
     * State (e.g., NSW, VIC, QLD, WA, SA, TAS, ACT, NT)
     * Postcode (4 digits)
5. **Contract Term & Automatic Expiry Calculation:**
   - **Date Listed for Sale:** Defaults to today's date.
   - **Business Started Date:** Enter the commencement date of the existing franchise term.
   - **Expiry Date (5 Years):** The system automatically calculates and fills the 5-year renewal date (`Business Started Date + 5 Years`).
   - **Ultimate Expiry Date:** Enter the final end-of-term date if applicable.
   - **Unlimited Term Offer:** Select **"Yes"** or **"No"** depending on the franchise agreement schedule.
6. Click **"Save Presale Process"** to lock in Step 1. The status updates to **"Step 1 Completed"**.

---

### 4.3 Step 2: Deed of Variation (Exit Program Assistance Offer)
**Purpose:** Execute the legally binding Deed of Variation between Mail Plus Pty Ltd and the exiting Franchisee, establishing the agreed commission, exit assistance terms, and commercial covenants under Section 127(1) of the Corporations Act 2001.

#### Action Steps for Operations:
1. **Review Deed Schedule Options:**
   - Select the applicable schedule option:
     * `Option 1`: Standard exit assistance program.
     * `Option 2` (Default): Tailored commission structure and network support.
     * `Option 3`: Custom terms approved by management.
2. **Review Parties:**
   - **Party 1 / 2:** Exiting Franchisee legal entity and principal guarantors.
   - **Party 3 (Franchisor):** `Mail Plus Pty Ltd ACN 609 801 195 of Level 14, Suite 11, 175 Pitt Street, Sydney, NSW, 2000`.
3. **Send Digital Signing Link to Franchisee:**
   - Click **"Send Deed Email"**.
   - Review or modify the recipient email address (defaults to primary and personal email).
   - The system dispatches a branded email containing an encrypted, secure link (`/deed-of-variation/[token]`).
   - Alternatively, click **"Copy Link"** to copy the encrypted link directly and send via alternate channels, or click **"Open Link"** to preview the public signing portal.
4. **Dual Digital Execution Process:**
   - **Franchisor Signature:** Pre-executed by Sole Director & Sole Secretary **Chris Burgess** on behalf of Mail Plus Pty Ltd.
   - **Franchisee Signature:** The franchisee accesses the portal, reviews the Deed, enters their full legal name, and draws their signature on the touch/mouse canvas.
   - **Wet-Ink Fallback:** If the franchisee executes a paper document, click **"Complete Online Signing Modal"** &rarr; **Upload Signed PDF** to store the scanned counter-signed agreement.
5. Once signed, the system captures:
   * Signer Legal Name & Email
   * ISO Timestamp (`signedAt`)
   * Digital Signature Data URL / Uploaded PDF URL
6. Step 2 status advances to **"Completed"** (`signed_online` or `pdf_uploaded`).

---

### 4.4 Step 3: Signed Status & Lead Verification
**Purpose:** Operational checkpoint and legal gatekeeper ensuring the executed Deed of Variation is verified before any commercial schedules, routes, or financial earnings are finalized or disclosed.

#### Operational Rules:
- **Strict UI Lockout:** If Step 2 is not completed, Step 3 and Step 4 are **hard-locked**. Attempting to click into Step 3 or Step 4 will trigger a validation alert: *"The Deed of Variation must be signed before proceeding to Step 3 or Step 4."*
- Operations validates that both signatures (Chris Burgess for MailPlus and the franchisee principal) are present.
- Operations clicks **"Proceed to Step 4 Presales Details"**. Step 3 status advances to **"Completed"**.

---

### 4.5 Step 4: Presales Details, Financial Schedule & Franchisee IM Confirmation
**Purpose:** Compile the operational run schedule, financial performance figures, and territory boundary map, and obtain the exiting franchisee's formal sign-off before listing the territory as active.

#### Action Steps for Operations:
1. **Section 1: Proposed Territory Profile & Schedule:**
   - **Territory Name:** Official network territory name (e.g. `MailPlus Alexandria`).
   - **Date Business Started:** Synced from Step 1.
   - **Number of Owners:** Number of full-time active operating partners (e.g., `1`).
   - **Reason for Sale:** State clear reason (e.g., *Relocating interstate*, *Retirement*, *Pursuing other business ventures*).
2. **Section 2: Financial Revenues & Commercial Terms:**
   - **Last 12 Months Service Revenue (Ex GST):** Total NetSuite service revenue generated over the preceding 12 months (e.g., `$300,437.26`).
   - **Franchise Fees on Service Revenue (%):** Standard network fee (e.g., `25%`).
   - **Marketing Levy (%):** Standard levy (e.g., `5%`).
   - **Last 12 Months MailPlus Express Revenue ($):** Total product commission earned from express satchels, parcels, and Sendle/MPEX products (e.g., `$856.60`).
   - **Asking Sale Price ($ NEG):** Formal listing price (e.g., `$335,000.00 NEG`).
3. **Section 3: Shift Schedule & Operational Run Times:**
   - **Total Average Daily Run Time:** Daily operational hours (e.g., `Between 8.5 to 9.5 hours per day`).
   - **Current Morning Shift:** Specific collection/delivery window (e.g., `6:00am to 11:00am`).
   - **Current Afternoon Shift:** Specific lodgement/delivery window (e.g., `1:00pm to 4:00pm`).
   - **Franchise Term:** Stated term on agreement (e.g., `5 Years` or `Unlimited`).
4. **Section 4: Territory Map Attachment:**
   - Click **"Upload Territory Map Image"** (accepts PNG/JPEG up to 8MB).
   - Upload the approved high-resolution boundary and run map.
   - Confirm visual preview renders accurately.
5. **Section 5: Disptaching Franchisee IM Confirmation Email:**
   - Click **"Send Confirmation Email"**.
   - *Note:* The system requires a territory map image to be attached before sending can proceed.
   - Enter/verify the recipient email address.
   - Click **"Confirm & Dispatch"**.
   - The system calls `/api/franchisees/presales/send-im-email` and sets `imStatus = 'sent'`.
6. **Franchisee Online Confirmation (`/franchisee-im/[token]`):**
   - The franchisee opens their private confirmation link.
   - The page displays the branded MailPlus schedule showing territory profile, shifts, run time, 12-month financials, asking price, and territory map.
   - The franchisee enters their name and signs the digital signature canvas to verify that all financial and operational representations are accurate.
7. **Elevation to "Active Presale":**
   - Upon submission, the API sets `imStatus = 'signed_online'` and updates the record status to **"Active Presale"**.
   - The territory now appears in the **Territory Presales Table** as **Active** and becomes immediately available in the Franchise Sales pipeline.

---

### 4.6 Managing Presale Cancellations (Franchisee Not Selling)
If a franchisee decides not to proceed with selling their business:
1. In the top header of the presale detail screen, click **"Remove from Presales (Not Selling)"**.
2. In the modal, select a mandatory reason:
   * *Franchisee decided not to sell territory*
   * *Business relocated or restructured internally*
   * *Financial targets renegotiated*
   * *Other (specify in notes)*
3. Enter mandatory explanatory notes in the text area.
4. Click **"Confirm Removal"**.
5. The system sets status to **"Cancelled"**, logs the user, timestamp, and notes, and hides the territory from buyer dropdowns.
6. If the franchisee changes their mind in the future, Operations can click **"Re-open Presale Process"** to restore all saved schedules and reactivate the listing.

---

## 5. PART B: Detailed Franchise Sales Pipeline (9-Step Candidate Workflow)

### 5.1 Overview of Candidate Intake & Navigation
1. In ProspectPlus, navigate to **Operations** &rarr; **Franchise Prospects** (`/operations/franchise-prospects`).
2. The board/table displays all buyer leads categorized by stage:
   `New` &rarr; `Deed Signed` &rarr; `IM Sent` &rarr; `Under Review` &rarr; `EOI Signed` &rarr; `Deposit Paid` &rarr; `NAB Pending` &rarr; `NAB Confirmed` &rarr; `Legal Instructions Sent` &rarr; `Disclosure 14-Day Lock` &rarr; `FA Executed` &rarr; `Training Scheduled` &rarr; `Converted`.
3. Click on any prospect to open the comprehensive 9-step processing module (`franchise-prospect-detail-client.tsx`).

---

### 5.2 Step 1: Confidentiality Deed (Run-Along & NDA)
**Compliance Rule:** **NO** proprietary commercial data, service revenue history, run times, or customer lists may be disclosed to any prospect until a binding Confidentiality Deed has been executed.

#### Operations Procedure:
1. Open **Step 1: Confidentiality Deed**.
2. Click **"Send Confidentiality Deed Email"** or click **"Copy Public Link"** (`/confidentiality-deed/[token]`).
3. Candidate accesses the portal, reviews the Deed (governing MailPlus intellectual property, customer lists, and territory schedules), enters their residential address, and draws their signature.
4. The system logs the signature, signer IP address, and timestamp.
5. Alternatively, if a signed hardcopy is provided, Operations uploads the PDF via the **"Upload Scanned Deed"** button.
6. Status updates to **"Deed Signed"**, unlocking Step 2.

---

### 5.3 Step 2: Information Memorandum (IM) & Dynamic Presale Sync
**Purpose:** Deliver the official Information Memorandum to the candidate, dynamically importing verified territory data from the presales module.

#### Operations Procedure:
1. Open **Step 2: Information Memorandum (IM)**.
2. In the **"Linked Franchisee Auto-Sync"** box:
   - Click the dropdown: **"Select franchisee or presale listing..."**.
   - Select the matching territory from the list (flagged as `[Presale Listing]` or `[Franchisee Directory]`).
   - Click **"Sync IM Data"**.
3. **Automated Field Hydration:**
   The system instantly imports:
   * Territory Name & Business Start Date
   * Last 12 Months Service Revenue (Ex GST)
   * Proposed Sale Price & Asking Price Text
   * Express / MPEX Product Commission Revenue
   * Franchise Fee % & Marketing Levy %
   * Average Daily Run Time & Morning/Afternoon Shift Schedules
   * Territory Map URL & Image
4. Verify or adjust any candidate-specific notes or key fact sheet disclosures.
5. Click **"Save Fact Sheet & IM Data"**.
6. Click **"Send Official IM Packet Email"** to deliver the branded Information Memorandum packet to the prospect.
7. Status advances to **"IM Sent"**.

---

### 5.4 Step 3: Expression of Interest (EOI Application Form)
**Purpose:** Capture the candidate's formal application, financial statement of assets and liabilities, trade references, and business suitability assessment.

#### Operations Procedure:
1. Open **Step 3: Expression of Interest (EOI)**.
2. Provide the candidate with the digital application link (`/eoi/[token]`) or complete the form during a structured interview.
3. Verify the mandatory sections:
   - **Section 1: Entity Structure:** Sole Trader, Partnership, or Pty Ltd Company.
   - **Section 2: Applicant Profiles:** Full legal names, residential addresses, drivers licence numbers, marital status, health declaration, and directorships.
   - **Section 3: Trusts:** Trust name and beneficiary details if applicable.
   - **Section 4: Employment History:** 5-year employment and management background.
   - **Section 5: References:** Minimum of two trade/business references and one personal reference.
   - **Section 6: Legal & Conviction Disclosures:** Bankruptcy, convictions, or commercial litigation.
   - **Section 7: Monthly Income & Expenditure:** Detailed household budget (salary, mortgage, living expenses, loans).
   - **Section 8: Statement of Assets & Liabilities:** Real estate value, cash in bank, shares, net business equity vs. mortgages, personal loans, credit card balances, and net worth calculation.
   - **Section 9: General Business Assessment:** Reasons for purchase, full-time commitment, vehicle capabilities.
   - **Section 12: Financing Requirements:** Candidate indicates whether third-party finance is required and authorizes MailPlus to share financial data with nominated banking partners.
   - **Section 13: Information Statement Confirmation:** Statutory acknowledgment that the candidate has received and read the official ACCC Franchise Information Statement.
   - **Section 14: Declaration:** E-signature of applicants under the Electronic Transactions Act.
4. Operations reviews the application. If satisfactory, click **"Accept & Progress EOI"**.
5. Status advances to **"EOI Signed"** / **"Under Review"**.

---

### 5.5 Step 4: 5%–10% Franchise Deposit Tracking
**Purpose:** Verify and log the formal initial deposit securing the candidate's territory exclusivity.

#### Operations Procedure:
1. Open **Step 4: Deposit Tracking**.
2. When the deposit arrives in the MailPlus trust/operating account:
   - Toggle **"Deposit Received & Verified"** to `Yes`.
   - **Deposit Percentage:** Select `5%` or `10%`.
   - **Amount Paid ($):** Enter exact AUD amount received (e.g., `$16,750.00`).
   - **Payment Date:** Date cleared in bank account.
   - **Payment Method:** Select `EFT`, `Cheque`, or `Credit Card`.
   - **Receipt Reference:** Enter banking transaction reference (e.g. `FR DEP - SMITH ALEXANDRIA`).
   - **Upload Receipt:** Attach PDF or image proof of banking receipt.
3. Click **"Save Deposit Verification"**.
4. Status updates to **"Deposit Paid"**.

---

### 5.6 Step 5: NAB Accreditation Funding & Legal Dispatch Branching
**Governance Gatekeeper:** Before legal instructions can be issued to Franchisor Solicitor Anna Trist, third-party funding eligibility must be formally confirmed.

```mermaid
flowchart TD
    D4["Deposit Paid (Step 4)"] --> Q1{"Does Candidate Require NAB Accreditation Finance?"}
    Q1 --"No (Self-Funded / Equity)"--> PASS["Auto-Approved: Progression Unlocked"]
    Q1 --"Yes (NAB Accreditation Loan)"--> HOLD["HARD LOCK: Routed to Michael McDaid"]
    HOLD --> MM{"Michael McDaid Reviews Credit & Serviceability"}
    MM --"Approved"--> APPROVE["Michael Signs Off with Timestamp & Notes"]
    APPROVE --> UNLOCK["Progression to Step 6 Unlocked"]
    MM --"Declined"--> REJECT["Funding Rejected: Operations Reviews Terms or Refunds Deposit"]
    PASS --> S6["Step 6: Legal Instructions Dispatch"]
    UNLOCK --> S6
```

#### Operations Procedure:
1. Open **Step 5: NAB Funding & Legal Dispatch Branching**.
2. **Examine Funding Flag:**
   - If the candidate indicated *Self-Funded / Cash / Family Equity*, the system marks accreditation as `not_required` and automatically enables Step 6.
   - If the candidate requires *NAB Accreditation Finance*:
     * System marks status as `pending_michael_confirmation`.
     * Step 6 is **strictly disabled** with the notice: *"Legal instructions cannot be dispatched until Michael McDaid confirms NAB credit approval."*
3. **Michael McDaid Credit Review:**
   - Michael assesses candidate serviceability and liaises with NAB Commercial.
   - Upon NAB credit pre-approval, Michael (or authorized Ops delegate) enters credit reference notes and clicks **"Confirm NAB Approval"**.
   - System records `nabConfirmedBy`, `nabConfirmedAt`, and sets status to `confirmed`.
4. Step 5 is completed; Step 6 unlocks immediately.

---

### 5.7 Step 6: Request for Docs Legal Instructions (Lawyer Anna Trist)
**Purpose:** Compile and dispatch the complete instruction dossier to Franchisor Solicitor Lawyer Anna Trist to draft the bespoke Franchise Agreement and Deed of Assignment.

#### Operations Procedure:
1. Open **Step 6: Request for Docs (Lawyer Anna Trist)**.
2. Review the pre-populated instruction brief:
   - **Outgoing Franchisee Details:** Current operating entity, ABN, registered address, outgoing solicitor, and accountant.
   - **Dispute Disclosures:** Any unresolved territory disputes or withheld consents.
   - **Incoming Buyer Entity:** Approved purchasing entity (e.g., `J & S Holdings Pty Ltd`), ABN/ACN, registered address, director guarantors, and nominated solicitor.
   - **Territory & Operational Terms:** Territory name, high-resolution boundary map URL (from Greg), franchise term in years, commencement and expiration dates.
   - **Commercial Fee Schedule:** Initial Franchise Fee, Technology Licence Fee, Service Fee %, Marketing Levy %, Transfer Fee, and Cooling-Off Retained Amount.
3. **Internal Governance & Sign-Off:**
   - **Reviewed by Matt:** Matt reviews commercial accuracy and checks the **"Reviewed by Matt"** verification box (`reviewedByMattAt` timestamp logged).
   - **Chased by Maddie:** Maddie tracks correspondence and ensures documentation milestones are met (`chasedByMaddieAt` logged).
4. Click **"Dispatch Instructions to Lawyer Anna Trist"**.
5. The system generates the instruction pack, logs dispatch date, and updates status to **"Legal Instructions Sent"**.

---

### 5.8 Step 7: Disclosure Document & Mandatory 14-Day Statutory Rule
**Statutory Compliance Mandate:** Under Clause 9 of the **Australian Franchising Code of Conduct (Competition and Consumer Act 2010)**, a franchisor **must not** enter into a franchise agreement or accept non-refundable money unless the candidate has received the formal Disclosure Document, Franchise Agreement, and Key Fact Sheet at least **14 clear days prior**.

#### Operations Procedure:
1. Open **Step 7: Disclosure Document & 14-Day Statutory Rule**.
2. **Dispatch Document Pack:**
   - Dispatch the finalized statutory disclosure packet electronically via secure link or registered post.
   - The candidate opens the receipt portal and executes a digital receipt confirming delivery.
3. **System Enforced 14-Day Lockout:**
   - The system records `receiptSignedAt` (e.g., `12/10/2026 14:30`).
   - The system calculates:
     $$\text{Earliest Execution Date} = \text{Receipt Signed Date} + 14\text{ Days}$$
   - **The System Hard Lock:** Step 8 is completely locked. A prominent red alert banner displays:
     *"14-Day Statutory Waiting Period Active. Franchise Agreement execution is locked until [Earliest Execution Date] in compliance with the Franchising Code of Conduct."*
   - A live countdown timer shows days, hours, and minutes remaining.
4. Operations monitors the cooling window. Status remains **"Disclosure 14-Day Lock"**.

---

### 5.9 Step 8: Franchise Agreement Execution & NetSuite Synchronization
**Purpose:** Once the statutory 14-day cooling window expires, legally execute the Franchise Agreement, sync the new entity with NetSuite, and convert the prospect into an active franchisee.

#### Operations Procedure:
1. Open **Step 8: Franchise Agreement Execution**.
2. Verify that the 14-day lock status badge has turned green: **"Statutory Period Satisfied – Ready for Execution"**.
3. **Execution Channels:**
   - **Option A (Digital R-Sign):** Click **"Initiate R-Sign Digital Execution"**. System delivers signature invitations to candidate directors and MailPlus authorized signatories.
   - **Option B (Wet-Ink Execution):** Print counter-signed paper agreements, execute physical ink signatures, and click **"Upload Counter-Signed Agreement PDF"**.
4. **Final Settlement & NetSuite Sync:**
   - Verify balance of franchise purchase price is cleared in trust.
   - Click **"Auto-Sync to NetSuite"**.
   - ProspectPlus interfaces with NetSuite via REST API:
     * Creates new Franchisee record.
     * Updates territory owner assignment.
     * Archives the presale territory record and marks it as **"Sold"**.
     * Updates prospect status to **"FA Executed"** / **"Converted"**.
5. Step 8 is completed, advancing the workflow to onboarding.

---

### 5.10 Step 9: Role-Sequenced Operational Training Module
**Purpose:** Schedule and track the mandatory three-module operational induction within the T-14 start date window, synchronizing all sessions with the national operations calendar.

#### Operations Procedure:
1. Open **Step 9: Role-Sequenced Operational Training Module**.
2. Set the **Confirmed Territory Launch Date** (e.g. `01/11/2026`).
3. **Schedule the Three Core Modules:**
   - **Module 1: Sales & Customer Growth Training**
     * Lead Trainer: **Aleyna** (`salesTraining`)
     * Curriculum: Lead generation, CRM management, LocalMile customer pitch, objection handling, and customer sign-ups.
     * Select scheduled date and click **"Send Calendar Invitation to Aleyna"**.
   - **Module 2: AppPlus & Route Operations Training**
     * Lead Trainer: **Operational Lead** (`appPustraining`)
     * Curriculum: Mobile scanner setup, scanning barcodes, Morning/Afternoon run route management, AusPost lodgement, and vehicle safety.
     * Select scheduled date and click **"Send Calendar Invitation to Operational Lead"**.
   - **Module 3: Invoicing & Billing Portal Training**
     * Lead Trainer: **Popie** (`billingTraining`)
     * Curriculum: Weekly billing cycles, fuel surcharges, customer rate cards, credit disputes, and direct debit administration.
     * Select scheduled date and click **"Send Calendar Invitation to Popie"**.
4. **National Synchronization:**
   - Click **"Sync All Training Sessions to Greg's Calendar"** (`gregCalendarSynced = true`).
   - Greg's master operations schedule reflects trainer bookings, vehicle handovers, and uniform deliveries.
5. As each module completes, the trainer or Operations toggles module status to **"Completed"**.
6. When all three modules are marked completed, the onboarding process is finalized, and the franchisee is live on the network.

---

## 6. Comprehensive Field Reference & Data Dictionary

| Workflow Stage | Field Name | Type | Description & Validation Rules |
| :--- | :--- | :--- | :--- |
| **Presale Step 1** | `tradingEntity` | Text | Registered business or company name of the existing franchisee. |
| **Presale Step 1** | `abn` | Number (11) | Australian Business Number; must pass ATO Modulus 89 checksum. |
| **Presale Step 1** | `address` | Text | Segmented address: Street, Suburb, State, Postcode via Google Places. |
| **Presale Step 1** | `dateBusinessStarted`| Date | Initial commencement date; automatically sets `expiryDate` = Started + 5 yrs. |
| **Presale Step 2** | `selectedOption` | Enum | Deed Option: `option_1`, `option_2`, or `option_3`. |
| **Presale Step 2** | `directorSignerName` | Text | Default: **Chris Burgess** (Sole Director & Secretary, Mail Plus Pty Ltd). |
| **Presale Step 4** | `serviceRevenue` | Currency | Preceding 12 months service revenue (Ex GST) from NetSuite. |
| **Presale Step 4** | `salePrice` | Currency | Asking listing price in AUD (e.g. `$335,000.00 NEG`). |
| **Presale Step 4** | `totalDailyRunTime` | Text | Average run time in hours (e.g. `8.5 - 9.5 hours/day`). |
| **Presale Step 4** | `currentMorningShift` | Text | Morning operating window (e.g. `6:00am - 11:00am`). |
| **Presale Step 4** | `currentAfternoonShift`| Text | Afternoon operating window (e.g. `1:00pm - 4:00pm`). |
| **Presale Step 4** | `territoryMapUrl` | URL/Data | Required image attachment of territory map before IM email can send. |
| **Sales Step 1** | `confidentialityDeed` | Object | Status (`not_started`, `sent`, `signed_online`, `uploaded`), timestamp, IP. |
| **Sales Step 2** | `linkedFranchiseeId` | Text | ID of the Active Presale or Directory franchisee synced into IM. |
| **Sales Step 3** | `eoiData` | Object | Full application: assets, liabilities, references, health, background. |
| **Sales Step 4** | `depositDetails` | Object | Amount paid, % (5% or 10%), payment method, receipt reference string. |
| **Sales Step 5** | `nabStatus` | Enum | `not_required`, `pending_michael_confirmation`, `confirmed`, `rejected`. |
| **Sales Step 6** | `requestForDocs` | Object | Legal brief to Anna Trist; requires `reviewedByMatt` and `chasedByMaddie`. |
| **Sales Step 7** | `earliestExecutionDate`| Date | System generated: `receiptSignedAt + 14 days`; enforces hard lock. |
| **Sales Step 8** | `netSuiteSyncStatus` | Enum | Status of automated NetSuite customer/franchisee provisioning. |
| **Sales Step 9** | `trainingSchedule` | Object | Sequenced dates for Aleyna (Sales), Ops Lead (App), Popie (Billing). |

---

## 7. Operations Quality Checklist & Audit Readiness

### Presales Audit Checklist:
- [ ] Franchisee operating entity matches ASIC records and ATO Modulus 89 check passes.
- [ ] Address is validated via Google Places autocomplete with correct postcode.
- [ ] Deed of Variation executed with counter-signature of Chris Burgess and Franchisee.
- [ ] Territory map uploaded and verified for clarity and boundary definitions.
- [ ] Financial figures in Presales Details reconciled with NetSuite 12-month billing reports.
- [ ] Franchisee IM confirmation signed online via `/franchisee-im/[token]`.

### Franchise Sales Audit Checklist:
- [ ] Signed Confidentiality Deed on file prior to sending Information Memorandum.
- [ ] EOI application fully completed with assets, liabilities, and references verified.
- [ ] 5%–10% deposit verified in bank account with bank receipt reference recorded.
- [ ] If NAB finance required, written sign-off by Michael McDaid confirmed in system.
- [ ] Request for Docs signed off by Matt and monitored by Maddie before sending to Lawyer Anna Trist.
- [ ] 14-day statutory disclosure cooling-off period strictly observed; no agreement executed early.
- [ ] Counter-signed Franchise Agreement executed and archived in system.
- [ ] NetSuite sync verified; new franchise entity created and territory transferred.
- [ ] Training sessions scheduled with Aleyna, Operational Lead, and Popie, and synced to Greg's calendar.

---
*End of Standard Operating Procedure.*
