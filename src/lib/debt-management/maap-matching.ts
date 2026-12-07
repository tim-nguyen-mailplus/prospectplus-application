import type {
  DebtMaapMatchBasis,
  DebtMaapPaymentRecord,
  DebtMaapPaymentSummary,
} from '@/lib/debt-management-types';

/**
 * Convert an Excel serial date number (e.g. 46358) or date string into YYYY-MM-DD.
 */
export function normalizeMaapExcelDate(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Excel epoch starts 1899-12-30 (accounting for Excel's 1900 leap year bug)
    const utcDays = Math.floor(val - 25569);
    const utcMs = utcDays * 86400 * 1000;
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }

  const str = String(val).trim();
  if (!str) return null;

  // Numeric string representing Excel serial
  if (/^\d{5}$/.test(str)) {
    return normalizeMaapExcelDate(Number(str));
  }

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }

  // Australian DD/MM/YYYY or D/M/YYYY
  const auMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (auMatch) {
    const [, day, month, year] = auMatch;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return null;
}

/**
 * Parse NetSuite's "MAAP Proposed Customer" field, e.g.:
 * "49781 Redpath Australia Pty Ltd - Brisbane"
 * -> { accountNumber: "49781", customerName: "Redpath Australia Pty Ltd - Brisbane" }
 */
export function parseMaapProposedCustomer(raw: unknown): {
  raw: string | null;
  accountNumber: string | null;
  customerName: string | null;
} {
  const str = String(raw ?? '').trim();
  if (!str) {
    return { raw: null, accountNumber: null, customerName: null };
  }

  const leadingMatch = str.match(/^(\d{3,12})\s+(.+)$/);
  if (leadingMatch) {
    return {
      raw: str,
      accountNumber: leadingMatch[1].trim(),
      customerName: leadingMatch[2].trim(),
    };
  }

  return {
    raw: str,
    accountNumber: null,
    customerName: str,
  };
}

export function normalizeMaapAccountKey(val: unknown): string {
  return String(val ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function normalizeCustomerNameKey(val: unknown): string {
  return String(val ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function getRowField(row: Record<string, any>, candidates: string[]): any {
  const keys = Object.keys(row);
  for (const candidate of candidates) {
    if (row[candidate] !== undefined) return row[candidate];
  }
  const lowerMap = new Map<string, string>();
  for (const k of keys) {
    lowerMap.set(k.trim().toLowerCase(), k);
  }
  for (const candidate of candidates) {
    const matchedKey = lowerMap.get(candidate.trim().toLowerCase());
    if (matchedKey !== undefined) return row[matchedKey];
  }
  return undefined;
}

export interface ParsedMaapSheetResult {
  records: DebtMaapPaymentRecord[];
  skippedRows: number;
  totalAmount: number;
}

/**
 * Parse raw sheet rows from a MAAP Received Payments Excel export.
 * Skips summary/total rows (e.g. "Overall Total") and blank rows.
 */
export function parseMaapExcelRows(rawRows: Record<string, any>[]): ParsedMaapSheetResult {
  const records: DebtMaapPaymentRecord[] = [];
  let skippedRows = 0;
  let totalAmount = 0;

  rawRows.forEach((row, index) => {
    const period = String(getRowField(row, ['Period']) ?? '').trim();
    const docNumRaw = getRowField(row, ['Document Number', 'Doc Number', 'Document #']);
    const documentNumber = docNumRaw !== undefined && docNumRaw !== null ? String(docNumRaw).trim() : '';
    const maapClientAccountRaw = getRowField(row, ['MAAP Client Account', 'MAAP Bank Acct', 'MAAP Number']);
    const maapClientAccount =
      maapClientAccountRaw !== undefined && maapClientAccountRaw !== null
        ? String(maapClientAccountRaw).trim()
        : '';
    const proposedCustomerRaw = getRowField(row, ['MAAP Proposed Customer', 'Proposed Customer']);
    const parsedCustomer = parseMaapProposedCustomer(proposedCustomerRaw);

    // Skip summary rows like "Overall Total" or empty rows with no identifying fields
    if (
      period.toLowerCase() === 'overall total' ||
      period.toLowerCase() === 'total' ||
      (!maapClientAccount && !parsedCustomer.raw && !documentNumber)
    ) {
      skippedRows += 1;
      return;
    }

    const amountRaw = getRowField(row, ['Amount', 'Payment Amount']);
    const amountNum =
      typeof amountRaw === 'number'
        ? amountRaw
        : Number(String(amountRaw ?? '0').replace(/[^0-9.-]/g, ''));
    const amount = Number.isFinite(amountNum) ? Number(amountNum.toFixed(2)) : 0;

    if (amount <= 0 && !documentNumber) {
      skippedRows += 1;
      return;
    }

    const dateVal = normalizeMaapExcelDate(getRowField(row, ['Date', 'Payment Date']));
    const internalIdRaw = getRowField(row, ['Internal ID', 'InternalId']);
    const internalId =
      internalIdRaw !== undefined && internalIdRaw !== null ? String(internalIdRaw).trim() : null;
    const paymentTypeRaw = getRowField(row, ['Payment Type']);
    const paymentCategoryRaw = getRowField(row, ['MAAP Payment Category']);
    const typeRaw = getRowField(row, ['Type']);

    totalAmount += amount;
    records.push({
      id: internalId || documentNumber || `maap-${index + 1}`,
      period: period || null,
      date: dateVal,
      documentNumber: documentNumber || null,
      paymentCategory: paymentCategoryRaw ? String(paymentCategoryRaw).trim() : null,
      paymentType: paymentTypeRaw ? String(paymentTypeRaw).trim() : null,
      internalId,
      type: typeRaw ? String(typeRaw).trim() : null,
      amount,
      proposedCustomerRaw: parsedCustomer.raw,
      proposedAccountNumber: parsedCustomer.accountNumber,
      proposedCustomerName: parsedCustomer.customerName,
      maapClientAccount: maapClientAccount || null,
    });
  });

  return {
    records,
    skippedRows,
    totalAmount: Number(totalAmount.toFixed(2)),
  };
}

export interface MaapLookupIndex {
  byMaapAccount: Map<string, DebtMaapPaymentRecord[]>;
  byProposedAccountNo: Map<string, DebtMaapPaymentRecord[]>;
  byProposedCustomerName: Map<string, DebtMaapPaymentRecord[]>;
}

export function buildMaapLookupIndex(records: DebtMaapPaymentRecord[]): MaapLookupIndex {
  const byMaapAccount = new Map<string, DebtMaapPaymentRecord[]>();
  const byProposedAccountNo = new Map<string, DebtMaapPaymentRecord[]>();
  const byProposedCustomerName = new Map<string, DebtMaapPaymentRecord[]>();

  const append = (map: Map<string, DebtMaapPaymentRecord[]>, key: string, rec: DebtMaapPaymentRecord) => {
    if (!key) return;
    const list = map.get(key) || [];
    list.push(rec);
    map.set(key, list);
  };

  for (const rec of records) {
    if (rec.maapClientAccount) {
      append(byMaapAccount, normalizeMaapAccountKey(rec.maapClientAccount), rec);
    }
    if (rec.proposedAccountNumber) {
      append(byProposedAccountNo, normalizeMaapAccountKey(rec.proposedAccountNumber), rec);
    }
    if (rec.proposedCustomerName) {
      append(byProposedCustomerName, normalizeCustomerNameKey(rec.proposedCustomerName), rec);
    }
  }

  return {
    byMaapAccount,
    byProposedAccountNo,
    byProposedCustomerName,
  };
}

export function matchAccountToMaapPayments(
  account: {
    maapBankAcctNo?: string | null;
    accountNumber?: string | null;
    companyName?: string | null;
  },
  index: MaapLookupIndex
): DebtMaapPaymentSummary | null {
  const maapKey = normalizeMaapAccountKey(account.maapBankAcctNo);
  const accNoKey = normalizeMaapAccountKey(account.accountNumber);
  const nameKey = normalizeCustomerNameKey(account.companyName);

  const maapMatches = maapKey ? index.byMaapAccount.get(maapKey) || [] : [];
  const proposedAccMatches = accNoKey ? index.byProposedAccountNo.get(accNoKey) || [] : [];
  const proposedNameMatches = nameKey ? index.byProposedCustomerName.get(nameKey) || [] : [];

  const matchedByMaapNumber = maapMatches.length > 0;
  const matchedByProposedCustomer =
    proposedAccMatches.length > 0 || proposedNameMatches.length > 0;

  if (!matchedByMaapNumber && !matchedByProposedCustomer) {
    return null;
  }

  const deduped = new Map<string, DebtMaapPaymentRecord>();
  for (const rec of [...maapMatches, ...proposedAccMatches, ...proposedNameMatches]) {
    const dedupeKey = `${rec.id}|${rec.documentNumber || ''}|${rec.amount}|${rec.date || ''}`;
    if (!deduped.has(dedupeKey)) {
      deduped.set(dedupeKey, rec);
    }
  }

  const records = Array.from(deduped.values());
  const totalAmount = Number(
    records.reduce((sum, r) => sum + (Number(r.amount) || 0), 0).toFixed(2)
  );

  const dates = records
    .map((r) => r.date)
    .filter((d): d is string => Boolean(d))
    .sort();
  const latestPaymentDate = dates.length > 0 ? dates[dates.length - 1] : null;

  const docNumbers = Array.from(
    new Set(records.map((r) => r.documentNumber).filter((d): d is string => Boolean(d)))
  );

  let matchBasis: DebtMaapMatchBasis = 'maap_number';
  if (matchedByMaapNumber && matchedByProposedCustomer) {
    matchBasis = 'both';
  } else if (matchedByProposedCustomer) {
    matchBasis = 'proposed_customer';
  }

  const first = records[0];

  return {
    hasPayment: true,
    totalAmount,
    paymentCount: records.length,
    latestPaymentDate,
    maapClientAccount: first?.maapClientAccount || null,
    proposedCustomer: first?.proposedCustomerRaw || first?.proposedCustomerName || null,
    documentNumbers: docNumbers,
    matchBasis,
    payments: records.map((r) => ({
      id: r.id,
      documentNumber: r.documentNumber || null,
      date: r.date || null,
      amount: r.amount,
      paymentType: r.paymentType || null,
      period: r.period || null,
      maapClientAccount: r.maapClientAccount || null,
      proposedCustomer: r.proposedCustomerRaw || r.proposedCustomerName || null,
    })),
  };
}
