import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  findAllLeadsByPhoneNumberServer,
  findFranchiseesByPhoneNumberServer,
  findOperatorsByPhoneNumberServer,
  logTranscriptActivityServer,
} from '@/services/firebase-server';
import { touchDebtLastContactedIfOverdue } from '@/lib/debt-management-server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import {
  fetchTelcodeCallsInRange,
  fetchTelcodeRecordingAnalysis,
  fetchTelcodeTranscript,
  getTelcodeAudioProxyUrl,
} from './telcode-provider';
import type { TranscriptAnalysis } from '@/lib/types';
import { normalizeAustralianPhone, phonesMatch } from '@/lib/phone-utils';
import { lookupClassifiedPhoneNumber, recordClassifiedPhoneHit } from '@/lib/call-classification-server';

const db = getFirestore(adminApp);

export interface TelcodeWebhookSyncResult {
  success: boolean;
  ignored?: boolean;
  test?: boolean;
  message: string;
  reference?: string;
  callId?: string;
  matchedLeadId?: string;
  collectionType?: string;
}

function normalizeDigits(phone: string | undefined | null): string {
  return normalizeAustralianPhone(phone) || String(phone || '').replace(/\D/g, '');
}

function formatDuration(seconds: number | undefined | null): string {
  if (!seconds || seconds <= 0) return '0s';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

/**
 * Resolves a Telcode user/agent to a ProspectPlus user profile.
 */
async function resolveTelcodeRep(payload: Record<string, any>, fallbackAgentNumber?: string) {
  const agentId =
    payload.user?.extension ||
    payload.answered_by ||
    payload.agent_id ||
    payload.user_id ||
    payload.telcode_user_id ||
    '';
  const agentEmail = payload.user?.email || payload.agent_email || payload.user_email || payload.email || '';
  const agentNumber = payload.agent_number || payload.line_number || fallbackAgentNumber || '';

  try {
    if (agentEmail) {
      const snap = await db.collection('users').where('email', '==', String(agentEmail).trim().toLowerCase()).limit(1).get();
      if (!snap.empty) {
        const d = snap.docs[0].data();
        return { uid: snap.docs[0].id, displayName: d.displayName || d.email, email: d.email };
      }
    }
    if (agentId) {
      const snap = await db.collection('users').where('telcodeUserId', '==', String(agentId).trim()).limit(1).get();
      if (!snap.empty) {
        const d = snap.docs[0].data();
        return { uid: snap.docs[0].id, displayName: d.displayName || d.email, email: d.email };
      }
    }
    if (agentNumber) {
      const norm = normalizeDigits(agentNumber);
      if (norm) {
        const snap = await db.collection('users').where('telcodePhoneNumber', '!=', '').get();
        for (const docSnap of snap.docs) {
          const d = docSnap.data();
          if (normalizeDigits(d.telcodePhoneNumber) === norm) {
            return { uid: docSnap.id, displayName: d.displayName || d.email, email: d.email };
          }
        }
      }
    }
  } catch (err) {
    console.warn('[Telcode Sync] Failed to resolve rep:', err);
  }
  return null;
}

function mapTelcodeAnalysis(rawAnalysis: any, fallbackSummary?: string): TranscriptAnalysis | undefined {
  if (!rawAnalysis && !fallbackSummary) return undefined;
  const summary = String(rawAnalysis?.summary || fallbackSummary || '').trim();
  if (!summary && !rawAnalysis?.action_items?.length) return undefined;

  const overall = rawAnalysis?.sentiment?.overall;
  let sentiment: 'Positive' | 'Negative' | 'Neutral' = 'Neutral';
  if (typeof overall === 'number') {
    if (overall > 0.2) sentiment = 'Positive';
    else if (overall < -0.2) sentiment = 'Negative';
  } else if (typeof rawAnalysis?.sentiment === 'string') {
    const s = rawAnalysis.sentiment.toLowerCase();
    if (s.includes('pos')) sentiment = 'Positive';
    else if (s.includes('neg')) sentiment = 'Negative';
  }

  return {
    summary: summary || 'Telcode AI call analysis',
    sentiment,
    actionItems: Array.isArray(rawAnalysis?.action_items) ? rawAnalysis.action_items.map(String) : [],
    keyTopics: Array.isArray(rawAnalysis?.objections)
      ? rawAnalysis.objections.map((o: any) => (typeof o === 'string' ? o : o?.topic || o?.name || '')).filter(Boolean)
      : [],
  };
}

function normalizeTelcodeUtterances(
  rawTranscript: unknown,
  authorName: string
): Array<{ speaker: string; text: string; participant_type: 'internal' | 'external' }> {
  if (Array.isArray(rawTranscript) && rawTranscript.length > 0) {
    return rawTranscript
      .map((item: any) => {
        const speaker = String(item?.speaker || item?.role || item?.participant || 'Speaker');
        const text = String(item?.text || item?.content || item?.transcript || '').trim();
        const speakerLower = speaker.toLowerCase();
        const isInternal =
          item?.participant_type === 'internal' ||
          speakerLower.includes('agent') ||
          speakerLower.includes('rep') ||
          speakerLower.includes('staff') ||
          speakerLower === authorName.toLowerCase();
        return {
          speaker,
          text,
          participant_type: (isInternal ? 'internal' : 'external') as 'internal' | 'external',
        };
      })
      .filter((u) => u.text.length > 0);
  }
  if (typeof rawTranscript === 'string' && rawTranscript.trim().length > 0) {
    return [
      {
        speaker: 'Transcript',
        text: rawTranscript.trim(),
        participant_type: 'external',
      },
    ];
  }
  return [];
}

function safeIsoDate(val: unknown): string {
  if (!val) return new Date().toISOString();
  try {
    const d = new Date(val as any);
    if (!isNaN(d.getTime())) return d.toISOString();
  } catch {
    // ignore invalid date
  }
  return new Date().toISOString();
}

/**
 * Checks if a Telcode call_id has already been saved to prevent duplicate processing.
 */
async function isCallAlreadySaved(callId: string): Promise<boolean> {
  if (!callId) return false;
  const unassignedDoc = await db.collection('unassigned_calls').doc(`telcode_${callId}`).get();
  if (unassignedDoc.exists) return true;

  // Single-field collectionGroup query (avoids requiring a composite index)
  const existingAct = await db
    .collectionGroup('activity')
    .where('callId', '==', callId)
    .limit(10)
    .get();
  return existingAct.docs.some((d) => d.data()?.telephonyProvider === 'telcode');
}

/**
 * Processes an incoming Telcode / CallPlatform webhook payload.
 * - Handles `test: true` payloads by recording them in `telcode_webhook_test_logs` without mutating CRM data.
 * - Deduplicates on `call_id` as required by CallPlatform Connector Studio.
 * - Matches inbound/outbound calls to leads, companies, franchisees, or `unassigned_calls`.
 */
export async function syncTelcodeWebhookPayload(
  payload: Record<string, any>,
  meta?: {
    headers?: Record<string, string>;
    overrideTarget?: { leadId: string; collectionType?: string; activityId?: string };
  }
): Promise<TelcodeWebhookSyncResult> {
  const isTest =
    payload?.type === 'webhook.test' ||
    payload?.test === true ||
    payload?.test === 'true' ||
    payload?.data?.test === true ||
    payload?.data?.test === 'true';

  const dataBlock = payload?.data && typeof payload.data === 'object' ? payload.data : null;
  const aiDetails = payload?.details && typeof payload.details === 'object' ? payload.details : null;
  const aiAgentName = typeof payload?.agent === 'string' ? payload.agent.trim() : '';
  const webhookSource = typeof payload?.source === 'string' ? payload.source.trim() : '';
  const unwrapped: Record<string, any> =
    (dataBlock?.call && typeof dataBlock.call === 'object' ? dataBlock.call : null) ||
    (dataBlock?.example && typeof dataBlock.example === 'object' ? dataBlock.example : null) ||
    (dataBlock && (dataBlock.call_id || dataBlock.caller || dataBlock.destination || dataBlock.direction)
      ? dataBlock
      : null) ||
    (payload?.call && typeof payload.call === 'object' ? payload.call : null) ||
    payload;

  const callId = String(unwrapped.call_id || unwrapped.callId || unwrapped.id || payload.call_id || payload.id || '').trim();

  // 1. Handle Settings > Webhooks ("webhook.test") & Connector Studio ("test": true) payloads
  if (isTest) {
    console.log('[Telcode Webhook] Test payload received:', JSON.stringify({ callId: callId || null, payload, headers: meta?.headers || {} }));
    try {
      await db.collection('telcode_webhook_test_logs').add({
        receivedAt: new Date().toISOString(),
        callId: callId || null,
        payload,
        ...(meta?.headers ? { headers: meta.headers } : {}),
      });
    } catch (logErr) {
      console.error('[Telcode Sync] Failed writing telcode_webhook_test_logs:', logErr);
    }
    return {
      success: true,
      test: true,
      callId: callId || undefined,
      message: 'Test webhook payload received and logged to telcode_webhook_test_logs.',
    };
  }

  // 2. Respect telephony settings if Telcode is explicitly disabled
  const settings = await getTelephonySettingsServer();
  if (settings.telcode?.enabled === false && settings.activeProvider !== 'telcode') {
    return {
      success: true,
      ignored: true,
      callId: callId || undefined,
      message: 'Telcode is currently disabled.',
    };
  }

  if (!callId) {
    return {
      success: false,
      message: 'Missing call_id in Telcode webhook payload.',
    };
  }

  // 3. Idempotency check using call_id
  if (await isCallAlreadySaved(callId)) {
    return {
      success: true,
      ignored: true,
      callId,
      message: `Call ${callId} already saved; ignoring duplicate webhook.`,
    };
  }

  const rawDirection = String(unwrapped.direction || unwrapped.call_direction || 'inbound').toLowerCase();
  const direction: 'inbound' | 'outbound' = rawDirection.includes('out') ? 'outbound' : 'inbound';

  const fromNumber = String(
    unwrapped.from ||
      unwrapped.caller ||
      unwrapped.caller_number ||
      unwrapped.from_number ||
      aiDetails?.callback_number ||
      ''
  ).trim();
  const toNumber = String(
    unwrapped.to ||
      unwrapped.destination ||
      unwrapped.callee ||
      unwrapped.callee_number ||
      unwrapped.called_number ||
      unwrapped.to_number ||
      ''
  ).trim();
  const externalNumber = direction === 'outbound' ? (toNumber || fromNumber) : (fromNumber || toNumber);

  const durationSeconds = Number(unwrapped.duration_seconds ?? unwrapped.duration ?? 0) || 0;
  let recordingUrl = String(unwrapped.recording_url || unwrapped.recordingUrl || unwrapped.recording || '').trim();
  let recordingId = unwrapped.recording_id || (unwrapped.has_recording ? unwrapped.id : undefined);
  let telcodeAnalysis = unwrapped.analysis || null;
  if (!telcodeAnalysis && recordingId) {
    const analysisResp = await fetchTelcodeRecordingAnalysis(recordingId, settings.telcode?.apiKey, settings.telcode?.baseUrl);
    if (analysisResp?.analysed && analysisResp.analysis) {
      telcodeAnalysis = analysisResp.analysis;
    }
  }

  let summary = String(unwrapped.summary || unwrapped.ai_summary || telcodeAnalysis?.summary || '').trim();
  let rawTranscript: unknown = unwrapped.transcript || unwrapped.transcription || unwrapped.utterances || unwrapped.lines;
  const status = String(unwrapped.status || unwrapped.disposition || unwrapped.outcome || telcodeAnalysis?.outcome || 'completed').trim();
  const timestampIso = unwrapped.ended_at || unwrapped.started_at || unwrapped.timestamp || payload.created_at || new Date().toISOString();

  const rep = await resolveTelcodeRep(unwrapped, direction === 'inbound' ? toNumber : fromNumber);
  const authorName = rep?.displayName || String(unwrapped.user?.name || unwrapped.agent_name || aiAgentName || 'Telcode').trim();
  const authorEmail = rep?.email || undefined;

  let utterances = normalizeTelcodeUtterances(rawTranscript, authorName);
  if (utterances.length === 0 && (recordingId || callId)) {
    const fetched = await fetchTelcodeTranscript(
      String(recordingId || callId),
      settings.telcode?.apiKey,
      settings.telcode?.baseUrl,
      {
        recordingId,
        phoneNumber: externalNumber,
        callDate: timestampIso,
      }
    );
    if (fetched.recordingId && !recordingId) {
      recordingId = fetched.recordingId;
    }
    if (fetched.analysis && !telcodeAnalysis) {
      telcodeAnalysis = fetched.analysis;
    }
    if (fetched.summary && !summary) {
      summary = fetched.summary;
    }
    if (fetched.transcriptFound && fetched.utterances.length > 0) {
      utterances = normalizeTelcodeUtterances(fetched.utterances, authorName);
      rawTranscript = fetched.rawText || fetched.utterances;
    }
  }
  if (recordingId && (!recordingUrl || recordingUrl.includes('s3.') || recordingUrl.includes('X-Amz-'))) {
    recordingUrl = getTelcodeAudioProxyUrl(recordingId);
  }
  const transcriptText =
    typeof rawTranscript === 'string'
      ? rawTranscript.trim()
      : utterances.map((u) => `${u.speaker}: ${u.text}`).join('\n');
  const mappedAnalysis = mapTelcodeAnalysis(telcodeAnalysis, summary);

  const aiMetaParts = aiDetails
    ? [
        aiDetails.call_reason ? `Reason: ${aiDetails.call_reason}` : '',
        aiDetails.message_team ? `Team: ${aiDetails.message_team}` : '',
        aiDetails.priority ? `Priority: ${aiDetails.priority}` : '',
      ].filter(Boolean)
    : [];

  const noteParts = [
    `${direction === 'outbound' ? 'Outbound' : 'Inbound'} ${aiAgentName ? `${aiAgentName}` : 'Telcode'} call (${status})`,
    externalNumber ? `with ${externalNumber}` : '',
    durationSeconds > 0 ? `• Duration: ${formatDuration(durationSeconds)}` : '',
    aiMetaParts.length > 0 ? `\n${aiMetaParts.join(' • ')}` : '',
    summary ? `\nSummary: ${summary}` : '',
  ].filter(Boolean);

  const activityData: Record<string, any> = {
    type: 'Call',
    date: safeIsoDate(timestampIso),
    direction,
    duration: formatDuration(durationSeconds),
    durationSeconds,
    durationLabel: formatDuration(durationSeconds),
    notes: noteParts.join(' '),
    callId,
    author: authorName,
    ...(authorEmail ? { email: authorEmail } : {}),
    telephonyProvider: 'telcode',
    telephonyStatus: status,
    disposition: status,
    phoneNumber: externalNumber,
    ...(recordingUrl ? { recordingUrl } : {}),
    ...(recordingId ? { telcodeRecordingId: recordingId } : {}),
    ...(telcodeAnalysis ? { telcodeAnalysis } : {}),
    ...(summary ? { transcriptSummary: summary } : {}),
    ...(transcriptText ? { transcript: transcriptText } : {}),
    ...(utterances.length > 0 ? { transcriptUtterances: utterances } : {}),
    ...(aiAgentName ? { aiAgentName } : {}),
    ...(webhookSource ? { webhookSource } : {}),
    ...(aiDetails ? { aiAgentDetails: aiDetails } : {}),
    event: payload.type || payload.event || 'call.completed',
    ...(unwrapped.service_name ? { serviceName: unwrapped.service_name } : {}),
    ...(typeof unwrapped.internal === 'boolean' ? { internalCall: unwrapped.internal } : {}),
    rawTelcodePayload: payload,
  };

  // 3.5 Explicit override target (from manual /api/telcode/sync-call)
  if (meta?.overrideTarget?.leadId) {
    const col = meta.overrideTarget.collectionType === 'companies' ? 'companies' : 'leads';
    const actId = meta.overrideTarget.activityId || `telcode_${callId}`;
    await db.collection(col).doc(meta.overrideTarget.leadId).collection('activity').doc(actId).set(activityData, { merge: true });
    await db.collection(col).doc(meta.overrideTarget.leadId).set(
      {
        lastCallId: callId,
        recentCallIds: FieldValue.arrayUnion(callId),
        searchKeywords: FieldValue.arrayUnion(`telcode-${callId}`),
      },
      { merge: true }
    );
    if (utterances.length > 0 || mappedAnalysis) {
      const fallbackUtterances = utterances.length > 0
        ? utterances
        : [{ speaker: 'Summary', text: summary, participant_type: 'external' as const }];
      await logTranscriptActivityServer(meta.overrideTarget.leadId, col, {
        content: JSON.stringify(fallbackUtterances),
        author: authorName,
        callId,
        phoneNumber: externalNumber,
        date: activityData.date,
        ...(recordingUrl ? { recordingUrl } : {}),
        ...(recordingId ? { telcodeRecordingId: recordingId } : {}),
        telephonyProvider: 'telcode',
        ...(mappedAnalysis ? { analysis: mappedAnalysis } : {}),
      });
    }
    return {
      success: true,
      callId,
      matchedLeadId: meta.overrideTarget.leadId,
      collectionType: col,
      message: `Manually synced Telcode call ${callId} to ${col}/${meta.overrideTarget.leadId}.`,
    };
  }

  // 4. Outbound correlation: update an existing 'initiated' Call activity if present
  // Uses the existing (type ASC, date DESC) COLLECTION_GROUP index on `activity`
  if (direction === 'outbound' && externalNumber) {
    const lookbackIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const recentCalls = await db
      .collectionGroup('activity')
      .where('type', '==', 'Call')
      .where('date', '>=', lookbackIso)
      .orderBy('date', 'desc')
      .limit(50)
      .get();

    for (const docSnap of recentCalls.docs) {
      const data = docSnap.data();
      if (
        data.telephonyProvider === 'telcode' &&
        data.telephonyStatus === 'initiated' &&
        phonesMatch(data.phoneNumber, externalNumber)
      ) {
        const matchedId = docSnap.ref.parent.parent?.id;
        const matchedCol = docSnap.ref.parent.parent?.parent.id;
        await docSnap.ref.set(
          {
            ...activityData,
            ...(matchedId ? { matchedEntityId: matchedId } : {}),
            ...(matchedCol ? { matchedEntityType: matchedCol } : {}),
          },
          { merge: true }
        );
        if (
          matchedId &&
          (matchedCol === 'leads' ||
            matchedCol === 'companies' ||
            matchedCol === 'franchisees' ||
            matchedCol === 'operators')
        ) {
          await db.collection(matchedCol).doc(matchedId).set(
            {
              lastCallId: callId,
              recentCallIds: FieldValue.arrayUnion(callId),
              searchKeywords: FieldValue.arrayUnion(`telcode-${callId}`),
            },
            { merge: true }
          );
          if (matchedCol === 'companies') {
            await touchDebtLastContactedIfOverdue(db, matchedId, {
              contactedAt: activityData.date,
            });
          }
          if (utterances.length > 0 || mappedAnalysis) {
            const fallbackUtterances = utterances.length > 0
              ? utterances
              : [{ speaker: 'Summary', text: summary, participant_type: 'external' as const }];
            await logTranscriptActivityServer(matchedId, matchedCol, {
              content: JSON.stringify(fallbackUtterances),
              author: authorName,
              callId,
              phoneNumber: externalNumber,
              date: activityData.date,
              ...(recordingUrl ? { recordingUrl } : {}),
              telephonyProvider: 'telcode',
              ...(mappedAnalysis ? { analysis: mappedAnalysis } : {}),
            });
          }
        }
        return {
          success: true,
          callId,
          matchedLeadId: matchedId,
          collectionType: matchedCol,
          message: `Correlated outbound Telcode call ${callId} to initiated activity.`,
        };
      }
    }
  }

  // 5. Match ALL CRM Leads / Companies / Franchisees / Operators by phone number (caller_number, then callback_number fallback)
  const candidateNumbers = [
    externalNumber,
    typeof aiDetails?.callback_number === 'string' ? aiDetails.callback_number.trim() : '',
  ].filter((num, idx, arr) => Boolean(num) && (idx === 0 || !phonesMatch(num, arr[0])));

  for (const candidatePhone of candidateNumbers) {
    const [leadMatches, franchiseeMatches, operatorMatches] = await Promise.all([
      findAllLeadsByPhoneNumberServer(candidatePhone),
      findFranchiseesByPhoneNumberServer(candidatePhone),
      findOperatorsByPhoneNumberServer(candidatePhone),
    ]);

    if (leadMatches.length === 0 && franchiseeMatches.length === 0 && operatorMatches.length === 0) {
      continue;
    }

    const leadCandidates = await Promise.all(
      leadMatches.slice(0, 15).map(async (m) => {
        const colName: 'leads' | 'companies' = m.type === 'companies' ? 'companies' : 'leads';
        const snap = await db.collection(colName).doc(m.id).get().catch(() => null);
        const d = snap?.data() || {};
        const name = String(d.companyName || d.businessName || d.name || '').trim() || m.id;
        const subtitle = d.status ? String(d.status).trim() : undefined;
        return { ...m, colName, name, subtitle };
      })
    );

    const allMatchedEntities = [
      ...leadCandidates.map((c) => ({
        id: c.id,
        type: c.colName as 'leads' | 'companies',
        name: c.name,
        ...(c.subtitle ? { subtitle: c.subtitle } : {}),
      })),
      ...franchiseeMatches.map((f) => ({
        id: f.id,
        type: 'franchisees' as const,
        name: f.name || 'Franchisee',
      })),
      ...operatorMatches.map((o) => ({
        id: o.id,
        type: 'operators' as const,
        name: o.name || 'Operator',
        ...(o.franchiseeName ? { subtitle: o.franchiseeName } : {}),
      })),
    ];

    if (leadCandidates.length > 0) {
      const hintBiz = typeof aiDetails?.business_name === 'string' ? aiDetails.business_name.trim().toLowerCase() : '';
      const bizMatched = hintBiz
        ? leadCandidates.find((c) => c.name && (c.name.toLowerCase().includes(hintBiz) || hintBiz.includes(c.name.toLowerCase())))
        : undefined;
      const primary = bizMatched || leadCandidates.find((c) => c.type === 'companies') || leadCandidates[0];
      const col = primary.colName;
      const matchedActivityData = {
        ...activityData,
        matchedEntityId: primary.id,
        matchedEntityType: col,
        ...(primary.name ? { matchedEntityName: primary.name } : {}),
        matchedEntities: allMatchedEntities,
      };

      await db.collection(col).doc(primary.id).collection('activity').doc(`telcode_${callId}`).set(matchedActivityData);
      await db.collection(col).doc(primary.id).set(
        {
          lastCallId: callId,
          recentCallIds: FieldValue.arrayUnion(callId),
          searchKeywords: FieldValue.arrayUnion(`telcode-${callId}`),
        },
        { merge: true }
      );
      if (col === 'companies') {
        await touchDebtLastContactedIfOverdue(db, primary.id, {
          contactedAt: activityData.date,
        });
      }
      if (utterances.length > 0 || mappedAnalysis) {
        const fallbackUtterances = utterances.length > 0
          ? utterances
          : [{ speaker: 'Summary', text: summary, participant_type: 'external' as const }];
        await logTranscriptActivityServer(primary.id, col, {
          content: JSON.stringify(fallbackUtterances),
          author: authorName,
          callId,
          phoneNumber: candidatePhone,
          date: activityData.date,
          ...(recordingUrl ? { recordingUrl } : {}),
          telephonyProvider: 'telcode',
          ...(mappedAnalysis ? { analysis: mappedAnalysis } : {}),
        });
      }
      return {
        success: true,
        reference: `telcode_${callId}`,
        callId,
        matchedLeadId: primary.id,
        collectionType: col,
        message: `Logged Telcode call ${callId} to ${col}/${primary.id} (${allMatchedEntities.length} total matched profiles).`,
      };
    }

    if (franchiseeMatches.length > 0) {
      const fran = franchiseeMatches[0];
      await db.collection('franchisees').doc(fran.id).collection('activity').doc(`telcode_${callId}`).set({
        ...activityData,
        matchedEntityId: fran.id,
        matchedEntityType: 'franchisees',
        ...(fran.name ? { matchedEntityName: fran.name } : {}),
        matchedEntities: allMatchedEntities,
      });
      await db.collection('franchisees').doc(fran.id).set(
        {
          lastCallId: callId,
          recentCallIds: FieldValue.arrayUnion(callId),
          searchKeywords: FieldValue.arrayUnion(`telcode-${callId}`),
        },
        { merge: true }
      );
      if (utterances.length > 0 || mappedAnalysis) {
        const fallbackUtterances = utterances.length > 0
          ? utterances
          : [{ speaker: 'Summary', text: summary, participant_type: 'external' as const }];
        await logTranscriptActivityServer(fran.id, 'franchisees', {
          content: JSON.stringify(fallbackUtterances),
          author: authorName,
          callId,
          phoneNumber: candidatePhone,
          date: activityData.date,
          ...(recordingUrl ? { recordingUrl } : {}),
          telephonyProvider: 'telcode',
          ...(mappedAnalysis ? { analysis: mappedAnalysis } : {}),
        });
      }
      return {
        success: true,
        reference: `telcode_${callId}`,
        callId,
        matchedLeadId: fran.id,
        collectionType: 'franchisees',
        message: `Logged Telcode call ${callId} to franchisees/${fran.id}.`,
      };
    }

    if (operatorMatches.length > 0) {
      const op = operatorMatches[0];
      await db.collection('operators').doc(op.id).collection('activity').doc(`telcode_${callId}`).set({
        ...activityData,
        matchedEntityId: op.id,
        matchedEntityType: 'operators',
        matchedEntityName: op.name,
        matchedEntities: allMatchedEntities,
      });
      await db.collection('operators').doc(op.id).set(
        {
          lastCallId: callId,
          recentCallIds: FieldValue.arrayUnion(callId),
          searchKeywords: FieldValue.arrayUnion(`telcode-${callId}`),
        },
        { merge: true }
      );
      if (utterances.length > 0 || mappedAnalysis) {
        const fallbackUtterances = utterances.length > 0
          ? utterances
          : [{ speaker: 'Summary', text: summary, participant_type: 'external' as const }];
        await logTranscriptActivityServer(op.id, 'operators', {
          content: JSON.stringify(fallbackUtterances),
          author: authorName,
          callId,
          phoneNumber: candidatePhone,
          date: activityData.date,
          ...(recordingUrl ? { recordingUrl } : {}),
          telephonyProvider: 'telcode',
          ...(mappedAnalysis ? { analysis: mappedAnalysis } : {}),
        });
      }
      return {
        success: true,
        reference: `telcode_${callId}`,
        callId,
        matchedLeadId: op.id,
        collectionType: 'operators',
        message: `Logged Telcode call ${callId} to operators/${op.id}.`,
      };
    }
  }

  // 6. Unmatched -> unassigned_calls
  const classifiedMatch = await lookupClassifiedPhoneNumber(activityData.phoneNumber);
  const nowIso = new Date().toISOString();
  await db.collection('unassigned_calls').doc(`telcode_${callId}`).set({
    ...activityData,
    createdAt: nowIso,
    ...(classifiedMatch
      ? {
          resolutionStatus: 'classified',
          classification: classifiedMatch.classification,
          classificationLabel: classifiedMatch.label,
          autoClassified: true,
          resolvedAt: nowIso,
        }
      : {}),
  });
  if (classifiedMatch) {
    await recordClassifiedPhoneHit(classifiedMatch.normalizedPhone, activityData.date);
  }

  return {
    success: true,
    reference: `telcode_${callId}`,
    callId,
    collectionType: 'unassigned_calls',
    message: `Saved unmatched Telcode call ${callId} to unassigned_calls.`,
  };
}

/**
 * Manually syncs the most recent Telcode call matching a lead/company phone number.
 */
export async function syncRecentTelcodeCallForLead(
  leadId: string,
  phoneNumber: string,
  collectionType = 'leads',
  activityId?: string
): Promise<TelcodeWebhookSyncResult> {
  const targetDigits = normalizeDigits(phoneNumber);
  if (!targetDigits) {
    return { success: false, message: 'Invalid or empty phoneNumber for Telcode sync.' };
  }

  const now = Date.now();
  const calls = await fetchTelcodeCallsInRange(now - 7 * 24 * 60 * 60 * 1000, now);
  const matching = calls.find((c) => {
    const fromD = normalizeDigits(c.from || c.caller || c.caller_number);
    const toD = normalizeDigits(c.to || c.destination || c.callee_number);
    return fromD.endsWith(targetDigits.slice(-9)) || toD.endsWith(targetDigits.slice(-9));
  });

  if (!matching) {
    // Fallback: check unassigned_calls in Firestore for a recent Telcode webhook call matching this number
    try {
      const unassignedSnap = await db
        .collection('unassigned_calls')
        .where('telephonyProvider', '==', 'telcode')
        .limit(50)
        .get();
      for (const docSnap of unassignedSnap.docs) {
        const d = docSnap.data();
        if (phonesMatch(d.phoneNumber, phoneNumber) && d.callId) {
          const col = collectionType === 'companies' ? 'companies' : 'leads';
          const actId = activityId || docSnap.id;
          await db.collection(col).doc(leadId).collection('activity').doc(actId).set(d, { merge: true });
          await db.collection(col).doc(leadId).set(
            {
              lastCallId: d.callId,
              recentCallIds: FieldValue.arrayUnion(d.callId),
              searchKeywords: FieldValue.arrayUnion(`telcode-${d.callId}`),
            },
            { merge: true }
          );
          await docSnap.ref.delete().catch(() => {});
          return {
            success: true,
            callId: d.callId,
            matchedLeadId: leadId,
            collectionType: col,
            message: `Linked Telcode call ${d.callId} from unassigned_calls.`,
          };
        }
      }
    } catch (err) {
      console.warn('[Telcode Sync] unassigned_calls fallback failed:', err);
    }

    return {
      success: false,
      message: `No recent Telcode call found for ${phoneNumber} in the last 7 days.`,
    };
  }

  return syncTelcodeWebhookPayload(matching as Record<string, any>, {
    overrideTarget: { leadId, collectionType, activityId },
  });
}
