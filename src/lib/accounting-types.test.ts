import { describe, it, expect } from 'vitest';
import { calculateFranchiseeBillFromInvoice } from './accounting-types';

describe('calculateFranchiseeBillFromInvoice', () => {
  it('calculates $70 franchisee bill for a $100 service under "Percentage of Sales - Franchisee Defined" at 70% commission', () => {
    const { bill, accrualJournalEntry, paymentJournalEntry } =
      calculateFranchiseeBillFromInvoice({
        invoiceId: 'INV-9001',
        invoiceData: {
          id: 'INV-9001',
          invoiceDocumentID: 'INV-9001',
          companyId: 'COMP-1',
          customerId: 'CUST-1',
          companyName: 'Acme Corp',
          franchiseeId: 'FRAN-10',
          franchiseeName: 'MailPlus Sydney CBD',
          billingMonth: '2026-11',
          invoiceStatus: 'Open',
          items: [
            {
              itemId: '501',
              itemCode: 'AMPO',
              itemName: 'Pick up and Delivery from PO',
              qty: 1,
              rate: 100.0,
              totalAmount: 100.0,
              gstApplicable: 'Yes',
            },
          ],
        },
        franchiseeData: {
          internalId: 'FRAN-10',
          name: 'MailPlus Sydney CBD',
          commissionRate: 0.7, // 70%
        },
        servicesCatalog: [
          {
            id: '501',
            code: 'AMPO',
            netsuiteItemName: 'Pick up and Delivery from PO',
            category: 'Postal',
            partnerCommissionModel: 'Percentage of Sales - Franchisee Defined',
            revenueAccountCode: '4100',
            commissionAccountCode: '5100',
          },
        ],
      });

    expect(bill.id).toBe('BILL-INV-9001');
    expect(bill.customerInvoiceSubtotalExGst).toBe(100.0);
    expect(bill.customerInvoiceTotalIncGst).toBe(110.0);
    expect(bill.billSubtotalExGst).toBe(70.0);
    expect(bill.billGstTotal).toBe(7.0);
    expect(bill.billTotalIncGst).toBe(77.0);
    expect(bill.franchisorRetainedExGst).toBe(30.0);
    expect(bill.status).toBe('Awaiting Customer Payment');
    expect(paymentJournalEntry).toBeNull();

    // Accrual GL Journal Entry is balanced ($110 AR + $77 AP = $187 Debits and Credits)
    expect(accrualJournalEntry.totalDebit).toBe(187.0);
    expect(accrualJournalEntry.totalCredit).toBe(187.0);
    expect(bill.lines[0].revenueAccountCode).toBe('4100');
    expect(bill.lines[0].commissionAccountCode).toBe('5100');
  });

  it('automatically marks the linked franchisee bill as Paid and creates settlement GL entries when customer pays the main invoice', () => {
    const { bill, paymentJournalEntry } = calculateFranchiseeBillFromInvoice({
      invoiceId: 'INV-9002',
      invoiceData: {
        id: 'INV-9002',
        invoiceDocumentID: 'INV-9002',
        companyId: 'COMP-1',
        customerId: 'CUST-1',
        companyName: 'Acme Corp',
        franchiseeId: 'FRAN-10',
        franchiseeName: 'MailPlus Sydney CBD',
        billingMonth: '2026-11',
        invoiceStatus: 'Paid',
        items: [
          {
            itemId: '501',
            itemCode: 'AMPO',
            itemName: 'Pick up and Delivery from PO',
            qty: 2,
            rate: 50.0,
            totalAmount: 100.0,
            gstApplicable: 'Yes',
          },
          {
            itemId: '10909',
            itemCode: 'Admin Fee',
            itemName: 'Account Administration Fee',
            qty: 1,
            rate: 9.0,
            totalAmount: 9.0,
            gstApplicable: 'Yes',
          },
        ],
      },
      franchiseeData: {
        internalId: 'FRAN-10',
        name: 'MailPlus Sydney CBD',
        commissionRate: 70, // 70%
      },
      servicesCatalog: [
        {
          id: '501',
          code: 'AMPO',
          netsuiteItemName: 'Pick up and Delivery from PO',
          partnerCommissionModel: 'Percentage of Sales - Franchisee Defined',
        },
        {
          id: '10909',
          code: 'Admin Fee',
          netsuiteItemName: 'Account Administration Fee',
          partnerCommissionModel: 'No Franchisee Commission',
        },
      ],
    });

    // $100 service -> $70 commission; $9 Admin Fee -> $0 commission
    expect(bill.customerInvoiceSubtotalExGst).toBe(109.0);
    expect(bill.billSubtotalExGst).toBe(70.0);
    expect(bill.franchisorRetainedExGst).toBe(39.0); // $30 margin + $9 admin fee
    expect(bill.status).toBe('Paid');
    expect(bill.amountPaidIncGst).toBe(77.0);
    expect(bill.amountOutstandingIncGst).toBe(0);

    expect(paymentJournalEntry).not.toBeNull();
    expect(paymentJournalEntry?.totalDebit).toBe(paymentJournalEntry?.totalCredit);
  });

  it('applies the Franchisee Commission Defined structure (e.g. 70%) to Fuel Surcharge line items as well', () => {
    const { bill, accrualJournalEntry } = calculateFranchiseeBillFromInvoice({
      invoiceId: 'INV-9003',
      invoiceData: {
        id: 'INV-9003',
        invoiceDocumentID: 'INV-9003',
        companyId: 'COMP-1',
        customerId: 'CUST-1',
        companyName: 'Acme Corp',
        franchiseeId: 'FRAN-10',
        franchiseeName: 'Waterloo',
        billingMonth: '2026-11',
        invoiceStatus: 'Open',
        items: [
          {
            itemId: '501',
            itemCode: 'AMPO',
            itemName: 'Pick up and Delivery from PO',
            qty: 1,
            rate: 100.0,
            totalAmount: 100.0,
            gstApplicable: 'Yes',
          },
          {
            itemId: 'fuel_surcharge',
            itemCode: 'Fuel Surcharge',
            itemName: 'Fuel Surcharge',
            qty: 1,
            rate: 10.0,
            totalAmount: 10.0,
            gstApplicable: 'Yes',
          },
        ],
      },
      franchiseeData: {
        internalId: 'FRAN-10',
        name: 'Waterloo',
        commissionRate: 70, // 70%
      },
      servicesCatalog: [
        {
          id: '501',
          code: 'AMPO',
          netsuiteItemName: 'Pick up and Delivery from PO',
          partnerCommissionModel: 'Percentage of Sales - Franchisee Defined',
        },
      ],
    });

    // $100 service -> $70 commission; $10 Fuel Surcharge -> $7.00 commission (70% Franchisee Defined)
    expect(bill.customerInvoiceSubtotalExGst).toBe(110.0);
    expect(bill.billSubtotalExGst).toBe(77.0); // $70.00 + $7.00
    expect(bill.franchisorRetainedExGst).toBe(33.0); // $30.00 + $3.00
    const fuelLine = bill.lines.find((l) => l.itemId === 'fuel_surcharge');
    expect(fuelLine).toBeDefined();
    expect(fuelLine?.commissionModel).toBe('Percentage of Sales - Franchisee Defined');
    expect(fuelLine?.commissionRateApplied).toBe(70);
    expect(fuelLine?.billLineTotalExGst).toBe(7.0);
    expect(fuelLine?.franchisorRetainedExGst).toBe(3.0);
    expect(fuelLine?.revenueAccountCode).toBe('4500');
    expect(fuelLine?.commissionAccountCode).toBe('5110');
    expect(accrualJournalEntry.totalDebit).toBe(accrualJournalEntry.totalCredit);
  });
});

