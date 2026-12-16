import type { FranchiseeBillCreditLine } from '@/lib/accounting-types';
import {
  cleanInvoiceDocNumber,
  isTaxableGstCode,
  normalizeDateIso,
  parseCurrencyValue,
} from '@/lib/credit-memo-import-utils';

export interface BillCreditImportGroup {
  deterministicId: string; // BC-{billCreditInternalId}-{cleanInvoiceId || invoiceInternalId}
  internalId: string;
  billCreditInternalId: string;
  billCreditNumber: string;
  creditDate: string; // YYYY-MM-DD (optional in CSV; resolved from linked CM or fallback)
  creditMonth: string; // YYYY-MM
  invoiceInternalId: string;
  invoiceDocumentNumber: string;
  cleanInvoiceId: string;
  linkedCreditMemoInternalId: string;
  linkedCreditMemoNumber: string;
  linkedFranchiseeInternalId?: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  lines: FranchiseeBillCreditLine[];
  sourceRowIndices: number[];
}

export interface SkippedBillCreditRow {
  rowIndex: number;
  billCreditNumber: string;
  invoiceDocumentNumber: string;
  reason: string;
}

export type BillCreditStandardField =
  | 'internalId'
  | 'billCreditInternalId'
  | 'billCreditNumber'
  | 'invoiceInternalId'
  | 'invoiceDocumentNumber'
  | 'linkedCreditMemoInternalId'
  | 'linkedCreditMemoNumber'
  | 'linkedFranchiseeInternalId'
  | 'memo'
  | 'amount'
  | 'taxItem'
  | 'creditDate';

export const STANDARD_BILL_CREDIT_FIELDS: Array<{
  key: BillCreditStandardField;
  label: string;
  required?: boolean;
}> = [
  { key: 'internalId', label: 'Internal ID' },
  { key: 'billCreditInternalId', label: 'Bill Credit Internal ID', required: true },
  { key: 'billCreditNumber', label: 'Bill Credit Document ID' },
  { key: 'creditDate', label: 'Date' },
  { key: 'invoiceInternalId', label: 'Invoice Internal ID', required: true },
  { key: 'invoiceDocumentNumber', label: 'Invoice Document ID' },
  { key: 'linkedCreditMemoInternalId', label: 'Credit Memo Internal ID' },
  { key: 'linkedCreditMemoNumber', label: 'Credit Memo Document ID' },
  { key: 'linkedFranchiseeInternalId', label: 'Linked Franchisee Internal ID' },
  { key: 'memo', label: 'Memo', required: true },
  { key: 'amount', label: 'Amount', required: true },
  { key: 'taxItem', label: 'Tax Item' },
];

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

export interface ParsedBillCreditMemo {
  isTaxRow: boolean;
  quantity: number;
  itemName: string;
  customerUnitRateExGst: number;
  customerLineCreditExGst: number;
}

/**
 * Parses NetSuite Bill Credit Memo lines such as:
 *   "-4 x Pick up and Delivery from PO @ $21.50"
 *   "4 x Pick up and Delivery from PO @ $21.00"
 *   "Tax" / "GST"
 */
export function parseBillCreditMemo(rawMemo: unknown): ParsedBillCreditMemo {
  const memo = String(rawMemo || '').trim();
  const lower = memo.toLowerCase();
  if (lower === 'tax' || lower === 'gst' || lower === 'gstfr') {
    return {
      isTaxRow: true,
      quantity: 1,
      itemName: 'GST',
      customerUnitRateExGst: 0,
      customerLineCreditExGst: 0,
    };
  }

  const match = memo.match(
    /^-?(\d+(?:\.\d+)?)\s*x\s*(.+?)\s*@\s*\$?([\d,]+(?:\.\d+)?)$/i
  );
  if (match) {
    const parsedQty = parseFloat(match[1]);
    const quantity = Number.isFinite(parsedQty) ? Math.abs(parsedQty) : 1;
    const itemName = match[2].trim();
    const customerUnitRateExGst = round2(parseCurrencyValue(match[3]));
    const customerLineCreditExGst = round2(quantity * customerUnitRateExGst);
    return {
      isTaxRow: false,
      quantity,
      itemName,
      customerUnitRateExGst,
      customerLineCreditExGst,
    };
  }

  return {
    isTaxRow: false,
    quantity: 1,
    itemName: memo || 'Bill Credit Adjustment',
    customerUnitRateExGst: 0,
    customerLineCreditExGst: 0,
  };
}

export function autoDetectBillCreditColumnMappings(
  headers: string[]
): Record<BillCreditStandardField, string> {
  const mapping: Record<BillCreditStandardField, string> = {
    internalId: '',
    billCreditInternalId: '',
    billCreditNumber: '',
    invoiceInternalId: '',
    invoiceDocumentNumber: '',
    linkedCreditMemoInternalId: '',
    linkedCreditMemoNumber: '',
    linkedFranchiseeInternalId: '',
    memo: '',
    amount: '',
    taxItem: '',
    creditDate: '',
  };

  const normalized = headers.map((h) => ({
    raw: h,
    clean: h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  const findExact = (candidates: string[]) =>
    normalized.find((h) => candidates.includes(h.clean))?.raw || '';

  mapping.internalId = findExact(['internalid']);
  mapping.billCreditInternalId = findExact(['billcreditinternalid', 'bcinternalid']);
  mapping.billCreditNumber = findExact([
    'billcreditdocumentid',
    'billcreditnumber',
    'bcnumber',
    'bcdocumentid',
  ]);
  mapping.invoiceInternalId = findExact(['invoiceinternalid', 'createdfrominternalid']);
  mapping.invoiceDocumentNumber = findExact([
    'invoicedocumentid',
    'invoicedocumentnumber',
    'invoicenumber',
  ]);
  mapping.linkedCreditMemoInternalId = findExact([
    'creditmemointernalid',
    'cminternalid',
  ]);
  mapping.linkedCreditMemoNumber = findExact([
    'creditmemodocumentid',
    'creditmemonumber',
    'cmnumber',
  ]);
  mapping.linkedFranchiseeInternalId = findExact([
    'linkedfranchiseeinternalid',
    'franchiseeinternalid',
    'linkedfranchiseeid',
    'franchiseeid',
  ]);
  mapping.memo = findExact(['memo', 'description', 'linedescription']);
  mapping.amount = findExact(['amount', 'amountnet', 'linetotal']);
  mapping.taxItem = findExact(['taxitem', 'taxcode', 'tax']);
  mapping.creditDate = findExact([
    'date',
    'creditdate',
    'billcreditdate',
    'trandate',
    'transactiondate',
    'bcdate',
    'docdate',
    'documentdate',
  ]);

  return mapping;
}

export function normalizeAndGroupBillCreditRows(
  rows: Record<string, any>[],
  mapping: Record<BillCreditStandardField, string>
): {
  groups: BillCreditImportGroup[];
  skipped: SkippedBillCreditRow[];
} {
  const skipped: SkippedBillCreditRow[] = [];

  interface RawGroup {
    internalId: string;
    billCreditInternalId: string;
    billCreditNumber: string;
    creditDate: string;
    invoiceInternalId: string;
    invoiceDocumentNumber: string;
    cleanInvoiceId: string;
    linkedCreditMemoInternalId: string;
    linkedCreditMemoNumber: string;
    linkedFranchiseeInternalId: string;
    serviceRows: Array<{
      rawMemo: string;
      parsed: ParsedBillCreditMemo;
      billLineCreditExGst: number;
      taxItem: string;
    }>;
    taxRowsTotal: number;
    hasExplicitTaxRow: boolean;
    sourceRowIndices: number[];
  }

  const groupMap = new Map<string, RawGroup>();

  rows.forEach((row, idx) => {
    const rowIndex = idx + 1;
    const getVal = (field: BillCreditStandardField) => {
      const col = mapping[field];
      return col ? String(row[col] ?? '').trim() : '';
    };

    const internalId = getVal('internalId');
    const billCreditInternalId = getVal('billCreditInternalId') || internalId;
    const billCreditNumber = getVal('billCreditNumber') || billCreditInternalId;
    const invoiceInternalId = getVal('invoiceInternalId');
    const invoiceDocumentNumber = getVal('invoiceDocumentNumber');
    const cleanInvoiceId = cleanInvoiceDocNumber(invoiceDocumentNumber);
    const linkedCreditMemoInternalId = getVal('linkedCreditMemoInternalId');
    const linkedCreditMemoNumber = getVal('linkedCreditMemoNumber');
    const linkedFranchiseeInternalId = getVal('linkedFranchiseeInternalId');
    const rawMemo = getVal('memo');
    const amountMag = round2(Math.abs(parseCurrencyValue(getVal('amount'))));
    const taxItem = getVal('taxItem') || 'GST';
    const creditDate = normalizeDateIso(getVal('creditDate'));

    if (!billCreditInternalId && !billCreditNumber) {
      skipped.push({
        rowIndex,
        billCreditNumber: billCreditNumber || '(missing)',
        invoiceDocumentNumber,
        reason: 'Missing Bill Credit Internal ID and Document ID',
      });
      return;
    }

    if (!invoiceInternalId && !cleanInvoiceId) {
      skipped.push({
        rowIndex,
        billCreditNumber,
        invoiceDocumentNumber: invoiceDocumentNumber || '(missing)',
        reason: 'Missing Invoice Internal ID and Invoice Document ID',
      });
      return;
    }

    const groupKey = `${billCreditInternalId || billCreditNumber}::${invoiceInternalId || cleanInvoiceId}`;
    const parsed = parseBillCreditMemo(rawMemo);

    let group = groupMap.get(groupKey);
    if (!group) {
      group = {
        internalId: internalId || billCreditInternalId,
        billCreditInternalId: billCreditInternalId || billCreditNumber,
        billCreditNumber,
        creditDate,
        invoiceInternalId,
        invoiceDocumentNumber,
        cleanInvoiceId,
        linkedCreditMemoInternalId,
        linkedCreditMemoNumber,
        linkedFranchiseeInternalId,
        serviceRows: [],
        taxRowsTotal: 0,
        hasExplicitTaxRow: false,
        sourceRowIndices: [],
      };
      groupMap.set(groupKey, group);
    }

    if (!group.creditDate && creditDate) group.creditDate = creditDate;
    if (!group.linkedCreditMemoInternalId && linkedCreditMemoInternalId) {
      group.linkedCreditMemoInternalId = linkedCreditMemoInternalId;
    }
    if (!group.linkedCreditMemoNumber && linkedCreditMemoNumber) {
      group.linkedCreditMemoNumber = linkedCreditMemoNumber;
    }
    if (!group.linkedFranchiseeInternalId && linkedFranchiseeInternalId) {
      group.linkedFranchiseeInternalId = linkedFranchiseeInternalId;
    }

    group.sourceRowIndices.push(rowIndex);

    if (parsed.isTaxRow) {
      group.hasExplicitTaxRow = true;
      group.taxRowsTotal = round2(group.taxRowsTotal + amountMag);
    } else {
      group.serviceRows.push({
        rawMemo,
        parsed,
        billLineCreditExGst: amountMag,
        taxItem,
      });
    }
  });

  const groups: BillCreditImportGroup[] = [];
  for (const g of groupMap.values()) {
    const amountExGst = round2(
      g.serviceRows.reduce((sum, s) => sum + s.billLineCreditExGst, 0)
    );
    let gstAmount = g.hasExplicitTaxRow ? round2(g.taxRowsTotal) : 0;

    if (!g.hasExplicitTaxRow) {
      gstAmount = round2(
        g.serviceRows.reduce((sum, s) => {
          return sum + (isTaxableGstCode(s.taxItem) ? s.billLineCreditExGst * 0.1 : 0);
        }, 0)
      );
    }

    const lines: FranchiseeBillCreditLine[] = g.serviceRows.map((s, i) => {
      const ratio = amountExGst > 0 ? s.billLineCreditExGst / amountExGst : 0;
      const lineGst = round2(gstAmount * ratio);
      const effectiveCommissionPercent =
        s.parsed.customerLineCreditExGst > 0
          ? round2((s.billLineCreditExGst / s.parsed.customerLineCreditExGst) * 100)
          : 0;
      return {
        lineNumber: i + 1,
        rawMemo: s.rawMemo,
        itemName: s.parsed.itemName,
        quantity: s.parsed.quantity,
        customerUnitRateExGst: s.parsed.customerUnitRateExGst,
        customerLineCreditExGst: s.parsed.customerLineCreditExGst,
        billLineCreditExGst: s.billLineCreditExGst,
        effectiveCommissionPercent,
        taxItem: s.taxItem,
        gstAmount: lineGst,
        billLineCreditIncGst: round2(s.billLineCreditExGst + lineGst),
      };
    });

    const amountIncGst = round2(amountExGst + gstAmount);
    const deterministicId = `BC-${g.billCreditInternalId}-${g.cleanInvoiceId || g.invoiceInternalId}`;

    groups.push({
      deterministicId,
      internalId: g.internalId,
      billCreditInternalId: g.billCreditInternalId,
      billCreditNumber: g.billCreditNumber,
      creditDate: g.creditDate,
      creditMonth: g.creditDate ? g.creditDate.slice(0, 7) : '',
      invoiceInternalId: g.invoiceInternalId,
      invoiceDocumentNumber: g.invoiceDocumentNumber,
      cleanInvoiceId: g.cleanInvoiceId,
      linkedCreditMemoInternalId: g.linkedCreditMemoInternalId,
      linkedCreditMemoNumber: g.linkedCreditMemoNumber,
      linkedFranchiseeInternalId: g.linkedFranchiseeInternalId,
      amountExGst,
      gstAmount,
      amountIncGst,
      lines,
      sourceRowIndices: g.sourceRowIndices,
    });
  }

  return { groups, skipped };
}

export function generateSampleBillCreditCsv(): string {
  const headers = [
    'Internal ID',
    'Bill Credit Internal ID',
    'Bill Credit Document ID',
    'Date',
    'Invoice Internal ID',
    'Invoice Document ID',
    'Credit Memo Internal ID',
    'Credit Memo Document ID',
    'Linked Franchisee Internal ID',
    'Memo',
    'Amount',
    'Tax Item',
  ];
  const sampleRows = [
    [
      '5348730',
      '5348730',
      '5348730',
      '15/11/2026',
      '5319242',
      'INV1321256',
      '5348729',
      'CM20104',
      '2086652',
      '-4 x Pick up and Delivery from PO @ $21.50',
      '-60.20',
      'GST',
    ],
    [
      '5348730',
      '5348730',
      '5348730',
      '15/11/2026',
      '5319242',
      'INV1321256',
      '5348729',
      'CM20104',
      '2086652',
      '-1 x Account Admin Fee @ $9.00',
      '-6.30',
      'GST',
    ],
    [
      '5348730',
      '5348730',
      '5348730',
      '15/11/2026',
      '5319242',
      'INV1321256',
      '5348729',
      'CM20104',
      '2086652',
      '-1 x Fuel Surcharge @ $13.77',
      '-9.64',
      'GST',
    ],
    [
      '5348730',
      '5348730',
      '5348730',
      '15/11/2026',
      '5319242',
      'INV1321256',
      '5348729',
      'CM20104',
      '2086652',
      'Tax',
      '-7.61',
      'GST',
    ],
  ];
  return [
    headers.join(','),
    ...sampleRows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')),
  ].join('\n');
}
