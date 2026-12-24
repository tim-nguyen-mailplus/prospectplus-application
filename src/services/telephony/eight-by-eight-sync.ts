import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { normalizeToE164AU } from '@/lib/phone-utils';
import { lookupCallerByPhoneServer } from '@/services/telephony/caller-lookup';
import { lookupClassifiedPhoneNumber, recordClassifiedPhoneHit } from '@/lib/call-classification-server';
import { logTranscriptActivityServer } from '@/services/firebase-server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { autoTranscribeAndAnalyze8x8Call } from '@/services/telephony/eight-by-eight-ai';
import {
  enrich8x8CdrsWithCallLegs,
  fetch8x8CallDetails,
  fetch8x8CallLegsInRange,
  fetch8x8CdrsInRange,
  find8x8RecordingForCall,
  get8x8AudioProxyUrl,
  type EightByEightCdrRecord,
} from '@/services/telephony/eight-by-eight-provider';

const db = getFirestore(adminApp);

const CORRELATION_WINDOW_MS = 90 * 1000;
const MOBILE_QR_CORRELATION_WINDOW_MS = 180 * 1000;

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

function buildCdrMetricsPatch(cdr: EightByEightCdrRecord): Record<string, any> {
  const durationSeconds = cdr.duration ?? cdr.callTime ?? cdr.talkTime ?? 0;
  const durationLabel = formatDuration(durationSeconds);
  return {
    duration: durationLabel,
    durationSeconds,
    durationLabel,
    ...(typeof cdr.callTime === 'number' ? { callTimeSeconds: cdr.callTime } : {}),
    ...(typeof cdr.talkTime === 'number' ? { talkTimeSeconds: cdr.talkTime } : {}),
    ...(typeof cdr.ringDuration === 'number' ? { ringDurationSeconds: cdr.ringDuration } : {}),
    ...(cdr.startTime ? { startTime: cdr.startTime } : {}),
    ...(cdr.answeredTime ? { answeredTime: cdr.answeredTime } : {}),
    ...(cdr.endTime ? { stopTime: cdr.endTime } : {}),
    ...(cdr.disposition ? { disposition: cdr.disposition } : {}),
    ...(typeof cdr.answered === 'boolean' ? { answered: cdr.answered } : {}),
    ...(typeof cdr.missed === 'boolean' ? { missed: cdr.missed } : {}),
    ...(typeof cdr.abandoned === 'boolean' ? { abandoned: cdr.abandoned } : {}),
    ...(cdr.callerName ? { callerName: cdr.callerName } : {}),
    ...(cdr.calleeName ? { calleeName: cdr.calleeName } : {}),
    ...(cdr.recordingUrl ? { recordingUrl: cdr.recordingUrl } : {}),
    ...(cdr.aaPath ? { aaPath: cdr.aaPath } : {}),
    ...(cdr.ivrDigit ? { ivrDigit: cdr.ivrDigit } : {}),
    ...(cdr.ivrOption ? { ivrOption: cdr.ivrOption } : {}),
    ...(cdr.ivrDestinationExt ? { ivrDestinationExt: cdr.ivrDestinationExt } : {}),
    ...(cdr.ivrDestinationName ? { ivrDestinationName: cdr.ivrDestinationName } : {}),
    ...(cdr.ivrLabel ? { ivrLabel: cdr.ivrLabel } : {}),
    ...(cdr.answeredByExtension ? { answeredByExtension: cdr.answeredByExtension } : {}),
    ...(cdr.answeredByName ? { answeredByName: cdr.answeredByName } : {}),
  };
}

function parseTimestampMs(ts?: string): number {
  if (!ts) return NaN;
  const trimmed = String(ts).trim();
  if (!trimmed) return NaN;

  // 8x8 Work Analytics returns "YYYY-MM-DD HH:mm:ss" in the requested timeZone (UTC)
  // without an offset suffix. Parse offset-less timestamps explicitly as UTC.
  const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (!hasExplicitTz && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)) {
    return Date.parse(`${trimmed.replace(' ', 'T')}Z`);
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) return parsed;
  const isoLike = trimmed.includes(' ') && !trimmed.includes('T') ? trimmed.replace(' ', 'T') : trimmed;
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

/**
 * Atomically claims a CDR callId so concurrent cron runs or manual sync clicks
 * cannot process the same call twice.
 */
async function claimCdrForProcessing(callId: string): Promise<boolean> {
  try {
    await db.collection('eight_by_eight_processed_cdrs').doc(callId).create({
      callId,
      claimedAt: new Date().toISOString(),
    });
    return true;
  } catch (err: any) {
    // Firestore ALREADY_EXISTS (code 6)
    if (err?.code === 6 || String(err?.message || '').includes('ALREADY_EXISTS')) {
      return false;
    }
    throw err;
  }
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

export function matchIntentWithinWindow(
  intents: Array<{ id: string; customerPhone?: string; clickedAt?: string; viaMobile?: boolean }>,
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

    const windowMs = intent.viaMobile ? MOBILE_QR_CORRELATION_WINDOW_MS : CORRELATION_WINDOW_MS;
    const intentMs = parseTimestampMs(intent.clickedAt);
    if (!Number.isNaN(cdrMs) && !Number.isNaN(intentMs)) {
      const delta = Math.abs(cdrMs - intentMs);
      if (delta <= windowMs && delta < bestDelta) {
        bestDelta = delta;
        bestId = intent.id;
      }
    } else if (!bestId) {
      bestId = intent.id;
    }
  }

  return bestId;
}

export type EightByEightRecordCollection =
  | 'companies'
  | 'leads'
  | 'franchisees'
  | 'operators'
  | 'cs_requests'
  | 'accounts_enquiries'
  | 'tickets';

const VALID_TRANSCRIPT_COLLECTIONS = new Set<string>([
  'companies',
  'leads',
  'franchisees',
  'operators',
  'cs_requests',
  'accounts_enquiries',
  'tickets',
]);

async function enrichCallFromDetails(
  callId: string,
  options: {
    intentRef?: FirebaseFirestore.DocumentReference;
    activityDocPath?: string | null;
    secondaryActivityDocPaths?: string[] | null;
    unassignedDocPath?: string | null;
    recordCollection?: EightByEightRecordCollection | null;
    recordId?: string | null;
    phoneNumber?: string | null;
    author?: string;
    pbxId?: string;
    apiKey?: string;
    apiSecret?: string;
    talkTimeSeconds?: number;
    isInternal?: boolean;
    direction?: 'inbound' | 'outbound';
    sourceLabel?: string;
  }
): Promise<boolean> {
  const details = await fetch8x8CallDetails(callId, {
    pbxId: options.pbxId,
    apiKey: options.apiKey,
    apiSecret: options.apiSecret,
  });

  let recordingUrl = details?.recordingUrl;
  let recordingObjectId: string | undefined;
  let storageRegion: string | undefined;

  if (!recordingUrl) {
    const matchedRecording = await find8x8RecordingForCall(
      {
        callId,
        startTime: details?.startTime,
        caller: details?.caller,
        callee: details?.callee,
        durationSeconds: details?.durationSeconds,
      },
      {
        pbxId: options.pbxId,
        apiKey: options.apiKey,
        apiSecret: options.apiSecret,
      }
    ).catch((err) => {
      console.warn('[8x8 Sync] Recording lookup failed:', err);
      return null;
    });

    if (matchedRecording?.objectId) {
      recordingObjectId = matchedRecording.objectId;
      storageRegion = matchedRecording.region;
      recordingUrl = get8x8AudioProxyUrl(matchedRecording.objectId, matchedRecording.region);
    }
  }

  if (!details && !recordingUrl) return false;

  const answeredRep = details?.answeredByExtension
    ? await resolve8x8RepByExtension(details.answeredByExtension)
    : null;
  const transferredRep = details?.transferredToExtension
    ? await resolve8x8RepByExtension(details.transferredToExtension)
    : null;

  const answeredByName =
    answeredRep?.displayName ||
    details?.answeredByName ||
    (details?.answeredByExtension ? `Ext ${details.answeredByExtension}` : undefined);
  const transferredToName =
    transferredRep?.displayName ||
    details?.transferredToName ||
    (details?.transferredToExtension ? `Ext ${details.transferredToExtension}` : undefined);

  const handlingRep = transferredRep || answeredRep;
  const handlingExt = details?.transferredToExtension || details?.answeredByExtension;
  const handlingName = transferredToName || answeredByName;

  const hasRecordingOrTranscript = Boolean(recordingUrl || details?.transcriptText);
  const finalStatus = hasRecordingOrTranscript ? 'completed' : 'cdr_matched';

  const patch: Record<string, any> = {
    ...(typeof details?.durationSeconds === 'number'
      ? {
          duration: formatDuration(details.durationSeconds),
          durationSeconds: details.durationSeconds,
          durationLabel: formatDuration(details.durationSeconds),
        }
      : {}),
    ...(recordingUrl ? { recordingUrl } : {}),
    ...(recordingObjectId ? { eightByEightRecordingObjectId: recordingObjectId } : {}),
    ...(storageRegion ? { eightByEightStorageRegion: storageRegion } : {}),
    ...(details?.answeredByExtension ? { answeredByExtension: details.answeredByExtension } : {}),
    ...(answeredByName ? { answeredByName } : {}),
    ...(details?.transferredToExtension ? { transferredToExtension: details.transferredToExtension } : {}),
    ...(transferredToName ? { transferredToName } : {}),
    ...(handlingName ? { author: handlingName } : {}),
    ...(handlingExt ? { agentExtension: handlingExt } : {}),
    ...(handlingRep?.email ? { email: handlingRep.email } : {}),
    ...(details?.transcriptText ? { transcriptSummary: details.transcriptText.slice(0, 500) } : {}),
  };

  if (options.intentRef) {
    await options.intentRef.set(
      {
        ...patch,
        ...(details?.transcriptText ? { transcriptText: details.transcriptText } : {}),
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

  if (Array.isArray(options.secondaryActivityDocPaths)) {
    for (const secPath of options.secondaryActivityDocPaths) {
      if (!secPath || secPath === options.activityDocPath) continue;
      await db
        .doc(secPath)
        .set(
          {
            ...patch,
            telephonyStatus: finalStatus,
          },
          { merge: true }
        )
        .catch(() => {});
    }
  }

  if (options.unassignedDocPath) {
    await db.doc(options.unassignedDocPath).set(
      {
        ...patch,
        telephonyStatus: finalStatus,
      },
      { merge: true }
    );
  }

  if (
    details?.transcriptText &&
    options.recordId &&
    options.recordCollection &&
    VALID_TRANSCRIPT_COLLECTIONS.has(options.recordCollection)
  ) {
    const content = details.utterances?.length
      ? JSON.stringify(details.utterances)
      : JSON.stringify([{ speaker: options.author || 'Call', text: details.transcriptText, participant_type: 'external' }]);

    const resolvedPhone =
      options.phoneNumber ||
      normalizeToE164AU(details.callee) ||
      normalizeToE164AU(details.caller) ||
      details.callee ||
      details.caller ||
      undefined;

    await logTranscriptActivityServer(
      options.recordId,
      options.recordCollection,
      {
        callId,
        date: details.startTime || new Date().toISOString(),
        author: handlingName || options.author || '8x8 Work',
        content,
        ...(resolvedPhone ? { phoneNumber: resolvedPhone } : {}),
        ...(recordingUrl ? { recordingUrl } : {}),
        telephonyProvider: '8x8',
        ...(recordingObjectId ? { eightByEightRecordingObjectId: recordingObjectId } : {}),
        ...(storageRegion ? { eightByEightStorageRegion: storageRegion } : {}),
      }
    );
  }

  const talkSeconds =
    typeof options.talkTimeSeconds === 'number'
      ? options.talkTimeSeconds
      : typeof details?.durationSeconds === 'number'
        ? details.durationSeconds
        : 0;

  if (!options.isInternal && talkSeconds >= 30 && (recordingUrl || recordingObjectId || details?.transcriptText)) {
    await autoTranscribeAndAnalyze8x8Call({
      callId,
      recordingUrl,
      objectId: recordingObjectId,
      region: storageRegion,
      talkTimeSeconds: talkSeconds,
      isInternal: options.isInternal,
      direction: options.direction,
      recordCollection: options.recordCollection,
      recordId: options.recordId,
      activityDocPath: options.activityDocPath,
      secondaryActivityDocPaths: options.secondaryActivityDocPaths,
      unassignedDocPath: options.unassignedDocPath,
      intentRef: options.intentRef,
      phoneNumber: options.phoneNumber,
      author: handlingName || options.author || '8x8 Work',
      callDate: details?.startTime,
      existingTranscriptText: details?.transcriptText,
      sourceLabel: options.sourceLabel,
    }).catch((err) => {
      console.warn('[8x8 Sync] Background auto-transcribe/analyze failed (non-fatal):', err);
    });
  }

  return true;
}

function buildCrmRecordHref(collectionName: string, recordId: string): string {
  if (collectionName === 'companies') return `/companies/${recordId}`;
  if (collectionName === 'leads') return `/leads/${recordId}`;
  if (collectionName === 'franchisees') return `/franchisees/${recordId}`;
  if (collectionName === 'operators') return `/operators`;
  if (collectionName === 'cs_requests') return `/customer-success?requestId=${recordId}`;
  if (collectionName === 'tickets') return `/admin/tickets/${recordId}`;
  return '/account-lookup';
}

async function resolveUidByRepIdentifier(identifier?: string | null): Promise<string | null> {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  if (raw.includes('@')) {
    const byEmail = await db.collection('users').where('email', '==', raw).limit(1).get();
    if (!byEmail.empty) return byEmail.docs[0].id;
  }
  const byDisplay = await db.collection('users').where('displayName', '==', raw).limit(1).get();
  if (!byDisplay.empty) return byDisplay.docs[0].id;
  const directSnap = await db.collection('users').doc(raw).get();
  if (directSnap.exists) return directSnap.id;
  return null;
}

const MISSED_CALL_DEDUPE_WINDOW_MS = 15 * 60 * 1000;

async function handleMissedInboundCdr(options: {
  cdr: EightByEightCdrRecord;
  targetCollection: EightByEightRecordCollection;
  targetId: string;
  customerPhone: string;
  repUid: string | null;
  activityDocPath: string | null;
  intentRef: FirebaseFirestore.DocumentReference;
}) {
  try {
    const recordSnap = await db.collection(options.targetCollection).doc(options.targetId).get();
    const recordData = recordSnap.exists ? recordSnap.data() || {} : {};
    const entityName =
      String(
        recordData.companyName ||
          recordData.name ||
          recordData.businessName ||
          recordData.franchiseeName ||
          options.customerPhone
      ).trim() || options.customerPhone;

    let targetUid = options.repUid;
    if (!targetUid) {
      const ownerCandidate =
        recordData.dialerAssignedUid ||
        recordData.ownerUid ||
        recordData.assignedToUid ||
        recordData.dialerAssigned ||
        recordData.ownerEmail ||
        recordData.assignedTo;
      targetUid = await resolveUidByRepIdentifier(ownerCandidate);
    }

    let taskPath: string | null = null;
    if (options.targetCollection === 'leads' || options.targetCollection === 'companies') {
      const tasksRef = db.collection(options.targetCollection).doc(options.targetId).collection('tasks');
      const openTasksSnap = await tasksRef
        .where('source', '==', '8x8_missed_call')
        .where('isCompleted', '==', false)
        .limit(10)
        .get();

      const cutoffMs = Date.now() - MISSED_CALL_DEDUPE_WINDOW_MS;
      const existingRecent = openTasksSnap.docs.find((d) => {
        const data = d.data() || {};
        if (data.phoneNumber && data.phoneNumber !== options.customerPhone) return false;
        const createdMs = data.createdAt ? Date.parse(String(data.createdAt)) : NaN;
        return !Number.isNaN(createdMs) && createdMs >= cutoffMs;
      });

      if (existingRecent) {
        taskPath = existingRecent.ref.path;
      } else {
        const nowIso = new Date().toISOString();
        const taskRef = await tasksRef.add({
          title: `Missed Call Callback: ${entityName} (${options.customerPhone})`,
          dueDate: nowIso,
          author: '8x8 Missed Call Alert',
          leadName: entityName,
          dialerAssigned: recordData.dialerAssigned || null,
          isCompleted: false,
          createdAt: nowIso,
          source: '8x8_missed_call',
          callId: options.cdr.callId,
          phoneNumber: options.customerPhone,
          activityDocPath: options.activityDocPath,
        });
        taskPath = taskRef.path;
      }
    }

    const missedPatch = {
      missedCallStatus: 'pending',
      missedCallTaskPath: taskPath,
      recordName: entityName,
      ...(targetUid ? { assignedUid: targetUid } : {}),
    };

    if (options.activityDocPath) {
      await db.doc(options.activityDocPath).set(missedPatch, { merge: true }).catch(() => {});
    }
    await options.intentRef.set(missedPatch, { merge: true }).catch(() => {});

    if (targetUid) {
      await db
        .collection('users')
        .doc(targetUid)
        .collection('notifications')
        .add({
          title: `Missed Call from ${entityName}`,
          message: `${options.customerPhone} — Callback task created. Click to call back & resolve.`,
          type: 'missed_call',
          isRead: false,
          createdAt: new Date().toISOString(),
          callId: options.cdr.callId,
          phoneNumber: options.customerPhone,
          recordId: options.targetId,
          recordCollection: options.targetCollection,
          recordName: entityName,
          activityDocPath: options.activityDocPath,
          taskPath,
          href: buildCrmRecordHref(options.targetCollection, options.targetId),
        });
    }
  } catch (err) {
    console.warn('[8x8 Sync] Missed call notification/task creation failed (non-fatal):', err);
  }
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
  const metricsPatch = buildCdrMetricsPatch(cdr);
  const durationSeconds = metricsPatch.durationSeconds;
  const callDate = cdr.startTime || new Date().toISOString();

  const lookup = customerPhone ? await lookupCallerByPhoneServer(customerPhone) : null;
  const recordTypeToCollection: Record<string, EightByEightRecordCollection> = {
    company: 'companies',
    lead: 'leads',
    franchisee: 'franchisees',
    operator: 'operators',
    cs_request: 'cs_requests',
  };
  const targetCollection: EightByEightRecordCollection | null =
    lookup?.found && lookup.recordType ? recordTypeToCollection[lookup.recordType] ?? null : null;
  const targetId = targetCollection && lookup?.recordId ? lookup.recordId : null;

  let activityDocPath: string | null = null;
  let unassignedDocPath: string | null = null;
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
        ...metricsPatch,
        notes: `${direction === 'inbound' ? 'Inbound' : 'Outbound'} call (${formatDuration(durationSeconds)}) via 8x8 Work.`,
        author,
        ...(rep?.email ? { email: rep.email } : {}),
        telephonyProvider: '8x8',
        telephonyStatus: 'cdr_matched',
      });
    activityDocPath = actRef.path;
  } else {
    const classifiedMatch = await lookupClassifiedPhoneNumber(customerPhone);
    const nowIso = new Date().toISOString();
    const unassignedRef = await db.collection('unassigned_calls').add({
      callId: cdr.callId,
      direction,
      phoneNumber: customerPhone,
      agentExtension: agentExtension || null,
      author,
      ...(rep?.email ? { email: rep.email } : {}),
      date: callDate,
      ...metricsPatch,
      telephonyProvider: '8x8',
      telephonyStatus: 'cdr_matched',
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
    unassignedDocPath = unassignedRef.path;
    if (classifiedMatch) {
      await recordClassifiedPhoneHit(classifiedMatch.normalizedPhone, callDate);
    }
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
    ...metricsPatch,
    recordingUrl: cdr.recordingUrl || null,
    transcriptText: cdr.transcriptText || null,
    status: 'cdr_matched',
  });

  if (
    direction === 'inbound' &&
    (cdr.missed === true || cdr.abandoned === true) &&
    targetCollection &&
    targetId
  ) {
    await handleMissedInboundCdr({
      cdr,
      targetCollection,
      targetId,
      customerPhone,
      repUid: rep?.uid || null,
      activityDocPath,
      intentRef,
    });
  }

  const enriched = await enrichCallFromDetails(cdr.callId, {
    intentRef,
    activityDocPath,
    unassignedDocPath,
    recordCollection: targetCollection,
    recordId: targetId,
    phoneNumber: customerPhone,
    author,
    pbxId: cfg.pbxId,
    apiKey: cfg.apiKey,
    apiSecret: cfg.apiSecret,
    talkTimeSeconds: cdr.talkTime ?? cdr.duration ?? cdr.callTime ?? 0,
    isInternal: cdr.isInternal,
    direction,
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
  const [rawCdrs, callLegs] = await Promise.all([
    fetch8x8CdrsInRange(tenMinsAgo, now, {
      pageSize: 100,
      pbxId: cfg.pbxId,
      apiKey: cfg.apiKey,
      apiSecret: cfg.apiSecret,
    }),
    fetch8x8CallLegsInRange(tenMinsAgo, now, {
      pageSize: 200,
      pbxId: cfg.pbxId,
      apiKey: cfg.apiKey,
      apiSecret: cfg.apiSecret,
    }).catch((err) => {
      console.warn('[8x8 Sync] Call legs fetch failed (non-fatal):', err?.message || err);
      return [];
    }),
  ]);
  const cdrs = enrich8x8CdrsWithCallLegs(rawCdrs, callLegs);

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

  await runWithConcurrency(cdrs, 5, async (cdr) => {
    try {
      if (await isCallAlreadyRecorded(cdr.callId)) {
        result.skippedDuplicates++;
        return;
      }
      if (!(await claimCdrForProcessing(cdr.callId))) {
        result.skippedDuplicates++;
        return;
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
              viaMobile: Boolean(d.data().viaMobile),
            })),
            cdr.callee || '',
            cdr.startTime
          );
          if (matchedId) {
            matchedIntentDoc = candidatesSnap.docs.find((d) => d.id === matchedId) || null;
          }
        }

        // Fallback: match by normalized customer phone + timestamp window even if
        // agentExtension is missing on the rep's user doc or omitted in the 8x8 CDR.
        if (!matchedIntentDoc && cdr.callee) {
          const fallbackSnap = await db
            .collection('call_intents')
            .where('status', '==', 'intent_logged')
            .limit(50)
            .get();

          const matchedId = matchIntentWithinWindow(
            fallbackSnap.docs.map((d) => ({
              id: d.id,
              customerPhone: d.data().customerPhone,
              clickedAt: d.data().clickedAt,
              viaMobile: Boolean(d.data().viaMobile),
            })),
            cdr.callee,
            cdr.startTime
          );
          if (matchedId) {
            matchedIntentDoc = fallbackSnap.docs.find((d) => d.id === matchedId) || null;
          }
        }

        if (matchedIntentDoc) {
          const intentData = matchedIntentDoc.data() || {};
          const metricsPatch = buildCdrMetricsPatch(cdr);
          await matchedIntentDoc.ref.set(
            {
              eightByEightCallId: cdr.callId,
              ...metricsPatch,
              status: 'cdr_matched',
              matchedAt: new Date().toISOString(),
            },
            { merge: true }
          );

          if (intentData.activityDocPath) {
            await db.doc(intentData.activityDocPath).set(
              {
                callId: cdr.callId,
                ...metricsPatch,
                telephonyStatus: 'cdr_matched',
              },
              { merge: true }
            );
          }

          if (Array.isArray(intentData.secondaryActivityDocPaths)) {
            for (const secPath of intentData.secondaryActivityDocPaths) {
              if (!secPath || secPath === intentData.activityDocPath) continue;
              await db
                .doc(secPath)
                .set(
                  {
                    callId: cdr.callId,
                    ...metricsPatch,
                    telephonyStatus: 'cdr_matched',
                  },
                  { merge: true }
                )
                .catch(() => {});
            }
          }

          result.matchedIntents++;
          const enriched = await enrichCallFromDetails(cdr.callId, {
            intentRef: matchedIntentDoc.ref,
            activityDocPath: intentData.activityDocPath,
            secondaryActivityDocPaths: Array.isArray(intentData.secondaryActivityDocPaths)
              ? intentData.secondaryActivityDocPaths
              : undefined,
            recordCollection: intentData.entityCollection,
            recordId: intentData.crmRecordId,
            phoneNumber: intentData.customerPhone || cdr.callee || null,
            author: intentData.agentName || '8x8 Work',
            pbxId: cfg.pbxId,
            apiKey: cfg.apiKey,
            apiSecret: cfg.apiSecret,
            talkTimeSeconds: cdr.talkTime ?? cdr.duration ?? cdr.callTime ?? 0,
            isInternal: cdr.isInternal,
            direction: 'outbound',
            sourceLabel: intentData.sourceLabel,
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
  });

  return result;
}

const MANUAL_SYNC_WINDOW_MS = 15 * 60 * 1000;

/**
 * Fallback matcher for manual "Sync Call ID" clicks: scans 8x8 CDRs in the activity's
 * time window regardless of whether the CDR was previously recorded as unassigned,
 * and links the closest phone + timestamp match directly to the target activity.
 */
export async function syncSpecific8x8Activity(options: {
  activityDocPath: string;
  recordCollection: EightByEightRecordCollection;
  recordId: string;
  phoneNumber: string;
  referenceTime: Date;
  author?: string;
}): Promise<{ callId: string; enriched: boolean } | null> {
  const targetE164 = normalizeToE164AU(options.phoneNumber);
  if (!targetE164) return null;

  const settings = await getTelephonySettingsServer();
  const cfg = {
    pbxId: settings.eightByEight?.pbxId || process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791',
    apiKey: settings.eightByEight?.apiKey || process.env.EIGHT_BY_EIGHT_API_KEY || '',
    apiSecret: settings.eightByEight?.apiSecret || process.env.EIGHT_BY_EIGHT_API_SECRET || '',
  };

  const refMs = options.referenceTime.getTime();
  const startTime = new Date(refMs - MANUAL_SYNC_WINDOW_MS);
  const endTime = new Date(Math.min(Date.now(), refMs + 60 * 60 * 1000));

  const cdrs = await fetch8x8CdrsInRange(startTime, endTime, {
    pageSize: 100,
    pbxId: cfg.pbxId,
    apiKey: cfg.apiKey,
    apiSecret: cfg.apiSecret,
  });

  let bestCdr: EightByEightCdrRecord | null = null;
  let bestDelta = Infinity;

  for (const cdr of cdrs) {
    const calleeE164 = normalizeToE164AU(cdr.callee);
    const callerE164 = normalizeToE164AU(cdr.caller);
    if (calleeE164 !== targetE164 && callerE164 !== targetE164) continue;

    const cdrMs = parseTimestampMs(cdr.startTime);
    if (!Number.isNaN(cdrMs)) {
      const delta = Math.abs(cdrMs - refMs);
      if (delta <= MANUAL_SYNC_WINDOW_MS && delta < bestDelta) {
        bestDelta = delta;
        bestCdr = cdr;
      }
    } else if (!bestCdr) {
      bestCdr = cdr;
    }
  }

  if (!bestCdr) return null;

  const metricsPatch = buildCdrMetricsPatch(bestCdr);
  await db.doc(options.activityDocPath).set(
    {
      callId: bestCdr.callId,
      ...metricsPatch,
      telephonyStatus: 'cdr_matched',
    },
    { merge: true }
  );

  const intentSnap = await db
    .collection('call_intents')
    .where('activityDocPath', '==', options.activityDocPath)
    .limit(1)
    .get();
  const intentRef = intentSnap.empty ? undefined : intentSnap.docs[0].ref;
  if (intentRef) {
    await intentRef.set(
      {
        eightByEightCallId: bestCdr.callId,
        ...metricsPatch,
        status: 'cdr_matched',
        matchedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  }

  const enriched = await enrichCallFromDetails(bestCdr.callId, {
    intentRef,
    activityDocPath: options.activityDocPath,
    recordCollection: options.recordCollection,
    recordId: options.recordId,
    phoneNumber: targetE164,
    author: options.author || '8x8 Work',
    pbxId: cfg.pbxId,
    apiKey: cfg.apiKey,
    apiSecret: cfg.apiSecret,
    talkTimeSeconds: bestCdr.talkTime ?? bestCdr.duration ?? bestCdr.callTime ?? 0,
    isInternal: bestCdr.isInternal,
    direction: String(bestCdr.direction || '').toLowerCase().includes('in') ? 'inbound' : 'outbound',
  }).catch(() => false);

  return { callId: bestCdr.callId, enriched };
}
