import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyActivityEntry,
  parseActivityFieldDiffs,
} from './activity-categorizer';
import type { Activity } from './types';

function makeActivity(overrides: Partial<Activity> & Record<string, unknown>): Activity {
  return {
    id: 'act-1',
    type: 'Update',
    date: '2026-12-14T00:00:00.000Z',
    notes: '',
    ...overrides,
  } as Activity;
}

test('parseActivityFieldDiffs parses quoted updateLeadDetails diffs with sections', () => {
  const res = parseActivityFieldDiffs(
    'Details updated: Company Name ("Acme Pty" → "Acme Corp"), Accounts Email ("—" → "accounts@acme.com"), Fixed Fuel Surcharge ("No" → "Yes")'
  );
  assert.equal(res.diffs.length, 3);
  assert.equal(res.summaryText, 'Updated 3 profile fields');
  assert.deepEqual(res.diffs[0], {
    fieldLabel: 'Company Name',
    oldValue: 'Acme Pty',
    newValue: 'Acme Corp',
    section: 'company_info',
  });
  assert.deepEqual(res.diffs[1], {
    fieldLabel: 'Accounts Email',
    oldValue: '—',
    newValue: 'accounts@acme.com',
    section: 'contact_comms',
  });
  assert.deepEqual(res.diffs[2], {
    fieldLabel: 'Fixed Fuel Surcharge',
    oldValue: 'No',
    newValue: 'Yes',
    section: 'billing_invoicing',
  });
});

test('classifyActivityEntry separates imports/billing, API syncs, and profile changes', () => {
  const importAct = classifyActivityEntry(
    makeActivity({
      notes: 'Imported Invoice #INV-1042 via Bulk Import ($420.00).',
      author: 'Bulk Import',
      source: 'bulk_import',
    })
  );
  assert.equal(importAct.channel, 'imports_billing');
  assert.equal(importAct.subLabel, 'Invoice Import');

  const paymentImportAct = classifyActivityEntry(
    makeActivity({
      notes: 'Payment bulk import updated status to Paid (Paid $420.00).',
      author: 'Payment Bulk Import',
      source: 'bulk_import',
    })
  );
  assert.equal(paymentImportAct.channel, 'imports_billing');
  assert.equal(paymentImportAct.subLabel, 'Payment Import');

  const apiAct = classifyActivityEntry(
    makeActivity({
      notes: 'Company details updated via External API. Status: Won.',
      author: 'External API',
    })
  );
  assert.equal(apiAct.channel, 'api_sync');
  assert.equal(apiAct.isProfileChange, true);
  assert.equal(apiAct.subLabel, 'External API');
  assert.deepEqual(apiAct.sections, ['status_pipeline']);

  const profileAct = classifyActivityEntry(
    makeActivity({
      notes: 'Details updated: Phone ("0400111222" → "0400999888"), Site Address ("1 Old St" → "2 New St")',
      author: 'Jane Doe',
    })
  );
  assert.equal(profileAct.channel, 'profile_changes');
  assert.equal(profileAct.isProfileChange, true);
  assert.equal(profileAct.fieldDiffs.length, 2);
  assert.deepEqual(profileAct.sections, ['contact_comms', 'addresses']);
});
