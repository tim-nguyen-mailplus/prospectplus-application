/**
 * Financial Management Reporting helper module.
 * Provides data aggregation, dimensional grouping, and executive metrics calculations
 * for management reporting.
 */

export interface RawInvoiceData {
  id?: string;
  documentId?: string;
  invoiceDate?: string;
  invoiceTotal?: number | string;
  invoiceType?: string;
  invoiceStatus?: string;
  status?: string;
  customerId?: string;
  companyId?: string;
  customerName?: string;
  companyName?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  billingAddress?: { state?: string; suburb?: string; postcode?: string };
  companyAddress?: { state?: string; suburb?: string; postcode?: string };
  state?: string;
  linkedBillId?: string;
  linkedBillSubtotalExGst?: number;
  linkedBillTotalIncGst?: number;
  franchisorRetainedExGst?: number;
  commissionRate?: number;
  items?: Array<{
    service?: string;
    item?: string;
    itemName?: string;
    rate?: number;
    qty?: number;
    quantity?: number;
    totalAmount?: number;
    amount?: number;
  }>;
}

export interface RawFranchiseeBillData {
  id: string;
  billNumber?: string;
  linkedInvoiceId?: string;
  linkedCompanyId?: string;
  customerId?: string;
  customerName?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  franchiseeDefaultCommissionRate?: number;
  billingMonth?: string;
  billDate?: string;
  customerInvoiceSubtotalExGst?: number;
  customerInvoiceGstTotal?: number;
  customerInvoiceTotalIncGst?: number;
  billSubtotalExGst?: number;
  billGstTotal?: number;
  billTotalIncGst?: number;
  franchisorRetainedExGst?: number;
  franchisorEffectiveMarginPercent?: number;
  status?: string;
  customerInvoiceStatus?: string;
  lines?: Array<{
    itemId?: string;
    itemCode?: string;
    itemName?: string;
    qty?: number;
    customerUnitRate?: number;
    customerLineTotalExGst?: number;
    billUnitRate?: number;
    billLineTotalExGst?: number;
    franchisorRetainedExGst?: number;
    revenueAccountName?: string;
  }>;
}

export interface FinancialSummaryKPIs {
  totalInvoicedExGst: number;
  totalInvoicedGst: number;
  totalInvoicedIncGst: number;
  totalCommissionExGst: number;
  totalCommissionGst: number;
  totalCommissionIncGst: number;
  franchisorRetainedExGst: number;
  franchisorEffectiveMarginPercent: number;
  averageInvoiceValueExGst: number;
  totalInvoicesCount: number;
  paidInvoicesCount: number;
  awaitingInvoicesCount: number;
  collectionRatePercent: number;
  topFranchisee: {
    id: string;
    name: string;
    totalInvoicedExGst: number;
    totalCommissionExGst: number;
    shareOfTotalPercent: number;
    invoicesCount: number;
  } | null;
}

export interface FranchiseeBreakdownRow {
  franchiseeId: string;
  franchiseeName: string;
  state: string;
  invoicesCount: number;
  customerInvoicedExGst: number;
  customerInvoicedIncGst: number;
  commissionExGst: number;
  commissionIncGst: number;
  franchisorRetainedExGst: number;
  effectiveMarginPercent: number;
  averageCommissionRatePercent: number;
  shareOfTotalPercent: number;
}

export interface StateBreakdownRow {
  state: string;
  invoicesCount: number;
  customerInvoicedExGst: number;
  commissionExGst: number;
  franchisorRetainedExGst: number;
  effectiveMarginPercent: number;
  shareOfTotalPercent: number;
}

export interface ServiceLineBreakdownRow {
  serviceName: string;
  category: string;
  quantity: number;
  averageUnitRate: number;
  totalBilledExGst: number;
  totalCommissionExGst: number;
  franchisorRetainedExGst: number;
  marginPercent: number;
  shareOfTotalPercent: number;
}

export interface InvoiceTypeBreakdownRow {
  invoiceType: string;
  invoicesCount: number;
  totalInvoicedExGst: number;
  totalCommissionExGst: number;
  franchisorRetainedExGst: number;
  marginPercent: number;
  shareOfTotalPercent: number;
}

export interface CustomerBreakdownRow {
  customerId: string;
  customerName: string;
  state: string;
  franchiseeName: string;
  invoicesCount: number;
  totalInvoicedExGst: number;
  totalCommissionExGst: number;
  franchisorRetainedExGst: number;
  marginPercent: number;
  shareOfTotalPercent: number;
}

export interface MonthlyTrendRow {
  month: string;
  label: string;
  invoicedExGst: number;
  commissionExGst: number;
  retainedExGst: number;
  marginPercent: number;
  invoicesCount: number;
}

export interface FinancialReportPayload {
  selectedMonth: string;
  availableMonths: string[];
  kpis: FinancialSummaryKPIs;
  byFranchisee: FranchiseeBreakdownRow[];
  byState: StateBreakdownRow[];
  byService: ServiceLineBreakdownRow[];
  byInvoiceType: InvoiceTypeBreakdownRow[];
  byCustomer: CustomerBreakdownRow[];
  monthlyTrends: MonthlyTrendRow[];
  executiveCommentary: string[];
  generatedAt: string;
}

export interface FilterOptions {
  month?: string; // 'YYYY-MM' or 'all'
  state?: string; // 'all' or 'NSW', 'VIC', etc.
  franchiseeId?: string; // 'all' or id/name
  invoiceType?: string; // 'all' or 'Service', 'MP Products'
  status?: string; // 'all', 'paid', 'awaiting'
}

/**
 * Normalizes Australian state strings to standard codes.
 */
export function normalizeState(rawState?: string): string {
  if (!rawState) return 'Other / National';
  const s = rawState.trim().toUpperCase();
  if (['NSW', 'NEW SOUTH WALES'].includes(s)) return 'NSW';
  if (['VIC', 'VICTORIA'].includes(s)) return 'VIC';
  if (['QLD', 'QUEENSLAND'].includes(s)) return 'QLD';
  if (['WA', 'WESTERN AUSTRALIA'].includes(s)) return 'WA';
  if (['SA', 'SOUTH AUSTRALIA'].includes(s)) return 'SA';
  if (['TAS', 'TASMANIA'].includes(s)) return 'TAS';
  if (['ACT', 'AUSTRALIAN CAPITAL TERRITORY'].includes(s)) return 'ACT';
  if (['NT', 'NORTHERN TERRITORY'].includes(s)) return 'NT';
  return s.length <= 4 ? s : 'Other';
}

/**
 * Normalizes invoice type string.
 */
export function normalizeInvoiceType(raw?: string): string {
  const t = String(raw || '').trim().toLowerCase();
  if (t.includes('product') || t.includes('consumable') || t.includes('satchel')) {
    return 'MP Products';
  }
  if (t.includes('service') || t === 'express' || t === 'postal') {
    return 'Service';
  }
  if (t === 'standard' || t === 'default') {
    return 'Standard';
  }
  return raw && raw !== '- None -' ? raw.trim() : 'Service';
}

/**
 * Categorizes a service line name.
 */
export function categorizeServiceLine(serviceName: string): string {
  const s = serviceName.toLowerCase();
  if (s.includes('express') || s.includes('courier') || s.includes('air')) return 'Express Courier';
  if (s.includes('parcel') || s.includes('lodgement') || s.includes('drop')) return 'Parcel Logistics';
  if (s.includes('mail') || s.includes('postal') || s.includes('dx') || s.includes('po box')) return 'Mail Services';
  if (s.includes('freight') || s.includes('pallet') || s.includes('heavy')) return 'Freight';
  if (s.includes('satchel') || s.includes('box') || s.includes('tape') || s.includes('label')) return 'Products & Packaging';
  return 'Other Services';
}

/**
 * Extracts month 'YYYY-MM' from invoice or bill date.
 */
export function extractBillingMonth(dateStr?: string): string {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  // ISO: YYYY-MM-DD
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;

  // DD/MM/YYYY
  const auMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (auMatch) {
    const mm = auMatch[2].padStart(2, '0');
    return `${auMatch[3]}-${mm}`;
  }

  return '';
}

/**
 * Formats YYYY-MM into friendly month label (e.g. 'Oct 2026')
 */
export function formatMonthLabel(monthIso: string): string {
  if (!monthIso || monthIso === 'all') return 'All Available Periods';
  if (!/^\d{4}-\d{2}$/.test(monthIso)) return monthIso || 'All Available Periods';
  const [year, month] = monthIso.split('-');
  const date = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
  return date.toLocaleString('en-AU', { month: 'short', year: 'numeric' });
}

/**
 * Core calculation function that aggregates raw invoices and franchisee bills into
 * the complete management reporting payload.
 */
export function computeFinancialReport(
  invoices: RawInvoiceData[],
  bills: RawFranchiseeBillData[],
  franchiseeStateMap: Map<string, string>,
  options: FilterOptions = {}
): FinancialReportPayload {
  const selectedMonth = options.month && options.month !== 'all' ? options.month : 'all';
  const selectedState = options.state && options.state !== 'all' ? options.state.toUpperCase() : 'all';
  const selectedFranchisee = options.franchiseeId && options.franchiseeId !== 'all' ? options.franchiseeId.toLowerCase() : 'all';
  const selectedInvoiceType = options.invoiceType && options.invoiceType !== 'all' ? options.invoiceType.toLowerCase() : 'all';
  const selectedStatus = options.status && options.status !== 'all' ? options.status.toLowerCase() : 'all';

  // 1. Determine all available months across dataset
  const availableMonthsSet = new Set<string>();
  for (const b of bills) {
    const m = b.billingMonth || extractBillingMonth(b.billDate);
    if (m) availableMonthsSet.add(m);
  }
  for (const inv of invoices) {
    const m = extractBillingMonth(inv.invoiceDate);
    if (m) availableMonthsSet.add(m);
  }
  const availableMonths = Array.from(availableMonthsSet).sort((a, b) => b.localeCompare(a));

  // If selectedMonth is 'all', activeMonth is 'all' (all available periods).
  // If selectedMonth is a specific 'YYYY-MM', filter to that month.
  const activeMonth = selectedMonth && selectedMonth !== 'all' ? selectedMonth : 'all';

  // Map bills by linkedInvoiceId for fast lookup
  const billsByInvoiceId = new Map<string, RawFranchiseeBillData>();
  for (const b of bills) {
    if (b.linkedInvoiceId) {
      billsByInvoiceId.set(b.linkedInvoiceId, b);
    }
  }

  // 2. Compute 12-month rolling trends first (unfiltered by selectedMonth to show historical context)
  const trendsMap = new Map<string, {
    invoicedExGst: number;
    commissionExGst: number;
    retainedExGst: number;
    invoicesCount: number;
  }>();

  for (const inv of invoices) {
    const m = extractBillingMonth(inv.invoiceDate);
    if (!m) continue;
    const invTotal = Number(inv.invoiceTotal || 0);
    const linkedBill = inv.id ? billsByInvoiceId.get(inv.id) : undefined;
    const invSubtotalEx = invTotal > 0 ? (invTotal / 1.1) : 0;
    let commEx = 0;
    if (linkedBill?.billSubtotalExGst !== undefined && linkedBill.billSubtotalExGst > 0) {
      commEx = Number(linkedBill.billSubtotalExGst);
    } else if (inv.linkedBillSubtotalExGst !== undefined && inv.linkedBillSubtotalExGst > 0) {
      commEx = Number(inv.linkedBillSubtotalExGst);
    } else {
      const rate = inv.commissionRate !== undefined && inv.commissionRate > 0
        ? (inv.commissionRate > 1 ? inv.commissionRate / 100 : inv.commissionRate)
        : 0.70;
      commEx = Math.round(invSubtotalEx * rate * 100) / 100;
    }
    const retainedEx = linkedBill ? Number(linkedBill.franchisorRetainedExGst || 0) : Math.max(0, invSubtotalEx - commEx);

    const curr = trendsMap.get(m) || { invoicedExGst: 0, commissionExGst: 0, retainedExGst: 0, invoicesCount: 0 };
    curr.invoicedExGst += invSubtotalEx;
    curr.commissionExGst += commEx;
    curr.retainedExGst += retainedEx;
    curr.invoicesCount += 1;
    trendsMap.set(m, curr);
  }

  const monthlyTrends: MonthlyTrendRow[] = Array.from(trendsMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12) // Last 12 months
    .map(([m, data]) => ({
      month: m,
      label: formatMonthLabel(m),
      invoicedExGst: Math.round(data.invoicedExGst * 100) / 100,
      commissionExGst: Math.round(data.commissionExGst * 100) / 100,
      retainedExGst: Math.round(data.retainedExGst * 100) / 100,
      marginPercent: data.invoicedExGst > 0 ? Math.round((data.retainedExGst / data.invoicedExGst) * 1000) / 10 : 0,
      invoicesCount: data.invoicesCount,
    }));

  // 3. Filter invoices and linked bills for the active reporting period & filters
  const filteredInvoices: Array<{
    inv: RawInvoiceData;
    bill?: RawFranchiseeBillData;
    month: string;
    state: string;
    normalizedType: string;
    subtotalExGst: number;
    gstAmount: number;
    totalIncGst: number;
    commissionExGst: number;
    commissionIncGst: number;
    retainedExGst: number;
    isPaid: boolean;
  }> = [];

  for (const inv of invoices) {
    const m = extractBillingMonth(inv.invoiceDate);
    if (activeMonth !== 'all' && m !== activeMonth) continue;

    const franId = String(inv.franchiseeId || '').trim();
    const franName = String(inv.franchiseeName || '').trim();
    if (selectedFranchisee !== 'all') {
      if (franId.toLowerCase() !== selectedFranchisee && franName.toLowerCase() !== selectedFranchisee) {
        continue;
      }
    }

    const resolvedState = normalizeState(
      inv.billingAddress?.state || inv.companyAddress?.state || inv.state || franchiseeStateMap.get(franId)
    );
    if (selectedState !== 'all' && resolvedState !== selectedState) {
      continue;
    }

    const normType = normalizeInvoiceType(inv.invoiceType);
    if (selectedInvoiceType !== 'all' && normType.toLowerCase() !== selectedInvoiceType) {
      continue;
    }

    const linkedBill = inv.id ? billsByInvoiceId.get(inv.id) : undefined;
    const isPaid = (inv.invoiceStatus === 'Paid' || inv.status === 'Paid' || linkedBill?.status === 'Paid');
    if (selectedStatus === 'paid' && !isPaid) continue;
    if (selectedStatus === 'awaiting' && isPaid) continue;

    // Monetary amounts
    const totalInc = Number(inv.invoiceTotal || 0);
    const subtotalEx = linkedBill?.customerInvoiceSubtotalExGst ?? (totalInc > 0 ? totalInc / 1.1 : 0);
    const gstAmt = linkedBill?.customerInvoiceGstTotal ?? (totalInc - subtotalEx);

    let commEx = 0;
    if (linkedBill?.billSubtotalExGst !== undefined && linkedBill.billSubtotalExGst > 0) {
      commEx = Number(linkedBill.billSubtotalExGst);
    } else if (inv.linkedBillSubtotalExGst !== undefined && inv.linkedBillSubtotalExGst > 0) {
      commEx = Number(inv.linkedBillSubtotalExGst);
    } else {
      const rate = inv.commissionRate !== undefined && inv.commissionRate > 0
        ? (inv.commissionRate > 1 ? inv.commissionRate / 100 : inv.commissionRate)
        : 0.70;
      commEx = Math.round(subtotalEx * rate * 100) / 100;
    }

    const commInc = linkedBill?.billTotalIncGst ?? (commEx * 1.1);
    const retainedEx = linkedBill?.franchisorRetainedExGst ?? Math.max(0, subtotalEx - commEx);

    filteredInvoices.push({
      inv,
      bill: linkedBill,
      month: m,
      state: resolvedState,
      normalizedType: normType,
      subtotalExGst: subtotalEx,
      gstAmount: gstAmt,
      totalIncGst: totalInc,
      commissionExGst: commEx,
      commissionIncGst: commInc,
      retainedExGst: retainedEx,
      isPaid,
    });
  }

  // 4. Compute Executive KPIs
  let totalInvoicedExGst = 0;
  let totalInvoicedGst = 0;
  let totalInvoicedIncGst = 0;
  let totalCommissionExGst = 0;
  let totalCommissionGst = 0;
  let totalCommissionIncGst = 0;
  let franchisorRetainedExGst = 0;
  let paidCount = 0;
  let awaitingCount = 0;

  for (const item of filteredInvoices) {
    totalInvoicedExGst += item.subtotalExGst;
    totalInvoicedGst += item.gstAmount;
    totalInvoicedIncGst += item.totalIncGst;

    totalCommissionExGst += item.commissionExGst;
    totalCommissionGst += (item.commissionIncGst - item.commissionExGst);
    totalCommissionIncGst += item.commissionIncGst;

    franchisorRetainedExGst += item.retainedExGst;

    if (item.isPaid) paidCount++;
    else awaitingCount++;
  }

  const totalInvoicesCount = filteredInvoices.length;
  const effectiveMarginPercent = totalInvoicedExGst > 0
    ? Math.round((franchisorRetainedExGst / totalInvoicedExGst) * 1000) / 10
    : 0;
  const averageInvoiceValueExGst = totalInvoicesCount > 0
    ? Math.round((totalInvoicedExGst / totalInvoicesCount) * 100) / 100
    : 0;
  const collectionRatePercent = totalInvoicesCount > 0
    ? Math.round((paidCount / totalInvoicesCount) * 1000) / 10
    : 0;

  // 5. Group by Franchisee (Leaderboard)
  const franchiseeMap = new Map<string, {
    franchiseeId: string;
    franchiseeName: string;
    state: string;
    invoicesCount: number;
    invoicedEx: number;
    invoicedInc: number;
    commissionEx: number;
    commissionInc: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const fid = String(item.inv.franchiseeId || 'unassigned');
    const fname = String(item.inv.franchiseeName || item.bill?.franchiseeName || 'MailPlus National').trim();
    const curr = franchiseeMap.get(fid) || {
      franchiseeId: fid,
      franchiseeName: fname,
      state: item.state,
      invoicesCount: 0,
      invoicedEx: 0,
      invoicedInc: 0,
      commissionEx: 0,
      commissionInc: 0,
      retainedEx: 0,
    };
    curr.invoicesCount++;
    curr.invoicedEx += item.subtotalExGst;
    curr.invoicedInc += item.totalIncGst;
    curr.commissionEx += item.commissionExGst;
    curr.commissionInc += item.commissionIncGst;
    curr.retainedEx += item.retainedExGst;
    franchiseeMap.set(fid, curr);
  }

  const byFranchisee: FranchiseeBreakdownRow[] = Array.from(franchiseeMap.values())
    .map((f) => {
      const marginPct = f.invoicedEx > 0 ? Math.round((f.retainedEx / f.invoicedEx) * 1000) / 10 : 0;
      const commRatePct = f.invoicedEx > 0 ? Math.round((f.commissionEx / f.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((f.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      return {
        franchiseeId: f.franchiseeId,
        franchiseeName: f.franchiseeName,
        state: f.state,
        invoicesCount: f.invoicesCount,
        customerInvoicedExGst: Math.round(f.invoicedEx * 100) / 100,
        customerInvoicedIncGst: Math.round(f.invoicedInc * 100) / 100,
        commissionExGst: Math.round(f.commissionEx * 100) / 100,
        commissionIncGst: Math.round(f.commissionInc * 100) / 100,
        franchisorRetainedExGst: Math.round(f.retainedEx * 100) / 100,
        effectiveMarginPercent: marginPct,
        averageCommissionRatePercent: commRatePct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.customerInvoicedExGst - a.customerInvoicedExGst);

  // Top franchisee identifier
  const topFranchisee = byFranchisee.length > 0 ? {
    id: byFranchisee[0].franchiseeId,
    name: byFranchisee[0].franchiseeName,
    totalInvoicedExGst: byFranchisee[0].customerInvoicedExGst,
    totalCommissionExGst: byFranchisee[0].commissionExGst,
    shareOfTotalPercent: byFranchisee[0].shareOfTotalPercent,
    invoicesCount: byFranchisee[0].invoicesCount,
  } : null;

  // 6. Group by State
  const stateMap = new Map<string, {
    invoicesCount: number;
    invoicedEx: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const s = item.state;
    const curr = stateMap.get(s) || { invoicesCount: 0, invoicedEx: 0, commissionEx: 0, retainedEx: 0 };
    curr.invoicesCount++;
    curr.invoicedEx += item.subtotalExGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    stateMap.set(s, curr);
  }

  const byState: StateBreakdownRow[] = Array.from(stateMap.entries())
    .map(([state, data]) => {
      const marginPct = data.invoicedEx > 0 ? Math.round((data.retainedEx / data.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((data.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      return {
        state,
        invoicesCount: data.invoicesCount,
        customerInvoicedExGst: Math.round(data.invoicedEx * 100) / 100,
        commissionExGst: Math.round(data.commissionEx * 100) / 100,
        franchisorRetainedExGst: Math.round(data.retainedEx * 100) / 100,
        effectiveMarginPercent: marginPct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.customerInvoicedExGst - a.customerInvoicedExGst);

  // 7. Group by Service Line Item
  const serviceMap = new Map<string, {
    serviceName: string;
    category: string;
    quantity: number;
    totalAmount: number;
    commissionAmount: number;
  }>();

  for (const item of filteredInvoices) {
    const invItems = item.inv.items || [];
    const billLines = item.bill?.lines || [];

    if (billLines.length > 0) {
      for (const bl of billLines) {
        const sName = bl.itemName || bl.itemCode || 'General Postal Service';
        const cat = categorizeServiceLine(sName);
        const qty = Number(bl.qty || 1);
        const lineTotalEx = Number(bl.customerLineTotalExGst || 0);
        const commLineEx = Number(bl.billLineTotalExGst || 0);

        const curr = serviceMap.get(sName) || {
          serviceName: sName,
          category: cat,
          quantity: 0,
          totalAmount: 0,
          commissionAmount: 0,
        };
        curr.quantity += qty;
        curr.totalAmount += lineTotalEx;
        curr.commissionAmount += commLineEx;
        serviceMap.set(sName, curr);
      }
    } else if (invItems.length > 0) {
      for (const ii of invItems) {
        const sName = ii.service || ii.item || ii.itemName || 'Standard Service';
        const cat = categorizeServiceLine(sName);
        const qty = Number(ii.qty || ii.quantity || 1);
        const amount = Number(ii.totalAmount || ii.amount || 0);
        const amountEx = amount > 0 ? amount / 1.1 : 0;
        // Estimate commission at typical 70% if unlinked
        const comm = amountEx * 0.70;

        const curr = serviceMap.get(sName) || {
          serviceName: sName,
          category: cat,
          quantity: 0,
          totalAmount: 0,
          commissionAmount: 0,
        };
        curr.quantity += qty;
        curr.totalAmount += amountEx;
        curr.commissionAmount += comm;
        serviceMap.set(sName, curr);
      }
    } else {
      // Single line fallback
      const sName = item.normalizedType === 'MP Products' ? 'MailPlus Consumables' : 'Core Logistics Services';
      const cat = categorizeServiceLine(sName);
      const curr = serviceMap.get(sName) || {
        serviceName: sName,
        category: cat,
        quantity: 0,
        totalAmount: 0,
        commissionAmount: 0,
      };
      curr.quantity += 1;
      curr.totalAmount += item.subtotalExGst;
      curr.commissionAmount += item.commissionExGst;
      serviceMap.set(sName, curr);
    }
  }

  const byService: ServiceLineBreakdownRow[] = Array.from(serviceMap.values())
    .map((s) => {
      const retained = Math.max(0, s.totalAmount - s.commissionAmount);
      const marginPct = s.totalAmount > 0 ? Math.round((retained / s.totalAmount) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((s.totalAmount / totalInvoicedExGst) * 1000) / 10 : 0;
      const avgRate = s.quantity > 0 ? Math.round((s.totalAmount / s.quantity) * 100) / 100 : 0;
      return {
        serviceName: s.serviceName,
        category: s.category,
        quantity: s.quantity,
        averageUnitRate: avgRate,
        totalBilledExGst: Math.round(s.totalAmount * 100) / 100,
        totalCommissionExGst: Math.round(s.commissionAmount * 100) / 100,
        franchisorRetainedExGst: Math.round(retained * 100) / 100,
        marginPercent: marginPct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.totalBilledExGst - a.totalBilledExGst);

  // 8. Group by Invoice Type
  const typeMap = new Map<string, {
    invoicesCount: number;
    invoicedEx: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const t = item.normalizedType;
    const curr = typeMap.get(t) || { invoicesCount: 0, invoicedEx: 0, commissionEx: 0, retainedEx: 0 };
    curr.invoicesCount++;
    curr.invoicedEx += item.subtotalExGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    typeMap.set(t, curr);
  }

  const byInvoiceType: InvoiceTypeBreakdownRow[] = Array.from(typeMap.entries())
    .map(([invoiceType, data]) => {
      const retained = Math.max(0, data.invoicedEx - data.commissionEx);
      const marginPct = data.invoicedEx > 0 ? Math.round((retained / data.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((data.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      return {
        invoiceType,
        invoicesCount: data.invoicesCount,
        totalInvoicedExGst: Math.round(data.invoicedEx * 100) / 100,
        totalCommissionExGst: Math.round(data.commissionEx * 100) / 100,
        franchisorRetainedExGst: Math.round(retained * 100) / 100,
        marginPercent: marginPct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.totalInvoicedExGst - a.totalInvoicedExGst);

  // 9. Group by Customer (Top Client Concentration)
  const customerMap = new Map<string, {
    customerId: string;
    customerName: string;
    state: string;
    franchiseeName: string;
    invoicesCount: number;
    invoicedEx: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const cid = String(item.inv.customerId || item.inv.companyId || 'unassigned');
    const cname = String(item.inv.customerName || item.inv.companyName || 'Corporate Client').trim();
    const fname = String(item.inv.franchiseeName || item.bill?.franchiseeName || 'MailPlus').trim();

    const curr = customerMap.get(cid) || {
      customerId: cid,
      customerName: cname,
      state: item.state,
      franchiseeName: fname,
      invoicesCount: 0,
      invoicedEx: 0,
      commissionEx: 0,
      retainedEx: 0,
    };
    curr.invoicesCount++;
    curr.invoicedEx += item.subtotalExGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    customerMap.set(cid, curr);
  }

  const byCustomer: CustomerBreakdownRow[] = Array.from(customerMap.values())
    .map((c) => {
      const marginPct = c.invoicedEx > 0 ? Math.round((c.retainedEx / c.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((c.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      return {
        customerId: c.customerId,
        customerName: c.customerName,
        state: c.state,
        franchiseeName: c.franchiseeName,
        invoicesCount: c.invoicesCount,
        totalInvoicedExGst: Math.round(c.invoicedEx * 100) / 100,
        totalCommissionExGst: Math.round(c.commissionEx * 100) / 100,
        franchisorRetainedExGst: Math.round(c.retainedEx * 100) / 100,
        marginPercent: marginPct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.totalInvoicedExGst - a.totalInvoicedExGst)
    .slice(0, 50); // Top 50 key accounts

  // 10. Generate Automated Executive Commentary
  const monthTitle = formatMonthLabel(activeMonth);
  const commentary: string[] = [];

  commentary.push(
    `Total gross customer invoicing for ${monthTitle} reached $${totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST ($${totalInvoicedIncGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} inc GST) across ${totalInvoicesCount} total invoices.`
  );

  commentary.push(
    `Franchisee commission billings totaled $${totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST, yielding a net Franchisor retained margin of $${franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST (${effectiveMarginPercent}% effective margin).`
  );

  if (topFranchisee) {
    commentary.push(
      `Top performing franchisee was ${topFranchisee.name}, generating $${topFranchisee.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${topFranchisee.shareOfTotalPercent}% of national billing) with $${topFranchisee.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} in commission bills earned.`
    );
  }

  if (byState.length > 0) {
    const topState = byState[0];
    commentary.push(
      `${topState.state} represented the largest geographic volume with $${topState.customerInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${topState.shareOfTotalPercent}% market share) across ${topState.invoicesCount} invoices.`
    );
  }

  if (byService.length > 0) {
    const topService = byService[0];
    commentary.push(
      `Leading revenue service line was "${topService.serviceName}" contributing $${topService.totalBilledExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${topService.shareOfTotalPercent}% share) with ${topService.quantity.toLocaleString()} billable units.`
    );
  }

  const kpis: FinancialSummaryKPIs = {
    totalInvoicedExGst: Math.round(totalInvoicedExGst * 100) / 100,
    totalInvoicedGst: Math.round(totalInvoicedGst * 100) / 100,
    totalInvoicedIncGst: Math.round(totalInvoicedIncGst * 100) / 100,
    totalCommissionExGst: Math.round(totalCommissionExGst * 100) / 100,
    totalCommissionGst: Math.round(totalCommissionGst * 100) / 100,
    totalCommissionIncGst: Math.round(totalCommissionIncGst * 100) / 100,
    franchisorRetainedExGst: Math.round(franchisorRetainedExGst * 100) / 100,
    franchisorEffectiveMarginPercent: effectiveMarginPercent,
    averageInvoiceValueExGst,
    totalInvoicesCount,
    paidInvoicesCount: paidCount,
    awaitingInvoicesCount: awaitingCount,
    collectionRatePercent,
    topFranchisee,
  };

  return {
    selectedMonth: activeMonth,
    availableMonths,
    kpis,
    byFranchisee,
    byState,
    byService,
    byInvoiceType,
    byCustomer,
    monthlyTrends,
    executiveCommentary: commentary,
    generatedAt: new Date().toISOString(),
  };
}
