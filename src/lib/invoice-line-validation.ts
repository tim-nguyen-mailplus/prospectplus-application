import { isAccountAdminFeeLineItem, isFuelSurchargeLineItem } from '@/lib/utils';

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

/**
 * Validates that an invoice being created has at least one billable line item
 * and a total amount greater than $0.00 excluding fuel surcharge and admin fee.
 */
export function validateInvoiceLineItemsTotal(lines: any[]): InvoiceLineValidationResult {
  const { billableLineCount, billableLinesTotal } = calculateBillableLineItemsTotal(lines);

  if (billableLineCount === 0) {
    return {
      valid: false,
      billableLineCount,
      billableLinesTotal,
      error:
        'At least one service or extra line item is required. Invoices cannot be created with only an administration fee or fuel surcharge.',
    };
  }

  if (billableLinesTotal <= 0) {
    return {
      valid: false,
      billableLineCount,
      billableLinesTotal,
      error:
        'Line items total (excluding fuel surcharge and administration fee) cannot be $0.00. Please ensure at least one service or extra line item has an amount greater than $0.00 before creating an invoice.',
    };
  }

  return {
    valid: true,
    billableLineCount,
    billableLinesTotal,
  };
}
