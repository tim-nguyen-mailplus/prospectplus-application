---
name: MailPlus Australia Design System
description: Executive Logistics Financial Reporting & Operations Design System
colors:
  page-bg: "#d0dfcd"
  card-bg: "#ffffff"
  primary: "#095c7b"
  primary-hover: "#07475f"
  emerald-profit: "#10b981"
  emerald-profit-bg: "#ecfdf5"
  amber-commission: "#f59e0b"
  amber-commission-bg: "#fffbeb"
  slate-900: "#0f172a"
  slate-800: "#1e293b"
  slate-700: "#334155"
  slate-muted: "#64748b"
  slate-border: "#e2e8f0"
typography:
  display:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "2rem"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  caption:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
  micro:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0em"
  compact:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "10px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.02em"
  tabular:
    fontFamily: "Inter, system-ui, -apple-system, monospace"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.01em"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  "2xl": "20px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  card:
    backgroundColor: "{colors.card-bg}"
    rounded: "{rounded.2xl}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.card-bg}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
---

## Overview

The MailPlus Financial Reporting Design System provides an executive-grade operational environment for Australian franchise logistics. It balances high-density transactional ledgers with clear executive telemetry, working-day run-rate gauges, state public holiday tracking, and multi-dimensional margin economics.

## Colors

- **Canvas Background (`#d0dfcd`)**: The MailPlus brand light sage green. Mandatory for all page-level backgrounds and application wrappers. Never use off-white or light slate as the outer canvas.
- **Card & Table Elevated Background (`#ffffff`)**: Crisp white containers with subtle slate borders (`#e2e8f0` / `border-slate-200/90`) to provide high visual contrast and structural hierarchy over the sage green canvas.
- **Primary Navy Blue (`#095c7b`)**: Authoritative brand color used for active filters, primary buttons, major KPI values, and primary chart series.
- **Emerald Profit (`#10b981`)**: Used for franchisor retained net margin, favorable period movement (+bps), and working day status badges.
- **Amber Commission (`#f59e0b`)**: Used for franchisee operator payout shares, commission bills, and state public holiday badges.
- **Muted Slate (`#64748b`)**: Secondary guidance, column labels, table headers, and axis tick labels.

## Typography

- **Font Family**: Clean sans-serif (`Inter`, system-ui, -apple-system).
- **Tabular Figures**: All currency, percentage, decimal, count, and date values must use `tabular-nums` to guarantee vertical column alignment across rows and cards.
- **Headings**: Semantically structured without artificial kickers or eyebrows. Headings speak directly with appropriate font-weight (`font-extrabold` / `font-bold`) and tracking (`tracking-tight`).

## Layout

- **Executive Telemetry Strip**: Top-level 4 KPI cards presenting national invoiced gross revenue, franchisee commission payouts, net franchisor retained margin, and state holiday-adjusted working-day daily run-rate.
- **Operational Cockpit Matrix**: Dual-column analytical panels combining revenue distribution waterfalls with working-day velocity calendars.
- **Interactive Ledgers**: High-density, sortable, paginated tables with sticky headers and search filters for customer accounts and franchisee operators.
- **Spacing**: Generous 24px–32px vertical separation between major logical sections, with tight 8px–12px grouping within metric cards.

## Elevation & Depth

- **Shadows**: Soft, multi-layered ambient shadows (`shadow-sm` transitioning to `shadow-md` on hover) with zero hard offsets.
- **Borders**: Crisp 1px borders (`border-slate-200/90`) defining card and table boundaries against the sage green background.

## Shapes

- **Card Containers**: Modern `rounded-2xl` for elevated panels and cards.
- **Interactive Controls**: `rounded-xl` for segmented switches, dropdown selects, and input boxes.

## Page Loading State (Finalized Standard)

- **Page-Level Loading (`FullScreenLoader` / `UnifiedLoaderCard`):** All initial page loads, route transitions, and auth/permission gates must render the unified white loading card (`@/components/ui/loader`) centered on the `#d0dfcd` sage green canvas.
- **Honest Progress & Anti-Flash:** Indeterminate loads use a smooth `#095c7b` progress sweep and live elapsed timer with a `150ms` anti-flash delay; never fabricate percentages or ETAs.
- **Non-Blocking Navigation:** Authenticated page loaders default to content-area inline mode (`min-h-[calc(100vh-4rem)]`) so the sidebar remains clickable.
- **In-Page Partial Updates:** Localized `<Skeleton>` rows are reserved strictly for already-mounted tables/widgets during filter or pagination refreshes.
- **Badges & Chips**: `rounded-full` or `rounded-md` with subtle border contrast.

## Components

- **Segmented Control Toggles**: Tactile, segmented switches for `Ex GST` vs `Inc GST` and `With Fuel` vs `Without Fuel (Base)`.
- **Compact Multi-Select**: Badged dropdown filter with search for Australian States and Franchisee Operators.
- **Financial Tooltips**: Custom card tooltips with tabular numbers and colored indicator dots.

## Do's and Don'ts

### Do
- Always use `#d0dfcd` for page and viewport canvas backgrounds.
- Always use `#ffffff` for elevated cards, tables, and dialogs.
- Always format currency with `tabular-nums` and two decimal places (`$X,XXX.XX`).
- Calculate daily revenue by dividing invoice totals across actual state business working days (excluding statutory gazetted holidays).

### Don't
- Never use off-white (`#FFFDF6`), light gray (`bg-gray-50`), or slate (`bg-slate-50`) as the outer page background.
- Never place kickers or eyebrows above headings.
- Never use colored top 1px stripes or colored borders above 1px on cards.
- Never mention "CEO" or "Bank" specifically; use humanized executive logistics stewardship language.
