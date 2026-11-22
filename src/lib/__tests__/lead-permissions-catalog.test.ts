import assert from 'node:assert/strict';
import {
  canViewInvoicingCatalog,
  canManageInvoicingCatalog,
  canAccessAccountingAndFinance,
} from '../lead-permissions';

function runTests() {
  let passed = 0;

  // 1. Unauthenticated or empty profiles cannot view or edit
  assert.equal(canViewInvoicingCatalog(null), false);
  assert.equal(canViewInvoicingCatalog(undefined), false);
  assert.equal(canManageInvoicingCatalog(null), false);
  assert.equal(canManageInvoicingCatalog(undefined), false);
  passed++;

  // 2. Excluded UIDs cannot view or edit
  assert.equal(canViewInvoicingCatalog({ uid: 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2', role: 'admin' as any }), false);
  assert.equal(canManageInvoicingCatalog({ uid: 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2', role: 'admin' as any }), false);
  assert.equal(canViewInvoicingCatalog({ uid: 'u-1', email: 'aleyna.harnett@mailplus.com.au', role: 'admin' as any }), false);
  assert.equal(canManageInvoicingCatalog({ uid: 'u-1', email: 'aleyna.harnett@mailplus.com.au', role: 'admin' as any }), false);
  passed++;

  // 3. SuperAdmin can view and edit
  assert.equal(canViewInvoicingCatalog(null, true), true);
  assert.equal(canManageInvoicingCatalog(null, true), true);
  assert.equal(canViewInvoicingCatalog({ uid: 'super-1', role: 'superadmin' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'super-1', role: 'superadmin' as any }), true);
  passed++;

  // 4. Admin can view and edit
  assert.equal(canViewInvoicingCatalog({ uid: 'adm-1', role: 'admin' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'adm-1', role: 'admin' as any }), true);
  assert.equal(canViewInvoicingCatalog({ uid: 'adm-2', activeRole: 'Admin' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'adm-2', activeRole: 'Admin' as any }), true);
  passed++;

  // 5. Finance Manager can view and edit
  assert.equal(canViewInvoicingCatalog({ uid: 'fm-1', role: 'finance manager' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'fm-1', role: 'finance manager' as any }), true);
  assert.equal(canViewInvoicingCatalog({ uid: 'fm-2', activeRole: 'Finance Manager' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'fm-2', activeRole: 'Finance Manager' as any }), true);
  passed++;

  // 6. Finance role: CAN VIEW, CANNOT EDIT (Read-only)
  assert.equal(canViewInvoicingCatalog({ uid: 'fin-1', role: 'finance' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'fin-1', role: 'finance' as any }), false, 'Finance role must NOT have manage/edit rights');
  assert.equal(canViewInvoicingCatalog({ uid: 'fin-2', activeRole: 'Finance' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'fin-2', activeRole: 'Finance' as any }), false, 'Finance activeRole must NOT have manage/edit rights');
  assert.equal(canManageInvoicingCatalog({ uid: 'fin-3', assignedRoles: ['finance'] as any }), false);
  assert.equal(canViewInvoicingCatalog({ uid: 'dm-1', role: 'debt management' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'dm-1', role: 'debt management' as any }), false, 'Debt Management role must NOT have manage/edit rights');
  assert.equal(canViewInvoicingCatalog({ uid: 'dm-2', activeRole: 'Debt Management' as any }), true);
  assert.equal(canManageInvoicingCatalog({ uid: 'dm-2', activeRole: 'Debt Management' as any }), false, 'Debt Management activeRole must NOT have manage/edit rights');
  assert.equal(canManageInvoicingCatalog({ uid: 'dm-3', assignedRoles: ['debt management'] as any }), false);
  passed++;

  // 7. Non-finance non-admin roles: CANNOT VIEW and CANNOT EDIT
  const blockedRoles = ['franchisee', 'user', 'sales manager', 'account manager', 'customer success', 'operations'];
  for (const role of blockedRoles) {
    assert.equal(canViewInvoicingCatalog({ uid: `test-${role}`, role: role as any }), false, `${role} must not view catalog`);
    assert.equal(canManageInvoicingCatalog({ uid: `test-${role}`, role: role as any }), false, `${role} must not edit catalog`);
  }
  passed++;

  // 8. SuperAdmin who explicitly switched activeRole to 'franchisee' or 'user' is blocked
  assert.equal(
    canViewInvoicingCatalog(
      { uid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2', activeRole: 'franchisee' as any, assignedRoles: ['superadmin'] as any },
      true
    ),
    false
  );
  assert.equal(
    canManageInvoicingCatalog(
      { uid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2', activeRole: 'user' as any, assignedRoles: ['superadmin'] as any },
      true
    ),
    false
  );
  passed++;

  console.log(`All ${passed} lead-permissions-catalog test suites passed cleanly!`);
}

runTests();
