# Project-scoped Rules

## Page Background & UI/UX Design Rules

When creating, updating, or redesigning any page or UI/UX layout in this application, you must follow this rule without exception:

1. **Mandatory Light Green Page Background:**
   * The page background color must **always** be the MailPlus brand light sage green (`#d0dfcd` / `bg-[#d0dfcd]` / `bg-background`, HSL `111 20% 84%`), and **never** off-white (`#FFFDF6`, `bg-slate-50`, `bg-gray-50`, `bg-zinc-50`, etc.).
   * Do not override page-level wrappers (`min-h-screen`, `<main>`, full-page containers, or standalone workbenches) with `bg-slate-50`, `bg-white`, or off-white colors.
   * Keep elevated cards, tables, modals, and form containers crisp white (`#ffffff` / `bg-white`) on top of the light green (`#d0dfcd`) page background to preserve visual hierarchy.

## Outbound Email Templates Design & Formatting Rules

When creating or updating HTML email templates, you must follow these rules to ensure styling compatibility and pixel-perfect rendering across all major email providers (Gmail, Outlook, Yahoo, Hotmail, etc.):

1. **Table-Based Layout Structure:**
   * Do not use block divs or flexbox/grid for the main layout.
   * Wrap the entire document in an outer container `<table>` with `width="100%"` and `style="background-color: #f4f7f8; padding: 20px 0;"`.
   * Keep the inner box as a `<table>` with `align="center"`, `width="600"`, and `style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0;"`.

2. **Inline CSS Styles:**
   * All formatting rules (fonts, margins, text sizing, padding, background colors, borders, and border-radius) must be written directly as `style="..."` attributes on the HTML elements (like `<td>`, `p`, `span`, `a`, `h2`, `table`).
   * Media queries are allowed inside a `<style>` block in `<head>` only for responsive mobile scaling overrides.

3. **Lists and Bullets:**
   * Avoid standard `<ul>`/`<li>` elements if using custom emojis or bullet layouts.
   * Format lists using structured `<table>` grids where the bullet/emoji resides in the first `<td>` (with fixed width, e.g. `width="32"`) and the description in the second `<td>`. This guarantees they render correctly in Outlook.

4. **Brand Banner and Footer:**
   * Place the brand logo inside a navy blue banner `<td>` row:
     ```html
     <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
       <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
     </td>
     ```
   * Place the standardized brand and legal footer inside a footer `<td>` row:
     ```html
     <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
       <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
         <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
       </p>
       <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
         Powered by MailPlus Australia
       </p>
       <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
         &copy; 2026 MailPlus. All rights reserved. <br />
         If you no longer wish to receive marketing communications, you can&nbsp;
         <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
       </p>
     </td>
     ```

## Page Layout & UI/UX Design Rules

When creating, updating, or redesigning any page or view in the application, you must follow these rules:

1. **Page Canvas Background Color (Light Sage Green `#d0dfcd`):**
   * The page background color across the application **must always be the MailPlus light sage green** (`#d0dfcd` / Tailwind `bg-[#d0dfcd]` or transparent to inherit `body.logged-in`'s `--background: 111 20% 84%`).
   * **Never** use off-white (`#FFFDF6`, `bg-slate-50`, `bg-slate-100`, `bg-gray-50`, or light off-white/slate gradients) as the outer page wrapper or canvas background.
   * Content cards, panels, tables, and headers placed on top of the `#d0dfcd` canvas should use crisp white (`bg-white` or `bg-white/95`) to stand out cleanly against the light green page background.

## Franchisee Dropdowns & Filter Regions Rules

1. **Franchisee Dropdowns (Mandatory Alphabetical Sorting & Searchability):**
   * Whenever there is a franchisee dropdown anywhere in the project (single-select or multi-select, in filters, forms, dialogs, or sidebars), the list of franchisees **must always be sorted in alphabetical order** (`localeCompare` with `numeric: true`).
   * The dropdown **must have search capability** (`SearchableSelect`, `MultiSelectCombobox`, or `Command` search) allowing the user to filter franchisees by typing name or ID.
   * Special options like "All Franchisees" or "Unassigned" must stay pinned at the top.

2. **Searchable Filter Regions:**
   * All dropdowns in all filter regions, filter toolbars, and search panels throughout the application **must be searchable** (using `SearchableSelect` or `MultiSelectCombobox`), eliminating non-searchable select lists in filter bars.

3. **Staged Filters & Apply Filters Button (Mandatory Pattern):**
   * All filter regions must stage filter changes using `useStagedFilters` (`@/hooks/use-staged-filters`) and provide an explicit `ApplyFiltersButton` (`@/components/ui/apply-filters-button`) with `onFilterKeyDown` support on text inputs so Enter applies filters.
   * Filter controls must never trigger immediate API or Firestore reloads on every keystroke or dropdown change before the user clicks **Apply Filters** (or presses Enter).
   * Each filter control in a filter bar must include a consistent `text-xs font-semibold text-slate-700 flex items-center gap-1.5` label above it.

## Page Header Typography & Layout Rules

1. **Standard `PageHeader` Component:**
   * Every new page must use the shared `<PageHeader />` component (`@/components/ui/page-header`) so the title font, size, weight (`text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]`), subtitle (`text-sm text-[#2A4E43] mt-1.5`), and bottom divider (`border-b border-[#1A3D33]/10`) match the Account Lookup page and the rest of the application.
   * Do not invent custom `<h1>` weights (such as `font-bold` or `font-extrabold`) or custom header spacing on new pages.

## Page Loading Standard (Mandatory & Finalized)

1. **Unified Loading Module/Card for All Page-Level Loads:**
   * Every page (`page.tsx`, `loading.tsx`, and top-level client views) **must** use `<FullScreenLoader />` or `<UnifiedLoaderCard />` from `@/components/ui/loader` on the `#d0dfcd` sage green canvas for initial page loads, auth/permission gates, and route transitions.
   * **Never** use page-level `<Skeleton>` screens or custom standalone `Loader2` spinners for initial page loading, and never change this loading pattern when creating new pages.
   * Do not pass fake/simulated percentages; omit `value` for indeterminate loads (which renders an honest indeterminate progress bar and elapsed timer with a 150ms anti-flash delay) or pass a real `value` (0–100) only for genuine multi-step deterministic progress.

2. **In-Page Partial Refreshes:**
   * Localized `<Skeleton>` placeholders are permitted **only** inside already-mounted tables, search result lists, or individual dashboard widgets during subsequent filter/pagination refreshes — never as a full-page loading state.

## Page Title & Metadata Standard (Mandatory for Analytics & UX)

Every route (`src/app/**/page.tsx`) **must** define a unique, humanized page title so browser tabs, screen readers, bookmarks, and `AnalyticsTracker` (`page_view` `page_title`) accurately reflect what the page is.

1. **Every `page.tsx` Must Export `metadata` or `generateMetadata`:**
   * Never leave a `page.tsx` without `metadata` (which causes it to fall back to the generic root title `'ProspectPlus | MailPlus CRM'`).
   * If a page requires client hooks (`'use client'`), keep `page.tsx` as a Server Component that exports `metadata` (or `generateMetadata`) and renders a separate `*-client.tsx` component.
   * For dynamic routes (e.g., `/leads/[id]`, `/companies/[id]`, `/admin/tickets/[ticketId]`), use `generateMetadata` (or a descriptive entity-aware title) rather than a generic static string when feasible.

2. **Humanized, Meaningful Titles:**
   * Write clear, plain-English titles that describe the page's purpose to a user at a glance (e.g., `"Telephony & Phone System Switch"` instead of `"Telephony"`, `"Customer Cancellation & Retention Report"` instead of `"Cancellation Reporting"`).
   * Avoid raw URL slugs, internal jargon, or unexplained acronyms in the primary title.
   * Use the consistent format `<Humanized Page Title> | ProspectPlus` (or rely on the root layout's `title.template: '%s | ProspectPlus'` once configured).

3. **1:1 Alignment Between `<title>` and `<PageHeader>` (`<h1>`):**
   * The browser `<title>` (before `| ProspectPlus`) should match or clearly correspond to the page's `<PageHeader title="..." />` `<h1>` so users switching between browser tabs and screen reader users experience consistent orientation.
   * On deeply nested pages (3+ levels, e.g. `/admin/settings/telephony`), pair the `<PageHeader>` with an `eyebrow` breadcrumb/back-link showing the parent section.




