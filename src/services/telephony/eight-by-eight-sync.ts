import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { normalizeToE164AU } from '@/lib/phone-utils';
import { lookupCallerByPhoneServer } from '@/services/telephony/caller-lookup';
import { logTranscriptActivityServer } from '@/services/firebase-server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import {
  fetch8x8CallDetails,
  fetch8x8CdrsInRange,
  type EightByEightCdrRecord,
} from '@/services/telephony/eight-by-eight-provider';

const db = getFirestore(adminApp);

const CORRELATION_WINDOW_MS = 90 * 1000;

export interface EightByEightPollResult {
  success: boolean;
  fetchedCount: number;
  skippedDuplicates: number;
  matchedIntents: number;
  manualOutbound: number;
  inboundLogged: number;
  unassignedLogged: number;
  enrichedCount: number;
  errors: string[];
}

function formatDuration(seconds: number | undefined | null): string {
  if (!seconds || seconds <= 0) return '0s';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return mins === 0 ? `${secs}s` : `${mins}m ${secs}s`;
}

function parseTimestampMs(ts?: string): number {
  if (!ts) return NaN;
  const parsed = Date.parse(ts);
  if (!Number.isNaN(parsed)) return parsed;
  // Handle "YYYY-MM-DD HH:mm:ss" format returned in Australia/Sydney
  const isoLike = ts.includes(' ') && !ts.includes('T') ? ts.replace(' ', 'T') : ts;
  return Date.parse(isoLike);
}

async function resolve8x8RepByExtension(extension?: string) {
  const cleanExt = String(extension || '').trim();
  if (!cleanExt) return null;
  try {
    const snap = await db
      .collection('users')
      .where('eightByEightExtension', '==', cleanExt)
      .limit(1)
      .get();
    if (snap.empty) return null;
    const d = snap.docs[0].data() || {};
    return {
      uid: snap.docs[0].id,
      displayName: d.displayName || [d.firstName, d.lastName].filter(Boolean).join(' ').trim() || d.email || 'Rep',
      email: d.email || '',
    };
  } catch (err) {
    console.warn('[8x8 Sync] Failed to resolve rep by extension:', err);
    return null;
  }
}

async function isCallAlreadyRecorded(callId: string): Promise<boolean> {
  const existingIntent = await db
    .collection('call_intents')
    .where('eightByEightCallId', '==', callId)
    .limit(1)
    .get();
  if (!existingIntent.empty) return true;

  const existingUnassigned = await db
    .collection('unassigned_calls')
    .where('callId', '==', callId)
    .limit(1)
    .get();
  return !existingUnassigned.empty;
}

export function matchIntentWithinWindow(
  intents: Array<{ id: string; customerPhone?: string; clickedAt?: string }>,
  cdrCalleePhone: string,
  cdrStartTime?: string
): string | null {
  const targetE164 = normalizeToE164AU(cdrCalleePhone);
  if (!targetE164) return null;

  const cdrMs = parseTimestampMs(cdrStartTime);
  let bestId: string | null = null;
  let bestDelta = Infinity;

  for (const intent of intents) {
    const intentPhone = normalizeToE164AU(intent.customerPhone);
    if (intentPhone !== targetE164) continue;

    const intentMs = parseTimestampMs(intent.clickedAt);
    if (!Number.isNaN(cdrMs) && !Number.isNaN(intentMs)) {
      const delta = Math.abs(cdrMs - intentMs);
      if (delta <= CORRELATION_WINDOW_MS && delta < bestDelta) {
        bestDelta = delta;
        bestId = intent.id;
      }
    } else if (!bestId) {
      bestId = intent.id;
    }
  }

  return bestId;
}

async function enrichCallFromDetails(
  callId: string,
  options: {
    intentRef?: FirebaseFirestore.DocumentReference;
    activityDocPath?: string | null;
    recordCollection?: 'companies' | 'leads' | 'franchisees' | null;
    recordId?: string | null;
    author?: string;
    pbxId?: string;
    apiKey?: string;
    apiSecret?: string;
  }
): Promise<boolean> {
  const details = await fetch8x8CallDetails(callId, {
    pbxId: options.pbxId,
    apiKey: options.apiKey,
    apiSecret: options.apiSecret,
  });
  if (!details) return false;

  const hasRecordingOrTranscript = Boolean(details.recordingUrl || details.transcriptText);
  const finalStatus = hasRecordingOrTranscript ? 'completed' : 'cdr_matched';

  const patch: Record<string, any> = {
    ...(typeof details.durationSeconds === 'number'
      ? {
          durationSeconds: details.durationSeconds,
          durationLabel: formatDuration(details.durationSeconds),
        }
      : {}),
    ...(details.recordingUrl ? { recordingUrl: details.recordingUrl } : {}),
    ...(details.transcriptText ? { transcriptSummary: details.transcriptText.slice(0, 500) } : {}),
  };

  if (options.intentRef) {
    await options.intentRef.set(
      {
        ...patch,
        ...(details.transcriptText ? { transcriptText: details.transcriptText } : {}),
        status: finalStatus,
        enrichedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  }

  if (options.activityDocPath) {
    await db.doc(options.activityDocPath).set(
      {
        ...patch,
        telephonyStatus: finalStatus,
      },
      { merge: true }
    );
  }

  if (
    details.transcriptText &&
    options.recordId &&
    (options.recordCollection === 'leads' || options.recordCollection === 'companies')
  ) {
    const content = details.utterances?.length
      ? JSON.stringify(details.utterances)
      : JSON.stringify([{ speaker: options.author || 'Call', text: details.transcriptText, participant_type: 'external' }]);

    await logTranscriptActivityServer(
      options.recordId,
      options.recordCollection,
      {
        callId,
        date: details.startTime || new Date().toISOString(),
        author: options.author || '8x8 Work',
        content,
        recordingUrl: details.recordingUrl,
      }
    );
  }

  return true;
}

async function createMatchedOrUnassignedCall(
  cdr: EightByEightCdrRecord,
  direction: 'inbound' | 'outbound',
  customerPhoneRaw: string | undefined,
  agentExtension: string | undefined,
  cfg: { pbxId?: string; apiKey?: string; apiSecret?: string }
): Promise<{ kind: 'matched' | 'unassigned'; enriched: boolean }> {
  const customerPhone = normalizeToE164AU(customerPhoneRaw) || String(customerPhoneRaw || '').trim();
  const rep = await resolve8x8RepByExtension(agentExtension);
  const author = rep?.displayName || (agentExtension ? `Ext ${agentExtension}` : '8x8 Work');
  const durationSeconds = cdr.duration || 0;
  const callDate = cdr.startTime || new Date().toISOString();

  const lookup = customerPhone ? await lookupCallerByPhoneServer(customerPhone) : null;
  const targetCollection =
    lookup?.found && (lookup.recordType === 'company' || lookup.recordType === 'lead')
      ? lookup.recordType === 'company'
        ? 'companies'
        : 'leads'
      : null;
  const targetId = targetCollection && lookup?.recordId ? lookup.recordId : null;

  let activityDocPath: string | null = null;
  if (targetCollection && targetId) {
    const actRef = await db
      .collection(targetCollection)
      .doc(targetId)
      .collection('activity')
      .add({
        type: 'Call',
        date: callDate,
        direction,
        callId: cdr.callId,
        phoneNumber: customerPhone,
        agentExtension: agentExtension || null,
        crmRecordId: targetId,
        entityCollection: targetCollection,
        durationSeconds,
        durationLabel: formatDuration(durationSeconds),
        notes: `${direction === 'inbound' ? 'Inbound' : 'Outbound'} call (${formatDuration(durationSeconds)}) via 8x8 Work.`,
        author,
        ...(rep?.email ? { email: rep.email } : {}),
        telephonyProvider: '8x8',
        telephonyStatus: 'cdr_matched',
        ...(cdr.recordingUrl ? { recordingUrl: cdr.recordingUrl } : {}),
      });
    activityDocPath = actRef.path;
  } else {
    await db.collection('unassigned_calls').add({
      callId: cdr.callId,
      direction,
      phoneNumber: customerPhone,
      agentExtension: agentExtension || null,
      author,
      ...(rep?.email ? { email: rep.email } : {}),
      date: callDate,
      durationSeconds,
      durationLabel: formatDuration(durationSeconds),
      telephonyProvider: '8x8',
      telephonyStatus: 'cdr_matched',
      ...(cdr.recordingUrl ? { recordingUrl: cdr.recordingUrl } : {}),
      createdAt: new Date().toISOString(),
    });
  }

  const intentRef = await db.collection('call_intents').add({
    crmRecordId: targetId,
    entityCollection: targetCollection,
    activityDocPath,
    agentUid: rep?.uid || null,
    agentEmail: rep?.email || null,
    agentName: author,
    agentExtension: agentExtension || null,
    direction,
    customerPhone,
    clickedAt: callDate,
    eightByEightCallId: cdr.callId,
    durationSeconds,
    recordingUrl: cdr.recordingUrl || null,
    transcriptText: cdr.transcriptText || null,
    status: 'cdr_matched',
  });

  const enriched = await enrichCallFromDetails(cdr.callId, {
    intentRef,
    activityDocPath,
    recordCollection: targetCollection,
    recordId: targetId,
    author,
    pbxId: cfg.pbxId,
    apiKey: cfg.apiKey,
    apiSecret: cfg.apiSecret,
  }).catch(() => false);

  return {
    kind: targetCollection && targetId ? 'matched' : 'unassigned',
    enriched,
  };
}

/**
 * Polls 8x8 Work CDRs for the last 10 minutes, correlates outbound click-to-dial
 * intents, auto-links manual outbound & inbound calls, and enriches recording/transcripts.
 */
export async function pollAndCorrelate8x8Cdrs(options?: {
  startTime?: Date;
  endTime?: Date;
}): Promise<EightByEightPollResult> {
  const settings = await getTelephonySettingsServer();
  const cfg = {
    pbxId: settings.eightByEight?.pbxId || process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791',
    apiKey: settings.eightByEight?.apiKey || process.env.EIGHT_BY_EIGHT_API_KEY || '',
    apiSecret: settings.eightByEight?.apiSecret || process.env.EIGHT_BY_EIGHT_API_SECRET || '',
  };

  const now = options?.endTime || new Date();
  const tenMinsAgo = options?.startTime || new Date(now.getTime() - 10 * 60 * 1000);
  const cdrs = await fetch8x8CdrsInRange(tenMinsAgo, now, {
    pageSize: 100,
    pbxId: cfg.pbxId,
    apiKey: cfg.apiKey,
    apiSecret: cfg.apiSecret,
  });

  const result: EightByEightPollResult = {
    success: true,
    fetchedCount: cdrs.length,
    skippedDuplicates: 0,
    matchedIntents: 0,
    manualOutbound: 0,
    inboundLogged: 0,
    unassignedLogged: 0,
    enrichedCount: 0,
    errors: [],
  };

  for (const cdr of cdrs) {
    try {
      if (await isCallAlreadyRecorded(cdr.callId)) {
        result.skippedDuplicates++;
        continue;
      }

      const dir = String(cdr.direction || '').toLowerCase();
      if (dir.includes('out')) {
        const ext = String(cdr.callerExtension || '').trim();
        let matchedIntentDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;

        if (ext) {
          const candidatesSnap = await db
            .collection('call_intents')
            .where('status', '==', 'intent_logged')
            .where('agentExtension', '==', ext)
            .limit(25)
            .get();

          const matchedId = matchIntentWithinWindow(
            candidatesSnap.docs.map((d) => ({
              id: d.id,
              customerPhone: d.data().customerPhone,
              clickedAt: d.data().clickedAt,
            })),
            cdr.callee || '',
            cdr.startTime
          );
          if (matchedId) {
            matchedIntentDoc = candidatesSnap.docs.find((d) => d.id === matchedId) || null;
          }
        }

        if (matchedIntentDoc) {
          const intentData = matchedIntentDoc.data() || {};
          const durationSeconds = cdr.duration || 0;
          await matchedIntentDoc.ref.set(
            {
              eightByEightCallId: cdr.callId,
              durationSeconds,
              status: 'cdr_matched',
              matchedAt: new Date().toISOString(),
            },
            { merge: true }
          );

          if (intentData.activityDocPath) {
            await db.doc(intentData.activityDocPath).set(
              {
                callId: cdr.callId,
                durationSeconds,
                durationLabel: formatDuration(durationSeconds),
                telephonyStatus: 'cdr_matched',
              },
              { merge: true }
            );
          }

          result.matchedIntents++;
          const enriched = await enrichCallFromDetails(cdr.callId, {
            intentRef: matchedIntentDoc.ref,
            activityDocPath: intentData.activityDocPath,
            recordCollection: intentData.entityCollection,
            recordId: intentData.crmRecordId,
            author: intentData.agentName || '8x8 Work',
            pbxId: cfg.pbxId,
            apiKey: cfg.apiKey,
            apiSecret: cfg.apiSecret,
          }).catch(() => false);
          if (enriched) result.enrichedCount++;
        } else {
          const created = await createMatchedOrUnassignedCall(
            cdr,
            'outbound',
            cdr.callee,
            cdr.callerExtension,
            cfg
          );
          if (created.kind === 'matched') result.manualOutbound++;
          else result.unassignedLogged++;
          if (created.enriched) result.enrichedCount++;
        }
      } else if (dir.includes('in')) {
        const created = await createMatchedOrUnassignedCall(
          cdr,
          'inbound',
          cdr.caller,
          cdr.calleeExtension,
          cfg
        );
        if (created.kind === 'matched') result.inboundLogged++;
        else result.unassignedLogged++;
        if (created.enriched) result.enrichedCount++;
      }
    } catch (err: any) {
      result.errors.push(`${cdr.callId}: ${err?.message || 'unknown error'}`);
    }
  }

  return result;
}
