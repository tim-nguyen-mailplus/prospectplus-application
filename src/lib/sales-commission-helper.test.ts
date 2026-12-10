import assert from 'node:assert/strict';
import {
  buildCommissionCsv,
  buildSalesCommissionRecord,
  isSignedCommissionCompany,
  resolveSignupAccountManager,
  summarizeCommissionRecords,
} from '@/lib/sales-commission-helper';

function runTests() {
  // 1. Signed status check
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed' }), true);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Won' }), true);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Lost' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Cancelled' }), false);

  // 2. Discrepancy detection when company AM differs from lead/salesRep AM
  const disc = resolveSignupAccountManager(
    {
      accountManagerAssigned: 'Kerina Helliwell',
      salesRepAssigned: 'Lee Russell',
    },
    { accountManagerAssigned: 'Lee Russell' }
  );
  assert.equal(disc.signedUpAccountManager, 'Lee Russell');
  assert.equal(disc.currentAccountManager, 'Kerina Helliwell');
  assert.equal(disc.hasAmDiscrepancy, true);
  assert.equal(disc.isAmLocked, false);

  // 3. Locked signedUpAccountManager overrides discrepancy
  const locked = resolveSignupAccountManager(
    {
      signedUpAccountManager: 'Lee Russell',
      accountManagerAssigned: 'Kerina Helliwell',
      salesRepAssigned: 'Lee Russell',
    },
    { accountManagerAssigned: 'Lee Russell' }
  );
  assert.equal(locked.signedUpAccountManager, 'Lee Russell');
  assert.equal(locked.hasAmDiscrepancy, false);
  assert.equal(locked.isAmLocked, true);

  // 4. Build record with services & MRR calculation
  const rec = buildSalesCommissionRecord(
    '2056368',
    {
      entityId: '71233326',
      companyName: 'Blood Toyota',
      franchisee: 'Geelong',
      state: 'VIC',
      customerStatus: 'Signed',
      signedDate: '2026-12-03T10:00:00.000Z',
      accountManagerAssigned: 'Kerina Helliwell',
      salesRepAssigned: 'Kerina Helliwell',
      services: [
        { name: 'Daily Mail Pickup', rate: 15, frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
        { name: 'ShipMate', rate: 49, rateType: 'monthly' },
      ],
    },
    { accountManagerAssigned: 'Kerina Helliwell' }
  );

  assert.equal(rec.signedMonth, '2026-12');
  assert.equal(rec.hasAmDiscrepancy, false);
  assert.equal(rec.serviceCount, 2);
  // 15 * 5 * 4.33 + 49 = 324.75 + 49 = 373.75
  assert.equal(rec.mrr, 373.75);

  // 5. Summary & CSV
  const summary = summarizeCommissionRecords([rec]);
  assert.equal(summary.totalCustomers, 1);
  assert.equal(summary.totalMrr, 373.75);
  assert.equal(summary.byAccountManager[0].accountManager, 'Kerina Helliwell');

  const csv = buildCommissionCsv([rec]);
  assert.ok(csv.includes('Blood Toyota'));
  assert.ok(csv.includes('373.75'));

  console.log('All sales-commission-helper tests passed!');
}

runTests();
