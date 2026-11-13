import { FranchiseeBill } from '@/lib/accounting-types';

export interface MoMDeltaResult {
  delta: number;
  percentChange: number;
  isPositive: boolean;
  formattedPercent: string;
}

export interface MonthlyCommissionSummary {
  month: string;
  formattedMonth: string;
  customerInvoicedExGst: number;
  totalCommissionExGst: number;
  totalCommissionIncGst: number;
  paidCommissionIncGst: number;
  awaitingCommissionIncGst: number;
  franchisorRetainedExGst: number;
  retainedMarginPercent: number;
  billsCount: number;
  paidBillsCount: number;
  awaitingBillsCount: number;
  averageCommissionRate: number;
  momDeltaCommissionExGst?: MoMDeltaResult;
  momDeltaRevenueExGst?: MoMDeltaResult;
}

export interface FranchiseeLeagueRow {
  franchiseeId: string;
  franchiseeName: string;
  defaultCommissionRatePercent: number;
  billsCount: number;
  paidBillsCount: number;
  awaitingBillsCount: number;
  customerInvoicedExGst: number;
  totalCommissionExGst: number;
  totalCommissionIncGst: number;
  paidCommissionIncGst: number;
  awaitingCommissionIncGst: number;
  franchisorRetainedExGst: number;
  retainedMarginPercent: number;
  momCommissionDelta: MoMDeltaResult;
}

/**
 * Formats a numeric value into AUD currency format ($X,XXX.XX)
 */
export function formatCurrency(amount: number | null | undefined): string {
  const val = Number(amount || 0);
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

/**
 * Formats a 'YYYY-MM' string into a friendly label like 'Oct 2026'
 */
export function formatBillingMonth(monthStr: string): string {
  if (!monthStr || monthStr === 'all') return 'All Billing Months';
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthStr;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10) - 1;
  const date = new Date(year, month, 1);
  return date.toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
}

/**
 * Calculates Month-on-Month delta and percentage growth
 */
export function computeMoMDelta(current: number, prior: number): MoMDeltaResult {
  const curr = Number(current || 0);
  const prev = Number(prior || 0);
  const delta = Number((curr - prev).toFixed(2));

  let percentChange = 0;
  if (prev !== 0) {
    percentChange = Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(1));
  } else if (curr > 0) {
    percentChange = 100;
  } else if (curr < 0) {
    percentChange = -100;
  }

  const isPositive = delta >= 0;
  const sign = percentChange > 0 ? '+' : '';
  const formattedPercent = `${sign}${percentChange.toFixed(1)}%`;

  return {
    delta,
    percentChange,
    isPositive,
    formattedPercent,
  };
}

/**
 * Given a 'YYYY-MM' string, returns the previous calendar month string 'YYYY-MM'
 */
export function getPreviousMonth(monthStr: string): string {
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  if (!match) return '';
  let year = parseInt(match[1], 10);
  let month = parseInt(match[2], 10) - 1; // 0-indexed
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Calculates commission metrics for a target month and compares against the prior month
 */
export function computeMonthlyCommissionSummary(
  bills: FranchiseeBill[],
  targetMonth: string,
  franchiseeIdFilter?: string
): MonthlyCommissionSummary {
  const isAllMonths = !targetMonth || targetMonth === 'all';
  const priorMonth = !isAllMonths ? getPreviousMonth(targetMonth) : '';

  let currInvoiced = 0;
  let currCommEx = 0;
  let currCommInc = 0;
  let currPaidInc = 0;
  let currAwaitingInc = 0;
  let currRetained = 0;
  let currTotalBills = 0;
  let currPaidBills = 0;
  let currAwaitingBills = 0;
  let sumCommissionRate = 0;

  let priorInvoiced = 0;
  let priorCommEx = 0;

  for (const b of bills) {
    if (b.status === 'Voided') continue;

    if (franchiseeIdFilter && franchiseeIdFilter !== 'all') {
      const matchId =
        String(b.franchiseeId || '').trim() === franchiseeIdFilter ||
        String(b.franchiseeName || '').trim().toLowerCase() ===
          franchiseeIdFilter.trim().toLowerCase();
      if (!matchId) continue;
    }

    const bMonth = b.billingMonth || '';
    const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
    const commSub = Number(b.billSubtotalExGst || 0);
    const commTot = Number(b.billTotalIncGst || 0);
    const margin = Number(b.franchisorRetainedExGst || 0);
    const rate = Number(b.commissionRatePercent || 0);
    const isPaid = b.status === 'Paid' || b.customerInvoiceStatus === 'Paid';

    if (isAllMonths || bMonth === targetMonth) {
      currInvoiced += custSub;
      currCommEx += commSub;
      currCommInc += commTot;
      currRetained += margin;
      currTotalBills += 1;
      sumCommissionRate += rate;

      if (isPaid) {
        currPaidBills += 1;
        currPaidInc += commTot;
      } else {
        currAwaitingBills += 1;
        currAwaitingInc += commTot;
      }
    } else if (priorMonth && bMonth === priorMonth) {
      priorInvoiced += custSub;
      priorCommEx += commSub;
    }
  }

  const retainedMarginPercent =
    currInvoiced > 0 ? Number(((currRetained / currInvoiced) * 100).toFixed(1)) : 0;
  const avgRate = currTotalBills > 0 ? Number((sumCommissionRate / currTotalBills).toFixed(1)) : 0;

  return {
    month: targetMonth,
    formattedMonth: formatBillingMonth(targetMonth),
    customerInvoicedExGst: Number(currInvoiced.toFixed(2)),
    totalCommissionExGst: Number(currCommEx.toFixed(2)),
    totalCommissionIncGst: Number(currCommInc.toFixed(2)),
    paidCommissionIncGst: Number(currPaidInc.toFixed(2)),
    awaitingCommissionIncGst: Number(currAwaitingInc.toFixed(2)),
    franchisorRetainedExGst: Number(currRetained.toFixed(2)),
    retainedMarginPercent,
    billsCount: currTotalBills,
    paidBillsCount: currPaidBills,
    awaitingBillsCount: currAwaitingBills,
    averageCommissionRate: avgRate,
    momDeltaCommissionExGst: priorMonth ? computeMoMDelta(currCommEx, priorCommEx) : undefined,
    momDeltaRevenueExGst: priorMonth ? computeMoMDelta(currInvoiced, priorInvoiced) : undefined,
  };
}

/**
 * Builds chronological historical month-on-month summary series for charts and comparison tables
 */
export function buildHistoricalMoMSeries(
  bills: FranchiseeBill[],
  franchiseeIdFilter?: string
): MonthlyCommissionSummary[] {
  const monthSet = new Set<string>();
  bills.forEach((b) => {
    if (b.status === 'Voided') return;
    if (b.billingMonth && /^\d{4}-\d{2}$/.test(b.billingMonth)) {
      monthSet.add(b.billingMonth);
    }
  });

  const sortedMonths = Array.from(monthSet).sort((a, b) => a.localeCompare(b)); // chronological
  const series: MonthlyCommissionSummary[] = [];

  for (let i = 0; i < sortedMonths.length; i++) {
    const m = sortedMonths[i];
    const priorM = i > 0 ? sortedMonths[i - 1] : '';

    let invoiced = 0;
    let commEx = 0;
    let commInc = 0;
    let paidInc = 0;
    let awaitingInc = 0;
    let retained = 0;
    let billsCount = 0;
    let paidCount = 0;
    let awaitingCount = 0;
    let sumRate = 0;

    let priorCommEx = 0;
    let priorInvoiced = 0;

    for (const b of bills) {
      if (b.status === 'Voided') continue;

      if (franchiseeIdFilter && franchiseeIdFilter !== 'all') {
        const match =
          String(b.franchiseeId || '').trim() === franchiseeIdFilter ||
          String(b.franchiseeName || '').trim().toLowerCase() ===
            franchiseeIdFilter.trim().toLowerCase();
        if (!match) continue;
      }

      const bMonth = b.billingMonth || '';
      const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
      const commSub = Number(b.billSubtotalExGst || 0);
      const commTot = Number(b.billTotalIncGst || 0);
      const margin = Number(b.franchisorRetainedExGst || 0);
      const rate = Number(b.commissionRatePercent || 0);
      const isPaid = b.status === 'Paid' || b.customerInvoiceStatus === 'Paid';

      if (bMonth === m) {
        invoiced += custSub;
        commEx += commSub;
        commInc += commTot;
        retained += margin;
        billsCount += 1;
        sumRate += rate;
        if (isPaid) {
          paidCount += 1;
          paidInc += commTot;
        } else {
          awaitingCount += 1;
          awaitingInc += commTot;
        }
      } else if (priorM && bMonth === priorM) {
        priorCommEx += commSub;
        priorInvoiced += custSub;
      }
    }

    const marginPct = invoiced > 0 ? Number(((retained / invoiced) * 100).toFixed(1)) : 0;
    const avgRate = billsCount > 0 ? Number((sumRate / billsCount).toFixed(1)) : 0;

    series.push({
      month: m,
      formattedMonth: formatBillingMonth(m),
      customerInvoicedExGst: Number(invoiced.toFixed(2)),
      totalCommissionExGst: Number(commEx.toFixed(2)),
      totalCommissionIncGst: Number(commInc.toFixed(2)),
      paidCommissionIncGst: Number(paidInc.toFixed(2)),
      awaitingCommissionIncGst: Number(awaitingInc.toFixed(2)),
      franchisorRetainedExGst: Number(retained.toFixed(2)),
      retainedMarginPercent: marginPct,
      billsCount,
      paidBillsCount: paidCount,
      awaitingBillsCount: awaitingCount,
      averageCommissionRate: avgRate,
      momDeltaCommissionExGst: computeMoMDelta(commEx, priorCommEx),
      momDeltaRevenueExGst: computeMoMDelta(invoiced, priorInvoiced),
    });
  }

  return series;
}

/**
 * Builds Franchisee League Table rows for the selected month, with MoM delta against the previous month
 */
export function buildFranchiseeLeagueRows(
  bills: FranchiseeBill[],
  targetMonth: string
): FranchiseeLeagueRow[] {
  const isAllMonths = !targetMonth || targetMonth === 'all';
  const priorMonth = !isAllMonths ? getPreviousMonth(targetMonth) : '';

  const franMap = new Map<
    string,
    {
      franchiseeId: string;
      franchiseeName: string;
      rates: number[];
      billsCount: number;
      paidBillsCount: number;
      awaitingBillsCount: number;
      customerInvoicedExGst: number;
      totalCommissionExGst: number;
      totalCommissionIncGst: number;
      paidCommissionIncGst: number;
      awaitingCommissionIncGst: number;
      franchisorRetainedExGst: number;
      priorCommissionExGst: number;
    }
  >();

  for (const b of bills) {
    if (b.status === 'Voided') continue;

    const franId = String(b.franchiseeId || b.franchiseeName || 'UNKNOWN').trim();
    const franName = String(b.franchiseeName || b.franchiseeId || 'Unassigned').trim();

    if (!franMap.has(franId)) {
      franMap.set(franId, {
        franchiseeId: franId,
        franchiseeName: franName,
        rates: [],
        billsCount: 0,
        paidBillsCount: 0,
        awaitingBillsCount: 0,
        customerInvoicedExGst: 0,
        totalCommissionExGst: 0,
        totalCommissionIncGst: 0,
        paidCommissionIncGst: 0,
        awaitingCommissionIncGst: 0,
        franchisorRetainedExGst: 0,
        priorCommissionExGst: 0,
      });
    }

    const row = franMap.get(franId)!;
    const bMonth = b.billingMonth || '';
    const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
    const commSub = Number(b.billSubtotalExGst || 0);
    const commTot = Number(b.billTotalIncGst || 0);
    const margin = Number(b.franchisorRetainedExGst || 0);
    const rate = Number(b.commissionRatePercent || 0);
    const isPaid = b.status === 'Paid' || b.customerInvoiceStatus === 'Paid';

    if (isAllMonths || bMonth === targetMonth) {
      row.billsCount += 1;
      row.customerInvoicedExGst += custSub;
      row.totalCommissionExGst += commSub;
      row.totalCommissionIncGst += commTot;
      row.franchisorRetainedExGst += margin;
      if (rate > 0) row.rates.push(rate);

      if (isPaid) {
        row.paidBillsCount += 1;
        row.paidCommissionIncGst += commTot;
      } else {
        row.awaitingBillsCount += 1;
        row.awaitingCommissionIncGst += commTot;
      }
    } else if (priorMonth && bMonth === priorMonth) {
      row.priorCommissionExGst += commSub;
    }
  }

  const leagueRows: FranchiseeLeagueRow[] = [];

  franMap.forEach((entry) => {
    // Only include franchisees that had activity in this target period or prior month
    if (entry.billsCount === 0 && entry.priorCommissionExGst === 0) return;

    const avgRate =
      entry.rates.length > 0
        ? Math.round(entry.rates.reduce((a, b) => a + b, 0) / entry.rates.length)
        : 70;

    const marginPct =
      entry.customerInvoicedExGst > 0
        ? Number(((entry.franchisorRetainedExGst / entry.customerInvoicedExGst) * 100).toFixed(1))
        : 0;

    leagueRows.push({
      franchiseeId: entry.franchiseeId,
      franchiseeName: entry.franchiseeName,
      defaultCommissionRatePercent: avgRate,
      billsCount: entry.billsCount,
      paidBillsCount: entry.paidBillsCount,
      awaitingBillsCount: entry.awaitingBillsCount,
      customerInvoicedExGst: Number(entry.customerInvoicedExGst.toFixed(2)),
      totalCommissionExGst: Number(entry.totalCommissionExGst.toFixed(2)),
      totalCommissionIncGst: Number(entry.totalCommissionIncGst.toFixed(2)),
      paidCommissionIncGst: Number(entry.paidCommissionIncGst.toFixed(2)),
      awaitingCommissionIncGst: Number(entry.awaitingCommissionIncGst.toFixed(2)),
      franchisorRetainedExGst: Number(entry.franchisorRetainedExGst.toFixed(2)),
      retainedMarginPercent: marginPct,
      momCommissionDelta: computeMoMDelta(entry.totalCommissionExGst, entry.priorCommissionExGst),
    });
  });

  // Sort descending by total commission earned
  return leagueRows.sort((a, b) => b.totalCommissionExGst - a.totalCommissionExGst);
}

/**
 * Strictly sorts an array of franchisee objects alphabetically by name
 */
export function sortFranchiseesAlphabetically<T extends { name?: string; franchiseeName?: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const nameA = a.franchiseeName || a.name || '';
    const nameB = b.franchiseeName || b.name || '';
    return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
  });
}

/**
 * Aggregates an array of MonthlyCommissionSummary items into a single cumulative summary
 */
export function aggregateAllHistoricalSummaries(
  series: MonthlyCommissionSummary[]
): MonthlyCommissionSummary {
  let custInvoiced = 0;
  let commEx = 0;
  let commInc = 0;
  let paidInc = 0;
  let awaitingInc = 0;
  let retainedEx = 0;
  let billsCount = 0;
  let paidBillsCount = 0;
  let awaitingBillsCount = 0;

  for (const s of series) {
    custInvoiced += s.customerInvoicedExGst || 0;
    commEx += s.totalCommissionExGst || 0;
    commInc += s.totalCommissionIncGst || 0;
    paidInc += s.paidCommissionIncGst || 0;
    awaitingInc += s.awaitingCommissionIncGst || 0;
    retainedEx += s.franchisorRetainedExGst || 0;
    billsCount += s.billsCount || 0;
    paidBillsCount += s.paidBillsCount || 0;
    awaitingBillsCount += s.awaitingBillsCount || 0;
  }

  const marginPct = custInvoiced > 0 ? Number(((retainedEx / custInvoiced) * 100).toFixed(1)) : 0;
  const avgRate = custInvoiced > 0 ? Math.round((commEx / custInvoiced) * 100) : 70;

  return {
    month: 'all',
    formattedMonth: 'All Historical Months',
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
  };
}

