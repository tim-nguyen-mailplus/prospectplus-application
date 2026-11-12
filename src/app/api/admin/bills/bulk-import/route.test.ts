import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from './route';

async function runTests() {
  let passed = 0;

  // 1. Missing bills array returns 400 Bad Request
  const badReq1 = new NextRequest('http://localhost/api/admin/bills/bulk-import', {
    method: 'POST',
    body: JSON.stringify({ requestorUid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2' })
  });
  const res1 = await POST(badReq1);
  assert.equal(res1.status, 400);
  const data1 = await res1.json();
  assert.equal(data1.success, false);
  passed++;

  // 2. Unauthorized request returns 403 Forbidden
  const badReq2 = new NextRequest('http://localhost/api/admin/bills/bulk-import', {
    method: 'POST',
    body: JSON.stringify({
      bills: [],
      requestorUid: 'unauthorized-test-uid'
    })
  });
  const res2 = await POST(badReq2);
  assert.equal(res2.status, 403);
  const data2 = await res2.json();
  assert.equal(data2.success, false);
  passed++;

  // 3. SuperAdmin request with empty array returns success with 0 processed
  const goodReq1 = new NextRequest('http://localhost/api/admin/bills/bulk-import', {
    method: 'POST',
    body: JSON.stringify({
      bills: [],
      requestorUid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2' // Superadmin UID in constants
    })
  });
  const res3 = await POST(goodReq1);
  assert.equal(res3.status, 200);
  const data3 = await res3.json();
  assert.equal(data3.success, true);
  assert.equal(data3.totalProcessed, 0);
  assert.equal(data3.totalImported, 0);
  assert.equal(data3.totalUpdated, 0);
  assert.equal(data3.totalLinked, 0);
  assert.deepEqual(data3.unmatchedInvoices, []);
  passed++;

  console.log(`✓ All ${passed} bills bulk-import route tests passed!`);
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});

