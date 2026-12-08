import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRtaCompanyPayload,
  isCompanyEligibleForRtaSync,
  isSignedCompanyData,
} from './rta-company-sync-helper';

test('isSignedCompanyData matches customerStatus Signed or netsuiteLeadStatus Customer - Signed', () => {
  assert.equal(isSignedCompanyData(undefined), false);
  assert.equal(isSignedCompanyData({ customerStatus: 'Lost' }), false);
  assert.equal(isSignedCompanyData({ customerStatus: 'Signed' }), true);
  assert.equal(isSignedCompanyData({ netsuiteLeadStatus: 'Customer - Signed' }), true);
});

test('isCompanyEligibleForRtaSync requires Signed status and unsynced state', () => {
  assert.equal(isCompanyEligibleForRtaSync(undefined), false);
  assert.equal(isCompanyEligibleForRtaSync({ customerStatus: 'Lost' }), false);
  assert.equal(isCompanyEligibleForRtaSync({ customerStatus: 'Signed' }), true);
  assert.equal(
    isCompanyEligibleForRtaSync({
      customerStatus: 'Signed',
      rtaSynced: false,
      rtaSyncStatus: 'error',
    }),
    true
  );
  assert.equal(
    isCompanyEligibleForRtaSync({ customerStatus: 'Signed', rtaSynced: true }),
    false
  );
  assert.equal(
    isCompanyEligibleForRtaSync({
      customerStatus: 'Signed',
      rtaSyncedAt: '2026-12-08T00:00:00.000Z',
    }),
    false
  );
  assert.equal(
    isCompanyEligibleForRtaSync({ customerStatus: 'Signed', rtaSyncStatus: 'synced' }),
    false
  );
});

test('buildRtaCompanyPayload sets Document ID from docId, serializes values, and strips internal rta* fields', () => {
  const mockTimestamp = { toDate: () => new Date('2026-12-08T01:02:03.000Z') };
  const payload = buildRtaCompanyPayload('100338', {
    companyName: 'HFW Management Pty Ltd- Sydney',
    customerStatus: 'Signed',
    updatedAt: mockTimestamp,
    services: [{ name: 'PMPO', rate: 12.5 }],
    rtaSynced: false,
    rtaSyncStatus: 'error',
    rtaSyncError: 'Timeout',
    rtaLastAttemptAt: '2026-12-07T00:00:00.000Z',
    rtaSyncAttempts: 2,
    rtaId: 1,
  });

  assert.equal(payload['Document ID'], 100338);
  assert.equal(payload.companyName, 'HFW Management Pty Ltd- Sydney');
  assert.equal(payload.customerStatus, 'Signed');
  assert.equal(payload.updatedAt, '2026-12-08T01:02:03.000Z');
  assert.deepEqual(payload.services, [{ name: 'PMPO', rate: 12.5 }]);
  assert.equal('rtaSynced' in payload, false);
  assert.equal('rtaSyncStatus' in payload, false);
  assert.equal('rtaSyncError' in payload, false);
  assert.equal('rtaLastAttemptAt' in payload, false);
  assert.equal('rtaSyncAttempts' in payload, false);
  assert.equal('rtaId' in payload, false);
});
