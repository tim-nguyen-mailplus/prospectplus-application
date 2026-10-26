# MailPlus ProspectPlus CRM
## Customer Relocation Standard Operating Procedure (SOP)
**Application User Guide for Staff & Customer Success: Cross-Franchise Relocations**

---

## 1. Operational Overview & Context

In the MailPlus franchise network, every territory is owned and operated by an independent franchisee with its own driver run sheets, invoicing cycles, and royalty allocations. 

When an existing customer relocates their business premises across franchise boundary lines (e.g., moving from **Brendale** to the **Sunshine Coast**):
1. **The prior territory account is closed** in NetSuite (`MPJZFYWZ`) and marked with the relocation reason.
2. **A new territory account is opened** in NetSuite (`MP2JFYB5`) under the new franchisee once the new Service Commencement Form (SCF) is signed.

Depending on the services utilized by the customer, staff must follow one of two workflows in ProspectPlus:

```mermaid
flowchart TD
    Start[Customer Notifies of Business Relocation] --> CheckNewTerritory[Step 1: Check New Site Address & Franchisee in ProspectPlus]
    
    CheckNewTerritory --> Decision{Does the customer use LocalMile for parcel bookings?}
    
    Decision -->|YES: Scenario A| ScenarioA[Scenario A: Relocation with LocalMile Portal Transfer]
    Decision -->|NO: Scenario B| ScenarioB[Scenario B: Standard Relocation Core Services Only]
    
    subgraph ScenarioA_Flow [Scenario A Workflow]
        ScenarioA --> A1[Close Old Account as Relocation - New Franchisee]
        A1 --> A2[Sign New SCF & Generate New NetSuite Account]
        A2 --> A3[Open New Lead/Company in ProspectPlus]
        A3 --> A4[Click 'Transfer from Prior Account' in LocalMile Widget]
        A4 --> A5[Select Prior Account & Click 'Complete Relocation Transfer']
        A5 --> A6[Customer Keeps Same Login & New Franchisee Sees Jobs Instantly]
    end
    
    subgraph ScenarioB_Flow [Scenario B Workflow]
        ScenarioB --> B1[Close Old Account as Relocation - New Franchisee]
        B1 --> B2[Sign New SCF for New Location & Rates]
        B2 --> B3[Notify New Franchisee of Run Times & Site Access]
        B3 --> B4[Hand Over Physical Keys / AusPost Redirection]
        B4 --> B5[Day 1 Go-Live & Check-In Call]
    end
```

---

## 2. Scenario A: Relocation with LocalMile Access Transfer

Use this procedure when a customer **already has an active or trial LocalMile login** and moves to a new franchise territory.

### The Problem This Solves:
Without transferring the account, the customer's login remains hard-coded to the old cancelled franchisee account. The customer is unable to book jobs for their new location, and the new franchisee sees **0 jobs** on their run sheet—forcing them to invoice manually.

---

### Step-by-Step Instructions in ProspectPlus:

#### Step 1: Open the New Company Profile in ProspectPlus
1. Navigate to **Signed Customers** or **Leads** in ProspectPlus.
2. Search for and open the **new account** generated for the new territory (e.g. `MP2JFYB5` / `#2042715` - *Lepidora Entomology*).

#### Step 2: Open the LocalMile Transfer Assistant
You can trigger the transfer tool from either of two locations on the page:
* **Option 1 (From Header Status Badge):**
  Click the **LocalMile Status Badge** in the header (`LocalMile: Not Registered` or `LocalMile: Active`) &rarr; in the popover, click **"Transfer from Prior Account (Relocation)"**.
* **Option 2 (From Actions Sidebar):**
  In the right-hand sidebar under **LocalMile Actions**, click **"Transfer from Prior Account (Relocation)"**.

![Transfer Dialog Trigger](https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD)

#### Step 3: Search and Select the Prior Account
1. In the search box, enter any of the following for the customer's prior account:
   * **NetSuite Account Code:** (e.g. `MPJZFYWZ`)
   * **NetSuite Internal ID:** (e.g. `2026870`)
   * **Company Name:** (e.g. `Lepidora Entomology`)
2. Click **Search**.
3. The system will display all matching candidate accounts with:
   * Prior Company Name and NetSuite ID
   * Prior Franchisee (e.g. `Brendale`) and prior site address
   * Prior LocalMile status and completed job count
   * Associated customer login emails (e.g. `demi121413@gmail.com`)
4. **Click the matching card** to select it.

#### Step 4: Review the Routing Preview & Configuration
Once selected, ProspectPlus displays a side-by-side **Transfer Routing Preview**:
* **Source (Prior Account):** Displays old franchisee, old address, and remaining trial balance.
* **Target (New Account):** Displays new franchisee (e.g. `Sunshine Coast`), new address, and active service status.

**Configure Options:**
* `[x] Maintain existing trial balance`: **Checked by default.** If the customer already consumed their 5 free trial collections at their old location, this ensures the balance remains `0` so the customer does not receive 5 duplicate free collections.
* `[x] Transfer saved client delivery addresses (Address Book)`: **Checked by default.** Copies all previously saved recipient addresses into the new account so the customer does not have to re-enter them.

#### Step 5: Execute the Relocation Transfer
1. Click **"Complete Relocation Transfer"**.
2. ProspectPlus executes the automated migration engine:
   * Provisions the new company profile in the `localmile-plus` database with the new franchisee's territory JSON and lodgement hubs.
   * Re-assigns the customer's existing login profile (`users` collection) to the new company ID.
   * Copies the address book subcollection.
   * Sets the old company document status to `relocated`.
   * Sets `accessToLocalMile: 'yes'` on the new ProspectPlus contacts.
   * Records a timestamped audit log on both the old and new lead timelines.
3. A success confirmation toast will appear.

#### Step 6: Customer Experience & Franchisee Notification
* **Customer:** The customer logs in at [https://localmile.plus](https://localmile.plus) using their **existing email and password** (no password reset required). Their portal will now reflect their new address and new franchisee.
* **New Franchisee:** Any bookings placed by the customer appear **immediately on the new franchisee's run sheet**. No manual invoice creation is required!

---

## 3. Scenario B: Standard Relocation (Core Logistics Services Only)

Use this procedure when a customer receives standard MailPlus services (**daily PMPO mail lodgement, DX exchange, parcel collections, banking, PO Box clearances**) and **does not use the LocalMile portal**.

---

### Step-by-Step Instructions:

#### Step 1: Verify the New Site Address & Franchisee Territory
1. When the customer notifies MailPlus of a move, obtain:
   * Complete new site address (unit/suite, street, suburb, postcode).
   * Exact move date (last collection day at old site, first collection day at new site).
2. Open the company in ProspectPlus and click **"Edit Address"** or open the **Territory Coverage Lookup**.
3. Verify that the new suburb is serviced and identify the **New Franchisee Name and Operator Contact**.
   * *If the suburb borders two territories:* Escalate to Operations (`Aleyna`) to verify driver run borders before quoting collection times.

#### Step 2: Offboard the Old Account (Protecting Churn Metrics)
1. **Agree on Final Collection Date:** Notify the old franchisee operator of the last service date.
2. **Collect Equipment & Return Client Keys:**
   * Old franchisee collects all MailPlus red tubs, satchel stands, and scanners.
   * Old franchisee returns any client office keys, gate fobs, or PO Box keys to the client.
3. **Cancel Old Account in ProspectPlus / NetSuite:**
   * Open the old company record (e.g. `MPJZFYWZ`).
   * Process the cancellation using the specific relocation codes:
     * **Theme:** `Business Changes` (Theme 5)
     * **Category / Why:** `Relocation - New Franchisee` (Why 15)
     * **Reason:** `Moving locations, signed new SCF` (Reason 24)
   * > **Critical Note on Franchisee Churn:** Setting this specific reason classifies the cancellation as **Non-True Churn (GREEN / Relocation)**. It guarantees that the prior franchisee is **not penalized** for customer churn on their monthly KPI scorecard.
4. **Reconcile Invoices:** Ensure all jobs up to the final date are billed under the old account.

#### Step 3: Issue New Service Commencement Form (SCF)
1. **Agree on Service Window:** Confirm desired collection times with the customer and the new franchisee (e.g., daily between 2:30 PM – 3:30 PM).
2. **Send New Digital SCF:**
   * In ProspectPlus, create an agreement for the new site address.
   * Select agreed services and rates (e.g., PMPO at $20/visit).
   * Send the dynamic SCF link to the customer contact.
3. **New NetSuite Customer Creation:**
   * Once the customer signs the digital SCF, NetSuite automatically generates the new customer entity (e.g. `MP2JFYB5` / `#2042715`).
   * The new account appears in ProspectPlus under **Signed Customers**.

#### Step 4: Operational Handoff & Dispatch Details
1. **Franchisee Introduction:**
   * Send a joint welcome email introducing the customer to the new franchisee operator (including operator name, direct mobile number, and depot contact).
2. **Dispatch Access Instructions:**
   * Provide the new operator with site-specific details:
     * Suite/level number, reception vs. mail tray location.
     * Building loading dock access, security intercom code, or concierge procedure.
3. **PO Box / Mail Redirection Check:**
   * If the customer has an existing PO Box:
     * Confirm whether they are keeping it (and if the new franchisee will clear it).
     * Or if they have lodged an AusPost Mail Redirection to their new address or new PO Box.

#### Step 5: Day 1 Go-Live & Check-In Call
1. The new franchisee performs the first collection run on the scheduled start date.
2. Within 48 hours, the Account Manager or Customer Success rep places a brief check-in call to the customer to ensure:
   * Collection run timing was seamless.
   * Driver met the site contact.
   * Invoicing details on the new account are confirmed.

---

## 4. Workflow Comparison Table

| Dimension | Scenario A: LocalMile Portal Transfer | Scenario B: Standard Services Only |
| :--- | :--- | :--- |
| **Applicable Services** | On-demand parcel pickups via LocalMile portal | Daily PMPO mail collection, DX, regular parcel pickups, PO Box clearances |
| **Old Account Status** | Cancelled as `Relocation - New Franchisee` | Cancelled as `Relocation - New Franchisee` |
| **Old Account Churn Impact** | Non-True Churn (GREEN - No penalty) | Non-True Churn (GREEN - No penalty) |
| **New SCF Required?** | Yes (Signed for new territory) | Yes (Signed for new territory) |
| **New NetSuite ID?** | Yes (e.g. `MP2...`) | Yes (e.g. `MP2...`) |
| **LocalMile Action in ProspectPlus** | **Mandatory:** Run "Transfer from Prior Account" widget | None (Do not grant LocalMile access) |
| **Customer Login Impact** | Keeps exact same email & password; seamlessly points to new franchisee | N/A (Customer does not have a portal login) |
| **Franchisee Invoicing** | Automated via LocalMile bookings | Automated via NetSuite recurring billing |

---

## 5. Frequently Asked Questions & Troubleshooting

### Q1: The customer says their LocalMile password doesn't work after moving. What should I do?
* **Answer:** Password resets are **not required**. The customer logs in with the exact same password they used previously. If they are locked out, ensure you ran the **"Transfer from Prior Account"** tool on their new account so their user profile is re-associated with the new `companyId`.

### Q2: Why can't the new franchisee see LocalMile jobs on their run sheet?
* **Answer:** This occurs if the transfer tool was not executed. The customer's bookings are still routing to the old cancelled company doc under the prior franchisee. Run the **Transfer LocalMile Account** tool in ProspectPlus, select the old account, and click **Complete Relocation Transfer**. The bookings will immediately shift to the new franchisee.

### Q3: What if the customer moves within the SAME franchisee's territory?
* **Answer:** If the move is within the same franchise area, **a new NetSuite account is NOT required**. 
  1. Open the existing company profile.
  2. Click **Edit Address**.
  3. Enter the new street address. ProspectPlus will update the site address in NetSuite and LocalMile automatically without changing account numbers or user logins.

### Q4: Can I give the customer additional free trial credits upon relocation?
* **Answer:** Yes. When running the Transfer LocalMile dialog, uncheck *"Maintain existing trial balance"* and specify the number of trial credits to grant (e.g. 5 free collections) if Management approves a trial extension for the new location.
