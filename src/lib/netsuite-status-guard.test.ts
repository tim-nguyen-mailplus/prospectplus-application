import assert from 'node:assert/strict';
import {
  guardAgainstExternalCancellationOverwrite,
  guardAgainstLocalMilePendingOverwrite,
  guardAgainstLostCustomerStatusOverwrite,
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

  console.log(`All ${passed} NetSuite status guard test groups passed.`);
}

runTests();
