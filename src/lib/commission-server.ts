import { Firestore } from 'firebase-admin/firestore';
import { FranchiseeBill } from './accounting-types';
import {
  MonthlyCommissionSummary,
  FranchiseeLeagueRow,
  computeMoMDelta,
  formatBillingMonth,
  buildFranchiseeLeagueRows,
  buildHistoricalMoMSeries,
  aggregateAllHistoricalSummaries,
  computeMonthlyCommissionSummary,
  isBillPaid,
  isBillVoided,
  isBillCredited,
  getEffectiveBillPayableIncGst,
  getEffectiveBillPayableExGst,
} from '@/components/franchisee-commission/commission-utils';
import type { UserProfile } from '@/lib/types';
import {
  filterInvoicesByOwnershipPeriod,
  isUnrestrictedInvoiceViewer,
} from '@/lib/invoice-visibility';
import { loadFranchiseeOwnershipRecords } from '@/lib/invoice-visibility-server';

export interface AllTimeOutstandingSummary {
  totalRemainingIncGst: number;
  totalRemainingExGst: number;
  unpaidBillsCount: number;
  totalPaidIncGst: number;
  totalPaidExGst: number;
  paidBillsCount: number;
  totalBillsCount: number;
  unpaidMonthsCount: number;
  oldestUnpaidMonth: string | null;
  latestUnpaidMonth: string | null;
  isLiveFromBills: boolean;
}

export interface CreditAdjustmentItem {
  id: string;
  recordType: 'Credit Memo' | 'Bill Credit';
  documentNumber: string;
  creditDate: string;
  creditMonth: string;
  invoiceDocumentNumber: string;
  linkedCreditMemoNumber?: string;
  customerName?: string;
  franchiseeId: string;
  franchiseeName: string;
  creditType: 'Full' | 'Partial';
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  linkedJournalEntryId?: string;
  lines?: any[];
}

export interface CommissionOverviewResponse {
  success: boolean;
  availableMonths: string[];
  selectedMonth: string;
  currentSummary: MonthlyCommissionSummary;
  historicalSeries: MonthlyCommissionSummary[];
  allTimeOutstanding: AllTimeOutstandingSummary;
  leagueRows: FranchiseeLeagueRow[];
  totalMatchingBills: number;
  isCapped: boolean;
  bills: FranchiseeBillSummary[];
  creditAdjustments?: CreditAdjustmentItem[];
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
    billCredits: Array.isArray(b.billCredits) ? b.billCredits : undefined,
    billCreditTotalExGst: Number(b.billCreditTotalExGst || 0),
    billCreditGstTotal: Number(b.billCreditGstTotal || 0),
    billCreditTotalIncGst: Number(b.billCreditTotalIncGst || 0),
    netBillPayableExGst:
      typeof b.netBillPayableExGst === 'number'
        ? b.netBillPayableExGst
        : Number(Math.max(0, Number(b.billSubtotalExGst || 0) - Number(b.billCreditTotalExGst || 0)).toFixed(2)),
    netBillPayableIncGst:
      typeof b.netBillPayableIncGst === 'number'
        ? b.netBillPayableIncGst
        : Number(Math.max(0, Number(b.billTotalIncGst || 0) - Number(b.billCreditTotalIncGst || 0)).toFixed(2)),
    hasPartialBillCredit: Boolean(b.hasPartialBillCredit),
    postTransferClawbackIncGst: Number(b.postTransferClawbackIncGst || 0),
    clawbackStatus: b.clawbackStatus || null,
  };
}

export function resolveViewerCommissionFranchiseeIds(
  viewerProfile: Partial<UserProfile> | null | undefined
): { restricted: boolean; allowedIds: string[] } {
  if (!viewerProfile || isUnrestrictedInvoiceViewer(viewerProfile)) {
    return { restricted: false, allowedIds: [] };
  }
  const ids = new Set<string>();
  const addId = (val: unknown) => {
    const clean = val !== undefined && val !== null ? String(val).trim() : '';
    if (clean) ids.add(clean);
  };

  addId(viewerProfile.franchiseeId);
  addId(viewerProfile.franchiseeInternalId);
  addId((viewerProfile as any).activeFranchiseeId);

  if (Array.isArray(viewerProfile.linkedFranchiseeIds)) {
    viewerProfile.linkedFranchiseeIds.forEach(addId);
  }
  if (Array.isArray(viewerProfile.historicalFranchiseeIds)) {
    viewerProfile.historicalFranchiseeIds.forEach(addId);
  }
  if (Array.isArray(viewerProfile.linkedFranchisees)) {
    viewerProfile.linkedFranchisees.forEach((item: any) => {
      if (item && typeof item === 'object') {
        addId(item.franchiseeId);
        addId(item.franchiseeInternalId);
      }
    });
  }

  return { restricted: true, allowedIds: Array.from(ids) };
}

async function queryCollectionByFranchiseeIds(
  db: Firestore,
  collectionName: string,
  franchiseeIds: string[],
  perChunkLimit?: number
): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  if (franchiseeIds.length === 0) return [];
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  const seen = new Set<string>();
  const CHUNK_SIZE = 30;

  for (let i = 0; i < franchiseeIds.length; i += CHUNK_SIZE) {
    const chunk = franchiseeIds.slice(i, i + CHUNK_SIZE);
    let q: FirebaseFirestore.Query =
      chunk.length === 1
        ? db.collection(collectionName).where('franchiseeId', '==', chunk[0])
        : db.collection(collectionName).where('franchiseeId', 'in', chunk);
    if (perChunkLimit) {
      q = q.limit(perChunkLimit);
    }
    const snap = await q.get().catch(() => null);
    if (snap && !snap.empty) {
      for (const d of snap.docs) {
        if (!seen.has(d.id)) {
          seen.add(d.id);
          docs.push(d);
        }
      }
    }
  }
  return docs;
}

async function fetchCreditAdjustments(
  db: Firestore,
  franchiseeFilter: string,
  allowedIds?: string[]
): Promise<CreditAdjustmentItem[]> {
  const isMulti = Array.isArray(allowedIds) && allowedIds.length > 0;
  const isFiltered = Boolean(franchiseeFilter && franchiseeFilter !== 'all');

  let cmDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  let bcDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];

  if (isMulti) {
    const targetIds = isFiltered
      ? allowedIds!.filter((id) => id === franchiseeFilter)
      : allowedIds!;
    [cmDocs, bcDocs] = await Promise.all([
      queryCollectionByFranchiseeIds(db, 'customer_credit_memos', targetIds, 200),
      queryCollectionByFranchiseeIds(db, 'franchisee_bill_credits', targetIds, 200),
    ]);
  } else {
    const cmQuery: FirebaseFirestore.Query = isFiltered
      ? db.collection('customer_credit_memos').where('franchiseeId', '==', franchiseeFilter).limit(200)
      : db.collection('customer_credit_memos').limit(200);
    const bcQuery: FirebaseFirestore.Query = isFiltered
      ? db.collection('franchisee_bill_credits').where('franchiseeId', '==', franchiseeFilter).limit(200)
      : db.collection('franchisee_bill_credits').limit(200);

    const [cmSnap, bcSnap] = await Promise.all([
      cmQuery.get().catch(() => null),
      bcQuery.get().catch(() => null),
    ]);
    cmDocs = cmSnap?.docs || [];
    bcDocs = bcSnap?.docs || [];
  }

  const items: CreditAdjustmentItem[] = [];
  cmDocs.forEach((doc) => {
    const d = doc.data() || {};
    items.push({
      id: doc.id,
      recordType: 'Credit Memo',
      documentNumber: String(d.creditMemoNumber || doc.id),
      creditDate: String(d.creditDate || ''),
      creditMonth: String(d.creditMonth || ''),
      invoiceDocumentNumber: String(d.invoiceDocumentNumber || d.linkedInvoiceId || ''),
      customerName: String(d.companyName || ''),
      franchiseeId: String(d.franchiseeId || ''),
      franchiseeName: String(d.franchiseeName || ''),
      creditType: d.creditType === 'Full' ? 'Full' : 'Partial',
      amountExGst: Number(d.amountExGst || 0),
      gstAmount: Number(d.gstAmount || 0),
      amountIncGst: Number(d.amountIncGst || 0),
      linkedJournalEntryId: d.linkedJournalEntryId ? String(d.linkedJournalEntryId) : undefined,
      lines: Array.isArray(d.lines) ? d.lines : [],
    });
  });
  bcDocs.forEach((doc) => {
    const d = doc.data() || {};
    items.push({
      id: doc.id,
      recordType: 'Bill Credit',
      documentNumber: String(d.billCreditNumber || doc.id),
      creditDate: String(d.creditDate || ''),
      creditMonth: String(d.creditMonth || ''),
      invoiceDocumentNumber: String(d.invoiceDocumentNumber || d.linkedBillId || ''),
      linkedCreditMemoNumber: d.linkedCreditMemoNumber ? String(d.linkedCreditMemoNumber) : undefined,
      franchiseeId: String(d.franchiseeId || ''),
      franchiseeName: String(d.franchiseeName || ''),
      creditType: d.creditType === 'Full' ? 'Full' : 'Partial',
      amountExGst: Number(d.amountExGst || 0),
      gstAmount: Number(d.gstAmount || 0),
      amountIncGst: Number(d.amountIncGst || 0),
      linkedJournalEntryId: d.linkedJournalEntryId ? String(d.linkedJournalEntryId) : undefined,
      lines: Array.isArray(d.lines) ? d.lines : [],
    });
  });

  return items.sort((a, b) => b.creditDate.localeCompare(a.creditDate));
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

  months.sort((a, b) => b.localeCompare(a)); // Descending: 2026-11, 2026-10...
  const latestSummaryMonth = months[0] || '';

  // Detect any newer billing months present in `franchisee_bills` that have not yet been
  // pre-aggregated into `franchisee_commission_summaries` (e.g., current month 2026-12).
  const newerBillsQuery: FirebaseFirestore.Query = latestSummaryMonth
    ? db.collection('franchisee_bills').where('billingMonth', '>', latestSummaryMonth)
    : db.collection('franchisee_bills');
  const newerSnap = await newerBillsQuery.get().catch(() => null);

  if (newerSnap && !newerSnap.empty) {
    const billsByMonth = new Map<string, FranchiseeBill[]>();
    newerSnap.docs.forEach((doc) => {
      const data = doc.data() as FranchiseeBill;
      if (isBillVoided(data)) return;
      const m = String(data.billingMonth || '').trim();
      if (!/^\d{4}-\d{2}$/.test(m) || summaries.has(m)) return;
      const list = billsByMonth.get(m) || [];
      list.push({ ...data, id: doc.id });
      billsByMonth.set(m, list);
    });

    for (const [m, monthBills] of billsByMonth.entries()) {
      const summary = computeMonthlyCommissionSummary(monthBills, m, 'all');
      const leagueRows = buildFranchiseeLeagueRows(monthBills, m);
      summaries.set(m, {
        ...summary,
        leagueRows,
        isLiveFallback: true,
      });
      months.push(m);
    }
  }

  const availableMonths = months.sort((a, b) => b.localeCompare(a));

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
    let creditedBillsCount = 0;
    let billCreditsEx = 0;
    let billCreditsInc = 0;
    let pendingClawbackInc = 0;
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
      creditedBillsCount = Number(currentDoc.creditedBillsCount || 0);
      billCreditsEx = Number(currentDoc.totalBillCreditsExGst || 0);
      billCreditsInc = Number(currentDoc.totalBillCreditsIncGst || 0);
      pendingClawbackInc = Number(currentDoc.pendingClawbackIncGst || 0);
      avgRate = Number(currentDoc.averageCommissionRate || 0);

      if (priorDoc) {
        priorCommEx = Number(
          priorDoc.netCommissionPayableExGst ??
            Math.max(0, Number(priorDoc.totalCommissionExGst || 0) - Number(priorDoc.totalBillCreditsExGst || 0))
        );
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
      creditedBillsCount = Number(curFran.creditedBillsCount || 0);
      billCreditsEx = Number(curFran.totalBillCreditsExGst || 0);
      billCreditsInc = Number(curFran.totalBillCreditsIncGst || 0);
      pendingClawbackInc = Number(curFran.pendingClawbackIncGst || 0);
      avgRate = 70; // Default standard split

      if (priorDoc) {
        const priorFran = priorDoc.franchiseeSummaries?.[franchiseeIdFilter] || {};
        priorCommEx = Number(
          priorFran.netCommissionPayableExGst ??
            Math.max(0, Number(priorFran.totalCommissionExGst || 0) - Number(priorFran.totalBillCreditsExGst || 0))
        );
        priorInvoiced = Number(priorFran.customerInvoicedExGst || 0);
      }
    }

    const marginPct = custInvoiced > 0 ? Number(((retainedEx / custInvoiced) * 100).toFixed(1)) : 0;
    const netCommEx = Number(Math.max(0, commEx - billCreditsEx).toFixed(2));
    const netCommInc = Number(Math.max(0, commInc - billCreditsInc).toFixed(2));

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
      creditedBillsCount,
      totalBillCreditsExGst: Number(billCreditsEx.toFixed(2)),
      totalBillCreditsIncGst: Number(billCreditsInc.toFixed(2)),
      netCommissionPayableExGst: netCommEx,
      netCommissionPayableIncGst: netCommInc,
      pendingClawbackIncGst: Number(pendingClawbackInc.toFixed(2)),
      averageCommissionRate: avgRate,
      momDeltaCommissionExGst: priorM ? computeMoMDelta(netCommEx, priorCommEx) : undefined,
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
    viewerProfile?: Partial<UserProfile> | null;
  }
): Promise<CommissionOverviewResponse> {
  const {
    month = 'latest',
    franchiseeId = 'all',
    status = 'all',
    includeBills = false,
    forceRefresh = false,
    viewerProfile = null,
  } = options;

  const effectiveFranFilter = (franchiseeId || 'all').trim();
  const effectiveStatusFilter = (status || 'all').trim();
  const MAX_BILLS_LIMIT = 6000;

  const viewerScope = resolveViewerCommissionFranchiseeIds(viewerProfile);

  // When scoped to a specific franchisee OR a Franchisee user (active or historical),
  // compute all metrics, historical series, available months, and all-time outstanding directly from live `franchisee_bills`.
  if (viewerScope.restricted || effectiveFranFilter !== 'all') {
    const targetIds = viewerScope.restricted
      ? effectiveFranFilter !== 'all'
        ? viewerScope.allowedIds.filter((id) => id === effectiveFranFilter)
        : viewerScope.allowedIds
      : [effectiveFranFilter];

    const [billDocs, franOwnership] = await Promise.all([
      queryCollectionByFranchiseeIds(db, 'franchisee_bills', targetIds),
      viewerScope.restricted ? loadFranchiseeOwnershipRecords(db) : Promise.resolve([]),
    ]);

    const rawBills: FranchiseeBillSummary[] = [];
    billDocs.forEach((d) => {
      const raw = d.data();
      if (isBillVoided(raw)) return;
      rawBills.push(sanitizeBillSummary({ id: d.id, ...raw }));
    });

    const allFranBills: FranchiseeBillSummary[] =
      viewerScope.restricted && viewerProfile
        ? filterInvoicesByOwnershipPeriod(rawBills, viewerProfile, franOwnership)
        : rawBills;

    const monthSet = new Set<string>();
    const unpaidMonths = new Set<string>();

    let totalRemainingIncGst = 0;
    let totalRemainingExGst = 0;
    let unpaidBillsCount = 0;
    let totalPaidIncGst = 0;
    let totalPaidExGst = 0;
    let paidBillsCount = 0;

    allFranBills.forEach((bill) => {
      const m = String(bill.billingMonth || '').trim();
      if (/^\d{4}-\d{2}$/.test(m)) {
        monthSet.add(m);
      }

      const isCredited = isBillCredited(bill);
      const incGst = getEffectiveBillPayableIncGst(bill);
      const exGst = getEffectiveBillPayableExGst(bill);
      if (isCredited) {
        // Fully credited bills have 0 remaining payable
      } else if (isBillPaid(bill)) {
        totalPaidIncGst += incGst;
        totalPaidExGst += exGst;
        paidBillsCount += 1;
      } else {
        totalRemainingIncGst += incGst;
        totalRemainingExGst += exGst;
        unpaidBillsCount += 1;
        if (/^\d{4}-\d{2}$/.test(m)) {
          unpaidMonths.add(m);
        }
      }
    });

    const summaryFranKey =
      effectiveFranFilter !== 'all' ? effectiveFranFilter : targetIds[0] || 'scoped';

    const availableMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
    let resolvedMonth = month.trim();
    if (resolvedMonth === 'latest' || resolvedMonth === '') {
      resolvedMonth = availableMonths[0] || 'all';
    }

    const historicalSeries = buildHistoricalMoMSeries(allFranBills as any, summaryFranKey);

    let currentSummary: MonthlyCommissionSummary;
    if (resolvedMonth === 'all') {
      currentSummary = aggregateAllHistoricalSummaries(historicalSeries);
    } else {
      currentSummary =
        historicalSeries.find((s) => s.month === resolvedMonth) ||
        computeMonthlyCommissionSummary(
          allFranBills.filter((b) => b.billingMonth === resolvedMonth) as any,
          resolvedMonth,
          summaryFranKey
        );
    }

    const sortedUnpaidMonths = Array.from(unpaidMonths).sort((a, b) => a.localeCompare(b));
    const allTimeOutstanding: AllTimeOutstandingSummary = {
      totalRemainingIncGst: Number(totalRemainingIncGst.toFixed(2)),
      totalRemainingExGst: Number(totalRemainingExGst.toFixed(2)),
      unpaidBillsCount,
      totalPaidIncGst: Number(totalPaidIncGst.toFixed(2)),
      totalPaidExGst: Number(totalPaidExGst.toFixed(2)),
      paidBillsCount,
      totalBillsCount: allFranBills.length,
      unpaidMonthsCount: sortedUnpaidMonths.length,
      oldestUnpaidMonth: sortedUnpaidMonths[0] || null,
      latestUnpaidMonth: sortedUnpaidMonths[sortedUnpaidMonths.length - 1] || null,
      isLiveFromBills: true,
    };

    let returnedBills: FranchiseeBillSummary[] = [];
    let totalMatchingBills = 0;
    let isCapped = false;

    if (includeBills) {
      const matching = allFranBills.filter((b) => {
        if (resolvedMonth !== 'all' && b.billingMonth !== resolvedMonth) return false;
        if (effectiveStatusFilter !== 'all') {
          const paid = isBillPaid(b);
          if (effectiveStatusFilter === 'paid' && !paid) return false;
          if (effectiveStatusFilter === 'awaiting' && paid) return false;
        }
        return true;
      });
      totalMatchingBills = matching.length;
      isCapped = matching.length > MAX_BILLS_LIMIT;
      returnedBills = isCapped ? matching.slice(0, MAX_BILLS_LIMIT) : matching;
    }

    const rawCreditAdjustments = await fetchCreditAdjustments(
      db,
      effectiveFranFilter,
      viewerScope.restricted ? viewerScope.allowedIds : undefined
    );
    const creditAdjustments =
      viewerScope.restricted && viewerProfile
        ? filterInvoicesByOwnershipPeriod(rawCreditAdjustments, viewerProfile, franOwnership)
        : rawCreditAdjustments;

    return {
      success: true,
      availableMonths,
      selectedMonth: resolvedMonth,
      currentSummary,
      historicalSeries,
      allTimeOutstanding,
      leagueRows: [],
      totalMatchingBills,
      isCapped,
      bills: returnedBills,
      creditAdjustments,
    };
  }

  const { availableMonths, summaries } = await getOrFetchMonthlySummaries(db, forceRefresh);

  // Resolve target month ('latest' -> latest available month)
  let resolvedMonth = month.trim();
  if (resolvedMonth === 'latest' || resolvedMonth === '') {
    resolvedMonth = availableMonths[0] || 'all';
  }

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
    leagueRows = targetDoc.leagueRows.map((r: any) => ({ ...r }));
  }

  // Fallback: If pre-aggregated summaries haven't been re-synced with bill credit fields yet,
  // query only bills that have billCreditTotalIncGst > 0 and patch series + leagueRows in memory.
  const summariesHaveBillCredits = Array.from(summaries.values()).some(
    (d) => typeof d?.totalBillCreditsIncGst === 'number'
  );
  if (!summariesHaveBillCredits) {
    const creditedSnap = await db
      .collection('franchisee_bills')
      .where('billCreditTotalIncGst', '>', 0)
      .get()
      .catch(() => null);

    if (creditedSnap && !creditedSnap.empty) {
      const monthCreditMap = new Map<
        string,
        {
          bcEx: number;
          bcInc: number;
          creditedCount: number;
          paidReductionInc: number;
          awaitingReductionInc: number;
          paidCountReduction: number;
          awaitingCountReduction: number;
        }
      >();
      const franCreditMap = new Map<
        string,
        {
          bcEx: number;
          bcInc: number;
          creditedCount: number;
          paidReductionInc: number;
          awaitingReductionInc: number;
          paidCountReduction: number;
          awaitingCountReduction: number;
        }
      >();

      creditedSnap.docs.forEach((doc) => {
        const raw = doc.data();
        if (isBillVoided(raw)) return;
        const m = String(raw.billingMonth || '').trim();
        const franId = String(raw.franchiseeId || raw.franchiseeName || 'UNKNOWN').trim();
        const bcEx = Number(raw.billCreditTotalExGst || 0);
        const bcInc = Number(raw.billCreditTotalIncGst || 0);
        const grossInc = Number(raw.billTotalIncGst || 0);
        const netInc = getEffectiveBillPayableIncGst(raw);
        const reductionInc = Math.max(0, grossInc - netInc);
        const fullyCredited = isBillCredited(raw);
        const wasPaid = isBillPaid(raw);

        if (m) {
          const curM = monthCreditMap.get(m) || {
            bcEx: 0,
            bcInc: 0,
            creditedCount: 0,
            paidReductionInc: 0,
            awaitingReductionInc: 0,
            paidCountReduction: 0,
            awaitingCountReduction: 0,
          };
          curM.bcEx += bcEx;
          curM.bcInc += bcInc;
          if (fullyCredited) {
            curM.creditedCount += 1;
            if (wasPaid) curM.paidCountReduction += 1;
            else curM.awaitingCountReduction += 1;
          }
          if (wasPaid) curM.paidReductionInc += reductionInc;
          else curM.awaitingReductionInc += reductionInc;
          monthCreditMap.set(m, curM);
        }

        if (resolvedMonth === 'all' || m === resolvedMonth) {
          const curF = franCreditMap.get(franId) || {
            bcEx: 0,
            bcInc: 0,
            creditedCount: 0,
            paidReductionInc: 0,
            awaitingReductionInc: 0,
            paidCountReduction: 0,
            awaitingCountReduction: 0,
          };
          curF.bcEx += bcEx;
          curF.bcInc += bcInc;
          if (fullyCredited) {
            curF.creditedCount += 1;
            if (wasPaid) curF.paidCountReduction += 1;
            else curF.awaitingCountReduction += 1;
          }
          if (wasPaid) curF.paidReductionInc += reductionInc;
          else curF.awaitingReductionInc += reductionInc;
          franCreditMap.set(franId, curF);
        }
      });

      for (const s of historicalSeries) {
        const mc = monthCreditMap.get(s.month);
        if (!mc) continue;
        s.totalBillCreditsExGst = Number(mc.bcEx.toFixed(2));
        s.totalBillCreditsIncGst = Number(mc.bcInc.toFixed(2));
        s.creditedBillsCount = mc.creditedCount;
        s.netCommissionPayableExGst = Number(Math.max(0, s.totalCommissionExGst - mc.bcEx).toFixed(2));
        s.netCommissionPayableIncGst = Number(Math.max(0, s.totalCommissionIncGst - mc.bcInc).toFixed(2));
        s.paidCommissionIncGst = Number(Math.max(0, s.paidCommissionIncGst - mc.paidReductionInc).toFixed(2));
        s.awaitingCommissionIncGst = Number(Math.max(0, s.awaitingCommissionIncGst - mc.awaitingReductionInc).toFixed(2));
        s.paidBillsCount = Math.max(0, s.paidBillsCount - mc.paidCountReduction);
        s.awaitingBillsCount = Math.max(0, s.awaitingBillsCount - mc.awaitingCountReduction);
      }

      for (const row of leagueRows) {
        const fc = franCreditMap.get(row.franchiseeId);
        if (!fc) continue;
        row.totalBillCreditsExGst = Number(fc.bcEx.toFixed(2));
        row.totalBillCreditsIncGst = Number(fc.bcInc.toFixed(2));
        row.creditedBillsCount = fc.creditedCount;
        row.netCommissionPayableExGst = Number(Math.max(0, row.totalCommissionExGst - fc.bcEx).toFixed(2));
        row.netCommissionPayableIncGst = Number(Math.max(0, row.totalCommissionIncGst - fc.bcInc).toFixed(2));
        row.paidCommissionIncGst = Number(Math.max(0, row.paidCommissionIncGst - fc.paidReductionInc).toFixed(2));
        row.awaitingCommissionIncGst = Number(Math.max(0, row.awaitingCommissionIncGst - fc.awaitingReductionInc).toFixed(2));
        row.paidBillsCount = Math.max(0, row.paidBillsCount - fc.paidCountReduction);
        row.awaitingBillsCount = Math.max(0, row.awaitingBillsCount - fc.awaitingCountReduction);
      }
      leagueRows.sort(
        (a, b) =>
          (b.netCommissionPayableExGst ?? b.totalCommissionExGst) -
          (a.netCommissionPayableExGst ?? a.totalCommissionExGst)
      );
    }
  }

  // 1b. Compute All-Time Outstanding across all months in summaries
  let netRemainingInc = 0;
  let netRemainingEx = 0;
  let netUnpaidBills = 0;
  let netPaidInc = 0;
  let netPaidEx = 0;
  let netPaidBills = 0;
  let netTotalBills = 0;
  const netUnpaidMonths: string[] = [];

  for (const s of historicalSeries) {
    const awaitingInc = Number(s.awaitingCommissionIncGst || 0);
    const paidInc = Number(s.paidCommissionIncGst || 0);
    const totalInc = Number(s.netCommissionPayableIncGst ?? s.totalCommissionIncGst ?? 0);
    const totalEx = Number(s.netCommissionPayableExGst ?? s.totalCommissionExGst ?? 0);
    const exRatio = totalInc > 0 ? totalEx / totalInc : 1 / 1.1;

    netRemainingInc += awaitingInc;
    netRemainingEx += awaitingInc * exRatio;
    netUnpaidBills += Number(s.awaitingBillsCount || 0);
    netPaidInc += paidInc;
    netPaidEx += paidInc * exRatio;
    netPaidBills += Number(s.paidBillsCount || 0);
    netTotalBills += Number(s.billsCount || 0);
    if (awaitingInc > 0 || Number(s.awaitingBillsCount || 0) > 0) {
      netUnpaidMonths.push(s.month);
    }
  }
  netUnpaidMonths.sort((a, b) => a.localeCompare(b));

  const allTimeOutstanding: AllTimeOutstandingSummary = {
    totalRemainingIncGst: Number(netRemainingInc.toFixed(2)),
    totalRemainingExGst: Number(netRemainingEx.toFixed(2)),
    unpaidBillsCount: netUnpaidBills,
    totalPaidIncGst: Number(netPaidInc.toFixed(2)),
    totalPaidExGst: Number(netPaidEx.toFixed(2)),
    paidBillsCount: netPaidBills,
    totalBillsCount: netTotalBills,
    unpaidMonthsCount: netUnpaidMonths.length,
    oldestUnpaidMonth: netUnpaidMonths[0] || null,
    latestUnpaidMonth: netUnpaidMonths[netUnpaidMonths.length - 1] || null,
    isLiveFromBills: false,
  };

  // 3. Current Summary
  const currentSummary =
    resolvedMonth === 'all'
      ? aggregateAllHistoricalSummaries(historicalSeries)
      : historicalSeries.find((s) => s.month === resolvedMonth) ||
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

  if (includeBills) {
    let query: FirebaseFirestore.Query = db.collection('franchisee_bills');

    if (resolvedMonth !== 'all') {
      query = query.where('billingMonth', '==', resolvedMonth);
    }

    const snap = await query.get();
    const matching: FranchiseeBillSummary[] = [];

    snap.docs.forEach((d) => {
      const b = d.data();
      if (isBillVoided(b)) return;
      if (resolvedMonth !== 'all' && b.billingMonth !== resolvedMonth) return;

      if (effectiveStatusFilter !== 'all') {
        const isPaid = isBillPaid(b);
        if (effectiveStatusFilter === 'paid' && !isPaid) return;
        if (effectiveStatusFilter === 'awaiting' && isPaid) return;
      }

      matching.push(sanitizeBillSummary({ id: d.id, ...b }));
    });

    totalMatchingBills = matching.length;
    isCapped = matching.length > MAX_BILLS_LIMIT;
    returnedBills = isCapped ? matching.slice(0, MAX_BILLS_LIMIT) : matching;
  }

  const creditAdjustments = await fetchCreditAdjustments(db, effectiveFranFilter);

  return {
    success: true,
    availableMonths,
    selectedMonth: resolvedMonth,
    currentSummary,
    historicalSeries,
    allTimeOutstanding,
    leagueRows,
    totalMatchingBills,
    isCapped,
    bills: returnedBills,
    creditAdjustments,
  };
}
