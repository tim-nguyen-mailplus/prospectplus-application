import assert from 'node:assert/strict';
import {
  resolveServiceAccountingCodes,
  calculateFranchiseeBillFromInvoice,
} from './accounting-types';
import { buildCreditMemoJournalEntry } from './accounting-server';
import {
  filterCustomerInvoices,
  filterCustomerCreditMemos,
  computeFinancialReport,
  buildPnLLedger,
} from './financial-reporting-helper';

// 1. GL Code Resolution
const resGoods = resolveServiceAccountingCodes({ itemName: 'Approved Credits for Customer Goods' });
assert.equal(resGoods.revenueAccountCode, '5200');
assert.equal(resGoods.revenueAccountName, 'Approved Credits for Customer Goods (COGS)');

const resResource = resolveServiceAccountingCodes({ itemName: 'Resource' });
assert.equal(resResource.revenueAccountCode, '4600');
assert.equal(resResource.revenueAccountName, 'Franchise Territory Income – On Charges');

// 2. Zero Franchisee Commission Enforcement
const billResult = calculateFranchiseeBillFromInvoice({
  invoiceId: 'INV-RES-1',
  invoiceData: {
    invoiceDate: '2026-10-15',
    franchiseeId: 'F-100',
    franchiseeName: 'Test Franchisee',
    companyId: 'C-100',
    companyName: 'Test Company',
    items: [
      { service: 'Resource', qty: 1, rate: 200, totalAmount: 200 },
      { service: 'AMPO - Mail Pickup & Delivery', qty: 1, rate: 100, totalAmount: 100 },
    ],
  },
  franchiseeData: { commissionRate: 70 },
});

assert.ok(billResult.bill, 'Bill should be generated for mixed invoice');
const resourceLine = billResult.bill.lines.find((l) => l.itemName === 'Resource');
assert.equal(resourceLine, undefined, 'Resource is excluded from franchisee commission bills');

const ampoLine = billResult.bill.lines.find((l) => l.itemName.includes('AMPO'));
assert.ok(ampoLine, 'AMPO line should exist');
assert.equal(ampoLine!.billLineTotalExGst, 70);
assert.equal(billResult.bill.billSubtotalExGst, 70);

// 3. Credit Memo Journal Entry posts Approved Credits for Customer Goods to 5200
const je = buildCreditMemoJournalEntry({
  creditMemoDocId: 'CM-TEST-1',
  creditMemoNumber: 'CM99999',
  creditDate: '2026-10-20',
  creditMonth: '2026-10',
  linkedInvoiceId: '500001',
  linkedBillId: '',
  companyId: 'C-100',
  customerId: 'C-100',
  customerName: 'Test Company',
  franchiseeId: 'F-100',
  franchiseeName: 'Test Franchisee',
  amountExGst: 100,
  gstAmount: 10,
  amountIncGst: 110,
  lines: [
    {
      lineNumber: 1,
      itemName: 'Approved Credits for Customer Goods',
      itemRate: 100,
      quantity: 1,
      amountExGst: 100,
      taxItem: 'GST',
      gstAmount: 10,
      amountIncGst: 110,
    },
  ],
});

const cogsDebit = je.lines.find((l) => l.accountCode === '5200');
assert.ok(cogsDebit, 'Journal Entry should debit 5200');
assert.equal(cogsDebit!.debit, 100);
assert.equal(cogsDebit!.accountType, 'Expense');
assert.equal(je.totalDebit, je.totalCredit);

// 4. Financial Management Exclusions
const sampleInvoices = [
  {
    id: 'INV-ONLY-RES',
    documentId: 'INV-ONLY-RES',
    invoiceDate: '2026-10-10',
    invoiceType: 'Service',
    invoiceTotal: 220,
    subtotalExGst: 200,
    franchiseeId: 'F-100',
    franchiseeName: 'Test Franchisee',
    customerId: 'C-1',
    customerName: 'Cust 1',
    items: [{ service: 'Resource', qty: 1, rate: 200, totalAmount: 200 }],
  },
  {
    id: 'INV-MIXED',
    documentId: 'INV-MIXED',
    invoiceDate: '2026-10-11',
    invoiceType: 'Service',
    invoiceTotal: 330,
    subtotalExGst: 300,
    franchiseeId: 'F-100',
    franchiseeName: 'Test Franchisee',
    customerId: 'C-2',
    customerName: 'Cust 2',
    items: [
      { service: 'Resource', qty: 1, rate: 200, totalAmount: 200 },
      { service: 'AMPO', qty: 1, rate: 100, totalAmount: 100 },
    ],
  },
];

const filteredInvs = filterCustomerInvoices(sampleInvoices as any);
assert.equal(filteredInvs.length, 1, 'Resource-only invoice must be dropped');
assert.equal(filteredInvs[0].id, 'INV-MIXED');
assert.equal((filteredInvs[0].items as any[]).length, 1);

const report = computeFinancialReport(sampleInvoices as any, [], new Map());
assert.equal(report.kpis.totalInvoicedExGst, 100);
assert.equal(report.byInvoiceType.reduce((s, r) => s + r.invoicesCount, 0), 1);

const sampleCMs = [
  {
    id: 'CM-NON-CUST',
    creditMemoNumber: 'CM1',
    creditDate: '2026-10-12',
    creditMonth: '2026-10',
    amountExGst: 50,
    gstAmount: 5,
    amountIncGst: 55,
    lines: [
      {
        lineNumber: 1,
        itemName: 'Approved Credits for Customer Goods',
        itemRate: 50,
        quantity: 1,
        amountExGst: 50,
        taxItem: 'GST',
        gstAmount: 5,
        amountIncGst: 55,
      },
    ],
  },
  {
    id: 'CM-CUST',
    creditMemoNumber: 'CM2',
    creditDate: '2026-10-13',
    creditMonth: '2026-10',
    amountExGst: 25,
    gstAmount: 2.5,
    amountIncGst: 27.5,
    lines: [
      {
        lineNumber: 1,
        itemName: 'AMPO',
        itemRate: 25,
        quantity: 1,
        amountExGst: 25,
        taxItem: 'GST',
        gstAmount: 2.5,
        amountIncGst: 27.5,
      },
    ],
  },
];

const filteredCMs = filterCustomerCreditMemos(sampleCMs as any);
assert.equal(filteredCMs.length, 1);
assert.equal(filteredCMs[0].id, 'CM-CUST');

const pnl = buildPnLLedger(sampleInvoices as any, [], sampleCMs as any, new Map());
assert.equal(pnl.totals.invoicesCount, 1);
assert.equal(pnl.totals.creditMemosCount, 1);
assert.equal(pnl.totals.grossSubtotalExGst, 100);
assert.equal(pnl.totals.creditMemosExGst, 25);

console.log('✅ non-customer-items.test.ts passed!');
