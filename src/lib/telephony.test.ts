import assert from 'node:assert/strict';
import {
  buildInitiatedCallActivity,
  getDialerUri,
  getRepresentativePhoneNumber,
  getTelephonyProviderLabel,
} from './telephony';

function runTelephonyTests() {
  console.log('--- Running Telephony URI Tests ---');

  // Desktop URIs (default is 8x8 Work since AirCall is suspended & Telcode is disabled)
  assert.equal(getDialerUri('+61 412 345 678'), 'callto://+61412345678');
  assert.equal(getDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');
  assert.equal(getDialerUri('0412 345 678', 'telcode'), 'callto://+61412345678');
  assert.equal(getDialerUri('0412 345 678', '8x8'), 'callto://+61412345678');

  // Representative phone resolution
  assert.equal(
    getRepresentativePhoneNumber(
      {
        eightByEightPhoneNumber: '0290003333',
        telcodePhoneNumber: '0290001111',
        dialpadPhoneNumber: '0290002222',
      },
      '8x8'
    ),
    '0290003333'
  );

  // Provider labels & outbound initiated activity
  assert.equal(getTelephonyProviderLabel('8x8'), '8x8 Work');
  const defaultActivity = buildInitiatedCallActivity(
    '0412345678',
    { displayName: 'Jane Rep', email: 'jane@mailplus.com.au', preferredTelephonyProvider: 'telcode' }
  );
  assert.equal(defaultActivity.telephonyProvider, '8x8');
  assert.equal(defaultActivity.telephonyStatus, 'initiated');
  assert.equal(defaultActivity.direction, 'outbound');
  assert.equal('aircallStatus' in defaultActivity, false);
  assert.ok(defaultActivity.notes.includes('via 8x8 Work app'));

  console.log('All telephony URI tests passed!');
}

runTelephonyTests();
