import assert from 'node:assert/strict';
import {
  guardAgainstLocalMilePendingOverwrite,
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

  console.log(`All ${passed} NetSuite status guard test groups passed.`);
}

runTests();
