---
phase: 101-partner-program-buckets-and-am-quote-restrictions
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/types.ts
  - src/lib/lead-stage-analytics.ts
  - src/components/bucket-breakdown-bar.tsx
  - src/lib/special-customer-utils.ts
  - src/lib/lead-permissions.ts
  - src/app/api/leads/create-special-customer-pair/route.ts
  - src/app/api/leads/request-partner-quote-it/route.ts
  - src/components/request-partner-quote-it-dialog.tsx
  - src/components/lead-products.tsx
  - src/components/lead-profile.tsx
  - src/lib/sales-commission-helper.ts
  - src/components/reports/revenue-analysis-client.tsx
  - src/components/account-manager/am-reports-dashboard.tsx
  - src/lib/special-customer-utils.test.ts
autonomous: true
requirements:
  - PP-BUCKET-01
  - PP-ASSIGN-01
  - PP-AM-VIEW-01
  - PP-AM-QUOTE-01
  - PP-IT-REQ-01
  - PP-REPORT-01
must_haves:
  truths:
    - "All 4 Partner Programs (Secure Cash, NeoPost, Iron Mountain, Dashback) are first-class LeadBucket values ('secure_cash', 'neopost', 'iron_mountain', 'dashback') with consistent labels and badges across the app"
    - "Both the Main (Parent Company) and End-Customer accounts in a partner program are placed in their partner program bucket and do NOT get assigned to Account Managers (accountManagerAssigned left blank)"
    - "Account Managers can still view Partner Program companies and leads (main and end-customer) in profile views and lookups"
    - "Account Managers CANNOT send out quotes / SCFs / Resell quotes on Partner Program accounts (main or end-customer); standard quote triggers are replaced/blocked with a 'Request Quote from MailPlus IT' action"
    - "Submitting 'Request Quote from MailPlus IT' sends a branded notification email to mailplusit@mailplus.com.au (CC'ing the requesting AM) with account/partner/counterpart context and logs an activity entry on the record"
    - "Sales Commission excludes Dashback alongside Secure Cash, NeoPost, Iron Mountain, and LPO"
    - "AM Reporting and Revenue Analysis exclude Partner Program accounts by default, with a staged 'Include Partner Programs' filter toggle so users can add them back in"
  artifacts:
    - path: "src/lib/types.ts"
      provides: "LeadBucket union including 'iron_mountain' and 'dashback' alongside 'secure_cash' and 'neopost'"
    - path: "src/lib/special-customer-utils.ts"
      provides: "isPartnerProgramAccount() and resolvePartnerProgramBucket() helpers covering both Main and End-Customer partner accounts"
    - path: "src/lib/lead-permissions.ts"
      provides: "isPartnerQuoteRestrictedForUser() helper returning true when an AM (non-admin) views a Partner Program account"
    - path: "src/app/api/leads/create-special-customer-pair/route.ts"
      provides: "Assigns partner bucket to BOTH Parent Company and End Customer accounts and omits AM assignment for partner-program pairs"
    - path: "src/app/api/leads/request-partner-quote-it/route.ts"
      provides: "Authenticated POST endpoint emailing mailplusit@mailplus.com.au with partner quote request details and logging Firestore activity"
    - path: "src/components/request-partner-quote-it-dialog.tsx"
      provides: "Modal dialog for AMs to submit a partner quote request to MailPlus IT"
    - path: "src/components/lead-profile.tsx"
      provides: "AM quote blocking on partner program accounts, 'Request Quote from MailPlus IT' button/banner, and partner bucket selector/badge support"
---

<objective>
Separate all Partner Program accounts (both Main/Parent and End-Customer accounts) into dedicated Partner Program buckets without assigning them to Account Managers, allow Account Managers to view these companies, and block Account Managers from sending quotes directly — routing quote requests to MailPlus IT instead.

Purpose: Head Office manages Partner Program accounts (`Secure Cash`, `NeoPost`, `Iron Mountain`, `Dashback`), so neither the main account nor the end-customer account should sit in AM pipelines or be assigned to AMs. AMs still need read visibility into these companies, but any quote request must go through MailPlus IT (`mailplusit@mailplus.com.au`) rather than being sent directly by the AM.
Output: Standardized partner buckets, updated twin/counterpart creation without AM assignment, AM quote-blocking permission guards, a "Request Quote from MailPlus IT" dialog + API endpoint, and unit tests.
</objective>

<context>
@src/lib/types.ts
@src/lib/special-customer-utils.ts
@src/lib/lead-permissions.ts
@src/lib/financial-reporting-helper.ts
@src/app/api/leads/create-special-customer-pair/route.ts
@src/components/lead-profile.tsx
@src/components/lead-products.tsx
@src/lib/cs-fuel-surcharge-it-email.ts
@src/lib/sales-commission-helper.ts
@src/components/reports/revenue-analysis-client.tsx
@src/components/account-manager/am-reports-dashboard.tsx
</context>

<tasks>

<task type="auto">
  <name>Task 1: Standardize Partner Program buckets and add shared detection + permission helpers</name>
  <files>
    src/lib/types.ts
    src/lib/lead-stage-analytics.ts
    src/components/bucket-breakdown-bar.tsx
    src/lib/special-customer-utils.ts
    src/lib/lead-permissions.ts
  </files>
  <action>
    1. In `src/lib/types.ts`:
       - Add `'iron_mountain'` and `'dashback'` to the `LeadBucket` union type (alongside `'secure_cash'` and `'neopost'`).
    2. In `src/lib/lead-stage-analytics.ts`:
       - Add `iron_mountain: 'Iron Mountain'` and `dashback: 'Dashback'` to `BUCKET_LABEL_MAP`.
    3. In `src/components/bucket-breakdown-bar.tsx`:
       - Add `case 'iron_mountain':` / `'ironmountain'` (`Iron Mountain`) and `case 'dashback':` (`Dashback`) to `LeadBucketBadge`.
    4. In `src/lib/special-customer-utils.ts`:
       - Add `resolvePartnerProgramBucket(leadOrCompany)`: uses `resolveCustomerPartnerChannel(leadOrCompany)` (plus `bucket` / `specialCustomerType` checks) to return `'secure_cash' | 'neopost' | 'iron_mountain' | 'dashback' | null`.
       - Add `isPartnerProgramAccount(leadOrCompany)`: returns `true` if `resolvePartnerProgramBucket(leadOrCompany) !== null` OR `Boolean(leadOrCompany?.linkedSpecialAccountId || leadOrCompany?.specialCustomerGroupId)` OR `isSpecialCustomer(leadOrCompany)` — ensuring **both** the main (parent) account and end-customer account are detected uniformly.
    5. In `src/lib/lead-permissions.ts`:
       - Add `isPartnerQuoteRestrictedForUser(leadOrCompany, userProfile, isSuperAdmin)`:
         - Returns `false` if `!leadOrCompany || !userProfile`.
         - Returns `false` if `!isPartnerProgramAccount(leadOrCompany)`.
         - Returns `false` if `isSuperAdmin` or user has Admin / SuperAdmin / Sales Manager / Operations / Head Office privileges (`isAccountOrSalesManager(userProfile, isSuperAdmin)` or `roleLower === 'admin' || roleLower === 'superadmin'`).
         - Returns `true` if `isAccountManagerUser(userProfile)` (AMs can view the company/lead, but cannot send quotes on Partner Program accounts and must request from MailPlus IT).
       - Keep `canView('companyProfile')` and read access intact so AMs can still view these companies.
  </action>
  <verify>Run `npx tsc --noEmit` on modified files or full project check.</verify>
  <done>All 4 partner buckets are typed, badged, and detected uniformly for both main and end-customer accounts; AM quote restriction helper is in place.</done>
</task>

<task type="auto">
  <name>Task 2: Put both Main & End-Customer partner accounts in partner buckets without AM assignment</name>
  <files>
    src/app/api/leads/create-special-customer-pair/route.ts
    src/components/lead-profile.tsx
  </files>
  <action>
    1. In `src/app/api/leads/create-special-customer-pair/route.ts`:
       - Helper mapping: `'Secure Cash' -> 'secure_cash'`, `'NeoPost' -> 'neopost'`, `'Iron Mountain' -> 'iron_mountain'`, `'Dashback' -> 'dashback'`.
       - In Mode 2 (single counterpart creation): set `targetBucket` to the partner program bucket for **both** `'Parent Company'` and `'End Customer'` (instead of falling back to `outbound` for End Customer), and set `accountManagerAssigned: ''` (do not copy or assign an AM).
       - In Mode 3 (twin creation): set `customerBucket = parentBucket` (so both Parent Company and End Customer land in the partner bucket, not `outbound`), and omit/clear `accountManagerAssigned` (`undefined` / `''`) on both NetSuite payloads and Firestore documents.
       - Note: Do NOT change `resolveCustomerPartnerChannel()` in `financial-reporting-helper.ts` so invoicing/financial reporting continues to work for both new and legacy records.
    2. In `src/components/lead-profile.tsx`:
       - Add `'secure_cash'`, `'neopost'`, `'iron_mountain'`, `'dashback'` to the bucket badge display and the Change Bucket `<SelectContent>` options.
       - Ensure the Account Manager assignment card/section (`lead.bucket === 'account_manager' || lead.bucket === 'inbound' || lead.bucket === 'multisite'`) does NOT prompt for AM assignment on partner program buckets, and if a partner program account is viewed, display a clear "Head Office / Partner Program (No AM Assigned)" indicator if `accountManagerAssigned` is empty.
  </action>
  <verify>Inspect `create-special-customer-pair/route.ts` and `lead-profile.tsx` to confirm both parent and end-customer get partner buckets and no AM assignment.</verify>
  <done>Both main and end-customer partner accounts are created in partner buckets with no AM assigned.</done>
</task>

<task type="auto">
  <name>Task 3: Build "Request Quote from MailPlus IT" API & Dialog + Enforce AM Quote Blocking</name>
  <files>
    src/app/api/leads/request-partner-quote-it/route.ts
    src/components/request-partner-quote-it-dialog.tsx
    src/components/lead-products.tsx
    src/components/lead-profile.tsx
  </files>
  <action>
    1. Create `src/app/api/leads/request-partner-quote-it/route.ts`:
       - Authenticate caller using `requireAuth(request)` (`@/lib/api-auth`).
       - Accept JSON body: `{ leadId, collectionName: 'companies' | 'leads', notes, requestedServices?, contactName?, contactEmail? }`.
       - Fetch the target doc from Firestore (`companies` or `leads`), resolve its partner program (`resolveCustomerPartnerChannel` / `resolvePartnerProgramBucket`) and billing role (`specialBillingRole` + `linkedSpecialAccountId` / `linkedSpecialAccountName`).
       - Send a branded table-based HTML email (using `sendPhysicalEmail` from `@/lib/email-dispatcher` with navy `#095c7b` MailPlus logo banner and standard footer per project email rules) to `mailplusit@mailplus.com.au`, CC'ing the requesting user's email, with:
         - Subject: `Partner Quote Request (${partnerProgram}) – ${companyName}`
         - Account details, Partner Program, Billing Role (Main/Parent vs End Customer), linked counterpart link (if any), requesting AM name/email, requested services/notes, and direct link to `https://prospect.mailplus.com.au/${collectionName}/${leadId}`.
       - Log an activity entry in `{collectionName}/{leadId}/activity` recording the IT quote request, requesting AM, and notes.
    2. Create `src/components/request-partner-quote-it-dialog.tsx`:
       - Clean white modal dialog showing the company name, Partner Program badge, billing role (`Parent Company` / `End Customer`), and a form for requested services/rates/notes + optional contact info.
       - Submits via `authFetch('/api/leads/request-partner-quote-it', ...)` and shows toast confirmation.
    3. Enforce AM quote blocking in `src/components/lead-products.tsx` and `src/components/lead-profile.tsx`:
       - Compute `isPartnerQuoteRestricted = isPartnerQuoteRestrictedForUser(lead, userProfile, isSuperAdmin)`.
       - In `LeadProfile`:
         - When `isPartnerQuoteRestricted` is `true`:
           - Hide/disable the standard `Quote` dropdown item, `Resell / Send New Quote` button, and `Create Revised Quote` / `Proceed to Signup` quote triggers.
           - Render a prominent **"Request Quote from MailPlus IT"** button (and subtle info banner: *"Partner Program account — Account Managers cannot send quotes directly. Submit a quote request to MailPlus IT."*) that opens `RequestPartnerQuoteItDialog`.
           - Pass an `isQuoteRestricted` / `onRequestItQuote` prop (or override `onSendQuote`) to `<LeadProducts />` so clicking **Send Quote** in the Products tab also opens `RequestPartnerQuoteItDialog` (with button label **"Request Quote (IT)"**) instead of opening `ServiceSelectionDialog` or `ProductQuoteDialog`.
  </action>
  <verify>Verify `LeadProducts` and `LeadProfile` quote paths all route AMs on partner accounts to `RequestPartnerQuoteItDialog` and never open `ServiceSelectionDialog` in Quote/Resell mode.</verify>
  <done>AMs can view partner companies/leads, cannot send quotes directly, and can submit quote requests to MailPlus IT with email + activity audit trail.</done>
</task>

<task type="auto">
  <name>Task 4: Exclude Dashback from Sales Commission &amp; add default-off Partner Program toggle to AM Reporting and Revenue Analysis</name>
  <files>
    src/lib/sales-commission-helper.ts
    src/components/reports/revenue-analysis-client.tsx
    src/components/account-manager/am-reports-dashboard.tsx
  </files>
  <action>
    1. In `src/lib/sales-commission-helper.ts`:
       - Add a `Dashback` exclusion block in `isExcludedFromSalesCommission(data)` (checking `aType === 'dashback'`, `bucket === 'dashback'`, `source.includes('dashback')`, `campaign.includes('dashback')`, `name.includes('dashback')`, `/^\[?dashback\]?\s*[-:–—]/i.test(name)`, or `isPartnerProgramAccount(data)`) so Dashback is permanently excluded from Sales Commission alongside Secure Cash, NeoPost, Iron Mountain, and LPO.
    2. In `src/components/reports/revenue-analysis-client.tsx`:
       - Do not hard-drop partner accounts at fetch time; instead fetch/retain them in state (ensuring partner-bucket `leads` are also included in the query or `fetchedLeads` if toggled on) and filter them **out by default** (`includePartnerPrograms = false` in staged filters, applied via `ApplyFiltersButton`).
       - Add a staged **"Include Partner Programs"** toggle/checkbox in the filter bar (default `false` / unchecked). When `false`, exclude `isPartnerProgramAccount(l)` (covering `secure_cash`, `neopost`, `iron_mountain`, `dashback` and linked special accounts) from the displayed metrics, charts, and tables. When `true`, include them back in and allow filtering by their partner buckets in the Bucket filter.
    3. In `src/components/account-manager/am-reports-dashboard.tsx`:
       - Add the same staged **"Include Partner Programs"** toggle/checkbox in the filter bar (default `false` / unchecked).
       - When `false` (default), exclude `isPartnerProgramAccount(l)` from `filteredLeads` / applied report datasets so partner accounts don't appear in AM Reporting even if an AM logged an activity or the account previously touched an AM bucket.
       - When `true`, allow partner-bucket leads/companies (`secure_cash`, `neopost`, `iron_mountain`, `dashback`) to be included back into the report and selectable in the Bucket filter.
  </action>
  <verify>Verify `isExcludedFromSalesCommission` rejects Dashback, and both AM Reporting & Revenue Analysis default to excluding partner accounts while showing them when 'Include Partner Programs' is enabled and applied.</verify>
  <done>Sales Commission excludes Dashback; AM Reporting and Revenue Analysis exclude partner buckets by default with an opt-in filter toggle to add them back in.</done>
</task>

<task type="auto">
  <name>Task 5: Add unit tests and run typecheck + test suite</name>
  <files>
    src/lib/special-customer-utils.test.ts
  </files>
  <action>
    1. Add unit tests in `src/lib/special-customer-utils.test.ts` covering:
       - `resolvePartnerProgramBucket` and `isPartnerProgramAccount` for all 4 programs (`Secure Cash`, `NeoPost`, `Iron Mountain`, `Dashback`) across both Main/Parent (`SC - ...`, `specialBillingRole: 'Parent Company'`) and End-Customer (`specialBillingRole: 'End Customer'`, `linkedSpecialAccountId`) records.
       - `isPartnerQuoteRestrictedForUser` verifying:
         - Account Manager on a Partner Program main account -> `true` (restricted)
         - Account Manager on a Partner Program end-customer account -> `true` (restricted)
         - Account Manager on a Standard (BAU) account -> `false` (allowed)
         - SuperAdmin / Admin on a Partner Program account -> `false` (allowed)
       - `isExcludedFromSalesCommission` verifying Dashback accounts (by bucket, specialCustomerType, or prefix) are excluded.
    2. Run `npx next typegen && npm exec tsc -- --noEmit` and `node --test src/lib/special-customer-utils.test.ts` to verify zero TypeScript errors and all tests pass.
  </action>
  <verify>`npx next typegen && npm exec tsc -- --noEmit` and `node --test src/lib/special-customer-utils.test.ts` both exit 0.</verify>
  <done>Typecheck and unit tests pass cleanly.</done>
</task>

</tasks>

<verification>
- Typecheck: `npx next typegen && npm exec tsc -- --noEmit` passes with 0 errors.
- Unit tests: `node --test src/lib/special-customer-utils.test.ts` passes all assertions.
- Functional check:
  - Creating a special customer pair places both parent and end-customer in the partner bucket with empty `accountManagerAssigned`.
  - Viewing a partner company/lead as an Account Manager allows full read access, hides/blocks direct quote/resell/SCF sending, and provides "Request Quote from MailPlus IT".
  - Submitting the IT quote request emails `mailplusit@mailplus.com.au` (CC'ing the AM) and logs Firestore activity.
</verification>

<success_criteria>
- `LeadBucket` includes `secure_cash`, `neopost`, `iron_mountain`, and `dashback`.
- Both main and end-customer partner accounts are un-assigned from AMs and placed in partner buckets.
- AMs can view partner companies, cannot send quotes, and can request quotes from MailPlus IT via a dedicated modal + API route.
</success_criteria>
