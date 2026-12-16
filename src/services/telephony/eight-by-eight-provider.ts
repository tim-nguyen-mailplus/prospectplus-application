const EIGHT_BY_EIGHT_ANALYTICS_BASE = 'https://api.8x8.com/analytics/work/v2';

export interface EightByEightConfig {
  pbxId: string;
  apiKey: string;
  apiSecret: string;
}

export interface EightByEightCdrRecord {
  callId: string;
  direction?: string;
  caller?: string;
  callerExtension?: string;
  callee?: string;
  calleeExtension?: string;
  startTime?: string;
  endTime?: string;
  duration?: number;
  talkTime?: number;
  disposition?: string;
  recordingUrl?: string;
  transcriptText?: string;
  raw?: Record<string, any>;
}

export interface EightByEightCallDetails {
  callId: string;
  direction?: string;
  caller?: string;
  callerExtension?: string;
  callee?: string;
  calleeExtension?: string;
  startTime?: string;
  durationSeconds?: number;
  recordingUrl?: string;
  transcriptText?: string;
  utterances?: Array<{ speaker: string; text: string; participant_type: 'internal' | 'external' }>;
  raw: Record<string, any>;
}

export function get8x8Config(overrides?: Partial<EightByEightConfig>): EightByEightConfig {
  return {
    pbxId: (overrides?.pbxId || process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791').trim(),
    apiKey: (overrides?.apiKey || process.env.EIGHT_BY_EIGHT_API_KEY || '').trim(),
    apiSecret: (overrides?.apiSecret || process.env.EIGHT_BY_EIGHT_API_SECRET || '').trim(),
  };
}

export function format8x8SydneyTimestamp(date: Date): string {
  return date.toLocaleString('sv-SE', { timeZone: 'Australia/Sydney' });
}

let cachedOAuthToken: { token: string; expiresAt: number } | null = null;

/**
 * Resolves the bearer token for 8x8 Work Analytics v2.
 * Uses cached OAuth token when `apiSecret` is configured and `/oauth/v2/token` succeeds,
 * otherwise falls back to `apiKey` as Bearer token (matching 8x8 Work API Key auth).
 */
export async function get8x8AccessToken(overrides?: Partial<EightByEightConfig>): Promise<string> {
  const { apiKey, apiSecret } = get8x8Config(overrides);
  if (!apiKey) {
    throw new Error('8x8 API key is missing (EIGHT_BY_EIGHT_API_KEY).');
  }

  if (cachedOAuthToken && Date.now() < cachedOAuthToken.expiresAt) {
    return cachedOAuthToken.token;
  }

  if (apiSecret) {
    try {
      const basic = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
      const res = await fetch('https://api.8x8.com/oauth/v2/token', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: 'grant_type=client_credentials',
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const accessToken = String(data?.access_token || '').trim();
        const expiresIn = Number(data?.expires_in || 1800);
        if (accessToken) {
          cachedOAuthToken = {
            token: accessToken,
            expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
          };
          return accessToken;
        }
      }
    } catch {
      // Fall back to direct API key bearer token
    }
  }

  return apiKey;
}

function build8x8Headers(apiKey: string, bearerToken: string): Record<string, string> {
  return {
    Accept: 'application/json',
    '8x8-apikey': apiKey,
    Authorization: `Bearer ${bearerToken}`,
  };
}

function normalizeCdrItem(item: Record<string, any>): EightByEightCdrRecord | null {
  const callId = String(item.callId || item.call_id || item.id || '').trim();
  if (!callId) return null;

  return {
    callId,
    direction: item.direction ? String(item.direction) : undefined,
    caller: item.caller ? String(item.caller) : item.callerNumber ? String(item.callerNumber) : undefined,
    callerExtension: item.callerExtension
      ? String(item.callerExtension)
      : item.callerExt
        ? String(item.callerExt)
        : undefined,
    callee: item.callee ? String(item.callee) : item.calleeNumber ? String(item.calleeNumber) : undefined,
    calleeExtension: item.calleeExtension
      ? String(item.calleeExtension)
      : item.calleeExt
        ? String(item.calleeExt)
        : undefined,
    startTime: item.startTime ? String(item.startTime) : item.start_time ? String(item.start_time) : undefined,
    endTime: item.endTime ? String(item.endTime) : item.end_time ? String(item.end_time) : undefined,
    duration: typeof item.duration === 'number'
      ? item.duration
      : typeof item.talkTime === 'number'
        ? item.talkTime
        : Number(item.durationSeconds || 0) || undefined,
    talkTime: typeof item.talkTime === 'number' ? item.talkTime : undefined,
    disposition: item.disposition ? String(item.disposition) : undefined,
    recordingUrl: item.recordingUrl || item.recording_url || undefined,
    transcriptText: item.transcriptText || item.transcript_text || item.transcript || undefined,
    raw: item,
  };
}

/**
 * Queries 8x8 Work Analytics v2 CDRs for a time range in Australia/Sydney timezone.
 */
export async function fetch8x8CdrsInRange(
  startTime: Date,
  endTime: Date,
  options?: { pageSize?: number; pbxId?: string; apiKey?: string; apiSecret?: string }
): Promise<EightByEightCdrRecord[]> {
  const cfg = get8x8Config(options);
  if (!cfg.apiKey || !cfg.pbxId) {
    throw new Error('8x8 credentials (EIGHT_BY_EIGHT_API_KEY / EIGHT_BY_EIGHT_PBX_ID) are missing.');
  }

  const token = await get8x8AccessToken(cfg);
  const params = new URLSearchParams({
    pbxId: cfg.pbxId,
    startTime: format8x8SydneyTimestamp(startTime),
    endTime: format8x8SydneyTimestamp(endTime),
    timeZone: 'Australia/Sydney',
    pageSize: String(options?.pageSize ?? 100),
  });

  const url = `${EIGHT_BY_EIGHT_ANALYTICS_BASE}/pbxes/${encodeURIComponent(cfg.pbxId)}/cdrs?${params.toString()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: build8x8Headers(cfg.apiKey, token),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`8x8 CDR query failed (${res.status}): ${bodyText.slice(0, 200)}`);
  }

  const json = await res.json().catch(() => ({}));
  const rows: any[] = Array.isArray(json?.data)
    ? json.data
    : Array.isArray(json?.cdrs)
      ? json.cdrs
      : Array.isArray(json)
        ? json
        : [];

  return rows.map(normalizeCdrItem).filter((r): r is EightByEightCdrRecord => r !== null);
}

/**
 * Fetches full call details (including recording URL and transcript when available)
 * via GET /analytics/work/v2/pbxes/{pbxId}/calls/{callId}.
 */
export async function fetch8x8CallDetails(
  callId: string,
  options?: { pbxId?: string; apiKey?: string; apiSecret?: string }
): Promise<EightByEightCallDetails | null> {
  const cleanCallId = String(callId || '').trim();
  if (!cleanCallId) return null;

  const cfg = get8x8Config(options);
  if (!cfg.apiKey || !cfg.pbxId) {
    throw new Error('8x8 credentials (EIGHT_BY_EIGHT_API_KEY / EIGHT_BY_EIGHT_PBX_ID) are missing.');
  }

  const token = await get8x8AccessToken(cfg);
  const url = `${EIGHT_BY_EIGHT_ANALYTICS_BASE}/pbxes/${encodeURIComponent(cfg.pbxId)}/calls/${encodeURIComponent(cleanCallId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: build8x8Headers(cfg.apiKey, token),
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`8x8 Get Call Details failed (${res.status}): ${bodyText.slice(0, 200)}`);
  }

  const raw = await res.json().catch(() => ({}));
  const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw;

  const recordingUrl =
    data?.recordingUrl ||
    data?.recording_url ||
    data?.recordings?.[0]?.url ||
    data?.recordings?.[0]?.recordingUrl ||
    undefined;

  const rawTranscript =
    data?.transcriptText ||
    data?.transcript_text ||
    data?.transcript ||
    data?.transcription?.text ||
    undefined;

  let transcriptText: string | undefined;
  let utterances: EightByEightCallDetails['utterances'];

  if (typeof rawTranscript === 'string' && rawTranscript.trim()) {
    transcriptText = rawTranscript.trim();
  } else if (Array.isArray(rawTranscript)) {
    utterances = rawTranscript
      .map((u: any) => {
        const speaker = String(u?.speaker || u?.role || 'Speaker');
        const text = String(u?.text || u?.content || '').trim();
        const isInternal =
          u?.participant_type === 'internal' ||
          speaker.toLowerCase().includes('agent') ||
          speaker.toLowerCase().includes('rep');
        return {
          speaker,
          text,
          participant_type: (isInternal ? 'internal' : 'external') as 'internal' | 'external',
        };
      })
      .filter((u) => u.text.length > 0);
    if (utterances.length > 0) {
      transcriptText = utterances.map((u) => `${u.speaker}: ${u.text}`).join('\n');
    }
  }

  return {
    callId: String(data?.callId || cleanCallId),
    direction: data?.direction ? String(data.direction) : undefined,
    caller: data?.caller ? String(data.caller) : undefined,
    callerExtension: data?.callerExtension ? String(data.callerExtension) : undefined,
    callee: data?.callee ? String(data.callee) : undefined,
    calleeExtension: data?.calleeExtension ? String(data.calleeExtension) : undefined,
    startTime: data?.startTime ? String(data.startTime) : undefined,
    durationSeconds:
      typeof data?.duration === 'number'
        ? data.duration
        : typeof data?.durationSeconds === 'number'
          ? data.durationSeconds
          : undefined,
    recordingUrl: recordingUrl ? String(recordingUrl) : undefined,
    transcriptText,
    utterances,
    raw: data,
  };
}

/**
 * Tests 8x8 Work Analytics v2 connectivity using a 5-minute CDR window.
 */
export async function test8x8Connection(
  customApiKey?: string,
  customPbxId?: string
): Promise<{ success: boolean; cdrCount?: number; pbxId?: string; error?: string }> {
  const cfg = get8x8Config({ apiKey: customApiKey, pbxId: customPbxId });
  if (!cfg.apiKey) {
    return { success: false, error: '8x8 API key is missing in environment/Secret Manager.' };
  }
  try {
    const end = new Date();
    const start = new Date(end.getTime() - 5 * 60 * 1000);
    const cdrs = await fetch8x8CdrsInRange(start, end, {
      pageSize: 5,
      pbxId: cfg.pbxId,
      apiKey: cfg.apiKey,
      apiSecret: cfg.apiSecret,
    });
    return { success: true, cdrCount: cdrs.length, pbxId: cfg.pbxId };
  } catch (err: any) {
    return { success: false, pbxId: cfg.pbxId, error: err?.message || 'Failed to connect to 8x8 API' };
  }
}
