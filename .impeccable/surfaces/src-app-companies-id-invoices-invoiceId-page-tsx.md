---
version: 1
slug: "src-app-companies-id-invoices-invoiceId-page-tsx"
primary_target: "src/app/companies/[id]/invoices/[invoiceId]/page.tsx"
related_targets:
  - "src/components/invoices/invoice-record-client.tsx"
  - "src/components/invoices/invoice-activity-panel.tsx"
  - "src/components/company-profile.tsx"
  - "src/components/lead-profile.tsx"
---

# Invoice Record Page — Surface Brief

- **Mode:** Operate
- **Scope:** Whole surface (`/companies/[id]/invoices/[invoiceId]`)
- **Audience:** MailPlus Finance Directors, Finance Managers, Accounts, Debt Management, and Franchisees reviewing, printing, crediting, and auditing individual customer invoices.
- **Core Job:** Inspect a single invoice's financial vitals at a glance, review or print the Tax Invoice, issue Credit Memos (for Finance / Debt Management / Admin / Superadmin), and audit **who** changed **what** and **when** (via App UI or API) in a dedicated full-width Activity & Audit Log tab that scales cleanly to hundreds of events.
- **Constraints:** Mandatory `#d0dfcd` sage green canvas, crisp `#ffffff` elevated cards with `border-slate-200/90` 1px borders, `#095c7b` brand navy primary actions and active segments, `<PageHeader />` (`@/components/ui/page-header`), Inter with `tabular-nums` for all currency/dates/IDs, no eyebrows/kickers above headings, no thick colored top/left card borders, no delete functionality, Mark Paid hidden, Credit Memo restricted to Debt Management / Admin / Superadmin / Finance / Finance Manager, clean `@media print` isolation for Tax Invoice printing.

## Direction Contract

- **THESIS:** A Finance-Grade Tabbed Invoice Workbench — full-width Financial Telemetry Strip above clean top-level tabs (`Tax Invoice & Line Items`, `Activity & Audit Log`, `Credits & Linked Bill`) so neither the Tax Invoice nor a 100-event audit trail is ever squeezed into a narrow sidebar.
- **OWN-WORLD:** MailPlus Australia Design System — `#d0dfcd` sage green canvas, `#ffffff` `rounded-2xl` cards with `border-slate-200/90` crisp 1px borders, `#095c7b` brand navy primary actions, `#10b981` emerald for Paid/Settled states, `#f59e0b` amber for Open/Pending states, `#f43f5e` rose for Overdue/Voided states, and `tabular-nums` lining numerals on every dollar figure, rate, quantity, and timestamp.
- **STORY:** Finance opens an invoice from a customer profile, immediately reads Invoice Date, Due Date, Terms, Total Inc GST, Paid/Credited, Balance Due, and NetSuite Sync in the telemetry strip, reviews/prints the full-width Tax Invoice (or edits it inline when unlocked and authorized), issues a Credit Memo if needed, and switches to the full-width **Activity & Audit Log** tab to search and filter every field/line-item diff, author, source (`App UI` / `API` / `Bulk Import` / `System Sync`), and timestamp.
- **FIRST VIEWPORT:** Inline `← Back to {Company Name}` link above `<PageHeader />` (`Invoice #{invoiceNumber}` with status/lock badges and actions: Edit Invoice [when unlocked & authorized], Print / PDF, Credit Memo [Debt Management / Admin / Superadmin / Finance / Finance Manager], NetSuite); full-width Financial Telemetry Strip; segmented tab bar (`Tax Invoice & Line Items` | `Activity & Audit Log (N)` | `Credits & Linked Bill (N)`) above a full-width elevated white document card.
- **FORM:** Full-Width Tabbed Finance Workbench.
- **FINISH:** Verify with `npm run typecheck` and `impeccable detect --json`.
