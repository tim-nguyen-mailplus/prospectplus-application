---
phase: 114-unified-calls-role-scoping-and-consolidation
plan: 01
type: execute
waves: 3
depends_on: [113-inbound-call-crm-attachment]
files_modified:
  - src/lib/telephony.ts
  - src/app/api/reports/unified-calls/route.ts
  - src/app/calls/page.tsx
  - src/components/reports/unified-calls-client.tsx
  - src/app/app-layout.tsx
  - src/app/my-inbound-calls/page.tsx
autonomous: true
---

# Phase 114 Plan: Role-Scoped Call Reporting & Consolidating My Inbound Calls

**Phase:** 114
**Goal:** Open `/calls` to all internal users, enforce **self-only scoping** on the server for individual reps while allowing **Admins, SuperAdmins, and Managers** to view all calls across the team, and consolidate the redundant `/my-inbound-calls` page into `/calls`.

---

## Architectural Decision: Do We Need a Separate `/my-inbound-calls` Page?

**No.** Once `/calls` supports:
1. Universal access for all internal (non-Franchisee) users,
2. Automatic self-only scoping for non-manager/non-admin users, and
3. The existing **Inbound** direction filter (`?direction=inbound`),

`/my-inbound-calls` becomes a duplicate surface with an older UI. Consolidating it into `/calls` (and redirecting `/my-inbound-calls` → `/calls?direction=inbound`) eliminates maintenance overhead and gives every rep 8×8 playback, Call IDs, AI transcripts, and 1-click CRM attach in one place.

---

## Wave 1: Tracer Slice — Server-Side Role Scoping in `GET /api/reports/unified-calls`

Goal: Enforce call visibility on the backend so non-managers cannot inspect other users' calls by modifying query parameters.

### Task 1.1: Define `canViewAllCalls(userProfile)` Helper
- **Files:** `src/lib/telephony.ts`
- **Actions:**
  1. Add `canViewAllCalls(userProfile)`: returns `true` for SuperAdmins (`superAdmin` / `isSuperAdmin` / `super user`), Admins (`admin`, `Outbound Admin`, `Data Admin`, `Field Sales Admin`), and Managers (`Sales Manager`, `Marketing Manager`, and other `* Manager` roles—explicitly **excluding** `Account Manager` / `Account Managers`, who are individual reps).
  2. Returns `false` for all other internal roles (`Account Manager`, `Field Sales`, `Customer Service`, `Debt Management`, `user`, `Dashback`, etc.).
- **Reversibility:** Two-way.

### Task 1.2: Authenticate & Scope `GET /api/reports/unified-calls`
- **Files:** `src/app/api/reports/unified-calls/route.ts`, `src/components/reports/unified-calls-client.tsx`
- **Actions:**
  1. Call `requireUser(req)` at the top of `GET /api/reports/unified-calls`.
  2. Reject `Franchisee` users with `403 Forbidden`.
  3. If `!canViewAllCalls(userProfile)`:
     - Force `userIds = [authUser.uid]` (ignoring any `userIds` or `lineKeys` query params passed by the client).
  4. Update `fetchReport` in `unified-calls-client.tsx` to use `authFetch` instead of raw `fetch` so the Bearer token is always sent.
- **Reversibility:** Two-way.

---

## Wave 2: Open `/calls` to All Internal Users & Tailor Scoped UI

Goal: Replace the hardcoded role allowlist on `/calls` with clean scoped UX.

### Task 2.1: Update `/calls` Page Gate & Props
- **Files:** `src/app/calls/page.tsx`
- **Actions:**
  1. Allow all authenticated non-Franchisee users (`!isFranchisee`).
  2. Pass `canViewAllCalls` and `currentUserId` (or read from `useAuth()`) into `UnifiedCallsClient`, setting `pageTitle` to `"Call Intelligence & Reporting"` for managers/admins and `"My Calls & Reporting"` for individual reps.
  3. Support `?direction=inbound` (and `?status=missed`) query params on initial load so `/my-inbound-calls` redirects land on the exact inbound view.
- **Reversibility:** Two-way.

### Task 2.2: Scope Filters & Leaderboard for Individual Reps
- **Files:** `src/components/reports/unified-calls-client.tsx`
- **Actions:**
  1. When `!canViewAllCalls`:
     - Hide the **User** and **Role** filter dropdowns (since the data is already scoped to the signed-in user).
     - Hide the multi-user **Team & Extension Performance** leaderboard (keep their own KPI Strip, Hourly/Daily trends, and Individual Call Logs).
- **Reversibility:** Two-way.

---

## Wave 3: Consolidate `/my-inbound-calls` & Sidebar Navigation

Goal: Remove the duplicate `/my-inbound-calls` nav item and keep old links working via redirect.

### Task 3.1: Update Sidebar & Redirect `/my-inbound-calls`
- **Files:** `src/app/app-layout.tsx`, `src/app/my-inbound-calls/page.tsx`
- **Actions:**
  1. In `src/app/app-layout.tsx`:
     - Show **All Calls** (labeled `"All Calls"` for managers/admins, `"My Calls"` for reps) to all non-Franchisee internal users under **Operations & History** (not gated behind `historyCallsTranscripts` only).
     - Remove the separate **My Inbound Calls** link from the sidebar.
  2. In `src/app/my-inbound-calls/page.tsx`:
     - Replace with a client/server redirect to `/calls?direction=inbound` so existing bookmarks/links continue to work seamlessly.
- **Reversibility:** Two-way.
