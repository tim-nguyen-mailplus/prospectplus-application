# Phase 04: Financial Management Reporting — Research & Metric Architecture

## 1. Domain & Codebase Analysis

### Objective
Create a dedicated, high-impact **Financial Management Reporting** page tailored for the **Financial Manager** to analyze monthly financial performance and share polished executive reports with **senior management and executive leadership**.

The reporting page must surface:
1. **Total Invoice Value for the month** (Gross Customer Billing: ex GST & inc GST).
2. **Franchisee Commissions Earned** (Total of Franchisee Bills representing franchisee earnings).
3. **Top Franchisee by Invoice Value** (Leaderboard, peak revenue generator, % contribution to total).
4. **Breakdown by State / Territory** (NSW, VIC, QLD, WA, SA, TAS, ACT, NT).
5. **Breakdown by Service Line Item** (Express Courier, Mail Lodgement, Pallet Freight, Consumables, etc.).
6. **Breakdown by Invoice Type** (Service Invoices vs MP Products/Consumables vs Adjustments).
7. **Breakdown by Customer** (Top revenue-generating clients, volume, and customer concentration risk).
8. **Additional Executive Metrics for Senior Leadership:**
   - **Net Franchisor Retained Revenue (Gross Margin $)**: `Total Invoiced (ex GST) - Total Franchisee Commission (ex GST)`
   - **Franchisor Effective Margin %**: `(Franchisor Retained / Total Invoiced ex GST) * 100`
   - **Average Invoice Value (AIV)**: `Total Invoiced / Invoices Count`
   - **Cash Collection & Settlement Status**: Paid vs Awaiting Payment (Cash Inflow vs Receivables)
   - **Month-over-Month (MoM) Growth & Trend Analysis**: 6-to-12 month revenue and commission trajectory
   - **Management Narrative Commentary**: Auto-generated executive summary distilling key monthly takeaways into bullet points ready for board slides
   - **One-Click Executive PDF / Presentation Mode & CSV Export**: Boardroom-ready printable format and raw data export

---

## 2. Existing Data Sources & Firestore Models

### Invoices Subcollection (`companies/{companyId}/invoices/{invoiceId}`) & `collectionGroup('invoices')`
In ProspectPlus, customer invoices are stored under each company's subcollection and can be queried across all companies via `db.collectionGroup('invoices')`.
- Schema fields in [`src/lib/types.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/types.ts#L464-L513):
  - `invoiceTotal`: number | string
  - `invoiceDate`: `YYYY-MM-DD` or Australian `DD/MM/YYYY`
  - `invoiceType`: Normalized string (`Service`, `MP Products`, `Consumables`, `Standard`)
  - `invoiceStatus` / `status`: `Paid`, `Open`, `Awaiting Payment`, `Draft`, `Voided`
  - `items`: `InvoiceItem[]` containing `service` (or `item`), `rate`, `qty`, `totalAmount`
  - `companyName` / `customerName`: Client name
  - `customerId` / `companyId`: Unique company identifier
  - `franchiseeId`, `franchiseeName`: Servicing franchisee
  - `billingAddress` / `companyAddress`: Billing location including `state`, `suburb`, `postcode`
  - `linkedBillId`, `linkedBillSubtotalExGst`, `linkedBillTotalIncGst`, `linkedBillStatus`, `franchisorRetainedExGst`

### Franchisee Bills Collection (`franchisee_bills`)
Franchisee bills represent the commissions owed to franchisees for servicing deliveries and pickups:
- Schema fields in [`src/lib/accounting-types.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/accounting-types.ts#L197-L237):
  - `billSubtotalExGst`: Franchisee commission ex GST (Franchisee bill amount)
  - `billGstTotal`: GST on franchisee commission
  - `billTotalIncGst`: Total bill inc GST payable to franchisee
  - `customerInvoiceSubtotalExGst`, `customerInvoiceTotalIncGst`: Linked customer billing value
  - `franchisorRetainedExGst`: MailPlus retained margin
  - `franchisorEffectiveMarginPercent`: Effective margin %
  - `billingMonth`: `YYYY-MM`
  - `status`: `Paid`, `Awaiting Customer Payment`, `Draft`, `Voided`
  - `lines`: `FranchiseeBillLineItem[]` with detailed breakdown per service item (`customerLineTotalExGst`, `billLineTotalExGst`, `qty`, `customerUnitRate`, `commissionRateApplied`)

### Franchisees Master Collection (`franchisees`)
- Schema in [`src/lib/types.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/types.ts#L1312-L1350):
  - `id`, `internalId`, `name`: Franchisee identifier and territory name
  - `commissionRate`: Default franchisee commission percentage
  - `territoryJson`: `SuburbMapping[]` containing mapped postcodes, suburbs, and default `state`

---

## 3. Financial Metrics & Calculation Specifications

| Metric | Formula / Aggregation Rule | Target Management Audience |
| :--- | :--- | :--- |
| **Total Invoiced Value (Gross Revenue)** | `∑ customerInvoiceSubtotalExGst` (ex GST) & `∑ customerInvoiceTotalIncGst` (inc GST) | CEO, CFO, Board |
| **Franchisee Commissions (Bills)** | `∑ billSubtotalExGst` (ex GST) & `∑ billTotalIncGst` (inc GST) | Finance Manager, Franchise Operations |
| **Franchisor Retained Margin ($)** | `Total Invoiced (ex GST) - Franchisee Commissions (ex GST)` | Finance Manager, Senior Leadership |
| **Franchisor Effective Margin (%)** | `(Franchisor Retained / Total Invoiced ex GST) * 100` | CFO, Strategy |
| **Top Franchisee by Invoiced Value** | $\operatorname{argmax}_{f} (\sum \text{Invoice Value}_f)$ + Total Bill (Commission) + % of National Total | Operations, Franchise Relations |
| **State / Territory Breakdown** | Group by Customer State (or Franchisee State): Revenue, Commission, Margin, % Share | State Managers, National Sales |
| **Service Line Item Breakdown** | Group by `item.service` / `item.itemName`: Units sold, Avg rate, Gross Invoiced, Franchisee Cost, Margin | Commercial Pricing, Product Team |
| **Invoice Type Breakdown** | Group by `invoiceType` (`Service`, `MP Products`, `Consumables`): Volume, Revenue, Margin | Finance & Merchandise |
| **Customer Concentration (Top Clients)** | Top 10/20 Customers by revenue, Invoice count, % of total revenue | Account Management, Risk Management |
| **Payment & Aging Split** | Paid vs Awaiting Payment (Cash collected vs Outstanding Debtors) | Credit Control & Cash Flow Management |
| **Average Invoice Value (AIV)** | `Total Invoiced / Count of Active Invoices` | Operational Efficiency |

---

## 4. UI/UX & Design Architecture

### Strict Project-Scoped Design Rules Compliance
1. **Page Canvas Background:**
   - Must strictly be MailPlus light sage green (`#d0dfcd` / `bg-[#d0dfcd]`).
   - Never use `bg-slate-50`, `bg-gray-50`, or off-white canvas backgrounds.
2. **Elevated Content Cards:**
   - Crisp white (`bg-white` or `bg-white/95`) cards, tables, and modal dialogs with crisp typography (`Inter`) and subtle slate borders (`border-slate-200`).
3. **Visual Brand Colors for Charts:**
   - Primary: MailPlus Navy (`#095c7b`)
   - Accent / Franchisee Commission: Emerald Green (`#10b981`)
   - Retained Margin: Indigo / Violet (`#6366f1`)
   - Alert / Outstanding: Amber (`#f59e0b`)

### Management Presentation Mode & Export Features
- **Executive Header Bar**: Month selector (`YYYY-MM`), FY selector (`FY25-26`), State filter, Franchisee filter, and quick date presets (Current Month, Last Month, Last 3 Months, Year-to-Date).
- **Print / PDF Presentation Mode**: A dedicated "Executive Print / PDF" button that triggers a `@media print` layout hiding sidebars/navigation, setting clean A4-ratio margins, adding the official MailPlus logo banner and generated timestamp.
- **CSV Data Export**: One-click download of all dimensional tables (Franchisee Performance, State Summary, Service Line Items, Customer Rankings) in formatted CSV.
- **Executive Commentary Card**: An automated insight summary highlighting the month's strongest performer, growth rate, margin trends, and top service categories.

---

## 5. Security & Access Control
- Access restricted via [`canAccessAccountingAndFinance`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/lead-permissions.ts#L932):
  - Authorized roles: `Finance Manager`, `Finance`, `Admin`, `SuperAdmin`, `Super User`.
  - Blocked for Franchisees and unauthorized sales agents.
- Server-side route handler verifies user token / session before returning aggregated financial data.

