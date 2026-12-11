import assert from 'node:assert/strict';
import {
  buildCustomerTerritoryWindows,
  extractViewerFranchiseeIdentity,
  getPreviousYmd,
  hasOutgoingTerritoryOverlapInMonth,
  resolveCustomerBillingWindowForFranchisee,
} from '@/lib/customer-territory-transfer';
import { filterInvoicesByOwnershipPeriod, type FranchiseeOwnershipRecord } from '@/lib/invoice-visibility';
import type { Invoice, Lead, UserProfile } from '@/lib/types';

function makeInvoice(id: string, invoiceDate: string, franchiseeId?: string): Invoice {
  return {
    id,
    documentId: id,
    invoiceDocumentID: id,
    invoiceInternalID: id,
    invoiceDate,
    invoiceTotal: '250.00',
    invoiceURL: '',
    invoiceStatus: 'Open',
    invoiceType: 'Service',
    items: [],
    ...(franchiseeId ? { franchiseeId } : {}),
  };
}

function runTests() {
  let passed = 0;

  // 1. Previous day calculation
  assert.equal(getPreviousYmd('2026-12-15'), '2026-12-14');
  assert.equal(getPreviousYmd('2026-03-01'), '2026-02-28');
  passed++;

  // 2. Mid-month transfer customer (Franchisee A '100' -> Franchisee B '200' effective 2026-12-15)
  const customer: Partial<Lead> = {
    id: 'cust-1',
    companyName: 'Acme Logistics',
    franchisee: 'Sydney CBD',
    franchisee_id: '200',
    currentTerritoryStartDate: '2026-12-15',
    territoryHistory: [
      {
        id: 'tr-1',
        fromFranchiseeId: '100',
        fromFranchiseeName: 'Alexandria',
        toFranchiseeId: '200',
        toFranchiseeName: 'Sydney CBD',
        effectiveDate: '2026-12-15',
        oldFranchiseeLastDay: '2026-12-14',
        reason: 'Relocation',
        createdAt: '2026-12-11T01:00:00.000Z',
      },
    ],
  };

  const windows = buildCustomerTerritoryWindows(customer);
  assert.equal(windows.length, 2);
  assert.equal(windows[0].franchiseeId, '100');
  assert.equal(windows[0].endYmd, '2026-12-14');
  assert.equal(windows[1].franchiseeId, '200');
  assert.equal(windows[1].startYmd, '2026-12-15');
  passed++;

  const oldFranProfile: Partial<UserProfile> = {
    uid: 'u-old',
    activeRole: 'Franchisee',
    franchiseeId: '100',
    franchisee: 'Alexandria',
  };
  const newFranProfile: Partial<UserProfile> = {
    uid: 'u-new',
    activeRole: 'Franchisee',
    franchiseeId: '200',
    franchisee: 'Sydney CBD',
  };
  const adminProfile: Partial<UserProfile> = {
    uid: 'u-admin',
    activeRole: 'admin',
  };

  const oldId = extractViewerFranchiseeIdentity(oldFranProfile);
  const newId = extractViewerFranchiseeIdentity(newFranProfile);

  // 3. Billing window resolution for December 2026 (split month)
  const oldDec = resolveCustomerBillingWindowForFranchisee(customer, oldId.ids, oldId.names, '2026-12');
  assert.ok(oldDec);
  assert.equal(oldDec.role, 'outgoing');
  assert.equal(oldDec.isSplitMonth, true);
  assert.equal(oldDec.periodStartDmy, '01/12/2026');
  assert.equal(oldDec.periodEndDmy, '14/12/2026');

  const newDec = resolveCustomerBillingWindowForFranchisee(customer, newId.ids, newId.names, '2026-12');
  assert.ok(newDec);
  assert.equal(newDec.role, 'current');
  assert.equal(newDec.isSplitMonth, true);
  assert.equal(newDec.periodStartDmy, '15/12/2026');
  assert.equal(newDec.periodEndDmy, '31/12/2026');

  // In January 2027, Old Franchisee is no longer included, New Franchisee gets full month
  assert.equal(resolveCustomerBillingWindowForFranchisee(customer, oldId.ids, oldId.names, '2027-01'), null);
  const newJan = resolveCustomerBillingWindowForFranchisee(customer, newId.ids, newId.names, '2027-01');
  assert.ok(newJan);
  assert.equal(newJan.isSplitMonth, false);
  assert.equal(newJan.periodStartDmy, '01/01/2027');
  assert.equal(newJan.periodEndDmy, '31/01/2027');

  assert.equal(hasOutgoingTerritoryOverlapInMonth(customer, oldId.ids, oldId.names, '2026-12'), true);
  assert.equal(hasOutgoingTerritoryOverlapInMonth(customer, oldId.ids, oldId.names, '2027-01'), false);
  passed++;

  // 4. Invoice visibility isolation
  const franchisees: FranchiseeOwnershipRecord[] = [
    { id: '100', internalId: '100', name: 'Alexandria' },
    { id: '200', internalId: '200', name: 'Sydney CBD' },
  ];

  const invoices: Invoice[] = [
    makeInvoice('INV-LEGACY-NOV', '2026-11-30'), // No franchiseeId (legacy import)
    makeInvoice('INV-OLD-DEC-FINAL', '2026-12-16', '100'), // Raised by Old Franchisee on Dec 16 for Dec 1-14
    makeInvoice('INV-NEW-DEC', '2026-12-31', '200'), // Raised by New Franchisee for Dec 15-31
  ];

  const oldVisible = filterInvoicesByOwnershipPeriod(invoices, oldFranProfile, franchisees, customer);
  assert.deepEqual(
    oldVisible.map((i) => i.id),
    ['INV-LEGACY-NOV', 'INV-OLD-DEC-FINAL']
  );

  const newVisible = filterInvoicesByOwnershipPeriod(invoices, newFranProfile, franchisees, customer);
  assert.deepEqual(
    newVisible.map((i) => i.id),
    ['INV-NEW-DEC']
  );

  const adminVisible = filterInvoicesByOwnershipPeriod(invoices, adminProfile, franchisees, customer);
  assert.deepEqual(
    adminVisible.map((i) => i.id),
    ['INV-LEGACY-NOV', 'INV-OLD-DEC-FINAL', 'INV-NEW-DEC']
  );
  passed++;

  console.log(`All ${passed} customer-territory-transfer tests passed.`);
}

runTests();
