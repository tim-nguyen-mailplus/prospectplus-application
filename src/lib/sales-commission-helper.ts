import { calculateMonthlyValue } from '@/lib/mrr';
import type {
  AmCommissionRollup,
  CommissionEventType,
  SalesCommissionRecord,
  SalesCommissionSummary,
  ServiceLineSummary,
} from '@/lib/sales-commission-types';

const SIGNED_STATUSES = new Set([
  'signed',
  'won',
  'customer',
  'trialing localmile',
  'localmile pending',
  'trialing shipmate',
  'free trial',
]);

export interface ScfAttributionMeta {
  createdByName?: string;
  createdByEmail?: string;
  isResell?: boolean;
  processCommission?: boolean;
  status?: string;
  acceptedAt?: any;
  signedAt?: any;
  createdAt?: any;
}

export function isSignedCommissionCompany(data: Record<string, any> | undefined): boolean {
  if (!data) return false;
  const status = String(data.customerStatus || data.status || '').trim().toLowerCase();
  if (!status) return false;
  if (['lost', 'lost customer', 'cancelled', 'unqualified', 'duplicate'].includes(status)) {
    return false;
  }
  return SIGNED_STATUSES.has(status);
}

/**
 * Parses a Firestore Timestamp, Date, or date string into an ISO string (or null).
 */
export function toIsoDateString(val: any): string | null {
  if (!val) return null;
  if (typeof val === 'object' && typeof val.toDate === 'function') {
    const d = val.toDate();
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === 'object' && typeof val._seconds === 'number') {
    const d = new Date(val._seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const str = String(val).trim();
  if (!str) return null;
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  const dmy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

export function resolveSignedDate(
  data: Record<string, any>,
  scf?: ScfAttributionMeta | null
): { signedDate: string | null; signedMonth: string | null } {
  const candidates = [
    scf?.isResell ? scf.acceptedAt || scf.signedAt : null,
    data.signedDate,
    data.dateSigned,
    data.wonDate,
    data.customerSignedDate,
    data.scfAcceptedAt,
    scf?.acceptedAt,
    scf?.signedAt,
    data.dateLocalmileAccepted,
    data.localMileAcceptedAt,
    data.convertedAt,
    data.createdAt,
    data.dateLeadEntered,
  ];
  for (const cand of candidates) {
    const iso = toIsoDateString(cand);
    if (iso) {
      return {
        signedDate: iso,
        signedMonth: iso.slice(0, 7),
      };
    }
  }
  return { signedDate: null, signedMonth: null };
}

function formatFrequencyLabel(service: Record<string, any>): string {
  if (service.rateType === 'monthly') return 'Monthly';
  const freq = service.frequency;
  if (Array.isArray(freq)) {
    return freq.filter(Boolean).join(', ') || 'Standard';
  }
  if (typeof freq === 'string' && freq.trim()) {
    return freq.trim();
  }
  return 'Standard';
}

export function extractServiceLines(services: any): ServiceLineSummary[] {
  if (!Array.isArray(services)) return [];
  const lines: ServiceLineSummary[] = [];
  for (const s of services) {
    if (!s || typeof s !== 'object') continue;
    const name = String(s.name || s.serviceName || s.type || 'Unnamed Service').trim();
    let rate = 0;
    if (typeof s.rate === 'number') {
      rate = s.rate;
    } else if (typeof s.rate === 'string') {
      rate = parseFloat(s.rate.replace(/[^0-9.]/g, '')) || 0;
    }
    lines.push({
      name,
      rate: Number.isFinite(rate) ? rate : 0,
      rateType: s.rateType ? String(s.rateType) : undefined,
      frequencyLabel: formatFrequencyLabel(s),
    });
  }
  return lines;
}

/**
 * Resolves the authoritative commission owner from:
 * 1. Locked `signedUpAccountManager`
 * 2. Resell processor (`scf.createdByName` when `scf.isResell`)
 * 3. Quote sender (`scf.createdByName`)
 * 4. Lead AM (`lead.accountManagerAssigned`)
 * 5. Company `salesRepAssigned`
 * 6. Current `company.accountManagerAssigned`
 */
export function resolveSignupAccountManager(
  companyData: Record<string, any>,
  leadData?: Record<string, any> | null,
  scf?: ScfAttributionMeta | null
): {
  signedUpAccountManager: string;
  quoteSentBy: string;
  resellBy: string;
  eventType: CommissionEventType;
  processResellCommission: boolean;
  currentAccountManager: string;
  salesRepAssigned: string;
  leadAccountManager: string;
  hasAmDiscrepancy: boolean;
  isAmLocked: boolean;
} {
  const lockedAm = String(companyData.signedUpAccountManager || '').trim();
  const currentAm = String(companyData.accountManagerAssigned || '').trim();
  const salesRep = String(companyData.salesRepAssigned || '').trim();
  const leadAm = String(leadData?.accountManagerAssigned || '').trim();
  const scfAuthor = String(scf?.createdByName || scf?.createdByEmail || '').trim();
  const isResell = Boolean(scf?.isResell);
  const processResellCommission = Boolean(scf?.processCommission);

  const quoteSentBy = scfAuthor || salesRep || '';
  const resellBy = isResell ? scfAuthor : '';
  const eventType: CommissionEventType = isResell ? 'resell' : 'new_signup';

  const isAmLocked = Boolean(lockedAm);
  const signedUpAccountManager =
    lockedAm ||
    (isResell && resellBy ? resellBy : '') ||
    scfAuthor ||
    leadAm ||
    salesRep ||
    currentAm ||
    'Unassigned';

  const comparableNonEmpty = new Set(
    [signedUpAccountManager, currentAm, leadAm, quoteSentBy].filter((v) => v && v !== 'Unassigned')
  );
  const hasAmDiscrepancy = !isAmLocked && comparableNonEmpty.size > 1;

  return {
    signedUpAccountManager,
    quoteSentBy,
    resellBy,
    eventType,
    processResellCommission,
    currentAccountManager: currentAm || 'Unassigned',
    salesRepAssigned: salesRep,
    leadAccountManager: leadAm,
    hasAmDiscrepancy,
    isAmLocked,
  };
}

export function buildSalesCommissionRecord(
  companyId: string,
  companyData: Record<string, any>,
  leadData?: Record<string, any> | null,
  scf?: ScfAttributionMeta | null
): SalesCommissionRecord {
  const { signedDate, signedMonth } = resolveSignedDate(companyData, scf);
  const am = resolveSignupAccountManager(companyData, leadData, scf);
  const services = extractServiceLines(companyData.services);
  const computedMrr = calculateMonthlyValue(companyData, true);
  const mrr =
    computedMrr > 0
      ? Number(computedMrr.toFixed(2))
      : Number((Number(companyData.mrr || companyData.monthlyValue || 0) || 0).toFixed(2));

  const state =
    String(
      companyData.state ||
        companyData.address?.state ||
        companyData.billingAddress?.state ||
        ''
    ).trim();

  return {
    companyId,
    entityId: String(
      companyData.entityId || companyData.customerEntityId || companyData.internalid || companyId
    ).trim(),
    companyName: String(companyData.companyName || companyData.name || 'Unknown Company').trim(),
    franchisee: String(companyData.franchisee || companyData.franchiseeName || '').trim(),
    state,
    customerSource: String(
      companyData.customerSource || companyData.source || companyData.leadSource || ''
    ).trim(),
    customerStatus: String(companyData.customerStatus || companyData.status || 'Signed').trim(),
    signedDate,
    signedMonth,
    ...am,
    services,
    serviceCount: services.length,
    mrr,
  };
}

export function summarizeCommissionRecords(records: SalesCommissionRecord[]): SalesCommissionSummary {
  const byAmMap = new Map<string, AmCommissionRollup>();
  let totalMrr = 0;
  let totalServices = 0;
  let totalResells = 0;
  let discrepancyCount = 0;

  for (const r of records) {
    totalMrr += r.mrr;
    totalServices += r.serviceCount;
    if (r.eventType === 'resell') totalResells += 1;
    if (r.hasAmDiscrepancy) discrepancyCount += 1;

    const key = r.signedUpAccountManager || 'Unassigned';
    const existing = byAmMap.get(key) || {
      accountManager: key,
      customerCount: 0,
      resellCount: 0,
      serviceCount: 0,
      totalMrr: 0,
      discrepancyCount: 0,
    };
    existing.customerCount += 1;
    if (r.eventType === 'resell') existing.resellCount += 1;
    existing.serviceCount += r.serviceCount;
    existing.totalMrr = Number((existing.totalMrr + r.mrr).toFixed(2));
    if (r.hasAmDiscrepancy) existing.discrepancyCount += 1;
    byAmMap.set(key, existing);
  }

  const byAccountManager = Array.from(byAmMap.values()).sort((a, b) => b.totalMrr - a.totalMrr);

  return {
    totalCustomers: records.length,
    totalResells,
    totalMrr: Number(totalMrr.toFixed(2)),
    totalServices,
    discrepancyCount,
    byAccountManager,
  };
}

export function buildCommissionCsv(records: SalesCommissionRecord[]): string {
  const escape = (val: string | number | null | undefined) => {
    const s = String(val ?? '');
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const headers = [
    'Entity ID',
    'Company Name',
    'Franchisee',
    'State',
    'Type',
    'Signed Date',
    'Signed Month',
    'Commission Owner',
    'Quote Sent By',
    'Resell By',
    'Current Company AM',
    'Sales Rep Assigned',
    'Lead AM',
    'AM Discrepancy',
    'AM Locked',
    'Services Signed',
    'Service Count',
    'MRR (Ex-GST)',
    'Lead Source',
  ];

  const rows = records.map((r) => [
    r.entityId,
    r.companyName,
    r.franchisee,
    r.state,
    r.eventType === 'resell' ? 'Resell' : 'New Signup',
    r.signedDate ? r.signedDate.slice(0, 10) : '',
    r.signedMonth || '',
    r.signedUpAccountManager,
    r.quoteSentBy,
    r.resellBy,
    r.currentAccountManager,
    r.salesRepAssigned,
    r.leadAccountManager,
    r.hasAmDiscrepancy ? 'Yes' : 'No',
    r.isAmLocked ? 'Locked' : 'Inferred',
    r.services.map((s) => `${s.name} ($${s.rate.toFixed(2)} ${s.frequencyLabel})`).join(' | '),
    r.serviceCount,
    r.mrr.toFixed(2),
    r.customerSource,
  ]);

  return [headers, ...rows].map((row) => row.map(escape).join(',')).join('\n');
}
