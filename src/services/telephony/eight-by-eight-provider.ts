const EIGHT_BY_EIGHT_ANALYTICS_BASE = 'https://api.8x8.com/analytics/work/v2';
const EIGHT_BY_EIGHT_STORAGE_BASE = 'https://api.8x8.com/storage';

export interface EightByEightConfig {
  pbxId: string;
  apiKey: string;
  apiSecret: string;
  username?: string;
  password?: string;
  storageRegion?: string;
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
  aaPath?: string;
  ivrDigit?: string;
  ivrOption?: string;
  ivrDestinationExt?: string;
  ivrDestinationName?: string;
  ivrLabel?: string;
  answeredByExtension?: string;
  answeredByName?: string;
  ringAttemptExtensions?: string[];
  isInternal?: boolean;
  raw?: Record<string, any>;
}

export interface EightByEightRawCallLeg {
  callId: string;
  legId?: string;
  parentCallId?: string | null;
  transferToCallId?: string | null;
  caller?: string;
  callerName?: string;
  callee?: string;
  calleeName?: string;
  direction?: string;
  dnis?: string;
  lra?: string;
  answered?: string | boolean;
  missed?: string | boolean;
  abandoned?: string | boolean;
  cause?: string;
  callerSvcName?: string | null;
  calleeSvcName?: string | null;
  aaPath?: string;
  talkTimeMS?: number;
  [key: string]: any;
}

export interface EightByEightCallLeg {
  extension?: string;
  name?: string;
  answered?: boolean;
  talkTimeSeconds?: number;
  disposition?: string;
  isTransfer?: boolean;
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
  answeredByExtension?: string;
  answeredByName?: string;
  transferredToExtension?: string;
  transferredToName?: string;
  legs?: EightByEightCallLeg[];
  raw: Record<string, any>;
}

export function get8x8Config(overrides?: Partial<EightByEightConfig>): EightByEightConfig {
  return {
    pbxId: (overrides?.pbxId || process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791').trim(),
    apiKey: (overrides?.apiKey || process.env.EIGHT_BY_EIGHT_API_KEY || '').trim(),
    apiSecret: (overrides?.apiSecret || process.env.EIGHT_BY_EIGHT_API_SECRET || '').trim(),
    username: (overrides?.username || process.env.EIGHT_BY_EIGHT_USERNAME || '').trim(),
    password: (overrides?.password || process.env.EIGHT_BY_EIGHT_PASSWORD || '').trim(),
    storageRegion: (overrides?.storageRegion || process.env.EIGHT_BY_EIGHT_STORAGE_REGION || 'ap').trim() || 'ap',
  };
}

export function format8x8UtcTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export function format8x8SydneyTimestamp(date: Date): string {
  return date.toLocaleString('sv-SE', { timeZone: 'Australia/Sydney' });
}

let cachedOAuthToken: { cacheKey: string; token: string; expiresAt: number } | null = null;
let cachedStorageOAuthToken: { cacheKey: string; token: string; expiresAt: number } | null = null;

export function clear8x8TokenCache(): void {
  cachedOAuthToken = null;
  cachedStorageOAuthToken = null;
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

function parseDurationMsToSeconds(val: unknown): number | undefined {
  if (typeof val === 'number' && !Number.isNaN(val) && val >= 0) return Math.round(val / 1000);
  const str = String(val ?? '').trim();
  if (!str) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(str)) return Math.round(Number(str) / 1000);
  const parts = str.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return undefined;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return undefined;
}

function parseDurationSeconds(item: Record<string, any>): number | undefined {
  if (typeof item.durationSeconds === 'number' && item.durationSeconds >= 0) {
    return Math.round(item.durationSeconds);
  }
  if (typeof item.callTimeMS === 'number' && item.callTimeMS >= 0) {
    return Math.round(item.callTimeMS / 1000);
  }
  if (typeof item.talkTimeMS === 'number' && item.talkTimeMS >= 0) {
    return Math.round(item.talkTimeMS / 1000);
  }
  return parseDurationMsToSeconds(item.callTime ?? item.duration ?? item.talkTime);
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
      : parseDurationMsToSeconds(item.talkTime);
  const callTime =
    typeof item.callTimeMS === 'number' && item.callTimeMS >= 0
      ? Math.round(item.callTimeMS / 1000)
      : parseDurationMsToSeconds(item.callTime) ?? parseDurationSeconds(item);
  const ringDuration =
    typeof item.ringTimeMS === 'number' && item.ringTimeMS >= 0
      ? Math.round(item.ringTimeMS / 1000)
      : typeof item.ringDurationMS === 'number' && item.ringDurationMS >= 0
        ? Math.round(item.ringDurationMS / 1000)
        : parseDurationMsToSeconds(item.ringDuration ?? item.ringTime);

  const duration = callTime ?? talkTime ?? parseDurationSeconds(item);
  const isInternal =
    dirLower.includes('internal') ||
    (looksLikeExtension(caller) && looksLikeExtension(callee));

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
    isInternal,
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
  options?: { pageSize?: number; maxPages?: number; pbxId?: string; apiKey?: string; apiSecret?: string }
): Promise<EightByEightCdrRecord[]> {
  const cfg = get8x8Config(options);
  if (!cfg.apiKey || !cfg.pbxId) {
    throw new Error('8x8 credentials (EIGHT_BY_EIGHT_API_KEY / EIGHT_BY_EIGHT_PBX_ID) are missing.');
  }

  const pageSize = options?.pageSize ?? 200;
  const maxPages = options?.maxPages ?? 20;
  const allRows: EightByEightCdrRecord[] = [];
  let scrollId: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({
      pbxId: cfg.pbxId,
      startTime: format8x8UtcTimestamp(startTime),
      endTime: format8x8UtcTimestamp(endTime),
      timeZone: 'UTC',
      pageSize: String(pageSize),
      ...(scrollId ? { scrollId } : {}),
    });

    const url = `${EIGHT_BY_EIGHT_ANALYTICS_BASE}/call-records?${params.toString()}`;
    const res = await fetch8x8Analytics(url, cfg);

    if (!res.ok) {
      if (page > 0) break;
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

    for (const item of rows) {
      const normalized = normalizeCdrItem(item);
      if (normalized) allRows.push(normalized);
    }

    const nextScrollId = typeof json?.meta?.scrollId === 'string' ? json.meta.scrollId.trim() : '';
    const totalCount = typeof json?.meta?.totalRecordCount === 'number' ? json.meta.totalRecordCount : 0;
    if (!nextScrollId || rows.length < pageSize || (totalCount > 0 && allRows.length >= totalCount)) {
      break;
    }
    scrollId = nextScrollId;
  }

  return allRows;
}

/**
 * Parses 8x8 Auto Attendant `aaPath` strings such as:
 * - "3 (No Option Name), Redirect to 2002"
 * - "1 (Sales), Redirect to 3001"
 * - "6 (No Option Name), Redirect to 3006"
 */
export function parse8x8AaPath(aaPath?: string): {
  digit?: string;
  optionName?: string;
  destinationExt?: string;
} {
  const raw = String(aaPath || '').trim();
  if (!raw) return {};

  const digitMatch = raw.match(/^([0-9*#]+)(?:\s*\(([^)]+)\))?/);
  const digit = digitMatch?.[1]?.trim() || undefined;
  const rawOptName = digitMatch?.[2]?.trim();
  const optionName =
    rawOptName && rawOptName.toLowerCase() !== 'no option name' ? rawOptName : undefined;

  const redirectMatch = raw.match(/Redirect\s+to\s+([A-Za-z0-9_+*-]+)/i);
  const destinationExt = redirectMatch?.[1]?.trim() || undefined;

  return { digit, optionName, destinationExt };
}

/**
 * Queries 8x8 Work Analytics v2 Call Legs for a time range in UTC.
 * Call legs expose Auto Attendant `aaPath` selections, Ring Group / Queue hops,
 * and the actual answering agent extension when summary CDRs only list the AA extension.
 */
export async function fetch8x8CallLegsInRange(
  startTime: Date,
  endTime: Date,
  options?: { pageSize?: number; maxPages?: number; pbxId?: string; apiKey?: string; apiSecret?: string }
): Promise<EightByEightRawCallLeg[]> {
  const cfg = get8x8Config(options);
  if (!cfg.apiKey || !cfg.pbxId) {
    throw new Error('8x8 credentials (EIGHT_BY_EIGHT_API_KEY / EIGHT_BY_EIGHT_PBX_ID) are missing.');
  }

  const pageSize = options?.pageSize ?? 200;
  const maxPages = options?.maxPages ?? 20;
  const allRows: EightByEightRawCallLeg[] = [];
  let scrollId: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({
      pbxId: cfg.pbxId,
      startTime: format8x8UtcTimestamp(startTime),
      endTime: format8x8UtcTimestamp(endTime),
      timeZone: 'UTC',
      pageSize: String(pageSize),
      ...(scrollId ? { scrollId } : {}),
    });

    const url = `${EIGHT_BY_EIGHT_ANALYTICS_BASE}/call-legs?${params.toString()}`;
    const res = await fetch8x8Analytics(url, cfg);

    if (!res.ok) {
      if (page > 0) break;
      const bodyText = await res.text().catch(() => '');
      throw new Error(`8x8 Call Legs query failed (${res.status}): ${bodyText.slice(0, 200)}`);
    }

    const json = await res.json().catch(() => ({}));
    const rows: any[] = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.legs)
        ? json.legs
        : Array.isArray(json)
          ? json
          : [];

    for (const r of rows) {
      if (r && r.callId) allRows.push(r as EightByEightRawCallLeg);
    }

    const nextScrollId = typeof json?.meta?.scrollId === 'string' ? json.meta.scrollId.trim() : '';
    const totalCount = typeof json?.meta?.totalRecordCount === 'number' ? json.meta.totalRecordCount : 0;
    if (!nextScrollId || rows.length < pageSize || (totalCount > 0 && allRows.length >= totalCount)) {
      break;
    }
    scrollId = nextScrollId;
  }

  return allRows;
}

const NON_AGENT_SERVICES = new Set([
  'CPXMLService',
  'RingGroupService',
  'ACDOperatorService',
  'RecordServiceAdvanced',
]);

/**
 * Enriches normalized 8x8 CDR records in-place (returning updated copies) with
 * Auto Attendant / IVR path, destination Ring Group / Queue name, and the actual
 * answering agent extension/name resolved from `/analytics/work/v2/call-legs`.
 */
export function enrich8x8CdrsWithCallLegs(
  cdrs: EightByEightCdrRecord[],
  legs: EightByEightRawCallLeg[]
): EightByEightCdrRecord[] {
  if (cdrs.length === 0 || legs.length === 0) return cdrs;

  const legsByCallId = new Map<string, EightByEightRawCallLeg[]>();
  const childLegsByParentId = new Map<string, EightByEightRawCallLeg[]>();
  const extNameMap = new Map<string, string>();

  for (const leg of legs) {
    const cid = String(leg.callId || '').trim();
    if (!cid) continue;
    if (!legsByCallId.has(cid)) legsByCallId.set(cid, []);
    legsByCallId.get(cid)!.push(leg);

    const pid = leg.parentCallId ? String(leg.parentCallId).trim() : '';
    if (pid) {
      if (!childLegsByParentId.has(pid)) childLegsByParentId.set(pid, []);
      childLegsByParentId.get(pid)!.push(leg);
    }

    const calleeExt = extractPartyValue(leg.callee);
    const calleeName = extractPartyValue(leg.calleeName);
    if (calleeExt && calleeName && looksLikeExtension(calleeExt) && !extNameMap.has(calleeExt)) {
      extNameMap.set(calleeExt, calleeName);
    }
  }

  return cdrs.map((cdr) => {
    const ownLegs = legsByCallId.get(cdr.callId) || [];
    const parentId =
      ownLegs.find((l) => l.parentCallId)?.parentCallId ||
      (cdr.raw?.parentCallId ? String(cdr.raw.parentCallId).trim() : '');
    const parentLegs = parentId ? legsByCallId.get(parentId) || [] : [];
    const childLegs = childLegsByParentId.get(cdr.callId) || [];
    const allRelatedLegs = [...ownLegs, ...parentLegs, ...childLegs];

    // 1. Find Auto Attendant aaPath (or detect Main AA leg where caller hung up without pressing an option)
    const aaLeg = allRelatedLegs.find((l) => String(l.aaPath || '').trim().length > 0);
    const aaMenuLeg =
      aaLeg ||
      allRelatedLegs.find((l) => l.calleeSvcName === 'CPXMLService');
    const aaPath = aaLeg ? String(aaLeg.aaPath).trim() : undefined;
    const parsedAa = parse8x8AaPath(aaPath);
    const fallbackAaDest = cdr.raw?.aaDestination ? String(cdr.raw.aaDestination).trim() : undefined;
    const destinationExt = parsedAa.destinationExt || fallbackAaDest;

    // 2. Resolve destination Ring Group / Queue name
    const routingLeg = allRelatedLegs.find(
      (l) =>
        (l.calleeSvcName === 'RingGroupService' || l.calleeSvcName === 'ACDOperatorService') &&
        (!destinationExt || String(l.callee || '').trim() === destinationExt)
    );
    const aaName = aaMenuLeg?.calleeName ? String(aaMenuLeg.calleeName).trim() : undefined;
    const ivrDestinationName =
      (routingLeg?.calleeName ? String(routingLeg.calleeName).trim() : undefined) ||
      (destinationExt ? extNameMap.get(destinationExt) : undefined) ||
      (!parsedAa.digit && aaMenuLeg ? aaName : undefined);

    const isInboundCall = String(cdr.direction || '').toLowerCase().includes('in');
    const isAaNoOption = Boolean(isInboundCall && aaMenuLeg && !parsedAa.digit && !destinationExt);

    const ivrOption = parsedAa.digit
      ? parsedAa.optionName
        ? `Option ${parsedAa.digit}: ${parsedAa.optionName}`
        : `Option ${parsedAa.digit}`
      : isAaNoOption
        ? 'No Option Chosen'
        : undefined;

    let ivrLabel: string | undefined;
    if (ivrOption && !isAaNoOption && ivrDestinationName) {
      ivrLabel = `${ivrOption} · ${ivrDestinationName}`;
    } else if (ivrOption && !isAaNoOption && destinationExt) {
      ivrLabel = `${ivrOption} → Ext ${destinationExt}`;
    } else if (isAaNoOption) {
      ivrLabel = `${aaName || 'Main AA'} · No Option`;
    } else if (ivrOption) {
      ivrLabel = ivrOption;
    } else if (ivrDestinationName) {
      ivrLabel = ivrDestinationName;
    }

    // 3. Resolve actual answering internal agent extension & name (fixes Main AA "4000" callee)
    const answeredAgentLeg = [...ownLegs, ...childLegs].find((l) => {
      const isAnswered = parseBoolFlag(l.answered, ['answered']) === true;
      const calleeExt = extractPartyValue(l.callee);
      const svc = String(l.calleeSvcName || '').trim();
      return isAnswered && looksLikeExtension(calleeExt) && calleeExt !== '4000' && !NON_AGENT_SERVICES.has(svc);
    });

    const answeredByExtension = answeredAgentLeg ? extractPartyValue(answeredAgentLeg.callee) : undefined;
    const answeredByName = answeredAgentLeg ? extractPartyValue(answeredAgentLeg.calleeName) : undefined;

    // Collect all internal agent extensions that had a ring attempt (including unanswered queue/ring-group legs)
    const ringAttemptSet = new Set<string>();
    for (const l of [...ownLegs, ...childLegs]) {
      const calleeExt = extractPartyValue(l.callee);
      const svc = String(l.calleeSvcName || '').trim();
      if (calleeExt && looksLikeExtension(calleeExt) && calleeExt !== '4000' && !NON_AGENT_SERVICES.has(svc)) {
        ringAttemptSet.add(calleeExt);
      }
    }
    const ringAttemptExtensions = Array.from(ringAttemptSet);

    // Route attribution: if an inbound call entered via Main AA (4000) and the caller chose an option
    // or reached a queue/ring group, attribute it to the answering agent extension, the IVR destination
    // extension, or the routing leg (RingGroupService/ACDOperatorService) extension (never leave it under 4000).
    // Only calls abandoned on Main AA without reaching a queue/option stay on 4000.
    const routingLegExt = routingLeg ? extractPartyValue(routingLeg.callee) : undefined;
    const routedExtension =
      (answeredByExtension && answeredByExtension !== '4000' ? answeredByExtension : undefined) ||
      (destinationExt && destinationExt !== '4000' ? destinationExt : undefined) ||
      (routingLegExt && looksLikeExtension(routingLegExt) && routingLegExt !== '4000' ? routingLegExt : undefined);
    const routedName =
      answeredByName ||
      (routedExtension === destinationExt || routedExtension === routingLegExt ? ivrDestinationName : undefined);
    const shouldOverrideCalleeExt = Boolean(isInboundCall && routedExtension && routedExtension !== '4000');

    return {
      ...cdr,
      ...(aaPath ? { aaPath } : {}),
      ...(parsedAa.digit ? { ivrDigit: parsedAa.digit } : {}),
      ...(ivrOption ? { ivrOption } : {}),
      ...(destinationExt ? { ivrDestinationExt: destinationExt } : {}),
      ...(ivrDestinationName ? { ivrDestinationName } : {}),
      ...(ivrLabel ? { ivrLabel } : {}),
      ...(answeredByExtension ? { answeredByExtension } : {}),
      ...(answeredByName ? { answeredByName } : {}),
      ...(ringAttemptExtensions.length > 0 ? { ringAttemptExtensions } : {}),
      ...(shouldOverrideCalleeExt
        ? {
            calleeExtension: routedExtension,
            ...(routedName ? { calleeName: routedName } : {}),
          }
        : {}),
    };
  });
}

function extractLegExtensionAndName(leg: Record<string, any>): {
  extension?: string;
  name?: string;
} {
  const calleeObj = leg.callee && typeof leg.callee === 'object' ? leg.callee : undefined;
  const targetObj = leg.target && typeof leg.target === 'object' ? leg.target : undefined;
  const destObj = leg.destination && typeof leg.destination === 'object' ? leg.destination : undefined;

  const rawExt =
    extractPartyValue(leg.calleeExtension) ||
    extractPartyValue(leg.calleeExt) ||
    extractPartyValue(leg.targetExtension) ||
    extractPartyValue(leg.extension) ||
    extractPartyValue(calleeObj?.extension) ||
    extractPartyValue(targetObj?.extension) ||
    extractPartyValue(destObj?.extension) ||
    extractPartyValue(leg.callee);

  const extension = looksLikeExtension(rawExt) ? rawExt : undefined;
  const name =
    extractPartyValue(leg.calleeName) ||
    extractPartyValue(leg.targetName) ||
    extractPartyValue(leg.userName) ||
    (calleeObj ? extractPartyValue(calleeObj.name) : undefined) ||
    (targetObj ? extractPartyValue(targetObj.name) : undefined) ||
    (destObj ? extractPartyValue(destObj.name) : undefined);

  return { extension, name };
}

/**
 * Extracts answering extension and transfer target extension from 8x8 call details / legs.
 */
export function extract8x8CallRouting(data: Record<string, any>): {
  answeredByExtension?: string;
  answeredByName?: string;
  transferredToExtension?: string;
  transferredToName?: string;
  legs?: EightByEightCallLeg[];
} {
  const rawLegs: any[] = Array.isArray(data?.legs)
    ? data.legs
    : Array.isArray(data?.callLegs)
      ? data.callLegs
      : Array.isArray(data?.segments)
        ? data.segments
        : Array.isArray(data?.data?.legs)
          ? data.data.legs
          : [];

  const legs: EightByEightCallLeg[] = rawLegs
    .filter((l) => l && typeof l === 'object')
    .map((leg) => {
      const { extension, name } = extractLegExtensionAndName(leg);
      const talkTimeSeconds =
        typeof leg.talkTimeMS === 'number' && leg.talkTimeMS >= 0
          ? Math.round(leg.talkTimeMS / 1000)
          : parseDurationMsToSeconds(leg.talkTime);
      const disp = String(leg.disposition || leg.status || leg.lastLegDisposition || '').toLowerCase();
      const legType = String(leg.legType || leg.type || leg.event || '').toLowerCase();
      const answered =
        parseBoolFlag(leg.answered, ['answered']) ??
        (Boolean(leg.answeredTime || leg.answered_time) ||
          (typeof talkTimeSeconds === 'number' && talkTimeSeconds > 0) ||
          disp === 'answered');
      const isTransfer =
        Boolean(leg.isTransfer || leg.transferredFrom || leg.transferType) ||
        legType.includes('transfer') ||
        disp.includes('transfer');

      return {
        extension,
        name,
        answered,
        talkTimeSeconds,
        disposition: disp || undefined,
        isTransfer,
      };
    });

  // Find answered internal extension legs (in chronological order)
  const answeredLegs = legs.filter(
    (l) => l.answered && (l.extension || l.name)
  );

  let answeredByExtension =
    answeredLegs[0]?.extension ||
    (looksLikeExtension(extractPartyValue(data?.answeredExtension))
      ? extractPartyValue(data?.answeredExtension)
      : undefined);
  let answeredByName =
    answeredLegs[0]?.name ||
    extractPartyValue(data?.answeredByName) ||
    extractPartyValue(data?.answeredBy);

  // If there is a transfer leg or a second distinct answered extension leg, capture the transfer target
  const transferLeg =
    legs.find((l) => l.isTransfer && (l.extension || l.name)) ||
    answeredLegs.find(
      (l, idx) =>
        idx > 0 &&
        ((l.extension && l.extension !== answeredByExtension) ||
          (l.name && l.name !== answeredByName))
    );

  let transferredToExtension =
    transferLeg?.extension ||
    (looksLikeExtension(extractPartyValue(data?.transferredToExtension))
      ? extractPartyValue(data?.transferredToExtension)
      : undefined);
  let transferredToName =
    transferLeg?.name ||
    extractPartyValue(data?.transferredToName) ||
    extractPartyValue(data?.transferredTo);

  // Avoid reporting transfer to the exact same extension if no distinct target exists
  if (
    transferredToExtension &&
    answeredByExtension &&
    transferredToExtension === answeredByExtension &&
    !transferLeg?.isTransfer
  ) {
    transferredToExtension = undefined;
    transferredToName = undefined;
  }

  return {
    answeredByExtension,
    answeredByName,
    transferredToExtension,
    transferredToName,
    ...(legs.length > 0 ? { legs } : {}),
  };
}

/**
 * Fetches full call details (including recording URL, transcript, and call legs when available)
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
  if (res.status === 403) {
    const bodyText = await res.text().catch(() => '');
    console.warn(`[8x8 Provider] Get Call Details 403 (missing PBX scope on ${cfg.pbxId}): ${bodyText.slice(0, 200)}`);
    return null;
  }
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

  const routing = extract8x8CallRouting(data ?? {});

  return {
    callId: String(data?.callId || cleanCallId),
    direction: data?.direction ? String(data.direction) : undefined,
    caller: data?.caller ? String(data.caller) : undefined,
    callerExtension: data?.callerExtension ? String(data.callerExtension) : undefined,
    callee: data?.callee ? String(data.callee) : undefined,
    calleeExtension: data?.calleeExtension ? String(data.calleeExtension) : undefined,
    startTime: data?.startTime ? String(data.startTime) : undefined,
    durationSeconds: parseDurationSeconds(data ?? {}),
    recordingUrl: recordingUrl ? String(recordingUrl) : undefined,
    transcriptText,
    utterances,
    answeredByExtension: routing.answeredByExtension,
    answeredByName: routing.answeredByName,
    transferredToExtension: routing.transferredToExtension,
    transferredToName: routing.transferredToName,
    legs: routing.legs,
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

// ---------------------------------------------------------------------------
// 8x8 Cloud Storage Service (CSS) v3 — Call Recordings
// ---------------------------------------------------------------------------

import crypto from 'crypto';

export interface EightByEightRecordingMatch {
  objectId: string;
  region: string;
  mimeType?: string;
  createdTime?: string;
  raw?: Record<string, any>;
}

function getAudioSigningSecret(): string {
  return (
    process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET ||
    process.env.CRON_SECRET ||
    process.env.EIGHT_BY_EIGHT_API_SECRET ||
    ''
  ).trim();
}

export function sign8x8AudioToken(objectId: string, region: string): string {
  const secret = getAudioSigningSecret();
  if (!secret) return '';
  return crypto
    .createHmac('sha256', secret)
    .update(`${objectId}:${region}`)
    .digest('hex')
    .slice(0, 32);
}

export function verify8x8AudioToken(objectId: string, region: string, token: string): boolean {
  const expected = sign8x8AudioToken(objectId, region);
  if (!expected || !token || expected.length !== token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}

export function get8x8AudioProxyUrl(objectId: string, region = 'ap'): string {
  const params = new URLSearchParams({ region });
  const token = sign8x8AudioToken(objectId, region);
  if (token) params.set('token', token);
  return `/api/8x8/recordings/${encodeURIComponent(objectId)}/audio?${params.toString()}`;
}

/**
 * Authenticates with 8x8 Cloud Storage Service via OAuth 2.0 client_credentials
 * using Basic base64(apiKey:apiSecret) at POST https://api.8x8.com/oauth/v2/token.
 */
export async function get8x8StorageAccessToken(
  overrides?: Partial<EightByEightConfig> & { forceRefresh?: boolean }
): Promise<string> {
  const { apiKey, apiSecret } = get8x8Config(overrides);
  if (!apiKey || !apiSecret) {
    throw new Error(
      '8x8 Cloud Storage credentials missing: set EIGHT_BY_EIGHT_API_KEY and EIGHT_BY_EIGHT_API_SECRET.'
    );
  }

  const cacheKey = `${apiKey}:${apiSecret.slice(0, 8)}`;
  if (
    !overrides?.forceRefresh &&
    cachedStorageOAuthToken &&
    cachedStorageOAuthToken.cacheKey === cacheKey &&
    Date.now() < cachedStorageOAuthToken.expiresAt
  ) {
    return cachedStorageOAuthToken.token;
  }

  const basicAuth = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
  const res = await fetch('https://api.8x8.com/oauth/v2/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({ grant_type: 'client_credentials' }).toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`8x8 Storage OAuth token request failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json().catch(() => ({}));
  const accessToken = String(data?.access_token || '').trim();
  const expiresIn = Number(data?.expires_in || 1800);
  if (!accessToken) {
    throw new Error('8x8 Storage OAuth response did not include access_token.');
  }

  cachedStorageOAuthToken = {
    cacheKey,
    token: accessToken,
    expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
  };
  return accessToken;
}

async function fetch8x8Storage(
  url: string,
  cfg: EightByEightConfig,
  accept = 'application/json'
): Promise<Response> {
  const token = await get8x8StorageAccessToken(cfg);
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: accept,
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status !== 401) {
    return res;
  }

  cachedStorageOAuthToken = null;
  const freshToken = await get8x8StorageAccessToken({ ...cfg, forceRefresh: true });
  return fetch(url, {
    method: 'GET',
    headers: {
      Accept: accept,
      Authorization: `Bearer ${freshToken}`,
    },
  });
}

/**
 * Resolves the tenant's 8x8 Cloud Storage region (defaults to configured `storageRegion` / 'ap').
 */
export async function resolve8x8StorageRegion(
  overrides?: Partial<EightByEightConfig>
): Promise<string> {
  const cfg = get8x8Config(overrides);
  const preferred = (cfg.storageRegion || 'ap').trim() || 'ap';
  try {
    const res = await fetch8x8Storage(`${EIGHT_BY_EIGHT_STORAGE_BASE}/${encodeURIComponent(preferred)}/v3/regions`, cfg);
    if (!res.ok) return preferred;
    const json = await res.json().catch(() => null);
    const list: any[] = Array.isArray(json)
      ? json
      : Array.isArray(json?.regions)
        ? json.regions
        : Array.isArray(json?.data)
          ? json.data
          : [];
    const firstRegion = list.find((r) => typeof r === 'string' || typeof r?.id === 'string' || typeof r?.name === 'string');
    if (typeof firstRegion === 'string' && firstRegion.trim()) return firstRegion.trim();
    if (firstRegion?.id) return String(firstRegion.id).trim();
    return preferred;
  } catch {
    return preferred;
  }
}

function normalizePhoneTail(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-8) : digits;
}

/**
 * Searches 8x8 Cloud Storage v3 for a call recording matching the given callId or
 * timestamp + phone number window.
 */
export async function find8x8RecordingForCall(
  params: {
    callId: string;
    startTime?: string;
    caller?: string;
    callee?: string;
    durationSeconds?: number;
  },
  overrides?: Partial<EightByEightConfig>
): Promise<EightByEightRecordingMatch | null> {
  const cfg = get8x8Config(overrides);
  if (!cfg.apiKey || !cfg.apiSecret) return null;

  const primaryRegion = (cfg.storageRegion || 'ap').trim() || 'ap';
  const cleanCallId = String(params.callId || '').trim();

  const queryRegionObjects = async (region: string): Promise<any[]> => {
    const extractItems = (json: any): any[] =>
      Array.isArray(json?.content)
        ? json.content
        : Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json?.objects)
            ? json.objects
            : Array.isArray(json)
              ? json
              : [];

    const runQuery = async (filter?: string): Promise<{ ok: boolean; items: any[] }> => {
      const qp = new URLSearchParams({
        ...(filter ? { filter } : {}),
        sortField: 'createdTime',
        sortDirection: 'DESC',
        limit: '50',
      });
      const url = `${EIGHT_BY_EIGHT_STORAGE_BASE}/${encodeURIComponent(region)}/v3/objects?${qp.toString()}`;
      const res = await fetch8x8Storage(url, cfg);
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn(`[8x8 Storage] Objects query failed (${region}, ${res.status}): ${errText.slice(0, 200)}`);
        return { ok: false, items: [] };
      }
      const json = await res.json().catch(() => ({}));
      return { ok: true, items: extractItems(json) };
    };

    const primary = await runQuery('type==callrecording;sourceObjectType==work');
    if (primary.items.length > 0) {
      console.info(`[8x8 Storage] Region "${region}" returned ${primary.items.length} recording object(s) for callId="${cleanCallId}".`);
      return primary.items;
    }

    if (primary.ok) {
      const byType = await runQuery('type==callrecording');
      if (byType.items.length > 0) {
        console.info(`[8x8 Storage] Region "${region}" (type==callrecording) returned ${byType.items.length} object(s) for callId="${cleanCallId}".`);
        return byType.items;
      }

      const unfiltered = await runQuery(undefined);
      console.info(
        `[8x8 Storage] Region "${region}" (unfiltered) returned ${unfiltered.items.length} object(s) for callId="${cleanCallId}".` +
          (unfiltered.items[0]
            ? ` Sample keys/type: type=${unfiltered.items[0].type}, sourceObjectType=${unfiltered.items[0].sourceObjectType}`
            : '')
      );
      return unfiltered.items;
    }

    return [];
  };

  const matchInItems = (items: any[], region: string): EightByEightRecordingMatch | null => {
    if (items.length === 0) return null;

    // 1. Direct match on callId in object metadata / correlation fields
    if (cleanCallId) {
      const direct = items.find((item) => {
        const serialized = JSON.stringify(item).toLowerCase();
        return serialized.includes(cleanCallId.toLowerCase());
      });
      if (direct?.id || direct?.objectId) {
        return {
          objectId: String(direct.id || direct.objectId),
          region,
          mimeType: direct.mimeType || direct.contentType || undefined,
          createdTime: direct.createdTime || undefined,
          raw: direct,
        };
      }
    }

    // 2. Fallback: match by phone tail + createdTime window.
    // Recording objects are created at call END (startTime + durationSeconds + upload delay),
    // so the upper bound must account for call duration rather than a fixed 180s from startTime.
    const targetMs = params.startTime
      ? Date.parse(
          params.startTime.includes(' ') && !params.startTime.includes('T')
            ? `${params.startTime.replace(' ', 'T')}Z`
            : params.startTime
        )
      : NaN;
    const callerTail = normalizePhoneTail(params.caller);
    const calleeTail = normalizePhoneTail(params.callee);
    const hasPhoneFilter = Boolean(callerTail || calleeTail);
    const durationMs =
      typeof params.durationSeconds === 'number' && params.durationSeconds > 0
        ? params.durationSeconds * 1000
        : 0;
    const expectedEndMs = !Number.isNaN(targetMs) ? targetMs + durationMs : NaN;
    const maxAfterStartMs = durationMs > 0 ? durationMs + 300 * 1000 : 3600 * 1000;

    let bestMatch: { item: any; delta: number } | null = null;
    for (const item of items) {
      const createdMs = item.createdTime ? Date.parse(String(item.createdTime)) : NaN;
      if (!Number.isNaN(targetMs) && !Number.isNaN(createdMs)) {
        const sinceStart = createdMs - targetMs;
        if (sinceStart < -60 * 1000 || sinceStart > maxAfterStartMs) continue;

        const serialized = JSON.stringify(item).replace(/\D/g, '');
        const phoneMatch =
          (callerTail && serialized.includes(callerTail)) ||
          (calleeTail && serialized.includes(calleeTail));
        if (hasPhoneFilter && !phoneMatch) continue;

        const delta = Math.abs(createdMs - expectedEndMs);
        if (!bestMatch || delta < bestMatch.delta) {
          bestMatch = { item, delta };
        }
      }
    }

    if (bestMatch?.item?.id || bestMatch?.item?.objectId) {
      const hit = bestMatch.item;
      return {
        objectId: String(hit.id || hit.objectId),
        region,
        mimeType: hit.mimeType || hit.contentType || undefined,
        createdTime: hit.createdTime || undefined,
        raw: hit,
      };
    }

    return null;
  };

  const primaryItems = await queryRegionObjects(primaryRegion);
  const primaryMatch = matchInItems(primaryItems, primaryRegion);
  if (primaryMatch) return primaryMatch;

  // If primary region had no match (e.g. tenant uses 'au'/'aus' instead of default 'ap'),
  // try common fallback regions when no explicit override was given.
  if (!overrides?.storageRegion) {
    const fallbackRegions = ['au', 'ap'].filter(
      (r) => r.toLowerCase() !== primaryRegion.toLowerCase()
    );
    for (const region of fallbackRegions) {
      const items = await queryRegionObjects(region);
      const match = matchInItems(items, region);
      if (match) return match;
    }
    const resolved = await resolve8x8StorageRegion(overrides).catch(() => '');
    if (resolved && !['au', 'ap', primaryRegion.toLowerCase()].includes(resolved.toLowerCase())) {
      const items = await queryRegionObjects(resolved);
      const match = matchInItems(items, resolved);
      if (match) return match;
    }
  }

  return null;
}

/**
 * Fetches the raw audio content response for a recording object from 8x8 Cloud Storage v3.
 */
export async function fetch8x8RecordingContent(
  objectId: string,
  region?: string,
  overrides?: Partial<EightByEightConfig>
): Promise<{ response: Response; contentType: string; contentLength?: string }> {
  const cfg = get8x8Config(overrides);
  const targetRegion = (region || cfg.storageRegion || 'ap').trim() || 'ap';
  const url = `${EIGHT_BY_EIGHT_STORAGE_BASE}/${encodeURIComponent(targetRegion)}/v3/objects/${encodeURIComponent(objectId)}/content`;

  const response = await fetch8x8Storage(url, cfg, '*/*');
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`8x8 Recording content fetch failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  return {
    response,
    contentType: response.headers.get('content-type') || 'audio/mpeg',
    contentLength: response.headers.get('content-length') || undefined,
  };
}

/**
 * Fetches a page of recent call recording objects from 8x8 Cloud Storage v3
 * so callers can match multiple CDRs in a single API request.
 */
export async function list8x8RecordingObjects(
  overrides?: Partial<EightByEightConfig> & { limit?: number }
): Promise<{ items: any[]; region: string }> {
  const cfg = get8x8Config(overrides);
  const primaryRegion = (cfg.storageRegion || 'ap').trim() || 'ap';
  if (!cfg.apiKey || !cfg.apiSecret) return { items: [], region: primaryRegion };

  const tryRegion = async (region: string): Promise<any[]> => {
    const qp = new URLSearchParams({
      sortField: 'createdTime',
      sortDirection: 'DESC',
      limit: String(overrides?.limit ?? 100),
    });
    const url = `${EIGHT_BY_EIGHT_STORAGE_BASE}/${encodeURIComponent(region)}/v3/objects?${qp.toString()}`;
    const res = await fetch8x8Storage(url, cfg);
    if (!res.ok) return [];
    const json = await res.json().catch(() => ({}));
    return Array.isArray(json?.content)
      ? json.content
      : Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.objects)
          ? json.objects
          : Array.isArray(json)
            ? json
            : [];
  };

  const primaryItems = await tryRegion(primaryRegion);
  if (primaryItems.length > 0) return { items: primaryItems, region: primaryRegion };

  if (!overrides?.storageRegion) {
    for (const region of ['au', 'ap'].filter((r) => r.toLowerCase() !== primaryRegion.toLowerCase())) {
      const items = await tryRegion(region);
      if (items.length > 0) return { items, region };
    }
  }

  return { items: [], region: primaryRegion };
}

export function match8x8RecordingFromList(
  items: any[],
  region: string,
  params: { callId: string; startTime?: string; caller?: string; callee?: string }
): EightByEightRecordingMatch | null {
  if (items.length === 0) return null;
  const cleanCallId = String(params.callId || '').trim();

  if (cleanCallId) {
    const direct = items.find((item) =>
      JSON.stringify(item).toLowerCase().includes(cleanCallId.toLowerCase())
    );
    if (direct?.id || direct?.objectId) {
      return {
        objectId: String(direct.id || direct.objectId),
        region,
        mimeType: direct.mimeType || direct.contentType || undefined,
        createdTime: direct.createdTime || undefined,
        raw: direct,
      };
    }
  }

  const targetMs = params.startTime
    ? Date.parse(
        params.startTime.includes(' ') && !params.startTime.includes('T')
          ? `${params.startTime.replace(' ', 'T')}Z`
          : params.startTime
      )
    : NaN;
  const callerTail = normalizePhoneTail(params.caller);
  const calleeTail = normalizePhoneTail(params.callee);

  let bestMatch: { item: any; delta: number } | null = null;
  for (const item of items) {
    const createdMs = item.createdTime ? Date.parse(String(item.createdTime)) : NaN;
    if (!Number.isNaN(targetMs) && !Number.isNaN(createdMs)) {
      const delta = Math.abs(createdMs - targetMs);
      if (delta > 180 * 1000) continue;

      const serialized = JSON.stringify(item).replace(/\D/g, '');
      const phoneMatch =
        (callerTail && serialized.includes(callerTail)) ||
        (calleeTail && serialized.includes(calleeTail));
      if (!phoneMatch && (callerTail || calleeTail)) continue;

      if (!bestMatch || delta < bestMatch.delta) {
        bestMatch = { item, delta };
      }
    }
  }

  if (bestMatch?.item?.id || bestMatch?.item?.objectId) {
    const hit = bestMatch.item;
    return {
      objectId: String(hit.id || hit.objectId),
      region,
      mimeType: hit.mimeType || hit.contentType || undefined,
      createdTime: hit.createdTime || undefined,
      raw: hit,
    };
  }

  return null;
}
