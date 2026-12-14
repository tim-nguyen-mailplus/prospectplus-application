import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { findAllLeadsByPhoneNumberServer } from '@/services/firebase-server';
import { normalizeAustralianPhone } from '@/lib/phone-utils';

const db = getFirestore(adminApp);

export type TelcodeEntityType = 'leads' | 'companies' | 'franchisees' | 'operators';

export interface MatchedTelcodeEntity {
  id: string;
  type: TelcodeEntityType;
  name: string;
  subtitle?: string;
  href: string;
}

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
  matchedEntityType: TelcodeEntityType | 'unassigned';
  matchedEntityId?: string;
  matchedEntityName?: string;
  matchedEntities: MatchedTelcodeEntity[];
  author: string;
}

function getTelcodeEntityHref(type: TelcodeEntityType, id: string): string {
  if (type === 'companies') return `/companies/${id}`;
  if (type === 'leads') return `/leads/${id}`;
  if (type === 'franchisees') return '/admin/franchisees/directory';
  return '/admin/franchisees/operators';
}

function normalizePhoneKey(raw: string | undefined | null): string {
  if (!raw) return '';
  const au = normalizeAustralianPhone(raw);
  if (au) return au;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length >= 8) return digits.slice(-8);
  return digits;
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
    const storedEntities: MatchedTelcodeEntity[] = Array.isArray(d.matchedEntities)
      ? d.matchedEntities
          .filter((e: any) => e && e.id && e.type)
          .map((e: any) => ({
            id: String(e.id),
            type: e.type as TelcodeEntityType,
            name: String(e.name || e.id),
            ...(e.subtitle ? { subtitle: String(e.subtitle) } : {}),
            href: getTelcodeEntityHref(e.type as TelcodeEntityType, String(e.id)),
          }))
      : [];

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
      matchedEntities: storedEntities,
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

  // Batch-resolve ALL linked Leads, Companies, Franchisees, and Operators for every unique phone number in the report
  const phoneKeyToRaw = new Map<string, string>();
  for (const r of rows) {
    for (const raw of [r.callerNumber, r.callbackNumber]) {
      const key = normalizePhoneKey(raw);
      if (key && key.length >= 6 && !phoneKeyToRaw.has(key)) {
        phoneKeyToRaw.set(key, raw);
      }
    }
  }

  const partnerMatchesByPhone = new Map<string, MatchedTelcodeEntity[]>();
  const leadRefsByPhone = new Map<string, { id: string; type: 'leads' | 'companies' }[]>();

  const [franSnap, opSnap] = await Promise.all([
    db.collection('franchisees').get().catch(() => null),
    db.collection('operators').get().catch(() => null),
  ]);

  const registerPartner = (rawPhone: unknown, entity: MatchedTelcodeEntity) => {
    const key = normalizePhoneKey(typeof rawPhone === 'string' ? rawPhone : '');
    if (!key || key.length < 6) return;
    const list = partnerMatchesByPhone.get(key) || [];
    if (!list.some((e) => e.type === entity.type && e.id === entity.id)) {
      list.push(entity);
      partnerMatchesByPhone.set(key, list);
    }
  };

  const franchiseeNameById = new Map<string, string>();
  franSnap?.docs.forEach((docSnap) => {
    const d = docSnap.data() || {};
    const name = String(d.franchiseeName || d.companyName || d.name || d.mainContact || 'Franchisee').trim();
    franchiseeNameById.set(docSnap.id, name);
    const entity: MatchedTelcodeEntity = {
      id: docSnap.id,
      type: 'franchisees',
      name,
      subtitle: d.mainContact && d.mainContact !== name ? String(d.mainContact) : undefined,
      href: getTelcodeEntityHref('franchisees', docSnap.id),
    };
    registerPartner(d.mobile, entity);
    registerPartner(d.phone, entity);
    registerPartner(d.phoneNumber, entity);
  });

  opSnap?.docs.forEach((docSnap) => {
    const d = docSnap.data() || {};
    const name =
      String(d.operatorName || '').trim() ||
      [d.givenNames, d.surname].filter(Boolean).join(' ').trim() ||
      [d.firstName, d.lastName].filter(Boolean).join(' ').trim() ||
      'Operator';
    const franchiseeName =
      (d.franchiseeName ? String(d.franchiseeName) : '') ||
      (d.mainFranchiseeId ? franchiseeNameById.get(String(d.mainFranchiseeId)) || '' : '');
    const entity: MatchedTelcodeEntity = {
      id: docSnap.id,
      type: 'operators',
      name,
      subtitle: franchiseeName || undefined,
      href: getTelcodeEntityHref('operators', docSnap.id),
    };
    registerPartner(d.contactPhone, entity);
    registerPartner(d.phone, entity);
    registerPartner(d.mobile, entity);
    registerPartner(d.phoneNumber, entity);
  });

  // Resolve all leads/companies per unique phone number (batched to avoid overloading Firestore)
  const phoneEntries = Array.from(phoneKeyToRaw.entries()).slice(0, 60);
  const BATCH_SIZE = 10;
  const uniqueLeadRefs = new Map<string, { col: 'leads' | 'companies'; id: string }>();

  for (let i = 0; i < phoneEntries.length; i += BATCH_SIZE) {
    const chunk = phoneEntries.slice(i, i + BATCH_SIZE);
    await Promise.all(
      chunk.map(async ([key, rawPhone]) => {
        const matches = await findAllLeadsByPhoneNumberServer(rawPhone).catch(() => []);
        leadRefsByPhone.set(key, matches);
        for (const m of matches) {
          uniqueLeadRefs.set(`${m.type}/${m.id}`, { col: m.type, id: m.id });
        }
      })
    );
  }

  // Also include any stored matchedEntityId that needs name hydration
  for (const r of rows) {
    if (r.matchedEntityId && (r.matchedEntityType === 'leads' || r.matchedEntityType === 'companies')) {
      uniqueLeadRefs.set(`${r.matchedEntityType}/${r.matchedEntityId}`, {
        col: r.matchedEntityType,
        id: r.matchedEntityId,
      });
    }
  }

  const leadInfoMap = new Map<string, { name: string; subtitle?: string }>();
  const refEntries = Array.from(uniqueLeadRefs.entries()).slice(0, 150);
  for (let i = 0; i < refEntries.length; i += 25) {
    const chunk = refEntries.slice(i, i + 25);
    await Promise.all(
      chunk.map(async ([key, ref]) => {
        const snap = await db.collection(ref.col).doc(ref.id).get().catch(() => null);
        const d = snap?.data();
        if (d) {
          const name = String(d.companyName || d.businessName || d.name || '').trim() || ref.id;
          const subtitle = d.status ? String(d.status).trim() : undefined;
          leadInfoMap.set(key, { name, subtitle });
        }
      })
    );
  }

  const typeOrder: Record<TelcodeEntityType, number> = {
    companies: 0,
    leads: 1,
    franchisees: 2,
    operators: 3,
  };

  for (const r of rows) {
    const mergedMap = new Map<string, MatchedTelcodeEntity>();

    const addEntity = (entity: MatchedTelcodeEntity) => {
      const k = `${entity.type}/${entity.id}`;
      if (!mergedMap.has(k)) {
        mergedMap.set(k, entity);
      }
    };

    // 1. Existing stored matchedEntities
    for (const e of r.matchedEntities) {
      const hydrated = leadInfoMap.get(`${e.type}/${e.id}`);
      addEntity({
        ...e,
        name: hydrated?.name || e.name,
        subtitle: hydrated?.subtitle || e.subtitle,
      });
    }

    // 2. Stored primary matchedEntity
    if (r.matchedEntityId && r.matchedEntityType !== 'unassigned') {
      const hydrated = leadInfoMap.get(`${r.matchedEntityType}/${r.matchedEntityId}`);
      const resolvedName = hydrated?.name || r.matchedEntityName || r.matchedEntityId;
      if (!r.matchedEntityName && hydrated?.name) {
        r.matchedEntityName = hydrated.name;
      }
      addEntity({
        id: r.matchedEntityId,
        type: r.matchedEntityType,
        name: resolvedName,
        subtitle: hydrated?.subtitle,
        href: getTelcodeEntityHref(r.matchedEntityType, r.matchedEntityId),
      });
    }

    // 3. Dynamically resolved leads, companies, franchisees, operators for caller/callback numbers
    for (const raw of [r.callerNumber, r.callbackNumber]) {
      const key = normalizePhoneKey(raw);
      if (!key) continue;

      for (const m of leadRefsByPhone.get(key) || []) {
        const hydrated = leadInfoMap.get(`${m.type}/${m.id}`);
        addEntity({
          id: m.id,
          type: m.type,
          name: hydrated?.name || m.id,
          subtitle: hydrated?.subtitle,
          href: getTelcodeEntityHref(m.type, m.id),
        });
      }

      for (const p of partnerMatchesByPhone.get(key) || []) {
        addEntity(p);
      }
    }

    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => typeOrder[a.type] - typeOrder[b.type] || a.name.localeCompare(b.name)
    );
    r.matchedEntities = merged;

    if (r.matchedEntityType === 'unassigned' && merged.length > 0) {
      r.matchedEntityType = merged[0].type;
      r.matchedEntityId = merged[0].id;
      r.matchedEntityName = merged[0].name;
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
        ...r.matchedEntities.map((e) => `${e.name} ${e.type} ${e.subtitle || ''}`),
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
