---
phase: 96-cs-request-customer-comms-and-enquiry-sync
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/app/customer-success/requests/[requestId]/page.tsx
  - src/components/customer-success/cs-request-detail-workspace.tsx
  - src/components/customer-success/cs-request-comms-panel.tsx
  - src/components/customer-success/cs-requests-dashboard.tsx
  - src/app/api/cs-requests/templates/route.ts
  - src/app/api/cs-requests/communicate/route.ts
  - src/lib/cs-request-comms-server.ts
  - src/lib/accounts-enquiry-helper.ts
autonomous: true
requirements:
  - CS-COMMS-01
  - CS-COMMS-02
  - CS-COMMS-03
  - CS-COMMS-04
  - CS-PAGE-01
must_haves:
  truths:
    - "Clicking Process on any CS request in /customer-success/requests navigates to a dedicated full-page workspace at /customer-success/requests/[requestId] instead of opening a cramped modal pop-up"
    - "The dedicated page follows MailPlus Design System & Impeccable Operate mode: light sage green (#d0dfcd) canvas, shared <PageHeader />, crisp white (#ffffff) cards, #095c7b primary accents, and tabular-nums for financial/rate data"
    - "CS team can send templated or custom emails to the customer directly from the page, pick a marketing template, view a live rendered preview with dynamic fields pre-filled, and add multiple TO/CC recipients via chips or company contact quick-picks"
    - "CS team can initiate a call (desktop dialer or Mobile QR) and log a structured call outcome + notes directly from the page"
    - "CS team can capture notes at any time from the page, updating the customer record activity/history, cs_requests outreachHistory, and any linked accounts_enquiries timeline and reporting (nextStepComments / latest correspondence)"
    - "Every CS email, call, and note is logged to the customer record (companies & leads activity/emails), cs_requests outreachHistory, and any linked accounts_enquiries timeline, sarahFollowUpAttempts, and emailsSent so it feeds into Account Enquiries reporting"
  artifacts:
    - path: "src/app/customer-success/requests/[requestId]/page.tsx"
      provides: "Authenticated route for dedicated CS Request processing & outreach workspace"
    - path: "src/components/customer-success/cs-request-detail-workspace.tsx"
      provides: "2-column Operate workspace replacing the Process pop-up modal (Request Context + Processing Form on left; Customer Outreach + Live Timeline on right)"
    - path: "src/components/customer-success/cs-request-comms-panel.tsx"
      provides: "Customer Outreach panel (Email Composer with Template Picker, Live Preview, Contact Picker, Multi-TO/CC chips + Call Dialer & Outcome Logger)"
    - path: "src/app/api/cs-requests/templates/route.ts"
      provides: "Lists available marketing email templates for CS request outreach"
      exports: ["GET"]
    - path: "src/lib/cs-request-comms-server.ts"
      provides: "Server helper to dispatch CS customer emails, log calls, capture CS notes, update companies/leads activity & emails, and sync linked accounts_enquiries timeline + sarahFollowUpAttempts + emailsSent + reporting fields"
      exports: ["sendCsRequestCustomerEmail", "logCsRequestCustomerCall", "addCsRequestNote"]
    - path: "src/app/api/cs-requests/communicate/route.ts"
      provides: "Authenticated POST endpoint for sending CS customer email or logging CS call"
      exports: ["POST"]
  key_links:
    - from: "src/components/customer-success/cs-requests-dashboard.tsx"
      to: "/customer-success/requests/[requestId]"
      via: "Process / View button navigates to dedicated page instead of opening process modal"
    - from: "src/components/customer-success/cs-request-comms-panel.tsx"
      to: "/api/accounts-enquiries/customer-contacts"
      via: "Fetches company contacts for one-click TO/CC selection and phone numbers"
    - from: "src/lib/cs-request-comms-server.ts"
      to: "accounts_enquiries"
      via: "Matches by sourceEnquiryId, csRequestDocId, or open enquiry leadId and appends timeline + sarahFollowUpAttempts + emailsSent"
---

# Phase 96: Dedicated CS Request Workspace, Customer Outreach & Account Enquiry Sync

## Goal
Replace the cramped Process Request pop-up modal in `CSRequestsDashboard` with a **dedicated full-page Operate workspace** at `/customer-success/requests/[requestId]`, giving the Customer Success team (Sarah) proper room to review request context, process cancellations/service changes/fuel surcharge updates, **email** customers (with template selection, pre-filled dynamic preview, multi-TO/CC chips, and company contact picking), and **call** customers — with all outreach automatically tracked on the customer record and synced to any linked Account Enquiry timeline & reporting.

---

## Impeccable Operate Mode & UI/UX Pro Max Design Spec

### 1. Page Shell & Visual Hierarchy (`/customer-success/requests/[requestId]`)
- **Canvas & Chrome**:
  - Outer page canvas strictly `bg-[#d0dfcd]` (MailPlus sage green).
  - Top breadcrumb bar (`← Back to CS Requests`) + shared `<PageHeader />` (`@/components/ui/page-header`) showing `{companyName}` and subtitle with Request Type badge (`Cancellation Request` / `Service Change Request`), Status badge (`Pending` / `Saved` / `Service Change Processed` / `Cancelled`), Source badge (`Accounts Enquiry`, `Public Portal`, `Company Profile`, etc.), and quick links to **Company Profile** (`/companies/[leadId]`) and **Linked Accounts Enquiry** (when `sourceEnquiryId` exists).
- **2-Column Responsive Grid (`max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6`)**:
  - **Left Column (`lg:col-span-7`) — Request Context & Processing Workbench**:
    1. **Request Summary & Customer Snapshot Card** (`bg-white rounded-xl border border-slate-200`):
       - Key metadata grid (`tabular-nums`): Requested By, Captured By, Requested Date, Franchisee, Current MRR vs New MRR, Current Fuel Surcharge Rate badge, Original Notes, and Proof Attachments (with upload/remove).
    2. **Processing Form Card** (`bg-white rounded-xl border border-slate-200`):
       - **For Service Change Requests**: Service line editor, Effective Date & Future-Scheduled vs Immediate indicator, **New Fuel Surcharge Rate (%)** (with current rate badge), Resolution Notes, Franchisee Notification Email recipients, and `Apply Service Changes` / `Dismiss` actions.
       - **For Cancellation Requests**: `Save Customer (Retention)` vs `Confirm Cancellation` toggle, Cancellation Type, Retention Strategy, Saved/Effective Date, Commission switch, **New Fuel Surcharge Rate (%)** (with current rate badge), Acceptance Method (`Offline Upload` vs `Electronic Resell Quote`), Cancellation Theme/Why/Reason picker, Franchisee Notification Email recipients, and primary Submit CTA.
  - **Right Column (`lg:col-span-5 lg:sticky lg:top-6 space-y-6`) — Customer Outreach & Timeline**:
    1. **Customer Outreach Card (`CsRequestCommsPanel`, `bg-white rounded-xl border border-slate-200`)**:
       - Segmented toggle: **Send Email** | **Call & Log** | **Add Note**
       - **Send Email**:
         - **Company Contacts Quick-Picker**: Fetches `/api/accounts-enquiries/customer-contacts?leadId=...`; displays each contact (`Name · Role · email`) with one-click `+ To` and `+ CC` pills.
         - **Multi-Recipient TO & CC Chips**: Removable email chips with inline validation, Enter/comma-to-add, explicit `+ Add` button, and quick-add staff CC pills (`+ sarah.hart@mailplus.com.au`, `+ accounts@mailplus.com.au`).
         - **Template Selector + Mode Toggle (`Template` vs `Custom`)**: Searchable/grouped template selector from `GET /api/cs-requests/templates` + dynamic field pre-fill (`CompanyName`, `ContactName`, `CurrentRate`, `OfferedRate`, `EffectiveDate`, `RequestType`, `SenderName`) + **Live HTML Preview** (`Show/Hide Preview` or expand modal for full-width review).
       - **Call & Log**:
         - Phone numbers from `cs_requests` + fetched company contacts.
         - `Dial Now` (`initiateOutboundCall`) + `Mobile QR` dialer.
         - Structured Call Outcome pills (`Connected — Discussed`, `No Answer / Voicemail`, `Callback Requested`, `Customer Agreed`, `Customer Declined`) + Notes + `Log Call & Update Timeline` button.
       - **Add Note**:
         - Note category selector (`General Note`, `Customer Update`, `Franchisee Update`, `Next Step / Follow-up`) + Note textarea (`<Label htmlFor>`) + `Save Note to Record & Timeline` button.
    2. **Unified Outreach & Activity Timeline Card** (`bg-white rounded-xl border border-slate-200`):
       - Chronological feed of emails sent, calls logged, CS notes captured, and linked Account Enquiry timeline entries, with clear author/timestamp/channel badges and empty-state guidance.

### 2. Accessibility & Operate Guardrails
- Explicit `<Label htmlFor>` on every form input; no placeholder-only fields.
- Visible `focus-visible:ring-2 focus-visible:ring-[#095c7b]` on all interactive controls.
- Skeleton loading state while fetching request + company + contacts; inline error banner with retry if `cs_requests/{requestId}` is missing.
- `150–250ms` state-only transitions; no decorative motion.

---

## Execution Plan (Tracer-First Vertical Slices)

<task type="auto" mode="tracer">
  <name>Task 1: Backend Templates + Communicate API + Account Enquiry Sync</name>
  <files>
    src/app/api/cs-requests/templates/route.ts
    src/lib/cs-request-comms-server.ts
    src/app/api/cs-requests/communicate/route.ts
    src/lib/accounts-enquiry-helper.ts
  </files>
  <action>
    1. Create `GET /api/cs-requests/templates` returning `marketing_templates` with campaign names (prioritizing CS/Retention/Fuel Surcharge templates, plus all active templates).
    2. Create `src/lib/cs-request-comms-server.ts` with:
       - `sendCsRequestCustomerEmail`: sends email via `sendPhysicalEmail` (supporting multiple `to` and `cc`, `customFrom`, `subject`, `html`, attachments), logs to `companies/{leadId}/emails` & `activity` (and `leads/{leadId}` if present), updates `cs_requests/{csRequestId}` (`emailsSentCount`, `lastEmailSentAt`, `outreachHistory`), and if linked to an `accounts_enquiries` doc (by `sourceEnquiryId`, `csRequestDocId`, or open enquiry matching `leadId`), appends to `accounts_enquiries.emailsSent`, `accounts_enquiries.timeline`, updates `firstAccountsReplyAt` / `updatedAt`, and records a `sarahFollowUpAttempts` entry (`method: 'email'`).
       - `logCsRequestCustomerCall`: logs call activity to `companies/{leadId}/activity` (and `leads/{leadId}`), increments `callsCount` & appends to `cs_requests.outreachHistory`, and if linked to an `accounts_enquiries` doc, appends a `sarahFollowUpAttempts` entry (`method: 'phone'`, `outcome`, `notes`, `phoneNumber`, `telephonyProvider`) and `timeline` entry.
       - `addCsRequestNote`: logs note activity (`type: 'Note'`) to `companies/{leadId}/activity` (and `leads/{leadId}`), appends to `cs_requests.outreachHistory` + updates `lastNoteAt`/`lastNoteBy`, and if linked to an `accounts_enquiries` doc, appends a `timeline` entry (`'Customer Success note added'`) and updates `nextStepComments` & `updatedAt` so it appears in `/admin/accounts-enquiries/reporting`.
    3. Create `POST /api/cs-requests/communicate` authenticated via `requireUser(req)` routing `action: 'send_email' | 'log_call' | 'add_note'` to `cs-request-comms-server.ts`.
    4. In `src/lib/accounts-enquiry-helper.ts`, ensure `getWeeklyEnquiriesReport` includes CS-sent outreach emails, `sarahFollowUpAttempts`, and CS notes (`nextStepComments` / `timeline` / `latestCorrespondenceAt`) so Account Enquiries reporting reflects all CS outreach and notes.
  </action>
  <verify>
    `npx tsc --noEmit` passes on all new/modified server files; `npx tsx --test src/lib/accounts-enquiry-helper.test.ts` passes.
  </verify>
  <done>
    API routes and server helpers compile cleanly and sync emails + calls to customer records and linked accounts_enquiries.
  </done>
</task>

<task type="auto">
  <name>Task 2: Customer Outreach Panel Component (CsRequestCommsPanel)</name>
  <files>
    src/components/customer-success/cs-request-comms-panel.tsx
  </files>
  <action>
    Build `CsRequestCommsPanel` following Impeccable Operate mode + UI/UX Pro Max:
    - Fetch company contacts from `/api/accounts-enquiries/customer-contacts?leadId=...` and templates from `/api/cs-requests/templates`.
    - Implement multi-TO and multi-CC chip inputs with email validation + one-click contact picker pills (`+ To`, `+ CC`).
    - Implement template selector + `Template` / `Custom` mode + dynamic placeholder substitution (`CompanyName`, `ContactName`, `CurrentRate`, `OfferedRate`, `EffectiveDate`, `RequestType`, `SenderName`) + live HTML preview panel.
    - Implement Call & Log sub-view with Dial Now (`initiateOutboundCall`), Mobile QR trigger, call outcome selector, and notes logger.
    - Implement Add Note sub-view with category selector, note textarea, and save action.
    - Render the Unified Outreach & Activity Timeline below the composer.
  </action>
  <verify>
    `npx tsc --noEmit` reports zero errors in `cs-request-comms-panel.tsx`.
  </verify>
  <done>
    Reusable `CsRequestCommsPanel` component is ready for the dedicated detail page.
  </done>
</task>

<task type="auto">
  <name>Task 3: Dedicated CS Request Processing Page & Dashboard Navigation</name>
  <files>
    src/app/customer-success/requests/[requestId]/page.tsx
    src/components/customer-success/cs-request-detail-workspace.tsx
    src/components/customer-success/cs-requests-dashboard.tsx
  </files>
  <action>
    1. Create `src/app/customer-success/requests/[requestId]/page.tsx` with role guard (`['admin', 'Customer Success', 'Marketing Manager']`) rendering `CsRequestDetailWorkspace`.
    2. Build `CsRequestDetailWorkspace` (`src/components/customer-success/cs-request-detail-workspace.tsx`) by moving the Process Request workbench (Service Change + Cancellation Save/Cancel + Resell + Fuel Surcharge Rate) out of the pop-up modal into the 2-column `#d0dfcd` full-page layout with `<PageHeader />`, alongside `CsRequestCommsPanel` in the right sticky column.
    3. Update `CSRequestsDashboard` (`src/components/customer-success/cs-requests-dashboard.tsx`) so clicking **Process** on any row navigates to `/customer-success/requests/${req.id}` (via Next.js `Link` / `router.push`), removing the cramped Process pop-up dialog.
    4. Run `/Users/ankithravindran/.gemini/config/skills/impeccable/scripts/impeccable detect --json` on the changed UI files after implementation.
  </action>
  <verify>
    `npx tsc --noEmit` passes with 0 errors across the new page, workspace, comms panel, and dashboard.
  </verify>
  <done>
    Clicking Process opens the full-page `/customer-success/requests/[requestId]` workspace where Sarah can review full context, process the request (including fuel surcharge), email with template preview & contact picker, and call/log — all tracked in the customer record and Account Enquiries timeline/reporting.
  </done>
</task>

## Verification
- `npx tsc --noEmit` (zero errors in all modified/added files)
- `npx tsx --test src/lib/accounts-enquiry-helper.test.ts`
- `/Users/ankithravindran/.gemini/config/skills/impeccable/scripts/impeccable detect --json src/app/customer-success/requests/[requestId]/page.tsx src/components/customer-success/cs-request-detail-workspace.tsx src/components/customer-success/cs-request-comms-panel.tsx`
- Manual smoke check on `/customer-success/requests` -> click **Process** -> `/customer-success/requests/[requestId]`:
  1. Verify `#d0dfcd` page background, `<PageHeader />`, and 2-column layout.
  2. Pick a contact from company contacts, add TO/CC chips, select a template, verify dynamic fields in live preview, send email.
  3. Trigger Dial / log call outcome.
  4. Add a CS note and verify it appears in the Unified Timeline.
  5. Verify `companies/{leadId}/activity` & `emails`, `cs_requests/{id}`, and linked `accounts_enquiries/{enquiryId}` timeline + `/admin/accounts-enquiries/reporting` reflect the email, call, and note.
