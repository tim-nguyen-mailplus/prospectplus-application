import { calculateMonthlyValue } from '@/lib/mrr';
import { hasValidSpecialAccountRef, resolveSpecialCustomerInfo } from '@/lib/special-customer-utils';
import { isParentSuffixLeadOrCompany } from '@/lib/utils';
import type {
  AmCommissionRollup,
  CommissionEventType,
  CommissionQualification,
  CommissionTiming,
  CompanyInvoiceSummary,
  FinanceCommissionStatus,
  MrrMatchStatus,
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
  mode?: string;
  type?: string;
  scfType?: string;
  isServiceChange?: boolean;
  isChangeOfEntity?: boolean;
  sentAt?: any;
  startDate?: any;
  acceptedAt?: any;
  signedAt?: any;
  createdAt?: any;
}

export function isSarahAuthor(nameOrEmail: unknown): boolean {
  const s = String(nameOrEmail || '').trim().toLowerCase();
  if (!s) return false;
  return /\bsarah\b/i.test(s) || s.includes('sarah.hart');
}

export function isNonCommissionScf(scf: ScfAttributionMeta | undefined | null): boolean {
  if (!scf) return false;
  if (scf.isServiceChange === true || scf.isChangeOfEntity === true) return true;

  const modeStr = [scf.mode, scf.type, scf.scfType]
    .map((v) => String(v || '').trim().toLowerCase())
    .join(' ');
  if (
    /service\s*change|change\s*of\s*service|add(?:ing)?\s*(?:new\s*)?service|change\s*of\s*entity|entity\s*change/i.test(
      modeStr
    )
  ) {
    return true;
  }

  // Exclude resells / service changes / any SCF action done by Sarah
  if (isSarahAuthor(scf.createdByName) || isSarahAuthor(scf.createdByEmail)) {
    return true;
  }

  return false;
}

export function isExcludedCommissionCustomer(data: Record<string, any> | undefined): boolean {
  if (!data) return false;
  if (data.commissionAttribution === 'head_office') {
    return true;
  }
  if (isParentSuffixLeadOrCompany(data)) {
    return true;
  }
  const special = resolveSpecialCustomerInfo(data);
  if (special.isSpecial) {
    return true;
  }

  // Explicitly exclude any linked direct customer under SC / NeoPost / IM
  if (
    hasValidSpecialAccountRef(data.linkedSpecialAccountId) ||
    hasValidSpecialAccountRef(data.linkedSpecialAccountName)
  ) {
    return true;
  }

  const aType = String(data.accountType || '').toLowerCase().trim();
  const bucket = String(data.bucket || data.leadBucket || '').toLowerCase().trim();
  const source = String(data.customerSource || data.source || data.leadSource || '').toLowerCase().trim();
  const campaign = String(data.campaign || data.campaignName || '').toLowerCase().trim();
  const name = String(data.companyName || data.name || '').toLowerCase().trim();

  // SecureCash (SC)
  if (
    aType === 'sc' ||
    aType === 'secure cash' ||
    aType === 'securecash' ||
    bucket === 'secure_cash' ||
    source.includes('secure cash') ||
    source.includes('securecash') ||
    campaign.includes('secure cash') ||
    campaign.includes('securecash') ||
    /^\[?(?:sc|secure\s*cash)\]?\s*[-:–—]/i.test(name)
  ) {
    return true;
  }

  // Iron Mountain (IM)
  if (
    aType === 'im' ||
    aType === 'iron mountain' ||
    aType === 'ironmountain' ||
    bucket === 'iron_mountain' ||
    bucket === 'ironmountain' ||
    source.includes('iron mountain') ||
    source.includes('ironmountain') ||
    campaign.includes('iron mountain') ||
    campaign.includes('ironmountain') ||
    name.includes('iron mountain') ||
    name.includes('ironmountain') ||
    /^\[?im\]?\s*[-:–—]/i.test(name)
  ) {
    return true;
  }

  // NeoPost
  if (
    aType === 'neopost' ||
    aType === 'neo post' ||
    bucket === 'neopost' ||
    source.includes('neopost') ||
    campaign.includes('neopost') ||
    name.includes('neopost') ||
    /^\[?(?:neopost|neo\s*post|np)\]?\s*[-:–—]/i.test(name)
  ) {
    return true;
  }

  // Dashback
  const specType = String(data.specialCustomerType || '').toLowerCase().trim();
  if (
    specType === 'dashback' ||
    aType === 'dashback' ||
    bucket === 'dashback' ||
    source.includes('dashback') ||
    campaign.includes('dashback') ||
    name.includes('dashback') ||
    /^\[?dashback\]?\s*[-:–—]/i.test(name)
  ) {
    return true;
  }

  // LPO (LPO+, LPO Network, LPO Opportunities)
  const origBucket = String(data.originalBucket || '').toLowerCase().trim();
  const initBucket = String(data.initialAppointmentBucket || '').toLowerCase().trim();
  if (
    data.isLpoLead === true ||
    Boolean(data.lpoPlusStatus) ||
    (Array.isArray(data.linkedLPOFranchisees) && data.linkedLPOFranchisees.length > 0) ||
    aType === 'lpo' ||
    aType === 'lpo_plus' ||
    aType === 'lpo plus' ||
    aType === 'lpo.plus' ||
    bucket.startsWith('lpo') ||
    origBucket.startsWith('lpo') ||
    initBucket.startsWith('lpo') ||
    source === '491777' ||
    /\blpo\b|lpo_plus|lpo\.plus|lpo_network/i.test(source) ||
    /\blpo\b|lpo_plus|lpo\.plus|lpo_network/i.test(campaign) ||
    /^\[?(?:lpo|lpo\.plus|lpo\s*plus)\]?\s*[-:–—\s/]/i.test(name) ||
    /^lpo\b/i.test(name)
  ) {
    return true;
  }

  return false;
}

export function isProspectPlusSignup(
  data: Record<string, any> | undefined,
  scf?: ScfAttributionMeta | null
): boolean {
  if (!data) return false;
  if (scf) return true;
  return Boolean(
    data.scfAcceptedAt ||
      data.signedDate ||
      data.dateSigned ||
      data.wonDate ||
      data.customerSignedDate ||
      data.dateLocalmileAccepted ||
      data.localMileAcceptedAt ||
      data.convertedAt ||
      data.tncAcceptedAt ||
      data.termsAccepted === true ||
      data.signedUpAccountManager
  );
}

export function isSignedCommissionCompany(data: Record<string, any> | undefined): boolean {
  if (!data) return false;
  if (isExcludedCommissionCustomer(data)) return false;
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
 * 1. Explicit manual override (`signedUpAccountManager` with `signedUpAccountManagerUpdatedAt`)
 * 2. Who sent the signup email (`signupEmailSender`)
 * 3. Locked `signedUpAccountManager`
 * 4. Resell processor (`scf.createdByName` when `scf.isResell`)
 * 5. Quote sender (`scf.createdByName`)
 * 6. Lead AM (`lead.accountManagerAssigned`)
 * 7. Company `salesRepAssigned`
 * 8. Current `company.accountManagerAssigned`
 */
export function resolveSignupAccountManager(
  companyData: Record<string, any>,
  leadData?: Record<string, any> | null,
  scf?: ScfAttributionMeta | null,
  signupEmailSender?: string | null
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
  const manualOverrideAm = companyData.signedUpAccountManagerUpdatedAt ? lockedAm : '';
  const resolvedEmailSender = String(signupEmailSender || '').trim();
  const currentAm = String(companyData.accountManagerAssigned || '').trim();
  const salesRep = String(companyData.salesRepAssigned || '').trim();
  const leadAm = String(leadData?.accountManagerAssigned || '').trim();
  const scfAuthorRaw = String(scf?.createdByName || scf?.createdByEmail || '').trim();
  const scfAuthor = isSarahAuthor(scfAuthorRaw) ? '' : scfAuthorRaw;
  const isResell = Boolean(scf?.isResell) && !isNonCommissionScf(scf);
  const processResellCommission = Boolean(scf?.processCommission) && !isNonCommissionScf(scf);

  const quoteSentBy = scfAuthor || salesRep || '';
  const resellBy = isResell ? scfAuthor : '';
  const eventType: CommissionEventType = isResell ? 'resell' : 'new_signup';

  const isAmLocked = Boolean(lockedAm);
  const signedUpAccountManager =
    manualOverrideAm ||
    resolvedEmailSender ||
    lockedAm ||
    (isResell && resellBy ? resellBy : '') ||
    scfAuthor ||
    leadAm ||
    salesRep ||
    currentAm ||
    'Unassigned';

  // Keep Current AM and Signed Up aligned on the Sales Commission page when
  // attributed via manual override or the signup email sender.
  const currentAccountManager =
    manualOverrideAm ||
    resolvedEmailSender ||
    currentAm ||
    'Unassigned';

  const comparableNonEmpty = new Set(
    [signedUpAccountManager, currentAccountManager, leadAm, quoteSentBy, salesRep].filter(
      (v) => v && v !== 'Unassigned'
    )
  );
  const hasAmDiscrepancy =
    !isAmLocked && !resolvedEmailSender && comparableNonEmpty.size > 1;

  return {
    signedUpAccountManager,
    quoteSentBy,
    resellBy,
    eventType,
    processResellCommission,
    currentAccountManager,
    salesRepAssigned: salesRep,
    leadAccountManager: leadAm,
    hasAmDiscrepancy,
    isAmLocked,
  };
}

export function resolveQuoteSentDate(
  data: Record<string, any>,
  scf?: ScfAttributionMeta | null
): string | null {
  const candidates = [
    scf?.sentAt,
    scf?.createdAt,
    data.quoteSentAt,
    data.scfSentAt,
    data.dateQuoteSent,
  ];
  for (const cand of candidates) {
    const iso = toIsoDateString(cand);
    if (iso) return iso;
  }
  return null;
}

export interface RawInvoiceMeta {
  invoiceType?: string;
  type?: string;
  invoice_type?: string;
  status?: string;
  isPaid?: boolean | string;
  accountingPaid?: boolean;
  paidAt?: any;
  isVoid?: boolean;
  voided?: boolean;
  subtotalExGst?: number | string;
  subtotal?: number | string;
  totalAmountExGst?: number | string;
  total?: number | string;
  invoiceDate?: any;
  date?: any;
  createdAt?: any;
  billingMonth?: string;
}

function isInvoicePaid(inv: RawInvoiceMeta): boolean {
  if (inv.isPaid === true || inv.isPaid === 'yes' || inv.isPaid === 'Yes' || inv.accountingPaid === true || Boolean(inv.paidAt)) {
    return true;
  }
  const st = String(inv.status || '').trim().toLowerCase();
  return ['paid', 'paid in full', 'fully paid', 'closed - paid'].includes(st);
}

function isInvoiceVoidOrDraft(inv: RawInvoiceMeta): boolean {
  if (inv.isVoid === true || inv.voided === true) return true;
  const st = String(inv.status || '').trim().toLowerCase();
  return ['void', 'voided', 'cancelled', 'canceled', 'draft'].includes(st);
}

function resolveInvoiceTypeCategory(inv: RawInvoiceMeta): 'service' | 'mp_product' | 'other' {
  const raw = String(inv.invoiceType || inv.type || inv.invoice_type || '').trim().toLowerCase();
  if (!raw || raw.includes('service')) return 'service';
  if (raw.includes('mp') || raw.includes('product')) return 'mp_product';
  return 'other';
}

function parseInvoiceExGst(inv: RawInvoiceMeta): number {
  const raw = inv.subtotalExGst ?? inv.subtotal ?? inv.totalAmountExGst ?? inv.total ?? 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw).replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getNextMonthYm(ym: string | null): string | null {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return null;
  const [year, month] = ym.split('-').map(Number);
  if (month === 12) {
    return `${year + 1}-01`;
  }
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

export function diffMonthsYm(fromYm: string | null, toYm: string | null): number | null {
  if (!fromYm || !toYm || !/^\d{4}-\d{2}$/.test(fromYm) || !/^\d{4}-\d{2}$/.test(toYm)) {
    return null;
  }
  const [fy, fm] = fromYm.split('-').map(Number);
  const [ty, tm] = toYm.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export function resolveServiceStartDate(
  data: Record<string, any>,
  scf?: ScfAttributionMeta | null,
  signedDateIso?: string | null
): { serviceStartDate: string | null; serviceStartMonth: string | null } {
  const serviceStartDates: string[] = [];
  if (Array.isArray(data.services)) {
    for (const s of data.services) {
      const iso = toIsoDateString(s?.startDate);
      if (iso) serviceStartDates.push(iso);
    }
  }
  serviceStartDates.sort((a, b) => a.localeCompare(b));

  const candidates = [
    scf?.startDate,
    serviceStartDates[0] || null,
    data.serviceStartDate,
    data.startDate,
    data.commDate,
    signedDateIso,
  ];
  for (const cand of candidates) {
    const iso = toIsoDateString(cand);
    if (iso) {
      return {
        serviceStartDate: iso,
        serviceStartMonth: iso.slice(0, 7),
      };
    }
  }
  return { serviceStartDate: null, serviceStartMonth: null };
}

export function summarizeCompanyInvoices(
  rawInvoices: RawInvoiceMeta[] | undefined,
  serviceStartDateIso: string | null,
  mrr: number
): CompanyInvoiceSummary {
  const startMonth = serviceStartDateIso ? serviceStartDateIso.slice(0, 7) : null;
  const nextMonth = getNextMonthYm(startMonth);

  if (!rawInvoices || rawInvoices.length === 0) {
    return {
      totalInvoices: 0,
      paidInvoices: 0,
      unpaidInvoices: 0,
      serviceInvoices: 0,
      mpProductInvoices: 0,
      startMonthInvoiceCount: 0,
      nextMonthInvoiceCount: 0,
      eligibleInvoiceCount: 0,
      commissionEligible: false,
      commissionTiming: 'not_invoiced',
      commissionQualification: 'not_invoiced',
      commissionPayoutMonth: null,
      firstInvoiceDate: null,
      firstInvoiceMonth: null,
      monthsAfterServiceStart: null,
      invoicedMonths: [],
      invoicedMonthsCount: 0,
      totalInvoicedExGst: 0,
      latestServiceInvoiceExGst: null,
      mrrMatchStatus: 'no_invoices',
      mrrVariance: 0,
    };
  }

  const todayYmd = new Date().toISOString().slice(0, 10);

  let totalInvoices = 0;
  let paidInvoices = 0;
  let unpaidInvoices = 0;
  let serviceInvoices = 0;
  let mpProductInvoices = 0;
  let startMonthInvoiceCount = 0;
  let nextMonthInvoiceCount = 0;
  let totalInvoicedExGst = 0;
  let latestServiceDate = '';
  let latestServiceInvoiceExGst: number | null = null;
  let firstInvoiceDate: string | null = null;
  let firstInvoiceMonth: string | null = null;
  const invoicedMonthSet = new Set<string>();

  for (const inv of rawInvoices) {
    if (isInvoiceVoidOrDraft(inv)) continue;
    const category = resolveInvoiceTypeCategory(inv);
    if (category === 'other') continue;

    const invIso = toIsoDateString(inv.invoiceDate || inv.date || inv.createdAt);
    const invYmd = invIso ? invIso.slice(0, 10) : null;
    if (invYmd && invYmd > todayYmd) continue;

    const invMonth =
      (inv.billingMonth && /^\d{4}-\d{2}$/.test(String(inv.billingMonth).trim())
        ? String(inv.billingMonth).trim()
        : null) || (invYmd ? invYmd.slice(0, 7) : null);

    // Only count invoices from the service start month onward
    if (startMonth && invMonth && invMonth < startMonth) continue;

    if (startMonth && invMonth === startMonth) {
      startMonthInvoiceCount += 1;
    } else if (nextMonth && invMonth === nextMonth) {
      nextMonthInvoiceCount += 1;
    }

    if (invMonth) {
      invoicedMonthSet.add(invMonth);
    }

    if (invMonth && (!firstInvoiceMonth || invMonth < firstInvoiceMonth)) {
      firstInvoiceMonth = invMonth;
      firstInvoiceDate = invYmd;
    } else if (!firstInvoiceDate && invYmd) {
      firstInvoiceDate = invYmd;
    }

    totalInvoices += 1;
    if (isInvoicePaid(inv)) {
      paidInvoices += 1;
    } else {
      unpaidInvoices += 1;
    }

    const amountEx = parseInvoiceExGst(inv);
    totalInvoicedExGst += amountEx;

    if (category === 'service') {
      serviceInvoices += 1;
      const sortKey = invYmd || '';
      if (latestServiceInvoiceExGst === null || sortKey >= latestServiceDate) {
        latestServiceDate = sortKey;
        latestServiceInvoiceExGst = Number(amountEx.toFixed(2));
      }
    } else if (category === 'mp_product') {
      mpProductInvoices += 1;
    }
  }

  let commissionTiming: CommissionTiming = 'not_invoiced';
  let commissionPayoutMonth: string | null = null;
  if (startMonthInvoiceCount > 0 && startMonth) {
    commissionTiming = 'start_month';
    commissionPayoutMonth = startMonth;
  } else if (nextMonthInvoiceCount > 0 && nextMonth) {
    commissionTiming = 'next_month';
    commissionPayoutMonth = nextMonth;
  } else if (totalInvoices > 0) {
    commissionTiming = 'delayed_invoice';
    commissionPayoutMonth = firstInvoiceMonth;
  }

  const invoicedMonths = Array.from(invoicedMonthSet).sort((a, b) => a.localeCompare(b));
  const invoicedMonthsCount = invoicedMonths.length;
  const commissionQualification: CommissionQualification =
    invoicedMonthsCount >= 3
      ? 'qualified_3m'
      : invoicedMonthsCount >= 1
        ? 'building_1_2m'
        : 'not_invoiced';

  const monthsAfterServiceStart = diffMonthsYm(startMonth, firstInvoiceMonth);
  const eligibleInvoiceCount = startMonthInvoiceCount + nextMonthInvoiceCount;
  const commissionEligible = startMonthInvoiceCount > 0 || nextMonthInvoiceCount > 0;

  let mrrMatchStatus: MrrMatchStatus = 'no_invoices';
  let mrrVariance = 0;
  const comparisonAmount = latestServiceInvoiceExGst ?? (totalInvoices > 0 ? Number((totalInvoicedExGst / totalInvoices).toFixed(2)) : null);

  if (totalInvoices > 0 && comparisonAmount !== null) {
    mrrVariance = Number((comparisonAmount - mrr).toFixed(2));
    const tolerance = Math.max(5, mrr * 0.05);
    if (Math.abs(mrrVariance) <= tolerance) {
      mrrMatchStatus = 'matched';
    } else if (mrrVariance > 0) {
      mrrMatchStatus = 'higher';
    } else {
      mrrMatchStatus = 'lower';
    }
  }

  return {
    totalInvoices,
    paidInvoices,
    unpaidInvoices,
    serviceInvoices,
    mpProductInvoices,
    startMonthInvoiceCount,
    nextMonthInvoiceCount,
    eligibleInvoiceCount,
    commissionEligible,
    commissionTiming,
    commissionQualification,
    commissionPayoutMonth,
    firstInvoiceDate,
    firstInvoiceMonth,
    monthsAfterServiceStart,
    invoicedMonths,
    invoicedMonthsCount,
    totalInvoicedExGst: Number(totalInvoicedExGst.toFixed(2)),
    latestServiceInvoiceExGst,
    mrrMatchStatus,
    mrrVariance,
  };
}

export function buildSalesCommissionRecord(
  companyId: string,
  companyData: Record<string, any>,
  leadData?: Record<string, any> | null,
  scf?: ScfAttributionMeta | null,
  rawInvoices?: RawInvoiceMeta[],
  signupEmailSender?: string | null
): SalesCommissionRecord {
  const { signedDate, signedMonth } = resolveSignedDate(companyData, scf);
  const { serviceStartDate, serviceStartMonth } = resolveServiceStartDate(companyData, scf, signedDate);
  const quoteSentDate = resolveQuoteSentDate(companyData, scf);
  const am = resolveSignupAccountManager(companyData, leadData, scf, signupEmailSender);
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

  const rawFinStatus = String(companyData.financeCommissionStatus || '').trim().toLowerCase();
  const financeCommissionStatus: FinanceCommissionStatus =
    rawFinStatus === 'approved' || rawFinStatus === 'on_hold' || rawFinStatus === 'ineligible'
      ? rawFinStatus
      : 'pending';
  const commissionAttribution =
    companyData.commissionAttribution === 'am_signed' || companyData.commissionAttribution === 'head_office'
      ? companyData.commissionAttribution
      : null;
  const smConfirmed = Boolean(
    commissionAttribution === 'am_signed' &&
      (companyData.amConfirmedAt || companyData.signedUpAccountManagerUpdatedAt)
  );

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
    eventType: am.eventType,
    processResellCommission: am.processResellCommission,
    signedDate,
    signedMonth,
    serviceStartDate,
    serviceStartMonth,
    quoteSentDate,
    signedUpAccountManager: am.signedUpAccountManager,
    quoteSentBy: am.quoteSentBy,
    resellBy: am.resellBy,
    currentAccountManager: am.currentAccountManager,
    salesRepAssigned: am.salesRepAssigned,
    leadAccountManager: am.leadAccountManager,
    hasAmDiscrepancy: am.hasAmDiscrepancy,
    isAmLocked: am.isAmLocked,
    commissionAttribution,
    smConfirmed,
    amConfirmedBy: companyData.amConfirmedBy || companyData.signedUpAccountManagerUpdatedBy || null,
    amConfirmedAt: toIsoDateString(companyData.amConfirmedAt || companyData.signedUpAccountManagerUpdatedAt) || null,
    smReviewRequestedAt: toIsoDateString(companyData.smReviewRequestedAt) || null,
    smReviewRequestedBy: companyData.smReviewRequestedBy || null,
    smReviewRequestedByUid: companyData.smReviewRequestedByUid || null,
    smReviewRequestedNote: companyData.smReviewRequestedNote || null,
    smReviewTargetName: companyData.smReviewTargetName || null,
    financeCommissionStatus,
    financeCommissionUpdatedBy: companyData.financeCommissionUpdatedBy || null,
    financeCommissionUpdatedAt: companyData.financeCommissionUpdatedAt || null,
    financeCommissionNotes: companyData.financeCommissionNotes || null,
    services,
    serviceCount: services.length,
    mrr,
    invoiceSummary: summarizeCompanyInvoices(rawInvoices, serviceStartDate, mrr),
  };
}

export function summarizeCommissionRecords(records: SalesCommissionRecord[]): SalesCommissionSummary {
  const byAmMap = new Map<string, AmCommissionRollup>();
  let totalMrr = 0;
  let eligibleMrr = 0;
  let qualified3mMrr = 0;
  let eligibleCount = 0;
  let qualified3mCount = 0;
  let building1to2mCount = 0;
  let startMonthCount = 0;
  let nextMonthCarryoverCount = 0;
  let delayedInvoiceCount = 0;
  let notEligibleCount = 0;
  let totalServices = 0;
  let totalResells = 0;
  let discrepancyCount = 0;
  let smConfirmedCount = 0;
  let notSmConfirmedCount = 0;
  let smReviewRequestedCount = 0;
  let financeApprovedCount = 0;
  let financeApprovedMrr = 0;
  let financePendingCount = 0;
  let financeOnHoldCount = 0;
  let financeIneligibleCount = 0;

  for (const r of records) {
    totalMrr += r.mrr;
    totalServices += r.serviceCount;
    if (r.eventType === 'resell') totalResells += 1;
    if (r.hasAmDiscrepancy) discrepancyCount += 1;
    if (r.smConfirmed) {
      smConfirmedCount += 1;
    } else {
      notSmConfirmedCount += 1;
      if (r.smReviewRequestedAt) smReviewRequestedCount += 1;
    }
    if (r.financeCommissionStatus === 'approved') {
      financeApprovedCount += 1;
      financeApprovedMrr += r.mrr;
    } else if (r.financeCommissionStatus === 'on_hold') {
      financeOnHoldCount += 1;
    } else if (r.financeCommissionStatus === 'ineligible') {
      financeIneligibleCount += 1;
    } else {
      financePendingCount += 1;
    }

    if (r.invoiceSummary.commissionQualification === 'qualified_3m') {
      qualified3mCount += 1;
      qualified3mMrr += r.mrr;
    } else if (r.invoiceSummary.commissionQualification === 'building_1_2m') {
      building1to2mCount += 1;
    }

    if (r.invoiceSummary.commissionTiming === 'start_month') {
      eligibleCount += 1;
      startMonthCount += 1;
      eligibleMrr += r.mrr;
    } else if (r.invoiceSummary.commissionTiming === 'next_month') {
      eligibleCount += 1;
      nextMonthCarryoverCount += 1;
      eligibleMrr += r.mrr;
    } else if (r.invoiceSummary.commissionTiming === 'delayed_invoice') {
      delayedInvoiceCount += 1;
      notEligibleCount += 1;
    } else {
      notEligibleCount += 1;
    }

    const key = r.signedUpAccountManager || 'Unassigned';
    const existing = byAmMap.get(key) || {
      accountManager: key,
      customerCount: 0,
      eligibleCount: 0,
      resellCount: 0,
      serviceCount: 0,
      totalMrr: 0,
      eligibleMrr: 0,
      financeApprovedCount: 0,
      financeApprovedMrr: 0,
      discrepancyCount: 0,
    };
    existing.customerCount += 1;
    if (r.invoiceSummary.commissionEligible) {
      existing.eligibleCount += 1;
      existing.eligibleMrr = Number((existing.eligibleMrr + r.mrr).toFixed(2));
    }
    if (r.financeCommissionStatus === 'approved') {
      existing.financeApprovedCount += 1;
      existing.financeApprovedMrr = Number((existing.financeApprovedMrr + r.mrr).toFixed(2));
    }
    if (r.eventType === 'resell') existing.resellCount += 1;
    existing.serviceCount += r.serviceCount;
    existing.totalMrr = Number((existing.totalMrr + r.mrr).toFixed(2));
    if (r.hasAmDiscrepancy) existing.discrepancyCount += 1;
    byAmMap.set(key, existing);
  }

  const byAccountManager = Array.from(byAmMap.values()).sort((a, b) => b.eligibleMrr - a.eligibleMrr || b.totalMrr - a.totalMrr);

  return {
    totalCustomers: records.length,
    eligibleCount,
    qualified3mCount,
    building1to2mCount,
    startMonthCount,
    nextMonthCarryoverCount,
    delayedInvoiceCount,
    notEligibleCount,
    totalResells,
    totalMrr: Number(totalMrr.toFixed(2)),
    eligibleMrr: Number(eligibleMrr.toFixed(2)),
    qualified3mMrr: Number(qualified3mMrr.toFixed(2)),
    totalServices,
    discrepancyCount,
    smConfirmedCount,
    notSmConfirmedCount,
    smReviewRequestedCount,
    financeApprovedCount,
    financeApprovedMrr: Number(financeApprovedMrr.toFixed(2)),
    financePendingCount,
    financeOnHoldCount,
    financeIneligibleCount,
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
    'Company Status',
    'Franchisee',
    'State',
    'Type',
    'Signed Date',
    'Signed Month',
    'Service Start Date',
    'Service Start Month',
    'Commission Timing',
    'Commission Payout Month',
    'Commission Owner',
    'Quote Sent Date',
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
    'Invoices Raised',
    'Invoices Paid',
    'Invoices Unpaid',
    'Service Invoices',
    'MP Product Invoices',
    '1st Invoice Date',
    '1st Invoice Month',
    'Invoiced Months Count',
    'Commission Qualified (3+ Mo)',
    'Commission Eligible (Same/Next Mo)',
    'Sales Manager Status',
    'SM Confirmed By',
    'Finance Commission Status',
    'Finance Confirmed By',
    'Finance Notes',
    'MRR Match Status',
    'Lead Source',
  ];

  const rows = records.map((r) => [
    r.entityId,
    r.companyName,
    r.customerStatus,
    r.franchisee,
    r.state,
    r.eventType === 'resell' ? 'Resell' : 'New Signup',
    r.signedDate ? r.signedDate.slice(0, 10) : '',
    r.signedMonth || '',
    r.serviceStartDate ? r.serviceStartDate.slice(0, 10) : '',
    r.serviceStartMonth || '',
    r.invoiceSummary.commissionTiming === 'start_month'
      ? 'Start Month'
      : r.invoiceSummary.commissionTiming === 'next_month'
        ? 'Next Month Carryover'
        : r.invoiceSummary.commissionTiming === 'delayed_invoice'
          ? `Delayed (+${r.invoiceSummary.monthsAfterServiceStart ?? '?'} mo)`
          : 'Not Invoiced',
    r.invoiceSummary.commissionPayoutMonth || '',
    r.signedUpAccountManager,
    r.quoteSentDate ? r.quoteSentDate.slice(0, 10) : '',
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
    r.invoiceSummary.totalInvoices,
    r.invoiceSummary.paidInvoices,
    r.invoiceSummary.unpaidInvoices,
    r.invoiceSummary.serviceInvoices,
    r.invoiceSummary.mpProductInvoices,
    r.invoiceSummary.firstInvoiceDate || '',
    r.invoiceSummary.firstInvoiceMonth || '',
    r.invoiceSummary.invoicedMonthsCount,
    r.invoiceSummary.commissionQualification === 'qualified_3m' ? 'Yes' : 'No',
    r.invoiceSummary.commissionEligible ? 'Yes' : 'No',
    r.smConfirmed
      ? 'SM Confirmed'
      : r.commissionAttribution === 'head_office'
        ? 'Head Office'
        : r.smReviewRequestedAt
          ? 'Sent to SM'
          : r.commissionAttribution === 'am_signed'
            ? 'AM Signed (Unconfirmed)'
            : 'Pending SM Review',
    r.amConfirmedBy || '',
    r.financeCommissionStatus === 'approved'
      ? 'Finance Approved'
      : r.financeCommissionStatus === 'on_hold'
        ? 'On Hold'
        : r.financeCommissionStatus === 'ineligible'
          ? 'Ineligible'
          : 'Pending Finance',
    r.financeCommissionUpdatedBy || '',
    r.financeCommissionNotes || '',
    r.invoiceSummary.mrrMatchStatus,
    r.customerSource,
  ]);

  return [headers, ...rows].map((row) => row.map(escape).join(',')).join('\n');
}
