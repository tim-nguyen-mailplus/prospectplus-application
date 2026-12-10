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

    // 1. Fetch & persist latest website surcharge rates
    const scraped = await scrapeMailPlusSurcharges();
    try {
      await persistSurchargeRatesToFirestore(
        scraped.ratesByLabel,
        scraped.scrapedFromLive ? 'website_scrape' : 'fallback'
      );
    } catch (persistErr) {
      console.warn('[GET /api/invoices/missing-fuel-surcharge] Persist warning:', persistErr);
    }

    const storedRates = await getAllStoredSurchargeRates().catch(() => ({} as Record<string, any>));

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
    if (scraped.scrapedFromLive) {
      for (const [monthKey, rate] of Object.entries(scraped.ratesByMonthKey)) {
        websiteRates[monthKey] = {
          monthKey,
          monthLabel: formatMonthKeyToLabel(monthKey),
          rate,
          isPublishedOnWebsite: true,
        };
      }
    }

    // 2. Scan invoices under companies/* (excluding leads/* mirrors)
    const cgSnap = await db.collectionGroup('invoices').get();

    const candidateInvoices: Array<{
      invoiceId: string;
      companyId: string;
      data: any;
      billingMonthKey: string;
    }> = [];
    const companyIdsNeeded = new Set<string>();

    for (const docSnap of cgSnap.docs) {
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
      scrapedFromLive: scraped.scrapedFromLive,
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/missing-fuel-surcharge] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load missing fuel surcharge invoices.' },
      { status: 500 }
    );
  }
}
