---
phase: 113-inbound-call-crm-attachment
plan: 01
type: execute
waves: 3
depends_on: [110-8x8-telephony-integration]
files_modified:
  - src/services/unified-calls-reporting-server.ts
  - src/app/api/calls/link/route.ts
  - src/components/reports/unified-calls-client.tsx
  - src/components/my-inbound-calls-client.tsx
autonomous: true
---

# Phase 113 Plan: Inbound Call CRM Attachment & Guided Workflow

**Phase:** 113
**Goal:** Allow users on **All Calls** (`/calls`) and **My Inbound Calls** (`/my-inbound-calls`) to attach suggested or unmatched inbound calls to a Lead, Company, Franchisee, or Operator in 1 click via `POST /api/calls/link`, using a **soft-mandatory (guided nudge + quick-filter)** UX rather than a hard-blocking gate.

---

## UX Decision: Hard-Mandatory vs. Soft-Mandatory

**Recommendation: Do NOT make attachment hard-mandatory (blocking). Use a Soft-Mandatory / Guided Workflow instead.**

| Dimension | Hard-Mandatory (Blocking Modal / Gate) | Soft-Mandatory (1-Click Attach + Guided Nudge) |
|---|---|---|
| **Non-CRM / Spam / Wrong Numbers** | Forces reps to attach junk calls to random profiles or classify every single call before working | 1-click **Attach** for real matches + 1-click **Classify / Dismiss** for non-CRM calls |
| **Multi-Match Ambiguity** | Blocks managers/admins reviewing All Calls for calls they didn't personally answer | Shows **Multiple Matches (N)** popover with per-candidate **Attach** button |
| **Data Quality** | High risk of "rage-clicking" wrong profiles just to bypass the blocker | Accurate attribution because attaching is fast and frictionless |
| **Accountability** | Disrupts workflow during busy call periods | Surfacing an **Unattached** filter pill (`Unattached (N)`) + amber `Unattached` badge keeps visibility high without blocking |

---

## Wave 1: Tracer Slice — Expose `isLinked` & `linkedEntity` in Unified Calls Report

Goal: Let the All Calls UI distinguish between calls that are *already persisted* in `<collection>/<id>/activity` vs. calls that are only *suggested by phone lookup* at report time.

### Task 1.1: Track Linked State in `UnifiedCallRecord`
- **Files:** `src/services/unified-calls-reporting-server.ts`
- **Actions:**
  1. Add `isLinked?: boolean` and `linkedEntity?: { id: string; type: 'leads' | 'companies' | 'franchisees' | 'operators'; name: string }` to `UnifiedCallRecord`.
  2. When normalizing 8×8 / DialPad calls sourced from a Firestore `activity` subcollection (or `call_intents` with `activityDocPath`), set `isLinked: true` and populate `linkedEntity`.
  3. When sourced from `unassigned_calls` or raw 8×8 CDRs without a matching `activity` doc, set `isLinked: false`.
- **Reversibility:** Two-way.

### Task 1.2: Ensure `POST /api/calls/link` Handles 8×8 Call Metadata & `call_intents` Sync
- **Files:** `src/app/api/calls/link/route.ts`
- **Actions:**
  1. Accept optional `durationSeconds`, `agentExtension`, `recordingUrl`, and `eightByEightRecordingObjectId` in `callData` so linked 8×8 calls retain full playback/AI metadata in `<targetCollection>/<targetId>/activity/<callId>`.
  2. If a `call_intents` doc exists for `callId`, update `crmRecordId`, `entityCollection`, and `activityDocPath` so subsequent report loads reflect `isLinked: true`.
- **Reversibility:** Two-way.

---

## Wave 2: 1-Click Attach UI on All Calls (`/calls`)

Goal: Turn read-only suggested matches in **Contact & CRM Match** into actionable 1-click attach controls.

### Task 2.1: Single-Match & Multi-Match Attach Controls
- **Files:** `src/components/reports/unified-calls-client.tsx`
- **Actions:**
  1. **Already Linked (`call.isLinked`):** Show the linked entity link + a subtle emerald `Attached` badge (no redundant attach button).
  2. **Single Suggested Match (`!call.isLinked && call.matchedEntities?.length === 1`):** Render a compact **`Attach`** button (`POST /api/calls/link`) right next to the suggested Lead/Company/Franchisee/Operator link, with optimistic UI update (`isLinked = true`) and toast confirmation.
  3. **Multiple Matches (`!call.isLinked && call.matchedEntities?.length > 1`):** Inside the **Multiple Matches** popover, add an **`Attach`** button on each candidate row so the user can attach to the exact Lead, Company, Franchisee, or Operator in 1 click.
  4. **Unmatched (`!call.isLinked && !call.matchedEntities?.length`):** Add a compact **`Attach...`** action opening a searchable entity picker (Leads / Companies / Franchisees / Operators) or **`Classify`** (Spam / Personal / Internal) to clear non-CRM calls.
- **Reversibility:** Two-way.

---

## Wave 3: Soft-Mandatory Guided Nudge & Filter

Goal: Drive high attachment rates without blocking users.

### Task 3.1: Add "Unattached" Quick-Filter Pill on All Calls
- **Files:** `src/components/reports/unified-calls-client.tsx`
- **Actions:**
  1. Add an **Unattached Inbound** quick-filter toggle/pill above Individual Call Logs (showing count of answered inbound calls with `!call.isLinked`) so reps and managers can clear unattached calls in a single pass.
- **Reversibility:** Two-way.

### Task 3.2: Post-Call / Rep-Scoped Nudge on My Inbound Calls
- **Files:** `src/components/my-inbound-calls-client.tsx`
- **Actions:**
  1. Highlight answered inbound calls belonging to the logged-in rep that have suggested matches but `!call.isLinked` with a top summary banner (`N inbound calls ready to attach`) and the same 1-click **Attach** button.
- **Reversibility:** Two-way.
