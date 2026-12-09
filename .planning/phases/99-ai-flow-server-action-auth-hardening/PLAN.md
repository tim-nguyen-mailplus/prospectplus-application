---
phase: 99-ai-flow-server-action-auth-hardening
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/ai/flows/ask-query-flow.ts
  - src/ai/flows/ask-training-assist-flow.ts
  - src/ai/flows/generate-email-draft.ts
  - src/ai/flows/classify-email-intent.ts
  - src/ai/flows/ai-lead-scoring.ts
  - src/ai/flows/analyze-visit-note.ts
  - src/ai/flows/improve-script.ts
  - src/ai/flows/talking-point-suggestions.ts
  - src/ai/flows/initiate-call-flow.ts
  - src/ai/flows/get-user-call-transcripts-flow.ts
  - src/ai/flows/get-leads-tool.ts
  - src/ai/flows/analyze-checkin-flow.ts
  - src/ai/flows/prospect-website-tool.ts
  - src/ai/flows/score-cold-call.ts
  - src/ai/flows/discover-multisite-branches-flow.ts
  - src/ai/flows/get-call-transcript-flow.ts
  - src/ai/flows/analyze-transcript-flow.ts
  - src/ai/flows/analyze-debt-call-flow.ts
  - src/ai/flows/next-best-action.ts
  - src/ai/flows/gather-company-insights.ts
  - src/ai/flows/analyze-business-card.ts
  - src/ai/flows/generate-marketing-asset.ts
  - src/lib/ai-client.ts
  - src/app/api/ai/run/route.ts
  - src/app/unmatched-activities/page.tsx
  - src/app/transcripts/page.tsx
  - src/app/check-in/[leadId]/page.tsx
  - src/app/check-in/[leadId]/manual/page.tsx
  - src/app/signed-customers/page.tsx
  - src/components/check-in/[leadId]/page.tsx
  - src/components/signed-customers/page.tsx
  - src/components/cold-call-scorecard.tsx
  - src/components/discover-multisites-dialog.tsx
  - src/components/calls-client.tsx
  - src/components/transcript-viewer.tsx
  - src/components/debt-management/debt-action-workbench.tsx
  - src/components/debt-management/debt-action-drawer.tsx
  - src/components/lead-profile.tsx
  - src/components/new-lead-form.tsx
  - src/components/quick-add-lead-dialog.tsx
  - src/components/marketing/template-builder.tsx
  - src/components/leads-map-client.tsx
  - src/services/firebase.ts
autonomous: true
requirements:
  - AI-AUTH-01
  - AI-AUTH-02
  - AI-AUTH-03
must_haves:
  truths:
    - "Zero files in src/ai/flows/* declare 'use server', eliminating unauthenticated Next.js Server Action endpoints"
    - "All client-triggered AI flow invocations pass a Firebase ID token and are verified server-side via adminApp/getAuth().verifyIdToken before executing"
    - "Server-side callers (API routes, webhooks such as /api/aircall/webhook/[secret], and src/services/netsuite.ts) continue importing internal AI flows directly without requiring a user idToken"
    - "Signed-in users experience no functional regression across all AI features (website prospecting, business card scan, cold call scoring, debt call analysis, transcript analysis, check-in analysis, multisite discovery, marketing asset generation, next-best-action, company insights)"
    - "Unauthenticated or expired-token requests to /api/ai/run return HTTP 401"
  artifacts:
    - path: "src/lib/ai-client.ts"
      provides: "Authenticated client helper that fetches the current Firebase user's ID token and POSTs to /api/ai/run"
      exports: ["invokeAiFlow"]
    - path: "src/app/api/ai/run/route.ts"
      provides: "Single authenticated API dispatcher verifying Firebase ID token via verifyIdToken and routing to allowed internal AI flows"
      exports: ["POST"]
  key_links:
    - from: "src/lib/ai-client.ts"
      to: "/api/ai/run"
      via: "Attaches Authorization: Bearer <idToken> from firebase/auth getAuth().currentUser.getIdToken()"
    - from: "src/app/api/ai/run/route.ts"
      to: "src/lib/api-auth.ts"
      via: "Verifies Firebase ID token with verifyIdToken before dispatching to internal src/ai/flows/*"
---

# Phase 99: AI Flow Server Action Auth Hardening

## Goal
Eliminate unauthenticated Next.js Server Action exposure across `src/ai/flows/*` by removing `'use server'` from all internal AI flow modules and routing all client-side AI flow calls through a Firebase `verifyIdToken`-authenticated API boundary (`/api/ai/run`), while preserving direct server-side imports for API routes and webhooks.

---

## Wave 1 — Remove `'use server'` from Server-Only & Unused AI Flows

### Task 1.1: Strip `'use server'` from server-only and dev-only flows
Remove the `'use server';` directive from the 9 flows that are never imported by `'use client'` components:
- `src/ai/flows/ask-query-flow.ts` (called by `src/app/api/ask/route.ts`)
- `src/ai/flows/ask-training-assist-flow.ts` (called by `src/app/api/ask/training/assist/route.ts`)
- `src/ai/flows/generate-email-draft.ts` (called by `src/app/api/copilot/draft/route.ts`)
- `src/ai/flows/classify-email-intent.ts` (called by `src/app/api/integrations/microsoft/webhook/route.ts`)
- `src/ai/flows/ai-lead-scoring.ts` (`src/ai/dev.ts` only)
- `src/ai/flows/analyze-visit-note.ts` (`src/ai/dev.ts` only)
- `src/ai/flows/improve-script.ts` (`src/ai/dev.ts` only)
- `src/ai/flows/talking-point-suggestions.ts` (`src/ai/dev.ts` only)
- `src/ai/flows/initiate-call-flow.ts` (unused in `src/`)

**Acceptance:** None of these 9 files contain `'use server'`; existing `/api/ask`, `/api/copilot/draft`, and `/api/integrations/microsoft/webhook` routes continue to compile and run unchanged.

---

## Wave 2 — Authenticated AI API Dispatcher & Client Helper

### Task 2.1: Create authenticated API endpoint `src/app/api/ai/run/route.ts`
Create a `POST` route handler that:
1. Extracts `Authorization: Bearer <token>` and verifies it using `getAuth(adminApp).verifyIdToken(token)` (matching the pattern in `src/lib/api-auth.ts`). Returns `401 Unauthorized` if missing or invalid.
2. Accepts `{ flow: string, input: unknown }` and dispatches to an explicit allowlist of the 13 client-callable flows:
   - `getUserCallTranscripts` → `src/ai/flows/get-user-call-transcripts-flow.ts`
   - `getLeadsTool` → `src/ai/flows/get-leads-tool.ts`
   - `analyzeCheckin` → `src/ai/flows/analyze-checkin-flow.ts`
   - `prospectWebsiteTool` → `src/ai/flows/prospect-website-tool.ts`
   - `scoreColdCall` → `src/ai/flows/score-cold-call.ts`
   - `discoverCompanyBranches` / `findCompanyWebsite` → `src/ai/flows/discover-multisite-branches-flow.ts`
   - `getCallTranscriptByCallId` → `src/ai/flows/get-call-transcript-flow.ts`
   - `analyzeTranscript` → `src/ai/flows/analyze-transcript-flow.ts`
   - `analyzeDebtCall` → `src/ai/flows/analyze-debt-call-flow.ts`
   - `generateNextBestAction` → `src/ai/flows/next-best-action.ts`
   - `gatherCompanyInsights` → `src/ai/flows/gather-company-insights.ts`
   - `analyzeBusinessCard` → `src/ai/flows/analyze-business-card.ts`
   - `generateMarketingAsset` → `src/ai/flows/generate-marketing-asset.ts`
3. Returns `400 Bad Request` for unknown flow names and `200` with `{ result }` on success.

### Task 2.2: Create client helper `src/lib/ai-client.ts`
Create `invokeAiFlow<TOutput>(flow: AiFlowName, input: unknown): Promise<TOutput>` (`'use client'`):
1. Reads `getAuth(app).currentUser?.getIdToken()`; throws an explicit auth error if no user is signed in.
2. `fetch('/api/ai/run', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: \`Bearer \${token}\` }, body: JSON.stringify({ flow, input }) })`.
3. Parses JSON, throws descriptive error on non-2xx responses, and returns `data.result`.

**Acceptance:** `POST /api/ai/run` rejects unauthenticated requests with `401` and executes allowlisted flows when given a valid Firebase ID token.

---

## Wave 3 — Migrate Client Callers & Remove Remaining `'use server'`

### Task 3.1: Migrate all `'use client'` callers from direct flow imports to `invokeAiFlow`
Replace runtime flow imports (keeping `import type` where needed) in:
- `src/app/unmatched-activities/page.tsx` (`getUserCallTranscripts`, `getLeadsTool`)
- `src/app/transcripts/page.tsx` (`getUserCallTranscripts`, `getLeadsTool`)
- `src/app/check-in/[leadId]/page.tsx`, `src/app/check-in/[leadId]/manual/page.tsx`, `src/components/check-in/[leadId]/page.tsx` (`analyzeCheckin`)
- `src/app/signed-customers/page.tsx`, `src/components/signed-customers/page.tsx`, `src/components/leads-map-client.tsx`, `src/services/firebase.ts` (`prospectWebsiteTool`)
- `src/components/lead-profile.tsx` (`prospectWebsiteTool`, `generateNextBestAction`, `gatherCompanyInsights`, `getCallTranscriptByCallId`)
- `src/components/new-lead-form.tsx` (`prospectWebsiteTool`, `analyzeBusinessCard`)
- `src/components/quick-add-lead-dialog.tsx` (`analyzeBusinessCard`)
- `src/components/cold-call-scorecard.tsx` (`scoreColdCall`)
- `src/components/discover-multisites-dialog.tsx` (`discoverCompanyBranches`, `findCompanyWebsite`)
- `src/components/calls-client.tsx` (`getCallTranscriptByCallId`)
- `src/components/transcript-viewer.tsx` (`analyzeTranscript`)
- `src/components/debt-management/debt-action-workbench.tsx`, `src/components/debt-management/debt-action-drawer.tsx` (`getCallTranscriptByCallId`, `analyzeDebtCall`)
- `src/components/marketing/template-builder.tsx` (`generateMarketingAsset`)

Note: Keep direct server-side imports in `src/services/netsuite.ts` and `src/app/api/aircall/webhook/[secret]/route.ts` untouched so background/webhook execution continues without a user `idToken`.

### Task 3.2: Remove `'use server'` from the remaining 13 flow files
Strip `'use server'` from:
- `get-user-call-transcripts-flow.ts`, `get-leads-tool.ts`, `analyze-checkin-flow.ts`, `prospect-website-tool.ts`, `score-cold-call.ts`, `discover-multisite-branches-flow.ts`, `get-call-transcript-flow.ts`, `analyze-transcript-flow.ts`, `analyze-debt-call-flow.ts`, `next-best-action.ts`, `gather-company-insights.ts`, `analyze-business-card.ts`, `generate-marketing-asset.ts`.

---

## Verification

1. **Static directive check:**
   - `grep -rnE "'use server'|\"use server\"" src/ai/flows/` returns **0 matches**.
   - `grep -rn "@/ai/flows" src/app src/components src/services` shows **only** server-side files (`src/app/api/*`, `src/services/netsuite.ts`, `src/ai/dev.ts`) or `import type` statements.
2. **Typecheck & Build:**
   - Run `npx tsc --noEmit` (0 errors).
   - Run `npm run build` (ensures no server-only modules are bundled into client chunks).
3. **Auth & Functional Smoke Test:**
   - `curl -X POST http://localhost:3000/api/ai/run -H "Content-Type: application/json" -d '{"flow":"getLeadsTool","input":{}}'` returns `401`.
   - Signed-in UI flows (e.g., Cold Call Scorecard, Lead Profile insights/prospecting, Transcript Analysis) succeed with `200` and identical UI output.
