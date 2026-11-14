# Phase 25 Plan 01 Summary: Safe URL Normalization, Duplicate Redirects & Stale Link Cleanup

**Status:** Complete  
**Date:** 2026-11-14

## Changes Implemented

1. **Normalized `/unassigned_calls` → `/unassigned-calls`**
   - Moved the `UnassignedCallsPage` implementation into `src/app/unassigned-calls/page.tsx`.
   - Replaced `src/app/unassigned_calls/page.tsx` with a server-side `redirect('/unassigned-calls')`.
   - Updated `src/app/app-layout.tsx` (`NAV_ITEMS`, `getFlyoutItemsForGroup`, `isActive`, sidebar `<Link href="/unassigned-calls">`, and `getActiveGroup`).

2. **Converted Duplicate Wrapper Pages to Canonical Redirects**
   - `src/app/my-calls/page.tsx` now redirects via `redirect('/my-inbound-calls')`.
   - `src/app/appointments/reporting/page.tsx` now redirects via `redirect('/appointment-reporting')`.

3. **Fixed Stale Internal Links to Redirect Pages**
   - `src/components/admin/service-line-items-manager.tsx`: updated `href="/admin/financial-dashboard"` → `href="/admin/chart-of-accounts"`.
   - `src/components/franchisee-commission/franchisee-commission-client.tsx`: updated `href="/admin/financial-dashboard"` → `href="/admin/chart-of-accounts"`.

## Verification

- `npx tsc --noEmit`: passed with 0 errors.
- `grep -rn 'href="/unassigned_calls"\|href="/admin/financial-dashboard"' src/`: returned no matches.
