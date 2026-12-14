import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Telcode (CallPlatform) API Client and Provider Adapter
 * Base URL: https://api.callplatform.com.au/v1
 */

export interface TelcodeUser {
  id: string;
  email?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  phone_number?: string;
  extension?: string;
  status?: string;
}

export interface TelcodeNumber {
  id: string;
  number: string;
  name?: string;
  type?: string;
  assigned_to?: string;
}

export interface TelcodeRecordingAnalysis {
  recording_id: number | string;
  call_id: string;
  analysed: boolean;
  analysed_at?: string;
  analysis?: {
    summary?: string;
    outcome?: string;
    sentiment?: {
      overall?: number;
      start?: number;
      end?: number;
    };
    quality_score?: number;
    quality_checks?: Array<{ name: string; passed: boolean; detail?: string }>;
    compliance_flags?: any[];
    coaching_flags?: any[];
    action_items?: string[];
    objections?: any[];
  };
}

export interface TelcodeCallRecord {
  call_id: string;
  id?: string;
  direction: 'inbound' | 'outbound';
  status: string;
  from?: string;
  to?: string;
  caller?: string;
  destination?: string;
  caller_number?: string;
  callee_number?: string;
  agent_id?: string;
  agent_name?: string;
  agent_email?: string;
  agent_number?: string;
  started_at?: string;
  ended_at?: string;
  duration?: number;
  duration_seconds?: number;
  recording_url?: string;
  transcript?: string | any[];
  summary?: string;
  disposition?: string;
}

export function getTelcodeBaseUrl(baseUrlOverride?: string): string {
  const url = (
    baseUrlOverride ||
    process.env.TELCODE_API_BASE_URL ||
    'https://api.callplatform.com.au/v1'
  ).trim().replace(/\/+$/, '');
  return url;
}

export function getTelcodeApiKey(): string | null {
  const key = (
    process.env.TELCODE_API_KEY ||
    process.env.NEXT_PUBLIC_TELCODE_API_KEY ||
    ''
  ).trim().replace(/^["']|["']$/g, '');
  return key || null;
}

export function getTelcodeAccountId(): number | null {
  const raw = (process.env.TELCODE_ACCOUNT_ID || '').trim().replace(/^["']|["']$/g, '');
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function getTelcodeAuthHeaders(apiKeyOverride?: string): Record<string, string> | null {
  const key = apiKeyOverride?.trim() || getTelcodeApiKey();
  if (!key) return null;
  return {
    Authorization: `Bearer ${key}`,
    'X-API-Key': key,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

/**
 * Tests Telcode API connectivity using the provided or environment API key.
 */
export async function testTelcodeConnection(
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<{
  success: boolean;
  userCount?: number;
  error?: string;
}> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers) {
    return { success: false, error: 'Telcode API key is not configured in environment or settings.' };
  }

  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    for (const path of ['/media/recordings?per_page=1', '/health', '/ping', '/users?limit=10', '/calls?limit=1']) {
      const res = await fetch(`${baseUrl}${path}`, {
        headers,
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const items = Array.isArray(data) ? data : data.items || data.users || data.data || [];
        return {
          success: true,
          userCount: Array.isArray(items) ? items.length : undefined,
        };
      }
      if (res.status === 401 || res.status === 403) {
        const errText = await res.text().catch(() => '');
        return { success: false, error: `Telcode auth failed (${res.status}): ${errText || 'Unauthorized'}` };
      }
    }
    return {
      success: false,
      error: 'Telcode API key is set, but none of the standard probe paths (/health, /ping, /users, /calls) returned 200 OK.',
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error connecting to Telcode API' };
  }
}

function normalizeTelcodeDialNumber(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  // Convert Australian local 10-digit numbers (04xx..., 02xx..., 03xx..., 07xx..., 08xx...) to E.164 +61...
  if (/^0[23478]\d{8}$/.test(cleaned)) {
    return `+61${cleaned.slice(1)}`;
  }
  if (/^61[23478]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return cleaned;
}

export type TelcodeAddressBookContactType = 'contact' | 'operator' | 'franchisee';

/**
 * Creates an entry in the Telcode / Pulse address book (POST /v1/address-book).
 */
export async function createTelcodeAddressBookContact(params: {
  name: string;
  target: string;
  description?: string;
  accountId?: number;
  idempotencyKey?: string;
}): Promise<{
  success: boolean;
  id?: number | string;
  name?: string;
  accountId?: number;
  createdAt?: string;
  error?: string;
  raw?: any;
}> {
  const headers = getTelcodeAuthHeaders();
  if (!headers) {
    return { success: false, error: 'Telcode API key is not configured.' };
  }

  const accountId = params.accountId ?? getTelcodeAccountId();
  if (!accountId) {
    return { success: false, error: 'TELCODE_ACCOUNT_ID is not configured.' };
  }

  const normalizedTarget = normalizeTelcodeDialNumber(params.target);
  const name = params.name.trim();
  if (!normalizedTarget || !name) {
    return { success: false, error: 'Contact name and destination target are required.' };
  }

  const baseUrl = getTelcodeBaseUrl();
  const idempotencyKey = params.idempotencyKey || crypto.randomUUID();
  const requestBody = {
    account_id: accountId,
    name,
    destinations: [
      {
        target: normalizedTarget,
        description: (params.description || '').trim(),
      },
    ],
  };

  try {
    const res = await fetch(`${baseUrl}/address-book`, {
      method: 'POST',
      headers: {
        ...headers,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(requestBody),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        error: data?.message || data?.error || `Telcode address-book create failed (${res.status})`,
        raw: data,
      };
    }

    const entry = data?.data || data;
    return {
      success: true,
      id: entry?.id,
      name: entry?.name || name,
      accountId: entry?.account_id ?? accountId,
      createdAt: entry?.created_at,
      raw: data,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error creating Telcode address book contact' };
  }
}

/**
 * Ensures a contact, operator, or franchisee exists in the Telcode address book.
 * Checks Firestore `telcode_address_book` first so existing entries are never recreated.
 */
export async function ensureTelcodeAddressBookEntry(params: {
  phoneNumber: string;
  contactName: string;
  contactType: TelcodeAddressBookContactType;
  description?: string;
  entityCollection?: string;
  entityId?: string;
}): Promise<{
  success: boolean;
  created: boolean;
  telcodeId?: number | string;
  error?: string;
}> {
  const normalizedPhone = normalizeTelcodeDialNumber(params.phoneNumber);
  const contactName = params.contactName.trim();
  if (!normalizedPhone || !contactName) {
    return { success: false, created: false, error: 'Missing phoneNumber or contactName' };
  }

  const db = getFirestore(adminApp);
  const docRef = db.collection('telcode_address_book').doc(normalizedPhone);

  try {
    const existing = await docRef.get();
    if (existing.exists) {
      const data = existing.data();
      if (data?.telcodeId !== undefined && data?.telcodeId !== null) {
        return {
          success: true,
          created: false,
          telcodeId: data.telcodeId,
        };
      }
    }
  } catch (err) {
    console.warn('[Telcode Provider] Failed to check telcode_address_book cache:', err);
  }

  const description = params.description?.trim() || params.contactType;
  const created = await createTelcodeAddressBookContact({
    name: contactName,
    target: normalizedPhone,
    description,
  });

  if (!created.success || created.id === undefined || created.id === null) {
    return {
      success: false,
      created: false,
      error: created.error || 'Failed to create Telcode address book entry',
    };
  }

  const nowIso = new Date().toISOString();
  try {
    await docRef.set(
      {
        telcodeId: created.id,
        name: created.name || contactName,
        accountId: created.accountId ?? getTelcodeAccountId(),
        contactType: params.contactType,
        phoneNumber: normalizedPhone,
        description,
        createdAt: created.createdAt || nowIso,
        updatedAt: nowIso,
        ...(params.entityCollection ? { entityCollection: params.entityCollection } : {}),
        ...(params.entityId ? { entityId: params.entityId } : {}),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('[Telcode Provider] Failed to store telcode_address_book record in Firestore:', err);
  }

  if (params.entityCollection && params.entityId) {
    try {
      await db.collection(params.entityCollection).doc(params.entityId).set(
        { telcodeAddressBookId: created.id },
        { merge: true }
      );
    } catch (err) {
      console.warn('[Telcode Provider] Failed to update entity telcodeAddressBookId:', err);
    }
  }

  return {
    success: true,
    created: true,
    telcodeId: created.id,
  };
}

/**
 * Initiates an outbound call via Telcode REST API (POST /v1/calls).
 * Rings the rep's Telcode extension and connects to the destination number.
 */
export async function initiateTelcodeOutboundCall(params: {
  toNumber: string;
  extension: string;
  idempotencyKey?: string;
}): Promise<{ success: boolean; callId?: string; error?: string; raw?: any }> {
  const headers = getTelcodeAuthHeaders();
  if (!headers) {
    return { success: false, error: 'Telcode API key is not configured.' };
  }
  if (!params.extension) {
    return { success: false, error: 'Rep Telcode extension (telcodeUserId) is required to initiate an outbound call.' };
  }

  const baseUrl = getTelcodeBaseUrl();
  const idempotencyKey = params.idempotencyKey || crypto.randomUUID();
  const normalizedNumber = normalizeTelcodeDialNumber(params.toNumber);
  const requestBody = {
    extension: params.extension,
    number: normalizedNumber,
  };
  console.log('[Telcode Provider] Outbound call request:', {
    url: `${baseUrl}/calls`,
    idempotencyKey,
    body: requestBody,
  });
  try {
    const res = await fetch(`${baseUrl}/calls`, {
      method: 'POST',
      headers: {
        ...headers,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(requestBody),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        error: data?.message || data?.error || `Telcode outbound call failed (${res.status})`,
        raw: data,
      };
    }
    const callId =
      String(data?.call_id || data?.id || data?.data?.call_id || data?.data?.id || '').trim() || undefined;
    return { success: true, callId, raw: data };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error initiating Telcode outbound call' };
  }
}

/**
 * Fetches a single Telcode call by ID.
 */
export async function fetchTelcodeCall(
  callId: string,
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<TelcodeCallRecord | null> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers || !callId) return null;
  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    const res = await fetch(`${baseUrl}/calls/${encodeURIComponent(callId)}`, {
      headers,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return (data?.data || data?.call || data) as TelcodeCallRecord | null;
  } catch (err) {
    console.error('[Telcode Provider] fetchTelcodeCall error:', err);
    return null;
  }
}

function normalizeTelcodeRecord(raw: any): TelcodeCallRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const callId = String(raw.call_id || raw.callId || raw.recording_id || raw.id || '').trim();
  if (!callId) return null;

  const rawDir = String(raw.direction || raw.call_direction || 'inbound').toLowerCase();
  const direction: 'inbound' | 'outbound' = rawDir.includes('out') ? 'outbound' : 'inbound';

  return {
    ...raw,
    call_id: callId,
    id: raw.id ? String(raw.id) : callId,
    direction,
    status: String(raw.status || raw.disposition || raw.outcome || 'completed'),
    from: raw.from || raw.caller || raw.caller_number || raw.from_number || undefined,
    to: raw.to || raw.destination || raw.callee || raw.callee_number || raw.to_number || undefined,
    agent_id: raw.agent_id || raw.user_id || raw.extension || raw.user?.extension || raw.user?.id || undefined,
    agent_name: raw.agent_name || raw.user_name || raw.user?.name || undefined,
    agent_email: raw.agent_email || raw.user_email || raw.user?.email || undefined,
    agent_number: raw.agent_number || raw.line_number || raw.did || undefined,
    started_at: raw.started_at || raw.created_at || raw.timestamp || undefined,
    ended_at: raw.ended_at || undefined,
    duration_seconds: Number(raw.duration_seconds ?? raw.duration ?? 0) || 0,
    recording_url: raw.recording_url || raw.recordingUrl || raw.media_url || undefined,
  };
}

/**
 * Fetches Telcode calls within a millisecond timestamp range.
 */
export async function fetchTelcodeCallsInRange(
  startMs: number,
  endMs: number,
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<TelcodeCallRecord[]> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers) return [];
  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(endMs).toISOString();
    const startDate = new Date(startMs).toISOString().slice(0, 10);
    const endDate = new Date(endMs + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const candidateUrls = [
      `${baseUrl}/calls?started_after=${encodeURIComponent(startIso)}&started_before=${encodeURIComponent(endIso)}&limit=100`,
      `${baseUrl}/calls?limit=100`,
      `${baseUrl}/media/recordings?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}&per_page=100`,
    ];

    const byId = new Map<string, TelcodeCallRecord>();
    let callsEndpointMethodNotAllowed = false;
    for (const url of candidateUrls) {
      if (callsEndpointMethodNotAllowed && url.includes('/calls?')) {
        continue;
      }
      const res = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const list = Array.isArray(data)
          ? data
          : data.calls || data.recordings || data.items || data.data || [];
        if (Array.isArray(list) && list.length > 0) {
          for (const item of list) {
            const norm = normalizeTelcodeRecord(item);
            if (!norm) continue;
            const tsStr = norm.started_at || norm.ended_at;
            if (tsStr) {
              const tsMs = new Date(tsStr).getTime();
              if (!isNaN(tsMs) && (tsMs < startMs || tsMs > endMs)) {
                continue;
              }
            }
            if (!byId.has(norm.call_id)) {
              byId.set(norm.call_id, norm);
            }
          }
          if (byId.size > 0 && url.includes('/calls?')) {
            break;
          }
        }
      } else {
        if (res.status === 405 && url.includes('/calls?')) {
          callsEndpointMethodNotAllowed = true;
        }
        console.warn(`[Telcode Provider] GET ${url} returned ${res.status}`);
      }
    }
    return Array.from(byId.values());
  } catch (err) {
    console.error('[Telcode Provider] fetchTelcodeCallsInRange error:', err);
    return [];
  }
}

export interface TelcodeTranscriptHints {
  recordingId?: string | number;
  phoneNumber?: string;
  callDate?: string | number;
}

function normalizePhoneSuffix(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return digits.length > 9 ? digits.slice(-9) : digits;
}

function parseTelcodeStringTranscript(
  rawText: string
): Array<{ speaker: string; text: string }> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: Array<{ speaker: string; text: string }> = [];
  for (const line of lines) {
    const match = line.match(/^([^:]{1,40}):\s+(.+)$/);
    if (!match) {
      return [{ speaker: 'Transcript', text: rawText.trim() }];
    }
    parsed.push({ speaker: match[1].trim(), text: match[2].trim() });
  }
  return parsed.length > 0 ? parsed : [{ speaker: 'Transcript', text: rawText.trim() }];
}

async function resolveTelcodeRecordingPayload(
  baseUrl: string,
  headers: Record<string, string>,
  callId: string,
  hints?: TelcodeTranscriptHints,
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<{ payload: any; resolvedRecordingId?: string | number } | null> {
  const fetchRecordingById = async (id: string | number) => {
    const res = await fetch(`${baseUrl}/media/recordings/${encodeURIComponent(String(id))}`, {
      headers,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    return json?.data || json || null;
  };

  // 0. If caller already knows the Telcode numeric recording ID, use it first
  if (hints?.recordingId && String(hints.recordingId) !== String(callId)) {
    const byHintId = await fetchRecordingById(hints.recordingId);
    if (byHintId) {
      return { payload: byHintId, resolvedRecordingId: byHintId.id ?? hints.recordingId };
    }
  }

  // 1. Primary CallPlatform endpoint: GET /v1/media/recordings/{id}
  const byCallId = await fetchRecordingById(callId);
  if (byCallId) {
    return { payload: byCallId, resolvedRecordingId: byCallId.id ?? callId };
  }

  // 2. Fallback: /calls/{id}/transcript or /calls/{id}
  const transcriptRes = await fetch(`${baseUrl}/calls/${encodeURIComponent(callId)}/transcript`, {
    headers,
    cache: 'no-store',
  });
  if (transcriptRes.ok) {
    const json = await transcriptRes.json().catch(() => null);
    const payload = json?.data || json;
    if (payload) return { payload };
  }

  const callPayload = await fetchTelcodeCall(callId, apiKeyOverride, baseUrlOverride);
  if (callPayload) {
    return { payload: callPayload };
  }

  // 3. Search /v1/media/recordings because call.completed webhook call_id (UUID)
  // often differs from the recording's numeric id and c2c-... call_id.
  const targetMs = hints?.callDate ? new Date(hints.callDate).getTime() : NaN;
  const queryParams = new URLSearchParams({ per_page: '100' });
  if (!isNaN(targetMs)) {
    const startDate = new Date(targetMs - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const endDate = new Date(targetMs + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    queryParams.set('start_date', startDate);
    queryParams.set('end_date', endDate);
  }

  const listRes = await fetch(`${baseUrl}/media/recordings?${queryParams.toString()}`, {
    headers,
    cache: 'no-store',
  });
  if (!listRes.ok) return null;

  const listJson = await listRes.json().catch(() => ({}));
  const recordings: any[] = Array.isArray(listJson)
    ? listJson
    : listJson.data || listJson.recordings || listJson.items || [];
  if (!Array.isArray(recordings) || recordings.length === 0) return null;

  const exactMatch = recordings.find(
    (r) => String(r?.id) === String(callId) || String(r?.call_id || '') === String(callId)
  );
  if (exactMatch?.id) {
    const full = await fetchRecordingById(exactMatch.id);
    if (full) return { payload: full, resolvedRecordingId: exactMatch.id };
  }

  const targetPhone = normalizePhoneSuffix(hints?.phoneNumber);
  if (targetPhone) {
    const phoneMatches = recordings.filter((r) => {
      const callerSuffix = normalizePhoneSuffix(r?.caller);
      const destSuffix = normalizePhoneSuffix(r?.destination);
      return callerSuffix === targetPhone || destSuffix === targetPhone;
    });

    if (phoneMatches.length > 0) {
      let bestMatch: any = null;
      if (!isNaN(targetMs)) {
        const MAX_DELTA_MS = 15 * 60 * 1000;
        let bestDelta = Infinity;
        for (const r of phoneMatches) {
          const recMs = new Date(r?.created_at || r?.started_at || '').getTime();
          if (isNaN(recMs)) continue;
          const delta = Math.abs(recMs - targetMs);
          if (delta <= MAX_DELTA_MS && delta < bestDelta) {
            bestDelta = delta;
            bestMatch = r;
          }
        }
      } else {
        bestMatch = phoneMatches[0];
      }

      if (bestMatch?.id) {
        const full = await fetchRecordingById(bestMatch.id);
        if (full) return { payload: full, resolvedRecordingId: bestMatch.id };
      }
    }
  }

  return null;
}

/**
 * Fetches a transcript for a Telcode recording/call ID via /media/recordings/{id}
 * with fallback to /calls/{id}/transcript and /media/recordings search.
 */
export async function fetchTelcodeTranscript(
  callId: string,
  apiKeyOverride?: string,
  baseUrlOverride?: string,
  hints?: TelcodeTranscriptHints
): Promise<{
  transcriptFound: boolean;
  utterances: Array<{ speaker: string; text: string; startTime?: number; endTime?: number }>;
  rawText?: string;
  summary?: string;
  recordingUrl?: string;
  recordingId?: string | number;
  analysis?: TelcodeRecordingAnalysis['analysis'];
}> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers || !callId) {
    return { transcriptFound: false, utterances: [] };
  }
  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    const resolved = await resolveTelcodeRecordingPayload(
      baseUrl,
      headers,
      callId,
      hints,
      apiKeyOverride,
      baseUrlOverride
    );
    if (!resolved?.payload) {
      return { transcriptFound: false, utterances: [] };
    }

    const payload = resolved.payload;
    const recordingId = resolved.resolvedRecordingId;
    let analysis: TelcodeRecordingAnalysis['analysis'] | undefined = payload.analysis || undefined;
    if (!analysis && recordingId) {
      const analysisResp = await fetchTelcodeRecordingAnalysis(recordingId, apiKeyOverride, baseUrlOverride);
      if (analysisResp?.analysed && analysisResp.analysis) {
        analysis = analysisResp.analysis;
      }
    }
    const rawTranscript = payload.transcript || payload.transcription || payload.utterances || payload.lines;
    const summary =
      (typeof payload.summary === 'string' && payload.summary.trim() ? payload.summary.trim() : undefined) ||
      (typeof analysis?.summary === 'string' && analysis.summary.trim() ? analysis.summary.trim() : undefined);
    const recordingUrl =
      payload.recording_url ||
      payload.recordingUrl ||
      (recordingId ? getTelcodeAudioProxyUrl(recordingId) : undefined);

    if (Array.isArray(rawTranscript) && rawTranscript.length > 0) {
      const utterances = rawTranscript.map((item: any) => ({
        speaker: String(item.speaker || item.role || item.participant || 'Speaker'),
        text: String(item.text || item.content || item.transcript || ''),
        ...(typeof item.start_time === 'number' ? { startTime: item.start_time } : {}),
        ...(typeof item.end_time === 'number' ? { endTime: item.end_time } : {}),
      })).filter((u) => u.text.trim().length > 0);
      return { transcriptFound: utterances.length > 0, utterances, summary, recordingUrl, recordingId, analysis };
    }

    if (typeof rawTranscript === 'string' && rawTranscript.trim().length > 0) {
      const utterances = parseTelcodeStringTranscript(rawTranscript);
      return {
        transcriptFound: true,
        utterances,
        rawText: rawTranscript.trim(),
        summary,
        recordingUrl,
        recordingId,
        analysis,
      };
    }

    return { transcriptFound: false, utterances: [], summary, recordingUrl, recordingId, analysis };
  } catch (err) {
    console.error('[Telcode Provider] fetchTelcodeTranscript error:', err);
    return { transcriptFound: false, utterances: [] };
  }
}

export function getTelcodeAudioProxyUrl(recordingId: string | number): string {
  return `/api/telcode/recordings/${encodeURIComponent(String(recordingId))}/audio`;
}

/**
 * Fetches a fresh short-lived S3 presigned audio download URL via /media/recordings/{id}/download.
 */
export async function fetchTelcodeRecordingDownloadUrl(
  recordingId: string | number,
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<string | null> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers || !recordingId) return null;
  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    const res = await fetch(
      `${baseUrl}/media/recordings/${encodeURIComponent(String(recordingId))}/download`,
      { headers, cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const url = json?.data?.url || json?.url || null;
    return typeof url === 'string' && url.trim() ? url.trim() : null;
  } catch (err) {
    console.error('[Telcode Provider] fetchTelcodeRecordingDownloadUrl error:', err);
    return null;
  }
}

/**
 * Fetches AI call analysis for a Telcode recording ID via /media/recordings/{id}/analysis.
 */
export async function fetchTelcodeRecordingAnalysis(
  recordingId: string | number,
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<TelcodeRecordingAnalysis | null> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers || !recordingId) return null;
  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    const res = await fetch(
      `${baseUrl}/media/recordings/${encodeURIComponent(String(recordingId))}/analysis`,
      { headers, cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    return (json?.data || json) as TelcodeRecordingAnalysis | null;
  } catch (err) {
    console.error('[Telcode Provider] fetchTelcodeRecordingAnalysis error:', err);
    return null;
  }
}

export async function fetchTelcodeUsers(
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<TelcodeUser[]> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers) return [];
  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    const res = await fetch(`${baseUrl}/users?limit=100`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    const list = Array.isArray(data) ? data : data.users || data.items || data.data || [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function fetchTelcodeNumbers(
  apiKeyOverride?: string,
  baseUrlOverride?: string
): Promise<TelcodeNumber[]> {
  const headers = getTelcodeAuthHeaders(apiKeyOverride);
  if (!headers) return [];
  const baseUrl = getTelcodeBaseUrl(baseUrlOverride);
  try {
    const res = await fetch(`${baseUrl}/numbers?limit=100`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    const list = Array.isArray(data) ? data : data.numbers || data.items || data.data || [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
