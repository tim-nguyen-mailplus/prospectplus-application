import assert from 'node:assert/strict';
import {
  buildInitiatedCallActivity,
  getDialerUri,
  getMobileAppLabel,
  getMobileCallBridgeUrl,
  getMobileDialerUri,
  getRepresentativePhoneNumber,
  getTelephonyProviderLabel,
} from './telephony';

function runTelephonyTests() {
  console.log('--- Running Telephony URI Tests ---');

  // Desktop URIs (default is Telcode since AirCall is suspended)
  assert.equal(getDialerUri('+61 412 345 678'), 'telcode:+61412345678');
  assert.equal(getDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');
  assert.equal(getDialerUri('0412 345 678', 'telcode'), 'telcode:0412345678');

  // Mobile deep-link URIs (Telcode -> Pulse)
  assert.equal(getMobileDialerUri('+61 412 345 678'), 'pulse://+61412345678');
  assert.equal(getMobileDialerUri('(02) 9876-5432'), 'pulse://0298765432');
  assert.equal(getMobileDialerUri('1300 65 65 95'), 'pulse://1300656595');
  assert.equal(getMobileDialerUri('0412 345 678', 'telcode'), 'pulse://0412345678');

  // Mobile bridge URL
  assert.equal(
    getMobileCallBridgeUrl({
      phoneNumber: '0412 345 678',
      origin: 'https://app.mailplus.com.au',
      recipientName: 'Acme Pty Ltd',
      entityCollection: 'companies',
      entityId: 'comp_123',
      contactType: 'company',
    }),
    'https://app.mailplus.com.au/call/mobile?to=0412345678&name=Acme+Pty+Ltd&entityCollection=companies&entityId=comp_123&contactType=company'
  );

  // Empty / invalid inputs
  assert.equal(getMobileDialerUri(''), '');
  assert.equal(getMobileDialerUri('   '), '');
  assert.equal(getMobileDialerUri('+'), '');

  // Provider overrides (legacy 'aircall' falls back to telcode/pulse)
  assert.equal(getMobileDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'dialpad' }),
    'dialpad:0412345678'
  );
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'aircall' }),
    'pulse://0412345678'
  );
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'telcode' }),
    'pulse://0412345678'
  );

  // Mobile app label
  assert.equal(getMobileAppLabel('telcode'), 'Pulse');
  assert.equal(getMobileAppLabel('dialpad'), 'Dialpad');

  // Representative phone resolution
  assert.equal(
    getRepresentativePhoneNumber(
      {
        telcodePhoneNumber: '0290001111',
        dialpadPhoneNumber: '0290002222',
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
    { globalDefault: 'telcode' }
  );
  assert.equal(telcodeActivity.telephonyProvider, 'telcode');
  assert.equal(telcodeActivity.telephonyStatus, 'initiated');
  assert.equal(telcodeActivity.direction, 'outbound');
  assert.equal('aircallStatus' in telcodeActivity, false);
  assert.ok(telcodeActivity.notes.includes('via Telcode app'));

  console.log('All telephony URI tests passed!');
}

runTelephonyTests();
