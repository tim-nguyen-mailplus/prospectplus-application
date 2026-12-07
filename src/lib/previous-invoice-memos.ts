import type { Invoice } from './types';
import { areSameServiceItem } from './invoice-services-catalog';

export interface PreviousServiceMemoSuggestion {
  lineId: string;
  itemName: string;
  itemCode?: string;
  memo: string;
  currentMemo: string;
  sourceMonthLabel: string;
  sourceInvoiceNumber: string;
}

export interface DraftLineForMemoCheck {
  id: string;
  itemId?: string;
  itemCode?: string;
  itemName?: string;
  displayName?: string;
  itemType: 'service' | 'extra';
  itemDetails?: string;
}

const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function isSystemFeeLine(item: any): boolean {
  const id = String(item?.itemId || '').toLowerCase().trim();
  const code = String(item?.itemCode || item?.code || '').toLowerCase().trim();
  const name = String(item?.itemName || item?.displayName || item?.service || '').toLowerCase().trim();

  if (
    id === 'fuel_surcharge' ||
    id.includes('fuel_surcharge') ||
    code === 'fuel_surcharge' ||
    code.includes('fuel_surcharge') ||
    name.includes('fuel surcharge')
  ) {
    return true;
  }

  if (
    id === '10909' ||
    id === 'admin_fee' ||
    code === 'admin_fee' ||
    name.includes('account administration fee') ||
    name.includes('administration fee') ||
    name === 'admin fee'
  ) {
    return true;
  }

  return false;
}

function formatInvoiceMonthLabel(inv: Invoice): string {
  const candidates = [inv.periodEndDate, inv.periodStartDate, inv.invoiceDate];
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (!clean) continue;

    // YYYY-MM-DD or YYYY-MM
    const isoMatch = clean.match(/^(\d{4})-(\d{2})/);
    if (isoMatch) {
      const year = isoMatch[1];
      const monthIdx = parseInt(isoMatch[2], 10) - 1;
      if (monthIdx >= 0 && monthIdx < 12) {
        return `${MONTH_NAMES_SHORT[monthIdx]} ${year}`;
      }
    }

    // DD/MM/YYYY
    const dmyMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (dmyMatch) {
      const monthIdx = parseInt(dmyMatch[2], 10) - 1;
      const year = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
      if (monthIdx >= 0 && monthIdx < 12) {
        return `${MONTH_NAMES_SHORT[monthIdx]} ${year}`;
      }
    }
  }
  return 'Previous Month';
}

/**
 * Checks previous months' invoices (expected newest-first) for non-empty memos (`itemDetails`)
 * on service line items that match the current draft invoice's service line items.
 *
 * Returns at most one suggestion per current draft service line (from the most recent prior invoice
 * that had a memo for that service), omitting any line whose current memo already matches.
 */
export function findPreviousServiceMemoSuggestions(
  previousInvoices: Invoice[],
  currentLines: DraftLineForMemoCheck[],
  options?: {
    catalog?: any[];
    skipLinesWithExistingMemo?: boolean;
  }
): PreviousServiceMemoSuggestion[] {
  if (!Array.isArray(previousInvoices) || previousInvoices.length === 0) return [];
  if (!Array.isArray(currentLines) || currentLines.length === 0) return [];

  const catalog = options?.catalog;
  const skipLinesWithExistingMemo = Boolean(options?.skipLinesWithExistingMemo);
  const serviceLines = currentLines.filter(
    (line) => line.itemType === 'service' && !isSystemFeeLine(line)
  );
  if (serviceLines.length === 0) return [];

  const matchedByLineId = new Map<string, PreviousServiceMemoSuggestion>();

  for (const inv of previousInvoices) {
    if (matchedByLineId.size >= serviceLines.length) break;

    const rawItems = Array.isArray(inv?.items) && inv.items.length > 0
      ? inv.items
      : Array.isArray((inv as any)?.lines)
        ? (inv as any).lines
        : [];
    if (rawItems.length === 0) continue;

    const sourceMonthLabel = formatInvoiceMonthLabel(inv);
    const sourceInvoiceNumber = String(
      inv.invoiceDocumentID || inv.documentId || inv.id || ''
    ).trim();

    for (const prevItem of rawItems) {
      if (!prevItem || isSystemFeeLine(prevItem)) continue;
      const prevMemo = String(prevItem.itemDetails || '').trim();
      if (!prevMemo) continue;

      for (const draftLine of serviceLines) {
        if (matchedByLineId.has(draftLine.id)) continue;

        const currentMemo = String(draftLine.itemDetails || '').trim();
        if (skipLinesWithExistingMemo && currentMemo.length > 0) continue;
        if (currentMemo === prevMemo) continue;

        if (areSameServiceItem(prevItem, draftLine, catalog)) {
          matchedByLineId.set(draftLine.id, {
            lineId: draftLine.id,
            itemName: draftLine.displayName || draftLine.itemName || draftLine.itemCode || 'Service',
            itemCode: draftLine.itemCode,
            memo: prevMemo,
            currentMemo,
            sourceMonthLabel,
            sourceInvoiceNumber,
          });
        }
      }
    }
  }

  // Preserve the order of lines in the current invoice
  const suggestions: PreviousServiceMemoSuggestion[] = [];
  for (const draftLine of serviceLines) {
    const match = matchedByLineId.get(draftLine.id);
    if (match) suggestions.push(match);
  }
  return suggestions;
}
