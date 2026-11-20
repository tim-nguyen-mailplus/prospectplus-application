import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRtaInvoicePayload,
  isInvoiceEligibleForRtaSync,
  normalizeRtaDocumentId,
  serializeFirestoreValue,
} from './rta-invoice-sync-helper';

test('normalizeRtaDocumentId coerces numeric doc IDs to numbers and keeps non-numeric strings', () => {
  assert.equal(normalizeRtaDocumentId('1818655'), 1818655);
  assert.equal(normalizeRtaDocumentId(' 1818655 '), 1818655);
  assert.equal(normalizeRtaDocumentId('INV-1004'), 'INV-1004');
});

test('serializeFirestoreValue converts Timestamp mocks, raw _seconds objects, and Dates recursively', () => {
  const mockTimestamp = { toDate: () => new Date('2026-11-20T01:02:03.000Z') };
  const rawTimestamp = { _seconds: 1763600523, _nanoseconds: 0 };
  const dateObj = new Date('2026-11-20T04:05:06.000Z');

  const serialized = serializeFirestoreValue({
    createdAt: mockTimestamp,
    updatedAt: rawTimestamp,
    invoiceDate: dateObj,
    items: [{ name: 'Service', billedAt: mockTimestamp }],
  }) as Record<string, any>;

  assert.equal(serialized.createdAt, '2026-11-20T01:02:03.000Z');
  assert.equal(serialized.updatedAt, new Date(1763600523 * 1000).toISOString());
  assert.equal(serialized.invoiceDate, '2026-11-20T04:05:06.000Z');
  assert.equal(serialized.items[0].billedAt, '2026-11-20T01:02:03.000Z');
});

test('buildRtaInvoicePayload sets document_id from docId, passes all invoice fields, and strips internal rta* fields', () => {
  const mockTimestamp = { toDate: () => new Date('2026-11-20T00:00:00.000Z') };
  const payload = buildRtaInvoicePayload('1818655', {
    id: '1818655',
    companyName: 'Acme Pty Ltd',
    invoiceTotal: 275,
    items: [{ itemId: '27', qty: 20, rate: 12.5 }],
    createdAt: mockTimestamp,
    rtaSynced: false,
    rtaSyncStatus: 'error',
    rtaSyncError: 'Previous timeout',
    rtaLastAttemptAt: '2026-11-19T12:00:00.000Z',
    rtaSyncAttempts: 1,
  });

  assert.equal(payload.document_id, 1818655);
  assert.equal(payload.id, '1818655');
  assert.equal(payload.companyName, 'Acme Pty Ltd');
  assert.equal(payload.invoiceTotal, 275);
  assert.deepEqual(payload.items, [{ itemId: '27', qty: 20, rate: 12.5 }]);
  assert.equal(payload.createdAt, '2026-11-20T00:00:00.000Z');
  assert.equal('rtaSynced' in payload, false);
  assert.equal('rtaSyncStatus' in payload, false);
  assert.equal('rtaSyncError' in payload, false);
  assert.equal('rtaLastAttemptAt' in payload, false);
  assert.equal('rtaSyncAttempts' in payload, false);
});

test('isInvoiceEligibleForRtaSync returns true for unsynced/error docs and false once marked rtaSynced', () => {
  assert.equal(isInvoiceEligibleForRtaSync(undefined), false);
  assert.equal(isInvoiceEligibleForRtaSync({ invoiceTotal: 100 }), true);
  assert.equal(isInvoiceEligibleForRtaSync({ rtaSynced: false, rtaSyncStatus: 'error' }), true);
  assert.equal(isInvoiceEligibleForRtaSync({ rtaSynced: true }), false);
  assert.equal(isInvoiceEligibleForRtaSync({ rtaSyncedAt: '2026-11-20T00:00:00.000Z' }), false);
  assert.equal(isInvoiceEligibleForRtaSync({ rtaSyncStatus: 'synced' }), false);
});
