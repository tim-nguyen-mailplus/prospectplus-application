import { describe, expect, it, vi } from 'vitest';
import { normalizeToE164AU } from '@/lib/phone-utils';

vi.mock('@/lib/firebase-admin', () => ({ adminApp: {} }));
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({}),
}));

import { matchIntentWithinWindow } from '@/services/telephony/eight-by-eight-sync';
import {
  clear8x8TokenCache,
  enrich8x8CdrsWithCallLegs,
  extract8x8CallRouting,
  fetch8x8CdrsInRange,
  find8x8RecordingForCall,
  get8x8AccessToken,
  get8x8StorageAccessToken,
  sign8x8AudioToken,
  verify8x8AudioToken,
} from '@/services/telephony/eight-by-eight-provider';

describe('normalizeToE164AU', () => {
  it('normalizes Australian mobile numbers to +614...', () => {
    expect(normalizeToE164AU('0412 345 678')).toBe('+61412345678');
    expect(normalizeToE164AU('+61 412 345 678')).toBe('+61412345678');
    expect(normalizeToE164AU('61412345678')).toBe('+61412345678');
  });

  it('normalizes Australian landline numbers to +61[2378]...', () => {
    expect(normalizeToE164AU('(02) 9123 4567')).toBe('+61291234567');
    expect(normalizeToE164AU('03 8000 1234')).toBe('+61380001234');
  });

  it('returns empty string for blank input', () => {
    expect(normalizeToE164AU('')).toBe('');
    expect(normalizeToE164AU(null)).toBe('');
  });
});

describe('matchIntentWithinWindow', () => {
  it('matches an intent with matching E.164 phone within +/-90s', () => {
    const intents = [
      { id: 'intent-old', customerPhone: '+61412345678', clickedAt: '2026-12-17T08:00:00.000Z' },
      { id: 'intent-hit', customerPhone: '+61412345678', clickedAt: '2026-12-17T08:10:00.000Z' },
    ];
    const matched = matchIntentWithinWindow(intents, '0412 345 678', '2026-12-17T08:10:45.000Z');
    expect(matched).toBe('intent-hit');
  });

  it('does not match an intent outside the 90s window', () => {
    const intents = [
      { id: 'intent-stale', customerPhone: '+61412345678', clickedAt: '2026-12-17T08:00:00.000Z' },
    ];
    const matched = matchIntentWithinWindow(intents, '+61412345678', '2026-12-17T08:05:00.000Z');
    expect(matched).toBeNull();
  });

  it('parses offset-less 8x8 YYYY-MM-DD HH:mm:ss timestamps as UTC', () => {
    const intents = [
      { id: 'intent-utc', customerPhone: '+61401838750', clickedAt: '2026-12-17T03:08:00.000Z' },
    ];
    const matched = matchIntentWithinWindow(intents, '0401838750', '2026-12-17 03:08:30');
    expect(matched).toBe('intent-utc');
  });
});

describe('8x8 OAuth token handling', () => {
  it('throws missing-credentials error instead of falling back to client_credentials when username/password are absent', async () => {
    clear8x8TokenCache();
    const prevUser = process.env.EIGHT_BY_EIGHT_USERNAME;
    const prevPass = process.env.EIGHT_BY_EIGHT_PASSWORD;
    delete process.env.EIGHT_BY_EIGHT_USERNAME;
    delete process.env.EIGHT_BY_EIGHT_PASSWORD;

    try {
      await expect(
        get8x8AccessToken({ apiKey: 'key-1', apiSecret: 'secret-1', username: '', password: '' })
      ).rejects.toThrow('EIGHT_BY_EIGHT_USERNAME and EIGHT_BY_EIGHT_PASSWORD');
    } finally {
      if (prevUser !== undefined) process.env.EIGHT_BY_EIGHT_USERNAME = prevUser;
      if (prevPass !== undefined) process.env.EIGHT_BY_EIGHT_PASSWORD = prevPass;
    }
  });

  it('refreshes the cached token and retries once on 401 from CDR query', async () => {
    clear8x8TokenCache();
    const prevUser = process.env.EIGHT_BY_EIGHT_USERNAME;
    const prevPass = process.env.EIGHT_BY_EIGHT_PASSWORD;
    process.env.EIGHT_BY_EIGHT_USERNAME = 'analytics-user';
    process.env.EIGHT_BY_EIGHT_PASSWORD = 'analytics-password';

    const fetchMock = vi
      .fn()
      // 1st token call -> stale/invalid token
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'stale-token', expires_in: 1800 }), { status: 200 })
      )
      // 1st CDR call -> 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 })
      )
      // 2nd token call -> fresh token
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'fresh-token', expires_in: 1800 }), { status: 200 })
      )
      // 2nd CDR call -> 200
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ callId: 'call-123' }] }), { status: 200 })
      );

    vi.stubGlobal('fetch', fetchMock);

    try {
      const cdrs = await fetch8x8CdrsInRange(
        new Date('2026-12-17T00:00:00Z'),
        new Date('2026-12-17T00:05:00Z'),
        { apiKey: 'key-1', pbxId: 'pbx-1' }
      );
      expect(cdrs).toHaveLength(1);
      expect(cdrs[0].callId).toBe('call-123');
      expect(fetchMock).toHaveBeenCalledTimes(4);
    } finally {
      vi.unstubAllGlobals();
      if (prevUser !== undefined) process.env.EIGHT_BY_EIGHT_USERNAME = prevUser;
      else delete process.env.EIGHT_BY_EIGHT_USERNAME;
      if (prevPass !== undefined) process.env.EIGHT_BY_EIGHT_PASSWORD = prevPass;
      else delete process.env.EIGHT_BY_EIGHT_PASSWORD;
    }
  });

  it('converts numeric 8x8 callTime/talkTime/ringTime from milliseconds to seconds while preserving HH:MM:SS strings', async () => {
    clear8x8TokenCache();
    const prevUser = process.env.EIGHT_BY_EIGHT_USERNAME;
    const prevPass = process.env.EIGHT_BY_EIGHT_PASSWORD;
    process.env.EIGHT_BY_EIGHT_USERNAME = 'analytics-user';
    process.env.EIGHT_BY_EIGHT_PASSWORD = 'analytics-password';

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 1800 }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { callId: 'c-ms', callTime: 64740, talkTime: 59200, ringTime: 4800 },
              { callId: 'c-clock', callTime: '00:01:05', talkTime: '01:00', ringTime: 4500 },
              { callId: 'c-ms-fields', callTimeMS: 260100, talkTimeMS: 250000, ringTimeMS: 10100 },
            ],
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);

    try {
      const cdrs = await fetch8x8CdrsInRange(
        new Date('2026-12-17T00:00:00Z'),
        new Date('2026-12-17T00:05:00Z'),
        { apiKey: 'key-1', pbxId: 'pbx-1' }
      );
      expect(cdrs).toHaveLength(3);
      expect(cdrs[0]).toMatchObject({ callId: 'c-ms', duration: 65, callTime: 65, talkTime: 59, ringDuration: 5 });
      expect(cdrs[1]).toMatchObject({ callId: 'c-clock', duration: 65, callTime: 65, talkTime: 60, ringDuration: 5 });
      expect(cdrs[2]).toMatchObject({ callId: 'c-ms-fields', duration: 260, callTime: 260, talkTime: 250, ringDuration: 10 });
    } finally {
      vi.unstubAllGlobals();
      if (prevUser !== undefined) process.env.EIGHT_BY_EIGHT_USERNAME = prevUser;
      else delete process.env.EIGHT_BY_EIGHT_USERNAME;
      if (prevPass !== undefined) process.env.EIGHT_BY_EIGHT_PASSWORD = prevPass;
      else delete process.env.EIGHT_BY_EIGHT_PASSWORD;
    }
  });
});

describe('8x8 Cloud Storage v3 recordings', () => {
  it('fetches storage OAuth token via Basic client_credentials and matches recording by callId', async () => {
    clear8x8TokenCache();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'storage-tok-1', expires_in: 1800 }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content: [
              { id: 'obj-999', callId: 'call-abc-123', createdTime: '2026-12-21T01:00:00Z', mimeType: 'audio/mpeg' },
            ],
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);
    try {
      const token = await get8x8StorageAccessToken({ apiKey: 'key-1', apiSecret: 'sec-1' });
      expect(token).toBe('storage-tok-1');

      const match = await find8x8RecordingForCall(
        { callId: 'call-abc-123' },
        { apiKey: 'key-1', apiSecret: 'sec-1', storageRegion: 'ap' }
      );
      expect(match).toMatchObject({ objectId: 'obj-999', region: 'ap', mimeType: 'audio/mpeg' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('signs and verifies HMAC audio proxy tokens', () => {
    const prevSecret = process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET;
    process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET = 'test-hmac-secret';
    try {
      const token = sign8x8AudioToken('obj-123', 'ap');
      expect(token.length).toBe(32);
      expect(verify8x8AudioToken('obj-123', 'ap', token)).toBe(true);
      expect(verify8x8AudioToken('obj-123', 'us-east', token)).toBe(false);
    } finally {
      if (prevSecret !== undefined) process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET = prevSecret;
      else delete process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET;
    }
  });
});

describe('8x8 Call Routing (pickup & transfer legs)', () => {
  it('extracts answeredByExtension and transferredToExtension from multi-leg inbound call', () => {
    const routing = extract8x8CallRouting({
      callId: 'call-in-1',
      legs: [
        { calleeExtension: '100', calleeName: 'Main Reception', answered: false, talkTimeMS: 0, disposition: 'missed' },
        { calleeExtension: '301', calleeName: 'Sarah', answered: true, talkTimeMS: 12000, disposition: 'answered' },
        { calleeExtension: '305', calleeName: 'James', answered: true, talkTimeMS: 45000, isTransfer: true, disposition: 'transferred' },
      ],
    });

    expect(routing.answeredByExtension).toBe('301');
    expect(routing.answeredByName).toBe('Sarah');
    expect(routing.transferredToExtension).toBe('305');
    expect(routing.transferredToName).toBe('James');
  });

  it('extracts answeredByExtension without transfer when only one extension answers', () => {
    const routing = extract8x8CallRouting({
      callId: 'call-in-2',
      legs: [
        { calleeExtension: '100', calleeName: 'Main Reception', answered: false, talkTimeMS: 0 },
        { calleeExtension: '302', calleeName: 'Alex', answered: true, talkTimeMS: 30000 },
      ],
    });

    expect(routing.answeredByExtension).toBe('302');
    expect(routing.answeredByName).toBe('Alex');
    expect(routing.transferredToExtension).toBeUndefined();
    expect(routing.transferredToName).toBeUndefined();
  });
});

describe('8x8 CDR normalization & call-leg enrichment', () => {
  it('flags internal dials and prefers talkTime over callTime for answered calls', async () => {
    clear8x8TokenCache();
    const prevUser = process.env.EIGHT_BY_EIGHT_USERNAME;
    const prevPass = process.env.EIGHT_BY_EIGHT_PASSWORD;
    process.env.EIGHT_BY_EIGHT_USERNAME = 'analytics-user';
    process.env.EIGHT_BY_EIGHT_PASSWORD = 'analytics-password';

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 1800 }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                callId: 'internal-1',
                direction: 'Internal',
                caller: '6966',
                callee: '614',
                callTimeMS: 0,
                talkTimeMS: 0,
                missed: true,
              },
              {
                callId: 'queued-1',
                direction: 'Inbound',
                caller: '+61412345678',
                callee: '4000',
                callTimeMS: 737000,
                talkTimeMS: 119000,
                answered: true,
              },
            ],
          }),
          { status: 200 }
        )
      );

    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as any;

    try {
      const cdrs = await fetch8x8CdrsInRange(new Date('2026-12-21T00:00:00Z'), new Date('2026-12-21T23:59:59Z'), {
        apiKey: 'key-1',
        pbxId: 'pbx-1',
      });
      expect(cdrs).toHaveLength(2);
      expect(cdrs[0].isInternal).toBe(true);
      expect(cdrs[1].isInternal).toBe(false);
      expect(cdrs[1].duration).toBe(737);
      expect(cdrs[1].callTime).toBe(737);
      expect(cdrs[1].talkTime).toBe(119);
    } finally {
      globalThis.fetch = origFetch;
      if (prevUser !== undefined) process.env.EIGHT_BY_EIGHT_USERNAME = prevUser;
      else delete process.env.EIGHT_BY_EIGHT_USERNAME;
      if (prevPass !== undefined) process.env.EIGHT_BY_EIGHT_PASSWORD = prevPass;
      else delete process.env.EIGHT_BY_EIGHT_PASSWORD;
    }
  });

  it('reattributes abandoned queue calls off Ext 4000 and records ringAttemptExtensions', () => {
    const enriched = enrich8x8CdrsWithCallLegs(
      [
        {
          callId: 'abandoned-queue-1',
          direction: 'Inbound',
          caller: '+61412345678',
          callee: '4000',
          calleeExtension: '4000',
          abandoned: true,
          disposition: 'abandoned',
          duration: 18,
          callTime: 18,
          talkTime: 0,
        },
      ],
      [
        {
          callId: 'abandoned-queue-1',
          callee: '4000',
          calleeName: 'Main AA',
          calleeSvcName: 'CPXMLService',
        },
        {
          callId: 'abandoned-queue-1',
          callee: '3001',
          calleeName: 'Customer Service Queue',
          calleeSvcName: 'ACDOperatorService',
          abandoned: true,
        },
        {
          callId: 'abandoned-queue-1',
          callee: '502',
          calleeName: 'Liam',
          answered: false,
          missed: true,
        },
      ]
    );

    expect(enriched[0].calleeExtension).toBe('3001');
    expect(enriched[0].calleeName).toBe('Customer Service Queue');
    expect(enriched[0].ringAttemptExtensions).toEqual(['502']);
  });
});
