---
version: 1
slug: "src-app-admin-tickets-create-page-tsx"
primary_target: "src/app/admin/tickets/create/page.tsx"
related_targets: ["src/app/admin/tickets/create/components/ticket-form.tsx"]
---

# Create Ticket — Surface Brief

- **Mode:** Operate
- **Scope:** Whole surface (`/admin/tickets/create`)
- **Audience:** MailPlus Customer Service & Operations agents logging transit investigations and customer/receiver enquiries.
- **Core Job:** Enter a barcode or order number, verify live consignment telemetry and scan history, and submit a classified investigation ticket without losing context.
- **Constraints:** Mandatory `#d0dfcd` sage green canvas, crisp `#ffffff` elevated cards, `#095c7b` brand navy primary actions, Inter with `tabular-nums`, no eyebrows/kickers above headings, no thick colored top/left card borders, searchable dropdowns where applicable.

## Direction contract

- **THESIS:** A Triage Cockpit that turns consignment lookup into an instant live-telemetry banner above an asymmetric 7/5 intake-and-intelligence split, refusing the cramped 50/50 split and dead gray empty state of typical ticket forms.
- **OWN-WORLD:** MailPlus Australia Design System — `#d0dfcd` sage green canvas, `#ffffff` `rounded-2xl` cards with `border-slate-200/90` crisp 1px borders, `#095c7b` brand navy primary actions and active segments, `#10b981` emerald live status, `#f59e0b` amber correction/warning states, and `tabular-nums` for all barcodes, dates, and account numbers.
- **STORY:** The agent scans or pastes a consignment ID, immediately sees live status, company account, and franchisee run in the top telemetry strip, cross-references receiver details and scan timestamps in the right 5-column dossier, and submits a cleanly classified ticket from the left 7-column intake card.
- **FIRST VIEWPORT:** Inline Back to Tickets link above a clean `Create Ticket` heading; full-width Shipment Lookup & Telemetry Bar directly below; 12-column asymmetric split (`lg:col-span-7` Case & Enquirer Details card with searchable Enquiry Type combobox, segmented Priority/Raised-By controls, Source, Assigned User, Follow-up Date, Enquirer row, Description, Attachments, and Submit footer; `lg:col-span-5` tabbed Shipment Intelligence panel for Receiver, Lodgement, Scan History, and Contacts).
- **FORM:** Triage Cockpit (Index 4 of 7, `seed:5ce8220ea209d347`).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
