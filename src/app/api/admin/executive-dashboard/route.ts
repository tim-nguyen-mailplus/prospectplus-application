import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { computeFinancialReport } from '@/lib/financial-reporting-helper';
import { loadFinancialReportData } from '@/lib/financial-reporting-server';
import {
  canAccessAccountingAndFinance,
  getActiveFranchiseeForUser,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';
import {
  buildFinancialSummaryFromReport,
  formatExecutiveMonthLabel,
  summarizeCurrentMonthCancelled,
  summarizeCurrentMonthLeads,
  summarizeCurrentMonthSigned,
  type ExecutiveDashboardPayload,
} from '@/lib/executive-dashboard-helper';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const CACHE_TTL_MS = 5 * 60 * 1000;
const execCache =
  (globalThis as unknown as {
    __execDashboardCache?: Map<string, { expiresAt: number; payload: ExecutiveDashboardPayload }>;
  }).__execDashboardCache ??
  ((globalThis as unknown as {
    __execDashboardCache: Map<string, { expiresAt: number; payload: ExecutiveDashboardPayload }>;
  }).__execDashboardCache = new Map());

const LEAD_PROJECTION_FIELDS = [
  'companyName',
  'businessName',
  'accountManagerAssigned',
  'dialerAssigned',
  'dateLeadEntered',
  'dateCreated',
  'createdAt',
  'customerStatus',
  'status',
  'bucket',
  'leadType',
  'fieldSales',
  'signedUpAt',
  'wonAt',
  'dateSigned',
  'signedAt',
  'franchisee',
  'franchiseeId',
  'franchiseeInternalId',
  'franchiseeName',
] as const;

const CANCELLATION_PROJECTION_FIELDS = [
  'status',
  'trueServiceCancellationDate',
  'effectiveDate',
  'cancellationDate',
  'cancellationdate',
  'processedAt',
  'requestedDate',
  'netsuiteId',
  'internalId',
  'internalid',
  'prospectPlusId',
  'prospectplusId',
  'leadId',
  'companyName',
  'cancellationReason',
  'cancellationTheme',
  'franchisee',
  'franchiseeId',
  'franchiseeInternalId',
  'franchiseeName',
] as const;

function getDefaultCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function matchesFranchiseeScope(
  record: Record<string, any>,
  authorizedTokens: Set<string>
): boolean {
  if (authorizedTokens.size === 0) return true;
  const candidates = [
    record.franchisee,
    record.franchiseeId,
    record.franchiseeInternalId,
    record.franchiseeName,
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  return candidates.some((c) => authorizedTokens.has(c));
}

async function fetchMonthScopedLeads(
  firestoreDb: ReturnType<typeof getFirestore>,
  month: string
): Promise<Array<Record<string, any>>> {
  const startBound = `${month}-01`;
  const endBound = `${month}-31\uf8ff`;
  const dateFields = ['dateCreated', 'createdAt', 'updatedAt', 'signedUpAt', 'wonAt'] as const;

  const snaps = await Promise.all(
    dateFields.map((field) =>
      firestoreDb
        .collection('leads')
        .where(field, '>=', startBound)
        .where(field, '<=', endBound)
        .select(...LEAD_PROJECTION_FIELDS)
        .get()
        .catch((err) => {
          console.warn(`[Executive Dashboard] Scoped leads query on ${field} failed:`, err);
          return null;
        })
    )
  );

  const byId = new Map<string, Record<string, any>>();
  for (const snap of snaps) {
    if (!snap || snap.empty) continue;
    for (const doc of snap.docs) {
      if (!byId.has(doc.id)) {
        byId.set(doc.id, { id: doc.id, ...(doc.data() as Record<string, any>) });
      }
    }
  }

  return Array.from(byId.values());
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawMonth = (searchParams.get('month') || '').trim();
    const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : getDefaultCurrentMonth();
    const uid = (searchParams.get('uid') || '').trim();
    const forceRefresh = searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

    let effectiveFranchisee: string | string[] = 'all';
    const franchiseeScopeTokens = new Set<string>();

    if (uid) {
      const userSnap = await db.collection('users').doc(uid).get().catch(() => null);
      if (userSnap && userSnap.exists) {
        const uData = userSnap.data() || {};
        const userProfile: Partial<UserProfile> = { uid, ...uData };
        const isFinance = canAccessAccountingAndFinance(userProfile, false, uid);
        const roleLower = String(
          userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
        )
          .toLowerCase()
          .trim();
        const isFranchisee =
          isFranchiseeRole(userProfile) ||
          roleLower === 'franchisee' ||
          Boolean(userProfile.franchiseeId || (userProfile as any).franchiseeInternalId);

        if (isFranchisee && !isFinance) {
          const activeFran = getActiveFranchiseeForUser(userProfile);
          const authorizedValues: string[] = [];
          const pushVal = (v: unknown) => {
            const s = String(v || '').trim();
            if (s) {
              authorizedValues.push(s);
              franchiseeScopeTokens.add(s.toLowerCase());
            }
          };

          pushVal(activeFran.id);
          pushVal(activeFran.name);
          pushVal(userProfile.franchiseeId);
          pushVal((userProfile as any).franchiseeInternalId);
          pushVal(userProfile.franchisee);

          if (Array.isArray(userProfile.linkedFranchisees)) {
            for (const item of userProfile.linkedFranchisees as any[]) {
              if (typeof item === 'string') pushVal(item);
              else if (item && typeof item === 'object') {
                pushVal(item.franchiseeId || item.franchiseeInternalId);
                pushVal(item.franchiseeName || item.name);
              }
            }
          }

          if (authorizedValues.length > 0) {
            effectiveFranchisee = Array.from(new Set(authorizedValues));
          }
        }
      }
    }

    const scopeKey =
      effectiveFranchisee === 'all'
        ? 'all'
        : Array.isArray(effectiveFranchisee)
          ? [...effectiveFranchisee].sort().join('|')
          : effectiveFranchisee;
    const cacheKey = `v3::${month}::${scopeKey}`;

    if (!forceRefresh) {
      const cached = execCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return NextResponse.json({
          success: true,
          cached: true,
          data: cached.payload,
        });
      }
    }

    const t0 = Date.now();
    // Fetch financial dataset, month-scoped leads, cancellations, and cancellation cs_requests in parallel
    const [rawFinancialData, scopedLeads, cancellationsSnap, csCancelSnap] = await Promise.all([
      loadFinancialReportData(db, [month], forceRefresh).then((res) => {
        console.info(`[Executive Dashboard] financial loaded in ${Date.now() - t0}ms`);
        return res;
      }),
      fetchMonthScopedLeads(db, month).then((res) => {
        console.info(`[Executive Dashboard] leads (${res.length}) loaded in ${Date.now() - t0}ms`);
        return res;
      }),
      db.collection('cancellations').select(...CANCELLATION_PROJECTION_FIELDS).get(),
      db
        .collection('cs_requests')
        .where('requestType', '==', 'cancellation')
        .select(...CANCELLATION_PROJECTION_FIELDS)
        .get(),
    ]);

    const report = computeFinancialReport(
      rawFinancialData.rawInvoices,
      rawFinancialData.rawBills,
      rawFinancialData.lookups.franchiseeStateMap,
      {
        month,
        state: 'all',
        franchiseeId: effectiveFranchisee,
        invoiceType: 'all',
        status: 'all',
        partnerChannel: 'all',
        customerId: 'all',
        companyStatus: 'all',
        scheduledCancellation: 'all',
        comparisonMode: 'mom',
        fuelSurchargeMode: 'with_fuel',
        includeInvoices: false,
      }
    );

    const allLeads = scopedLeads.filter((l) => matchesFranchiseeScope(l, franchiseeScopeTokens));

    const allCancellations = [
      ...cancellationsSnap.docs.map((doc) => ({
        id: doc.id,
        ...(doc.data() as Record<string, any>),
      })),
      ...csCancelSnap.docs.map((doc) => ({
        id: doc.id,
        ...(doc.data() as Record<string, any>),
      })),
    ].filter((c) => matchesFranchiseeScope(c, franchiseeScopeTokens));

    const leadsSummary = summarizeCurrentMonthLeads(allLeads, month);
    const signedSummary = summarizeCurrentMonthSigned(allLeads, month);
    const cancelledSummary = summarizeCurrentMonthCancelled(allCancellations, month);

    const payload: ExecutiveDashboardPayload = {
      month,
      monthLabel: formatExecutiveMonthLabel(month),
      financial: buildFinancialSummaryFromReport(report.kpis),
      leads: leadsSummary,
      customerMovement: {
        signedCount: signedSummary.signedCount,
        signedByChannel: signedSummary.signedByChannel,
        cancelledCount: cancelledSummary.cancelledCount,
        netMovement: signedSummary.signedCount - cancelledSummary.cancelledCount,
        cancelledReasons: cancelledSummary.cancelledReasons,
      },
      generatedAt: new Date().toISOString(),
    };

    execCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      payload,
    });

    return NextResponse.json({
      success: true,
      cached: false,
      data: payload,
    });
  } catch (error: any) {
    console.error('[Executive Dashboard API] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to load executive dashboard data',
      },
      { status: 500 }
    );
  }
}
