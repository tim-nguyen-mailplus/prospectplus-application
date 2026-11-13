# Phase 16: Bulk Import Invoices 4-Step Wizard Alignment & Status Reporting — Research & Architecture

## 1. Executive Summary & Objective

### Background
In Phase 13, MailPlus introduced a modern, 4-step wizard interface for **Bulk Import Franchisee Bills (CSV)** (`src/components/admin/bulk-import-bills.tsx`), featuring:
1. **Header Wizard Bar**: Consistent title, badge (`Vendor Bills & Invoice Linker`), description, sample CSV download, and contextual Reset button.
2. **4-Step Navigation Pill Header**: Visual step indicator (`1. Select File | 2. Map & Preview | 3. Processing | 4. Summary Report`).
3. **Step 1 (Select File)**: Polished drag-and-drop / file selector with feature highlights.
4. **Step 2 (Map & Preview)**: Dynamic mapping cards with status badges (Mapped, Required, Auto-calculated) and live data compilation preview.
5. **Step 3 (Processing)**: Centered card layout featuring circular spinner, real-time batch counter ("Streaming batch X of Y to database"), animated progress bar, KPI counters (`Rows Parsed`, `Total Batches`), and a safe `Cancel Remaining Batches` button.
6. **Step 4 (Summary Report)**: Comprehensive KPI dashboard, reconciliation breakdown, and error/unmatched CSV export.

In contrast, **Bulk Import Customer Invoices** (`src/components/admin/bulk-import-invoices.tsx`) still uses an older interface:
- It lacks the unified top wizard bar and 4-step progress tabs.
- Step 3 (Processing) uses a cramped, non-centered layout with an inconsistent cancel action.
- Crucially, in Step 4 (Summary Report), it only reports `Processed Rows`, `Total Invoices`, `New Invoices`, `Updated Invoices`, and `Skipped Records`. It lacks financial status visibility for the imported dataset: how many invoices were marked as **Paid**, **Voided**, and **Still Open**.

### User Request
> *"the same way we have the 4 step process while importing bills, the same 4 steps should be there while importing invoices and in the summary report it also needs to show how many invoices were marked as paid, voided and still as open."*

---

## 2. Analysis of Current Implementation vs Target State

### A. Current Bills Import (`bulk-import-bills.tsx`) Pattern:
| Feature | `bulk-import-bills.tsx` | `bulk-import-invoices.tsx` (Current) | Target Alignment (`bulk-import-invoices.tsx`) |
| :--- | :--- | :--- | :--- |
| **Top Wizard Bar** | Crisp white card with icon, title, badge, sample CSV download & reset button | Missing top header bar; title and sample download inside Step 1 card | Standardized top wizard bar with Receipt/FileText icon, badge `Customer Invoices & Line Items`, sample download, and reset button |
| **4-Step Navigation Pills** | Visual 4-tab bar at top of wizard (`1. Select File`, `2. Map & Preview`, `3. Processing`, `4. Summary Report`) | Missing visual step bar | Exact matching 4-tab indicator bar with active/completed highlighting |
| **Step 1 (Select File)** | Clean dashed dropzone with upload button and feature checklist pills | Mixed card layout | Aligned clean layout with file selector, sample CSV download, and feature pills |
| **Step 2 (Map & Preview)** | Grid of field cards with clear status pills and live preview table with expandable items | Column mapping grid with table preview | Refined mapping cards with `Mapped` vs `Required` status pills, and expandable line item preview |
| **Step 3 (Processing)** | Centered card (`max-w-xl mx-auto`), spinner in soft circle, batch count subtitle, progress bar, `Rows Parsed` and `Total Batches` KPI boxes, centered Cancel button | Inline wide box with top-right cancel button | Exact centered card layout matching user screenshot |
| **Step 4 (Summary Report)** | Multi-card KPI summary, skipped/unmatched export, reset | Multi-card KPI summary without status breakdown | Enhanced KPI summary with **Paid**, **Voided**, and **Still Open** KPI cards, distribution bar, and skipped export |

---

## 3. Financial Status Classification Logic (Paid vs Voided vs Open)

In customer invoicing workflows (specifically NetSuite exports and custom billing CSVs), an invoice belongs to one of three mutually exclusive lifecycle status buckets:

### 1. Voided Invoices (`voided`)
- **Criteria**:
  - `invoiceStatus` (case-insensitive) equals `'voided'`, `'void'`, or contains `'void'`.
- **Accounting & Business Meaning**: Invoices that were cancelled or voided in NetSuite. They should not count as active receivables.
- **Visual Presentation**: Muted Slate/Rose card with neutral/destructive badge.

### 2. Paid Invoices (`paid`)
- **Criteria**:
  - NOT voided, AND:
    - `isPaid === true`, OR
    - `invoiceStatus` equals `'paid in full'`, `'paid'`, `'closed - paid'`, `'fully paid'`, or contains `'paid in full'`, OR
    - `paidDate` or `paidAt` is provided and non-empty.
- **Accounting & Business Meaning**: Settled customer invoices where payment has been recorded.
- **Visual Presentation**: Emerald card (`bg-emerald-50/70 border-emerald-200 text-emerald-900`) with checkmark badge.

### 3. Still Open Invoices (`open`)
- **Criteria**:
  - NOT voided AND NOT paid.
  - Typical status values: `'open'`, `'pending'`, `'unpaid'`, `'partially paid'`, `'pending payment'`, or empty with no paid date.
- **Accounting & Business Meaning**: Active receivables requiring collection or awaiting customer payment.
- **Visual Presentation**: Amber/Sky card (`bg-amber-50/70 border-amber-200 text-amber-900`) with clock/alert badge.

---

## 4. API & Helper Architecture

### 1. Helper Library (`src/lib/invoice-import-helper.ts`)
Add a specialized pure classification utility:
```typescript
export type InvoiceImportStatusBucket = 'paid' | 'voided' | 'open';

export function classifyInvoiceStatus(
  invoiceStatus?: string,
  paidDate?: string | null,
  isPaid?: boolean
): InvoiceImportStatusBucket {
  const statusLower = String(invoiceStatus || '').trim().toLowerCase();

  // 1. Check for Voided
  if (statusLower === 'voided' || statusLower === 'void' || statusLower.includes('void')) {
    return 'voided';
  }

  // 2. Check for Paid
  if (
    isPaid === true ||
    statusLower === 'paid in full' ||
    statusLower === 'paid' ||
    statusLower === 'closed - paid' ||
    statusLower === 'fully paid' ||
    statusLower.includes('paid in full') ||
    Boolean(paidDate && String(paidDate).trim())
  ) {
    return 'paid';
  }

  // 3. Otherwise Open
  return 'open';
}
```

### 2. Bulk Import API Route (`src/app/api/admin/invoices/bulk-import/route.ts`)
During batch iteration:
1. For each valid invoice being processed, compute its status category using `classifyInvoiceStatus`.
2. Increment counters:
   - `totalPaid`
   - `totalVoided`
   - `totalOpen`
3. Return these counters in the JSON response:
```typescript
return NextResponse.json({
  success: true,
  totalProcessed: invoices.length,
  totalImported,
  totalUpdated,
  totalPaid,
  totalVoided,
  totalOpen,
  skippedCompanies
});
```

### 3. Client Component (`src/components/admin/bulk-import-invoices.tsx`)
In `executeImport`:
1. Aggregate batch results:
   ```typescript
   totalImported += batchResult.totalImported || 0;
   totalUpdated += batchResult.totalUpdated || 0;
   totalPaid += batchResult.totalPaid || 0;
   totalVoided += batchResult.totalVoided || 0;
   totalOpen += batchResult.totalOpen || 0;
   ```
2. Store in `summary`:
   ```typescript
   interface ImportSummary {
     totalProcessedRows: number;
     totalInvoicesCompiled: number;
     totalImported: number;
     totalUpdated: number;
     totalPaid: number;
     totalVoided: number;
     totalOpen: number;
     skippedCompanies: SkippedRecord[];
   }
   ```

---

## 5. UI/UX Design System Compliance (AGENTS.md)

1. **Light Sage Green Canvas**: The parent page background must be `#d0dfcd` (`bg-[#d0dfcd]`).
2. **Elevated Crisp White Cards**: All wizard cards, mapping containers, and tables must be `#ffffff` (`bg-white`) with clean borders (`border-slate-200`) and soft shadows (`shadow-xs`).
3. **Step 3 Processing Card**:
   - Must mirror the screenshot:
     - `max-w-xl mx-auto`
     - Circle icon wrapper `bg-[#095c7b]/10 text-[#095c7b]` with `Loader2` animate-spin
     - Title: "Importing Customer Invoices..."
     - Subtitle: "Streaming batch X of Y to database"
     - Progress bar with `#095c7b` brand navy fill
     - Percent and Invoices Grouped labels
     - KPI boxes for `ROWS PARSED` and `TOTAL BATCHES`
     - Red `Cancel Remaining Batches` button
4. **Step 4 Summary Report**:
   - Top banner: CheckCircle2 with completion text and file reset button.
   - Primary Metrics Row:
     - Total Invoices Compiled
     - New Invoices Created
     - Existing Invoices Updated
     - Rows Parsed
     - Skipped Invoices
   - **Financial Status Row**:
     - **Paid Invoices**: Emerald theme with check icon, total count, and % of total
     - **Voided Invoices**: Slate/Rose theme with ban icon, total count, and % of total
     - **Still Open Invoices**: Amber/Sky theme with clock icon, total count, and % of total
   - Status Distribution Progress Bar showing the proportions of Paid, Voided, and Open invoices visually.
   - Skipped Records drawer / table with CSV export.

---

## 6. Verification Plan
- **Unit Tests**: Add tests in `src/lib/invoice-import-helper.test.ts` verifying `classifyInvoiceStatus` with all combinations of status strings, paid dates, and boolean flags.
- **Component Compilation**: Ensure Next.js builds without syntax or TypeScript errors.
- **Workflow Simulation**: Verify file upload, column mapping, live preview, progress streaming simulation, and Step 4 summary rendering.

