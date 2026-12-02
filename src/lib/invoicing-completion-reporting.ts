import {
  normalizeInvoiceType,
  resolveCustomerPartnerChannel,
  type CustomerPartnerChannel,
} from '@/lib/financial-reporting-helper';
import type { FranchiseeCompletionRow } from '@/lib/invoicing-completion-utils';
import type { NormalizedInvoiceLineItem } from '@/lib/utils';

export interface RawReportingInvoice {
  id: string;
  companyId: string;
  companyName?: string;
  franchisee?: string;
  franchiseeId?: string;
  invoiceDate?: string;
  billingMonth?: string;
  invoiceType?: string;
  status?: string;
  totalAmountIncGst: number;
  totalAmountExGst: number;
  partnerChannel?: CustomerPartnerChannel;
}

export interface RawExportableInvoice extends RawReportingInvoice {
  invoiceNumber?: string;
  createdAt?: string;
  lineItems: NormalizedInvoiceLineItem[];
}

export interface CompletedFranchiseeInvoiceExportLineItem {
  service: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface CompletedFranchiseeInvoiceExportItem {
  invoiceId: string;
  docId: string;
  companyId: string;
  customerName: string;
  linkedFranchisee: string;
  partnerProgram: CustomerPartnerChannel;
  createdAt: string;
  invoiceDate: string;
  invoiceType: string;
  status: string;
  totalAmountIncGst: number;
  totalAmountExGst: number;
  lineItems: CompletedFranchiseeInvoiceExportLineItem[];
}

export interface RawReportingCompany {
  id: string;
  companyName?: string;
  franchisee?: string;
  franchiseeId?: string;
  status?: string;
  customerStatus?: string;
  customerSource?: string;
  campaign?: string;
  partnerProgram?: string;
  leadSource?: string;
  promoCode?: string;
  notes?: string;
}

export interface PartnerProgramReportRow {
  partnerProgram: CustomerPartnerChannel;
  customersInvoiced: number;
  invoiceCount: number;
  totalValueIncGst: number;
  totalValueExGst: number;
  sharePct: number;
}

export interface InvoiceTypeReportRow {
  invoiceType: string;
  customersInvoiced: number;
  invoiceCount: number;
  totalValueIncGst: number;
  totalValueExGst: number;
  sharePct: number;
}

export interface FranchiseeReportingRow {
  key: string;
  franchiseeId: string;
  franchiseeName: string;
  state: string;
  isCompleted: boolean;
  signedCustomers: number;
  customersInvoiced: number;
  customersNotInvoiced: number;
  noServicesCount: number;
  productOnlyNoServicesCount: number;
  cancellationRequestedCount: number;
  invoiceCount: number;
  totalValueIncGst: number;
  totalValueExGst: number;
  topPartnerProgram: string;
  partnerSummary: string;
  invoiceTypeSummary: string;
}

export interface NotInvoicedCustomerReportItem {
  companyId: string;
  companyName: string;
  franchiseeName: string;
  state: string;
  partnerProgram: string;
  reason: 'No Services' | 'Accounts Assistance' | 'Sales Follow-Up' | 'Uninvoiced';
  notes: string;
  hasInvoiceForMonth?: boolean;
  invoicedTypes?: string[];
}

export interface CancellationCustomerExportItem {
  companyId: string;
  companyName: string;
  entityId?: string | null;
  franchiseeName: string;
  state: string;
  cancellationDate?: string | null;
  cancellationReason?: string | null;
  csStageLabel?: string | null;
  csProcessedBy?: string | null;
  csSaveStrategy?: string | null;
}

export interface InvoicingReportingPayload {
  billingMonth: string;
  totals: {
    customersInvoiced: number;
    totalSignedCustomers: number;
    customersNotInvoiced: number;
    noServicesCount: number;
    productOnlyNoServicesCount: number;
    cancellationRequestedCount: number;
    invoiceCount: number;
    totalValueIncGst: number;
    totalValueExGst: number;
  };
  partnerPrograms: PartnerProgramReportRow[];
  invoiceTypes: InvoiceTypeReportRow[];
  franchisees: FranchiseeReportingRow[];
  notInvoicedCustomers: NotInvoicedCustomerReportItem[];
}

export type ReportingFranchiseeSortColumn =
  | 'franchiseeName'
  | 'isCompleted'
  | 'customersInvoiced'
  | 'customersNotInvoiced'
  | 'noServicesCount'
  | 'cancellationRequestedCount'
  | 'invoiceCount'
  | 'topPartnerProgram'
  | 'totalValue';

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function norm(v?: string | null): string {
  return String(v || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function isExcludedInvoiceStatus(status?: string | null): boolean {
  const s = norm(status);
  return s === 'voided' || s === 'void' || s === 'cancelled' || s === 'canceled' || s === 'draft';
}

export function isMpShopInvoiceType(invoiceType?: string | null): boolean {
  const t = norm(invoiceType);
  return t === 'mp shop' || t === 'mp_shop' || t === 'mpshop' || t.includes('mp shop');
}

function buildCompletedFranchiseeLookup(completionRows: FranchiseeCompletionRow[]) {
  const completedRows = completionRows.filter((r) => r.isCompleted);
  const completedFranchiseeNames = new Set(
    completedRows.map((r) => norm(r.franchiseeName)).filter(Boolean)
  );
  const completedFranchiseeIds = new Set(
    completedRows.map((r) => String(r.franchiseeId || '').trim()).filter(Boolean)
  );
  const completedNormNameById = new Map<string, string>();
  const completedDisplayNameByNorm = new Map<string, string>();
  for (const r of completedRows) {
    const fid = String(r.franchiseeId || '').trim();
    const nName = norm(r.franchiseeName);
    if (fid) completedNormNameById.set(fid, nName);
    if (nName && !completedDisplayNameByNorm.has(nName)) {
      completedDisplayNameByNorm.set(nName, String(r.franchiseeName).trim());
    }
  }
  return {
    completedRows,
    completedFranchiseeNames,
    completedFranchiseeIds,
    completedNormNameById,
    completedDisplayNameByNorm,
  };
}

function stripMailPlusPrefix(v?: string | null): string {
  return String(v || '')
    .trim()
    .replace(/^mailplus\s+/i, '')
    .trim();
}

function resolveCompletedFranchiseeNormName(
  inv: RawReportingInvoice,
  lookup: ReturnType<typeof buildCompletedFranchiseeLookup>,
  companyFranchiseeMap: Map<string, string>
): string {
  const invFranchId = String(inv.franchiseeId || '').trim();
  if (invFranchId) {
    const byId = lookup.completedNormNameById.get(invFranchId);
    if (byId) return byId;
  }

  const candidates = [inv.franchisee, companyFranchiseeMap.get(inv.companyId)];
  for (const candidate of candidates) {
    const exact = norm(candidate);
    if (!exact) continue;
    if (lookup.completedFranchiseeNames.has(exact)) return exact;
    const withoutPrefix = norm(stripMailPlusPrefix(candidate));
    if (withoutPrefix && lookup.completedFranchiseeNames.has(withoutPrefix)) {
      return withoutPrefix;
    }
  }

  return norm(inv.franchisee || companyFranchiseeMap.get(inv.companyId) || '');
}

function isInvoiceFromCompletedFranchisee(
  inv: RawReportingInvoice,
  lookup: ReturnType<typeof buildCompletedFranchiseeLookup>,
  companyFranchiseeMap: Map<string, string>,
  targetFranchisee: string | Set<string> | null
): boolean {
  if (isExcludedInvoiceStatus(inv.status)) return false;
  if (isMpShopInvoiceType(inv.invoiceType)) return false;
  const invFranchId = String(inv.franchiseeId || '').trim();
  const invFranchName = resolveCompletedFranchiseeNormName(inv, lookup, companyFranchiseeMap);
  const isFromCompleted =
    (invFranchName && lookup.completedFranchiseeNames.has(invFranchName)) ||
    (invFranchId && lookup.completedFranchiseeIds.has(invFranchId));
  if (!isFromCompleted) return false;
  if (targetFranchisee instanceof Set) {
    if (targetFranchisee.size > 0 && !targetFranchisee.has(invFranchName)) {
      return false;
    }
  } else if (targetFranchisee && invFranchName !== targetFranchisee) {
    return false;
  }
  return true;
}

export function buildInvoicingReporting(params: {
  billingMonth: string;
  completionRows: FranchiseeCompletionRow[];
  invoices: RawReportingInvoice[];
  companies: RawReportingCompany[];
  franchiseeFilter?: string;
}): InvoicingReportingPayload {
  const { billingMonth, completionRows, invoices, companies, franchiseeFilter } = params;
  const targetFranchisee = franchiseeFilter && franchiseeFilter !== 'all' ? norm(franchiseeFilter) : null;

  // Map companyId -> resolved partner channel & franchisee
  const companyPartnerMap = new Map<string, CustomerPartnerChannel>();
  const companyFranchiseeMap = new Map<string, string>();
  const signedCountByFranchisee = new Map<string, number>();

  for (const c of companies) {
    const channel = resolveCustomerPartnerChannel(c as any);
    companyPartnerMap.set(c.id, channel);
    if (c.franchisee) {
      companyFranchiseeMap.set(c.id, String(c.franchisee).trim());
    }
    const st = norm(c.customerStatus || c.status);
    if (st === 'signed' && c.franchisee) {
      const fKey = norm(c.franchisee);
      signedCountByFranchisee.set(fKey, (signedCountByFranchisee.get(fKey) || 0) + 1);
    }
  }

  // Scope reporting strictly to franchisees that have completed monthly invoicing
  const lookup = buildCompletedFranchiseeLookup(completionRows);
  const {
    completedRows,
    completedFranchiseeNames,
    completedNormNameById: completedNameById,
  } = lookup;
  const scopedCompletionRows = targetFranchisee
    ? completedRows.filter((r) => norm(r.franchiseeName) === targetFranchisee)
    : completedRows;

  // Filter valid invoices & scope to completed franchisees (exclude voided/draft and MP Shop invoices)
  const validInvoices = invoices.filter((inv) =>
    isInvoiceFromCompletedFranchisee(inv, lookup, companyFranchiseeMap, targetFranchisee)
  );

  // Aggregate Partner Programs, Invoice Types, and per-Franchisee metrics
  const partnerMap = new Map<
    CustomerPartnerChannel,
    { customers: Set<string>; count: number; inc: number; ex: number }
  >();
  const typeMap = new Map<
    string,
    { customers: Set<string>; count: number; inc: number; ex: number }
  >();
  const franchInvMap = new Map<
    string,
    {
      customers: Set<string>;
      count: number;
      inc: number;
      ex: number;
      byPartner: Map<CustomerPartnerChannel, { count: number; inc: number }>;
      byType: Map<string, { count: number; inc: number }>;
    }
  >();

  const allInvoicedCustomers = new Set<string>();
  const invoicedTypesByCustomer = new Map<string, Set<string>>();
  let totalValueIncGst = 0;
  let totalValueExGst = 0;

  for (const inv of validInvoices) {
    const custKey = inv.companyId || norm(inv.companyName) || inv.id;
    const partner =
      inv.partnerChannel || companyPartnerMap.get(inv.companyId) || 'Standard (BAU)';
    const invType = normalizeInvoiceType(inv.invoiceType);
    const inc = Number(inv.totalAmountIncGst || 0);
    const ex = Number(inv.totalAmountExGst || 0);
    const invFranchId = String(inv.franchiseeId || '').trim();
    const rawFranchName = String(
      inv.franchisee || companyFranchiseeMap.get(inv.companyId) || 'Unassigned'
    ).trim();
    const franchKey =
      (invFranchId && completedNameById.get(invFranchId)) || norm(rawFranchName);

    allInvoicedCustomers.add(custKey);
    const tSet = invoicedTypesByCustomer.get(custKey) || new Set<string>();
    tSet.add(invType);
    invoicedTypesByCustomer.set(custKey, tSet);
    totalValueIncGst += inc;
    totalValueExGst += ex;

    // Partner Program
    const pEntry = partnerMap.get(partner) || {
      customers: new Set<string>(),
      count: 0,
      inc: 0,
      ex: 0,
    };
    pEntry.customers.add(custKey);
    pEntry.count += 1;
    pEntry.inc += inc;
    pEntry.ex += ex;
    partnerMap.set(partner, pEntry);

    // Invoice Type
    const tEntry = typeMap.get(invType) || {
      customers: new Set<string>(),
      count: 0,
      inc: 0,
      ex: 0,
    };
    tEntry.customers.add(custKey);
    tEntry.count += 1;
    tEntry.inc += inc;
    tEntry.ex += ex;
    typeMap.set(invType, tEntry);

    // Franchisee
    const fEntry = franchInvMap.get(franchKey) || {
      customers: new Set<string>(),
      count: 0,
      inc: 0,
      ex: 0,
      byPartner: new Map(),
      byType: new Map(),
    };
    fEntry.customers.add(custKey);
    fEntry.count += 1;
    fEntry.inc += inc;
    fEntry.ex += ex;

    const fp = fEntry.byPartner.get(partner) || { count: 0, inc: 0 };
    fp.count += 1;
    fp.inc += inc;
    fEntry.byPartner.set(partner, fp);

    const ft = fEntry.byType.get(invType) || { count: 0, inc: 0 };
    ft.count += 1;
    ft.inc += inc;
    fEntry.byType.set(invType, ft);

    franchInvMap.set(franchKey, fEntry);
  }

  const partnerPrograms: PartnerProgramReportRow[] = Array.from(partnerMap.entries())
    .map(([partnerProgram, data]) => ({
      partnerProgram,
      customersInvoiced: data.customers.size,
      invoiceCount: data.count,
      totalValueIncGst: round2(data.inc),
      totalValueExGst: round2(data.ex),
      sharePct:
        totalValueIncGst > 0 ? Math.round((data.inc / totalValueIncGst) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.totalValueIncGst - a.totalValueIncGst);

  const invoiceTypes: InvoiceTypeReportRow[] = Array.from(typeMap.entries())
    .map(([invoiceType, data]) => ({
      invoiceType,
      customersInvoiced: data.customers.size,
      invoiceCount: data.count,
      totalValueIncGst: round2(data.inc),
      totalValueExGst: round2(data.ex),
      sharePct:
        totalValueIncGst > 0 ? Math.round((data.inc / totalValueIncGst) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.totalValueIncGst - a.totalValueIncGst);

  // Build Franchisee-level rows from completionRows + live invoice stats
  let totalSignedCustomers = 0;
  let totalCustomersNotInvoiced = 0;
  let totalNoServicesCount = 0;
  let totalCancellationRequestedCount = 0;

  const franchisees: FranchiseeReportingRow[] = scopedCompletionRows.map((row) => {
    const fKey = norm(row.franchiseeName);
    const invStats = franchInvMap.get(fKey);

    const signedCustomers =
      row.totalSignedCustomers > 0
        ? row.totalSignedCustomers
        : signedCountByFranchisee.get(fKey) || 0;

    const productOnlyNoServicesCount = row.noServicesCustomers.filter((item) => {
      const cid = String(item.companyId || '').trim();
      return Boolean(cid && allInvoicedCustomers.has(cid));
    }).length;

    const cancellationRequestedCount = row.cancelledCount;
    const noServicesCount = row.noServicesCount;

    // Reconcile Invoiced + Not Invoiced + To Cancel = Signed Customers:
    // Any customer marked "No Services" who also has a valid MP Products / LocalMile invoice
    // is counted in Invoiced rather than Not Invoiced.
    const baseInvoiced =
      row.isCompleted && row.invoicedCustomersCount > 0
        ? row.invoicedCustomersCount
        : invStats?.customers.size || 0;
    const customersInvoiced = Math.min(
      signedCustomers || baseInvoiced + productOnlyNoServicesCount,
      baseInvoiced + productOnlyNoServicesCount
    );
    const customersNotInvoiced = Math.max(
      0,
      signedCustomers - customersInvoiced - cancellationRequestedCount
    );

    totalSignedCustomers += signedCustomers;
    totalCustomersNotInvoiced += customersNotInvoiced;
    totalNoServicesCount += noServicesCount;
    totalCancellationRequestedCount += cancellationRequestedCount;

    const partnerEntries = invStats
      ? Array.from(invStats.byPartner.entries()).sort((a, b) => b[1].inc - a[1].inc)
      : [];
    const typeEntries = invStats
      ? Array.from(invStats.byType.entries()).sort((a, b) => b[1].inc - a[1].inc)
      : [];

    const topPartnerProgram = partnerEntries[0]?.[0] || '—';
    const partnerSummary =
      partnerEntries.length > 0
        ? partnerEntries.map(([p, d]) => `${p} (${d.count})`).join(', ')
        : '—';
    const invoiceTypeSummary =
      typeEntries.length > 0
        ? typeEntries.map(([t, d]) => `${t} (${d.count})`).join(', ')
        : '—';

    return {
      key: row.key,
      franchiseeId: row.franchiseeId,
      franchiseeName: row.franchiseeName,
      state: row.state,
      isCompleted: row.isCompleted,
      signedCustomers,
      customersInvoiced,
      customersNotInvoiced,
      noServicesCount,
      productOnlyNoServicesCount,
      cancellationRequestedCount,
      invoiceCount: invStats?.count || 0,
      totalValueIncGst: round2(invStats ? invStats.inc : row.totalInvoicedAmount),
      totalValueExGst: round2(invStats ? invStats.ex : row.totalInvoicedAmount / 1.1),
      topPartnerProgram,
      partnerSummary,
      invoiceTypeSummary,
    };
  });

  // Sum reconciled Invoiced across completed franchisees (falls back to validInvoices count)
  const summedCustomersInvoiced = franchisees.reduce(
    (sum, f) => sum + f.customersInvoiced,
    0
  );
  const finalCustomersInvoiced =
    summedCustomersInvoiced > 0 ? summedCustomersInvoiced : allInvoicedCustomers.size;

  const finalTotalInc =
    totalValueIncGst > 0
      ? totalValueIncGst
      : scopedCompletionRows.reduce((sum, r) => sum + (r.isCompleted ? r.totalInvoicedAmount : 0), 0);

  const finalTotalEx =
    totalValueExGst > 0 ? totalValueExGst : finalTotalInc / 1.1;

  // Build list of customers NOT invoiced across completed franchisees
  const stateByFranchisee = new Map<string, string>();
  for (const r of scopedCompletionRows) {
    stateByFranchisee.set(norm(r.franchiseeName), r.state || '');
  }

  const notInvoicedMap = new Map<string, NotInvoicedCustomerReportItem>();
  const cancelledIdsByFranchisee = new Set<string>();

  for (const r of scopedCompletionRows) {
    const fKey = norm(r.franchiseeName);
    for (const c of r.cancelledCustomers) {
      const cid = String(c.companyId || '').trim();
      if (cid) cancelledIdsByFranchisee.add(`${fKey}::${cid}`);
    }

    const addReconciled = (
      list: typeof r.noServicesCustomers,
      reason: NotInvoicedCustomerReportItem['reason']
    ) => {
      for (const item of list) {
        const cid = String(item.companyId || '').trim();
        const key = `${fKey}::${cid || norm(item.companyName)}`;
        if (notInvoicedMap.has(key)) continue;
        const hasInv = Boolean(cid && allInvoicedCustomers.has(cid));
        const invTypes = cid && invoicedTypesByCustomer.has(cid)
          ? Array.from(invoicedTypesByCustomer.get(cid)!)
          : [];
        notInvoicedMap.set(key, {
          companyId: cid,
          companyName: item.companyName || 'Unknown Customer',
          franchiseeName: r.franchiseeName,
          state: r.state || '',
          partnerProgram: (cid && companyPartnerMap.get(cid)) || 'Standard (BAU)',
          reason,
          notes: item.issueReason || item.notes || '',
          hasInvoiceForMonth: hasInv,
          invoicedTypes: invTypes,
        });
      }
    };

    addReconciled(r.noServicesCustomers, 'No Services');
    addReconciled(r.accountsAssistanceCustomers, 'Accounts Assistance');
    addReconciled(r.salesFollowupCustomers, 'Sales Follow-Up');
  }

  // Also include signed customers of completed franchisees who have no invoice and no reconciliation record
  for (const c of companies) {
    const st = norm(c.customerStatus || c.status);
    if (st !== 'signed') continue;
    const fName = String(c.franchisee || '').trim();
    const fKey = norm(fName);
    if (!fKey || !completedFranchiseeNames.has(fKey)) continue;
    if (targetFranchisee && fKey !== targetFranchisee) continue;

    const cid = String(c.id || '').trim();
    if (!cid || allInvoicedCustomers.has(cid)) continue;
    if (cancelledIdsByFranchisee.has(`${fKey}::${cid}`)) continue;

    const key = `${fKey}::${cid}`;
    if (!notInvoicedMap.has(key)) {
      notInvoicedMap.set(key, {
        companyId: cid,
        companyName: String(c.companyName || cid).trim(),
        franchiseeName: fName,
        state: stateByFranchisee.get(fKey) || '',
        partnerProgram: companyPartnerMap.get(cid) || 'Standard (BAU)',
        reason: 'Uninvoiced',
        notes: '',
      });
    }
  }

  const notInvoicedCustomers = Array.from(notInvoicedMap.values()).sort((a, b) =>
    a.franchiseeName.localeCompare(b.franchiseeName, undefined, { numeric: true }) ||
    a.companyName.localeCompare(b.companyName, undefined, { numeric: true })
  );

  const productOnlyNoServicesCount = notInvoicedCustomers.filter(
    (c) => c.reason === 'No Services' && c.hasInvoiceForMonth
  ).length;

  return {
    billingMonth,
    totals: {
      customersInvoiced: finalCustomersInvoiced,
      totalSignedCustomers,
      customersNotInvoiced: totalCustomersNotInvoiced,
      noServicesCount: totalNoServicesCount,
      productOnlyNoServicesCount,
      cancellationRequestedCount: totalCancellationRequestedCount,
      invoiceCount: validInvoices.length,
      totalValueIncGst: round2(finalTotalInc),
      totalValueExGst: round2(finalTotalEx),
    },
    partnerPrograms,
    invoiceTypes,
    franchisees,
    notInvoicedCustomers,
  };
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildNotInvoicedCsv(items: NotInvoicedCustomerReportItem[]): string {
  const headers = [
    'Customer Name',
    'Company ID',
    'Franchisee',
    'State',
    'Partner Program',
    'Reason / Status',
    'Also Invoiced For',
    'Notes',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const item of items) {
    lines.push(
      [
        item.companyName,
        item.companyId,
        item.franchiseeName,
        item.state,
        item.partnerProgram,
        item.reason,
        item.hasInvoiceForMonth ? (item.invoicedTypes?.join('; ') || 'Yes') : '',
        item.notes,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function buildCancellationRequestsCsv(items: CancellationCustomerExportItem[]): string {
  const headers = [
    'Customer Name',
    'Company ID',
    'Entity ID',
    'Franchisee',
    'State',
    'Effective Date',
    'Cancellation Reason',
    'CS Stage',
    'CS Owner',
    'Save Strategy',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const item of items) {
    lines.push(
      [
        item.companyName,
        item.companyId,
        item.entityId || '',
        item.franchiseeName,
        item.state,
        item.cancellationDate || '',
        item.cancellationReason || '',
        item.csStageLabel || 'Awaiting CS Review',
        item.csProcessedBy || '',
        item.csSaveStrategy || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function sortFranchiseeReportingRows(
  rows: FranchiseeReportingRow[],
  sortColumn: ReportingFranchiseeSortColumn,
  sortDirection: 'asc' | 'desc',
  gstMode: 'inc' | 'ex' = 'inc'
): FranchiseeReportingRow[] {
  const dir = sortDirection === 'asc' ? 1 : -1;
  const copy = [...rows];

  copy.sort((a, b) => {
    switch (sortColumn) {
      case 'franchiseeName':
        return (
          a.franchiseeName.localeCompare(b.franchiseeName, undefined, {
            numeric: true,
            sensitivity: 'base',
          }) * dir
        );
      case 'isCompleted':
        if (a.isCompleted !== b.isCompleted) {
          return (Number(a.isCompleted) - Number(b.isCompleted)) * dir;
        }
        break;
      case 'customersInvoiced':
        if (a.customersInvoiced !== b.customersInvoiced) {
          return (a.customersInvoiced - b.customersInvoiced) * dir;
        }
        break;
      case 'customersNotInvoiced':
        if (a.customersNotInvoiced !== b.customersNotInvoiced) {
          return (a.customersNotInvoiced - b.customersNotInvoiced) * dir;
        }
        break;
      case 'noServicesCount':
        if (a.noServicesCount !== b.noServicesCount) {
          return (a.noServicesCount - b.noServicesCount) * dir;
        }
        break;
      case 'cancellationRequestedCount':
        if (a.cancellationRequestedCount !== b.cancellationRequestedCount) {
          return (a.cancellationRequestedCount - b.cancellationRequestedCount) * dir;
        }
        break;
      case 'invoiceCount':
        if (a.invoiceCount !== b.invoiceCount) {
          return (a.invoiceCount - b.invoiceCount) * dir;
        }
        break;
      case 'topPartnerProgram':
        if (a.topPartnerProgram !== b.topPartnerProgram) {
          return (
            a.topPartnerProgram.localeCompare(b.topPartnerProgram, undefined, {
              sensitivity: 'base',
            }) * dir
          );
        }
        break;
      case 'totalValue': {
        const aVal = gstMode === 'inc' ? a.totalValueIncGst : a.totalValueExGst;
        const bVal = gstMode === 'inc' ? b.totalValueIncGst : b.totalValueExGst;
        if (aVal !== bVal) {
          return (aVal - bVal) * dir;
        }
        break;
      }
    }

    return a.franchiseeName.localeCompare(b.franchiseeName, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  return copy;
}

/**
 * Filters invoices to those belonging to franchisees that have completed invoicing
 * for the billing month (optionally narrowed by franchiseeFilter) and maps them
 * to export items with normalized line items.
 */
export function scopeCompletedFranchiseeInvoicesForExport(params: {
  completionRows: FranchiseeCompletionRow[];
  invoices: RawExportableInvoice[];
  companies: RawReportingCompany[];
  franchiseeFilter?: string;
  franchisees?: string[];
  partnerPrograms?: string[];
  invoiceTypes?: string[];
}): CompletedFranchiseeInvoiceExportItem[] {
  const {
    completionRows,
    invoices,
    companies,
    franchiseeFilter,
    franchisees,
    partnerPrograms,
    invoiceTypes,
  } = params;
  const targetFranchisees: string | Set<string> | null =
    Array.isArray(franchisees) && franchisees.length > 0
      ? new Set(franchisees.map((f) => norm(f)).filter((f) => Boolean(f) && f !== 'all'))
      : franchiseeFilter && franchiseeFilter !== 'all'
        ? norm(franchiseeFilter)
        : null;
  const targetPartners =
    Array.isArray(partnerPrograms) && partnerPrograms.length > 0
      ? new Set(partnerPrograms.map((p) => norm(p)).filter(Boolean))
      : null;
  const targetInvoiceTypes =
    Array.isArray(invoiceTypes) && invoiceTypes.length > 0
      ? new Set(invoiceTypes.map((t) => norm(normalizeInvoiceType(t))).filter(Boolean))
      : null;

  const companyFranchiseeMap = new Map<string, string>();
  const companyNameMap = new Map<string, string>();
  const companyPartnerMap = new Map<string, CustomerPartnerChannel>();
  for (const c of companies) {
    companyPartnerMap.set(c.id, resolveCustomerPartnerChannel(c as any));
    if (c.franchisee) {
      companyFranchiseeMap.set(c.id, String(c.franchisee).trim());
    }
    if (c.companyName) {
      companyNameMap.set(c.id, String(c.companyName).trim());
    }
  }

  const lookup = buildCompletedFranchiseeLookup(completionRows);

  const items: CompletedFranchiseeInvoiceExportItem[] = [];
  for (const inv of invoices) {
    if (!isInvoiceFromCompletedFranchisee(inv, lookup, companyFranchiseeMap, targetFranchisees)) {
      continue;
    }

    const partnerProgram: CustomerPartnerChannel =
      inv.partnerChannel || companyPartnerMap.get(inv.companyId) || 'Standard (BAU)';
    if (targetPartners && !targetPartners.has(norm(partnerProgram))) {
      continue;
    }

    const normalizedType = normalizeInvoiceType(inv.invoiceType);
    if (targetInvoiceTypes && !targetInvoiceTypes.has(norm(normalizedType))) {
      continue;
    }

    const resolvedNormFranch = resolveCompletedFranchiseeNormName(
      inv,
      lookup,
      companyFranchiseeMap
    );
    const linkedFranchisee =
      lookup.completedDisplayNameByNorm.get(resolvedNormFranch) ||
      String(inv.franchisee || companyFranchiseeMap.get(inv.companyId) || 'Unassigned').trim();

    const customerName =
      String(inv.companyName || companyNameMap.get(inv.companyId) || 'Unknown Customer').trim();
    const invoiceId = String(inv.invoiceNumber || inv.id).trim();

    items.push({
      invoiceId,
      docId: inv.id,
      companyId: inv.companyId,
      customerName,
      linkedFranchisee,
      partnerProgram,
      createdAt: String(inv.createdAt || '').trim(),
      invoiceDate: String(inv.invoiceDate || '').trim(),
      invoiceType: normalizedType,
      status: String(inv.status || '').trim() || 'Sent',
      totalAmountIncGst: round2(Number(inv.totalAmountIncGst || 0)),
      totalAmountExGst: round2(Number(inv.totalAmountExGst || 0)),
      lineItems: (inv.lineItems || []).map((li) => ({
        service: String(li.service || li.itemName || 'Service').trim(),
        qty: Number(li.qty ?? 1),
        rate: round2(Number(li.rate ?? 0)),
        amount: round2(Number(li.totalAmount ?? 0)),
      })),
    });
  }

  items.sort((a, b) => {
    const fCmp = a.linkedFranchisee.localeCompare(b.linkedFranchisee, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (fCmp !== 0) return fCmp;
    const cCmp = a.customerName.localeCompare(b.customerName, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (cCmp !== 0) return cCmp;
    return a.invoiceId.localeCompare(b.invoiceId, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  return items;
}

/**
 * Builds a line-item-level CSV string for invoices of completed franchisees.
 * Each line item is emitted as its own row with invoice-level metadata repeated.
 */
export function buildCompletedFranchiseeInvoicesCsv(
  invoices: CompletedFranchiseeInvoiceExportItem[]
): string {
  const headers = [
    'Invoice ID',
    'Customer Name',
    'Linked Franchisee',
    'Partner Program',
    'Invoice Creation Date',
    'Invoice Date',
    'Invoice Type',
    'Invoice Status',
    'Line #',
    'Line Item',
    'Qty',
    'Rate',
    'Amount',
    'Invoice Subtotal (Ex GST)',
    'Invoice Total Amount (Inc GST)',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const inv of invoices) {
    if (inv.lineItems.length === 0) {
      lines.push(
        [
          inv.invoiceId,
          inv.customerName,
          inv.linkedFranchisee,
          inv.partnerProgram,
          inv.createdAt,
          inv.invoiceDate,
          inv.invoiceType,
          inv.status,
          '',
          '',
          '',
          '',
          '',
          inv.totalAmountExGst.toFixed(2),
          inv.totalAmountIncGst.toFixed(2),
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      continue;
    }

    inv.lineItems.forEach((li, index) => {
      lines.push(
        [
          inv.invoiceId,
          inv.customerName,
          inv.linkedFranchisee,
          inv.partnerProgram,
          inv.createdAt,
          inv.invoiceDate,
          inv.invoiceType,
          inv.status,
          index + 1,
          li.service,
          li.qty,
          li.rate.toFixed(2),
          li.amount.toFixed(2),
          inv.totalAmountExGst.toFixed(2),
          inv.totalAmountIncGst.toFixed(2),
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    });
  }

  return lines.join('\n');
}
