/**
 * Shared helper utilities for parsing, grouping, and formatting customer invoices
 * and their line items for bulk import into the Firestore subcollection:
 * companies/{Customer Internal ID}/invoices/{Invoice Internal ID}
 */

import { parseDateString, getInvoiceLineItemSortPriority } from './utils';

export interface RawInvoiceRow {
  [key: string]: any;
  'Customer Internal ID'?: string;
  customerInternalId?: string;
  companyId?: string;

  'ID'?: string;
  id?: string;
  entityId?: string;

  'Company Name'?: string;
  companyName?: string;
  customerName?: string;

  'Franchisee'?: string;
  franchisee?: string;
  franchiseeName?: string;

  'Company Status'?: string;
  companyStatus?: string;

  'Invoice Internal ID'?: string;
  invoiceInternalId?: string;
  invoiceInternalID?: string;
  internalId?: string;
  'Internal ID'?: string;

  'Last Invoice Date'?: string;
  lastInvoiceDate?: string;
  invoiceDate?: string;
  date?: string;
  'Date'?: string;

  'Due Date'?: string;
  dueDate?: string;
  invoiceDueDate?: string;
  'Invoice Due Date'?: string;
  'Payment Due Date'?: string;
  'Due Date/Receive By'?: string;
  'Due Date / Receive By'?: string;
  'Receive By'?: string;

  'Paid Date'?: string;
  paidDate?: string;
  paidAt?: string;
  'Date Paid'?: string;
  'Paid At'?: string;
  'Payment Date'?: string;

  'Document Number'?: string;
  documentNumber?: string;
  invoiceDocumentID?: string;
  invoiceNum?: string;

  'Invoice Type'?: string;
  invoiceType?: string;
  type?: string;
  'Type'?: string;

  'Item'?: string;
  item?: string;
  service?: string;
  itemName?: string;

  'Item Details'?: string;
  'item details'?: string;
  'Service Details'?: string;
  'service details'?: string;
  'Line Item Details'?: string;
  'line item details'?: string;
  'Service Line Item Details'?: string;
  'service line item details'?: string;
  'Details'?: string;
  details?: string;
  'Description'?: string;
  description?: string;
  'Item Description'?: string;
  'Service Description'?: string;
  'Line Description'?: string;
  'Memo'?: string;
  memo?: string;
  'Line Memo'?: string;
  'Item Memo'?: string;
  'Notes'?: string;
  notes?: string;
  itemDetails?: string;
  serviceDetails?: string;
  lineItemDetails?: string;

  'Item Rate'?: string | number;
  itemRate?: string | number;
  rate?: string | number;

  'Quantity'?: string | number;
  quantity?: string | number;
  qty?: string | number;

  'Tax Item'?: string;
  'tax item'?: string;
  taxItem?: string;
  'Tax Code'?: string;
  taxCode?: string;
  'GST Applicable'?: string;
  gstApplicable?: string;

  'Amount'?: string | number;
  amount?: string | number;
  totalAmount?: string | number;

  'Invoice Status'?: string;
  invoiceStatus?: string;
  status?: string;
  'Status'?: string;
}

export interface InvoiceImportLineItem {
  service: string;
  itemName: string;
  item: string;
  rate: number;
  itemRate: number;
  qty: number;
  quantity: number;
  totalAmount: number;
  amount: number;
  itemDetails?: string;
  gstApplicable?: string;
}

export interface GroupedInvoiceImportPayload {
  customerInternalId: string;
  documentNumber: string;
  invoiceInternalId?: string;
  docId?: string; // Target Firestore subcollection doc ID (defaults to invoiceInternalId)
  rawDate?: string;
  invoiceDate?: string;
  rawDueDate?: string;
  dueDate?: string;
  invoiceDueDate?: string;
  rawPaidDate?: string;
  paidDate?: string;
  paidAt?: string;
  isPaid?: boolean;
  invoiceType?: string;
  invoiceStatus?: string;
  companyName?: string;
  customerName?: string;
  franchiseeName?: string;
  entityId?: string;
  items: InvoiceImportLineItem[];
  invoiceTotal?: number | string;
  subtotalExGst?: number;
  gstTotal?: number;
  invoiceURL?: string;
}

export interface InvoiceColumnMapping {
  docIdColumn?: string;
  customerInternalIdColumn?: string;
  documentNumberColumn?: string;
  invoiceInternalIdColumn?: string;
  invoiceDateColumn?: string;
  dueDateColumn?: string;
  paidDateColumn?: string;
  invoiceTypeColumn?: string;
  invoiceStatusColumn?: string;
  itemColumn?: string;
  itemDetailsColumn?: string;
  itemRateColumn?: string;
  quantityColumn?: string;
  taxItemColumn?: string;
  amountColumn?: string;
  companyNameColumn?: string;
  franchiseeNameColumn?: string;
  entityIdColumn?: string;
}

export interface StandardFieldConfig {
  key: keyof InvoiceColumnMapping;
  label: string;
  required: boolean;
  description: string;
  defaultAliases: string[];
}

export const STANDARD_INVOICE_FIELDS: StandardFieldConfig[] = [
  {
    key: 'docIdColumn',
    label: 'Invoice Document ID (Firestore Key)',
    required: true,
    description: 'Document ID in Firebase subcollection. Mapped to Internal ID from CSV.',
    defaultAliases: ['invoice internal id', 'internal id', 'internalid', 'invoice id']
  },
  {
    key: 'customerInternalIdColumn',
    label: 'Customer Internal ID (Company Key)',
    required: true,
    description: 'Target parent company document ID in the companies collection.',
    defaultAliases: ['customer internal id', 'customer id', 'company id', 'internal id']
  },
  {
    key: 'documentNumberColumn',
    label: 'Document Number',
    required: true,
    description: 'Invoice number reference (e.g. INV1307228).',
    defaultAliases: ['document number', 'invoice document id', 'invoice number', 'doc number', 'inv number']
  },
  {
    key: 'invoiceInternalIdColumn',
    label: 'Invoice Internal ID',
    required: false,
    description: 'NetSuite invoice internal record ID.',
    defaultAliases: ['invoice internal id', 'internal id', 'invoice internalid']
  },
  {
    key: 'invoiceDateColumn',
    label: 'Last Invoice Date',
    required: true,
    description: 'Invoice date (e.g. 30/4/2026).',
    defaultAliases: ['last invoice date', 'invoice date', 'date', 'transaction date']
  },
  {
    key: 'dueDateColumn',
    label: 'Due Date',
    required: false,
    description: 'Payment due date for the invoice (e.g. 15/5/2026).',
    defaultAliases: [
      'due date',
      'duedate',
      'invoice due date',
      'payment due date',
      'invoice duedate',
      'due_date',
      'due date/receive by',
      'due date / receive by',
      'receive by'
    ]
  },
  {
    key: 'paidDateColumn',
    label: 'Paid Date',
    required: false,
    description: 'Payment settlement date for the invoice (e.g. 10/5/2026).',
    defaultAliases: [
      'paid date',
      'paiddate',
      'date paid',
      'paid at',
      'paidat',
      'payment date',
      'paymentdate',
      'paid_date',
      'date_paid'
    ]
  },
  {
    key: 'itemColumn',
    label: 'Item / Service',
    required: true,
    description: 'Line item service description or product name.',
    defaultAliases: ['item', 'service', 'item name', 'line item', 'product', 'description']
  },
  {
    key: 'itemDetailsColumn',
    label: 'Service Line Item Details',
    required: false,
    description: 'Service line item details, description, memo, or notes.',
    defaultAliases: [
      'item description',
      'item details',
      'item descrip',
      'iten description',
      'item detail',
      'itemdetails',
      'service details',
      'service detail',
      'servicedetails',
      'line item details',
      'line item detail',
      'lineitemdetails',
      'service line item details',
      'service line details',
      'line details',
      'service description',
      'line description',
      'memo',
      'line memo',
      'item memo',
      'memo (line)',
      'description',
      'details',
      'notes',
      'line notes'
    ]
  },
  {
    key: 'itemRateColumn',
    label: 'Item Rate (Ex GST)',
    required: true,
    description: 'Unit rate per item excluding GST.',
    defaultAliases: ['item rate', 'rate', 'price', 'unit price']
  },
  {
    key: 'quantityColumn',
    label: 'Quantity',
    required: true,
    description: 'Quantity of items or service units.',
    defaultAliases: ['quantity', 'qty', 'count', 'units']
  },
  {
    key: 'taxItemColumn',
    label: 'Tax Item',
    required: false,
    description: 'Tax classification per line item (e.g. GST or GSTFr). When GSTFr, no GST (0%) is calculated for that line item.',
    defaultAliases: ['tax item', 'taxitem', 'tax code', 'taxcode', 'gst applicable', 'gst', 'tax']
  },
  {
    key: 'amountColumn',
    label: 'Amount (Ex GST)',
    required: false,
    description: 'Line item total amount excluding GST. Optional: if left unmapped, it is calculated automatically as (Rate × Quantity).',
    defaultAliases: [
      'amount',
      'total',
      'line total',
      'line amount',
      'net amount',
      'amount (net)',
      'amount (ex gst)',
      'amount ex gst',
      'amount (ex. gst)',
      'amount exc gst',
      'amount exc. gst',
      'total (ex gst)',
      'total amount',
      'subtotal',
      'ext amount',
      'ext price',
      'extended amount',
      'extended price',
      'amount (aud)'
    ]
  },
  {
    key: 'invoiceStatusColumn',
    label: 'Invoice Status',
    required: false,
    description: 'Invoice payment status (e.g. Paid In Full, Open).',
    defaultAliases: ['invoice status', 'status (invoice)', 'status', 'payment status']
  },
  {
    key: 'invoiceTypeColumn',
    label: 'Invoice Type',
    required: false,
    description: 'Type of invoice (e.g. Service, MP Products).',
    defaultAliases: ['invoice type', 'type']
  },
  {
    key: 'companyNameColumn',
    label: 'Company Name',
    required: false,
    description: 'Customer company or trading name.',
    defaultAliases: ['company name', 'customer name', 'name']
  },
  {
    key: 'franchiseeNameColumn',
    label: 'Franchisee',
    required: false,
    description: 'Servicing territory or franchisee name.',
    defaultAliases: ['franchisee', 'franchisee name', 'territory']
  },
  {
    key: 'entityIdColumn',
    label: 'Customer NetSuite ID (Entity ID)',
    required: false,
    description: 'Customer Entity ID in NetSuite.',
    defaultAliases: ['id', 'entity id', 'customer entity id']
  }
];

/**
 * Automatically detects column mappings from CSV headers based on standard field aliases.
 */
export function autoDetectColumnMappings(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};

  for (const field of STANDARD_INVOICE_FIELDS) {
    // 1. Exact match with field key or label
    const exactIdx = headers.findIndex(
      (h) =>
        h.trim().toLowerCase() === field.label.toLowerCase() ||
        h.trim().toLowerCase() === field.key.toLowerCase()
    );
    if (exactIdx !== -1) {
      mapping[field.key] = headers[exactIdx];
      continue;
    }

    // 2. Match against aliases
    let matchedHeader = '';
    for (const alias of field.defaultAliases) {
      const idx = headers.findIndex((h) => {
        const norm = h.trim().toLowerCase();
        return norm === alias;
      });
      if (idx !== -1) {
        const candidate = headers[idx];
        const alreadyUsed = Object.values(mapping).includes(candidate);
        if (!alreadyUsed) {
          matchedHeader = candidate;
          break;
        } else if (!matchedHeader) {
          matchedHeader = candidate;
        }
      }
    }

    if (matchedHeader) {
      mapping[field.key] = matchedHeader;
    }
  }

  // User Requirement: The document ID needs to be the internal ID from the column of the CSV.
  // Prioritize mapping docIdColumn to Invoice Internal ID.
  if (!mapping.docIdColumn) {
    if (mapping.invoiceInternalIdColumn) {
      mapping.docIdColumn = mapping.invoiceInternalIdColumn;
    } else if (mapping.documentNumberColumn) {
      mapping.docIdColumn = mapping.documentNumberColumn;
    }
  }

  return mapping;
}

/**
 * Creates a header transformer for PapaParse that safely disambiguates duplicate headers
 * (such as NetSuite exports having duplicate "Status" columns for Company Status and Invoice Status)
 * without hardcoding fragile column indices that break when columns are added, shifted, or renamed.
 */
export function createInvoiceHeaderTransformer(rawHeaders?: string[]): (header: string, index: number) => string {
  const memo = new Map<number, string>();
  let statusSeenCount = 0;
  const seenHeaderCounts = new Map<string, number>();

  // If rawHeaders is provided, determine total count of columns literally named "Status"
  const totalStatusCount = rawHeaders
    ? rawHeaders.filter((h) => String(h || '').trim().toLowerCase() === 'status').length
    : null;

  return (header: string, index: number) => {
    // PapaParse calls transformHeader for every single row parsed.
    // Memoize the transformed header by its 0-based column index so headers are computed once on the header row
    // and remain consistent across all data rows without appending duplicate counts.
    if (memo.has(index)) {
      return memo.get(index)!;
    }

    const raw = String(header || '').trim();
    if (!raw) {
      const fallback = `Column_${index + 1}`;
      memo.set(index, fallback);
      return fallback;
    }

    const lower = raw.toLowerCase();

    // Specifically handle "Status" column(s)
    if (lower === 'status') {
      statusSeenCount++;
      let resolved = 'Invoice Status';

      // If there are 2 or more "Status" columns in the CSV (standard NetSuite search export)
      if (totalStatusCount !== null && totalStatusCount >= 2) {
        resolved = statusSeenCount === 1 ? 'Company Status' : 'Invoice Status';
      } else if (totalStatusCount === null) {
        // If totalStatusCount is unknown or not provided
        // If at index <= 5 (early in the row next to customer/company metadata)
        resolved = (statusSeenCount === 1 && index <= 5) ? 'Company Status' : 'Invoice Status';
      }

      memo.set(index, resolved);
      return resolved;
    }

    // Generic disambiguation for duplicate header names within the header row (e.g. "Item", "Item (2)")
    const seen = seenHeaderCounts.get(lower) || 0;
    seenHeaderCounts.set(lower, seen + 1);
    let resolvedName = raw;
    if (seen > 0) {
      resolvedName = `${raw} (${seen + 1})`;
    }

    memo.set(index, resolvedName);
    return resolvedName;
  };
}

/**
 * Normalizes an Australian or arbitrary date string into an ISO YYYY-MM-DD string.
 * Supports "DD/MM/YYYY", "D/M/YYYY", ISO timestamps, and Firestore date formats.
 */
export function normalizeInvoiceDate(rawDate?: string): { isoDate: string; rawDate: string } {
  if (!rawDate) {
    const today = new Date();
    return {
      isoDate: today.toISOString().slice(0, 10),
      rawDate: ''
    };
  }

  const trimmed = String(rawDate).trim();
  const parsed = parseDateString(trimmed);

  if (parsed && !isNaN(parsed.getTime())) {
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    return {
      isoDate: `${year}-${month}-${day}`,
      rawDate: trimmed
    };
  }

  return {
    isoDate: trimmed,
    rawDate: trimmed
  };
}

/**
 * Normalizes an Australian or arbitrary date string into an ISO YYYY-MM-DD due date string.
 * Returns null if rawDueDate is empty or whitespace.
 */
export function normalizeInvoiceDueDate(rawDueDate?: string): string | null {
  if (!rawDueDate || !String(rawDueDate).trim()) {
    return null;
  }
  const { isoDate } = normalizeInvoiceDate(rawDueDate);
  return isoDate || null;
}

/**
 * Computes an estimated due date given an invoice date string and payment terms.
 * Defaults to 15 days if terms cannot be parsed.
 */
export function computeInvoiceDueDate(
  invoiceDateStr?: string,
  termsStr?: string
): string | null {
  if (!invoiceDateStr || !String(invoiceDateStr).trim()) return null;
  const parsed = parseDateString(String(invoiceDateStr).trim());
  if (!parsed || isNaN(parsed.getTime())) return null;

  let days = 15;
  const terms = (termsStr || 'Net 15 Days').toLowerCase();
  if (terms.includes('receipt') || terms.includes('immediate') || terms.includes('cod')) {
    days = 0;
  } else {
    const match = terms.match(/\d+/);
    if (match) {
      days = parseInt(match[0], 10);
    }
  }

  const dueDate = new Date(parsed.getTime());
  dueDate.setDate(dueDate.getDate() + days);
  const year = dueDate.getFullYear();
  const month = String(dueDate.getMonth() + 1).padStart(2, '0');
  const day = String(dueDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes an Australian or arbitrary date string into an ISO YYYY-MM-DD paid date string.
 * Returns null if rawPaidDate is empty or whitespace.
 */
export function normalizeInvoicePaidDate(rawPaidDate?: string): string | null {
  if (!rawPaidDate || !String(rawPaidDate).trim()) {
    return null;
  }
  const { isoDate } = normalizeInvoiceDate(rawPaidDate);
  return isoDate || null;
}

export type InvoiceImportStatusBucket = 'paid' | 'voided' | 'open';

/**
 * Classifies an imported invoice into one of three mutually exclusive lifecycle status buckets:
 * - 'voided': Status contains 'void' (e.g. 'Voided', 'Void')
 * - 'paid': Not voided, and status contains 'paid' or a valid paid date is present, or isPaid is explicitly true
 * - 'open': Not voided and not paid (e.g. 'Open', 'Pending', 'Unpaid', or empty with no paid date)
 */
export function classifyInvoiceStatus(
  invoiceStatus?: string,
  paidDate?: string | null,
  isPaid?: boolean
): InvoiceImportStatusBucket {
  const statusLower = String(invoiceStatus || '').trim().toLowerCase();

  // 1. Check for Voided
  if (statusLower === 'voided' || statusLower === 'void' || statusLower.includes('void')) {
    return 'voided';
  }

  // 2. Check for Paid
  if (
    isPaid === true ||
    statusLower === 'paid in full' ||
    statusLower === 'paid' ||
    statusLower === 'closed - paid' ||
    statusLower === 'fully paid' ||
    statusLower.includes('paid in full') ||
    Boolean(paidDate && String(paidDate).trim())
  ) {
    return 'paid';
  }

  // 3. Otherwise Open
  return 'open';
}

/**
 * Determines whether an imported invoice is marked as paid (boolean true | false).
 * Business rules:
 * - If status is "Paid in Full" (or "Paid", "Closed - Paid", etc.) -> true
 * - If status is "Voided" (or "Void") -> true
 * - If a paid date is provided -> true
 * - Otherwise -> false
 */
export function resolveInvoiceIsPaid(
  invoiceStatus?: string,
  paidDate?: string | null
): boolean {
  const statusLower = String(invoiceStatus || '').trim().toLowerCase();

  if (
    statusLower === 'paid in full' ||
    statusLower === 'paid' ||
    statusLower === 'voided' ||
    statusLower === 'void' ||
    statusLower === 'closed - paid' ||
    statusLower === 'fully paid' ||
    statusLower.includes('paid in full') ||
    Boolean(paidDate && String(paidDate).trim())
  ) {
    return true;
  }

  return false;
}

/**
 * Normalizes invoice type names to standard ProspectPlus categories.
 * User requirement: if it is "Invoice Type", then the invoice type stored in the database
 * needs to be "Service" and anything else in the csv import should be taken as it is.
 */
export function normalizeInvoiceType(typeVal?: any): string {
  const raw = String(typeVal || '').trim();
  const lower = raw.toLowerCase();

  if (
    !raw ||
    raw === '- None -' ||
    lower === 'invoice type' ||
    lower === 'invoicetype' ||
    lower === 'service' ||
    lower === 'service invoice' ||
    lower === 'serivce invoice' ||
    lower === 'serivce' ||
    lower === 'standard service'
  ) {
    return 'Service';
  }

  // Anything else in the csv import should be taken as it is
  return raw;
}

/**
 * Normalizes service line item details.
 * User requirement: If the value is NetSuite's empty placeholder "- None -" (or "- None- "),
 * it means it is empty and should be treated as empty string.
 */
export function normalizeItemDetails(val: any): string {
  if (val === undefined || val === null) return '';
  const trimmed = String(val).trim();
  const lower = trimmed.toLowerCase();

  // If value is NetSuite's empty placeholder "- None -" or variation, treat as empty
  if (
    !trimmed ||
    lower === '- none -' ||
    lower === '- none-' ||
    lower === '-none-' ||
    lower === '-none -' ||
    lower === '- none' ||
    lower === 'none' ||
    lower === 'n/a' ||
    lower === '-' ||
    lower === '--'
  ) {
    return '';
  }

  return trimmed;
}

const parseNum = (val: any): number => {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const parsed = parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
  return isNaN(parsed) ? 0 : parsed;
};

const parseStr = (val: any): string => {
  if (val === undefined || val === null) return '';
  return String(val).trim();
};

/**
 * All Firestore fields that can hold invoice line items or header-injected surcharge flags.
 * Cleared on existing invoices before reimporting fresh line items.
 */
export const LEGACY_LINE_ITEM_FIELDS_TO_CLEAR = [
  'items',
  'lines',
  'lineItems',
  'itemLines',
  'invoiceItems',
  'adminFeeRows',
  'products',
  'services',
  'includeFuelSurcharge',
  'fuelSurchargeAmount',
  'fuelSurchargePercent',
] as const;

const hasProvidedValue = (val: any): boolean => {
  if (val === undefined || val === null) return false;
  return String(val).trim() !== '';
};

const resolveQuantityAndAmount = (
  rawQty: any,
  rawAmount: any,
  rate: number
): { qty: number; amount: number } => {
  const qty = hasProvidedValue(rawQty) ? parseNum(rawQty) : 1;
  const amount = hasProvidedValue(rawAmount)
    ? parseNum(rawAmount)
    : Number((rate * qty).toFixed(2));
  return { qty, amount };
};

/**
 * Resolves `gstApplicable` ('Yes' | 'No') from a NetSuite `Tax Item` value.
 * Values like 'GSTFr', 'GSTfr', 'GST Free', 'No', or false disable GST (0%).
 * Values like 'GST' or empty/unmapped default to 'Yes' (10% GST).
 */
export function resolveGstApplicableFromTaxItem(taxItem?: any): 'Yes' | 'No' {
  if (taxItem === undefined || taxItem === null) return 'Yes';
  const norm = String(taxItem).trim().toLowerCase();
  if (!norm) return 'Yes';
  if (
    norm === 'gstfr' ||
    norm === 'gst-fr' ||
    norm === 'gst free' ||
    norm === 'gst-free' ||
    norm === 'gst_free' ||
    norm === 'no' ||
    norm === 'false' ||
    norm === '0' ||
    norm === 'exempt' ||
    norm === 'free'
  ) {
    return 'No';
  }
  return 'Yes';
}

/**
 * Calculates invoice subtotal (ex GST), GST total (10% only on gstApplicable !== 'No' items),
 * and total (inc GST).
 */
export function calculateInvoiceTotals(
  items: Array<{ totalAmount?: number; gstApplicable?: string | boolean }>
): { subtotalExGst: number; gstTotal: number; totalIncGst: number } {
  let subtotalExGst = 0;
  let taxableSubtotal = 0;

  for (const it of items) {
    const lineAmount = Number(it.totalAmount || 0);
    subtotalExGst += lineAmount;
    const gstVal = String(it.gstApplicable ?? 'Yes').trim().toLowerCase();
    const isGstApplicable = gstVal !== 'no' && gstVal !== 'false' && it.gstApplicable !== false;
    if (isGstApplicable) {
      taxableSubtotal += lineAmount;
    }
  }

  const roundedSubtotal = Number(subtotalExGst.toFixed(2));
  const gstTotal = Number((taxableSubtotal * 0.10).toFixed(2));
  const totalIncGst = Number((roundedSubtotal + gstTotal).toFixed(2));

  return {
    subtotalExGst: roundedSubtotal,
    gstTotal,
    totalIncGst
  };
}

/**
 * Formats a raw line item into a normalized InvoiceImportLineItem.
 */
export function formatInvoiceLineItem(
  row: RawInvoiceRow | any[] | any,
  mapping?: InvoiceColumnMapping
): InvoiceImportLineItem {
  if (Array.isArray(row)) {
    // Array positional: 9: Item, 10: Item Rate, 11: Quantity, 12: Amount, 16: Item Details (optional)
    const item = parseStr(row[9] || 'Service');
    const rate = parseNum(row[10]);
    const { qty, amount } = resolveQuantityAndAmount(row[11], row[12], rate);
    const itemDetails = normalizeItemDetails(row.length > 16 ? row[16] : '');

    return {
      service: item,
      itemName: item,
      item,
      rate,
      itemRate: rate,
      qty,
      quantity: qty,
      totalAmount: amount,
      amount,
      itemDetails: itemDetails || '',
      gstApplicable: 'Yes'
    };
  }

  if (mapping) {
    const item = parseStr(mapping.itemColumn ? row[mapping.itemColumn] : row.Item || row.item || row.service);
    const rawDetails = parseStr(
      mapping.itemDetailsColumn
        ? row[mapping.itemDetailsColumn]
        : row['Item Description'] ||
        row['item description'] ||
        row['Item Details'] ||
        row['item details'] ||
        row['Service Details'] ||
        row['service details'] ||
        row['Line Item Details'] ||
        row['line item details'] ||
        row['Service Line Item Details'] ||
        row['service line item details'] ||
        row['Details'] ||
        row['details'] ||
        row['Service Description'] ||
        row['Line Description'] ||
        row['Memo'] ||
        row['memo'] ||
        row['Line Memo'] ||
        row['Item Memo'] ||
        row['Notes'] ||
        row['notes'] ||
        row['Description'] ||
        row['description'] ||
        row.itemDetails ||
        row.serviceDetails ||
        row.lineItemDetails
    );
    const itemDetails = normalizeItemDetails(rawDetails);
    const rate = parseNum(mapping.itemRateColumn ? row[mapping.itemRateColumn] : row['Item Rate'] || row.itemRate || row.rate);
    const rawQty = mapping.quantityColumn ? row[mapping.quantityColumn] : row.Quantity ?? row.quantity ?? row.qty;
    const rawAmount = mapping.amountColumn ? row[mapping.amountColumn] : row.Amount ?? row.amount ?? row.totalAmount;
    const { qty, amount } = resolveQuantityAndAmount(rawQty, rawAmount, rate);
    const rawTaxItem = mapping.taxItemColumn
      ? row[mapping.taxItemColumn]
      : row['Tax Item'] ??
        row['tax item'] ??
        row.taxItem ??
        row['Tax Code'] ??
        row.taxCode ??
        row['GST Applicable'] ??
        row.gstApplicable;
    const gstApplicable = resolveGstApplicableFromTaxItem(rawTaxItem);

    return {
      service: item || 'Service',
      itemName: item || 'Service',
      item: item || 'Service',
      rate,
      itemRate: rate,
      qty,
      quantity: qty,
      totalAmount: amount,
      amount,
      itemDetails: itemDetails || '',
      gstApplicable
    };
  }

  const item = parseStr(row.Item || row.item || row.service || row.itemName || 'Service');
  const rawDetails = parseStr(
    row['Item Description'] ||
    row['item description'] ||
    row['Item Details'] ||
    row['item details'] ||
    row['Service Details'] ||
    row['service details'] ||
    row['Line Item Details'] ||
    row['line item details'] ||
    row['Service Line Item Details'] ||
    row['service line item details'] ||
    row['Details'] ||
    row['details'] ||
    row['Service Description'] ||
    row['Line Description'] ||
    row['Memo'] ||
    row['memo'] ||
    row['Line Memo'] ||
    row['Item Memo'] ||
    row['Notes'] ||
    row['notes'] ||
    row['Description'] ||
    row['description'] ||
    row.itemDetails ||
    row.serviceDetails ||
    row.lineItemDetails
  );
  const itemDetails = normalizeItemDetails(rawDetails);
  const rate = parseNum(row['Item Rate'] || row.itemRate || row.rate);
  const rawQty = row.Quantity ?? row.quantity ?? row.qty;
  const rawAmount = row.Amount ?? row.amount ?? row.totalAmount;
  const { qty, amount } = resolveQuantityAndAmount(rawQty, rawAmount, rate);
  const rawTaxItem =
    row['Tax Item'] ??
    row['tax item'] ??
    row.taxItem ??
    row['Tax Code'] ??
    row.taxCode ??
    row['GST Applicable'] ??
    row.gstApplicable;
  const gstApplicable = resolveGstApplicableFromTaxItem(rawTaxItem);

  return {
    service: item,
    itemName: item,
    item,
    rate,
    itemRate: rate,
    qty,
    quantity: qty,
    totalAmount: amount,
    amount,
    itemDetails: itemDetails || '',
    gstApplicable
  };
}

/**
 * Groups multiple CSV rows (where each row represents an invoice line item)
 * into consolidated invoice objects.
 *
 * User Requirement: The document ID needs to be the internal ID from the column of the CSV.
 * (e.g. Invoice Internal ID).
 */
export function groupCsvRowsIntoInvoices(
  rows: (RawInvoiceRow | any[])[],
  mapping?: InvoiceColumnMapping
): GroupedInvoiceImportPayload[] {
  const invoiceMap = new Map<string, GroupedInvoiceImportPayload>();

  for (const row of rows) {
    if (!row) continue;

    let customerInternalId = '';
    let documentNumber = '';
    let invoiceInternalId = '';
    let docId = '';
    let rawDate = '';
    let rawDueDate = '';
    let rawPaidDate = '';
    let invoiceType = '';
    let invoiceStatus = '';
    let companyName = '';
    let franchiseeName = '';
    let entityId = '';

    if (Array.isArray(row)) {
      // Positional matching for ProspectPlusSyncUpdateInvoicesResults809.csv:
      // 0: Customer Internal ID
      // 1: ID (Entity ID)
      // 2: Company Name
      // 3: Franchisee
      // 4: Status (Company Status)
      // 5: Invoice Internal ID
      // 6: Last Invoice Date
      // 7: Document Number
      // 8: Invoice Type
      // 9: Item
      // 10: Item Rate
      // 11: Quantity
      // 12: Amount
      // 13: Status (Invoice Status)
      customerInternalId = parseStr(row[0]);
      entityId = parseStr(row[1]);
      companyName = parseStr(row[2]);
      franchiseeName = parseStr(row[3]);
      invoiceInternalId = parseStr(row[5]);
      rawDate = parseStr(row[6]);
      documentNumber = parseStr(row[7]);
      invoiceType = parseStr(row[8]);
      invoiceStatus = parseStr(row[13]);
      if (row.length > 14) {
        rawDueDate = parseStr(row[14]);
      }
      if (row.length > 15) {
        rawPaidDate = parseStr(row[15]);
      }
      // Document ID defaults to the Internal ID from CSV:
      docId = invoiceInternalId || documentNumber;
    } else if (mapping) {
      customerInternalId = parseStr(mapping.customerInternalIdColumn ? row[mapping.customerInternalIdColumn] : row['Customer Internal ID']);
      documentNumber = parseStr(mapping.documentNumberColumn ? row[mapping.documentNumberColumn] : row['Document Number']);
      invoiceInternalId = parseStr(mapping.invoiceInternalIdColumn ? row[mapping.invoiceInternalIdColumn] : row['Invoice Internal ID']);
      docId = parseStr(
        mapping.docIdColumn
          ? row[mapping.docIdColumn]
          : invoiceInternalId || documentNumber
      );
      rawDate = parseStr(mapping.invoiceDateColumn ? row[mapping.invoiceDateColumn] : row['Last Invoice Date']);
      rawDueDate = parseStr(
        mapping.dueDateColumn
          ? row[mapping.dueDateColumn]
          : row['Due Date'] ||
          row['due date'] ||
          row.dueDate ||
          row.invoiceDueDate ||
          row['Invoice Due Date'] ||
          row['Payment Due Date'] ||
          row['Due Date/Receive By'] ||
          row['Due Date / Receive By'] ||
          row['Receive By']
      );
      rawPaidDate = parseStr(
        mapping.paidDateColumn
          ? row[mapping.paidDateColumn]
          : row['Paid Date'] ||
          row['paid date'] ||
          row.paidDate ||
          row.paidAt ||
          row['Date Paid'] ||
          row['Paid At'] ||
          row['Payment Date']
      );
      invoiceType = parseStr(mapping.invoiceTypeColumn ? row[mapping.invoiceTypeColumn] : row['Invoice Type']);
      invoiceStatus = parseStr(mapping.invoiceStatusColumn ? row[mapping.invoiceStatusColumn] : row['Invoice Status'] || row.Status);
      companyName = parseStr(mapping.companyNameColumn ? row[mapping.companyNameColumn] : row['Company Name']);
      franchiseeName = parseStr(mapping.franchiseeNameColumn ? row[mapping.franchiseeNameColumn] : row['Franchisee']);
      entityId = parseStr(mapping.entityIdColumn ? row[mapping.entityIdColumn] : row['ID']);
    } else {
      customerInternalId = parseStr(row['Customer Internal ID'] || row.customerInternalId || row.companyId);
      documentNumber = parseStr(row['Document Number'] || row.documentNumber || row.invoiceDocumentID || row.invoiceNum);
      invoiceInternalId = parseStr(row['Invoice Internal ID'] || row.invoiceInternalId || row.invoiceInternalID || row['Internal ID'] || row.internalId);
      docId = invoiceInternalId || documentNumber;
      rawDate = parseStr(row['Last Invoice Date'] || row.lastInvoiceDate || row['Date'] || row.invoiceDate || row.date);
      rawDueDate = parseStr(
        row['Due Date'] ||
        row['due date'] ||
        row.dueDate ||
        row.invoiceDueDate ||
        row['Invoice Due Date'] ||
        row['Payment Due Date'] ||
        row['Due Date/Receive By'] ||
        row['Due Date / Receive By'] ||
        row['Receive By']
      );
      rawPaidDate = parseStr(
        row['Paid Date'] ||
        row['paid date'] ||
        row.paidDate ||
        row.paidAt ||
        row['Date Paid'] ||
        row['Paid At'] ||
        row['Payment Date']
      );
      invoiceType = parseStr(row['Invoice Type'] || row.invoiceType || row['Type'] || row.type);
      invoiceStatus = parseStr(row['Invoice Status'] || row.invoiceStatus || row.status || row['Status']);
      companyName = parseStr(row['Company Name'] || row.companyName || row.customerName);
      franchiseeName = parseStr(row['Franchisee'] || row.franchisee || row.franchiseeName);
      entityId = parseStr(row['ID'] || row.id || row.entityId);
    }

    if (!customerInternalId || (!documentNumber && !docId)) {
      // Must have customer ID and an invoice identifier
      continue;
    }

    // Default docId to invoiceInternalId if available, otherwise documentNumber
    if (!docId) {
      docId = invoiceInternalId || documentNumber;
    }

    const groupKey = `${customerInternalId}::${docId || documentNumber}`;
    const lineItem = formatInvoiceLineItem(row, mapping);

    if (!invoiceMap.has(groupKey)) {
      const { isoDate } = normalizeInvoiceDate(rawDate);
      const isoDueDate = rawDueDate ? normalizeInvoiceDueDate(rawDueDate) : null;
      const isoPaidDate = rawPaidDate ? normalizeInvoicePaidDate(rawPaidDate) : null;
      const isPaid = resolveInvoiceIsPaid(invoiceStatus, isoPaidDate || rawPaidDate);

      invoiceMap.set(groupKey, {
        customerInternalId,
        documentNumber: documentNumber || docId,
        invoiceInternalId,
        docId,
        rawDate,
        invoiceDate: isoDate,
        rawDueDate: rawDueDate || undefined,
        dueDate: isoDueDate || undefined,
        invoiceDueDate: isoDueDate || undefined,
        rawPaidDate: rawPaidDate || undefined,
        paidDate: isoPaidDate || undefined,
        paidAt: isoPaidDate || undefined,
        isPaid,
        invoiceType: normalizeInvoiceType(invoiceType),
        invoiceStatus: invoiceStatus || 'Paid In Full',
        companyName,
        customerName: companyName,
        franchiseeName,
        entityId,
        items: [lineItem]
      });
    } else {
      const existing = invoiceMap.get(groupKey)!;
      existing.items.push(lineItem);

      if (!existing.invoiceInternalId && invoiceInternalId) existing.invoiceInternalId = invoiceInternalId;
      if (!existing.docId && docId) existing.docId = docId;
      if (!existing.documentNumber && documentNumber) existing.documentNumber = documentNumber;
      if (!existing.rawDate && rawDate) {
        existing.rawDate = rawDate;
        existing.invoiceDate = normalizeInvoiceDate(rawDate).isoDate;
      }
      if (!existing.rawDueDate && rawDueDate) {
        existing.rawDueDate = rawDueDate;
        const normDueDate = normalizeInvoiceDueDate(rawDueDate);
        existing.dueDate = normDueDate || undefined;
        existing.invoiceDueDate = normDueDate || undefined;
      }
      if (!existing.rawPaidDate && rawPaidDate) {
        existing.rawPaidDate = rawPaidDate;
        const normPaidDate = normalizeInvoicePaidDate(rawPaidDate);
        existing.paidDate = normPaidDate || undefined;
        existing.paidAt = normPaidDate || undefined;
      }
      if (!existing.isPaid) {
        existing.isPaid = resolveInvoiceIsPaid(
          invoiceStatus || existing.invoiceStatus,
          existing.paidDate || rawPaidDate
        );
      }
      if (!existing.companyName && companyName) {
        existing.companyName = companyName;
        existing.customerName = companyName;
      }
      if (!existing.franchiseeName && franchiseeName) existing.franchiseeName = franchiseeName;
      if (!existing.entityId && entityId) existing.entityId = entityId;
      if (invoiceType) {
        const norm = normalizeInvoiceType(invoiceType);
        if (!existing.invoiceType || (existing.invoiceType === 'Service' && norm !== 'Service')) {
          existing.invoiceType = norm;
        }
      }
      if (!existing.invoiceStatus && invoiceStatus) existing.invoiceStatus = invoiceStatus;
    }
  }

  // Calculate invoiceTotal for all grouped invoices and sort line items
  // User Requirement: CSV item amounts are exc GST, but invoices section requires inc GST (unless Tax Item is GSTFr).
  for (const inv of invoiceMap.values()) {
    inv.items.sort((a, b) => getInvoiceLineItemSortPriority(a) - getInvoiceLineItemSortPriority(b));
    const { subtotalExGst, gstTotal, totalIncGst } = calculateInvoiceTotals(inv.items);
    inv.subtotalExGst = subtotalExGst;
    inv.gstTotal = gstTotal;
    inv.invoiceTotal = totalIncGst;
  }

  return Array.from(invoiceMap.values());
}

/**
 * Builds the Firestore document payload conforming strictly to the existing
 * ProspectPlus `Invoice` schema for subcollections.
 *
 * User Requirement: The document ID needs to be the internal ID from the column of the CSV.
 */
export function buildInvoiceDocumentPayload(
  inv: GroupedInvoiceImportPayload,
  existingData: Record<string, any> = {},
  companyData: Record<string, any> = {}
): Record<string, any> {
  const { isoDate } = normalizeInvoiceDate(inv.rawDate || inv.invoiceDate);
  const normalizedType = normalizeInvoiceType(inv.invoiceType || existingData.invoiceType);

  const resolvedCompanyName =
    inv.companyName ||
    existingData.companyName ||
    existingData.customerName ||
    companyData.companyName ||
    'Valued Customer';

  const resolvedFranchiseeName =
    inv.franchiseeName ||
    existingData.franchiseeName ||
    companyData.franchiseeName ||
    companyData.franchisee ||
    '';

  const resolvedEntityId =
    inv.entityId ||
    existingData.entityId ||
    companyData.entityId ||
    companyData.customerEntityId ||
    '';

  // User Requirement: If the invoice already exists, all existing line items MUST be replaced (deleted),
  // and whatever is newly imported needs to be added as the new items.
  const items = [...(inv.items || [])]
    .map((it) => {
      const trimmedDetails = normalizeItemDetails(it.itemDetails);
      const itemObj: Record<string, any> = {
        service: it.service || 'Service',
        itemName: it.itemName || it.service || 'Service',
        item: it.item || it.service || 'Service',
        rate: Number(it.rate ?? 0),
        itemRate: Number(it.itemRate ?? it.rate ?? 0),
        qty: it.qty !== undefined && it.qty !== null && !Number.isNaN(Number(it.qty)) ? Number(it.qty) : 1,
        quantity:
          it.quantity !== undefined && it.quantity !== null && !Number.isNaN(Number(it.quantity))
            ? Number(it.quantity)
            : it.qty !== undefined && it.qty !== null && !Number.isNaN(Number(it.qty))
              ? Number(it.qty)
              : 1,
        totalAmount: Number(it.totalAmount ?? 0),
        amount: Number(it.amount ?? it.totalAmount ?? 0),
        gstApplicable: it.gstApplicable || 'Yes'
      };
      if (trimmedDetails) {
        itemObj.itemDetails = trimmedDetails;
      }
      return itemObj;
    })
    .sort((a, b) => getInvoiceLineItemSortPriority(a) - getInvoiceLineItemSortPriority(b));

  // User Requirement: CSV amounts are exc GST, but invoiceTotal in the invoices section must be inc GST (unless Tax Item is GSTFr).
  const { subtotalExGst, gstTotal, totalIncGst } = calculateInvoiceTotals(items);

  // User Requirement: Document ID needs to be the Internal ID from the column of the CSV.
  const targetDocId = String(
    inv.docId || inv.invoiceInternalId || existingData.id || existingData.invoiceInternalID || inv.documentNumber || ''
  ).trim();

  const resolvedTerms =
    existingData.customerInvoiceTerms ||
    existingData.terms ||
    companyData.customerInvoiceTerms ||
    companyData.invoiceTerms ||
    'Net 15 Days';

  const resolvedDueDate =
    (inv.rawDueDate || inv.dueDate
      ? normalizeInvoiceDueDate(inv.rawDueDate || inv.dueDate)
      : null) ||
    existingData.dueDate ||
    existingData.invoiceDueDate ||
    computeInvoiceDueDate(isoDate, resolvedTerms) ||
    null;

  const resolvedInvoiceStatus =
    inv.invoiceStatus || existingData.invoiceStatus || 'Paid In Full';

  const resolvedPaidDate =
    (inv.rawPaidDate || inv.paidDate
      ? normalizeInvoicePaidDate(inv.rawPaidDate || inv.paidDate)
      : null) ||
    existingData.paidDate ||
    null;

  // User Requirement: if the status of the invoice being imported is "Paid in Full"
  // then the field isPaid in the invoice subcollection needs to be marked as true (boolean)
  // and also for invoice status as "Voided".
  const resolvedIsPaid =
    typeof inv.isPaid === 'boolean'
      ? inv.isPaid
      : typeof existingData.isPaid === 'boolean'
        ? existingData.isPaid
        : resolveInvoiceIsPaid(resolvedInvoiceStatus, resolvedPaidDate);

  const effectivePaidAt =
    resolvedPaidDate ||
    existingData.paidAt ||
    (resolvedIsPaid ? isoDate : null);

  const payload: Record<string, any> = {
    id: targetDocId,
    documentId: targetDocId,
    invoiceDocumentID: inv.documentNumber || existingData.invoiceDocumentID || targetDocId,
    invoiceInternalID: inv.invoiceInternalId || targetDocId || existingData.invoiceInternalID || '',
    invoiceDate: isoDate,
    rawInvoiceDate: inv.rawDate || existingData.rawInvoiceDate || isoDate,
    dueDate: resolvedDueDate,
    invoiceDueDate: resolvedDueDate,
    terms: resolvedTerms,
    customerInvoiceTerms: resolvedTerms,
    ...(inv.rawDueDate || existingData.rawDueDate
      ? { rawDueDate: inv.rawDueDate || existingData.rawDueDate }
      : {}),
    paidDate: resolvedPaidDate,
    paidAt: effectivePaidAt,
    isPaid: resolvedIsPaid,
    ...(inv.rawPaidDate || existingData.rawPaidDate
      ? { rawPaidDate: inv.rawPaidDate || existingData.rawPaidDate }
      : {}),
    invoiceType: normalizedType,
    invoiceStatus: resolvedInvoiceStatus,
    status: inv.invoiceStatus || existingData.status || resolvedInvoiceStatus,
    subtotal: Number(subtotalExGst.toFixed(2)),
    subtotalExGst: Number(subtotalExGst.toFixed(2)),
    gst: gstTotal,
    gstTotal: gstTotal,
    invoiceTotal: totalIncGst,
    totalIncGst: totalIncGst,
    companyId: inv.customerInternalId,
    customerId: inv.customerInternalId,
    companyName: resolvedCompanyName,
    customerName: resolvedCompanyName,
    franchiseeName: resolvedFranchiseeName,
    entityId: resolvedEntityId,
    syncedWithNetSuite: true,
    invoiceURL: (inv as any).invoiceURL || existingData.invoiceURL || '',
    items,
    createdAt: existingData.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  // Preserve existing billingAddress unless its companyName mismatches the resolved company
  const existingBillingName = String(
    existingData.billingAddress?.companyName ||
    existingData.billingAddress?.name ||
    existingData.companyAddress?.companyName ||
    existingData.companyAddress?.name ||
    ''
  ).trim().toLowerCase();
  const billingNameMatchesCompany =
    !existingBillingName ||
    existingBillingName === resolvedCompanyName.trim().toLowerCase();

  if (existingData.billingAddress && billingNameMatchesCompany) {
    payload.billingAddress = existingData.billingAddress;
    payload.companyAddress = existingData.companyAddress || existingData.billingAddress;
  } else if (companyData.address || companyData.billingAddress) {
    const addr = companyData.address || companyData.billingAddress || {};
    const resolvedCompanyAbn = String(companyData.abn || companyData.custentity_abn || '').trim();
    payload.billingAddress = {
      companyName: resolvedCompanyName,
      name: resolvedCompanyName,
      poBox: addr.poBox || addr.box || null,
      street1: addr.street1 || addr.street || addr.address1 || '',
      street: addr.street || addr.street1 || addr.address1 || '',
      street2: addr.street2 || addr.address2 || null,
      city: addr.city || addr.suburb || '',
      suburb: addr.suburb || addr.city || '',
      state: addr.state || '',
      postcode: addr.postcode || addr.postalCode || addr.zip || '',
      postalCode: addr.postalCode || addr.postcode || addr.zip || '',
      abn: resolvedCompanyAbn
    };
    payload.companyAddress = payload.billingAddress;
    if (resolvedCompanyAbn) {
      payload.abn = resolvedCompanyAbn;
      payload.companyAbn = resolvedCompanyAbn;
    }
  }

  return payload;
}
