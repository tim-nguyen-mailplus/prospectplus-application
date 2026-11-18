import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isFranchiseeExcluded,
  isLeadOrCompanyExcluded,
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
