import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockQueries = vi.hoisted(() => ({
  collectionGroupContacts: [] as any[],
  companiesCustomerPhone: [] as any[],
  companiesAccountsPhone: [] as any[],
  leadsCustomerPhone: [] as any[],
  csRequests: [] as any[],
  parentDocs: new Map<string, any>(),
  subContacts: new Map<string, any[]>(),
  delayMs: 0,
}));

function makeDoc(id: string, data: Record<string, any>, parentCol?: string, parentId?: string) {
  return {
    id,
    exists: true,
    data: () => data,
    ref: {
      parent: {
        parent: parentCol && parentId
          ? {
              id: parentId,
              parent: { id: parentCol },
              get: async () => {
                const pData = mockQueries.parentDocs.get(`${parentCol}/${parentId}`);
                return pData
                  ? { id: parentId, exists: true, data: () => pData }
                  : { id: parentId, exists: false, data: () => undefined };
              },
            }
          : null,
      },
    },
  };
}

vi.mock('@/lib/firebase-admin', () => ({
  adminApp: {},
}));

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collectionGroup: (name: string) => ({
      where: (_field: string, _op: string, _val: any) => ({
        limit: (_n: number) => ({
          get: async () => {
            if (mockQueries.delayMs > 0) {
              await new Promise((r) => setTimeout(r, mockQueries.delayMs));
            }
            if (name === 'contacts') {
              return { empty: mockQueries.collectionGroupContacts.length === 0, docs: mockQueries.collectionGroupContacts };
            }
            return { empty: true, docs: [] };
          },
        }),
      }),
    }),
    collection: (name: string) => ({
      where: (field: string, _op: string, _val: any) => ({
        limit: (_n: number) => ({
          get: async () => {
            if (mockQueries.delayMs > 0) {
              await new Promise((r) => setTimeout(r, mockQueries.delayMs));
            }
            if (name === 'companies' && field === 'customerPhone') {
              return { empty: mockQueries.companiesCustomerPhone.length === 0, docs: mockQueries.companiesCustomerPhone };
            }
            if (name === 'companies' && field === 'accountsPhone') {
              return { empty: mockQueries.companiesAccountsPhone.length === 0, docs: mockQueries.companiesAccountsPhone };
            }
            if (name === 'leads' && field === 'customerPhone') {
              return { empty: mockQueries.leadsCustomerPhone.length === 0, docs: mockQueries.leadsCustomerPhone };
            }
            if (name === 'cs_requests' && field === 'contactPhone') {
              return { empty: mockQueries.csRequests.length === 0, docs: mockQueries.csRequests };
            }
            return { empty: true, docs: [] };
          },
        }),
      }),
      doc: (docId: string) => ({
        collection: (subCol: string) => ({
          limit: (_n: number) => ({
            get: async () => {
              if (subCol === 'contacts') {
                const items = mockQueries.subContacts.get(`${name}/${docId}`) || [];
                return { empty: items.length === 0, docs: items };
              }
              return { empty: true, docs: [] };
            },
          }),
        }),
      }),
    }),
  }),
}));

import { lookupCallerByPhoneServer } from './caller-lookup';

describe('lookupCallerByPhoneServer', () => {
  beforeEach(() => {
    mockQueries.collectionGroupContacts = [];
    mockQueries.companiesCustomerPhone = [];
    mockQueries.companiesAccountsPhone = [];
    mockQueries.leadsCustomerPhone = [];
    mockQueries.csRequests = [];
    mockQueries.parentDocs.clear();
    mockQueries.subContacts.clear();
    mockQueries.delayMs = 0;
  });

  it('returns exact contact name and business name when matched via contacts subcollection under a company', async () => {
    mockQueries.parentDocs.set('companies/comp-1', {
      companyName: 'Parcel Post',
      prospectPlusId: 'MP123ABC',
    });
    mockQueries.collectionGroupContacts = [
      makeDoc(
        'contact-1',
        { name: 'Jane', title: 'Operations Manager', phone: '0412345678' },
        'companies',
        'comp-1'
      ),
    ];

    const res = await lookupCallerByPhoneServer('+61 412 345 678');
    expect(res.found).toBe(true);
    expect(res.contactName).toBe('Jane');
    expect(res.businessName).toBe('Parcel Post');
    expect(res.customerName).toBe('Parcel Post');
    expect(res.recordType).toBe('company');
    expect(res.recordId).toBe('comp-1');
    expect(res.prospectPlusId).toBe('MP123ABC');
    expect(res.contactTitle).toBe('Operations Manager');
    expect(res.matchSource).toBe('contacts_subcollection');
  });

  it('prioritizes active company match over lead match', async () => {
    mockQueries.parentDocs.set('companies/comp-1', {
      companyName: 'Parcel Post Pty Ltd',
      prospectPlusId: 'MP999',
    });
    mockQueries.collectionGroupContacts = [
      makeDoc('c-lead', { name: 'Old Lead Contact', phone: '0412345678' }, 'leads', 'lead-1'),
      makeDoc('c-comp', { name: 'Jane Doe', phone: '0412345678' }, 'companies', 'comp-1'),
    ];

    const res = await lookupCallerByPhoneServer('0412345678');
    expect(res.found).toBe(true);
    expect(res.recordType).toBe('company');
    expect(res.contactName).toBe('Jane Doe');
    expect(res.businessName).toBe('Parcel Post Pty Ltd');
  });

  it('resolves primary contact name when matched via company customerPhone', async () => {
    mockQueries.companiesCustomerPhone = [
      makeDoc('comp-2', {
        companyName: 'Acme Logistics',
        customerPhone: '0298765432',
        prospectPlusId: 'MP555',
      }),
    ];
    mockQueries.subContacts.set('companies/comp-2', [
      makeDoc('c-1', { name: 'Bob', isPrimary: false, phone: '0400111222' }),
      makeDoc('c-2', { name: 'Alice Smith', isPrimary: true, title: 'Director', phone: '02 9876 5432' }),
    ]);

    const res = await lookupCallerByPhoneServer('+61298765432');
    expect(res.found).toBe(true);
    expect(res.contactName).toBe('Alice Smith');
    expect(res.businessName).toBe('Acme Logistics');
    expect(res.matchSource).toBe('company_customer_phone');
  });

  it('returns found: false when no records match', async () => {
    const res = await lookupCallerByPhoneServer('0499888777');
    expect(res.found).toBe(false);
    expect(res.contactName).toBeNull();
    expect(res.businessName).toBeNull();
    expect(res.customerName).toBeNull();
  });

  it('returns timedOut: true within timeoutMs when Firestore is slow', async () => {
    mockQueries.delayMs = 150;
    const res = await lookupCallerByPhoneServer('0412345678', { timeoutMs: 25 });
    expect(res.found).toBe(false);
    expect(res.timedOut).toBe(true);
  });

  it('normalizes incoming +61 and non-+61 numbers against stored numbers with or without +61', async () => {
    const { getAustralianPhoneVariations, phonesMatch } = await import('@/lib/phone-utils');

    const cases = [
      { incoming: '+61412345678', stored: '0412345678' },
      { incoming: '0412345678', stored: '+61412345678' },
      { incoming: '61412345678', stored: '0412 345 678' },
      { incoming: '412345678', stored: '+61 412 345 678' },
      { incoming: '+61298765432', stored: '(02) 9876 5432' },
      { incoming: '0298765432', stored: '+61 2 9876 5432' },
    ];

    for (const { incoming, stored } of cases) {
      const variations = getAustralianPhoneVariations(incoming);
      expect(variations).toContain(stored);
      expect(phonesMatch(incoming, stored)).toBe(true);
    }
  });
});
