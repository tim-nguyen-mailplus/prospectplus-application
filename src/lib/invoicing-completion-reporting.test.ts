import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoicingReporting,
  buildNotInvoicedCsv,
  buildCancellationRequestsCsv,
  sortFranchiseeReportingRows,
} from './invoicing-completion-reporting';
import { mergeFranchiseeCompletions } from './invoicing-completion-utils';

describe('invoicing-completion-reporting', () => {
  const completionRows = mergeFranchiseeCompletions(
    [
      {
        id: 'sydney_2026-11',
        franchiseeName: 'Sydney CBD',
        franchiseeId: '10',
        billingMonth: '2026-11',
        totalSignedCustomers: 5,
        invoicedCustomersCount: 3,
        totalInvoicedAmount: 3300,
        noServicesCount: 1,
        cancelledCount: 1,
      },
    ],
    [
      { id: '10', internalId: '10', name: 'Sydney CBD', state: 'NSW', status: 'Active' },
      { id: '2', internalId: '2', name: 'Brisbane North', state: 'QLD', status: 'Active' },
    ],
    [],
    '2026-11'
  );

  const companies = [
    { id: 'c1', franchisee: 'Sydney CBD', status: 'Signed', customerSource: 'Secure Cash' },
    { id: 'c2', franchisee: 'Sydney CBD', status: 'Signed', customerSource: 'Outbound' },
    { id: 'c3', franchisee: 'Sydney CBD', status: 'Signed', campaign: 'Neopost' },
    { id: 'c4', franchisee: 'Brisbane North', status: 'Signed' },
  ];

  const invoices = [
    {
      id: 'inv1',
      companyId: 'c1',
      franchisee: 'Sydney CBD',
      invoiceType: 'Service',
      status: 'Sent',
      partnerChannel: 'Secure Cash' as const,
      totalAmountIncGst: 1100,
      totalAmountExGst: 1000,
    },
    {
      id: 'inv2',
      companyId: 'c2',
      franchisee: 'Sydney CBD',
      invoiceType: 'MP Products',
      status: 'Sent',
      totalAmountIncGst: 2200,
      totalAmountExGst: 2000,
    },
    {
      id: 'inv3',
      companyId: 'c3',
      franchisee: 'Sydney CBD',
      invoiceType: 'Service',
      status: 'Voided',
      totalAmountIncGst: 999,
      totalAmountExGst: 908.18,
    },
    {
      id: 'inv4',
      companyId: 'c4',
      franchisee: 'Brisbane North', // Pending franchisee - must be excluded
      invoiceType: 'Service',
      status: 'Sent',
      totalAmountIncGst: 550,
      totalAmountExGst: 500,
    },
    {
      id: 'inv5',
      companyId: 'c3',
      franchisee: 'Sydney CBD',
      invoiceType: 'MP Shop', // MP Shop - must be excluded
      status: 'Sent',
      totalAmountIncGst: 220,
      totalAmountExGst: 200,
    },
  ];

  it('aggregates partner programs, invoice types, uninvoiced, cancellations, and franchisee totals for completed franchisees only', () => {
    const report = buildInvoicingReporting({
      billingMonth: '2026-11',
      completionRows,
      invoices,
      companies,
    });

    assert.equal(report.franchisees.length, 1);
    assert.equal(report.franchisees[0].franchiseeName, 'Sydney CBD');
    assert.equal(report.totals.customersInvoiced, 3);
    assert.equal(report.totals.invoiceCount, 2);
    assert.equal(report.totals.totalValueIncGst, 3300);
    assert.equal(report.totals.totalValueExGst, 3000);
    assert.equal(report.totals.noServicesCount, 1);
    assert.equal(report.totals.cancellationRequestedCount, 1);
    assert.equal(report.totals.customersNotInvoiced, 1); // 5 signed - 3 invoiced - 1 to cancel = 1

    assert.equal(report.partnerPrograms.length, 2);
    assert.equal(report.partnerPrograms[0].partnerProgram, 'Standard (BAU)');
    assert.equal(report.partnerPrograms[0].totalValueIncGst, 2200);
    assert.equal(report.partnerPrograms[1].partnerProgram, 'Secure Cash');
    assert.equal(report.partnerPrograms[1].totalValueIncGst, 1100);

    assert.equal(report.invoiceTypes.length, 2);
    assert.equal(report.invoiceTypes[0].invoiceType, 'MP Products');
    assert.equal(report.invoiceTypes[1].invoiceType, 'Service');

    const sortedByValueDesc = sortFranchiseeReportingRows(
      report.franchisees,
      'totalValue',
      'desc',
      'inc'
    );
    assert.equal(sortedByValueDesc[0].franchiseeName, 'Sydney CBD');
    assert.equal(sortedByValueDesc[0].customersNotInvoiced, 1);
    assert.equal(sortedByValueDesc[0].noServicesCount, 1);
    assert.equal(sortedByValueDesc[0].cancellationRequestedCount, 1);

    // c3 (signed, Sydney CBD, not invoiced, not cancelled) should be in notInvoicedCustomers
    assert.equal(report.notInvoicedCustomers.length, 1);
    assert.equal(report.notInvoicedCustomers[0].companyId, 'c3');
    assert.equal(report.notInvoicedCustomers[0].reason, 'Uninvoiced');

    // Explicitly reconciled No Services items must always be preserved even if cid appears in invoices
    const withNoServices = buildInvoicingReporting({
      billingMonth: '2026-11',
      completionRows: [
        {
          ...completionRows[0],
          noServicesCount: 2,
          noServicesCustomers: [
            { companyId: 'c1', companyName: 'Acme Co', action: 'no_services' },
            { companyId: 'c3', companyName: 'Gamma Co', action: 'no_services' }, // Only has MP Shop (excluded)
          ],
        },
      ],
      invoices,
      companies,
    });
    const noServiceItems = withNoServices.notInvoicedCustomers.filter((x) => x.reason === 'No Services');
    assert.equal(noServiceItems.length, 2);
    assert.equal(noServiceItems[0].hasInvoiceForMonth, true);
    assert.deepEqual(noServiceItems[0].invoicedTypes, ['Service']);
    assert.equal(noServiceItems[1].hasInvoiceForMonth, false); // MP Shop is excluded
    assert.equal(withNoServices.totals.productOnlyNoServicesCount, 1);
    assert.equal(withNoServices.franchisees[0].productOnlyNoServicesCount, 1);

    const notInvoicedCsv = buildNotInvoicedCsv(report.notInvoicedCustomers);
    assert.ok(notInvoicedCsv.includes('Customer Name,Company ID,Franchisee,State,Partner Program,Reason / Status,Also Invoiced For,Notes'));
    assert.ok(notInvoicedCsv.includes('c3,Sydney CBD,NSW'));

    const cancelCsv = buildCancellationRequestsCsv([
      {
        companyId: 'c5',
        companyName: 'Delta Corp',
        franchiseeName: 'Sydney CBD',
        state: 'NSW',
        cancellationDate: '2026-11-30',
        cancellationReason: 'No longer trading',
        csStageLabel: 'In CS Review',
        csProcessedBy: 'Sarah CS',
      },
    ]);
    assert.ok(cancelCsv.includes('Delta Corp,c5,,Sydney CBD,NSW,2026-11-30,No longer trading,In CS Review,Sarah CS'));
  });
});
