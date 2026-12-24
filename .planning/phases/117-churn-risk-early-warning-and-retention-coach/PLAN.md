---
phase: 117-churn-risk-early-warning-and-retention-coach
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/churn-risk-types.ts
  - src/lib/churn-risk-signals.ts
  - src/lib/churn-risk-signals.test.ts
  - src/ai/flows/assess-churn-risk-flow.ts
  - src/ai/flows/cancellation-retention-coach-flow.ts
  - src/app/api/ai/run/route.ts
  - src/app/api/customer-success/churn-risk/route.ts
  - src/components/customer-success/churn-risk-dashboard.tsx
  - src/components/customer-success/cs-overview-dashboard.tsx
  - src/app/customer-success/churn-risk/page.tsx
  - src/components/customer-success/manage-cancellation-dialog.tsx
  - src/components/customer-success/cancellation-reporting-client.tsx
autonomous: true
requirements:
  - CHURN-WARN-01
  - CHURN-WARN-02
  - RET-COACH-01
  - RET-COACH-02
must_haves:
  truths:
    - "Active companies are scored for churn risk using deterministic multi-signal heuristics (parcel scan volume drop-off, negative/frequent tickets, overdue invoices) enriched by a Genkit AI save-playbook flow"
    - "Customer Success and Account Managers can view prioritized at-risk accounts on /customer-success/churn-risk (and linked from CS Overview) with concrete retention offers (Rate Review, ShipMate/LocalMile Trial, AM Escalation)"
    - "Inside ManageCancellationDialog, users can run the AI Retention Coach on a specific account to summarize call transcripts + ticket history, auto-suggest structured cancellation Theme/Why/Reason codes, detect genuinely closing vs. price-shopping vs. service issue, and generate a save script or win-back email draft"
    - "In /customer-success/cancellation-reporting, users can drill into individual accounts or themes with Retention Coach insights alongside the existing period executive summary"
    - "All new AI flows omit 'use server', are registered in /api/ai/run, and all new API routes verify Firebase ID tokens via verifyIdToken"
    - "New UI pages follow ProspectPlus standards: #d0dfcd sage green background, PageHeader + matching metadata, FullScreenLoader, staged filters with ApplyFiltersButton, and alphabetically sorted searchable franchisee dropdowns"
  artifacts:
    - path: "src/lib/churn-risk-signals.ts"
      provides: "Deterministic signal aggregator combining parcel scan deltas, ticket volume/sentiment, and overdue invoice metrics per company"
      exports: ["computeCompanyChurnSignals", "scoreChurnSignals"]
    - path: "src/ai/flows/assess-churn-risk-flow.ts"
      provides: "Genkit flow generating tailored save playbooks and recommended retention offers for at-risk accounts"
      exports: ["assessChurnRisk"]
    - path: "src/ai/flows/cancellation-retention-coach-flow.ts"
      provides: "Genkit flow analyzing account transcripts, tickets, and notes to classify churn reason, detect closing vs. price-shopping, and draft save scripts and win-back emails"
      exports: ["runCancellationRetentionCoach"]
    - path: "src/app/api/customer-success/churn-risk/route.ts"
      provides: "Authenticated GET/POST endpoint returning ranked at-risk accounts and persisting playbook actions"
      exports: ["GET", "POST"]
    - path: "src/app/customer-success/churn-risk/page.tsx"
      provides: "Server component with metadata rendering ChurnRiskDashboard"
  key_links:
    - from: "src/components/customer-success/churn-risk-dashboard.tsx"
      to: "/api/customer-success/churn-risk"
      via: "authFetch for ranked at-risk accounts and playbook action logging"
    - from: "src/components/customer-success/churn-risk-dashboard.tsx"
      to: "/api/ai/run"
      via: "invokeAiFlow('assessChurnRisk', ...)"
    - from: "src/components/customer-success/manage-cancellation-dialog.tsx"
      to: "/api/ai/run"
      via: "invokeAiFlow('runCancellationRetentionCoach', ...)"
---

# Phase 117: Churn-Risk Early Warning & Cancellation Retention Coach

## Goal
Shift Customer Success and Account Management from reactive cancellation handling to proactive retention by:
1. **Churn-Risk Early Warning & Save Playbooks**: Combining parcel scan drop-offs, ticket volume/sentiment, and overdue invoices to flag at-risk active accounts *before* a cancellation request is submitted, with AI-generated save playbooks (rate review, ShipMate/LocalMile trial, AM escalation).
2. **Cancellation Root-Cause & Retention Coach**: Embedding an account-level AI Retention Coach inside `ManageCancellationDialog` and `/customer-success/cancellation-reporting` that synthesizes call transcripts + ticket history into structured cancellation hierarchy codes (`themeId` / `whyId` / `reasonId`), classifies intent (`genuinely_closing` vs. `price_shopping` vs. `service_issue`), and drafts a save script or win-back email.

---

## Wave 1 — Signal Aggregation, Schemas & Genkit AI Flows (Tracer Foundation)

### Task 1.1: Define Churn-Risk & Retention Coach Types (`src/lib/churn-risk-types.ts`)
Create shared TypeScript interfaces and Zod-compatible types:
- `ChurnSignalSnapshot`: `companyId`, `companyName`, `franchisee`, `currentMrr`, `scanDropPct` (e.g., last 30d vs prior 30d), `recentScanCount`, `priorScanCount`, `openTicketCount`, `negativeTicketCount`, `overdueInvoiceCount`, `overdueAmount`, `riskScore` (`0–100`), `riskTier` (`'Critical' | 'High' | 'Medium' | 'Low'`), `signalReasons` (`string[]`).
- `SavePlaybookRecommendation`: `recommendedOffer` (`'rate_review' | 'shipmate_trial' | 'localmile_trial' | 'am_escalation' | 'service_recovery_call'`), `headline`, `rationale`, `talkingPoints` (`string[]`), `draftOutreachSubject`, `draftOutreachBody`.
- `RetentionCoachResult`: `summary`, `intentClassification` (`'genuinely_closing' | 'price_shopping' | 'service_issue' | 'temporarily_paused' | 'unclear'`), `intentConfidence` (`'High' | 'Medium' | 'Low'`), `intentEvidence` (`string[]`), `suggestedThemeId`, `suggestedWhyId`, `suggestedReasonId`, `suggestedSaveStrategy`, `saveScript` (`string`), `winBackEmailSubject` (`string`), `winBackEmailBody` (`string`).

**Reversibility:** Two-way (new additive type module).

### Task 1.2: Implement Deterministic Churn Signal Scorer (`src/lib/churn-risk-signals.ts` + unit tests)
Build pure, testable functions that compute a `0–100` churn risk score from:
- **Parcel scan drop-off** (e.g., ≥40% drop over rolling 30d vs prior 30d, or sudden zero-scan streak for previously active accounts).
- **Ticket pressure** (open/escalated tickets in last 60 days, damaged/delayed/dispute categories).
- **Overdue invoices** (overdue count and total overdue balance from `invoices` / debt status).
- Exclude accounts already `Cancelled` or `Lost Customer` so only active/at-risk accounts surface.
Add unit tests in `src/lib/churn-risk-signals.test.ts` covering zero-data accounts, scan-drop-only, ticket+invoice compounding, and tier thresholds.

### Task 1.3: Create Genkit Flow `assessChurnRisk` (`src/ai/flows/assess-churn-risk-flow.ts`)
- **No `'use server'`** (per Phase 99 auth hardening).
- Accepts a company's `ChurnSignalSnapshot` + recent ticket summaries + recent call transcript snippets + active services (`ShipMate` / `LocalMile` status).
- Uses `ai.definePrompt` + `ai.defineFlow` (`googleai/gemini-2.5-flash`) to output `SavePlaybookRecommendation`:
  - Picks the best retention offer (`rate_review`, `shipmate_trial`, `localmile_trial`, `am_escalation`, or `service_recovery_call`).
  - Explains *why* based on the concrete signals.
  - Produces 3–5 call talking points and a concise outreach email draft.

### Task 1.4: Create Genkit Flow `runCancellationRetentionCoach` (`src/ai/flows/cancellation-retention-coach-flow.ts`)
- **No `'use server'`**.
- Fetches (or accepts) the company's recent call transcripts (`transcripts` / `activities`), ticket history (`tickets`), cancellation notes, and the live cancellation hierarchy (`getMergedCancellationHierarchy()`).
- Outputs `RetentionCoachResult`:
  - Structured summary of call transcripts + ticket history.
  - Intent detection: `genuinely_closing` vs. `price_shopping` vs. `service_issue` vs. `temporarily_paused` with evidence quotes/facts.
  - Best-matching `suggestedThemeId`, `suggestedWhyId`, `suggestedReasonId`, and `suggestedSaveStrategy` (constrained to valid IDs from `RETENTION_STRATEGIES` and the cancellation hierarchy).
  - Tailored **Save Script** (for live CS/AM retention call) and **Win-Back Email** (subject + body).

### Task 1.5: Register Both Flows in `src/app/api/ai/run/route.ts`
Add `assessChurnRisk` and `runCancellationRetentionCoach` to `FLOW_HANDLERS` in `src/app/api/ai/run/route.ts`.

**Wave 1 Verification:** `npm run typecheck` and Vitest run on `src/lib/churn-risk-signals.test.ts` pass.

---

## Wave 2 — Churn-Risk Early Warning API & Dashboard

### Task 2.1: Create Authenticated API Route `src/app/api/customer-success/churn-risk/route.ts`
- **Auth:** Verify Firebase ID token via `getAuth(adminApp).verifyIdToken(idToken)` and check CS / AM / Admin / Sales Manager / Franchisee permissions (scoping franchisees to their own territory via `getActiveFranchiseeForUser` / `isFranchiseeRole`).
- **`GET`:** Aggregates active companies with recent scan deltas, open/negative tickets, and overdue invoices using `computeCompanyChurnSignals`, supports filter params (`franchisee`, `riskTier`, `search`, `minMrr`), and returns ranked `ChurnSignalSnapshot[]` + summary KPIs (Critical/High count, MRR at risk).
- **`POST`:** Logs a playbook action taken on an at-risk company (e.g., `actionType`: `'rate_review' | 'shipmate_trial' | 'localmile_trial' | 'am_escalation' | 'dismissed'`), writes an activity log via `logActivityServer`, and optionally creates a follow-up task or AM escalation link.

### Task 2.2: Build `ChurnRiskDashboard` & `/customer-success/churn-risk/page.tsx`
- Create `src/app/customer-success/churn-risk/page.tsx` (Server Component exporting `metadata: { title: 'Churn-Risk Early Warning & Save Playbooks' }`).
- Create `src/components/customer-success/churn-risk-dashboard.tsx`:
  - Uses `<PageHeader title="Churn-Risk Early Warning & Save Playbooks" ... />` on the mandatory `#d0dfcd` background with crisp `bg-white` cards.
  - Uses `<FullScreenLoader />` during initial load/auth gate.
  - Staged filter bar (`useStagedFilters` + `ApplyFiltersButton` + `onFilterKeyDown`) with alphabetically sorted `SearchableSelect` for Franchisees ("All Franchisees" pinned at top) and Risk Tier (`Critical`, `High`, `Medium`).
  - KPI strip: Total At-Risk Accounts, Critical Accounts, MRR at Risk, Playbooks Actioned.
  - Account table showing signal badges (`Scan Drop -52%`, `3 Open Tickets`, `2 Overdue Invoices`), Risk Score badge, MRR, and **"Generate Save Playbook"** button.
  - Slide-over / Dialog displaying the AI `SavePlaybookRecommendation` with 1-click action buttons: **Escalate to AM**, **Offer ShipMate/LocalMile Trial**, **Request Rate Review**, or **Copy Outreach Email**.
- Add a clear entry-point card/link in `src/components/customer-success/cs-overview-dashboard.tsx` to `/customer-success/churn-risk`.

**Wave 2 Verification:** Navigate to `/customer-success/churn-risk`, verify staged filters, load at-risk accounts, generate a save playbook via `/api/ai/run`, and log a playbook action.

---

## Wave 3 — Cancellation Root-Cause & Retention Coach UI Integration

### Task 3.1: Embed Retention Coach in `ManageCancellationDialog` (`src/components/customer-success/manage-cancellation-dialog.tsx`)
- Add an **"AI Retention Coach"** collapsible card/panel at the top of `ManageCancellationDialog` (available in `edit_date`, `mark_saved`, and `mark_cancelled` modes).
- Clicking **"Analyze Call & Ticket History"** invokes `invokeAiFlow('runCancellationRetentionCoach', { leadId, companyName, notes, existingThemeId: themeId, existingWhyId: whyId, existingReasonId: reasonId })`.
- Display:
  - **Intent Badge:** e.g. `Price-Shopping (High Confidence)` vs. `Genuinely Closing` vs. `Service Issue`, with bulleted evidence from transcripts/tickets.
  - **Structured Churn Reason Suggestion:** One-click **"Apply Suggested Reason & Strategy"** button that populates `themeId`, `whyId`, `reasonId`, and `saveStrategy` in the dialog state.
  - **Tabs:** `Save Script` (for live retention call) and `Win-Back Email` (with **Copy** and **Send via NetSuite/Email** hook if applicable).

### Task 3.2: Add Account-Level Coach Drill-Down in `/customer-success/cancellation-reporting`
- In `src/components/customer-success/cancellation-reporting-client.tsx`, alongside the existing period-level AI Executive Summary (`/api/cancellations/ai-summary`), add a **"Coach"** quick-action on cancellation rows (or inside the row detail view) to launch `runCancellationRetentionCoach` for lost/scheduled accounts to generate a win-back email or review root-cause evidence.

**Wave 3 Verification:**
- Open `ManageCancellationDialog` on a company with transcripts/tickets, run the Retention Coach, verify `themeId`/`whyId`/`reasonId` auto-fill works without breaking existing save/cancel submission.
- Run `npm run typecheck` and `npx vitest run src/lib/churn-risk-signals.test.ts`.
