---
phase: 100-remove-hardcoded-fallback-secrets-and-rotate-keys
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - apphosting.yaml
  - .env.example
  - src/lib/external-api-auth.ts
  - src/app/api/companies/[id]/services/route.ts
  - src/app/api/lpo-leads/route.ts
  - src/app/api/territory/check/route.ts
  - src/app/api/localmile/message-operator/route.ts
  - src/app/api/localmile/scheduled-jobs/route.ts
  - src/app/api/contacts/check-portal-access/route.ts
  - src/services/localmile-sync-server.ts
  - src/services/localmile-recredit-action.ts
  - src/services/netsuite-localmile-proxy.ts
  - src/lib/api-auth.ts
  - src/app/api/cron/accounts-enquiry-reminders/route.ts
  - src/app/api/cron/sync-rta-invoices/route.ts
  - src/app/api/cron/sync-rta-companies/route.ts
  - src/app/api/cron/debt-contact-reminders/route.ts
  - src/app/api/cron/send-cancellation-reminders/route.ts
  - src/app/api/cron/weekly-release-deck/route.ts
  - src/app/api/cron/process-scheduled-service-changes/route.ts
  - src/app/api/cron/lock-prior-month-invoices/route.ts
  - src/app/api/cron/sync-account-types/route.ts
  - src/app/api/cron/process-scheduled-cancellations/route.ts
  - src/app/api/cron/weekly-accounts-enquiries-report/route.ts
  - src/app/api/cron/run-scheduled-reports/route.ts
  - src/app/api/dialpad/webhook/[secret]/route.ts
  - src/app/api/admin/telephony/provision-dialpad-webhook/route.ts
  - src/app/api/admin/telephony/webhook-urls/route.ts
  - src/app/admin/settings/telephony/page.tsx
  - src/lib/localmile-security.ts
  - src/app/api/security/lead-token/route.ts
  - src/lib/franchisee-token.ts
  - src/components/share-opportunity-dialog.tsx
  - src/components/multisite-email-dialog.tsx
  - src/components/service-selection-dialog.tsx
  - src/components/account-manager/lead-email-dialog.tsx
  - src/components/lead-profile.tsx
  - src/components/product-quote-dialog.tsx
  - src/components/post-call-outcome-dialog.tsx
  - src/components/leads-client.tsx
  - src/app/lpo-opportunities/page.tsx
  - src/app/scf/[scfId]/page.tsx
  - src/app/admin/mailbox/page.tsx
autonomous: false
requirements:
  - SEC-FAIL-CLOSED-01
  - SEC-FAIL-CLOSED-02
  - SEC-FAIL-CLOSED-03
  - SEC-KEY-ROTATION-01
must_haves:
  truths:
    - "Zero hardcoded secret strings ('454e75f8...', 'a5882b1f...', 'prospectplus-cron-secret', 'LocalMileSecKeyFallbackValue2026!!!', 'FranchiseeContactSecKey2026!!!', 'XAZkNK8d...') remain anywhere in src/"
    - "Missing environment variables fail closed (401/500 or explicit thrown Error) — never falling back to a default secret or matching 'Bearer undefined'"
    - "All cron routes either delegate to requireCronOrAdmin(req) or fail closed when CRON_SECRET is unset"
    - "Client components never call encryptLeadId() with a browser-side secret; lead/company public tokens are minted by an authenticated server endpoint (/api/security/lead-token) or server components"
    - "Super Admin telephony settings page fetches webhook URLs from an authenticated Super Admin API instead of reading NEXT_PUBLIC_WEBHOOK_SECRET or a hardcoded fallback"
    - "All required secrets are provisioned in Google Cloud Secret Manager and mapped in apphosting.yaml before rollout, and all exposed keys are rotated across external systems (NetSuite, LocalMile Plus, Aircall, Dialpad, Cloud Scheduler)"
---

# Phase 100: Remove Hardcoded Fallback Secrets & Rotate Exposed Keys

## Goal
Eliminate all hardcoded fallback secrets across API auth, cron jobs, telephony webhooks, lead token encryption (`localmile-security.ts`), and franchisee token encryption (`franchisee-token.ts`) so missing environment variables fail closed, move browser-side token generation to authenticated server endpoints, and rotate all exposed keys.

---

## Wave 1 — Secret Provisioning & Pre-Deploy Checklist (Human Gate)
**Why first:** `apphosting.yaml` currently omits `EXTERNAL_API_KEY`, `PROSPECTPLUS_API_KEY`, `NETSUITE_API_KEY`, `MAILPLUS_GENERAL_API_KEY`, `NEXTAUTH_SECRET`, and `MPNS_API_KEY`. Deploying fail-closed code before these secrets exist in Secret Manager will immediately break production endpoints.

1. **Generate new cryptographically random secrets** (32+ bytes hex/base64) for:
   - `EXTERNAL_API_KEY` / `PROSPECTPLUS_API_KEY` / `NETSUITE_API_KEY` (replacing `454e75f843954875ccff72537d7702ba1ab6f65c`)
   - `LOCALMILE_PLUS_API_KEY` (coordinate rotation with LocalMile Plus backend)
   - `CRON_SECRET` (replacing `prospectplus-cron-secret`)
   - `WEBHOOK_SECRET` (replacing `a5882b1fcfcd41a085b624fae1cd2948`)
   - `LOCALMILE_TOKEN_SECRET` (or `EXTERNAL_API_KEY`, replacing `LocalMileSecKeyFallbackValue2026!!!`)
   - `FRANCHISEE_TOKEN_SECRET` (or `NEXTAUTH_SECRET`, replacing `FranchiseeContactSecKey2026!!!`)
   - `MPNS_API_KEY` (replacing `XAZkNK8dVs463EtP7WXWhcUQ0z8Xce47XklzpcBj`)
2. **Add secrets to Google Cloud Secret Manager & `apphosting.yaml`** (and `.env.local` for local dev).
3. **Note on zero-downtime key rotation:**
   - For inbound API keys (`EXTERNAL_API_KEY`, `PROSPECTPLUS_API_KEY`, `NETSUITE_API_KEY`), optionally support a comma-separated list during a brief cutover window while updating NetSuite/LocalMile Plus callers, then remove the old key.
   - For `WEBHOOK_SECRET`, update Aircall & Dialpad webhook URLs immediately after deploying the rotated secret (or re-provision via `/admin/settings/telephony`).

---

## Wave 2 — External API Key & Outbound Key Hardening
**Targets:**
- `src/lib/external-api-auth.ts`: Remove `'454e75f843954875ccff72537d7702ba1ab6f65c'` from `validApiKeys`. If `validApiKeys.length === 0` and no valid Firebase ID token is provided, return `false` (and log a server error).
- `src/app/api/companies/[id]/services/route.ts`: Remove `'454e75f843954875ccff72537d7702ba1ab6f65c'` fallback; reuse `validateExternalApiKey(req)` from `@/lib/external-api-auth`.
- `src/app/api/lpo-leads/route.ts`: Remove `'454e75f8...'` fallback; fail closed (`if (!API_KEY || apiKeyHeader !== API_KEY) return 401`).
- `src/app/api/territory/check/route.ts`: Remove `'454e75f8...'` fallback; fail closed (`if (!API_KEY || apiKeyHeader !== API_KEY) return 401`).
- `src/app/api/localmile/message-operator/route.ts`: Remove `'454e75f8...'` fallback; fail closed.
- `src/app/api/localmile/scheduled-jobs/route.ts`, `src/services/localmile-sync-server.ts`, `src/services/localmile-recredit-action.ts`, `src/services/netsuite-localmile-proxy.ts`: Remove `'454e75f8...'` fallback; throw/return error if `LOCALMILE_PLUS_API_KEY` (and `PROSPECTPLUS_API_KEY`) is unset.
- `src/app/api/contacts/check-portal-access/route.ts`: Remove `'XAZkNK8dVs463EtP7WXWhcUQ0z8Xce47XklzpcBj'` fallback; fail closed if `MPNS_API_KEY` is unset.

---

## Wave 3 — Cron Secret Hardening (Fail Closed)
**Targets:**
- `src/lib/api-auth.ts` (`requireCronOrAdmin`): Remove `|| 'prospectplus-cron-secret'`. Only accept `Bearer ${cronSecret}` / `x-cron-key` when `cronSecret` is non-empty (`if (cronSecret && ...)`).
- **10 cron routes with hardcoded fallback** (`accounts-enquiry-reminders`, `sync-rta-invoices`, `sync-rta-companies`, `debt-contact-reminders`, `send-cancellation-reminders`, `weekly-release-deck`, `process-scheduled-service-changes`, `lock-prior-month-invoices`, `sync-account-types`, `process-scheduled-cancellations`):
  - Remove `|| 'prospectplus-cron-secret'` and standardize on `requireCronOrAdmin(req)` (or explicit `if (!cronSecret || authHeader !== \`Bearer ${cronSecret}\`) return 401`).
- **2 cron routes that currently fail OPEN** when `CRON_SECRET` is unset (`weekly-accounts-enquiries-report`, `run-scheduled-reports`):
  - Change `if (cronSecret && authHeader !== ...)` to `if (!cronSecret || authHeader !== \`Bearer ${cronSecret}\`) return 401`.

---

## Wave 4 — Telephony Webhook Secret Hardening
**Targets:**
- `src/app/api/dialpad/webhook/[secret]/route.ts`: Remove `|| 'a5882b1fcfcd41a085b624fae1cd2948'`. Keep `if (!configuredSecret || secret !== configuredSecret) return 401`.
- `src/app/api/admin/telephony/provision-dialpad-webhook/route.ts`: Remove `|| 'a5882b1fcfcd41a085b624fae1cd2948'`. Return `500` if `process.env.WEBHOOK_SECRET` is missing.
- `src/app/api/admin/telephony/webhook-urls/route.ts` *(new)*: Authenticated Super Admin `GET` route (`requireUser` with `super user`) that returns `{ dialpadWebhookUrl, aircallWebhookUrl }` using server-side `process.env.WEBHOOK_SECRET` (returning `500` or `{ configured: false }` if missing).
- `src/app/admin/settings/telephony/page.tsx`: Remove `process.env.NEXT_PUBLIC_WEBHOOK_SECRET || 'a5882b1fcfcd41a085b624fae1cd2948'` and fetch the URLs from `/api/admin/telephony/webhook-urls` via `authFetch`.

---

## Wave 5 — `localmile-security.ts` & `franchisee-token.ts` Hardening + Client Refactor
**Targets:**
- `src/lib/franchisee-token.ts`:
  - Remove `'FranchiseeContactSecKey2026!!!'` fallback.
  - Lazily resolve `getEncryptionKey()` inside `generateFranchiseeProfileToken` / `verifyFranchiseeProfileToken` and throw an explicit `Error('Missing franchisee token secret env var')` if none of `FRANCHISEE_TOKEN_SECRET`, `EXTERNAL_API_KEY`, `MAILPLUS_GENERAL_API_KEY`, `NEXTAUTH_SECRET` is set (lazy evaluation prevents `next build` module-import crashes when env vars are only present at runtime).
- `src/lib/localmile-security.ts`:
  - Remove `'LocalMileSecKeyFallbackValue2026!!!'` from both `SECRET` (line 4) and the `catch` fallback in `decryptLeadId` (line 60).
  - Lazily derive `ENCRYPTION_KEY` from `process.env.LOCALMILE_TOKEN_SECRET || process.env.EXTERNAL_API_KEY || process.env.MAILPLUS_GENERAL_API_KEY` and throw if missing (fail closed; `decryptLeadId` returns `null` when key is missing or decryption fails).
- **Client-side callers of `encryptLeadId`** (`share-opportunity-dialog.tsx`, `multisite-email-dialog.tsx`, `service-selection-dialog.tsx`, `account-manager/lead-email-dialog.tsx`, `lead-profile.tsx`, `product-quote-dialog.tsx`, `post-call-outcome-dialog.tsx`, `leads-client.tsx`, `src/app/lpo-opportunities/page.tsx`, `src/app/scf/[scfId]/page.tsx`, `src/app/admin/mailbox/page.tsx`):
  - Create `POST /api/security/lead-token` (authenticated via `requireUser`) that accepts `{ leadId }` (or `{ leadIds }`) and returns `{ token }` (or `{ sofUrl, localMileRegistrationUrl, lpoOpportunityUrl }`) signed on the server.
  - Update client components to request tokens from `/api/security/lead-token` via `authFetch` (or pass server-generated tokens as props from Server Components) instead of importing Node `crypto` / `localmile-security.ts` in browser bundles.

---

## Wave 6 — Verification & Key Rotation Cutover
1. Run `npm run typecheck` and `npm run build` (ensuring no client bundle imports `crypto` or fails at build time).
2. Verify grep for all removed fallback literals returns zero matches in `src/`.
3. Test with missing env vars in local/staging: confirm API routes return `401`/`500` rather than accepting fallback secrets.
4. Rotate keys in external services:
   - NetSuite RESTlets / Scheduled Scripts → new `NETSUITE_API_KEY` / `EXTERNAL_API_KEY`
   - LocalMile Plus Cloud Functions → new `LOCALMILE_PLUS_API_KEY`
   - Google Cloud Scheduler / cron triggers → new `CRON_SECRET`
   - Aircall & Dialpad webhooks → new `WEBHOOK_SECRET`
   - MPNS portal check → new `MPNS_API_KEY`
