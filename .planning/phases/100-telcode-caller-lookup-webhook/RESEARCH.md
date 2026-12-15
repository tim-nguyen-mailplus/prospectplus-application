# Phase 100 Research: Telcode Caller Lookup Webhook

**Researched:** 2026-12-15
**Goal:** Provide a fast (< 5s) authenticated API/webhook endpoint for Telcode's AI voice agent ("Chloe") to look up an incoming caller's phone number in ProspectPlus and return `contactName` and `businessName` / `customerName`.

## Existing Codebase Findings

1. **Telephony & Telcode Integration**
   - `src/app/api/telcode/webhook/route.ts` and `src/app/api/telcode/webhook/[secret]/route.ts` handle inbound Telcode webhooks.
   - Auth uses `getTelephonySettingsServer()` (`settings.telcode?.webhookSecret`), `process.env.TELCODE_WEBHOOK_SECRET`, `process.env.WEBHOOK_SECRET`, and optional `allowedIps`.
   - External REST API routes (`src/app/api/v1/**`) use `validateExternalApiKey(req)` from `src/lib/external-api-auth.ts` (`x-api-key`, `?api_key=`, or `Authorization: Bearer <key>`).

2. **Phone Normalization & Variations**
   - `src/lib/phone-utils.ts` provides `getAustralianPhoneVariations(phoneNumber)` (returns ~10-14 Australian formatting variations across `04...`, `614...`, `+614...`, spaces, dashes, landlines, 1300/1800) and `phonesMatch(a, b)`.

3. **Existing Lookup Performance Bottleneck**
   - `findAllLeadsByPhoneNumberServer` in `src/services/firebase-server.ts` runs sequential `for` loops over every variation across `leads`, `companies`, `collectionGroup('contacts')`, `cs_requests`, `cancellations`, and `onboarding_requests` (60+ sequential Firestore roundtrips).
   - That is too slow and risky for a 5-second voice-AI SLA, and it only returns `{ id, type }` without the matched contact's name or company's name.

4. **Firestore Indexes**
   - `firestore.indexes.json` already defines `COLLECTION_GROUP` indexes on `contacts.phone` (ASCENDING/DESCENDING), so `db.collectionGroup('contacts').where('phone', 'in', variations).limit(5).get()` is supported without adding new composite indexes.
   - Top-level `companies.customerPhone`, `companies.accountsPhone`, and `leads.customerPhone` have automatic single-field indexes in Firestore.

5. **Data Model (`src/lib/types.ts`)**
   - `Lead` / Company documents store `companyName`, `customerPhone`, `accountsPhone`, `prospectPlusId`, `address?.attention`, and `contacts` subcollection.
   - `Contact` documents store `name`, `firstName`, `lastName`, `title`, `phone`, `isPrimary`, `isAccountsPayable`.
