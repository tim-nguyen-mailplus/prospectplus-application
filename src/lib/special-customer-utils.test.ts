import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSpecialCustomerInfo,
  isEligibleForCustomerInvoicingList,
  isEligibleOrNpCustomerForInvoicing,
  isLinkedSecureCashEndCustomer,
  isLinkedNeoPostEndCustomer,
  resolvePartnerProgramBucket,
  isPartnerProgramAccount,
} from './special-customer-utils';
import { isPartnerQuoteRestrictedForUser } from './lead-permissions';
import { isExcludedCommissionCustomer } from './sales-commission-helper';

describe('special-customer-utils Secure Cash invoicing eligibility', () => {
  it('excludes Secure Cash End Customer when linkedSpecialAccountName has SC - prefix', () => {
    const endCustomer = {
      id: '1544593',
      companyName: 'Kaisercraft Australia Pty Ltd - Stafford',
      linkedSpecialAccountId: '2001545',
      linkedSpecialAccountName: 'SC - Kaisercraft Australia Pty Ltd - Stafford',
    };

    const info = resolveSpecialCustomerInfo(endCustomer);
    assert.equal(info.isSpecial, true);
    assert.equal(info.type, 'Secure Cash');
    assert.equal(info.role, 'End Customer');
    assert.equal(isEligibleForCustomerInvoicingList(endCustomer), false);
    assert.equal(isEligibleOrNpCustomerForInvoicing(endCustomer), false);
  });

  it('excludes Secure Cash End Customer via linkedSpecialAccountId lookup even without linkedSpecialAccountName', () => {
    const parentCompany = {
      id: '2001545',
      companyName: 'SC - Kaisercraft Australia Pty Ltd - Stafford',
    };
    const endCustomer = {
      id: '1544593',
      companyName: 'Kaisercraft Australia Pty Ltd - Stafford',
      linkedSpecialAccountId: '2001545',
    };

    const lookup = new Map<string, any>([
      ['2001545', parentCompany],
      ['1544593', endCustomer],
    ]);

    assert.equal(isLinkedSecureCashEndCustomer(endCustomer, lookup), true);
    assert.equal(isEligibleForCustomerInvoicingList(endCustomer, lookup), false);
    assert.equal(isEligibleOrNpCustomerForInvoicing(endCustomer, lookup), false);

    // Parent company remains eligible
    assert.equal(isLinkedSecureCashEndCustomer(parentCompany, lookup), false);
    assert.equal(isEligibleForCustomerInvoicingList(parentCompany, lookup), true);
    assert.equal(isEligibleOrNpCustomerForInvoicing(parentCompany, lookup), true);
  });

  it('detects Secure Cash via customerSource, campaign, and leadBucket', () => {
    const endByCustomerSource = {
      id: '101',
      companyName: 'Branch A',
      customerSource: 'Secure Cash',
    };
    assert.equal(isEligibleForCustomerInvoicingList(endByCustomerSource), false);

    const endByCampaign = {
      id: '102',
      companyName: 'Branch B',
      campaignName: 'Secure Cash',
    };
    assert.equal(isEligibleForCustomerInvoicingList(endByCampaign), false);

    const endByLeadBucket = {
      id: '103',
      companyName: 'Branch C',
      leadBucket: 'secure_cash',
    };
    assert.equal(isEligibleForCustomerInvoicingList(endByLeadBucket), false);
  });

  it('does not exclude standard customers with no Secure Cash markers', () => {
    const standard = {
      id: '999',
      companyName: 'Acme Logistics Pty Ltd',
      bucket: 'outbound',
    };
    const lookup = new Map<string, any>([['999', standard]]);
    assert.equal(isEligibleForCustomerInvoicingList(standard, lookup), true);
    assert.equal(isEligibleOrNpCustomerForInvoicing(standard, lookup), true);
  });
});

describe('partner program buckets, AM quote restrictions, and Dashback commission exclusion', () => {
  it('resolves partner program buckets for all 4 programs (main and end-customer)', () => {
    assert.equal(resolvePartnerProgramBucket({ bucket: 'secure_cash' }), 'secure_cash');
    assert.equal(resolvePartnerProgramBucket({ bucket: 'neopost' }), 'neopost');
    assert.equal(resolvePartnerProgramBucket({ bucket: 'iron_mountain' }), 'iron_mountain');
    assert.equal(resolvePartnerProgramBucket({ bucket: 'dashback' }), 'dashback');

    assert.equal(
      isPartnerProgramAccount({
        companyName: 'SC - Acme Dental',
        specialCustomerType: 'Secure Cash',
        specialBillingRole: 'Parent Company',
      }),
      true
    );
    assert.equal(
      isPartnerProgramAccount({
        companyName: 'Acme Dental',
        linkedSpecialAccountId: '2001545',
        bucket: 'secure_cash',
        specialBillingRole: 'End Customer',
      }),
      true
    );
    assert.equal(isPartnerProgramAccount({ companyName: 'Regular Co', bucket: 'account_manager' }), false);
  });

  it('restricts Account Managers from quoting both main and end-customer partner accounts while allowing Admins', () => {
    const amUser = { uid: 'am1', email: 'am@mailplus.com.au', activeRole: 'Account Manager', assignedRoles: ['Account Manager'] } as any;
    const adminUser = { uid: 'adm1', email: 'admin@mailplus.com.au', activeRole: 'Admin', assignedRoles: ['Admin'] } as any;

    const mainPartner = { id: 'p1', companyName: 'SC - Partner Co', bucket: 'secure_cash', specialBillingRole: 'Parent Company' };
    const endPartner = { id: 'e1', companyName: 'Partner Co', bucket: 'secure_cash', linkedSpecialAccountId: 'p1', specialBillingRole: 'End Customer' };
    const bauCompany = { id: 'b1', companyName: 'Standard Co', bucket: 'account_manager' };

    assert.equal(isPartnerQuoteRestrictedForUser(mainPartner, amUser, false), true);
    assert.equal(isPartnerQuoteRestrictedForUser(endPartner, amUser, false), true);
    assert.equal(isPartnerQuoteRestrictedForUser(bauCompany, amUser, false), false);

    assert.equal(isPartnerQuoteRestrictedForUser(mainPartner, adminUser, false), false);
    assert.equal(isPartnerQuoteRestrictedForUser(endPartner, amUser, true), false);
  });

  it('ignores literal "null" or "undefined" strings in linkedSpecialAccountId and specialCustomerGroupId', () => {
    const amUser = { uid: 'am1', email: 'am@mailplus.com.au', activeRole: 'Account Managers', assignedRoles: ['Account Managers'] } as any;
    const bauWithNullString = {
      id: '2055204',
      companyName: 'No Loose Ends',
      accountType: 'BAU',
      bucket: 'account_manager',
      specialCustomerType: '',
      specialBillingRole: 'End Customer',
      linkedSpecialAccountId: 'null',
      specialCustomerGroupId: 'undefined',
    };

    assert.equal(isPartnerProgramAccount(bauWithNullString), false);
    assert.equal(isPartnerQuoteRestrictedForUser(bauWithNullString, amUser, false), false);
    assert.equal(isExcludedCommissionCustomer(bauWithNullString), false);
  });

  it('excludes Dashback accounts from Sales Commission', () => {
    assert.equal(isExcludedCommissionCustomer({ bucket: 'dashback', companyName: 'Hotel X' }), true);
    assert.equal(isExcludedCommissionCustomer({ specialCustomerType: 'Dashback', companyName: 'Hotel X' }), true);
    assert.equal(isExcludedCommissionCustomer({ companyName: 'Dashback - Hilton' }), true);
    assert.equal(isExcludedCommissionCustomer({ bucket: 'account_manager', companyName: 'Regular Co' }), false);
  });
});

describe('special-customer-utils NeoPost (NP) invoicing eligibility', () => {
  it('excludes NeoPost MailPlus account when linkedSpecialAccountName has NP - prefix', () => {
    const mailPlusAccount = {
      id: '3001',
      companyName: 'Acme Dental Pty Ltd',
      linkedSpecialAccountId: '4001',
      linkedSpecialAccountName: 'NP - Acme Dental Pty Ltd',
    };

    assert.equal(isEligibleForCustomerInvoicingList(mailPlusAccount), false);
    assert.equal(isEligibleOrNpCustomerForInvoicing(mailPlusAccount), false);
  });

  it('excludes NeoPost MailPlus account via linkedSpecialAccountId lookup even without linkedSpecialAccountName', () => {
    const npParent = {
      id: '4001',
      companyName: 'NP - Acme Dental Pty Ltd',
    };
    const mailPlusAccount = {
      id: '3001',
      companyName: 'Acme Dental Pty Ltd',
      linkedSpecialAccountId: '4001',
    };

    const lookup = new Map<string, any>([
      ['4001', npParent],
      ['3001', mailPlusAccount],
    ]);

    assert.equal(isLinkedNeoPostEndCustomer(mailPlusAccount, lookup), true);
    assert.equal(isEligibleForCustomerInvoicingList(mailPlusAccount, lookup), false);
    assert.equal(isEligibleOrNpCustomerForInvoicing(mailPlusAccount, lookup), false);

    // NP - parent remains excluded from standard list, but allowed in isEligibleOrNpCustomerForInvoicing
    assert.equal(isEligibleForCustomerInvoicingList(npParent, lookup), false);
    assert.equal(isEligibleOrNpCustomerForInvoicing(npParent, lookup), true);
  });

  it('excludes NeoPost MailPlus account identified by specialCustomerType or bucket', () => {
    const byType = {
      id: '3002',
      companyName: 'Beta Legal',
      specialCustomerType: 'NeoPost',
      specialBillingRole: 'End Customer',
    };
    const byBucket = {
      id: '3003',
      companyName: 'Gamma Health',
      bucket: 'neopost',
    };

    assert.equal(isEligibleForCustomerInvoicingList(byType), false);
    assert.equal(isEligibleOrNpCustomerForInvoicing(byType), false);
    assert.equal(isEligibleForCustomerInvoicingList(byBucket), false);
    assert.equal(isEligibleOrNpCustomerForInvoicing(byBucket), false);
  });
});
