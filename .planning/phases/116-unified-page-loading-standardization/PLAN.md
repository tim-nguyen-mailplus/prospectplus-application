---
phase: 116-unified-page-loading-standardization
plan: 01
type: execute
waves: 3
depends_on: []
files_modified:
  - src/components/ui/loader.tsx
  - src/components/ui/percentage-loader.tsx
  - src/app/loading.tsx
  - src/components/parcel-statistics/parcel-statistics-client.tsx
  - src/components/invoices/invoicing-completion-client.tsx
  - src/components/invoices/invoicing-completion-reporting.tsx
  - src/components/invoices/invoicing-customer-exception-lists.tsx
  - src/components/report-builder/report-builder-workspace.tsx
  - src/components/report-builder/report-library-client.tsx
  - src/components/reports/unified-calls-client.tsx
  - src/components/admin/customer-invoicing-client.tsx
  - .agents/AGENTS.md
  - DESIGN.md
  - scripts/check-page-loading.mjs
autonomous: true
---

# Phase 116 Plan: Unified Page Loading Standardization (Loading Module/Card)

**Phase:** 116
**Goal:** Standardize **every page** in ProspectPlus on a single, refined **Loading Module/Card** (`FullScreenLoader` / `UnifiedLoaderCard`), fix its UX/trust defects (remove fake asymptotic ETA/percentages, add 150ms anti-flash delay, support non-blocking inline/content-area mode so sidebar navigation stays accessible), migrate all page-level `<Skeleton>` outliers to the unified card, and lock the standard into `.agents/AGENTS.md`, `DESIGN.md`, and an automated verification check so all future pages follow it without exception.

---

## Design Decision Summary

- **Finalized Page-Level Loading Standard:** **Loading Module/Card (`UnifiedLoaderCard` / `FullScreenLoader`)** on the `#d0dfcd` sage green canvas.
- **Why Loading Module/Card over Page-Level Skeletons:**
  1. **Consistency & Scale:** 139 `page.tsx`/`loading.tsx` files (and `src/app/loading.tsx`) already use `FullScreenLoader`; only a handful of components use page-level `<Skeleton>`.
  2. **Zero Layout Drift:** ProspectPlus has 200+ heterogeneous routes (tables, split-view workbenches, maps, forms, approval queues). Maintaining bespoke skeletons per route causes stale placeholders and content jumping.
  3. **Multi-Step Transparency:** Auth, role/permission verification, and Firestore/NetSuite/Telco queries often take 2–8s; a structured status card explains *what* is loading instead of showing silent gray pulsing boxes.
- **Scope Boundary:**
  - **Initial page load / route transition / auth & permission gate:** **Always** use `FullScreenLoader` / `UnifiedLoaderCard`.
  - **In-page partial updates** (e.g., `account-lookup` inline search results, `franchisee-home-client` individual widget refresh, or single-table pagination after initial load): may keep inline `<Skeleton>` rows inside the already-mounted card/table, or use `UnifiedLoaderCard mode="inline"` for full-body filter reloads.

---

## Wave 1: Tracer Slice — Harden `UnifiedLoaderCard` & `FullScreenLoader`

Goal: Fix the UX, trust, and navigation defects in `src/components/ui/loader.tsx` while keeping 100% backward compatibility with all existing 222 call sites.

### Task 1.1: Upgrade `UnifiedLoaderCard` UX & Precision
- **Files:** `src/components/ui/loader.tsx`, `src/components/ui/percentage-loader.tsx`
- **Actions:**
  1. **Remove fake asymptotic percentage & fake ETA when `value` is not provided:**
     - When `value` is explicitly passed (deterministic progress), show the real percentage bar and completion %.
     - When `value` is omitted (indeterminate page load), replace the synthetic `12% -> 96%` + `"Est. ~Xs left"` with an **indeterminate brand progress bar** (smooth CSS shimmer/slide in `#095c7b`) + honest elapsed timer (`Xs elapsed`), avoiding the `"96% · Almost ready (<1s left)"` lie on slow queries.
  2. **Add 150ms anti-flash delay:**
     - Delay rendering the card for `150ms` (rendering an empty `#d0dfcd` canvas in the meantime) so fast cached transitions (<150ms) never flash a loading modal. Respect `prefers-reduced-motion: reduce`.
  3. **Honest default steps:**
     - Replace generic hardcoded `"Connecting to Cloud Firestore"` with accurate, configurable `steps` (defaulting to `["Verifying session & permissions", cleanMsg]`), and only render the checklist when `steps` or a meaningful `message` is provided.
  4. **Non-blocking app-shell mode (`mode="content"` / default inline-friendly):**
     - Ensure `FullScreenLoader` in authenticated pages does not trap users if a query stalls: keep `z-[40]` or support `mode="inline"` inside `AppLayout` so the left navigation sidebar remains clickable, while `fixed inset-0 z-[200]` remains available for unauthenticated/root `src/app/loading.tsx` routes.

---

## Wave 2: Migrate Page-Level Skeleton Outliers to Unified Loading Card

Goal: Eliminate page-level `<Skeleton>` loading screens so every page in the application uses the exact same loading experience.

### Task 2.1: Migrate Full-Page Skeletons to `UnifiedLoaderCard` / `FullScreenLoader`
- **Files:**
  - `src/components/parcel-statistics/parcel-statistics-client.tsx` (replace lines 529–558 page-level skeleton with `UnifiedLoaderCard mode="inline"` during initial load)
  - `src/components/invoices/invoicing-completion-client.tsx`
  - `src/components/invoices/invoicing-completion-reporting.tsx`
  - `src/components/invoices/invoicing-customer-exception-lists.tsx`
  - `src/components/report-builder/report-builder-workspace.tsx`
  - `src/components/report-builder/report-library-client.tsx`
  - `src/components/reports/unified-calls-client.tsx` (use `UnifiedLoaderCard mode="inline"` for initial page load before `summary` is hydrated; keep table-row skeletons only for subsequent filter/pagination refreshes)
  - `src/components/admin/customer-invoicing-client.tsx`
- **Actions:**
  1. Audit each file's `<Skeleton>` usage to distinguish **initial page load** vs **in-page partial refetch**.
  2. Replace all initial/full-page `<Skeleton>` blocks with `<FullScreenLoader message="..." />` or `<UnifiedLoaderCard mode="inline" message="..." />` on `#d0dfcd`.

---

## Wave 3: Permanent Enforcement & Documentation

Goal: Guarantee that no future page or AI-generated feature introduces a different loading style.

### Task 3.1: Lock Standard into Project Rules & Design System
- **Files:** `.agents/AGENTS.md`, `DESIGN.md`
- **Actions:**
  1. Add a **Page Loading Standard (Mandatory)** section to `.agents/AGENTS.md`:
     - All pages (`page.tsx`, `loading.tsx`, and top-level client views) **must** use `FullScreenLoader` or `UnifiedLoaderCard` (`@/components/ui/loader`).
     - **Never** use page-level `<Skeleton>` screens or custom `Loader2` spinners for initial page loads.
     - Inline `<Skeleton>` is permitted *only* for localized sub-component/table-row updates after the page shell is already rendered.
  2. Document the finalized loading pattern and tokens in `DESIGN.md`.

### Task 3.2: Add Automated Consistency Check
- **Files:** `scripts/check-page-loading.mjs`
- **Actions:**
  1. Create a lightweight Node script (`node scripts/check-page-loading.mjs`) that scans `src/app/**/page.tsx` and `src/app/**/loading.tsx` to verify:
     - No page-level `<Skeleton>` imports/usages exist in `page.tsx` / `loading.tsx` (except approved inline-only exceptions if any).
     - Loading states use `@/components/ui/loader` (`FullScreenLoader` or `UnifiedLoaderCard`).
  2. Run `node scripts/check-page-loading.mjs` and `npm run typecheck` (or `tsc --noEmit`) to verify everything passes cleanly.
