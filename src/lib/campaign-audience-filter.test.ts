import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isFranchiseeExcluded,
  isLeadOrCompanyExcluded,
  isStaffUser,
  getStaffUserDisplayName,
  isStaffUserMatched,
} from './campaign-audience-filter';

describe('isFranchiseeExcluded', () => {
  it('returns false when excludedFranchisees is empty or undefined', () => {
    assert.equal(isFranchiseeExcluded('f1', { name: 'Sydney CBD' }, undefined), false);
    assert.equal(isFranchiseeExcluded('f1', { name: 'Sydney CBD' }, []), false);
  });

  it('matches by franchisee name case-insensitively', () => {
    assert.equal(
      isFranchiseeExcluded('f1', { name: 'Sydney CBD' }, ['sydney cbd']),
      true
    );
  });

  it('matches by docId, internalId, or franchiseeId', () => {
    assert.equal(
      isFranchiseeExcluded('f-doc-1', { name: 'Melbourne North', internalId: '402', franchiseeId: 'MN-01' }, ['f-doc-1']),
      true
    );
    assert.equal(
      isFranchiseeExcluded('f-doc-1', { name: 'Melbourne North', internalId: '402', franchiseeId: 'MN-01' }, ['402']),
      true
    );
    assert.equal(
      isFranchiseeExcluded('f-doc-1', { name: 'Melbourne North', internalId: '402', franchiseeId: 'MN-01' }, ['MN-01']),
      true
    );
    assert.equal(
      isFranchiseeExcluded('f-doc-1', { name: 'Melbourne North', internalId: '402', franchiseeId: 'MN-01' }, ['Brisbane']),
      false
    );
  });
});

describe('isLeadOrCompanyExcluded', () => {
  const idToNameMap = {
    '402': 'Melbourne North',
    'f-syd': 'Sydney CBD',
  };
  const nameToIdsMap = {
    'Melbourne North': ['402', 'f-mel'],
    'Sydney CBD': ['f-syd'],
  };

  it('excludes a customer by docId', () => {
    assert.equal(
      isLeadOrCompanyExcluded(
        'cust-123',
        { companyName: 'Acme Pty Ltd', franchisee: 'Sydney CBD' },
        { excludedCustomers: ['cust-123', 'cust-456'] },
        idToNameMap,
        nameToIdsMap
      ),
      true
    );
  });

  it('does not exclude unrelated customer docId', () => {
    assert.equal(
      isLeadOrCompanyExcluded(
        'cust-999',
        { companyName: 'Beta Pty Ltd', franchisee: 'Sydney CBD' },
        { excludedCustomers: ['cust-123'] },
        idToNameMap,
        nameToIdsMap
      ),
      false
    );
  });

  it('excludes a lead/company when its franchisee ID resolves to an excluded franchisee name', () => {
    assert.equal(
      isLeadOrCompanyExcluded(
        'cust-10',
        { companyName: 'North Co', franchisee: '402' },
        { excludedFranchisees: ['Melbourne North'] },
        idToNameMap,
        nameToIdsMap
      ),
      true
    );
  });

  it('excludes a lead/company when its franchiseeName matches case-insensitively', () => {
    assert.equal(
      isLeadOrCompanyExcluded(
        'cust-11',
        { companyName: 'Harbour Co', franchiseeName: 'Sydney CBD' },
        { excludedFranchisees: ['sydney cbd'] },
        idToNameMap,
        nameToIdsMap
      ),
      true
    );
  });

  it('does not exclude a lead/company without a franchisee when only excludedFranchisees is set', () => {
    assert.equal(
      isLeadOrCompanyExcluded(
        'cust-12',
        { companyName: 'Unassigned Co' },
        { excludedFranchisees: ['Sydney CBD'] },
        idToNameMap,
        nameToIdsMap
      ),
      false
    );
  });
});

describe('isStaffUser & isStaffUserMatched', () => {
  it('excludes disabled users and users without valid emails', () => {
    assert.equal(isStaffUser({ email: 'disabled@mailplus.com.au', disabled: true }), false);
    assert.equal(isStaffUser({ email: '' }), false);
    assert.equal(isStaffUser({ email: 'not-an-email' }), false);
    assert.equal(isStaffUser(undefined), false);
  });

  it('excludes pure Franchisee accounts while allowing internal staff roles', () => {
    assert.equal(
      isStaffUser({ email: 'fran@mailplus.com.au', activeRole: 'Franchisee', assignedRoles: ['Franchisee'] }),
      false
    );
    assert.equal(
      isStaffUser({ email: 'admin@mailplus.com.au', activeRole: 'admin', assignedRoles: ['admin', 'Franchisee'] }),
      true
    );
    assert.equal(
      isStaffUser({ email: 'rep@mailplus.com.au', activeRole: 'Account Manager' }),
      true
    );
  });

  it('resolves display names with sensible fallbacks', () => {
    assert.equal(getStaffUserDisplayName({ displayName: 'Lee Russell', email: 'lee@mailplus.com.au' }), 'Lee Russell');
    assert.equal(getStaffUserDisplayName({ firstName: 'Jane', lastName: 'Doe', email: 'jane@mailplus.com.au' }), 'Jane Doe');
    assert.equal(getStaffUserDisplayName({ email: 'staff@mailplus.com.au' }), 'staff@mailplus.com.au');
  });

  it('matches all active staff in all_staff mode while respecting exclusions', () => {
    const user = { email: 'alex@mailplus.com.au', activeRole: 'Operations' };
    assert.equal(isStaffUserMatched('u-1', user, { userSelectionMode: 'all_staff' }), true);
    assert.equal(
      isStaffUserMatched('u-1', user, { userSelectionMode: 'all_staff', excludedUserIds: ['u-1'] }),
      false
    );
  });

  it('matches only selected users in individual mode', () => {
    const user = { email: 'alex@mailplus.com.au', activeRole: 'Operations' };
    assert.equal(
      isStaffUserMatched('u-1', user, { userSelectionMode: 'individual', selectedUserIds: [] }),
      false
    );
    assert.equal(
      isStaffUserMatched('u-1', user, { userSelectionMode: 'individual', selectedUserIds: ['u-1', 'u-2'] }),
      true
    );
    assert.equal(
      isStaffUserMatched('u-3', user, { userSelectionMode: 'individual', selectedUserIds: ['u-1', 'u-2'] }),
      false
    );
  });
});
