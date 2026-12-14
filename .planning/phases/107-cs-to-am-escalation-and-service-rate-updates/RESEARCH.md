# Phase 107 Research: CS-to-AM Escalation, Cross-Page Tracking & AM Rate/Service/FS Updates

## Researched Codebase Facts

### 1. CS Requests (`cs_requests` & `cancellations`)
- **Types (`src/lib/types.ts:2195-2269`)**:
  - `CSRequest` has `status: 'Pending' | 'In Progress' | 'Completed' | 'Service Change Processed' | 'Saved' | 'Cancelled' | string`.
  - Runtime fields used by `CsRequestDetailWorkspace` (`src/components/customer-success/cs-request-detail-workspace.tsx:84-90`): `source`, `sourceEnquiryId`, `outreachHistory`, `newFuelSurchargeRate`, `_sourceCollection`.
- **Pages & Components**:
  - `src/app/customer-success/requests/page.tsx` -> `<CSRequestsDashboard />` (`src/components/customer-success/cs-requests-dashboard.tsx`).
  - `src/app/customer-success/requests/[requestId]/page.tsx` -> `<CsRequestDetailWorkspace />` (`src/components/customer-success/cs-request-detail-workspace.tsx`).
  - `CsRequestCommsPanel` (`src/components/customer-success/cs-request-comms-panel.tsx`) sends emails, logs calls, and captures notes via `POST /api/cs-requests/communicate` (`src/lib/cs-request-comms-server.ts`), syncing automatically to `cs_requests.outreachHistory`, `companies`/`leads` activity, and linked `accounts_enquiries` (`timeline`, `sarahFollowUpAttempts`, `emailsSent`).

### 2. Accounts Enquiries & Reporting (`accounts_enquiries`)
- **Types (`src/lib/accounts-enquiry-types.ts`)**:
  - `AccountsEnquiryStatus` (`68-82`) currently covers `'logged_not_actioned' | 'logged_explaining' | 'resolved_full_rate' | 'offer_sent' | 'offer_applied' | 'sarah_followup' | 'franchisee_followup' | 'sarah_cancellation_risk' | 'saved' | 'saved_service_change' | 'service_change_completed' | 'closed_credit_issued' | 'closed_no_change' | 'cancelled'`.
  - `AccountsEnquiryOwner` (`84`) is `'Accounts' | 'Sarah' | 'Franchisee'`.
  - Tracks currently modeled: `csTrack?: CsTrackState` (`39-49`) and `financeFranchiseeTrack?: FinanceFranchiseeTrackState` (`51-64`), plus `isParallelOwnership?: boolean`.
  - `AccountsEnquiry` (`198-315`) already stores `accountManager?: string`, `accountManagerEmail?: string`, `csRequestDocId?: string`, `cancellationDocId?: string`, and `timeline: AccountsEnquiryTimelineEntry[]`.
- **Sync & Guardrails (`src/lib/accounts-enquiry-server.ts`)**:
  - `escalateEnquiryToSarah` (`2199-2514`) creates `cs_requests` with `sourceEnquiryId` and writes `csRequestDocId` on `accounts_enquiries`.
  - `reconcilePendingCsEnquiries` (`682-794`) checks `UNPROCESSED_CS_REQUEST_STATUSES` (`'Pending'`, `'In Progress'`, `'Save Stage'`) so an enquiry cannot be marked closed while its linked CS Request is still open.
  - `syncCsOutcomeToAccountsEnquiry` (`3249-3434`, exposed at `POST /api/accounts-enquiries/sync-cs-outcome`) updates `accounts_enquiries` when a CS Request is resolved.
- **UI & Reporting**:
  - `AccountsEnquiriesDashboard` (`src/components/accounts-enquiries/accounts-enquiries-dashboard.tsx`) and `EnquiryDetailPanel` (`src/components/accounts-enquiries/enquiry-detail-drawer.tsx`) render `csTrack` & `financeFranchiseeTrack` pills and the `Who's Working This Enquiry` card.
  - `WeeklyReportPanel` (`src/components/accounts-enquiries/weekly-report-panel.tsx`) and `ExcelMasterReportTable` (`src/components/accounts-enquiries/excel-master-report-table.tsx`) render metrics computed by `calculateWeeklyEnquiryMetrics` (`src/lib/accounts-enquiry-helper.ts:639-1162`).

### 3. Account Manager (AM) Capabilities & Gaps
- **Account Manager Pages (`src/app/account-manager/`)**:
  - `overview`, `pipeline`, `multisites`, `reports`, `settings` — none currently surface CS escalations or allow editing company services/rates/FS.
- **Company Profile (`src/components/lead-profile.tsx`, mounted on `/companies/[id]`)**:
  - Direct service editing (`ManageServicesDialog`, `src/components/manage-services-dialog.tsx`) is restricted to `admin`, `Marketing Specialist`, and Accounting/Finance (`lead-profile.tsx:11204`).
  - Direct Fuel Surcharge (`FS`) editing (`handleOpenEditInvoicingRules`, `lead-profile.tsx:1883-2110`) is gated by `btnManageInvoicingRules` and `canManageCompanyInvoicingRules` (`src/lib/lead-permissions.ts:784-832`), which allow Admin/SuperAdmin/Finance only.
  - AMs can currently only:
    1. Submit a `Pending` CS Request via `/customer-request/[companyId]` (`btnRequestServiceChange`), or
    2. Send an electronic Resell SCF quote via `ServiceSelectionDialog` (`mode="Resell"`, `btnResellSendQuote`), where the FS checkbox only emails IT (`resell_billing_update_it`) without updating Firestore or NetSuite.
- **CS Fuel Surcharge & Service Change Persistence**:
  - `applyCsFuelSurchargeUpdate` (`src/lib/cs-fuel-surcharge-server.ts`) updates `companies`, `leads`, `fuelSurchargeHistory`, `invoice_templates`, AND syncs to NetSuite Script 1900 (`updateCustomer`).
  - `ServiceScheduleEditor` (`src/components/customer-success/service-schedule-editor.tsx`) already provides clean add/remove service, Mon–Fri/Adhoc frequency, rate, and rateType editing.
