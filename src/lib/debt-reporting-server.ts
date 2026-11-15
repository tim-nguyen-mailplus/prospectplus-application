import { Firestore } from 'firebase-admin/firestore';
import { format, parseISO, isValid, subDays, eachDayOfInterval, differenceInCalendarDays } from 'date-fns';
import { DebtCallNote, DebtCallOutcome } from './debt-management-types';
import {
  CollectorPerformanceRow,
  DebtCallOutcomeCategory,
  DebtFunnelStage,
  DebtOutcomeBreakdownRow,
  DebtReportingFilterOption,
  DebtReportingFilters,
  DebtReportingKPIs,
  DebtReportingResponse,
  DebtReportingTrendPoint,
  PostCallPaidInvoiceRow,
  PromiseToPayRow,
} from './debt-reporting-types';

export interface RawPaidInvoiceRecord {
  invoiceId: string;
  invoiceDocumentID: string;
  companyId: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
  invoiceTotal: number;
  paidAtIso: string; // Full ISO or YYYY-MM-DD
  paidDate: string;  // YYYY-MM-DD
}

export interface RawCompanyMeta {
  companyId: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
}

const PHONE_CALL_OUTCOMES = new Set<DebtCallOutcome>([
  'Spoke - Payment Promised',
  'Spoke - Payment Disputed',
  'Spoke - Customer Hardship',
  'Left Voicemail',
  'No Answer',
]);

const CONNECTED_CALL_OUTCOMES = new Set<DebtCallOutcome>([
  'Spoke - Payment Promised',
  'Spoke - Payment Disputed',
  'Spoke - Customer Hardship',
]);

const ATTRIBUTION_ELIGIBLE_OUTCOMES = new Set<DebtCallOutcome>([
  'Spoke - Payment Promised',
  'Spoke - Payment Disputed',
  'Spoke - Customer Hardship',
  'Left Voicemail',
  'No Answer',
  'Sent Email / SMS',
  'Fee Concession Applied',
  'Escalated to CS',
]);

export function classifyCallOutcome(outcome: DebtCallOutcome): DebtCallOutcomeCategory {
  if (CONNECTED_CALL_OUTCOMES.has(outcome)) return 'connected_call';
  if (outcome === 'Left Voicemail' || outcome === 'No Answer') return 'attempt_no_contact';
  if (outcome === 'Sent Email / SMS') return 'digital_outreach';
  if (outcome === 'Escalated to CS') return 'escalation';
  if (outcome === 'Fee Concession Applied') return 'concession';
  return 'internal_note';
}

export function normalizeDateOnly(raw: any): string {
  if (!raw) return '';
  if (typeof raw?.toDate === 'function') {
    const d = raw.toDate();
    return isValid(d) ? format(d, 'yyyy-MM-dd') : '';
  }
  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const auMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (auMatch) {
    const [, dd, mm, yyyy] = auMatch;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  return isValid(parsed) ? format(parsed, 'yyyy-MM-dd') : '';
}

export function normalizeIsoTimestamp(raw: any): string {
  if (!raw) return '';
  if (typeof raw?.toDate === 'function') {
    const d = raw.toDate();
    return isValid(d) ? d.toISOString() : '';
  }
  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T12:00:00.000Z`;
  const parsed = new Date(s);
  return isValid(parsed) ? parsed.toISOString() : '';
}

function isInvoiceMarkedPaid(inv: any): boolean {
  if (!inv) return false;
  const rawStatus = String(inv.status || inv.invoiceStatus || '').trim().toLowerCase();
  if (rawStatus === 'credited') return false;
  const isExplicitlyUnpaid = rawStatus === 'unpaid' || rawStatus.includes('unpaid');
  const isPaidStatus =
    !isExplicitlyUnpaid &&
    (rawStatus === 'paid' ||
      rawStatus === 'paid in full' ||
      rawStatus === 'fully paid' ||
      rawStatus === 'settled' ||
      rawStatus.startsWith('paid') ||
      rawStatus.endsWith('paid') ||
      rawStatus.includes('paid in full') ||
      rawStatus.includes('closed - paid'));

  return Boolean(
    isPaidStatus ||
      inv.paidAt ||
      inv.paidDate ||
      inv.isPaid === true ||
      inv.isPaid === 'yes' ||
      inv.isPaid === 'Yes' ||
      inv.accountingPaid === true
  );
}

/**
 * Pure, unit-testable aggregation & attribution engine for Debt & Collections Reporting.
 */
export function computeDebtReportingMetrics(params: {
  notes: DebtCallNote[];
  paidInvoices: RawPaidInvoiceRecord[];
  companiesMeta: Map<string, RawCompanyMeta>;
  filters: DebtReportingFilters;
  todayStr?: string;
}): DebtReportingResponse {
  const { notes, paidInvoices, companiesMeta, filters } = params;
  const todayStr = params.todayStr || format(new Date(), 'yyyy-MM-dd');
  const { startDate, endDate, attributionWindowDays, collectorUid, franchiseeId } = filters;

  // Build available filter options from all observed notes/invoices before applying collector/franchisee filters
  const collectorOptionsMap = new Map<string, string>();
  for (const n of notes) {
    if (n.authorUid && n.authorName) {
      collectorOptionsMap.set(n.authorUid, n.authorName);
    }
  }
  const franchiseeOptionsMap = new Map<string, string>();
  for (const meta of companiesMeta.values()) {
    if (meta.franchiseeId && meta.franchiseeName) {
      franchiseeOptionsMap.set(meta.franchiseeId, meta.franchiseeName);
    }
  }
  for (const inv of paidInvoices) {
    if (inv.franchiseeId && inv.franchiseeName) {
      franchiseeOptionsMap.set(inv.franchiseeId, inv.franchiseeName);
    }
  }

  const availableCollectors: DebtReportingFilterOption[] = Array.from(collectorOptionsMap.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }));

  const availableFranchisees: DebtReportingFilterOption[] = Array.from(franchiseeOptionsMap.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }));

  // Helper to resolve company metadata
  const getCompanyMeta = (companyId: string): RawCompanyMeta => {
    return (
      companiesMeta.get(companyId) || {
        companyId,
        companyName: companyId,
        franchiseeId: '',
        franchiseeName: 'Unassigned Franchisee',
      }
    );
  };

  // Filter notes by franchisee & collector if requested
  const matchesFranchisee = (companyId: string, invFranchiseeId?: string) => {
    if (!franchiseeId || franchiseeId === 'all') return true;
    const meta = companiesMeta.get(companyId);
    const resolvedFid = invFranchiseeId || meta?.franchiseeId || '';
    return resolvedFid === franchiseeId;
  };

  const matchesCollector = (uid?: string) => {
    if (!collectorUid || collectorUid === 'all') return true;
    return uid === collectorUid;
  };

  // Group all attribution-eligible notes by companyId (including lookback before startDate)
  const notesByCompany = new Map<string, DebtCallNote[]>();
  for (const n of notes) {
    if (!n.companyId || !n.createdAt) continue;
    if (!matchesFranchisee(n.companyId)) continue;
    if (!ATTRIBUTION_ELIGIBLE_OUTCOMES.has(n.outcome)) continue;
    const list = notesByCompany.get(n.companyId) || [];
    list.push(n);
    notesByCompany.set(n.companyId, list);
  }
  // Sort each company's notes descending by createdAt for fast last-touch lookup
  for (const list of notesByCompany.values()) {
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // Notes strictly inside [startDate, endDate] for call activity & PTP metrics
  const inPeriodNotes = notes.filter((n) => {
    const d = normalizeDateOnly(n.createdAt);
    if (!d || d < startDate || d > endDate) return false;
    if (!matchesFranchisee(n.companyId)) return false;
    if (!matchesCollector(n.authorUid)) return false;
    return true;
  });

  // Paid invoices strictly inside [startDate, endDate]
  const inPeriodPaidInvoices = paidInvoices.filter((inv) => {
    if (!inv.paidDate || inv.paidDate < startDate || inv.paidDate > endDate) return false;
    if (!matchesFranchisee(inv.companyId, inv.franchiseeId)) return false;
    return true;
  });

  // --- 1. Attribution Engine ---
  const postCallPaidInvoices: PostCallPaidInvoiceRow[] = [];
  let organicPaidInvoicesCount = 0;
  let organicDollarsCollected = 0;
  const convertedNoteIds = new Map<string, { count: number; dollars: number }>();
  const touchedAccountsWithPayment = new Set<string>();

  for (const inv of inPeriodPaidInvoices) {
    const companyNotes = notesByCompany.get(inv.companyId) || [];
    const paidMs = new Date(inv.paidAtIso || `${inv.paidDate}T23:59:59.000Z`).getTime();

    // Find most recent qualifying call/outreach on or before payment within attributionWindowDays
    let attributedNote: DebtCallNote | null = null;
    let daysDiff = 0;

    for (const n of companyNotes) {
      const noteDate = normalizeDateOnly(n.createdAt);
      const noteMs = new Date(n.createdAt).getTime();
      if (isNaN(noteMs) || isNaN(paidMs)) continue;

      // Note must occur on or before the payment date (compare dates to avoid same-day timezone edge cases)
      if (noteDate > inv.paidDate) continue;

      const diffDays = Math.max(
        0,
        differenceInCalendarDays(parseISO(inv.paidDate), parseISO(noteDate))
      );
      if (diffDays <= attributionWindowDays) {
        attributedNote = n;
        daysDiff = diffDays;
        break;
      }
    }

    if (attributedNote) {
      // If collector filter is active, only count attributed invoices belonging to that collector
      if (!matchesCollector(attributedNote.authorUid)) {
        continue;
      }

      const meta = getCompanyMeta(inv.companyId);
      postCallPaidInvoices.push({
        invoiceId: inv.invoiceId,
        invoiceDocumentID: inv.invoiceDocumentID || inv.invoiceId,
        companyId: inv.companyId,
        companyName: inv.companyName || meta.companyName,
        franchiseeId: inv.franchiseeId || meta.franchiseeId,
        franchiseeName: inv.franchiseeName || meta.franchiseeName,
        invoiceTotal: inv.invoiceTotal,
        paidDate: inv.paidDate,
        attributedCallDate: normalizeDateOnly(attributedNote.createdAt),
        daysToPayAfterCall: daysDiff,
        collectorUid: attributedNote.authorUid || 'unknown',
        collectorName: attributedNote.authorName || 'Unknown Collector',
        callOutcome: attributedNote.outcome,
        noteSnippet: (attributedNote.note || '').slice(0, 140),
      });

      touchedAccountsWithPayment.add(inv.companyId);
      const prev = convertedNoteIds.get(attributedNote.id) || { count: 0, dollars: 0 };
      convertedNoteIds.set(attributedNote.id, {
        count: prev.count + 1,
        dollars: prev.dollars + inv.invoiceTotal,
      });
    } else if (!collectorUid || collectorUid === 'all') {
      organicPaidInvoicesCount += 1;
      organicDollarsCollected += inv.invoiceTotal;
    }
  }

  postCallPaidInvoices.sort((a, b) => b.paidDate.localeCompare(a.paidDate));

  // --- 2. Call Activity & Outcome Breakdown ---
  let totalPhoneCalls = 0;
  let connectedCalls = 0;
  let digitalOutreachCount = 0;
  const uniqueAccountsSet = new Set<string>();
  const connectedAccountsSet = new Set<string>();
  const promisedAccountsSet = new Set<string>();

  const outcomeCounts = new Map<
    DebtCallOutcome,
    { count: number; convertedPaidInvoices: number; convertedDollars: number }
  >();

  for (const n of inPeriodNotes) {
    if (PHONE_CALL_OUTCOMES.has(n.outcome)) {
      totalPhoneCalls += 1;
      uniqueAccountsSet.add(n.companyId);
    }
    if (CONNECTED_CALL_OUTCOMES.has(n.outcome)) {
      connectedCalls += 1;
      connectedAccountsSet.add(n.companyId);
    }
    if (n.outcome === 'Sent Email / SMS') {
      digitalOutreachCount += 1;
      uniqueAccountsSet.add(n.companyId);
    }
    if (n.outcome === 'Spoke - Payment Promised' || n.promiseToPayDate) {
      promisedAccountsSet.add(n.companyId);
    }

    const curr = outcomeCounts.get(n.outcome) || {
      count: 0,
      convertedPaidInvoices: 0,
      convertedDollars: 0,
    };
    const conv = convertedNoteIds.get(n.id);
    outcomeCounts.set(n.outcome, {
      count: curr.count + 1,
      convertedPaidInvoices: curr.convertedPaidInvoices + (conv?.count || 0),
      convertedDollars: curr.convertedDollars + (conv?.dollars || 0),
    });
  }

  const totalNotesForShare = Math.max(1, inPeriodNotes.length);
  const outcomes: DebtOutcomeBreakdownRow[] = Array.from(outcomeCounts.entries())
    .map(([outcome, stats]) => ({
      outcome,
      category: classifyCallOutcome(outcome),
      count: stats.count,
      sharePercent: Number(((stats.count / totalNotesForShare) * 100).toFixed(1)),
      convertedPaidInvoices: stats.convertedPaidInvoices,
      convertedDollars: Number(stats.convertedDollars.toFixed(2)),
      conversionRatePercent:
        stats.count > 0
          ? Number(((stats.convertedPaidInvoices / stats.count) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.count - a.count);

  // --- 3. Promise-to-Pay (PTP) Reliability ---
  const paidByCompany = new Map<string, RawPaidInvoiceRecord[]>();
  for (const inv of paidInvoices) {
    const list = paidByCompany.get(inv.companyId) || [];
    list.push(inv);
    paidByCompany.set(inv.companyId, list);
  }

  const promises: PromiseToPayRow[] = [];
  let promisesMadeAmount = 0;
  let promisesKeptCount = 0;
  let promisesBrokenCount = 0;
  let promisesPendingCount = 0;

  for (const n of inPeriodNotes) {
    if (n.outcome !== 'Spoke - Payment Promised' && !n.promiseToPayDate) continue;
    const callDate = normalizeDateOnly(n.createdAt);
    const ptpDate = normalizeDateOnly(n.promiseToPayDate) || callDate;
    const promisedAmt = Number(n.promisedAmount || 0);
    promisesMadeAmount += promisedAmt;

    // Grace period of +3 days after promiseToPayDate for EFT clearing
    const graceCutoffDate = format(
      new Date(parseISO(ptpDate).getTime() + 3 * 86400000),
      'yyyy-MM-dd'
    );

    const companyPayments = (paidByCompany.get(n.companyId) || []).filter(
      (p) => p.paidDate >= callDate && p.paidDate <= graceCutoffDate
    );
    const paidAmountInWindow = companyPayments.reduce((s, p) => s + p.invoiceTotal, 0);
    const latestPaidDate =
      companyPayments.length > 0
        ? companyPayments.map((p) => p.paidDate).sort().reverse()[0]
        : null;

    let status: 'Kept' | 'Broken' | 'Pending' = 'Pending';
    if (companyPayments.length > 0) {
      status = 'Kept';
      promisesKeptCount += 1;
    } else if (ptpDate < todayStr) {
      status = 'Broken';
      promisesBrokenCount += 1;
    } else {
      status = 'Pending';
      promisesPendingCount += 1;
    }

    const meta = getCompanyMeta(n.companyId);
    promises.push({
      noteId: n.id,
      companyId: n.companyId,
      companyName: meta.companyName,
      franchiseeName: meta.franchiseeName,
      collectorUid: n.authorUid || 'unknown',
      collectorName: n.authorName || 'Unknown Collector',
      callDate,
      promiseToPayDate: ptpDate,
      promisedAmount: promisedAmt,
      status,
      paidAmountInWindow: Number(paidAmountInWindow.toFixed(2)),
      paidDate: latestPaidDate,
    });
  }

  promises.sort((a, b) => b.promiseToPayDate.localeCompare(a.promiseToPayDate));

  // --- 4. Daily Time-Series Trend ---
  const trendMap = new Map<string, DebtReportingTrendPoint>();
  const parsedStart = parseISO(startDate);
  const parsedEnd = parseISO(endDate);
  if (isValid(parsedStart) && isValid(parsedEnd) && parsedStart <= parsedEnd) {
    const days = eachDayOfInterval({ start: parsedStart, end: parsedEnd });
    for (const d of days) {
      const key = format(d, 'yyyy-MM-dd');
      trendMap.set(key, {
        date: key,
        label: format(d, 'dd MMM'),
        connectedCalls: 0,
        unconnectedCalls: 0,
        digitalOutreach: 0,
        totalCalls: 0,
        postCallPaidCount: 0,
        postCallPaidAmount: 0,
        organicPaidAmount: 0,
      });
    }
  }

  for (const n of inPeriodNotes) {
    const key = normalizeDateOnly(n.createdAt);
    const pt = trendMap.get(key);
    if (!pt) continue;
    if (CONNECTED_CALL_OUTCOMES.has(n.outcome)) {
      pt.connectedCalls += 1;
      pt.totalCalls += 1;
    } else if (n.outcome === 'Left Voicemail' || n.outcome === 'No Answer') {
      pt.unconnectedCalls += 1;
      pt.totalCalls += 1;
    } else if (n.outcome === 'Sent Email / SMS') {
      pt.digitalOutreach += 1;
    }
  }

  for (const inv of postCallPaidInvoices) {
    const pt = trendMap.get(inv.paidDate);
    if (!pt) continue;
    pt.postCallPaidCount += 1;
    pt.postCallPaidAmount = Number((pt.postCallPaidAmount + inv.invoiceTotal).toFixed(2));
  }

  const trends = Array.from(trendMap.values());

  // --- 5. Collector Leaderboard ---
  const collectorStatsMap = new Map<
    string,
    {
      uid: string;
      name: string;
      email: string;
      phoneCalls: number;
      connectedCalls: number;
      digitalOutreach: number;
      accounts: Set<string>;
      promisesSecuredCount: number;
      promisesSecuredAmount: number;
      promisesKeptCount: number;
      promisesBrokenCount: number;
      invoicesPaidPostCallCount: number;
      dollarsCollectedPostCall: number;
      totalDaysToPay: number;
    }
  >();

  const ensureCollector = (uid: string, name: string, email = '') => {
    const key = uid || name || 'unknown';
    let entry = collectorStatsMap.get(key);
    if (!entry) {
      entry = {
        uid: key,
        name: name || 'Unknown Collector',
        email,
        phoneCalls: 0,
        connectedCalls: 0,
        digitalOutreach: 0,
        accounts: new Set<string>(),
        promisesSecuredCount: 0,
        promisesSecuredAmount: 0,
        promisesKeptCount: 0,
        promisesBrokenCount: 0,
        invoicesPaidPostCallCount: 0,
        dollarsCollectedPostCall: 0,
        totalDaysToPay: 0,
      };
      collectorStatsMap.set(key, entry);
    }
    return entry;
  };

  for (const n of inPeriodNotes) {
    const c = ensureCollector(n.authorUid, n.authorName, n.authorEmail);
    if (PHONE_CALL_OUTCOMES.has(n.outcome)) {
      c.phoneCalls += 1;
      c.accounts.add(n.companyId);
    }
    if (CONNECTED_CALL_OUTCOMES.has(n.outcome)) {
      c.connectedCalls += 1;
    }
    if (n.outcome === 'Sent Email / SMS') {
      c.digitalOutreach += 1;
      c.accounts.add(n.companyId);
    }
  }

  for (const p of promises) {
    const c = ensureCollector(p.collectorUid, p.collectorName);
    c.promisesSecuredCount += 1;
    c.promisesSecuredAmount += p.promisedAmount;
    if (p.status === 'Kept') c.promisesKeptCount += 1;
    if (p.status === 'Broken') c.promisesBrokenCount += 1;
  }

  for (const inv of postCallPaidInvoices) {
    const c = ensureCollector(inv.collectorUid, inv.collectorName);
    c.invoicesPaidPostCallCount += 1;
    c.dollarsCollectedPostCall += inv.invoiceTotal;
    c.totalDaysToPay += inv.daysToPayAfterCall;
  }

  const totalDollarsPostCall = postCallPaidInvoices.reduce((s, i) => s + i.invoiceTotal, 0);

  const collectors: CollectorPerformanceRow[] = Array.from(collectorStatsMap.values())
    .map((c) => ({
      uid: c.uid,
      name: c.name,
      email: c.email,
      phoneCalls: c.phoneCalls,
      connectedCalls: c.connectedCalls,
      contactRatePercent:
        c.phoneCalls > 0 ? Number(((c.connectedCalls / c.phoneCalls) * 100).toFixed(1)) : 0,
      digitalOutreach: c.digitalOutreach,
      uniqueAccountsTouched: c.accounts.size,
      promisesSecuredCount: c.promisesSecuredCount,
      promisesSecuredAmount: Number(c.promisesSecuredAmount.toFixed(2)),
      promisesKeptCount: c.promisesKeptCount,
      promisesBrokenCount: c.promisesBrokenCount,
      invoicesPaidPostCallCount: c.invoicesPaidPostCallCount,
      dollarsCollectedPostCall: Number(c.dollarsCollectedPostCall.toFixed(2)),
      avgDaysToPayAfterCall:
        c.invoicesPaidPostCallCount > 0
          ? Number((c.totalDaysToPay / c.invoicesPaidPostCallCount).toFixed(1))
          : 0,
      recoverySharePercent:
        totalDollarsPostCall > 0
          ? Number(((c.dollarsCollectedPostCall / totalDollarsPostCall) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.dollarsCollectedPostCall - a.dollarsCollectedPostCall || b.phoneCalls - a.phoneCalls);

  // --- 6. Collection Conversion Funnel ---
  const touchedCount = uniqueAccountsSet.size;
  const connectedAccCount = connectedAccountsSet.size;
  const promisedAccCount = promisedAccountsSet.size;
  const paidAccCount = touchedAccountsWithPayment.size;

  const funnel: DebtFunnelStage[] = [
    {
      stage: 'touched',
      label: 'Accounts Touched',
      count: touchedCount,
      conversionFromPrevPercent: 100,
      conversionFromTopPercent: 100,
    },
    {
      stage: 'connected',
      label: 'Spoke with Customer',
      count: connectedAccCount,
      conversionFromPrevPercent:
        touchedCount > 0 ? Number(((connectedAccCount / touchedCount) * 100).toFixed(1)) : 0,
      conversionFromTopPercent:
        touchedCount > 0 ? Number(((connectedAccCount / touchedCount) * 100).toFixed(1)) : 0,
    },
    {
      stage: 'promised',
      label: 'Promise to Pay Secured',
      count: promisedAccCount,
      conversionFromPrevPercent:
        connectedAccCount > 0
          ? Number(((promisedAccCount / connectedAccCount) * 100).toFixed(1))
          : 0,
      conversionFromTopPercent:
        touchedCount > 0 ? Number(((promisedAccCount / touchedCount) * 100).toFixed(1)) : 0,
    },
    {
      stage: 'paid',
      label: 'Invoice Paid Post-Call',
      count: paidAccCount,
      conversionFromPrevPercent:
        promisedAccCount > 0 ? Number(((paidAccCount / promisedAccCount) * 100).toFixed(1)) : 0,
      conversionFromTopPercent:
        touchedCount > 0 ? Number(((paidAccCount / touchedCount) * 100).toFixed(1)) : 0,
      amount: Number(totalDollarsPostCall.toFixed(2)),
    },
  ];

  // --- 7. Executive KPIs ---
  const avgDaysToPayAfterCall =
    postCallPaidInvoices.length > 0
      ? Number(
          (
            postCallPaidInvoices.reduce((s, i) => s + i.daysToPayAfterCall, 0) /
            postCallPaidInvoices.length
          ).toFixed(1)
        )
      : 0;

  const resolvedPromisesCount = promisesKeptCount + promisesBrokenCount;
  const kpis: DebtReportingKPIs = {
    totalPhoneCalls,
    connectedCalls,
    contactRatePercent:
      totalPhoneCalls > 0 ? Number(((connectedCalls / totalPhoneCalls) * 100).toFixed(1)) : 0,
    digitalOutreachCount,
    uniqueAccountsTouched: touchedCount,
    invoicesPaidPostCallCount: postCallPaidInvoices.length,
    dollarsCollectedPostCall: Number(totalDollarsPostCall.toFixed(2)),
    organicPaidInvoicesCount,
    organicDollarsCollected: Number(organicDollarsCollected.toFixed(2)),
    postCallAccountConversionPercent:
      touchedCount > 0 ? Number(((paidAccCount / touchedCount) * 100).toFixed(1)) : 0,
    avgDaysToPayAfterCall,
    promisesMadeCount: promises.length,
    promisesMadeAmount: Number(promisesMadeAmount.toFixed(2)),
    promisesKeptCount,
    promisesBrokenCount,
    promisesPendingCount,
    promiseKeptRatePercent:
      resolvedPromisesCount > 0
        ? Number(((promisesKeptCount / resolvedPromisesCount) * 100).toFixed(1))
        : 0,
  };

  return {
    success: true,
    generatedAt: new Date().toISOString(),
    filters,
    kpis,
    trends,
    outcomes,
    funnel,
    collectors,
    postCallPaidInvoices,
    promises,
    availableCollectors,
    availableFranchisees,
  };
}

// --- Server-Side Firestore Loader with 5-minute TTL Cache ---
interface CachedRawSnapshot {
  fetchedAt: number;
  notes: DebtCallNote[];
  paidInvoices: RawPaidInvoiceRecord[];
  companiesMeta: Map<string, RawCompanyMeta>;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
let rawSnapshotCache: CachedRawSnapshot | null = null;
let inFlightFetch: Promise<CachedRawSnapshot> | null = null;

async function fetchRawDebtReportingSnapshot(db: Firestore): Promise<CachedRawSnapshot> {
  // Fetch last 180 days of debt_notes, paid invoices, companies, and franchisees in parallel
  const lookbackStartIso = subDays(new Date(), 180).toISOString();

  const [notesSnap, invoicesSnap, companiesSnap, franchiseesSnap] = await Promise.all([
    db
      .collectionGroup('debt_notes')
      .where('createdAt', '>=', lookbackStartIso)
      .orderBy('createdAt', 'desc')
      .limit(5000)
      .get()
      .catch(async () =>
        // Fallback if composite index on createdAt isn't present yet
        db.collectionGroup('debt_notes').limit(5000).get().catch(() => null)
      ),
    db
      .collectionGroup('invoices')
      .where('invoiceDate', '>=', format(subDays(new Date(), 240), 'yyyy-MM-dd'))
      .limit(8000)
      .get()
      .catch(async () =>
        db.collectionGroup('invoices').limit(5000).get().catch(() => null)
      ),
    db.collection('companies').select('companyName', 'company', 'name', 'franchiseeId', 'franchiseeName').get().catch(() => null),
    db.collection('franchisees').select('name', 'franchiseName', 'businessName').get().catch(() => null),
  ]);

  const franchiseeNames = new Map<string, string>();
  if (franchiseesSnap && !franchiseesSnap.empty) {
    for (const doc of franchiseesSnap.docs) {
      const d = doc.data() || {};
      const name = String(d.name || d.franchiseName || d.businessName || doc.id).trim();
      franchiseeNames.set(doc.id, name);
    }
  }

  const companiesMeta = new Map<string, RawCompanyMeta>();
  if (companiesSnap && !companiesSnap.empty) {
    for (const doc of companiesSnap.docs) {
      const d = doc.data() || {};
      const fid = String(d.franchiseeId || '').trim();
      const fname = String(d.franchiseeName || franchiseeNames.get(fid) || (fid || 'Unassigned Franchisee')).trim();
      companiesMeta.set(doc.id, {
        companyId: doc.id,
        companyName: String(d.companyName || d.company || d.name || doc.id).trim(),
        franchiseeId: fid,
        franchiseeName: fname,
      });
    }
  }

  const notes: DebtCallNote[] = [];
  if (notesSnap && !notesSnap.empty) {
    for (const doc of notesSnap.docs) {
      const d = doc.data() || {};
      const parentCompanyId = String(doc.ref.parent?.parent?.id || d.companyId || '').trim();
      if (!parentCompanyId) continue;
      notes.push({
        id: doc.id,
        companyId: parentCompanyId,
        note: String(d.note || ''),
        outcome: (d.outcome || 'General Note') as DebtCallOutcome,
        nextCallbackDate: d.nextCallbackDate || null,
        promiseToPayDate: d.promiseToPayDate || null,
        promisedAmount: d.promisedAmount != null ? Number(d.promisedAmount) : null,
        authorUid: String(d.authorUid || ''),
        authorName: String(d.authorName || d.authorEmail || 'Unknown Collector'),
        authorEmail: String(d.authorEmail || ''),
        createdAt: normalizeIsoTimestamp(d.createdAt),
      });
    }
  }

  const paidInvoices: RawPaidInvoiceRecord[] = [];
  if (invoicesSnap && !invoicesSnap.empty) {
    for (const doc of invoicesSnap.docs) {
      const inv = doc.data() || {};
      if (!isInvoiceMarkedPaid(inv)) continue;

      const companyId = String(
        doc.ref.parent?.parent?.id || inv.companyId || inv.customerId || inv.leadId || ''
      ).trim();
      if (!companyId) continue;

      const paidDate =
        normalizeDateOnly(inv.paidAt) ||
        normalizeDateOnly(inv.paidDate) ||
        normalizeDateOnly(inv.updatedAt) ||
        normalizeDateOnly(inv.invoiceDate);
      if (!paidDate) continue;

      const paidAtIso =
        normalizeIsoTimestamp(inv.paidAt) ||
        normalizeIsoTimestamp(inv.paidDate) ||
        `${paidDate}T12:00:00.000Z`;

      const meta = companiesMeta.get(companyId);
      const fid = String(inv.franchiseeId || meta?.franchiseeId || '').trim();
      const fname = String(
        inv.franchiseeName || meta?.franchiseeName || franchiseeNames.get(fid) || 'Unassigned Franchisee'
      ).trim();

      const total = Number(inv.invoiceTotal ?? inv.totalIncGst ?? inv.amount ?? inv.total ?? 0);
      if (total <= 0) continue;

      paidInvoices.push({
        invoiceId: doc.id,
        invoiceDocumentID: String(inv.invoiceDocumentID || inv.invoiceNumber || doc.id).trim(),
        companyId,
        companyName: String(inv.companyName || meta?.companyName || companyId).trim(),
        franchiseeId: fid,
        franchiseeName: fname,
        invoiceTotal: total,
        paidAtIso,
        paidDate,
      });
    }
  }

  return {
    fetchedAt: Date.now(),
    notes,
    paidInvoices,
    companiesMeta,
  };
}

export async function loadDebtReportingData(
  db: Firestore,
  filters: DebtReportingFilters,
  forceRefresh: boolean = false
): Promise<DebtReportingResponse> {
  const isFresh =
    !forceRefresh &&
    rawSnapshotCache !== null &&
    Date.now() - rawSnapshotCache.fetchedAt < CACHE_TTL_MS;

  let snapshot: CachedRawSnapshot;
  if (isFresh && rawSnapshotCache) {
    snapshot = rawSnapshotCache;
  } else {
    if (!inFlightFetch || forceRefresh) {
      inFlightFetch = fetchRawDebtReportingSnapshot(db).finally(() => {
        inFlightFetch = null;
      });
    }
    snapshot = await inFlightFetch;
    rawSnapshotCache = snapshot;
  }

  return computeDebtReportingMetrics({
    notes: snapshot.notes,
    paidInvoices: snapshot.paidInvoices,
    companiesMeta: snapshot.companiesMeta,
    filters,
  });
}
