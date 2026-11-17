---
version: 1
slug: "mmission-franchisee-commission-client-tsx-6d773930"
primary_target: "src/components/franchisee-commission/franchisee-commission-client.tsx"
related_targets: ["src/components/franchisee-commission/payout-cockpit-hero.tsx","src/components/franchisee-commission/commission-kpi-cards.tsx"]
---

# Surface Brief: Franchisee Commission Portal

- **Scope & Mode:** `operate` — Cash-first payout cockpit for Franchisee Owners and National Finance Cockpit for Admin/Finance staff.
- **Audience & Job:** Franchisee owners checking what has cleared to their bank, what is awaiting customer payment, and which overdue customer invoices or bill credits are holding up their payout; Finance Directors managing national splits, clearance velocity, and territory rankings.
- **Constraints:** MailPlus Design System (`#d0dfcd` sage green page canvas, `#ffffff` crisp white cards, `#095c7b` brand navy, `#10b981` emerald, `#f59e0b` amber, Inter with `tabular-nums`). Preserve Ex/Inc GST toggle, CSV statement export, All-Time Outstanding balance, Credit Memos/Clawbacks, Customer Payment Status, and Admin Network League & Simulator.

## Direction contract

- **THESIS:** Replace the generic stacked-card admin dashboard with a Cash-First Payout Cockpit + Blocker Rail that answers "What's cleared, what's awaiting customer payment, and what's holding up my payout?" in the first 5 seconds.
- **OWN-WORLD:** MailPlus Australia financial operations: `#d0dfcd` sage green ground, crisp white `#ffffff` elevated surfaces with subtle `1px` `#e2e8f0` borders, `#095c7b` navy primary actions, `#10b981` emerald for cleared cash, `#f59e0b` amber for awaiting/overdue holdbacks, and `tabular-nums` alignment on all currency and invoice counts.
- **STORY:** A franchisee owner opens the page, immediately sees their cleared vs. awaiting cash position and all-time remaining balance on the left, sees the exact top overdue customer invoices and bill credits holding up their payout on the right, and can click straight into the filtered unpaid/overdue bills or export their CSV statement.
- **FIRST VIEWPORT:** Compact command header (territory badge, quick period/GST/export controls, and Admin Simulator trigger when applicable) -> 2-zone Cash-First Hero (Left: Cleared & Disbursed vs. Awaiting Customer Pay + All-Time Remaining + settlement progress bar + one-click "View Unpaid Bills"; Right: "Payout Blockers & Adjustments" showing top overdue customer invoices holding up commission and active bill credits, or an "All Clear" state) -> 4-metric KPI strip -> Segmented tab workspace (`Overview & Settlement`, `Itemized Invoices & Bills`, `Credit Memos & Bill Credits`, and `Franchise Network League` for Admin).
- **FORM:** Cash-First Payout Cockpit + Blocker Rail (candidate 6 of 7, `seed:562b6523702ca57f`).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
