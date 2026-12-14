import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMailPlusHeadOfficePhone,
  getQuoteOrSignupPhoneValidationError,
  normalizeAustralianPhone,
  phonesMatch,
  getAustralianPhoneVariations,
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

test('normalizeAustralianPhone & phonesMatch handle +61, 61, 04, 4, and landlines', () => {
  assert.equal(normalizeAustralianPhone('+61491570156'), '0491570156');
  assert.equal(normalizeAustralianPhone('61491570156'), '0491570156');
  assert.equal(normalizeAustralianPhone('0491 570 156'), '0491570156');
  assert.equal(normalizeAustralianPhone('491570156'), '0491570156');
  assert.equal(normalizeAustralianPhone('+61 2 8530 5672'), '0285305672');
  assert.equal(normalizeAustralianPhone('(02) 8530 5672'), '0285305672');

  assert.equal(phonesMatch('+61491570156', '0491570156'), true);
  assert.equal(phonesMatch('+61491570156', '0491 570 156'), true);
  assert.equal(phonesMatch('+61491570156', '491570156'), true);
  assert.equal(phonesMatch('+61285305672', '(02) 8530 5672'), true);
  assert.equal(phonesMatch('+61491570156', '0491570999'), false);
});

test('getAustralianPhoneVariations includes domestic and +61 variants', () => {
  const vars = getAustralianPhoneVariations('+61491570156');
  assert.ok(vars.includes('+61491570156'));
  assert.ok(vars.includes('61491570156'));
  assert.ok(vars.includes('0491570156'));
  assert.ok(vars.includes('491570156'));
  assert.ok(vars.includes('0491 570 156'));
  assert.ok(vars.includes('+61 491 570 156'));
});
