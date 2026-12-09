import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { middleware } from './middleware';

function runTests() {
  let passed = 0;

  // 1. Unauthenticated /api/admin/* request returns 401
  const r1 = middleware(new NextRequest('http://localhost/api/admin/users/delete', { method: 'POST' }));
  assert.equal(r1.status, 401);
  passed++;

  // 2. Query-string requestorUid without auth header returns 401
  const r2 = middleware(
    new NextRequest('http://localhost/api/admin/products?requestorUid=ncyhwLtOG1W7TZ43PkYCcObeCAf2')
  );
  assert.equal(r2.status, 401);
  passed++;

  // 3. Query-string api_key without auth header returns 401
  const r3 = middleware(
    new NextRequest('http://localhost/api/admin/bills/bulk-import?api_key=secret', { method: 'POST' })
  );
  assert.equal(r3.status, 401);
  passed++;

  // 4. Empty Bearer token returns 401
  const r4 = middleware(
    new NextRequest('http://localhost/api/admin/products', {
      headers: { Authorization: 'Bearer   ' },
    })
  );
  assert.equal(r4.status, 401);
  passed++;

  // 5. Valid-shaped Bearer token passes perimeter (status 200 from NextResponse.next())
  const r5 = middleware(
    new NextRequest('http://localhost/api/admin/products', {
      headers: { Authorization: 'Bearer some-id-token' },
    })
  );
  assert.equal(r5.status, 200);
  passed++;

  // 6. x-cron-key header passes perimeter
  const r6 = middleware(
    new NextRequest('http://localhost/api/admin/backfill-fuel-surcharge', {
      method: 'POST',
      headers: { 'x-cron-key': 'cron-secret' },
    })
  );
  assert.equal(r6.status, 200);
  passed++;

  // 7. x-api-key header passes perimeter
  const r7 = middleware(
    new NextRequest('http://localhost/api/admin/bills/bulk-import', {
      method: 'POST',
      headers: { 'x-api-key': 'netsuite-key' },
    })
  );
  assert.equal(r7.status, 200);
  passed++;

  console.log(`✓ All ${passed} middleware perimeter tests passed!`);
}

runTests();
