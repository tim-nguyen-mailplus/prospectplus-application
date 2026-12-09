import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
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
  formatFlexibleDateDisplay,
  summarizeCurrentMonthCancelled,
  summarizeCurrentMonthLeads,
  summarizeCurrentMonthSigned,
  type ExecutiveDashboardPayload,
  type PriorMonthCreditDatePoint,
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
  'originalBucket',
  'wasInbound',
  'wasInboundBucket',
  'bucketHistory',
  'customerSource',
  'source',
  'leadSource',
  'inboundDetails',
  'inboundPageUrl',
  'pageURL',
  'isDuplicate',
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

const CREDIT_PROJECTION_FIELDS = [
  'creditDate',
  'creditMonth',
  'creditMemoNumber',
  'billCreditNumber',
  'invoiceDocumentNumber',
  'linkedInvoiceId',
  'linkedBillId',
  'amountExGst',
  'amountIncGst',
  'franchiseeId',
  'franchiseeName',
] as const;

async function fetchMonthCredits(
  firestoreDb: ReturnType<typeof getFirestore>,
  collectionName: 'customer_credit_memos' | 'franchisee_bill_credits',
  month: string
): Promise<Array<Record<string, any>>> {
  const startBound = `${month}-01`;
  const endBound = `${month}-31\uf8ff`;

  const [byDateSnap, byMonthSnap] = await Promise.all([
    firestoreDb
      .collection(collectionName)
      .where('creditDate', '>=', startBound)
      .where('creditDate', '<=', endBound)
      .select(...CREDIT_PROJECTION_FIELDS)
      .get()
      .catch(() => null),
    firestoreDb
      .collection(collectionName)
      .where('creditMonth', '==', month)
      .select(...CREDIT_PROJECTION_FIELDS)
      .get()
      .catch(() => null),
  ]);

  const byId = new Map<string, Record<string, any>>();
  for (const snap of [byDateSnap, byMonthSnap]) {
    if (!snap || snap.empty) continue;
    for (const doc of snap.docs) {
      if (!byId.has(doc.id)) {
        byId.set(doc.id, { id: doc.id, ...(doc.data() as Record<string, any>) });
      }
    }
  }
  return Array.from(byId.values());
}

async function fetchMonthScopedLeads(
  firestoreDb: ReturnType<typeof getFirestore>,
  month: string
): Promise<Array<Record<string, any>>> {
  const startBound = `${month}-01`;
  const endBound = `${month}-31\uf8ff`;
  const collections = ['leads', 'companies'] as const;
  const dateFields = ['dateLeadEntered', 'dateCreated', 'createdAt', 'updatedAt', 'signedUpAt', 'wonAt'] as const;

  const snaps = await Promise.all(
    collections.flatMap((col) =>
      dateFields.map((field) =>
        firestoreDb
          .collection(col)
          .where(field, '>=', startBound)
          .where(field, '<=', endBound)
          .select(...LEAD_PROJECTION_FIELDS)
          .get()
          .catch((err) => {
            console.warn(`[Executive Dashboard] Scoped ${col} query on ${field} failed:`, err);
            return null;
          })
      )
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
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const rawMonth = (searchParams.get('month') || '').trim();
    const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : getDefaultCurrentMonth();
    const uid = authResult.user.uid;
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
    const cacheKey = `v9::${month}::${scopeKey}`;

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
    // Fetch financial dataset, month-scoped leads, credit memos, bill credits, and cancellations in parallel
    const [rawFinancialData, scopedLeads, monthCreditMemos, monthBillCredits, cancellationsSnap, csCancelSnap] =
      await Promise.all([
        loadFinancialReportData(db, [month], forceRefresh).then((res) => {
          console.info(`[Executive Dashboard] financial loaded in ${Date.now() - t0}ms`);
          return res;
        }),
        fetchMonthScopedLeads(db, month).then((res) => {
          console.info(`[Executive Dashboard] leads (${res.length}) loaded in ${Date.now() - t0}ms`);
          return res;
        }),
        fetchMonthCredits(db, 'customer_credit_memos', month),
        fetchMonthCredits(db, 'franchisee_bill_credits', month),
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
        servicesCatalog: rawFinancialData.lookups.servicesCatalog,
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

    const scopedCreditMemos = monthCreditMemos.filter((cm) =>
      matchesFranchiseeScope(cm, franchiseeScopeTokens)
    );
    const scopedBillCredits = monthBillCredits.filter((bc) =>
      matchesFranchiseeScope(bc, franchiseeScopeTokens)
    );

    const currentMonthInvoiceIds = new Set(
      rawFinancialData.rawInvoices.map((inv) => String(inv.id || '').trim()).filter(Boolean)
    );
    const currentMonthBillIds = new Set(
      rawFinancialData.rawBills
        .filter((b) => String(b.billingMonth || '').trim() === month)
        .map((b) => String(b.id || '').trim())
        .filter(Boolean)
    );

    const priorMonthCreditMemos = scopedCreditMemos.filter((cm) => {
      const linkedId = String(cm.linkedInvoiceId || '').trim();
      return !linkedId || !currentMonthInvoiceIds.has(linkedId);
    });
    const priorMonthBillCredits = scopedBillCredits.filter((bc) => {
      const linkedId = String(bc.linkedBillId || '').trim();
      return !linkedId || !currentMonthBillIds.has(linkedId);
    });

    const billById = new Map<string, (typeof rawFinancialData.rawBills)[number]>();
    const billByInvoiceId = new Map<string, (typeof rawFinancialData.rawBills)[number]>();
    for (const b of rawFinancialData.rawBills) {
      if (b.id) billById.set(String(b.id).trim(), b);
      for (const rawKey of [b.linkedInvoiceDocId, b.linkedInvoiceId, b.linkedInvoiceDocumentId]) {
        const k = String(rawKey || '').trim();
        if (!k) continue;
        if (!billByInvoiceId.has(k)) billByInvoiceId.set(k, b);
        if (/^inv/i.test(k)) {
          const stripped = k.replace(/^inv/i, '').trim();
          if (stripped && !billByInvoiceId.has(stripped)) billByInvoiceId.set(stripped, b);
        }
      }
    }

    const byDateMap = new Map<string, PriorMonthCreditDatePoint>();
    const ensureDatePoint = (rawDate: unknown): PriorMonthCreditDatePoint => {
      const rawStr = String(rawDate || '').trim();
      const isoMatch = /^(\d{4}-\d{2}(?:-\d{2})?)/.exec(rawStr);
      const dateKey = isoMatch ? isoMatch[1] : 'prior';
      const formatted = formatFlexibleDateDisplay(rawStr);
      const dateLabel =
        formatted || (dateKey !== 'prior' ? formatExecutiveMonthLabel(dateKey.slice(0, 7)) : 'Prior Period');

      let point = byDateMap.get(dateKey);
      if (!point) {
        point = {
          dateKey,
          dateLabel,
          creditMemosExGst: 0,
          creditMemosIncGst: 0,
          creditMemosCount: 0,
          creditMemoLabels: [],
          billCreditsExGst: 0,
          billCreditsIncGst: 0,
          billCreditsCount: 0,
          billCreditLabels: [],
        };
        byDateMap.set(dateKey, point);
      }
      return point;
    };

    for (const cm of priorMonthCreditMemos) {
      const linkedInvId = String(cm.linkedInvoiceId || '').trim();
      const matchedBill = linkedInvId ? billByInvoiceId.get(linkedInvId) : undefined;
      const origDate = matchedBill?.billDate || matchedBill?.billingMonth || '';
      const pt = ensureDatePoint(origDate);
      pt.creditMemosExGst = Math.round((pt.creditMemosExGst + Number(cm.amountExGst || 0)) * 100) / 100;
      pt.creditMemosIncGst = Math.round((pt.creditMemosIncGst + Number(cm.amountIncGst || 0)) * 100) / 100;
      pt.creditMemosCount += 1;
      const cmNum = String(cm.creditMemoNumber || cm.id || 'CM').trim();
      const invNum = String(cm.invoiceDocumentNumber || linkedInvId || '').trim();
      pt.creditMemoLabels.push(invNum ? `${cmNum} (${invNum})` : cmNum);
    }

    for (const bc of priorMonthBillCredits) {
      const linkedBillId = String(bc.linkedBillId || '').trim();
      const matchedBill = linkedBillId ? billById.get(linkedBillId) : undefined;
      const origDate = matchedBill?.billDate || matchedBill?.billingMonth || '';
      const pt = ensureDatePoint(origDate);
      pt.billCreditsExGst = Math.round((pt.billCreditsExGst + Number(bc.amountExGst || 0)) * 100) / 100;
      pt.billCreditsIncGst = Math.round((pt.billCreditsIncGst + Number(bc.amountIncGst || 0)) * 100) / 100;
      pt.billCreditsCount += 1;
      const bcNum = String(bc.billCreditNumber || bc.id || 'BC').trim();
      const invNum = String(bc.invoiceDocumentNumber || linkedBillId || '').trim();
      pt.billCreditLabels.push(invNum ? `${bcNum} (${invNum})` : bcNum);
    }

    const priorMonthCreditsByDate = Array.from(byDateMap.values()).sort((a, b) =>
      a.dateKey.localeCompare(b.dateKey)
    );

    const directCredits = {
      creditMemosExGst: scopedCreditMemos.reduce((sum, cm) => sum + Number(cm.amountExGst || 0), 0),
      creditMemosIncGst: scopedCreditMemos.reduce((sum, cm) => sum + Number(cm.amountIncGst || 0), 0),
      creditMemosCount: scopedCreditMemos.length,
      priorMonthCreditMemosCount: priorMonthCreditMemos.length,
      priorMonthCreditMemosExGst: priorMonthCreditMemos.reduce(
        (sum, cm) => sum + Number(cm.amountExGst || 0),
        0
      ),
      priorMonthCreditMemosIncGst: priorMonthCreditMemos.reduce(
        (sum, cm) => sum + Number(cm.amountIncGst || 0),
        0
      ),
      priorMonthCreditMemoLabels: priorMonthCreditMemos.map((cm) => {
        const cmNum = String(cm.creditMemoNumber || cm.id || 'Credit Memo').trim();
        const invNum = String(cm.invoiceDocumentNumber || cm.linkedInvoiceId || '').trim();
        return invNum ? `${cmNum} (${invNum})` : cmNum;
      }),
      billCreditsExGst: scopedBillCredits.reduce((sum, bc) => sum + Number(bc.amountExGst || 0), 0),
      billCreditsIncGst: scopedBillCredits.reduce((sum, bc) => sum + Number(bc.amountIncGst || 0), 0),
      billCreditsCount: scopedBillCredits.length,
      priorMonthBillCreditsCount: priorMonthBillCredits.length,
      priorMonthBillCreditsExGst: priorMonthBillCredits.reduce(
        (sum, bc) => sum + Number(bc.amountExGst || 0),
        0
      ),
      priorMonthBillCreditsIncGst: priorMonthBillCredits.reduce(
        (sum, bc) => sum + Number(bc.amountIncGst || 0),
        0
      ),
      priorMonthBillCreditLabels: priorMonthBillCredits.map((bc) => {
        const bcNum = String(bc.billCreditNumber || bc.id || 'Bill Credit').trim();
        const invNum = String(bc.invoiceDocumentNumber || bc.linkedBillId || '').trim();
        return invNum ? `${bcNum} (${invNum})` : bcNum;
      }),
      priorMonthCreditsByDate,
    };

    const payload: ExecutiveDashboardPayload = {
      month,
      monthLabel: formatExecutiveMonthLabel(month),
      financial: buildFinancialSummaryFromReport(report.kpis, directCredits),
      leads: leadsSummary,
      customerMovement: {
        signedCount: signedSummary.signedCount,
        signedByChannel: signedSummary.signedByChannel,
        signedCustomers: signedSummary.signedCustomers,
        cancelledCount: cancelledSummary.cancelledCount,
        cancelledCustomers: cancelledSummary.cancelledCustomers,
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
