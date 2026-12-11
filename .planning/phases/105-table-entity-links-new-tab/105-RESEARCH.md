# Phase 105 Research: Universal New-Tab Entity Links Across All Tables

## Objective
Ensure that across **all tables on all pages** in the application:
1. Clicking any **Company name** opens `/companies/[id]` in a **new tab** (`target="_blank" rel="noopener noreferrer"`).
2. Clicking any **Lead name** opens `/leads/[id]` (or `/lpo-leads/[id]` for LPO leads) in a **new tab** (`target="_blank" rel="noopener noreferrer"`).
3. Clicking any **Invoice** opens `/companies/[companyId]/invoices/[invoiceId]` in a **new tab** (`target="_blank" rel="noopener noreferrer"`).

## Codebase Audit Summary (181+ Table Files Inspected)

### Canonical Target Routes
- **Company Profile:** `/companies/${companyId}` (`src/app/companies/[id]/page.tsx`)
- **Lead Profile:** `/leads/${leadId}` (`src/app/leads/[id]/page.tsx`)
- **LPO Lead Profile:** `/lpo-leads/${lpoLeadId}` (`src/app/lpo-leads/[id]/page.tsx`)
- **Invoice Record Page:** `/companies/${companyId}/invoices/${invoiceId}` (`src/app/companies/[id]/invoices/[invoiceId]/page.tsx`)

### Key Findings & Anti-Patterns Discovered
1. **Same-tab `<Link>` or `router.push`:** ~30+ tables use `<Link href="...">` or `router.push(...)` without `target="_blank"`.
2. **Plain text entity cells:** ~25+ tables render `companyName`, `leadName`, or `invoiceNumber` as plain text `<span>`/`<div>`/`<TableCell>` even when `id` / `companyId` / `invoiceId` is present in the row object (sometimes with a separate `View` button, sometimes with no link at all).
3. **Wrong target route (`/leads/` for signed companies):**
   - `src/components/invoices/invoices-workbench-client.tsx` (`href={/leads/${inv.companyId}}`)
   - `src/components/debt-management/debt-overview-dashboard.tsx` (`href={/leads/${inv.companyId}}`)
   - `src/components/executive-dashboard-client.tsx` (Signed Customers modal `href={/leads/${cust.id}}`)
   - `src/components/approvals/approvals-center-client.tsx` (`href={/leads/${req.companyId}}`)
   - `src/components/invoices/missing-fuel-surcharge-client.tsx` (Invoice number links to `/companies/${inv.companyId}` instead of `/companies/${inv.companyId}/invoices/${inv.invoiceId}`)
4. **Invoice click opens modal instead of Invoice Page:**
   - `src/app/signed-customers/page.tsx` (`renderLastInvoiceCell` opens `isInvoiceModalOpen`)
   - `src/components/admin/customer-invoicing-client.tsx` (`monthInvoice`, `firstMpInv`, `lastInvoice` open `InvoiceDetailsDialog`)
   - `src/components/admin/franchisee-invoicing-client.tsx` (plain text `#${docId}` + `View Details` opens `InvoiceDetailsDialog`)
   - `src/components/debt-management/debt-action-workbench.tsx` (Overdue invoices open `InvoiceDetailsDialog`; Previous invoices are plain text)
   - `src/components/franchisee-home-client.tsx` (`invDocId` is plain text; View button opens `InvoiceDetailsDialog`)
   - `src/components/multi-site-manager.tsx` (Latest Invoice opens `InvoiceDetailsDialog`)
5. **Interactive Row Conflicts (`onClick` on `<TableRow>` / `<tr>`):**
   - `src/app/admin/mass-link-customers/mass-link-customers-client.tsx` (row click toggles selection checkbox)
   - `src/components/debt-management/debt-management-dashboard.tsx` (company click opens action drawer; invoice click copies to clipboard)
   - `src/components/accounts-enquiries/accounts-enquiries-dashboard.tsx` (row click opens enquiry drawer)
   - Any new-tab link inside an interactive row MUST call `e.stopPropagation()` so it opens the new tab without triggering row selection/drawers.
6. **UI/UX Pro Max (`ui-ux-pro-max`) Improvements:**
   - Centralize into a shared `<EntityNewTabLink />` component (`src/components/ui/entity-link.tsx`) for consistent visual affordance, hover `ArrowUpRight` / `ExternalLink` micro-indicator, `focus-visible` ring (`#095c7b`), `sr-only` "(opens in new tab)", and `truncate` handling.
   - Preserve secondary actions cleanly (e.g. add a dedicated small Copy button next to the invoice link in `debt-management-dashboard.tsx` instead of hijacking the invoice click).
