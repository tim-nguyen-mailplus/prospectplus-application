import assert from 'node:assert/strict';
import { getDialerUri, getMobileDialerUri } from './telephony';

function runTelephonyTests() {
  console.log('--- Running Telephony URI Tests ---');

  // Desktop URIs remain unchanged
  assert.equal(getDialerUri('+61 412 345 678'), 'aircall:+61412345678');
  assert.equal(getDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');

  // Mobile deep-link URIs use aircall://
  assert.equal(getMobileDialerUri('+61 412 345 678'), 'aircall://+61412345678');
  assert.equal(getMobileDialerUri('(02) 9876-5432'), 'aircall://0298765432');
  assert.equal(getMobileDialerUri('1300 65 65 95'), 'aircall://1300656595');

  // Empty / invalid inputs
  assert.equal(getMobileDialerUri(''), '');
  assert.equal(getMobileDialerUri('   '), '');
  assert.equal(getMobileDialerUri('+'), '');

  // Provider overrides
  assert.equal(getMobileDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'dialpad' }),
    'dialpad:0412345678'
  );
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'aircall' }),
    'aircall://0412345678'
  );

  console.log('All telephony URI tests passed!');
}

runTelephonyTests();
