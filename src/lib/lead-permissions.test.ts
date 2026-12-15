import assert from 'node:assert/strict';
import {
  canAccessAskProspectPlus,
  canAccessDebtReporting,
  canEditLockedHeadOfficeInvoice,
  canEditOrDeleteSignedCustomerContacts,
  getContactPortalAccess,
  isFranchiseeRole,
  resolveEffectiveUserRole,
} from '@/lib/lead-permissions';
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
    'Debt Management',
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

  // 6. canAccessDebtReporting strictly allows Admins, SuperAdmins, and Finance Managers only
  assert.equal(canAccessDebtReporting(null), false);
  assert.equal(canAccessDebtReporting({ uid: 'u-fin', activeRole: 'Finance' as any }), false, 'Regular Finance (debtor) must be denied');
  assert.equal(canAccessDebtReporting({ uid: 'u-dm', activeRole: 'Debt Management' as any }), false, 'Debt Management (copy of Finance) must be denied');
  assert.equal(canAccessDebtReporting({ uid: 'u-fran', activeRole: 'Franchisee' as any }), false, 'Franchisee must be denied');
  assert.equal(canAccessDebtReporting({ uid: 'u-am', activeRole: 'Account Manager' as any }), false, 'Account Manager must be denied');
  assert.equal(canAccessDebtReporting({ uid: 'u-dialer', activeRole: 'Dialer' as any }), false, 'Dialer must be denied');
  assert.equal(canAccessDebtReporting({ uid: 'u-fm', activeRole: 'Finance Manager' as any }), true, 'Finance Manager must be allowed');
  assert.equal(canAccessDebtReporting({ uid: 'u-admin', activeRole: 'admin' as any }), true, 'Admin must be allowed');
  assert.equal(canAccessDebtReporting({ uid: 'u-sa', activeRole: 'superadmin' as any }, true), true, 'SuperAdmin must be allowed');
  passed++;

  // 7. canEditLockedHeadOfficeInvoice allows SuperAdmin always, and Finance / Finance Manager / Admin for head-office-owned franchisees
  assert.equal(canEditLockedHeadOfficeInvoice(null, false, true), false);
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-fin', activeRole: 'Finance' as any }, false, false), false, 'Finance cannot edit locked non-HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-fin', activeRole: 'Finance' as any }, false, true), true, 'Finance can edit locked HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-fm', activeRole: 'Finance Manager' as any }, false, true), true, 'Finance Manager can edit locked HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-admin', activeRole: 'admin' as any }, false, true), true, 'Admin can edit locked HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-admin', activeRole: 'admin' as any }, false, false), false, 'Admin cannot edit locked non-HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-am', activeRole: 'Account Manager' as any }, false, true), false, 'Account Manager cannot edit locked HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-fran', activeRole: 'Franchisee' as any }, false, true), false, 'Franchisee cannot edit locked HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-sa', activeRole: 'Franchisee' as any }, true, true), false, 'SuperAdmin switched to Franchisee cannot edit locked HO invoice');
  assert.equal(canEditLockedHeadOfficeInvoice({ uid: 'u-sa', activeRole: 'superadmin' as any }, true, false), true, 'SuperAdmin can edit any locked invoice');
  passed++;

  // 8. canEditOrDeleteSignedCustomerContacts strictly allows Admins and SuperAdmins only
  assert.equal(canEditOrDeleteSignedCustomerContacts(null), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-am', activeRole: 'Account Manager' as any }), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-cs', activeRole: 'Customer Success' as any }), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-sm', activeRole: 'Sales Manager' as any }), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-mks', activeRole: 'Marketing Specialist' as any }), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-dialer', activeRole: 'user' as any }), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-fran', activeRole: 'Franchisee' as any }), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-sa-fran', activeRole: 'Franchisee' as any }, true), false);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-admin', activeRole: 'admin' as any }), true);
  assert.equal(canEditOrDeleteSignedCustomerContacts({ uid: 'u-sa', activeRole: 'superadmin' as any }, true), true);
  passed++;

  // 9. getContactPortalAccess detects LocalMile and ShipMate access accurately
  assert.deepEqual(getContactPortalAccess(null).hasAnyAccess, false);
  assert.deepEqual(
    getContactPortalAccess({ accessToLocalMile: 'no', accessToShipMate: 'no', shipmateStatus: 'No Access' }),
    { hasLocalMile: false, hasShipMate: false, hasAnyAccess: false, platforms: [], platformLabel: '' }
  );
  assert.deepEqual(
    getContactPortalAccess({ accessToLocalMile: 'yes' }),
    { hasLocalMile: true, hasShipMate: false, hasAnyAccess: true, platforms: ['LocalMile'], platformLabel: 'LocalMile' }
  );
  assert.deepEqual(
    getContactPortalAccess({ shipmateStatus: 'Activated' }),
    { hasLocalMile: false, hasShipMate: true, hasAnyAccess: true, platforms: ['ShipMate'], platformLabel: 'ShipMate' }
  );
  assert.deepEqual(
    getContactPortalAccess({ accessToLocalMile: 'yes', accessToShipMate: 'yes' }),
    { hasLocalMile: true, hasShipMate: true, hasAnyAccess: true, platforms: ['LocalMile', 'ShipMate'], platformLabel: 'LocalMile & ShipMate' }
  );
  passed++;

  // 10. resolveEffectiveUserRole and isFranchiseeRole ignore stale activeRole not in assignedRoles
  assert.equal(
    resolveEffectiveUserRole({
      uid: 'u-stale-fran',
      activeRole: 'Franchisee' as any,
      defaultRole: 'admin' as any,
      role: 'admin' as any,
      assignedRoles: ['admin'] as any,
    }),
    'admin'
  );
  assert.equal(
    isFranchiseeRole({
      uid: 'u-stale-fran',
      activeRole: 'Franchisee' as any,
      defaultRole: 'admin' as any,
      role: 'admin' as any,
      assignedRoles: ['admin'] as any,
    }),
    false
  );
  assert.equal(
    resolveEffectiveUserRole({
      uid: 'u-multi',
      activeRole: 'Marketing Specialist' as any,
      defaultRole: 'admin' as any,
      assignedRoles: ['admin', 'Marketing Specialist'] as any,
    }),
    'Marketing Specialist'
  );
  assert.equal(
    isFranchiseeRole({
      uid: 'u-real-fran',
      activeRole: 'Franchisee' as any,
      defaultRole: 'Franchisee' as any,
      assignedRoles: ['Franchisee'] as any,
    }),
    true
  );
  passed++;

  console.log(`All ${passed} test suites in lead-permissions.test.ts PASSED!`);
}

runTests();
