---
phase: 100-localmile-franchisee-zone-pricing
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/types.ts
  - src/lib/localmile-zone-pricing.ts
  - src/app/franchisee/zone-pricing/page.tsx
  - src/app/franchisee/zone-pricing/page-client.tsx
  - src/app/admin/franchisees/suburb-mapping/page-client.tsx
  - src/components/admin/suburb-mapping-client.tsx
  - src/components/franchisee/zone-pricing-client.tsx
  - src/app/api/franchisees/[internalId]/zone-pricing/route.ts
  - src/app/api/admin/localmile/zone-pricing/route.ts
  - src/app/api/localmile/sync-zone-pricing/route.ts
  - src/services/localmile-franchisee-sync.ts
  - src/services/localmile-company-service.ts
  - src/services/netsuite-localmile-proxy.ts
  - src/lib/navigation-config.ts
  - src/lib/page-titles.ts
  - src/app/app-layout.tsx
autonomous: true
requirements:
  - LM-ZP-01
  - LM-ZP-02
  - LM-ZP-03
  - LM-ZP-04
  - LM-ZP-05
must_haves:
  truths:
    - "Each franchisee has a configurable LocalMile Zone Pricing tier & structure (National Standard 6-zone ladder or approved custom tier) stored on franchisees/{id} with zone rates, multipliers (1x/1.6x/2.7x), fuel surcharge (14.5%), and weight rules (first 16kg included, $3.50 per extra 16kg)."
  - "Admins, SuperAdmins, and Finance Managers (tier6_finance) can edit the National Standard Zone 1-6 base prices (and fuel/weight rules) via the base price editor, and every change writes an immutable versioned snapshot to pricing history (version, effectiveFrom, changedBy, reason, before/after diff)."
    - "Franchisees (for their own territory) and Admins/SuperAdmins (for any franchisee) can search and add suburbs/postcodes using Google Places Autocomplete, assign each suburb to Zone 1-6 (or Beyond 40km / Quote), toggle Serviced Yes/No, and record a reason when overriding a suggested zone."
  - "Franchisees can submit their suburb/zone mapping for review (pending_review), and Admins/SuperAdmins can edit, approve, and sync franchisee mappings to LocalMile."
    - "Suburb pricing is keyed by normalized Suburb + Postcode + State (never postcode-only) so multi-suburb postcodes (e.g. 4034 Aspley vs Geebung vs Zillmere) resolve to their exact distinct zone and price."
    - "Approving/saving a franchisee's zone pricing syncs the pricing structure and suburb-to-zone lookup map to all linked customer documents in localmile-plus (companies/{companyId}), and new/updated customer syncs automatically include it."
    - "Customer-level sync to localmile-plus (companies/{companyId}) runs ONLY when all 3 conditions are met: (1) customer has LocalMile access, (2) customer has H2H services configured, and (3) the customer's franchisee has an approved H2H pricing tier configured."
  - "National Base Price updates by Admins, SuperAdmins, or Finance Managers save a new versioned snapshot in ProspectPlus and propagate to localmile-plus only upon explicit 'Publish & Sync All' confirmation."
  - "When an end user books an H2H job in LocalMile (/Users/ankithravindran/Development/Antigravity/localmile-plus) from the customer's location to a delivery address, LocalMile resolves both pickup and delivery suburb+postcode against the synced zone map and blocks booking (UI + backend) if the delivery address is unmapped, unserviced, or beyond 40 km."
  artifacts:
    - path: "src/lib/localmile-zone-pricing.ts"
      provides: "Shared constants, national 6-zone price ladder, service multipliers, deterministic price calculator, and suburb/postcode normalizers"
      exports: ["NATIONAL_ZONE_LADDER", "SERVICE_MULTIPLIERS", "calculateLocalMileZonePrice", "normalizeSuburbKey"]
    - path: "src/app/franchisee/zone-pricing/page.tsx"
      provides: "Server component with metadata export for Franchisee LocalMile Zone Pricing"
    - path: "src/components/franchisee/zone-pricing-client.tsx"
      provides: "Franchisee-facing Zone Pricing & Google Places Suburb Selector UI following #d0dfcd canvas, PageHeader, FullScreenLoader, SearchableSelect, and useStagedFilters rules"
    - path: "src/services/localmile-franchisee-sync.ts"
      provides: "Extended sync helper pushing franchiseeZonePricing + suburbZoneMap to localmile-plus companies/{companyId}"
    - path: "src/app/api/admin/localmile/zone-pricing/route.ts"
      provides: "GET/PUT endpoint (Admin, SuperAdmin, and Finance Manager / tier6_finance) to view/edit National Standard base prices and retrieve immutable pricing version history"
      exports: ["GET", "PUT"]
    - path: "src/app/api/localmile/sync-zone-pricing/route.ts"
      provides: "Authenticated API endpoint to fan-out franchisee zone pricing updates to all linked LocalMile customer accounts"
  key_links:
    - from: "src/components/franchisee/zone-pricing-client.tsx"
      to: "/api/franchisees/[internalId]/zone-pricing"
      via: "Authenticated fetch with Firebase ID token to save staged suburb/zone assignments and pricing tier"
    - from: "src/app/api/franchisees/[internalId]/zone-pricing/route.ts"
      to: "/api/localmile/sync-zone-pricing"
      via: "Triggers customer-level sync to localmile-plus companies/{companyId} upon approval/publish"
    - from: "src/services/localmile-franchisee-sync.ts"
      to: "localmile-plus Firestore companies/{companyId}"
      via: "getLocalMilePlusDb() merge update writing localMileZonePricing (tier, zones, rules, suburbZoneMap)"
---

# Phase 100: LocalMile Franchisee Zone Pricing & Customer Sync

## Goal
Implement franchisee-level LocalMile Zone Pricing configuration in ProspectPlus—allowing franchisees and Head Office to define pricing tiers, search/select suburbs and postcodes via Google Places, assign zones (1–6) with per-zone pricing, and sync the complete zone pricing structure down to every linked customer record in `localmile-plus` so LocalMile can price ad-hoc bookings automatically by delivery suburb/postcode.

---

## Wave 1 — Tracer Slice: Core Domain Model, National Ladder & Single-Customer Sync

### Task 1.1: Define Zone Pricing Schema & Deterministic Calculator (`src/lib/types.ts`, `src/lib/localmile-zone-pricing.ts`)
- Extend `Franchisee` and `SuburbMapping` in `src/lib/types.ts` with:
  - `zonePricingTier`: `'national_standard' | 'custom'` (default `'national_standard'`)
  - `zonePricingStatus`: `'draft' | 'pending_review' | 'approved'`
  - `zonePricingConfig`: `{ version: number; zones: Record<1|2|3|4|5|6, { name: string; distanceBand: string; nextDayBase: number }>; multipliers: { MPND: 1; MPEX: 1.6; MPLA: 2.7 }; fuelSurchargePct: 14.5; includedWeightKg: 16; extraWeightStepKg: 16; extraWeightRate: 3.50; currency: 'AUD'; gstExcluded: true }`
  - `ZonePricingHistoryEntry`: `{ version: number; effectiveFrom: string; changedByUid: string; changedByEmail: string; changeReason: string; previousConfig: ZonePricingConfig; newConfig: ZonePricingConfig; scope: 'national_standard' | 'franchisee'; franchiseeId?: string }`
  - `SuburbZoneEntry`: `{ suburb: string; postcode: string; state: string; distanceKm?: number; suggestedZone?: 1|2|3|4|5|6; zone: 1|2|3|4|5|6 | 'quote'; serviced: boolean; overrideReason?: string; lat?: number; lng?: number }`
- Store the live editable National Standard config in Firestore (`app_settings/localmile_zone_pricing`) with an immutable `history` subcollection (`app_settings/localmile_zone_pricing/history/{version}`), seeded with the PDF's default ladder on first read.
- Create `src/lib/localmile-zone-pricing.ts` encoding the exact National Price Ladder from the LocalMile Zone Pricing spec:
  - Zone 1 CBD (0–5 km): `$16.00` | Zone 2 Inner (5–10 km): `$21.00` | Zone 3 Middle (10–15 km): `$31.00` | Zone 4 Outer (15–20 km): `$36.00` | Zone 5 Fringe (20–30 km): `$44.00` | Zone 6 Edge (30–40 km): `$51.00` | Beyond 40 km: `Quote`.
  - Implement `calculateLocalMileZonePrice({ pickupSuburb, pickupPostcode, deliverySuburb, deliveryPostcode, serviceLevel, weightKg, config, suburbMap })` enforcing all 5 national rules (suburb+postcode lookup, higher-zone rule for H2H suburb-to-suburb, `status: 'blocked_unmapped' | 'blocked_unserviced' | 'quote_required'` when either end is missing/unserviced/beyond-40km, `$3.50` per extra `16 kg`, and `14.5%` fuel surcharge on job+weight rounded to cent).

**Acceptance:** Unit-tested pure calculator reproduces all three worked examples from page 8 of `LocalMile zone pricing.pdf` (`$35.50`, `$46.49`, `$41.22`) to the exact cent.

### Task 1.2: Franchisee Master Map & Customer-Level Sync to `localmile-plus` (`src/services/localmile-franchisee-sync.ts`, `src/services/localmile-company-service.ts`, `src/services/netsuite-localmile-proxy.ts`)
- **Eligibility Gate (3 Conditions):** Before writing `localMileZonePricing` to `localmile-plus` `companies/{companyId}`, verify:
  1. Customer has LocalMile access (`localMileAccess === 'yes'` or doc exists in `localmile-plus` `companies`).
  2. Customer has H2H service(s) configured (e.g. `services` includes H2H / MailPlus Express / Next Day / Same Day / Platinum).
  3. Customer's assigned franchisee has `zonePricingStatus === 'approved'` and a valid `zonePricingConfig` + `suburbZoneEntries`.
  If any condition is false, skip writing `localMileZonePricing` (or mark `zonePricingEnabled: false` if previously enabled and now ineligible).
- Write the franchisee's active zone pricing & `suburbZoneMap` (`SUBURB|POSTCODE` → `{ suburb, postcode, state, zone, serviced }`) once to `localmile-plus` `franchisee_zone_pricing/{franchiseeId}` (Option A).
- Extend `syncLocalMileCompanyFranchisee` in `src/services/localmile-franchisee-sync.ts` so eligible syncs to `localmile-plus` `companies/{companyId}` write the lightweight `localMileZonePricing` customer-level config:
  - `franchiseeId`, `tierId`, `pricingVersion`, `zonePricingEnabled: true`, `syncedAt`, and optional `customerZoneOverrides`
  - Plus `pickupSuburb` / `pickupPostcode` / `pickupZone` derived from the customer's H2H service address.
- Ensure customer onboarding/activation flows (`localmile-company-service.ts`, `netsuite-localmile-proxy.ts`) invoke this sync whenever a customer is activated or transferred to a franchisee.

**Acceptance:** Syncing a franchisee updates `franchisee_zone_pricing/{franchiseeId}` in 1 write, and syncing a customer writes `localMileZonePricing` pointer metadata to `localmile-plus` `companies/{companyId}` without breaking existing `franchiseeTerritoryJSON` or `ap*` fields.

---

## Wave 2 — Franchisee & Head Office UI + Google Places Suburb Picker

### Task 2.1: Franchisee & Admin Zone Pricing APIs (`src/app/api/franchisees/[internalId]/zone-pricing/route.ts`, `src/app/api/admin/localmile/zone-pricing/route.ts`)
- **Base Price & History API (`/api/admin/localmile/zone-pricing`):**
  - `GET`: Returns current `app_settings/localmile_zone_pricing` config plus chronological `history` entries.
  - `PUT` (`admin`, `super_admin`, or `tier6_finance` / Finance Manager): Validates Zone 1–6 Next Day base prices (positive numbers) and required `changeReason`, increments `version`, writes an immutable snapshot (`previousConfig` → `newConfig`, `changedByEmail`, `effectiveFrom`, `changeReason`) to `history`, updates `app_settings/localmile_zone_pricing`, and logs to `audit_logs`. Does **not** auto-sync `localmile-plus`; returns `pendingSync: true` so the UI prompts for explicit **"Publish & Sync All"** confirmation.
- **Franchisee Zone Pricing API (`/api/franchisees/[internalId]/zone-pricing`):**
  - `GET`: Returns the franchisee's `zonePricingTier`, `zonePricingConfig` (resolved from National Standard if `national_standard`), `zonePricingStatus`, `suburbZoneEntries` (pre-seeded from `territoryJson` if not yet initialized), and franchisee-level `history`. Enforces Firebase `verifyIdToken` + role check (franchisee owns `internalId` OR `admin`/`super_admin`).
  - `PUT`: Validates suburb entries (ensuring `overrideReason` is provided if `zone !== suggestedZone`), saves to `franchisees/{docId}` (recording a history entry if custom base prices changed), and logs audit trail in `audit_logs`. Supports `submitForReview: true` (sets `zonePricingStatus = 'pending_review'` for franchisee submissions).
  - `POST` (`/approve` or `action: 'approve'` — `admin`/`super_admin` only): Sets `zonePricingStatus = 'approved'`, records `approvedByUid`/`approvedByEmail`/`approvedAt`, and triggers batched customer sync to `localmile-plus`. Admins/SuperAdmins can also save & approve in a single step when mapping suburbs directly for a franchisee.

### Task 2.2: Franchisee Zone Pricing Page (`src/app/franchisee/zone-pricing/page.tsx`, `src/components/franchisee/zone-pricing-client.tsx`)
- Follow all ProspectPlus UI standards:
  - Server `page.tsx` exporting `metadata = { title: 'LocalMile Zone Pricing | ProspectPlus' }`
  - `#d0dfcd` sage green canvas, crisp `bg-white` cards, `<PageHeader />`, `<FullScreenLoader />` for initial load
  - Staged filters (`useStagedFilters` + `ApplyFiltersButton`) for filtering suburbs by Zone (1–6 / Quote), Serviced (Yes/No), or search text
  - `SearchableSelect` for Franchisee selector (admin view, sorted alphabetically) and Pricing Tier selector (`National Standard` vs `Custom Tier`)
- **Zone Pricing Matrix Card & Base Price Editor:** Displays Zones 1–6 with Next-Day base price and auto-calculated Same-Day (`1.6×`) and Platinum (`2.7×`) columns plus Fuel (`14.5%`) and Weight (`$3.50 / 16 kg`) summary. Admins, SuperAdmins, and Finance Managers (`tier6_finance`) see an **"Edit Base Prices"** action (with required change reason) and a **"Pricing History"** drawer/tab showing versioned before/after diffs, author, and timestamp.
- **Google Places Suburb & Postcode Picker:** Uses `useGoogleMapsScript` + Google Places Autocomplete (`types: ['(regions)']` / locality + postal_code extraction) so franchisees can search any Australian suburb/postcode, see its road distance from the franchisee's CBD hub (via Google Distance Matrix or Haversine fallback), get a suggested Zone (1–6), choose `Serviced` (Yes/No), and add/update it in the suburb table.
- **Interactive Price Simulator & Rate Card Export:** Live "Test Booking Calculator" widget (Pickup Suburb, Delivery Suburb, Service Level, Weight kg → exact breakdown) + CSV/PDF Customer Rate Card export.

### Task 2.3: Navigation & Admin Suburb Mapping Integration (`src/lib/navigation-config.ts`, `src/lib/page-titles.ts`, `src/app/app-layout.tsx`, `src/components/admin/suburb-mapping-client.tsx`)
- Register `/franchisee/zone-pricing` under My Franchise navigation for franchisees and Network/Admin navigation for Admins/SuperAdmins.
- Integrate a **Zone Pricing & Approval** tab/panel inside `/admin/franchisees/suburb-mapping` (with a `pending_review` filter/badge) so Admins and SuperAdmins can map suburbs for any franchisee, review franchisee-submitted zone overrides, and approve + sync to LocalMile from either `/admin/franchisees/suburb-mapping` or `/franchisee/zone-pricing`.

---

## Wave 3 — Bulk Customer Sync Fan-Out & Verification

### Task 3.1: Bulk Customer Sync Endpoint (`src/app/api/localmile/sync-zone-pricing/route.ts`)
- Accepts `{ franchiseeId, dryRun?: boolean }`.
- Queries all `companies` and `leads` assigned to that franchisee that have `localMileAccess === 'yes'` (or exist in `localmile-plus` `companies`), and batches `localMileZonePricing` updates to `localmile-plus` using Firestore `BulkWriter` / chunked batches (max 400 writes/batch) with progress/result summary (`syncedCount`, `skippedCount`, `errors`).
- Triggered automatically on Head Office approval or manually via a **"Sync to LocalMile Customers"** button on the Zone Pricing page.

### Task 3.2: LocalMile App (`/Users/ankithravindran/Development/Antigravity/localmile-plus`) Implementation
- Implement directly in the sibling `localmile-plus` repository:
  - **Zone Pricing Lookup Helper:** Read `companies/{companyId}` + `franchisee_zone_pricing/{franchiseeId}`, resolve customer's H2H pickup suburb and entered delivery suburb+postcode, compute H2H price (`max(pickupZone, deliveryZone)` + weight + 14.5% fuel), or return `BLOCKED_UNMAPPED` / `BLOCKED_UNSERVICED` / `QUOTE_REQUIRED`.
  - **Booking UI:** On delivery address selection, display the exact zone price breakdown when mapped & serviced; if delivery address is **unmapped**, `serviced === false`, or `zone === 'quote'`, disable **Book Job** and show a "Quote Required / Outside Mapped Service Zones" notice.
  - **Booking API / Cloud Function:** Enforce server-side rejection (`400 UNMAPPED_DELIVERY_ADDRESS`) if an H2H booking is submitted for an unmapped or unserviced suburb/postcode.
  - **Firestore Rules:** Grant authenticated customer read access to `franchisee_zone_pricing/{franchiseeId}`.

### Task 3.3: End-to-End Verification & Audit
- Verify `calculateLocalMileZonePrice` edge cases: multi-suburb postcodes (`4034`, `4131`, `4109`, `4007`), suburb-to-suburb higher-zone rule, beyond-40km quote rule, and weight rounding.
- Verify `npm run typecheck` and `npm run lint` pass with zero errors.
- Verify UI compliance: `#d0dfcd` background, `<PageHeader />`, `<FullScreenLoader />`, `SearchableSelect`, and `ApplyFiltersButton`.
