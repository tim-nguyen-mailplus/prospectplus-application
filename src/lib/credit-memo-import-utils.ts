import type { CustomerCreditMemoLine } from '@/lib/accounting-types';

export interface CreditMemoImportGroup {
  deterministicId: string; // CM-{creditMemoInternalId}-{invoiceInternalId || cleanInvoiceId}
  internalId: string;
  creditMemoInternalId: string;
  creditMemoNumber: string; // e.g. CM20104
  creditDate: string; // YYYY-MM-DD
  creditMonth: string; // YYYY-MM
  invoiceInternalId: string;
  invoiceDocumentNumber: string; // e.g. INV1321256
  cleanInvoiceId: string;
  customerInternalId: string;
  companyName: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  lines: CustomerCreditMemoLine[];
  sourceRowIndices: number[];
}

export interface SkippedCreditMemoRow {
  rowIndex: number;
  creditMemoNumber: string;
  invoiceDocumentNumber: string;
  reason: string;
}

export type CreditMemoStandardField =
  | 'internalId'
  | 'creditMemoInternalId'
  | 'creditMemoNumber'
  | 'creditDate'
  | 'invoiceInternalId'
  | 'invoiceDocumentNumber'
  | 'customerInternalId'
  | 'companyName'
  | 'amount'
  | 'item'
  | 'itemRate'
  | 'quantity'
  | 'taxItem';

export const STANDARD_CREDIT_MEMO_FIELDS: Array<{
  key: CreditMemoStandardField;
  label: string;
  required?: boolean;
}> = [
  { key: 'internalId', label: 'Internal ID' },
  { key: 'creditMemoInternalId', label: 'Credit Memo Internal ID', required: true },
  { key: 'creditMemoNumber', label: 'Credit Memo Document ID', required: true },
  { key: 'creditDate', label: 'Date', required: true },
  { key: 'invoiceInternalId', label: 'Invoice Internal ID', required: true },
  { key: 'invoiceDocumentNumber', label: 'Invoice Document ID' },
  { key: 'customerInternalId', label: 'Customer Internal ID' },
  { key: 'companyName', label: 'Company Name' },
  { key: 'amount', label: 'Amount', required: true },
  { key: 'item', label: 'Item' },
  { key: 'itemRate', label: 'Item Rate' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'taxItem', label: 'Tax Item' },
];

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

export function isTaxableGstCode(taxItem: string): boolean {
  const upper = String(taxItem || '').trim().toUpperCase();
  if (!upper) return false;
  if (upper === 'GSTFR' || upper.includes('FREE') || upper === 'EXEMPT' || upper === 'N/T') {
    return false;
  }
  return upper.includes('GST');
}

export function cleanInvoiceDocNumber(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^#/, '')
    .replace(/^INV/i, '')
    .trim();
}

export function parseCurrencyValue(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? round2(raw) : 0;
  }
  const str = String(raw || '').trim();
  if (!str) return 0;
  const isNeg = str.startsWith('(') && str.endsWith(')');
  const cleaned = str.replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  if (Number.isNaN(parsed)) return 0;
  return round2(isNeg ? -Math.abs(parsed) : parsed);
}

export function normalizeDateIso(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str) return '';

  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or D/M/YYYY (AU / NetSuite export)
  const auMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (auMatch) {
    const [, d, m, y] = auMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

export function autoDetectCreditMemoColumnMappings(
  headers: string[]
): Record<CreditMemoStandardField, string> {
  const mapping: Record<CreditMemoStandardField, string> = {
    internalId: '',
    creditMemoInternalId: '',
    creditMemoNumber: '',
    creditDate: '',
    invoiceInternalId: '',
    invoiceDocumentNumber: '',
    customerInternalId: '',
    companyName: '',
    amount: '',
    item: '',
    itemRate: '',
    quantity: '',
    taxItem: '',
  };

  const normalized = headers.map((h) => ({
    raw: h,
    clean: h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  const findExact = (candidates: string[]) =>
    normalized.find((h) => candidates.includes(h.clean))?.raw || '';

  mapping.internalId = findExact(['internalid']);
  mapping.creditMemoInternalId = findExact(['creditmemointernalid', 'cminternalid']);
  mapping.creditMemoNumber = findExact([
    'creditmemodocumentid',
    'creditmemonumber',
    'cmnumber',
    'cmdocumentid',
  ]);
  mapping.creditDate = findExact(['date', 'creditdate', 'creditmemodate']);
  mapping.invoiceInternalId = findExact(['invoiceinternalid', 'createdfrominternalid']);
  mapping.invoiceDocumentNumber = findExact([
    'invoicedocumentid',
    'invoicedocumentnumber',
    'invoicenumber',
    'documentnumber',
  ]);
  mapping.customerInternalId = findExact(['customerinternalid', 'entityid']);
  mapping.companyName = findExact(['companyname', 'customername', 'customer']);
  mapping.amount = findExact(['amount', 'amountnet', 'linetotal']);
  mapping.item = findExact(['item', 'itemname', 'service']);
  mapping.itemRate = findExact(['itemrate', 'rate', 'unitrate']);
  mapping.quantity = findExact(['quantity', 'qty']);
  mapping.taxItem = findExact(['taxitem', 'taxcode', 'tax']);

  return mapping;
}

export function normalizeAndGroupCreditMemoRows(
  rows: Record<string, any>[],
  mapping: Record<CreditMemoStandardField, string>
): {
  groups: CreditMemoImportGroup[];
  skipped: SkippedCreditMemoRow[];
} {
  const skipped: SkippedCreditMemoRow[] = [];

  interface RawGroup {
    internalId: string;
    creditMemoInternalId: string;
    creditMemoNumber: string;
    creditDate: string;
    invoiceInternalId: string;
    invoiceDocumentNumber: string;
    cleanInvoiceId: string;
    customerInternalId: string;
    companyName: string;
    serviceRows: Array<{
      rowIndex: number;
      itemName: string;
      itemRate: number;
      quantity: number;
      amountExGst: number;
      taxItem: string;
    }>;
    gstRowsTotal: number;
    hasExplicitGstRow: boolean;
    sourceRowIndices: number[];
  }

  const groupMap = new Map<string, RawGroup>();
  const explicitZeroTaxGroupKeys = new Set<string>();

  rows.forEach((row, idx) => {
    const rowIndex = idx + 1;
    const getVal = (field: CreditMemoStandardField) => {
      const col = mapping[field];
      return col ? String(row[col] ?? '').trim() : '';
    };

    const internalId = getVal('internalId');
    const creditMemoInternalId = getVal('creditMemoInternalId') || internalId;
    const creditMemoNumber = getVal('creditMemoNumber');
    const creditDate = normalizeDateIso(getVal('creditDate'));
    const invoiceInternalId = getVal('invoiceInternalId');
    const invoiceDocumentNumber = getVal('invoiceDocumentNumber');
    const cleanInvoiceId = cleanInvoiceDocNumber(invoiceDocumentNumber);
    const customerInternalId = getVal('customerInternalId');
    const companyName = getVal('companyName');
    const rawAmount = parseCurrencyValue(getVal('amount'));
    const amountMag = round2(Math.abs(rawAmount));
    const itemName = getVal('item') || 'Credit Adjustment';
    const itemRate = round2(Math.abs(parseCurrencyValue(getVal('itemRate'))));
    const quantity = Math.abs(parseCurrencyValue(getVal('quantity'))) || 1;
    const taxItem = getVal('taxItem') || 'GST';

    if (!creditMemoInternalId && !creditMemoNumber) {
      skipped.push({
        rowIndex,
        creditMemoNumber: creditMemoNumber || '(missing)',
        invoiceDocumentNumber,
        reason: 'Missing Credit Memo Internal ID and Credit Memo Document ID',
      });
      return;
    }

    if (!invoiceInternalId && !cleanInvoiceId) {
      skipped.push({
        rowIndex,
        creditMemoNumber,
        invoiceDocumentNumber: invoiceDocumentNumber || '(missing)',
        reason: 'Missing Invoice Internal ID and Invoice Document ID',
      });
      return;
    }

    if (!creditDate) {
      skipped.push({
        rowIndex,
        creditMemoNumber,
        invoiceDocumentNumber,
        reason: 'Invalid or missing Date',
      });
      return;
    }

    const groupKey = `${creditMemoInternalId || creditMemoNumber}::${invoiceInternalId || cleanInvoiceId}`;
    const lowerItem = itemName.trim().toLowerCase();
    const isExplicitTaxRow =
      lowerItem === 'gst' || lowerItem === 'gstfr' || lowerItem === 'tax';

    if (amountMag <= 0) {
      if (isExplicitTaxRow) {
        explicitZeroTaxGroupKeys.add(groupKey);
      }
      skipped.push({
        rowIndex,
        creditMemoNumber,
        invoiceDocumentNumber,
        reason: 'Zero Amount row',
      });
      return;
    }

    let group = groupMap.get(groupKey);
    if (!group) {
      group = {
        internalId: internalId || creditMemoInternalId,
        creditMemoInternalId: creditMemoInternalId || creditMemoNumber,
        creditMemoNumber: creditMemoNumber || creditMemoInternalId,
        creditDate,
        invoiceInternalId,
        invoiceDocumentNumber,
        cleanInvoiceId,
        customerInternalId,
        companyName,
        serviceRows: [],
        gstRowsTotal: 0,
        hasExplicitGstRow: false,
        sourceRowIndices: [],
      };
      groupMap.set(groupKey, group);
    }

    // Carry forward customer metadata from non-empty sibling rows
    if (!group.customerInternalId && customerInternalId) {
      group.customerInternalId = customerInternalId;
    }
    if (!group.companyName && companyName) {
      group.companyName = companyName;
    }
    if (!group.invoiceDocumentNumber && invoiceDocumentNumber) {
      group.invoiceDocumentNumber = invoiceDocumentNumber;
      group.cleanInvoiceId = cleanInvoiceId;
    }

    group.sourceRowIndices.push(rowIndex);

    if (isExplicitTaxRow) {
      group.hasExplicitGstRow = true;
      group.gstRowsTotal = round2(group.gstRowsTotal + amountMag);
    } else {
      group.serviceRows.push({
        rowIndex,
        itemName,
        itemRate,
        quantity,
        amountExGst: amountMag,
        taxItem,
      });
    }
  });

  // Preserve explicit $0.00 tax rows (e.g. GSTfr or rounded $0.00 GST) so the 10% fallback does not fire
  for (const groupKey of explicitZeroTaxGroupKeys) {
    const group = groupMap.get(groupKey);
    if (group) {
      group.hasExplicitGstRow = true;
    }
  }

  const groups: CreditMemoImportGroup[] = [];
  for (const g of groupMap.values()) {
    const amountExGst = round2(
      g.serviceRows.reduce((sum, line) => sum + line.amountExGst, 0)
    );
    let gstAmount = g.hasExplicitGstRow ? round2(g.gstRowsTotal) : 0;

    if (!g.hasExplicitGstRow) {
      // Fallback: compute 10% GST for GST-taxed lines if NetSuite didn't include a separate GST row
      gstAmount = round2(
        g.serviceRows.reduce((sum, line) => {
          return sum + (isTaxableGstCode(line.taxItem) ? line.amountExGst * 0.1 : 0);
        }, 0)
      );
    }

    const lines: CustomerCreditMemoLine[] = g.serviceRows.map((line, i) => {
      const ratio = amountExGst > 0 ? line.amountExGst / amountExGst : 0;
      const lineGst = round2(gstAmount * ratio);
      return {
        lineNumber: i + 1,
        itemName: line.itemName,
        itemRate: line.itemRate,
        quantity: line.quantity,
        amountExGst: line.amountExGst,
        taxItem: line.taxItem,
        gstAmount: lineGst,
        amountIncGst: round2(line.amountExGst + lineGst),
      };
    });

    const amountIncGst = round2(amountExGst + gstAmount);
    const deterministicId = `CM-${g.creditMemoInternalId}-${g.invoiceInternalId || g.cleanInvoiceId}`;

    groups.push({
      deterministicId,
      internalId: g.internalId,
      creditMemoInternalId: g.creditMemoInternalId,
      creditMemoNumber: g.creditMemoNumber,
      creditDate: g.creditDate,
      creditMonth: g.creditDate.slice(0, 7),
      invoiceInternalId: g.invoiceInternalId,
      invoiceDocumentNumber: g.invoiceDocumentNumber,
      cleanInvoiceId: g.cleanInvoiceId,
      customerInternalId: g.customerInternalId,
      companyName: g.companyName,
      amountExGst,
      gstAmount,
      amountIncGst,
      lines,
      sourceRowIndices: g.sourceRowIndices,
    });
  }

  return { groups, skipped };
}

export function generateSampleCreditMemoCsv(): string {
  const headers = [
    'Internal ID',
    'Credit Memo Internal ID',
    'Credit Memo Document ID',
    'Date',
    'Invoice Internal ID',
    'Invoice Document ID',
    'Customer Internal ID',
    'Company Name',
    'Amount',
    'Item',
    'Item Rate',
    'Quantity',
    'Tax Item',
  ];
  const sampleRows = [
    [
      '5348729',
      '5348729',
      'CM20104',
      '13/4/2026',
      '5319242',
      'INV1321256',
      '1666483',
      'Nicholas Associates Architects Pty Ltd - Alexandria',
      '-86.00',
      'Pick up and Delivery from PO',
      '21.50',
      '-4',
      'GST',
    ],
    [
      '5348729',
      '5348729',
      'CM20104',
      '13/4/2026',
      '5319242',
      'INV1321256',
      '1666483',
      'Nicholas Associates Architects Pty Ltd - Alexandria',
      '-9.00',
      'Account Admin Fee',
      '9.00',
      '-1',
      'GST',
    ],
    [
      '5348729',
      '5348729',
      'CM20104',
      '13/4/2026',
      '5319242',
      'INV1321256',
      '1666483',
      'Nicholas Associates Architects Pty Ltd - Alexandria',
      '-13.77',
      'Fuel Surcharge',
      '13.77',
      '-1',
      'GST',
    ],
    [
      '5348729',
      '5348729',
      'CM20104',
      '13/4/2026',
      '5319242',
      'INV1321256',
      '',
      '',
      '-10.88',
      'GST',
      '10.00',
      '-1',
      'GST',
    ],
  ];
  return [
    headers.join(','),
    ...sampleRows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')),
  ].join('\n');
}
