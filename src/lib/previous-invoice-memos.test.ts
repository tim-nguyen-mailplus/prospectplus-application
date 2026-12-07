import test from 'node:test';
import assert from 'node:assert/strict';
import { findPreviousServiceMemoSuggestions } from './previous-invoice-memos';
import type { Invoice } from './types';

function makeInvoice(overrides: Partial<Invoice>): Invoice {
  return {
    id: 'inv-1',
    invoiceDocumentID: 'INV-1001',
    invoiceDate: '30/11/2026',
    periodStartDate: '01/11/2026',
    periodEndDate: '30/11/2026',
    invoiceTotal: '100.00',
    invoiceType: 'Service',
    items: [],
    ...overrides,
  };
}

test('findPreviousServiceMemoSuggestions finds memo from previous month for matching service line', () => {
  const prevInv = makeInvoice({
    invoiceDocumentID: 'INV-2026-11',
    periodEndDate: '30/11/2026',
    items: [
      {
        service: 'Package: Pickup from PO & Lodge Outgoing Mail',
        rate: 10,
        qty: 20,
        totalAmount: 200,
        itemDetails: 'Collect from Level 3 reception',
      },
      {
        service: 'Fuel Surcharge',
        rate: 10,
        qty: 1,
        totalAmount: 10,
        itemDetails: 'Fuel memo should be ignored',
      },
    ],
  });

  const suggestions = findPreviousServiceMemoSuggestions(
    [prevInv],
    [
      {
        id: 'line-1',
        itemCode: 'Package: AMPO & PMPO',
        itemName: 'Package: Pickup from PO & Lodge Outgoing Mail',
        itemType: 'service',
        itemDetails: '',
      },
    ]
  );

  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].lineId, 'line-1');
  assert.equal(suggestions[0].memo, 'Collect from Level 3 reception');
  assert.equal(suggestions[0].sourceMonthLabel, 'Nov 2026');
  assert.equal(suggestions[0].sourceInvoiceNumber, 'INV-2026-11');
});

test('findPreviousServiceMemoSuggestions prefers the most recent previous month memo', () => {
  const novInv = makeInvoice({
    id: 'inv-nov',
    invoiceDocumentID: 'INV-NOV',
    periodEndDate: '30/11/2026',
    items: [
      {
        service: 'AMPO',
        rate: 5,
        qty: 10,
        totalAmount: 50,
        itemDetails: 'November memo',
      },
    ],
  });

  const octInv = makeInvoice({
    id: 'inv-oct',
    invoiceDocumentID: 'INV-OCT',
    periodEndDate: '31/10/2026',
    items: [
      {
        service: 'AMPO',
        rate: 5,
        qty: 10,
        totalAmount: 50,
        itemDetails: 'October memo',
      },
    ],
  });

  const suggestions = findPreviousServiceMemoSuggestions(
    [novInv, octInv],
    [
      {
        id: 'line-ampo',
        itemCode: 'AMPO',
        itemName: 'AMPO',
        itemType: 'service',
        itemDetails: '',
      },
    ]
  );

  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].memo, 'November memo');
  assert.equal(suggestions[0].sourceMonthLabel, 'Nov 2026');
});

test('findPreviousServiceMemoSuggestions skips lines whose current memo already matches and ignores extras', () => {
  const prevInv = makeInvoice({
    items: [
      {
        service: 'AMPO',
        rate: 5,
        qty: 10,
        totalAmount: 50,
        itemDetails: 'PO Box 42',
      },
      {
        service: 'Express Post Satchel',
        rate: 12,
        qty: 2,
        totalAmount: 24,
        itemDetails: 'Adhoc satchel',
      },
    ],
  });

  const suggestions = findPreviousServiceMemoSuggestions(
    [prevInv],
    [
      {
        id: 'line-ampo',
        itemCode: 'AMPO',
        itemName: 'AMPO',
        itemType: 'service',
        itemDetails: 'PO Box 42',
      },
      {
        id: 'line-extra',
        itemCode: 'Express Post Satchel',
        itemName: 'Express Post Satchel',
        itemType: 'extra',
        itemDetails: '',
      },
    ]
  );

  assert.equal(suggestions.length, 0);
});

test('findPreviousServiceMemoSuggestions respects skipLinesWithExistingMemo', () => {
  const prevInv = makeInvoice({
    items: [
      {
        service: 'AMPO',
        rate: 5,
        qty: 10,
        totalAmount: 50,
        itemDetails: 'Old memo',
      },
    ],
  });

  const suggestions = findPreviousServiceMemoSuggestions(
    [prevInv],
    [
      {
        id: 'line-ampo',
        itemCode: 'AMPO',
        itemName: 'AMPO',
        itemType: 'service',
        itemDetails: 'Template memo',
      },
    ],
    { skipLinesWithExistingMemo: true }
  );

  assert.equal(suggestions.length, 0);
});
