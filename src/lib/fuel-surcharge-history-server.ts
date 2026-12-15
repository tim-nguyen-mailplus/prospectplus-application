import { FieldPath } from 'firebase-admin/firestore';
import { adminDb } from '@/services/firebase-server';
import { extractInvoiceFuelSurcharge } from './financial-reporting-helper';
import {
  CustomerFuelSurchargeHistoryEntry,
  FuelSurchargeMode,
  FuelSurchargeRateRecord,
  ResolvedMonthlyFuelSurcharge,
  deriveFuelSurchargeMode,
  extractMonthKeyFromDate,
  formatMonthKeyToLabel,
  parseMonthLabelToKey,
  resolveCustomerFuelSurchargeTimeline,
} from './fuel-surcharge-history';

const SURCHARGES_URL = 'https://mailplus.com.au/surcharges';
const SURCHARGE_RATES_COLLECTION = 'surcharge_rates';
const HISTORY_SUBCOLLECTION = 'fuelSurchargeHistory';

export interface ScrapeSurchargesResult {
  ratesByLabel: Record<string, number>;
  ratesByMonthKey: Record<string, number>;
  latest: { month: string; monthKey: string; rate: number };
  minimumFloor: number;
  scrapedFromLive: boolean;
}

/**
 * Scrapes the official MailPlus surcharges table from https://mailplus.com.au/surcharges.
 */
export async function scrapeMailPlusSurcharges(options?: {
  bypassCache?: boolean;
}): Promise<ScrapeSurchargesResult> {
  let html = '';
  try {
    const response = await fetch(SURCHARGES_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MailPlus-CRM/1.0)',
      },
      ...(options?.bypassCache ? { cache: 'no-store' as const } : { next: { revalidate: 3600 } }),
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) {
      html = await response.text();
    }
  } catch (err) {
    console.warn('[FuelSurcharge] Failed to fetch live surcharges page:', err);
  }

  const ratesByLabel: Record<string, number> = {};
  const ratesByMonthKey: Record<string, number> = {};
  let latestMonth = '';
  let latestRate = 0;
  const minimumFloor = 22.8;
  let scrapedFromLive = false;

  if (html) {
    const parseRows = (regex: RegExp) => {
      let match: RegExpExecArray | null;
      while ((match = regex.exec(html)) !== null) {
        const cleanLabelCell = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const cleanRateCell = match[2].replace(/<[^>]+>/g, ' ').trim();
        const monthMatch = /([A-Za-z]+\s+\d{4})/.exec(cleanLabelCell);
        const pctMatch = /([\d.]+)%/.exec(cleanRateCell);
        if (!monthMatch || !pctMatch) continue;

        const monthName = monthMatch[1].trim();
        const pctValue = parseFloat(pctMatch[1]);
        if (monthName && !isNaN(pctValue)) {
          ratesByLabel[monthName] = pctValue;
          const key = parseMonthLabelToKey(monthName);
          if (key) ratesByMonthKey[key] = pctValue;
          if (!latestMonth) {
            latestMonth = monthName;
            latestRate = pctValue;
          }
          scrapedFromLive = true;
        }
      }
    };

    parseRows(
      /<tr[^>]*>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<td[^>]*class="[^"]*pct[^"]*"[^>]*>([\s\S]*?)<\/td>[\s\S]*?<\/tr>/gi
    );

    if (Object.keys(ratesByLabel).length === 0) {
      parseRows(
        /<tr[^>]*>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<\/tr>/gi
      );
    }
  }

  if (Object.keys(ratesByLabel).length === 0) {
    ratesByLabel['October 2026'] = 32.8;
    ratesByLabel['September 2026'] = 28.6;
    ratesByMonthKey['2026-10'] = 32.8;
    ratesByMonthKey['2026-09'] = 28.6;
    latestMonth = 'October 2026';
    latestRate = 32.8;
  }

  return {
    ratesByLabel,
    ratesByMonthKey,
    latest: {
      month: latestMonth,
      monthKey: parseMonthLabelToKey(latestMonth) || '',
      rate: latestRate,
    },
    minimumFloor,
    scrapedFromLive,
  };
}

/**
 * Persists scraped monthly rates into Firestore `surcharge_rates/{YYYY-MM}`.
 * Preserves existing `website_scrape` records if the incoming source is `fallback`.
 */
export async function persistSurchargeRatesToFirestore(
  ratesByLabel: Record<string, number>,
  source: 'website_scrape' | 'fallback' | 'manual' = 'website_scrape'
): Promise<number> {
  const nowIso = new Date().toISOString();
  const entries = Object.entries(ratesByLabel);
  if (entries.length === 0) return 0;

  const existingSnap = await adminDb.collection(SURCHARGE_RATES_COLLECTION).get();
  const existingMap = new Map<string, FuelSurchargeRateRecord>();
  for (const doc of existingSnap.docs) {
    existingMap.set(doc.id, doc.data() as FuelSurchargeRateRecord);
  }

  const batch = adminDb.batch();
  let written = 0;

  for (const [label, rate] of entries) {
    const monthKey = parseMonthLabelToKey(label);
    if (!monthKey || typeof rate !== 'number' || isNaN(rate)) continue;

    const existing = existingMap.get(monthKey);
    if (existing && existing.source === 'website_scrape' && source === 'fallback') {
      continue;
    }
    if (existing && existing.rate === rate && existing.source === source) {
      continue;
    }

    const ref = adminDb.collection(SURCHARGE_RATES_COLLECTION).doc(monthKey);
    const payload: FuelSurchargeRateRecord = {
      monthKey,
      monthLabel: formatMonthKeyToLabel(monthKey),
      rate: Number(rate.toFixed(2)),
      sourceUrl: SURCHARGES_URL,
      source,
      fetchedAt: nowIso,
      updatedAt: nowIso,
    };
    batch.set(ref, payload, { merge: true });
    written += 1;
  }

  if (written > 0) {
    await batch.commit();
  }
  return written;
}

/**
 * Reads all stored monthly surcharge rates from `surcharge_rates`.
 */
export async function getAllStoredSurchargeRates(): Promise<Record<string, FuelSurchargeRateRecord>> {
  const snap = await adminDb.collection(SURCHARGE_RATES_COLLECTION).get();
  const map: Record<string, FuelSurchargeRateRecord> = {};
  for (const doc of snap.docs) {
    const data = doc.data() as FuelSurchargeRateRecord;
    const key = data.monthKey || doc.id;
    map[key] = {
      ...data,
      monthKey: key,
      monthLabel: data.monthLabel || formatMonthKeyToLabel(key),
    };
  }
  return map;
}

/**
 * Resolves the current (latest) monthly fuel surcharge rate (%) from the live MailPlus
 * surcharges page (cached for 1 hour) with Firestore `surcharge_rates` fallback.
 */
export async function getCurrentFuelSurchargeRate(): Promise<number> {
  try {
    const scraped = await scrapeMailPlusSurcharges();
    if (scraped.scrapedFromLive && scraped.latest?.rate > 0) {
      return scraped.latest.rate;
    }

    const stored = await getAllStoredSurchargeRates();
    const sortedKeys = Object.keys(stored).sort((a, b) => b.localeCompare(a));
    for (const key of sortedKeys) {
      const rate = stored[key]?.rate;
      if (typeof rate === 'number' && !isNaN(rate) && rate > 0) {
        return rate;
      }
    }

    return scraped.latest?.rate || 32.8;
  } catch (err) {
    console.warn('[FuelSurcharge] Failed to resolve current fuel surcharge rate:', err);
    return 32.8;
  }
}

/**
 * Appends a customer-level fuel surcharge history entry under `companies/{companyId}/fuelSurchargeHistory`
 * if the mode or customRate changed from the latest entry (or if forceRecord is true).
 */
export async function recordCustomerFuelSurchargeChange(params: {
  companyId: string;
  serviceFuelSurcharge?: string | null;
  serviceFuelSurchargeValue?: string | number | null;
  fixedFuelSurcharge?: boolean | null;
  effectiveFrom?: string;
  source: CustomerFuelSurchargeHistoryEntry['source'];
  reason?: string;
  updatedBy?: string;
  invoiceId?: string;
  resolvedRate?: number | null;
  forceRecord?: boolean;
}): Promise<{ recorded: boolean; entry?: CustomerFuelSurchargeHistoryEntry }> {
  const { companyId, source, reason, updatedBy, invoiceId, resolvedRate, forceRecord } = params;
  if (!companyId) return { recorded: false };

  const nowIso = new Date().toISOString();
  const effectiveFrom = params.effectiveFrom || nowIso.slice(0, 10);
  const monthKey =
    extractMonthKeyFromDate(effectiveFrom) ||
    `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  const { mode, customRate } = deriveFuelSurchargeMode(
    params.serviceFuelSurcharge,
    params.serviceFuelSurchargeValue,
    params.fixedFuelSurcharge
  );

  const histCol = adminDb
    .collection('companies')
    .doc(companyId)
    .collection(HISTORY_SUBCOLLECTION);

  if (!forceRecord) {
    const existingSnap = await histCol.orderBy('monthKey', 'desc').limit(1).get();
    if (!existingSnap.empty) {
      const latest = existingSnap.docs[0].data() as CustomerFuelSurchargeHistoryEntry;
      const sameMode = latest.mode === mode;
      const sameCustom = (latest.customRate ?? null) === (customRate ?? null);
      if (sameMode && sameCustom) {
        return { recorded: false };
      }
    }
  }

  const docRef = histCol.doc();
  const entry: CustomerFuelSurchargeHistoryEntry = {
    id: docRef.id,
    companyId,
    effectiveFrom,
    monthKey,
    mode,
    customRate,
    ...(resolvedRate !== undefined ? { resolvedRate } : {}),
    source,
    ...(reason ? { reason } : {}),
    ...(invoiceId ? { invoiceId } : {}),
    ...(updatedBy ? { updatedBy } : {}),
    updatedAt: nowIso,
  };

  await docRef.set(entry);
  return { recorded: true, entry };
}

/**
 * Fetches a company's raw fuel surcharge history + global surcharge_rates and resolves
 * the month-by-month timeline.
 */
export async function getCustomerFuelSurchargeHistory(companyId: string): Promise<{
  companyId: string;
  current: {
    mode: FuelSurchargeMode;
    customRate: number | null;
    fixedFuelSurcharge?: boolean;
    serviceFuelSurcharge?: string;
    serviceFuelSurchargeValue?: string | number | null;
  };
  history: CustomerFuelSurchargeHistoryEntry[];
  surchargeRates: Record<string, FuelSurchargeRateRecord>;
  timeline: ResolvedMonthlyFuelSurcharge[];
}> {
  const compRef = adminDb.collection('companies').doc(companyId);
  const [compSnap, histSnap, surchargeRates] = await Promise.all([
    compRef.get(),
    compRef.collection(HISTORY_SUBCOLLECTION).get(),
    getAllStoredSurchargeRates(),
  ]);

  const compData = compSnap.exists ? compSnap.data() || {} : {};
  const derived = deriveFuelSurchargeMode(
    compData.serviceFuelSurcharge,
    compData.serviceFuelSurchargeValue,
    typeof compData.fixedFuelSurcharge === 'boolean' ? compData.fixedFuelSurcharge : undefined
  );

  const history: CustomerFuelSurchargeHistoryEntry[] = histSnap.docs.map(d => {
    const entry = {
      ...(d.data() as CustomerFuelSurchargeHistoryEntry),
      id: d.id,
    };
    // If company is not explicitly fixed, don't let legacy backfill baseline entries
    // lock the timeline to a stale custom rate.
    if (
      compData.fixedFuelSurcharge !== true &&
      derived.mode === 'mailplus_standard' &&
      entry.source === 'company_initial' &&
      entry.mode === 'custom'
    ) {
      return {
        ...entry,
        mode: 'mailplus_standard',
        customRate: null,
      };
    }
    return entry;
  });

  history.sort((a, b) => {
    const mCmp = (b.monthKey || '').localeCompare(a.monthKey || '');
    if (mCmp !== 0) return mCmp;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  const timeline = resolveCustomerFuelSurchargeTimeline({
    historyEntries: history,
    surchargeRates,
    fallbackCurrentMode: derived,
  });

  return {
    companyId,
    current: {
      mode: derived.mode,
      customRate: derived.customRate,
      fixedFuelSurcharge: Boolean(compData.fixedFuelSurcharge),
      serviceFuelSurcharge: compData.serviceFuelSurcharge,
      serviceFuelSurchargeValue: compData.serviceFuelSurchargeValue ?? null,
    },
    history,
    surchargeRates,
    timeline,
  };
}

export interface BackfillResult {
  dryRun: boolean;
  surchargeRatesPersisted: number;
  totalSurchargeMonthsAvailable: number;
  companiesScanned: number;
  companiesUpdated: number;
  historyEntriesWritten: number;
  invoicesProcessed: number;
}

/**
 * Idempotent backfill:
 * 1. Scrapes https://mailplus.com.au/surcharges and persists to `surcharge_rates`.
 * 2. Scans `invoices` + `companies` and writes `companies/{id}/fuelSurchargeHistory`
 *    using deterministic doc IDs (`backfill_...`) so re-running never duplicates entries.
 */
export async function backfillFuelSurchargeHistory(options?: {
  dryRun?: boolean;
  limitCompanies?: number;
}): Promise<BackfillResult> {
  const dryRun = Boolean(options?.dryRun);
  const limitCompanies = options?.limitCompanies;

  // 1. Scrape & persist official website rates
  const scraped = await scrapeMailPlusSurcharges();
  let surchargeRatesPersisted = 0;
  if (!dryRun) {
    surchargeRatesPersisted = await persistSurchargeRatesToFirestore(
      scraped.ratesByLabel,
      scraped.scrapedFromLive ? 'website_scrape' : 'fallback'
    );
  }
  const storedRates = await getAllStoredSurchargeRates();
  // Merge in-memory scraped rates for dryRun accuracy
  for (const [key, rate] of Object.entries(scraped.ratesByMonthKey)) {
    if (!storedRates[key]) {
      storedRates[key] = {
        monthKey: key,
        monthLabel: formatMonthKeyToLabel(key),
        rate,
        sourceUrl: SURCHARGES_URL,
        source: scraped.scrapedFromLive ? 'website_scrape' : 'fallback',
        fetchedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
  }

  // 2. Load invoices from subcollections via paginated collectionGroup and group by companyId
  const invoicesByCompany = new Map<
    string,
    Array<{
      id: string;
      monthKey: string;
      effectiveFrom: string;
      hasFuelSurcharge: boolean;
      explicitlyExempt: boolean;
      isBackCalculated: boolean;
      fuelSurchargePercent: number | null;
    }>
  >();

  let invoicesProcessed = 0;
  let lastInvDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const INVOICE_PAGE_SIZE = 5000;

  while (true) {
    let invQuery = adminDb
      .collectionGroup('invoices')
      .orderBy(FieldPath.documentId())
      .limit(INVOICE_PAGE_SIZE);
    if (lastInvDoc) {
      invQuery = invQuery.startAfter(lastInvDoc);
    }
    const pageSnap = await invQuery.get();
    if (pageSnap.empty) break;

    for (const invDoc of pageSnap.docs) {
      const inv = invDoc.data() || {};
      const parentCompanyId = invDoc.ref.parent.parent?.id || '';
      const companyId = String(inv.companyId || inv.leadId || parentCompanyId).trim();
      if (!companyId) continue;

      const dateCandidate =
        inv.startDate || inv.invoiceDate || inv.billingPeriodStart || inv.createdAt;
      const monthKey = extractMonthKeyFromDate(dateCandidate);
      if (!monthKey) continue;

      invoicesProcessed += 1;
      const extracted = extractInvoiceFuelSurcharge(inv as any);
      const pctRaw = inv.fuelSurchargePercent;
      const headerPct =
        pctRaw !== undefined && pctRaw !== null && !isNaN(Number(pctRaw))
          ? Number(Number(pctRaw).toFixed(2))
          : null;
      const effectivePct =
        headerPct !== null
          ? headerPct
          : extracted.fuelSurchargePercent > 0
          ? Number(extracted.fuelSurchargePercent.toFixed(2))
          : null;

      const list = invoicesByCompany.get(companyId) || [];
      list.push({
        id: invDoc.id,
        monthKey,
        effectiveFrom: String(dateCandidate).slice(0, 10) || `${monthKey}-01`,
        hasFuelSurcharge: extracted.hasFuelSurcharge || Boolean(inv.includeFuelSurcharge),
        explicitlyExempt: inv.includeFuelSurcharge === false || headerPct === 0,
        isBackCalculated: headerPct === null && effectivePct !== null,
        fuelSurchargePercent: effectivePct,
      });
      invoicesByCompany.set(companyId, list);
    }

    lastInvDoc = pageSnap.docs[pageSnap.docs.length - 1];
    if (pageSnap.size < INVOICE_PAGE_SIZE) break;
  }

  // 3. Iterate over companies
  let companiesQuery: FirebaseFirestore.Query = adminDb.collection('companies');
  if (limitCompanies && limitCompanies > 0) {
    companiesQuery = companiesQuery.limit(limitCompanies);
  }
  const companiesSnap = await companiesQuery.get();

  let companiesUpdated = 0;
  let historyEntriesWritten = 0;
  const nowIso = new Date().toISOString();
  const currentMonthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  let batch = adminDb.batch();
  let batchOps = 0;

  const commitBatchIfNeeded = async (force = false) => {
    if (dryRun) return;
    if (batchOps >= 400 || (force && batchOps > 0)) {
      await batch.commit();
      batch = adminDb.batch();
      batchOps = 0;
    }
  };

  for (const compDoc of companiesSnap.docs) {
    const comp = compDoc.data() || {};
    const companyId = compDoc.id;
    const histCol = compDoc.ref.collection(HISTORY_SUBCOLLECTION);

    // Check existing history entries so we don't overwrite manual/live entries
    const existingHistSnap = await histCol.get();
    const existingIds = new Set(existingHistSnap.docs.map(d => d.id));

    const currentDerived = deriveFuelSurchargeMode(
      comp.serviceFuelSurcharge,
      comp.serviceFuelSurchargeValue,
      typeof comp.fixedFuelSurcharge === 'boolean' ? comp.fixedFuelSurcharge : undefined
    );

    const compInvoices = (invoicesByCompany.get(companyId) || []).sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );

    const entriesToWrite: CustomerFuelSurchargeHistoryEntry[] = [];

    // Reconstruct transitions from historical invoices
    let lastMode: FuelSurchargeMode | null = null;
    let lastCustomRate: number | null = null;

    for (const inv of compInvoices) {
      let invMode: FuelSurchargeMode;
      let invCustomRate: number | null = null;
      let invResolvedRate: number | null = inv.fuelSurchargePercent;

      if (inv.explicitlyExempt) {
        invMode = 'exempt';
        invCustomRate = 0;
        invResolvedRate = 0;
      } else if (!inv.hasFuelSurcharge) {
        // Imported/legacy invoice without fuel surcharge metadata: skip unless company itself is exempt
        continue;
      } else {
        const officialRate = storedRates[inv.monthKey]?.rate;
        const tolerance = inv.isBackCalculated ? 0.25 : 0.05;
        const matchesOfficial =
          officialRate !== undefined &&
          inv.fuelSurchargePercent !== null &&
          Math.abs(inv.fuelSurchargePercent - officialRate) <= tolerance;

        if (
          currentDerived.mode === 'mailplus_standard' ||
          matchesOfficial ||
          inv.fuelSurchargePercent === null
        ) {
          invMode = 'mailplus_standard';
          invCustomRate = null;
        } else {
          invMode = 'custom';
          let snappedRate = inv.fuelSurchargePercent;
          if (inv.isBackCalculated && snappedRate !== null) {
            if (
              currentDerived.mode === 'custom' &&
              currentDerived.customRate !== null &&
              Math.abs(snappedRate - currentDerived.customRate) <= 0.25
            ) {
              snappedRate = currentDerived.customRate;
            } else if (
              lastCustomRate !== null &&
              Math.abs(snappedRate - lastCustomRate) <= 0.25
            ) {
              snappedRate = lastCustomRate;
            }
          }
          invCustomRate = snappedRate;
          invResolvedRate = snappedRate;
        }
      }

      if (lastMode === null || lastMode !== invMode || lastCustomRate !== invCustomRate) {
        const docId = `backfill_inv_${inv.monthKey}`;
        entriesToWrite.push({
          id: docId,
          companyId,
          effectiveFrom: inv.effectiveFrom,
          monthKey: inv.monthKey,
          mode: invMode,
          customRate: invCustomRate,
          resolvedRate: invResolvedRate,
          source: 'invoice_backfill',
          reason: `Backfilled from invoice ${inv.id}`,
          invoiceId: inv.id,
          updatedAt: nowIso,
        });
        lastMode = invMode;
        lastCustomRate = invCustomRate;
      }
    }

    // Ensure current company profile state is represented if no invoice entries exist or state differs
    if (entriesToWrite.length === 0) {
      const createdMonth =
        extractMonthKeyFromDate(comp.createdAt || comp.signupDate) || currentMonthKey;
      const docId = `backfill_initial_${createdMonth}`;
      entriesToWrite.push({
        id: docId,
        companyId,
        effectiveFrom:
          String(comp.createdAt || comp.signupDate || nowIso).slice(0, 10),
        monthKey: createdMonth,
        mode: currentDerived.mode,
        customRate: currentDerived.customRate,
        source: 'company_initial',
        reason: 'Initial baseline from company profile',
        updatedAt: nowIso,
      });
    } else if (
      lastMode !== null &&
      (lastMode !== currentDerived.mode || lastCustomRate !== currentDerived.customRate)
    ) {
      const updatedMonth =
        extractMonthKeyFromDate(comp.fuelSurchargeUpdatedAt || comp.updatedAt) ||
        currentMonthKey;
      const docId = `backfill_current_${updatedMonth}`;
      entriesToWrite.push({
        id: docId,
        companyId,
        effectiveFrom: String(comp.fuelSurchargeUpdatedAt || nowIso).slice(0, 10),
        monthKey: updatedMonth,
        mode: currentDerived.mode,
        customRate: currentDerived.customRate,
        source: 'company_initial',
        reason: 'Current company profile setting',
        updatedBy: comp.fuelSurchargeUpdatedBy || undefined,
        updatedAt: nowIso,
      });
    }

    // Clean up any stale backfill_* docs from earlier runs so false-exempt entries are removed
    const desiredBackfillIds = new Set(entriesToWrite.map(e => e.id));
    const staleBackfillIds = Array.from(existingIds).filter(
      id => id.startsWith('backfill_') && !desiredBackfillIds.has(id)
    );

    if (entriesToWrite.length > 0 || staleBackfillIds.length > 0) {
      companiesUpdated += 1;
      historyEntriesWritten += entriesToWrite.length;
      if (!dryRun) {
        for (const staleId of staleBackfillIds) {
          batch.delete(histCol.doc(staleId));
          batchOps += 1;
          await commitBatchIfNeeded(false);
        }
        for (const entry of entriesToWrite) {
          batch.set(histCol.doc(entry.id), entry, { merge: true });
          batchOps += 1;
          await commitBatchIfNeeded(false);
        }
      }
    }
  }

  await commitBatchIfNeeded(true);

  return {
    dryRun,
    surchargeRatesPersisted,
    totalSurchargeMonthsAvailable: Object.keys(storedRates).length,
    companiesScanned: companiesSnap.size,
    companiesUpdated,
    historyEntriesWritten,
    invoicesProcessed,
  };
}
