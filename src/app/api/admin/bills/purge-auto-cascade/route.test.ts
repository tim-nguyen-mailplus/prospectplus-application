import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from './route';

async function runTests() {
  let passed = 0;

  // 1. Unauthorized request without valid credentials returns 403 Forbidden
  const badReq = new NextRequest('http://localhost/api/admin/bills/purge-auto-cascade', {
    method: 'POST',
    body: JSON.stringify({
      requestorUid: 'unauthorized-user-uid',
      dryRun: true,
    }),
  });
  const res1 = await POST(badReq);
  assert.equal(res1.status, 403);
  const data1 = await res1.json();
  assert.equal(data1.success, false);
  passed++;

  console.log(`✓ All ${passed} purge-auto-cascade route tests passed!`);
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});

