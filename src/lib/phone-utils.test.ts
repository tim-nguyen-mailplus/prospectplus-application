import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMailPlusHeadOfficePhone,
  getQuoteOrSignupPhoneValidationError,
} from './phone-utils';

test('isMailPlusHeadOfficePhone detects 1300656595 across formats', () => {
  assert.equal(isMailPlusHeadOfficePhone('1300656595'), true);
  assert.equal(isMailPlusHeadOfficePhone('1300 656 595'), true);
  assert.equal(isMailPlusHeadOfficePhone('1300 65 65 95'), true);
  assert.equal(isMailPlusHeadOfficePhone('1300-656-595'), true);
  assert.equal(isMailPlusHeadOfficePhone('+61 1300 656 595'), true);
  assert.equal(isMailPlusHeadOfficePhone('0061 1300 656 595'), true);
  assert.equal(isMailPlusHeadOfficePhone('0412345678'), false);
  assert.equal(isMailPlusHeadOfficePhone(''), false);
  assert.equal(isMailPlusHeadOfficePhone(null), false);
});

test('getQuoteOrSignupPhoneValidationError validates Quote and Resell for Service Phone only', () => {
  assert.ok(
    getQuoteOrSignupPhoneValidationError(
      { customerPhone: '1300656595', accountsPhone: '0412345678' },
      'Quote'
    )
  );
  assert.ok(
    getQuoteOrSignupPhoneValidationError(
      { customerPhone: '1300 65 65 95', accountsPhone: '0412345678' },
      'Resell'
    )
  );
  assert.equal(
    getQuoteOrSignupPhoneValidationError(
      { customerPhone: '0412345678', accountsPhone: '1300656595' },
      'Quote'
    ),
    null
  );
});

test('getQuoteOrSignupPhoneValidationError validates Signup for both Service and Accounts Phone', () => {
  const serviceErr = getQuoteOrSignupPhoneValidationError(
    { customerPhone: '1300656595', accountsPhone: '0412345678' },
    'Signup'
  );
  assert.ok(serviceErr && serviceErr.includes('Service Phone'));

  const accountsErr = getQuoteOrSignupPhoneValidationError(
    { customerPhone: '0412345678', accountsPhone: '1300 656 595' },
    'Signup'
  );
  assert.ok(accountsErr && accountsErr.includes('Accounts Phone'));

  const bothErr = getQuoteOrSignupPhoneValidationError(
    { customerPhone: '1300656595', accountsPhone: '1300 65 65 95' },
    'signup'
  );
  assert.ok(bothErr && bothErr.includes('Service Phone') && bothErr.includes('Accounts Phone'));

  assert.equal(
    getQuoteOrSignupPhoneValidationError(
      { customerPhone: '0412345678', accountsPhone: '0498765432' },
      'Signup'
    ),
    null
  );
});
