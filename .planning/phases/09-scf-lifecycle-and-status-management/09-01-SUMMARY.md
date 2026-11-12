# Phase 09 Summary: SCF Lifecycle & Status Management

## What was built:
1. **Auto-Cancellation on SCF Creation (`src/services/firebase.ts`)**:
   - `createScfRecord` automatically queries all existing SCF records for that lead or company prior to inserting the new form.
   - Any prior SCF whose status is not already `Cancelled` is immediately updated to `Cancelled` with audit fields (`cancelledAt`, `cancelledReason: 'Superseded by newly created SCF'`, `updatedAt`).
   - After creating the new SCF, `supersededByScfId` is linked back to the cancelled records for complete traceability.

2. **Immutability Guard Exception for Superseding (`src/services/firebase.ts`)**:
   - Updated `isScfSignedOrAccepted` so that if an SCF has `status === 'Cancelled'`, it returns `false`, ensuring historical timestamps (`acceptedAt`, `signedAt`) do not erroneously keep cancelled records active.
   - Updated `updateScfStatus` to allow transitions to `status: 'Cancelled'` when an agreement is superseded, while still locking against arbitrary edits or status reversion to `Pending`.

3. **Server-Side Cancellation on Manual Upload & Online Acceptance (`src/app/scf/[scfId]/actions.ts`)**:
   - In `uploadAndAcceptManualScfAction`: When a manual SCF is uploaded and accepted, all other existing SCFs in the lead or company's `scfs` subcollection have their status set to `Cancelled`.
   - In `acceptScfAction`: When a customer accepts an SCF online via `/scf/[scfId]`, all other SCFs for that entity are immediately cancelled.
   - In `updateScfDetailsAction`: Guarded checks now explicitly ignore `Cancelled` SCFs when checking for active accepted forms.

4. **Service Selection Dialog & Multi-Site Handling (`src/components/service-selection-dialog.tsx`)**:
   - In `handleSaveServicesAndRates`:
     - When generating quote revisions, new quotes, or signups, prior SCFs are cancelled and clearly logged in the activity feed (`"Prior SCF(s) marked as Cancelled."`).
     - When an existing pending SCF is reused/updated, any other non-cancelled SCFs are also updated to `Cancelled`.
     - Multi-site child account replication (`processMultiSiteChildLeads`) applies identical cancellation rules across child accounts.

5. **Auto-Reconciliation of Existing Duplicates (`src/components/lead-profile.tsx` & `src/services/firebase.ts`)**:
   - Created `reconcileLeadScfStatuses`: When fetching SCF records, if multiple accepted SCFs exist (such as Storr & Co Pty Ltd), the system automatically preserves the latest accepted SCF as `Accepted` and reconciles all older records to `Cancelled`.
   - Under "Service Commencement Forms", older forms render cleanly with the red `CANCELLED` badge and cancellation date.
   - The primary "Agreements & T&C's" widget filters out cancelled forms and reflects only the single valid accepted SCF.

6. **Type Safety & Zero Regressions**:
   - Updated `scfLinks` type in `src/lib/types.ts` to include `'Cancelled'` and cancellation metadata.
   - Verified clean type checking across the entire project (`npx tsc --noEmit` passed with 0 errors).

