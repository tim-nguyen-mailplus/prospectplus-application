import assert from 'node:assert/strict';
import {
  filterInvoicesByOwnershipPeriod,
  getOwnershipVisibilityForFranchisee,
  normalizeToYmd,
  type FranchiseeOwnershipRecord,
} from '@/lib/invoice-visibility';
import type { Invoice, Lead, UserProfile } from '@/lib/types';

function makeInvoice(id: string, invoiceDate: string): Invoice {
  return {
    id,
    documentId: id,
    invoiceDocumentID: id,
    invoiceInternalID: id,
    invoiceDate,
    invoiceTotal: '100.00',
    invoiceURL: '',
    invoiceStatus: 'Paid In Full',
    invoiceType: 'Service',
    items: [],
  };
}

function runTests() {
  let passed = 0;

  // 1. Date normalization (ISO, YYYY-MM-DD, DD/MM/YYYY)
  assert.equal(normalizeToYmd('2026-12-07'), '2026-12-07');
  assert.equal(normalizeToYmd('07/12/2026'), '2026-12-07');
  assert.equal(normalizeToYmd('1/2/2026'), '2026-02-01');
  // 2026-12-06T20:00:00.000Z is 2026-12-07 07:00:00 AEDT in Australia/Sydney
  assert.equal(normalizeToYmd('2026-12-06T20:00:00.000Z'), '2026-12-07');
  passed++;

  const alexandria: FranchiseeOwnershipRecord = {
    id: '101',
    internalId: '101',
    name: 'Alexandria',
    currentOwnerUserId: 'shanon-uid',
    ownershipHistory: [
      {
        userId: 'old-owner-uid',
        ownerName: 'Previous Owner',
        personalEmail: 'old.owner@personal.com',
        sharedEmail: 'alexandria@mailplus.com.au',
        startDate: '2024-01-01T00:00:00.000Z',
        endDate: '2026-12-01T00:00:00.000Z', // 2026-12-01 in Sydney
      },
      {
        userId: 'shanon-uid',
        ownerName: 'Shanon',
        sharedEmail: 'alexandria@mailplus.com.au',
        startDate: '2026-12-01T00:00:00.000Z',
      },
    ],
  };

  const company: Partial<Lead> = {
    id: 'comp-1',
    companyName: 'Test Customer',
    franchisee: 'Alexandria',
    franchisee_id: '101',
  };

  const invoices: Invoice[] = [
    makeInvoice('INV-OLD-1', '2026-11-15'),
    makeInvoice('INV-OLD-2', '30/11/2026'),
    makeInvoice('INV-HANDOVER', '2026-12-01'),
    makeInvoice('INV-NEW-1', '2026-12-05'),
  ];

  // 2. New owner (Shanon) only sees invoices on or after startDate (2026-12-01)
  const shanonProfile: Partial<UserProfile> = {
    uid: 'shanon-uid',
    email: 'alexandria@mailplus.com.au',
    activeRole: 'Franchisee',
    franchisee: 'Alexandria',
    franchiseeId: '101',
  };
  const shanonVisible = filterInvoicesByOwnershipPeriod(
    invoices,
    shanonProfile,
    [alexandria],
    company
  );
  assert.deepEqual(
    shanonVisible.map((i) => i.id),
    ['INV-HANDOVER', 'INV-NEW-1']
  );
  passed++;

  // 3. New owner with only pre-takeover invoices sees blank list
  const preTakeoverOnly = [makeInvoice('INV-OLD-1', '2026-11-15')];
  assert.deepEqual(
    filterInvoicesByOwnershipPeriod(preTakeoverOnly, shanonProfile, [alexandria], company),
    []
  );
  passed++;

  // 4. Former owner (using historicalFranchiseeIds + ownershipHistory) only sees invoices <= endDate
  const oldOwnerProfile: Partial<UserProfile> = {
    uid: 'old-owner-uid',
    email: 'old.owner@personal.com',
    activeRole: 'Franchisee',
    historicalFranchiseeIds: ['101'],
  };
  const oldOwnerVisible = filterInvoicesByOwnershipPeriod(
    invoices,
    oldOwnerProfile,
    [alexandria],
    company
  );
  assert.deepEqual(
    oldOwnerVisible.map((i) => i.id),
    ['INV-OLD-1', 'INV-OLD-2', 'INV-HANDOVER']
  );
  passed++;

  // 5. Former owner matched by historicalFranchiseeIds fallback even if userId in history was 'unknown'
  const alexandriaLegacyHistory: FranchiseeOwnershipRecord = {
    id: '101',
    internalId: '101',
    name: 'Alexandria',
    currentOwnerUserId: 'shanon-uid',
    ownershipHistory: [
      {
        userId: 'unknown',
        ownerName: 'Previous Owner',
        startDate: '2024-01-01T00:00:00.000Z',
        endDate: '2026-12-01T00:00:00.000Z',
      },
    ],
  };
  assert.deepEqual(
    filterInvoicesByOwnershipPeriod(
      invoices,
      oldOwnerProfile,
      [alexandriaLegacyHistory],
      company
    ).map((i) => i.id),
    ['INV-OLD-1', 'INV-OLD-2', 'INV-HANDOVER']
  );
  // And Shanon still derives her startDate from the prior owner's endDate
  assert.deepEqual(
    filterInvoicesByOwnershipPeriod(
      invoices,
      shanonProfile,
      [alexandriaLegacyHistory],
      company
    ).map((i) => i.id),
    ['INV-HANDOVER', 'INV-NEW-1']
  );
  passed++;

  // 6. Head Office / Admin / Finance users see ALL invoices with no date restriction
  for (const role of ['admin', 'Finance', 'Finance Manager', 'Head Office', 'superadmin']) {
    const hoProfile: Partial<UserProfile> = {
      uid: `ho-${role}`,
      activeRole: role as any,
    };
    const hoVisible = filterInvoicesByOwnershipPeriod(
      invoices,
      hoProfile,
      [alexandria],
      company
    );
    assert.equal(hoVisible.length, invoices.length, `Role ${role} should see all invoices`);
  }
  passed++;

  // 7. Franchisee without ownershipHistory has unrestricted visibility
  const normalFranchisee: FranchiseeOwnershipRecord = {
    id: '202',
    internalId: '202',
    name: 'Bondi',
    currentOwnerUserId: 'bondi-uid',
    ownershipHistory: [],
  };
  const vis = getOwnershipVisibilityForFranchisee(
    { uid: 'bondi-uid', activeRole: 'Franchisee' },
    normalFranchisee
  );
  assert.equal(vis.restricted, false);
  passed++;

  // 8. Merged territory: company still has legacy deleted franchisee_id ('1818654')
  //    but franchisee name is 'Alexandria', so it resolves Alexandria (2086652) ownershipHistory
  const mergedWaterlooCompany: Partial<Lead> = {
    id: 'comp-merged-1',
    companyName: 'Waterloo Merged Customer',
    franchisee: 'Alexandria',
    franchisee_id: '1818654',
  };
  assert.deepEqual(
    filterInvoicesByOwnershipPeriod(
      invoices,
      shanonProfile,
      [alexandria],
      mergedWaterlooCompany
    ).map((i) => i.id),
    ['INV-HANDOVER', 'INV-NEW-1']
  );
  assert.deepEqual(
    filterInvoicesByOwnershipPeriod(
      invoices,
      oldOwnerProfile,
      [alexandria],
      mergedWaterlooCompany
    ).map((i) => i.id),
    ['INV-OLD-1', 'INV-OLD-2', 'INV-HANDOVER']
  );
  passed++;

  // 9. Embedded creditMemos and payments before 2026-12-01 are stripped for Shannon
  const invoiceWithMixedCreditsAndPayments = {
    ...makeInvoice('INV-NEW-MIXED', '2026-12-05'),
    creditMemos: [
      { id: 'CM-PRE', creditMemoDate: '2026-11-28', amountIncGst: 20 },
      { id: 'CM-POST', creditMemoDate: '2026-12-06', amountIncGst: 10 },
    ],
    payments: [
      { id: 'PAY-PRE', paymentDate: '2026-11-30', amount: 50 },
      { id: 'PAY-POST', paymentDate: '2026-12-06', amount: 100 },
    ],
  } as any;

  const shanonMixed = filterInvoicesByOwnershipPeriod(
    [invoiceWithMixedCreditsAndPayments],
    shanonProfile,
    [alexandria],
    company
  )[0] as any;
  assert.deepEqual(
    shanonMixed.creditMemos.map((c: any) => c.id),
    ['CM-POST']
  );
  assert.deepEqual(
    shanonMixed.payments.map((p: any) => p.id),
    ['PAY-POST']
  );

  // Head Office still sees all embedded credits and payments
  const hoMixed = filterInvoicesByOwnershipPeriod(
    [invoiceWithMixedCreditsAndPayments],
    { uid: 'ho-1', activeRole: 'admin' },
    [alexandria],
    company
  )[0] as any;
  assert.equal(hoMixed.creditMemos.length, 2);
  assert.equal(hoMixed.payments.length, 2);
  passed++;

  console.log(`All ${passed} invoice-visibility test groups passed.`);
}

runTests();
