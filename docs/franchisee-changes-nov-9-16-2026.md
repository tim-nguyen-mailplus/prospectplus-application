# ProspectPlus — Franchisee User Changes & Support Guide

**Period Covered:** November 9 – November 16, 2026  
**Audience:** Internal Staff (Support, Customer Success, Operations, Finance, Account Management)  
**Purpose:** Quick-reference guide to all recent changes affecting **Franchisee** users in ProspectPlus so staff can answer franchisee questions accurately.

---

## Quick Summary (TL;DR)

1. **New Operators Directory (`/franchisee/operators`):** Franchisees can now view, add, and inactivate their own territory's drivers/operators, with automatic email notifications sent to Dispatch (`dispatcher@mailplus.com.au`).
2. **Leave Register & Coverage Enhancements:** Added a **Leave & Coverage Tracker** (`/franchisee/leave-coverage`), "No Leave" holiday-cycle declarations, Australian state public-holiday warnings, operator-level relief coverage, and inline relief driver creation.
3. **Finance & Commission Gating:** **Finance & Accounting** menu items are now only visible to franchisees with **Customer Invoicing** enabled. **Franchisee Commission** currently shows a **Coming Soon** screen for all franchisees while Finance finalises rollout.
4. **New "Apply Filters" Behavior:** Changing search boxes, dropdowns, or date filters no longer auto-reloads tables immediately—franchisees now click **Apply Filters** (or press `Enter` in a search box).
5. **Faster Scans Report & Cleaner Sidebar:** `/scans/report` loads much faster, the sidebar active-state styling was polished, and old URLs redirect cleanly.
6. **Ask Prospect+ AI:** Released for internal staff only—**not** available to Franchisee users.

---

## 1. New: Franchisee Operators Directory (`/franchisee/operators`)

Franchisees now have a dedicated portal to manage their territory's operators/drivers.

- **Where to find it:**
  - Sidebar: **My Franchise → Operators Directory**
  - **Franchisee Home** (`/franchisee-home`): New **Operators Directory** button in the page header.
  - *Note:* If a franchisee visits `/admin/franchisees/operators`, they are automatically redirected to `/franchisee/operators`.
- **What franchisees can do:**
  - View territory KPIs (**Total**, **Active on Road**, **On Leave**, **Inactive**).
  - Search by name, internal ID, phone, or email, and filter by status (`All`, `Active`, `On Leave`, `Inactive`).
  - Click-to-dial (`tel:`) and click-to-email (`mailto:`) directly from the table.
  - **Add Operator:** Register a new driver (Given names, Surname, Title, Mobile phone, Email, Employment type, Territory). The system auto-generates an `OP-XXXXXX` ID with `Active` status and **immediately emails `dispatcher@mailplus.com.au`**.
  - **Inactivate Operator:** Mark an operator as `Inactive` with a **Reason**, **Effective Date**, and optional **Dispatch notes**. This **immediately emails `dispatcher@mailplus.com.au`** (and CCs the franchisee).

**If a franchisee asks:** *"How do I add or remove a driver?"*  
Direct them to **My Franchise → Operators Directory** (or the **Operators Directory** button on **Franchisee Home**). Let them know Dispatch is notified automatically when they add or inactivate an operator.

---

## 2. Franchisee Leave Register & Coverage Tracker

Several workflow improvements were made across `/franchisee/leave-register` and the new `/franchisee/leave-coverage` page:

- **New Leave & Coverage Tracker (`/franchisee/leave-coverage`):**
  - Available under **Network → Leave & Coverage Tracker** (and the user profile dropdown).
  - Automatically scoped to the franchisee's own territory (**My Territory Scope** / **Territory Coverage Health**), showing leave entries, no-leave declarations, and relief coverage status.
- **No-Leave Declarations & Holiday Cycles:**
  - Franchisees can declare **"No Leave"** for an upcoming holiday cycle (either directly on the Leave Register or via tokenized links in campaign emails).
  - Once confirmed, the No-Leave modal will **not** pop up again for that cycle on page reload, and displays a thank-you confirmation with a **Close** button.
- **State Public Holiday Detection & Warning:**
  - When submitting leave, the system checks Australian state public holidays for the franchisee's state.
  - If the selected dates fall **only** on public holidays, a warning confirmation dialog appears before submission so they don't submit unnecessary leave. Email notifications also include the public holiday details.
- **Operator-Level Relief Coverage & Inline Relief Driver Creation:**
  - Leave entries now track operator-level relief coverage.
  - Franchisees can create a new relief driver **inline** inside the Leave Register form without leaving the page.
- **Tokenized Email Links:**
  - Leave links in campaign, custom, and direct emails are tokenized so franchisees land on the Leave Register pre-scoped to their territory.

---

## 3. Finance, Commission & Financial Reporting Access

Important changes were made to what Franchisees see under **Finance & Accounting**:

- **Gated by Customer Invoicing Access:**
  - Franchisees **without** Customer Invoicing enabled (`customerInvoicingAccess`) no longer see **Finance & Accounting**, **Franchisee Commission**, or **Financial Reporting** in their sidebar, and will see **Access Restricted** if they navigate to those URLs directly.
- **Franchisee Commission (`/admin/franchisee-commission`) Shows "Coming Soon":**
  - For **all** Franchisee users (even those *with* Customer Invoicing enabled), **Franchisee Commission** currently displays a **"Franchisee Commission Portal — Coming Soon"** screen while monthly commission tracking is being finalised with the Finance team.
  - The screen includes a direct link to contact Finance (`accounts@mailplus.com.au`).
- **Financial Management Reporting (`/financial-reporting`):**
  - Franchisees **with** Customer Invoicing enabled can access **Financial Reporting**, automatically scoped to their own territory (network-wide **State** and **Franchisee** breakdown tabs/filters are hidden).

**If a franchisee asks:** *"Why do I see 'Coming Soon' on Franchisee Commission?"* or *"Why can't I see Finance & Accounting?"*  
- If they see **Coming Soon** on Commission: Explain that monthly commission views are currently being finalised with Finance and will be enabled shortly; they can email `accounts@mailplus.com.au` for commission queries in the meantime.  
- If they don't see **Finance & Accounting** at all: Their account does not currently have **Customer Invoicing** enabled.

---

## 4. Filter & Search UX Changes ("Apply Filters" & Manual Date Input)

To improve performance and prevent pages from reloading on every keystroke or dropdown change:

- **"Apply Filters" Button Across All Filter Regions:**
  - Affected franchisee pages include **Franchisee Home** (invoice filters), **Franchisee Leads**, **Operators Directory**, **Leave Register**, **Leave & Coverage Tracker**, **Scans**, **Scans Report**, **Run Schedules**, **Signed Customers**, and **Financial Reporting**.
  - Changing a search input, dropdown, or date filter stages the change (a **"Pending changes"** indicator appears) until the user clicks **Apply Filters** or presses `Enter` in a text search box.
  - A **Reset** button clears filters back to defaults.
  - *Note:* Top-level workflow tabs and clickable KPI summary cards still apply immediately.
- **Manual Date Typing:**
  - Date pickers and date range pickers now allow typing dates manually as well as picking from the calendar.
- **Searchable Dropdowns:**
  - Filter bar dropdowns are now searchable so users can type to find options quickly.

**If a franchisee asks:** *"I typed in the search box / changed a filter and the list didn't update!"*  
Remind them to click the **Apply Filters** button (or press `Enter` after typing in a search box).

---

## 5. Scans Report Performance & Navigation Polish

- **Faster Scans Report (`/scans/report`):**
  - Server-side and client-side caching optimizations were rolled out so repeat visits and filter changes load significantly faster.
- **Sidebar Visual Polish:**
  - Only the currently active navigation group is highlighted in yellow (`#eaf143`) with a left accent bar and active dot indicator.
  - Sidebar width was slightly increased (`17.5rem`) so section titles no longer truncate.
- **URL Normalization:**
  - Internal URLs were standardized (e.g. `/unassigned_calls` → `/unassigned-calls`, `/my-calls` → `/my-inbound-calls`, `/customer-success/cs-requests` → `/customer-success/requests`), with automatic redirects from old URLs so existing bookmarks continue to work.

---

## 6. Lead, SCF & Cancellation Lifecycle (Background Behavior)

- **Superseded SCFs Auto-Cancelled:** When a new Service Commencement Form (SCF) is created, manually uploaded, or accepted online for a lead/company, any older non-cancelled SCFs are automatically marked `Cancelled` (with a red `CANCELLED` badge), keeping only the latest valid agreement active.
- **Cancellation Automation:** Automated 1-day-prior cancellation reminders and automatic `Customer - Lost` status transitions on the effective cancellation date are now active, with processed timestamps recorded on company/lead profiles.
- **Ask Prospect+ AI (`/ask`):** Launched for internal staff only—intentionally hidden and blocked for Franchisee users.
