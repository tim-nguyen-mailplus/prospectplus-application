import assert from 'node:assert/strict';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { buildSearchDiagnostic } from '@/lib/ask/query-spec';

function runTests() {
  let passed = 0;

  // 1. Null / undefined userProfile returns false
  assert.equal(canAccessAskProspectPlus(null), false);
  assert.equal(canAccessAskProspectPlus(undefined), false);
  passed++;

  // 2. Franchisee role is strictly blocked across all casings and fields
  assert.equal(canAccessAskProspectPlus({ uid: 'u1', activeRole: 'Franchisee' }), false);
  assert.equal(canAccessAskProspectPlus({ uid: 'u2', activeRole: 'franchisee' as any }), false);
  assert.equal(canAccessAskProspectPlus({ uid: 'u3', role: 'Franchisee' as any }), false);
  assert.equal(canAccessAskProspectPlus({ uid: 'u4', assignedRoles: ['Franchisee'] as any }), false);
  passed++;

  // 3. SuperAdmin switched to Franchisee role is blocked
  assert.equal(
    canAccessAskProspectPlus(
      { uid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2', activeRole: 'Franchisee', assignedRoles: ['superadmin'] as any },
      true
    ),
    false
  );
  passed++;

  // 4. All non-Franchisee internal roles are allowed
  const allowedRoles = [
    'admin',
    'superadmin',
    'super user',
    'Sales Manager',
    'Account Manager',
    'Account Managers',
    'Customer Success',
    'Customer Service',
    'Marketing Manager',
    'Operations',
    'Operations Manager',
    'Outbound Admin',
    'Lead Gen',
    'Lead Gen Admin',
    'Field Sales',
    'Field Sales Admin',
    'Dashback',
    'Finance',
    'Finance Manager',
    'user',
    'Dialer',
  ];

  for (const role of allowedRoles) {
    assert.equal(
      canAccessAskProspectPlus({ uid: `uid-${role}`, activeRole: role as any }),
      true,
      `Expected role "${role}" to be allowed access to Ask Prospect+`
    );
  }
  passed++;

  // 5. buildSearchDiagnostic detects status mismatch & cross-collection hints
  const diag = buildSearchDiagnostic('Show active customers in NSW', {
    collection: 'leads',
    intent: 'list',
    filters: [
      { field: 'customerStatus', op: '==', value: 'Active' },
      { field: 'state', op: '==', value: 'NSW' },
    ],
  });
  assert.equal(diag.searchedCollection, 'leads');
  assert.equal(diag.appliedFiltersSummary.length, 2);
  assert.equal(diag.zeroResultReasons.length > 0, true);
  assert.equal(diag.alternativeQueries.length > 0, true);
  passed++;

  console.log(`All ${passed} test suites in lead-permissions.test.ts PASSED!`);
}

runTests();
