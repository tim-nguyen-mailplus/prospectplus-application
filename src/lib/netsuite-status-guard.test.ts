import assert from 'node:assert/strict';
import {
  guardAgainstAccountManagerOverwrite,
  guardAgainstExternalCancellationOverwrite,
  guardAgainstLocalMilePendingOverwrite,
  guardAgainstLostCustomerStatusOverwrite,
  guardAgainstRecentServiceChangeOverwrite,
  hasAssignedAccountManager,
  hasExistingCancellationReason,
  isLocalMilePendingStatus,
  isProtectedFromLocalMilePending,
  isRecordAlreadySigned,
} from './netsuite-status-guard';

function runTests() {
  let passed = 0;

  // 1. LocalMile Pending status detection
  assert.equal(isLocalMilePendingStatus('LocalMile Pending'), true);
  assert.equal(isLocalMilePendingStatus('Customer - LocalMile Pending'), true);
  assert.equal(isLocalMilePendingStatus('CUSTOMER-LocalMile Pending'), true);
  assert.equal(isLocalMilePendingStatus('Signed'), false);
  passed++;

  // 2. Signed & Quote Sent detection
  assert.equal(isRecordAlreadySigned({ customerStatus: 'Signed' }), true);
  assert.equal(isRecordAlreadySigned({ status: 'Won' }), true);
  assert.equal(isRecordAlreadySigned({ status: 'Quote Accepted' }, true), true);
  assert.equal(isRecordAlreadySigned({ customerStatus: 'Lost Customer' }, true), false);

  assert.equal(isProtectedFromLocalMilePending({ customerStatus: 'Quote Sent' }), true);
  assert.equal(isProtectedFromLocalMilePending({ status: 'Quote Accepted' }), true);
  assert.equal(isProtectedFromLocalMilePending({ customerStatus: 'Signed' }), true);
  assert.equal(isProtectedFromLocalMilePending({ customerStatus: 'In Progress' }), false);
  passed++;

  // 3. Guard strips LocalMile Pending fields for Quote Sent & Signed
  const quoteSentUpdate: Record<string, any> = {
    customerStatus: 'LocalMile Pending',
    status: 'LocalMile Pending',
    netsuiteLeadStatus: 'Customer - LocalMile Pending',
    localMileTermsAccepted: true,
  };
  const quoteRes = guardAgainstLocalMilePendingOverwrite(quoteSentUpdate, {
    customerStatus: 'Quote Sent',
    status: 'Quote Sent',
  });
  assert.equal(quoteRes.prevented, true);
  assert.equal(quoteRes.preservedStatus, 'Quote Sent');
  assert.equal('customerStatus' in quoteSentUpdate, false);
  assert.equal('status' in quoteSentUpdate, false);
  assert.equal('netsuiteLeadStatus' in quoteSentUpdate, false);
  assert.equal(quoteSentUpdate.localMileTermsAccepted, true);
  passed++;

  const signedUpdate: Record<string, any> = {
    customerStatus: 'LocalMile Pending',
    netsuiteLeadStatus: 'CUSTOMER-LocalMile Pending',
    localMileTermsAccepted: true,
  };
  const signedRes = guardAgainstLocalMilePendingOverwrite(
    signedUpdate,
    { status: 'Quote Accepted', customerStatus: 'Signed' },
    true
  );
  assert.equal(signedRes.prevented, true);
  assert.equal(signedRes.preservedStatus, 'Signed');
  assert.equal('customerStatus' in signedUpdate, false);
  assert.equal('netsuiteLeadStatus' in signedUpdate, false);
  assert.equal(signedUpdate.localMileTermsAccepted, true);
  passed++;

  // 4. Allows LocalMile Pending for non-protected leads
  const leadUpdate: Record<string, any> = {
    customerStatus: 'LocalMile Pending',
    netsuiteLeadStatus: 'Customer - LocalMile Pending',
  };
  const leadRes = guardAgainstLocalMilePendingOverwrite(leadUpdate, {
    status: 'LocalMile Opportunity',
    customerStatus: 'LocalMile Opportunity',
  });
  assert.equal(leadRes.prevented, false);
  assert.equal(leadUpdate.customerStatus, 'LocalMile Pending');
  passed++;

  // 5. External cancellation overwrite guard
  assert.equal(
    hasExistingCancellationReason({
      cancellationReason: 'Secure Cash / Neopost / Sendle / Dashback / RSEA',
    }),
    true
  );
  assert.equal(
    hasExistingCancellationReason({
      scheduledCancellation: { cancellationReasonId: '131' },
    }),
    true
  );
  assert.equal(hasExistingCancellationReason({ cancellationReason: '' }), false);
  assert.equal(
    hasExistingCancellationReason({ cancellationReason: 'Pending CS Review / Unspecified' }),
    false
  );
  passed++;

  const externalOverwritePayload: Record<string, any> = {
    companyName: 'SC - BOC Hobart',
    cancellationReason: 'Head Office Cancelled',
    cancellationReasonId: '65',
    cancellationTheme: 'HO Administrative',
    cancellationThemeId: '29',
    cancellationCategory: 'Head Office Cancelled',
    cancellationWhy: 'Head Office Cancelled',
    cancellationWhyId: '65',
    cancellationDate: '2026-12-01',
    cancellationdate: '2026-12-01',
    trueServiceCancellationDate: '2026-12-01',
    cancellationNotes: 'External overwrite',
    statusReason: 'Head Office Cancelled',
    scheduledCancellation: { cancellationReason: 'Head Office Cancelled' },
  };
  const cancelGuardRes = guardAgainstExternalCancellationOverwrite(externalOverwritePayload, {
    cancellationReason: 'Secure Cash / Neopost / Sendle / Dashback / RSEA',
    cancellationReasonId: '131',
    cancellationTheme: 'HO Administrative',
    cancellationCategory: 'Head Office Cancelled',
  });
  assert.equal(cancelGuardRes.prevented, true);
  assert.equal(
    cancelGuardRes.preservedReason,
    'Secure Cash / Neopost / Sendle / Dashback / RSEA'
  );
  assert.equal(externalOverwritePayload.companyName, 'SC - BOC Hobart');
  assert.equal('cancellationReason' in externalOverwritePayload, false);
  assert.equal('cancellationReasonId' in externalOverwritePayload, false);
  assert.equal('cancellationTheme' in externalOverwritePayload, false);
  assert.equal('cancellationThemeId' in externalOverwritePayload, false);
  assert.equal('cancellationCategory' in externalOverwritePayload, false);
  assert.equal('cancellationWhy' in externalOverwritePayload, false);
  assert.equal('cancellationWhyId' in externalOverwritePayload, false);
  assert.equal('cancellationDate' in externalOverwritePayload, false);
  assert.equal('cancellationdate' in externalOverwritePayload, false);
  assert.equal('trueServiceCancellationDate' in externalOverwritePayload, false);
  assert.equal('cancellationNotes' in externalOverwritePayload, false);
  assert.equal('statusReason' in externalOverwritePayload, false);
  assert.equal('scheduledCancellation' in externalOverwritePayload, false);
  passed++;

  // Allows external cancellation fields when no cancellation reason exists yet
  const freshLeadPayload: Record<string, any> = {
    cancellationReason: 'Customer Cancelled',
    cancellationTheme: 'Cost & Financial',
    cancellationDate: '2026-11-26',
  };
  const freshGuardRes = guardAgainstExternalCancellationOverwrite(freshLeadPayload, {
    customerStatus: 'Signed',
  });
  assert.equal(freshGuardRes.prevented, false);
  assert.equal(freshLeadPayload.cancellationReason, 'Customer Cancelled');
  assert.equal(freshLeadPayload.cancellationTheme, 'Cost & Financial');
  assert.equal(freshLeadPayload.cancellationDate, '2026-11-26');
  passed++;

  // 6. Lost customer status overwrite guard
  const revertToSignedPayload: Record<string, any> = {
    companyName: 'Hydro Tasmania',
    customerStatus: 'Signed',
    status: 'Won',
    netsuiteLeadStatus: 'Customer - Signed',
  };
  const lostGuardRes = guardAgainstLostCustomerStatusOverwrite(revertToSignedPayload, {
    status: 'Lost Customer',
    customerStatus: 'Lost Customer',
  });
  assert.equal(lostGuardRes.prevented, true);
  assert.equal(lostGuardRes.preservedStatus, 'Lost Customer');
  assert.deepEqual(lostGuardRes.strippedFields, ['customerStatus', 'status', 'netsuiteLeadStatus']);
  assert.equal(revertToSignedPayload.companyName, 'Hydro Tasmania');
  assert.equal('customerStatus' in revertToSignedPayload, false);
  assert.equal('status' in revertToSignedPayload, false);
  assert.equal('netsuiteLeadStatus' in revertToSignedPayload, false);
  passed++;

  // Allows Lost -> Lost updates and does not block Signed -> Signed updates
  const lostToLostPayload: Record<string, any> = {
    customerStatus: 'Lost Customer',
    netsuiteLeadStatus: 'Customer - Lost',
  };
  const lostToLostRes = guardAgainstLostCustomerStatusOverwrite(lostToLostPayload, {
    status: 'Lost Customer',
  });
  assert.equal(lostToLostRes.prevented, false);
  assert.equal(lostToLostPayload.customerStatus, 'Lost Customer');

  const activeSignedPayload: Record<string, any> = {
    customerStatus: 'Signed',
    netsuiteLeadStatus: 'Customer - Signed',
  };
  const activeSignedRes = guardAgainstLostCustomerStatusOverwrite(activeSignedPayload, {
    customerStatus: 'Signed',
  });
  assert.equal(activeSignedRes.prevented, false);
  assert.equal(activeSignedPayload.customerStatus, 'Signed');
  passed++;

  // 7. Recent service change protection against stale NetSuite service overwrites
  const nowMs = Date.parse('2026-12-08T06:00:00.000Z');
  const maviumExisting = {
    lastServiceChangeDate: '2026-12-06T13:05:06.249Z',
    services: [{ name: 'AMPO', rate: 18.5, frequency: ['Wed'] }],
    serviceHistory: [
      {
        services: [{ name: 'AMPO', rate: 12.5, frequency: [] }],
        replacedAt: '2026-12-06T13:05:06.249Z',
      },
    ],
  };

  // Blocks stale NetSuite payload matching archived history
  const staleRes = guardAgainstRecentServiceChangeOverwrite(
    [{ name: 'AMPO', rate: 12.5, frequency: [] }],
    maviumExisting,
    { nowMs }
  );
  assert.equal(staleRes.prevented, true);
  assert.equal(staleRes.matchesArchivedHistory, true);
  assert.equal(staleRes.lastServiceChangeDate, '2026-12-06T13:05:06.249Z');

  // Blocks differing NetSuite payload within 45-day window even if not in history
  const diffRes = guardAgainstRecentServiceChangeOverwrite(
    [{ name: 'Package: AMPO & PMPO', rate: 28.18, frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] }],
    maviumExisting,
    { nowMs }
  );
  assert.equal(diffRes.prevented, true);
  assert.equal(diffRes.matchesArchivedHistory, false);

  // Allows harmless sync when rates & frequencies already match live services
  const matchingRes = guardAgainstRecentServiceChangeOverwrite(
    [{ name: 'AMPO', rate: 18.5, frequency: ['Wed'], description: '- None -' }],
    maviumExisting,
    { nowMs }
  );
  assert.equal(matchingRes.prevented, false);

  // Allows when force=true
  const forcedRes = guardAgainstRecentServiceChangeOverwrite(
    [{ name: 'AMPO', rate: 12.5, frequency: [] }],
    maviumExisting,
    { nowMs, force: true }
  );
  assert.equal(forcedRes.prevented, false);

  // Allows when lastServiceChangeDate is older than 45 days
  const oldNowMs = Date.parse('2027-02-01T00:00:00.000Z');
  const expiredRes = guardAgainstRecentServiceChangeOverwrite(
    [{ name: 'AMPO', rate: 12.5, frequency: [] }],
    maviumExisting,
    { nowMs: oldNowMs }
  );
  assert.equal(expiredRes.prevented, false);
  passed++;

  // 7. Account Manager overwrite guard
  assert.equal(hasAssignedAccountManager({ accountManagerAssigned: 'Lee Russell' }), true);
  assert.equal(hasAssignedAccountManager({ accountManagerAssigned: "Michael O'Halloran" }), true);
  assert.equal(hasAssignedAccountManager({ accountManagerAssigned: 'Unassigned' }), false);
  assert.equal(hasAssignedAccountManager({ accountManagerAssigned: '' }), false);
  assert.equal(hasAssignedAccountManager({}), false);

  // Blocks NetSuite sync from flipping Lee Russell -> Michael O'Halloran
  const amOverwritePayload: Record<string, any> = {
    companyName: 'Acme Pty Ltd',
    accountManagerAssigned: "Michael O'Halloran",
    salesRepAssigned: "Michael O'Halloran",
    accountManagerUid: 'AR2TfLJJCAQBUVf4IxHa6P3AKqG2',
    assignedTo: 'AR2TfLJJCAQBUVf4IxHa6P3AKqG2',
    salesRep: "Michael O'Halloran",
  };
  const amGuardBlocked = guardAgainstAccountManagerOverwrite(amOverwritePayload, {
    accountManagerAssigned: 'Lee Russell',
    salesRepAssigned: 'Lee Russell',
    accountManagerUid: 'lee-uid',
    assignedTo: 'lee-uid',
  });
  assert.equal(amGuardBlocked.prevented, true);
  assert.equal(amGuardBlocked.preservedAccountManager, 'Lee Russell');
  assert.equal(amOverwritePayload.companyName, 'Acme Pty Ltd');
  assert.equal('accountManagerAssigned' in amOverwritePayload, false);
  assert.equal('salesRepAssigned' in amOverwritePayload, false);
  assert.equal('accountManagerUid' in amOverwritePayload, false);
  assert.equal('assignedTo' in amOverwritePayload, false);
  assert.equal('salesRep' in amOverwritePayload, false);

  // Blocks partial salesRepAssigned-only overwrite when accountManagerAssigned is set
  const partialSalesRepPayload: Record<string, any> = {
    salesRepAssigned: 'Kerina Helliwell',
  };
  const partialRes = guardAgainstAccountManagerOverwrite(partialSalesRepPayload, {
    accountManagerAssigned: "Michael O'Halloran",
  });
  assert.equal(partialRes.prevented, true);
  assert.equal('salesRepAssigned' in partialSalesRepPayload, false);

  // Allows harmless sync when incoming AM matches existing (case-insensitive)
  const matchingAmPayload: Record<string, any> = {
    accountManagerAssigned: 'lee russell',
    salesRepAssigned: 'Lee Russell',
  };
  const matchingAmRes = guardAgainstAccountManagerOverwrite(matchingAmPayload, {
    accountManagerAssigned: 'Lee Russell',
  });
  assert.equal(matchingAmRes.prevented, false);
  assert.equal(matchingAmPayload.accountManagerAssigned, 'lee russell');

  // Allows assigning AM when existing record is unassigned
  const unassignedPayload: Record<string, any> = {
    accountManagerAssigned: 'Kerina Helliwell',
    salesRepAssigned: 'Kerina Helliwell',
  };
  const unassignedRes = guardAgainstAccountManagerOverwrite(unassignedPayload, {
    accountManagerAssigned: 'Unassigned',
  });
  assert.equal(unassignedRes.prevented, false);
  assert.equal(unassignedPayload.accountManagerAssigned, 'Kerina Helliwell');

  // Allows overwrite when force=true
  const forcedAmPayload: Record<string, any> = {
    accountManagerAssigned: "Michael O'Halloran",
  };
  const forcedAmRes = guardAgainstAccountManagerOverwrite(
    forcedAmPayload,
    { accountManagerAssigned: 'Lee Russell' },
    { force: true }
  );
  assert.equal(forcedAmRes.prevented, false);
  assert.equal(forcedAmPayload.accountManagerAssigned, "Michael O'Halloran");
  passed++;

  console.log(`All ${passed} NetSuite status guard test groups passed.`);
}

runTests();
