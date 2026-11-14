export interface PaymentImportRow {
  rowIndex: number;
  internalId: string;
  paymentInternalId: string;
  paymentNumber: string;
  paymentDate: string; // YYYY-MM-DD
  paymentMonth: string; // YYYY-MM
  paymentMethod: string;
  amountPaid: number;
  customerInternalId: string;
  companyName: string;
  franchiseeName: string;
  invoiceInternalId: string;
  invoiceDocumentNumber: string;
  cleanInvoiceId: string;
  deterministicPaymentId: string;
}

export interface SkippedPaymentRow {
  rowIndex: number;
  paymentNumber: string;
  invoiceDocumentNumber: string;
  reason: string;
}

export type PaymentStandardField =
  | 'internalId'
  | 'paymentInternalId'
  | 'paymentNumber'
  | 'paymentDate'
  | 'paymentMethod'
  | 'amountPaid'
  | 'customerInternalId'
  | 'companyName'
  | 'franchiseeName'
  | 'invoiceInternalId'
  | 'invoiceDocumentNumber';

export const STANDARD_PAYMENT_FIELDS: Array<{
  key: PaymentStandardField;
  label: string;
  required?: boolean;
}> = [
  { key: 'internalId', label: 'Internal ID' },
  { key: 'paymentInternalId', label: 'Payment Internal ID', required: true },
  { key: 'paymentNumber', label: 'Payment Number' },
  { key: 'paymentDate', label: 'Payment Date', required: true },
  { key: 'paymentMethod', label: 'Payment Method' },
  { key: 'amountPaid', label: 'Amount Paid', required: true },
  { key: 'customerInternalId', label: 'Customer Internal ID' },
  { key: 'companyName', label: 'Company Name' },
  { key: 'franchiseeName', label: 'Franchisee' },
  { key: 'invoiceInternalId', label: 'Invoice Internal ID', required: true },
  { key: 'invoiceDocumentNumber', label: 'Document Number (Invoice)' },
];

export function cleanInvoiceDocNumber(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^#/, '')
    .replace(/^INV/i, '')
    .trim();
}

export function parsePaymentCurrency(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Number(raw.toFixed(2)) : 0;
  }
  const str = String(raw || '').trim();
  if (!str) return 0;
  const isNeg = str.startsWith('(') && str.endsWith(')');
  const cleaned = str.replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  if (Number.isNaN(parsed)) return 0;
  return Number((isNeg ? -Math.abs(parsed) : parsed).toFixed(2));
}

export function normalizePaymentDate(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str) return '';

  // YYYY-MM-DD or ISO timestamp
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or D/M/YYYY (AU standard)
  const auMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (auMatch) {
    const [, d, m, y] = auMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Fallback Date parse
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

export function autoDetectPaymentColumnMappings(
  headers: string[]
): Record<string, PaymentStandardField | 'ignore'> {
  const mappings: Record<string, PaymentStandardField | 'ignore'> = {};
  const usedFields = new Set<PaymentStandardField>();

  headers.forEach((h) => {
    const norm = h.trim().toLowerCase();
    let matched: PaymentStandardField | 'ignore' = 'ignore';

    if (norm === 'internal id' || norm === 'internalid') {
      matched = 'internalId';
    } else if (norm === 'payment internal id' || norm === 'paymentinternalid') {
      matched = 'paymentInternalId';
    } else if (
      norm === 'payment number' ||
      norm === 'paymentnumber' ||
      norm === 'payment document number' ||
      norm === 'payment ref' ||
      norm === 'payment reference'
    ) {
      matched = 'paymentNumber';
    } else if (norm === 'payment date' || norm === 'paymentdate' || norm === 'date') {
      matched = 'paymentDate';
    } else if (norm === 'payment method' || norm === 'paymentmethod' || norm === 'method') {
      matched = 'paymentMethod';
    } else if (norm === 'amount paid' || norm === 'amountpaid' || norm === 'amount') {
      matched = 'amountPaid';
    } else if (norm === 'customer internal id' || norm === 'customerinternalid') {
      matched = 'customerInternalId';
    } else if (norm === 'company name' || norm === 'companyname' || norm === 'customer' || norm === 'customer name') {
      matched = 'companyName';
    } else if (norm === 'franchisee' || norm === 'franchisee name' || norm === 'territory') {
      matched = 'franchiseeName';
    } else if (norm === 'invoice internal id' || norm === 'invoiceinternalid') {
      matched = 'invoiceInternalId';
    } else if (norm === 'document number' || norm === 'invoice document number' || norm === 'invoice number') {
      matched = 'invoiceDocumentNumber';
    }

    if (matched !== 'ignore' && !usedFields.has(matched)) {
      mappings[h] = matched;
      usedFields.add(matched);
    } else {
      mappings[h] = 'ignore';
    }
  });

  return mappings;
}

export function buildDeterministicPaymentId(
  paymentInternalId: string,
  internalId: string,
  invoiceInternalId: string,
  cleanInvoiceId: string
): string {
  const pKey = String(paymentInternalId || internalId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const iKey = String(invoiceInternalId || cleanInvoiceId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (pKey && iKey) return `PAY-${pKey}-${iKey}`;
  if (pKey) return `PAY-${pKey}`;
  return `PAY-${iKey || 'UNKNOWN'}`;
}

export function normalizePaymentCsvRows(
  rows: Record<string, any>[],
  mappings: Record<string, PaymentStandardField | 'ignore'>
): {
  payments: PaymentImportRow[];
  skippedRows: SkippedPaymentRow[];
} {
  const reverseMap: Partial<Record<PaymentStandardField, string>> = {};
  for (const [header, field] of Object.entries(mappings)) {
    if (field !== 'ignore' && !reverseMap[field]) {
      reverseMap[field] = header;
    }
  }

  const getVal = (row: Record<string, any>, field: PaymentStandardField): string => {
    const col = reverseMap[field];
    if (!col) return '';
    return String(row[col] ?? '').trim();
  };

  const payments: PaymentImportRow[] = [];
  const skippedRows: SkippedPaymentRow[] = [];

  rows.forEach((row, idx) => {
    const rowIndex = idx + 2; // 1-based + header row
    const internalId = getVal(row, 'internalId');
    const paymentInternalId = getVal(row, 'paymentInternalId');
    const paymentNumber = getVal(row, 'paymentNumber');
    const rawDate = getVal(row, 'paymentDate');
    const paymentDate = normalizePaymentDate(rawDate);
    const paymentMethod = getVal(row, 'paymentMethod');
    const amountPaid = parsePaymentCurrency(getVal(row, 'amountPaid'));
    const customerInternalId = getVal(row, 'customerInternalId');
    const companyName = getVal(row, 'companyName');
    const franchiseeName = getVal(row, 'franchiseeName');
    const invoiceInternalId = getVal(row, 'invoiceInternalId');
    const invoiceDocumentNumber = getVal(row, 'invoiceDocumentNumber');
    const cleanInvoiceId = cleanInvoiceDocNumber(invoiceDocumentNumber);

    if (!invoiceInternalId && !cleanInvoiceId) {
      skippedRows.push({
        rowIndex,
        paymentNumber,
        invoiceDocumentNumber,
        reason: 'Missing Invoice Internal ID and Document Number',
      });
      return;
    }

    if (amountPaid <= 0) {
      skippedRows.push({
        rowIndex,
        paymentNumber,
        invoiceDocumentNumber,
        reason: `Amount Paid must be greater than 0 (got ${amountPaid})`,
      });
      return;
    }

    if (!paymentDate) {
      skippedRows.push({
        rowIndex,
        paymentNumber,
        invoiceDocumentNumber,
        reason: `Invalid or missing Payment Date ('${rawDate}')`,
      });
      return;
    }

    const paymentMonth = paymentDate.slice(0, 7);
    const deterministicPaymentId = buildDeterministicPaymentId(
      paymentInternalId,
      internalId,
      invoiceInternalId,
      cleanInvoiceId
    );

    payments.push({
      rowIndex,
      internalId,
      paymentInternalId,
      paymentNumber,
      paymentDate,
      paymentMonth,
      paymentMethod,
      amountPaid,
      customerInternalId,
      companyName,
      franchiseeName,
      invoiceInternalId,
      invoiceDocumentNumber,
      cleanInvoiceId,
      deterministicPaymentId,
    });
  });

  return { payments, skippedRows };
}

export function generateSamplePaymentCsv(): string {
  const headers = [
    'Internal ID',
    'Payment Internal ID',
    'Payment Number',
    'Payment Date',
    'Payment Method',
    'Amount Paid',
    'Customer Internal ID',
    'Company Name',
    'Franchisee',
    'Invoice Internal ID',
    'Document Number',
  ];
  const sampleRow = [
    '990101',
    '880451',
    'PYMT10452',
    '12/11/2026',
    'EFT',
    '427.31',
    '1840945',
    'AlkaWay - Mullimbimby',
    'Byron Bay',
    '771234',
    'INV1374472',
  ];
  return `${headers.join(',')}\n${sampleRow.join(',')}\n`;
}
