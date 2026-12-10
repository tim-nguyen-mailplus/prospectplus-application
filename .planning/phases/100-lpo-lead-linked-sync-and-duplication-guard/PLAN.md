---
phase: 100-lpo-lead-linked-sync-and-duplication-guard
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/services/lpo-lead-sync-server.ts
  - src/app/api/lpo-leads/sync-linked/route.ts
  - src/app/api/lpo-leads/unlink-and-reset/route.ts
  - src/components/lpo-conversion-wizard.tsx
  - src/components/lpo-lead-profile.tsx
autonomous: true
requirements:
  - LPO-SYNC-01
  - LPO-GUARD-01
  - LPO-UNLINK-01
  - LPO-UX-01

must_haves:
  truths:
    - "Updating an LPO lead's details (name, owner, email, phone, ABN, address, coordinates, partner location, rates, operations, or linked franchisees) propagates to all linked Parent and Child records in both `leads` and `companies` collections."
    - "Once an `lpo_lead` is linked to a lead or company (`createdParentLeadId`, `linkedLeadId`, `linkedCustomerId`, `createdChildLeadIds`, or matching `lpoLeadId`/`linkedLpoLeadId`), no new lead or company can be created from the wizard or profile."
    - "New leads/companies can only be created from an `lpo_lead` after all linked `leads` and `companies` records are deleted and the link fields are removed from `lpo_leads`."
    - "UI clearly distinguishes between initial conversion (unlinked) and Edit & Sync mode (linked), shows linked Parent/Child records across `leads` and `companies`, and provides a safe Delete & Unlink flow."
  artifacts:
    - path: "src/services/lpo-lead-sync-server.ts"
      provides: "Server-side discovery, propagation, and duplication-guard helpers across `lpo_leads`, `leads`, and `companies`."
    - path: "src/app/api/lpo-leads/sync-linked/route.ts"
      provides: "POST endpoint to sync LPO lead updates to all linked Parent and Child `leads`/`companies` and their `contacts` subcollections."
    - path: "src/app/api/lpo-leads/unlink-and-reset/route.ts"
      provides: "POST endpoint to verify/delete all linked Parent and Child `leads`/`companies` and only then remove link fields from `lpo_leads`."
    - path: "src/components/lpo-conversion-wizard.tsx"
      provides: "Dual-mode wizard (Convert when unlinked; Edit & Sync when linked) with hard duplication guard."
    - path: "src/components/lpo-lead-profile.tsx"
      provides: "Unified sync wiring for rates, franchisees, and profile edits, plus linked Parent/Child summary and safe Delete & Unlink modal."
---

<objective>
Fix LPO Lead update propagation and prevent duplicate lead/company creation when an `lpo_lead` is already linked.

Root cause identified:
1. In `src/components/lpo-lead-profile.tsx`, clicking "Edit Lead Conversion" opens `LpoConversionWizard`.
2. In `src/components/lpo-conversion-wizard.tsx`, Steps 1–3 (`handleNextStep`) only update `lpo_leads/{id}` without syncing to linked `leads`/`companies`, and Step 4 (`handleSubmit`) unconditionally calls `addDoc(collection(firestore, 'leads'), ...)` for new Parent and Child leads, creating duplicates and overwriting `createdParentLeadId`/`createdChildLeadIds`.
3. `handleSaveServiceRates` and `handleSaveFranchisees` in `lpo-lead-profile.tsx` do not propagate updates across `companies` (if converted) or linked child records consistently.
4. `handleResetCrmLeads` only deletes from `leads` (`where('parentLeadId', '==', targetParentId)`) and misses `companies` or records linked via `linkedCustomerId`/`lpoLeadId`.
</objective>

<tasks>

<task type="auto">
  <name>Task 1: Build server-side LPO linked-record discovery, sync, and duplication guard service</name>
  <files>src/services/lpo-lead-sync-server.ts</files>
  <action>
    Create `src/services/lpo-lead-sync-server.ts` using `adminDb` (`@/lib/firebase-admin`):
    1. `discoverLinkedCrmRecords(lpoLeadId: string)`:
       - Reads `lpo_leads/{lpoLeadId}`.
       - Resolves all linked Parent IDs (`createdParentLeadId`, `linkedLeadId`, `parentLeadId`, `linkedCustomerId`) and Child IDs (`createdChildLeadIds`), plus queries `leads` and `companies` where `lpoLeadId == lpoLeadId` or `linkedLpoLeadId == lpoLeadId` or `parentLeadId` / `createdParentLeadId` matches any resolved parent ID.
       - Returns `{ lpoLead, parents: LinkedRecordRef[], children: LinkedRecordRef[], hasAnyLinkedRecord: boolean }` where each ref includes `{ id, collection: 'leads' | 'companies', data }`.
    2. `syncLpoLeadToLinkedRecords(lpoLeadId: string, updatedFields: Record<string, any>, author: string)`:
       - Updates `lpo_leads/{lpoLeadId}` with `updatedFields`.
       - Propagates relevant fields to every discovered Parent (`leads` or `companies`) and Child (`leads` or `companies`):
         - Parent: `companyName` (`lpoName`), `lpoLeadName`, `abn`, `customerPhone`, `customerServiceEmail`, `address`, `address1`, `street`, `city`, `state`, `zip`, `latitude`, `longitude`, `linkedPartnerLocationId`, `linkedPartnerLocationName`, `operatesCollectionDelivery`, `lastDailySweepTime`, `franchiseeAccess`, `inductedByKerry`, `linkedFranchiseeIds`, `custentity_lpo_linked_franchisees`, `contacts`.
         - Child: Same core LPO details, preserving child's franchisee-specific `companyName` (`${lpoName} - ${franchiseeName}`) and `franchisee`/`franchisee_id`/`parentLeadId`.
         - Rates (`ampoRate`, `pmpoRate`, `packageRate`, `additionalBagRate`, `services`): only synced if `scfAccepted` is not true on the target record.
         - Syncs primary contact into `/contacts` subcollection on each linked parent/child if primary contact fields changed.
       - Writes an `Update` activity entry to `lpo_leads/{id}/activity` and each updated parent/child `activity` subcollection.
    3. `unlinkAndDeleteCrmRecords(lpoLeadId: string, mode: 'delete_and_unlink' | 'verify_unlinked', author: string)`:
       - If `mode === 'verify_unlinked'`: checks if any discovered `leads` or `companies` still exist; if any exist, returns 409 conflict with the remaining IDs.
       - If `mode === 'delete_and_unlink'`: deletes all discovered Parent and Child documents in both `leads` and `companies`, verifies none remain, and only then removes `isConverted`, `createdParentLeadId`, `createdChildLeadIds`, `linkedLeadId`, `linkedCustomerId`, `linkedLeadCompanyName`, `rawCustomerName` from `lpo_leads/{lpoLeadId}` and resets `status: 'Franchisees Assigned'`, `conversionStep: 1`.
  </action>
  <verify>
    TypeScript compiles without errors (`npx tsc --noEmit`).
  </verify>
</task>

<task type="auto">
  <name>Task 2: Create API routes for syncing linked records and safe unlink/reset</name>
  <files>src/app/api/lpo-leads/sync-linked/route.ts, src/app/api/lpo-leads/unlink-and-reset/route.ts</files>
  <action>
    1. `src/app/api/lpo-leads/sync-linked/route.ts`:
       - `GET ?lpoLeadId=...`: returns `discoverLinkedCrmRecords(lpoLeadId)` summary (parent & child IDs, collections, names, and `hasAnyLinkedRecord` flag) for UI display and pre-conversion guard checks.
       - `POST`: accepts `{ lpoLeadId, updates, author }`, calls `syncLpoLeadToLinkedRecords`, optionally triggers `resyncLpoToFirebase` if provisioned in LPO.Plus, and returns updated counts and record refs.
    2. `src/app/api/lpo-leads/unlink-and-reset/route.ts`:
       - `POST`: accepts `{ lpoLeadId, mode, author }`, calls `unlinkAndDeleteCrmRecords`, returns 409 if `verify_unlinked` finds live linked `leads`/`companies`, or 200 with deleted counts and reset state.
  </action>
  <verify>
    TypeScript compiles and route handlers export valid `GET`/`POST` Next.js App Router functions.
  </verify>
</task>

<task type="auto">
  <name>Task 3: Enforce duplication guard & Edit-Sync mode in LpoConversionWizard</name>
  <files>src/components/lpo-conversion-wizard.tsx</files>
  <action>
    1. Detect `isLinked = Boolean(lead.isConverted || lead.createdParentLeadId || lead.linkedLeadId || lead.linkedCustomerId || (Array.isArray(lead.createdChildLeadIds) && lead.createdChildLeadIds.length > 0))`.
    2. When `isLinked` is true:
       - Show a clear `Edit & Sync Mode` banner at the top of the wizard explaining that edits update the existing linked Parent & Child records in `leads`/`companies` and that creating new leads/companies is blocked until existing linked records are deleted and unlinked.
       - In `handleNextStep` (Steps 1–3): call `/api/lpo-leads/sync-linked` alongside saving step progress so every step immediately propagates to linked Parent & Child records.
       - In Step 4 footer: replace `SUBMIT` (create leads) with `SAVE & SYNC LINKED RECORDS` which calls `/api/lpo-leads/sync-linked` and invokes `onSuccess` without ever calling `addDoc(collection(firestore, 'leads'), ...)`.
    3. When `isLinked` is false (initial conversion):
       - Before creating any `leads` doc in `handleSubmit`, call `GET /api/lpo-leads/sync-linked?lpoLeadId=${lead.id}` to double-check server-side that no linked `leads` or `companies` exist; if `hasAnyLinkedRecord` is true, abort with a clear error toast and prevent duplicate creation.
  </action>
  <verify>
    Wizard never creates duplicate leads when `isLinked` is true or when server-side guard detects existing linked `leads`/`companies`.
  </verify>
</task>

<task type="auto">
  <name>Task 4: Upgrade LpoLeadProfile UX for linked Parent/Child visibility, unified sync, and safe Delete & Unlink</name>
  <files>src/components/lpo-lead-profile.tsx</files>
  <action>
    1. Fetch live linked record summary from `GET /api/lpo-leads/sync-linked?lpoLeadId=${lead.id}` on load and after sync/reset so the profile shows both `leads` and `companies` (Parent + all Child accounts) with collection badges (`Lead` / `Company`), status, and direct links.
    2. Rename `"Edit Lead Conversion"` button to `"Edit & Sync Linked Details"` when linked.
    3. Update `handleSaveServiceRates` and `handleSaveFranchisees` to call `POST /api/lpo-leads/sync-linked` so rate and franchisee updates flow cleanly into both `leads` and `companies` (Parent & Child) rather than only `leads`.
    4. Update `handleResetCrmLeads` and its confirmation `AlertDialog`:
       - List the exact linked Parent and Child IDs and their collections (`leads` / `companies`) that will be deleted.
       - Call `POST /api/lpo-leads/unlink-and-reset` (`mode: 'delete_and_unlink'`).
       - Also add a `"Verify & Remove Link"` secondary action (`mode: 'verify_unlinked'`) for cases where the linked lead/company was already deleted elsewhere in the CRM.
    5. Follow MailPlus UI rules (`#d0dfcd` page background, crisp `bg-white` cards, clear loading/disabled states with `aria-busy`).
  </action>
  <verify>
    `npm run typecheck` / `npx tsc --noEmit` passes and manual flow in `/lpo-leads/[id]` confirms updates sync to parent & child `leads`/`companies` without duplicates.
  </verify>
</task>

</tasks>
