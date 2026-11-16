---
version: 1
slug: "admin-dashboard-executive-dashboard-client-tsx"
primary_target: "src/components/executive-dashboard-client.tsx"
related_targets:
  - "src/app/admin/dashboard/page.tsx"
  - "src/components/scans/scans-reporting-client.tsx"
---

# Executive Dashboard Surface Brief

## Scope & Mode
- Target: `src/components/executive-dashboard-client.tsx`
- Mode: Operate

## Audience & Job
- Audience: Executive Leadership, Finance Directors, and Franchise Operations Managers at MailPlus Australia.
- Job: Review the current month's reconciled financial situation (Invoices, Credit Memos, Franchisee Bills, Bill Credits, Net Retained Margin), current-month leads across all statuses, customers signed, customers cancelled, and daily scan volume/product-type trends in one scannable command view.

## Constraints & Principles
- Mandatory Light Green Canvas Background: `#d0dfcd` (`bg-[#d0dfcd]`).
- Elevated crisp white cards (`#ffffff` / `bg-white`) with `rounded-2xl` and `border-slate-200/90`.
- Brand Navy (`#095c7b`), Emerald Profit (`#10b981`), Amber Commission (`#f59e0b`), and `tabular-nums` for all numeric figures.
- Strict Content Fence: Display ONLY Financial Situation, Current Month Leads & Statuses, Customers Signed, Customers Cancelled, and the two Scan Reporting timeline charts (`Scans per Day`, `Product Types per Day`).
- No prohibited copy ("CEO", "Bank") and no kickers/eyebrows above headings.

## Direction contract

### THESIS
Refuse the sprawling multi-report aggregation page of embedded dialer/AM/field widgets. Own a precision Operate-mode Executive Overview where current-month accounting reconciliation (Invoices − Credit Memos vs. Franchisee Bills − Bill Credits) sits directly alongside current-month lead status velocity, customer sign/cancellation movement, and daily scan volume.

### OWN-WORLD
MailPlus light sage green canvas (`#d0dfcd`), crisp white `rounded-2xl` cards (`#ffffff`) with subtle slate borders (`border-slate-200/90`), Brand Navy (`#095c7b`) primary accents, Emerald (`#10b981`) retained margin & signed indicators, Amber (`#f59e0b`) franchisee payout indicators, Rose (`#e11d48`) credit/cancellation indicators, and `tabular-nums` lining numerals.

### STORY
Within seconds of landing, leadership sees the current month's net customer revenue, lead volume, signed customers, and cancelled customers, then drills into the exact reconciliation of Invoices, Credit Memos, Franchisee Bills, and Bill Credits, inspects every lead status for the month, and checks daily scan volume and product mix.

### FIRST VIEWPORT
Top command bar with `Executive Dashboard` heading, current-month subtitle, Ex GST / Inc GST segmented toggle, and Refresh button. Immediately below: 4-column headline strip (Net Customer Revenue, Current Month Leads, Customers Signed, Customers Cancelled + Net Movement). Below that: Financial Situation reconciliation ledger card, followed by Current Month Leads by Status (chart + status×channel table) and Scan Reporting (`Scans per Day` and `Product Types per Day`).

### FORM
Operate-mode Executive Overview inside the established MailPlus Australia Design System (`DESIGN.md`), code-led.

### FINISH
unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
