# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Finance Directors, Franchise Operations Managers, and Executive Leadership at MailPlus Australia reviewing network billing, monthly invoices, franchise territory splits, customer account expansions, and operational daily revenue velocity.

## Product Purpose

MailPlus Financial Management Reporting provides an end-to-end, multi-dimensional view of national logistics revenue, franchisee payouts, franchisor retained margins, and customer billing dynamics across Australia. It transforms raw monthly billing data into actionable intelligence with state public holiday-adjusted working day run-rates, comparative trend movement (MoM, QoQ, YoY), and service/fuel surcharge analytics.

## Positioning

Unlike conventional accounting packages or static billing snapshots, MailPlus Financial Reporting bridges operational logistics reality with executive financial controls: calculating true working-day daily revenue velocity adjusted for state-specific gazetted public holidays across all Australian states and territories, modeling franchisee commission splits against franchisor margins, and supporting both Inc-GST and Ex-GST financial analysis.

## Operating Context

- Used in monthly financial close, franchisee performance reviews, territory audits, and executive strategy sessions.
- Ingestion of complete customer invoice datasets from batch billing runs across express freight, courier runs, Secure Cash, Neopost meters, and Iron Mountain archive storage.
- Interactive filtering across billing months, Australian states/territories (NSW, VIC, QLD, WA, SA, TAS, ACT, NT), multi-franchisee networks, customer accounts, and service categories.

## Capabilities and Constraints

- **Mandatory Brand Palette**: Page canvas background is strictly MailPlus light sage green (`#d0dfcd` / `bg-[#d0dfcd]`, HSL `111 20% 84%`), never off-white or slate. Elevated containers, cards, tables, and dialogs are crisp white (`#ffffff` / `bg-white`).
- **Brand Navy Blue**: `#095c7b` used for primary actions, active filters, and authoritative accents.
- **Copy Restrictions**: Prohibited from using explicit phrases like "CEO" or "Bank"; language must be humanized, professional, and grounded in executive financial stewardship.
- **Working-Day Allocation**: Daily revenue must be calculated over actual business working days in that billing month per state, excluding gazetted Australian public holidays (e.g. Labour Day, King's Birthday, Melbourne Cup Day), never clustered on raw invoice creation dates.
- **Financial Controls**: Real-time switching between Ex GST and Inc GST, fuel surcharge isolation for service invoices, and MoM/QoQ/YoY variance calculations with bps margin tracking.

## Brand Commitments

- **Brand**: MailPlus Australia ("Business logistics, made simple.")
- **Colors**: Canvas Sage Green (`#d0dfcd`), Brand Navy (`#095c7b`), Emerald Retention Accent (`#10b981`), Amber Warning (`#f59e0b`), Crisp White (`#ffffff`).
- **Typography**: Clean modern sans-serif with tabular lining numbers (`tabular-nums`) for currency and decimal alignment.

## Evidence on Hand

- Real invoice datasets across Australian states (NSW, VIC, QLD, WA, SA, TAS, ACT, NT) and franchisee network.
- Working-day and state gazetted holiday engine (`src/lib/australian-state-holidays.ts`, `src/lib/financial-reporting-helper.ts`).
- Comprehensive unit test suite in `src/app/api/financial-reporting/route.test.ts`.

## Product Principles

1. **Precision & Trust**: Mathematical accuracy is paramount; ledger sums, working-day averages, and margin splits reconcile to the cent.
2. **Operational Relevance**: Reflect Australian business logistics reality, state public holiday calendars, and franchise economic models.
3. **Clarity Over Clutter**: Generous whitespace, scannable KPIs, purposeful color roles, and responsive tabular views that eliminate cognitive fatigue.
