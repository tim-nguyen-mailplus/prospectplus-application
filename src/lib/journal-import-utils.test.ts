import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  autoDetectJournalColumnMappings,
  disambiguateHeaders,
  matrixToJournalRows,
  normalizeAndGroupJournalRows,
  normalizeJournalDateIso,
  parseAccountParts,
} from './journal-import-utils';
import { buildPnLLedger } from './financial-reporting-helper';
import type { ManualJournalEntry } from './accounting-types';

describe('journal-import-utils', () => {
  it('disambiguates duplicate NetSuite headers (Internal ID and Memo)', () => {
    const raw = [
      'Internal ID',
      'Internal ID',
      'Document Number',
      'Date',
      'Status',
      'Memo',
      'Journal Mapping',
      'Account',
      'Memo',
      'Amount (Debit)',
      'Amount (Credit)',
    ];
    assert.deepEqual(disambiguateHeaders(raw), [
      'Internal ID',
      'Internal ID (2)',
      'Document Number',
      'Date',
      'Status',
      'Memo',
      'Journal Mapping',
      'Account',
      'Memo (2)',
      'Amount (Debit)',
      'Amount (Credit)',
    ]);
  });

  it('parses the screenshot NetSuite journal row (JNL30370) accurately', () => {
    const matrix = [
      [
        'Internal ID',
        'Internal ID',
        'Document Number',
        'Date',
        'Status',
        'Memo',
        'Journal Mapping',
        'Account',
        'Memo',
        'Amount (Debit)',
        'Amount (Credit)',
      ],
      [
        '5504536',
        '5504536',
        'JNL30370',
        '1/10/2026',
        'Approved for Posting',
        'Star Track accrual Sep26',
        '',
        '41122 Operating Revenue - StarTrack',
        'Star Track accrual Sep26',
        '41384.68',
        '',
      ],
    ];

    const { headers, rows } = matrixToJournalRows(matrix);
    const mapping = autoDetectJournalColumnMappings(headers);

    assert.equal(mapping.internalId, 'Internal ID');
    assert.equal(mapping.lineInternalId, 'Internal ID (2)');
    assert.equal(mapping.documentNumber, 'Document Number');
    assert.equal(mapping.entryDate, 'Date');
    assert.equal(mapping.headerMemo, 'Memo');
    assert.equal(mapping.lineMemo, 'Memo (2)');
    assert.equal(mapping.account, 'Account');
    assert.equal(mapping.debit, 'Amount (Debit)');
    assert.equal(mapping.credit, 'Amount (Credit)');

    const { groups, skipped } = normalizeAndGroupJournalRows(rows, mapping);
    assert.equal(skipped.length, 0);
    assert.equal(groups.length, 1);

    const jnl = groups[0];
    assert.equal(jnl.deterministicId, 'JNL-5504536');
    assert.equal(jnl.documentNumber, 'JNL30370');
    assert.equal(jnl.entryDate, '2026-10-01');
    assert.equal(jnl.entryMonth, '2026-10');
    assert.equal(jnl.status, 'Approved for Posting');
    assert.equal(jnl.headerMemo, 'Star Track accrual Sep26');
    assert.equal(jnl.totalDebit, 41384.68);
    assert.equal(jnl.totalCredit, 0);
    assert.equal(jnl.netImpact, -41384.68);
    assert.equal(jnl.lines.length, 1);
    assert.equal(jnl.lines[0].accountCode, '41122');
    assert.equal(jnl.lines[0].accountClass, 'Revenue');
    assert.equal(jnl.lines[0].netImpact, -41384.68);
  });

  it('groups multi-line journal entries under the same Internal ID', () => {
    const matrix = [
      ['Internal ID', 'Document Number', 'Date', 'Status', 'Memo', 'Account', 'Amount (Debit)', 'Amount (Credit)'],
      ['5504537', 'JNL30371', '15/10/2026', 'Approved for Posting', 'Monthly Accrual', '41122 Freight Revenue', '', '1000.00'],
      ['5504537', 'JNL30371', '15/10/2026', 'Approved for Posting', 'Monthly Accrual', '51100 Carrier Expense', '650.00', ''],
    ];
    const { headers, rows } = matrixToJournalRows(matrix);
    const mapping = autoDetectJournalColumnMappings(headers);
    const { groups, skipped } = normalizeAndGroupJournalRows(rows, mapping);

    assert.equal(skipped.length, 0);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].lines.length, 2);
    assert.equal(groups[0].totalCredit, 1000);
    assert.equal(groups[0].totalDebit, 650);
    assert.equal(groups[0].netImpact, 350);
  });

  it('skips rows with missing account, invalid date, or zero debit & credit', () => {
    const matrix = [
      ['Internal ID', 'Document Number', 'Date', 'Account', 'Amount (Debit)', 'Amount (Credit)'],
      ['1', 'JNL1', 'bad-date', '41122 Rev', '100', ''],
      ['2', 'JNL2', '1/10/2026', '', '100', ''],
      ['3', 'JNL3', '1/10/2026', '41122 Rev', '0', '0'],
    ];
    const { headers, rows } = matrixToJournalRows(matrix);
    const mapping = autoDetectJournalColumnMappings(headers);
    const { groups, skipped } = normalizeAndGroupJournalRows(rows, mapping);

    assert.equal(groups.length, 0);
    assert.equal(skipped.length, 3);
  });

  it('normalizes AU dates and parses account parts', () => {
    assert.equal(normalizeJournalDateIso('1/10/2026'), '2026-10-01');
    assert.equal(normalizeJournalDateIso('2026-10-01'), '2026-10-01');
    assert.deepEqual(parseAccountParts('41122 Operating Revenue'), {
      account: '41122 Operating Revenue',
      accountCode: '41122',
      accountName: 'Operating Revenue',
      accountClass: 'Revenue',
    });
    assert.equal(parseAccountParts('52010 Freight Cost').accountCode, '52010');
    assert.equal(parseAccountParts('52010 Freight Cost').accountClass, 'Expense');
  });

  it('computes Revenue P&L impact for balanced double-entry journals (JNL30370 and JNL30498)', () => {
    const jnl30370: ManualJournalEntry = {
      id: 'JNL-5504536',
      internalId: '5504536',
      documentNumber: 'JNL30370',
      entryDate: '2026-10-01',
      entryMonth: '2026-10',
      status: 'Approved for Posting',
      headerMemo: 'Star Track accrual Sep26',
      totalDebit: 41384.68,
      totalCredit: 41384.68,
      netImpact: 0,
      lineCount: 5,
      lines: [
        { lineNumber: 1, account: '41122 Operating income : Product Sales - Star Track', accountCode: '41122', accountName: 'Operating income', accountClass: 'Revenue', memo: 'Star Track accrual Sep26', debit: 41384.68, credit: 0, netImpact: -41384.68 },
        { lineNumber: 2, account: '31134 COGS', accountCode: '31134', accountName: 'COGS', accountClass: 'Expense', memo: 'Star Track accrual Sep26', debit: 0, credit: 1422.9, netImpact: 1422.9 },
        { lineNumber: 3, account: '31118 COGS', accountCode: '31118', accountName: 'COGS', accountClass: 'Expense', memo: 'Star Track accrual Sep26', debit: 0, credit: 2890.74, netImpact: 2890.74 },
        { lineNumber: 4, account: '31197 COGS', accountCode: '31197', accountName: 'COGS', accountClass: 'Expense', memo: 'Star Track accrual Sep26', debit: 0, credit: 32826.98, netImpact: 32826.98 },
        { lineNumber: 5, account: '20005 General Accruals', accountCode: '20005', accountName: 'General Accruals', accountClass: 'Liability', memo: 'Star Track accrual Sep26', debit: 0, credit: 4244.06, netImpact: 4244.06 },
      ],
      hiddenFromFranchisees: true,
      source: 'csv_journal_import',
      createdAt: '2026-11-19T00:00:00Z',
      updatedAt: '2026-11-19T00:00:00Z',
    };

    const jnl30498: ManualJournalEntry = {
      id: 'JNL-5526326',
      internalId: '5526326',
      documentNumber: 'JNL30498',
      entryDate: '2026-10-31',
      entryMonth: '2026-10',
      status: 'Approved for Posting',
      headerMemo: 'Star Track accrual Oct26',
      totalDebit: 67776.07,
      totalCredit: 67776.07,
      netImpact: 0,
      lineCount: 5,
      lines: [
        { lineNumber: 1, account: '41122 Operating income : Product Sales - Star Track', accountCode: '41122', accountName: 'Operating income', accountClass: 'Revenue', memo: 'Star Track accrual Oct26', debit: 0, credit: 67776.07, netImpact: 67776.07 },
        { lineNumber: 2, account: '20005 General Accruals', accountCode: '20005', accountName: 'General Accruals', accountClass: 'Liability', memo: 'Star Track accrual Oct26', debit: 67776.07, credit: 0, netImpact: -67776.07 },
      ],
      hiddenFromFranchisees: true,
      source: 'csv_journal_import',
      createdAt: '2026-11-19T00:00:00Z',
      updatedAt: '2026-11-19T00:00:00Z',
    };

    const balanceSheetOnly: ManualJournalEntry = {
      id: 'JNL-9999999',
      internalId: '9999999',
      documentNumber: 'JNL99999',
      entryDate: '2026-10-15',
      entryMonth: '2026-10',
      status: 'Approved for Posting',
      headerMemo: 'Bank Transfer',
      totalDebit: 500,
      totalCredit: 500,
      netImpact: 0,
      lineCount: 2,
      lines: [
        { lineNumber: 1, account: '11000 Bank', accountCode: '11000', accountName: 'Bank', accountClass: 'Asset', memo: 'Transfer', debit: 500, credit: 0, netImpact: -500 },
        { lineNumber: 2, account: '20005 General Accruals', accountCode: '20005', accountName: 'General Accruals', accountClass: 'Liability', memo: 'Transfer', debit: 0, credit: 500, netImpact: 500 },
      ],
      hiddenFromFranchisees: true,
      source: 'csv_journal_import',
      createdAt: '2026-11-19T00:00:00Z',
      updatedAt: '2026-11-19T00:00:00Z',
    };

    const result = buildPnLLedger([], [], [], new Map(), {
      month: '2026-10',
      entryType: 'journal',
      journals: [jnl30370, jnl30498, balanceSheetOnly],
      includeJournals: true,
    });

    assert.equal(result.rows.length, 2);
    assert.equal(result.rows[0].documentId, 'JNL30498');
    assert.equal(result.rows[0].subtotalExGst, 67776.07);
    assert.equal(result.rows[1].documentId, 'JNL30370');
    assert.equal(result.rows[1].subtotalExGst, -41384.68);
    assert.equal(result.totals.journalsCount, 2);
    assert.equal(result.totals.journalsNetExGst, 26391.39);

    // Filtering by Standard (BAU) includes journal entries
    const bauOnlyResult = buildPnLLedger([], [], [], new Map(), {
      month: '2026-10',
      partnerChannel: 'Standard (BAU)',
      journals: [jnl30370, jnl30498, balanceSheetOnly],
      includeJournals: true,
    });
    assert.equal(bauOnlyResult.rows.length, 2);
    assert.equal(bauOnlyResult.totals.journalsCount, 2);
    assert.equal(bauOnlyResult.totals.journalsNetExGst, 26391.39);

    // Filtering by multiple partner channels including Standard (BAU) includes journal entries
    const multiWithBauResult = buildPnLLedger([], [], [], new Map(), {
      month: '2026-10',
      partnerChannel: ['Secure Cash', 'Standard (BAU)'],
      journals: [jnl30370, jnl30498, balanceSheetOnly],
      includeJournals: true,
    });
    assert.equal(multiWithBauResult.rows.length, 2);
    assert.equal(multiWithBauResult.totals.journalsCount, 2);
    assert.equal(multiWithBauResult.totals.journalsNetExGst, 26391.39);

    // Filtering by non-BAU partner channel only excludes journal entries
    const nonBauResult = buildPnLLedger([], [], [], new Map(), {
      month: '2026-10',
      partnerChannel: ['Secure Cash'],
      journals: [jnl30370, jnl30498, balanceSheetOnly],
      includeJournals: true,
    });
    assert.equal(nonBauResult.rows.length, 0);
    assert.equal(nonBauResult.totals.journalsCount, 0);
    assert.equal(nonBauResult.totals.journalsNetExGst, 0);
  });

  it('ignores journals regarding franchisee sales in P&L ledger', () => {
    const baseJournal = (overrides: Partial<ManualJournalEntry>): ManualJournalEntry => ({
      id: 'JNL-FS-1',
      internalId: '900001',
      documentNumber: 'JNL90001',
      entryDate: '2026-10-20',
      entryMonth: '2026-10',
      status: 'Approved for Posting',
      headerMemo: 'Regular adjustment',
      totalDebit: 1000,
      totalCredit: 1000,
      netImpact: 0,
      lineCount: 2,
      lines: [
        {
          lineNumber: 1,
          account: '41122 Operating income : Product Sales - Star Track',
          accountCode: '41122',
          accountName: 'Operating income',
          accountClass: 'Revenue',
          memo: 'Regular adjustment',
          debit: 0,
          credit: 1000,
          netImpact: 1000,
        },
        {
          lineNumber: 2,
          account: '20005 General Accruals',
          accountCode: '20005',
          accountName: 'General Accruals',
          accountClass: 'Liability',
          memo: 'Regular adjustment',
          debit: 1000,
          credit: 0,
          netImpact: -1000,
        },
      ],
      hiddenFromFranchisees: true,
      source: 'csv_journal_import',
      createdAt: '2026-11-19T00:00:00Z',
      updatedAt: '2026-11-19T00:00:00Z',
      ...overrides,
    });

    const regularJnl = baseJournal({ id: 'JNL-REG', documentNumber: 'JNL90000' });
    const headerMemoJnl = baseJournal({
      id: 'JNL-FS-HDR',
      documentNumber: 'JNL90001',
      headerMemo: 'Franchisee Sales Oct 2026',
    });
    const mappingJnl = baseJournal({
      id: 'JNL-FS-MAP',
      documentNumber: 'JNL90002',
      journalMapping: 'Franchise Sales',
    });
    const accountCodeJnl = baseJournal({
      id: 'JNL-FS-ACC',
      documentNumber: 'JNL90003',
      lines: [
        {
          lineNumber: 1,
          account: '42110 Franchise Territory Income : Franchise Income - On Charges',
          accountCode: '42110',
          accountName: 'Franchise Territory Income',
          accountClass: 'Revenue',
          memo: 'Territory on-charge',
          debit: 0,
          credit: 2500,
          netImpact: 2500,
        },
        {
          lineNumber: 2,
          account: '20005 General Accruals',
          accountCode: '20005',
          accountName: 'General Accruals',
          accountClass: 'Liability',
          memo: 'Territory on-charge',
          debit: 2500,
          credit: 0,
          netImpact: -2500,
        },
      ],
    });
    const lineMemoJnl = baseJournal({
      id: 'JNL-FS-LINE',
      documentNumber: 'JNL90004',
      lines: [
        {
          lineNumber: 1,
          account: '41122 Operating income',
          accountCode: '41122',
          accountName: 'Operating income',
          accountClass: 'Revenue',
          memo: 'Adjustment for franchisee sale settlement',
          debit: 0,
          credit: 3000,
          netImpact: 3000,
        },
        {
          lineNumber: 2,
          account: '20005 General Accruals',
          accountCode: '20005',
          accountName: 'General Accruals',
          accountClass: 'Liability',
          memo: 'Adjustment for franchisee sale settlement',
          debit: 3000,
          credit: 0,
          netImpact: -3000,
        },
      ],
    });

    const result = buildPnLLedger([], [], [], new Map(), {
      month: '2026-10',
      entryType: 'journal',
      journals: [regularJnl, headerMemoJnl, mappingJnl, accountCodeJnl, lineMemoJnl],
      includeJournals: true,
    });

    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].documentId, 'JNL90000');
    assert.equal(result.totals.journalsCount, 1);
    assert.equal(result.totals.journalsNetExGst, 1000);
  });
});
