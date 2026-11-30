import assert from 'node:assert/strict';
import { canExportForDomain, type ExportDomain } from './lead-permissions';
import type { UserProfile, UserRole } from './types';

function makeUser(role: UserRole, extra?: Partial<UserProfile>): UserProfile {
  return {
    uid: 'user-1',
    email: 'user@mailplus.com.au',
    activeRole: role,
    defaultRole: role,
    assignedRoles: [role],
    ...extra,
  };
}

// 1. finance_invoicing_debt
// Allowed: admin, superadmin, Marketing Manager, Sales Manager, Franchisee, Finance Manager
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('admin')), true);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('super user')), true);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Franchisee')), true);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Finance Manager')), true);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Finanace Manager')), true);
// Denied: Finance, Debt Management, Operations, Account Manager, Customer Service, Marketing Specialist
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Finance')), false);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Debt Management')), false);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Operations')), false);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Account Manager')), false);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Customer Service')), false);
assert.equal(canExportForDomain('finance_invoicing_debt', makeUser('Marketing Specialist')), false);

// 2. sales_leads_reporting
// Allowed: admin, superadmin, Sales Manager, Finance Manager, Marketing Manager
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('admin')), true);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('super user')), true);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Finance Manager')), true);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Marketing Manager')), true);
// Denied: Franchisee, Account Manager, Dialer, Field Sales, Operations
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Franchisee')), false);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Account Manager')), false);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Dialer')), false);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Field Sales')), false);
assert.equal(canExportForDomain('sales_leads_reporting', makeUser('Operations')), false);

// 3. marketing_scans
// Allowed: admin, superadmin, Marketing Manager, Sales Manager, Finance Manager
assert.equal(canExportForDomain('marketing_scans', makeUser('admin')), true);
assert.equal(canExportForDomain('marketing_scans', makeUser('super user')), true);
assert.equal(canExportForDomain('marketing_scans', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('marketing_scans', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('marketing_scans', makeUser('Finance Manager')), true);
assert.equal(canExportForDomain('marketing_scans', makeUser('Finanace Manager')), true);
// Denied: Marketing Specialist, Franchisee
assert.equal(canExportForDomain('marketing_scans', makeUser('Marketing Specialist')), false);
assert.equal(canExportForDomain('marketing_scans', makeUser('Franchisee')), false);

// 4. tickets
// Allowed: admin, superadmin, Marketing Manager, Sales Manager, Finance Manager, Customer Service
assert.equal(canExportForDomain('tickets', makeUser('admin')), true);
assert.equal(canExportForDomain('tickets', makeUser('super user')), true);
assert.equal(canExportForDomain('tickets', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('tickets', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('tickets', makeUser('Finance Manager')), true);
assert.equal(canExportForDomain('tickets', makeUser('Customer Service')), true);
// Denied: Customer Success, Operations, Franchisee
assert.equal(canExportForDomain('tickets', makeUser('Customer Success')), false);
assert.equal(canExportForDomain('tickets', makeUser('Operations')), false);
assert.equal(canExportForDomain('tickets', makeUser('Franchisee')), false);

// 5. franchisee_operations_directory
// Allowed: admin, superadmin, Marketing Manager, Sales Manager, Finance Manager, Operations
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('admin')), true);
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('super user')), true);
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('Finance Manager')), true);
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('Operations')), true);
// Denied: Franchisee, Customer Service
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('Franchisee')), false);
assert.equal(canExportForDomain('franchisee_operations_directory', makeUser('Customer Service')), false);

// 6. admin_users_login_report
// Allowed: superadmin, admin, and managers
assert.equal(canExportForDomain('admin_users_login_report', makeUser('super user')), true);
assert.equal(canExportForDomain('admin_users_login_report', makeUser('admin')), true);
assert.equal(canExportForDomain('admin_users_login_report', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('admin_users_login_report', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('admin_users_login_report', makeUser('Finance Manager')), true);
assert.equal(canExportForDomain('admin_users_login_report', makeUser('Finanace Manager')), true);
// Denied: Operations, Franchisee
assert.equal(canExportForDomain('admin_users_login_report', makeUser('Operations')), false);
assert.equal(canExportForDomain('admin_users_login_report', makeUser('Franchisee')), false);

// 7. run_schedules
// Allowed: superadmin, admin, managers, Operations
assert.equal(canExportForDomain('run_schedules', makeUser('super user')), true);
assert.equal(canExportForDomain('run_schedules', makeUser('admin')), true);
assert.equal(canExportForDomain('run_schedules', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('run_schedules', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('run_schedules', makeUser('Finance Manager')), true);
assert.equal(canExportForDomain('run_schedules', makeUser('Operations')), true);
// Denied: Franchisee
assert.equal(canExportForDomain('run_schedules', makeUser('Franchisee')), false);

// 8. tasks
// Allowed: superadmin, admin, managers
assert.equal(canExportForDomain('tasks', makeUser('super user')), true);
assert.equal(canExportForDomain('tasks', makeUser('admin')), true);
assert.equal(canExportForDomain('tasks', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('tasks', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('tasks', makeUser('Finance Manager')), true);
// Denied: Operations, Account Manager
assert.equal(canExportForDomain('tasks', makeUser('Operations')), false);
assert.equal(canExportForDomain('tasks', makeUser('Account Manager')), false);

// 9. account_management_customer_success
// Allowed: admin, superadmin, Marketing Manager, Sales Manager, Finance Manager
assert.equal(canExportForDomain('account_management_customer_success', makeUser('admin')), true);
assert.equal(canExportForDomain('account_management_customer_success', makeUser('super user')), true);
assert.equal(canExportForDomain('account_management_customer_success', makeUser('Marketing Manager')), true);
assert.equal(canExportForDomain('account_management_customer_success', makeUser('Sales Manager')), true);
assert.equal(canExportForDomain('account_management_customer_success', makeUser('Finance Manager')), true);
// Denied: Account Manager, Customer Success, Customer Service, Franchisee
assert.equal(canExportForDomain('account_management_customer_success', makeUser('Account Manager')), false);
assert.equal(canExportForDomain('account_management_customer_success', makeUser('Customer Success')), false);
assert.equal(canExportForDomain('account_management_customer_success', makeUser('Customer Service')), false);
assert.equal(canExportForDomain('account_management_customer_success', makeUser('Franchisee')), false);

// Role switching enforcement: even if isSuperAdmin=true, switching activeRole to a restricted role is respected
const switchedSuperAdmin = makeUser('Finance');
assert.equal(canExportForDomain('finance_invoicing_debt', switchedSuperAdmin, true), false);

// Null user without superadmin is always denied
const allDomains: ExportDomain[] = [
  'finance_invoicing_debt',
  'sales_leads_reporting',
  'marketing_scans',
  'tickets',
  'franchisee_operations_directory',
  'admin_users_login_report',
  'run_schedules',
  'tasks',
  'account_management_customer_success',
];
for (const d of allDomains) {
  assert.equal(canExportForDomain(d, null, false), false);
}

// 10. Manager-granted ongoing export access (`grantedExportDomains`)
const grantedUser = makeUser('Customer Success', {
  grantedExportDomains: ['account_management_customer_success'],
});
assert.equal(canExportForDomain('account_management_customer_success', grantedUser), true);
assert.equal(canExportForDomain('sales_leads_reporting', grantedUser), false);
assert.equal(canExportForDomain('finance_invoicing_debt', grantedUser), false);

console.log('✅ All export permission domain matrix tests passed!');
