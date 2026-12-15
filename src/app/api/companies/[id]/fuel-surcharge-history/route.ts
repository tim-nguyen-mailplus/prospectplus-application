import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import {
  getAllStoredSurchargeRates,
  getCustomerFuelSurchargeHistory,
  persistSurchargeRatesToFirestore,
  recordCustomerFuelSurchargeChange,
  scrapeMailPlusSurcharges,
} from '@/lib/fuel-surcharge-history-server';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id: companyId } = await context.params;
    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Company ID is required' },
        { status: 400 }
      );
    }

    // Ensure surcharge_rates is populated and up-to-date for the current month
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const existingRates = await getAllStoredSurchargeRates();
    const currentRateMissing =
      !existingRates[currentMonthKey] || existingRates[currentMonthKey].source !== 'website_scrape';
    if (Object.keys(existingRates).length === 0 || currentRateMissing) {
      const scraped = await scrapeMailPlusSurcharges({ bypassCache: currentRateMissing });
      if (scraped.scrapedFromLive || Object.keys(existingRates).length === 0) {
        await persistSurchargeRatesToFirestore(
          scraped.ratesByLabel,
          scraped.scrapedFromLive ? 'website_scrape' : 'fallback'
        );
      }
    }

    const data = await getCustomerFuelSurchargeHistory(companyId);
    return NextResponse.json({
      success: true,
      ...data,
    });
  } catch (err: any) {
    console.error('[API fuel-surcharge-history GET] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load fuel surcharge history' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id: companyId } = await context.params;
    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Company ID is required' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const {
      serviceFuelSurcharge,
      serviceFuelSurchargeValue,
      fixedFuelSurcharge,
      effectiveFrom,
      source = 'profile_edit',
      reason,
      forceRecord,
    } = body || {};

    const actor =
      user.userProfile?.displayName ||
      user.userProfile?.name ||
      user.email ||
      user.uid;

    const result = await recordCustomerFuelSurchargeChange({
      companyId,
      serviceFuelSurcharge,
      serviceFuelSurchargeValue,
      fixedFuelSurcharge: typeof fixedFuelSurcharge === 'boolean' ? fixedFuelSurcharge : undefined,
      effectiveFrom,
      source,
      reason,
      updatedBy: actor,
      forceRecord: Boolean(forceRecord),
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error('[API fuel-surcharge-history POST] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to record fuel surcharge history' },
      { status: 500 }
    );
  }
}
