# Phase 110 Research: 8x8 Telephony Integration (Replacing AirCall)

**Researched:** 2026-12-17
**Scope:** Integrate **8x8 Work** (standalone Desktop App + Analytics v2 API) into ProspectPlus, replacing suspended **AirCall** while preserving **Telcode** and **Dialpad** multi-provider support.

---

## 1. Existing Telephony & Secrets Architecture

ProspectPlus already has a multi-provider telephony abstraction built in Phases 100–106:

- **Types (`src/lib/types.ts`):**
  - `TelephonyProviderType = 'aircall' | 'dialpad' | 'telcode'` (line 2435) — extend to include `'8x8'` (and retire `'aircall'` from active UI/validation).
  - `UserProfile` (lines 703–709) — currently has `aircallPhoneNumber`, `aircallUserId`, `dialpadPhoneNumber`, `dialpadUserId`, `telcodePhoneNumber`, `telcodeUserId`, `preferredTelephonyProvider`. Add `eightByEightExtension`, `eightByEightPhoneNumber`.
  - `Activity` (lines 110–152) — already has `callId`, `telephonyProvider`, `telephonyStatus`, `direction`, `phoneNumber`, `recordingUrl`, `recordingAssetUrl`, `transcriptSummary`, `durationSeconds`, `durationLabel`.
  - `TelephonySettings` (lines 2437–2465) — add `eightByEight?: { enabled?: boolean; pbxId?: string; apiKey?: string; apiSecret?: string; webhookSecret?: string; allowedIps?: string[] }`.
- **Client Helpers (`src/lib/telephony.ts`):**
  - `resolveUserTelephonyProvider`, `getTelephonyProviderLabel`, `getMobileAppLabel`, `getDialerUri`, `getRepresentativePhoneNumber`, `initiateOutboundCall`, `buildInitiatedCallActivity`.
  - For `'8x8'`, `initiateOutboundCall` will:
    1. Normalize the destination number to E.164 AU (`+61...`).
    2. Fire a non-blocking `POST /api/calls/intent` with `{ crmRecordId, entityCollection, customerPhone, agentExtension }` to log the click intent before opening the OS dialer.
    3. Launch `callto://${e164Phone}` via `window.location.href` for the standalone 8x8 Work Desktop App.
- **Server Settings (`src/services/telephony-server.ts`):**
  - Reads/writes `system_settings/telephony` with a 30s cache and falls back to environment variables.
  - Admin endpoints: `src/app/api/admin/telephony/settings/route.ts` and `src/app/api/admin/telephony/test-connection/route.ts` (currently validate `['dialpad', 'telcode']` — extend to `['dialpad', 'telcode', '8x8']`).
- **Google Secret Manager & App Hosting (`apphosting.yaml`):**
  - Secrets are stored in Google Cloud Secret Manager and mapped into `apphosting.yaml` under `env:` with `secret: <SECRET_NAME>`, and public webhook/lookup paths are whitelisted under `public:`.
  - **Required Secret Manager entries (never commit raw values to GitHub or `.env`):**
    - `EIGHT_BY_EIGHT_API_KEY`
    - `EIGHT_BY_EIGHT_API_SECRET`
    - `EIGHT_BY_EIGHT_WEBHOOK_SECRET` (for inbound caller-lookup webhook auth)
    - `EIGHT_BY_EIGHT_PBX_ID` (non-secret or secret env var: `arrowvoiceanddata791`)

---

## 2. Database Mapping (Firestore)

ProspectPlus uses **Cloud Firestore** (not SQL). The requested schema maps cleanly onto existing collections:

1. **`users/{uid}`:**
   - `eightByEightExtension`: `string` (e.g., `"301"`)
   - `eightByEightPhoneNumber`: `string` (optional DID)
   - `preferredTelephonyProvider`: `'default' | 'telcode' | 'dialpad' | '8x8'`
2. **Call Intent & Activity Correlation (`call_intents` + `leads/{id}/activity` / `companies/{id}/activity` / `franchisees/{id}/activity` / `unassigned_calls`):**
   - When an agent clicks to dial, `POST /api/calls/intent` writes:
     - An `Activity` document (`type: 'Call'`, `telephonyProvider: '8x8'`, `telephonyStatus: 'intent_logged'`, `direction: 'outbound'`, `phoneNumber` normalized E.164, `agentExtension`, `clickedAt`, `crmRecordId`, `entityCollection`) in the target record's `activity` subcollection **and** a lightweight index doc in `call_intents/{intentId}` (for fast polling queries without needing new composite collectionGroup indexes).
   - Fields on matched `Activity` / `call_intents`:
     - `crmRecordId`, `entityCollection` (`leads` | `companies` | `franchisees`)
     - `agentExtension`
     - `direction` (`outbound` | `inbound`)
     - `customerPhone` (E.164, e.g. `+61412345678`)
     - `clickedAt` (ISO timestamp)
     - `callId` (`eight_by_eight_call_id`, nullable until matched)
     - `durationSeconds`
     - `recordingUrl`
     - `transcriptText` / `transcriptSummary`
     - `telephonyStatus` (`intent_logged` | `cdr_matched` | `completed`)

---

## 3. 8x8 Work APIs, CDR Polling & Transcripts

- **Authentication & Call Details:**
  - `GET https://api.8x8.com/analytics/work/v2/pbxes/{pbxId}/calls/{callId}`
  - Headers: `Accept: application/json`, `8x8-apikey: <EIGHT_BY_EIGHT_API_KEY>`, `Authorization: Bearer <token_or_key>`.
  - Note: Verify during Wave 1 whether `EIGHT_BY_EIGHT_API_SECRET` is used for OAuth client-credentials token exchange or basic/bearer auth alongside `8x8-apikey`.
- **CDR Polling Worker (`GET /api/cron/poll-8x8-cdrs`):**
  - Secured with `requireCronOrAdmin(request)` (matching existing `src/app/api/cron/*` routes using `CRON_SECRET`), triggered every 1–2 minutes by Cloud Scheduler.
  - Queries 8x8 Work CDRs for the last 10 minutes in `Australia/Sydney` timezone.
  - Deduplicates by `eight_by_eight_call_id` (`callId`).
  - **Outbound CDRs:**
    1. Matches `call_intents` with `status === 'intent_logged'`, `agentExtension === cdr.callerExtension`, `customerPhone === normalizeToE164AU(cdr.callee)`, and `clickedAt` within `±90s` of `cdr.startTime`.
    2. Updates the intent and linked CRM `activity` doc to `cdr_matched` with `callId` and `durationSeconds`.
    3. Fallback (manual dial without click-to-dial): looks up CRM contact via `lookupCallerByPhoneServer(cdr.callee)` and inserts a new `activity` or `unassigned_calls` record.
  - **Inbound CDRs:**
    - Looks up CRM contact via `lookupCallerByPhoneServer(cdr.caller)` and inserts an `activity` (or `unassigned_calls`) record.
  - **Post-Call Recording & Transcript Enrichment:**
    - Once a CDR is matched/completed, fetches `GET /analytics/work/v2/pbxes/{pbxId}/calls/{callId}` to retrieve recording URL and transcript (or stores in `transcripts` subcollection / updates `activity.recordingUrl` & `activity.transcriptSummary` with `telephonyStatus: 'completed'`).
    - Wire `'8x8'` into `src/ai/flows/get-call-transcript-flow.ts` and `src/services/unified-calls-reporting-server.ts` so transcripts and unified call reports work seamlessly.

---

## 4. Standalone 8x8 Work Desktop App Incoming Caller-Lookup Webhook

- Existing reference: `src/app/api/telcode/caller-lookup/route.ts` and `src/services/telephony/caller-lookup.ts`!
- We already have `lookupCallerByPhoneServer(phone)` which searches `contacts` subcollections, `companies`, `leads`, and `cs_request` with Australian phone variations and a 4s timeout.
- Create `src/app/api/eight-by-eight/caller-lookup/route.ts` (supporting `GET` and `POST`, whitelisted in `apphosting.yaml` `public:`):
  - Accepts `phone` / `caller` / `caller_number` / `from` / `number` query params or JSON body.
  - Authenticates via `EIGHT_BY_EIGHT_WEBHOOK_SECRET` / `WEBHOOK_SECRET` (query `token`, `x-webhook-token`, `Authorization: Bearer ...`, or external API key).
  - Returns caller identity (`found`, `contactName`, `businessName`, `recordType`, `recordId`, `crmUrl`) for the 8x8 Work Desktop App screen-pop / caller ID integration.
