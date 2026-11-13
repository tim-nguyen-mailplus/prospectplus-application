import assert from 'node:assert/strict';
import { parseResponseError, parseNetworkError } from './import-error-helper';

async function runTests() {
  console.log('Running import-error-helper tests...');

  // Test 1: 504 Gateway Timeout HTML response
  const fake504Response = new Response('<html><body>504 Gateway Time-out</body></html>', {
    status: 504,
    statusText: 'Gateway Timeout'
  });
  const err504 = await parseResponseError(fake504Response, 507, 672, 'bills');
  assert.equal(err504.statusCode, 504);
  assert.equal(err504.isRetryable, true);
  assert(err504.cause.includes('Server Execution Timeout (HTTP 504)'));
  assert(err504.cause.includes('batch 507'));
  console.log('✓ 504 Gateway Timeout parsing passed');

  // Test 2: 500 Internal Server Error with JSON body
  const fake500Response = new Response(JSON.stringify({ success: false, message: 'Firestore write collision' }), {
    status: 500,
    headers: { 'Content-Type': 'application/json' }
  });
  const err500 = await parseResponseError(fake500Response, 12, 100, 'bills');
  assert.equal(err500.statusCode, 500);
  assert.equal(err500.message, 'Firestore write collision');
  assert.equal(err500.isRetryable, true);
  assert(err500.cause.includes('Internal Server Error (HTTP 500): Firestore write collision'));
  console.log('✓ 500 Internal Server Error parsing passed');

  // Test 3: 400 Bad Request with non-retryable status
  const fake400Response = new Response(JSON.stringify({ success: false, message: 'Invalid bill date format' }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' }
  });
  const err400 = await parseResponseError(fake400Response, 1, 10, 'bills');
  assert.equal(err400.statusCode, 400);
  assert.equal(err400.isRetryable, false);
  assert(err400.cause.includes('Bad Request (HTTP 400)'));
  console.log('✓ 400 Bad Request parsing passed');

  // Test 4: Network Disconnection
  const netErr = parseNetworkError(new TypeError('Failed to fetch'), 507, 672);
  assert.equal(netErr.statusCode, undefined);
  assert.equal(netErr.isRetryable, true);
  assert(netErr.cause.includes('Network Disconnection'));
  console.log('✓ Network error parsing passed');

  // Test 5: User abort
  const abortErr = parseNetworkError(new DOMException('The user aborted a request.', 'AbortError'), 507, 672);
  assert.equal(abortErr.isRetryable, false);
  assert(abortErr.cause.includes('cancelled by the user'));
  console.log('✓ User abort parsing passed');

  console.log('All import-error-helper tests passed!');
}

runTests();

