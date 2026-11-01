# Phase 01 Plan 01 Summary: Customer-Centric Recurring Run Schedule

**Status:** Completed  
**Completed At:** 2026-11-01  

## Delivered Capabilities
1. **Types & Customer-Centric Run Schedule Engine (`src/lib/run-schedule-types.ts`, `src/lib/run-schedule-engine.ts`):**
   - Implemented `parseServiceFrequencyToDays` to normalize any `ServiceSelection.frequency` (`['Mon', 'Tue', ...]`, `'Daily'`, `'Mon - Fri'`, `'Weekly'`, `'Fortnightly'`, `'Monthly'`, `'Adhoc'`) into active days (`Mon`–`Fri`) and recurrence cadence (`weekly`, `fortnightly`, `monthly`, `adhoc`).
   - Implemented `classifyServiceShifts` and `expandCustomerServicesToVisits` to map subscribed customer services (`AMPO`, `PMPO`, `Package: AMPO & PMPO`, `Bank Deposit`, `Parcel Pickup`, `H2H`, `DX`, `Interoffice Courier`) into recurring `AM` and/or `PM` customer visits with each customer's usual `scheduledTime` while preserving custom times, operator assignments, and access notes.
   - Implemented `buildDailyRunSchedule` to compile and chronologically order all customer visits active on a given weekday (`Mon`–`Fri`) by `scheduledTime`, supporting shift/operator filters and one-off daily skip exceptions.
   - Implemented `detectCustomerScheduleDrift` to flag signed customers with active services that are not yet scheduled or have updated service frequencies.

2. **Strict Role-Based Access Control (`src/lib/lead-permissions.ts`, `src/hooks/use-permissions.tsx`):**
   - Added `canManageRunSchedules` and `canManageCustomerRunSchedule` allowing **Operations** (`Operations`, `Operations Manager`), **Admins** (`admin`), **SuperAdmins** (`superadmin`), and **Franchisees** (`Franchisee` — strictly scoped to their own linked customers via `canFranchiseeAccessLead`).
   - Added `runSchedules` permission entry in `DEFAULT_ROLE_ACCESS`.

3. **Firestore Persistence & API Layer (`src/app/api/run-schedules/route.ts`, `src/services/run-schedule-service.ts`):**
   - Implemented `GET`, `POST`, `PUT`, and `DELETE` handlers on `/api/run-schedules` with server-side RBAC and franchisee ownership enforcement.
   - Persists franchisee-wide schedules to `run_schedules/{franchiseeId}` and customer-level summaries to `companies/{customerId}.runSchedule`.

4. **Customer Profile Card & Operations/Franchisee Workbench (`src/components/operations/customer-run-schedule-card.tsx`, `src/components/operations/run-schedule-workbench.tsx`, `src/app/operations/run-schedules/page.tsx`):**
   - Embedded `CustomerRunScheduleCard` into both `src/components/lead-profile.tsx` (for signed customers / company profiles) and `src/components/company-profile.tsx`.
   - Built the `/operations/run-schedules` Workbench with Daily Chronological Run Sheet, Weekly Mon–Fri Customer Matrix, Service Sync & Ad-Hoc Pool, Print Run Sheet, and CSV Export on the `#d0dfcd` MailPlus light sage green canvas.
   - Added navigation links in `src/app/app-layout.tsx` (under **My Franchise** and **Operations & History**) and `src/components/franchisee/my-franchise-client.tsx`.

## Verification
- Unit tests (`npx tsx src/lib/run-schedule-engine.test.ts`): **11/11 test suites passed**.
- Full project TypeScript check (`npx tsc --noEmit`): **0 errors**.
