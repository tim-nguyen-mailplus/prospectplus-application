# Phase 12: Accounts Phone Field in Companies, Leads, Company Profile & SCF — Summary

## Overview
Successfully introduced the dedicated `accountsPhone` field across company and lead records, implemented visual rendering and inline/modal editing within the Company Profile section, and ensured seamless two-way synchronization from the Service Commencement Form (SCF) Accounts Payable section to the Firestore database.

---

## Changes Implemented

### 1. Database Schema & Type Definitions
- **`src/lib/types.ts`**:
  - Added `accountsPhone?: string;` to the `Lead` interface.
  - Added `accountsPhone` to `MapLead` projection pick list.
- **`src/services/firebase.ts`**:
  - Added `{ key: 'accountsPhone', label: 'Accounts Phone' }` to `fieldsToTrack` in `updateLeadDetails`, generating automated audit entries (`Details updated: Accounts Phone ("..." → "...")`).
  - Added `accountsPhone` candidate matching in `findLeadByPhoneNumber` queries.
- **`src/lib/search/search-utils.ts`**:
  - Added `data.accountsPhone` extraction and numeric digit tokenization in `generateSearchKeywords` to enable direct global search by accounts phone number.
- **`src/services/netsuite.ts`**:
  - Added `accountsPhone?: string;` to `NetSuiteUpdateCustomerPayload` and forwarded it in customer update request parameters.

### 2. Service Commencement Form (SCF) Sync
- **`src/app/scf/[scfId]/actions.ts`**:
  - Updated `updateScfDetailsAction` data signature to accept `accountsPhone?: string;`.
  - Added `leadUpdate.accountsPhone = data.accountsPhone` whenever provided, saving the updated phone number directly to `companies/{leadId}` or `leads/{leadId}`.
- **`src/app/scf/[scfId]/scf-client.tsx`**:
  - Initialized `accountsPhone: lead.accountsPhone || ''` in form state.
  - Mapped the phone input under the **Accounts Payable** section directly to `formData.accountsPhone`.
  - Rendered `lead.accountsPhone || lead.customerPhone || '-'` in read-only mode.
  - Included `accountsPhone: formData.accountsPhone` in `handleSaveContacts` payload and updated optimistic state on save.
  - Handled cancel action by resetting `accountsPhone` back to `lead.accountsPhone || ''`.

### 3. Company Profile UI & Edit Dialog
- **`src/components/lead-profile.tsx`**:
  - Added `accountsPhoneValue`, `isEditingAccountsPhone`, and `isSavingAccountsPhone` state variables.
  - Added `handleSaveAccountsPhone` async function with minimum 7-digit phone validation, Firestore update via `updateLeadDetails`, local lead state sync, NetSuite sync trigger, and toast feedback.
  - In the Company Details card (Profile tab, Core Essentials Grid), added `Accounts Phone`:
    - Renders with `Phone` icon, click-to-call (`callable`), copy-to-clipboard (`copyable`), and pencil action button (`actionIcon={Pencil}`).
    - Provides inline editing mode with save (check) and cancel (cross) controls.
  - Updated `handleLeadUpdated` callback to synchronize `accountsPhoneValue` when changes are made via modal.
- **`src/components/edit-lead-form.tsx`**:
  - Added `accountsPhone` field to Zod validation schema (`formSchema`) with phone length validation.
  - Added default value pre-fill from `lead.accountsPhone ?? ''`.
  - Added change detection for activity logging: `Accounts Phone ("..." → "...")`.
  - Forwarded `accountsPhone` to `updateLeadDetails` and `sendCompanyCustomerUpdateToNetSuite`.
  - Added `FormField` for `Accounts Phone` in the edit details modal layout.

---

## Verification
- Executed `npx tsc --noEmit`: Exited cleanly with **code 0** and zero TypeScript errors across the repository.
