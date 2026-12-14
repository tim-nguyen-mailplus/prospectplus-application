import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateWeeklyEnquiryMetrics,
  calculateWorkingDaysBetween,
  deriveAveInvValueExFuelGst,
  deriveSurchargeBilledEst,
  estimateMonthlyConcessionDollars,
  evaluateStraightToSarah,
  formatMultiCustomerLabel,
  formatOwnerWithUserName,
  getEnquiryOwnerUserName,
  getEscalationChainLabel,
  getStatusMetadata,
  isDualTeamEnquiry,
  isEligibleForThreeDayReminder,
  isOpenEnquiry,
  isWaitingOnCustomer,
  isWaitingOnFranchisee,
  resolveMultiCustomerInfo,
} from './accounts-enquiry-helper';
import { AccountsEnquiry } from './accounts-enquiry-types';
import { canDeleteAccountsEnquiry } from './lead-permissions';

test('evaluateStraightToSarah triggers on $500+ monthly spend and explicit reasons', () => {
  const lowSpend = evaluateStraightToSarah({
    monthlySpend: 499.99,
    enquiryType: 'fuel_surcharge',
    explicitReasons: [],
  });
  assert.equal(lowSpend.isStraightToSarah, false);
  assert.equal(lowSpend.isHighValue500Plus, false);
  assert.deepEqual(lowSpend.reasons, []);

  const highSpend = evaluateStraightToSarah({
    monthlySpend: 500,
    enquiryType: 'fuel_surcharge',
    explicitReasons: [],
  });
  assert.equal(highSpend.isStraightToSarah, true);
  assert.equal(highSpend.isHighValue500Plus, true);
  assert.ok(highSpend.reasons.includes('high_value_500_plus'));

  const competitor = evaluateStraightToSarah({
    monthlySpend: 150,
    enquiryType: 'fuel_surcharge',
    explicitReasons: ['competitor'],
  });
  assert.equal(competitor.isStraightToSarah, true);
  assert.deepEqual(competitor.reasons, ['competitor']);
});

test('getStatusMetadata returns expected owner and colour codes', () => {
  assert.equal(getStatusMetadata('resolved_full_rate').colorCode, 'green');
  assert.equal(getStatusMetadata('resolved_full_rate').owner, 'Accounts');

  assert.equal(getStatusMetadata('offer_applied').colorCode, 'teal');
  assert.equal(getStatusMetadata('saved').colorCode, 'green');
  assert.equal(getStatusMetadata('saved_service_change').colorCode, 'blue');
  assert.equal(getStatusMetadata('service_change_completed').colorCode, 'indigo');
  assert.equal(getStatusMetadata('logged_not_actioned').colorCode, 'slate');

  assert.equal(getStatusMetadata('sarah_cancellation_risk').colorCode, 'red');
  assert.equal(getStatusMetadata('sarah_cancellation_risk').owner, 'Sarah');
  assert.equal(getStatusMetadata('cancelled').colorCode, 'red');

  const followUp2 = getStatusMetadata('sarah_followup', 2);
  assert.equal(followUp2.colorCode, 'amber');
  assert.equal(followUp2.owner, 'Sarah');
  assert.equal(followUp2.label, 'Sarah Follow-up (2/3)');

  const franchisee = getStatusMetadata('franchisee_followup');
  assert.equal(franchisee.owner, 'Franchisee');
  assert.equal(franchisee.colorCode, 'amber');
});

test('estimateMonthlyConcessionDollars calculates 10% point difference accurately', () => {
  assert.equal(estimateMonthlyConcessionDollars(400, 32.8, 22.8), 40);
  assert.equal(estimateMonthlyConcessionDollars(250, 32.8, 22.8), 25);
  assert.equal(estimateMonthlyConcessionDollars(250, 22.8, 22.8), 0);
});

test('calculateWeeklyEnquiryMetrics summarizes received, conceded, and at-risk enquiries', () => {
  const baseEnquiry: Omit<AccountsEnquiry, 'id' | 'status' | 'owner' | 'colorCode'> = {
    companyName: 'Test Co',
    franchisee: 'Sydney CBD',
    contactName: 'Jane Doe',
    contactEmail: 'jane@test.co',
    contactPhone: '0400000000',
    enquiryType: 'fuel_surcharge',
    channel: 'phone',
    summary: 'Asked about surcharge',
    monthlySpend: 400,
    isHighValue500Plus: false,
    currentFuelSurchargeRate: 32.8,
    offeredFuelSurchargeRate: 22.8,
    discountPercentagePoints: 10,
    straightToSarahReasons: [],
    isStraightToSarah: false,
    sarahFollowUpAttempts: [],
    loggedBy: 'accounts@mailplus.com.au',
    createdAt: '2026-11-16T02:00:00.000Z',
    updatedAt: '2026-11-16T02:00:00.000Z',
    timeline: [],
  };

  const items: AccountsEnquiry[] = [
    {
      ...baseEnquiry,
      id: '1',
      status: 'resolved_full_rate',
      owner: 'Accounts',
      colorCode: 'green',
      monthlySpend: 300,
    },
    {
      ...baseEnquiry,
      id: '2',
      channel: 'email',
      status: 'offer_applied',
      owner: 'Accounts',
      colorCode: 'green',
      monthlySpend: 400,
    },
    {
      ...baseEnquiry,
      id: '3',
      enquiryType: 'invoicing_general',
      status: 'sarah_cancellation_risk',
      owner: 'Sarah',
      colorCode: 'red',
      monthlySpend: 650,
      isHighValue500Plus: true,
      isStraightToSarah: true,
      straightToSarahReasons: ['high_value_500_plus'],
    },
    {
      ...baseEnquiry,
      id: '4',
      status: 'saved',
      owner: 'Sarah',
      colorCode: 'green',
      monthlySpend: 200,
    },
    {
      ...baseEnquiry,
      id: '5',
      createdAt: '2026-10-01T00:00:00.000Z', // Outside window
      status: 'resolved_full_rate',
      owner: 'Accounts',
      colorCode: 'green',
      monthlySpend: 999,
    },
  ];

  const report = calculateWeeklyEnquiryMetrics(
    items,
    '2026-11-11T00:00:00.000Z',
    '2026-11-18T23:59:59.999Z'
  );

  assert.equal(report.totalReceived, 4);
  assert.equal(report.byChannel.phone, 3);
  assert.equal(report.byChannel.email, 1);
  assert.equal(report.byType.fuelSurcharge, 3);
  assert.equal(report.byType.otherInvoicing, 1);
  assert.equal(report.resolvedAtFullRate.count, 1);
  assert.equal(report.resolvedAtFullRate.monthlyRevenueRetained, 300);
  assert.equal(report.conceded.count, 1);
  assert.equal(report.conceded.estimatedMonthlyConcession, 40);
  assert.equal(report.atRisk.count, 1);
  assert.equal(report.atRisk.totalMonthlySpendAtRisk, 650);
  assert.equal(report.atRisk.straightToSarahCount, 1);
  assert.equal(report.outcomes.savedCount, 1);
  assert.equal(report.outcomes.savedMonthlyRevenue, 200);
  assert.equal(report.funnelCounts.openInProgressCount, 1);
  assert.equal(report.funnelCounts.closedCount, 3);
  assert.equal(report.outcomeBreakdown.savedSameRate.count, 2);
  assert.equal(report.outcomeBreakdown.savedLowerRate.count, 1);
  assert.equal(report.byHandler.length, 1);
  assert.equal(report.byCloser.length, 1);
});

test('isEligibleForThreeDayReminder enforces initial email, 72h elapsed, no subsequent action, and idempotency', () => {
  const baseTime = new Date('2026-11-15T10:00:00.000Z');
  const after72h = new Date('2026-11-18T10:00:00.000Z');
  const before72h = new Date('2026-11-18T09:59:00.000Z');

  const eligibleBase = {
    status: 'logged_explaining' as const,
    createdAt: baseTime.toISOString(),
    updatedAt: baseTime.toISOString(),
    initialEmailSentAt: baseTime.toISOString(),
    sarahFollowUpAttempts: [],
    emailsSent: [
      {
        id: 'e1',
        template: 'standard_explanation',
        templateLabel: 'Standard Explanation',
        to: 'cust@example.com',
        subject: 'Fuel Surcharge',
        sentAt: baseTime.toISOString(),
        sentBy: 'accounts@mailplus.com.au',
      },
    ],
    timeline: [
      {
        id: 't1',
        timestamp: baseTime.toISOString(),
        action: 'Enquiry logged',
        actor: 'accounts@mailplus.com.au',
      },
    ],
  };

  assert.equal(isEligibleForThreeDayReminder(eligibleBase, after72h), true);
  assert.equal(isEligibleForThreeDayReminder(eligibleBase, before72h), false);
  assert.equal(
    isEligibleForThreeDayReminder(
      { ...eligibleBase, initialEmailSentAt: undefined, emailsSent: [] },
      after72h
    ),
    false
  );
  assert.equal(
    isEligibleForThreeDayReminder(
      { ...eligibleBase, threeDayReminderSentAt: after72h.toISOString() },
      after72h
    ),
    false
  );
  assert.equal(
    isEligibleForThreeDayReminder(
      { ...eligibleBase, status: 'resolved_full_rate' },
      after72h
    ),
    false
  );
  assert.equal(
    isEligibleForThreeDayReminder(
      {
        ...eligibleBase,
        updatedAt: '2026-11-16T12:00:00.000Z',
      },
      after72h
    ),
    false
  );
});

test('calculateWorkingDaysBetween and Ex Fuel & GST helpers compute Excel metrics accurately', () => {
  // Fri 2026-11-13 -> Mon 2026-11-16 = 1 working day (skips Sat/Sun)
  assert.equal(
    calculateWorkingDaysBetween('2026-11-13T09:00:00.000Z', '2026-11-16T15:00:00.000Z'),
    1
  );
  assert.equal(
    calculateWorkingDaysBetween('2026-11-16T09:00:00.000Z', '2026-11-16T17:00:00.000Z'),
    0
  );
  const aveExFuelGst = deriveAveInvValueExFuelGst(1460.8, 32.8);
  assert.equal(aveExFuelGst, 1000);
  assert.equal(deriveSurchargeBilledEst(aveExFuelGst, 32.8), 328);
});

test('closed_no_change status metadata and isOpenEnquiry behave as a closed Accounts status', () => {
  const meta = getStatusMetadata('closed_no_change');
  assert.equal(meta.label, 'Closed (No Change)');
  assert.equal(meta.owner, 'Accounts');
  assert.equal(meta.colorCode, 'slate');
  assert.equal(isOpenEnquiry({ status: 'closed_no_change' }), false);
});

test('closed_credit_issued status metadata and isOpenEnquiry behave as a closed Accounts status', () => {
  const meta = getStatusMetadata('closed_credit_issued');
  assert.equal(meta.label, 'Closed (Credit Issued)');
  assert.equal(meta.owner, 'Accounts');
  assert.equal(meta.colorCode, 'teal');
  assert.equal(isOpenEnquiry({ status: 'closed_credit_issued' }), false);
});

test('canDeleteAccountsEnquiry restricts deletion strictly to admins and superadmins', () => {
  assert.equal(canDeleteAccountsEnquiry({ uid: 'u1', role: 'admin' as any }), true);
  assert.equal(canDeleteAccountsEnquiry({ uid: 'u2', activeRole: 'superadmin' as any }), true);
  assert.equal(canDeleteAccountsEnquiry({ uid: 'u3', role: 'user' as any }, true), true);
  assert.equal(canDeleteAccountsEnquiry({ uid: 'u4', role: 'Finance Manager' as any }), false);
  assert.equal(canDeleteAccountsEnquiry({ uid: 'u5', role: 'Account Manager' as any }), false);
  assert.equal(canDeleteAccountsEnquiry(null, false), false);
});

test('isWaitingOnFranchisee and isDualTeamEnquiry detect franchisee waiting and shared CS + Finance tracks', () => {
  assert.equal(isWaitingOnFranchisee({ status: 'franchisee_followup' }), true);
  assert.equal(
    isWaitingOnFranchisee({
      status: 'sarah_cancellation_risk',
      financeFranchiseeTrack: { enabled: true, status: 'chasing_franchisee' },
    }),
    true
  );
  assert.equal(
    isWaitingOnFranchisee({
      status: 'sarah_cancellation_risk',
      financeFranchiseeTrack: { enabled: true, status: 'resolved' },
    }),
    false
  );
  assert.equal(isWaitingOnFranchisee({ status: 'logged_explaining' }), false);

  assert.equal(
    isDualTeamEnquiry({
      isParallelOwnership: false,
      csTrack: { enabled: true, status: 'pending' },
      financeFranchiseeTrack: { enabled: true, status: 'pending_chase' },
    }),
    true
  );
  assert.equal(
    isDualTeamEnquiry({
      isParallelOwnership: true,
    }),
    true
  );
  assert.equal(
    isDualTeamEnquiry({
      isParallelOwnership: false,
      csTrack: { enabled: true, status: 'pending' },
    }),
    false
  );

  assert.equal(isWaitingOnCustomer({ status: 'logged_explaining' }), true);
  assert.equal(isWaitingOnCustomer({ status: 'offer_sent' }), true);
  assert.equal(isWaitingOnCustomer({ status: 'resolved_full_rate' }), false);
  assert.equal(getStatusMetadata('logged_explaining').label, 'Waiting on Customer');
  assert.equal(getStatusMetadata('franchisee_followup').label, 'Waiting on Franchisee');
});

test('getEnquiryOwnerUserName and formatOwnerWithUserName resolve and format user names', () => {
  assert.equal(
    getEnquiryOwnerUserName({
      owner: 'Accounts',
      currentHandler: 'Jane Doe',
      loggedBy: 'John Smith',
    }),
    'Jane Doe'
  );
  assert.equal(
    getEnquiryOwnerUserName({
      owner: 'Accounts',
      loggedBy: 'John Smith',
    }),
    'John Smith'
  );
  assert.equal(
    getEnquiryOwnerUserName({
      owner: 'Sarah',
      assignedCsUserName: 'Sarah Hart',
      currentHandler: 'Jane Doe',
      loggedBy: 'John Smith',
    }),
    'Sarah Hart'
  );
  assert.equal(
    getEnquiryOwnerUserName({
      owner: 'Accounts',
      closedAt: '2026-12-02T10:00:00.000Z',
      closedBy: 'Closer User',
      currentHandler: 'Jane Doe',
      loggedBy: 'John Smith',
    }),
    'Closer User'
  );
  assert.equal(
    getEnquiryOwnerUserName({
      owner: 'Accounts',
      currentHandler: 'Accounts',
      loggedBy: 'Accounts',
    }),
    undefined
  );
  assert.equal(formatOwnerWithUserName('Accounts', 'Jane Doe'), 'Accounts (Jane Doe)');
  assert.equal(formatOwnerWithUserName('Accounts', 'Accounts'), 'Accounts');
  assert.equal(formatOwnerWithUserName('Accounts', undefined), 'Accounts');
});

test('resolveMultiCustomerInfo detects parent, child, multisite, and standard accounts', () => {
  assert.deepEqual(resolveMultiCustomerInfo(null), { isMultiCustomer: false });
  assert.deepEqual(resolveMultiCustomerInfo({ accountType: 'BAU' }), {
    isMultiCustomer: false,
    accountType: 'BAU',
  });

  const parent = resolveMultiCustomerInfo({ isParentLead: true, accountType: 'Corporate / Multisite' });
  assert.equal(parent.isMultiCustomer, true);
  assert.equal(parent.role, 'parent');
  assert.equal(formatMultiCustomerLabel(parent), 'Multi-Customer (Parent Account)');

  const parentByChildren = resolveMultiCustomerInfo({ accountType: 'BAU' }, 3);
  assert.equal(parentByChildren.isMultiCustomer, true);
  assert.equal(parentByChildren.role, 'parent');

  const child = resolveMultiCustomerInfo({
    parentCompanyId: 'parent-1',
    parentCompanyName: 'Acme Corp',
  });
  assert.equal(child.isMultiCustomer, true);
  assert.equal(child.role, 'child');
  assert.equal(child.parentCompanyId, 'parent-1');
  assert.equal(child.parentCompanyName, 'Acme Corp');
  assert.equal(formatMultiCustomerLabel(child), 'Multi-Customer (Child Site of Acme Corp)');

  const multisite = resolveMultiCustomerInfo({ bucket: 'multisite' });
  assert.equal(multisite.isMultiCustomer, true);
  assert.equal(multisite.role, 'multisite');
  assert.equal(formatMultiCustomerLabel(multisite), 'Multi-Customer (Multi-Site / Corporate)');
});

test('am_followup status metadata, escalation chain label, and weekly metrics', () => {
  const meta = getStatusMetadata('am_followup');
  assert.equal(meta.owner, 'AM');
  assert.equal(meta.label, 'Escalated to AM');
  assert.equal(meta.colorCode, 'amber');

  const chain = getEscalationChainLabel({
    isStraightToSarah: true,
    assignedCsUserName: 'Sarah Hart',
    csTrack: { enabled: true, status: 'in_progress', assignedToName: 'Sarah Hart' },
    amTrack: { enabled: true, status: 'pending', assignedToName: 'John Smith' },
    status: 'am_followup',
  });
  assert.equal(chain, 'Accounts → Sarah → AM (John Smith)');

  const now = new Date('2026-12-10T10:00:00.000Z').toISOString();
  const metrics = calculateWeeklyEnquiryMetrics(
    [
      {
        id: 'enq-am-1',
        companyName: 'Test Co',
        franchisee: 'Sydney CBD',
        enquiryType: 'fuel_surcharge',
        channel: 'email',
        summary: 'Rate review',
        monthlySpend: 650,
        isHighValue500Plus: true,
        currentFuelSurchargeRate: 32.8,
        status: 'am_followup',
        owner: 'AM',
        colorCode: 'amber',
        currentHandler: 'John Smith',
        straightToSarahReasons: ['high_value_500_plus'],
        isStraightToSarah: true,
        sarahFollowUpAttempts: [],
        csTrack: { enabled: true, status: 'in_progress', assignedToName: 'Sarah Hart' },
        amTrack: {
          enabled: true,
          status: 'pending',
          assignedToName: 'John Smith',
          escalatedAt: now,
          reasons: ['Rate / Pricing Negotiation'],
        },
        loggedBy: 'Finance User',
        createdAt: now,
        updatedAt: now,
        timeline: [],
      } as unknown as AccountsEnquiry,
    ],
    '2026-12-01T00:00:00.000Z',
    '2026-12-31T23:59:59.999Z'
  );

  assert.equal(metrics.funnelCounts.byOpenStage.amFollowup, 1);
  assert.equal(metrics.atRisk.amEscalatedCount, 1);
  assert.equal(metrics.enquiryRows[0].escalatedToAm, true);
  assert.equal(metrics.enquiryRows[0].assignedAmName, 'John Smith');
  assert.equal(metrics.enquiryRows[0].escalationChainLabel, 'Accounts → Sarah → AM (John Smith)');
});
