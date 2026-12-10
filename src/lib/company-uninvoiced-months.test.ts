import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCompanyUninvoicedMonths } from './company-uninvoiced-months';
import type { RawCompletionDoc } from './invoicing-completion-utils';

test('extractCompanyUninvoicedMonths matches across IDs, deduplicates, and sorts descending', () => {
  const candidateIds = new Set(['comp-123', 'ENT-999', 'NS-456']);

  const completionDocs: RawCompletionDoc[] = [
    {
      id: 'franc_a_2026-09',
      billingMonth: '2026-09',
      billingMonthLabel: 'September 2026',
      franchiseeName: 'Sydney CBD',
      submittedByName: 'Alex Smith',
      completedAt: '2026-10-02T10:00:00.000Z',
      noServicesCustomers: [
        {
          companyId: 'comp-123',
          companyName: 'Acme Pty Ltd',
          action: 'no_services',
          notes: 'No services rendered for September 2026',
        },
      ],
    },
    {
      id: 'franc_a_2026-11',
      billingMonth: '2026-11',
      billingMonthLabel: 'November 2026',
      franchiseeName: 'Sydney CBD',
      submittedByName: 'Alex Smith',
      completedAt: '2026-12-01T09:30:00.000Z',
      accountsAssistanceCustomers: [
        {
          companyId: 'other-id',
          entityId: 'ENT-999',
          companyName: 'Acme Pty Ltd',
          action: 'accounts_assistance',
          issueReason: 'Rate discrepancy in portal',
          notes: 'Waiting on finance to update rate',
        },
      ],
    },
    {
      id: 'franc_a_2026-10',
      billingMonth: '2026-10',
      billingMonthLabel: 'October 2026',
      franchiseeName: 'Sydney CBD',
      submittedByName: 'Alex Smith',
      completedAt: '2026-11-01T09:00:00.000Z',
      reconciliations: [
        {
          companyId: 'NS-456',
          companyName: 'Acme Pty Ltd',
          action: 'sales_followup',
          issueReason: 'Service start delayed',
          notes: 'Customer requested December start',
        },
      ],
    },
  ];

  const companyInvoices = [
    {
      id: 'inv-1',
      invoiceDate: '15/09/2026',
      invoiceType: 'Product',
      invoiceStatus: 'Paid',
    },
  ];

  const result = extractCompanyUninvoicedMonths({
    candidateIds,
    completionDocs,
    companyInvoices,
  });

  assert.equal(result.length, 3);
  assert.equal(result[0].billingMonth, '2026-11');
  assert.equal(result[0].reasonCategory, 'Accounts Assistance');
  assert.equal(result[0].reasonDetail, 'Rate discrepancy in portal');
  assert.equal(result[0].notes, 'Waiting on finance to update rate');

  assert.equal(result[1].billingMonth, '2026-10');
  assert.equal(result[1].reasonCategory, 'Sales Follow-Up');
  assert.equal(result[1].reasonDetail, 'Service start delayed');

  assert.equal(result[2].billingMonth, '2026-09');
  assert.equal(result[2].reasonCategory, 'No Services');
  assert.equal(result[2].notes, ''); // default note suppressed to avoid redundancy
  assert.deepEqual(result[2].otherInvoiceTypes, ['Product']);
});

test('extractCompanyUninvoicedMonths returns empty array when company has no uninvoiced months', () => {
  const result = extractCompanyUninvoicedMonths({
    candidateIds: new Set(['comp-123']),
    completionDocs: [
      {
        id: 'franc_a_2026-11',
        billingMonth: '2026-11',
        noServicesCustomers: [
          { companyId: 'someone-else', companyName: 'Other Co', action: 'no_services' },
        ],
      },
    ],
  });

  assert.equal(result.length, 0);
});
