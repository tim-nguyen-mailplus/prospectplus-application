import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  buildPnLLedger,
  computeFinancialReport,
  type FilterOptions,
} from '@/lib/financial-reporting-helper';
import {
  loadCreditMemosForMonths,
  loadFinancialReportData,
  loadManualJournalsForMonths,
  getOffsetMonth,
} from '@/lib/financial-reporting-server';
import {
  canAccessAccountingAndFinance,
  getActiveFranchiseeForUser,
  hasFranchiseeCustomerInvoicingAccess,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function getRollingMonths(anchorMonth: string, count = 12): string[] {
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    months.push(getOffsetMonth(anchorMonth, -i));
  }
  return months;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawMonthsParam =
      searchParams.getAll('months').length > 0
        ? searchParams.getAll('months').join(',')
        : searchParams.getAll('month').length > 1
          ? searchParams.getAll('month').join(',')
          : (searchParams.get('month') || 'all').trim();
    const month = rawMonthsParam || 'all';
    const parsedMonths = Array.from(
      new Set(
        month
          .split(',')
          .map((m) => m.trim())
          .filter((m) => /^\d{4}-\d{2}$/.test(m))
      )
    ).sort();
    const startDate = (searchParams.get('startDate') || '').trim();
    const endDate = (searchParams.get('endDate') || '').trim();
    const rawState =
      searchParams.getAll('state').length > 1
        ? searchParams.getAll('state')
        : (searchParams.get('state') || searchParams.get('states') || 'all').trim();
    const rawFranchisee =
      searchParams.getAll('franchiseeId').length > 1
        ? searchParams.getAll('franchiseeId')
        : (
            searchParams.get('franchiseeId') ||
            searchParams.get('franchisees') ||
            searchParams.get('franchisee') ||
            'all'
          ).trim();
    const readMultiParam = (key: string, fallback = 'all'): string | string[] => {
      const all = searchParams.getAll(key).map((v) => v.trim()).filter(Boolean);
      if (all.length > 1) return all;
      if (all.length === 1) return all[0];
      return fallback;
    };
    const invoiceType = readMultiParam('invoiceType');
    const status = readMultiParam('status');
    const partnerChannel = readMultiParam('partnerChannel');
    const customerId = readMultiParam('customerId');
    const companyStatus = readMultiParam('companyStatus');
    const scheduledCancellation = readMultiParam('scheduledCancellation');
    const comparisonMode = (
      searchParams.get('comparisonMode') ||
      searchParams.get('compare') ||
      'mom'
    ).trim() as FilterOptions['comparisonMode'];
    const fuelSurchargeMode: 'with_fuel' | 'without_fuel' =
      searchParams.get('fuel') === 'without_fuel' ? 'without_fuel' : 'with_fuel';
    const fastMode = searchParams.get('fast') === '1';
    const forceRefresh = searchParams.get('refresh') === '1';
    const uid = (searchParams.get('uid') || '').trim();

    let effectiveState: string | string[] = rawState;
    let effectiveFranchisee: string | string[] = rawFranchisee;
    let canViewJournals = false;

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

        if (!(isFranchisee && !isFinance)) {
          canViewJournals = true;
        }

        if (isFranchisee && !isFinance) {
          if (!hasFranchiseeCustomerInvoicingAccess(userProfile)) {
            return NextResponse.json(
              {
                success: false,
                error: 'Financial Reporting is not enabled for this franchisee.',
              },
              { status: 403 }
            );
          }

          const authorizedValues: string[] = [];
          const pushVal = (v: unknown) => {
            const s = String(v || '').trim();
            if (s) authorizedValues.push(s);
          };

          const activeFran = getActiveFranchiseeForUser(userProfile);
          pushVal(activeFran.id);
          pushVal(activeFran.name);
          pushVal(userProfile.franchiseeId);
          pushVal((userProfile as any).franchiseeInternalId);
          pushVal(userProfile.franchisee);
          if (Array.isArray(userProfile.linkedFranchisees)) {
            for (const item of userProfile.linkedFranchisees as any[]) {
              if (typeof item === 'string') {
                pushVal(item);
              } else if (item && typeof item === 'object') {
                pushVal(item.franchiseeId || item.franchiseeInternalId);
                pushVal(item.franchiseeName || item.name);
              }
            }
          }

          const authorizedSet = new Set(authorizedValues.map((v) => v.toLowerCase()));
          if (authorizedSet.size === 0) {
            return NextResponse.json(
              {
                success: false,
                error: 'No franchisee territory is linked to this account.',
              },
              { status: 403 }
            );
          }

          const requestedTokens = (Array.isArray(rawFranchisee)
            ? rawFranchisee
            : rawFranchisee.split(',')
          )
            .map((t) => t.trim())
            .filter((t) => t && t.toLowerCase() !== 'all');

          const validRequested = requestedTokens.filter((t) =>
            authorizedSet.has(t.toLowerCase())
          );

          const activeDefaults = [activeFran.id, activeFran.name]
            .map((v) => String(v || '').trim())
            .filter(Boolean);

          effectiveFranchisee =
            validRequested.length > 0
              ? validRequested
              : activeDefaults.length > 0
                ? Array.from(new Set(activeDefaults))
                : Array.from(new Set(authorizedValues));
          effectiveState = 'all';
        }
      }
    }

    // Determine exact 12-month rolling window + any selected/custom-range months + comparison baseline month
    const hasCustomRange = Boolean(
      (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) ||
        (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate))
    );
    const anchorMonth = hasCustomRange
      ? (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
          ? endDate.slice(0, 7)
          : startDate.slice(0, 7))
      : parsedMonths.length > 0
        ? parsedMonths[parsedMonths.length - 1]
        : new Date().toISOString().slice(0, 7);
    const rolling12Months = getRollingMonths(anchorMonth, 12);
    const useFastWindow = fastMode && (parsedMonths.length > 0 || hasCustomRange);
    const targetMonthsSet = new Set<string>(useFastWindow ? [] : rolling12Months);

    for (const pm of parsedMonths) {
      targetMonthsSet.add(pm);
    }

    if (hasCustomRange) {
      const rangeStartMonth =
        startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
          ? startDate.slice(0, 7)
          : anchorMonth;
      const rangeEndMonth =
        endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
          ? endDate.slice(0, 7)
          : anchorMonth;
      let cursor = rangeStartMonth;
      let guard = 0;
      while (cursor <= rangeEndMonth && guard < 36) {
        targetMonthsSet.add(cursor);
        cursor = getOffsetMonth(cursor, 1);
        guard++;
      }
    }

    if (!hasCustomRange && parsedMonths.length === 1) {
      const singleMonth = parsedMonths[0];
      let baselineMonth = '';
      if (comparisonMode === 'mom') {
        baselineMonth = getOffsetMonth(singleMonth, -1);
      } else if (comparisonMode === 'qoq') {
        baselineMonth = getOffsetMonth(singleMonth, -3);
      } else if (comparisonMode === 'yoy') {
        baselineMonth = getOffsetMonth(singleMonth, -12);
      }
      if (baselineMonth && baselineMonth !== singleMonth) {
        targetMonthsSet.add(baselineMonth);
      }
    }
    const targetMonths = Array.from(targetMonthsSet);

    const filters: FilterOptions = {
      month,
      months: parsedMonths.length > 0 ? parsedMonths : undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      state: effectiveState,
      franchiseeId: effectiveFranchisee,
      customerId,
      invoiceType,
      status,
      partnerChannel,
      companyStatus,
      scheduledCancellation,
      comparisonMode,
      fuelSurchargeMode,
      trendMonths: useFastWindow ? Array.from(targetMonthsSet).sort() : rolling12Months,
      includeInvoices: searchParams.get('includeInvoices') === '1',
    };

    // 1. Fetch cached master lookups, franchisee bills, and uncached invoice months concurrently
    const { lookups, rawBills, rawInvoices } = await loadFinancialReportData(
      db,
      targetMonths,
      forceRefresh
    );

    // 2. Load standalone credit memos & manual journals for P&L reconciliation parity
    const [rawCreditMemos, rawJournals] = await Promise.all([
      loadCreditMemosForMonths(db, targetMonths, lookups, forceRefresh),
      canViewJournals ? loadManualJournalsForMonths(db, targetMonths, forceRefresh) : Promise.resolve([]),
    ]);

    // 3. Compute reporting payload in memory
    const report = computeFinancialReport(
      rawInvoices,
      rawBills,
      lookups.franchiseeStateMap,
      {
        ...filters,
        servicesCatalog: lookups.servicesCatalog,
      }
    );

    const pnlLedger = buildPnLLedger(
      rawInvoices,
      rawBills,
      rawCreditMemos,
      lookups.franchiseeStateMap,
      {
        ...filters,
        servicesCatalog: lookups.servicesCatalog,
        journals: rawJournals,
        includeJournals: canViewJournals,
      }
    );

    return NextResponse.json({
      success: true,
      data: {
        ...report,
        pnlSummary: pnlLedger.totals,
      },
    });
  } catch (error: any) {
    console.error('Error generating financial report:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to generate financial report',
      },
      { status: 500 }
    );
  }
}
