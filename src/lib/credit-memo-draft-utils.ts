import type { Invoice } from '@/lib/types';
import { getInvoiceLineItems, isFuelSurchargeLineItem } from '@/lib/utils';
import { DEFAULT_SURCHARGES_AND_FEES } from '@/lib/surcharges-fees-types';
import { resolveServiceCatalogItem, type ServiceCatalogItem } from '@/lib/invoice-services-catalog';
import {
  extractMonthKeyFromDate,
  formatMonthKeyToLabel,
  type FuelSurchargeMode,
  type FuelSurchargeRateRecord,
  type ResolvedMonthlyFuelSurcharge,
} from '@/lib/fuel-surcharge-history';

export interface CreditLineDraft {
  key: string;
  selected: boolean;
  itemId: string;
  itemName: string;
  originalQty: number;
  originalRate: number;
  qty: string;
  rate: string;
  taxItem: string;
  gstApplicable: 'Yes' | 'No';
}

export interface CreditDraftSummary {
  exGst: number;
  gst: number;
  incGst: number;
  selectedCount: number;
  creditType: 'Full' | 'Partial';
}

export interface CreditPayloadLine {
  itemId: string;
  itemName: string;
  quantity: number;
  rate: number;
  originalQuantity: number;
  originalRate: number;
  taxItem: string;
  gstApplicable: 'Yes' | 'No';
}

export function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

export function getInvoiceDocId(invoice: Invoice | Record<string, any> | null | undefined): string {
  if (!invoice) return '';
  return String(
    (invoice as any).docId ||
      invoice.id ||
      (invoice as any).invoiceInternalId ||
      (invoice as any).invoiceInternalID ||
      (invoice as any).documentNumber ||
      ''
  ).trim();
}

export function getInvoiceDisplayNumber(invoice: Invoice | Record<string, any> | null | undefined): string {
  if (!invoice) return '';
  return String(
    (invoice as any).documentNumber ||
      (invoice as any).invoiceDocumentID ||
      (invoice as any).invoiceNumber ||
      (invoice as any).tranId ||
      invoice.id ||
      ''
  ).trim();
}

export function getInvoiceInternalId(invoice: Invoice | Record<string, any> | null | undefined): string {
  if (!invoice) return '';
  return String(
    (invoice as any).invoiceInternalId ||
      (invoice as any).invoiceInternalID ||
      (invoice as any).internalId ||
      ''
  ).trim();
}

export function getInvoiceTotalIncGst(invoice: Invoice | Record<string, any> | null | undefined): number {
  if (!invoice) return 0;
  const raw =
    (invoice as any)?.totalAmountIncGst ??
    (invoice as any)?.totalIncGst ??
    (invoice as any)?.invoiceTotal ??
    (invoice as any)?.totalAmount ??
    (invoice as any)?.amountIncGst ??
    (invoice as any)?.total ??
    0;
  const num =
    typeof raw === 'string'
      ? Number(raw.replace(/[$,\s]/g, '').trim())
      : Number(raw);
  return round2(num);
}

/**
 * Builds editable credit line drafts from an invoice's line items, resolving NetSuite item IDs
 * and preventing duplicate auto-selection of identical NetSuite item IDs.
 */
export function buildCreditLineDrafts(
  invoice: Invoice | Record<string, any> | null | undefined,
  catalogItems: ServiceCatalogItem[] = [],
  options?: { autoSelect?: boolean }
): CreditLineDraft[] {
  if (!invoice) return [];
  const autoSelect = options?.autoSelect !== false;
  const rawLines = getInvoiceLineItems(invoice as Invoice);
  const seenIds = new Set<string>();

  return rawLines.map((item: any, idx: number) => {
    const itemName = String(
      item.service || item.itemName || item.name || item.description || `Item ${idx + 1}`
    ).trim();

    const catalogMatch = resolveServiceCatalogItem(
      {
        itemId: item.itemId || item.netsuiteItemId,
        service: itemName,
        itemName,
        itemCode: item.itemCode || item.code,
      },
      catalogItems
    );

    const rawItemId = String(
      item.itemId ||
        item.netsuiteItemId ||
        catalogMatch?.netsuiteItemId ||
        catalogMatch?.itemId ||
        ''
    ).trim();

    const isFuelLine = isFuelSurchargeLineItem({
      itemId: rawItemId,
      itemName,
      service: itemName,
      code: item.itemCode || item.code,
    });
    const defaultFuelItemId =
      DEFAULT_SURCHARGES_AND_FEES.find((s) => s.id === 'fuel_surcharge')?.netsuiteItemId || '10909';
    const resolvedItemId =
      isFuelLine && (!rawItemId || !/^\d+$/.test(rawItemId))
        ? defaultFuelItemId
        : rawItemId;

    const qtyNum = Number(item.qty ?? item.quantity ?? 1) || 0;
    const rateNum = Number(item.rate ?? item.unitPrice ?? item.itemRate ?? 0) || 0;
    const gstApplicable: 'Yes' | 'No' =
      item.gstApplicable === 'No' ||
      item.gstApplicable === false ||
      String(item.taxItem || '').toUpperCase() === 'GSTFR' ||
      catalogMatch?.gstApplicable === 'No' ||
      catalogMatch?.gstApplicable === false
        ? 'No'
        : 'Yes';

    const taxItem = String(item.taxItem || (gstApplicable === 'No' ? 'GSTFR' : 'GST')).trim();

    const canAutoSelect =
      autoSelect && Boolean(resolvedItemId) && !seenIds.has(resolvedItemId) && qtyNum > 0;
    if (resolvedItemId) seenIds.add(resolvedItemId);

    return {
      key: `${resolvedItemId || itemName}-${idx}`,
      selected: canAutoSelect,
      itemId: resolvedItemId,
      itemName,
      originalQty: qtyNum,
      originalRate: rateNum,
      qty: String(qtyNum),
      rate: rateNum.toFixed(2),
      taxItem,
      gstApplicable,
    };
  });
}

export function getDuplicateSelectedItemIds(lines: CreditLineDraft[]): Set<string> {
  const counts = new Map<string, number>();
  for (const l of lines) {
    if (!l.selected || !l.itemId) continue;
    counts.set(l.itemId, (counts.get(l.itemId) || 0) + 1);
  }
  const dups = new Set<string>();
  for (const [id, count] of counts.entries()) {
    if (count > 1) dups.add(id);
  }
  return dups;
}

export function computeCreditSummary(
  lines: CreditLineDraft[],
  invoiceTotalIncGst: number
): CreditDraftSummary {
  let exGst = 0;
  let gst = 0;
  let selectedCount = 0;

  for (const l of lines) {
    if (!l.selected) continue;
    const qtyNum = Number(l.qty);
    const rateNum = Number(l.rate);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || !Number.isFinite(rateNum) || rateNum < 0) {
      continue;
    }
    selectedCount++;
    const lineEx = round2(qtyNum * rateNum);
    const lineGst = l.gstApplicable === 'Yes' ? round2(lineEx * 0.1) : 0;
    exGst += lineEx;
    gst += lineGst;
  }

  exGst = round2(exGst);
  gst = round2(gst);
  const incGst = round2(exGst + gst);
  const invoiceTotal = round2(invoiceTotalIncGst);
  const creditType = invoiceTotal > 0 && incGst >= invoiceTotal - 0.01 ? 'Full' : 'Partial';

  return { exGst, gst, incGst, selectedCount, creditType };
}

export function validateAndBuildCreditPayloadLines(
  lines: CreditLineDraft[],
  duplicateIds: Set<string>
): { ok: true; payloadLines: CreditPayloadLine[] } | { ok: false; error: string } {
  if (duplicateIds.size > 0) {
    return {
      ok: false,
      error: 'Each NetSuite Item ID can only be selected once on a credit memo.',
    };
  }

  const selectedLines = lines.filter((l) => l.selected);
  if (selectedLines.length === 0) {
    return { ok: false, error: 'Select at least one line item to credit.' };
  }

  const payloadLines: CreditPayloadLine[] = [];
  for (const l of selectedLines) {
    if (!l.itemId) {
      return { ok: false, error: `Line "${l.itemName}" is missing a NetSuite Item ID.` };
    }
    const qtyNum = Number(l.qty);
    const rateNum = Number(l.rate);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      return { ok: false, error: `Quantity for "${l.itemName}" must be greater than 0.` };
    }
    if (!Number.isFinite(rateNum) || rateNum < 0) {
      return { ok: false, error: `Rate for "${l.itemName}" must be 0 or greater.` };
    }
    payloadLines.push({
      itemId: l.itemId,
      itemName: l.itemName,
      quantity: qtyNum,
      rate: rateNum,
      originalQuantity: l.originalQty,
      originalRate: l.originalRate,
      taxItem: l.taxItem,
      gstApplicable: l.gstApplicable,
    });
  }

  return { ok: true, payloadLines };
}

export interface ResolvedInvoiceSurchargeRate {
  rate: number;
  monthKey: string | null;
  monthLabel: string;
  source:
    | 'mailplus_website'
    | 'custom_override'
    | 'exempt'
    | 'invoice_snapshot'
    | 'current_fallback'
    | 'unavailable';
  sourceLabel: string;
}

export function isCreditFuelSurchargeLine(
  line: Pick<CreditLineDraft, 'itemId' | 'itemName'>
): boolean {
  return isFuelSurchargeLineItem({
    itemId: line.itemId,
    itemName: line.itemName,
    service: line.itemName,
  });
}

export function computeSelectedNonFuelExGst(lines: CreditLineDraft[]): number {
  let sum = 0;
  for (const l of lines) {
    if (!l.selected || isCreditFuelSurchargeLine(l)) continue;
    const qtyNum = Number(l.qty);
    const rateNum = Number(l.rate);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || !Number.isFinite(rateNum) || rateNum < 0) {
      continue;
    }
    sum += round2(qtyNum * rateNum);
  }
  return round2(sum);
}

/**
 * Recalculates the Fuel Surcharge line item in a credit draft using the given percentage rate
 * applied to the selected non-fuel line items' ex-GST subtotal.
 */
export function applyFuelSurchargeRateToLines(
  lines: CreditLineDraft[],
  ratePercent: number,
  options?: { autoSelectFuelLine?: boolean }
): CreditLineDraft[] {
  const hasFuelLine = lines.some((l) => isCreditFuelSurchargeLine(l));
  if (!hasFuelLine) return lines;

  const safeRate = Number.isFinite(ratePercent) && ratePercent >= 0 ? ratePercent : 0;
  const nonFuelExGst = computeSelectedNonFuelExGst(lines);
  const fuelAmount =
    nonFuelExGst > 0 && safeRate > 0 ? round2((nonFuelExGst * safeRate) / 100) : 0;
  const autoSelect = options?.autoSelectFuelLine !== false;

  return lines.map((line) => {
    if (!isCreditFuelSurchargeLine(line)) return line;
    const nextSelected = autoSelect
      ? fuelAmount > 0 && Boolean(line.itemId)
      : fuelAmount > 0
        ? line.selected
        : false;
    return {
      ...line,
      qty: '1',
      rate: fuelAmount.toFixed(2),
      selected: nextSelected,
    };
  });
}

/**
 * Resolves the historical fuel surcharge rate (%) that applied to an invoice's billing month.
 */
export function resolveHistoricalSurchargeForInvoice(params: {
  invoice: Invoice | Record<string, any> | null | undefined;
  timeline?: ResolvedMonthlyFuelSurcharge[];
  surchargeRates?: Record<string, FuelSurchargeRateRecord>;
  current?: {
    mode: FuelSurchargeMode;
    customRate: number | null;
  };
}): ResolvedInvoiceSurchargeRate {
  const { invoice, timeline = [], surchargeRates = {}, current } = params;
  const dateCandidate =
    (invoice as any)?.startDate ||
    (invoice as any)?.invoiceDate ||
    (invoice as any)?.billingPeriodStart ||
    (invoice as any)?.createdAt ||
    null;
  const monthKey = extractMonthKeyFromDate(dateCandidate);
  const monthLabel = monthKey ? formatMonthKeyToLabel(monthKey) : '';

  // 1. Customer-specific historical timeline for that billing month
  if (monthKey) {
    const timelineEntry = timeline.find((t) => t.monthKey === monthKey);
    if (timelineEntry && timelineEntry.rate !== null && timelineEntry.rate !== undefined) {
      const rate = round2(Number(timelineEntry.rate));
      let sourceLabel = `Historical · ${timelineEntry.monthLabel} (MailPlus Standard)`;
      if (timelineEntry.rateSource === 'exempt') {
        sourceLabel = `Historical · ${timelineEntry.monthLabel} (Exempt)`;
      } else if (timelineEntry.rateSource === 'custom_override') {
        sourceLabel = `Historical · ${timelineEntry.monthLabel} (Customer Custom Rate)`;
      } else if (timelineEntry.rateSource === 'invoice_snapshot') {
        sourceLabel = `Historical · ${timelineEntry.monthLabel} (Invoice Snapshot)`;
      }
      return {
        rate,
        monthKey,
        monthLabel: timelineEntry.monthLabel,
        source: timelineEntry.rateSource,
        sourceLabel,
      };
    }
  }

  // 2. Explicit fuelSurchargePercent stored on the invoice
  const invPctRaw = (invoice as any)?.fuelSurchargePercent;
  const invPct =
    invPctRaw !== undefined && invPctRaw !== null && Number.isFinite(Number(invPctRaw))
      ? round2(Number(invPctRaw))
      : null;

  if (invPct !== null && invPct > 0) {
    return {
      rate: invPct,
      monthKey,
      monthLabel,
      source: 'invoice_snapshot',
      sourceLabel: monthLabel
        ? `Invoice Snapshot · ${monthLabel}`
        : 'Invoice Snapshot',
    };
  }

  // 3. Back-calculate from invoice line items if a Fuel Surcharge line exists
  const rawLines = getInvoiceLineItems(invoice as Invoice);
  let nonFuelTotal = 0;
  let fuelTotal = 0;
  let hasFuelLine = false;
  for (const item of rawLines) {
    const qty = Number(item.qty ?? 1) || 0;
    const rate = Number(item.rate ?? 0) || 0;
    const lineAmt = round2(qty * rate);
    if (isFuelSurchargeLineItem(item)) {
      hasFuelLine = true;
      fuelTotal += lineAmt;
    } else {
      nonFuelTotal += lineAmt;
    }
  }
  const backCalculated =
    hasFuelLine && nonFuelTotal > 0 && fuelTotal > 0
      ? round2((fuelTotal / nonFuelTotal) * 100)
      : null;

  // 4. Official MailPlus rate for that month
  const officialRecord = monthKey ? surchargeRates[monthKey] : undefined;
  if (officialRecord && typeof officialRecord.rate === 'number') {
    const officialRate = round2(officialRecord.rate);
    if (backCalculated !== null && Math.abs(backCalculated - officialRate) > 0.25) {
      return {
        rate: backCalculated,
        monthKey,
        monthLabel,
        source: 'invoice_snapshot',
        sourceLabel: monthLabel
          ? `Invoice Snapshot · ${monthLabel}`
          : 'Invoice Snapshot',
      };
    }
    if ((invoice as any)?.includeFuelSurcharge === false || (current?.mode === 'exempt' && !hasFuelLine)) {
      return {
        rate: 0,
        monthKey,
        monthLabel,
        source: 'exempt',
        sourceLabel: monthLabel
          ? `Historical · ${monthLabel} (Exempt)`
          : 'Exempt',
      };
    }
    return {
      rate: officialRate,
      monthKey,
      monthLabel,
      source: 'mailplus_website',
      sourceLabel: monthLabel
        ? `Historical · ${monthLabel} (MailPlus Standard)`
        : 'MailPlus Standard',
    };
  }

  if (backCalculated !== null) {
    return {
      rate: backCalculated,
      monthKey,
      monthLabel,
      source: 'invoice_snapshot',
      sourceLabel: monthLabel
        ? `Invoice Snapshot · ${monthLabel}`
        : 'Invoice Snapshot',
    };
  }

  // 5. Fallback to current customer setting
  if (current?.mode === 'exempt') {
    return {
      rate: 0,
      monthKey,
      monthLabel,
      source: 'exempt',
      sourceLabel: 'Customer Setting (Exempt)',
    };
  }
  if (current?.mode === 'custom' && current.customRate !== null) {
    return {
      rate: round2(current.customRate),
      monthKey,
      monthLabel,
      source: 'current_fallback',
      sourceLabel: 'Customer Custom Rate',
    };
  }

  return {
    rate: 0,
    monthKey,
    monthLabel,
    source: 'unavailable',
    sourceLabel: 'Rate unavailable',
  };
}
