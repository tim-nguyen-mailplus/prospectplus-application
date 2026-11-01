# Phase 01: Customer Run Schedule Builder & Operations Workflows — Research & Architecture

## 1. Domain & Codebase Analysis

### Existing Customer & Service Data Model
- **Customer Records (`companies` and `leads` collections):**
  - Signed/Active customers reside in `companies` (and/or `leads` with Won/Signed status, checked via `isSignedCustomer` / `isSignedOrWonCompany` in [`src/lib/lead-permissions.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/lead-permissions.ts)).
  - Each customer has `services: ServiceSelection[]` ([`src/lib/types.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/types.ts#L556-L565)) where each service contains:
    - `id?: string`
    - `name: string` (canonical code or NetSuite item name resolved via `resolveCanonicalServiceIdentity` in [`src/lib/invoice-services-catalog.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/invoice-services-catalog.ts#L637-L672))
    - `frequency: ('Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri')[] | 'Adhoc' | string` (e.g., `['Mon', 'Tue', 'Wed', 'Thu', 'Fri']`, `'Mon,Wed,Fri'`, `'Daily'`, `'Weekly'`, `'Adhoc'`)
    - `rate?: number`
    - `startDate?: string`
- **Customer Addresses:**
  - **Site Address:** `company.address` (`street`, `address1`, `city`, `state`, `zip`, `lat`, `lng`)
  - **Additional Tagged Addresses:** `company.additionalAddresses: TaggedAddress[]` (e.g., `'H2H Address'`, `'EB/CB Bank'`, secondary branch locations)
- **Franchisee & Operator Hierarchy:**
  - Franchisees reside in `franchisees` collection ([`src/lib/franchisee-schema.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/franchisee-schema.ts)), linked to customers via `company.franchisee` (name) and `company.franchisee_id` (internalId).
  - Operators reside in `operators` collection (`internalId`, `mainFranchiseeId`, `linkedFranchiseeIds`, `givenNames`, `surname`, `contactPhone`, `contactEmail`, `operatorStatus`), fetched via `getOperatorsForFranchisee` in [`src/services/firebase.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/services/firebase.ts).
  - Multi-franchisee users switch active franchisee context via [`src/components/franchisee-switcher.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/components/franchisee-switcher.tsx) (`userProfile.activeFranchiseeId`, `userProfile.linkedFranchiseeIds`, `userProfile.linkedFranchisees`).

### Role & Permission Model
- **Allowed Roles for Customer Run Schedules:**
  1. **Superadmin (`isSuperAdmin`, `SUPER_ADMIN_UIDS`, `activeRole === 'superadmin'`)**: Full access to all franchisees, operators, and customers.
  2. **Admin (`activeRole === 'admin'`)**: Full access to all franchisees, operators, and customers.
  3. **Operations (`activeRole === 'Operations'`, `'Operations Manager'`, `'operations'`)**: Full access to all franchisees, operators, and customers.
  4. **Franchisee (`isFranchiseeRole(userProfile)`)**: Scoped strictly to **their own set of customers** (verified via `canFranchiseeAccessLead(customer, userProfile)` in [`src/lib/lead-permissions.ts`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/lib/lead-permissions.ts#L210-L350) and scoped to their active/linked franchisee IDs).

---

## 2. Customer-Centric Fixed-Time Recurring Run Model

Franchisees and operators normally visit the **same set of customers around the same time** based on the **frequency/schedule for each customer** and the **services performed for that customer** (no hub-and-spoke model).

| Service Code / Category | Default Visit Slot(s) | Default Usual Visit Time | How It Appears in the Run Schedule |
| :--- | :--- | :--- | :--- |
| **`AMPO` (`AMPO`, `AMPO 2`..`10`)** | **Morning (`AM`) Visit** | e.g., `09:00 AM` (customizable per customer, e.g., `08:45 AM`) | Scheduled customer visit on the service's active frequency days (`Mon`–`Fri`) at the customer's usual morning time. |
| **`PMPO` (`PMPO`, `PMPO 2`..`3`)** | **Afternoon (`PM`) Visit** | e.g., `03:30 PM` (customizable per customer, e.g., `04:15 PM`) | Scheduled customer visit on the service's active frequency days (`Mon`–`Fri`) at the customer's usual afternoon time. |
| **`Package: AMPO & PMPO` (`1`..`3`)** | **Morning (`AM`) + Afternoon (`PM`) Visits** | AM usual time (e.g., `09:00 AM`) + PM usual time (e.g., `03:30 PM`) | Expands into two recurring timed customer visits on the configured frequency days: one AM visit (AMPO) and one PM visit (PMPO). |
| **`Package: AMPO, PMPO & EB`** | **Morning (`AM`) + Afternoon (`PM`) Visits** | AM usual time + PM usual time | AM visit for `AMPO` at usual morning time; PM visit for `PMPO + EB` at usual afternoon time (or combined/adjustable). |
| **`Package: AMPO & H2H` / `Package: AMST & AMPO`** | **Morning (`AM`) Visit** (plus optional second visit if needed) | Usual customer visit time | Scheduled customer visit on the configured frequency days with both package components listed on the stop. |
| **`EB` / `CB` / `Bank Deposit` / `Counter Banking`** | **Customer's Usual Banking Visit Time** | Configurable usual time (e.g., `11:00 AM` or `02:30 PM`, or paired with PMPO/AMPO) | Scheduled customer visit on the banking service's frequency days at their usual time. |
| **`H2H` / `Interoffice Courier` / `DX Service`** | **Customer's Usual Visit Time** | Configurable usual time | Scheduled customer visit on the service's frequency days. |
| **`Parcel Pickup` (`506`)** | **Afternoon (`PM`) Visit** | Configurable usual time (e.g., `03:30 PM` or combined with PMPO) | Scheduled customer visit on the service's frequency days (or combined into the same afternoon stop if at the same time as PMPO). |
| **`Adhoc` Frequency Services** | **On-Demand / Optional Pool** | Added when requested | Excluded from recurring Mon–Fri template by default; surfaced in an **"Ad-Hoc / On-Demand Customers"** list so operators/franchisees can 1-click add the customer to a specific day's run. |
