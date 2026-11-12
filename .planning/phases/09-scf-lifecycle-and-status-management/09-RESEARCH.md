# Phase 09: SCF Lifecycle & Status Management — Research & Architecture

## 1. Executive Summary & Problem Diagnosis

When viewing customer leads or companies (e.g., Storr & Co Pty Ltd in the Quotes tab), multiple Service Commencement Forms (SCFs) can currently display in an **`ACCEPTED`** state simultaneously. For example:
- SCF 1 created Oct 27, 2026: `ACCEPTED`
- SCF 2 created Oct 28, 2026: `ACCEPTED`

### Root Cause
1. **Unconstrained SCF Insertion**:
   - `createScfRecord(leadId, data)` in `src/services/firebase.ts` appends a new document to `companies/{leadId}/scfs` or `leads/{leadId}/scfs` without inspecting or modifying existing SCF documents for that entity.
   - In `src/components/service-selection-dialog.tsx`, when creating a revised quote (`revisionScfData`), it annotates `supersedesScfId` and logs an activity note, but never updates the database status of the previous SCF.
2. **Immutability Lock in `updateScfStatus`**:
   - `src/services/firebase.ts` and `src/app/scf/[scfId]/actions.ts` enforce an immutability check:
     ```typescript
     if (existing && isScfSignedOrAccepted(existing) && status !== existing.status) {
       throw new Error('Signed or accepted Service Commencement Forms cannot be modified or cancelled.');
     }
     ```
   - This prevents updating an accepted SCF even when it has legitimately been superseded by a newer agreement.
3. **No Automatic Reconciliation**:
   - Existing entities with historical duplicate `Accepted` SCFs have no automated cleanup mechanism, leaving stale `ACCEPTED` badges visible indefinitely.

---

## 2. Requirement Alignment & User Directives

Following direct requirements clarification:
1. **Target Status**: Existing/prior SCFs must change their status to **`Cancelled`** (rendered with the existing red badge: `bg-red-100 text-red-700`).
2. **Immediate Effect**: The status change must occur **immediately upon creating a new SCF** — all other existing SCFs for that lead or company must immediately transition to `Cancelled`, ensuring that only the newly created form is valid.
3. **Auto-Reconciliation of Existing Duplicates**: For leads/companies with multiple existing `Accepted` SCFs (such as Storr & Co Pty Ltd), automatically reconcile them: keep the most recent accepted SCF as `Accepted`, and update all older ones to `Cancelled`.

---

## 3. Data Flow & Touchpoint Architecture

### A. Client-Side SCF Creation (`src/services/firebase.ts`)
- **`createScfRecord(leadId, data)`**:
  - Before writing the new SCF record, query all existing SCFs in `colName/{leadId}/scfs` (and alternate collection if migrating).
  - For every existing SCF record whose status is not already `'Cancelled'`:
    - Update its status to `'Cancelled'`.
    - Record audit fields: `cancelledAt: now`, `cancelledReason: 'Superseded by new SCF'`, `supersededByScfId: newScfId`, `updatedAt: now`.
  - Insert the new SCF.
  - Return the new SCF ID.

### B. Server-Side Manual SCF Creation (`src/app/scf/[scfId]/actions.ts`)
- In `uploadAndAcceptManualScfAction`:
  - When a manual SCF is uploaded and a new SCF document is created (or an existing pending SCF is accepted), ensure all other existing SCFs for that lead/company have their status set to `'Cancelled'`.
- In `acceptScfAction`:
  - When an SCF is accepted online, ensure all other SCFs for that lead/company are verified and updated to `'Cancelled'`.

### C. Immutability Lock Adjustments (`src/services/firebase.ts`)
- Allow transition to `'Cancelled'` when an SCF is superseded by a newer document:
  ```typescript
  export function isScfSignedOrAccepted(scfData: any): boolean {
    if (!scfData) return false;
    const status = scfData.status || '';
    if (status === 'Cancelled') return false;
    return status === 'Accepted' || status === 'Signed' || status === 'Quote Accepted' || !!scfData.acceptedAt || !!scfData.signedAt;
  }
  ```
- Update `updateScfStatus`:
  - Permit status updates to `'Cancelled'` when superseding older agreements.

### D. Auto-Reconciliation on Load (`src/components/lead-profile.tsx`)
- When `scfLinks` are fetched for a lead/company:
  - If more than one SCF has status `'Accepted'` (or `acceptedAt`/`signedAt` with active status):
    - Identify the most recent accepted SCF (by `acceptedAt` or `createdAt`).
    - Automatically update all older duplicate accepted SCFs to `'Cancelled'` in Firestore with `supersededByScfId: latestScf.id`.
    - Update the local state so the UI immediately reflects the single accepted SCF and red `CANCELLED` badges on older forms without requiring a manual refresh.

### E. Service Selection Dialog (`src/components/service-selection-dialog.tsx`)
- In `handleSaveServicesAndRates`:
  - When a revised quote or new quote or signup SCF is generated:
    - Prior SCFs are cancelled and logged in the lead activity feed:
      `"Superseded prior SCF (<oldId>) - Status set to Cancelled"`.

---

## 4. UI Rendering & Visual Hierarchy

In `src/components/lead-profile.tsx`:
- The existing badge styling for `Cancelled` is:
  ```tsx
  scf.status === 'Accepted' 
    ? 'bg-green-100 text-green-700' 
    : (scf.status === 'Cancelled' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700')
  ```
- Cancelled SCFs display a clean red badge with `CANCELLED`.
- "Resend Email" button is already hidden for cancelled SCFs (`scf.status !== 'Cancelled'`).
- The primary "Agreements & T&C's" widget uses only the active accepted SCF (filtering out `Cancelled`).

