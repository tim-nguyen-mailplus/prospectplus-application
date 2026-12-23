---
phase: 100-humanized-page-titles-and-analytics
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/app/layout.tsx
  - src/lib/page-titles.ts
  - src/components/analytics-tracker.tsx
  - src/app/**/page.tsx
  - scripts/verify-page-titles.mjs
autonomous: true
requirements:
  - TITLE-01
  - TITLE-02
  - TITLE-03
  - UX-TITLE-01
must_haves:
  truths:
    - "Every route in src/app/**/page.tsx (all 200 pages) exports metadata or generateMetadata with a unique, humanized title"
    - "Root layout uses Next.js title.template ('%s | ProspectPlus') so every page title follows a single consistent format"
    - "AnalyticsTracker logs the accurate humanized page_title to Firebase Analytics on both initial load and client-side soft navigations without a stale document.title race"
    - "Browser tab <title> aligns 1:1 with each page's visible <PageHeader /> <h1> heading, with clear parent breadcrumb/eyebrow context on 3+ level nested pages"
    - "An automated verification script confirms 100% metadata coverage across src/app/**/page.tsx"
  artifacts:
    - path: "src/lib/page-titles.ts"
      provides: "Centralized humanized route-title registry & pattern matcher for fallback/analytics synchronization"
      exports: ["getHumanizedPageTitle"]
    - path: "scripts/verify-page-titles.mjs"
      provides: "CI/audit script verifying every page.tsx exports metadata or generateMetadata and follows the humanized title standard"
  key_links:
    - from: "src/app/layout.tsx"
      to: "src/app/**/page.tsx"
      via: "Next.js metadata title.template: '%s | ProspectPlus'"
    - from: "src/components/analytics-tracker.tsx"
      to: "src/lib/page-titles.ts"
      via: "Resolves accurate humanized page_title on route change so Firebase Analytics never records the generic fallback title"
---

# Phase 100: Humanized Page Titles, Metadata Coverage & Analytics Reporting

## Goal
Ensure **every** page in ProspectPlus (all 200 `src/app/**/page.tsx` routes) has a unique, humanized, meaningful `<title>` that:
1. Reports accurately in Firebase Analytics (`AnalyticsTracker` `page_view` → `page_title`).
2. Improves UX, multi-tab scannability, bookmarking, and screen-reader orientation (`ui-ux-pro-max` heading & navigation hierarchy).
3. Enforces a single consistent naming convention (`<Humanized Title> | ProspectPlus`) via Next.js `title.template`.

---

## Wave 1 — Foundation: Template, Registry & Analytics Sync

### Task 1.1: Standardize Root `metadata.title` Template in `src/app/layout.tsx`
Update `metadata.title` in `src/app/layout.tsx` from a plain string to a Next.js template object:
```ts
title: {
  default: 'ProspectPlus | MailPlus CRM',
  template: '%s | ProspectPlus',
},
```
- Normalize the 34 existing `page.tsx` files that already export `metadata` so they omit manual `| ProspectPlus`, `- ProspectPlus`, `| MailPlus`, or `- MailPlus CRM` suffixes (avoiding double suffixes like `Foo | MailPlus | ProspectPlus`).

### Task 1.2: Create Centralized Route Title Registry (`src/lib/page-titles.ts`)
Create `src/lib/page-titles.ts` exporting `getHumanizedPageTitle(pathname: string)` covering all static and dynamic route patterns (e.g. `/leads/[id]`, `/companies/[id]`, `/admin/settings/telephony`).
- Eliminates duplication between `app-layout.tsx`'s `getPageNameFromPath` and analytics tracking.
- Provides a synchronous fallback if `document.title` has not yet flushed on a client-side Next.js `<Link>` transition.

### Task 1.3: Harden `src/components/analytics-tracker.tsx`
- Ensure `logEvent(analytics, 'page_view', { page_path, page_title })` reads the updated `document.title` after route transition (or resolves via `getHumanizedPageTitle(pathname)` if `document.title` is still the previous route's title or generic default).
- Optionally include `lastActivePageTitle` alongside `lastActivePage` in the Firestore `logins` session document for superadmin login reporting.

---

## Wave 2 — Refactor `'use client'` Pages & Add `metadata` Across All Routes

Because Next.js App Router only allows `export const metadata` / `generateMetadata` in **Server Components**, any `page.tsx` currently marked `'use client'` must be split into:
- `page.tsx` (Server Component): exports `metadata: Metadata = { title: '...' }` and renders the client component.
- `*-client.tsx` (Client Component): holds the existing `'use client'` implementation.

Group the ~166 missing routes into logical domain batches:
1. **Core CRM, Leads & Calls** (`/`, `/leads`, `/leads/new`, `/leads/archive`, `/leads/map`, `/leads/suppressions`, `/calls`, `/my-calls`, `/my-inbound-calls`, `/unassigned-calls`, `/transcripts`, `/tasks`, `/appointments`, `/visit-notes`, `/capture-visit`, `/check-ins`).
2. **Dynamic Record Workspaces (`generateMetadata`)** (`/leads/[id]`, `/companies/[id]`, `/companies/[id]/invoices/[invoiceId]`, `/admin/tickets/[ticketId]`, `/admin/debt-management/[companyId]`, `/admin/franchisees/presales/[franchiseeId]`, `/lpo-leads/[id]`, `/lpo-opportunities/[id]`, `/report-builder/[reportId]`).
   - Where lightweight server lookup is available, include the entity identifier/name (e.g., `Lead Profile — <Company Name>` or `Invoice #<Number> — <Company Name>`); otherwise use a clear humanized fallback like `Lead Profile` / `Company Account Profile`.
3. **Admin, Settings & Finance** (`/admin/settings`, `/admin/settings/telephony`, `/admin/settings/roles`, `/admin/settings/am-leave`, `/admin/settings/am-calendar`, `/admin/invoicing*`, `/admin/debt-management*`, `/admin/tickets*`, `/admin/marketing*`, `/admin/franchisees*`, `/admin/api-logs`, `/admin/deployments`, `/approvals`, `/financial-reporting`, `/revenue-analysis`).
4. **Account Manager, Customer Success, Field Sales & Operations** (`/account-manager/*`, `/customer-success/*`, `/field-sales/*`, `/operations/*`, `/lpo-*`, `/scans/*`, `/reports/*`, `/outbound-dialer-performance`, `/inbound-*`, `/sales-*`, `/export-requests`, `/ask`).
5. **External / Public / Auth Flows** (`/signin`, `/reset-password`, `/verify-email*`, `/accept-terms/[token]`, `/book/[bookingUrlId]`, `/survey/[surveyId]`, `/sign/*`, `/eoi/[token]`, `/fact-sheet/[token]`, `/deed-of-variation/[presaleId]`, `/franchisee-im/[token]`, `/confidentiality-deed/[token]`, `/surcharge-offer/[token]`, `/localmile-registration/[token]`, `/privacy-policy`, `/terms`).

---

## Wave 3 — UX & Humanization Pass (`ui-ux-pro-max`)

### Task 3.1: Humanize Titles & Align `<title>` with `<PageHeader>` `<h1>`
Review and refine titles so every page title is meaningful to end users and matches its visible `<PageHeader />`:
- Replace terse or acronym-heavy titles with clear, descriptive titles:
  - `/admin/settings/telephony` → `"Telephony & Phone System Switch"`
  - `/admin/settings/am-leave` → `"Account Manager Leave & Coverage"`
  - `/admin/api-logs` → `"Integration & API Activity Logs"`
  - `/scf/[scfId]` → `"Service Change Form"`
  - `/sof/[id]` → `"Service Order Form"`
  - `/eoi/[token]` → `"Franchise Expression of Interest"`
- Ensure every page uses `<PageHeader />` (`<h1>`) as the single top-level heading (`h1` → `h2` → `h3` sequential hierarchy) and includes an `eyebrow` breadcrumb/back-link on pages 3+ levels deep (e.g. `Admin Settings` above `Telephony & Phone System Switch`).

---

## Wave 4 — Automated Verification

### Task 4.1: Add `scripts/verify-page-titles.mjs`
Create a Node verification script that scans all `src/app/**/page.tsx` files and fails if:
1. Any `page.tsx` is missing `export const metadata` or `export async function generateMetadata`.
2. Any `page.tsx` with `metadata` is still marked `'use client'` (which Next.js ignores at build time).
3. Any two static routes share the exact same `metadata.title`.

### Task 4.2: Run Verification
- Run `node scripts/verify-page-titles.mjs` → expect 200/200 pages passing.
- Run `npm run typecheck` / `npm run build` to confirm zero Next.js metadata or Server/Client boundary errors.
