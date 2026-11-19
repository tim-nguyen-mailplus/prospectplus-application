import assert from 'node:assert/strict';
import {
  canAccessAccountingAndFinance,
  canAccessFranchiseeCommission,
  canAccessFinancialReporting,
  canAccessDebtManagement,
  canManageDebtAllocations,
  canAccessDebtReporting,
  canAccessCustomerInvoicing,
  canDeleteCustomerInvoice,
  canViewInvoicingCatalog,
  canManageInvoicingCatalog,
  canManageInvoiceTemplatesImport,
  canAccessMenuAndPageAccess,
  canAccessAmLeaveSettings,
  canAccessAmCalendars,
  canAccessLocationsImport,
  canAccessPartnersPages,
  isExcludedAccountingUser,
} from '../lead-permissions';

const RESTRICTED_UID = 'a543AEr3TcaHyj4c1Gh0fJoQ6UB2';

function runTests() {
  let passed = 0;

  // 1. Restricted admin UID is blocked from all finance/invoicing/admin/partner functions even as SuperAdmin + admin role
  const restrictedProfile = {
    uid: RESTRICTED_UID,
    role: 'admin' as any,
    activeRole: 'admin' as any,
    assignedRoles: ['admin', 'superadmin', 'Sales Manager'] as any,
    isSuperAdmin: true,
    superAdmin: true,
  };

  assert.equal(isExcludedAccountingUser(restrictedProfile), true);
  assert.equal(isExcludedAccountingUser(null, RESTRICTED_UID), true);
  assert.equal(canAccessAccountingAndFinance(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessFranchiseeCommission(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessFinancialReporting(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessDebtManagement(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canManageDebtAllocations(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessDebtReporting(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessCustomerInvoicing(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canDeleteCustomerInvoice(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canViewInvoicingCatalog(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canManageInvoicingCatalog(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canManageInvoiceTemplatesImport(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessMenuAndPageAccess(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessAmLeaveSettings(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessAmCalendars(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessLocationsImport(restrictedProfile, true, RESTRICTED_UID), false);
  assert.equal(canAccessPartnersPages(restrictedProfile, RESTRICTED_UID), false);
  passed++;

  // 2. Non-restricted SuperAdmin retains full access
  const superAdminProfile = {
    uid: 'ncyhwLtOG1W7TZ43PkYCcObeCAf2',
    role: 'superadmin' as any,
    activeRole: 'superadmin' as any,
    isSuperAdmin: true,
  };

  assert.equal(isExcludedAccountingUser(superAdminProfile), false);
  assert.equal(canAccessAccountingAndFinance(superAdminProfile, true), true);
  assert.equal(canAccessFranchiseeCommission(superAdminProfile, true), true);
  assert.equal(canAccessFinancialReporting(superAdminProfile, true), true);
  assert.equal(canAccessDebtManagement(superAdminProfile, true), true);
  assert.equal(canManageDebtAllocations(superAdminProfile, true), true);
  assert.equal(canAccessDebtReporting(superAdminProfile, true), true);
  assert.equal(canAccessCustomerInvoicing(superAdminProfile, true), true);
  assert.equal(canDeleteCustomerInvoice(superAdminProfile, true), true);
  assert.equal(canViewInvoicingCatalog(superAdminProfile, true), true);
  assert.equal(canManageInvoicingCatalog(superAdminProfile, true), true);
  assert.equal(canManageInvoiceTemplatesImport(superAdminProfile, true), true);
  assert.equal(canAccessMenuAndPageAccess(superAdminProfile, true), true);
  assert.equal(canAccessAmLeaveSettings(superAdminProfile, true), true);
  assert.equal(canAccessAmCalendars(superAdminProfile, true), true);
  assert.equal(canAccessLocationsImport(superAdminProfile, true), true);
  assert.equal(canAccessPartnersPages(superAdminProfile), true);
  passed++;

  // 3. Regular admin / Sales Manager retains their expected access
  const regularAdmin = { uid: 'adm-1', activeRole: 'admin' as any };
  assert.equal(canAccessMenuAndPageAccess(regularAdmin, false), true);
  assert.equal(canAccessLocationsImport(regularAdmin, false), true);
  assert.equal(canAccessAmCalendars(regularAdmin, false), false);
  assert.equal(canAccessAmLeaveSettings(regularAdmin, false), false);
  assert.equal(canAccessPartnersPages(regularAdmin), true);

  const salesManager = { uid: 'sm-1', activeRole: 'Sales Manager' as any };
  assert.equal(canAccessAmLeaveSettings(salesManager, false), true);
  assert.equal(canAccessAmCalendars(salesManager, false), false);
  assert.equal(canAccessMenuAndPageAccess(salesManager, false), false);

  const operationsUser = { uid: 'ops-1', activeRole: 'Operations' as any };
  assert.equal(canAccessFinancialReporting(operationsUser, false), true);
  passed++;

  console.log(`All ${passed} restricted-admin-permissions test suites passed cleanly!`);
}

runTests();
