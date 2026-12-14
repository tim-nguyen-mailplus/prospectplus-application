import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

export interface TelcodeCallReportRow {
  id: string;
  callId: string;
  date: string;
  direction: 'inbound' | 'outbound';
  status: string;
  durationSeconds: number;
  durationLabel: string;
  callerNumber: string;
  calledNumber: string;
  callbackNumber: string;
  callerName: string;
  businessName: string;
  priority: string;
  messageTeam: string;
  callReason: string;
  aiAgentName: string;
  webhookSource: string;
  summary: string;
  transcript: string;
  recordingUrl?: string;
  matchedEntityType: 'leads' | 'companies' | 'franchisees' | 'unassigned';
  matchedEntityId?: string;
  matchedEntityName?: string;
  author: string;
}

export interface TelcodeCallsReportResponse {
  calls: TelcodeCallReportRow[];
  summary: {
    totalCalls: number;
    urgentCalls: number;
    matchedCalls: number;
    unassignedCalls: number;
    inboundCalls: number;
    outboundCalls: number;
    byTeam: Record<string, number>;
    byPriority: Record<string, number>;
  };
  availableTeams: string[];
  availablePriorities: string[];
}

export interface TelcodeCallsReportParams {
  fromIso: string;
  toIso: string;
  priority?: string;
  messageTeam?: string;
  matchStatus?: 'all' | 'matched' | 'unassigned';
  direction?: 'all' | 'inbound' | 'outbound';
  search?: string;
}

export async function generateTelcodeCallsReport(
  params: TelcodeCallsReportParams
): Promise<TelcodeCallsReportResponse> {
  const fromMs = new Date(params.fromIso).getTime();
  const toMs = new Date(params.toIso).getTime();

  const [actSnap, unassignedSnap] = await Promise.all([
    db
      .collectionGroup('activity')
      .where('type', '==', 'Call')
      .where('date', '>=', params.fromIso)
      .where('date', '<=', params.toIso)
      .orderBy('date', 'desc')
      .limit(500)
      .get(),
    db
      .collection('unassigned_calls')
      .where('telephonyProvider', '==', 'telcode')
      .get(),
  ]);

  const seenCallIds = new Set<string>();
  const rows: TelcodeCallReportRow[] = [];

  const mapDoc = (
    d: Record<string, any>,
    docId: string,
    parentEntity?: { type: 'leads' | 'companies' | 'franchisees'; id: string }
  ): TelcodeCallReportRow | null => {
    if (d.telephonyProvider !== 'telcode') return null;
    const callId = String(d.callId || docId.replace(/^telcode_/, '') || '').trim();
    if (!callId || seenCallIds.has(callId)) return null;

    const dateStr = String(d.date || d.createdAt || '');
    const tsMs = dateStr ? new Date(dateStr).getTime() : NaN;
    if (!isNaN(tsMs) && ((fromMs && tsMs < fromMs) || (toMs && tsMs > toMs))) {
      return null;
    }

    seenCallIds.add(callId);
    const rawCall =
      d.rawTelcodePayload?.call ||
      d.rawTelcodePayload?.data?.call ||
      d.rawTelcodePayload?.data ||
      d.rawTelcodePayload ||
      {};
    const details = d.aiAgentDetails || d.rawTelcodePayload?.details || {};

    const matchedEntityType: TelcodeCallReportRow['matchedEntityType'] =
      (d.matchedEntityType as any) || parentEntity?.type || 'unassigned';
    const matchedEntityId = d.matchedEntityId || parentEntity?.id || undefined;

    return {
      id: docId,
      callId,
      date: dateStr,
      direction: String(d.direction || '').toLowerCase().includes('out') ? 'outbound' : 'inbound',
      status: String(d.telephonyStatus || d.disposition || d.status || 'completed'),
      durationSeconds: Number(d.durationSeconds ?? rawCall.duration_seconds ?? rawCall.duration ?? 0) || 0,
      durationLabel: String(d.durationLabel || d.duration || '0s'),
      callerNumber: String(d.phoneNumber || rawCall.caller_number || rawCall.from || rawCall.caller || ''),
      calledNumber: String(rawCall.called_number || rawCall.to || rawCall.destination || ''),
      callbackNumber: String(details.callback_number || ''),
      callerName: String(details.caller_name || ''),
      businessName: String(details.business_name || d.matchedEntityName || ''),
      priority: String(details.priority || '').trim(),
      messageTeam: String(details.message_team || '').trim(),
      callReason: String(details.call_reason || '').trim(),
      aiAgentName: String(d.aiAgentName || d.rawTelcodePayload?.agent || ''),
      webhookSource: String(d.webhookSource || d.rawTelcodePayload?.source || ''),
      summary: String(d.transcriptSummary || rawCall.summary || ''),
      transcript: String(d.transcript || rawCall.transcript || ''),
      recordingUrl: d.recordingUrl || rawCall.recording_url || undefined,
      matchedEntityType,
      matchedEntityId,
      matchedEntityName: d.matchedEntityName ? String(d.matchedEntityName) : undefined,
      author: String(
        (d.author && d.author !== 'Telcode' ? d.author : '') ||
          rawCall.user?.name ||
          rawCall.agent_name ||
          d.aiAgentName ||
          d.rawTelcodePayload?.agent ||
          d.email ||
          'Telcode'
      ),
    };
  };

  for (const docSnap of actSnap.docs) {
    const parentDoc = docSnap.ref.parent.parent;
    const parentCol = parentDoc?.parent?.id;
    const parentEntity =
      parentDoc && (parentCol === 'leads' || parentCol === 'companies' || parentCol === 'franchisees')
        ? { type: parentCol as 'leads' | 'companies' | 'franchisees', id: parentDoc.id }
        : undefined;
    const row = mapDoc(docSnap.data(), docSnap.id, parentEntity);
    if (row) rows.push(row);
  }

  for (const docSnap of unassignedSnap.docs) {
    const row = mapDoc(docSnap.data(), docSnap.id);
    if (row) rows.push(row);
  }

  // Hydrate missing matchedEntityName for matched leads/companies (batched, capped)
  const missingNameRefs = rows.filter(
    (r) => r.matchedEntityId && !r.matchedEntityName && (r.matchedEntityType === 'leads' || r.matchedEntityType === 'companies')
  );
  if (missingNameRefs.length > 0) {
    const uniqueRefs = new Map<string, { col: 'leads' | 'companies'; id: string }>();
    for (const r of missingNameRefs) {
      if (r.matchedEntityId && (r.matchedEntityType === 'leads' || r.matchedEntityType === 'companies')) {
        uniqueRefs.set(`${r.matchedEntityType}/${r.matchedEntityId}`, {
          col: r.matchedEntityType,
          id: r.matchedEntityId,
        });
      }
    }
    const nameMap = new Map<string, string>();
    await Promise.all(
      Array.from(uniqueRefs.entries())
        .slice(0, 50)
        .map(async ([key, ref]) => {
          const snap = await db.collection(ref.col).doc(ref.id).get().catch(() => null);
          const d = snap?.data();
          if (d) {
            const name = String(d.companyName || d.businessName || d.name || '').trim();
            if (name) nameMap.set(key, name);
          }
        })
    );
    for (const r of rows) {
      if (r.matchedEntityId && !r.matchedEntityName) {
        const key = `${r.matchedEntityType}/${r.matchedEntityId}`;
        if (nameMap.has(key)) {
          r.matchedEntityName = nameMap.get(key);
        }
      }
    }
  }

  rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const availableTeams = Array.from(new Set(rows.map((r) => r.messageTeam).filter(Boolean))).sort();
  const availablePriorities = Array.from(new Set(rows.map((r) => r.priority).filter(Boolean))).sort();

  const searchLower = (params.search || '').trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (params.priority && params.priority !== 'all' && r.priority.toLowerCase() !== params.priority.toLowerCase()) {
      return false;
    }
    if (params.messageTeam && params.messageTeam !== 'all' && r.messageTeam.toLowerCase() !== params.messageTeam.toLowerCase()) {
      return false;
    }
    if (params.matchStatus === 'matched' && r.matchedEntityType === 'unassigned') {
      return false;
    }
    if (params.matchStatus === 'unassigned' && r.matchedEntityType !== 'unassigned') {
      return false;
    }
    if (params.direction && params.direction !== 'all' && r.direction !== params.direction) {
      return false;
    }
    if (searchLower) {
      const hay = [
        r.callId,
        r.callerNumber,
        r.callbackNumber,
        r.callerName,
        r.businessName,
        r.matchedEntityName,
        r.callReason,
        r.summary,
        r.author,
        r.direction,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  const byTeam: Record<string, number> = {};
  const byPriority: Record<string, number> = {};
  let urgentCalls = 0;
  let matchedCalls = 0;
  let unassignedCalls = 0;
  let inboundCalls = 0;
  let outboundCalls = 0;

  for (const r of filtered) {
    if (r.priority.toUpperCase() === 'URGENT') urgentCalls += 1;
    if (r.matchedEntityType === 'unassigned') unassignedCalls += 1;
    else matchedCalls += 1;
    if (r.direction === 'outbound') outboundCalls += 1;
    else inboundCalls += 1;

    const teamKey = r.messageTeam || 'Unspecified';
    byTeam[teamKey] = (byTeam[teamKey] || 0) + 1;

    const prioKey = r.priority || 'Normal';
    byPriority[prioKey] = (byPriority[prioKey] || 0) + 1;
  }

  return {
    calls: filtered,
    summary: {
      totalCalls: filtered.length,
      urgentCalls,
      matchedCalls,
      unassignedCalls,
      inboundCalls,
      outboundCalls,
      byTeam,
      byPriority,
    },
    availableTeams,
    availablePriorities,
  };
}
