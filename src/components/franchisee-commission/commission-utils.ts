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
  creditedBillsCount?: number;
  totalBillCreditsExGst?: number;
  totalBillCreditsIncGst?: number;
  netCommissionPayableExGst?: number;
  netCommissionPayableIncGst?: number;
  pendingClawbackIncGst?: number;
  averageCommissionRate: number;
  momDeltaCommissionExGst?: MoMDeltaResult;
  momDeltaRevenueExGst?: MoMDeltaResult;
}

export interface TopCustomerAccount {
  customerId: string;
  customerName: string;
  billsCount: number;
  customerInvoicedExGst: number;
  franchiseeCommissionExGst: number;
  franchiseeCommissionIncGst: number;
  billCreditsExGst?: number;
  billCreditsIncGst?: number;
  shareOfTotalPercent: number;
  paidBillsCount: number;
  awaitingBillsCount: number;
  paymentStatus: 'Paid' | 'Awaiting' | 'Mixed';
}

export interface FranchiseeLeagueRow {
  franchiseeId: string;
  franchiseeName: string;
  state?: string;
  defaultCommissionRatePercent: number;
  billsCount: number;
  paidBillsCount: number;
  awaitingBillsCount: number;
  creditedBillsCount?: number;
  customerInvoicedExGst: number;
  totalCommissionExGst: number;
  totalCommissionIncGst: number;
  totalBillCreditsExGst?: number;
  totalBillCreditsIncGst?: number;
  netCommissionPayableExGst?: number;
  netCommissionPayableIncGst?: number;
  paidCommissionIncGst: number;
  awaitingCommissionIncGst: number;
  franchisorRetainedExGst: number;
  retainedMarginPercent: number;
  momCommissionDelta: MoMDeltaResult;
}

export interface AustralianStateSummary {
  state: string;
  name: string;
  count: number;
}

export const AUSTRALIAN_STATES: { code: string; name: string }[] = [
  { code: 'ALL', name: 'All States & Territories' },
  { code: 'NSW', name: 'New South Wales (NSW)' },
  { code: 'VIC', name: 'Victoria (VIC)' },
  { code: 'QLD', name: 'Queensland (QLD)' },
  { code: 'WA', name: 'Western Australia (WA)' },
  { code: 'SA', name: 'South Australia (SA)' },
  { code: 'TAS', name: 'Tasmania (TAS)' },
  { code: 'ACT', name: 'Australian Capital Territory (ACT)' },
  { code: 'NT', name: 'Northern Territory (NT)' },
];

/**
 * Determines whether a bill is fully credited (net payable <= 0.01)
 */
export function isBillCredited(b: Partial<FranchiseeBill> | any): boolean {
  if (!b) return false;
  const billStatus = String(b.status || '').trim().toLowerCase();
  if (billStatus === 'credited') return true;
  if (
    typeof b.billCreditTotalIncGst === 'number' &&
    b.billCreditTotalIncGst > 0 &&
    typeof b.netBillPayableIncGst === 'number' &&
    b.netBillPayableIncGst <= 0.01
  ) {
    return true;
  }
  return false;
}

/**
 * Returns the effective net payable Inc-GST for a bill after deducting applied Bill Credits.
 */
export function getEffectiveBillPayableIncGst(b: Partial<FranchiseeBill> | any): number {
  if (!b) return 0;
  if (typeof b.netBillPayableIncGst === 'number') {
    return Number(Math.max(0, b.netBillPayableIncGst).toFixed(2));
  }
  const gross = Number(b.billTotalIncGst || 0);
  const credited = Number(b.billCreditTotalIncGst || 0);
  return Number(Math.max(0, gross - credited).toFixed(2));
}

/**
 * Returns the effective net payable Ex-GST for a bill after deducting applied Bill Credits.
 */
export function getEffectiveBillPayableExGst(b: Partial<FranchiseeBill> | any): number {
  if (!b) return 0;
  if (typeof b.netBillPayableExGst === 'number') {
    return Number(Math.max(0, b.netBillPayableExGst).toFixed(2));
  }
  const gross = Number(b.billSubtotalExGst || 0);
  const credited = Number(b.billCreditTotalExGst || 0);
  return Number(Math.max(0, gross - credited).toFixed(2));
}

/**
 * Determines whether a bill is marked as voided or cancelled
 */
export function isBillVoided(b: Partial<FranchiseeBill> | any): boolean {
  if (!b) return false;
  const billStatus = String(b.status || '').trim().toLowerCase();
  const custStatus = String(b.customerInvoiceStatus || b.invoiceStatus || '').trim().toLowerCase();
  return (
    billStatus === 'voided' ||
    billStatus === 'void' ||
    billStatus === 'cancelled' ||
    custStatus === 'voided' ||
    custStatus === 'void' ||
    custStatus === 'cancelled'
  );
}

/**
 * Canonical helper to determine if a franchisee bill is paid/settled.
 * Accurately handles "Paid in Full", "Paid", explicit payment dates, and zero outstanding balance.
 */
export function isBillPaid(b: Partial<FranchiseeBill> | any): boolean {
  if (!b) return false;
  if (isBillVoided(b)) return false;

  const billStatus = String(b.status || '').trim().toLowerCase();
  const custStatus = String(
    b.customerInvoiceStatus || b.invoiceStatus || ''
  ).trim().toLowerCase();

  // 1. Direct bill status match (e.g. "Paid", "Paid in Full", "Closed - Paid", "Fully Paid")
  if (
    billStatus === 'paid' ||
    billStatus === 'paid in full' ||
    billStatus === 'closed - paid' ||
    billStatus === 'fully paid' ||
    billStatus === 'settled'
  ) {
    return true;
  }

  // 2. Customer invoice status match
  if (
    custStatus === 'paid' ||
    custStatus === 'paid in full' ||
    custStatus === 'closed - paid' ||
    custStatus === 'fully paid'
  ) {
    return true;
  }

  // 3. Explicit payment date or timestamp
  if (b.paidAt || b.paymentDate) {
    return true;
  }

  // 4. Financial balance cleared: outstanding is 0 and amountPaid is positive
  if (
    typeof b.amountOutstandingIncGst === 'number' &&
    b.amountOutstandingIncGst === 0 &&
    typeof b.amountPaidIncGst === 'number' &&
    b.amountPaidIncGst > 0
  ) {
    return true;
  }

  return false;
}

/**
 * Infers Australian state from a franchisee territory name or string
 */
export function inferFranchiseeState(rawName?: string, fallback = 'NSW'): string {
  if (!rawName) return fallback;
  const upper = rawName.toUpperCase();

  // Explicit state code match
  if (/\bNSW\b/.test(upper)) return 'NSW';
  if (/\bVIC\b/.test(upper)) return 'VIC';
  if (/\bQLD\b/.test(upper)) return 'QLD';
  if (/\bWA\b/.test(upper)) return 'WA';
  if (/\bSA\b/.test(upper)) return 'SA';
  if (/\bTAS\b/.test(upper)) return 'TAS';
  if (/\bACT\b/.test(upper)) return 'ACT';
  if (/\bNT\b/.test(upper)) return 'NT';

  // Keyword lookup
  const lower = rawName.toLowerCase();
  if (
    lower.includes('sydney') ||
    lower.includes('parramatta') ||
    lower.includes('newcastle') ||
    lower.includes('wollongong') ||
    lower.includes('central coast') ||
    lower.includes('dubbo') ||
    lower.includes('north shore') ||
    lower.includes('alexandria') ||
    lower.includes('brookvale') ||
    lower.includes('mascot') ||
    lower.includes('penrith') ||
    lower.includes('liverpool') ||
    lower.includes('campbelltown') ||
    lower.includes('ryde') ||
    lower.includes('bondi') ||
    lower.includes('gosford')
  ) {
    return 'NSW';
  }

  if (
    lower.includes('melbourne') ||
    lower.includes('clayton') ||
    lower.includes('dandenong') ||
    lower.includes('richmond') ||
    lower.includes('geelong') ||
    lower.includes('tullamarine') ||
    lower.includes('ballarat') ||
    lower.includes('bendigo') ||
    lower.includes('moorabbin') ||
    lower.includes('frankston') ||
    lower.includes('ringwood')
  ) {
    return 'VIC';
  }

  if (
    lower.includes('brisbane') ||
    lower.includes('gold coast') ||
    lower.includes('sunshine coast') ||
    lower.includes('cairns') ||
    lower.includes('townsville') ||
    lower.includes('toowoomba') ||
    lower.includes('mackay') ||
    lower.includes('logan') ||
    lower.includes('ipswich')
  ) {
    return 'QLD';
  }

  if (
    lower.includes('perth') ||
    lower.includes('fremantle') ||
    lower.includes('osborne') ||
    lower.includes('canning vale') ||
    lower.includes('welshpool') ||
    lower.includes('mandurah')
  ) {
    return 'WA';
  }

  if (
    lower.includes('adelaide') ||
    lower.includes('mile end') ||
    lower.includes('regency park') ||
    lower.includes('norwood')
  ) {
    return 'SA';
  }

  if (lower.includes('hobart') || lower.includes('launceston')) {
    return 'TAS';
  }

  if (lower.includes('canberra') || lower.includes('fyshwick')) {
    return 'ACT';
  }

  if (lower.includes('darwin')) {
    return 'NT';
  }

  return fallback;
}

/**
 * Extracts top revenue-generating customer accounts for a franchisee or network
 */
export function extractTopCustomerAccounts(
  bills: FranchiseeBill[],
  limit = 10
): TopCustomerAccount[] {
  const customerMap = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      billsCount: number;
      customerInvoicedExGst: number;
      franchiseeCommissionExGst: number;
      franchiseeCommissionIncGst: number;
      billCreditsExGst: number;
      billCreditsIncGst: number;
      paidBillsCount: number;
      awaitingBillsCount: number;
    }
  >();

  let totalInvoiced = 0;

  for (const b of bills) {
    if (isBillVoided(b)) continue;
    const custId = String(b.customerId || b.customerName || 'UNKNOWN_CUSTOMER').trim();
    const custName = String(b.customerName || 'Direct Customer').trim();
    const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
    const commSub = getEffectiveBillPayableExGst(b);
    const commTot = getEffectiveBillPayableIncGst(b);
    const bcEx = Number(b.billCreditTotalExGst || 0);
    const bcInc = Number(b.billCreditTotalIncGst || 0);
    const isCredited = isBillCredited(b);
    const isPaid = !isCredited && isBillPaid(b);

    totalInvoiced += custSub;

    if (!customerMap.has(custId)) {
      customerMap.set(custId, {
        customerId: custId,
        customerName: custName,
        billsCount: 0,
        customerInvoicedExGst: 0,
        franchiseeCommissionExGst: 0,
        franchiseeCommissionIncGst: 0,
        billCreditsExGst: 0,
        billCreditsIncGst: 0,
        paidBillsCount: 0,
        awaitingBillsCount: 0,
      });
    }

    const entry = customerMap.get(custId)!;
    entry.billsCount += 1;
    entry.customerInvoicedExGst += custSub;
    entry.franchiseeCommissionExGst += commSub;
    entry.franchiseeCommissionIncGst += commTot;
    entry.billCreditsExGst += bcEx;
    entry.billCreditsIncGst += bcInc;
    if (isPaid) {
      entry.paidBillsCount += 1;
    } else if (!isCredited) {
      entry.awaitingBillsCount += 1;
    }
  }

  const result: TopCustomerAccount[] = [];

  customerMap.forEach((entry) => {
    let paymentStatus: 'Paid' | 'Awaiting' | 'Mixed' = 'Mixed';
    if (entry.paidBillsCount > 0 && entry.awaitingBillsCount === 0) {
      paymentStatus = 'Paid';
    } else if (entry.awaitingBillsCount > 0 && entry.paidBillsCount === 0) {
      paymentStatus = 'Awaiting';
    } else if (entry.paidBillsCount === 0 && entry.awaitingBillsCount === 0) {
      paymentStatus = 'Paid';
    }

    const share = totalInvoiced > 0
      ? Number(((entry.customerInvoicedExGst / totalInvoiced) * 100).toFixed(1))
      : 0;

    result.push({
      customerId: entry.customerId,
      customerName: entry.customerName,
      billsCount: entry.billsCount,
      customerInvoicedExGst: Number(entry.customerInvoicedExGst.toFixed(2)),
      franchiseeCommissionExGst: Number(entry.franchiseeCommissionExGst.toFixed(2)),
      franchiseeCommissionIncGst: Number(entry.franchiseeCommissionIncGst.toFixed(2)),
      billCreditsExGst: Number(entry.billCreditsExGst.toFixed(2)),
      billCreditsIncGst: Number(entry.billCreditsIncGst.toFixed(2)),
      shareOfTotalPercent: share,
      paidBillsCount: entry.paidBillsCount,
      awaitingBillsCount: entry.awaitingBillsCount,
      paymentStatus,
    });
  });

  return result
    .sort((a, b) => b.customerInvoicedExGst - a.customerInvoicedExGst)
    .slice(0, limit);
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
  let currCreditedBills = 0;
  let currBillCreditsEx = 0;
  let currBillCreditsInc = 0;
  let currPendingClawbackInc = 0;
  let sumCommissionRate = 0;

  let priorInvoiced = 0;
  let priorCommEx = 0;

  for (const b of bills) {
    if (isBillVoided(b)) continue;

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
    const bcEx = Number(b.billCreditTotalExGst || 0);
    const bcInc = Number(b.billCreditTotalIncGst || 0);
    const netPayableInc = getEffectiveBillPayableIncGst(b);
    const clawbackInc = Number(b.postTransferClawbackIncGst || 0);
    const margin = Number(b.franchisorRetainedExGst || 0);
    const rate = Number(b.commissionRatePercent || 0);
    const isCredited = isBillCredited(b);
    const isPaid = !isCredited && isBillPaid(b);

    if (isAllMonths || bMonth === targetMonth) {
      currInvoiced += custSub;
      currCommEx += commSub;
      currCommInc += commTot;
      currBillCreditsEx += bcEx;
      currBillCreditsInc += bcInc;
      currPendingClawbackInc += clawbackInc;
      currRetained += margin;
      currTotalBills += 1;
      sumCommissionRate += rate;

      if (isCredited) {
        currCreditedBills += 1;
      } else if (isPaid) {
        currPaidBills += 1;
        currPaidInc += netPayableInc;
      } else {
        currAwaitingBills += 1;
        currAwaitingInc += netPayableInc;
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
    creditedBillsCount: currCreditedBills,
    totalBillCreditsExGst: Number(currBillCreditsEx.toFixed(2)),
    totalBillCreditsIncGst: Number(currBillCreditsInc.toFixed(2)),
    netCommissionPayableExGst: Number(Math.max(0, currCommEx - currBillCreditsEx).toFixed(2)),
    netCommissionPayableIncGst: Number(Math.max(0, currCommInc - currBillCreditsInc).toFixed(2)),
    pendingClawbackIncGst: Number(currPendingClawbackInc.toFixed(2)),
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
    let creditedCount = 0;
    let billCreditsEx = 0;
    let billCreditsInc = 0;
    let pendingClawbackInc = 0;
    let sumRate = 0;

    let priorCommEx = 0;
    let priorInvoiced = 0;

    for (const b of bills) {
      if (isBillVoided(b)) continue;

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
      const bcEx = Number(b.billCreditTotalExGst || 0);
      const bcInc = Number(b.billCreditTotalIncGst || 0);
      const netPayableInc = getEffectiveBillPayableIncGst(b);
      const netPayableEx = getEffectiveBillPayableExGst(b);
      const clawbackInc = Number(b.postTransferClawbackIncGst || 0);
      const margin = Number(b.franchisorRetainedExGst || 0);
      const rate = Number(b.commissionRatePercent || 0);
      const isCredited = isBillCredited(b);
      const isPaid = !isCredited && isBillPaid(b);

      if (bMonth === m) {
        invoiced += custSub;
        commEx += commSub;
        commInc += commTot;
        billCreditsEx += bcEx;
        billCreditsInc += bcInc;
        pendingClawbackInc += clawbackInc;
        retained += margin;
        billsCount += 1;
        sumRate += rate;
        if (isCredited) {
          creditedCount += 1;
        } else if (isPaid) {
          paidCount += 1;
          paidInc += netPayableInc;
        } else {
          awaitingCount += 1;
          awaitingInc += netPayableInc;
        }
      } else if (priorM && bMonth === priorM) {
        priorCommEx += netPayableEx;
        priorInvoiced += custSub;
      }
    }

    const marginPct = invoiced > 0 ? Number(((retained / invoiced) * 100).toFixed(1)) : 0;
    const avgRate = billsCount > 0 ? Number((sumRate / billsCount).toFixed(1)) : 0;
    const netCommEx = Number(Math.max(0, commEx - billCreditsEx).toFixed(2));
    const netCommInc = Number(Math.max(0, commInc - billCreditsInc).toFixed(2));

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
      creditedBillsCount: creditedCount,
      totalBillCreditsExGst: Number(billCreditsEx.toFixed(2)),
      totalBillCreditsIncGst: Number(billCreditsInc.toFixed(2)),
      netCommissionPayableExGst: netCommEx,
      netCommissionPayableIncGst: netCommInc,
      pendingClawbackIncGst: Number(pendingClawbackInc.toFixed(2)),
      averageCommissionRate: avgRate,
      momDeltaCommissionExGst: computeMoMDelta(netCommEx, priorCommEx),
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
      creditedBillsCount: number;
      customerInvoicedExGst: number;
      totalCommissionExGst: number;
      totalCommissionIncGst: number;
      totalBillCreditsExGst: number;
      totalBillCreditsIncGst: number;
      paidCommissionIncGst: number;
      awaitingCommissionIncGst: number;
      franchisorRetainedExGst: number;
      priorCommissionExGst: number;
    }
  >();

  for (const b of bills) {
    if (isBillVoided(b)) continue;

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
        creditedBillsCount: 0,
        customerInvoicedExGst: 0,
        totalCommissionExGst: 0,
        totalCommissionIncGst: 0,
        totalBillCreditsExGst: 0,
        totalBillCreditsIncGst: 0,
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
    const bcEx = Number(b.billCreditTotalExGst || 0);
    const bcInc = Number(b.billCreditTotalIncGst || 0);
    const netPayableInc = getEffectiveBillPayableIncGst(b);
    const netPayableEx = getEffectiveBillPayableExGst(b);
    const margin = Number(b.franchisorRetainedExGst || 0);
    const rate = Number(b.commissionRatePercent || 0);
    const isCredited = isBillCredited(b);
    const isPaid = !isCredited && isBillPaid(b);

    if (isAllMonths || bMonth === targetMonth) {
      row.billsCount += 1;
      row.customerInvoicedExGst += custSub;
      row.totalCommissionExGst += commSub;
      row.totalCommissionIncGst += commTot;
      row.totalBillCreditsExGst += bcEx;
      row.totalBillCreditsIncGst += bcInc;
      row.franchisorRetainedExGst += margin;
      if (rate > 0) row.rates.push(rate);

      if (isCredited) {
        row.creditedBillsCount += 1;
      } else if (isPaid) {
        row.paidBillsCount += 1;
        row.paidCommissionIncGst += netPayableInc;
      } else {
        row.awaitingBillsCount += 1;
        row.awaitingCommissionIncGst += netPayableInc;
      }
    } else if (priorMonth && bMonth === priorMonth) {
      row.priorCommissionExGst += netPayableEx;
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

    const netCommEx = Number(Math.max(0, entry.totalCommissionExGst - entry.totalBillCreditsExGst).toFixed(2));
    const netCommInc = Number(Math.max(0, entry.totalCommissionIncGst - entry.totalBillCreditsIncGst).toFixed(2));

    leagueRows.push({
      franchiseeId: entry.franchiseeId,
      franchiseeName: entry.franchiseeName,
      state: inferFranchiseeState(entry.franchiseeName),
      defaultCommissionRatePercent: avgRate,
      billsCount: entry.billsCount,
      paidBillsCount: entry.paidBillsCount,
      awaitingBillsCount: entry.awaitingBillsCount,
      creditedBillsCount: entry.creditedBillsCount,
      customerInvoicedExGst: Number(entry.customerInvoicedExGst.toFixed(2)),
      totalCommissionExGst: Number(entry.totalCommissionExGst.toFixed(2)),
      totalCommissionIncGst: Number(entry.totalCommissionIncGst.toFixed(2)),
      totalBillCreditsExGst: Number(entry.totalBillCreditsExGst.toFixed(2)),
      totalBillCreditsIncGst: Number(entry.totalBillCreditsIncGst.toFixed(2)),
      netCommissionPayableExGst: netCommEx,
      netCommissionPayableIncGst: netCommInc,
      paidCommissionIncGst: Number(entry.paidCommissionIncGst.toFixed(2)),
      awaitingCommissionIncGst: Number(entry.awaitingCommissionIncGst.toFixed(2)),
      franchisorRetainedExGst: Number(entry.franchisorRetainedExGst.toFixed(2)),
      retainedMarginPercent: marginPct,
      momCommissionDelta: computeMoMDelta(netCommEx, entry.priorCommissionExGst),
    });
  });

  // Sort descending by net commission earned (after bill credits)
  return leagueRows.sort(
    (a, b) =>
      (b.netCommissionPayableExGst ?? b.totalCommissionExGst) -
      (a.netCommissionPayableExGst ?? a.totalCommissionExGst)
  );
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
  let creditedBillsCount = 0;
  let billCreditsEx = 0;
  let billCreditsInc = 0;
  let pendingClawbackInc = 0;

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
    creditedBillsCount += s.creditedBillsCount || 0;
    billCreditsEx += s.totalBillCreditsExGst || 0;
    billCreditsInc += s.totalBillCreditsIncGst || 0;
    pendingClawbackInc += s.pendingClawbackIncGst || 0;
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
    creditedBillsCount,
    totalBillCreditsExGst: Number(billCreditsEx.toFixed(2)),
    totalBillCreditsIncGst: Number(billCreditsInc.toFixed(2)),
    netCommissionPayableExGst: Number(Math.max(0, commEx - billCreditsEx).toFixed(2)),
    netCommissionPayableIncGst: Number(Math.max(0, commInc - billCreditsInc).toFixed(2)),
    pendingClawbackIncGst: Number(pendingClawbackInc.toFixed(2)),
    averageCommissionRate: avgRate,
  };
}

