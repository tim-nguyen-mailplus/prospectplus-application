import type { Firestore, QueryDocumentSnapshot, QuerySnapshot } from 'firebase-admin/firestore';
import {
  extractBillingMonth,
  normalizeState,
  resolveCustomerPartnerChannel,
  type RawInvoiceData,
  type RawFranchiseeBillData,
  type RawCreditMemoData,
} from '@/lib/financial-reporting-helper';
import type { ManualJournalEntry } from '@/lib/accounting-types';

const MASTER_CACHE_TTL_MS = 600_000; // 10 minutes
const DATA_CACHE_TTL_MS = 300_000;   // 5 minutes

export interface MasterLookups {
  companiesMap: Map<string, any>;
  franchiseesMap: Map<string, any>;
  franchiseeStateMap: Map<string, string>;
  servicesCatalog: any[];
}

interface CacheEntry<T> {
  value: T;
  timestamp: number;
}

let cachedMasterLookups: CacheEntry<MasterLookups> | null = null;
let inFlightMasterLookups: Promise<MasterLookups> | null = null;

let cachedBills: CacheEntry<RawFranchiseeBillData[]> | null = null;
let inFlightBills: Promise<RawFranchiseeBillData[]> | null = null;

const monthInvoicesCache = new Map<string, CacheEntry<RawInvoiceData[]>>();
const inFlightMonthInvoices = new Map<string, Promise<RawInvoiceData[]>>();

const monthCreditMemosCache = new Map<string, CacheEntry<RawCreditMemoData[]>>();

const COMPANY_FIELDS = [
  'companyName',
  'name',
  'company',
  'status',
  'customerStatus',
  'stage',
  'cancellationRequested',
  'cancellationDate',
  'cancellationdate',
  'trueServiceCancellationDate',
  'franchiseeId',
  'franchisee_id',
  'franchiseeInternalId',
  'franchiseeName',
  'franchisee',
  'assignedFranchisee',
  'state',
  'partnerProgram',
  'partnerChannel',
  'customerChannel',
  'specialCustomerType',
  'accountType',
  'bucket',
  'leadBucket',
  'source',
  'leadSource',
  'campaign',
  'campaignName',
  'scfNumber',
  'signedScfNumber',
  'isCustomer',
  'billingAddress',
  'address',
  'commissionRate',
  'internalid',
  'internalId',
  'customerEntityId',
  'entityId',
] as const;

const FRANCHISEE_FIELDS = [
  'name',
  'internalId',
  'id',
  'prospectPlusId',
  'state',
  'territoryJson',
  'territoryRaw',
  'commissionRate',
] as const;

const BILL_FIELDS = [
  'billNumber',
  'linkedInvoiceId',
  'linkedInvoiceDocId',
  'linkedInvoiceDocumentId',
  'linkedCompanyId',
  'customerId',
  'customerName',
  'franchiseeId',
  'franchiseeName',
  'franchiseeDefaultCommissionRate',
  'commissionRatePercent',
  'billingMonth',
  'billDate',
  'customerInvoiceSubtotalExGst',
  'customerInvoiceGstTotal',
  'customerInvoiceTotalIncGst',
  'billSubtotalExGst',
  'billGstTotal',
  'billTotalIncGst',
  'franchisorRetainedExGst',
  'franchisorEffectiveMarginPercent',
  'status',
  'customerInvoiceStatus',
  'billCreditTotalExGst',
  'billCreditTotalIncGst',
  'billCredits',
] as const;

const INVOICE_FIELDS = [
  'invoiceDate',
  'rawInvoiceDate',
  'invoiceTotal',
  'subtotalExGst',
  'subtotal',
  'totalIncGst',
  'gst',
  'gstTotal',
  'status',
  'invoiceStatus',
  'invoiceType',
  'type',
  'customerId',
  'companyId',
  'customerName',
  'companyName',
  'franchiseeId',
  'franchiseeName',
  'state',
  'billingAddress',
  'companyAddress',
  'linkedBillId',
  'linkedBillSubtotalExGst',
  'linkedBillTotalIncGst',
  'franchisorRetainedExGst',
  'partnerChannel',
  'customerChannel',
  'channel',
  'items',
  'createdAt',
  'documentId',
  'invoiceDocumentID',
  'creditMemos',
  'creditAmountTotalExGst',
  'creditAmountTotalIncGst',
  'netInvoiceTotalIncGst',
  'amountRemaining',
  'accountingPaid',
] as const;

export function invalidateFinancialReportingCache(): void {
  cachedMasterLookups = null;
  inFlightMasterLookups = null;
  cachedBills = null;
  inFlightBills = null;
  monthInvoicesCache.clear();
  inFlightMonthInvoices.clear();
  monthCreditMemosCache.clear();
}

export function getOffsetMonth(m: string, offsetMonths: number): string {
  const [yearStr, monthStr] = m.split('-');
  const d = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10) - 1 + offsetMonths, 1);
  const y = d.getFullYear();
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${mon}`;
}

export async function getCachedMasterLookups(
  db: Firestore,
  forceRefresh = false
): Promise<MasterLookups> {
  if (
    !forceRefresh &&
    cachedMasterLookups &&
    Date.now() - cachedMasterLookups.timestamp < MASTER_CACHE_TTL_MS
  ) {
    return cachedMasterLookups.value;
  }

  if (!forceRefresh && inFlightMasterLookups) {
    return inFlightMasterLookups;
  }

  const promise = (async (): Promise<MasterLookups> => {
    const [compSnap, franSnap, servicesSnap, surchargesSnap, nonCustSnap] = await Promise.all([
      db.collection('companies').select(...COMPANY_FIELDS).get().catch(() => null),
      db.collection('franchisees').select(...FRANCHISEE_FIELDS).get().catch(() => null),
      db.collection('services').get().catch(() => null),
      db.collection('surcharges_and_fees').get().catch(() => null),
      db.collection('non_customer_items').get().catch(() => null),
    ]);

    const servicesCatalog: any[] = [
      ...(servicesSnap ? servicesSnap.docs.map((d) => ({ docId: d.id, id: d.id, ...d.data() })) : []),
      ...(surchargesSnap ? surchargesSnap.docs.map((d) => ({ docId: d.id, id: d.id, ...d.data() })) : []),
      ...(nonCustSnap
        ? nonCustSnap.docs.map((d) => ({
            docId: d.id,
            id: d.id,
            ...d.data(),
            partnerCommissionModel: 'No Franchisee Commission',
          }))
        : []),
    ];

    const franchiseesMap = new Map<string, any>();
    const franchiseeStateMap = new Map<string, string>();

    if (franSnap) {
      for (const doc of franSnap.docs) {
        const fData = doc.data() || {};
        let territoryState = '';
        if (Array.isArray(fData.territoryJson) && fData.territoryJson.length > 0) {
          territoryState = normalizeState(fData.territoryJson[0].state);
        } else if (typeof fData.territoryRaw === 'string') {
          territoryState = normalizeState(fData.territoryRaw);
        } else if (fData.state) {
          territoryState = normalizeState(fData.state);
        }

        const rawRate = Number(fData.commissionRate || 70);
        const commissionRate = rawRate > 1 ? rawRate : rawRate * 100;

        const fObj = {
          id: doc.id,
          ...fData,
          docId: doc.id,
          name: fData.name || doc.id,
          state: territoryState || 'NSW',
          commissionRate,
        };

        franchiseesMap.set(doc.id.toLowerCase(), fObj);
        if (fData.internalId) franchiseesMap.set(String(fData.internalId).trim().toLowerCase(), fObj);
        if (fData.id) franchiseesMap.set(String(fData.id).trim().toLowerCase(), fObj);
        if (fData.prospectPlusId) franchiseesMap.set(String(fData.prospectPlusId).trim().toLowerCase(), fObj);
        if (fData.name) {
          franchiseesMap.set(String(fData.name).trim().toLowerCase(), fObj);
          const clean = String(fData.name).replace(/^mailplus\s+/i, '').trim().toLowerCase();
          if (clean) franchiseesMap.set(clean, fObj);
        }

        if (fObj.state) {
          franchiseeStateMap.set(doc.id, fObj.state);
          if (fData.name) franchiseeStateMap.set(String(fData.name).trim().toLowerCase(), fObj.state);
        }
      }
    }

    const companiesMap = new Map<string, any>();
    if (compSnap) {
      for (const cDoc of compSnap.docs) {
        const cData = cDoc.data() || {};
        const cObj = { id: cDoc.id, ...cData };
        companiesMap.set(cDoc.id, cObj);
        if (cData.internalid) companiesMap.set(String(cData.internalid).trim(), cObj);
        if (cData.internalId) companiesMap.set(String(cData.internalId).trim(), cObj);
        if (cData.customerEntityId) companiesMap.set(String(cData.customerEntityId).trim(), cObj);
        if (cData.entityId) companiesMap.set(String(cData.entityId).trim(), cObj);
        if (cData.companyName) companiesMap.set(String(cData.companyName).trim().toLowerCase(), cObj);
      }
    }

    const result: MasterLookups = {
      companiesMap,
      franchiseesMap,
      franchiseeStateMap,
      servicesCatalog,
    };
    cachedMasterLookups = { value: result, timestamp: Date.now() };
    return result;
  })();

  inFlightMasterLookups = promise;
  try {
    return await promise;
  } finally {
    inFlightMasterLookups = null;
  }
}

export async function getCachedFranchiseeBills(
  db: Firestore,
  forceRefresh = false
): Promise<RawFranchiseeBillData[]> {
  if (
    !forceRefresh &&
    cachedBills &&
    Date.now() - cachedBills.timestamp < DATA_CACHE_TTL_MS
  ) {
    return cachedBills.value;
  }

  if (!forceRefresh && inFlightBills) {
    return inFlightBills;
  }

  const promise = (async (): Promise<RawFranchiseeBillData[]> => {
    const billsSnap = await db
      .collection('franchisee_bills')
      .select(...BILL_FIELDS)
      .get()
      .catch(() => null);

    const rawBills: RawFranchiseeBillData[] = [];
    if (billsSnap) {
      for (const doc of billsSnap.docs) {
        const data = doc.data() as any;
        if (data && data.status !== 'Voided') {
          rawBills.push({
            id: doc.id,
            ...data,
          });
        }
      }
    }

    cachedBills = { value: rawBills, timestamp: Date.now() };
    return rawBills;
  })();

  inFlightBills = promise;
  try {
    return await promise;
  } finally {
    inFlightBills = null;
  }
}

function mapInvoiceDoc(
  doc: QueryDocumentSnapshot,
  lookups: MasterLookups
): RawInvoiceData | null {
  if (doc.ref.path.startsWith('leads/')) return null;
  const data = doc.data() as any;
  if (!data) return null;

  const { companiesMap, franchiseesMap } = lookups;

  const pathParts = doc.ref.path.split('/');
  let parentCompanyId = '';
  const compIdx = pathParts.indexOf('companies');
  if (compIdx !== -1 && pathParts.length > compIdx + 1) {
    parentCompanyId = pathParts[compIdx + 1];
  }
  if (!parentCompanyId) {
    parentCompanyId = String(
      data.companyId || data.customerId || doc.ref.parent?.parent?.id || ''
    ).trim();
  }

  const comp =
    companiesMap.get(parentCompanyId) ||
    companiesMap.get(String(data.customerId || '').trim()) ||
    companiesMap.get(String(data.companyId || '').trim()) ||
    (data.companyName ? companiesMap.get(String(data.companyName).trim().toLowerCase()) : null) ||
    {};

  const rawFranId = String(
    comp.franchiseeId ||
    comp.franchisee_id ||
    comp.franchiseeInternalId ||
    comp.franchisee ||
    data.franchiseeId ||
    ''
  ).trim();

  const rawFranName = String(
    comp.franchiseeName ||
    (typeof comp.franchisee === 'string' && isNaN(Number(comp.franchisee)) ? comp.franchisee : '') ||
    comp.assignedFranchisee ||
    data.franchiseeName ||
    ''
  ).trim();

  let matchedFran: any = null;
  if (rawFranId) {
    matchedFran = franchiseesMap.get(rawFranId.toLowerCase()) || null;
    if (!matchedFran) {
      const clean = rawFranId.replace(/^mailplus\s+/i, '').trim().toLowerCase();
      matchedFran = franchiseesMap.get(clean) || null;
    }
  }
  if (!matchedFran && rawFranName) {
    matchedFran = franchiseesMap.get(rawFranName.toLowerCase()) || null;
    if (!matchedFran) {
      const clean = rawFranName.replace(/^mailplus\s+/i, '').trim().toLowerCase();
      matchedFran = franchiseesMap.get(clean) || null;
    }
  }

  let finalFranName = 'MailPlus National';
  if (matchedFran?.name) {
    finalFranName = matchedFran.name;
  } else if (rawFranName && !rawFranName.toUpperCase().includes('UNASSIGNED')) {
    finalFranName = rawFranName.startsWith('MailPlus') ? rawFranName : `MailPlus ${rawFranName}`;
  } else if (rawFranId) {
    finalFranName = `Franchisee #${rawFranId}`;
  }

  const finalFranId = matchedFran?.id || matchedFran?.internalId || rawFranId || 'unassigned';

  let resolvedState = '';
  if (matchedFran?.state) {
    resolvedState = matchedFran.state;
  } else if (
    matchedFran?.territoryJson &&
    Array.isArray(matchedFran.territoryJson) &&
    matchedFran.territoryJson.length > 0
  ) {
    resolvedState = matchedFran.territoryJson[0].state;
  } else if (matchedFran?.territoryRaw) {
    resolvedState = matchedFran.territoryRaw;
  }
  if (!resolvedState) {
    resolvedState =
      comp.state ||
      comp.billingAddress?.state ||
      comp.address?.state ||
      data.billingAddress?.state ||
      data.companyAddress?.state ||
      data.state ||
      '';
  }
  const finalState = normalizeState(resolvedState);

  const finalCustomerName =
    comp.companyName ||
    comp.name ||
    comp.company ||
    data.companyName ||
    data.customerName ||
    data.billingAddress?.companyName ||
    (parentCompanyId ? `Customer #${parentCompanyId}` : 'Valued Customer');

  const commRate = matchedFran?.commissionRate || comp.commissionRate || 70;
  const partnerChannel = resolveCustomerPartnerChannel(comp, {
    ...data,
    companyId: data.companyId || parentCompanyId,
  });
  const companyStatus =
    String(comp.status || comp.customerStatus || comp.stage || '').trim() || undefined;
  const rawCompStatus = String(comp.status || comp.customerStatus || '').trim();
  const isAlreadyLost =
    rawCompStatus.toLowerCase() === 'lost' ||
    rawCompStatus.toLowerCase() === 'lost customer';
  const hasScheduledCancellation =
    !isAlreadyLost &&
    Boolean(
      comp.cancellationRequested === true ||
      rawCompStatus === 'Cancellation Requested' ||
      rawCompStatus === 'Cancellation Pending'
    );
  const rawCancellationDate =
    String(
      comp.trueServiceCancellationDate ||
      comp.cancellationDate ||
      comp.cancellationdate ||
      ''
    ).trim() || undefined;
  const scheduledCancellationDate = hasScheduledCancellation
    ? rawCancellationDate
    : undefined;
  const cancellationDate = isAlreadyLost
    ? rawCancellationDate
    : undefined;

  return {
    id: doc.id,
    invoiceDocumentID: data.invoiceDocumentID ? String(data.invoiceDocumentID).trim() : undefined,
    documentId: String(data.invoiceDocumentID || data.documentId || '').trim(),
    invoiceDate: data.invoiceDate || data.rawInvoiceDate || data.createdAt || '',
    invoiceTotal: data.invoiceTotal,
    subtotalExGst: data.subtotalExGst,
    subtotal: data.subtotal,
    gstTotal: data.gstTotal,
    gst: data.gst,
    totalIncGst: data.totalIncGst,
    invoiceType: data.invoiceType || data.type,
    invoiceStatus: data.invoiceStatus || data.status,
    status: data.status,
    customerId: parentCompanyId || data.customerId || '',
    companyId: parentCompanyId || data.companyId || '',
    customerEntityId: String(comp.customerEntityId || comp.entityId || data.customerEntityId || '').trim() || undefined,
    companyDocumentId: String(comp.id || parentCompanyId || data.companyId || '').trim() || undefined,
    customerName: finalCustomerName,
    companyName: finalCustomerName,
    franchiseeId: finalFranId,
    franchiseeName: finalFranName,
    billingAddress: data.billingAddress,
    companyAddress: data.companyAddress,
    state: finalState,
    linkedBillId: data.linkedBillId,
    linkedBillSubtotalExGst: data.linkedBillSubtotalExGst,
    linkedBillTotalIncGst: data.linkedBillTotalIncGst,
    franchisorRetainedExGst: data.franchisorRetainedExGst,
    commissionRate: commRate,
    partnerChannel,
    companyStatus,
    hasScheduledCancellation,
    scheduledCancellationDate,
    cancellationDate,
    items: data.items,
    creditMemos: Array.isArray(data.creditMemos) ? data.creditMemos : undefined,
    creditAmountTotalExGst: data.creditAmountTotalExGst,
    creditAmountTotalIncGst: data.creditAmountTotalIncGst,
    netInvoiceTotalIncGst: data.netInvoiceTotalIncGst,
    amountRemaining: data.amountRemaining,
    accountingPaid: data.accountingPaid,
  } as RawInvoiceData;
}

async function getCachedInvoicesForSingleMonth(
  db: Firestore,
  month: string,
  lookups: MasterLookups,
  forceRefresh = false
): Promise<RawInvoiceData[]> {
  const existing = monthInvoicesCache.get(month);
  if (!forceRefresh && existing && Date.now() - existing.timestamp < DATA_CACHE_TTL_MS) {
    return existing.value;
  }

  const inFlight = inFlightMonthInvoices.get(month);
  if (!forceRefresh && inFlight) {
    return inFlight;
  }

  const promise = (async (): Promise<RawInvoiceData[]> => {
    const snap: QuerySnapshot | null = await db
      .collectionGroup('invoices')
      .where('invoiceDate', '>=', `${month}-01`)
      .where('invoiceDate', '<=', `${month}-31`)
      .select(...INVOICE_FIELDS)
      .get()
      .catch((err) => {
        console.warn(`Month query for ${month} failed:`, err);
        return null;
      });

    const invoices: RawInvoiceData[] = [];
    if (snap && !snap.empty) {
      const seenPaths = new Set<string>();
      for (const doc of snap.docs) {
        if (seenPaths.has(doc.ref.path)) continue;
        seenPaths.add(doc.ref.path);
        const mapped = mapInvoiceDoc(doc, lookups);
        if (mapped) invoices.push(mapped);
      }
    }

    monthInvoicesCache.set(month, { value: invoices, timestamp: Date.now() });
    return invoices;
  })();

  inFlightMonthInvoices.set(month, promise);
  try {
    return await promise;
  } finally {
    inFlightMonthInvoices.delete(month);
  }
}

export async function getCachedInvoicesForMonths(
  db: Firestore,
  months: string[],
  lookups: MasterLookups,
  forceRefresh = false
): Promise<RawInvoiceData[]> {
  const uniqueMonths = Array.from(new Set(months.filter(Boolean)));
  const perMonthLists = await Promise.all(
    uniqueMonths.map((m) => getCachedInvoicesForSingleMonth(db, m, lookups, forceRefresh))
  );

  if (perMonthLists.length === 1) {
    return perMonthLists[0];
  }

  const merged: RawInvoiceData[] = [];
  const seenIds = new Set<string>();
  for (const list of perMonthLists) {
    for (const inv of list) {
      const dedupeKey = `${inv.companyId || ''}:${inv.id}`;
      if (seenIds.has(dedupeKey)) continue;
      seenIds.add(dedupeKey);
      merged.push(inv);
    }
  }
  return merged;
}

function enumerateMonthRange(minMonth: string, maxMonth: string): string[] {
  const result: string[] = [];
  let cursor = minMonth;
  let guard = 0;
  while (cursor <= maxMonth && guard < 36) {
    result.push(cursor);
    cursor = getOffsetMonth(cursor, 1);
    guard++;
  }
  return result;
}

/**
 * Fetches master lookups, franchisee bills, and all uncached invoice months in parallel
 * using a single Firestore date-range query for uncached months, eliminating the
 * sequential lookups -> invoices waterfall and N-month query fanout.
 */
export async function loadFinancialReportData(
  db: Firestore,
  months: string[],
  forceRefresh = false
): Promise<{
  lookups: MasterLookups;
  rawBills: RawFranchiseeBillData[];
  rawInvoices: RawInvoiceData[];
}> {
  const uniqueMonths = Array.from(new Set(months.filter((m) => /^\d{4}-\d{2}$/.test(m)))).sort();
  const now = Date.now();

  const uncachedMonths = uniqueMonths.filter((m) => {
    if (forceRefresh) return true;
    const existing = monthInvoicesCache.get(m);
    return !existing || now - existing.timestamp >= DATA_CACHE_TTL_MS;
  });

  // Start lookups + bills + raw uncached invoice range query concurrently
  const lookupsPromise = getCachedMasterLookups(db, forceRefresh);
  const billsPromise = getCachedFranchiseeBills(db, forceRefresh);

  let rangeSnapPromise: Promise<QuerySnapshot | null> = Promise.resolve(null);
  let rangeMonthsToCache: string[] = [];

  if (uncachedMonths.length === 1) {
    const m = uncachedMonths[0];
    rangeMonthsToCache = [m];
    rangeSnapPromise = db
      .collectionGroup('invoices')
      .where('invoiceDate', '>=', `${m}-01`)
      .where('invoiceDate', '<=', `${m}-31`)
      .select(...INVOICE_FIELDS)
      .get()
      .catch((err) => {
        console.warn(`Month query for ${m} failed:`, err);
        return null;
      });
  } else if (uncachedMonths.length >= 2) {
    const minMonth = uncachedMonths[0];
    const maxMonth = uncachedMonths[uncachedMonths.length - 1];
    rangeMonthsToCache = enumerateMonthRange(minMonth, maxMonth);
    rangeSnapPromise = db
      .collectionGroup('invoices')
      .where('invoiceDate', '>=', `${minMonth}-01`)
      .where('invoiceDate', '<=', `${maxMonth}-31`)
      .select(...INVOICE_FIELDS)
      .get()
      .catch((err) => {
        console.warn(`Range query for ${minMonth}..${maxMonth} failed:`, err);
        return null;
      });
  }

  const [lookups, rawBills, rangeSnap] = await Promise.all([
    lookupsPromise,
    billsPromise,
    rangeSnapPromise,
  ]);

  if (rangeMonthsToCache.length > 0) {
    const buckets = new Map<string, RawInvoiceData[]>();
    for (const m of rangeMonthsToCache) {
      buckets.set(m, []);
    }

    if (rangeSnap && !rangeSnap.empty) {
      const seenPaths = new Set<string>();
      for (const doc of rangeSnap.docs) {
        if (seenPaths.has(doc.ref.path)) continue;
        seenPaths.add(doc.ref.path);
        const mapped = mapInvoiceDoc(doc, lookups);
        if (!mapped) continue;
        const m = extractBillingMonth(mapped.invoiceDate);
        if (m && buckets.has(m)) {
          buckets.get(m)!.push(mapped);
        }
      }
    }

    const cacheTs = Date.now();
    for (const [m, list] of buckets.entries()) {
      monthInvoicesCache.set(m, { value: list, timestamp: cacheTs });
    }
  }

  // Assemble all requested months from cache
  const merged: RawInvoiceData[] = [];
  const seenIds = new Set<string>();
  for (const m of uniqueMonths) {
    const list = monthInvoicesCache.get(m)?.value || [];
    for (const inv of list) {
      const dedupeKey = `${inv.companyId || ''}:${inv.id}`;
      if (seenIds.has(dedupeKey)) continue;
      seenIds.add(dedupeKey);
      merged.push(inv);
    }
  }

  return { lookups, rawBills, rawInvoices: merged };
}

const CREDIT_MEMO_FIELDS = [
  'id',
  'creditMemoInternalId',
  'creditMemoNumber',
  'creditDate',
  'creditMonth',
  'invoiceInternalId',
  'invoiceDocumentNumber',
  'linkedInvoiceId',
  'linkedCompanyId',
  'customerInternalId',
  'companyName',
  'franchiseeId',
  'franchiseeName',
  'amountExGst',
  'gstAmount',
  'amountIncGst',
  'creditType',
  'lines',
  'linkedBillCreditIds',
  'source',
] as const;

export async function loadCreditMemosForMonths(
  db: Firestore,
  months: string[],
  lookups: MasterLookups,
  forceRefresh = false
): Promise<RawCreditMemoData[]> {
  const uniqueMonths = Array.from(new Set(months.filter((m) => /^\d{4}-\d{2}$/.test(m)))).sort();
  if (uniqueMonths.length === 0) return [];

  const now = Date.now();
  const uncachedMonths = uniqueMonths.filter((m) => {
    if (forceRefresh) return true;
    const existing = monthCreditMemosCache.get(m);
    return !existing || now - existing.timestamp >= DATA_CACHE_TTL_MS;
  });

  if (uncachedMonths.length > 0) {
    const minMonth = uncachedMonths[0];
    const maxMonth = uncachedMonths[uncachedMonths.length - 1];
    const rangeMonths =
      uncachedMonths.length === 1 ? [minMonth] : enumerateMonthRange(minMonth, maxMonth);

    const [byDateSnap, byMonthSnaps] = await Promise.all([
      db
        .collection('customer_credit_memos')
        .where('creditDate', '>=', `${minMonth}-01`)
        .where('creditDate', '<=', `${maxMonth}-31\uf8ff`)
        .select(...CREDIT_MEMO_FIELDS)
        .get()
        .catch((err) => {
          console.warn(`Credit memo creditDate query for ${minMonth}..${maxMonth} failed:`, err);
          return null;
        }),
      Promise.all(
        Array.from({ length: Math.ceil(rangeMonths.length / 10) }, (_, idx) =>
          rangeMonths.slice(idx * 10, (idx + 1) * 10)
        ).map((chunk) =>
          db
            .collection('customer_credit_memos')
            .where('creditMonth', 'in', chunk)
            .select(...CREDIT_MEMO_FIELDS)
            .get()
            .catch(() => null)
        )
      ),
    ]);

    const buckets = new Map<string, RawCreditMemoData[]>();
    for (const m of rangeMonths) {
      buckets.set(m, []);
    }

    const seenDocIds = new Set<string>();
    const allSnaps: Array<QuerySnapshot | null> = [byDateSnap, ...byMonthSnaps];
    for (const snap of allSnaps) {
      if (!snap || snap.empty) continue;
      for (const doc of snap.docs) {
        if (seenDocIds.has(doc.id)) continue;
        seenDocIds.add(doc.id);
        const data = doc.data() || {};
        const compId = String(data.linkedCompanyId || '').trim();
        const comp = compId ? lookups.companiesMap.get(compId) || {} : {};
        const rawFranId = String(
          data.franchiseeId || comp.franchiseeId || comp.franchisee_id || ''
        ).trim();
        const matchedFran = rawFranId ? lookups.franchiseesMap.get(rawFranId) : undefined;
        const finalFranId = matchedFran?.id || rawFranId;
        const finalFranName =
          matchedFran?.name ||
          String(data.franchiseeName || comp.franchiseeName || comp.franchisee || '').trim() ||
          'MailPlus';
        const finalState = normalizeState(
          comp.state ||
          (finalFranId ? lookups.franchiseeStateMap.get(finalFranId) : undefined) ||
          (finalFranName ? lookups.franchiseeStateMap.get(finalFranName.toLowerCase()) : undefined)
        );
        const rawCompStatus = String(comp.status || comp.customerStatus || '').trim();
        const isAlreadyLost =
          rawCompStatus.toLowerCase() === 'lost' ||
          rawCompStatus.toLowerCase() === 'lost customer';
        const hasScheduledCancellation =
          !isAlreadyLost &&
          Boolean(
            comp.cancellationRequested === true ||
            rawCompStatus === 'Cancellation Requested' ||
            rawCompStatus === 'Cancellation Pending'
          );

        const mapped: RawCreditMemoData = {
          id: doc.id,
          creditMemoInternalId: data.creditMemoInternalId ? String(data.creditMemoInternalId) : undefined,
          creditMemoNumber: String(data.creditMemoNumber || doc.id).trim(),
          creditDate: String(data.creditDate || '').trim(),
          creditMonth: String(data.creditMonth || '').trim() || undefined,
          invoiceInternalId: data.invoiceInternalId ? String(data.invoiceInternalId) : undefined,
          invoiceDocumentNumber: data.invoiceDocumentNumber ? String(data.invoiceDocumentNumber).trim() : undefined,
          linkedInvoiceId: data.linkedInvoiceId ? String(data.linkedInvoiceId).trim() : undefined,
          linkedCompanyId: compId || undefined,
          customerInternalId: data.customerInternalId ? String(data.customerInternalId) : undefined,
          companyName: String(data.companyName || comp.companyName || comp.name || '').trim() || undefined,
          franchiseeId: finalFranId || undefined,
          franchiseeName: finalFranName,
          state: finalState,
          partnerChannel: resolveCustomerPartnerChannel(comp, data),
          companyStatus: String(comp.status || comp.customerStatus || comp.stage || '').trim() || undefined,
          hasScheduledCancellation,
          commissionRate: matchedFran?.commissionRate || comp.commissionRate || 70,
          amountExGst: Number(data.amountExGst || 0),
          gstAmount: Number(data.gstAmount || 0),
          amountIncGst: Number(data.amountIncGst || 0),
          creditType: data.creditType ? String(data.creditType) : undefined,
          lines: Array.isArray(data.lines) ? data.lines : undefined,
          linkedBillCreditIds: Array.isArray(data.linkedBillCreditIds) ? data.linkedBillCreditIds : undefined,
          source: data.source ? String(data.source) : undefined,
        };

        const m =
          (mapped.creditMonth && /^\d{4}-\d{2}$/.test(mapped.creditMonth)
            ? mapped.creditMonth
            : '') || extractBillingMonth(mapped.creditDate);
        if (m && buckets.has(m)) {
          buckets.get(m)!.push(mapped);
        }
      }
    }

    const cacheTs = Date.now();
    for (const [m, list] of buckets.entries()) {
      monthCreditMemosCache.set(m, { value: list, timestamp: cacheTs });
    }
  }

  const merged: RawCreditMemoData[] = [];
  const seenIds = new Set<string>();
  for (const m of uniqueMonths) {
    const list = monthCreditMemosCache.get(m)?.value || [];
    for (const cm of list) {
      if (seenIds.has(cm.id)) continue;
      seenIds.add(cm.id);
      merged.push(cm);
    }
  }
  return merged;
}

const monthManualJournalsCache = new Map<string, CacheEntry<ManualJournalEntry[]>>();

export function invalidateManualJournalCache(months?: string[]) {
  if (!months || months.length === 0) {
    monthManualJournalsCache.clear();
    return;
  }
  for (const m of months) {
    monthManualJournalsCache.delete(m);
  }
}

export async function loadManualJournalsForMonths(
  db: Firestore,
  months: string[],
  forceRefresh = false
): Promise<ManualJournalEntry[]> {
  const uniqueMonths = Array.from(new Set(months.filter((m) => /^\d{4}-\d{2}$/.test(m)))).sort();
  if (uniqueMonths.length === 0) return [];

  const now = Date.now();
  const uncachedMonths = uniqueMonths.filter((m) => {
    if (forceRefresh) return true;
    const existing = monthManualJournalsCache.get(m);
    return !existing || now - existing.timestamp >= DATA_CACHE_TTL_MS;
  });

  if (uncachedMonths.length > 0) {
    const minMonth = uncachedMonths[0];
    const maxMonth = uncachedMonths[uncachedMonths.length - 1];
    const rangeMonths =
      uncachedMonths.length === 1 ? [minMonth] : enumerateMonthRange(minMonth, maxMonth);

    const [byDateSnap, byMonthSnaps] = await Promise.all([
      db
        .collection('manual_journal_entries')
        .where('entryDate', '>=', `${minMonth}-01`)
        .where('entryDate', '<=', `${maxMonth}-31\uf8ff`)
        .get()
        .catch((err) => {
          console.warn(`Manual journal entryDate query for ${minMonth}..${maxMonth} failed:`, err);
          return null;
        }),
      Promise.all(
        Array.from({ length: Math.ceil(rangeMonths.length / 10) }, (_, idx) =>
          rangeMonths.slice(idx * 10, (idx + 1) * 10)
        ).map((chunk) =>
          db
            .collection('manual_journal_entries')
            .where('entryMonth', 'in', chunk)
            .get()
            .catch(() => null)
        )
      ),
    ]);

    const buckets = new Map<string, ManualJournalEntry[]>();
    for (const m of rangeMonths) {
      buckets.set(m, []);
    }

    const seenDocIds = new Set<string>();
    const allSnaps: Array<QuerySnapshot | null> = [byDateSnap, ...byMonthSnaps];
    for (const snap of allSnaps) {
      if (!snap || snap.empty) continue;
      for (const doc of snap.docs) {
        if (seenDocIds.has(doc.id)) continue;
        seenDocIds.add(doc.id);
        const data = doc.data() || {};
        const entryDate = String(data.entryDate || '').trim();
        const entryMonth =
          (data.entryMonth && /^\d{4}-\d{2}$/.test(String(data.entryMonth))
            ? String(data.entryMonth)
            : '') || extractBillingMonth(entryDate);

        const mapped: ManualJournalEntry = {
          id: doc.id,
          internalId: String(data.internalId || doc.id),
          documentNumber: String(data.documentNumber || doc.id),
          entryDate,
          entryMonth,
          status: String(data.status || 'Posted'),
          headerMemo: String(data.headerMemo || ''),
          journalMapping: data.journalMapping ? String(data.journalMapping) : undefined,
          totalDebit: Number(data.totalDebit || 0),
          totalCredit: Number(data.totalCredit || 0),
          netImpact: Number(data.netImpact ?? Number(data.totalCredit || 0) - Number(data.totalDebit || 0)),
          lineCount: Number(data.lineCount ?? (Array.isArray(data.lines) ? data.lines.length : 0)),
          lines: Array.isArray(data.lines) ? data.lines : [],
          hiddenFromFranchisees: true,
          source: 'csv_journal_import',
          importedBy: data.importedBy ? String(data.importedBy) : undefined,
          createdAt: String(data.createdAt || ''),
          updatedAt: String(data.updatedAt || ''),
        };

        if (entryMonth && buckets.has(entryMonth)) {
          buckets.get(entryMonth)!.push(mapped);
        }
      }
    }

    const cacheTs = Date.now();
    for (const [m, list] of buckets.entries()) {
      monthManualJournalsCache.set(m, { value: list, timestamp: cacheTs });
    }
  }

  const merged: ManualJournalEntry[] = [];
  const seenIds = new Set<string>();
  for (const m of uniqueMonths) {
    const list = monthManualJournalsCache.get(m)?.value || [];
    for (const j of list) {
      if (seenIds.has(j.id)) continue;
      seenIds.add(j.id);
      merged.push(j);
    }
  }
  return merged;
}
