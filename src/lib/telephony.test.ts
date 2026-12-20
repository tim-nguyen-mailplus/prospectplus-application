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

  // Desktop URIs (default is 8x8 Work since AirCall is suspended & Telcode is disabled)
  assert.equal(getDialerUri('+61 412 345 678'), 'callto://+61412345678');
  assert.equal(getDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');
  assert.equal(getDialerUri('0412 345 678', 'telcode'), 'callto://+61412345678');
  assert.equal(getDialerUri('0412 345 678', '8x8'), 'callto://+61412345678');

  // Mobile deep-link URIs (default -> 8x8 Work callto://)
  assert.equal(getMobileDialerUri('+61 412 345 678'), 'callto://+61412345678');
  assert.equal(getMobileDialerUri('(02) 9876-5432'), 'callto://+61298765432');
  assert.equal(getMobileDialerUri('1300 65 65 95'), 'callto://+611300656595');
  assert.equal(getMobileDialerUri('0412 345 678', 'telcode'), 'callto://+61412345678');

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
  assert.equal(
    getMobileCallBridgeUrl({
      phoneNumber: '0412 345 678',
      origin: 'https://app.mailplus.com.au',
      entityCollection: 'companies',
      entityId: 'comp_123',
      sourceLabel: 'CS Cancellation',
      csRequestId: 'cs_1',
      enquiryId: 'enq_2',
      ticketId: 'tkt_3',
    }),
    'https://app.mailplus.com.au/call/mobile?to=0412345678&entityCollection=companies&entityId=comp_123&sourceLabel=CS+Cancellation&csRequestId=cs_1&enquiryId=enq_2&ticketId=tkt_3'
  );

  // Empty / invalid inputs
  assert.equal(getMobileDialerUri(''), '');
  assert.equal(getMobileDialerUri('   '), '');
  assert.equal(getMobileDialerUri('+'), '');

  // Provider overrides (legacy 'aircall' and disabled 'telcode' fall back to 8x8)
  assert.equal(getMobileDialerUri('0412 345 678', 'dialpad'), 'dialpad:0412345678');
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'dialpad' }),
    'dialpad:0412345678'
  );
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'aircall' }),
    'callto://+61412345678'
  );
  assert.equal(
    getMobileDialerUri('0412 345 678', { preferredTelephonyProvider: 'telcode' }),
    'callto://+61412345678'
  );

  // Mobile app label
  assert.equal(getMobileAppLabel('8x8'), '8x8 Work');
  assert.equal(getMobileAppLabel('dialpad'), 'Dialpad');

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
