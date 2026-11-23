import assert from 'node:assert/strict';
import { SUPER_ADMIN_UIDS } from '../constants';
import {
  isMarketingSpecialistRole,
  isTargetAdminOrManager,
  canManageUserInSettings,
  canAccessDataManagementTool,
  canAccessMenuAndPageAccess,
  canAccessAmLeaveSettings,
  canAccessAmCalendars,
  canAccessLocationsImport,
  isLeadActionableForUser,
  canReassignLead,
  canChangeBucket,
  isAccountOrSalesManager,
  canEditSignedCustomerAddress,
  canChangeFranchisee,
} from '../lead-permissions';

const ALLEYNA_UID = 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2';

function runTests() {
  let passed = 0;

  // 1. a543AEr3TcaHyj4c1Gh0fJoQ6UB2 is no longer in SUPER_ADMIN_UIDS
  assert.equal(SUPER_ADMIN_UIDS.includes(ALLEYNA_UID), false);
  passed++;

  // 2. Role detection
  const mksProfile = {
    uid: ALLEYNA_UID,
    email: 'aleyna.harnett@mailplus.com.au',
    activeRole: 'Marketing Specialist' as any,
    assignedRoles: ['Marketing Specialist'] as any,
  };
  assert.equal(isMarketingSpecialistRole(mksProfile), true);
  assert.equal(isMarketingSpecialistRole({ uid: 'u-2', activeRole: 'admin' as any }), false);
  passed++;

  // 3. canManageUserInSettings blocks self, admins, and managers, but allows BDRs/Franchisees/etc.
  assert.equal(canManageUserInSettings(mksProfile, mksProfile), false, 'Cannot edit self');
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'adm-1', activeRole: 'admin' as any }),
    false,
    'Cannot edit admin'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'sm-1', activeRole: 'Sales Manager' as any }),
    false,
    'Cannot edit Sales Manager'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'mm-1', assignedRoles: ['Marketing Manager'] as any }),
    false,
    'Cannot edit Marketing Manager'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'am-1', activeRole: 'Account Manager' as any }),
    false,
    'Cannot edit Account Manager'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'fm-1', role: 'Finance Manager' as any }),
    false,
    'Cannot edit Finance Manager'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'oa-1', activeRole: 'Outbound Admin' as any }),
    false,
    'Cannot edit Outbound Admin'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'bdr-1', activeRole: 'user' as any }),
    true,
    'Can edit BDR (user)'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'fr-1', activeRole: 'Franchisee' as any }),
    true,
    'Can edit Franchisee'
  );
  assert.equal(
    canManageUserInSettings(mksProfile, { uid: 'lg-1', activeRole: 'Lead Gen' as any }),
    true,
    'Can edit Lead Gen'
  );

  // Non-Marketing-Specialist admin can manage everyone
  const origAdmin = { uid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2', activeRole: 'admin' as any };
  assert.equal(canManageUserInSettings(origAdmin, { uid: 'sm-1', activeRole: 'Sales Manager' as any }), true);
  assert.equal(isTargetAdminOrManager({ uid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2' }), true);
  passed++;

  // 4. Data Management tool visibility
  assert.equal(canAccessDataManagementTool('daily-report-recipients', mksProfile, false), false);
  assert.equal(canAccessDataManagementTool('bulk-delete-companies', mksProfile, false), false);
  assert.equal(canAccessDataManagementTool('delete-lpo-leads', mksProfile, false), false);
  assert.equal(canAccessDataManagementTool('delete-tickets', mksProfile, false), false);

  assert.equal(canAccessDataManagementTool('lead-tag-manager', mksProfile, false), true);
  assert.equal(canAccessDataManagementTool('bulk-export-leads', mksProfile, false), true);
  assert.equal(canAccessDataManagementTool('bulk-export-companies', mksProfile, false), true);
  assert.equal(canAccessDataManagementTool('delete-by-campaign', mksProfile, false), true);
  assert.equal(canAccessDataManagementTool('bulk-delete-leads', mksProfile, false), true);

  assert.equal(canAccessDataManagementTool('daily-report-recipients', origAdmin, true), true);
  assert.equal(canAccessDataManagementTool('bulk-delete-companies', origAdmin, true), true);
  passed++;

  // 5. Admin config pages blocked for Marketing Specialist even if isSuperAdmin is true
  assert.equal(canAccessMenuAndPageAccess(mksProfile, true), false);
  assert.equal(canAccessAmLeaveSettings(mksProfile, true), false);
  assert.equal(canAccessAmCalendars(mksProfile, true), false);
  assert.equal(canAccessLocationsImport(mksProfile, true), false);
  passed++;

  // 6. Lead Profile admin capabilities enabled for Marketing Specialist
  const sampleLead: any = { id: 'lead-1', bucket: 'outbound', status: 'New' };
  const signedLead: any = { id: 'lead-2', bucket: 'account_manager', status: 'Won', customerStatus: 'Signed' };
  assert.equal(isLeadActionableForUser(sampleLead, mksProfile as any, false), true);
  assert.equal(canReassignLead(mksProfile as any, false), true);
  assert.equal(canChangeBucket(mksProfile as any, false), true);
  assert.equal(isAccountOrSalesManager(mksProfile as any, false), true);
  assert.equal(canEditSignedCustomerAddress(mksProfile as any, false), true);
  assert.equal(canChangeFranchisee(signedLead, mksProfile as any, false), true);
  passed++;

  console.log(`All ${passed} marketing-specialist-permissions test suites passed cleanly!`);
}

runTests();
