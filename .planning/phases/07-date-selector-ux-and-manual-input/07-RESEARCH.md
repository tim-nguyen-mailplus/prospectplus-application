# Phase 07: Unified Date Selector & Manual Date Input Overhaul — Research & UX Architecture

## 1. Executive Summary & Problem Diagnosis

Across the MailPlus Outbound Leads CRM, date selection is one of the most frequent operational interactions. Franchisees, Sales Representatives, Account Managers, Debt Collectors, and Executive Leadership constantly filter data by date ranges (e.g. "Last Month", "This Quarter", custom billing cycles) and set critical operational dates (e.g. Next Callback Date, Customer Promise-to-Pay Date, Service Commencement Date, Franchisee Leave Windows).

However, date handling across the application has become fragmented, visually defective, and ergonomically frustrating:

### A. Root Cause of the Visual Bug in the User's Screenshot
In the user's uploaded screenshot of the **Date Window** filter (`src/components/sales-snapshot-client.tsx`):
1. **Day Number Clipping (`:0` instead of `30`)**:
   - In [`src/components/ui/calendar.tsx`](file:///Users/ankithravindran/Development/Antigravity/prospectplus-application/src/components/ui/calendar.tsx#L89-L92):
     ```tsx
     range_end: cn(
       "relative isolate z-0 rounded-r-md bg-muted after:absolute after:inset-y-0 after:left-0 after:w-4 after:bg-muted",
       defaultClassNames.range_end
     ),
     ```
   - The `after:absolute after:left-0 after:w-4 after:bg-muted` overlay spans across the left 16px of the button cell without placing the text on a higher z-index (`z-10`). Consequently, the opaque background literally covers the numeral **"3"** in **"30"**, rendering it as **`:0`**!
2. **Aggressive "Today" Highlighting**:
   - Line 93–96 of `calendar.tsx`:
     ```tsx
     today: cn("rounded-md bg-[#eaf143] text-[#095c7b] font-extrabold", defaultClassNames.today)
     ```
   - When a user selects a date range containing today (or adjacent to today), the bright yellow solid block (`#eaf143`) completely overwhelms the active selection and clashes with the range band.
3. **No Direct Manual Keyboard Input**:
   - Users must repeatedly click chevron buttons (`<` and `>`) to navigate between months. To select a date six months ago or two years forward, users must click dozens of times with no ability to simply type the date.
4. **Fragmented Implementations Across 35+ Files**:
   - There is no reusable `DatePicker` or `DateRangePicker` in `src/components/ui/`.
   - Approximately 20 pages duplicate 40+ lines of `Popover + Button + Calendar` JSX.
   - Another 15+ pages fallback to raw browser `<input type="date">`, which ignores the MailPlus design tokens, behaves inconsistently across browsers (Safari vs Chrome vs Edge), and provides no preset ranges.

---

## 2. Design System Alignment (`ui-styling` & `ui-ux-pro-max`)

### A. Brand Tokens & Theme Palette
In strict adherence to the project rules and MailPlus visual identity:
- **Primary Brand Navy / Deep Teal**: `#095c7b` — used for selected dates, range boundary caps, focus rings, and primary action buttons.
- **Brand Accent Yellow**: `#eaf143` — used as a subtle, elegant accent indicator (e.g. a small indicator dot under "Today", or a subtle ring when "Today" is active, rather than an abrasive solid background).
- **Soft Range Band**: `#095c7b]/10` or `#e8f1f5` — a high-contrast, soft tint for intermediate dates in a range with crisp `#095c7b` text.
- **Page Canvas**: MailPlus light sage green (`#d0dfcd` / `bg-[#d0dfcd]`).
- **Elevated Surfaces**: Crisp white (`#ffffff` / `bg-white`) for popovers, inputs, dropdown menus, and trigger buttons with subtle borders (`border-slate-200/80` or `border-[#095c7b]/20`) and soft shadows (`shadow-lg`).

### B. Typography & Micro-Interactions
- Days of week headers (`Su`, `Mo`, `Tu`, `We`, `Th`, `Fr`, `Sa`): `text-[11px] font-semibold text-slate-400 uppercase tracking-wider`.
- Calendar numbers: `text-sm font-medium tabular-nums`.
- Month & Year header: interactive dropdown selects or steppers allowing users to jump directly to any month or year between 2018 and 2035 with a single click.

---

## 3. Manual Date Typing Architecture & Ergonomics

### A. Australian Standard Date Format (`DD/MM/YYYY`)
In Australia, the standard business date format is `DD/MM/YYYY`. However, users also frequently copy/paste or type ISO dates (`YYYY-MM-DD`) or shorthand formats (`12/11/26` or `12-11-2026`).

### B. Dual-Mode Input Ergonomics
The new date components must support **two seamless input modalities**:

```
┌────────────────────────────────────────────────────────────────────────┐
│  MODE 1: Direct Inline Manual Typing                                    │
│  [ 📅 12/11/2026                 ]  <-- User can type directly in box  │
│                                                                        │
│  MODE 2: Popover with Manual Inputs + Preset Chips + Calendar Grid     │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ Presets: [Today] [Yesterday] [Last 7D] [This Month] [Last Month] │  │
│  ├─────────────────────────────────┬────────────────────────────────┤  │
│  │ Manual Inputs:                  │ Interactive Month/Year Jump    │  │
│  │ From: [ 01/11/2026 ]            │ [ November ▾ ]  [ 2026 ▾ ]     │  │
│  │ To:   [ 30/11/2026 ]            │ Su Mo Tu We Th Fr Sa           │  │
│  │                                 │  1  2  3  4  5  6  7           │  │
│  │ [ Clear ]              [ Apply ]│ ... 29 30                      │  │
│  └─────────────────────────────────┴────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

### C. Forgiving Date Parser Algorithm
The manual input must accept user typing with forgiving parsing:
1. **Standard Australian**: `DD/MM/YYYY` (e.g. `01/11/2026`, `1/11/2026`).
2. **ISO Standard**: `YYYY-MM-DD` (e.g. `2026-11-01`).
3. **Delimiter-Agnostic**: `DD-MM-YYYY`, `DD.MM.YYYY`, or `DDMMYYYY`.
4. **Auto-masking & Live Formatting**: As the user types digits (e.g. `1`, `2`, `1`, `1`), the component automatically inserts slashes (`12/11/...`) or parses on blur/Enter.
5. **Bidirectional Synchronization**:
   - Typing a valid date updates the calendar view and selected state immediately.
   - Clicking a date in the calendar immediately updates the text input field.
   - If user types an invalid date (e.g. `31/02/2026` or incomplete `12/`), an unobtrusive warning/error border is shown without throwing an exception or crashing the component.

---

## 4. Reusable Component Specifications

### 1. `DatePicker` (`src/components/ui/date-picker.tsx`)
A unified single-date component replacing ad-hoc Popover snippets and raw `<input type="date">`.
- **Props**:
  - `value`: `Date | string | undefined`
  - `onChange`: `(date: Date | undefined, dateStr: string) => void`
  - `placeholder`: string (default `"DD/MM/YYYY"`)
  - `allowManualInput`: boolean (default `true`)
  - `disabled`: boolean
  - `presets`: array of presets (e.g. `Today`, `Tomorrow`, `+1 Week`, `End of Month`)
  - `minDate` / `maxDate`: Date constraints
  - `className`: custom trigger/input styling

### 2. `DateRangePicker` (`src/components/ui/date-range-picker.tsx`)
A unified date-range component replacing fragmented implementations.
- **Props**:
  - `value`: `{ from?: Date; to?: Date } | undefined`
  - `onChange`: `(range: { from?: Date; to?: Date } | undefined) => void`
  - `placeholder`: string (default `"Select date window..."`)
  - `presets`: array of presets:
    - *Today*
    - *Yesterday*
    - *Last 7 Days*
    - *Last 30 Days*
    - *This Month*
    - *Last Month*
    - *This Quarter*
    - *Last Quarter*
    - *Year to Date (YTD)*
    - *All Time*
  - `align`: `'start' | 'center' | 'end'`
  - `showDualMonth`: boolean (default `true` on desktop, collapses to single month on mobile)

### 3. Enhanced `Calendar` (`src/components/ui/calendar.tsx`)
- Elimination of the clipping bug:
  - Remove destructive `after:w-4` overlay on `range_end` or position day text at `z-10`.
  - Fix rounded border edges and range fill.
- Enhanced "Today" styling:
  - Clean indicator: subtle ring with an accent dot underneath the date, or crisp outline that does not block range selections.
- Month and Year dropdown navigation:
  - Native or custom `<select>` to jump directly to any month and year (2018–2035).

---

## 5. Target Inventory of Files & Rollout Plan

### Wave 1: Core Reporting & High-Impact Analytics Filters
1. `src/components/sales-snapshot-client.tsx` (Date Window filter - reported by user)
2. `src/components/reports-client.tsx` (Activity Date, Appointment Date, Dialer Assignment Date, Lead Created Date)
3. `src/components/leads-client.tsx` (Date Range filter)
4. `src/components/scans/scans-reporting-client.tsx`, `top-users-client.tsx`, `contact-report-client.tsx` (replaces raw `<input type="date">` with unified `DateRangePicker`)
5. `src/components/customer-success/cancellation-reporting-client.tsx` & `reporting-client.tsx`

### Wave 2: Admin, Operations & Inbound/Field Sales
6. `src/app/field-activity-report/page.tsx` & `src/app/door-to-door-reporting/page.tsx`
7. `src/app/admin/in-review-leads/in-review-leads-client.tsx` & `all-leads/master-all-leads-client.tsx`
8. `src/app/signed-customers/page.tsx` & `src/components/signed-customers/page.tsx`
9. `src/components/account-manager/am-reports-dashboard.tsx` & `pipeline-dashboard.tsx`
10. `src/components/tasks-client.tsx`

### Wave 3: Single-Date Forms, Dialogs & Workbenches
11. `src/components/franchisee/franchisee-leave-register-client.tsx` (Leave period dates)
12. `src/components/operations/run-schedule-workbench.tsx` (Schedule run dates)
13. `src/components/debt-management/debt-action-drawer.tsx` & `debt-cancellation-dialog.tsx` (Next callback date, Promise-to-pay date)
14. `src/components/admin/customer-invoicing-client.tsx` & `create-invoice-dialog.tsx` (Invoice & due dates)
15. `src/components/new-lead-form.tsx` & `post-call-outcome-dialog.tsx`

---

## 6. Verification & Quality Gates
- **Visual Accuracy**: Confirm "30" renders cleanly without clipping or occlusion.
- **Keyboard Ergonomics**: User can type `15/11/2026` or `2026-11-15`, hit Tab or Enter, and the value commits seamlessly.
- **Range Consistency**: Selecting "This Month" instantly updates `from` and `to` correctly, highlights the calendar span, and synchronizes with external query params.
- **Brand Compliance**: Background is light sage `#d0dfcd`; popovers and cards are crisp white `#ffffff` with `#095c7b` primary highlights.
- **Typecheck & Lint**: Zero TypeScript or ESLint regressions (`npm run typecheck`).
