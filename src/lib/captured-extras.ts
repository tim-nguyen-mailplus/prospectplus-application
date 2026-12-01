import {
  STANDARD_NETSUITE_SERVICES,
  ServiceCatalogItem,
  resolveServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import { isSurchargeOrFeeLineItem } from '@/lib/surcharges-fees-types';
import type { CapturedExtra } from '@/lib/types';

export interface CapturedExtraPricingInput {
  itemId?: string;
  itemCode?: string;
  itemName?: string;
  name?: string;
  qty?: number | string;
  rate?: number | string | null;
  isFixedRate?: boolean;
}

export interface ResolvedCapturedExtraPricing {
  itemId: string;
  itemCode: string;
  itemName: string;
  itemType: 'extra';
  isFixedRate: boolean;
  qty: number;
  rate: number;
  amount: number;
  gstApplicable: 'Yes' | 'No';
  rateOverriddenToFixed: boolean;
  passedRate?: number;
}

export interface GroupedCapturedExtraLine {
  itemId: string;
  itemCode: string;
  itemName: string;
  itemType: 'extra';
  isFixedRate: boolean;
  qty: number;
  rate: number;
  amount: number;
  gstApplicable: 'Yes' | 'No';
  itemDetails: string;
  capturedExtraIds: string[];
}

/**
 * Formats a Date in Australia/Sydney as YYYY-MM-DD and YYYY-MM.
 */
function formatSydneyYmd(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Derives canonical `serviceDate` (YYYY-MM-DD) and `billingMonth` (YYYY-MM) in Australia/Sydney.
 */
export function deriveBillingMonthSydney(
  serviceDate?: string,
  billingMonthOverride?: string,
  fallbackDate: Date = new Date()
): { serviceDate: string; billingMonth: string } {
  let resolvedServiceDate = '';
  if (serviceDate && /^\d{4}-\d{2}-\d{2}$/.test(serviceDate.trim())) {
    resolvedServiceDate = serviceDate.trim();
  } else if (serviceDate && !isNaN(Date.parse(serviceDate))) {
    resolvedServiceDate = formatSydneyYmd(new Date(serviceDate));
  } else {
    resolvedServiceDate = formatSydneyYmd(fallbackDate);
  }

  let resolvedBillingMonth = resolvedServiceDate.slice(0, 7);
  if (billingMonthOverride && /^\d{4}-\d{2}$/.test(billingMonthOverride.trim())) {
    resolvedBillingMonth = billingMonthOverride.trim();
  }

  return {
    serviceDate: resolvedServiceDate,
    billingMonth: resolvedBillingMonth,
  };
}

/**
 * Returns true if an extra is explicitly a variable/editable extra (e.g. Adhoc Courier Extra, Custom Extra)
 * rather than a standard fixed-rate extra.
 */
function isVariableExtraItem(itemId: string, code: string, name: string): boolean {
  if (itemId === '10914' || itemId === '10999') return true;
  const combined = `${code} ${name}`.toLowerCase();
  return combined.includes('adhoc') || combined.includes('custom');
}

/**
 * Converts a Firestore `services` document into a normalized ServiceCatalogItem.
 * Mirrors the fixed-rate rules used in CreateInvoiceDialog and bulk-import.
 */
export function normalizeServiceDocToCatalogItem(
  docId: string,
  data: Record<string, any>
): ServiceCatalogItem | null {
  if (!data || data.isActive === false || data.isLegacy === true) return null;

  const rawCat = String(data.category || '').trim();
  const rawCatLower = rawCat.toLowerCase();
  const isExtra =
    data.itemType === 'extra' ||
    rawCatLower.includes('extra') ||
    rawCatLower === 'ancillary';
  const code = String(data.code || docId).trim();
  const netsuiteItemId = String(data.netsuiteItemId || data.id || docId).trim();
  const netsuiteItemName = String(data.netsuiteItemName || data.name || code).trim();

  if (
    isSurchargeOrFeeLineItem({
      id: docId,
      code,
      name: data.name,
      netsuiteItemName,
      netsuiteItemId,
      isAutoCalculated: data.isAutoCalculated,
    })
  ) {
    return null;
  }

  const basePrice =
    data.basePrice != null && !isNaN(Number(data.basePrice))
      ? Number(data.basePrice)
      : data.defaultRate != null && !isNaN(Number(data.defaultRate))
        ? Number(data.defaultRate)
        : null;

  const isVariableExtra = isVariableExtraItem(netsuiteItemId, code, netsuiteItemName);
  const isFixed =
    isExtra &&
    (data.isFixedRate === true ||
      (!isVariableExtra && basePrice != null && basePrice > 0));

  const rawGst = data.gstApplicable;
  const gstApplicable: 'Yes' | 'No' =
    rawGst === 'No' || rawGst === 'no' || rawGst === false ? 'No' : 'Yes';

  return {
    itemId: netsuiteItemId,
    code,
    itemName: netsuiteItemName,
    netsuiteItemId,
    netsuiteItemName,
    defaultRate: isExtra ? (basePrice ?? 0) : 0,
    category: (rawCat || (isExtra ? 'Extras' : 'Services')) as any,
    itemType: isExtra ? 'extra' : 'service',
    isFixedRate: isFixed,
    defaultFrequency: data.defaultFrequency || (isExtra ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri'),
    description: code !== netsuiteItemName ? code : undefined,
    gstApplicable,
  };
}

/**
 * Resolves a captured extra against the service catalog and enforces catalog fixed rates.
 * If the matched catalog item has a fixed rate, that fixed rate always overrides any passed rate.
 */
export function resolveCapturedExtraPricing(
  input: CapturedExtraPricingInput,
  catalogItems: ServiceCatalogItem[] = STANDARD_NETSUITE_SERVICES
): ResolvedCapturedExtraPricing {
  const matched = resolveServiceCatalogItem(
    {
      itemId: input.itemId,
      netsuiteItemId: input.itemId,
      itemCode: input.itemCode,
      code: input.itemCode,
      itemName: input.itemName || input.name,
      name: input.name || input.itemName,
      itemType: 'extra',
    },
    catalogItems
  );

  const parsedQty = Number(input.qty ?? 1);
  const qty = !isNaN(parsedQty) && parsedQty > 0 ? Number(parsedQty.toFixed(4)) : 1;

  const rawPassedRate =
    input.rate !== undefined && input.rate !== null && String(input.rate).trim() !== ''
      ? Number(input.rate)
      : undefined;
  const validPassedRate =
    rawPassedRate !== undefined && !isNaN(rawPassedRate) && rawPassedRate >= 0
      ? Number(rawPassedRate.toFixed(2))
      : undefined;

  const catalogFixedRate =
    matched && matched.itemType === 'extra' && matched.isFixedRate && matched.defaultRate > 0
      ? Number(matched.defaultRate.toFixed(2))
      : null;

  let isFixedRate = false;
  let rate = 0;
  let rateOverriddenToFixed = false;

  if (catalogFixedRate !== null) {
    isFixedRate = true;
    rate = catalogFixedRate;
    if (validPassedRate !== undefined && validPassedRate !== catalogFixedRate) {
      rateOverriddenToFixed = true;
    }
  } else if (validPassedRate !== undefined) {
    rate = validPassedRate;
    isFixedRate = Boolean(input.isFixedRate && validPassedRate > 0);
  } else if (matched && matched.defaultRate > 0) {
    rate = Number(matched.defaultRate.toFixed(2));
    isFixedRate = Boolean(matched.isFixedRate);
  }

  const itemId = String(
    matched?.netsuiteItemId || matched?.itemId || input.itemId || input.itemCode || '10999'
  ).trim();
  const itemCode = String(
    matched?.code || input.itemCode || input.itemId || input.itemName || '10999'
  ).trim();
  const itemName = String(
    matched?.netsuiteItemName || matched?.itemName || input.itemName || input.name || itemCode
  ).trim();

  const gstApplicable: 'Yes' | 'No' =
    matched?.gstApplicable === 'No' ? 'No' : 'Yes';

  return {
    itemId,
    itemCode,
    itemName,
    itemType: 'extra',
    isFixedRate,
    qty,
    rate,
    amount: Number((qty * rate).toFixed(2)),
    gstApplicable,
    rateOverriddenToFixed,
    ...(validPassedRate !== undefined ? { passedRate: validPassedRate } : {}),
  };
}

/**
 * Formats a single captured extra's metadata into a concise invoice line detail string.
 */
function formatCaptureDetail(extra: CapturedExtra): string {
  const datePart = extra.serviceDate
    ? extra.serviceDate.split('-').reverse().slice(0, 2).join('/')
    : '';
  const who = extra.capturedBy?.operatorName || extra.capturedBy?.franchisee || 'Mobile';
  const prefix = [datePart, who].filter(Boolean).join(' ');
  const qtyPrefix = extra.qty > 1 ? `${extra.qty}x` : '';
  const note = (extra.notes || '').trim();
  const head = [prefix ? `[${prefix}]` : '', qtyPrefix].filter(Boolean).join(' ');
  return note ? `${head ? `${head}: ` : ''}${note}` : head || 'Mobile capture';
}

/**
 * Groups pending captured extras for a customer/month by (itemId, resolvedRate, isFixedRate),
 * re-enforcing catalog fixed rates so invoicing always reflects current catalog pricing.
 */
export function groupCapturedExtrasForInvoice(
  extras: CapturedExtra[],
  catalogItems: ServiceCatalogItem[] = STANDARD_NETSUITE_SERVICES
): GroupedCapturedExtraLine[] {
  const groups = new Map<
    string,
    {
      line: GroupedCapturedExtraLine;
      details: string[];
    }
  >();

  for (const extra of extras) {
    if (extra.status !== 'pending') continue;

    const resolved = resolveCapturedExtraPricing(
      {
        itemId: extra.itemId,
        itemCode: extra.itemCode,
        itemName: extra.itemName,
        qty: extra.qty,
        rate: extra.rate,
        isFixedRate: extra.isFixedRate,
      },
      catalogItems
    );

    const key = `${resolved.itemId}::${resolved.rate.toFixed(2)}::${resolved.isFixedRate ? '1' : '0'}`;
    const detail = formatCaptureDetail(extra);
    const existing = groups.get(key);

    if (existing) {
      existing.line.qty = Number((existing.line.qty + resolved.qty).toFixed(4));
      existing.line.amount = Number((existing.line.qty * existing.line.rate).toFixed(2));
      existing.line.capturedExtraIds.push(extra.id);
      if (detail && !existing.details.includes(detail)) {
        existing.details.push(detail);
      }
    } else {
      groups.set(key, {
        line: {
          itemId: resolved.itemId,
          itemCode: resolved.itemCode,
          itemName: resolved.itemName,
          itemType: 'extra',
          isFixedRate: resolved.isFixedRate,
          qty: resolved.qty,
          rate: resolved.rate,
          amount: resolved.amount,
          gstApplicable: resolved.gstApplicable,
          itemDetails: detail,
          capturedExtraIds: [extra.id],
        },
        details: detail ? [detail] : [],
      });
    }
  }

  return Array.from(groups.values()).map(({ line, details }) => ({
    ...line,
    itemDetails: details.join(' | '),
  }));
}
