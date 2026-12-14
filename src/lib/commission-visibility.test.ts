import assert from 'node:assert/strict';
import { resolveViewerCommissionFranchiseeIds } from '@/lib/commission-server';
import {
  filterInvoicesByOwnershipPeriod,
  resolveBillOwnershipAttribution,
  type FranchiseeOwnershipRecord,
} from '@/lib/invoice-visibility';
import type { UserProfile } from '@/lib/types';

function runTests() {
  let passed = 0;

  const alexandria: FranchiseeOwnershipRecord = {
    id: '2086652',
    internalId: '2086652',
    name: 'Alexandria',
    currentOwnerUserId: 'shannon-uid',
    currentOwnerStartDate: '2026-12-01',
    ownershipHistory: [
      {
        userId: 'tanvi-uid',
        ownerName: 'Tanvi',
        personalEmail: 'waterloo@mailplus.com.au',
        sharedEmail: 'alexandria@mailplus.com.au',
        startDate: '2024-01-01',
        endDate: '2026-12-01',
      },
      {
        userId: 'shannon-uid',
        ownerName: 'Shannon',
        sharedEmail: 'alexandria@mailplus.com.au',
        startDate: '2026-12-01',
      },
    ],
  };

  const tanviProfile: Partial<UserProfile> = {
    uid: 'tanvi-uid',
    email: 'waterloo@mailplus.com.au',
    activeRole: 'Franchisee',
    historicalFranchiseeIds: ['1818654', '1645493', '2086652'],
  };

  const shannonProfile: Partial<UserProfile> = {
    uid: 'shannon-uid',
    email: 'alexandria@mailplus.com.au',
    activeRole: 'Franchisee',
    franchisee: 'Alexandria',
    franchiseeId: '2086652',
    linkedFranchiseeIds: ['2086652'],
  };

  const hoProfile: Partial<UserProfile> = {
    uid: 'ho-uid',
    email: 'finance@mailplus.com.au',
    activeRole: 'Finance Manager',
  };

  // 1. Scope resolution
  const tanviScope = resolveViewerCommissionFranchiseeIds(tanviProfile);
  assert.equal(tanviScope.restricted, true);
  assert.deepEqual(tanviScope.allowedIds.sort(), ['1645493', '1818654', '2086652']);

  const shannonScope = resolveViewerCommissionFranchiseeIds(shannonProfile);
  assert.equal(shannonScope.restricted, true);
  assert.deepEqual(shannonScope.allowedIds, ['2086652']);

  const hoScope = resolveViewerCommissionFranchiseeIds(hoProfile);
  assert.equal(hoScope.restricted, false);
  passed++;

  // 2. Commission bills filtering across merged Waterloo + Alexandria
  const bills = [
    { id: 'BILL-WAT-NOV', franchiseeId: '1818654', franchiseeName: 'Alexandria', invoiceDate: '2026-11-15', billDate: '2026-11-30' },
    { id: 'BILL-OLD-OCT', franchiseeId: '1645493', franchiseeName: 'Alexandria', invoiceDate: '2026-10-20', billDate: '2026-10-31' },
    { id: 'BILL-ALX-NOV', franchiseeId: '2086652', franchiseeName: 'Alexandria', invoiceDate: '2026-11-28', billDate: '2026-11-30' },
    { id: 'BILL-ALX-DEC', franchiseeId: '2086652', franchiseeName: 'Alexandria', invoiceDate: '2026-12-05', billDate: '2026-12-05' },
  ];

  const tanviBills = filterInvoicesByOwnershipPeriod(bills, tanviProfile, [alexandria]);
  assert.deepEqual(
    tanviBills.map((b) => b.id),
    ['BILL-WAT-NOV', 'BILL-OLD-OCT', 'BILL-ALX-NOV']
  );

  const shannonBills = filterInvoicesByOwnershipPeriod(
    bills.filter((b) => shannonScope.allowedIds.includes(b.franchiseeId)),
    shannonProfile,
    [alexandria]
  );
  assert.deepEqual(
    shannonBills.map((b) => b.id),
    ['BILL-ALX-DEC']
  );

  const hoBills = filterInvoicesByOwnershipPeriod(bills, hoProfile, [alexandria]);
  assert.equal(hoBills.length, 4);
  passed++;

  // 3. Bill import ownership attribution when company moved to new owner (Alexandria 2086652)
  const movedCompany = {
    franchisee: 'Alexandria',
    franchisee_id: '2086652',
  };

  // 3a. CSV has "Old Alexandria" + Vendor ID 1818654
  const attrWithOldId = resolveBillOwnershipAttribution({
    franchisees: [alexandria],
    billFranchiseeName: 'Old Alexandria',
    billFranchiseeId: '1818654',
    companyData: movedCompany,
    invoiceOrBillDate: '2026-11-20',
  });
  assert.equal(attrWithOldId.franchiseeId, '1818654');
  assert.equal(attrWithOldId.franchiseeName, 'Old Alexandria');
  assert.equal(attrWithOldId.ownerUserId, 'tanvi-uid');
  assert.equal(attrWithOldId.isHistoricalOwner, true);

  // 3b. CSV has "Old Alexandria" without Vendor ID -> does NOT inherit Shannon's 2086652 owner
  const attrOldNameOnly = resolveBillOwnershipAttribution({
    franchisees: [alexandria],
    billFranchiseeName: 'Old Alexandria',
    companyData: movedCompany,
    invoiceOrBillDate: '2026-11-20',
  });
  assert.equal(attrOldNameOnly.franchiseeName, 'Old Alexandria');
  assert.equal(attrOldNameOnly.ownerUserId, 'tanvi-uid');
  assert.equal(attrOldNameOnly.isHistoricalOwner, true);

  // 3c. Pre-takeover invoice dated 2026-11-25 even if bill says "Alexandria" -> Tanvi
  const attrPreTakeoverDate = resolveBillOwnershipAttribution({
    franchisees: [alexandria],
    billFranchiseeName: 'Alexandria',
    companyData: movedCompany,
    invoiceOrBillDate: '2026-11-25',
  });
  assert.equal(attrPreTakeoverDate.ownerUserId, 'tanvi-uid');
  assert.equal(attrPreTakeoverDate.isHistoricalOwner, true);

  // 3d. Post-takeover invoice dated 2026-12-05 -> Shannon (2086652)
  const attrPostTakeoverDate = resolveBillOwnershipAttribution({
    franchisees: [alexandria],
    billFranchiseeName: 'Alexandria',
    companyData: movedCompany,
    invoiceOrBillDate: '2026-12-05',
  });
  assert.equal(attrPostTakeoverDate.franchiseeId, '2086652');
  assert.equal(attrPostTakeoverDate.ownerUserId, 'shannon-uid');
  assert.equal(attrPostTakeoverDate.isHistoricalOwner, false);
  passed++;

  console.log(`All ${passed} commission-visibility test groups passed.`);
}

runTests();
