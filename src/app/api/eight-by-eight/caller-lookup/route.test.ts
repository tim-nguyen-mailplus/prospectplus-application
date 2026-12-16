import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockState = vi.hoisted(() => ({
  externalApiKeyValid: false,
  webhookSecret: 'test-8x8-secret',
  allowedIps: [] as string[],
  lookupResult: {
    found: true,
    contactName: 'Jane',
    businessName: 'Parcel Post',
    customerName: 'Parcel Post',
    recordType: 'company' as const,
    recordId: 'comp-1',
    prospectPlusId: 'MP123ABC',
    contactTitle: 'Operations Manager',
    matchSource: 'contacts_subcollection' as const,
    latencyMs: 38,
  },
}));

vi.mock('@/lib/external-api-auth', () => ({
  validateExternalApiKey: async () => mockState.externalApiKeyValid,
}));

vi.mock('@/lib/external-api-logger', () => ({
  logExternalApiRequest: vi.fn(async () => {}),
}));

vi.mock('@/services/telephony-server', () => ({
  getTelephonySettingsServer: async () => ({
    eightByEight: {
      webhookSecret: mockState.webhookSecret,
      allowedIps: mockState.allowedIps,
    },
  }),
}));

vi.mock('@/services/telephony/caller-lookup', () => ({
  lookupCallerByPhoneServer: vi.fn(async () => mockState.lookupResult),
}));

import { GET, POST } from './route';
import { lookupCallerByPhoneServer } from '@/services/telephony/caller-lookup';

describe('/api/eight-by-eight/caller-lookup', () => {
  beforeEach(() => {
    mockState.externalApiKeyValid = false;
    mockState.webhookSecret = 'test-8x8-secret';
    mockState.allowedIps = [];
    vi.clearAllMocks();
  });

  it('returns 401 when no valid token or API key is provided', async () => {
    const req = new NextRequest('http://localhost/api/eight-by-eight/caller-lookup?phone=0412345678');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('returns 400 when phone number is missing or invalid', async () => {
    const req = new NextRequest('http://localhost/api/eight-by-eight/caller-lookup?phone=123&token=test-8x8-secret');
    const res = await GET(req);
    expect(res.status).toBe(400);
  });

  it('returns caller details and crmUrl on authorized GET', async () => {
    const req = new NextRequest('http://localhost/api/eight-by-eight/caller-lookup?phone=0412345678', {
      headers: { 'x-webhook-token': 'test-8x8-secret' },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.found).toBe(true);
    expect(json.contactName).toBe('Jane');
    expect(json.businessName).toBe('Parcel Post');
    expect(json.crmUrl).toContain('/companies/comp-1');
    expect(lookupCallerByPhoneServer).toHaveBeenCalledWith('0412345678');
  });

  it('returns caller details on authorized POST with Bearer token', async () => {
    const req = new NextRequest('http://localhost/api/eight-by-eight/caller-lookup', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-8x8-secret',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ caller_number: '+61412345678' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.found).toBe(true);
    expect(lookupCallerByPhoneServer).toHaveBeenCalledWith('+61412345678');
  });

  it('redirects to record on single match and to account-lookup on multi-match when redirect=1', async () => {
    (mockState.lookupResult as any).matchCount = 1;
    const singleReq = new NextRequest(
      'http://localhost/api/eight-by-eight/caller-lookup?phone=0412345678&token=test-8x8-secret&redirect=1'
    );
    const singleRes = await GET(singleReq);
    expect(singleRes.status).toBe(302);
    expect(singleRes.headers.get('location')).toContain('/companies/comp-1');

    (mockState.lookupResult as any).matchCount = 3;
    const multiReq = new NextRequest(
      'http://localhost/api/eight-by-eight/caller-lookup?phone=0402712233&token=test-8x8-secret&redirect=1'
    );
    const multiRes = await GET(multiReq);
    expect(multiRes.status).toBe(302);
    expect(multiRes.headers.get('location')).toContain('/account-lookup?search=0402712233');
  });
});
