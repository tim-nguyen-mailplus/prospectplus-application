import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import type { Lead, LeadStatus, Address, Invoice, Contact, TaggedAddress, UserProfile } from '@/lib/types';
import {
  isSignedOrWonCompany,
  isFranchiseeRole,
  canFranchiseeAccessLead,
} from '@/lib/lead-permissions';
import { isEligibleOrNpCustomerForInvoicing } from '@/lib/special-customer-utils';
import { isEligibleCustomerForBillingMonth } from '@/lib/service-period-proration';
import { hasOutgoingTerritoryOverlapInMonth } from '@/lib/customer-territory-transfer';
import { getInvoiceLineItems } from '@/lib/utils';
import { matchesInvoiceIdQuery, resolveDefaultInvoiceBillingMonth } from '@/lib/customer-invoicing-utils';
import { runAutoLockIfDue } from '@/lib/invoice-period-lock-server';
import {
  filterInvoicesByOwnershipPeriod,
  isUnrestrictedInvoiceViewer,
  type FranchiseeOwnershipRecord,
} from '@/lib/invoice-visibility';
import {
  loadFranchiseeOwnershipRecords,
  loadUserProfileForVisibility,
} from '@/lib/invoice-visibility-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function sanitizeData(data: any): any {
  if (data === null || data === undefined || typeof data !== 'object') return data;

  if (typeof data.toDate === 'function') {
    try {
      return data.toDate().toISOString();
    } catch {
      // fall through
    }
  }

  if (
    ('seconds' in data && 'nanoseconds' in data) ||
    ('_seconds' in data && '_nanoseconds' in data)
  ) {
    try {
      const secs = Number(data.seconds ?? data._seconds ?? 0);
      const nanos = Number(data.nanoseconds ?? data._nanoseconds ?? 0);
      return new Date(secs * 1000 + nanos / 1000000).toISOString();
    } catch {
      return data;
    }
  }

  if (data instanceof Date) {
    return data.toISOString();
  }

  if (Array.isArray(data)) {
    return data.map(sanitizeData);
  }

  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    sanitized[key] = sanitizeData(value);
  }
  return sanitized;
}

const VALID_STATUSES: LeadStatus[] = [
  'New',
  'Hot Lead',
  'Priority Lead',
  'Priority Field Lead',
  'Contacted',
  'Qualified',
  'Appointment Booked',
  'Unqualified',
  'Lost',
  'Lost Customer',
  'Won',
  'LPO Review',
  'LPO Opportunity',
  'In Progress',
  'Connected',
  'High Touch',
  'Pre Qualified',
  'Trialing ShipMate',
  'Reschedule',
  'LocalMile Pending',
  'LocalMile Opportunity',
  'Trialing LocalMile',
  'Free Trial',
  'Prospect Opportunity',
  'Customer Opportunity',
  'Email Brush Off',
  'In Qualification',
  'Quote Sent',
  'Quote Accepted',
  'Out of Territory',
  'Future Follow-up',
  'No Answer',
  'Address Check',
  'Address Confirmed',
  'LocalMile Trial Stopped',
  'ShipMate Trial Stopped',
];

function safeGetStatus(status: any): LeadStatus {
  if (typeof status === 'string') {
    const trimmedStatus = status.trim();
    if (trimmedStatus === 'SUSPECT-Unqualified' || trimmedStatus === 'SUSPECT - Unqualified') {
      return 'New';
    }
    const cleanStatus = trimmedStatus.replace(/^SUSPECT\s*-\s*/i, '');
    if (cleanStatus === 'Signed') return 'Won';
    const found = VALID_STATUSES.find((s) => s.toLowerCase() === cleanStatus.toLowerCase());
    if (found) return found;
  }
  return 'New';
}

const COMPANY_INVOICING_SELECT_FIELDS = [
  'companyName',
  'company',
  'name',
  'customerName',
  'status',
  'customerStatus',
  'internalid',
  'internalId',
  'salesRecordInternalId',
  'customerEntityId',
  'entityId',
  'prospectPlusId',
  'prospectplusId',
  'prospect_plus_id',
  'address',
  'address1',
  'street',
  'city',
  'state',
  'zip',
  'country',
  'postalAddress',
  'billingAddressType',
  'billingAddress',
  'sofLink',
  'sofDetails',
  'latitude',
  'longitude',
  'franchisee',
  'franchisee_id',
  'franchiseeInternalId',
  'franchiseeId',
  'territoryHistory',
  'currentTerritoryStartDate',
  'websiteUrl',
  'industryCategory',
  'customerServiceEmail',
  'customerPhone',
  'abn',
  'salesRepAssigned',
  'dialerAssigned',
  'assignedToDialerAt',
  'accountManagerAssigned',
  'customerSuccessAssigned',
  'fieldRepAssigned',
  'fieldSales',
  'services',
  'runSchedule',
  'ampoRate',
  'pmpoRate',
  'packageRate',
  'customerSource',
  'source',
  'leadSource',
  'accountType',
  'campaign',
  'campaignName',
  'netsuiteLeadStatus',
  'bucket',
  'leadBucket',
  'specialCustomerType',
  'specialBillingRole',
  'linkedSpecialAccountId',
  'linkedSpecialAccountCollection',
  'linkedSpecialAccountName',
  'specialCustomerGroupId',
  'accountAdminFee',
  'accountAdminFeeNotApplicable',
  'customerInvoiceTerms',
  'invoiceTerms',
  'maapBankAcctNo',
  'maap_bank_acct_no',
  'maapBankAccountNo',
  'customerPO',
  'customerPo',
  'poNumber',
  'purchaseOrderNumber',
  'serviceFuelSurcharge',
  'serviceFuelSurchargeValue',
  'fixedFuelSurcharge',
  'rtaDisplayName',
  'updateInvoiceDate',
  'invoiceMethod',
  'invoiceConsolidationMethod',
  'invoiceByEmail',
  'excludeFromBatchPrinting',
  'excludeFromDebtorCampaign',
  'consolidatedInvoices',
  'nationalAccounts',
  'useHosName',
  'hasInvoiceTemplate',
  'cancellationRequested',
  'cancellationDate',
  'cancellationdate',
  'trueServiceCancellationDate',
  'serviceCancelledOnDate',
  'cancellationProcessedAt',
  'scheduledCancellation',
  'serviceHistory',
  'scheduledServiceChange',
  'pricingNotes',
  'pricing_notes',
  'multiSiteLocations',
  'parentLeadId',
] as const;

const INVOICE_SUMMARY_SELECT_FIELDS = [
  'invoiceDocumentID',
  'invoiceInternalID',
  'documentId',
  'invoiceNum',
  'id',
  'invoiceDate',
  'tranDate',
  'periodStartDate',
  'periodEndDate',
  'billingMonth',
  'invoiceTotal',
  'totalAmount',
  'totalIncGst',
  'subtotal',
  'taxTotal',
  'invoiceURL',
  'invoiceStatus',
  'status',
  'syncedWithNetSuite',
  'invoiceType',
  'type',
  'invoice_type',
  'companyId',
  'leadId',
  'items',
  'lineItems',
  'source',
  'appCreated',
  'createdByUser',
  'createdBy',
  'createdAt',
  'updatedAt',
] as const;

function mapDocToCompanyLead(id: string, rawDocData: any, fullSanitize = false): Lead {
  const rawData = fullSanitize ? sanitizeData(rawDocData || {}) : (rawDocData || {});
  const lat = parseFloat(rawData.latitude);
  const lng = parseFloat(rawData.longitude);

  let address: Address | undefined;
  if (rawData.address && typeof rawData.address === 'object') {
    address = fullSanitize ? rawData.address : sanitizeData(rawData.address);
  } else if (rawData.street || rawData.city || rawData.state || rawData.zip || rawData.country) {
    address = {
      address1: rawData.address1,
      street: rawData.street || '',
      city: rawData.city || '',
      state: rawData.state || '',
      zip: rawData.zip || '',
      country: rawData.country || '',
    };
  }

  const companyName =
    rawData.companyName ||
    rawData.company ||
    rawData.name ||
    rawData.customerName ||
    'Unknown Company';
  const rawStatusValue = rawData.customerStatus || rawData.status;
  const isCancelOrChangeReqStatus =
    rawStatusValue === 'Cancellation Requested' ||
    rawStatusValue === 'Service Change Requested' ||
    rawStatusValue === 'Cancellation Pending';
  const rawStatus = isCancelOrChangeReqStatus ? 'Signed' : rawStatusValue;

  return {
    id,
    isCompany: true,
    internalid:
      rawData.internalid !== undefined && rawData.internalid !== null
        ? String(rawData.internalid)
        : rawData.internalId !== undefined && rawData.internalId !== null
        ? String(rawData.internalId)
        : rawData.salesRecordInternalId || '',
    internalId:
      rawData.internalId !== undefined && rawData.internalId !== null
        ? String(rawData.internalId)
        : rawData.internalid !== undefined && rawData.internalid !== null
        ? String(rawData.internalid)
        : rawData.salesRecordInternalId || '',
    entityId: rawData.customerEntityId || rawData.entityId || '',
    salesRecordInternalId: rawData.salesRecordInternalId,
    companyName,
    status: safeGetStatus(rawStatus),
    customerStatus: rawStatus || 'Signed',
    profile: `A company profile for ${companyName}.`,
    address,
    postalAddress: fullSanitize ? rawData.postalAddress : sanitizeData(rawData.postalAddress),
    billingAddressType: rawData.billingAddressType,
    billingAddress: fullSanitize ? rawData.billingAddress : sanitizeData(rawData.billingAddress),
    sofLink: rawData.sofLink,
    sofDetails: fullSanitize ? rawData.sofDetails : sanitizeData(rawData.sofDetails),
    latitude: isNaN(lat) ? undefined : lat,
    longitude: isNaN(lng) ? undefined : lng,
    franchisee: rawData.franchisee,
    franchisee_id:
      rawData.franchisee_id || rawData.franchiseeInternalId || rawData.franchiseeId,
    territoryHistory: fullSanitize ? rawData.territoryHistory : sanitizeData(rawData.territoryHistory),
    currentTerritoryStartDate: rawData.currentTerritoryStartDate,
    websiteUrl: rawData.websiteUrl === 'null' ? undefined : rawData.websiteUrl,
    industryCategory: rawData.industryCategory,
    customerServiceEmail: rawData.customerServiceEmail,
    customerPhone: rawData.customerPhone,
    abn: rawData.abn,
    salesRepAssigned: rawData.salesRepAssigned,
    dialerAssigned: rawData.dialerAssigned,
    assignedToDialerAt: fullSanitize ? rawData.assignedToDialerAt : sanitizeData(rawData.assignedToDialerAt),
    accountManagerAssigned: rawData.accountManagerAssigned,
    customerSuccessAssigned: rawData.customerSuccessAssigned,
    fieldRepAssigned: rawData.fieldRepAssigned,
    fieldSales: rawData.fieldSales,
    services: (fullSanitize ? rawData.services : sanitizeData(rawData.services)) || [],
    runSchedule: fullSanitize ? rawData.runSchedule : sanitizeData(rawData.runSchedule),
    ampoRate: rawData.ampoRate,
    pmpoRate: rawData.pmpoRate,
    packageRate: rawData.packageRate,
    lastProspected: fullSanitize ? rawData.lastProspected : sanitizeData(rawData.lastProspected),
    dateLeadEntered: fullSanitize ? rawData.dateLeadEntered : sanitizeData(rawData.dateLeadEntered),
    dateRegistrationSent: fullSanitize ? rawData.dateRegistrationSent : sanitizeData(rawData.dateRegistrationSent),
    registrationSentAt: fullSanitize ? rawData.registrationSentAt : sanitizeData(rawData.registrationSentAt),
    localMileRegistrationSentAt: fullSanitize ? rawData.localMileRegistrationSentAt : sanitizeData(rawData.localMileRegistrationSentAt),
    dateLocalmileAccepted: fullSanitize ? rawData.dateLocalmileAccepted : sanitizeData(rawData.dateLocalmileAccepted),
    localMileAcceptedAt: fullSanitize ? rawData.localMileAcceptedAt : sanitizeData(rawData.localMileAcceptedAt),
    customerSource: rawData.customerSource || rawData.source || rawData.leadSource,
    source: rawData.source,
    leadSource: rawData.leadSource,
    accountType: rawData.accountType,
    campaign: rawData.campaign,
    campaignName: rawData.campaignName,
    visitNoteID: rawData.visitNoteID,
    netsuiteLeadStatus: rawData.netsuiteLeadStatus,
    bucket: rawData.bucket || (rawData.fieldSales ? 'field_sales' : 'outbound'),
    leadBucket: rawData.leadBucket,
    prospectPlusId:
      rawData.prospectPlusId ||
      rawData.prospectplusId ||
      rawData.prospect_plus_id ||
      rawData.customerEntityId ||
      rawData.entityId ||
      rawData.internalid ||
      rawData.salesRecordInternalId,
    cancellationTheme: rawData.cancellationTheme,
    cancellationThemeId: rawData.cancellationThemeId,
    cancellationCategory: rawData.cancellationCategory,
    cancellationWhyId: rawData.cancellationWhyId,
    cancellationReason: rawData.cancellationReason,
    cancellationReasonId: rawData.cancellationReasonId,
    cancellationdate: fullSanitize ? (rawData.cancellationdate || rawData.cancellationDate) : sanitizeData(rawData.cancellationdate || rawData.cancellationDate),
    cancellationDate: fullSanitize ? (rawData.cancellationDate || rawData.cancellationdate) : sanitizeData(rawData.cancellationDate || rawData.cancellationdate),
    trueServiceCancellationDate: fullSanitize ? rawData.trueServiceCancellationDate : sanitizeData(rawData.trueServiceCancellationDate),
    cancellationProcessedAt: fullSanitize ? rawData.cancellationProcessedAt : sanitizeData(rawData.cancellationProcessedAt),
    scheduledCancellation: fullSanitize ? rawData.scheduledCancellation : sanitizeData(rawData.scheduledCancellation),
    serviceHistory: fullSanitize ? rawData.serviceHistory : sanitizeData(rawData.serviceHistory),
    scheduledServiceChange: fullSanitize ? rawData.scheduledServiceChange : sanitizeData(rawData.scheduledServiceChange),
    serviceCancelledOnDate: fullSanitize ? rawData.serviceCancelledOnDate : sanitizeData(rawData.serviceCancelledOnDate),
    serviceCancelledBy: rawData.serviceCancelledBy,
    territoryAudit: fullSanitize ? rawData.territoryAudit : sanitizeData(rawData.territoryAudit),
    specialCustomerType: rawData.specialCustomerType,
    specialBillingRole: rawData.specialBillingRole,
    linkedSpecialAccountId:
      rawData.linkedSpecialAccountId !== undefined && rawData.linkedSpecialAccountId !== null
        ? String(rawData.linkedSpecialAccountId)
        : undefined,
    linkedSpecialAccountCollection: rawData.linkedSpecialAccountCollection,
    linkedSpecialAccountName: rawData.linkedSpecialAccountName,
    specialCustomerGroupId: rawData.specialCustomerGroupId,
    accountAdminFee: rawData.accountAdminFee,
    accountAdminFeeNotApplicable: rawData.accountAdminFeeNotApplicable,
    customerInvoiceTerms: rawData.customerInvoiceTerms,
    invoiceTerms: rawData.invoiceTerms,
    maapBankAcctNo:
      rawData.maapBankAcctNo || rawData.maap_bank_acct_no || rawData.maapBankAccountNo,
    customerPO:
      rawData.customerPO ||
      rawData.customerPo ||
      rawData.poNumber ||
      rawData.purchaseOrderNumber,
    customerPo:
      rawData.customerPo ||
      rawData.customerPO ||
      rawData.poNumber ||
      rawData.purchaseOrderNumber,
    poNumber:
      rawData.poNumber ||
      rawData.customerPO ||
      rawData.customerPo ||
      rawData.purchaseOrderNumber,
    serviceFuelSurcharge: rawData.serviceFuelSurcharge,
    serviceFuelSurchargeValue: rawData.serviceFuelSurchargeValue,
    fixedFuelSurcharge: typeof rawData.fixedFuelSurcharge === 'boolean' ? rawData.fixedFuelSurcharge : undefined,
    rtaDisplayName: rawData.rtaDisplayName || '',
    updateInvoiceDate: Boolean(rawData.updateInvoiceDate),
    invoiceMethod: rawData.invoiceMethod || '',
    invoiceConsolidationMethod: rawData.invoiceConsolidationMethod || '',
    invoiceByEmail: Boolean(rawData.invoiceByEmail),
    excludeFromBatchPrinting: Boolean(rawData.excludeFromBatchPrinting),
    excludeFromDebtorCampaign: Boolean(rawData.excludeFromDebtorCampaign),
    consolidatedInvoices: Boolean(rawData.consolidatedInvoices),
    nationalAccounts: Boolean(rawData.nationalAccounts),
    useHosName: Boolean(rawData.useHosName),
    hasInvoiceTemplate: rawData.hasInvoiceTemplate,
    cancellationRequested: Boolean(rawData.cancellationRequested || rawStatusValue === 'Cancellation Requested' || rawStatusValue === 'Cancellation Pending'),
    serviceChangeRequested: Boolean(rawData.serviceChangeRequested || rawStatusValue === 'Service Change Requested'),
    pricingNotes: rawData.pricingNotes || rawData.pricing_notes || '',
    multiSiteLocations: fullSanitize ? rawData.multiSiteLocations : sanitizeData(rawData.multiSiteLocations),
    parentLeadId: rawData.parentLeadId,
  } as Lead;
}

function parseInvoiceTimestamp(inv: any): number {
  if (!inv) return 0;
  const raw =
    inv.invoiceDate ||
    inv.tranDate ||
    inv.periodEndDate ||
    inv.createdAt ||
    inv.updatedAt;
  if (!raw) return 0;
  if (typeof raw === 'object' && ('seconds' in raw || '_seconds' in raw)) {
    return Number(raw.seconds ?? raw._seconds ?? 0) * 1000;
  }
  const s = String(raw).trim();
  if (!s) return 0;
  if (s.includes('/')) {
    const parts = s.split('/');
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const y =
        parts[2].length === 2 ? 2000 + parseInt(parts[2], 10) : parseInt(parts[2], 10);
      const dt = new Date(y, m, d);
      if (!isNaN(dt.getTime())) return dt.getTime();
    }
  }
  const parsed = Date.parse(s);
  return isNaN(parsed) ? 0 : parsed;
}

function mapDocToInvoice(id: string, rawDocData: any): Invoice {
  const data = sanitizeData(rawDocData || {});
  const rawInvoiceType = String(
    data.invoiceType || data.type || data.invoice_type || ''
  ).trim();
  const lowerInvoiceType = rawInvoiceType.toLowerCase();
  const resolvedInvoiceType =
    !rawInvoiceType ||
    rawInvoiceType === '- None -' ||
    lowerInvoiceType === 'service invoice' ||
    lowerInvoiceType === 'serivce invoice' ||
    lowerInvoiceType === 'serivce' ||
    lowerInvoiceType === 'standard service'
      ? 'Service'
      : rawInvoiceType;
  return {
    id,
    documentId: id,
    invoiceDocumentID: data.invoiceDocumentID || id,
    invoiceInternalID: data.invoiceInternalID || '',
    invoiceDate: data.invoiceDate || '',
    invoiceTotal: data.invoiceTotal != null ? data.invoiceTotal : '0.00',
    invoiceURL: data.invoiceURL || '',
    invoiceStatus: data.invoiceStatus || data.status || 'Paid In Full',
    syncedWithNetSuite:
      data.syncedWithNetSuite !== undefined ? Boolean(data.syncedWithNetSuite) : true,
    items: Array.isArray(data.items) ? data.items : [],
    ...data,
    invoiceType: resolvedInvoiceType,
  } as Invoice;
}

function extractInvoiceYearMonth(invData: any): string[] {
  const months = new Set<string>();
  const parseToYM = (val: any): string => {
    if (!val) return '';
    const s = String(val).trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}$/.test(s)) return s;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 7);
    if (s.includes('/')) {
      const parts = s.split('/');
      if (parts.length === 3) {
        const m = parts[1].padStart(2, '0');
        const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
        if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m)) return `${y}-${m}`;
      }
    }
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    return '';
  };

  if (invData.billingMonth) {
    const ym = parseToYM(invData.billingMonth);
    if (ym) months.add(ym);
  }
  if (invData.periodStartDate) {
    const ym = parseToYM(invData.periodStartDate);
    if (ym) months.add(ym);
  }
  if (invData.periodEndDate) {
    const ym = parseToYM(invData.periodEndDate);
    if (ym) months.add(ym);
  }
  if (invData.invoiceDate) {
    const ym = parseToYM(invData.invoiceDate);
    if (ym) months.add(ym);
  }
  if (invData.tranDate) {
    const ym = parseToYM(invData.tranDate);
    if (ym) months.add(ym);
  }
  return Array.from(months);
}

const EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS = new Set([
  'resource',
  'resources',
  'service invoice',
  'serivce invoice',
  'standard service',
]);

function isMpProductsInvoice(invData: any): boolean {
  if (!invData) return false;
  const rawType = String(
    invData.invoiceType || invData.type || invData.invoice_type || ''
  )
    .trim()
    .toLowerCase();
  return (
    rawType === 'mp products' ||
    rawType === 'mp product' ||
    rawType.includes('mp products')
  );
}

function isMpShopInvoice(invData: any): boolean {
  if (!invData) return false;
  const rawType = String(
    invData.invoiceType || invData.type || invData.invoice_type || ''
  )
    .trim()
    .toLowerCase();
  return rawType === 'mp shop' || rawType.includes('mp shop');
}

function hasExcludedCustomerInvoicingLineItems(invData: any): boolean {
  if (!invData || typeof invData !== 'object') return false;
  const lineItems = getInvoiceLineItems(invData);
  if (lineItems.length === 0) return true;

  if (
    lineItems.some((item) =>
      EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS.has(
        String(item.service || '').trim().toLowerCase()
      )
    )
  ) {
    return true;
  }

  const rawItems =
    invData.items ??
    invData.lineItems ??
    invData.invoiceItems ??
    invData.lines ??
    invData.itemLines;
  if (Array.isArray(rawItems)) {
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const candidates = [
        raw.service,
        raw.itemName,
        raw.item,
        raw.name,
        raw.description,
        raw.serviceName,
        raw.product,
        raw.lineItem,
        raw.title,
      ];
      for (const c of candidates) {
        if (!c) continue;
        if (EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS.has(String(c).trim().toLowerCase())) {
          return true;
        }
      }
    }
  }

  return false;
}

function isExcludedCustomerInvoicingInvoice(invData: any): boolean {
  if (!invData) return true;
  if (isMpProductsInvoice(invData)) return true;
  if (isMpShopInvoice(invData)) return true;
  if (hasExcludedCustomerInvoicingLineItems(invData)) return true;
  return false;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const companyIdParam = searchParams.get('companyId')?.trim() || '';
    const billingMonthParam = searchParams.get('billingMonth')?.trim() || '';
    const uidParam = searchParams.get('uid')?.trim() || '';
    const isFranchiseeQueryEarly = searchParams.get('isFranchisee');

    let cachedViewerProfile: Partial<UserProfile> | null | undefined;
    let cachedFranchiseeOwnership: FranchiseeOwnershipRecord[] | undefined;
    const getViewerProfileForVisibility = async (): Promise<Partial<UserProfile> | null> => {
      if (!uidParam) return null;
      if (cachedViewerProfile === undefined) {
        cachedViewerProfile = await loadUserProfileForVisibility(db, uidParam);
        if (cachedViewerProfile && isFranchiseeQueryEarly === 'true') {
          cachedViewerProfile = {
            ...cachedViewerProfile,
            role: 'Franchisee',
            activeRole: 'Franchisee',
          };
        } else if (cachedViewerProfile && isFranchiseeQueryEarly === 'false') {
          cachedViewerProfile = {
            ...cachedViewerProfile,
            role: 'admin',
            activeRole: 'admin',
          };
        }
      }
      return cachedViewerProfile;
    };
    const getFranchiseeOwnership = async (): Promise<FranchiseeOwnershipRecord[]> => {
      if (!cachedFranchiseeOwnership) {
        cachedFranchiseeOwnership = await loadFranchiseeOwnershipRecords(db);
      }
      return cachedFranchiseeOwnership;
    };

    // Mode 1: Single-company workbench fetch (/companies/[id]/invoices/create)
    if (companyIdParam) {
      const includeContext = searchParams.get('includeContext') === 'true';
      const needsPeriodLock = includeContext || !billingMonthParam;

      const [initialCompanySnap, periodLockResult] = await Promise.all([
        db.collection('companies').doc(companyIdParam).get(),
        needsPeriodLock ? runAutoLockIfDue(db).catch(() => null) : Promise.resolve(null),
      ]);

      let docSnap = initialCompanySnap;
      let colName: 'companies' | 'leads' = 'companies';
      if (!docSnap.exists) {
        docSnap = await db.collection('leads').doc(companyIdParam).get();
        colName = 'leads';
      }

      if (!docSnap.exists) {
        return NextResponse.json(
          { success: false, error: 'Company not found' },
          { status: 404 }
        );
      }

      const periodLockPolicy = periodLockResult?.policy
        ? {
            lockedUpToMonth: periodLockResult.policy.lockedUpToMonth,
            unlockedOverrides: periodLockResult.policy.unlockedOverrides,
          }
        : null;

      const resolvedBillingMonth =
        billingMonthParam ||
        (includeContext
          ? resolveDefaultInvoiceBillingMonth(
              periodLockPolicy
                ? {
                    lockedUpToMonth: periodLockPolicy.lockedUpToMonth,
                    unlockedOverrides: periodLockPolicy.unlockedOverrides,
                  }
                : undefined
            ).yearMonth
          : '');

      const rawData = docSnap.data() || {};
      const company = mapDocToCompanyLead(docSnap.id, rawData, true);

      const completionDocKey =
        includeContext && company.franchisee && resolvedBillingMonth
          ? `${String(company.franchisee || 'all')
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9_-]/g, '_')}_${resolvedBillingMonth}`
          : '';

      const [
        contactsSnap,
        invoicesSnap,
        addressesSnap,
        scfsSnap,
        completionSnap,
        viewerProfile,
      ] = await Promise.all([
        db.collection(colName).doc(companyIdParam).collection('contacts').get().catch(() => null),
        db.collection(colName).doc(companyIdParam).collection('invoices').get().catch(() => null),
        db.collection(colName).doc(companyIdParam).collection('addresses').get().catch(() => null),
        db.collection(colName).doc(companyIdParam).collection('scfs').get().catch(() => null),
        completionDocKey
          ? db.collection('franchisee_invoicing_completions').doc(completionDocKey).get().catch(() => null)
          : Promise.resolve(null),
        getViewerProfileForVisibility(),
      ]);

      let contacts: Contact[] = (contactsSnap?.docs || []).map(
        (d) => ({ id: d.id, ...sanitizeData(d.data()) } as Contact)
      );
      if (
        contacts.length === 0 &&
        (rawData.contactName || rawData.contactEmail || rawData.contactPhone)
      ) {
        const legacyName =
          typeof rawData.contactName === 'string' &&
          rawData.contactName.trim().toLowerCase() !== 'n/a'
            ? rawData.contactName.trim()
            : '';
        const legacyEmail =
          typeof rawData.contactEmail === 'string' &&
          rawData.contactEmail.trim().toLowerCase() !== 'n/a'
            ? rawData.contactEmail.trim()
            : '';
        const legacyPhone =
          typeof rawData.contactPhone === 'string' &&
          rawData.contactPhone.trim().toLowerCase() !== 'n/a'
            ? rawData.contactPhone.trim()
            : '';
        if (legacyName || legacyEmail || legacyPhone) {
          contacts = [
            {
              id: 'legacy-primary-contact',
              name: legacyName || 'Primary Contact',
              email: legacyEmail,
              phone: legacyPhone,
              isPrimary: true,
            } as Contact,
          ];
        }
      }

      const rawAllInvoices: Invoice[] = (invoicesSnap?.docs || [])
        .map((d) => mapDocToInvoice(d.id, d.data()))
        .sort((a, b) => {
          const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
          if (diff !== 0) return diff;
          return String(b.id || '').localeCompare(String(a.id || ''));
        });

      const allInvoices: Invoice[] =
        viewerProfile && !isUnrestrictedInvoiceViewer(viewerProfile)
          ? filterInvoicesByOwnershipPeriod(
              rawAllInvoices,
              viewerProfile,
              await getFranchiseeOwnership(),
              company
            )
          : rawAllInvoices;

      const additionalAddresses: TaggedAddress[] = (addressesSnap?.docs || []).map(
        (d) => ({ id: d.id, ...sanitizeData(d.data()) } as TaggedAddress)
      );
      const scfs: any[] = (scfsSnap?.docs || []).map((d) => ({
        id: d.id,
        ...sanitizeData(d.data()),
      }));

      company.contacts = contacts;
      company.contactCount = contacts.length;
      company.invoices = allInvoices;
      company.additionalAddresses = additionalAddresses;
      company.scfs = scfs;

      const eligibleInvoices = allInvoices.filter(
        (inv) => !isExcludedCustomerInvoicingInvoice(inv)
      );
      const monthInvoice = resolvedBillingMonth
        ? eligibleInvoices.find((inv) =>
            extractInvoiceYearMonth(inv).includes(resolvedBillingMonth)
          ) || null
        : null;
      const lastInvoice = resolvedBillingMonth
        ? eligibleInvoices.find((inv) => {
            if (inv === monthInvoice) return false;
            const yms = extractInvoiceYearMonth(inv);
            if (yms.includes(resolvedBillingMonth)) return false;
            return yms.length === 0 || yms.some((ym) => ym < resolvedBillingMonth);
          }) || null
        : eligibleInvoices[0] || null;

      return NextResponse.json({
        success: true,
        company,
        monthInvoice,
        lastInvoice,
        ...(includeContext
          ? {
              billingMonth: resolvedBillingMonth,
              periodLockPolicy,
              monthCompleted: Boolean(completionSnap?.exists),
            }
          : {}),
      });
    }

    const onlyInvoicesParam = searchParams.get('onlyInvoices') === 'true';
    const includeInvoicesParam = searchParams.get('includeInvoices');
    const companyIdsParam = searchParams.get('companyIds')?.trim() || '';
    const invoiceIdParam = searchParams.get('invoiceId')?.trim() || '';

    // Mode 1A-ID: Direct invoice lookup by Invoice ID (e.g. "INV1380471") across all months
    if (onlyInvoicesParam && invoiceIdParam) {
      const groupedInvoices: Record<string, Invoice[]> = {};
      try {
        const rawQuery = invoiceIdParam;
        const upperQuery = invoiceIdParam.toUpperCase();
        const searchTerms = rawQuery === upperQuery ? [upperQuery] : [upperQuery, rawQuery];
        const fields = ['invoiceDocumentID', 'documentId', 'invoiceNum', 'invoiceInternalID'] as const;

        const queries: Array<Promise<FirebaseFirestore.QuerySnapshot | null>> = [];
        for (const term of searchTerms) {
          for (const field of fields) {
            queries.push(
              db
                .collectionGroup('invoices')
                .select(...INVOICE_SUMMARY_SELECT_FIELDS)
                .where(field, '>=', term)
                .where(field, '<=', `${term}\uf8ff`)
                .limit(50)
                .get()
                .catch(() => null)
            );
          }
        }

        const snaps = await Promise.all(queries);
        const seenPaths = new Set<string>();
        for (const snap of snaps) {
          if (!snap || snap.empty) continue;
          for (const docSnap of snap.docs) {
            if (seenPaths.has(docSnap.ref.path)) continue;
            seenPaths.add(docSnap.ref.path);

            const rawData = docSnap.data() || {};
            if (hasExcludedCustomerInvoicingLineItems(rawData)) continue;

            const parentCompanyId =
              docSnap.ref.parent?.parent?.id ||
              (rawData.companyId ? String(rawData.companyId) : '') ||
              (rawData.leadId ? String(rawData.leadId) : '');
            if (!parentCompanyId) continue;

            const mapped = mapDocToInvoice(docSnap.id, rawData);
            if (!matchesInvoiceIdQuery(mapped, invoiceIdParam)) continue;

            if (!groupedInvoices[parentCompanyId]) {
              groupedInvoices[parentCompanyId] = [];
            }
            groupedInvoices[parentCompanyId].push(mapped);
          }
        }

        const viewerProfile = await getViewerProfileForVisibility();
        const shouldFilterOwnership =
          Boolean(viewerProfile) && !isUnrestrictedInvoiceViewer(viewerProfile);
        const franOwnership = shouldFilterOwnership ? await getFranchiseeOwnership() : [];

        for (const cid of Object.keys(groupedInvoices)) {
          if (shouldFilterOwnership && viewerProfile) {
            groupedInvoices[cid] = filterInvoicesByOwnershipPeriod(
              groupedInvoices[cid],
              viewerProfile,
              franOwnership
            );
            if (groupedInvoices[cid].length === 0) {
              delete groupedInvoices[cid];
              continue;
            }
          }
          groupedInvoices[cid].sort((a, b) => {
            const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
            if (diff !== 0) return diff;
            return String(b.id || '').localeCompare(String(a.id || ''));
          });
        }
      } catch (err) {
        console.warn('[GET /api/invoices/customer-invoicing] invoiceId lookup error:', err);
      }

      return NextResponse.json({
        success: true,
        groupedInvoices,
      });
    }

    // Mode 1B: Scoped batch invoice fetch for specific company IDs (fast pagination / territory slice)
    if (onlyInvoicesParam && companyIdsParam) {
      const targetCompanyIds = companyIdsParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 300);

      const groupedInvoices: Record<string, Invoice[]> = {};
      const viewerProfile = await getViewerProfileForVisibility();
      const shouldFilterOwnership =
        Boolean(viewerProfile) && !isUnrestrictedInvoiceViewer(viewerProfile);
      const franOwnership = shouldFilterOwnership ? await getFranchiseeOwnership() : [];
      const companyMetaById = new Map<string, any>();
      if (shouldFilterOwnership && targetCompanyIds.length > 0) {
        const compRefs = targetCompanyIds.map((cid) => db.collection('companies').doc(cid));
        for (let i = 0; i < compRefs.length; i += 100) {
          const snaps = await db.getAll(...compRefs.slice(i, i + 100)).catch(() => []);
          for (const s of snaps) {
            if (s.exists) companyMetaById.set(s.id, s.data());
          }
        }
      }

      const BATCH_SIZE = 50;
      for (let i = 0; i < targetCompanyIds.length; i += BATCH_SIZE) {
        const batch = targetCompanyIds.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (cid) => {
            const invSnap = await db
              .collection('companies')
              .doc(cid)
              .collection('invoices')
              .get()
              .catch(() => null);
            if (!invSnap || invSnap.empty) return;
            let list = invSnap.docs.map((d) => mapDocToInvoice(d.id, d.data()));
            if (shouldFilterOwnership && viewerProfile) {
              list = filterInvoicesByOwnershipPeriod(
                list,
                viewerProfile,
                franOwnership,
                companyMetaById.get(cid)
              );
              if (list.length === 0) return;
            }
            list.sort((a, b) => {
              const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
              if (diff !== 0) return diff;
              return String(b.id || '').localeCompare(String(a.id || ''));
            });
            groupedInvoices[cid] = list;
          })
        );
      }

      return NextResponse.json({
        success: true,
        groupedInvoices,
      });
    }

    // Mode 1C: Global invoice summary fetch for Admin / SuperAdmin KPI totals
    if (onlyInvoicesParam && !companyIdsParam) {
      const groupedInvoices: Record<string, Invoice[]> = {};
      try {
        let cgDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
        const seenPaths = new Set<string>();
        const addDocs = (snap: FirebaseFirestore.QuerySnapshot | null | undefined) => {
          if (!snap || snap.empty) return;
          for (const d of snap.docs) {
            if (!seenPaths.has(d.ref.path)) {
              seenPaths.add(d.ref.path);
              cgDocs.push(d);
            }
          }
        };

        if (/^\d{4}-\d{2}$/.test(billingMonthParam)) {
          // Query exact invoiceDate patterns for the target billing month (and the following month,
          // since month-end invoices are sometimes dated on the 1st-7th of the next month).
          // Using exact `in` + ISO range queries on the indexed `invoiceDate` field avoids the
          // lexicographical DD/MM/YYYY vs YYYY-MM-DD limit(12000) cutoff bug.
          const [yrStr, moStr] = billingMonthParam.split('-');
          const yrNum = parseInt(yrStr, 10);
          const moNum = parseInt(moStr, 10);
          const nextDate = new Date(yrNum, moNum, 1); // moNum is 1-based, so this is 1st of next month
          const nextYrStr = String(nextDate.getFullYear());
          const nextMoStr = String(nextDate.getMonth() + 1).padStart(2, '0');

          const targetYearMonths: Array<{ yr: string; mo: string }> = [
            { yr: yrStr, mo: moStr },
            { yr: nextYrStr, mo: nextMoStr },
          ];

          const queries: Array<Promise<FirebaseFirestore.QuerySnapshot | null>> = [];
          for (const { yr, mo } of targetYearMonths) {
            // 1. ISO date strings: YYYY-MM*
            queries.push(
              db
                .collectionGroup('invoices')
                .select(...INVOICE_SUMMARY_SELECT_FIELDS)
                .where('invoiceDate', '>=', `${yr}-${mo}`)
                .where('invoiceDate', '<=', `${yr}-${mo}\uf8ff`)
                .get()
                .catch(() => null)
            );

            // 2. Padded DD/MM/YYYY (01..30 and 31 + unpadded day 1..9)
            const paddedDays1to30 = Array.from({ length: 30 }, (_, i) =>
              `${String(i + 1).padStart(2, '0')}/${mo}/${yr}`
            );
            const day31AndUnpadded = [
              `31/${mo}/${yr}`,
              ...Array.from({ length: 9 }, (_, i) => `${i + 1}/${mo}/${yr}`),
            ];
            queries.push(
              db
                .collectionGroup('invoices')
                .select(...INVOICE_SUMMARY_SELECT_FIELDS)
                .where('invoiceDate', 'in', paddedDays1to30)
                .get()
                .catch(() => null),
              db
                .collectionGroup('invoices')
                .select(...INVOICE_SUMMARY_SELECT_FIELDS)
                .where('invoiceDate', 'in', day31AndUnpadded)
                .get()
                .catch(() => null)
            );

            // 3. Unpadded month M (when mo is 01..09, e.g. 15/5/2026)
            const unpaddedMo = String(parseInt(mo, 10));
            if (unpaddedMo !== mo) {
              const unpaddedMoDays1to30 = Array.from({ length: 30 }, (_, i) =>
                `${String(i + 1).padStart(2, '0')}/${unpaddedMo}/${yr}`
              );
              const unpaddedMoDay31AndUnpadded = [
                `31/${unpaddedMo}/${yr}`,
                ...Array.from({ length: 9 }, (_, i) => `${i + 1}/${unpaddedMo}/${yr}`),
              ];
              queries.push(
                db
                  .collectionGroup('invoices')
                  .select(...INVOICE_SUMMARY_SELECT_FIELDS)
                  .where('invoiceDate', 'in', unpaddedMoDays1to30)
                  .get()
                  .catch(() => null),
                db
                  .collectionGroup('invoices')
                  .select(...INVOICE_SUMMARY_SELECT_FIELDS)
                  .where('invoiceDate', 'in', unpaddedMoDay31AndUnpadded)
                  .get()
                  .catch(() => null)
              );
            }
          }

          const snaps = await Promise.all(queries);
          for (const snap of snaps) {
            addDocs(snap);
          }
        } else {
          try {
            const descSnap = await db
              .collectionGroup('invoices')
              .select(...INVOICE_SUMMARY_SELECT_FIELDS)
              .orderBy('invoiceDate', 'desc')
              .limit(5000)
              .get();
            addDocs(descSnap);
          } catch {
            const fallbackSnap = await db
              .collectionGroup('invoices')
              .select(...INVOICE_SUMMARY_SELECT_FIELDS)
              .limit(5000)
              .get();
            addDocs(fallbackSnap);
          }
        }

        const latestByCompany: Record<string, { ts: number; docId: string; rawData: any }> = {};
        const matchedDocsByCompany: Record<string, Array<{ docId: string; rawData: any }>> = {};

        for (const docSnap of cgDocs) {
          const rawData = docSnap.data() || {};
          const parentCompanyId =
            docSnap.ref.parent?.parent?.id ||
            (rawData.companyId ? String(rawData.companyId) : '') ||
            (rawData.leadId ? String(rawData.leadId) : '');
          if (!parentCompanyId) continue;

          if (hasExcludedCustomerInvoicingLineItems(rawData)) continue;

          const yms = extractInvoiceYearMonth(rawData);
          const matchesTargetMonth = billingMonthParam ? yms.includes(billingMonthParam) : true;

          if (matchesTargetMonth) {
            if (!matchedDocsByCompany[parentCompanyId]) {
              matchedDocsByCompany[parentCompanyId] = [];
            }
            matchedDocsByCompany[parentCompanyId].push({ docId: docSnap.id, rawData });
          }

          if (!isMpProductsInvoice(rawData) && !isMpShopInvoice(rawData)) {
            const ts = parseInvoiceTimestamp(rawData);
            const prevLatest = latestByCompany[parentCompanyId];
            if (!prevLatest || ts > prevLatest.ts) {
              latestByCompany[parentCompanyId] = { ts, docId: docSnap.id, rawData };
            }
          }
        }

        const allCompanyIds = new Set<string>([
          ...Object.keys(matchedDocsByCompany),
          ...Object.keys(latestByCompany),
        ]);

        for (const cid of Array.from(allCompanyIds)) {
          const listMap = new Map<string, Invoice>();
          const monthDocs = matchedDocsByCompany[cid] || [];
          for (const item of monthDocs) {
            listMap.set(item.docId, mapDocToInvoice(item.docId, item.rawData));
          }
          const latest = latestByCompany[cid];
          if (latest && !listMap.has(latest.docId)) {
            listMap.set(latest.docId, mapDocToInvoice(latest.docId, latest.rawData));
          }
          const list = Array.from(listMap.values());
          list.sort((a, b) => {
            const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
            if (diff !== 0) return diff;
            return String(b.id || '').localeCompare(String(a.id || ''));
          });
          groupedInvoices[cid] = list;
        }
      } catch (cgErr) {
        console.warn('[GET /api/invoices/customer-invoicing] onlyInvoices summary error:', cgErr);
      }

      return NextResponse.json({
        success: true,
        groupedInvoices,
      });
    }

    // Mode 2: Customer Invoicing Hub / Franchisee Invoicing Portal list fetch
    const uid = searchParams.get('uid')?.trim() || '';
    const emailParam = searchParams.get('email')?.trim() || '';
    const franchiseeParam = searchParams.get('franchisee')?.trim() || '';
    const franchiseeIdParam = searchParams.get('franchiseeId')?.trim() || '';
    const isFranchiseeQuery = searchParams.get('isFranchisee');

    let userProfile: Partial<UserProfile> | null = null;
    if (uid) {
      const userSnap = await db.collection('users').doc(uid).get().catch(() => null);
      if (userSnap && userSnap.exists) {
        const uData = sanitizeData(userSnap.data() || {});
        const displayName = `${uData.firstName || ''} ${uData.lastName || ''}`.trim();
        userProfile = {
          uid,
          displayName: displayName || uData.email || emailParam || '',
          ...uData,
        };
      }
    }

    const effectiveIsFranchisee =
      isFranchiseeQuery !== null
        ? isFranchiseeQuery === 'true'
        : userProfile
          ? isFranchiseeRole(userProfile)
          : false;

    // Resolve active franchisee territory name(s) and ID(s) scoped to the global header selection
    const candidateNames = new Set<string>();
    const candidateIds = new Set<string>();
    const authorizedNames = new Set<string>();
    const authorizedIds = new Set<string>();
    let resolvedFranchiseeName = '';

    const linkedList: Array<{ franchiseeId: string; franchiseeName: string; isDefault?: boolean }> = [];
    if (userProfile) {
      if (userProfile.franchisee && typeof userProfile.franchisee === 'string') {
        const fName = userProfile.franchisee.trim();
        if (fName) authorizedNames.add(fName);
      }
      if (userProfile.franchiseeId) authorizedIds.add(String(userProfile.franchiseeId).trim());
      if (userProfile.franchiseeInternalId) {
        authorizedIds.add(String(userProfile.franchiseeInternalId).trim());
      }
      if ((userProfile as any).activeFranchiseeId) {
        authorizedIds.add(String((userProfile as any).activeFranchiseeId).trim());
      }
      if (Array.isArray((userProfile as any).historicalFranchiseeIds)) {
        for (const hId of (userProfile as any).historicalFranchiseeIds) {
          const clean = String(hId || '').trim();
          if (clean) {
            authorizedIds.add(clean);
            if (candidateIds.size === 0 && candidateNames.size === 0 && !franchiseeParam && !franchiseeIdParam) {
              candidateIds.add(clean);
            }
          }
        }
      }
      if (Array.isArray(userProfile.linkedFranchisees)) {
        for (const item of userProfile.linkedFranchisees as any[]) {
          if (typeof item === 'string' && item.trim()) {
            authorizedNames.add(item.trim());
            linkedList.push({ franchiseeId: '', franchiseeName: item.trim() });
          } else if (item && typeof item === 'object') {
            const fName = String(item.franchiseeName || item.name || '').trim();
            const fId = String(item.franchiseeId || item.franchiseeInternalId || '').trim();
            if (fName) authorizedNames.add(fName);
            if (fId) authorizedIds.add(fId);
            if (fName || fId) {
              linkedList.push({
                franchiseeId: fId,
                franchiseeName: fName,
                isDefault: Boolean(item.isDefault),
              });
            }
          }
        }
      }
    }

    // 1. Explicit active franchisee passed from client (global header switcher)
    if (franchiseeParam && franchiseeParam !== 'all') {
      candidateNames.add(franchiseeParam);
      resolvedFranchiseeName = franchiseeParam;
    }
    if (franchiseeIdParam) {
      candidateIds.add(franchiseeIdParam);
    }

    // Enrich active franchisee name/ID from the matching entry in linkedFranchisees (only for the active selection)
    if (linkedList.length > 0) {
      if (candidateNames.size > 0 || candidateIds.size > 0) {
        const paramNameLower = franchiseeParam.toLowerCase();
        const matchedLinked = linkedList.find(
          (item) =>
            (franchiseeIdParam && item.franchiseeId === franchiseeIdParam) ||
            (paramNameLower &&
              paramNameLower !== 'all' &&
              item.franchiseeName.toLowerCase() === paramNameLower)
        );
        if (matchedLinked) {
          if (matchedLinked.franchiseeName) {
            candidateNames.add(matchedLinked.franchiseeName);
            if (!resolvedFranchiseeName) resolvedFranchiseeName = matchedLinked.franchiseeName;
          }
          if (matchedLinked.franchiseeId) {
            candidateIds.add(matchedLinked.franchiseeId);
          }
        }
      } else {
        // No explicit param sent: pick single active/default franchisee from userProfile
        const profileActiveId = String(
          (userProfile as any)?.activeFranchiseeId ||
            userProfile?.franchiseeId ||
            userProfile?.franchiseeInternalId ||
            ''
        ).trim();
        const activeLinked =
          (profileActiveId
            ? linkedList.find((item) => item.franchiseeId === profileActiveId)
            : undefined) ||
          linkedList.find((item) => item.isDefault) ||
          linkedList[0];
        if (activeLinked) {
          if (activeLinked.franchiseeName) {
            candidateNames.add(activeLinked.franchiseeName);
            resolvedFranchiseeName = activeLinked.franchiseeName;
          }
          if (activeLinked.franchiseeId) {
            candidateIds.add(activeLinked.franchiseeId);
          }
        }
      }
    } else if (candidateNames.size === 0 && candidateIds.size === 0 && userProfile) {
      // Single-franchisee user without linkedFranchisees array
      if (userProfile.franchisee && typeof userProfile.franchisee === 'string') {
        const fName = userProfile.franchisee.trim();
        if (fName) {
          candidateNames.add(fName);
          resolvedFranchiseeName = fName;
        }
      }
      const singleId = String(
        (userProfile as any).activeFranchiseeId ||
          userProfile.franchiseeId ||
          userProfile.franchiseeInternalId ||
          ''
      ).trim();
      if (singleId) candidateIds.add(singleId);
    }

    const lookupEmail = (emailParam || userProfile?.email || '').toLowerCase().trim();
    if (effectiveIsFranchisee && candidateNames.size === 0 && (lookupEmail || uid)) {
      const frSnap = await db.collection('franchisees').get().catch(() => null);
      if (frSnap) {
        for (const fDoc of frSnap.docs) {
          const fData = fDoc.data() || {};
          const fEmail = String(fData.email || fData.linkedUserEmail || '')
            .toLowerCase()
            .trim();
          const linkedIds: string[] = Array.isArray(fData.linkedUserIds)
            ? fData.linkedUserIds
            : [];
          const matchesUser =
            (lookupEmail && fEmail === lookupEmail) ||
            (uid && (fData.currentOwnerUserId === uid || linkedIds.includes(uid)));
          if (matchesUser) {
            const fName = String(fData.name || '').trim();
            const fId = String(fData.internalId || fDoc.id || '').trim();
            if (fName) authorizedNames.add(fName);
            if (fId) authorizedIds.add(fId);
            // Only populate candidate if we haven't resolved the active franchisee yet, or if it matches candidateIds
            if (
              candidateIds.has(fId) ||
              candidateIds.has(fDoc.id) ||
              (candidateNames.size === 0 && candidateIds.size === 0)
            ) {
              if (fName) {
                candidateNames.add(fName);
                if (!resolvedFranchiseeName) resolvedFranchiseeName = fName;
              }
              if (fId) candidateIds.add(fId);
            }
          }
        }
      }
    }

    for (const n of Array.from(candidateNames)) authorizedNames.add(n);
    for (const id of Array.from(candidateIds)) authorizedIds.add(id);

    // Build effective profile scoped to the active franchisee for query & lead filtering
    const effectiveProfile: UserProfile = {
      uid: uid || userProfile?.uid || '',
      email: lookupEmail || userProfile?.email || '',
      displayName: userProfile?.displayName || undefined,
      role: effectiveIsFranchisee ? 'Franchisee' : (userProfile?.role || 'admin'),
      activeRole: effectiveIsFranchisee
        ? 'Franchisee'
        : (userProfile?.activeRole || userProfile?.role || 'admin'),
      franchisee: resolvedFranchiseeName || userProfile?.franchisee || undefined,
      franchiseeId:
        franchiseeIdParam ||
        Array.from(candidateIds)[0] ||
        userProfile?.franchiseeId ||
        undefined,
      linkedFranchisees:
        candidateNames.size > 0 || candidateIds.size > 0
          ? Array.from(candidateNames).map((name) => ({
              franchiseeId: Array.from(candidateIds)[0] || '',
              franchiseeName: name,
              relationship: 'owner' as const,
            }))
          : userProfile?.linkedFranchisees,
      linkedFranchiseeIds: Array.from(candidateIds),
      historicalFranchiseeIds: (userProfile as any)?.historicalFranchiseeIds,
    };

    const companyDocsMap = new Map<string, any>();

    if (effectiveIsFranchisee) {
      const queryPromises: Promise<any>[] = [];

      for (const fName of Array.from(candidateNames)) {
        queryPromises.push(
          db
            .collection('companies')
            .where('franchisee', '==', fName)
            .select(...COMPANY_INVOICING_SELECT_FIELDS)
            .get()
            .catch(() => null)
        );
      }
      for (const fId of Array.from(candidateIds)) {
        queryPromises.push(
          db
            .collection('companies')
            .where('franchisee_id', '==', fId)
            .select(...COMPANY_INVOICING_SELECT_FIELDS)
            .get()
            .catch(() => null),
          db
            .collection('companies')
            .where('franchiseeId', '==', fId)
            .select(...COMPANY_INVOICING_SELECT_FIELDS)
            .get()
            .catch(() => null)
        );
        if (!isNaN(Number(fId))) {
          const numId = Number(fId);
          queryPromises.push(
            db
              .collection('companies')
              .where('franchisee_id', '==', numId)
              .select(...COMPANY_INVOICING_SELECT_FIELDS)
              .get()
              .catch(() => null),
            db
              .collection('companies')
              .where('franchiseeId', '==', numId)
              .select(...COMPANY_INVOICING_SELECT_FIELDS)
              .get()
              .catch(() => null)
          );
        }
      }

      const nowSydneyForQuery = new Date(new Date().toLocaleString('en-US', { timeZone: 'Australia/Sydney' }));
      const transferLookbackYmd = new Date(
        nowSydneyForQuery.getFullYear(),
        nowSydneyForQuery.getMonth() - 12,
        1
      )
        .toISOString()
        .slice(0, 10);
      queryPromises.push(
        db
          .collection('companies')
          .where('currentTerritoryStartDate', '>=', transferLookbackYmd)
          .select(...COMPANY_INVOICING_SELECT_FIELDS)
          .get()
          .catch(() => null)
      );

      if (queryPromises.length > 0) {
        const snaps = await Promise.all(queryPromises);
        for (const snap of snaps) {
          if (!snap || snap.empty) continue;
          for (const d of snap.docs) {
            companyDocsMap.set(d.id, d.data());
          }
        }
      }

      // Fallback: if exact field queries returned 0 docs (e.g. case sensitivity or whitespace differences), scan companies and match via canFranchiseeAccessLead
      if (companyDocsMap.size === 0) {
        const allCompSnap = await db
          .collection('companies')
          .select(...COMPANY_INVOICING_SELECT_FIELDS)
          .get();
        for (const d of allCompSnap.docs) {
          const data = d.data();
          const mapped = mapDocToCompanyLead(d.id, data);
          if (canFranchiseeAccessLead(mapped, effectiveProfile)) {
            companyDocsMap.set(d.id, data);
          }
        }
      }
    } else {
      // Admin / Finance view
      let compSnap;
      if (franchiseeParam && franchiseeParam !== 'all') {
        compSnap = await db
          .collection('companies')
          .where('franchisee', '==', franchiseeParam)
          .select(...COMPANY_INVOICING_SELECT_FIELDS)
          .get();
      } else {
        compSnap = await db
          .collection('companies')
          .select(...COMPANY_INVOICING_SELECT_FIELDS)
          .get();
      }
      for (const d of compSnap.docs) {
        companyDocsMap.set(d.id, d.data());
      }
    }

    const normTargetNames = new Set(
      Array.from(candidateNames)
        .map((n) => n.trim().toLowerCase())
        .filter(Boolean)
    );
    const normTargetIds = new Set(
      Array.from(candidateIds)
        .map((id) => id.trim().toLowerCase())
        .filter(Boolean)
    );

    // Compute earliest selectable billing month (12 months ago) when billingMonthParam is omitted
    const nowSydney = new Date(new Date().toLocaleString('en-US', { timeZone: 'Australia/Sydney' }));
    const lookbackDate = new Date(nowSydney.getFullYear(), nowSydney.getMonth() - 12, 1);
    const lookbackYm = `${lookbackDate.getFullYear()}-${String(lookbackDate.getMonth() + 1).padStart(2, '0')}`;

    // Transform & filter companies
    let signedCompanies: Lead[] = [];
    for (const [docId, rawData] of companyDocsMap.entries()) {
      const rawStatus = rawData?.customerStatus || rawData?.status;
      const mapped = mapDocToCompanyLead(docId, rawData);
      const isSigned = isSignedOrWonCompany({
        status: safeGetStatus(rawStatus),
        customerStatus: rawStatus,
      });
      const isEligibleForMonth = billingMonthParam
        ? isEligibleCustomerForBillingMonth(mapped, billingMonthParam)
        : isSigned || isEligibleCustomerForBillingMonth(mapped, lookbackYm);

      if (!isEligibleForMonth) {
        continue;
      }
      if (effectiveIsFranchisee) {
        const isOutgoingInScope = hasOutgoingTerritoryOverlapInMonth(
          mapped,
          normTargetIds,
          normTargetNames,
          billingMonthParam,
          lookbackYm + '-01'
        );
        if (!isOutgoingInScope) {
          if (!canFranchiseeAccessLead(mapped, effectiveProfile)) {
            continue;
          }
          // Strictly scope to the active global franchisee when one is resolved
          if (normTargetNames.size > 0 || normTargetIds.size > 0) {
            const cName = String(mapped.franchisee || '').trim().toLowerCase();
            const cId = String(
              mapped.franchisee_id ||
                (mapped as any).franchiseeId ||
                (mapped as any).franchiseeInternalId ||
                ''
            )
              .trim()
              .toLowerCase();
            if (normTargetNames.size > 0 && cName) {
              if (!normTargetNames.has(cName)) continue;
            } else if (normTargetIds.size > 0 && cId) {
              if (!normTargetIds.has(cId)) continue;
            } else if (normTargetNames.size > 0 && !cName) {
              if (!(normTargetIds.size > 0 && cId && normTargetIds.has(cId))) continue;
            }
          }
        }
      }
      if (!isEligibleOrNpCustomerForInvoicing(mapped, companyDocsMap)) {
        continue;
      }
      signedCompanies.push(mapped);
    }

    // Resolve any linkedSpecialAccountId targets not already in companyDocsMap (e.g., franchisee-scoped queries)
    const missingLinkedTargets = new Map<string, 'companies' | 'leads'>();
    for (const c of signedCompanies) {
      const linkedId = String(c.linkedSpecialAccountId || '').trim();
      if (linkedId && !companyDocsMap.has(linkedId) && !missingLinkedTargets.has(linkedId)) {
        const col =
          (c as any).linkedSpecialAccountCollection === 'leads' ? 'leads' : 'companies';
        missingLinkedTargets.set(linkedId, col);
      }
    }
    if (missingLinkedTargets.size > 0) {
      const refs = Array.from(missingLinkedTargets.entries()).map(([id, col]) =>
        db.collection(col).doc(id)
      );
      const CHUNK = 100;
      for (let i = 0; i < refs.length; i += CHUNK) {
        const snapList = await db.getAll(...refs.slice(i, i + CHUNK));
        for (const snap of snapList) {
          if (snap.exists) {
            companyDocsMap.set(snap.id, snap.data());
          }
        }
      }
      signedCompanies = signedCompanies.filter((c) =>
        isEligibleOrNpCustomerForInvoicing(c, companyDocsMap)
      );
    }

    signedCompanies.sort((a, b) =>
      (a.companyName || '').localeCompare(b.companyName || '')
    );

    if (!resolvedFranchiseeName && signedCompanies.length > 0 && signedCompanies[0].franchisee) {
      resolvedFranchiseeName = signedCompanies[0].franchisee;
    }

    // Fetch invoices for the matched signed companies when appropriate
    const groupedInvoices: Record<string, Invoice[]> = {};
    const shouldIncludeInvoices =
      includeInvoicesParam === 'true' ||
      (includeInvoicesParam !== 'false' && signedCompanies.length <= 300);

    if (shouldIncludeInvoices && signedCompanies.length > 0) {
      const franOwnership =
        effectiveIsFranchisee ? await getFranchiseeOwnership() : [];
      // Fast-path: fetch subcollections directly in parallel batches
      const BATCH_SIZE = 50;
      for (let i = 0; i < signedCompanies.length; i += BATCH_SIZE) {
        const batch = signedCompanies.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (c) => {
            const invSnap = await db
              .collection('companies')
              .doc(c.id)
              .collection('invoices')
              .get()
              .catch(() => null);
            if (!invSnap || invSnap.empty) return;
            let list = invSnap.docs.map((d) => mapDocToInvoice(d.id, d.data()));
            if (effectiveIsFranchisee) {
              list = filterInvoicesByOwnershipPeriod(
                list,
                effectiveProfile,
                franOwnership,
                c
              );
              if (list.length === 0) return;
            }
            list.sort((a, b) => {
              const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
              if (diff !== 0) return diff;
              return String(b.id || '').localeCompare(String(a.id || ''));
            });
            groupedInvoices[c.id] = list;
          })
        );
      }
    }

    return NextResponse.json({
      success: true,
      companies: signedCompanies,
      groupedInvoices,
      resolvedFranchiseeName: resolvedFranchiseeName || null,
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/customer-invoicing] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to load customer invoicing data',
      },
      { status: 500 }
    );
  }
}

