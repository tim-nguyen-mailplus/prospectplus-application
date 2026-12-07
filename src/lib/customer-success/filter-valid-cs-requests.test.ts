import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterRequestsWithExistingEntities,
  type CSRequestEntityRef,
  type EntityExistenceChecker,
} from './filter-valid-cs-requests';

interface MockRequest extends CSRequestEntityRef {
  id: string;
}

test('filterRequestsWithExistingEntities removes requests whose leadId no longer exists', async () => {
  const requests: MockRequest[] = [
    { id: 'req-1', leadId: '2072486', companyName: 'Deleted Lead Co' },
    { id: 'req-2', leadId: '1001', companyName: 'Active Lead Co' },
    { id: 'req-3', leadId: '2002', companyName: 'Active Company Co' },
  ];

  const checker: EntityExistenceChecker = {
    async findExistingIds(ids) {
      assert.deepEqual(ids.sort(), ['1001', '2002', '2072486']);
      return new Set(['1001', '2002']);
    },
    async hasFallbackMatch() {
      throw new Error('Fallback should not be called when leadId is present');
    },
  };

  const result = await filterRequestsWithExistingEntities(requests, checker);
  assert.deepEqual(
    result.map((r) => r.id),
    ['req-2', 'req-3']
  );
});

test('filterRequestsWithExistingEntities does not fall back to companyName when leadId is deleted', async () => {
  const requests: MockRequest[] = [
    { id: 'req-deleted', leadId: '2072486', companyName: 'Real Company Name' },
  ];

  let fallbackCalled = false;
  const checker: EntityExistenceChecker = {
    async findExistingIds() {
      return new Set();
    },
    async hasFallbackMatch() {
      fallbackCalled = true;
      return true;
    },
  };

  const result = await filterRequestsWithExistingEntities(requests, checker);
  assert.equal(result.length, 0);
  assert.equal(fallbackCalled, false);
});

test('filterRequestsWithExistingEntities uses fallback match only when leadId is missing', async () => {
  const requests: MockRequest[] = [
    { id: 'req-no-id-valid', leadId: '', companyName: 'Existing Co' },
    { id: 'req-no-id-orphan', leadId: undefined, companyName: 'Ghost Co' },
    { id: 'req-slash', leadId: 'bad/id', companyName: 'Bad Id Co' },
  ];

  const checker: EntityExistenceChecker = {
    async findExistingIds() {
      return new Set();
    },
    async hasFallbackMatch(item) {
      return item.companyName === 'Existing Co';
    },
  };

  const result = await filterRequestsWithExistingEntities(requests, checker);
  assert.deepEqual(
    result.map((r) => r.id),
    ['req-no-id-valid']
  );
});
