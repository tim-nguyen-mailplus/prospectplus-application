---
phase: 107-cs-to-am-escalation-and-service-rate-updates
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/types.ts
  - src/lib/accounts-enquiry-types.ts
  - src/lib/accounts-enquiry-helper.ts
  - src/lib/accounts-enquiry-helper.test.ts
  - src/lib/accounts-enquiry-server.ts
  - src/app/api/accounts-enquiries/am-users/route.ts
  - src/app/api/cs-requests/escalate-am/route.ts
  - src/app/api/cs-requests/[requestId]/am-resolve/route.ts
  - src/components/customer-success/cs-request-detail-workspace.tsx
  - src/components/customer-success/cs-requests-dashboard.tsx
  - src/components/accounts-enquiries/accounts-enquiries-dashboard.tsx
  - src/components/accounts-enquiries/enquiry-detail-drawer.tsx
  - src/components/accounts-enquiries/weekly-report-panel.tsx
  - src/components/accounts-enquiries/excel-master-report-table.tsx
  - src/app/account-manager/escalations/page.tsx
  - src/app/account-manager/escalations/[requestId]/page.tsx
  - src/components/account-manager/am-escalations-dashboard.tsx
  - src/components/account-manager/am-escalation-workspace.tsx
  - src/components/account-manager/am-overview-dashboard.tsx
  - src/components/lead-profile.tsx
autonomous: true
requirements:
  - CS-AM-01
  - CS-AM-02
  - CS-AM-03
  - CS-AM-04
  - CS-AM-05

must_haves:
  truths:
    - "CS team can escalate any open CS Request to a specific Account Manager (with reasons and context notes) from /customer-success/requests/[requestId], setting status to 'Escalated to AM' and recording amEscalation metadata"
    - "CS Requests dashboard (/customer-success/requests) and detail workspace clearly display 'Escalated to AM' status, assigned AM name, and escalation context"
    - "When a CS Request originated from Accounts Enquiries (or is linked via sourceEnquiryId / csRequestDocId), escalating to AM updates the linked accounts_enquiries doc with amTrack, status 'am_followup', owner 'AM', and timeline entry — preserving the full chain Accounts Enquiry -> Sarah (CS) -> AM"
    - "Accounts Enquiries page (/admin/accounts-enquiries) and Accounts Enquiries Reporting page (/admin/accounts-enquiries/reporting) display the full Accounts -> Sarah -> AM escalation chain, AM owner/status pills, funnel stage ('With AM (Escalated)'), audit drawer details, and CSV export columns"
    - "Account Managers have a dedicated AM Escalations workbench (/account-manager/escalations & /account-manager/escalations/[requestId]) where they can communicate with the customer, change rates, change frequency, add/delete services, update Fuel Surcharge (FS % with NetSuite sync), or send a Resell SCF quote — with all changes synced back to cs_requests, companies/leads, and accounts_enquiries"
  artifacts:
    - path: "src/app/api/accounts-enquiries/am-users/route.ts"
      provides: "Lists active Account Manager users from Firestore users collection for escalation assignment"
      exports: ["GET"]
    - path: "src/app/api/cs-requests/escalate-am/route.ts"
      provides: "Authenticated POST endpoint to escalate a CS Request to an AM, log outreach/activity, notify AM, and sync linked accounts_enquiries"
      exports: ["POST"]
    - path: "src/app/api/cs-requests/[requestId]/am-resolve/route.ts"
      provides: "Authenticated POST endpoint allowing assigned AM (or Admin/CS) to apply rate/frequency/service changes and FS updates (with NetSuite sync), or hand back to CS, and sync outcome to accounts_enquiries"
      exports: ["POST"]
    - path: "src/app/account-manager/escalations/page.tsx"
      provides: "AM Escalations queue page for Account Managers"
    - path: "src/app/account-manager/escalations/[requestId]/page.tsx"
      provides: "Dedicated AM Escalation workspace for discussing & applying rate, frequency, service, and FS updates"
    - path: "src/components/account-manager/am-escalation-workspace.tsx"
      provides: "2-column Operate workspace with CS escalation context, ServiceScheduleEditor + Fuel Surcharge editor, Resell SCF trigger, and CsRequestCommsPanel"
  key_links:
    - from: "src/components/customer-success/cs-request-detail-workspace.tsx"
      to: "/api/cs-requests/escalate-am"
      via: "Escalate to AM dialog submits assigned AM, reasons, and notes"
    - from: "src/app/api/cs-requests/escalate-am/route.ts"
      to: "accounts_enquiries"
      via: "Matches by sourceEnquiryId, csRequestDocId, or open leadId and sets amTrack + status 'am_followup' + owner 'AM'"
    - from: "src/components/account-manager/am-escalation-workspace.tsx"
      to: "/api/cs-requests/[requestId]/am-resolve"
      via: "AM applies rate/frequency/service/FS changes or hands proposal back to CS"
    - from: "src/app/api/cs-requests/[requestId]/am-resolve/route.ts"
      to: "src/lib/cs-fuel-surcharge-server.ts"
      via: "Calls applyCsFuelSurchargeUpdate when FS rate changes, syncing Firestore, invoice_templates, history, and NetSuite"
---

# Phase 107: CS-to-AM Escalation Workflow, Multi-Page Tracking & AM Rate/Service/FS Updates

## Objective
Enable Customer Success (Sarah) to escalate CS Requests requiring commercial/rate/service negotiation to Account Managers (AMs), track the full escalation chain (`Accounts Enquiry -> Sarah (CS) -> AM`) across CS Requests, Accounts Enquiries, and Accounts Enquiry Reporting, and empower AMs to directly update rates, service frequency, add/delete services, and update Fuel Surcharge (`FS`)—or issue a Resell SCF quote—from a dedicated AM Escalations workspace.

---

## Architecture & End-to-End Process

### 1. Escalation State Model (`cs_requests` + `accounts_enquiries`)
- **`cs_requests` (`CSRequest` in `src/lib/types.ts`)**:
  - Extend `status` union with `'Escalated to AM'` (treated as open/unprocessed in `UNPROCESSED_CS_REQUEST_STATUSES` in `src/lib/accounts-enquiry-server.ts` so linked enquiries cannot be closed prematurely).
  - Add `amEscalation?: CsAmEscalation`:
    - `status: 'pending' | 'in_progress' | 'resolved' | 'returned_to_cs'`
    - `escalatedAt: string`, `escalatedBy: string`, `escalatedByEmail?: string`
    - `assignedAmName: string`, `assignedAmEmail: string`, `assignedAmUid?: string`
    - `reasons: string[]` (e.g. `'rate_negotiation'`, `'frequency_or_scope'`, `'fuel_surcharge_review'`, `'add_remove_services'`, `'competitor_retention'`)
    - `notes: string`
    - `resolvedAt?: string`, `resolvedBy?: string`, `resolutionAction?: 'applied_by_am' | 'resell_scf_sent' | 'returned_to_cs'`, `resolutionNotes?: string`, `appliedChangesSummary?: string`, `scfId?: string`
- **`accounts_enquiries` (`AccountsEnquiry` in `src/lib/accounts-enquiry-types.ts`)**:
  - Add `AmTrackState` (`enabled: boolean`, `status: 'not_required' | 'pending' | 'in_progress' | 'resolved'`, `assignedToName?`, `assignedToEmail?`, `escalatedAt?`, `escalatedBy?`, `reasons?`, `notes?`, `outcome?`, `resolvedAt?`, `resolvedBy?`).
  - Add `'am_followup'` to `AccountsEnquiryStatus` and `'AM'` to `AccountsEnquiryOwner`.
  - Add `amTrack?: AmTrackState` to `AccountsEnquiry` alongside `csTrack` and `financeFranchiseeTrack`—preserving the full multi-hop history (`Accounts Enquiry -> Sarah (CS) -> AM`).

### 2. Design & UX Standards
- All new pages (`/account-manager/escalations` and `/account-manager/escalations/[requestId]`) use the MailPlus sage green canvas (`bg-[#d0dfcd]`), shared `<PageHeader />` (`@/components/ui/page-header`), crisp white (`bg-white`) cards, `#095c7b` primary accents, `tabular-nums` for MRR/rates/FS, and `useStagedFilters` + `ApplyFiltersButton` for filter bars.

---

## Tasks

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Extend CS Request & Accounts Enquiry types, helper metadata, and reporting metrics for AM escalations</name>
  <files>
    src/lib/types.ts
    src/lib/accounts-enquiry-types.ts
    src/lib/accounts-enquiry-helper.ts
    src/lib/accounts-enquiry-helper.test.ts
  </files>
  <action>
    1. In `src/lib/types.ts`:
       - Add `CsAmEscalation` interface and optional `amEscalation?: CsAmEscalation`, `source?: string`, `sourceEnquiryId?: string`, `newFuelSurchargeRate?: number`, `outreachHistory?: any[]` to `CSRequest`.
       - Include `'Escalated to AM'` in `CSRequest['status']`.
    2. In `src/lib/accounts-enquiry-types.ts`:
       - Add `AmTrackState` interface.
       - Add `'am_followup'` to `AccountsEnquiryStatus` and `'AM'` to `AccountsEnquiryOwner`.
       - Add `amTrack?: AmTrackState` to `AccountsEnquiry`.
       - Extend `WeeklyEnquiryReportMetrics`: add `amFollowup: number` to `funnelCounts.byOpenStage`, `amEscalatedCount: number` to `atRisk`, and `escalatedToAm?: boolean`, `dateEscalatedToAm?: string`, `assignedAmName?: string`, `amEscalationReasonLabel?: string`, `amOutcomeLabel?: string`, `escalationChainLabel?: string` to `WeeklyEnquiryReportRow`.
    3. In `src/lib/accounts-enquiry-helper.ts`:
       - Add `'am_followup'` to `STATUS_METADATA_MAP` (`label: 'Escalated to AM'`, `owner: 'AM'`, `colorCode: 'amber'`).
       - Update `isDualTeamEnquiry` / add `getEscalationChainLabel(enquiry)` returning e.g. `'Accounts → Sarah → AM (Name)'` when both `csTrack` (or `isStraightToSarah`) and `amTrack?.enabled` are present.
       - Update `calculateWeeklyEnquiryMetrics` to populate `funnelCounts.byOpenStage.amFollowup`, `atRisk.amEscalatedCount`, and the new AM escalation fields on each `WeeklyEnquiryReportRow`.
    4. Add unit tests in `src/lib/accounts-enquiry-helper.test.ts` covering `'am_followup'` metadata, `getEscalationChainLabel`, and `calculateWeeklyEnquiryMetrics` AM funnel/row counts.
  </action>
  <verify>
    <automated>npx tsx --test src/lib/accounts-enquiry-helper.test.ts</automated>
  </verify>
  <done>Types, helper metadata, escalation chain formatter, and weekly reporting calculations support AM escalations with passing unit tests.</done>
</task>

<task type="auto">
  <name>Task 2: Server APIs for AM user lookup, CS-to-AM escalation, AM resolution (rate/freq/service/FS), and enquiry sync</name>
  <files>
    src/app/api/accounts-enquiries/am-users/route.ts
    src/app/api/cs-requests/escalate-am/route.ts
    src/app/api/cs-requests/[requestId]/am-resolve/route.ts
    src/lib/accounts-enquiry-server.ts
  </files>
  <action>
    1. Create `GET /api/accounts-enquiries/am-users` (`src/app/api/accounts-enquiries/am-users/route.ts`) mirroring `cs-users/route.ts` to return active users with role `'Account Manager'` / `'Account Managers'` (`uid`, `displayName`, `email`).
    2. In `src/lib/accounts-enquiry-server.ts`:
       - Add `'Escalated to AM'` to `UNPROCESSED_CS_REQUEST_STATUSES` so `isLinkedCsRequestPending` and `reconcilePendingCsEnquiries` treat AM-escalated requests as open.
       - Update `syncCsOutcomeToAccountsEnquiry` so when a CS Request resolves, `amTrack.status` (if enabled) is also marked `'resolved'` with `resolvedAt`/`resolvedBy`/`outcome`, and `csTrack.status` is marked `'resolved'`.
    3. Create `POST /api/cs-requests/escalate-am` (`src/app/api/cs-requests/escalate-am/route.ts`):
       - Authenticate with `requireUser(req, { allowedRoles: ['admin', 'superadmin', 'super user', 'Customer Success', 'Marketing Manager'] })`.
       - Validate `{ requestId, assignedAmName, assignedAmEmail, assignedAmUid?, reasons, notes }`.
       - Update `cs_requests/{requestId}` (and `cancellations/{requestId}` if it exists) with `status: 'Escalated to AM'`, `amEscalation` (`status: 'pending'`, timestamps, actor, AM details, reasons, notes), and append an `outreachHistory` entry (`type: 'am_escalation'`).
       - Log a `Note` / `Escalation` activity on `companies/{leadId}` (and `leads/{leadId}`).
       - Find linked `accounts_enquiries` doc(s) (via `sourceEnquiryId`, `csRequestDocId`, or open `leadId`) and update them with `status: 'am_followup'`, `owner: 'AM'`, `currentHandler: assignedAmName`, `accountManager: assignedAmName`, `accountManagerEmail: assignedAmEmail`, `amTrack: { enabled: true, status: 'pending', ... }`, `csTrack` set to `'in_progress'` (if enabled), `previousState` snapshot, and a timeline entry (`"Escalated from CS to AM (${assignedAmName})"`).
       - Send notification email to `assignedAmEmail` (CC Sarah/CS actor) with direct link to `/account-manager/escalations/${requestId}`.
    4. Create `POST /api/cs-requests/[requestId]/am-resolve` (`src/app/api/cs-requests/[requestId]/am-resolve/route.ts`):
       - Authenticate with `requireUser(req, { allowedRoles: ['Account Manager', 'Account Managers', 'admin', 'superadmin', 'super user', 'Customer Success'] })`.
       - Verify `cs_requests/{requestId}` exists and has `amEscalation` (or caller is Admin/CS).
       - Support `mode`:
         - `'apply_changes'`:
           - Accept `updatedServices`, `effectiveDate`, `newFuelSurchargeRate`, `resolutionNotes`, `outcome` (`'service_change'` | `'saved'`), and `finalizeRequest` (`boolean`, default `true`; if `false`, saves proposal/changes & hands back to CS with `status: 'In Progress'` and `amEscalation.status: 'returned_to_cs'`).
           - When `updatedServices` are provided: if `effectiveDate > today` (Sydney date), stage `scheduledServiceChange` on `companies/{leadId}` & `leads/{leadId}`; otherwise update `services`, `monthlyValue`, `mrr`, `estimatedMrr`, `serviceHistory`, and `serviceChangeRequested: false`.
           - When `newFuelSurchargeRate` differs from current FS: call `applyCsFuelSurchargeUpdate` (`src/lib/cs-fuel-surcharge-server.ts`) to update `companies`, `leads`, `fuelSurchargeHistory`, `invoice_templates`, and NetSuite (`updateCustomer`).
           - Update `cs_requests/{requestId}` (`amEscalation.status = finalizeRequest ? 'resolved' : 'returned_to_cs'`, `appliedChangesSummary`, `newMRR`, `mrrDelta`, `newFuelSurchargeRate`, `status = finalizeRequest ? (outcome === 'saved' ? 'Saved' : 'Service Change Processed') : 'In Progress'`).
           - If `finalizeRequest`, call `syncCsOutcomeToAccountsEnquiry`; otherwise update linked `accounts_enquiries` `amTrack.status = 'resolved'`, `status = 'sarah_cancellation_risk'`, `owner = 'Sarah'`, `currentHandler = assignedCsUserName`, and append timeline entry.
           - Send IT/Franchisee/CS notification email as appropriate.
         - `'link_resell_scf'`:
           - Records `scfId` on `amEscalation` (`resolutionAction: 'resell_scf_sent'`, `status: 'in_progress'`), logs timeline entry on `cs_requests` and linked `accounts_enquiries`.
         - `'return_to_cs'`:
           - Sets `amEscalation.status = 'returned_to_cs'`, `cs_requests.status = 'In Progress'`, returns linked `accounts_enquiries` `owner` to `'Sarah'` (`sarah_cancellation_risk`), and logs timeline entry.
  </action>
  <verify>
    <automated>./node_modules/.bin/tsc --noEmit 2>&1 | grep -E "am-users|escalate-am|am-resolve|accounts-enquiry-server" || echo "OK"</automated>
  </verify>
  <done>All server endpoints and enquiry sync helpers compile cleanly and handle AM escalation, service/rate/FS updates with NetSuite sync, and handback to CS.</done>
</task>

<task type="auto">
  <name>Task 3: CS Requests UI — Escalate to AM action and escalation status visibility</name>
  <files>
    src/components/customer-success/cs-request-detail-workspace.tsx
    src/components/customer-success/cs-requests-dashboard.tsx
  </files>
  <action>
    1. In `src/components/customer-success/cs-request-detail-workspace.tsx`:
       - Add an **"Escalate to AM"** button in the header/processing card when status is `'Pending'` or `'In Progress'`.
       - Add an **Escalate to Account Manager** dialog fetching `GET /api/accounts-enquiries/am-users`, pre-selecting the company's `accountManagerEmail` if available, with Escalation Reason checkboxes (`Rate / Pricing Negotiation`, `Service Frequency / Scope`, `Fuel Surcharge (FS) Review`, `Add / Remove Services`, `Retention / Competitor Threat`), Notes textarea, and submit calling `POST /api/cs-requests/escalate-am`.
       - When `reqDoc.status === 'Escalated to AM'` or `reqDoc.amEscalation` is present, render an **"Escalated to AM: {assignedAmName}"** status banner card showing status (`Pending AM Review` / `AM In Progress` / `Returned to CS` / `AM Resolved`), reasons, notes, `appliedChangesSummary`, and a link to `/account-manager/escalations/${reqDoc.id}`.
    2. In `src/components/customer-success/cs-requests-dashboard.tsx`:
       - Add `'Escalated to AM'` to the status filter options (and include `'Escalated to AM'` in an `'Open (Pending + Escalated)'` or keep `'Pending'` + `'Escalated to AM'` clearly selectable + add an `Escalated to AM` summary count pill).
       - In the table Status cell, render a distinct amber/indigo **`Escalated to AM`** badge with `→ {req.amEscalation?.assignedAmName}` subtitle when `req.status === 'Escalated to AM'`.
       - Show a **`Linked Enquiry`** badge/link (`/admin/accounts-enquiries?enquiryId=...`) when `req.sourceEnquiryId` is set.
  </action>
  <verify>
    <automated>./node_modules/.bin/tsc --noEmit 2>&1 | grep -E "cs-request-detail-workspace|cs-requests-dashboard" || echo "OK"</automated>
  </verify>
  <done>CS team can escalate requests to an AM and see clear Escalated to AM status across both the CS Requests list and detail workspace.</done>
</task>

<task type="auto">
  <name>Task 4: Accounts Enquiry & Reporting UI — Accounts -> Sarah -> AM chain and funnel tracking</name>
  <files>
    src/components/accounts-enquiries/accounts-enquiries-dashboard.tsx
    src/components/accounts-enquiries/enquiry-detail-drawer.tsx
    src/components/accounts-enquiries/weekly-report-panel.tsx
    src/components/accounts-enquiries/excel-master-report-table.tsx
  </files>
  <action>
    1. In `src/components/accounts-enquiries/accounts-enquiries-dashboard.tsx`:
       - Add `'AM Follow-up / Escalated'` queue scope tab & quick status filter matching `status === 'am_followup'` or `amTrack?.status in ['pending', 'in_progress']`.
       - Update `renderDualTrackPills` (multi-track pills) to render `AM: Pending | In Progress | Done` alongside `CS` and `Finance` pills, and show the chain indicator `Accounts → Sarah → AM ({name})` when both `csTrack` and `amTrack` are enabled.
    2. In `src/components/accounts-enquiries/enquiry-detail-drawer.tsx`:
       - In `Who's Working This Enquiry`, render the `amTrack` row and a visual **Escalation Chain** stepper (`Accounts Enquiry → Sarah (CS) → AM ({assignedToName})`) with timestamps, reasons, and notes, plus a quick link to `/account-manager/escalations/${enquiry.csRequestDocId}` when `csRequestDocId` exists.
    3. In `src/components/accounts-enquiries/weekly-report-panel.tsx`:
       - Add `"With AM (Escalated)"` (`metrics.funnelCounts.byOpenStage.amFollowup`) to the `Where Open Enquiries Sit` funnel and include AM in `Who Is Handling Open Enquiries`.
       - Add `Escalated to AM`, `Date escalated to AM`, `Assigned AM`, `AM Outcome`, and `Escalation Chain` columns to the CSV export.
    4. In `src/components/accounts-enquiries/excel-master-report-table.tsx`:
       - Update `getStatusPill` to render `'Open — With AM'` for `am_followup`.
       - Show `Accounts → Sarah → AM` chain badge in the Owner/Track column and add AM escalation details (`Date Escalated to AM`, `Assigned AM`, `AM Reason`, `AM Outcome`) in the expandable audit drawer.
  </action>
  <verify>
    <automated>./node_modules/.bin/tsc --noEmit 2>&1 | grep -E "accounts-enquiries-dashboard|enquiry-detail-drawer|weekly-report-panel|excel-master-report-table" || echo "OK"</automated>
  </verify>
  <done>Accounts Enquiry list, detail drawer, weekly report funnel, master table, and CSV export all display the full Accounts -> Sarah -> AM escalation chain.</done>
</task>

<task type="auto">
  <name>Task 5: AM Escalations Workbench (/account-manager/escalations) & Company Profile banner for rate, frequency, service & FS updates</name>
  <files>
    src/app/account-manager/escalations/page.tsx
    src/app/account-manager/escalations/[requestId]/page.tsx
    src/components/account-manager/am-escalations-dashboard.tsx
    src/components/account-manager/am-escalation-workspace.tsx
    src/components/account-manager/am-overview-dashboard.tsx
    src/components/lead-profile.tsx
  </files>
  <action>
    1. Create `src/app/account-manager/escalations/page.tsx` (role guard: `['Account Manager', 'Account Managers', 'admin', 'superadmin', 'super user', 'Customer Success']`) rendering `<AmEscalationsDashboard />`.
    2. Build `AmEscalationsDashboard` (`src/components/account-manager/am-escalations-dashboard.tsx`):
       - Uses `bg-[#d0dfcd]`, `<PageHeader />`, staged filters (`useStagedFilters` + `ApplyFiltersButton`), searchable AM & Franchisee dropdowns, and lists `cs_requests` with `amEscalation` (defaulting to current AM's assigned escalations, with an All Escalations toggle for managers/admins).
       - Each row shows Company, Source (`Accounts Enquiry` / `CS Request`), Escalated By & Date, Escalation Reasons, Current MRR & FS %, AM Status badge, and `Open Workspace` link to `/account-manager/escalations/[requestId]`.
    3. Create `src/app/account-manager/escalations/[requestId]/page.tsx` rendering `<AmEscalationWorkspace requestId={...} />`.
    4. Build `AmEscalationWorkspace` (`src/components/account-manager/am-escalation-workspace.tsx`):
       - 2-column Operate layout (`bg-[#d0dfcd]`, `<PageHeader />`, white cards):
         - **Left column**:
           1. Escalation Context Card (Company link, Linked Accounts Enquiry link, CS Escalation Reasons & Notes, Current MRR vs Proposed MRR, Current FS %).
           2. **Rate, Service, Frequency & FS Editor Card**:
              - Reuses `<ServiceScheduleEditor />` so the AM can change rates, change frequency (Mon–Fri / Adhoc), add services, or delete services, and pick an Effective Date.
              - Includes **New Fuel Surcharge Rate (%)** numeric input (showing current FS rate).
              - Includes Resolution Notes & two clear actions calling `POST /api/cs-requests/${requestId}/am-resolve`:
                - **Apply Changes & Resolve Escalation** (`finalizeRequest: true`)
                - **Save Changes & Hand Back to CS** (`finalizeRequest: false`)
              - Also includes **"Send Resell Quote (SCF)"** button opening `<ServiceSelectionDialog mode="Resell" />` (when not partner-restricted) and linking the generated `scfId` via `mode: 'link_resell_scf'`.
              - Also includes **"Return to CS Without Changes"** (`mode: 'return_to_cs'`).
         - **Right column (sticky)**:
           - Reuses `<CsRequestCommsPanel />` so AM emails, calls, and notes sync automatically to `cs_requests`, `companies`/`leads`, and linked `accounts_enquiries`.
    5. In `src/components/account-manager/am-overview-dashboard.tsx`:
       - Add an **"Escalated CS Requests"** quick-link/card pointing to `/account-manager/escalations` with the live count of pending AM escalations.
    6. In `src/components/lead-profile.tsx`:
       - When `activeCsRequest?.status === 'Escalated to AM'` (or `activeCsRequest?.amEscalation?.status` is `'pending' | 'in_progress'`), display an alert banner at the top of the Company Profile with a button **"Open AM Escalation Workspace"** linking to `/account-manager/escalations/${activeCsRequest.id}` so AMs can jump straight to rate/frequency/service/FS editing.
  </action>
  <verify>
    <automated>./node_modules/.bin/tsc --noEmit 2>&1 | grep -E "am-escalations|am-escalation-workspace|am-overview-dashboard|lead-profile" || echo "OK"</automated>
  </verify>
  <done>Account Managers have a dedicated queue and workspace to discuss and apply rate, frequency, service, and FS changes (or send Resell SCF quotes) for escalated CS requests, linked from AM Overview and Company Profile.</done>
</task>

</tasks>

## Verification
1. Run `npx tsx --test src/lib/accounts-enquiry-helper.test.ts` — all tests pass.
2. Run `npx tsc --noEmit` — zero TypeScript errors.
3. End-to-end flow check:
   - Log an Accounts Enquiry (`/admin/accounts-enquiries`) -> Escalate to Sarah (`cs_requests` created, `accounts_enquiries.status = 'sarah_cancellation_risk'`).
   - Open `/customer-success/requests/[requestId]` -> Click **Escalate to AM**, select AM + reasons + notes -> Verify CS Requests list/detail shows `Escalated to AM`, `/admin/accounts-enquiries` shows `Accounts → Sarah → AM`, and `/admin/accounts-enquiries/reporting` shows `With AM (Escalated)` in funnel + master table + CSV.
   - Open `/account-manager/escalations/[requestId]` as AM -> Edit rate/frequency/services & Fuel Surcharge -> Click **Apply Changes & Resolve Escalation** -> Verify `companies`/`leads` services & FS updated, NetSuite `updateCustomer` triggered for FS, `cs_requests` resolved, and `accounts_enquiries` `amTrack` & `csTrack` & reporting updated.
