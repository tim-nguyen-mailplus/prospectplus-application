---
version: 1
slug: "ustomer-success-cs-requests-dashboard-tsx-b07c5ee8"
primary_target: "src/components/customer-success/cs-requests-dashboard.tsx"
related_targets: ["src/app/customer-success/requests/page.tsx"]
---

# Surface Brief: Customer Success Requests Queue

Scope: Operate surface (`src/components/customer-success/cs-requests-dashboard.tsx`, `src/app/customer-success/requests/page.tsx`).
Audience & Task: Customer Success team and Admins triaging, retaining, and processing incoming Service Change and Cancellation requests across client portals and account profiles.

## Direction contract

THESIS: A single unified white workspace shell with an integrated 5-metric summary strip and a consolidated 8-column sticky-action table replaces the stacked KPI cards, separate filter card, and 11-column horizontal-scroll table.

OWN-WORLD: MailPlus Australia Operate palette — `#d0dfcd` sage green page canvas, `#ffffff` unified workspace shell, `#f8fafc` tab & header bar, `#095c7b` navy primary actions and active tab/metric indicator, `#1A3D33` PageHeader typography, `tabular-nums` currency and dates.

STORY: CS operators land on the queue, immediately see Pending Action count and resolution rate in the top metric strip, filter or switch between Service Changes and Cancellations inside the unified shell, inspect financial exposure (MRR, 3M avg, unpaid invoices) and owner/contact in consolidated cells, and click Process without horizontal scrolling.

FIRST VIEWPORT: `<PageHeader title="Customer Success Requests" />` with Refresh Queue & Export CSV actions above a crisp 5-column interactive KPI strip, followed by one unified white workspace card: top Queue Tabs + count summary, integrated 4-field staged filter toolbar with Apply Filters, and an 8-column sortable table with sticky right-side Actions.

FORM: Unified Workspace Shell + Consolidated Table (position 4 of 7, dealt lead; seed:f6eefcd4a61539cd).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
