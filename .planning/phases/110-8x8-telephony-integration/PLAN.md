# Phase 110 Plan: 8x8 Telephony Integration (Replacing AirCall)

**Phase:** 110
**Goal:** Add **8x8 Work** as a supported telephony provider replacing AirCall—covering Google Secret Manager configuration, user profile extension fields, `callto://` click-to-dial with intent logging, backend CDR polling & call-detail/transcript enrichment, and an incoming caller-lookup webhook for the standalone 8x8 Work Desktop App.

> [!IMPORTANT]
> **Security Rule:** Never commit raw API keys or secrets to `.env`, `apphosting.yaml`, or source files. Store `EIGHT_BY_EIGHT_API_KEY`, `EIGHT_BY_EIGHT_API_SECRET`, and `EIGHT_BY_EIGHT_WEBHOOK_SECRET` in **Google Cloud Secret Manager** and reference them via `secret:` in `apphosting.yaml`.

---

## Wave 1: Tracer Slice — Secrets, Types, User Profile, Provider Client & Click-to-Dial Intent

Goal: Establish the core 8x8 configuration, user extension fields, provider client, and end-to-end click-to-dial intent logging (`POST /api/calls/intent` + `callto://`).

### Task 1.1: Create Google Secret Manager Secrets & Update App Hosting Config
- **Files:** `apphosting.yaml`
- **Project:** `mailplus-outbound-leads-crm` (from `.firebaserc`)
- **Actions:**
  1. Create and populate the 8x8 secrets directly in **Google Cloud Secret Manager** using `gcloud` / `firebase` CLI (piped via `printf ... | gcloud secrets ... --data-file=-` or `firebase apphosting:secrets:set` so secret values are never written to disk or committed to GitHub):
     - `EIGHT_BY_EIGHT_API_KEY`
     - `EIGHT_BY_EIGHT_API_SECRET`
     - `EIGHT_BY_EIGHT_WEBHOOK_SECRET` (generated 32-byte random hex/base64 token for caller-lookup webhook auth)
     - Verify/grant Firebase App Hosting backend access to all three secrets (`firebase apphosting:secrets:grantaccess EIGHT_BY_EIGHT_API_KEY,EIGHT_BY_EIGHT_API_SECRET,EIGHT_BY_EIGHT_WEBHOOK_SECRET --project mailplus-outbound-leads-crm`).
     - *(Fallback gate: if `gcloud` / `firebase` lacks active auth or Secret Manager IAM permissions in the sandbox, pause at a `checkpoint:human-action` for the user to run/authorize the CLI command.)*
  2. Update `apphosting.yaml`:
     - Add `EIGHT_BY_EIGHT_PBX_ID` (`value: "arrowvoiceanddata791"`), `EIGHT_BY_EIGHT_API_KEY` (`secret: EIGHT_BY_EIGHT_API_KEY`), `EIGHT_BY_EIGHT_API_SECRET` (`secret: EIGHT_BY_EIGHT_API_SECRET`), and `EIGHT_BY_EIGHT_WEBHOOK_SECRET` (`secret: EIGHT_BY_EIGHT_WEBHOOK_SECRET`).
     - Add `/api/eight-by-eight/caller-lookup` (`GET` and `POST`) and `/api/eight-by-eight/caller-lookup/**` to `public:` so the standalone 8x8 Work Desktop App can reach the webhook (secured by `EIGHT_BY_EIGHT_WEBHOOK_SECRET`).
- **Reversibility:** Two-way (Secret Manager entries + `apphosting.yaml` addition).

### Task 1.2: Core Types & Server Settings
- **Files:** `src/lib/types.ts`, `src/services/telephony-server.ts`, `src/app/api/admin/telephony/settings/route.ts`, `src/app/api/admin/telephony/test-connection/route.ts`
- **Actions:**
  1. Extend `TelephonyProviderType` in `src/lib/types.ts` to `'aircall' | 'dialpad' | 'telcode' | '8x8'`.
  2. Add `eightByEightExtension?: string` and `eightByEightPhoneNumber?: string` to `UserProfile`, and `'8x8'` to `preferredTelephonyProvider`.
  3. Add `eightByEight` config block to `TelephonySettings` (`enabled`, `pbxId`, `apiKey`, `apiSecret`, `webhookSecret`, `allowedIps`).
  4. Add `agentExtension?: string`, `clickedAt?: string`, `crmRecordId?: string`, `entityCollection?: string` to `Activity` (reusing `callId`, `durationSeconds`, `recordingUrl`, `transcriptSummary`, `telephonyStatus`).
  5. Update `getTelephonySettingsServer` in `src/services/telephony-server.ts` to hydrate `eightByEight` from Firestore + `process.env.EIGHT_BY_EIGHT_*`, and update `testProviderConnectionServer` to support `'8x8'`.
  6. Update `/api/admin/telephony/settings` (masking `eightByEight.apiKey` and `eightByEight.apiSecret`, allowing `'8x8'` in `activeProvider`) and `/api/admin/telephony/test-connection`.
- **Reversibility:** Two-way.

### Task 1.3: User Profile Extension & Number Storage, Auth Hydration & Admin UI
- **Files:** `src/hooks/use-auth.tsx`, `src/services/firebase.ts`, `src/components/admin/create-user-dialog.tsx`, `src/components/admin/user-management-table.tsx`, `src/app/my-inbound-calls/page.tsx`, `src/app/app-layout.tsx`
- **Actions:**
  1. **Firestore `users/{uid}` storage:** Persist `eightByEightExtension` (e.g., `"301"`), `eightByEightPhoneNumber` (e.g., `"+612..."`), and `preferredTelephonyProvider` (`'default' | 'telcode' | 'dialpad' | '8x8'`) via `createUser` / `updateUser` in `src/services/firebase.ts`.
  2. **Auth hydration:** Hydrate `eightByEightExtension` and `eightByEightPhoneNumber` onto `userProfile` in `src/hooks/use-auth.tsx`.
  3. **Admin User Profile UI:**
     - In `create-user-dialog.tsx`: add `'8x8'` to `preferredTelephonyProvider` Zod enum and add **8x8 Extension** (`eightByEightExtension`) + **8x8 Phone Number** (`eightByEightPhoneNumber`) form fields.
     - In `user-management-table.tsx`: add **8x8 Extension** and **8x8 Phone Number** inputs to the Edit User modal, add `'8x8'` to the bulk provider switcher and table provider badge, and include `eightByEightExtension` / `eightByEightPhoneNumber` in CSV export.
  4. **Linked-telephony checks:** Include `userProfile?.eightByEightExtension` / `eightByEightPhoneNumber` in `src/app/my-inbound-calls/page.tsx` and `src/app/app-layout.tsx` so 8x8 users are recognized as having linked telephony.
- **Reversibility:** Two-way.

### Task 1.4: 8x8 Provider Client & E.164 AU Normalization
- **Files:** `src/services/telephony/eight-by-eight-provider.ts` (new), `src/lib/phone-utils.ts`
- **Actions:**
  1. Add `normalizeToE164AU(rawPhone: string): string` in `src/lib/phone-utils.ts` (e.g., `0412 345 678` -> `+61412345678`, `02 9123 4567` -> `+61291234567`).
  2. Create `src/services/telephony/eight-by-eight-provider.ts`:
     - `get8x8AuthHeaders()` / `get8x8AccessToken()` using `EIGHT_BY_EIGHT_API_KEY`, `EIGHT_BY_EIGHT_API_SECRET`, and `EIGHT_BY_EIGHT_PBX_ID`.
     - `fetch8x8CallDetails(callId: string)` calling `GET https://api.8x8.com/analytics/work/v2/pbxes/{pbxId}/calls/{callId}` with `Accept: application/json`, `8x8-apikey`, and `Authorization: Bearer ...`.
     - `fetch8x8CdrsInRange(startTime: Date, endTime: Date)` querying 8x8 Work Analytics CDRs in `Australia/Sydney` timezone (`sv-SE` locale formatting).
     - `test8x8Connection()` verifying credentials against the 8x8 Analytics API.
- **Reversibility:** Two-way.

### Task 1.5: Click-to-Dial (`callto://`) & Call Intent API
- **Files:** `src/app/api/calls/intent/route.ts` (new), `src/lib/telephony.ts`
- **Actions:**
  1. Create `POST /api/calls/intent` (authenticated via `requireUser`):
     - Reads `crmRecordId`, `entityCollection` (`leads` | `companies` | `franchisees`), `customerPhone`.
     - Resolves `agentExtension` from the logged-in user's `eightByEightExtension` in Firestore `users/{uid}`.
     - Normalizes `customerPhone` to E.164 AU.
     - Writes a `call_intents` document (`crmRecordId`, `entityCollection`, `agentExtension`, `direction: 'outbound'`, `customerPhone`, `clickedAt`, `callId: null`, `status: 'intent_logged'`) and an `Activity` entry (`telephonyProvider: '8x8'`, `telephonyStatus: 'intent_logged'`) on the CRM record if `crmRecordId` is provided.
     - Returns `201 { status: 'intent_recorded', intentId }`.
  2. Update `src/lib/telephony.ts`:
     - Add `'8x8'` to `getTelephonyProviderLabel`, `getMobileAppLabel` (`'8x8 Work'`), `getDialerUri` (`callto://${e164}`), `getRepresentativePhoneNumber`.
     - In `initiateOutboundCall`, when `provider === '8x8'`, fire non-blocking `authFetch('/api/calls/intent', ...)` with `{ crmRecordId: target?.entityId, entityCollection: target?.entityCollection, customerPhone: e164 }` and open `callto://${e164}` via `window.location.href`.
- **Verification (Wave 1):**
  - Run `npm run typecheck`.
  - Test `POST /api/calls/intent` writes `call_intents` with `status: 'intent_logged'` and `normalizeToE164AU` converts `0412 345 678` -> `+61412345678`.

---

## Wave 2: Backend CDR Polling, Call Details, Recordings & Transcripts

Goal: Correlate 8x8 Work CDRs with logged click-to-dial intents (and manual/inbound calls), then fetch call details, recordings, and transcripts after calls finish.

### Task 2.1: 8x8 CDR Correlation & Post-Call Enrichment Service
- **Files:** `src/services/telephony/eight-by-eight-sync.ts` (new)
- **Actions:**
  1. Implement `pollAndCorrelate8x8Cdrs()`:
     - Fetch CDRs for the last 10 minutes via `fetch8x8CdrsInRange`.
     - Skip any CDR whose `callId` already exists in `call_intents` (or `activity` / `unassigned_calls`).
     - **Outbound CDRs:**
       - Query `call_intents` where `status == 'intent_logged'` and `agentExtension == cdr.callerExtension`.
       - Match `customerPhone === normalizeToE164AU(cdr.callee)` and `|clickedAt - cdr.startTime| <= 90_000` ms.
       - If matched: update `call_intents` and linked CRM `activity` with `callId: cdr.callId`, `durationSeconds: cdr.duration`, `telephonyStatus: 'cdr_matched'`.
       - Fallback (manual dial): call `lookupCallerByPhoneServer(cdr.callee)` and insert a new `activity` (or `unassigned_calls` if not found).
     - **Inbound CDRs:**
       - Call `lookupCallerByPhoneServer(cdr.caller)` and insert a new `activity` (or `unassigned_calls` if not found) with `direction: 'inbound'`, `callId: cdr.callId`.
  2. Implement `enrich8x8CallDetails(callId: string, docRefs)`:
     - Call `fetch8x8CallDetails(callId)` (`GET /analytics/work/v2/pbxes/{pbxId}/calls/{callId}`).
     - Extract `durationSeconds`, `recordingUrl`, and `transcriptText` (if present in 8x8 call details).
     - Update the `activity` / `call_intents` doc with `recordingUrl`, `transcriptSummary`, `telephonyStatus: 'completed'`, and log to the record's `transcripts` subcollection via `logTranscriptActivityServer` when transcript data is available.

### Task 2.2: CDR Polling Cron Route
- **Files:** `src/app/api/cron/poll-8x8-cdrs/route.ts` (new)
- **Actions:**
  1. Create `GET /api/cron/poll-8x8-cdrs` secured by `requireCronOrAdmin(request)` (matching existing `src/app/api/cron/*` routes).
  2. Invoke `pollAndCorrelate8x8Cdrs()` and return summary counts (`processed`, `matchedIntents`, `manualOutbound`, `inbound`, `enriched`).
  3. Document Cloud Scheduler setup (every 1–2 minutes with `Authorization: Bearer <CRON_SECRET>`).

### Task 2.3: Transcript Flow & Unified Reporting Integration
- **Files:** `src/ai/flows/get-call-transcript-flow.ts`, `src/services/unified-calls-reporting-server.ts`, `src/app/api/calls/reassign/route.ts`
- **Actions:**
  1. Add `'8x8'` branch in `get-call-transcript-flow.ts` to fetch call details/transcript via `fetch8x8CallDetails(callId)` and store in Firestore.
  2. Add `'8x8'` provider support in `unified-calls-reporting-server.ts` (mapping `user.eightByEightExtension` and `telephonyProvider === '8x8'`).

---

## Wave 3: Incoming Call Webhook (8x8 Work Desktop App) & Admin Settings UI

Goal: Provide the caller-lookup webhook for the standalone 8x8 Work Desktop App and expose 8x8 management in Admin Telephony Settings.

### Task 3.1: 8x8 Work Desktop App Incoming Caller-Lookup Webhook
- **Files:** `src/app/api/eight-by-eight/caller-lookup/route.ts` (new)
- **Actions:**
  1. Mirror `src/app/api/telcode/caller-lookup/route.ts` using `lookupCallerByPhoneServer(phone)` from `src/services/telephony/caller-lookup.ts`.
  2. Authenticate via `validateExternalApiKey(req)` OR `EIGHT_BY_EIGHT_WEBHOOK_SECRET` / `WEBHOOK_SECRET` (via `x-webhook-token`, `?token=`, or `Authorization: Bearer ...`).
  3. Support both `GET` (query params `phone`, `caller`, `caller_number`, `from`, `number`) and `POST` (JSON body).
  4. Return `{ success: true, found, contactName, businessName, customerName, recordType, recordId, crmUrl }` so the 8x8 Work Desktop App can display who is calling and link straight to the CRM record.
  5. Log requests via `logExternalApiRequest`.

### Task 3.2: Admin Telephony Settings UI
- **Files:** `src/app/admin/settings/telephony/page.tsx`
- **Actions:**
  1. Add **8x8 Work** provider card alongside Telcode and Dialpad (showing PBX ID `arrowvoiceanddata791`, masked Secret Manager status, user extension count, "Test Connection" button, "Set as Active Provider" button).
  2. Display the copyable **Incoming Caller-Lookup Webhook URL** (`/api/eight-by-eight/caller-lookup?token=...`) and **CDR Cron Endpoint** (`/api/cron/poll-8x8-cdrs`) for admin setup.

---

## Wave 4: Verification & Tests

- **Unit Tests:**
  - `normalizeToE164AU` (mobile `04xx`, landline `02/03/07/08`, `+61` passthrough, whitespace/dashes).
  - CDR correlation matching (`±90s` window, extension + E.164 phone match, manual dial fallback, inbound deduplication).
  - `/api/eight-by-eight/caller-lookup` auth & response shape (following `src/app/api/telcode/caller-lookup/route.test.ts`).
- **Checks:**
  - `npm run typecheck`
  - `npm test` (or `npx vitest run` on telephony & caller-lookup tests)
  - Verify no secrets are committed in `.env*` or `apphosting.yaml`.
