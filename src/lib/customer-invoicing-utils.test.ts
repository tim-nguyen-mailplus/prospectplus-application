import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canViewInvoiceCreationDate } from './lead-permissions';
import {
  getInvoiceCreationDateRaw,
  parseFlexibleDateTimestamp,
  matchesInvoiceCreatedDateRange,
  matchesInvoiceIdQuery,
  sortCustomerInvoicingCompanies,
  HISTORICAL_INVOICE_LOCK_MAX_MONTH,
  extractYearMonthFromDateValue,
  resolveInvoiceBillingMonth,
  isHistoricalLockedBillingMonth,
  isHistoricalLockedInvoice,
  resolveDefaultInvoiceBillingMonth,
} from './customer-invoicing-utils';
import type { Invoice, Lead } from './types';

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-1',
    invoiceTotal: 100,
    invoiceType: 'Service',
    ...overrides,
  };
}

function makeCompany(overrides: Partial<Lead> = {}): Lead {
  return {
    id: 'comp-1',
    companyName: 'Alpha Logistics',
    status: 'Won',
    ...overrides,
  } as Lead;
}

describe('canViewInvoiceCreationDate', () => {
  it('allows admin, superadmin, finance, and finance manager roles', () => {
    assert.equal(canViewInvoiceCreationDate({ role: 'admin' }, false), true);
    assert.equal(canViewInvoiceCreationDate({ role: 'superadmin' as any }, true), true);
    assert.equal(canViewInvoiceCreationDate({ role: 'Finance' }, false), true);
    assert.equal(canViewInvoiceCreationDate({ role: 'Finance Manager' }, false), true);
    assert.equal(canViewInvoiceCreationDate({ activeRole: 'finance' as any }, false), true);
  });

  it('denies franchisee, debt management, sales, and superadmin switched to franchisee', () => {
    assert.equal(canViewInvoiceCreationDate({ role: 'franchisee' as any }, false), false);
    assert.equal(canViewInvoiceCreationDate({ role: 'Debt Management' }, false), false);
    assert.equal(canViewInvoiceCreationDate({ role: 'Sales Manager' }, false), false);
    assert.equal(
      canViewInvoiceCreationDate(
        { role: 'superadmin' as any, activeRole: 'franchisee' as any },
        true
      ),
      false
    );
  });
});

describe('getInvoiceCreationDateRaw & parseFlexibleDateTimestamp', () => {
  it('prefers createdAt over invoiceDate', () => {
    const inv = makeInvoice({
      createdAt: '2026-11-15T10:30:00.000Z',
      invoiceDate: '2026-11-30',
    });
    assert.equal(getInvoiceCreationDateRaw(inv), '2026-11-15T10:30:00.000Z');
  });

  it('falls back to invoiceDate when createdAt is missing', () => {
    const inv = makeInvoice({ invoiceDate: '2026-11-28' });
    assert.equal(getInvoiceCreationDateRaw(inv), '2026-11-28');
  });

  it('parses YYYY-MM-DD, DD/MM/YYYY, Firestore timestamps, and ISO strings', () => {
    const isoTs = parseFlexibleDateTimestamp('2026-11-15T10:30:00.000Z');
    assert.equal(isoTs, Date.parse('2026-11-15T10:30:00.000Z'));

    const ymdTs = parseFlexibleDateTimestamp('2026-11-15');
    assert.equal(ymdTs, new Date(2026, 10, 15).getTime());

    const dmyTs = parseFlexibleDateTimestamp('15/11/2026');
    assert.equal(dmyTs, new Date(2026, 10, 15).getTime());

    const fsTs = parseFlexibleDateTimestamp({ seconds: 1700000000, nanoseconds: 0 });
    assert.equal(fsTs, 1700000000 * 1000);

    assert.equal(parseFlexibleDateTimestamp(''), 0);
    assert.equal(parseFlexibleDateTimestamp(null), 0);
  });
});

describe('matchesInvoiceCreatedDateRange', () => {
  it('returns true when no range is specified', () => {
    assert.equal(matchesInvoiceCreatedDateRange(null, '', ''), true);
    assert.equal(
      matchesInvoiceCreatedDateRange(makeInvoice({ createdAt: '2026-11-10' }), '', ''),
      true
    );
  });

  it('filters out missing invoices when a date bound is active', () => {
    assert.equal(matchesInvoiceCreatedDateRange(null, '2026-11-01', ''), false);
    assert.equal(matchesInvoiceCreatedDateRange(undefined, '', '2026-11-30'), false);
  });

  it('matches inclusive from and to date bounds', () => {
    const inv = makeInvoice({ createdAt: '2026-11-15' });
    assert.equal(matchesInvoiceCreatedDateRange(inv, '2026-11-15', '2026-11-15'), true);
    assert.equal(matchesInvoiceCreatedDateRange(inv, '2026-11-01', '2026-11-14'), false);
    assert.equal(matchesInvoiceCreatedDateRange(inv, '2026-11-16', '2026-11-30'), false);
  });
});

describe('sortCustomerInvoicingCompanies', () => {
  const c1 = makeCompany({ id: 'c1', entityId: '10', companyName: 'Zebra Co', franchisee: 'Sydney' });
  const c2 = makeCompany({ id: 'c2', entityId: '2', companyName: 'Alpha Co', franchisee: 'Melbourne' });
  const c3 = makeCompany({ id: 'c3', entityId: '30', companyName: 'Beta Co', franchisee: 'Brisbane' });

  const monthInvoicesMap: Record<string, Invoice | null> = {
    c1: makeInvoice({ id: 'i1', createdAt: '2026-11-05T08:00:00.000Z' }),
    c2: null,
    c3: makeInvoice({ id: 'i3', createdAt: '2026-11-20T08:00:00.000Z' }),
  };

  const lastInvoicesMap: Record<string, Invoice | null> = {
    c1: makeInvoice({ id: 'l1', invoiceDate: '2026-10-01' }),
    c2: makeInvoice({ id: 'l2', invoiceDate: '2026-10-15' }),
    c3: null,
  };

  it('sorts numerically by companyId', () => {
    const asc = sortCustomerInvoicingCompanies({
      companies: [c1, c2, c3],
      sortColumn: 'companyId',
      sortDirection: 'asc',
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId: {},
      resolveFranchiseeName: (c) => c.franchisee || '',
    });
    assert.deepEqual(
      asc.map((c) => c.id),
      ['c2', 'c1', 'c3']
    );
  });

  it('sorts alphabetically by companyName and franchisee', () => {
    const byName = sortCustomerInvoicingCompanies({
      companies: [c1, c2, c3],
      sortColumn: 'companyName',
      sortDirection: 'asc',
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId: {},
      resolveFranchiseeName: (c) => c.franchisee || '',
    });
    assert.deepEqual(
      byName.map((c) => c.id),
      ['c2', 'c3', 'c1']
    );

    const byFranDesc = sortCustomerInvoicingCompanies({
      companies: [c1, c2, c3],
      sortColumn: 'franchisee',
      sortDirection: 'desc',
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId: {},
      resolveFranchiseeName: (c) => c.franchisee || '',
    });
    assert.deepEqual(
      byFranDesc.map((c) => c.id),
      ['c1', 'c2', 'c3']
    );
  });

  it('sorts by status', () => {
    const byStatus = sortCustomerInvoicingCompanies({
      companies: [c1, c2, c3],
      sortColumn: 'status',
      sortDirection: 'asc',
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId: {},
      resolveFranchiseeName: (c) => c.franchisee || '',
    });
    assert.deepEqual(
      byStatus.map((c) => c.id),
      ['c3', 'c1', 'c2']
    );
  });

  it('sorts by invoiceCreated and lastInvoice with missing dates always at the bottom', () => {
    const createdDesc = sortCustomerInvoicingCompanies({
      companies: [c1, c2, c3],
      sortColumn: 'invoiceCreated',
      sortDirection: 'desc',
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId: {},
      resolveFranchiseeName: (c) => c.franchisee || '',
    });
    assert.deepEqual(
      createdDesc.map((c) => c.id),
      ['c3', 'c1', 'c2']
    );

    const createdAsc = sortCustomerInvoicingCompanies({
      companies: [c1, c2, c3],
      sortColumn: 'invoiceCreated',
      sortDirection: 'asc',
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId: {},
      resolveFranchiseeName: (c) => c.franchisee || '',
    });
    assert.deepEqual(
      createdAsc.map((c) => c.id),
      ['c1', 'c3', 'c2']
    );

    const lastInvDesc = sortCustomerInvoicingCompanies({
      companies: [c1, c2, c3],
      sortColumn: 'lastInvoice',
      sortDirection: 'desc',
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId: {},
      resolveFranchiseeName: (c) => c.franchisee || '',
    });
    assert.deepEqual(
      lastInvDesc.map((c) => c.id),
      ['c2', 'c1', 'c3']
    );
  });
});

describe('matchesInvoiceIdQuery', () => {
  it('returns true when query is empty or whitespace', () => {
    assert.equal(matchesInvoiceIdQuery(null, ''), true);
    assert.equal(matchesInvoiceIdQuery(makeInvoice(), '   '), true);
  });

  it('returns false for null or undefined invoice when query is non-empty', () => {
    assert.equal(matchesInvoiceIdQuery(null, 'INV1380471'), false);
    assert.equal(matchesInvoiceIdQuery(undefined, 'INV1380471'), false);
  });

  it('matches case-insensitively and partially across invoice ID fields', () => {
    const byDocId = makeInvoice({ id: 'abc', invoiceDocumentID: 'INV1380471' });
    assert.equal(matchesInvoiceIdQuery(byDocId, 'INV1380471'), true);
    assert.equal(matchesInvoiceIdQuery(byDocId, 'inv1380471'), true);
    assert.equal(matchesInvoiceIdQuery(byDocId, '1380471'), true);
    assert.equal(matchesInvoiceIdQuery(byDocId, 'INV9999999'), false);

    const byLegacyDocId = makeInvoice({ id: 'abc', documentId: 'INV2000123' });
    assert.equal(matchesInvoiceIdQuery(byLegacyDocId, 'INV2000123'), true);

    const byInvoiceNum = makeInvoice({ id: 'abc', invoiceNum: 'INV3000456' } as any);
    assert.equal(matchesInvoiceIdQuery(byInvoiceNum, 'INV3000456'), true);

    const byInternalId = makeInvoice({ id: 'abc', invoiceInternalID: '987654' });
    assert.equal(matchesInvoiceIdQuery(byInternalId, '987654'), true);

    const byFirestoreId = makeInvoice({ id: 'INV4000789' });
    assert.equal(matchesInvoiceIdQuery(byFirestoreId, 'INV4000789'), true);
  });
});

describe('historical invoice lock (Oct 2026 and earlier)', () => {
  it('extractYearMonthFromDateValue parses YYYY-MM, YYYY-MM-DD, DD/MM/YYYY, and ISO timestamps', () => {
    assert.equal(extractYearMonthFromDateValue('2026-10'), '2026-10');
    assert.equal(extractYearMonthFromDateValue('2026-10-31'), '2026-10');
    assert.equal(extractYearMonthFromDateValue('2026-10-31T00:00:00.000Z'), '2026-10');
    assert.equal(extractYearMonthFromDateValue('31/10/2026'), '2026-10');
    assert.equal(extractYearMonthFromDateValue('1/9/26'), '2026-09');
    assert.equal(extractYearMonthFromDateValue(''), '');
    assert.equal(extractYearMonthFromDateValue(null), '');
  });

  it('isHistoricalLockedBillingMonth locks Oct 2026 and earlier and leaves Nov 2026+ unlocked', () => {
    assert.equal(HISTORICAL_INVOICE_LOCK_MAX_MONTH, '2026-10');
    assert.equal(isHistoricalLockedBillingMonth('2026-10'), true);
    assert.equal(isHistoricalLockedBillingMonth('2026-09'), true);
    assert.equal(isHistoricalLockedBillingMonth('2025-12'), true);
    assert.equal(isHistoricalLockedBillingMonth('2026-11'), false);
    assert.equal(isHistoricalLockedBillingMonth('2026-12'), false);
    assert.equal(isHistoricalLockedBillingMonth(''), false);
    assert.equal(isHistoricalLockedBillingMonth(null), false);
  });

  it('resolveInvoiceBillingMonth prefers billing/period fields over createdAt', () => {
    const invCreatedLater = makeInvoice({
      invoiceDate: '31/10/2026',
      createdAt: '2026-11-02T09:00:00.000Z',
    });
    assert.equal(resolveInvoiceBillingMonth(invCreatedLater), '2026-10');
    assert.equal(isHistoricalLockedInvoice(invCreatedLater), true);
  });

  it('isHistoricalLockedInvoice locks Oct 2026 invoices even with fallback Nov 2026 and unlocks Nov 2026 invoices', () => {
    const octInv = makeInvoice({ invoiceDate: '2026-10-31' });
    assert.equal(isHistoricalLockedInvoice(octInv, '2026-11'), true);

    const novInv = makeInvoice({ invoiceDate: '2026-11-30' });
    assert.equal(isHistoricalLockedInvoice(novInv, '2026-11'), false);

    assert.equal(isHistoricalLockedInvoice(null, '2026-10'), true);
    assert.equal(isHistoricalLockedInvoice(null, '2026-11'), false);
  });

  it('resolveDefaultInvoiceBillingMonth advances past locked billing periods', () => {
    // Dec 8, 2026 (first 2 weeks) normally defaults to Nov 2026, but advances to Dec 2026 when Nov 2026 is locked
    const dec8 = new Date(2026, 11, 8);
    const lockedNov = resolveDefaultInvoiceBillingMonth({
      now: dec8,
      lockedUpToMonth: '2026-11',
      unlockedOverrides: [],
    });
    assert.equal(lockedNov.yearMonth, '2026-12');
    assert.equal(lockedNov.isFirstTwoWeeksRule, true);
    assert.equal(lockedNov.advancedFromLockedPeriod, true);

    // Emergency unlock on Nov 2026 keeps Nov 2026 as the default during the first 2 weeks of Dec
    const unlockedNov = resolveDefaultInvoiceBillingMonth({
      now: dec8,
      lockedUpToMonth: '2026-11',
      unlockedOverrides: ['2026-11'],
    });
    assert.equal(unlockedNov.yearMonth, '2026-11');
    assert.equal(unlockedNov.advancedFromLockedPeriod, false);

    // When only Oct 2026 is locked, Dec 8 defaults to Nov 2026
    const onlyOctLocked = resolveDefaultInvoiceBillingMonth({
      now: dec8,
      lockedUpToMonth: '2026-10',
    });
    assert.equal(onlyOctLocked.yearMonth, '2026-11');
    assert.equal(onlyOctLocked.advancedFromLockedPeriod, false);

    // Dec 20, 2026 (after 1st 2 weeks) defaults to Dec 2026 directly
    const dec20 = new Date(2026, 11, 20);
    const afterTwoWeeks = resolveDefaultInvoiceBillingMonth({
      now: dec20,
      lockedUpToMonth: '2026-11',
    });
    assert.equal(afterTwoWeeks.yearMonth, '2026-12');
    assert.equal(afterTwoWeeks.isFirstTwoWeeksRule, false);
    assert.equal(afterTwoWeeks.advancedFromLockedPeriod, false);

    // Year rollover: Jan 5, 2027 with Dec 2026 locked advances to Jan 2027
    const jan5 = new Date(2027, 0, 5);
    const rollover = resolveDefaultInvoiceBillingMonth({
      now: jan5,
      lockedUpToMonth: '2026-12',
    });
    assert.equal(rollover.yearMonth, '2027-01');
    assert.equal(rollover.advancedFromLockedPeriod, true);
  });
});
