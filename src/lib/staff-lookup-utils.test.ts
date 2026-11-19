import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCSRequestCcList,
  isValidEmailAddress,
  matchPPlusStaffUser,
  StaffUserCandidate,
} from './staff-lookup-utils';

describe('matchPPlusStaffUser', () => {
  const users: StaffUserCandidate[] = [
    {
      displayName: 'Sarah Hart',
      email: 'sarah.hart@mailplus.com.au',
      firstName: 'Sarah',
      lastName: 'Hart',
      disabled: false,
    },
    {
      name: 'Alex Bathman',
      email: 'alexandra.bathman@mailplus.com.au',
      disabled: false,
    },
    {
      displayName: 'Former Staff',
      email: 'former@mailplus.com.au',
      disabled: true,
    },
  ];

  it('matches by displayName case-insensitively', () => {
    assert.equal(matchPPlusStaffUser(users, '  sarah hart '), true);
  });

  it('matches by email case-insensitively', () => {
    assert.equal(matchPPlusStaffUser(users, 'ALEXANDRA.BATHMAN@MAILPLUS.COM.AU'), true);
  });

  it('matches by name or firstName + lastName', () => {
    assert.equal(matchPPlusStaffUser(users, 'Alex Bathman'), true);
  });

  it('ignores disabled users', () => {
    assert.equal(matchPPlusStaffUser(users, 'Former Staff'), false);
    assert.equal(matchPPlusStaffUser(users, 'former@mailplus.com.au'), false);
  });

  it('returns false for unknown staff or short queries', () => {
    assert.equal(matchPPlusStaffUser(users, 'External Contractor'), false);
    assert.equal(matchPPlusStaffUser(users, 'A'), false);
    assert.equal(matchPPlusStaffUser(users, '   '), false);
  });
});

describe('isValidEmailAddress', () => {
  it('validates email syntax', () => {
    assert.equal(isValidEmailAddress('staff@mailplus.com.au'), true);
    assert.equal(isValidEmailAddress('not-an-email'), false);
    assert.equal(isValidEmailAddress(''), false);
    assert.equal(isValidEmailAddress(null), false);
  });
});

describe('buildCSRequestCcList', () => {
  it('appends additional valid email to base CC', () => {
    const cc = buildCSRequestCcList(
      'alexandra.bathman@mailplus.com.au',
      'staff.member@mailplus.com.au',
      'sarah.hart@mailplus.com.au'
    );
    assert.equal(cc, 'alexandra.bathman@mailplus.com.au, staff.member@mailplus.com.au');
  });

  it('deduplicates against baseCc and toAddress case-insensitively', () => {
    const cc = buildCSRequestCcList(
      'alexandra.bathman@mailplus.com.au',
      ['ALEXANDRA.BATHMAN@mailplus.com.au', 'Sarah.Hart@mailplus.com.au', 'invalid-email'],
      'sarah.hart@mailplus.com.au'
    );
    assert.equal(cc, 'alexandra.bathman@mailplus.com.au');
  });
});
