import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { createParentShellHandler } from '../route';
import { canCreateParentAccount } from '@/lib/lead-permissions';

function createMockDb() {
  const store = new Map<string, any>();

  const makeDocRef = (path: string) => ({
    async get() {
      const data = store.get(path);
      return {
        exists: data !== undefined,
        data: () => data,
      };
    },
    async set(data: any, opts?: { merge?: boolean }) {
      if (opts?.merge && store.has(path)) {
        store.set(path, { ...store.get(path), ...data });
      } else {
        store.set(path, { ...data });
      }
    },
    collection(subName: string) {
      return {
        doc(subId: string) {
          return makeDocRef(`${path}/${subName}/${subId}`);
        },
        async add(data: any) {
          const id = `auto_${store.size + 1}`;
          store.set(`${path}/${subName}/${id}`, data);
          return { id };
        },
      };
    },
  });

  return {
    store,
    collection(name: string) {
      return {
        doc(id: string) {
          return makeDocRef(`${name}/${id}`);
        },
      };
    },
  };
}

function makeRequest(body: Record<string, any>) {
  return new NextRequest('http://localhost/api/companies/create-parent-shell', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function runTests() {
  let passed = 0;

  // 1. Permission helper allows only finance, finance_manager, debt_management, admin, superadmin
  assert.equal(canCreateParentAccount({ role: 'Finance', activeRole: 'Finance' }, false, 'u1'), true);
  assert.equal(canCreateParentAccount({ role: 'Finance Manager', activeRole: 'Finance Manager' }, false, 'u2'), true);
  assert.equal(canCreateParentAccount({ role: 'Debt Management', activeRole: 'Debt Management' }, false, 'u3'), true);
  assert.equal(canCreateParentAccount({ role: 'finance_manager' as any, activeRole: 'finance_manager' as any }, false, 'u2b'), true);
  assert.equal(canCreateParentAccount({ role: 'debt_management' as any, activeRole: 'debt_management' as any }, false, 'u3b'), true);
  assert.equal(canCreateParentAccount({ role: 'admin', activeRole: 'admin' }, false, 'u4'), true);
  assert.equal(canCreateParentAccount({ role: 'superadmin' as any, activeRole: 'superadmin' as any }, true, 'u5'), true);
  assert.equal(canCreateParentAccount({ role: 'Franchisee', activeRole: 'Franchisee' }, false, 'u6'), false);
  assert.equal(canCreateParentAccount({ role: 'sales_rep' as any, activeRole: 'sales_rep' as any }, false, 'u7'), false);
  assert.equal(canCreateParentAccount({ role: 'Dialer', activeRole: 'Dialer' }, false, 'u8'), false);
  passed++;

  // 2. Unauthorized role returns 403 Forbidden
  const resForbidden = await createParentShellHandler(
    makeRequest({ companyName: 'Blocked Co' }),
    {
      requireUserFn: async () => ({
        user: {
          uid: 'user-sales-1',
          email: 'rep@mailplus.com.au',
          role: 'sales_rep',
          activeRole: 'sales_rep',
          assignedRoles: ['sales_rep'],
          userProfile: { uid: 'user-sales-1', role: 'sales_rep', activeRole: 'sales_rep' },
          decodedToken: {} as any,
        },
      }),
    }
  );
  assert.equal(resForbidden.status, 403);
  passed++;

  // 3. Missing companyName returns 400 Bad Request
  const resBadReq = await createParentShellHandler(
    makeRequest({ companyName: '   ' }),
    {
      requireUserFn: async () => ({
        user: {
          uid: 'user-fin-1',
          email: 'finance@mailplus.com.au',
          role: 'finance',
          activeRole: 'finance',
          assignedRoles: ['finance'],
          userProfile: { uid: 'user-fin-1', role: 'finance', activeRole: 'finance', displayName: 'Fin User' },
          decodedToken: {} as any,
        },
      }),
    }
  );
  assert.equal(resBadReq.status, 400);
  passed++;

  // 4. NetSuite 2194 failure returns 502 and writes nothing to Firestore
  const failDb = createMockDb();
  const resNsFail = await createParentShellHandler(
    makeRequest({ companyName: 'Fail Corp' }),
    {
      db: failDb as any,
      waitMs: 0,
      requireUserFn: async () => ({
        user: {
          uid: 'user-fm-1',
          email: 'fm@mailplus.com.au',
          role: 'finance_manager',
          activeRole: 'finance_manager',
          assignedRoles: ['finance_manager'],
          userProfile: { uid: 'user-fm-1', role: 'finance_manager', activeRole: 'finance_manager', displayName: 'Finance Mgr' },
          decodedToken: {} as any,
        },
      }),
      sendNewLeadToNetSuiteFn: async () => ({ success: false, message: 'NetSuite offline' }),
    }
  );
  assert.equal(resNsFail.status, 502);
  assert.equal(failDb.store.size, 0);
  passed++;

  // 5. Happy path: syncs to NetSuite (2194 + 2514 Sign Up), creates leads + companies in Signed status with 0 services
  const okDb = createMockDb();
  let capturedNewLeadPayload: any = null;
  let capturedOutcomePayload: any = null;

  const resOk = await createParentShellHandler(
    makeRequest({
      companyName: 'Acme Holdings Pty Ltd',
      abn: '12345678901',
      customerPhone: '1300656595',
      customerServiceEmail: 'ap@acme.com.au',
      address: { street: '100 Pitt St', city: 'Sydney', state: 'NSW', zip: '2000' },
      contact: { firstName: 'Jane', lastName: 'Doe', email: 'jane@acme.com.au', phone: '0400000000', title: 'CFO' },
      franchiseeInternalId: '435',
      franchiseeName: 'MailPlus Pty Ltd',
    }),
    {
      db: okDb as any,
      waitMs: 0,
      requireUserFn: async () => ({
        user: {
          uid: 'user-debt-1',
          email: 'debt@mailplus.com.au',
          role: 'debt_management',
          activeRole: 'debt_management',
          assignedRoles: ['debt_management'],
          userProfile: { uid: 'user-debt-1', role: 'debt_management', activeRole: 'debt_management', displayName: 'Debt Officer' },
          decodedToken: {} as any,
        },
      }),
      sendNewLeadToNetSuiteFn: async (payload) => {
        capturedNewLeadPayload = payload;
        return { success: true, leadId: '998877', salesRecordInternalId: '554433', message: 'Created' };
      },
      sendFieldSalesOutcomeToNetSuiteFn: async (payload) => {
        capturedOutcomePayload = payload;
        return { success: true, message: 'Signed' };
      },
    }
  );

  assert.equal(resOk.status, 200);
  const jsonOk = await resOk.json();
  assert.equal(jsonOk.success, true);
  assert.equal(jsonOk.companyId, '998877');
  assert.equal(jsonOk.netsuiteSignUpSynced, true);
  assert.deepEqual(jsonOk.warnings, []);

  assert.equal(capturedNewLeadPayload.companyName, 'Acme Holdings Pty Ltd');
  assert.equal(capturedNewLeadPayload.isParentLead, true);
  assert.equal(capturedOutcomePayload.leadId, '998877');
  assert.equal(capturedOutcomePayload.outcome, 'Sign Up');

  const leadDoc = okDb.store.get('leads/998877');
  const companyDoc = okDb.store.get('companies/998877');
  assert.ok(leadDoc, 'leads/998877 should exist');
  assert.ok(companyDoc, 'companies/998877 should exist');
  assert.equal(companyDoc.status, 'Won');
  assert.equal(companyDoc.customerStatus, 'Signed');
  assert.equal(companyDoc.netsuiteLeadStatus, 'CUSTOMER - Signed');
  assert.equal(companyDoc.isParent, true);
  assert.equal(companyDoc.isParentLead, true);
  assert.equal(companyDoc.isParentShell, true);
  assert.equal(companyDoc.accountType, 'parent');
  assert.deepEqual(companyDoc.services, []);
  assert.deepEqual(companyDoc.servicesAndRates, []);
  assert.ok(okDb.store.get('companies/998877/contacts/primary'));
  passed++;

  console.log(`✓ All ${passed} create-parent-shell tests passed!`);
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
