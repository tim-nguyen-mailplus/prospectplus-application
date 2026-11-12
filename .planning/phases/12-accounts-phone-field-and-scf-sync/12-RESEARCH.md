# Phase 12: Accounts Phone Field in Companies, Leads, Company Profile & SCF — Research & Architecture

## 1. Executive Summary & Problem Analysis

In business operations, particularly for B2B logistics services, a customer company typically has two distinct phone contact points:
1. **Primary / Service Phone (`customerPhone`)**: The operational switchboard or day-to-day warehouse/dispatch contact for pickups and deliveries.
2. **Accounts Payable Phone (`accountsPhone`)**: The dedicated accounts, billing, or remittance contact responsible for invoicing queries and payment clearance.

Currently:
- The database models (`companies` and `leads` collections) store `customerPhone` (`Phone`), `customerServiceEmail` (`Service Email`), and `customerEmail` (`Accounts Email`), but have **no dedicated field for `accountsPhone`**.
- In the Service Commencement Form (SCF at `/scf/[scfId]`), under the **Accounts Payable** section, the phone input was inadvertently mapped to `formData.customerPhone` and `lead.customerPhone`. This conflated the company's general service phone with the accounts payable phone number.
- In the Company Profile view (`/companies/[id]` and `src/components/lead-profile.tsx`), users can see and edit the `Phone` (`customerPhone`), `Service Email`, and `Accounts Email`, but cannot view or manage a dedicated `Accounts Phone` number.

### Objective
1. **Database Schema & Types**: Introduce `accountsPhone` on `Lead` / `Company` documents in Firestore.
2. **Company Profile Section**: Display `Accounts Phone` in the Company Details card on the profile tab with copyable, callable (Aircall integration), and inline editing capabilities, as well as inclusion in the "Edit Details" modal (`EditLeadForm`).
3. **SCF Integration & Sync**: In the SCF, ensure the phone input under the Accounts Payable section reads from and writes to `accountsPhone` on the company/lead record.

---

## 2. Touchpoint Architecture & Data Flow

```
                                  [Service Commencement Form (SCF)]
                                        /scf/[scfId]
                                             │
                      User updates phone under "Accounts Payable"
                                             │
                                             ▼
                                `formData.accountsPhone`
                                             │
                                  `handleSaveContacts()`
                                             │
                                             ▼
                        `updateScfDetailsAction(leadId, ..., { accountsPhone })`
                                             │
                                             ▼
                     Firestore: `companies/{id}` or `leads/{id}`
                              .update({ accountsPhone })
                                             │
                       ┌─────────────────────┴─────────────────────┐
                       ▼                                           ▼
             [Company Profile Section]                   [Auxiliary Systems]
          src/components/lead-profile.tsx          - Activity Log: "Accounts Phone (...)"
         - DetailItem: Accounts Phone              - Global Search indexing (search-utils)
         - Inline Edit / Pencil Action             - Debt Management phone resolution
         - Callable & Copyable                     - NetSuite sync payload
```

---

## 3. Detailed Component & Service Touchpoints

### A. Core Types (`src/lib/types.ts`)
- In `interface Lead`:
  ```typescript
  accountsPhone?: string;
  ```
- In `type MapLead`:
  Include `'accountsPhone'` in the `Pick` list if needed so lightweight map lead projections carry the field.

### B. Firestore Activity & Tracking (`src/services/firebase.ts`)
- In `updateLeadDetails(leadId, oldLead, newLeadData)`:
  Add `{ key: 'accountsPhone', label: 'Accounts Phone' }` to `fieldsToTrack`.
  When updated via profile or edit forms, Firestore writes an activity audit entry:
  `Details updated: Accounts Phone ("0400111222" → "0400333444")`.
- In `findLeadByPhoneNumber(phoneNumber)`:
  Also check `where('accountsPhone', '==', num)` so phone reverse-lookups identify companies by their accounts payable line.

### C. Search Utilities (`src/lib/search/search-utils.ts`)
- In `generateSearchKeywords(data)`:
  Add `data.accountsPhone` extraction and digit normalization so users can search for companies/leads directly by their accounts phone number in the global search bar.

### D. SCF Client & Server Action (`src/app/scf/[scfId]/`)
1. **`src/app/scf/[scfId]/scf-client.tsx`**:
   - `formData`:
     ```typescript
     const [formData, setFormData] = useState({
       abn: lead.abn || '',
       contactName: contact?.name || '',
       contactEmail: contact?.email || '',
       contactPhone: contact?.phone || '',
       customerServiceEmail: lead.customerServiceEmail || '',
       customerPhone: lead.customerPhone || '',
       accountsPhone: lead.accountsPhone || '',
     });
     ```
   - In Accounts Payable section:
     - Read-only display: `<p className="text-xs text-slate-500 leading-normal">{lead.accountsPhone || lead.customerPhone || '-'}</p>`
     - Edit mode input: `<Input value={formData.accountsPhone} onChange={e => setFormData({...formData, accountsPhone: e.target.value})} placeholder="AP Phone" className="h-7 text-xs" />`
   - In `handleSaveContacts`:
     Send `accountsPhone: formData.accountsPhone` to `updateScfDetailsAction(...)`.
     Optimistically update `lead.accountsPhone = formData.accountsPhone;`.
   - In Cancel handler:
     Reset `accountsPhone: lead.accountsPhone || ''`.

2. **`src/app/scf/[scfId]/actions.ts`**:
   - In `updateScfDetailsAction`:
     Accept `accountsPhone?: string;` in data object.
     Add `if (data.accountsPhone !== undefined) leadUpdate.accountsPhone = data.accountsPhone;`.
     Persist to `leadRef.update(leadUpdate)`.

### E. Company Profile Section (`src/components/lead-profile.tsx`)
- In the Company Details card (Profile tab):
  - State:
    ```typescript
    const [accountsPhoneValue, setAccountsPhoneValue] = useState(initialLead.accountsPhone || '');
    const [isEditingAccountsPhone, setIsEditingAccountsPhone] = useState(false);
    const [isSavingAccountsPhone, setIsSavingAccountsPhone] = useState(false);
    ```
  - Handler:
    `handleSaveAccountsPhone()` validates formatting (optional, minimum 7 digits), calls `updateLeadDetails`, updates local state, logs activity, and displays success toast.
  - UI:
    Render `DetailItem` for `Accounts Phone`:
    - `icon={Phone}`
    - `label="Accounts Phone"`
    - `value={lead.accountsPhone}`
    - `copyable`
    - `callable` (Aircall integration)
    - `leadId={lead.id}`
    - `actionIcon={Pencil}`
    - `onActionClick` triggers inline editing or opening edit dialog.
    - Inline edit input with check / cross action buttons matching `isEditingAccountsEmail` / `isEditingServiceEmail`.

### F. Edit Details Modal (`src/components/edit-lead-form.tsx`)
- In `formSchema`:
  Add `accountsPhone: z.string().refine(...).optional()`.
- In `defaultValues`:
  `accountsPhone: lead.accountsPhone ?? ''`.
- In `onSubmit`:
  Record `Accounts Phone` changes in `changes` array for activity logging.
  Pass `accountsPhone` in values to `updateLeadDetails`.
- In JSX:
  Render a `FormField` for `Accounts Phone` adjacent to `Phone` and `Accounts Email`.

---

## 4. Verification & Testing Strategy
1. **TypeScript Typecheck**: Run `npx tsc --noEmit` to ensure zero compilation or type regressions across all modified files.
2. **SCF Update Verification**:
   - Navigate to an SCF preview or test SCF route.
   - Enter a new phone number under Accounts Payable.
   - Save contacts.
   - Verify `accountsPhone` is stored on the document in Firestore and displayed on the card.
3. **Company Profile Verification**:
   - Open `/companies/[id]`.
   - Verify `Accounts Phone` renders in the Company Details card.
   - Test inline editing with valid phone number and invalid short number.
   - Test "Edit Details" modal with Accounts Phone.
   - Verify clickable call/copy buttons work.
