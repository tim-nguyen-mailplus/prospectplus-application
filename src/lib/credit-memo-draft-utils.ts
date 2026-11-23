import type { Invoice } from '@/lib/types';
import { getInvoiceLineItems } from '@/lib/utils';
import { resolveServiceCatalogItem, type ServiceCatalogItem } from '@/lib/invoice-services-catalog';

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

    const resolvedItemId = String(
      item.itemId ||
        item.netsuiteItemId ||
        catalogMatch?.netsuiteItemId ||
        catalogMatch?.itemId ||
        ''
    ).trim();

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
