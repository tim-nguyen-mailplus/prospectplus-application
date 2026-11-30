import assert from 'node:assert/strict';
import { computeNetInvoiceMRR } from './cancellation-invoice-calc';
import type { Invoice } from './types';

function makeInvoice(overrides: Partial<Invoice> & Record<string, any>): Invoice {
  return {
    id: overrides.id || `inv-${Math.random().toString(36).slice(2)}`,
    invoiceTotal: 0,
    invoiceType: 'Monthly',
    ...overrides,
  } as Invoice;
}

function runTests() {
  // 1. Empty invoices -> source: 'no_invoices'
  const emptyRes = computeNetInvoiceMRR([], { isSignedCustomer: false });
  assert.equal(emptyRes.source, 'no_invoices');
  assert.equal(emptyRes.avgMonthlyInvoice, 0);
  assert.equal(emptyRes.monthsFound, 0);
  assert.equal(emptyRes.lastInvoiceDate, null);
  assert.equal(emptyRes.lastInvoiceValue, null);

  // 2. Standard 3-month average excluding cancellation month + partial credit memo deduction
  const invoices: Invoice[] = [
    makeInvoice({ id: '1', invoiceDate: '2026-07-01', invoiceTotal: 600 }),
    makeInvoice({ id: '2', invoiceDate: '2026-08-01', invoiceTotal: 550, creditAmountTotalIncGst: 110 }), // Net 440
    makeInvoice({ id: '3', invoiceDate: '2026-09-01', invoiceTotal: 500, creditMemos: [{ amountIncGst: 50 }] }), // Net 450
    makeInvoice({ id: '4', invoiceDate: '2026-10-01', invoiceTotal: 610 }), // Net 610
    makeInvoice({ id: '5', invoiceDate: '2026-11-05', invoiceTotal: 200 }), // Cancellation month (excluded)
    makeInvoice({ id: '6', invoiceDate: '2026-12-01', invoiceTotal: 999 }), // Future month (excluded)
  ];

  const res = computeNetInvoiceMRR(invoices, { referenceDate: '2026-11-10', isSignedCustomer: true });
  assert.equal(res.source, 'invoice_net');
  assert.equal(res.monthsFound, 3);
  assert.deepEqual(res.monthsUsed, ['2026-10', '2026-09', '2026-08']);
  // (610 + 450 + 440) / 3 = 1500 / 3 = 500
  assert.equal(res.avgMonthlyInvoice, 500);
  // Gross: (610 + 500 + 550) / 3 = 1660 / 3 = 553.33
  assert.equal(res.grossAvgMonthlyInvoice, 553.33);
  // Credits: (0 + 50 + 110) = 160 -> avg 53.33
  assert.equal(res.totalCreditMemosIncGst, 160);
  assert.equal(res.avgMonthlyCreditMemo, 53.33);
  // Last invoice across all non-void invoices (id: '6' on 2026-12-01)
  assert.equal(res.lastInvoiceDate, '2026-12-01');
  assert.equal(res.lastInvoiceValue, 999);
  assert.equal(res.lastInvoiceNetValue, 999);

  // 3. Full credit memo via status === 'Credited' + Void invoice exclusion
  const creditedAndVoid: Invoice[] = [
    makeInvoice({ id: '10', invoiceDate: '2026-09-01', invoiceTotal: 400, invoiceStatus: 'Credited' }),
    makeInvoice({ id: '11', invoiceDate: '2026-09-15', invoiceTotal: 300, invoiceStatus: 'Void' }),
    makeInvoice({ id: '12', invoiceDate: '2026-10-01', invoiceTotal: 300, creditAmountTotalIncGst: 300 }),
    makeInvoice({ id: '13', invoiceDate: '2026-11-01', invoiceTotal: 100 }),
  ];

  const resCredited = computeNetInvoiceMRR(creditedAndVoid, { referenceDate: '2026-11-15' });
  assert.equal(resCredited.source, 'invoice_net');
  assert.equal(resCredited.monthsFound, 2);
  assert.equal(resCredited.avgMonthlyInvoice, 0);
  assert.equal(resCredited.totalCreditMemosIncGst, 700);
  assert.equal(resCredited.invoicesCount, 3); // Void excluded

  // 4. Single billing month fallback (when no prior months exist)
  const singleMonth: Invoice[] = [
    makeInvoice({ id: '20', invoiceDate: '15/10/2026', invoiceTotal: '330.00' }),
  ];
  const resSingle = computeNetInvoiceMRR(singleMonth);
  assert.equal(resSingle.source, 'invoice_net');
  assert.equal(resSingle.monthsFound, 1);
  assert.equal(resSingle.avgMonthlyInvoice, 330);

  console.log('All cancellation-invoice-calc tests passed!');
}

runTests();
