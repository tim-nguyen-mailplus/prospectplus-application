# Phase 25 Research: Page URL Audit & Normalization

**Audit Date:** 2026-11-14  
**Scope:** All 161 `page.tsx` routes under `src/app/` cross-referenced against `src/app/app-layout.tsx`, component `<Link>` / `router.push` references, and page titles/headings.

---

## Summary of Findings

Every static internal link in `src/` currently resolves to an existing `page.tsx` (0 broken static links). However, the URL structure has accumulated **naming inconsistencies, duplicate/alias pages, stale internal links to redirect pages, confusingly similar slugs, and unlinked orphan pages**.

---

## Category A: Naming Convention & Grammar Issues

| Current URL | Issue | Recommended Canonical URL |
|---|---|---|
| `/unassigned_calls` | Uses `snake_case` (`_`) instead of `kebab-case` (`-`). `src/app/unassigned-calls/page.tsx` already exists as a 7-line wrapper importing `../unassigned_calls/page`, yet `app-layout.tsx` still links to `/unassigned_calls`. Also causes `getPageNameFromPath` in `app-layout.tsx` to render `"Unassigned_calls"` if fallback runs. | `/unassigned-calls` (move implementation to `src/app/unassigned-calls/page.tsx`; redirect `/unassigned_calls` -> `/unassigned-calls`) |
| `/lpo-opportunity/[id]` | Singular `lpo-opportunity` while list page is plural `/lpo-opportunities`. | `/lpo-opportunities/[id]` (keep `/lpo-opportunity/[id]` as redirect for shared links/emails) |

---

## Category B: Duplicate / Alias / Redirect Pages & Stale Internal Links

| Route | Current Implementation | Target / Canonical | Notes |
|---|---|---|---|
| `/unassigned-calls` | 7-line wrapper importing `../unassigned_calls/page` | `/unassigned-calls` | Swap so `/unassigned-calls` owns the code and `/unassigned_calls` redirects. |
| `/my-calls` | 3-line re-export of `../my-inbound-calls/page` | `/my-inbound-calls` | Sidebar uses `/my-inbound-calls`. Convert `/my-calls` to `redirect('/my-inbound-calls')`. |
| `/appointments/reporting` | 1-line re-export of `@/app/appointment-reporting/page` | `/appointment-reporting` | Sidebar & `appointments/page.tsx` link to `/appointment-reporting`. Convert `/appointments/reporting` to `redirect('/appointment-reporting')`. |
| `/multisites` & `/account-manager/multisites` | Both render `<MultiSitesDashboard />`; both appear in `app-layout.tsx` | `/account-manager/multisites` (or `/multisites`) | Consolidate to one canonical URL and redirect the other. |
| `/admin/accounting` | 6-line `redirect('/admin/chart-of-accounts')` | `/admin/chart-of-accounts` | Legacy redirect; keep redirect, remove unused nav entries if any. |
| `/admin/financial-dashboard` | 6-line `redirect('/admin/chart-of-accounts')` | `/admin/chart-of-accounts` | **Stale internal links found** in `src/components/admin/service-line-items-manager.tsx:722` and `src/components/franchisee-commission/franchisee-commission-client.tsx:596`. Update those links to `/admin/chart-of-accounts`. |
| `/leads/suppressions` | 16-line `router.replace('/admin/marketing/suppressions')` | `/admin/marketing/suppressions` | Keep redirect for old bookmarks; clean up redundant checks in `app-layout.tsx` where appropriate. |
| `/customer-success/cancellations` | 16-line `router.replace('/customer-success/cs-requests')` | `/customer-success/cs-requests` | Keep redirect. |
| `/unmatched-activities` | 70-line deprecated `router.replace('/transcripts')` | `/transcripts` | 0 inbound references. Keep as lightweight `redirect('/transcripts')`. |
| `/check-in/[leadId]/voice` | 22-line `router.replace('/check-in/' + leadId)` | `/check-in/[leadId]` | Keep redirect. |
| `/admin/products` & `/admin/services` | Two identical 99-line pages rendering `ServiceLineItemsManager` + `ProductsCatalogManager` tabs | Keep both or consolidate | Both are intentional entry points with different default tabs (`products` vs `services`). No urgent change needed unless consolidating to `/admin/catalog`. |

---

## Category C: Mismatched / Confusing URLs vs. Page Titles

| Current URL | Page Title / Sidebar Label | Why It's Confusing | Recommended URL |
|---|---|---|---|
| `/marketing-analytics` | `"PostHog & Campaign Analytics"` (Sidebar: `"PostHog Analytics"`) | Almost identical name to `/admin/marketing/analytics` (`"Real-Time Analytics"` / Outbound Telemetry), but completely different page & component (`PostHogReportingClient`). | `/posthog-analytics` (with redirect from `/marketing-analytics`) |
| `/customer-success/cs-requests` | `"CS Requests"` | Redundant `cs-` prefix inside `/customer-success/`. | `/customer-success/requests` (with redirect from `/customer-success/cs-requests`) |
| `/franchisee-leads` | `"All Leads"` (in `app-layout.tsx`) | URL says `franchisee-leads` even though `app-layout.tsx` labels it `"All Leads"` (while `/admin/all-leads` is `"Master Leads Directory"`). | Keep URL or clarify label to `"Franchisee Leads"` / `"All Leads"` — needs user decision before changing. |
| `/field-sales` | `"Field Sales Dashboard"` (Sidebar: `"Door-to-Door"`) | Sidebar says `"Door-to-Door"`, page says `"Field Sales Dashboard"`, component is `DoorToDoorDashboard`. | Acceptable, or align label/title. |
| `/admin/marketing` | `"Templates & Library Manager"` (Sidebar: `"Templates & Library"`) | Root `/admin/marketing` is a specific sub-tool (Templates) rather than a hub. | Consider `/admin/marketing/templates` (with redirect) if desired. |

---

## Category D: Unlinked / Orphan Pages (0 references in `app-layout.tsx` & codebase)

1. `/door-to-door-reporting` — 387-line reporting page (`DoorToDoorReportingPage`), 0 references anywhere in `src/`. Overlaps conceptually with `/field-activity-report`. Needs user decision: link in sidebar, or deprecate/redirect to `/field-activity-report`.
2. `/check-in/printable` — 91-line printable check-in questionnaire (`PrintableCheckInPage`), 0 references anywhere in `src/`. Needs user decision: link from `/check-ins` or `/field-sales`, or leave as direct utility URL.

---

## Category E: Auth & Public Token Routes (Verified OK — Do Not Break)

- `/__/auth/action` & `/auth/action` — Firebase Auth email action handlers (`verify-email`, `reset-password`). Keep both intact.
- `/accept-terms/[token]`, `/book/[bookingUrlId]`, `/confidentiality-deed/[token]`, `/customer-request/[companyId]`, `/deed-of-variation/[presaleId]`, `/eoi/[token]`, `/fact-sheet/[token]`, `/franchisee-im/[token]`, `/localmile-registration/[token]`, `/scf/[scfId]`, `/sof/[id]`, `/sign/disclosure/[token]`, `/sign/franchise-agreement/[token]`, `/sign/request-for-docs/[token]` — All external/public token or ID routes. **Do not rename** without migrating external email templates and Firestore URLs.
