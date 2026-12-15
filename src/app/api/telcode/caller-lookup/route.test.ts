import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockState = vi.hoisted(() => ({
  externalApiKeyValid: false,
  webhookSecret: 'test-telcode-secret',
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
    latencyMs: 42,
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
    telcode: {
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

describe('/api/telcode/caller-lookup', () => {
  beforeEach(() => {
    mockState.externalApiKeyValid = false;
    mockState.webhookSecret = 'test-telcode-secret';
    mockState.allowedIps = [];
    vi.clearAllMocks();
  });

  it('returns 401 when no valid token or API key is provided', async () => {
    const req = new NextRequest('http://localhost/api/telcode/caller-lookup?phone=0412345678');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('returns 400 when phone number is missing or too short', async () => {
    mockState.externalApiKeyValid = true;
    const req = new NextRequest('http://localhost/api/telcode/caller-lookup?phone=123');
    const res = await GET(req);
    expect(res.status).toBe(400);
  });

  it('authenticates via x-webhook-token on GET and returns caller details', async () => {
    const req = new NextRequest(
      'http://localhost/api/telcode/caller-lookup?caller_number=%2B61412345678',
      {
        headers: { 'x-webhook-token': 'test-telcode-secret' },
      }
    );
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.found).toBe(true);
    expect(json.contactName).toBe('Jane');
    expect(json.businessName).toBe('Parcel Post');
    expect(json.customerName).toBe('Parcel Post');
    expect(lookupCallerByPhoneServer).toHaveBeenCalledWith('+61412345678');
  });

  it('authenticates via Bearer webhook secret on POST JSON and returns caller details', async () => {
    const req = new NextRequest('http://localhost/api/telcode/caller-lookup', {
      method: 'POST',
      headers: {
        authorization: 'Bearer test-telcode-secret',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ caller_number: '0412345678' }),
    });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.contactName).toBe('Jane');
    expect(json.businessName).toBe('Parcel Post');
    expect(lookupCallerByPhoneServer).toHaveBeenCalledWith('0412345678');
  });

  it('returns 403 when allowedIps is configured and client IP does not match', async () => {
    mockState.allowedIps = ['203.0.113.10'];
    const req = new NextRequest('http://localhost/api/telcode/caller-lookup?phone=0412345678', {
      headers: {
        'x-webhook-token': 'test-telcode-secret',
        'x-forwarded-for': '198.51.100.5',
      },
    });
    const res = await GET(req);
    expect(res.status).toBe(403);
  });
});
