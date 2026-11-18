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
});
