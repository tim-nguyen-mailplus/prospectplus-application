---
version: 1
slug: "src-components-admin-partner-locations-client-tsx"
primary_target: "src/components/admin/partner-locations-client.tsx"
related_targets: ["src/app/admin/partner-locations/page.tsx"]
---

# Surface Brief: Partner Locations Directory

Scope: Operate surface (`src/components/admin/partner-locations-client.tsx`, `src/app/admin/partner-locations/page.tsx`).
Audience & Task: Superadmin managing national partner lodgement and collection points (AusPost, Banks, Depots, Hubs, Toll) with fast type switching, state/text filtering, CSV import/export, and location CRUD.

## Direction contract

THESIS: Partner-type workspace tabs own the top of a single unified white directory shell, eliminating separate metric cards and redundant filter dropdowns.

OWN-WORLD: MailPlus Australia Operate palette — `#d0dfcd` sage green page canvas, `#ffffff` unified workspace shell, `#f8fafc` tab bar, `#095c7b` navy primary actions and active tab indicator, `#1A3D33` PageHeader typography, `tabular-nums` counts and postcodes.

STORY: Operators land directly in the national directory, see network counts by partner category in the top workspace tabs, switch categories in one click or narrow by search and Australian state, and edit/create/delete locations without leaving context.

FIRST VIEWPORT: `<PageHeader title="Partner Locations Directory" />` with action buttons (`Refresh`, `Export CSV`, `Bulk CSV Import`, `Add Partner Location`) above one unified white workspace card: top horizontal category tabs with live count pills (`All Locations`, `AusPost & LPO`, `Bank Locations`, `Depots & Hubs`, `Toll & Other`), integrated filter toolbar (`Search Directory`, searchable `State / Territory`, `Apply Filters` / `Reset`), and a 7-column sortable table (omitting Site Access Code).

FORM: Type-Segmented Workspace Shell (position 3 of 7, dealt lead; seed:e8c8830973719234).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
