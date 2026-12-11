import assert from 'node:assert/strict';
import {
  buildInitiatedCallActivity,
  getDialerUri,
  getMobileDialerUri,
  getRepresentativePhoneNumber,
  getTelephonyProviderLabel,
} from './telephony';

function runTelephonyTests() {
  console.log('--- Running Telephony URI Tests ---');

  // Desktop URIs
  assert.equal(getDialerUri('+61 412 345 678'), 'aircall:+61412345678');
  assert.equal(getDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');
  assert.equal(getDialerUri('0412 345 678', 'telcode'), 'telcode:0412345678');

  // Mobile deep-link URIs
  assert.equal(getMobileDialerUri('+61 412 345 678'), 'aircall://+61412345678');
  assert.equal(getMobileDialerUri('(02) 9876-5432'), 'aircall://0298765432');
  assert.equal(getMobileDialerUri('1300 65 65 95'), 'aircall://1300656595');
  assert.equal(getMobileDialerUri('0412 345 678', 'telcode'), 'telcode://0412345678');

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
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'telcode' }),
    'telcode://0412345678'
  );

  // Representative phone resolution
  assert.equal(
    getRepresentativePhoneNumber(
      {
        telcodePhoneNumber: '0290001111',
        dialpadPhoneNumber: '0290002222',
        aircallPhoneNumber: '0290003333',
      },
      'telcode'
    ),
    '0290001111'
  );

  // Provider labels & outbound initiated activity
  assert.equal(getTelephonyProviderLabel('telcode'), 'Telcode');
  const telcodeActivity = buildInitiatedCallActivity(
    '0412345678',
    { displayName: 'Jane Rep', email: 'jane@mailplus.com.au', preferredTelephonyProvider: 'telcode' },
    { globalDefault: 'aircall' }
  );
  assert.equal(telcodeActivity.telephonyProvider, 'telcode');
  assert.equal(telcodeActivity.telephonyStatus, 'initiated');
  assert.equal(telcodeActivity.direction, 'outbound');
  assert.equal('aircallStatus' in telcodeActivity, false);
  assert.ok(telcodeActivity.notes.includes('via Telcode app'));

  console.log('All telephony URI tests passed!');
}

runTelephonyTests();
