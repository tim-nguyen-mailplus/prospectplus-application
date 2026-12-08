# Surface Brief: Custom Report Builder (`/report-builder`)

## 1. Job & Audience
- **Users:** Operations Managers, Finance & Debt Management, Sales Managers, Account Managers, Customer Success, Marketing Specialists, and Franchisees (scoped to their franchise).
- **Mode:** **Operate** (task-oriented Saved Search & Report Builder workspace). Scanability, keyboard/form precision, earned NetSuite-like familiarity, and dense tabular clarity outrank decorative expression.
- **Situation:** Users need ad-hoc or recurring cross-collection reports (e.g., Companies with high fuel surcharge, Overdue Invoices, Cancelled Leads by reason, Franchisee Visit Notes) without waiting for engineering to build a dedicated page, and need to share those reports with teammates or roles who also hold access to the underlying data.

## 2. Outcome & Proof
- **Primary Task:** Select an accessible Firestore collection/subcollection → define Criteria (with AND/OR grouping) → configure Results Columns (reorder, custom label, sort, summary aggregation: Group/Count/Sum/Avg/Min/Max, formula expressions) → add Conditional Row Highlighting & Runtime Available Filters → Preview/Run live results → Save & Share with eligible Users/Roles → Export CSV or schedule recurring Email Delivery.
- **Product-Specific Truth:**
  1. **Permission-First Data Sources:** Only collections/subcollections mapped to `roleAccessMatrix` features the user can view appear in the Data Source picker. Franchisee users are automatically scoped to their own `franchisee` records.
  2. **Audience Access Intersection:** Sharing a report with Users or Roles validates that each selected recipient/role also has access to the report's base collection; ineligible recipients are clearly flagged/blocked with an explanation rather than silently failing.

## 3. Selected Direction & Visual Authority
- **Canvas & Palette:** MailPlus light sage green canvas (`#d0dfcd` / `bg-[#d0dfcd]`), crisp white (`#ffffff`) elevated cards/tables/drawers, Brand Navy (`#095c7b`) primary CTAs and active tabs, `#1A3D33` PageHeader typography, `tabular-nums` for all numeric/currency/count columns.
- **Structural Thesis (NetSuite Saved Search Ergonomics, Modernized):**
  - **View 1 — Saved Reports Library (`/report-builder`):** Segmented filter tabs (`All Accessible`, `My Reports`, `Shared With Me`, `Scheduled`) + searchable/filterable table of saved reports showing Title, Base Collection badge, Owner, Shared Audience count, Schedule status, Last Run, and quick actions (`Run`, `Edit`, `Duplicate`, `Delete`).
  - **View 2 — Builder & Live Results Workspace (`/report-builder/[reportId]` & `/report-builder/new`):**
    - Top sticky header bar with `<PageHeader />`, Report Title inline edit, Base Collection badge (locked once saved or warning on change), `Run Preview`, `Save`, `Save As`, and `Export CSV`.
    - **NetSuite-style 6-Tab Configuration Workbench** inside a crisp white card:
      1. **Criteria** (Standard AND/OR filter rows + Expression mode toggle, operator-aware value inputs, date presets like `This Month`, `Last 30 Days`, `Prior Month`).
      2. **Results** (Dual-pane or ordered table of selected fields: Reorder ↑/↓, Custom Label, Summary Type `None | Group | Count | Sum | Average | Min | Max`, Formula builder `CASE WHEN` / arithmetic / concat, Sort order & direction).
      3. **Highlighting** (Conditional row/cell rules: Condition + Row Background / Text Badge color from semantic MailPlus palette: Emerald, Amber, Rose, Navy, Slate).
      4. **Available Filters** (Select up to 6 fields to expose as runtime quick-filters above the Results table for report viewers).
      5. **Audience & Sharing** (Public vs. Private vs. Shared; searchable `MultiSelectCombobox` for **Roles** and **Users** — each option displays an eligibility check against the base collection's `featureId`, disabling/annotating ineligible roles/users with "No access to {Collection}").
      6. **Email Schedule** (Enable/Disable recurring delivery, Frequency `Daily | Weekly | Monthly`, Day/Time AEST, Recipients from eligible audience, Format `HTML Table Summary + CSV Attachment` or `CSV Only`, Subject & Intro Note).
    - **Live Results Preview Panel** below the configuration tabs (collapsible/expandable): renders Runtime Available Filters bar (with `ApplyFiltersButton`), summary KPI strip (Record Count / Grouped Rows / Execution Time), and sticky-header, horizontally-scrollable Data Table with conditional row highlighting and pagination.

## 4. Scope & Boundaries
- **In Scope:** Saved Reports Library, New/Edit Report Builder, Server-side Query & Aggregation Engine (`POST /api/report-builder/run`), Curated Collection Registry (top-level collections + `collectionGroup` subcollections), Audience Access Validation, CSV Export, Scheduled Email Cron (`/api/cron/run-scheduled-reports`).
- **Anti-Goals:** Arbitrary cross-collection SQL joins (Firestore does not support native multi-collection joins; support single collection/collectionGroup + optional pre-defined parent lookup enrichments like `companyName` on `invoices`), raw client-side full-collection dumps without query limits/pagination, modal-heavy configuration flows (keep Criteria/Results/Highlighting inline inside the tabbed workbench).

## 5. States & Ranges
- **Empty States:** First-run Library teaches "Create your first Saved Report" with 3 one-click starter templates (e.g., *Active Companies by Franchisee*, *Overdue Invoices*, *Open CS Requests*); Builder Results shows clear prompt "Configure Criteria & Columns, then click Run Preview".
- **Loading & Error:** Skeleton rows during query execution; inline validation banners for invalid formula syntax, missing required fields, or ineligible share targets; graceful truncation banner when server query hits safety cap (e.g., 2,000 raw docs before aggregation).
- **Accessibility:** Explicit `<Label htmlFor>` on all inputs, `focus-visible:ring-2 focus-visible:ring-[#095c7b]`, keyboard-accessible row reordering (↑/↓ buttons + drag handle), `150–250ms` state-only transitions.


## Direction contract
- **THESIS:** Replace cramped single-stack dropdown forms with a Guided 3-Step Saved Search Studio featuring a NetSuite-style Dual-Pane Field Shuttle (live-discovered fields on left, drag-and-drop/keyboard-ordered columns on right) and a KPI-backed Results Studio.
- **OWN-WORLD:** MailPlus sage green (`#d0dfcd`) page canvas, crisp white (`#ffffff`) elevated step cards, Brand Navy (`#095c7b`) active step indicators and primary CTAs, `#1A3D33` PageHeader typography, `tabular-nums` alignment on all financial/count metrics, and semantic Emerald/Amber/Rose row highlights.
- **STORY:** Users immediately see what data sources they can query, filter records in Step 1, shuttle any discovered field into ordered/aggregated columns in Step 2, and share/schedule/run with live KPI totals in Step 3.
- **FIRST VIEWPORT:** `<PageHeader />` with primary `Run Preview` and `Save Report` actions, followed by the 3-step studio bar and the active step's crisp white workbench card.
- **FORM:** Guided 3-Step Studio with Dual-Pane Field Shuttle (candidate 5 on the grounded list; `seed:1cde57028fff2de4`).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
