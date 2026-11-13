import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  computeFinancialReport,
  type FilterOptions,
} from '@/lib/financial-reporting-helper';
import {
  getCachedMasterLookups,
  getCachedFranchiseeBills,
  getCachedInvoicesForMonths,
  getOffsetMonth,
} from '@/lib/financial-reporting-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const ROLLING_MONTHS = ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06'];

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const month = (searchParams.get('month') || 'all').trim();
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
    const invoiceType = (searchParams.get('invoiceType') || 'all').trim();
    const status = (searchParams.get('status') || 'all').trim();
    const partnerChannel = (searchParams.get('partnerChannel') || 'all').trim();
    const customerId = (searchParams.get('customerId') || 'all').trim();
    const comparisonMode = (
      searchParams.get('comparisonMode') ||
      searchParams.get('compare') ||
      'mom'
    ).trim() as FilterOptions['comparisonMode'];
    const fuelSurchargeMode: 'with_fuel' | 'without_fuel' =
      searchParams.get('fuel') === 'without_fuel' ? 'without_fuel' : 'with_fuel';
    const forceRefresh = searchParams.get('refresh') === '1';

    const filters: FilterOptions = {
      month,
      state: rawState,
      franchiseeId: rawFranchisee,
      customerId,
      invoiceType,
      status,
      partnerChannel,
      comparisonMode,
      fuelSurchargeMode,
    };

    // Determine exact months required for this report
    const targetMonths: string[] = [];
    if (month && month !== 'all' && /^\d{4}-\d{2}$/.test(month)) {
      targetMonths.push(month);
      let baselineMonth = '';
      if (comparisonMode === 'mom') {
        baselineMonth = getOffsetMonth(month, -1);
      } else if (comparisonMode === 'qoq') {
        baselineMonth = getOffsetMonth(month, -3);
      } else if (comparisonMode === 'yoy') {
        baselineMonth = getOffsetMonth(month, -12);
      }
      if (baselineMonth && baselineMonth !== month) {
        targetMonths.push(baselineMonth);
      }
    } else {
      targetMonths.push(...ROLLING_MONTHS);
    }

    // 1. Fetch cached master lookups & franchisee bills in parallel
    const [lookups, rawBills] = await Promise.all([
      getCachedMasterLookups(db, forceRefresh),
      getCachedFranchiseeBills(db, forceRefresh),
    ]);

    // 2. Fetch cached per-month invoices (only hits Firestore for uncached months or refresh=1)
    const rawInvoices = await getCachedInvoicesForMonths(
      db,
      targetMonths,
      lookups,
      forceRefresh
    );

    // 3. Compute reporting payload in memory
    const report = computeFinancialReport(
      rawInvoices,
      rawBills,
      lookups.franchiseeStateMap,
      filters
    );

    return NextResponse.json({
      success: true,
      data: report,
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
