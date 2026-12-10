import { NextRequest, NextResponse } from 'next/server';
import {
  getAllStoredSurchargeRates,
  persistSurchargeRatesToFirestore,
  scrapeMailPlusSurcharges,
} from '@/lib/fuel-surcharge-history-server';
import { formatMonthKeyToLabel, parseMonthLabelToKey } from '@/lib/fuel-surcharge-history';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const requestedMonth = url.searchParams.get('month')?.trim();

    const scraped = await scrapeMailPlusSurcharges();

    // Persist newly scraped rates to Firestore `surcharge_rates` (best-effort)
    try {
      await persistSurchargeRatesToFirestore(
        scraped.ratesByLabel,
        scraped.scrapedFromLive ? 'website_scrape' : 'fallback'
      );
    } catch (persistErr) {
      console.warn('[API /api/surcharges] Failed to persist surcharge_rates:', persistErr);
    }

    // Merge stored historical rates from Firestore with live scraped rates
    const rates: Record<string, number> = { ...scraped.ratesByLabel };
    let storedRates: Record<string, { monthKey: string; monthLabel: string; rate: number }> = {};
    try {
      storedRates = await getAllStoredSurchargeRates();
      for (const rec of Object.values(storedRates)) {
        const label = rec.monthLabel || formatMonthKeyToLabel(rec.monthKey);
        if (!(label in rates) && typeof rec.rate === 'number') {
          rates[label] = rec.rate;
        }
      }
    } catch (readErr) {
      console.warn('[API /api/surcharges] Failed to read stored surcharge_rates:', readErr);
    }

    const latestMonth = scraped.latest.month;
    const latestRate = scraped.latest.rate;
    const minimumFloor = scraped.minimumFloor;

    // Resolve rate for requested month if provided
    let resolvedRate = latestRate || 28.6;
    let matchedMonth = latestMonth;
    let matchedMonthKey = scraped.latest.monthKey || parseMonthLabelToKey(latestMonth) || '';
    const requestedMonthKey = requestedMonth ? (parseMonthLabelToKey(requestedMonth) || '') : '';
    let isExactMonthMatch = false;

    if (requestedMonth) {
      const normalizedReq = requestedMonth.toLowerCase().trim();
      const reqKey = requestedMonthKey;

      const directMatchKey = Object.keys(rates).find(
        k => k.toLowerCase().trim() === normalizedReq
      );

      if (directMatchKey) {
        resolvedRate = rates[directMatchKey];
        matchedMonth = directMatchKey;
        matchedMonthKey = parseMonthLabelToKey(directMatchKey) || reqKey;
        isExactMonthMatch = scraped.scrapedFromLive || (Boolean(reqKey) && (storedRates[reqKey] as any)?.source === 'website_scrape') || (Boolean(reqKey) && (storedRates[reqKey] as any)?.source === 'manual');
      } else if (reqKey && storedRates[reqKey]) {
        resolvedRate = storedRates[reqKey].rate;
        matchedMonth = storedRates[reqKey].monthLabel || formatMonthKeyToLabel(reqKey);
        matchedMonthKey = reqKey;
        isExactMonthMatch = (storedRates[reqKey] as any)?.source !== 'fallback';
      } else {
        // Fallback to latest available rate or minimum floor
        resolvedRate = latestRate || minimumFloor;
        isExactMonthMatch = false;
      }
    }

    return NextResponse.json({
      success: true,
      rates,
      latest: {
        month: latestMonth,
        rate: latestRate,
      },
      minimumFloor,
      requestedMonth: requestedMonth || null,
      requestedMonthKey: requestedMonthKey || null,
      resolvedRate,
      matchedMonth,
      matchedMonthKey: matchedMonthKey || null,
      isExactMonthMatch,
    });
  } catch (err: any) {
    console.error('[API /api/surcharges] Error processing surcharges:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to resolve surcharges',
        rates: {
          'October 2026': 32.8,
          'September 2026': 28.6,
        },
        resolvedRate: 28.6,
        minimumFloor: 22.8,
      },
      { status: 500 }
    );
  }
}
