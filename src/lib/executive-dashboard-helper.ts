import type { FinancialReportPayload } from '@/lib/financial-reporting-helper';

export interface PriorMonthCreditDatePoint {
  dateKey: string;
  dateLabel: string;
  creditMemosExGst: number;
  creditMemosIncGst: number;
  creditMemosCount: number;
  creditMemoLabels: string[];
  billCreditsExGst: number;
  billCreditsIncGst: number;
  billCreditsCount: number;
  billCreditLabels: string[];
}

export interface ExecutiveFinancialSummary {
  grossInvoicedExGst: number;
  grossInvoicedIncGst: number;
  creditMemosExGst: number;
  creditMemosIncGst: number;
  creditMemosCount: number;
  priorMonthCreditMemosCount: number;
  priorMonthCreditMemosExGst: number;
  priorMonthCreditMemosIncGst: number;
  priorMonthCreditMemoLabels: string[];
  netRevenueExGst: number;
  netRevenueIncGst: number;
  grossBillsExGst: number;
  grossBillsIncGst: number;
  billCreditsExGst: number;
  billCreditsIncGst: number;
  billCreditsCount: number;
  priorMonthBillCreditsCount: number;
  priorMonthBillCreditsExGst: number;
  priorMonthBillCreditsIncGst: number;
  priorMonthBillCreditLabels: string[];
  priorMonthCreditsByDate: PriorMonthCreditDatePoint[];
  netBillsExGst: number;
  netBillsIncGst: number;
  retainedMarginExGst: number;
  marginPercent: number;
  totalInvoicesCount: number;
  paidInvoicesCount: number;
  awaitingInvoicesCount: number;
  collectionRatePercent: number;
}

export interface ExecutiveLeadDrilldownItem {
  id: string;
  companyName: string;
  status: string;
  channel: 'Outbound' | 'Inbound' | 'Field Sales';
  franchisee: string;
  owner: string;
  dateEntered: string;
}

export const CLICKABLE_LEAD_STATUSES = new Set([
  'Won / Signed',
  'Appointment Booked',
  'Quote Sent',
  'Hot Lead',
  'Priority Lead',
]);

export interface LeadStatusBucket {
  status: string;
  count: number;
  percentage: number;
  outbound: number;
  inbound: number;
  field: number;
  leads?: ExecutiveLeadDrilldownItem[];
}

export interface ExecutiveLeadsSummary {
  totalLeads: number;
  statusBreakdown: LeadStatusBucket[];
  channelTotals: {
    outbound: number;
    inbound: number;
    field: number;
  };
}

export interface ExecutiveSignedCustomerItem {
  id: string;
  companyName: string;
  channel: 'Outbound' | 'Inbound' | 'Field Sales';
  franchisee: string;
  owner: string;
  dateSigned: string;
  dateCreated: string;
}

export interface ExecutiveCancelledCustomerItem {
  id: string;
  leadId?: string;
  companyName: string;
  franchisee: string;
  reason: string;
  cancellationDate: string;
  status: string;
}

export interface ExecutiveCustomerMovement {
  signedCount: number;
  signedByChannel: {
    outbound: number;
    inbound: number;
    field: number;
  };
  signedCustomers: ExecutiveSignedCustomerItem[];
  cancelledCount: number;
  cancelledCustomers: ExecutiveCancelledCustomerItem[];
  netMovement: number;
  cancelledReasons: Array<{ reason: string; count: number }>;
}

export interface ExecutiveDashboardPayload {
  month: string;
  monthLabel: string;
  financial: ExecutiveFinancialSummary;
  leads: ExecutiveLeadsSummary;
  customerMovement: ExecutiveCustomerMovement;
  generatedAt: string;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Formats a YYYY-MM month key into a human-readable label (e.g. "November 2026").
 */
export function formatExecutiveMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const d = new Date(Date.UTC(year, monthIdx, 1));
  if (Number.isNaN(d.getTime())) return monthKey;
  return d.toLocaleDateString('en-AU', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Parses flexible date representations (DD/MM/YYYY, YYYY-MM-DD, ISO timestamps,
 * or Firestore Timestamp-like objects) into a YYYY-MM key.
 */
export function parseFlexibleDateToMonthKey(value: unknown): string | null {
  if (!value) return null;

  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      if (!Number.isNaN(d.getTime())) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      }
    }
    const secs = typeof maybeTs.seconds === 'number' ? maybeTs.seconds : maybeTs._seconds;
    if (typeof secs === 'number') {
      const d = new Date(secs * 1000);
      if (!Number.isNaN(d.getTime())) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      }
    }
  }

  const raw = String(value).trim();
  if (!raw) return null;

  const cleaned = raw.replace(/\s*\([^)]*\)$/, '').trim();

  // YYYY-MM or YYYY-MM-DD (or ISO starting with YYYY-MM-DD)
  const isoPrefix = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T\s].*)?$/.exec(cleaned);
  if (isoPrefix) {
    const year = Number(isoPrefix[1]);
    const month = Number(isoPrefix[2]);
    if (month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or D/M/YY (with optional time suffix)
  const datePart = cleaned.split(' ')[0];
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(datePart);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }

  return null;
}

/**
 * Formats flexible date representations (Firestore Timestamp, DD/MM/YYYY, YYYY-MM-DD,
 * ISO strings, or Date.toString() like "Wed Nov 04 2026 ...") into "DD MMM YYYY".
 */
export function formatFlexibleDateDisplay(value: unknown): string {
  if (!value) return '';

  let dateObj: Date | null = null;

  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      if (!Number.isNaN(d.getTime())) dateObj = d;
    } else {
      const secs = typeof maybeTs.seconds === 'number' ? maybeTs.seconds : maybeTs._seconds;
      if (typeof secs === 'number') {
        const d = new Date(secs * 1000);
        if (!Number.isNaN(d.getTime())) dateObj = d;
      }
    }
  }

  if (!dateObj) {
    const raw = String(value).trim();
    if (!raw || raw === '[object Object]') return '';
    const cleaned = raw.replace(/\s*\([^)]*\)$/, '').trim();

    // YYYY-MM-DD or ISO
    const isoPrefix = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(cleaned);
    if (isoPrefix) {
      dateObj = new Date(Date.UTC(Number(isoPrefix[1]), Number(isoPrefix[2]) - 1, Number(isoPrefix[3])));
    } else {
      // DD/MM/YYYY or D/M/YY
      const datePart = cleaned.split(' ')[0];
      const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(datePart);
      if (dmy) {
        let year = Number(dmy[3]);
        if (year < 100) year += 2000;
        dateObj = new Date(Date.UTC(year, Number(dmy[2]) - 1, Number(dmy[1])));
      } else {
        const parsed = new Date(cleaned);
        if (!Number.isNaN(parsed.getTime())) {
          dateObj = new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
        }
      }
    }
  }

  if (!dateObj || Number.isNaN(dateObj.getTime())) return '';

  return dateObj.toLocaleDateString('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function isInboundLeadRecord(lead: Record<string, any>): boolean {
  const currentBucket = String(lead.bucket || '').toLowerCase().trim();
  if (currentBucket === 'inbound') return true;
  if (String(lead.leadType || '').toLowerCase().trim() === 'inbound') return true;
  if (
    String(lead.originalBucket || '').toLowerCase().trim() === 'inbound' ||
    lead.wasInbound === true ||
    lead.wasInboundBucket === true
  ) {
    return true;
  }
  if (
    Array.isArray(lead.bucketHistory) &&
    lead.bucketHistory.some(
      (bh: any) =>
        String(bh?.oldBucket || '').toLowerCase().trim() === 'inbound' ||
        String(bh?.newBucket || '').toLowerCase().trim() === 'inbound'
    )
  ) {
    return true;
  }

  const sourceStr = String(lead.customerSource || lead.source || lead.leadSource || '')
    .toLowerCase()
    .trim();
  if (
    sourceStr === 'website' ||
    Boolean(lead.inboundDetails) ||
    Boolean(lead.inboundPageUrl) ||
    Boolean(lead.pageURL)
  ) {
    return true;
  }

  return false;
}

function resolveLeadChannel(lead: Record<string, any>): 'outbound' | 'inbound' | 'field' {
  if (isInboundLeadRecord(lead)) return 'inbound';
  if (lead.fieldSales === true) return 'field';
  return 'outbound';
}

function normalizeLeadStatus(lead: Record<string, any>): string {
  const raw = String(lead.customerStatus || lead.status || '').trim();
  if (!raw) return 'Unspecified';
  if (raw === 'Signed' || raw === 'Won') return 'Won / Signed';
  return raw;
}

export function isSignedLeadRecord(lead: Record<string, any>): boolean {
  const customerStatus = String(lead.customerStatus || '').trim();
  const status = String(lead.status || '').trim();
  return (
    customerStatus === 'Won' ||
    customerStatus === 'Signed' ||
    customerStatus === 'Customer' ||
    status === 'Won' ||
    status === 'Signed' ||
    Boolean(lead.signedUpAt)
  );
}

/**
 * Summarizes all leads entered in `targetMonth` grouped by status and acquisition channel.
 */
export function summarizeCurrentMonthLeads(
  leads: Array<Record<string, any>>,
  targetMonth: string
): ExecutiveLeadsSummary {
  const statusMap = new Map<
    string,
    {
      status: string;
      count: number;
      outbound: number;
      inbound: number;
      field: number;
      leads: ExecutiveLeadDrilldownItem[];
    }
  >();
  const channelTotals = { outbound: 0, inbound: 0, field: 0 };
  let totalLeads = 0;

  for (const lead of leads) {
    if (lead.isDuplicate) continue;
    const entryMonth =
      parseFlexibleDateToMonthKey(lead.dateLeadEntered) ||
      parseFlexibleDateToMonthKey(lead.dateCreated) ||
      parseFlexibleDateToMonthKey(lead.createdAt);
    if (entryMonth !== targetMonth) continue;

    totalLeads += 1;
    const channel = resolveLeadChannel(lead);
    channelTotals[channel] += 1;

    const status = normalizeLeadStatus(lead);
    const existing = statusMap.get(status) || {
      status,
      count: 0,
      outbound: 0,
      inbound: 0,
      field: 0,
      leads: [],
    };
    existing.count += 1;
    existing[channel] += 1;

    if (CLICKABLE_LEAD_STATUSES.has(status) && lead.id) {
      const channelLabel =
        channel === 'inbound' ? 'Inbound' : channel === 'field' ? 'Field Sales' : 'Outbound';
      existing.leads.push({
        id: String(lead.id),
        companyName: String(lead.companyName || lead.businessName || 'Unnamed Lead').trim(),
        status,
        channel: channelLabel,
        franchisee: String(lead.franchiseeName || lead.franchisee || 'Unassigned').trim(),
        owner: String(lead.accountManagerAssigned || lead.dialerAssigned || '').trim(),
        dateEntered: formatFlexibleDateDisplay(
          lead.dateLeadEntered || lead.dateCreated || lead.createdAt
        ),
      });
    }

    statusMap.set(status, existing);
  }

  const statusBreakdown: LeadStatusBucket[] = Array.from(statusMap.values())
    .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status))
    .map((item) => ({
      status: item.status,
      count: item.count,
      outbound: item.outbound,
      inbound: item.inbound,
      field: item.field,
      percentage: totalLeads > 0 ? Math.round((item.count / totalLeads) * 1000) / 10 : 0,
      ...(item.leads.length > 0 ? { leads: item.leads } : {}),
    }));

  return {
    totalLeads,
    statusBreakdown,
    channelTotals,
  };
}

/**
 * Counts customers signed during `targetMonth` by acquisition channel.
 */
export function summarizeCurrentMonthSigned(
  leads: Array<Record<string, any>>,
  targetMonth: string
): {
  signedCount: number;
  signedByChannel: { outbound: number; inbound: number; field: number };
  signedCustomers: ExecutiveSignedCustomerItem[];
} {
  const signedByChannel = { outbound: 0, inbound: 0, field: 0 };
  const signedCustomers: ExecutiveSignedCustomerItem[] = [];
  let signedCount = 0;

  for (const lead of leads) {
    if (lead.isDuplicate) continue;
    if (!isSignedLeadRecord(lead)) continue;
    const rawSignedDate =
      lead.signedUpAt ||
      lead.wonAt ||
      lead.dateSigned ||
      lead.signedAt ||
      lead.dateLeadEntered ||
      lead.dateCreated ||
      lead.createdAt;
    const signedMonth = parseFlexibleDateToMonthKey(rawSignedDate);

    if (signedMonth !== targetMonth) continue;

    signedCount += 1;
    const channel = resolveLeadChannel(lead);
    signedByChannel[channel] += 1;

    const channelLabel =
      channel === 'inbound' ? 'Inbound' : channel === 'field' ? 'Field Sales' : 'Outbound';
    signedCustomers.push({
      id: String(lead.id || ''),
      companyName: String(lead.companyName || lead.businessName || 'Unnamed Customer').trim(),
      channel: channelLabel,
      franchisee: String(lead.franchiseeName || lead.franchisee || 'Unassigned').trim(),
      owner: String(lead.accountManagerAssigned || lead.dialerAssigned || '').trim(),
      dateSigned: formatFlexibleDateDisplay(rawSignedDate),
      dateCreated: formatFlexibleDateDisplay(lead.dateLeadEntered || lead.dateCreated || lead.createdAt),
    });
  }

  return { signedCount, signedByChannel, signedCustomers };
}

/**
 * Counts customers cancelled during `targetMonth`, deduplicated by customer identifier
 * and excluding Saved/Retained outcomes.
 */
export function summarizeCurrentMonthCancelled(
  cancellations: Array<Record<string, any>>,
  targetMonth: string
): {
  cancelledCount: number;
  cancelledReasons: Array<{ reason: string; count: number }>;
  cancelledCustomers: ExecutiveCancelledCustomerItem[];
} {
  const seenCustomerKeys = new Set<string>();
  const reasonMap = new Map<string, number>();
  const cancelledCustomers: ExecutiveCancelledCustomerItem[] = [];

  for (const rec of cancellations) {
    const statusLower = String(rec.status || '').trim().toLowerCase();
    if (statusLower === 'saved' || statusLower === 'retained' || statusLower === 'voided') {
      continue;
    }

    const rawCancelDate =
      rec.trueServiceCancellationDate ||
      rec.effectiveDate ||
      rec.cancellationDate ||
      rec.cancellationdate ||
      rec.processedAt ||
      rec.requestedDate;
    const cancelMonth = parseFlexibleDateToMonthKey(rawCancelDate);

    if (cancelMonth !== targetMonth) continue;

    const dedupKey = String(
      rec.netsuiteId ||
        rec.internalId ||
        rec.internalid ||
        rec.prospectPlusId ||
        rec.prospectplusId ||
        rec.leadId ||
        rec.companyName ||
        rec.id ||
        ''
    )
      .trim()
      .toLowerCase();

    if (!dedupKey || seenCustomerKeys.has(dedupKey)) continue;
    seenCustomerKeys.add(dedupKey);

    const reason = String(rec.cancellationReason || rec.cancellationTheme || 'Other').trim() || 'Other';
    reasonMap.set(reason, (reasonMap.get(reason) || 0) + 1);

    cancelledCustomers.push({
      id: String(rec.id || dedupKey),
      leadId: rec.leadId ? String(rec.leadId) : undefined,
      companyName: String(rec.companyName || 'Unknown Company').trim(),
      franchisee: String(rec.franchiseeName || rec.franchisee || 'Unassigned').trim(),
      reason,
      cancellationDate: formatFlexibleDateDisplay(rawCancelDate),
      status: String(rec.status || 'Cancelled').trim(),
    });
  }

  const cancelledReasons = Array.from(reasonMap.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

  return {
    cancelledCount: seenCustomerKeys.size,
    cancelledReasons,
    cancelledCustomers,
  };
}

export interface DirectMonthCreditsInput {
  creditMemosExGst: number;
  creditMemosIncGst: number;
  creditMemosCount: number;
  priorMonthCreditMemosCount?: number;
  priorMonthCreditMemosExGst?: number;
  priorMonthCreditMemosIncGst?: number;
  priorMonthCreditMemoLabels?: string[];
  billCreditsExGst: number;
  billCreditsIncGst: number;
  billCreditsCount: number;
  priorMonthBillCreditsCount?: number;
  priorMonthBillCreditsExGst?: number;
  priorMonthBillCreditsIncGst?: number;
  priorMonthBillCreditLabels?: string[];
  priorMonthCreditsByDate?: PriorMonthCreditDatePoint[];
}

/**
 * Normalizes `computeFinancialReport().kpis` into the Executive Dashboard financial contract,
 * combining November invoices/bills with all credit memos and bill credits whose `creditDate`
 * falls in the target month.
 */
export function buildFinancialSummaryFromReport(
  summary: Partial<FinancialReportPayload['kpis']> | null | undefined,
  directCredits?: DirectMonthCreditsInput
): ExecutiveFinancialSummary {
  const reportNetRevEx = round2(summary?.totalInvoicedExGst ?? 0);
  const reportNetRevInc = round2(summary?.totalInvoicedIncGst ?? 0);
  const reportCmEx = round2(summary?.totalCreditMemosExGst ?? 0);
  const reportCmInc = round2(summary?.totalCreditMemosIncGst ?? 0);

  const grossInvoicedExGst = round2(
    summary?.grossInvoicedExGst ?? reportNetRevEx + reportCmEx
  );
  const grossInvoicedIncGst = round2(reportNetRevInc + reportCmInc);

  const creditMemosExGst = round2(
    directCredits ? directCredits.creditMemosExGst : reportCmEx
  );
  const creditMemosIncGst = round2(
    directCredits ? directCredits.creditMemosIncGst : reportCmInc
  );
  const creditMemosCount = directCredits ? directCredits.creditMemosCount : 0;

  const netRevenueExGst = round2(Math.max(0, grossInvoicedExGst - creditMemosExGst));
  const netRevenueIncGst = round2(Math.max(0, grossInvoicedIncGst - creditMemosIncGst));

  const reportNetBillsEx = round2(summary?.totalCommissionExGst ?? 0);
  const reportNetBillsInc = round2(summary?.totalCommissionIncGst ?? 0);
  const reportBcEx = round2(summary?.totalBillCreditsExGst ?? 0);
  const reportBcInc = round2(summary?.totalBillCreditsIncGst ?? 0);

  const grossBillsExGst = round2(
    summary?.grossCommissionExGst ?? reportNetBillsEx + reportBcEx
  );
  const grossBillsIncGst = round2(reportNetBillsInc + reportBcInc);

  const billCreditsExGst = round2(
    directCredits ? directCredits.billCreditsExGst : reportBcEx
  );
  const billCreditsIncGst = round2(
    directCredits ? directCredits.billCreditsIncGst : reportBcInc
  );
  const billCreditsCount = directCredits ? directCredits.billCreditsCount : 0;

  const netBillsExGst = round2(Math.max(0, grossBillsExGst - billCreditsExGst));
  const netBillsIncGst = round2(Math.max(0, grossBillsIncGst - billCreditsIncGst));

  const retainedMarginExGst = round2(netRevenueExGst - netBillsExGst);
  const marginPercent =
    netRevenueExGst > 0
      ? Math.round((retainedMarginExGst / netRevenueExGst) * 1000) / 10
      : 0;

  return {
    grossInvoicedExGst,
    grossInvoicedIncGst,
    creditMemosExGst,
    creditMemosIncGst,
    creditMemosCount,
    priorMonthCreditMemosCount: directCredits?.priorMonthCreditMemosCount ?? 0,
    priorMonthCreditMemosExGst: round2(directCredits?.priorMonthCreditMemosExGst ?? 0),
    priorMonthCreditMemosIncGst: round2(directCredits?.priorMonthCreditMemosIncGst ?? 0),
    priorMonthCreditMemoLabels: directCredits?.priorMonthCreditMemoLabels ?? [],
    netRevenueExGst,
    netRevenueIncGst,
    grossBillsExGst,
    grossBillsIncGst,
    billCreditsExGst,
    billCreditsIncGst,
    billCreditsCount,
    priorMonthBillCreditsCount: directCredits?.priorMonthBillCreditsCount ?? 0,
    priorMonthBillCreditsExGst: round2(directCredits?.priorMonthBillCreditsExGst ?? 0),
    priorMonthBillCreditsIncGst: round2(directCredits?.priorMonthBillCreditsIncGst ?? 0),
    priorMonthBillCreditLabels: directCredits?.priorMonthBillCreditLabels ?? [],
    priorMonthCreditsByDate: directCredits?.priorMonthCreditsByDate ?? [],
    netBillsExGst,
    netBillsIncGst,
    retainedMarginExGst,
    marginPercent,
    totalInvoicesCount: Number(summary?.totalInvoicesCount ?? 0),
    paidInvoicesCount: Number(summary?.paidInvoicesCount ?? 0),
    awaitingInvoicesCount: Number(summary?.awaitingInvoicesCount ?? 0),
    collectionRatePercent: Number(summary?.collectionRatePercent ?? 0),
  };
}
