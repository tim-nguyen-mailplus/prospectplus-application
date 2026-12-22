---
phase: 100-unassigned-calls-skip-and-classification
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/types.ts
  - src/lib/call-classification.ts
  - src/lib/call-classification-server.ts
  - firestore.rules
  - src/app/api/calls/classify/route.ts
  - src/app/api/calls/classified-numbers/route.ts
  - src/services/telephony/eight-by-eight-sync.ts
  - src/services/telephony/dialpad-sync.ts
  - src/services/telephony/telcode-sync.ts
  - src/app/api/aircall/webhook/[secret]/route.ts
  - src/components/calls/classify-call-popover.tsx
  - src/components/calls/classified-numbers-dialog.tsx
  - src/components/unassigned-call-dialog.tsx
  - src/app/unassigned-calls/page.tsx
  - src/app/admin/settings/telephony/page.tsx
autonomous: true
requirements:
  - CALL-CLASS-01
  - CALL-CLASS-02
  - CALL-CLASS-03
  - CALL-CLASS-04
must_haves:
  truths:
    - "Users can one-off Skip a call directly from the UnassignedCallDialog pop-up or /unassigned-calls queue without deleting CDR history or blocking future calls from that number"
    - "Users can permanently Classify an incoming/outgoing number as Receiver, Non-Customer, Internal / Staff, or Spam (with an optional label/note), which resolves the current call, resolves any other pending unassigned_calls for that same number, and saves the number to classified_phone_numbers"
    - "Future calls from any number in classified_phone_numbers are automatically tagged as classified during telephony ingestion (8x8, Dialpad, Telcode, Aircall) and never trigger the UnassignedCallDialog pop-up"
    - "Users can view Skipped/Classified calls on /unassigned-calls, restore a call to Pending if classified by mistake, and manage/remove saved classified_phone_numbers via a management dialog (accessible from /unassigned-calls and /admin/settings/telephony)"
    - "Call volume reporting in unified-calls-reporting-server.ts and telcode-reporting-server.ts continues to include all CDRs without losing historical call counts"
  artifacts:
    - path: "src/lib/call-classification.ts"
      provides: "Shared classification categories, labels, badge metadata, and types for client & server"
      exports: ["CallClassificationType", "CALL_CLASSIFICATION_OPTIONS", "getClassificationMeta"]
    - path: "src/lib/call-classification-server.ts"
      provides: "Server-side Firestore helpers to look up and increment classified_phone_numbers during telephony sync"
      exports: ["lookupClassifiedPhoneNumber", "recordClassifiedPhoneHit"]
    - path: "src/app/api/calls/classify/route.ts"
      provides: "Authenticated endpoint to skip, classify (with optional number-level rule), or restore an unassigned call"
      exports: ["POST"]
    - path: "src/app/api/calls/classified-numbers/route.ts"
      provides: "Authenticated CRUD endpoint (GET, PATCH, DELETE) for managing classified_phone_numbers"
      exports: ["GET", "PATCH", "DELETE"]
    - path: "src/components/calls/classify-call-popover.tsx"
      provides: "Reusable Skip + Classify popover/menu shared by UnassignedCallDialog and /unassigned-calls"
      exports: ["ClassifyCallPopover"]
    - path: "src/components/calls/classified-numbers-dialog.tsx"
      provides: "Searchable management dialog to view, edit labels/categories, or unclassify saved phone numbers"
      exports: ["ClassifiedNumbersDialog"]
  key_links:
    - from: "src/components/unassigned-call-dialog.tsx"
      to: "/api/calls/classify"
      via: "Uses authFetch with ClassifyCallPopover; filters out calls where resolutionStatus is 'skipped' or 'classified'"
    - from: "src/services/telephony/eight-by-eight-sync.ts"
      to: "src/lib/call-classification-server.ts"
      via: "Calls lookupClassifiedPhoneNumber(customerPhone) before writing to unassigned_calls"
    - from: "src/services/telephony/dialpad-sync.ts"
      to: "src/lib/call-classification-server.ts"
      via: "Calls lookupClassifiedPhoneNumber(phoneNumber) before writing to unassigned_calls"
    - from: "src/services/telephony/telcode-sync.ts"
      to: "src/lib/call-classification-server.ts"
      via: "Calls lookupClassifiedPhoneNumber(phoneNumber) before writing to unassigned_calls"
    - from: "src/app/api/aircall/webhook/[secret]/route.ts"
      to: "src/lib/call-classification-server.ts"
      via: "Calls lookupClassifiedPhoneNumber(phoneNumber) before writing to unassigned_calls"
---

# Phase 100: Unassigned Calls — Skip & Non-Customer / Receiver Classification

## Goal
Allow users to either **one-off skip** an unassigned call or **classify its phone number** (e.g., `Receiver`, `Non-Customer`, `Internal / Staff`, `Spam`) directly from the `UnassignedCallDialog` pop-up or the `/unassigned-calls` queue, automatically suppressing future pop-ups for classified numbers while preserving CDR history for reporting and allowing easy review/undo.

---

## Wave 1 — Data Model, Classification Helpers & Firestore Rules (Tracer Foundation)

### Task 1.1: Define shared classification types and metadata
- Update `src/lib/types.ts` to add `CallClassificationType` (`'receiver' | 'non_customer' | 'internal' | 'spam' | 'skipped'`), `UnassignedCallResolutionStatus` (`'pending' | 'skipped' | 'classified'`), and `ClassifiedPhoneNumber` interface.
- Create `src/lib/call-classification.ts` with:
  - `CALL_CLASSIFICATION_OPTIONS` array defining `receiver` ("Receiver / Recipient"), `non_customer` ("Non-Customer"), `internal` ("Internal / Staff"), and `spam` ("Spam / Telemarketer"), including descriptions, badge colors, and icon keys.
  - `getClassificationMeta(classification)` helper for consistent UI rendering across dialog, queue table, and management modal.

### Task 1.2: Add server-side lookup helper & Firestore rules
- Create `src/lib/call-classification-server.ts`:
  - `lookupClassifiedPhoneNumber(rawPhone: string)`: normalizes `rawPhone` using `normalizeToE164AU` (from `@/lib/phone-utils`), looks up `classified_phone_numbers/{normalizedPhone}` in Firestore Admin, and returns `{ normalizedPhone, classification, label } | null`.
  - `recordClassifiedPhoneHit(normalizedPhone: string, callDateIso?: string)`: atomically increments `hitCount` and updates `lastCallAt` on `classified_phone_numbers/{normalizedPhone}`.
- Update `firestore.rules` to add `match /classified_phone_numbers/{phoneId} { allow read, write: if isAuthenticated(); }` alongside `unassigned_calls`.

**Acceptance:** TypeScript types compile cleanly; `lookupClassifiedPhoneNumber` normalizes Australian mobile/landline variants (`04...`, `614...`, `+614...`) to the same key.

---

## Wave 2 — Classification APIs & Telephony Ingestion Auto-Suppression

### Task 2.1: Create `POST /api/calls/classify`
- Create `src/app/api/calls/classify/route.ts` verified with `getAuth(adminApp).verifyIdToken(idToken)`:
  - `action: 'skip'`: Updates `unassigned_calls/{callId}` with `resolutionStatus: 'skipped'`, `classification: 'skipped'`, `resolvedBy`, `resolvedAt`. Does **not** write to `classified_phone_numbers` (one-off skip).
  - `action: 'classify'`:
    - Validates `classification` in `['receiver', 'non_customer', 'internal', 'spam']`.
    - Updates `unassigned_calls/{callId}` with `resolutionStatus: 'classified'`, `classification`, `classificationLabel`, `resolvedBy`, `resolvedAt`.
    - When `applyToNumber !== false` (default `true`) and `phoneNumber` normalizes via `normalizeToE164AU`:
      - Upserts `classified_phone_numbers/{normalizedPhone}` with `normalizedPhone`, `rawPhone`, `classification`, `label`, `classifiedBy`, `classifiedByName`, `classifiedAt`, `updatedAt`.
      - Queries `unassigned_calls` for any other pending docs with the same `phoneNumber` (or normalized equivalent) and batch-updates them to `resolutionStatus: 'classified'` so duplicate pop-ups for the same receiver clear immediately.
  - `action: 'restore'`: Clears `resolutionStatus`, `classification`, `classificationLabel`, `resolvedBy`, `resolvedAt`, `autoClassified` on `unassigned_calls/{callId}` (sets `resolutionStatus: 'pending'`).

### Task 2.2: Create `GET / PATCH / DELETE /api/calls/classified-numbers`
- Create `src/app/api/calls/classified-numbers/route.ts` (authenticated):
  - `GET`: Lists `classified_phone_numbers` ordered by `updatedAt` desc (with optional `classification` or `q` search filter).
  - `PATCH`: Updates `classification` or `label` on an existing `classified_phone_numbers/{normalizedPhone}` doc.
  - `DELETE`: Deletes `classified_phone_numbers/{normalizedPhone}` (e.g., if a receiver/non-customer later becomes a lead or customer).

### Task 2.3: Wire auto-classification into all telephony ingestion paths
Before writing an unmatched call to `unassigned_calls`, call `lookupClassifiedPhoneNumber(phoneNumber)` in:
- `src/services/telephony/eight-by-eight-sync.ts`
- `src/services/telephony/dialpad-sync.ts`
- `src/services/telephony/telcode-sync.ts`
- `src/app/api/aircall/webhook/[secret]/route.ts`

If matched:
- Write the `unassigned_calls` doc with `resolutionStatus: 'classified'`, `classification: match.classification`, `classificationLabel: match.label || ''`, `autoClassified: true`, `resolvedAt: nowIso`, and call `recordClassifiedPhoneHit(match.normalizedPhone, callDate)`.
- If not matched, write as normal (pending).

**Acceptance:** Calls from a classified number are still recorded in `unassigned_calls` for call volume reporting, but are pre-marked `resolutionStatus: 'classified'` so they never appear in the pop-up or default pending queue.

---

## Wave 3 — UI Components: Pop-up, Queue Page & Number Management

### Task 3.1: Build reusable `ClassifyCallPopover` & `ClassifiedNumbersDialog`
- Create `src/components/calls/classify-call-popover.tsx`:
  - Compact popover triggered by a "Classify" button on a call row.
  - Shows 4 quick classification options (`Receiver`, `Non-Customer`, `Internal / Staff`, `Spam`) + optional short label input (e.g., `"AusPost Depot"` or `"Connote receiver"`).
  - Toggle/checkbox (default checked): `"Also ignore future calls from this number"`.
  - Calls `POST /api/calls/classify` via `authFetch` and invokes `onResolved` callback.
- Create `src/components/calls/classified-numbers-dialog.tsx`:
  - Dialog listing all `classified_phone_numbers` with search input, category filter (`SearchableSelect`), inline category/label edit, and "Remove" button (with confirmation) to un-ignore a number.

### Task 3.2: Upgrade `UnassignedCallDialog` (`src/components/unassigned-call-dialog.tsx`)
- Filter Firestore snapshot to only include pending calls (`!data.resolutionStatus || data.resolutionStatus === 'pending'`).
- Replace the destructive `X` (`deleteDoc`) button on each row with clear non-destructive actions:
  - **Skip** button (`SkipForward` icon, tooltip `"Skip this call once"`) → calls `POST /api/calls/classify` with `action: 'skip'`.
  - **Classify** button (`ClassifyCallPopover`) → lets the agent mark the number as `Receiver`, `Non-Customer`, `Internal`, or `Spam` directly from the pop-up without navigating away.
- Keep `"Decide Later"` (session defer) and `"Open Unassigned Calls Page"`.

### Task 3.3: Upgrade `/unassigned-calls` (`src/app/unassigned-calls/page.tsx`) & Telephony Settings
- Add status view tabs on `/unassigned-calls`: `Pending` (default) | `Classified & Skipped` | `All`.
- Add `"Manage Classified Numbers"` button in the page header/card toolbar opening `ClassifiedNumbersDialog`.
- On each pending row (desktop table & mobile cards), add **Skip** and **Classify (`ClassifyCallPopover`)** buttons alongside **Link** and **Remove**.
- On `Classified & Skipped` rows, display the classification badge + label + `"Auto-ignored"` tag (if `autoClassified`) + **Restore to Pending** button (`action: 'restore'`).
- Add a `"Classified Numbers"` quick-access button/card in `src/app/admin/settings/telephony/page.tsx` opening `ClassifiedNumbersDialog`.

**Acceptance:**
- `npm run typecheck` passes with 0 errors.
- In `UnassignedCallDialog`, clicking **Skip** removes only that call from pending; clicking **Classify → Receiver** resolves all pending calls from that number and prevents future calls from that number from popping up.
- On `/unassigned-calls`, users can switch to `Classified & Skipped` to audit or restore calls, and open `ClassifiedNumbersDialog` to edit or remove saved numbers.
