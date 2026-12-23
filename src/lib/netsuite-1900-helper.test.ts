import assert from 'node:assert/strict';
import {
  AM_SALES_REP_ID_MAP,
  buildNetSuite1900RequestData,
  formatCommDateForNetSuite1900,
  formatFrequencyForNetSuite1900,
  isLostStatusForSignUpSync,
  resolveNetSuiteServiceItem,
  resolvePreferredNumericContactId,
  sanitizeNumericContactId,
} from './netsuite-1900-helper';

function runTests() {
  let passed = 0;

  // 1. Frequency encoding
  assert.equal(formatFrequencyForNetSuite1900('Adhoc'), '0,0,0,0,0,1');
  assert.equal(formatFrequencyForNetSuite1900('adhoc'), '0,0,0,0,0,1');
  assert.equal(formatFrequencyForNetSuite1900(['Mon', 'Wed', 'Fri']), '1,0,1,0,1,0');
  assert.equal(formatFrequencyForNetSuite1900('Tue, Thu'), '0,1,0,1,0,0');
  assert.equal(formatFrequencyForNetSuite1900('1,1,1,1,1,0'), '1,1,1,1,1,0');
  assert.equal(formatFrequencyForNetSuite1900(undefined), '0,0,0,0,0,0');
  passed++;

  // 2. Date formatting
  assert.equal(formatCommDateForNetSuite1900('2026-11-17T00:00:00.000Z'), '17/11/2026');
  assert.equal(formatCommDateForNetSuite1900('2026-11-17'), '17/11/2026');
  assert.equal(formatCommDateForNetSuite1900('17/11/2026'), '17/11/2026');
  assert.equal(formatCommDateForNetSuite1900(''), '');
  passed++;

  // 3. Service resolution including Additional LPO Bag alias
  const catalog = [
    { id: 101, name: 'Daily Mail Pickup', code: 'DMP' },
    { id: 10910, name: 'Additional Mail Bag', code: '10910' },
  ];
  const resolved1 = resolveNetSuiteServiceItem(
    { name: 'Daily Mail Pickup', rate: 25, frequency: ['Mon', 'Fri'] },
    catalog
  );
  assert.deepEqual(resolved1, {
    id: '101',
    name: 'Daily Mail Pickup',
    price: '25',
    freq: '1,0,0,0,1,0',
  });

  const resolved2 = resolveNetSuiteServiceItem(
    { service: 'Additional LPO Bag', price: '12.5', freq: 'Adhoc' },
    catalog
  );
  assert.deepEqual(resolved2, {
    id: '10910',
    name: 'Additional LPO Bag',
    price: '12.5',
    freq: '0,0,0,0,0,1',
  });
  passed++;

  // 4. Contact ID sanitization
  assert.equal(sanitizeNumericContactId('123456'), '123456');
  assert.equal(sanitizeNumericContactId('abc-123'), '');
  assert.equal(sanitizeNumericContactId(null), '');
  passed++;

  // 5. Payload builder for quoteCustomer, signCustomer, signCustomerSCF
  const quotePayload = buildNetSuite1900RequestData({
    operation: 'quoteCustomer',
    customerId: '998877',
    contactId: '554433',
    salesRecordId: '112233',
    accountManagerName: 'Ankith Ravindran',
    commDate: '17/11/2026',
    createShipMateAccount: true,
    services: [resolved1],
  });
  assert.equal(quotePayload.operation, 'quoteCustomer');
  assert.equal(quotePayload.requestParams.salesRepId, AM_SALES_REP_ID_MAP['Ankith Ravindran']);
  assert.equal(quotePayload.requestParams.contactId, '554433');
  assert.equal(quotePayload.requestParams.services.length, 1);

  const scfPayload = buildNetSuite1900RequestData({
    operation: 'signCustomerSCF',
    comRegId: '776655',
  });
  assert.deepEqual(scfPayload, {
    operation: 'signCustomerSCF',
    requestParams: { comRegId: '776655' },
  });
  passed++;

  // 6. Lost status detection for bringing company back to Signed
  assert.equal(isLostStatusForSignUpSync('Lost Customer'), true);
  assert.equal(isLostStatusForSignUpSync('Customer - Lost'), true);
  assert.equal(isLostStatusForSignUpSync('Lost'), true);
  assert.equal(isLostStatusForSignUpSync('Cancelled'), true);
  assert.equal(isLostStatusForSignUpSync('Cancellation Requested'), false);
  assert.equal(isLostStatusForSignUpSync('Signed'), false);
  assert.equal(isLostStatusForSignUpSync('Won'), false);
  assert.equal(isLostStatusForSignUpSync(''), false);
  passed++;

  // 7. Preferred numeric contact ID resolution
  assert.equal(
    resolvePreferredNumericContactId([
      { id: 'legacy-1', isPrimary: true },
      { id: 'c-2', netsuiteId: '887766', serviceCommencementContact: true },
    ]),
    '887766'
  );
  assert.equal(
    resolvePreferredNumericContactId([
      { id: '991122', isPrimary: true },
      { id: '334455', sendEmail: true },
    ]),
    '334455'
  );
  assert.equal(resolvePreferredNumericContactId([], '445566'), '445566');
  assert.equal(resolvePreferredNumericContactId([], 'non-numeric'), '');
  passed++;

  console.log(`All ${passed} NetSuite 1900 helper test groups passed.`);
}

runTests();
