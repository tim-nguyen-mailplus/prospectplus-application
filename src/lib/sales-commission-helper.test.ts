import assert from 'node:assert/strict';
import {
  buildCommissionCsv,
  buildSalesCommissionRecord,
  isNonCommissionScf,
  isProspectPlusSignup,
  isSignedCommissionCompany,
  resolveSignupAccountManager,
  summarizeCommissionRecords,
} from '@/lib/sales-commission-helper';

function runTests() {
  // 1. Signed status check + SC/IM/NeoPost exclusions
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed' }), true);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Won' }), true);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Lost' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Cancelled' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', accountType: 'Secure Cash' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', linkedSpecialAccountId: 'sc-parent-1' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', companyName: 'SC - Acme Pty Ltd' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', companyName: 'Iron Mountain - Sydney' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', bucket: 'iron_mountain' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', accountType: 'NeoPost' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', companyName: 'NeoPost - Melbourne' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', bucket: 'lpo_network' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', originalBucket: 'lpo_plus' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', companyName: 'LPO - Blacktown City Council' }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', isLpoLead: true }), false);
  assert.equal(isSignedCommissionCompany({ customerStatus: 'Signed', companyName: 'I-Med Radiology - Parent' }), false);

  assert.equal(isProspectPlusSignup({ customerStatus: 'Signed' }, null), false);
  assert.equal(isProspectPlusSignup({ customerStatus: 'Signed', scfAcceptedAt: '2026-10-01T00:00:00.000Z' }, null), true);
  assert.equal(isProspectPlusSignup({ customerStatus: 'Signed' }, { createdByName: 'Lee Russell' }), true);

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
    { accountManagerAssigned: 'Kerina Helliwell' },
    null,
    [
      { invoiceType: 'Service', isPaid: true, subtotalExGst: 373.75, invoiceDate: '2026-12-05' },
      { invoiceType: 'MP Products', isPaid: false, subtotalExGst: 120, invoiceDate: '2026-12-06' },
      { invoiceType: 'Service', isPaid: true, subtotalExGst: 200, invoiceDate: '2026-11-01' }, // before signup -> ignored
      { invoiceType: 'Service', isPaid: false, isVoid: true, subtotalExGst: 500, invoiceDate: '2026-12-07' }, // void -> ignored
    ]
  );

  assert.equal(rec.signedMonth, '2026-12');
  assert.equal(rec.hasAmDiscrepancy, false);
  assert.equal(rec.serviceCount, 2);
  // 15 * 5 * 4.33 + 49 = 324.75 + 49 = 373.75
  assert.equal(rec.mrr, 373.75);
  assert.equal(rec.invoiceSummary.totalInvoices, 2);
  assert.equal(rec.invoiceSummary.paidInvoices, 1);
  assert.equal(rec.invoiceSummary.unpaidInvoices, 1);
  assert.equal(rec.invoiceSummary.serviceInvoices, 1);
  assert.equal(rec.invoiceSummary.mpProductInvoices, 1);
  assert.equal(rec.invoiceSummary.eligibleInvoiceCount, 2);
  assert.equal(rec.invoiceSummary.commissionEligible, true);
  assert.equal(rec.invoiceSummary.commissionTiming, 'start_month');
  assert.equal(rec.invoiceSummary.commissionPayoutMonth, '2026-12');
  assert.equal(rec.invoiceSummary.mrrMatchStatus, 'matched');

  // 4b. Service started Sept 2026, no invoice in Sept, invoice in Oct -> carryover to Oct (next_month)
  const carryoverRec = buildSalesCommissionRecord(
    '2056370',
    {
      entityId: '71233328',
      companyName: 'Carryover Co',
      customerStatus: 'Signed',
      signedDate: '2026-09-25T00:00:00.000Z',
      accountManagerAssigned: 'Lee Russell',
      services: [{ name: 'Daily Mail Pickup', rate: 15, frequency: ['Mon'], startDate: '2026-09-28' }],
    },
    null,
    null,
    [{ invoiceType: 'Service', isPaid: true, subtotalExGst: 64.95, invoiceDate: '2026-10-05' }]
  );
  assert.equal(carryoverRec.serviceStartMonth, '2026-09');
  assert.equal(carryoverRec.invoiceSummary.commissionTiming, 'next_month');
  assert.equal(carryoverRec.invoiceSummary.commissionPayoutMonth, '2026-10');
  assert.equal(carryoverRec.invoiceSummary.commissionEligible, true);

  // 4c. Invoice 2+ months after service start -> not commission eligible
  const lateInvRec = buildSalesCommissionRecord(
    '2056369',
    {
      entityId: '71233327',
      companyName: 'Late Invoice Co',
      customerStatus: 'Signed',
      signedDate: '2026-09-10T00:00:00.000Z',
      accountManagerAssigned: 'Lee Russell',
      services: [{ name: 'Daily Mail Pickup', rate: 15, frequency: ['Mon'], startDate: '2026-09-15' }],
    },
    null,
    null,
    [{ invoiceType: 'Service', isPaid: true, subtotalExGst: 64.95, invoiceDate: '2026-11-15' }]
  );
  assert.equal(lateInvRec.invoiceSummary.totalInvoices, 1);
  assert.equal(lateInvRec.invoiceSummary.eligibleInvoiceCount, 0);
  assert.equal(lateInvRec.invoiceSummary.commissionTiming, 'delayed_invoice');
  assert.equal(lateInvRec.invoiceSummary.firstInvoiceMonth, '2026-11');
  assert.equal(lateInvRec.invoiceSummary.monthsAfterServiceStart, 2);
  assert.equal(lateInvRec.invoiceSummary.commissionPayoutMonth, '2026-11');
  assert.equal(lateInvRec.invoiceSummary.commissionEligible, false);
  assert.equal(lateInvRec.invoiceSummary.invoicedMonthsCount, 1);
  assert.equal(lateInvRec.invoiceSummary.commissionQualification, 'building_1_2m');

  // 4d. 3 distinct invoiced months -> qualified_3m
  const qual3mRec = buildSalesCommissionRecord(
    '2056371',
    {
      entityId: '71233329',
      companyName: 'Three Month Co',
      customerStatus: 'Signed',
      signedDate: '2026-09-01T00:00:00.000Z',
      accountManagerAssigned: 'Kerina Helliwell',
      services: [{ name: 'Daily Mail Pickup', rate: 15, frequency: ['Mon'], startDate: '2026-09-01' }],
    },
    null,
    null,
    [
      { invoiceType: 'Service', isPaid: true, subtotalExGst: 64.95, invoiceDate: '2026-09-28' },
      { invoiceType: 'Service', isPaid: true, subtotalExGst: 64.95, invoiceDate: '2026-10-28' },
      { invoiceType: 'Service', isPaid: true, subtotalExGst: 64.95, invoiceDate: '2026-11-28' },
    ]
  );
  assert.equal(qual3mRec.invoiceSummary.invoicedMonthsCount, 3);
  assert.equal(qual3mRec.invoiceSummary.commissionQualification, 'qualified_3m');

  assert.equal(isNonCommissionScf({ createdByName: 'Sarah Hart', isResell: true }), true);
  assert.equal(isNonCommissionScf({ mode: 'Service Change', createdByName: 'Lee Russell' }), true);
  assert.equal(isNonCommissionScf({ isChangeOfEntity: true, createdByName: 'Lee Russell' }), true);
  assert.equal(isNonCommissionScf({ createdByName: 'Lee Russell', isResell: true }), false);

  // 5. Quote Sent By & Resell attribution
  const resellRec = buildSalesCommissionRecord(
    '2099999',
    {
      entityId: '71299999',
      companyName: 'Resell Co',
      customerStatus: 'Signed',
      accountManagerAssigned: 'Kerina Helliwell',
      services: [{ name: 'Daily Mail Pickup', rate: 20, frequency: ['Mon', 'Wed', 'Fri'] }],
    },
    null,
    {
      createdByName: 'Lee Russell',
      isResell: true,
      processCommission: true,
      sentAt: '2026-12-06T09:30:00.000Z',
      acceptedAt: '2026-12-08T05:00:00.000Z',
    }
  );
  assert.equal(resellRec.eventType, 'resell');
  assert.equal(resellRec.signedUpAccountManager, 'Lee Russell');
  assert.equal(resellRec.quoteSentDate, '2026-12-06T09:30:00.000Z');
  assert.equal(resellRec.quoteSentBy, 'Lee Russell');
  assert.equal(resellRec.resellBy, 'Lee Russell');
  assert.equal(resellRec.hasAmDiscrepancy, true);

  // 6. Summary & CSV
  const summary = summarizeCommissionRecords([rec, resellRec]);
  assert.equal(summary.totalCustomers, 2);
  assert.equal(summary.totalResells, 1);
  assert.equal(summary.byAccountManager.length, 2);

  const csv = buildCommissionCsv([rec, resellRec]);
  assert.ok(csv.includes('Blood Toyota'));
  assert.ok(csv.includes('Resell'));
  assert.ok(csv.includes('373.75'));

  // 7. Signup email sender aligns both Current AM and Signed Up (overrides auto-snapshotted AM)
  const emailAttributed = resolveSignupAccountManager(
    {
      signedUpAccountManager: 'Lee Russell',
      accountManagerAssigned: "Michael O'Halloran",
      salesRepAssigned: 'Lee Russell',
    },
    null,
    null,
    "Michael O'Halloran"
  );
  assert.equal(emailAttributed.signedUpAccountManager, "Michael O'Halloran");
  assert.equal(emailAttributed.currentAccountManager, "Michael O'Halloran");
  assert.equal(emailAttributed.hasAmDiscrepancy, false);

  // 8. Explicit manual override (signedUpAccountManagerUpdatedAt) wins over signupEmailSender
  const manualOverride = resolveSignupAccountManager(
    {
      signedUpAccountManager: 'Lee Russell',
      signedUpAccountManagerUpdatedAt: '2026-12-11T00:00:00.000Z',
      accountManagerAssigned: "Michael O'Halloran",
    },
    null,
    null,
    "Michael O'Halloran"
  );
  assert.equal(manualOverride.signedUpAccountManager, 'Lee Russell');
  assert.equal(manualOverride.currentAccountManager, 'Lee Russell');
  assert.equal(manualOverride.isAmLocked, true);

  // 9. Head Office commission attribution excludes customer from AM sales commission
  assert.equal(
    isSignedCommissionCompany({
      customerStatus: 'Signed',
      commissionAttribution: 'head_office',
    }),
    false
  );
  assert.equal(
    isSignedCommissionCompany({
      customerStatus: 'Signed',
      commissionAttribution: 'am_signed',
    }),
    true
  );

  console.log('All sales-commission-helper tests passed!');
}

runTests();
