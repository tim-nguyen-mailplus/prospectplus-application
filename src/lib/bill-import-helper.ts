/**
 * Shared helper utilities for parsing, grouping, and formatting Franchisee Bills (Vendor Bills)
 * and linking them to Customer Invoices in Firestore.
 */

import { parseDateString } from './utils';

export interface RawBillRow {
  [key: string]: any;
}

export interface BillImportLineItem {
  lineNumber?: number;
  item: string;
  itemName: string;
  service?: string;
  qty: number;
  quantity: number;
  rate: number; // Franchisee unit rate earned after Head Office margin (Ex GST)
  amount: number; // Franchisee line total earned (Ex GST) from Amount (Gross)
  customerUnitRate: number; // Full 100% rate shown to customer (from Memo e.g. @ $21.00)
  customerLineTotalExGst: number; // 100% customer line total (qty * customerUnitRate)
  franchisorRetainedExGst?: number; // Head Office / franchisor retained margin
  commissionPercentageEffective?: number; // (amount / customerLineTotalExGst) * 100
  memo?: string;
  account?: string;
  gstApplicable?: boolean;
}

export interface GroupedBillImportPayload {
  billDocumentNumber: string;
  billInternalId?: string;
  invoiceDocumentNumber: string;
  invoiceInternalId?: string;
  customerInternalId?: string;
  companyName?: string;
  franchiseeName: string;
  franchiseeId?: string;
  billDate: string; // ISO format: YYYY-MM-DD
  rawBillDate?: string;
  dueDate?: string;
  rawDueDate?: string;
  billStatus?: string;
  subtotalExGst: number; // Franchisee bill total earned (Ex GST)
  customerInvoiceSubtotalExGst?: number; // Customer 100% invoice total (Ex GST)
  franchisorRetainedExGst?: number; // Head Office retained margin
  gstTotal: number;
  totalIncGst: number;
  lineItems: BillImportLineItem[];
}

export interface BillColumnMapping {
  [key: string]: string; // internal field key -> CSV header name
}

export interface StandardBillField {
  key: string;
  label: string;
  required: boolean;
  isCalculated?: boolean;
  calculatedBadge?: string;
  calculatedDefaultLabel?: string;
  description: string;
  aliases: string[];
}

export interface ParsedBillMemo {
  isTaxLine: boolean;
  serviceName: string;
  qty: number;
  customerUnitRate: number;
  customerLineTotalExGst: number;
}

export const STANDARD_BILL_FIELDS: StandardBillField[] = [
  {
    key: 'billDocumentNumber',
    label: 'Bill Document Number',
    required: true,
    description: 'Unique vendor bill document number or NetSuite bill reference (e.g. BILL109283 or 5514436).',
    aliases: [
      'bill document number',
      'bill document id',
      'bill internal id',
      'internal id',
      'bill #',
      'bill number',
      'vendor bill #',
      'transaction id',
      'bill id',
      'bill id / doc #',
      'tranid',
      'docnumber'
    ]
  },
  {
    key: 'invoiceDocumentNumber',
    label: 'Invoice Document Number',
    required: true,
    description: 'Linked customer invoice document number or internal reference (e.g. Invoice #INV1330942).',
    aliases: [
      'invoice number',
      'invoice document number',
      'invoice document id',
      'invoice #',
      'linked invoice',
      'linked invoice #',
      'customer invoice #',
      'document number',
      'invoicenumber',
      'invoice ref'
    ]
  },
  {
    key: 'franchiseeName',
    label: 'Franchisee Name',
    required: true,
    description: 'Name or territory name of the franchisee / vendor.',
    aliases: [
      'linked franchisee',
      'franchisee',
      'franchisee name',
      'vendor',
      'vendor name',
      'supplier',
      'supplier name',
      'franchise territory',
      'territory',
      'entity',
      'franchisee territory'
    ]
  },
  {
    key: 'franchiseeId',
    label: 'Franchisee / Vendor Internal ID',
    required: false,
    description: 'Optional NetSuite Vendor / Franchisee Internal ID (e.g. 1818654) for historical attribution.',
    aliases: [
      'franchisee id',
      'franchiseeid',
      'franchisee internal id',
      'vendor id',
      'vendor internal id',
      'supplier id',
      'entity id',
      'entity internal id'
    ]
  },
  {
    key: 'billDate',
    label: 'Bill Date',
    required: true,
    description: 'Date of the vendor bill (e.g. DD/MM/YYYY or YYYY-MM-DD).',
    aliases: [
      'bill date',
      'invoice date',
      'date',
      'transaction date',
      'vendor bill date',
      'trandate'
    ]
  },
  {
    key: 'amount',
    label: 'Amount (Gross)',
    required: true,
    description: 'Franchisee earned amount after minusing Head Office margin (Ex GST).',
    aliases: [
      'amount (gross)',
      'amount gross',
      'amount',
      'amount (ex gst)',
      'amount ex gst',
      'amount (net)',
      'net amount',
      'subtotal',
      'bill amount',
      'line amount',
      'item amount'
    ]
  },
  {
    key: 'memo',
    label: 'Memo (Service & Rates)',
    required: false,
    description: 'Memo line containing service item, quantity, and 100% customer rate (e.g. 4 x Service @ $21.00).',
    aliases: [
      'memo',
      'line memo',
      'item description',
      'service description',
      'description',
      'transaction memo'
    ]
  },
  {
    key: 'account',
    label: 'Account',
    required: false,
    description: 'GL account name or code (e.g. 31110 COGS or 20140 GST Payable).',
    aliases: [
      'account',
      'gl account',
      'account number',
      'account name'
    ]
  },
  {
    key: 'taxItem',
    label: 'Tax Item',
    required: false,
    description: 'Tax code or tax item indicator (e.g. GST).',
    aliases: [
      'tax item',
      'tax code',
      'tax'
    ]
  },
  {
    key: 'customerInternalId',
    label: 'Customer Internal ID',
    required: false,
    description: 'NetSuite Customer Internal ID or Company ID in database (e.g. 597 or 411787).',
    aliases: [
      'customer internal id',
      'customer internalid',
      'customer id',
      'customer int',
      'client id',
      'entity id',
      'company id'
    ]
  },
  {
    key: 'companyName',
    label: 'Customer Name',
    required: false,
    description: 'Name of the billed customer/client company.',
    aliases: [
      'customer name',
      'company name',
      'client name',
      'company',
      'customer'
    ]
  },
  {
    key: 'billStatus',
    label: 'Bill Status',
    required: false,
    description: 'Status of the bill (e.g. Open, Paid In Full, Approved).',
    aliases: [
      'bill status',
      'status',
      'approval status',
      'payment status'
    ]
  },
  {
    key: 'billInternalId',
    label: 'Bill Internal ID',
    required: false,
    description: 'NetSuite Internal ID for the vendor bill.',
    aliases: [
      'bill internal id',
      'bill internalid'
    ]
  },
  {
    key: 'invoiceInternalId',
    label: 'Invoice Internal ID',
    required: false,
    description: 'NetSuite Internal ID for the customer invoice.',
    aliases: [
      'invoice internal id',
      'invoice internalid'
    ]
  },
  {
    key: 'gstAmount',
    label: 'GST Amount',
    required: false,
    isCalculated: true,
    calculatedBadge: 'Auto-calculated',
    calculatedDefaultLabel: 'Auto-calculated (from Tax row or 10%)',
    description: 'Auto-calculated from CSV Tax rows (or 10% of subtotal). Mapping a column is optional.',
    aliases: [
      'gst amount',
      'gst',
      'tax amount',
      'vat',
      'gst total'
    ]
  },
  {
    key: 'totalAmount',
    label: 'Total Amount (Inc GST)',
    required: false,
    isCalculated: true,
    calculatedBadge: 'Auto-calculated',
    calculatedDefaultLabel: 'Auto-calculated (Subtotal + GST)',
    description: 'Auto-calculated as Subtotal (Ex GST) + GST Amount. Mapping a column is optional.',
    aliases: [
      'total amount',
      'total (inc gst)',
      'total inc gst',
      'gross amount',
      'total',
      'bill total'
    ]
  },
  {
    key: 'dueDate',
    label: 'Due Date',
    required: false,
    description: 'Payment due date for the vendor bill.',
    aliases: [
      'due date',
      'bill due date',
      'payment due date'
    ]
  }
];

/**
 * Normalizes an arbitrary text string for fuzzy alias comparison.
 */
function normalizeHeaderName(header: string): string {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[_\-\.]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Automatically detects column mappings between CSV headers and standard bill fields.
 */
export function autoDetectBillColumnMappings(csvHeaders: string[]): BillColumnMapping {
  const mapping: BillColumnMapping = {};
  const normalizedCsvHeaders = csvHeaders.map((h) => ({
    original: h,
    normalized: normalizeHeaderName(h)
  }));

  for (const field of STANDARD_BILL_FIELDS) {
    // 1. Exact match on field.key or field.label
    const exact = normalizedCsvHeaders.find(
      (h) =>
        h.normalized === normalizeHeaderName(field.key) ||
        h.normalized === normalizeHeaderName(field.label)
    );
    if (exact) {
      mapping[field.key] = exact.original;
      continue;
    }

    // 2. Match against aliases
    const aliasMatch = normalizedCsvHeaders.find((h) =>
      field.aliases.some((alias) => h.normalized === normalizeHeaderName(alias))
    );
    if (aliasMatch) {
      mapping[field.key] = aliasMatch.original;
      continue;
    }

    // 3. Substring match fallback for key words
    const subMatch = normalizedCsvHeaders.find((h) =>
      field.aliases.some(
        (alias) => alias.length > 4 && h.normalized.includes(normalizeHeaderName(alias))
      )
    );
    if (subMatch && !Object.values(mapping).includes(subMatch.original)) {
      mapping[field.key] = subMatch.original;
    }
  }

  return mapping;
}

/**
 * Safely parses financial numbers from CSV values, removing currency symbols,
 * commas, spaces, and converting accounting parenthesized negatives (e.g. `(12.50)` -> `-12.50`).
 */
export function parseFinancialNumber(val: any): number {
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }
  if (!val) return 0;

  let cleaned = String(val).trim();
  const isNegative = /^\(.*\)$/.test(cleaned) || cleaned.startsWith('-');
  cleaned = cleaned.replace(/[$\s,\(\)]/g, '');

  const num = parseFloat(cleaned);
  if (isNaN(num)) return 0;
  return isNegative ? -Math.abs(num) : num;
}

/**
 * Normalizes date to ISO format YYYY-MM-DD.
 */
export function formatBillDate(dateVal: any): string {
  if (!dateVal) return '';
  const parsed = parseDateString(String(dateVal).trim());
  if (!parsed || isNaN(parsed.getTime())) {
    return String(dateVal).trim();
  }
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes an invoice number from CSV values, stripping prefixes like "Invoice #" or "Invoice".
 * Example: "Invoice #INV1330942" -> "INV1330942"
 * Example: "Invoice #5514435" -> "5514435"
 */
export function cleanInvoiceNumber(invNum: any): string {
  if (!invNum) return '';
  return String(invNum)
    .trim()
    .replace(/^Invoice\s*#?\s*/i, '')
    .trim();
}

/**
 * Parses the NetSuite Memo column into structured service items, quantity,
 * and 100% customer rate. Detects tax lines (e.g. "Tax").
 *
 * Example Memo: "4 x Pick up and Delivery from PO @ $21.00"
 *   -> qty: 4, service: "Pick up and Delivery from PO", customerUnitRate: 21.00
 * Example Tax Memo: "Tax"
 *   -> isTaxLine: true
 */
export function parseBillMemo(
  memoRaw: string,
  lineAmount: number,
  accountRaw?: string
): ParsedBillMemo {
  const memo = String(memoRaw || '').trim();
  const account = String(accountRaw || '').trim().toLowerCase();

  // 1. Detect GST / Tax Line
  if (
    memo.toLowerCase() === 'tax' ||
    memo.toLowerCase().startsWith('tax') ||
    account.includes('20140') ||
    account.includes('gst payable') ||
    account.includes('gst paid')
  ) {
    return {
      isTaxLine: true,
      serviceName: 'GST Tax',
      qty: 1,
      customerUnitRate: lineAmount,
      customerLineTotalExGst: lineAmount
    };
  }

  // 2. Pattern: "<Qty> x <Service Name> @ $<Customer Rate>"
  // Example: "4 x Pick up and Delivery from PO @ $21.00"
  // Example: "1 x Registered Post @ $2.10"
  // Example: "1 x Account Administration Fee @ $9.00"
  // Example: "1 x Fuel Surcharge @ $31.49"
  const fullMatch = memo.match(/^(\d+(?:\.\d+)?)\s*[xX]\s*(.*?)\s*@\s*\$?\s*([\d,]+(?:\.\d+)?)$/);
  if (fullMatch) {
    const parsedQty = parseFloat(fullMatch[1]);
    const qty = Number.isFinite(parsedQty) ? parsedQty : 1;
    const serviceName = fullMatch[2].trim();
    const customerUnitRate = parseFinancialNumber(fullMatch[3]);
    const customerLineTotalExGst = Number((qty * customerUnitRate).toFixed(2));
    return {
      isTaxLine: false,
      serviceName: serviceName || 'Delivery Services',
      qty,
      customerUnitRate,
      customerLineTotalExGst
    };
  }

  // 3. Pattern with Qty only: "<Qty> x <Service Name>"
  // Example: "4 x Pick up and Delivery from PO"
  const qtyMatch = memo.match(/^(\d+(?:\.\d+)?)\s*[xX]\s*(.*)$/);
  if (qtyMatch) {
    const parsedQty = parseFloat(qtyMatch[1]);
    const qty = Number.isFinite(parsedQty) ? parsedQty : 1;
    const serviceName = qtyMatch[2].trim();
    const customerUnitRate = qty > 0 && lineAmount > 0 ? Number((lineAmount / qty).toFixed(2)) : 0;
    return {
      isTaxLine: false,
      serviceName: serviceName || 'Delivery Services',
      qty,
      customerUnitRate,
      customerLineTotalExGst: lineAmount
    };
  }

  // 4. Pattern with Rate only: "<Service Name> @ $<Customer Rate>"
  const rateMatch = memo.match(/^(.*?)\s*@\s*\$?\s*([\d,]+(?:\.\d+)?)$/);
  if (rateMatch) {
    const serviceName = rateMatch[1].trim();
    const customerUnitRate = parseFinancialNumber(rateMatch[2]);
    return {
      isTaxLine: false,
      serviceName: serviceName || 'Delivery Services',
      qty: 1,
      customerUnitRate,
      customerLineTotalExGst: customerUnitRate
    };
  }

  // 5. Fallback: Memo as freeform service name
  return {
    isTaxLine: false,
    serviceName: memo || 'Delivery / Commission Services',
    qty: 1,
    customerUnitRate: lineAmount,
    customerLineTotalExGst: lineAmount
  };
}

/**
 * Groups raw CSV rows into distinct Bill documents.
 * Extracts service items, quantities, and customer rates from the Memo column,
 * separates tax lines into GST totals, and computes franchisor retained margin.
 */
export function groupCsvRowsIntoBills(
  rows: RawBillRow[],
  mapping: BillColumnMapping
): GroupedBillImportPayload[] {
  const billMap = new Map<
    string,
    {
      payload: GroupedBillImportPayload;
      hasExplicitTaxRows: boolean;
      explicitTaxSum: number;
      explicitColumnGst?: number;
      explicitColumnTotal?: number;
    }
  >();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || Object.keys(row).length === 0) continue;

    // Extract mapped values
    const rawBillNum = mapping.billDocumentNumber ? row[mapping.billDocumentNumber] : '';
    const rawBillInternalId = mapping.billInternalId ? row[mapping.billInternalId] : '';
    const rawInvNum = mapping.invoiceDocumentNumber ? row[mapping.invoiceDocumentNumber] : '';
    const rawInvInternalId = mapping.invoiceInternalId ? row[mapping.invoiceInternalId] : '';
    const rawCustId = mapping.customerInternalId ? row[mapping.customerInternalId] : '';
    const rawCompName = mapping.companyName ? row[mapping.companyName] : '';
    const rawFranName = mapping.franchiseeName ? row[mapping.franchiseeName] : '';
    const rawFranId = mapping.franchiseeId ? row[mapping.franchiseeId] : '';
    const rawDate = mapping.billDate ? row[mapping.billDate] : '';
    const rawDueDate = mapping.dueDate ? row[mapping.dueDate] : '';
    const rawStatus = mapping.billStatus ? row[mapping.billStatus] : '';
    const rawAmount = mapping.amount ? row[mapping.amount] : '';
    const rawGst = mapping.gstAmount ? row[mapping.gstAmount] : '';
    const rawTotal = mapping.totalAmount ? row[mapping.totalAmount] : '';
    const rawMemo = mapping.memo ? row[mapping.memo] : '';
    const rawAccount = mapping.account ? row[mapping.account] : '';

    const billDocumentNumber = String(rawBillNum || rawBillInternalId || `BILL_ROW_${i + 1}`).trim();
    const invoiceDocumentNumber = cleanInvoiceNumber(rawInvNum || rawInvInternalId || '');
    const franchiseeName = String(rawFranName || '').trim();
    const franchiseeId = String(rawFranId || '').trim();

    // Grouping key: uniquely identifies this vendor bill
    const groupingKey = billDocumentNumber.toLowerCase();

    const lineAmount = parseFinancialNumber(rawAmount);
    const parsedMemo = parseBillMemo(rawMemo, lineAmount, rawAccount);

    if (!billMap.has(groupingKey)) {
      billMap.set(groupingKey, {
        payload: {
          billDocumentNumber,
          billInternalId: rawBillInternalId ? String(rawBillInternalId).trim() : undefined,
          invoiceDocumentNumber,
          invoiceInternalId: rawInvInternalId ? String(rawInvInternalId).trim() : undefined,
          customerInternalId: rawCustId ? String(rawCustId).trim() : undefined,
          companyName: rawCompName ? String(rawCompName).trim() : undefined,
          franchiseeName,
          ...(franchiseeId ? { franchiseeId } : {}),
          billDate: formatBillDate(rawDate),
          rawBillDate: rawDate ? String(rawDate).trim() : undefined,
          dueDate: rawDueDate ? formatBillDate(rawDueDate) : undefined,
          rawDueDate: rawDueDate ? String(rawDueDate).trim() : undefined,
          billStatus: rawStatus ? String(rawStatus).trim() : 'Open',
          subtotalExGst: 0,
          customerInvoiceSubtotalExGst: 0,
          franchisorRetainedExGst: 0,
          gstTotal: 0,
          totalIncGst: 0,
          lineItems: []
        },
        hasExplicitTaxRows: false,
        explicitTaxSum: 0
      });
    }

    const billEntry = billMap.get(groupingKey)!;
    const bill = billEntry.payload;

    // Fill in any missing bill metadata from subsequent rows
    if (!bill.invoiceDocumentNumber && invoiceDocumentNumber) {
      bill.invoiceDocumentNumber = invoiceDocumentNumber;
    }
    if (!bill.customerInternalId && rawCustId) {
      bill.customerInternalId = String(rawCustId).trim();
    }
    if (!bill.companyName && rawCompName) {
      bill.companyName = String(rawCompName).trim();
    }
    if (!bill.franchiseeName && franchiseeName) {
      bill.franchiseeName = franchiseeName;
    }
    if (!bill.franchiseeId && franchiseeId) {
      bill.franchiseeId = franchiseeId;
    }

    // Track explicit column GST / Total if mapped by user
    if (mapping.gstAmount && rawGst) {
      const explicitGstVal = parseFinancialNumber(rawGst);
      if (explicitGstVal > 0) {
        billEntry.explicitColumnGst = explicitGstVal;
      }
    }
    if (mapping.totalAmount && rawTotal) {
      const explicitTotalVal = parseFinancialNumber(rawTotal);
      if (explicitTotalVal > 0) {
        billEntry.explicitColumnTotal = explicitTotalVal;
      }
    }

    // Check if this row is a Tax / GST line
    if (parsedMemo.isTaxLine) {
      billEntry.hasExplicitTaxRows = true;
      billEntry.explicitTaxSum = Number((billEntry.explicitTaxSum + lineAmount).toFixed(2));
      continue; // Do NOT add as a service line item
    }

    // Standard Service Line Item
    const qty = parsedMemo.qty;
    const customerUnitRate = parsedMemo.customerUnitRate;
    const customerLineTotalExGst = parsedMemo.customerLineTotalExGst;
    const franchiseeAmount = lineAmount; // Value franchisee earns after minusing Head Office margin (Ex GST)
    const franchiseeRate = Number((franchiseeAmount / qty).toFixed(4));
    const franchisorRetained = Number((customerLineTotalExGst - franchiseeAmount).toFixed(2));
    const commissionPercent =
      customerLineTotalExGst > 0
        ? Number(((franchiseeAmount / customerLineTotalExGst) * 100).toFixed(2))
        : 100;

    const lineItem: BillImportLineItem = {
      lineNumber: bill.lineItems.length + 1,
      item: parsedMemo.serviceName,
      itemName: parsedMemo.serviceName,
      service: parsedMemo.serviceName,
      qty,
      quantity: qty,
      rate: franchiseeRate,
      amount: franchiseeAmount,
      customerUnitRate,
      customerLineTotalExGst,
      franchisorRetainedExGst: franchisorRetained,
      commissionPercentageEffective: commissionPercent,
      memo: rawMemo ? String(rawMemo).trim() : undefined,
      account: rawAccount ? String(rawAccount).trim() : undefined,
      gstApplicable: true
    };

    bill.lineItems.push(lineItem);
    bill.subtotalExGst = Number((bill.subtotalExGst + franchiseeAmount).toFixed(2));
    bill.customerInvoiceSubtotalExGst = Number(
      ((bill.customerInvoiceSubtotalExGst || 0) + customerLineTotalExGst).toFixed(2)
    );
    bill.franchisorRetainedExGst = Number(
      ((bill.franchisorRetainedExGst || 0) + franchisorRetained).toFixed(2)
    );
  }

  // Finalize totals and GST for all compiled bills
  const results: GroupedBillImportPayload[] = [];
  for (const entry of billMap.values()) {
    const bill = entry.payload;

    if (entry.explicitColumnGst !== undefined) {
      bill.gstTotal = entry.explicitColumnGst;
    } else if (entry.hasExplicitTaxRows) {
      bill.gstTotal = entry.explicitTaxSum;
    } else {
      bill.gstTotal = Number((bill.subtotalExGst * 0.1).toFixed(2));
    }

    if (entry.explicitColumnTotal !== undefined) {
      bill.totalIncGst = entry.explicitColumnTotal;
    } else {
      bill.totalIncGst = Number((bill.subtotalExGst + bill.gstTotal).toFixed(2));
    }

    results.push(bill);
  }

  return results;
}

/**
 * Generates sample CSV content matching NetSuite vendor bill export format.
 */
export function generateSampleBillCSV(): string {
  const headers = [
    'Internal ID',
    'Invoice Internal ID',
    'Invoice Number',
    'Customer Internal ID',
    'Customer Name',
    'Linked Franchisee',
    'Invoice Date',
    'Bill Internal ID',
    'Bill Status',
    'Account',
    'Amount (Gross)',
    'Tax Item',
    'Memo',
    'Bill Amount (inc GST)'
  ];

  const rows = [
    [
      '5514436',
      '5514435',
      'Invoice #INV1330942',
      '597',
      '1300 Rubbish',
      'Bondi Junction',
      '31/10/2026',
      '5514436',
      'Open',
      '31110 COGS : Subcontractors',
      '58.80',
      'GST',
      '4 x Pick up and Delivery from PO @ $21.00',
      '58.80'
    ],
    [
      '5514436',
      '5514435',
      'Invoice #INV1330942',
      '597',
      '1300 Rubbish',
      'Bondi Junction',
      '31/10/2026',
      '5514436',
      'Open',
      '31110 COGS : Subcontractors',
      '2.10',
      'GST',
      '1 x Registered Post @ $2.10',
      '2.10'
    ],
    [
      '5514436',
      '5514435',
      'Invoice #INV1330942',
      '597',
      '1300 Rubbish',
      'Bondi Junction',
      '31/10/2026',
      '5514436',
      'Open',
      '31110 COGS : Subcontractors',
      '6.30',
      'GST',
      '1 x Account Administration Fee @ $9.00',
      '6.30'
    ],
    [
      '5514436',
      '5514435',
      'Invoice #INV1330942',
      '597',
      '1300 Rubbish',
      'Bondi Junction',
      '31/10/2026',
      '5514436',
      'Open',
      '31110 COGS : Subcontractors',
      '22.04',
      'GST',
      '1 x Fuel Surcharge @ $31.49',
      '22.04'
    ],
    [
      '5514436',
      '5514435',
      'Invoice #INV1330942',
      '597',
      '1300 Rubbish',
      'Bondi Junction',
      '31/10/2026',
      '5514436',
      'Open',
      '20140 GST Payable',
      '8.92',
      'GST',
      'Tax',
      '8.92'
    ]
  ];

  const csvRows = [
    headers.join(','),
    ...rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
  ];

  return csvRows.join('\r\n');
}
