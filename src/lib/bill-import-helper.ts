/**
 * Shared helper utilities for parsing, grouping, and formatting Franchisee Bills (Vendor Bills)
 * and linking them to Customer Invoices in Firestore.
 */

import { parseDateString } from './utils';

export interface RawBillRow {
  [key: string]: any;
}

export interface BillImportLineItem {
  item: string;
  rate: number;
  quantity: number;
  amount: number;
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
  subtotalExGst: number;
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
  description: string;
  aliases: string[];
}

export const STANDARD_BILL_FIELDS: StandardBillField[] = [
  {
    key: 'billDocumentNumber',
    label: 'Bill Document Number',
    required: true,
    description: 'Unique vendor bill document number or NetSuite bill reference (e.g. BILL109283).',
    aliases: [
      'bill document number',
      'bill document id',
      'bill #',
      'bill number',
      'vendor bill #',
      'bill internal id',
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
    description: 'Linked customer invoice document number or internal reference (e.g. INV1330942).',
    aliases: [
      'invoice document number',
      'invoice document id',
      'invoice #',
      'invoice number',
      'linked invoice',
      'linked invoice #',
      'customer invoice #',
      'invoice internal id',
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
    key: 'billDate',
    label: 'Bill Date',
    required: true,
    description: 'Date of the vendor bill (e.g. DD/MM/YYYY or YYYY-MM-DD).',
    aliases: [
      'bill date',
      'date',
      'transaction date',
      'vendor bill date',
      'invoice date',
      'trandate'
    ]
  },
  {
    key: 'amount',
    label: 'Amount (Ex GST)',
    required: true,
    description: 'Subtotal or line amount excluding GST.',
    aliases: [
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
    key: 'customerInternalId',
    label: 'Customer Internal ID',
    required: false,
    description: 'NetSuite Customer Internal ID or Company ID in database (e.g. 411787).',
    aliases: [
      'customer internal id',
      'customer internalid',
      'customer id',
      'client id',
      'entity id',
      'company id',
      'customer internal id (netsuite)'
    ]
  },
  {
    key: 'companyName',
    label: 'Company Name',
    required: false,
    description: 'Name of the billed customer/client company.',
    aliases: [
      'company name',
      'customer name',
      'client name',
      'company',
      'customer'
    ]
  },
  {
    key: 'gstAmount',
    label: 'GST Amount',
    required: false,
    description: 'Goods and Services Tax amount. Defaults to 10% of subtotal if omitted.',
    aliases: [
      'gst amount',
      'gst',
      'tax amount',
      'tax',
      'vat',
      'gst total'
    ]
  },
  {
    key: 'totalAmount',
    label: 'Total Amount (Inc GST)',
    required: false,
    description: 'Total bill amount including GST. Calculated automatically if omitted.',
    aliases: [
      'total amount',
      'total (inc gst)',
      'total inc gst',
      'gross amount',
      'amount (gross)',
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
      'payment due date',
      'bill payment due date'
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
    key: 'item',
    label: 'Item / Service',
    required: false,
    description: 'Service line item, description, or memo.',
    aliases: [
      'item',
      'service',
      'description',
      'item description',
      'service description',
      'memo'
    ]
  },
  {
    key: 'quantity',
    label: 'Quantity',
    required: false,
    description: 'Quantity for line items. Defaults to 1 if omitted.',
    aliases: [
      'quantity',
      'qty'
    ]
  },
  {
    key: 'rate',
    label: 'Item Rate',
    required: false,
    description: 'Unit rate or price per unit.',
    aliases: [
      'item rate',
      'rate',
      'price',
      'unit price'
    ]
  },
  {
    key: 'billInternalId',
    label: 'Bill Internal ID',
    required: false,
    description: 'NetSuite Internal ID for the vendor bill.',
    aliases: [
      'bill internal id',
      'internal id',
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
 * Groups raw CSV rows into distinct Bill documents.
 * Handles both single-row summary bill files and multi-row line item bill files.
 */
export function groupCsvRowsIntoBills(
  rows: RawBillRow[],
  mapping: BillColumnMapping
): GroupedBillImportPayload[] {
  const billMap = new Map<string, GroupedBillImportPayload>();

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
    const rawDate = mapping.billDate ? row[mapping.billDate] : '';
    const rawDueDate = mapping.dueDate ? row[mapping.dueDate] : '';
    const rawStatus = mapping.billStatus ? row[mapping.billStatus] : '';
    const rawAmount = mapping.amount ? row[mapping.amount] : '';
    const rawGst = mapping.gstAmount ? row[mapping.gstAmount] : '';
    const rawTotal = mapping.totalAmount ? row[mapping.totalAmount] : '';
    const rawItem = mapping.item ? row[mapping.item] : '';
    const rawQty = mapping.quantity ? row[mapping.quantity] : '';
    const rawRate = mapping.rate ? row[mapping.rate] : '';

    const billDocumentNumber = String(rawBillNum || rawBillInternalId || `BILL_ROW_${i + 1}`).trim();
    const invoiceDocumentNumber = String(rawInvNum || rawInvInternalId || '').trim();
    const franchiseeName = String(rawFranName || '').trim();

    // Grouping key: uniquely identifies this vendor bill
    const groupingKey = billDocumentNumber.toLowerCase();

    const lineAmount = parseFinancialNumber(rawAmount);
    const lineQty = rawQty ? Math.max(1, parseFinancialNumber(rawQty)) : 1;
    const lineRate = rawRate ? parseFinancialNumber(rawRate) : lineAmount / (lineQty || 1);
    const explicitLineGst = rawGst !== '' && rawGst !== undefined ? parseFinancialNumber(rawGst) : null;
    const explicitLineTotal = rawTotal !== '' && rawTotal !== undefined ? parseFinancialNumber(rawTotal) : null;

    const lineItem: BillImportLineItem = {
      item: String(rawItem || 'Commission / Delivery Services').trim(),
      rate: Number(lineRate.toFixed(4)),
      quantity: lineQty,
      amount: Number(lineAmount.toFixed(2)),
      gstApplicable: explicitLineGst === null ? true : explicitLineGst > 0
    };

    if (!billMap.has(groupingKey)) {
      billMap.set(groupingKey, {
        billDocumentNumber,
        billInternalId: rawBillInternalId ? String(rawBillInternalId).trim() : undefined,
        invoiceDocumentNumber,
        invoiceInternalId: rawInvInternalId ? String(rawInvInternalId).trim() : undefined,
        customerInternalId: rawCustId ? String(rawCustId).trim() : undefined,
        companyName: rawCompName ? String(rawCompName).trim() : undefined,
        franchiseeName,
        billDate: formatBillDate(rawDate),
        rawBillDate: rawDate ? String(rawDate).trim() : undefined,
        dueDate: rawDueDate ? formatBillDate(rawDueDate) : undefined,
        rawDueDate: rawDueDate ? String(rawDueDate).trim() : undefined,
        billStatus: rawStatus ? String(rawStatus).trim() : 'Open',
        subtotalExGst: lineAmount,
        gstTotal: explicitLineGst !== null ? explicitLineGst : Number((lineAmount * 0.1).toFixed(2)),
        totalIncGst:
          explicitLineTotal !== null
            ? explicitLineTotal
            : explicitLineGst !== null
            ? Number((lineAmount + explicitLineGst).toFixed(2))
            : Number((lineAmount * 1.1).toFixed(2)),
        lineItems: [lineItem]
      });
    } else {
      const existing = billMap.get(groupingKey)!;
      existing.lineItems.push(lineItem);
      existing.subtotalExGst = Number((existing.subtotalExGst + lineAmount).toFixed(2));

      if (explicitLineGst !== null) {
        existing.gstTotal = Number((existing.gstTotal + explicitLineGst).toFixed(2));
      } else {
        existing.gstTotal = Number((existing.subtotalExGst * 0.1).toFixed(2));
      }

      if (explicitLineTotal !== null) {
        existing.totalIncGst = Number((existing.totalIncGst + explicitLineTotal).toFixed(2));
      } else {
        existing.totalIncGst = Number((existing.subtotalExGst + existing.gstTotal).toFixed(2));
      }

      // Fill in any missing metadata from subsequent rows
      if (!existing.invoiceDocumentNumber && invoiceDocumentNumber) {
        existing.invoiceDocumentNumber = invoiceDocumentNumber;
      }
      if (!existing.customerInternalId && rawCustId) {
        existing.customerInternalId = String(rawCustId).trim();
      }
      if (!existing.companyName && rawCompName) {
        existing.companyName = String(rawCompName).trim();
      }
      if (!existing.franchiseeName && franchiseeName) {
        existing.franchiseeName = franchiseeName;
      }
    }
  }

  return Array.from(billMap.values());
}

/**
 * Generates sample CSV content for bills import download.
 */
export function generateSampleBillCSV(): string {
  const headers = [
    'Bill Document Number',
    'Bill Internal ID',
    'Invoice Document Number',
    'Invoice Internal ID',
    'Customer Internal ID',
    'Company Name',
    'Franchisee Name',
    'Bill Date',
    'Due Date',
    'Bill Status',
    'Item',
    'Item Rate',
    'Quantity',
    'Amount (Ex GST)',
    'GST Amount',
    'Total Amount (Inc GST)'
  ];

  const rows = [
    [
      'BILL109283',
      '8921102',
      'INV1330942',
      '5271068',
      '411787',
      'Icon Cancer Centre Greenslopes',
      'South Bank',
      '31/01/2026',
      '15/02/2026',
      'Open',
      'Standard Parcel Delivery Commission',
      '4.50',
      '20',
      '90.00',
      '9.00',
      '99.00'
    ],
    [
      'BILL109283',
      '8921102',
      'INV1330942',
      '5271068',
      '411787',
      'Icon Cancer Centre Greenslopes',
      'South Bank',
      '31/01/2026',
      '15/02/2026',
      'Open',
      'Express Courier Satchel Commission',
      '8.00',
      '5',
      '40.00',
      '4.00',
      '44.00'
    ],
    [
      'BILL109284',
      '8921103',
      'INV1330945',
      '5271071',
      '398812',
      'Brisbane Radiology Clinic',
      'Brisbane CBD',
      '31/01/2026',
      '15/02/2026',
      'Open',
      'Scheduled Daily Mail Collection',
      '150.00',
      '1',
      '150.00',
      '15.00',
      '165.00'
    ]
  ];

  const csvRows = [
    headers.join(','),
    ...rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
  ];

  return csvRows.join('\r\n');
}

