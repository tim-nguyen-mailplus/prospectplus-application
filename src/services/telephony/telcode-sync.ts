import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { findAllLeadsByPhoneNumberServer, findFranchiseesByPhoneNumberServer } from '@/services/firebase-server';
import { touchDebtLastContactedIfOverdue } from '@/lib/debt-management-server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { fetchTelcodeCallsInRange, fetchTelcodeRecordingAnalysis } from './telcode-provider';

const db = getFirestore(adminApp);

export interface TelcodeWebhookSyncResult {
  success: boolean;
  ignored?: boolean;
  test?: boolean;
  message: string;
  callId?: string;
  matchedLeadId?: string;
  collectionType?: string;
}

function normalizeDigits(phone: string | undefined | null): string {
  if (!phone) return '';
  return String(phone).replace(/\D/g, '');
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
async function resolveTelcodeRep(payload: Record<string, any>) {
  const agentId = payload.agent_id || payload.user_id || payload.telcode_user_id || '';
  const agentEmail = payload.agent_email || payload.user_email || payload.email || '';
  const agentNumber = payload.agent_number || payload.line_number || '';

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
  const unwrapped =
    payload?.data && typeof payload.data === 'object' && !payload.call_id && !payload.id
      ? (payload.data as Record<string, any>)
      : payload;
  const callId = String(unwrapped.call_id || unwrapped.callId || unwrapped.id || payload.call_id || payload.id || '').trim();
  const isTest =
    payload?.test === true ||
    payload?.test === 'true' ||
    unwrapped?.test === true ||
    unwrapped?.test === 'true';

  // 1. Handle Connector Studio "Test Send the finished call" payloads
  if (isTest) {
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

  const rawDirection = String(payload.direction || payload.call_direction || 'inbound').toLowerCase();
  const direction: 'inbound' | 'outbound' = rawDirection.includes('out') ? 'outbound' : 'inbound';

  const fromNumber = String(payload.from || payload.caller || payload.caller_number || payload.from_number || '').trim();
  const toNumber = String(payload.to || payload.destination || payload.callee || payload.callee_number || payload.to_number || '').trim();
  const externalNumber = direction === 'outbound' ? (toNumber || fromNumber) : (fromNumber || toNumber);

  const durationSeconds = Number(payload.duration_seconds ?? payload.duration ?? 0) || 0;
  const recordingUrl = String(payload.recording_url || payload.recordingUrl || payload.recording || '').trim();
  const recordingId = payload.recording_id || (payload.has_recording ? payload.id : undefined);
  let telcodeAnalysis = payload.analysis || null;
  if (!telcodeAnalysis && recordingId) {
    const analysisResp = await fetchTelcodeRecordingAnalysis(recordingId);
    if (analysisResp?.analysed && analysisResp.analysis) {
      telcodeAnalysis = analysisResp.analysis;
    }
  }

  const summary = String(payload.summary || payload.ai_summary || telcodeAnalysis?.summary || '').trim();
  const transcriptText = typeof payload.transcript === 'string'
    ? payload.transcript.trim()
    : typeof payload.transcription === 'string'
      ? payload.transcription.trim()
      : '';
  const status = String(payload.status || payload.disposition || payload.outcome || telcodeAnalysis?.outcome || 'completed').trim();
  const timestampIso = payload.ended_at || payload.started_at || payload.timestamp || new Date().toISOString();

  const rep = await resolveTelcodeRep(payload);
  const authorName = rep?.displayName || String(payload.agent_name || 'Telcode').trim();
  const authorEmail = rep?.email || undefined;

  const noteParts = [
    `${direction === 'outbound' ? 'Outbound' : 'Inbound'} Telcode call (${status})`,
    externalNumber ? `with ${externalNumber}` : '',
    durationSeconds > 0 ? `• Duration: ${formatDuration(durationSeconds)}` : '',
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
    ...(transcriptText ? { transcript: transcriptText } : {}),
    event: payload.event || 'call.ended',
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
    return {
      success: true,
      callId,
      matchedLeadId: meta.overrideTarget.leadId,
      collectionType: col,
      message: `Manually synced Telcode call ${callId} to ${col}/${meta.overrideTarget.leadId}.`,
    };
  }

  // 4. Outbound correlation: update an existing 'initiated' Call activity if present
  if (direction === 'outbound' && externalNumber) {
    const extDigits = normalizeDigits(externalNumber);
    // Single-field collectionGroup query (avoids requiring a composite index)
    const recentInitiated = await db
      .collectionGroup('activity')
      .where('telephonyStatus', '==', 'initiated')
      .limit(50)
      .get();

    for (const docSnap of recentInitiated.docs) {
      const data = docSnap.data();
      if (data.telephonyProvider === 'telcode' && normalizeDigits(data.phoneNumber) === extDigits) {
        await docSnap.ref.set(activityData, { merge: true });
        return {
          success: true,
          callId,
          matchedLeadId: docSnap.ref.parent.parent?.id,
          collectionType: docSnap.ref.parent.parent?.parent.id,
          message: `Correlated outbound Telcode call ${callId} to initiated activity.`,
        };
      }
    }
  }

  // 5. Match CRM Lead / Company / Franchisee by phone number
  if (externalNumber) {
    const leadMatches = await findAllLeadsByPhoneNumberServer(externalNumber);
    if (leadMatches.length > 0) {
      const primary = leadMatches[0];
      const col = primary.type === 'companies' ? 'companies' : 'leads';
      await db.collection(col).doc(primary.id).collection('activity').doc(`telcode_${callId}`).set(activityData);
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
      return {
        success: true,
        callId,
        matchedLeadId: primary.id,
        collectionType: col,
        message: `Logged Telcode call ${callId} to ${col}/${primary.id}.`,
      };
    }

    const franchiseeMatches = await findFranchiseesByPhoneNumberServer(externalNumber);
    if (franchiseeMatches.length > 0) {
      const fran = franchiseeMatches[0];
      await db.collection('franchisees').doc(fran.id).collection('activity').doc(`telcode_${callId}`).set(activityData);
      return {
        success: true,
        callId,
        matchedLeadId: fran.id,
        collectionType: 'franchisees',
        message: `Logged Telcode call ${callId} to franchisees/${fran.id}.`,
      };
    }
  }

  // 6. Unmatched -> unassigned_calls
  await db.collection('unassigned_calls').doc(`telcode_${callId}`).set({
    ...activityData,
    createdAt: new Date().toISOString(),
  });

  return {
    success: true,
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
    const fromD = normalizeDigits(c.from || c.caller_number);
    const toD = normalizeDigits(c.to || c.callee_number);
    return fromD.endsWith(targetDigits.slice(-9)) || toD.endsWith(targetDigits.slice(-9));
  });

  if (!matching) {
    return {
      success: false,
      message: `No recent Telcode call found for ${phoneNumber} in the last 7 days.`,
    };
  }

  return syncTelcodeWebhookPayload(matching as Record<string, any>, {
    overrideTarget: { leadId, collectionType, activityId },
  });
}
