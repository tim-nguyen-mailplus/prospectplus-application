import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const requestedMonth = url.searchParams.get('month')?.trim();

    let html = '';
    try {
      const response = await fetch('https://mailplus.com.au/surcharges', {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MailPlus-CRM/1.0)'
        },
        next: { revalidate: 3600 } // cache for 1 hour
      });
      if (response.ok) {
        html = await response.text();
      }
    } catch (fetchErr) {
      console.warn('[API /api/surcharges] Failed to fetch live surcharges page, using fallback:', fetchErr);
    }

    const rates: Record<string, number> = {};
    let latestMonth = '';
    let latestRate = 0;
    const minimumFloor = 22.8;

    if (html) {
      // Regex to find all table rows with "Month YYYY" and percentage
      const rowRegex = /<tr[^>]*>[\s\S]*?<td[^>]*>([A-Za-z]+\s+\d{4})<\/td>[\s\S]*?<td[^>]*class="[^"]*pct[^"]*"[^>]*>([\d.]+)%<\/td>[\s\S]*?<\/tr>/gi;
      let match;
      while ((match = rowRegex.exec(html)) !== null) {
        const monthName = match[1].trim();
        const pctValue = parseFloat(match[2]);
        if (monthName && !isNaN(pctValue)) {
          rates[monthName] = pctValue;
          if (!latestMonth) {
            latestMonth = monthName;
            latestRate = pctValue;
          }
        }
      }

      // Also check fallback regex if class="pct" wasn't matched
      if (Object.keys(rates).length === 0) {
        const genericRegex = /<tr[^>]*>[\s\S]*?<td[^>]*>([A-Za-z]+\s+\d{4})<\/td>[\s\S]*?<td[^>]*>([\d.]+)%<\/td>[\s\S]*?<\/tr>/gi;
        let genMatch;
        while ((genMatch = genericRegex.exec(html)) !== null) {
          const monthName = genMatch[1].trim();
          const pctValue = parseFloat(genMatch[2]);
          if (monthName && !isNaN(pctValue)) {
            rates[monthName] = pctValue;
            if (!latestMonth) {
              latestMonth = monthName;
              latestRate = pctValue;
            }
          }
        }
      }
    }

    // Default fallbacks if live scraping returned empty
    if (Object.keys(rates).length === 0) {
      rates['October 2026'] = 32.8;
      rates['September 2026'] = 28.6;
      latestMonth = 'October 2026';
      latestRate = 32.8;
    }

    // Resolve rate for requested month if provided
    let resolvedRate = latestRate || 28.6;
    let matchedMonth = latestMonth;

    if (requestedMonth) {
      const normalizedReq = requestedMonth.toLowerCase().trim();
      const directMatchKey = Object.keys(rates).find(
        k => k.toLowerCase().trim() === normalizedReq
      );

      if (directMatchKey) {
        resolvedRate = rates[directMatchKey];
        matchedMonth = directMatchKey;
      } else {
        // Fallback to latest available rate or minimum floor
        resolvedRate = latestRate || minimumFloor;
      }
    }

    return NextResponse.json({
      success: true,
      rates,
      latest: {
        month: latestMonth,
        rate: latestRate
      },
      minimumFloor,
      requestedMonth: requestedMonth || null,
      resolvedRate,
      matchedMonth
    });
  } catch (err: any) {
    console.error('[API /api/surcharges] Error processing surcharges:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to resolve surcharges',
        rates: {
          'October 2026': 32.8,
          'September 2026': 28.6
        },
        resolvedRate: 28.6,
        minimumFloor: 22.8
      },
      { status: 500 }
    );
  }
}
