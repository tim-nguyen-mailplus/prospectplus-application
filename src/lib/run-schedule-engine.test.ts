import assert from 'node:assert/strict';
import {
  parseServiceFrequencyToDays,
  classifyServiceShifts,
  expandCustomerServicesToVisits,
  buildDailyRunSchedule,
  buildOnCallCandidateVisits,
  detectCustomerScheduleDrift,
  formatTime24To12h,
  addMinutesToTime24,
} from '@/lib/run-schedule-engine';
import {
  canManageRunSchedules,
  canManageCustomerRunSchedule,
} from '@/lib/lead-permissions';
import { Lead, UserProfile } from '@/lib/types';

function runTests() {
  let passed = 0;

  // 1. parseServiceFrequencyToDays - Daily / Mon - Fri
  assert.deepEqual(parseServiceFrequencyToDays('Daily'), {
    activeDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    cadence: 'weekly',
    rawLabel: 'Daily',
  });
  assert.deepEqual(parseServiceFrequencyToDays('Mon - Fri'), {
    activeDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    cadence: 'weekly',
    rawLabel: 'Mon - Fri',
  });
  passed++;

  // 2. parseServiceFrequencyToDays - Explicit day array order
  const arrRes = parseServiceFrequencyToDays(['Fri', 'Mon', 'Wed'] as any);
  assert.deepEqual(arrRes.activeDays, ['Mon', 'Wed', 'Fri']);
  assert.equal(arrRes.cadence, 'weekly');
  passed++;

  // 3. parseServiceFrequencyToDays - Adhoc
  assert.deepEqual(parseServiceFrequencyToDays('Adhoc'), {
    activeDays: [],
    cadence: 'adhoc',
    rawLabel: 'Adhoc',
  });
  assert.deepEqual(parseServiceFrequencyToDays('Ad-hoc / On Call'), {
    activeDays: [],
    cadence: 'adhoc',
    rawLabel: 'Ad-hoc / On Call',
  });
  passed++;

  // 4. parseServiceFrequencyToDays - Fortnightly & Monthly
  const fn = parseServiceFrequencyToDays('Fortnightly (Wed)');
  assert.deepEqual(fn.activeDays, ['Wed']);
  assert.equal(fn.cadence, 'fortnightly');

  const mo = parseServiceFrequencyToDays('Monthly (Fri)');
  assert.deepEqual(mo.activeDays, ['Fri']);
  assert.equal(mo.cadence, 'monthly');
  passed++;

  // 5. classifyServiceShifts
  assert.deepEqual(classifyServiceShifts('AMPO'), ['AM']);
  assert.deepEqual(classifyServiceShifts('PMPO'), ['PM']);
  assert.deepEqual(classifyServiceShifts('Parcel Pickup', '506'), ['PM']);
  assert.deepEqual(classifyServiceShifts('Package: AMPO & PMPO', '6'), ['AM', 'PM']);
  assert.equal(classifyServiceShifts('Account Admin Fee'), null);
  assert.equal(classifyServiceShifts('Fuel Surcharge'), null);
  passed++;

  // 6. expandCustomerServicesToVisits - Package AMPO & PMPO
  const customer: Partial<Lead> & { id: string; companyName: string } = {
    id: 'cust_1',
    companyName: 'Acme Logistics Pty Ltd',
    franchisee: 'Sydney CBD',
    franchisee_id: 'fran_101',
    services: [
      {
        id: '6',
        name: 'Package: AMPO & PMPO',
        frequency: ['Mon', 'Wed', 'Fri'],
        rate: 35,
      },
    ],
  };

  const visits = expandCustomerServicesToVisits(customer, [], {
    defaultAmTime: '08:45',
    defaultPmTime: '15:15',
  });
  assert.equal(visits.length, 2);
  const am = visits.find((v) => v.shift === 'AM')!;
  const pm = visits.find((v) => v.shift === 'PM')!;
  assert.equal(am.scheduledTime, '08:45');
  assert.deepEqual(am.activeDays, ['Mon', 'Wed', 'Fri']);
  assert.ok(am.servicesPerformed.includes('Package: AMPO & PMPO'));
  assert.equal(pm.scheduledTime, '15:15');
  assert.deepEqual(pm.activeDays, ['Mon', 'Wed', 'Fri']);
  passed++;

  // 7. expandCustomerServicesToVisits - Preserves existing custom scheduledTime, operator, and accessNotes
  const customer2: Partial<Lead> & { id: string; companyName: string } = {
    id: 'cust_2',
    companyName: 'Harbour Legal',
    franchisee: 'Sydney CBD',
    franchisee_id: 'fran_101',
    services: [{ id: '1', name: 'AMPO', frequency: 'Daily' }],
  };
  const existing = expandCustomerServicesToVisits(customer2);
  existing[0].scheduledTime = '09:20';
  existing[0].operatorId = 'op_55';
  existing[0].operatorName = 'Dave Driver';
  existing[0].accessNotes = 'Use side lift to Level 4 reception';

  const reexpanded = expandCustomerServicesToVisits(customer2, existing);
  assert.equal(reexpanded.length, 1);
  assert.equal(reexpanded[0].scheduledTime, '09:20');
  assert.equal(reexpanded[0].operatorId, 'op_55');
  assert.equal(reexpanded[0].accessNotes, 'Use side lift to Level 4 reception');
  passed++;

  // 8. buildDailyRunSchedule - Chronological sorting and day filtering
  const c1 = expandCustomerServicesToVisits(
    {
      id: 'c1',
      companyName: 'Beta Corp',
      franchisee: 'Parramatta',
      franchisee_id: 'f1',
      services: [{ name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed'] }],
    },
    [],
    { defaultAmTime: '09:30' }
  );
  const c2 = expandCustomerServicesToVisits(
    {
      id: 'c2',
      companyName: 'Alpha Co',
      franchisee: 'Parramatta',
      franchisee_id: 'f1',
      services: [{ name: 'AMPO', frequency: ['Mon', 'Thu'] }],
    },
    [],
    { defaultAmTime: '08:15' }
  );

  const allVisits = [...c1, ...c2];
  const monRun = buildDailyRunSchedule(allVisits, 'Mon');
  assert.deepEqual(
    monRun.map((s) => s.companyName),
    ['Alpha Co', 'Beta Corp']
  );
  assert.equal(monRun[0].stopNumber, 1);
  assert.equal(monRun[1].stopNumber, 2);

  const tueRun = buildDailyRunSchedule(allVisits, 'Tue');
  assert.deepEqual(
    tueRun.map((s) => s.companyName),
    ['Beta Corp']
  );
  passed++;

  // 9. detectCustomerScheduleDrift
  const drift = detectCustomerScheduleDrift(
    [
      {
        id: 'c_new',
        companyName: 'New Signed Client',
        franchisee: 'Bondi',
        franchisee_id: 'f_bondi',
        services: [{ name: 'PMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as any }],
      },
    ],
    []
  );
  assert.equal(drift.length, 1);
  assert.equal(drift[0].driftType, 'unscheduled_customer');
  assert.equal(drift[0].companyName, 'New Signed Client');
  passed++;

  // 10. Time formatting helpers
  assert.equal(formatTime24To12h('09:15'), '9:15 AM');
  assert.equal(formatTime24To12h('15:45'), '3:45 PM');
  assert.equal(addMinutesToTime24('09:55', 15), '10:10');
  passed++;

  // 11. RBAC permissions
  const opsUser: UserProfile = {
    uid: 'u_ops',
    email: 'ops@mailplus.com.au',
    activeRole: 'Operations',
  };
  const adminUser: UserProfile = {
    uid: 'u_admin',
    email: 'admin@mailplus.com.au',
    activeRole: 'admin',
  };
  const zeeSydney: UserProfile = {
    uid: 'u_zee1',
    email: 'sydney@mailplus.com.au',
    activeRole: 'Franchisee',
    franchisee: 'Sydney CBD',
    franchiseeId: 'fran_syd',
  };
  const dialerUser: UserProfile = {
    uid: 'u_dialer',
    email: 'dialer@mailplus.com.au',
    activeRole: 'user',
  };

  const sydCustomer = {
    id: 'lead_syd',
    companyName: 'Sydney Law',
    status: 'Won',
    profile: '',
    franchisee: 'Sydney CBD',
    franchisee_id: 'fran_syd',
  } as Lead;

  const melbCustomer = {
    id: 'lead_melb',
    companyName: 'Melbourne Law',
    status: 'Won',
    profile: '',
    franchisee: 'Melbourne CBD',
    franchisee_id: 'fran_melb',
  } as Lead;

  assert.equal(canManageRunSchedules(opsUser), true);
  assert.equal(canManageRunSchedules(adminUser), true);
  assert.equal(canManageRunSchedules(zeeSydney), true);
  assert.equal(canManageRunSchedules(dialerUser), false);

  assert.equal(canManageCustomerRunSchedule(sydCustomer, opsUser), true);
  assert.equal(canManageCustomerRunSchedule(melbCustomer, opsUser), true);
  assert.equal(canManageCustomerRunSchedule(sydCustomer, adminUser), true);
  assert.equal(canManageCustomerRunSchedule(sydCustomer, zeeSydney), true);
  assert.equal(canManageCustomerRunSchedule(melbCustomer, zeeSydney), false);
  passed++;

  // 12. buildOnCallCandidateVisits & extra_adhoc daily scheduling
  const adhocCust = {
    id: 'cust_adhoc_1',
    companyName: 'QuickCall Legal',
    franchisee: 'Sydney CBD',
    services: [{ name: 'Parcel Pickup', frequency: 'Adhoc' as any }],
  };
  const onCallList = buildOnCallCandidateVisits([adhocCust], []);
  assert.equal(onCallList.length, 1);
  assert.equal(onCallList[0].shift, 'PM');
  assert.equal(onCallList[0].cadence, 'adhoc');
  assert.deepEqual(onCallList[0].activeDays, []);

  // Not on Tuesday run by default
  const tueBefore = buildDailyRunSchedule(onCallList, 'Tue', { dateStr: '2026-11-03' }, []);
  assert.equal(tueBefore.length, 0);

  // Added for Tuesday via extra_adhoc exception
  const tueAfter = buildDailyRunSchedule(
    onCallList,
    'Tue',
    { dateStr: '2026-11-03' },
    [
      {
        id: 'ex_1',
        date: '2026-11-03',
        visitId: onCallList[0].id,
        customerId: adhocCust.id,
        type: 'extra_adhoc',
        createdAt: new Date().toISOString(),
      },
    ]
  );
  assert.equal(tueAfter.length, 1);
  assert.equal(tueAfter[0].isAdhocToday, true);
  assert.equal(tueAfter[0].isOnCallVisit, true);
  passed++;

  // 13. Pickup & Delivery / Dropoff Stops for AMPO, PMPO, and Banking (EB/CB)
  const fullServiceCustomer: Partial<Lead> & { id: string; companyName: string } = {
    id: 'cust_flows_1',
    companyName: 'Harbour View Accounting',
    franchisee: 'North Sydney',
    franchisee_id: 'fran_ns',
    address: {
      street: '100 Miller St',
      city: 'North Sydney',
      state: 'NSW',
      zip: '2060',
      country: 'Australia',
    },
    postalAddress: {
      address1: 'PO Box 455',
      street: 'North Sydney Post Office',
      city: 'North Sydney',
      state: 'NSW',
      zip: '2060',
      country: 'Australia',
    },
    bankLocationName: 'CBA North Sydney Branch',
    services: [
      { id: '1', name: 'AMPO', frequency: 'Daily' as any },
      { id: '2', name: 'PMPO', frequency: 'Daily' as any },
      { id: '3', name: 'EB: Express Banking', frequency: ['Mon', 'Wed', 'Fri'] as any },
    ],
  };

  const flowVisits = expandCustomerServicesToVisits(fullServiceCustomer, [], {
    defaultAmTime: '09:00',
    defaultBankingTime: '09:30',
    defaultPmTime: '15:30',
  });
  assert.equal(flowVisits.length, 3);

  const ampoVisit = flowVisits.find((v) => v.serviceFlowType === 'AMPO')!;
  assert.ok(ampoVisit);
  assert.equal(ampoVisit.pickupStop?.locationType, 'post_office');
  assert.equal(ampoVisit.pickupStop?.action, 'pickup');
  assert.equal(ampoVisit.pickupStop?.locationName, 'North Sydney Post Office');
  assert.equal(ampoVisit.pickupStop?.poBoxDetails, 'PO Box 455');
  assert.equal(ampoVisit.pickupStop?.scheduledTime, '08:00');
  assert.equal(ampoVisit.dropoffStop?.locationType, 'customer');
  assert.equal(ampoVisit.dropoffStop?.action, 'delivery');
  assert.equal(ampoVisit.dropoffStop?.locationName, 'Harbour View Accounting');
  assert.equal(ampoVisit.dropoffStop?.scheduledTime, '09:00');

  const bankingVisit = flowVisits.find((v) => v.serviceFlowType === 'BANKING')!;
  assert.ok(bankingVisit);
  assert.equal(bankingVisit.pickupStop?.locationType, 'customer');
  assert.equal(bankingVisit.pickupStop?.action, 'pickup');
  assert.equal(bankingVisit.pickupStop?.locationName, 'Harbour View Accounting');
  assert.equal(bankingVisit.pickupStop?.scheduledTime, '09:30');
  assert.equal(bankingVisit.dropoffStop?.locationType, 'bank');
  assert.equal(bankingVisit.dropoffStop?.action, 'dropoff');
  assert.equal(bankingVisit.dropoffStop?.locationName, 'CBA North Sydney Branch');
  assert.equal(bankingVisit.dropoffStop?.scheduledTime, '10:00');

  const pmpoVisit = flowVisits.find((v) => v.serviceFlowType === 'PMPO')!;
  assert.ok(pmpoVisit);
  assert.equal(pmpoVisit.pickupStop?.locationType, 'customer');
  assert.equal(pmpoVisit.pickupStop?.action, 'pickup');
  assert.equal(pmpoVisit.pickupStop?.locationName, 'Harbour View Accounting');
  assert.equal(pmpoVisit.pickupStop?.scheduledTime, '15:30');
  assert.equal(pmpoVisit.dropoffStop?.locationType, 'post_office');
  assert.equal(pmpoVisit.dropoffStop?.action, 'dropoff');
  assert.equal(pmpoVisit.dropoffStop?.locationName, 'North Sydney Post Office');
  assert.equal(pmpoVisit.dropoffStop?.scheduledTime, '16:30');

  // Verify expandLegStops expands into chronological physical stops (PO Pickup -> Customer Delivery -> Customer Pickup -> Bank Dropoff -> Customer Pickup -> PO Dropoff)
  const expandedMonLegs = buildDailyRunSchedule(flowVisits, 'Mon', {
    expandLegStops: true,
  });
  assert.equal(expandedMonLegs.length, 6);
  assert.equal(expandedMonLegs[0].stopLocationType, 'post_office');
  assert.equal(expandedMonLegs[0].stopRole, 'pickup');
  assert.equal(expandedMonLegs[1].stopLocationType, 'customer');
  assert.equal(expandedMonLegs[1].stopRole, 'delivery');
  assert.equal(expandedMonLegs[2].stopLocationType, 'customer');
  assert.equal(expandedMonLegs[2].stopRole, 'pickup');
  assert.equal(expandedMonLegs[3].stopLocationType, 'bank');
  assert.equal(expandedMonLegs[3].stopRole, 'dropoff');
  assert.equal(expandedMonLegs[4].stopLocationType, 'customer');
  assert.equal(expandedMonLegs[4].stopRole, 'pickup');
  assert.equal(expandedMonLegs[5].stopLocationType, 'post_office');
  assert.equal(expandedMonLegs[5].stopRole, 'dropoff');
  passed++;

  // 14. Batch Morning Post Office Pickups (2 Post Offices) & Consolidated Final Evening Post Office Dropoff
  const custA = expandCustomerServicesToVisits(
    {
      id: 'c_po1_a',
      companyName: 'Chatswood Medical',
      franchisee: 'North Shore',
      partnerLocationName: 'Chatswood Post Office',
      services: [
        { id: '1', name: 'AMPO', frequency: 'Daily' as any },
        { id: '2', name: 'PMPO', frequency: 'Daily' as any },
      ],
    },
    [],
    { defaultAmTime: '09:00', defaultPmTime: '14:00' }
  );
  const custB = expandCustomerServicesToVisits(
    {
      id: 'c_po2_b',
      companyName: 'Miller St Legal',
      franchisee: 'North Shore',
      partnerLocationName: 'North Sydney Post Office',
      services: [
        { id: '1', name: 'AMPO', frequency: 'Daily' as any },
        { id: '2', name: 'PMPO', frequency: 'Daily' as any },
      ],
    },
    [],
    { defaultAmTime: '09:20', defaultPmTime: '14:30' }
  );
  const custC = expandCustomerServicesToVisits(
    {
      id: 'c_po1_c',
      companyName: 'Chatswood Dental',
      franchisee: 'North Shore',
      partnerLocationName: 'Chatswood Post Office',
      services: [
        { id: '1', name: 'AMPO', frequency: 'Daily' as any },
        { id: '2', name: 'PMPO', frequency: 'Daily' as any },
      ],
    },
    [],
    { defaultAmTime: '09:45', defaultPmTime: '15:15' }
  );

  const multiPoRun = buildDailyRunSchedule(
    [...custA, ...custB, ...custC],
    'Mon',
    { expandLegStops: true }
  );

  // Expected Morning (AM) sequence:
  // Stop 1: Morning PO Pickup at Chatswood Post Office (for Chatswood Medical & Chatswood Dental)
  // Stop 2: Morning PO Pickup at North Sydney Post Office (for Miller St Legal)
  // Stop 3: Deliver to Chatswood Medical (09:00)
  // Stop 4: Deliver to Miller St Legal (09:20)
  // Stop 5: Deliver to Chatswood Dental (09:45)
  assert.equal(multiPoRun[0].stopLocationType, 'post_office');
  assert.equal(multiPoRun[0].stopRole, 'pickup');
  assert.equal(multiPoRun[0].companyName, 'Chatswood Post Office');
  assert.deepEqual(multiPoRun[0].relatedCompanyNames, [
    'Chatswood Medical',
    'Chatswood Dental',
  ]);

  assert.equal(multiPoRun[1].stopLocationType, 'post_office');
  assert.equal(multiPoRun[1].stopRole, 'pickup');
  assert.equal(multiPoRun[1].companyName, 'North Sydney Post Office');
  assert.deepEqual(multiPoRun[1].relatedCompanyNames, ['Miller St Legal']);

  assert.equal(multiPoRun[2].stopLocationType, 'customer');
  assert.equal(multiPoRun[2].stopRole, 'delivery');
  assert.equal(multiPoRun[2].companyName, 'Chatswood Medical');

  assert.equal(multiPoRun[3].stopLocationType, 'customer');
  assert.equal(multiPoRun[3].stopRole, 'delivery');
  assert.equal(multiPoRun[3].companyName, 'Miller St Legal');

  assert.equal(multiPoRun[4].stopLocationType, 'customer');
  assert.equal(multiPoRun[4].stopRole, 'delivery');
  assert.equal(multiPoRun[4].companyName, 'Chatswood Dental');

  // Expected Afternoon/Evening (PM) sequence:
  // Stop 6: Pickup from Chatswood Medical (14:00)
  // Stop 7: Pickup from Miller St Legal (14:30)
  // Stop 8: Pickup from Chatswood Dental (15:15)
  // Stop 9 & 10: Final Evening PO Dropoffs at the very end after all customer pickups!
  assert.equal(multiPoRun[5].stopLocationType, 'customer');
  assert.equal(multiPoRun[5].stopRole, 'pickup');
  assert.equal(multiPoRun[5].companyName, 'Chatswood Medical');

  assert.equal(multiPoRun[6].stopLocationType, 'customer');
  assert.equal(multiPoRun[6].stopRole, 'pickup');
  assert.equal(multiPoRun[6].companyName, 'Miller St Legal');

  assert.equal(multiPoRun[7].stopLocationType, 'customer');
  assert.equal(multiPoRun[7].stopRole, 'pickup');
  assert.equal(multiPoRun[7].companyName, 'Chatswood Dental');

  assert.equal(multiPoRun[8].stopLocationType, 'post_office');
  assert.equal(multiPoRun[8].stopRole, 'dropoff');
  assert.equal(multiPoRun[9].stopLocationType, 'post_office');
  assert.equal(multiPoRun[9].stopRole, 'dropoff');
  passed++;

  console.log(`✅ All ${passed} test suites in run-schedule-engine.test.ts passed!`);
}

runTests();
