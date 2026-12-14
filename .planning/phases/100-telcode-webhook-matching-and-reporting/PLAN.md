---
phase: 100-telcode-webhook-matching-and-reporting
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/phone-utils.ts
  - src/services/firebase-server.ts
  - src/services/telephony/telcode-sync.ts
  - src/services/unified-calls-reporting-server.ts
  - src/app/api/reports/telcode-calls/route.ts
  - src/components/reports/telcode-calls-client.tsx
  - src/components/reports/unified-calls-client.tsx
  - src/app/calls/page.tsx
  - src/app/reports/telcode-calls/page.tsx
autonomous: true
requirements:
  - TELCODE-MATCH-01
  - TELCODE-MATCH-02
  - TELCODE-REPORT-01
  - TELCODE-REPORT-02
must_haves:
  truths:
    - "Incoming Telcode/CallPlatform webhooks normalize Australian phone numbers (+61, 61, 04xx, 4xx, landlines, spaced/dashed formats) so caller_number (+61...) reliably matches ProspectPlus leads and companies regardless of whether stored numbers include +61"
    - "When caller_number has no match, telcode-sync falls back to details.callback_number and prioritizes active companies (or uses details.business_name as a tie-breaker) before falling back to unassigned_calls"
    - "Matched calls are stored in leads/{id}/activity or companies/{id}/activity with matched entity metadata, transcript, summary, recording URL, and aiAgentDetails (priority, message_team, call_reason, business_name, caller_name, callback_number)"
    - "Staff can view a Telcode / Virtual Assistant Calls report showing KPIs, priority/team/match-status filters (using useStagedFilters + ApplyFiltersButton + SearchableSelect), clickable Lead/Company profile links, call summary/transcript, and CSV export"
  artifacts:
    - path: "src/lib/phone-utils.ts"
      provides: "Canonical Australian phone normalization, comparison (phonesMatch), and Firestore query variation generator"
    - path: "src/services/telephony/telcode-sync.ts"
      provides: "Enhanced caller_number + callback_number matching, company-first / business_name tie-breaking, and matched entity metadata persistence"
    - path: "src/services/unified-calls-reporting-server.ts"
      provides: "Fixed rawTelcodePayload?.call unwrapping and preserved aiAgentDetails + matched entity fields on Telcode call records"
    - path: "src/app/reports/telcode-calls/page.tsx"
      provides: "Dedicated Telcode / Virtual Assistant Calls reporting page following MailPlus #d0dfcd + PageHeader + staged filters standards"
---

# Phase 100: Telcode Webhook Phone Normalization, Profile Matching & Reporting

## Context

Telcode / CallPlatform Virtual Assistant webhooks arrive at `/api/telcode/webhook` with a payload shaped like:
- `source`: `"CallPlatform"`, `event`: `"call.completed"`, `agent`: `"MailPlus Virtual Assistant"`
- `call`: `{ call_id, started_at, ended_at, duration_seconds, caller_number ("+61..."), called_number, recording_url, summary, transcript }`
- `details`: `{ caller_name, business_name, callback_number ("04..."), message_team, priority, call_reason }`

### Current State & Gaps Identified
1. **Phone Matching**: `src/services/telephony/telcode-sync.ts` already calls `findAllLeadsByPhoneNumberServer(externalNumber)` (`src/services/firebase-server.ts`), which uses `getPhoneVariations()` to generate `+61`, `61`, `04...`, `4...`, and spaced/dashed variants. However:
   - `telcode-sync.ts` does not fall back to `details.callback_number` when `caller_number` yields no match.
   - When both a `lead` and a `company` (or multiple records) share the number, `telcode-sync.ts` blindly picks `leadMatches[0]` (`leads` before `companies`) instead of checking `details.business_name` or prioritizing active `companies`.
   - Phone normalization logic is duplicated across `firebase-server.ts`, `telcode-sync.ts`, and `unified-calls-reporting-server.ts`.
   - `matchedEntityName` / `matchedEntityType` / `matchedEntityId` are not stored on the activity document itself, making reporting lookups expensive.
2. **Reporting**: `src/services/unified-calls-reporting-server.ts` already queries `collectionGroup('activity')` and `unassigned_calls` for `telephonyProvider === 'telcode'`, **but**:
   - `mapDocToTelcodeRecord` checks `d.rawTelcodePayload?.data?.call || d.rawTelcodePayload?.data || d.rawTelcodePayload`, missing `d.rawTelcodePayload?.call` (where CallPlatform puts `caller_number`, `started_at`, `ended_at`, etc.).
   - Rich AI webhook fields (`aiAgentName`, `aiAgentDetails.priority`, `message_team`, `call_reason`, `business_name`, `caller_name`, `callback_number`, `transcriptSummary`, and matched Lead/Company link) are dropped in the report output.
   - There is no dedicated reporting view or filterable breakdown for Virtual Assistant / Telcode webhook calls (Urgent priority, Customer Service team, matched vs unassigned).

## Wave 1: Tasks

### Task 1: Canonical Australian Phone Normalization & Comparison Utility
- **Files**: `src/lib/phone-utils.ts`, `src/services/firebase-server.ts`
- **Action**:
  - Create `src/lib/phone-utils.ts` exporting:
    - `normalizeAustralianDigits(phone)`: strips non-digits.
    - `toCanonicalAustralianE164(phone)`: converts `04XXXXXXXX`, `4XXXXXXXX`, `614XXXXXXXX`, `+614XXXXXXXX`, and `0[2378]XXXXXXXX` / `+61[2378]XXXXXXXX` to `+61XXXXXXXXX` (and preserves `1300`/`1800`/`13` numbers cleanly).
    - `phonesMatch(a, b)`: compares normalized digits, matching Australian 9-digit subscriber suffixes (`slice(-9)`) when both numbers are >= 9 digits (e.g. `+61491570156` === `0491570156` === `491570156` === `0491 570 156`), and exact digit match for shorter numbers (`1300`/`13`).
    - `getAustralianPhoneVariations(phone)`: generates all Firestore `==` query variations (`+61...`, `61...`, `0...`, `4...`, spaced/dashed mobile & landline formats, `(0X) XXXX XXXX`, `+61 4XX XXX XXX`, etc.).
  - Update `getPhoneVariations` in `src/services/firebase-server.ts` to delegate to `getAustralianPhoneVariations` so all existing callers benefit without duplication.

### Task 2: Enhance Telcode Webhook Lead/Company Matching & Activity Metadata
- **Files**: `src/services/telephony/telcode-sync.ts`
- **Action**:
  - Use `phonesMatch` from `src/lib/phone-utils.ts`.
  - When `externalNumber` (`caller_number`) returns no matches from `findAllLeadsByPhoneNumberServer`, fall back to `aiDetails?.callback_number` (if present and different) before checking `findFranchiseesByPhoneNumberServer` or saving to `unassigned_calls`.
  - When multiple matches are returned (e.g. both a `lead` and a `company`), add a helper `selectBestPhoneMatch(matches, businessName)`:
    - Fetch minimal doc metadata (`companyName`, `businessName`, `name`) for candidate matches (capped to e.g. 5 candidates).
    - Prefer an exact/partial `details.business_name` match if available; otherwise prefer `companies` over `leads` for inbound support calls.
  - Persist `matchedEntityId`, `matchedEntityType` (`leads` | `companies` | `franchisees`), and `matchedEntityName` on `activityData` so reports can render clickable profile links without extra Firestore reads.

### Task 3: Enrich Telcode Reporting Data Pipeline & API
- **Files**: `src/services/unified-calls-reporting-server.ts`, `src/app/api/reports/telcode-calls/route.ts`
- **Action**:
  - Fix `mapDocToTelcodeRecord` in `src/services/unified-calls-reporting-server.ts` to unwrap `d.rawTelcodePayload?.call` as well as `d.rawTelcodePayload?.data?.call`.
  - Add a dedicated server query/aggregator (e.g. `generateTelcodeCallsReport` in `src/services/unified-calls-reporting-server.ts` or `src/services/telcode-reporting-server.ts`) and `GET /api/reports/telcode-calls` endpoint that:
    - Queries `collectionGroup('activity')` (`telephonyProvider == 'telcode'`) and `unassigned_calls` (`telephonyProvider == 'telcode'`) within the requested date range.
    - Returns summary KPIs (`totalCalls`, `urgentCalls`, `matchedCalls`, `unassignedCalls`, `byTeam`, `byReason`) and full call rows including `callId`, `date`, `callerNumber`, `callbackNumber`, `callerName`, `businessName`, `priority`, `messageTeam`, `callReason`, `summary`, `transcript`, `recordingUrl`, `durationSeconds`, `matchedEntityType`, `matchedEntityId`, `matchedEntityName`, and `sourceCollection`.
    - Supports filtering by `from`, `to`, `priority`, `messageTeam`, `matchStatus` (`all` | `matched` | `unassigned`), and text `search`.

### Task 4: Telcode / Virtual Assistant Calls Reporting UI
- **Files**: `src/components/reports/telcode-calls-client.tsx`, `src/app/reports/telcode-calls/page.tsx`, `src/components/reports/unified-calls-client.tsx`
- **Action**:
  - Build `/reports/telcode-calls` following project UI rules:
    - Light sage green `#d0dfcd` page background, `<PageHeader />` component, crisp `bg-white` cards/tables.
    - Staged filters using `useStagedFilters`, `ApplyFiltersButton`, `onFilterKeyDown`, and `SearchableSelect` for Priority, Message Team, and Match Status.
    - KPI cards (Total Calls, Urgent, Matched to CRM, Unassigned).
    - Data table with clickable links to `/leads/[id]` or `/companies/[id]` when matched, priority/team badges, expandable Summary & Transcript modal/drawer, inline audio player (when `recordingUrl` is present), and CSV export.
  - Add a quick link/tab from `/calls` (`unified-calls-client.tsx`) to `/reports/telcode-calls` (and/or surface `priority` & `call_reason` badges in `/calls` when `provider === 'telcode'`).

## Verification Plan
1. **Unit tests**: Verify `toCanonicalAustralianE164`, `phonesMatch`, and `getAustralianPhoneVariations` against `+61491570156`, `0491570156`, `491570156`, `0491 570 156`, `(02) 8530 5672`, `+61 2 8530 5672`, and `1300123456`.
2. **Typecheck & Build**: Run `npm run typecheck` (or `npx tsc --noEmit`) to confirm zero TypeScript errors.
3. **End-to-end check**: Verify `/api/reports/telcode-calls` and `syncTelcodeWebhookPayload` logic against the `telcode-test-20261211-001` payload shape.
