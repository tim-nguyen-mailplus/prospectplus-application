# Phase 118 Plan: Role-Based Mobile PWA Experience & 8x8 Mobile Calling

**Phase:** 118
**Goal:** Tailor the Prospect+ mobile Chrome PWA experience per user role—prioritising **AM Pipeline** for Account Managers, **Tickets & Scans** for Customer Service, and **CS Requests** for Customer Success—and ensure tapping any phone icon on mobile initiates calls through the **8x8 Work** mobile app with full CRM call-intent logging.

---

## What Currently Happens (Root Causes Found)

1. **8x8 Click-to-Dial Breaks on Mobile (`src/lib/telephony.ts`):**
   - `initiateOutboundCall` and `getDialerUri` currently send `callto://${e164}` for `8x8`.
   - `callto://` works on **desktop** (captured by 8x8 Work Desktop), but **mobile browsers (iOS Safari / Android Chrome / installed PWA)** do not route `callto://` to the 8x8 Work mobile app—showing an invalid address / unknown scheme error.
   - **8x8 Work Mobile** integrates with OS-level telephony (**Apple CallKit** on iOS and **Android Telecom / ConnectionService** on Android) via the standard **`tel:`** URI scheme.
   - Additionally, ~11 components still use raw `<a href="tel:...">` links instead of `initiateOutboundCall`, which skips `POST /api/calls/intent` logging for 8x8 CDR correlation.

2. **One-Size-Fits-All Mobile Bottom Navigation (`src/app/app-layout.tsx`):**
   - The mobile bottom nav bar (`<nav aria-label="Mobile Navigation">`) is hardcoded to Field Sales / Franchisee actions for every role:
     `Leads | Lookup | + Create Lead | Snapshot | Menu`.
   - Account Managers, Customer Service, and Customer Success users opening the Chrome app on mobile do not have 1-tap access to their primary workflows.

3. **Desktop-Only Wide Tables on Key Role Pages:**
   - **AM Pipeline** (`src/components/account-manager/pipeline-dashboard.tsx`), **All Tickets** (`src/app/admin/tickets/page-client.tsx`), **Scans** (`src/components/scans/scans-client.tsx`), and **CS Requests** (`src/components/customer-success/cs-requests-dashboard.tsx`) render 9–12 column desktop `<Table>` layouts with no mobile card view (`md:hidden`), requiring heavy horizontal scrolling on phones and making phone/action buttons hard to tap.

---

## Wave 1: 8x8 Mobile Click-to-Dial & Call Intent Logging (Tracer Slice)

**Goal:** Tapping any phone icon on mobile Chrome / PWA logs the CRM call intent (`POST /api/calls/intent`) and launches the device dialer / **8x8 Work** mobile app via `tel:${e164}` while preserving `callto://${e164}` on desktop.

### Task 1.1: Mobile-Aware 8x8 Dialer URI & Call Sheet in `src/lib/telephony.ts`
- **Files:** `src/lib/telephony.ts`
- **Actions:**
  1. Add a lightweight `isMobileDevice()` / `getMobileOS()` (`'android' | 'ios' | 'desktop'`) helper.
  2. Update `getDialerUri` and `initiateOutboundCall`:
     - Keep `callto://${e164}` on **desktop** so 8x8 Work Desktop continues working unchanged.
     - On **mobile**: fire `POST /api/calls/intent` immediately, auto-copy the E.164 number to clipboard, trigger `tel:${e164}` on Android (or show a compact **Mobile Call Sheet** on iOS where Apple locks `tel:` to the native Phone app) so users can route via **8x8 Work** without needing to change system default phone app settings.
  3. Standardise `tel:` links in CRM views (starting with AM Pipeline, Tickets, Scans, CS Requests, and `enquiry-detail-drawer.tsx` / `debt-management-dashboard.tsx` / `franchisee-leads-client.tsx`) to call `initiateOutboundCall` when a user is logged in, so mobile calls are always logged in CRM activity.
- **Note on Mobile Device Setup (iOS & Android):**
  - **No Default Phone App change needed** (and neither Android nor iOS allows 8x8 Work to replace the native SIM Phone app globally).
  - **Android:** `tel:` opens the *"Open with"* chooser so the user can pick **8x8 Work** (or paste the auto-copied number if native Phone is locked as default).
  - **iOS:** Apple routes `tel:` to the native Phone app, so the **Mobile Call Sheet** + auto-copy lets users switch to **8x8 Work** and paste in one tap, or choose `tel:` intentionally.
- **Reversibility:** Two-way (pure client-side URI routing change).

---

## Wave 2: Role-Based Mobile Bottom Navigation & Landing Experience

**Goal:** Give each role a tailored 5-slot mobile bottom navigation bar in `src/app/app-layout.tsx` and ensure mobile PWA launch routes directly to the user's primary workspace.

### Task 2.1: Role-Specific Mobile Bottom Nav (`src/app/app-layout.tsx`)
- **Files:** `src/app/app-layout.tsx`
- **Actions:** Replace the hardcoded bottom bar with a role-resolved 5-item configuration (always keeping `Menu` on the far right to open the full sidebar drawer):
  - **Account Manager (`Account Manager` / `Account Managers`):**
    1. **Pipeline** (`/account-manager/pipeline`) — primary workflow
    2. **Overview** (`/account-manager/overview`)
    3. **Lookup** (`/account-lookup`)
    4. **Calls** (`/calls`)
    5. **Menu** (drawer)
  - **Customer Service (`Customer Service`):**
    1. **Tickets** (`/admin/tickets`) — primary workflow
    2. **Scans** (`/scans`) — parcel scan lookup
    3. **Overview** (`/admin/tickets/overview`)
    4. **Calls** (`/calls`)
    5. **Menu** (drawer)
  - **Customer Success (`Customer Success`):**
    1. **CS Requests** (`/customer-success/requests`) — primary workflow
    2. **Pipeline** (`/customer-success/pipeline`)
    3. **Churn Risk** (`/customer-success/churn-risk`)
    4. **Lookup** (`/account-lookup`)
    5. **Menu** (drawer)
  - **Field Sales / Franchisee / Default:**
    - Keep the existing `Leads | Lookup | + Create Lead | Snapshot | Menu` layout (with `Franchisee` routing Leads to `/franchisee-leads`).
- **Design Rules:** Preserve `#095c7b` bar background, `#eaf143` active highlight, `min-h-[44px]` touch targets, and `pb-[max(0.375rem,env(safe-area-inset-bottom))]`.
- **Reversibility:** Two-way.

### Task 2.2: Mobile PWA Landing Check (`src/app/page-client.tsx`)
- **Files:** `src/app/page-client.tsx`
- **Actions:**
  - Verify whether Account Managers, Customer Service, and Customer Success should continue landing on their Overview pages (`/account-manager/overview`, `/admin/tickets/overview`, `/customer-success/overview`) or jump straight to their action queue (`pipeline`, `tickets`, `requests`) when opened in standalone mobile PWA mode (`display-mode: standalone` / `< 768px`).
  - *(Default in plan: keep Overview on desktop, and optionally route standalone mobile PWA directly to `AM Pipeline`, `Tickets`, and `CS Requests`—confirm with user during review.)*

---

## Wave 3: Mobile-First Card Views & 1-Tap Call Buttons for Core Role Pages

**Goal:** Make **AM Pipeline**, **Tickets & Scans**, and **CS Requests** fast, thumb-friendly, and free of horizontal table scrolling on mobile (`< 768px`), with prominent 1-tap **8x8 Call** buttons on every contactable item.

### Task 3.1: Account Manager Pipeline Mobile View
- **Files:** `src/components/account-manager/pipeline-dashboard.tsx`
- **Actions:**
  1. Add a responsive mobile card list (`md:hidden`) alongside the existing desktop `<Table>` (`hidden md:block`):
     - Each card displays: Company Name, Status badge, Assigned AM / Franchisee, Weekly Parcels / Service Option, Next Appointment / Task date, and primary Contact Name.
     - Include a prominent `min-h-[44px]` **Phone Call** button (`initiateOutboundCall` with full lead/contact metadata) plus quick **Email**, **Notes**, and **Open Record** actions.
  2. Ensure filter toolbar stacks cleanly on mobile with collapsible filter drawer/panel so cards are immediately visible above the fold.

### Task 3.2: Customer Service — Tickets & Scans Mobile Views
- **Files:** `src/app/admin/tickets/page-client.tsx`, `src/components/scans/scans-client.tsx`
- **Actions:**
  1. **Tickets (`page-client.tsx`):**
     - Add a responsive mobile card list (`md:hidden`) showing Ticket ID, Status/Priority badges, Subject/Customer, Assigned Owner, Created/Updated age, and a **1-tap Phone Call** button when a customer/contact phone number is present on the ticket (calling `initiateOutboundCall` with `ticketId` metadata).
     - Ensure status tabs and search/filters wrap cleanly on mobile without overflow.
  2. **Scans (`scans-client.tsx`):**
     - Add a responsive mobile card list (`md:hidden`) showing Barcode / Connote, Scan Type & Real-time Status badge, Signed Customer, Receiver Suburb/Post Code, Franchisee/Operator, and a **1-tap Phone Call** button when `scan.phone` is present (calling `initiateOutboundCall` with customer/scan metadata).

### Task 3.3: Customer Success — CS Requests Mobile View
- **Files:** `src/components/customer-success/cs-requests-dashboard.tsx`
- **Actions:**
  1. Add a responsive mobile card list (`md:hidden`) alongside the existing desktop `<Table>` (`hidden md:block`):
     - Each card displays: Request Type & Status badge, Company Name, Franchisee, Requested Date / Urgency, Summary/Notes snippet, and a prominent `min-h-[44px]` **Phone Call** button (`initiateOutboundCall` with `csRequestId`, `entityId`, and `contactName` metadata) plus quick **Open / Manage** action.
  2. Ensure tabs and staged filter controls stack cleanly on mobile.

---

## Verification Plan

1. **Automated / Typecheck:**
   - Run `npm run typecheck` (or `npx tsc --noEmit`) to confirm zero TypeScript errors across modified files.
2. **Mobile Viewport & PWA Verification (390×844 mobile viewport):**
   - **Account Manager:** Verify bottom nav shows `Pipeline | Overview | Lookup | Calls | Menu`; `/account-manager/pipeline` renders stacked mobile cards with no horizontal overflow and a working Phone icon.
   - **Customer Service:** Verify bottom nav shows `Tickets | Scans | Overview | Calls | Menu`; `/admin/tickets` and `/scans` render stacked mobile cards with Phone icons where phone numbers exist.
   - **Customer Success:** Verify bottom nav shows `CS Requests | Pipeline | Churn Risk | Lookup | Menu`; `/customer-success/requests` renders stacked mobile cards with Phone icons.
   - **8x8 Mobile Calling:** Verify on mobile user-agent that clicking a Phone icon fires `POST /api/calls/intent` and triggers `tel:+61...` (instead of `callto://+61...`), while desktop continues using `callto://+61...`.
   - **Rule Compliance:** Confirm `#d0dfcd` sage green page background and crisp white cards (`bg-white`) are preserved on all updated mobile views.
