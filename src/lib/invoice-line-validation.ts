import { isAccountAdminFeeLineItem, isFuelSurchargeLineItem } from '@/lib/utils';
import { isCogsLineItem } from '@/lib/invoice-services-catalog';

export interface BillableLineItemsSummary {
  billableLines: any[];
  billableLineCount: number;
  billableLinesTotal: number;
  hasNonZeroBillableTotal: boolean;
}

export interface InvoiceLineValidationResult {
  valid: boolean;
  billableLineCount: number;
  billableLinesTotal: number;
  error?: string;
}

function parseLineAmount(line: any): number {
  if (!line || typeof line !== 'object') return 0;
  if (line.amount !== undefined && line.amount !== null && line.amount !== '') {
    const parsedAmount =
      typeof line.amount === 'number' ? line.amount : parseFloat(String(line.amount));
    if (Number.isFinite(parsedAmount)) return parsedAmount;
  }
  const qty = typeof line.qty === 'number' ? line.qty : parseFloat(String(line.qty ?? '0'));
  const rate = typeof line.rate === 'number' ? line.rate : parseFloat(String(line.rate ?? '0'));
  if (Number.isFinite(qty) && Number.isFinite(rate)) {
    return qty * rate;
  }
  return 0;
}

/**
 * Calculates the subtotal of invoice line items excluding fuel surcharge and
 * account administration fee lines.
 */
export function calculateBillableLineItemsTotal(lines: any[]): BillableLineItemsSummary {
  const safeLines = Array.isArray(lines) ? lines : [];
  const billableLines = safeLines.filter(
    (line) => !isFuelSurchargeLineItem(line) && !isAccountAdminFeeLineItem(line)
  );
  const rawTotal = billableLines.reduce((sum, line) => sum + parseLineAmount(line), 0);
  const billableLinesTotal = Number(rawTotal.toFixed(2));

  return {
    billableLines,
    billableLineCount: billableLines.length,
    billableLinesTotal,
    hasNonZeroBillableTotal: billableLines.length > 0 && billableLinesTotal > 0,
  };
}

export interface ValidateInvoiceLineItemsOptions {
  mode?: 'create' | 'update';
}

/**
 * Validates that an invoice being created or updated has at least one billable line item
 * and a total amount greater than $0.00 excluding fuel surcharge and admin fee.
 */
export function validateInvoiceLineItemsTotal(
  lines: any[],
  options: ValidateInvoiceLineItemsOptions = {}
): InvoiceLineValidationResult {
  const mode = options.mode === 'update' ? 'update' : 'create';
  const { billableLineCount, billableLinesTotal } = calculateBillableLineItemsTotal(lines);

  if (billableLineCount === 0) {
    return {
      valid: false,
      billableLineCount,
      billableLinesTotal,
      error:
        mode === 'update'
          ? 'At least one service or extra line item is required. Invoices cannot be updated with only an administration fee or fuel surcharge.'
          : 'At least one service or extra line item is required. Invoices cannot be created with only an administration fee or fuel surcharge.',
    };
  }

  if (billableLinesTotal <= 0) {
    return {
      valid: false,
      billableLineCount,
      billableLinesTotal,
      error:
        mode === 'update'
          ? 'Line items total (excluding fuel surcharge and administration fee) cannot be $0.00. Please ensure at least one service or extra line item has an amount greater than $0.00 before updating an invoice.'
          : 'Line items total (excluding fuel surcharge and administration fee) cannot be $0.00. Please ensure at least one service or extra line item has an amount greater than $0.00 before creating an invoice.',
    };
  }

  return {
    valid: true,
    billableLineCount,
    billableLinesTotal,
  };
}

export interface CogsMemoValidationResult {
  valid: boolean;
  missingMemoLines: Array<{ id?: string; itemName: string }>;
  error?: string;
}

/**
 * Validates that every COGS (GST) and COGS (No GST) line item has a non-empty Memo (`itemDetails`).
 */
export function validateCogsLineItemMemos(lines: any[]): CogsMemoValidationResult {
  const safeLines = Array.isArray(lines) ? lines : [];
  const missingMemoLines: Array<{ id?: string; itemName: string }> = [];

  for (const line of safeLines) {
    if (!isCogsLineItem(line)) continue;
    const memo = String(line?.itemDetails ?? '').trim();
    if (!memo) {
      const itemName = String(
        line?.itemName || line?.service || line?.displayName || line?.itemCode || line?.code || 'COGS'
      ).trim();
      missingMemoLines.push({
        ...(line?.id !== undefined ? { id: String(line.id) } : {}),
        itemName,
      });
    }
  }

  if (missingMemoLines.length > 0) {
    const uniqueNames = Array.from(new Set(missingMemoLines.map((l) => l.itemName)));
    return {
      valid: false,
      missingMemoLines,
      error: `Memo is required for ${uniqueNames.join(' and ')} line ${missingMemoLines.length === 1 ? 'item' : 'items'}. Please enter a memo before creating the invoice.`,
    };
  }

  return {
    valid: true,
    missingMemoLines: [],
  };
}
