import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { activateMailPlusStaffForCompanyOnServer } from './mailplus-customer-deactivation-server';

describe('activateMailPlusStaffForCompanyOnServer', () => {
  it('checks staffs/exists and calls staffs/activate for existing emails', async () => {
    const prevKey = process.env.GENERAL_API_KEY;
    const prevFetch = globalThis.fetch;
    process.env.GENERAL_API_KEY = 'test-general-key';

    const calls: Array<{ url: string; method: string; apiKey: string | null }> = [];

    globalThis.fetch = mock.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const headers = new Headers(init?.headers);
      calls.push({ url, method, apiKey: headers.get('GENERAL-API-KEY') });

      if (url.includes('/staffs/exists')) {
        if (url.includes('missing%40fabercastell.com.au')) {
          return new Response(JSON.stringify({ exists: false }), { status: 200 });
        }
        return new Response(JSON.stringify({ exists: true }), { status: 200 });
      }
      if (url.includes('/staffs/activate')) {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    try {
      const res = await activateMailPlusStaffForCompanyOnServer('lead-123', [
        'ops@fabercastell.com.au',
        'missing@fabercastell.com.au',
      ]);

      assert.equal(res.checkedCount, 2);
      assert.deepEqual(res.activatedEmails, ['ops@fabercastell.com.au']);
      assert.deepEqual(res.skippedEmails, ['missing@fabercastell.com.au']);
      assert.deepEqual(res.failedEmails, []);

      const activateCall = calls.find((c) => c.url.includes('/staffs/activate'));
      assert.ok(activateCall, 'Expected PUT /staffs/activate to be called');
      assert.equal(activateCall.method, 'PUT');
      assert.equal(activateCall.apiKey, 'test-general-key');
      assert.ok(activateCall.url.includes('email=ops%40fabercastell.com.au'));
    } finally {
      globalThis.fetch = prevFetch;
      if (prevKey === undefined) {
        delete process.env.GENERAL_API_KEY;
      } else {
        process.env.GENERAL_API_KEY = prevKey;
      }
    }
  });
});
