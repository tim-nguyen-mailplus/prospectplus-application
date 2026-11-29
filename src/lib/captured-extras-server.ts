import type { Firestore } from 'firebase-admin/firestore';
import {
  STANDARD_NETSUITE_SERVICES,
  ServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import {
  deriveBillingMonthSydney,
  normalizeServiceDocToCatalogItem,
  resolveCapturedExtraPricing,
} from '@/lib/captured-extras';
import { findLeadByIdOrInternalId } from '@/lib/lead-lookup';
import type { CapturedExtra, CapturedExtraActor, CapturedExtraStatus } from '@/lib/types';

export const CAPTURED_EXTRAS_COLLECTION = 'captured_extras';

/**
 * Loads active service & extra catalog items from Firestore `services` collection,
 * merged with STANDARD_NETSUITE_SERVICES as fallback.
 */
export async function loadActiveExtraCatalog(db: Firestore): Promise<ServiceCatalogItem[]> {
  try {
    const snap = await db.collection('services').get();
    if (snap.empty) {
      return STANDARD_NETSUITE_SERVICES;
    }

    const fromDb: ServiceCatalogItem[] = [];
    for (const doc of snap.docs) {
      const normalized = normalizeServiceDocToCatalogItem(doc.id, doc.data());
      if (normalized) {
        fromDb.push(normalized);
      }
    }

    if (fromDb.length === 0) {
      return STANDARD_NETSUITE_SERVICES;
    }

    // Include any STANDARD_NETSUITE_SERVICES not already represented by itemId/code
    const seenIds = new Set(fromDb.map((i) => String(i.netsuiteItemId || i.itemId).trim()));
    const seenCodes = new Set(fromDb.map((i) => String(i.code).trim().toLowerCase()));

    const merged = [...fromDb];
    for (const std of STANDARD_NETSUITE_SERVICES) {
      const id = String(std.netsuiteItemId || std.itemId).trim();
      const code = String(std.code || '').trim().toLowerCase();
      if (!seenIds.has(id) && !seenCodes.has(code)) {
        merged.push(std);
      }
    }

    return merged;
  } catch (err) {
    console.warn('[captured-extras-server] Failed to load Firestore services, using standard catalog:', err);
    return STANDARD_NETSUITE_SERVICES;
  }
}

export interface IncomingExtraCaptureItem {
  companyId?: string;
  itemId?: string;
  itemCode?: string;
  itemName?: string;
  name?: string;
  qty?: number | string;
  rate?: number | string | null;
  isFixedRate?: boolean;
  serviceDate?: string;
  billingMonth?: string;
  notes?: string;
  itemDetails?: string;
  externalCaptureId?: string;
  idempotencyKey?: string;
  capturedBy?: CapturedExtraActor;
}

export interface CaptureExtrasResult {
  createdCount: number;
  reusedCount: number;
  extras: CapturedExtra[];
}

/**
 * Validates, resolves company + catalog fixed-rate pricing, enforces idempotency,
 * and persists one or more captured extras into `captured_extras`.
 */
export async function captureExtrasBatch(
  db: Firestore,
  items: IncomingExtraCaptureItem[],
  defaults: {
    companyId?: string;
    serviceDate?: string;
    billingMonth?: string;
    capturedBy?: CapturedExtraActor;
  } = {}
): Promise<CaptureExtrasResult> {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('At least one extra item must be provided.');
  }
  if (items.length > 100) {
    throw new Error('Maximum 100 extra items per request.');
  }

  const catalog = await loadActiveExtraCatalog(db);
  const companyCache = new Map<string, Awaited<ReturnType<typeof findLeadByIdOrInternalId>>>();
  const nowIso = new Date().toISOString();

  const createdOrReused: CapturedExtra[] = [];
  let createdCount = 0;
  let reusedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object') {
      throw new Error(`Item at index ${i} must be an object.`);
    }

    const rawCompanyId = String(raw.companyId || defaults.companyId || '').trim();
    if (!rawCompanyId) {
      throw new Error(`Item at index ${i} is missing required "companyId".`);
    }

    const hasItemRef = Boolean(raw.itemId || raw.itemCode || raw.itemName || raw.name);
    if (!hasItemRef) {
      throw new Error(`Item at index ${i} must specify "itemId", "itemCode", or "itemName".`);
    }

    let lookup = companyCache.get(rawCompanyId);
    if (lookup === undefined) {
      lookup = await findLeadByIdOrInternalId(rawCompanyId);
      companyCache.set(rawCompanyId, lookup);
    }
    if (!lookup) {
      throw new Error(`Company or Lead not found for companyId "${rawCompanyId}".`);
    }

    const { lead, leadId, collectionName } = lookup;
    const leadAny = lead as Record<string, any>;
    const externalCaptureId = String(raw.externalCaptureId || raw.idempotencyKey || '').trim() || undefined;

    // Idempotency check: return existing non-cancelled record if same companyId + externalCaptureId
    if (externalCaptureId) {
      const existingSnap = await db
        .collection(CAPTURED_EXTRAS_COLLECTION)
        .where('companyId', '==', leadId)
        .where('externalCaptureId', '==', externalCaptureId)
        .limit(5)
        .get();

      const activeExisting = existingSnap.docs.find(
        (d) => d.data()?.status !== 'cancelled'
      );
      if (activeExisting) {
        createdOrReused.push({ id: activeExisting.id, ...(activeExisting.data() as Omit<CapturedExtra, 'id'>) });
        reusedCount++;
        continue;
      }
    }

    const { serviceDate, billingMonth } = deriveBillingMonthSydney(
      raw.serviceDate || defaults.serviceDate,
      raw.billingMonth || defaults.billingMonth
    );

    const pricing = resolveCapturedExtraPricing(
      {
        itemId: raw.itemId,
        itemCode: raw.itemCode,
        itemName: raw.itemName,
        name: raw.name,
        qty: raw.qty,
        rate: raw.rate,
        isFixedRate: raw.isFixedRate,
      },
      catalog
    );

    const capturedBy: CapturedExtraActor | undefined =
      raw.capturedBy || defaults.capturedBy
        ? {
            ...(defaults.capturedBy || {}),
            ...(raw.capturedBy || {}),
          }
        : undefined;

    const docRef = db.collection(CAPTURED_EXTRAS_COLLECTION).doc();
    const record: CapturedExtra = {
      id: docRef.id,
      companyId: leadId,
      collectionName,
      companyName: String(lead.companyName || leadAny.name || 'Unknown Customer').trim(),
      ...(leadAny.netsuiteId ? { netsuiteId: String(leadAny.netsuiteId) } : {}),
      ...(lead.prospectPlusId ? { prospectPlusId: String(lead.prospectPlusId) } : {}),
      franchisee: String(lead.franchisee || capturedBy?.franchisee || 'Unassigned').trim(),
      billingMonth,
      serviceDate,
      itemId: pricing.itemId,
      itemCode: pricing.itemCode,
      itemName: pricing.itemName,
      itemType: 'extra',
      isFixedRate: pricing.isFixedRate,
      qty: pricing.qty,
      rate: pricing.rate,
      amount: pricing.amount,
      gstApplicable: pricing.gstApplicable,
      ...(raw.notes || raw.itemDetails
        ? { notes: String(raw.notes || raw.itemDetails).trim() }
        : {}),
      ...(capturedBy ? { capturedBy } : {}),
      ...(externalCaptureId ? { externalCaptureId } : {}),
      ...(pricing.rateOverriddenToFixed ? { rateOverriddenToFixed: true } : {}),
      ...(pricing.passedRate !== undefined ? { passedRate: pricing.passedRate } : {}),
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await docRef.set(record);
    createdOrReused.push(record);
    createdCount++;
  }

  return {
    createdCount,
    reusedCount,
    extras: createdOrReused,
  };
}

/**
 * Queries `captured_extras` with optional filters without requiring composite Firestore indexes.
 */
export async function queryCapturedExtras(
  db: Firestore,
  filters: {
    companyId?: string;
    franchisee?: string;
    billingMonth?: string;
    status?: CapturedExtraStatus | 'all';
  }
): Promise<CapturedExtra[]> {
  let resolvedCompanyId = filters.companyId?.trim();
  if (resolvedCompanyId) {
    const lookup = await findLeadByIdOrInternalId(resolvedCompanyId);
    if (lookup) {
      resolvedCompanyId = lookup.leadId;
    }
  }

  let query: FirebaseFirestore.Query = db.collection(CAPTURED_EXTRAS_COLLECTION);
  if (resolvedCompanyId) {
    query = query.where('companyId', '==', resolvedCompanyId);
  } else if (filters.billingMonth) {
    query = query.where('billingMonth', '==', filters.billingMonth.trim());
  } else if (filters.status && filters.status !== 'all') {
    query = query.where('status', '==', filters.status);
  }

  const snap = await query.get();
  let results: CapturedExtra[] = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<CapturedExtra, 'id'>),
  }));

  if (filters.billingMonth) {
    const bm = filters.billingMonth.trim();
    results = results.filter((r) => r.billingMonth === bm);
  }
  if (filters.status && filters.status !== 'all') {
    results = results.filter((r) => r.status === filters.status);
  }
  if (filters.franchisee) {
    const fr = filters.franchisee.trim().toLowerCase();
    results = results.filter((r) => String(r.franchisee || '').toLowerCase() === fr);
  }

  results.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return results;
}

/**
 * Collects capturedExtraIds from top-level payload or line items and marks
 * any still-pending `captured_extras` documents as `status: 'invoiced'`.
 */
export async function markCapturedExtrasAsInvoiced(
  db: Firestore,
  params: {
    capturedExtraIds?: unknown;
    items?: Array<{ capturedExtraIds?: unknown }>;
    invoiceId: string;
  }
): Promise<number> {
  const idSet = new Set<string>();
  if (Array.isArray(params.capturedExtraIds)) {
    for (const id of params.capturedExtraIds) {
      if (typeof id === 'string' && id.trim()) idSet.add(id.trim());
    }
  }
  if (Array.isArray(params.items)) {
    for (const item of params.items) {
      if (item && Array.isArray(item.capturedExtraIds)) {
        for (const id of item.capturedExtraIds) {
          if (typeof id === 'string' && id.trim()) idSet.add(id.trim());
        }
      }
    }
  }

  if (idSet.size === 0) return 0;

  const nowIso = new Date().toISOString();
  const ids = Array.from(idSet);
  let updatedCount = 0;

  // Process in chunks of 400 to respect Firestore batch limit (500)
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const refs = chunk.map((id) => db.collection(CAPTURED_EXTRAS_COLLECTION).doc(id));
    const snaps = await db.getAll(...refs);
    const batch = db.batch();
    let batchHasWrites = false;

    for (const snap of snaps) {
      if (!snap.exists) continue;
      const data = snap.data();
      if (data?.status === 'pending') {
        batch.update(snap.ref, {
          status: 'invoiced',
          invoiceId: String(params.invoiceId),
          invoicedAt: nowIso,
          updatedAt: nowIso,
        });
        batchHasWrites = true;
        updatedCount++;
      }
    }

    if (batchHasWrites) {
      await batch.commit();
    }
  }

  return updatedCount;
}

