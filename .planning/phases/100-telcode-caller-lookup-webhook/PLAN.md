---
phase: 100-telcode-caller-lookup-webhook
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/services/telephony/caller-lookup.ts
  - src/services/telephony/caller-lookup.test.ts
  - src/app/api/telcode/caller-lookup/route.ts
  - src/app/api/telcode/caller-lookup/route.test.ts
autonomous: true
requirements:
  - CALLER-LOOKUP-01
  - CALLER-LOOKUP-02
  - CALLER-LOOKUP-03
  - CALLER-LOOKUP-04
must_haves:
  truths:
    - "GET and POST requests to /api/telcode/caller-lookup accept a caller phone number (phone, caller_number, caller, from, or number) and return contactName and businessName/customerName"
    - "Unauthenticated requests without a valid Telcode webhook secret or external API key return HTTP 401"
    - "Missing or invalid phone number input returns HTTP 400; unmatched valid phone numbers return HTTP 200 with found: false"
    - "Firestore queries run in parallel using batched `in` queries across contacts collectionGroup, companies (customerPhone, accountsPhone), leads (customerPhone), and cs_requests (contactPhone), with a hard < 4s timeout guard to guarantee < 5s response time"
    - "Companies (active customers) take precedence over Leads (prospects) when a phone number matches both, and contactName prefers the exact phone-matched Contact document before falling back to primary contact or address.attention"
  artifacts:
    - path: "src/services/telephony/caller-lookup.ts"
      provides: "Fast parallel Firestore caller lookup service with Australian phone variation matching, company-over-lead precedence, contact name resolution, and 4s timeout guard"
      exports: ["lookupCallerByPhoneServer", "CallerLookupResult"]
    - path: "src/app/api/telcode/caller-lookup/route.ts"
      provides: "Authenticated GET/POST API endpoint for Telcode AI agent (Chloe) caller lookup"
      exports: ["GET", "POST"]
    - path: "src/services/telephony/caller-lookup.test.ts"
      provides: "Unit tests for phone variation matching, company-over-lead priority, contact name fallback, and timeout handling"
    - path: "src/app/api/telcode/caller-lookup/route.test.ts"
      provides: "Unit tests for route auth (401), validation (400), GET/POST payload extraction, and 200 response shape"
  key_links:
    - from: "src/app/api/telcode/caller-lookup/route.ts"
      to: "src/services/telephony/caller-lookup.ts"
      via: "Calls lookupCallerByPhoneServer(phoneNumber)"
    - from: "src/app/api/telcode/caller-lookup/route.ts"
      to: "src/lib/external-api-auth.ts"
      via: "Validates x-api-key / Bearer key or Telcode webhook secret (TELCODE_WEBHOOK_SECRET / settings.telcode.webhookSecret)"
    - from: "src/services/telephony/caller-lookup.ts"
      to: "src/lib/phone-utils.ts"
      via: "Uses getAustralianPhoneVariations and phonesMatch for cross-format AU phone matching"
---

# Phase 100: Telcode Caller Lookup Webhook

## Goal
Build a fast (< 5s), authenticated `/api/telcode/caller-lookup` endpoint so Telcode's AI voice agent (Chloe) can look up an incoming caller's phone number in ProspectPlus and retrieve the contact name and business name (`"Am I speaking with Jane from Parcel Post?"`).

## Tasks

### Task 1: Create fast parallel caller lookup service
- **File:** `src/services/telephony/caller-lookup.ts`
- **Action:**
  - Export `CallerLookupResult` interface:
    - `found: boolean`
    - `contactName: string | null`
    - `businessName: string | null`
    - `customerName: string | null` (alias of `businessName` for caller compatibility)
    - `recordType: 'company' | 'lead' | 'cs_request' | null`
    - `recordId: string | null`
    - `prospectPlusId: string | null`
    - `contactTitle: string | null`
    - `matchSource: 'contacts_subcollection' | 'company_customer_phone' | 'company_accounts_phone' | 'lead_customer_phone' | 'cs_request' | null`
    - `latencyMs: number`
    - `timedOut?: boolean`
  - Implement `lookupCallerByPhoneServer(phoneNumber: string, options?: { timeoutMs?: number })`:
    - Generate variations via `getAustralianPhoneVariations(phoneNumber)` (chunked into slices of <= 30 for Firestore `in` queries).
    - Execute parallel `Promise.all` queries with `.limit(5)`:
      1. `db.collectionGroup('contacts').where('phone', 'in', chunk).limit(5).get()`
      2. `db.collection('companies').where('customerPhone', 'in', chunk).limit(5).get()`
      3. `db.collection('companies').where('accountsPhone', 'in', chunk).limit(5).get()`
      4. `db.collection('leads').where('customerPhone', 'in', chunk).limit(5).get()`
      5. `db.collection('cs_requests').where('contactPhone', 'in', chunk).limit(3).get()`
    - Resolve parent `companies`/`leads` doc when matched via `contacts` subcollection, preferring `companies` over `leads` if multiple matches exist.
    - When matched via top-level `customerPhone`/`accountsPhone`, fetch up to 10 docs from the winning parent's `contacts` subcollection to resolve `contactName` (matching `phonesMatch`, then `isAccountsPayable` if matched on `accountsPhone`, then `isPrimary`, then first contact, then `address.attention`).
    - Enforce a `4000ms` default timeout guard (`Promise.race`) so the caller never waits past Telcode's 5s limit.

### Task 2: Create `/api/telcode/caller-lookup` GET & POST route
- **File:** `src/app/api/telcode/caller-lookup/route.ts`
- **Action:**
  - Set `export const dynamic = 'force-dynamic';`
  - Support authentication via either:
    - `validateExternalApiKey(req)` (`x-api-key`, `?api_key=`, `Authorization: Bearer <api_key>`)
    - Telcode webhook secret (`x-webhook-token`, `?token=`, or `Authorization: Bearer <secret>`) checked against `settings.telcode?.webhookSecret`, `process.env.TELCODE_WEBHOOK_SECRET`, and `process.env.WEBHOOK_SECRET` (plus `allowedIps` check when configured).
  - Return `401` if unauthorized.
  - Extract phone number from:
    - `GET`: query params `phone`, `caller_number`, `caller`, `from`, `number`, `phoneNumber`
    - `POST`: JSON body fields `phone`, `caller_number`, `caller`, `from`, `number`, `phoneNumber`, or nested `data.caller_number` / `data.from`
  - Return `400` if phone number is missing or has fewer than 6 digits.
  - Call `lookupCallerByPhoneServer(phone)` and return `200` JSON with `{ success: true, ...result }`.

### Task 3: Add unit tests for service and route
- **Files:**
  - `src/services/telephony/caller-lookup.test.ts`
  - `src/app/api/telcode/caller-lookup/route.test.ts`
- **Action:**
  - Mock `firebase-admin/firestore` and `telephony-server` to test:
    - Auth rejection (401) and acceptance (`x-api-key`, `x-webhook-token`, `Bearer`)
    - Missing/invalid phone validation (400)
    - GET query param and POST JSON body extraction
    - Contact subcollection match returning exact contact name + parent company name
    - Company-over-Lead precedence
    - Top-level `customerPhone` match resolving primary contact name
    - Unmatched number returning `200` with `found: false`
    - Timeout guard returning within SLA without throwing
  - Run `npm test` (or `npx vitest run`) on the new tests and `npm run typecheck` to verify zero regressions.

## Verification
1. `npx vitest run src/services/telephony/caller-lookup.test.ts src/app/api/telcode/caller-lookup/route.test.ts` passes all cases.
2. TypeScript check (`npx tsc --noEmit`) passes with no errors in modified files.
