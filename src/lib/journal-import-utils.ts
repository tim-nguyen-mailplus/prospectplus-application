import type { GLAccountType, ManualJournalLine } from '@/lib/accounting-types';

export interface JournalImportGroup {
  deterministicId: string; // JNL-{internalId} or JNL-{documentNumber}
  internalId: string;
  documentNumber: string; // e.g. "JNL30370"
  entryDate: string; // YYYY-MM-DD
  entryMonth: string; // YYYY-MM
  status: string;
  headerMemo: string;
  journalMapping?: string;
  totalDebit: number;
  totalCredit: number;
  netImpact: number; // totalCredit - totalDebit
  lines: ManualJournalLine[];
  sourceRowIndices: number[];
}

export interface SkippedJournalRow {
  rowIndex: number;
  documentNumber: string;
  internalId: string;
  reason: string;
}

export type JournalStandardField =
  | 'internalId'
  | 'lineInternalId'
  | 'documentNumber'
  | 'entryDate'
  | 'status'
  | 'headerMemo'
  | 'journalMapping'
  | 'account'
  | 'lineMemo'
  | 'debit'
  | 'credit';

export const STANDARD_JOURNAL_FIELDS: Array<{
  key: JournalStandardField;
  label: string;
  required?: boolean;
}> = [
  { key: 'internalId', label: 'Internal ID (Header)' },
  { key: 'lineInternalId', label: 'Internal ID (Line)' },
  { key: 'documentNumber', label: 'Document Number', required: true },
  { key: 'entryDate', label: 'Date', required: true },
  { key: 'status', label: 'Status' },
  { key: 'headerMemo', label: 'Memo (Header)' },
  { key: 'journalMapping', label: 'Journal Mapping' },
  { key: 'account', label: 'Account', required: true },
  { key: 'lineMemo', label: 'Memo (Line)' },
  { key: 'debit', label: 'Amount (Debit)' },
  { key: 'credit', label: 'Amount (Credit)' },
];

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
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

/**
 * Normalizes AU (D/M/YYYY), ISO (YYYY-MM-DD), or Excel serial dates to YYYY-MM-DD.
 */
export function normalizeJournalDateIso(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    // Excel serial date (days since 1899-12-30)
    const utcDays = Math.floor(raw - 25569);
    const utcValue = utcDays * 86400 * 1000;
    const d = new Date(utcValue);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }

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

/**
 * Disambiguates duplicate column headers (common in NetSuite exports where
 * `Internal ID` and `Memo` appear twice) into unique header keys:
 * e.g. ["Internal ID", "Internal ID", "Memo", "Memo"] ->
 *      ["Internal ID", "Internal ID (2)", "Memo", "Memo (2)"]
 */
export function disambiguateHeaders(rawHeaders: string[]): string[] {
  const counts = new Map<string, number>();
  return rawHeaders.map((raw, idx) => {
    const base = String(raw ?? '').trim() || `Column ${idx + 1}`;
    const prev = counts.get(base) || 0;
    counts.set(base, prev + 1);
    return prev === 0 ? base : `${base} (${prev + 1})`;
  });
}

/**
 * Converts a 2D array (from CSV/XLSX sheet_to_json({ header: 1 })) into
 * disambiguated header list + row objects.
 */
export function matrixToJournalRows(matrix: unknown[][]): {
  headers: string[];
  rows: Record<string, any>[];
} {
  if (!matrix || matrix.length === 0) return { headers: [], rows: [] };
  const rawHeaders = (matrix[0] || []).map((cell) => String(cell ?? '').trim());
  const headers = disambiguateHeaders(rawHeaders);
  const rows: Record<string, any>[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const hasAnyValue = rowArr.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;
    const obj: Record<string, any> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = rowArr[c] ?? '';
    }
    rows.push(obj);
  }
  return { headers, rows };
}

export function inferAccountClass(accountCode: string, accountName = ''): GLAccountType | 'Other' {
  const first = accountCode.trim().charAt(0);
  const lowerName = accountName.toLowerCase();
  if (first === '1') return 'Asset';
  if (first === '2') return 'Liability';
  if (first === '3') {
    if (lowerName.includes('cogs') || lowerName.includes('cost') || lowerName.includes('commission')) {
      return 'Expense';
    }
    return 'Equity';
  }
  if (first === '4') return 'Revenue';
  if (first === '5' || first === '6' || first === '7' || first === '8') return 'Expense';
  return 'Other';
}

export function parseAccountParts(rawAccount: string): {
  account: string;
  accountCode: string;
  accountName: string;
  accountClass: GLAccountType | 'Other';
} {
  const trimmed = String(rawAccount || '').trim();
  const match = trimmed.match(/^(\d{3,10})\s*[-:]?\s*(.*)$/);
  if (match) {
    const accountCode = match[1];
    const accountName = match[2].trim() || trimmed;
    return {
      account: trimmed,
      accountCode,
      accountName,
      accountClass: inferAccountClass(accountCode, accountName),
    };
  }
  return {
    account: trimmed,
    accountCode: '',
    accountName: trimmed,
    accountClass: 'Other',
  };
}

export function autoDetectJournalColumnMappings(
  headers: string[]
): Record<JournalStandardField, string> {
  const mapping: Record<JournalStandardField, string> = {
    internalId: '',
    lineInternalId: '',
    documentNumber: '',
    entryDate: '',
    status: '',
    headerMemo: '',
    journalMapping: '',
    account: '',
    lineMemo: '',
    debit: '',
    credit: '',
  };

  const normalized = headers.map((h) => ({
    raw: h,
    clean: h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  const findAll = (candidates: string[]) =>
    normalized.filter((h) => candidates.includes(h.clean)).map((h) => h.raw);
  const findFirst = (candidates: string[]) => findAll(candidates)[0] || '';

  // Handle duplicate "Internal ID" and "Internal ID (2)"
  const internalIdMatches = normalized
    .filter((h) => h.clean === 'internalid' || h.clean === 'internalid2')
    .map((h) => h.raw);
  mapping.internalId = internalIdMatches[0] || '';
  mapping.lineInternalId =
    findFirst(['lineinternalid', 'internalidline']) || internalIdMatches[1] || '';

  mapping.documentNumber = findFirst([
    'documentnumber',
    'documentno',
    'docnumber',
    'journalnumber',
    'entrynumber',
    'tranid',
  ]);
  mapping.entryDate = findFirst(['date', 'entrydate', 'trandate', 'postingdate']);
  mapping.status = findFirst(['status', 'postingstatus']);

  // Handle duplicate "Memo" and "Memo (2)"
  const memoMatches = normalized
    .filter((h) => h.clean === 'memo' || h.clean === 'memo2')
    .map((h) => h.raw);
  mapping.headerMemo =
    findFirst(['headermemo', 'mainmemo', 'memomain']) || memoMatches[0] || '';
  mapping.lineMemo =
    findFirst(['linememo', 'memoline', 'description']) || memoMatches[1] || '';

  mapping.journalMapping = findFirst(['journalmapping', 'mapping']);
  mapping.account = findFirst(['account', 'glaccount', 'accountname']);
  mapping.debit = findFirst(['amountdebit', 'debit', 'debitamount']);
  mapping.credit = findFirst(['amountcredit', 'credit', 'creditamount']);

  return mapping;
}

export function normalizeAndGroupJournalRows(
  rows: Record<string, any>[],
  mapping: Record<JournalStandardField, string>
): {
  groups: JournalImportGroup[];
  skipped: SkippedJournalRow[];
} {
  const groupsMap = new Map<string, JournalImportGroup>();
  const skipped: SkippedJournalRow[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowIndex = i + 2; // 1-based + header row

    const internalId = mapping.internalId
      ? String(row[mapping.internalId] ?? '').trim()
      : '';
    const lineInternalId = mapping.lineInternalId
      ? String(row[mapping.lineInternalId] ?? '').trim()
      : '';
    const documentNumber = mapping.documentNumber
      ? String(row[mapping.documentNumber] ?? '').trim()
      : '';
    const rawDate = mapping.entryDate ? row[mapping.entryDate] : '';
    const entryDate = normalizeJournalDateIso(rawDate);
    const status = mapping.status
      ? String(row[mapping.status] ?? '').trim() || 'Posted'
      : 'Posted';
    const headerMemo = mapping.headerMemo
      ? String(row[mapping.headerMemo] ?? '').trim()
      : '';
    const journalMapping = mapping.journalMapping
      ? String(row[mapping.journalMapping] ?? '').trim()
      : '';
    const rawAccount = mapping.account
      ? String(row[mapping.account] ?? '').trim()
      : '';
    const lineMemo = mapping.lineMemo
      ? String(row[mapping.lineMemo] ?? '').trim()
      : '';
    const debit = mapping.debit ? Math.abs(parseCurrencyValue(row[mapping.debit])) : 0;
    const credit = mapping.credit ? Math.abs(parseCurrencyValue(row[mapping.credit])) : 0;

    if (!documentNumber && !internalId) {
      skipped.push({
        rowIndex,
        documentNumber,
        internalId,
        reason: 'Missing Document Number and Internal ID',
      });
      continue;
    }

    if (!entryDate || !/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
      skipped.push({
        rowIndex,
        documentNumber,
        internalId,
        reason: `Invalid or missing Date (${String(rawDate || '')})`,
      });
      continue;
    }

    if (!rawAccount) {
      skipped.push({
        rowIndex,
        documentNumber,
        internalId,
        reason: 'Missing Account',
      });
      continue;
    }

    if (debit === 0 && credit === 0) {
      skipped.push({
        rowIndex,
        documentNumber,
        internalId,
        reason: 'Both Debit and Credit are zero',
      });
      continue;
    }

    const groupKey = internalId
      ? `INT:${internalId}`
      : `DOC:${documentNumber.toUpperCase()}`;
    const cleanDoc = documentNumber.replace(/[^a-zA-Z0-9_-]/g, '');
    const deterministicId = internalId
      ? `JNL-${internalId.replace(/[^a-zA-Z0-9_-]/g, '')}`
      : `JNL-${cleanDoc}`;

    const accountParts = parseAccountParts(rawAccount);
    const netLineImpact = round2(credit - debit);

    let group = groupsMap.get(groupKey);
    if (!group) {
      group = {
        deterministicId,
        internalId: internalId || cleanDoc,
        documentNumber: documentNumber || internalId,
        entryDate,
        entryMonth: entryDate.slice(0, 7),
        status,
        headerMemo,
        journalMapping: journalMapping || undefined,
        totalDebit: 0,
        totalCredit: 0,
        netImpact: 0,
        lines: [],
        sourceRowIndices: [],
      };
      groupsMap.set(groupKey, group);
    }

    if (!group.headerMemo && headerMemo) {
      group.headerMemo = headerMemo;
    }
    if (!group.journalMapping && journalMapping) {
      group.journalMapping = journalMapping;
    }

    group.lines.push({
      lineNumber: group.lines.length + 1,
      lineInternalId: lineInternalId || undefined,
      account: accountParts.account,
      accountCode: accountParts.accountCode,
      accountName: accountParts.accountName,
      accountClass: accountParts.accountClass,
      memo: lineMemo || headerMemo,
      journalMapping: journalMapping || undefined,
      debit: round2(debit),
      credit: round2(credit),
      netImpact: netLineImpact,
    });

    group.totalDebit = round2(group.totalDebit + debit);
    group.totalCredit = round2(group.totalCredit + credit);
    group.netImpact = round2(group.totalCredit - group.totalDebit);
    group.sourceRowIndices.push(rowIndex);
  }

  return {
    groups: Array.from(groupsMap.values()),
    skipped,
  };
}
