import { Firestore } from 'firebase-admin/firestore';
import { FranchiseeBill } from './accounting-types';
import {
  MonthlyCommissionSummary,
  FranchiseeLeagueRow,
  computeMoMDelta,
  formatBillingMonth,
  buildFranchiseeLeagueRows,
  computeMonthlyCommissionSummary,
} from '@/components/franchisee-commission/commission-utils';

export interface CommissionOverviewResponse {
  success: boolean;
  availableMonths: string[];
  selectedMonth: string;
  currentSummary: MonthlyCommissionSummary;
  historicalSeries: MonthlyCommissionSummary[];
  leagueRows: FranchiseeLeagueRow[];
  totalMatchingBills: number;
  isCapped: boolean;
  bills: FranchiseeBillSummary[];
  error?: string;
}

export type FranchiseeBillSummary = Omit<FranchiseeBill, 'lines' | 'lineItems'>;

export function sanitizeBillSummary(b: any): FranchiseeBillSummary {
  const { lines, lineItems, ...rest } = b;
  return {
    ...rest,
    id: String(b.id || ''),
    billNumber: String(b.billNumber || b.billDocumentNumber || b.id || ''),
    linkedInvoiceId: String(b.linkedInvoiceId || ''),
    linkedInvoiceDocumentId: b.linkedInvoiceDocumentId ? String(b.linkedInvoiceDocumentId) : undefined,
    linkedCompanyId: b.linkedCompanyId ? String(b.linkedCompanyId) : undefined,
    customerId: b.customerId ? String(b.customerId) : undefined,
    customerName: b.customerName ? String(b.customerName) : 'Direct Customer',
    franchiseeId: String(b.franchiseeId || ''),
    franchiseeName: String(b.franchiseeName || 'Unassigned'),
    franchiseeDefaultCommissionRate: Number(b.franchiseeDefaultCommissionRate ?? 0.7),
    commissionRatePercent: Number(b.commissionRatePercent ?? 70),
    invoiceDate: b.invoiceDate ? String(b.invoiceDate) : undefined,
    billingMonth: String(b.billingMonth || ''),
    billDate: b.billDate ? String(b.billDate) : '',
    dueDate: b.dueDate ? String(b.dueDate) : null,
    customerInvoiceSubtotalExGst: Number(b.customerInvoiceSubtotalExGst || 0),
    customerInvoiceGstTotal: Number(b.customerInvoiceGstTotal || 0),
    customerInvoiceTotalIncGst: Number(b.customerInvoiceTotalIncGst || 0),
    billSubtotalExGst: Number(b.billSubtotalExGst || 0),
    billGstTotal: Number(b.billGstTotal || 0),
    billTotalIncGst: Number(b.billTotalIncGst || 0),
    franchisorRetainedExGst: Number(b.franchisorRetainedExGst || 0),
    franchisorEffectiveMarginPercent: Number(b.franchisorEffectiveMarginPercent || 0),
    status: b.status,
    customerInvoiceStatus: b.customerInvoiceStatus,
    amountPaidExGst: Number(b.amountPaidExGst || 0),
    amountPaidIncGst: Number(b.amountPaidIncGst || 0),
    amountOutstandingIncGst: Number(b.amountOutstandingIncGst || 0),
    paidAt: b.paidAt ? String(b.paidAt) : null,
    paymentDate: b.paymentDate ? String(b.paymentDate) : null,
    paymentReference: b.paymentReference ? String(b.paymentReference) : null,
  };
}

// In-memory cache for Commission rollups (10 minute TTL)
const COMMISSION_ROLLUP_CACHE_TTL_MS = 600_000;

interface CachedSummaryMap {
  timestamp: number;
  availableMonths: string[];
  summaries: Map<string, any>;
}

let cachedSummaries: CachedSummaryMap | null = null;

export function invalidateCommissionCache(): void {
  cachedSummaries = null;
}

/**
 * Loads pre-aggregated monthly summary documents from `franchisee_commission_summaries`.
 * Reads only 17 documents (< 300ms) and caches in memory for 10 minutes (0ms).
 */
async function getOrFetchMonthlySummaries(
  db: Firestore,
  forceRefresh = false
): Promise<{ availableMonths: string[]; summaries: Map<string, any> }> {
  if (
    !forceRefresh &&
    cachedSummaries &&
    Date.now() - cachedSummaries.timestamp < COMMISSION_ROLLUP_CACHE_TTL_MS
  ) {
    return {
      availableMonths: cachedSummaries.availableMonths,
      summaries: cachedSummaries.summaries,
    };
  }

  const snap = await db.collection('franchisee_commission_summaries').get();
  const summaries = new Map<string, any>();
  const months: string[] = [];

  snap.docs.forEach((doc) => {
    const data = doc.data();
    summaries.set(doc.id, data);
    months.push(doc.id);
  });

  const availableMonths = months.sort((a, b) => b.localeCompare(a)); // Descending: 2026-11, 2026-10...

  cachedSummaries = {
    timestamp: Date.now(),
    availableMonths,
    summaries,
  };

  return { availableMonths, summaries };
}

/**
 * Builds chronological historical MoM series from pre-aggregated summaries.
 */
function buildHistoricalSeriesFromSummaries(
  availableMonths: string[],
  summaries: Map<string, any>,
  franchiseeIdFilter: string
): MonthlyCommissionSummary[] {
  // Chronological order: 2025-07, 2025-08...
  const chronologicalMonths = [...availableMonths].sort((a, b) => a.localeCompare(b));
  const series: MonthlyCommissionSummary[] = [];

  for (let i = 0; i < chronologicalMonths.length; i++) {
    const m = chronologicalMonths[i];
    const priorM = i > 0 ? chronologicalMonths[i - 1] : '';
    const currentDoc = summaries.get(m);
    const priorDoc = priorM ? summaries.get(priorM) : null;

    if (!currentDoc) continue;

    let custInvoiced = 0;
    let commEx = 0;
    let commInc = 0;
    let paidInc = 0;
    let awaitingInc = 0;
    let retainedEx = 0;
    let billsCount = 0;
    let paidBillsCount = 0;
    let awaitingBillsCount = 0;
    let avgRate = 0;

    let priorCommEx = 0;
    let priorInvoiced = 0;

    if (franchiseeIdFilter === 'all') {
      custInvoiced = Number(currentDoc.customerInvoicedExGst || 0);
      commEx = Number(currentDoc.totalCommissionExGst || 0);
      commInc = Number(currentDoc.totalCommissionIncGst || 0);
      paidInc = Number(currentDoc.paidCommissionIncGst || 0);
      awaitingInc = Number(currentDoc.awaitingCommissionIncGst || 0);
      retainedEx = Number(currentDoc.franchisorRetainedExGst || 0);
      billsCount = Number(currentDoc.billsCount || 0);
      paidBillsCount = Number(currentDoc.paidBillsCount || 0);
      awaitingBillsCount = Number(currentDoc.awaitingBillsCount || 0);
      avgRate = Number(currentDoc.averageCommissionRate || 0);

      if (priorDoc) {
        priorCommEx = Number(priorDoc.totalCommissionExGst || 0);
        priorInvoiced = Number(priorDoc.customerInvoicedExGst || 0);
      }
    } else {
      // Franchisee-scoped aggregation from franchiseeSummaries map
      const curFran = currentDoc.franchiseeSummaries?.[franchiseeIdFilter] || {};
      custInvoiced = Number(curFran.customerInvoicedExGst || 0);
      commEx = Number(curFran.totalCommissionExGst || 0);
      commInc = Number(curFran.totalCommissionIncGst || 0);
      paidInc = Number(curFran.paidCommissionIncGst || 0);
      awaitingInc = Number(curFran.awaitingCommissionIncGst || 0);
      retainedEx = Number(curFran.franchisorRetainedExGst || 0);
      billsCount = Number(curFran.billsCount || 0);
      paidBillsCount = Number(curFran.paidBillsCount || 0);
      awaitingBillsCount = Number(curFran.awaitingBillsCount || 0);
      avgRate = 70; // Default standard split

      if (priorDoc) {
        const priorFran = priorDoc.franchiseeSummaries?.[franchiseeIdFilter] || {};
        priorCommEx = Number(priorFran.totalCommissionExGst || 0);
        priorInvoiced = Number(priorFran.customerInvoicedExGst || 0);
      }
    }

    const marginPct = custInvoiced > 0 ? Number(((retainedEx / custInvoiced) * 100).toFixed(1)) : 0;

    series.push({
      month: m,
      formattedMonth: formatBillingMonth(m),
      customerInvoicedExGst: Number(custInvoiced.toFixed(2)),
      totalCommissionExGst: Number(commEx.toFixed(2)),
      totalCommissionIncGst: Number(commInc.toFixed(2)),
      paidCommissionIncGst: Number(paidInc.toFixed(2)),
      awaitingCommissionIncGst: Number(awaitingInc.toFixed(2)),
      franchisorRetainedExGst: Number(retainedEx.toFixed(2)),
      retainedMarginPercent: marginPct,
      billsCount,
      paidBillsCount,
      awaitingBillsCount,
      averageCommissionRate: avgRate,
      momDeltaCommissionExGst: priorM ? computeMoMDelta(commEx, priorCommEx) : undefined,
      momDeltaRevenueExGst: priorM ? computeMoMDelta(custInvoiced, priorInvoiced) : undefined,
    });
  }

  return series;
}

/**
 * Main optimized server function for Franchisee Commission overview.
 * Supports progressive loading:
 * - includeBills: false -> reads pre-aggregated summaries in < 50ms, returns 0 bills
 * - includeBills: true  -> reads only the active month's/franchisee's bills in ~500ms
 */
export async function getCommissionOverview(
  db: Firestore,
  options: {
    month?: string;
    franchiseeId?: string;
    status?: string;
    includeBills?: boolean;
    forceRefresh?: boolean;
  }
): Promise<CommissionOverviewResponse> {
  const {
    month = 'latest',
    franchiseeId = 'all',
    status = 'all',
    includeBills = false,
    forceRefresh = false,
  } = options;

  const { availableMonths, summaries } = await getOrFetchMonthlySummaries(db, forceRefresh);

  // Resolve target month ('latest' -> latest available month)
  let resolvedMonth = month.trim();
  if (resolvedMonth === 'latest' || resolvedMonth === '') {
    resolvedMonth = availableMonths[0] || 'all';
  }

  const effectiveFranFilter = (franchiseeId || 'all').trim();
  const effectiveStatusFilter = (status || 'all').trim();

  // 1. Build Historical Series across all months
  const historicalSeries = buildHistoricalSeriesFromSummaries(
    availableMonths,
    summaries,
    effectiveFranFilter
  );

  // 2. Build League Rows for resolvedMonth
  const targetDoc = summaries.get(resolvedMonth) || summaries.get(availableMonths[0]);
  let leagueRows: FranchiseeLeagueRow[] = [];
  if (targetDoc && Array.isArray(targetDoc.leagueRows)) {
    leagueRows = targetDoc.leagueRows;
  }

  // 3. Current Summary
  const currentSummary =
    historicalSeries.find((s) => s.month === resolvedMonth) ||
    historicalSeries[historicalSeries.length - 1] || {
      month: resolvedMonth,
      formattedMonth: formatBillingMonth(resolvedMonth),
      customerInvoicedExGst: 0,
      totalCommissionExGst: 0,
      totalCommissionIncGst: 0,
      paidCommissionIncGst: 0,
      awaitingCommissionIncGst: 0,
      franchisorRetainedExGst: 0,
      retainedMarginPercent: 0,
      billsCount: 0,
      paidBillsCount: 0,
      awaitingBillsCount: 0,
      averageCommissionRate: 0,
    };

  // 4. Bills (Only fetched when includeBills=true)
  let returnedBills: FranchiseeBillSummary[] = [];
  let totalMatchingBills = 0;
  let isCapped = false;
  const MAX_BILLS_LIMIT = 6000;

  if (includeBills) {
    let query: FirebaseFirestore.Query = db.collection('franchisee_bills');

    // Scope query by franchiseeId if specified (Franchisee persona or filter)
    if (effectiveFranFilter !== 'all') {
      query = query.where('franchiseeId', '==', effectiveFranFilter);
    } else if (resolvedMonth !== 'all') {
      // Scope query by billingMonth if specified
      query = query.where('billingMonth', '==', resolvedMonth);
    }

    const snap = await query.get();
    const matching: FranchiseeBillSummary[] = [];

    snap.docs.forEach((d) => {
      const b = d.data();
      if (b.status === 'Voided') return;

      // In-memory post-filter in case month and franchiseeId were both specified
      if (resolvedMonth !== 'all' && b.billingMonth !== resolvedMonth) return;
      if (
        effectiveFranFilter !== 'all' &&
        String(b.franchiseeId) !== effectiveFranFilter &&
        String(b.franchiseeName || '').toLowerCase() !== effectiveFranFilter.toLowerCase()
      ) {
        return;
      }

      if (effectiveStatusFilter !== 'all') {
        const isPaid = b.status === 'Paid' || b.customerInvoiceStatus === 'Paid';
        if (effectiveStatusFilter === 'paid' && !isPaid) return false;
        if (effectiveStatusFilter === 'awaiting' && isPaid) return false;
      }

      matching.push(sanitizeBillSummary({ id: d.id, ...b }));
    });

    totalMatchingBills = matching.length;
    isCapped = matching.length > MAX_BILLS_LIMIT;
    returnedBills = isCapped ? matching.slice(0, MAX_BILLS_LIMIT) : matching;
  }

  return {
    success: true,
    availableMonths,
    selectedMonth: resolvedMonth,
    currentSummary,
    historicalSeries,
    leagueRows,
    totalMatchingBills,
    isCapped,
    bills: returnedBills,
  };
}
