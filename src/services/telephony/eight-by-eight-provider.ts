const EIGHT_BY_EIGHT_ANALYTICS_BASE = 'https://api.8x8.com/analytics/work/v2';

export interface EightByEightConfig {
  pbxId: string;
  apiKey: string;
  apiSecret: string;
  username?: string;
  password?: string;
}

export interface EightByEightCdrRecord {
  callId: string;
  direction?: string;
  caller?: string;
  callerName?: string;
  callerExtension?: string;
  callee?: string;
  calleeName?: string;
  calleeExtension?: string;
  startTime?: string;
  answeredTime?: string;
  endTime?: string;
  duration?: number;
  callTime?: number;
  talkTime?: number;
  ringDuration?: number;
  answered?: boolean;
  missed?: boolean;
  abandoned?: boolean;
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
    username: (overrides?.username || process.env.EIGHT_BY_EIGHT_USERNAME || '').trim(),
    password: (overrides?.password || process.env.EIGHT_BY_EIGHT_PASSWORD || '').trim(),
  };
}

export function format8x8UtcTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export function format8x8SydneyTimestamp(date: Date): string {
  return date.toLocaleString('sv-SE', { timeZone: 'Australia/Sydney' });
}

let cachedOAuthToken: { cacheKey: string; token: string; expiresAt: number } | null = null;

export function clear8x8TokenCache(): void {
  cachedOAuthToken = null;
}

/**
 * Resolves the OAuth bearer token for 8x8 Work Analytics v2 via
 * POST https://api.8x8.com/analytics/work/v1/oauth/token.
 */
export async function get8x8AccessToken(
  overrides?: Partial<EightByEightConfig> & { forceRefresh?: boolean }
): Promise<string> {
  const { apiKey, username, password } = get8x8Config(overrides);
  if (!apiKey) {
    throw new Error('8x8 API key is missing (EIGHT_BY_EIGHT_API_KEY).');
  }

  if (!username || !password) {
    throw new Error(
      '8x8 Analytics OAuth credentials missing: set EIGHT_BY_EIGHT_USERNAME and EIGHT_BY_EIGHT_PASSWORD (8x8 Work Analytics user) in Secret Manager / .env.local.'
    );
  }

  const cacheKey = `${apiKey}:${username}`;
  if (
    !overrides?.forceRefresh &&
    cachedOAuthToken &&
    cachedOAuthToken.cacheKey === cacheKey &&
    Date.now() < cachedOAuthToken.expiresAt
  ) {
    return cachedOAuthToken.token;
  }

  const res = await fetch('https://api.8x8.com/analytics/work/v1/oauth/token', {
    method: 'POST',
    headers: {
      '8x8-apikey': apiKey,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({ username, password }).toString(),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`8x8 OAuth token request failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = await res.json().catch(() => ({}));
  const accessToken = String(data?.access_token || '').trim();
  const expiresIn = Number(data?.expires_in || 1800);
  if (!accessToken) {
    throw new Error('8x8 OAuth response did not include access_token.');
  }
  cachedOAuthToken = {
    cacheKey,
    token: accessToken,
    expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
  };
  return accessToken;
}

function build8x8Headers(apiKey: string, bearerToken: string): Record<string, string> {
  return {
    Accept: 'application/json',
    '8x8-apikey': apiKey,
    Authorization: `Bearer ${bearerToken}`,
  };
}

/**
 * Executes an authenticated GET against 8x8 Work Analytics v2, refreshing the
 * cached OAuth token once if the API responds with 401.
 */
async function fetch8x8Analytics(url: string, cfg: EightByEightConfig): Promise<Response> {
  const token = await get8x8AccessToken(cfg);
  const res = await fetch(url, {
    method: 'GET',
    headers: build8x8Headers(cfg.apiKey, token),
  });

  if (res.status !== 401) {
    return res;
  }

  clear8x8TokenCache();
  const freshToken = await get8x8AccessToken({ ...cfg, forceRefresh: true });
  return fetch(url, {
    method: 'GET',
    headers: build8x8Headers(cfg.apiKey, freshToken),
  });
}

function parseClockOrSeconds(val: unknown): number | undefined {
  if (typeof val === 'number' && !Number.isNaN(val) && val >= 0) return Math.round(val);
  const str = String(val ?? '').trim();
  if (!str) return undefined;
  if (/^\d+$/.test(str)) return Number(str);
  const parts = str.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return undefined;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return undefined;
}

function parseDurationSeconds(item: Record<string, any>): number | undefined {
  if (typeof item.duration === 'number') return item.duration;
  if (typeof item.durationSeconds === 'number') return item.durationSeconds;
  if (typeof item.callTimeMS === 'number' && item.callTimeMS >= 0) {
    return Math.round(item.callTimeMS / 1000);
  }
  if (typeof item.talkTimeMS === 'number' && item.talkTimeMS >= 0) {
    return Math.round(item.talkTimeMS / 1000);
  }
  return parseClockOrSeconds(item.callTime ?? item.talkTime);
}

function parseBoolFlag(val: unknown, trueTokens: string[]): boolean | undefined {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val > 0;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (!lower) return undefined;
    if (trueTokens.includes(lower) || lower === 'true' || lower === '1' || lower === 'yes') return true;
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
  }
  return undefined;
}

function looksLikeExtension(val: string | undefined): boolean {
  const s = String(val || '').trim();
  return /^\d{2,6}$/.test(s);
}

function extractPartyValue(val: unknown): string | undefined {
  if (typeof val === 'string') return val.trim() || undefined;
  if (typeof val === 'number') return String(val);
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const candidate = obj.address ?? obj.phoneNumber ?? obj.number ?? obj.extension ?? obj.id;
    if (typeof candidate === 'string' || typeof candidate === 'number') {
      return String(candidate).trim() || undefined;
    }
  }
  return undefined;
}

function normalizeCdrItem(item: Record<string, any>): EightByEightCdrRecord | null {
  const callId = String(item.callId || item.call_id || item.id || '').trim();
  if (!callId) return null;

  const rawDirection = item.direction ? String(item.direction) : undefined;
  const dirLower = (rawDirection || '').toLowerCase();
  const isOut = dirLower.includes('out');
  const isIn = dirLower.includes('in');

  const caller = extractPartyValue(item.caller) || extractPartyValue(item.callerNumber);
  const callee = extractPartyValue(item.callee) || extractPartyValue(item.calleeNumber);

  const callerExtension =
    extractPartyValue(item.callerExtension) ||
    extractPartyValue(item.callerExt) ||
    (isOut && looksLikeExtension(caller) ? caller : undefined);

  const calleeExtension =
    extractPartyValue(item.calleeExtension) ||
    extractPartyValue(item.calleeExt) ||
    (isIn && looksLikeExtension(callee) ? callee : undefined);

  const talkTime =
    typeof item.talkTimeMS === 'number' && item.talkTimeMS >= 0
      ? Math.round(item.talkTimeMS / 1000)
      : parseClockOrSeconds(item.talkTime);
  const callTime =
    typeof item.callTimeMS === 'number' && item.callTimeMS >= 0
      ? Math.round(item.callTimeMS / 1000)
      : parseClockOrSeconds(item.callTime) ?? parseDurationSeconds(item);
  const ringDuration =
    typeof item.ringTimeMS === 'number' && item.ringTimeMS >= 0
      ? Math.round(item.ringTimeMS / 1000)
      : typeof item.ringDurationMS === 'number' && item.ringDurationMS >= 0
        ? Math.round(item.ringDurationMS / 1000)
        : parseClockOrSeconds(item.ringDuration ?? item.ringTime);

  const duration = callTime ?? talkTime ?? parseDurationSeconds(item);

  const startTime = item.startTime ? String(item.startTime) : item.start_time ? String(item.start_time) : undefined;
  const answeredTime = item.answeredTime
    ? String(item.answeredTime)
    : item.answered_time
      ? String(item.answered_time)
      : undefined;
  const endTime = item.disconnectedTime
    ? String(item.disconnectedTime)
    : item.stopTime
      ? String(item.stopTime)
      : item.endTime
        ? String(item.endTime)
        : item.end_time
          ? String(item.end_time)
          : undefined;

  const isMissed = parseBoolFlag(item.missed, ['missed']) ?? false;
  const isAbandoned = parseBoolFlag(item.abandoned, ['abandoned']) ?? false;
  const isAnswered =
    parseBoolFlag(item.answered, ['answered']) ??
    (!isMissed && !isAbandoned && (Boolean(answeredTime) || (typeof talkTime === 'number' && talkTime > 0)));

  const rawDisp = item.disposition || item.lastLegDisposition;
  const disposition = isAbandoned
    ? 'abandoned'
    : isMissed
      ? 'missed'
      : isAnswered
        ? 'answered'
        : rawDisp
          ? String(rawDisp).toLowerCase()
          : undefined;

  const callerName =
    extractPartyValue(item.callerName) ||
    (item.caller && typeof item.caller === 'object' ? extractPartyValue(item.caller.name) : undefined);
  const calleeName =
    extractPartyValue(item.calleeName) ||
    (item.callee && typeof item.callee === 'object' ? extractPartyValue(item.callee.name) : undefined);

  return {
    callId,
    direction: rawDirection,
    caller,
    callerName,
    callerExtension,
    callee,
    calleeName,
    calleeExtension,
    startTime,
    answeredTime,
    endTime,
    duration,
    callTime,
    talkTime,
    ringDuration,
    answered: isAnswered,
    missed: isMissed,
    abandoned: isAbandoned,
    disposition,
    recordingUrl: item.recordingUrl || item.recording_url || undefined,
    transcriptText: item.transcriptText || item.transcript_text || item.transcript || undefined,
    raw: item,
  };
}

/**
 * Queries 8x8 Work Analytics v2 CDRs for a time range in UTC.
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

  const params = new URLSearchParams({
    pbxId: cfg.pbxId,
    startTime: format8x8UtcTimestamp(startTime),
    endTime: format8x8UtcTimestamp(endTime),
    timeZone: 'UTC',
    pageSize: String(options?.pageSize ?? 100),
  });

  const url = `${EIGHT_BY_EIGHT_ANALYTICS_BASE}/call-records?${params.toString()}`;
  const res = await fetch8x8Analytics(url, cfg);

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

  const url = `${EIGHT_BY_EIGHT_ANALYTICS_BASE}/pbxes/${encodeURIComponent(cfg.pbxId)}/calls/${encodeURIComponent(cleanCallId)}`;
  const res = await fetch8x8Analytics(url, cfg);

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
