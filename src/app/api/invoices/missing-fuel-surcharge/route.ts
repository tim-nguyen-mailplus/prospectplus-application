import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { canAccessMissingFuelSurcharge } from '@/lib/lead-permissions';
import {
  getAllStoredSurchargeRates,
  persistSurchargeRatesToFirestore,
  scrapeMailPlusSurcharges,
} from '@/lib/fuel-surcharge-history-server';
import {
  formatMonthKeyToLabel,
  parseMonthLabelToKey,
} from '@/lib/fuel-surcharge-history';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const SURCHARGE_CACHE_TTL_MS = 15 * 60 * 1000;

const MISSING_FS_SELECT_FIELDS = [
  'invoiceStatus',
  'status',
  'includeFuelSurcharge',
  'fuelSurchargeStatus',
  'billingMonth',
  'periodStartDate',
  'periodEndDate',
  'invoiceDate',
  'fuelSurchargePercent',
  'fuelSurchargeAmount',
  'fuelSurchargeSourceMonth',
  'appCreated',
  'source',
  'companyId',
  'companyName',
  'customerName',
  'franchiseeId',
  'franchiseeName',
  'invoiceDocumentID',
  'invoiceTotal',
  'totalIncGst',
] as const;

function getNextYearMonth(yearMonth: string): { yr: string; mo: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!m) return null;
  const yrNum = parseInt(m[1], 10);
  const moNum = parseInt(m[2], 10);
  if (moNum === 12) {
    return { yr: String(yrNum + 1), mo: '01' };
  }
  return { yr: String(yrNum), mo: String(moNum + 1).padStart(2, '0') };
}

async function fetchInvoicesForMonth(filterMonth: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(filterMonth);
  if (!match) {
    const fullSnap = await db
      .collectionGroup('invoices')
      .select(...MISSING_FS_SELECT_FIELDS)
      .get();
    return fullSnap.docs;
  }

  const targetYearMonths: Array<{ yr: string; mo: string }> = [
    { yr: match[1], mo: match[2] },
  ];
  const nextYm = getNextYearMonth(filterMonth);
  if (nextYm) targetYearMonths.push(nextYm);

  const queries: Array<Promise<FirebaseFirestore.QuerySnapshot | null>> = [];
  for (const { yr, mo } of targetYearMonths) {
    queries.push(
      db
        .collectionGroup('invoices')
        .select(...MISSING_FS_SELECT_FIELDS)
        .where('invoiceDate', '>=', `${yr}-${mo}`)
        .where('invoiceDate', '<=', `${yr}-${mo}\uf8ff`)
        .get()
        .catch(() => null)
    );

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
        .select(...MISSING_FS_SELECT_FIELDS)
        .where('invoiceDate', 'in', paddedDays1to30)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .select(...MISSING_FS_SELECT_FIELDS)
        .where('invoiceDate', 'in', day31AndUnpadded)
        .get()
        .catch(() => null)
    );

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
          .select(...MISSING_FS_SELECT_FIELDS)
          .where('invoiceDate', 'in', unpaddedMoDays1to30)
          .get()
          .catch(() => null),
        db
          .collectionGroup('invoices')
          .select(...MISSING_FS_SELECT_FIELDS)
          .where('invoiceDate', 'in', unpaddedMoDay31AndUnpadded)
          .get()
          .catch(() => null)
      );
    }
  }

  const snaps = await Promise.all(queries);
  const allFailed = snaps.every((s) => s === null);
  if (allFailed) {
    const fallbackSnap = await db
      .collectionGroup('invoices')
      .select(...MISSING_FS_SELECT_FIELDS)
      .get();
    return fallbackSnap.docs;
  }

  const deduped = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  for (const snap of snaps) {
    if (!snap) continue;
    for (const docSnap of snap.docs) {
      deduped.set(docSnap.ref.path, docSnap);
    }
  }
  return Array.from(deduped.values());
}

function parseDateToYearMonth(dStr?: string | null): string {
  if (!dStr) return '';
  const clean = String(dStr).trim();
  if (!clean) return '';
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 7);
  if (clean.includes('/')) {
    const parts = clean.split('/');
    if (parts.length === 3) {
      const m = parts[1].padStart(2, '0');
      const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
      if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m)) return `${y}-${m}`;
    }
  }
  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }
  return '';
}

function isCompanyFixedOrExemptFuel(companyData: any): boolean {
  if (!companyData) return false;
  const rawSvc = String(companyData.serviceFuelSurcharge || '').trim().toLowerCase();
  if (rawSvc === 'no') return true;
  if (companyData.fixedFuelSurcharge === true) return true;
  const rawVal = companyData.serviceFuelSurchargeValue;
  if (
    companyData.fixedFuelSurcharge !== false &&
    rawVal !== undefined &&
    rawVal !== null &&
    String(rawVal).trim() !== ''
  ) {
    return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const callerUid = (req.headers.get('x-user-uid') || searchParams.get('userUid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || searchParams.get('userRole') || '').trim();
    const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();

    let uData: any = null;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      uData = userDoc && userDoc.exists ? userDoc.data() : null;
    }

    const resolvedProfile = uData || {
      role: callerRole as any,
      activeRole: callerRole,
      email: callerEmail,
      uid: callerUid,
    };
    const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);

    if (!canAccessMissingFuelSurcharge(resolvedProfile, isSuperAdmin, callerUid)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Forbidden: Only Admins, SuperAdmins, and Finance Managers can access Missing Fuel Surcharge invoices.',
        },
        { status: 403 }
      );
    }

    const filterMonth = (searchParams.get('month') || 'all').trim();
    const filterFranchiseeId = (searchParams.get('franchiseeId') || 'all').trim();
    const forceRefresh = searchParams.get('refresh') === '1';

    // 1. Fetch stored surcharge rates and invoices in parallel (and live scrape in parallel if forced)
    const [storedRates, invoiceDocs, forcedScraped] = await Promise.all([
      getAllStoredSurchargeRates().catch(() => ({} as Record<string, any>)),
      fetchInvoicesForMonth(filterMonth),
      forceRefresh ? scrapeMailPlusSurcharges() : Promise.resolve(null),
    ]);

    let scraped = forcedScraped;
    if (!scraped) {
      const latestFetchedMs = Object.values(storedRates).reduce((maxMs, rec: any) => {
        const ts = rec?.fetchedAt ? Date.parse(rec.fetchedAt) : 0;
        return Number.isFinite(ts) && ts > maxMs ? ts : maxMs;
      }, 0);
      const isCacheStale =
        Object.keys(storedRates).length === 0 ||
        !latestFetchedMs ||
        Date.now() - latestFetchedMs > SURCHARGE_CACHE_TTL_MS;

      if (isCacheStale) {
        scraped = await scrapeMailPlusSurcharges();
      }
    }

    if (scraped) {
      persistSurchargeRatesToFirestore(
        scraped.ratesByLabel,
        scraped.scrapedFromLive ? 'website_scrape' : 'fallback'
      ).catch((persistErr) => {
        console.warn('[GET /api/invoices/missing-fuel-surcharge] Persist warning:', persistErr);
      });
    }

    // Build map of published website rates by YYYY-MM
    const websiteRates: Record<
      string,
      { monthKey: string; monthLabel: string; rate: number; isPublishedOnWebsite: boolean }
    > = {};

    for (const [monthKey, rec] of Object.entries(storedRates)) {
      if (rec && typeof rec.rate === 'number') {
        websiteRates[monthKey] = {
          monthKey,
          monthLabel: rec.monthLabel || formatMonthKeyToLabel(monthKey),
          rate: rec.rate,
          isPublishedOnWebsite: rec.source !== 'fallback',
        };
      }
    }
    if (scraped?.scrapedFromLive) {
      for (const [monthKey, rate] of Object.entries(scraped.ratesByMonthKey)) {
        websiteRates[monthKey] = {
          monthKey,
          monthLabel: formatMonthKeyToLabel(monthKey),
          rate,
          isPublishedOnWebsite: true,
        };
      }
    }

    // 2. Scan matching invoices under companies/* (excluding leads/* mirrors)
    const candidateInvoices: Array<{
      invoiceId: string;
      companyId: string;
      data: any;
      billingMonthKey: string;
    }> = [];
    const companyIdsNeeded = new Set<string>();

    for (const docSnap of invoiceDocs) {
      const parentCollection = docSnap.ref.parent.parent?.parent?.id;
      if (parentCollection !== 'companies') continue;

      const data = docSnap.data() || {};
      const statusLower = String(data.invoiceStatus || data.status || '').trim().toLowerCase();
      if (statusLower === 'void' || statusLower === 'voided' || statusLower === 'deleted') {
        continue;
      }

      if (!data.includeFuelSurcharge) continue;
      if (data.fuelSurchargeStatus === 'exempt' || data.fuelSurchargeStatus === 'fixed') {
        continue;
      }

      const billingMonthKey =
        String(data.billingMonth || '').trim() ||
        parseDateToYearMonth(data.periodStartDate || data.invoiceDate);
      if (!billingMonthKey) continue;
      if (filterMonth !== 'all' && billingMonthKey !== filterMonth) continue;

      const publishedInfo = websiteRates[billingMonthKey];
      const currentPct = Number(data.fuelSurchargePercent || 0);
      const sourceMonthKey = data.fuelSurchargeSourceMonth
        ? parseMonthLabelToKey(String(data.fuelSurchargeSourceMonth))
        : '';

      const isExplicitMissing = data.fuelSurchargeStatus === 'missing_website_rate';
      const isInferredMissing =
        data.fuelSurchargeStatus !== 'applied' &&
        data.fuelSurchargeStatus !== 'recalculated' &&
        (Boolean(data.appCreated) || data.source === 'prospectplus_app') &&
        (!publishedInfo?.isPublishedOnWebsite ||
          (sourceMonthKey && sourceMonthKey !== billingMonthKey) ||
          (publishedInfo?.isPublishedOnWebsite && Math.abs(publishedInfo.rate - currentPct) > 0.01));

      if (!isExplicitMissing && !isInferredMissing) continue;

      const companyId = String(data.companyId || docSnap.ref.parent.parent?.id || '').trim();
      if (!companyId) continue;

      candidateInvoices.push({
        invoiceId: docSnap.id,
        companyId,
        data,
        billingMonthKey,
      });
      companyIdsNeeded.add(companyId);
    }

    // 3. Batch-fetch company docs to exclude fixed/exempt FS companies and enrich names
    const companyMap = new Map<string, any>();
    const companyIdList = Array.from(companyIdsNeeded);
    const CHUNK = 100;
    for (let i = 0; i < companyIdList.length; i += CHUNK) {
      const chunk = companyIdList.slice(i, i + CHUNK);
      const refs = chunk.map((id) => db.collection('companies').doc(id));
      const snaps = await db.getAll(...refs);
      for (const s of snaps) {
        if (s.exists) {
          companyMap.set(s.id, { id: s.id, ...s.data() });
        }
      }
    }

    // 4. Filter out fixed/exempt companies and group by franchisee
    const availableMonthsSet = new Set<string>();
    const allFranchiseesMap = new Map<string, string>();
    const groupedByFranchisee = new Map<
      string,
      {
        franchiseeId: string;
        franchiseeName: string;
        billingMonths: Set<string>;
        invoices: Array<{
          invoiceId: string;
          invoiceDocumentID: string;
          companyId: string;
          companyName: string;
          franchiseeId: string;
          franchiseeName: string;
          billingMonthKey: string;
          billingMonthLabel: string;
          periodStartDate: string;
          periodEndDate: string;
          invoiceDate: string;
          currentFuelSurchargePercent: number;
          currentFuelSurchargeAmount: number;
          invoiceTotal: number;
          websiteFuelSurchargePercent: number | null;
          isWebsiteRateAvailable: boolean;
          fuelSurchargeSourceMonth: string | null;
          fuelSurchargeStatus: string;
        }>;
      }
    >();

    for (const item of candidateInvoices) {
      const compData = companyMap.get(item.companyId);
      if (isCompanyFixedOrExemptFuel(compData)) continue;

      const franchiseeId = String(
        item.data.franchiseeId || compData?.franchiseeId || 'unassigned'
      ).trim();
      const franchiseeName = String(
        item.data.franchiseeName ||
          compData?.franchiseeName ||
          compData?.franchisee ||
          (franchiseeId === 'unassigned' ? 'Unassigned Franchisee' : `Franchisee ${franchiseeId}`)
      ).trim();

      availableMonthsSet.add(item.billingMonthKey);
      allFranchiseesMap.set(franchiseeId, franchiseeName);

      if (filterMonth !== 'all' && item.billingMonthKey !== filterMonth) continue;
      if (filterFranchiseeId !== 'all' && franchiseeId !== filterFranchiseeId) continue;

      const publishedInfo = websiteRates[item.billingMonthKey];
      const isWebsiteRateAvailable = Boolean(publishedInfo?.isPublishedOnWebsite);

      if (!groupedByFranchisee.has(franchiseeId)) {
        groupedByFranchisee.set(franchiseeId, {
          franchiseeId,
          franchiseeName,
          billingMonths: new Set<string>(),
          invoices: [],
        });
      }

      const group = groupedByFranchisee.get(franchiseeId)!;
      group.billingMonths.add(item.billingMonthKey);
      group.invoices.push({
        invoiceId: item.invoiceId,
        invoiceDocumentID: String(item.data.invoiceDocumentID || item.invoiceId),
        companyId: item.companyId,
        companyName: String(item.data.companyName || item.data.customerName || compData?.companyName || item.companyId),
        franchiseeId,
        franchiseeName,
        billingMonthKey: item.billingMonthKey,
        billingMonthLabel: formatMonthKeyToLabel(item.billingMonthKey),
        periodStartDate: String(item.data.periodStartDate || ''),
        periodEndDate: String(item.data.periodEndDate || ''),
        invoiceDate: String(item.data.invoiceDate || ''),
        currentFuelSurchargePercent: Number(item.data.fuelSurchargePercent || 0),
        currentFuelSurchargeAmount: Number(item.data.fuelSurchargeAmount || 0),
        invoiceTotal: Number(item.data.invoiceTotal || item.data.totalIncGst || 0),
        websiteFuelSurchargePercent: isWebsiteRateAvailable ? publishedInfo!.rate : null,
        isWebsiteRateAvailable,
        fuelSurchargeSourceMonth: item.data.fuelSurchargeSourceMonth || null,
        fuelSurchargeStatus: String(item.data.fuelSurchargeStatus || 'missing_website_rate'),
      });
    }

    const franchisees = Array.from(groupedByFranchisee.values())
      .map((g) => {
        const invoicesSorted = g.invoices.sort((a, b) =>
          b.billingMonthKey.localeCompare(a.billingMonthKey) ||
          a.companyName.localeCompare(b.companyName, undefined, { numeric: true })
        );
        const readyToRecalculateCount = invoicesSorted.filter((inv) => inv.isWebsiteRateAvailable).length;
        return {
          franchiseeId: g.franchiseeId,
          franchiseeName: g.franchiseeName,
          invoiceCount: invoicesSorted.length,
          readyToRecalculateCount,
          billingMonths: Array.from(g.billingMonths).sort().reverse(),
          invoices: invoicesSorted,
        };
      })
      .sort((a, b) => a.franchiseeName.localeCompare(b.franchiseeName, undefined, { numeric: true }));

    const availableMonths = Array.from(availableMonthsSet)
      .sort()
      .reverse()
      .map((key) => ({
        monthKey: key,
        monthLabel: formatMonthKeyToLabel(key),
        isPublishedOnWebsite: Boolean(websiteRates[key]?.isPublishedOnWebsite),
        websiteRate: websiteRates[key]?.isPublishedOnWebsite ? websiteRates[key].rate : null,
      }));

    const allFranchisees = Array.from(allFranchiseesMap.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    return NextResponse.json({
      success: true,
      franchisees,
      totalFranchisees: franchisees.length,
      totalInvoices: franchisees.reduce((sum, f) => sum + f.invoiceCount, 0),
      totalReadyToRecalculate: franchisees.reduce((sum, f) => sum + f.readyToRecalculateCount, 0),
      availableMonths,
      allFranchisees,
      websiteRates,
      scrapedFromLive: Boolean(scraped?.scrapedFromLive),
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/missing-fuel-surcharge] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load missing fuel surcharge invoices.' },
      { status: 500 }
    );
  }
}
