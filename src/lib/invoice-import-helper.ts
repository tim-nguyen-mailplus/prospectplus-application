/**
 * Shared helper utilities for parsing, grouping, and formatting customer invoices
 * and their line items for bulk import into the Firestore subcollection:
 * companies/{Customer Internal ID}/invoices/{Document Number}
 */

import { parseDateString, getInvoiceLineItemSortPriority } from './utils';

export interface RawInvoiceRow {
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

  'Item Rate'?: string | number;
  itemRate?: string | number;
  rate?: string | number;

  'Quantity'?: string | number;
  quantity?: string | number;
  qty?: string | number;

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
  gstApplicable?: string;
}

export interface GroupedInvoiceImportPayload {
  customerInternalId: string;
  documentNumber: string;
  invoiceInternalId?: string;
  rawDate?: string;
  invoiceDate?: string;
  invoiceType?: string;
  invoiceStatus?: string;
  companyName?: string;
  customerName?: string;
  franchiseeName?: string;
  entityId?: string;
  items: InvoiceImportLineItem[];
  invoiceTotal?: number | string;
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
 * Normalizes invoice type names to standard ProspectPlus categories.
 * Maps "- None -", "service invoice", etc. to "Service".
 */
export function normalizeInvoiceType(typeVal?: any): string {
  const raw = String(typeVal || '').trim();
  const lower = raw.toLowerCase();

  if (
    !raw ||
    raw === '- None -' ||
    lower === 'service invoice' ||
    lower === 'serivce invoice' ||
    lower === 'serivce' ||
    lower === 'standard service'
  ) {
    return 'Service';
  }

  return raw;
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
 * Formats a raw line item into a normalized InvoiceImportLineItem.
 */
export function formatInvoiceLineItem(row: RawInvoiceRow | any[] | any): InvoiceImportLineItem {
  if (Array.isArray(row)) {
    // Array positional: 9: Item, 10: Item Rate, 11: Quantity, 12: Amount
    const item = parseStr(row[9] || 'Service');
    const rate = parseNum(row[10]);
    const qty = parseNum(row[11]) || 1;
    const amount = parseNum(row[12]) || Number((rate * qty).toFixed(2));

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
      gstApplicable: 'Yes'
    };
  }

  const item = parseStr(row.Item || row.item || row.service || row.itemName || 'Service');
  const rate = parseNum(row['Item Rate'] || row.itemRate || row.rate);
  const qty = parseNum(row.Quantity || row.quantity || row.qty) || 1;
  const amount = parseNum(row.Amount || row.amount || row.totalAmount) || Number((rate * qty).toFixed(2));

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
    gstApplicable: 'Yes'
  };
}

/**
 * Groups multiple CSV rows (where each row represents an invoice line item)
 * into consolidated invoice objects keyed by (Customer Internal ID + Document Number).
 */
export function groupCsvRowsIntoInvoices(rows: (RawInvoiceRow | any[])[]): GroupedInvoiceImportPayload[] {
  const invoiceMap = new Map<string, GroupedInvoiceImportPayload>();

  for (const row of rows) {
    if (!row) continue;

    let customerInternalId = '';
    let documentNumber = '';
    let invoiceInternalId = '';
    let rawDate = '';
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
    } else {
      customerInternalId = parseStr(row['Customer Internal ID'] || row.customerInternalId || row.companyId);
      documentNumber = parseStr(row['Document Number'] || row.documentNumber || row.invoiceDocumentID || row.invoiceNum);
      invoiceInternalId = parseStr(row['Invoice Internal ID'] || row.invoiceInternalId || row.invoiceInternalID || row['Internal ID'] || row.internalId);
      rawDate = parseStr(row['Last Invoice Date'] || row.lastInvoiceDate || row['Date'] || row.invoiceDate || row.date);
      invoiceType = parseStr(row['Invoice Type'] || row.invoiceType || row['Type'] || row.type);
      invoiceStatus = parseStr(row['Invoice Status'] || row.invoiceStatus || row.status || row['Status']);
      companyName = parseStr(row['Company Name'] || row.companyName || row.customerName);
      franchiseeName = parseStr(row['Franchisee'] || row.franchisee || row.franchiseeName);
      entityId = parseStr(row['ID'] || row.id || row.entityId);
    }

    if (!customerInternalId || !documentNumber) {
      // Must have both customer ID and document number
      continue;
    }

    const groupKey = `${customerInternalId}::${documentNumber}`;
    const lineItem = formatInvoiceLineItem(row);

    if (!invoiceMap.has(groupKey)) {
      const { isoDate } = normalizeInvoiceDate(rawDate);
      invoiceMap.set(groupKey, {
        customerInternalId,
        documentNumber,
        invoiceInternalId,
        rawDate,
        invoiceDate: isoDate,
        invoiceType: normalizeInvoiceType(invoiceType),
        invoiceStatus: invoiceStatus || 'Paid In Full',
        companyName,
        customerName: companyName,
        franchiseeName,
        entityId,
        items: [lineItem],
        invoiceTotal: lineItem.totalAmount
      });
    } else {
      const existing = invoiceMap.get(groupKey)!;
      existing.items.push(lineItem);

      // Backfill header fields if earlier row missed them
      if (!existing.invoiceInternalId && invoiceInternalId) existing.invoiceInternalId = invoiceInternalId;
      if (!existing.rawDate && rawDate) {
        existing.rawDate = rawDate;
        existing.invoiceDate = normalizeInvoiceDate(rawDate).isoDate;
      }
      if (!existing.companyName && companyName) {
        existing.companyName = companyName;
        existing.customerName = companyName;
      }
      if (!existing.franchiseeName && franchiseeName) existing.franchiseeName = franchiseeName;
      if (!existing.entityId && entityId) existing.entityId = entityId;
      if (!existing.invoiceType && invoiceType) existing.invoiceType = normalizeInvoiceType(invoiceType);
      if (!existing.invoiceStatus && invoiceStatus) existing.invoiceStatus = invoiceStatus;
    }
  }

  // Calculate invoiceTotal for all grouped invoices and sort line items
  for (const inv of invoiceMap.values()) {
    inv.items.sort((a, b) => getInvoiceLineItemSortPriority(a) - getInvoiceLineItemSortPriority(b));
    const total = inv.items.reduce((sum, it) => sum + (it.totalAmount || 0), 0);
    inv.invoiceTotal = Number(total.toFixed(2));
  }

  return Array.from(invoiceMap.values());
}

/**
 * Builds the Firestore document payload conforming strictly to the existing
 * ProspectPlus `Invoice` schema for subcollections.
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
  const items = [...(inv.items || [])].sort(
    (a, b) => getInvoiceLineItemSortPriority(a) - getInvoiceLineItemSortPriority(b)
  );

  const invoiceTotal = items.reduce((sum, it) => sum + (it.totalAmount || 0), 0);

  const payload: Record<string, any> = {
    id: inv.documentNumber,
    documentId: inv.documentNumber,
    invoiceDocumentID: inv.documentNumber,
    invoiceInternalID: inv.invoiceInternalId || existingData.invoiceInternalID || '',
    invoiceDate: isoDate,
    rawInvoiceDate: inv.rawDate || existingData.rawInvoiceDate || isoDate,
    invoiceType: normalizedType,
    invoiceStatus: inv.invoiceStatus || existingData.invoiceStatus || 'Paid In Full',
    status: inv.invoiceStatus || existingData.status || 'Paid In Full',
    invoiceTotal: Number(invoiceTotal.toFixed(2)),
    companyId: inv.customerInternalId,
    customerId: inv.customerInternalId,
    companyName: resolvedCompanyName,
    customerName: resolvedCompanyName,
    franchiseeName: resolvedFranchiseeName,
    entityId: resolvedEntityId,
    syncedWithNetSuite: true,
    items,
    createdAt: existingData.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  // Preserve existing billingAddress or snapshot from company
  if (existingData.billingAddress) {
    payload.billingAddress = existingData.billingAddress;
    payload.companyAddress = existingData.companyAddress || existingData.billingAddress;
  } else if (companyData.address || companyData.billingAddress) {
    const addr = companyData.address || companyData.billingAddress || {};
    payload.billingAddress = {
      companyName: resolvedCompanyName,
      street1: addr.street1 || addr.street || '',
      city: addr.city || addr.suburb || '',
      state: addr.state || '',
      postcode: addr.postcode || addr.postalCode || '',
      abn: companyData.abn || companyData.custentity_abn || ''
    };
    payload.companyAddress = payload.billingAddress;
  }

  return payload;
}

