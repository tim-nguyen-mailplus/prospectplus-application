import assert from 'node:assert/strict';
import {
  buildServiceSnapshotPayload,
  extractServiceStateSnapshot,
} from './service-snapshot-server';

function runTests() {
  let passed = 0;

  // 1. Extracts normalized before snapshot without undefined values
  const before = extractServiceStateSnapshot({
    services: [{ name: 'AMPO', rate: 18.5, frequency: ['Wed'], details: undefined }],
    products: [],
    monthlyValue: 80.11,
    mrr: 80.11,
    estimatedMrr: 80.11,
    lastServiceChangeDate: '2026-12-06T13:05:06.249Z',
    customerStatus: 'Signed',
  });
  assert.equal(before.monthlyValue, 80.11);
  assert.equal(before.mrr, 80.11);
  assert.equal(before.lastServiceChangeDate, '2026-12-06T13:05:06.249Z');
  assert.equal('details' in before.services[0], false);
  passed++;

  // 2. Builds complete before/after snapshot payload
  const payload = buildServiceSnapshotPayload({
    companyId: '168290',
    collection: 'companies',
    source: 'External API',
    route: '/api/companies/[id]/services',
    method: 'PUT',
    mode: 'replace',
    beforeDoc: {
      services: [{ name: 'AMPO', rate: 18.5, frequency: ['Wed'] }],
      monthlyValue: 80.11,
      mrr: 80.11,
      estimatedMrr: 80.11,
      lastServiceChangeDate: '2026-12-06T13:05:06.249Z',
      customerStatus: 'Signed',
    },
    afterServices: [{ name: 'AMPO', rate: 12.5, frequency: [] }],
    afterMrr: 0,
    createdAtIso: '2026-12-07T08:02:19.770Z',
  });

  assert.equal(payload.companyId, '168290');
  assert.equal(payload.before.services[0].rate, 18.5);
  assert.equal(payload.after.services[0].rate, 12.5);
  assert.equal(payload.after.mrr, 0);
  assert.equal(payload.revertedAt, null);
  passed++;

  console.log(`All ${passed} service snapshot tests passed.`);
}

runTests();
