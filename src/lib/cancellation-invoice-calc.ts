import { Invoice } from '@/lib/types';
import { format, isValid, parseISO } from 'date-fns';

export interface MonthlyInvoiceBreakdown {
  month: string; // 'YYYY-MM'
  grossIncGst: number;
  creditIncGst: number;
  netIncGst: number;
  invoicesCount: number;
  creditMemosCount: number;
}

export interface InvoiceMrrSummary {
  avgMonthlyInvoice: number;       // Net Inc GST average (backward-compatible)
  grossAvgMonthlyInvoice: number;  // Gross Inc GST average before credit memos
  avgMonthlyCreditMemo: number;    // Average monthly credit memos deducted
  totalCreditMemosIncGst: number;  // Total credit memos across averaged months
  monthsFound: number;
  monthsUsed: string[];            // e.g. ['2026-08', '2026-09', '2026-10']
  monthlyBreakdown: MonthlyInvoiceBreakdown[];
  invoicesCount: number;
  creditMemosCount: number;
  isSignedCustomer: boolean;
  source: 'invoice_net' | 'no_invoices';
  customerId?: string;
  lastInvoiceDate?: string | null;       // 'YYYY-MM-DD' of most recent non-void invoice
  lastInvoiceValue?: number | null;      // Gross Inc GST value of most recent non-void invoice
  lastInvoiceNetValue?: number | null;   // Net Inc GST value of most recent non-void invoice
  lastInvoiceNumber?: string | null;     // Invoice document ID / number of most recent non-void invoice
  signedUpBy?: string | null;            // Account manager / sales rep who signed up the customer
  linkedAccountManager?: string | null;  // Account manager currently linked to the customer
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function parseInvoiceDateRobust(dateVal: any): Date | null {
  if (!dateVal) return null;
  if (typeof dateVal === 'object' && typeof dateVal.toDate === 'function') {
    try {
      const dt = dateVal.toDate();
      return isValid(dt) ? dt : null;
    } catch {}
  }
  if (typeof dateVal === 'object' && typeof dateVal._seconds === 'number') {
    const dt = new Date(dateVal._seconds * 1000);
    return isValid(dt) ? dt : null;
  }
  if (typeof dateVal === 'object' && typeof dateVal.seconds === 'number') {
    const dt = new Date(dateVal.seconds * 1000);
    return isValid(dt) ? dt : null;
  }
  if (dateVal instanceof Date) return isValid(dateVal) ? dateVal : null;
  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    if (!trimmed) return null;

    // Check DD/MM/YYYY or D/M/YYYY first (Australian format)
    const dmyMatch = trimmed.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
    if (dmyMatch) {
      const d = parseInt(dmyMatch[1], 10);
      const m = parseInt(dmyMatch[2], 10) - 1;
      const y = parseInt(dmyMatch[3], 10);
      const parsed = new Date(y, m, d);
      if (isValid(parsed) && parsed.getMonth() === m) return parsed;
    }

    let parsed = parseISO(trimmed);
    if (isValid(parsed)) return parsed;
    parsed = new Date(trimmed);
    if (isValid(parsed)) return parsed;
  }
  return null;
}

function parseMoney(val: unknown): number {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  if (val == null) return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const num = parseFloat(cleaned);
  return isFinite(num) ? num : 0;
}

/**
 * Computes net monthly invoice MRR (Inc GST) after deducting credit memos
 * and excluding voided invoices, averaged over up to 3 billing months prior
 * to the cancellation/most-recent billing month.
 */
export function computeNetInvoiceMRR(
  rawInvoices: Invoice[],
  options: { referenceDate?: string; isSignedCustomer?: boolean; monthsWindow?: number } = {}
): InvoiceMrrSummary {
  const isSignedCustomer = options.isSignedCustomer ?? false;

  if (!rawInvoices || rawInvoices.length === 0) {
    return {
      avgMonthlyInvoice: 0,
      grossAvgMonthlyInvoice: 0,
      avgMonthlyCreditMemo: 0,
      totalCreditMemosIncGst: 0,
      monthsFound: 0,
      monthsUsed: [],
      monthlyBreakdown: [],
      invoicesCount: 0,
      creditMemosCount: 0,
      isSignedCustomer,
      source: 'no_invoices',
      lastInvoiceDate: null,
      lastInvoiceValue: null,
      lastInvoiceNetValue: null,
      lastInvoiceNumber: null,
    };
  }

  // Deduplicate invoices by invoiceInternalID / invoiceDocumentID / id
  const invoiceMap = new Map<string, Invoice>();
  rawInvoices.forEach((inv, idx) => {
    const key = String(inv.invoiceInternalID || inv.invoiceDocumentID || inv.id || `idx_${idx}`);
    if (!invoiceMap.has(key)) {
      invoiceMap.set(key, inv);
    }
  });
  const uniqueInvoices = Array.from(invoiceMap.values());

  const refDate = options.referenceDate ? parseInvoiceDateRobust(options.referenceDate) : null;
  const refMonthKey = refDate ? format(refDate, 'yyyy-MM') : null;

  const monthlyMap = new Map<
    string,
    { grossIncGst: number; creditIncGst: number; netIncGst: number; invoicesCount: number; creditMemosCount: number }
  >();

  let validInvoicesCount = 0;
  let bestLastInvoice: {
    timestamp: number;
    dateStr: string;
    grossIncGst: number;
    netIncGst: number;
    invoiceNumber: string | null;
  } | null = null;

  for (const inv of uniqueInvoices) {
    const statusStr = String(inv.invoiceStatus || inv.status || '').trim().toLowerCase();
    if (statusStr === 'void' || statusStr === 'voided') {
      continue;
    }

    const dateVal = inv.invoiceDate || (inv as any).createdAt || (inv as any).updatedAt;
    const d = parseInvoiceDateRobust(dateVal);
    if (!d) continue;

    const grossIncGst = Math.max(0, parseMoney(inv.invoiceTotal));

    // Determine credit memo total (Inc GST)
    let creditIncGst = parseMoney((inv as any).creditAmountTotalIncGst);
    const rawCreditMemos = Array.isArray((inv as any).creditMemos) ? (inv as any).creditMemos : [];

    if (creditIncGst <= 0 && rawCreditMemos.length > 0) {
      creditIncGst = rawCreditMemos.reduce(
        (sum: number, cm: any) => sum + Math.max(0, parseMoney(cm?.amountIncGst)),
        0
      );
    }

    if (creditIncGst <= 0 && statusStr === 'credited' && grossIncGst > 0) {
      creditIncGst = grossIncGst;
    }

    creditIncGst = Math.min(grossIncGst, Math.max(0, round2(creditIncGst)));
    const netIncGst = Math.max(0, round2(grossIncGst - creditIncGst));

    // Track overall most recent non-void invoice (regardless of referenceDate cutoff)
    const ts = d.getTime();
    const invNum = String(
      inv.invoiceDocumentID || (inv as any).invoiceNum || (inv as any).invoiceNumber || (inv as any).tranId || inv.id || ''
    ).trim() || null;

    if (
      !bestLastInvoice ||
      ts > bestLastInvoice.timestamp ||
      (ts === bestLastInvoice.timestamp && grossIncGst > bestLastInvoice.grossIncGst)
    ) {
      bestLastInvoice = {
        timestamp: ts,
        dateStr: format(d, 'yyyy-MM-dd'),
        grossIncGst: round2(grossIncGst),
        netIncGst,
        invoiceNumber: invNum,
      };
    }

    const monthKey = format(d, 'yyyy-MM');
    // If a cancellation reference month is provided, ignore invoices from months strictly after it
    if (refMonthKey && monthKey > refMonthKey) {
      continue;
    }

    validInvoicesCount++;

    const cmCount = rawCreditMemos.length > 0 ? rawCreditMemos.length : creditIncGst > 0 ? 1 : 0;

    const entry = monthlyMap.get(monthKey) || {
      grossIncGst: 0,
      creditIncGst: 0,
      netIncGst: 0,
      invoicesCount: 0,
      creditMemosCount: 0,
    };

    entry.grossIncGst = round2(entry.grossIncGst + grossIncGst);
    entry.creditIncGst = round2(entry.creditIncGst + creditIncGst);
    entry.netIncGst = round2(entry.netIncGst + netIncGst);
    entry.invoicesCount += 1;
    entry.creditMemosCount += cmCount;

    monthlyMap.set(monthKey, entry);
  }

  if (monthlyMap.size === 0) {
    return {
      avgMonthlyInvoice: 0,
      grossAvgMonthlyInvoice: 0,
      avgMonthlyCreditMemo: 0,
      totalCreditMemosIncGst: 0,
      monthsFound: 0,
      monthsUsed: [],
      monthlyBreakdown: [],
      invoicesCount: validInvoicesCount,
      creditMemosCount: 0,
      isSignedCustomer,
      source: 'no_invoices',
      lastInvoiceDate: bestLastInvoice?.dateStr ?? null,
      lastInvoiceValue: bestLastInvoice?.grossIncGst ?? null,
      lastInvoiceNetValue: bestLastInvoice?.netIncGst ?? null,
      lastInvoiceNumber: bestLastInvoice?.invoiceNumber ?? null,
    };
  }

  // Sort available months descending (newest month first)
  const allSortedMonths = Array.from(monthlyMap.keys()).sort().reverse();

  // Exclude the cancellation month (if present) or most recent month (pro-rated/partial) when prior months exist
  const windowSize = Math.max(1, Math.min(24, options.monthsWindow ?? 3));
  let monthsToAverage: string[];
  if (refMonthKey) {
    const priorMonths = allSortedMonths.filter((m) => m < refMonthKey);
    monthsToAverage = priorMonths.length > 0 ? priorMonths.slice(0, windowSize) : allSortedMonths.slice(0, 1);
  } else {
    monthsToAverage =
      allSortedMonths.length > 1
        ? allSortedMonths.slice(1, 1 + windowSize)
        : allSortedMonths.slice(0, 1);
  }

  const monthlyBreakdown: MonthlyInvoiceBreakdown[] = monthsToAverage.map((m) => {
    const data = monthlyMap.get(m)!;
    return {
      month: m,
      grossIncGst: data.grossIncGst,
      creditIncGst: data.creditIncGst,
      netIncGst: data.netIncGst,
      invoicesCount: data.invoicesCount,
      creditMemosCount: data.creditMemosCount,
    };
  });

  const monthsFound = monthsToAverage.length;
  const totalGross = monthlyBreakdown.reduce((s, b) => s + b.grossIncGst, 0);
  const totalCredits = monthlyBreakdown.reduce((s, b) => s + b.creditIncGst, 0);
  const totalNet = monthlyBreakdown.reduce((s, b) => s + b.netIncGst, 0);
  const totalCmCount = monthlyBreakdown.reduce((s, b) => s + b.creditMemosCount, 0);

  return {
    avgMonthlyInvoice: monthsFound > 0 ? round2(totalNet / monthsFound) : 0,
    grossAvgMonthlyInvoice: monthsFound > 0 ? round2(totalGross / monthsFound) : 0,
    avgMonthlyCreditMemo: monthsFound > 0 ? round2(totalCredits / monthsFound) : 0,
    totalCreditMemosIncGst: round2(totalCredits),
    monthsFound,
    monthsUsed: monthsToAverage,
    monthlyBreakdown,
    invoicesCount: validInvoicesCount,
    creditMemosCount: totalCmCount,
    isSignedCustomer: true,
    source: 'invoice_net',
    lastInvoiceDate: bestLastInvoice?.dateStr ?? null,
    lastInvoiceValue: bestLastInvoice?.grossIncGst ?? null,
    lastInvoiceNetValue: bestLastInvoice?.netIncGst ?? null,
    lastInvoiceNumber: bestLastInvoice?.invoiceNumber ?? null,
  };
}
