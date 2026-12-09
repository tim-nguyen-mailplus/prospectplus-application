# Phase 98: Email Route Authentication & Attachment Hardening

## Objective
Eliminate unauthenticated email-sending/relay surface across Next.js API routes and remove arbitrary local file reads (`fs.readFileSync`, `file://`, `/...`) and unvalidated `fetch()` (SSRF) from `src/lib/email-dispatcher.ts` attachment handling—without breaking legitimate internal UI email flows, scheduled cron jobs, or public prospect/customer workflows.

---

## Wave 1: Attachment Hardening in `src/lib/email-dispatcher.ts` & Trusted Caller Migration

### 1.1 Harden `email-dispatcher.ts` Attachment Handling
**File:** `src/lib/email-dispatcher.ts`
- Update `EmailAttachment` interface to support pre-loaded in-memory content (`contentBase64?: string`, `contentType?: string`) alongside `url?: string`.
- **Remove `fs.readFileSync` and `file://` / `/` local path handling** from both:
  - **Microsoft Graph branch** (lines ~548–579): remove `att.url.startsWith('/') || att.url.startsWith('file://')` and dynamic `import('fs')`.
  - **Nodemailer SMTP branch** (lines ~490–495): do **not** pass `att.url` as `{ path: att.url }` (since `nodemailer` reads local filesystem paths and fetches arbitrary URLs when given `path`). Instead, resolve attachments through a single validated helper `resolveSafeAttachmentBytes(att)` and pass `{ filename: att.name, content: Buffer.from(base64, 'base64') }` to `nodemailer`.
- **Replace unvalidated `fetch(att.url)`** with a strict validator `resolveSafeAttachmentBytes(att)`:
  1. If `att.contentBase64` is provided, use it directly (enforce max size, e.g. 15 MB decoded).
  2. If `att.url` starts with `data:`, parse base64 payload (enforce max size).
  3. If `att.url` is an `https://` URL:
     - Parse with `new URL(att.url)` and require `protocol === 'https:'`.
     - Enforce an explicit **hostname allowlist** (e.g., `firebasestorage.googleapis.com`, `storage.googleapis.com`, `lh3.googleusercontent.com`).
     - Reject IP literals, `localhost`, `.local`, `.internal`, link-local (`169.254.0.0/16`), and private IPv4/IPv6 ranges.
     - Fetch with `redirect: 'error'` (prevent open-redirect SSRF bypass), an `AbortSignal.timeout(10_000)`, and a strict byte cap (e.g. 15 MB).
  4. Reject `http://`, `file://`, `/...`, and any unknown scheme with a logged warning (skipping the attachment or failing closed).

### 1.2 Migrate Legitimate Server-Side Local-File Callers
These 4 server-side callers currently pass local filesystem paths to `sendPhysicalEmail` and must be updated to read their own fixed/trusted files server-side and pass `contentBase64` (or `data:` URI):
1. `src/app/api/franchise-prospects/create/route.ts` (`Zee sales process/Franchise  Brochure.pdf`)
2. `src/app/api/franchise-prospects/send-email/route.ts` (`Zee sales process/Franchise  Brochure.pdf`)
3. `src/app/api/cron/weekly-release-deck/route.ts` (`file://${deckPath}` from `public/` or `docs/`)
4. `src/lib/daily-call-audit/audit-runner.ts` (`file://${pdfFilePath}` and `file://${docxFilePath}` from `tmp/reports/`)

---

## Wave 2: Disable or Protect Unauthenticated Email Routes

Use existing helpers from `src/lib/api-auth.ts` (`requireUser`, `requireAdminOrSuperAdmin`, `requireCronOrAdmin`).

### 2.1 High-Risk Arbitrary Relay & Test Endpoints (Protect with `requireUser` / `requireAdminOrSuperAdmin`, or Disable)
- `src/app/api/integrations/netsuite/send-email/route.ts` — Accepts arbitrary `from`, `to`, `cc`, `subject`, `html`. Currently has **no callers** in `src/`; either **disable (return `410 Gone` / remove)** or gate with `requireAdminOrSuperAdmin` + shared-secret header if used by external NetSuite scripts.
- `src/app/api/campaigns/send-custom-email/route.ts` — Accepts arbitrary `to`, `subject`, `html`, `customFrom`, `attachments`. Gate with `requireUser(request, { disallowedRoles: ['user'] })` (and verify/derive `customFrom` or sender identity from authenticated user where appropriate).
- `src/app/api/notifications/email/route.ts` — Dispatches 15+ internal notification templates. Gate with `requireUser(request, { disallowedRoles: ['user'] })`.
- `src/app/api/campaigns/test-connection/route.ts` — Gate with `requireAdminOrSuperAdmin(request)`.
- `src/app/api/admin/scans/send-test-*-report/route.ts` (8 routes) — Gate all 8 with `requireAdminOrSuperAdmin(request)`.

### 2.2 Internal Operational & Workflow Email Routes (Gate with `requireUser`)
Add `requireUser(request, { disallowedRoles: ['user'] })` (or role-appropriate `allowedRoles`) to:
- `src/app/api/accounts-enquiries/[enquiryId]/send-email/route.ts`
- `src/app/api/accounts-enquiries/[enquiryId]/chase-franchisee-email/route.ts`
- `src/app/api/admin/franchisees/send-contact-update-links/route.ts` (`requireAdminOrSuperAdmin`)
- `src/app/api/email/contact-am/route.ts`
- `src/app/api/email/verify/route.ts`
- `src/app/api/export-requests/route.ts` & `src/app/api/export-requests/action/route.ts`
- `src/app/api/franchise-prospects/create/route.ts`
- `src/app/api/franchise-prospects/send-email/route.ts`
- `src/app/api/franchise-prospects/send-step-email/route.ts`
- `src/app/api/franchisees/presales/send-deed-email/route.ts`
- `src/app/api/franchisees/presales/send-im-email/route.ts`
- `src/app/api/invoices/notify-missing-companies/route.ts`
- `src/app/api/invoices/rate-changes/[id]/route.ts`
- `src/app/api/leads/route.ts`
- `src/app/api/localmile/message-operator/route.ts`
- `src/app/api/lpo-leads/route.ts`
- `src/app/api/lpo-opportunities/share-email/route.ts`
- `src/app/api/marketing/surveys/[surveyId]/remind/route.ts`
- `src/app/api/marketing/surveys/[surveyId]/send/route.ts`
- `src/app/api/onboarding-requests/notify-email/route.ts`
- `src/app/api/scf/send-quote/route.ts`

### 2.3 Cron / Scheduled Job Routes (Gate with `requireCronOrAdmin`)
- `src/app/api/calendar/training-reminders/route.ts`
- `src/app/api/localmile/scheduled-jobs/depot-lodgements/route.ts`
- `src/app/api/tickets/missed-sweep/route.ts`

### 2.4 Public / Token-Gated Routes (Keep Unauthenticated, Harden Rate/Token Validation)
Do **not** require Firebase user login on routes intended for unauthenticated external recipients:
- `src/app/api/auth/forgot-password/route.ts`
- `src/app/api/auth/2fa/send/route.ts` (validate active 2FA session/UID)
- `src/app/api/auth/email/send-verification/route.ts`
- `src/app/api/campaigns/track/click/route.ts` & `open/route.ts`
- `src/app/api/tracking/email-click/route.ts` & `email-open/route.ts`
- `src/app/api/public/surveys/[surveyId]/respond/route.ts`
- `src/app/api/deed-of-variation/sign/route.ts` (token-gated)
- `src/app/api/franchisee/profile/request-link/route.ts` (public self-service link request; rate-limit by IP/email)
- `src/app/api/calendar/book/route.ts`, `book-training/route.ts`, `cancel-appointment/route.ts` (verify whether public booking pages or authenticated users call them; if public, rate-limit and restrict recipient domains/fields).

---

## Wave 3: Client-Side Caller Updates (`Authorization: Bearer <idToken>`)

- Create or reuse a lightweight client helper (e.g. `authFetch` using `auth.currentUser?.getIdToken()`) for all UI components and `src/services/*` callers of `/api/campaigns/send-custom-email`, `/api/notifications/email`, `/api/email/contact-am`, `/api/admin/scans/send-test-*`, etc.
- Update ~30+ client `fetch(...)` call sites (including `src/components/email-dialog.tsx`, `src/components/lead-profile.tsx`, `src/components/customer-success/manage-cancellation-dialog.tsx`, `src/components/customer-success/cs-requests-dashboard.tsx`, `src/components/admin/daily-report-recipients.tsx`, `src/services/firebase.ts`, `src/services/admin-approval.ts`, etc.) to include `Authorization: Bearer ${token}`.

---

## Verification
1. Run `npm run typecheck` / `npx tsc --noEmit` to confirm zero type errors after `EmailAttachment` changes.
2. Verify unauthenticated `POST /api/campaigns/send-custom-email` and `POST /api/notifications/email` return `401 Unauthorized`.
3. Verify `sendPhysicalEmail` rejects `file://`, `/etc/passwd`, `http://`, and `http://169.254.169.254/...` while still delivering:
   - `data:` URI `.ics` invites (`calendar/book-training`)
   - Firebase Storage `https://firebasestorage.googleapis.com/...` attachments (`email-dialog`, `debt-email-invoices-dialog`)
   - Migrated server-side `contentBase64` attachments (`franchise-prospects/create`, `franchise-prospects/send-email`, `cron/weekly-release-deck`, `daily-call-audit/audit-runner`).
