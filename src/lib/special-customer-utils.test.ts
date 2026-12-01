import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSpecialCustomerInfo,
  isEligibleForCustomerInvoicingList,
  isEligibleOrNpCustomerForInvoicing,
  isLinkedSecureCashEndCustomer,
} from './special-customer-utils';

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
