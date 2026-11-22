# Phase 64 Research: Sylva CRM Pipeline Inspection & ProspectPlus Adaptation

**Target Inspected (via REA `capture_browser_scenario`):**
- `https://demo.codeandchill.store/sylva/pipeline/board`
- `https://demo.codeandchill.store/sylva/pipeline/list`
- `https://demo.codeandchill.store/sylva/pipeline/forecast`

**Viewport:** `1440×900` (headless Chrome via REA)

---

## 1. Sylva CRM Pipeline Architecture (Observed)

### A. Header & Summary Strip
- **Title:** Large editorial heading (`Pipeline`) with subtle accent underline.
- **Inline Metric Summary:** Single-line summary directly beneath the title:
  `13 open deals · kr 2.13M · weighted kr 898K`
- **Primary Action:** Right-aligned pill CTA (`+ New deal`).

### B. Top-Level View Switcher (3 Modes)
Segmented pill switcher directly below the header:
1. **Board** — Interactive Kanban stage columns with drag-and-drop & keyboard (`←` / `→`) card movement.
2. **All deals** — Clean sortable table with stage filter pills (`All`, `Lead`, `Qualified`, `Proposal`, `Negotiation`, `Won`, `Lost`) and columns: `Deal`, `Company`, `Owner`, `Stage`, `Value`, `Close`.
3. **Forecast** — 4-month (`Nov`–`Feb`) weighted forecast breakdown:
   - Scenario toggle (`Commit` / `Likely` / `Best case`) with definitions (`Commit = in negotiation · Likely = weighted by stage · Best = everything open`).
   - Headline 4-month total (`kr 1.60M likely across four months`).
   - 4 nested-bar month cards showing `Commit`, `Likely`, and `Best case` side-by-side.
   - 4-column deal breakdown below (`Nov`, `Dec`, `Jan`, `Feb`) listing deals with stage probability % and target close date.

### C. Unified Filter & Owner Bar
- **Search Input:** `Filter deals or companies`
- **Quick Owner Filter:** Pill bar (`Everyone` + circular owner avatars for 1-click rep filtering)
- **Board Micro-Hint:** `Drag a card to another stage, or focus it and press ← →.`

### D. Kanban Board Anatomy
- **5 Columns:** `Lead`, `Qualified`, `Proposal`, `Negotiation`, `Won`
- **Column Header:** Colored status dot + Stage Name + Count pill (left) and Stage Total Value (right, tabular-nums).
- **Deal Card (4 data points, high signal-to-noise):**
  1. Deal / Opportunity Title (top-left) + MRR/Value (top-right, bold)
  2. Company Name (muted subtitle)
  3. Owner Avatar (bottom-left) + Target/Follow-up Date with calendar icon (bottom-right)
- **Won Column Treatment:** Subtle green-tinted column surface to visually separate closed-won deals.

---

## 2. Adaptation Strategy for ProspectPlus AM Pipeline

### What to Adopt
1. **3-Mode Top View Switcher (`Board` | `All Leads` | `Forecast`)** — Replaces/organizes the current fragmented `Queue / List / Groups / Grid` + 12 horizontal tabs into a clean, Sylva-inspired 3-mode hierarchy while **retaining** AM's essential daily-action workflows (`Today's Focus: Appointments / Tasks / Stale` and `Queue` mode as a quick sub-toggle or dedicated `Focus` pill).
2. **Inline Pipeline Summary in Header** — `X open leads · $Y/mo MRR · $Z/mo weighted` computed via `calculateMonthlyValue` and `AM_STAGE_PROBABILITIES` (reusing `src/lib/account-manager/am-overview-metrics.ts`).
3. **Kanban Board with Drag-and-Drop + Keyboard Move (`←` / `→`)** — Columns mapped to ProspectPlus AM stages:
   - `Appointment Booked` (incl. `New` / `Priority Lead` / `In Progress`)
   - `Quote Sent`
   - `Trialing` (`Trialing ShipMate`, `Trialing LocalMile`, `Free Trial`, `Product Pending`, `LocalMile Pending`)
   - `Signed` (green-tinted column)
   *(Cancellation-requested / Save Stage leads remain excluded from the AM Pipeline board, matching Phase 61.)*
4. **Compact, High-Signal Deal Cards** — Company name, primary contact, MRR badge (`$/mo` + weekly parcels), AM initials/avatar, next appointment/task date, and quick action icons (Call, Email, Notes) on hover/focus.
5. **All Leads Table + Stage Filter Pills** — Clean sortable table with stage filter pills (`All`, `Appointments`, `Tasks`, `Stale 14d+`, `Quote Sent`, `Trialing`, `Signed`) + existing `SearchableSelect` filters (Franchisee, Campaign, Origin, Date).
6. **4-Month Forecast View** — `Commit` (Trialing/Quote Accepted) / `Likely` (Stage-weighted MRR) / `Best case` (All Open MRR) across the next 4 months using `expectedCloseDate` / `trialEndDate` / `followUpDate`.

### What to Preserve (Non-Negotiable ProspectPlus Rules)
- **Theme & Colors (`.agents/AGENTS.md`):**
  - Page canvas: `#d0dfcd` (`bg-[#d0dfcd]` / `bg-background`) — **never** dark glass or off-white.
  - Cards & surfaces: crisp `#ffffff` (`bg-white`), `#1A3D33` ink, `#095C7B` primary teal, `#EAF044` yellow accent, `Fraunces` headings + `Inter` body.
- **Alphabetical & Searchable Dropdowns:** All Franchisee, AM, and filter dropdowns use `SearchableSelect` sorted alphabetically (`localeCompare(..., { numeric: true })`).
- **Existing AM Workflows:** Admin AM switcher, `Transferred Origins` strip (collapsible/compact), `StatusOutcomeGuideButton`, `AmQueueView`, `EmailDialog`, `NotesDialog`, and `openLead` (`/leads/${id}?from=am-pipeline`).
