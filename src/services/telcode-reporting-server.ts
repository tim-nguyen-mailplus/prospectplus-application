import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAustralianPhoneVariations, normalizeAustralianPhone } from '@/lib/phone-utils';

const db = getFirestore(adminApp);

export type TelcodeEntityType = 'leads' | 'companies' | 'franchisees' | 'operators' | 'users';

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
  isAfterHours: boolean;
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
  if (type === 'users') return '/admin/settings/telephony';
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

interface PartnerAndUserMaps {
  partnerMatchesByPhone: Map<string, MatchedTelcodeEntity[]>;
  partnerInfoByKey: Map<string, { name: string; subtitle?: string; resolvedType?: TelcodeEntityType }>;
  userByTelcodePhone: Map<string, { id: string; name: string; phone: string }>;
  userByTelcodeExtension: Map<string, { id: string; name: string; extension: string }>;
  hasFranchisees: boolean;
  hasOperators: boolean;
}

const PARTNER_USER_CACHE_TTL_MS = 60_000;
let cachedPartnerAndUserMaps: { expiresAt: number; data: PartnerAndUserMaps } | null = null;
let partnerAndUserMapsPromise: Promise<PartnerAndUserMaps> | null = null;

async function getCachedPartnerAndUserMaps(): Promise<PartnerAndUserMaps> {
  const now = Date.now();
  if (cachedPartnerAndUserMaps && cachedPartnerAndUserMaps.expiresAt > now) {
    return cachedPartnerAndUserMaps.data;
  }
  if (partnerAndUserMapsPromise) {
    return partnerAndUserMapsPromise;
  }

  partnerAndUserMapsPromise = (async () => {
    const [franSnap, opSnap, telcodeUsersSnap] = await Promise.all([
      db
        .collection('franchisees')
        .select('franchiseeName', 'companyName', 'name', 'mainContact', 'mobile', 'phone', 'phoneNumber')
        .get()
        .catch(() => null),
      db
        .collection('operators')
        .select('operatorName', 'givenNames', 'surname', 'firstName', 'lastName', 'franchiseeName', 'mainFranchiseeId', 'contactPhone', 'phone', 'mobile', 'phoneNumber')
        .get()
        .catch(() => null),
      db
        .collection('users')
        .select('displayName', 'firstName', 'lastName', 'email', 'telcodePhoneNumber', 'telcodeUserId')
        .get()
        .catch(() => null),
    ]);

    const partnerMatchesByPhone = new Map<string, MatchedTelcodeEntity[]>();
    const partnerInfoByKey = new Map<string, { name: string; subtitle?: string; resolvedType?: TelcodeEntityType }>();
    const userByTelcodePhone = new Map<string, { id: string; name: string; phone: string }>();
    const userByTelcodeExtension = new Map<string, { id: string; name: string; extension: string }>();

    telcodeUsersSnap?.docs.forEach((docSnap) => {
      const d = docSnap.data() || {};
      const displayName = String(
        d.displayName ||
          [d.firstName, d.lastName].filter(Boolean).join(' ').trim() ||
          d.email ||
          ''
      ).trim();
      if (!displayName) return;

      const rawPhone = typeof d.telcodePhoneNumber === 'string' ? d.telcodePhoneNumber.trim() : '';
      const phoneKey = normalizePhoneKey(rawPhone);
      if (phoneKey && !userByTelcodePhone.has(phoneKey)) {
        userByTelcodePhone.set(phoneKey, { id: docSnap.id, name: displayName, phone: rawPhone });
      }

      const rawExt = d.telcodeUserId !== undefined && d.telcodeUserId !== null ? String(d.telcodeUserId).trim() : '';
      if (rawExt && !userByTelcodeExtension.has(rawExt)) {
        userByTelcodeExtension.set(rawExt, { id: docSnap.id, name: displayName, extension: rawExt });
      }
    });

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
      partnerInfoByKey.set(`franchisees/${docSnap.id}`, { name: entity.name, subtitle: entity.subtitle });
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
      partnerInfoByKey.set(`operators/${docSnap.id}`, { name: entity.name, subtitle: entity.subtitle });
      registerPartner(d.contactPhone, entity);
      registerPartner(d.phone, entity);
      registerPartner(d.mobile, entity);
      registerPartner(d.phoneNumber, entity);
    });

    const data: PartnerAndUserMaps = {
      partnerMatchesByPhone,
      partnerInfoByKey,
      userByTelcodePhone,
      userByTelcodeExtension,
      hasFranchisees: Boolean(franSnap),
      hasOperators: Boolean(opSnap),
    };
    cachedPartnerAndUserMaps = { expiresAt: Date.now() + PARTNER_USER_CACHE_TTL_MS, data };
    return data;
  })().finally(() => {
    partnerAndUserMapsPromise = null;
  });

  return partnerAndUserMapsPromise;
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
    afterHoursCalls: number;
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
  officeHours?: 'all' | 'after_hours' | 'office_hours';
  sourceMode?: 'all' | 'virtual_assistant';
  search?: string;
}

export function isVirtualAssistantCallRow(row: Pick<TelcodeCallReportRow, 'aiAgentName' | 'callReason' | 'messageTeam' | 'priority'>): boolean {
  return Boolean(
    row.aiAgentName?.trim() ||
      row.callReason?.trim() ||
      row.messageTeam?.trim() ||
      row.priority?.trim()
  );
}

/**
 * Checks if an ISO timestamp falls outside standard office hours
 * (9:00 AM – 5:00 PM Mon–Fri, Australia/Sydney time).
 */
function isOutsideOfficeHoursSydney(isoDate: string): boolean {
  if (!isoDate) return false;
  const date = new Date(isoDate);
  if (isNaN(date.getTime())) return false;

  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    hour12: false,
    hour: 'numeric',
    weekday: 'short',
  }).formatToParts(date);

  const hourPart = parts.find((p) => p.type === 'hour')?.value;
  const weekdayPart = parts.find((p) => p.type === 'weekday')?.value;
  if (!hourPart || !weekdayPart) return false;

  const hour = parseInt(hourPart, 10) % 24;
  const isWeekend = weekdayPart === 'Sat' || weekdayPart === 'Sun';
  const isOutsideTime = hour < 9 || hour >= 17;

  return isWeekend || isOutsideTime;
}

export async function generateTelcodeCallsReport(
  params: TelcodeCallsReportParams
): Promise<TelcodeCallsReportResponse> {
  const fromMs = new Date(params.fromIso).getTime();
  const toMs = new Date(params.toIso).getTime();

  const [actSnap, unassignedSnap, partnerAndUserMaps] = await Promise.all([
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
    getCachedPartnerAndUserMaps(),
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

    const direction: 'inbound' | 'outbound' = String(d.direction || '').toLowerCase().includes('out')
      ? 'outbound'
      : 'inbound';
    const calledNumber = String(
      rawCall.called_number ||
        rawCall.to ||
        rawCall.destination ||
        rawCall.callee ||
        rawCall.callee_number ||
        rawCall.to_number ||
        d.calledNumber ||
        d.toNumber ||
        ''
    ).trim();
    const resolvedAuthor = String(
      (d.author && d.author !== 'Telcode' ? d.author : '') ||
        rawCall.user?.name ||
        rawCall.agent_name ||
        d.aiAgentName ||
        d.rawTelcodePayload?.agent ||
        d.email ||
        (direction === 'inbound' && calledNumber ? calledNumber : '') ||
        'Telcode'
    );

    return {
      id: docId,
      callId,
      date: dateStr,
      direction,
      status: String(d.telephonyStatus || d.disposition || d.status || 'completed'),
      durationSeconds: Number(d.durationSeconds ?? rawCall.duration_seconds ?? rawCall.duration ?? 0) || 0,
      durationLabel: String(d.durationLabel || d.duration || '0s'),
      callerNumber: String(d.phoneNumber || rawCall.caller_number || rawCall.from || rawCall.caller || ''),
      calledNumber,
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
      isAfterHours: isOutsideOfficeHoursSydney(dateStr),
      matchedEntityType,
      matchedEntityId,
      matchedEntityName: d.matchedEntityName ? String(d.matchedEntityName) : undefined,
      matchedEntities: storedEntities,
      author: resolvedAuthor,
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

  const {
    partnerMatchesByPhone,
    partnerInfoByKey,
    userByTelcodePhone,
    userByTelcodeExtension,
    hasFranchisees,
    hasOperators,
  } = partnerAndUserMaps;
  const leadRefsByPhone = new Map<string, { id: string; type: 'leads' | 'companies' }[]>();
  const leadInfoMap = new Map<string, { name: string; subtitle?: string; resolvedType?: TelcodeEntityType }>();

  // 1. Prioritize directly linked matchedEntityId and stored matchedEntities for name hydration
  const uniqueLeadRefs = new Map<string, { col: 'leads' | 'companies'; id: string }>();
  for (const r of rows) {
    if (r.matchedEntityId && (r.matchedEntityType === 'leads' || r.matchedEntityType === 'companies')) {
      uniqueLeadRefs.set(`${r.matchedEntityType}/${r.matchedEntityId}`, {
        col: r.matchedEntityType,
        id: r.matchedEntityId,
      });
    }
    for (const e of r.matchedEntities) {
      if (e.type === 'leads' || e.type === 'companies') {
        uniqueLeadRefs.set(`${e.type}/${e.id}`, { col: e.type, id: e.id });
      }
    }
  }

  // 2. Batch-resolve all unique phone numbers in chunks of 30 variations using Firestore `in` queries
  const variationToPhoneKeys = new Map<string, Set<string>>();
  for (const [key, rawPhone] of phoneKeyToRaw.entries()) {
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 6) continue;
    const variations = getAustralianPhoneVariations(rawPhone);
    for (const v of variations) {
      let set = variationToPhoneKeys.get(v);
      if (!set) {
        set = new Set<string>();
        variationToPhoneKeys.set(v, set);
      }
      set.add(key);
    }
  }

  const registerPhoneLeadMatch = (phoneValue: unknown, match: { id: string; type: 'leads' | 'companies' }) => {
    if (typeof phoneValue !== 'string' || !phoneValue) return;
    const matchedKeys = variationToPhoneKeys.get(phoneValue);
    if (!matchedKeys) return;
    for (const phoneKey of matchedKeys) {
      let list = leadRefsByPhone.get(phoneKey);
      if (!list) {
        list = [];
        leadRefsByPhone.set(phoneKey, list);
      }
      if (!list.some((m) => m.type === match.type && m.id === match.id)) {
        list.push(match);
      }
    }
  };

  const allVariations = Array.from(variationToPhoneKeys.keys());
  const variationChunks: string[][] = [];
  for (let i = 0; i < allVariations.length; i += 30) {
    variationChunks.push(allVariations.slice(i, i + 30));
  }

  await Promise.all(
    variationChunks.map(async (chunk) => {
      const [leadsSnap, companiesSnap, contactsSnap, csSnap, cancelSnap, onboardSnap] = await Promise.all([
        db
          .collection('leads')
          .where('customerPhone', 'in', chunk)
          .select('customerPhone', 'companyName', 'businessName', 'name', 'status')
          .get()
          .catch(() => null),
        db
          .collection('companies')
          .where('customerPhone', 'in', chunk)
          .select('customerPhone', 'companyName', 'businessName', 'name', 'status')
          .get()
          .catch(() => null),
        db
          .collectionGroup('contacts')
          .where('phone', 'in', chunk)
          .select('phone')
          .get()
          .catch(() => null),
        db
          .collection('cs_requests')
          .where('contactPhone', 'in', chunk)
          .select('contactPhone', 'leadId')
          .get()
          .catch(() => null),
        db
          .collection('cancellations')
          .where('contactPhone', 'in', chunk)
          .select('contactPhone', 'leadId')
          .get()
          .catch(() => null),
        db
          .collection('onboarding_requests')
          .where('contactPhone', 'in', chunk)
          .select('contactPhone', 'leadId')
          .get()
          .catch(() => null),
      ]);

      leadsSnap?.docs.forEach((docSnap) => {
        const d = docSnap.data() || {};
        const match = { id: docSnap.id, type: 'leads' as const };
        registerPhoneLeadMatch(d.customerPhone, match);
        uniqueLeadRefs.set(`leads/${docSnap.id}`, { col: 'leads', id: docSnap.id });
        const name = String(d.companyName || d.businessName || d.name || '').trim();
        if (name) {
          leadInfoMap.set(`leads/${docSnap.id}`, {
            name,
            subtitle: d.status ? String(d.status).trim() : undefined,
          });
        }
      });

      companiesSnap?.docs.forEach((docSnap) => {
        const d = docSnap.data() || {};
        const match = { id: docSnap.id, type: 'companies' as const };
        registerPhoneLeadMatch(d.customerPhone, match);
        uniqueLeadRefs.set(`companies/${docSnap.id}`, { col: 'companies', id: docSnap.id });
        const name = String(d.companyName || d.businessName || d.name || '').trim();
        if (name) {
          leadInfoMap.set(`companies/${docSnap.id}`, {
            name,
            subtitle: d.status ? String(d.status).trim() : undefined,
          });
        }
      });

      contactsSnap?.docs.forEach((contactDoc) => {
        const d = contactDoc.data() || {};
        const parentRef = contactDoc.ref.parent.parent;
        const colType = parentRef?.parent?.id;
        if (parentRef && (colType === 'leads' || colType === 'companies')) {
          const typedCol: 'leads' | 'companies' = colType;
          const match = { id: parentRef.id, type: typedCol };
          registerPhoneLeadMatch(d.phone, match);
          uniqueLeadRefs.set(`${typedCol}/${parentRef.id}`, { col: typedCol, id: parentRef.id });
        }
      });

      for (const reqSnap of [csSnap, cancelSnap, onboardSnap]) {
        reqSnap?.docs.forEach((reqDoc) => {
          const d = reqDoc.data() || {};
          if (!d.leadId) return;
          const leadIdStr = String(d.leadId);
          const match = { id: leadIdStr, type: 'companies' as const };
          registerPhoneLeadMatch(d.contactPhone, match);
          uniqueLeadRefs.set(`companies/${leadIdStr}`, { col: 'companies', id: leadIdStr });
        });
      }
    })
  );

  // 3. Batch-fetch remaining unhydrated leads/companies using db.getAll with fieldMask
  const verifiedMissingKeys = new Set<string>();
  const refEntries = Array.from(uniqueLeadRefs.entries()).filter(([key]) => !leadInfoMap.has(key));
  const missingRefs: Array<{ key: string; col: 'leads' | 'companies'; id: string }> = [];

  for (let i = 0; i < refEntries.length; i += 100) {
    const chunk = refEntries.slice(i, i + 100);
    const docRefs = chunk.map(([, ref]) => db.collection(ref.col).doc(ref.id));
    let getAllFailed = false;
    const snaps = await db
      .getAll(...docRefs, { fieldMask: ['companyName', 'businessName', 'name', 'status'] })
      .catch(() => {
        getAllFailed = true;
        return [];
      });
    if (getAllFailed) continue;
    chunk.forEach(([key, ref], idx) => {
      const d = snaps[idx]?.data();
      if (d) {
        const name = String(d.companyName || d.businessName || d.name || '').trim();
        const subtitle = d.status ? String(d.status).trim() : undefined;
        if (name) {
          leadInfoMap.set(key, { name, subtitle });
          return;
        }
      }
      missingRefs.push({ key, col: ref.col, id: ref.id });
    });
  }

  // Fallback: if a lead doc was missing/converted to companies (or vice versa), check the opposite collection,
  // and if still missing, check franchisees & operators documents with the same ID.
  if (missingRefs.length > 0) {
    for (let i = 0; i < missingRefs.length; i += 100) {
      const chunk = missingRefs.slice(i, i + 100);
      const fallbackDocRefs = chunk.map((ref) =>
        db.collection(ref.col === 'leads' ? 'companies' : 'leads').doc(ref.id)
      );
      let fallbackFailed = false;
      const snaps = await db
        .getAll(...fallbackDocRefs, { fieldMask: ['companyName', 'businessName', 'name', 'status'] })
        .catch(() => {
          fallbackFailed = true;
          return [];
        });
      chunk.forEach((ref, idx) => {
        if (!fallbackFailed) {
          const fallbackCol: TelcodeEntityType = ref.col === 'leads' ? 'companies' : 'leads';
          const d = snaps[idx]?.data();
          if (d) {
            const name = String(d.companyName || d.businessName || d.name || '').trim();
            const subtitle = d.status ? String(d.status).trim() : undefined;
            if (name) {
              leadInfoMap.set(ref.key, { name, subtitle, resolvedType: fallbackCol });
              return;
            }
          }
        }

        const franInfo = partnerInfoByKey.get(`franchisees/${ref.id}`);
        if (franInfo) {
          leadInfoMap.set(ref.key, { ...franInfo, resolvedType: 'franchisees' });
          return;
        }

        const opInfo = partnerInfoByKey.get(`operators/${ref.id}`);
        if (opInfo) {
          leadInfoMap.set(ref.key, { ...opInfo, resolvedType: 'operators' });
          return;
        }

        if (!fallbackFailed) {
          verifiedMissingKeys.add(ref.key);
        }
      });
    }
  }

  const isVerifiedMissing = (type: TelcodeEntityType, id: string): boolean => {
    const key = `${type}/${id}`;
    if (verifiedMissingKeys.has(key)) return true;
    if (type === 'franchisees' && hasFranchisees && !partnerInfoByKey.has(key)) return true;
    if (type === 'operators' && hasOperators && !partnerInfoByKey.has(key)) return true;
    return false;
  };

  const typeOrder: Record<TelcodeEntityType, number> = {
    companies: 0,
    leads: 1,
    franchisees: 2,
    operators: 3,
    users: 4,
  };

  for (const r of rows) {
    if (
      r.direction === 'inbound' &&
      r.calledNumber &&
      (!r.author || r.author === 'Telcode' || r.author === r.calledNumber)
    ) {
      const matchedUser = userByTelcodePhone.get(normalizePhoneKey(r.calledNumber));
      if (matchedUser) {
        r.author = matchedUser.name;
      }
    }

    const mergedMap = new Map<string, MatchedTelcodeEntity>();

    const addEntity = (entity: MatchedTelcodeEntity) => {
      const k = `${entity.type}/${entity.id}`;
      if (!mergedMap.has(k)) {
        mergedMap.set(k, entity);
      }
    };

    // 1. Existing stored matchedEntities
    for (const e of r.matchedEntities) {
      if (isVerifiedMissing(e.type, e.id)) continue;
      const hydrated = leadInfoMap.get(`${e.type}/${e.id}`) || partnerInfoByKey.get(`${e.type}/${e.id}`);
      const resolvedType = hydrated?.resolvedType || e.type;
      addEntity({
        ...e,
        type: resolvedType,
        name: hydrated?.name || e.name,
        subtitle: hydrated?.subtitle || e.subtitle,
        href: getTelcodeEntityHref(resolvedType, e.id),
      });
    }

    // 2. Stored primary matchedEntity
    if (r.matchedEntityId && r.matchedEntityType !== 'unassigned') {
      if (!isVerifiedMissing(r.matchedEntityType, r.matchedEntityId)) {
        const entityKey = `${r.matchedEntityType}/${r.matchedEntityId}`;
        const hydrated = leadInfoMap.get(entityKey) || partnerInfoByKey.get(entityKey);
        const resolvedType = hydrated?.resolvedType || r.matchedEntityType;
        const resolvedName = hydrated?.name || r.matchedEntityName || r.matchedEntityId;
        if (!r.matchedEntityName && hydrated?.name) {
          r.matchedEntityName = hydrated.name;
        }
        if (hydrated?.resolvedType) {
          r.matchedEntityType = hydrated.resolvedType;
        }
        addEntity({
          id: r.matchedEntityId,
          type: resolvedType,
          name: resolvedName,
          subtitle: hydrated?.subtitle,
          href: getTelcodeEntityHref(resolvedType, r.matchedEntityId),
        });
      }
    }

    // 3. Dynamically resolved leads, companies, franchisees, operators for caller/callback numbers
    for (const raw of [r.callerNumber, r.callbackNumber]) {
      const key = normalizePhoneKey(raw);
      if (!key) continue;

      for (const m of leadRefsByPhone.get(key) || []) {
        if (isVerifiedMissing(m.type, m.id)) continue;
        const hydrated = leadInfoMap.get(`${m.type}/${m.id}`);
        const resolvedType = hydrated?.resolvedType || m.type;
        addEntity({
          id: m.id,
          type: resolvedType,
          name: hydrated?.name || m.id,
          subtitle: hydrated?.subtitle,
          href: getTelcodeEntityHref(resolvedType, m.id),
        });
      }

      for (const p of partnerMatchesByPhone.get(key) || []) {
        addEntity(p);
      }
    }

    // 4. If no external CRM entity matched, check internal Telcode user extensions / phone numbers
    if (mergedMap.size === 0) {
      const candidateTargets = r.direction === 'outbound'
        ? [r.callerNumber, r.calledNumber]
        : [r.callerNumber, r.callbackNumber];
      for (const rawTarget of candidateTargets) {
        const trimmed = String(rawTarget || '').trim();
        if (!trimmed) continue;

        const extUser = userByTelcodeExtension.get(trimmed);
        if (extUser) {
          addEntity({
            id: extUser.id,
            type: 'users',
            name: extUser.name,
            subtitle: `Ext ${extUser.extension}`,
            href: getTelcodeEntityHref('users', extUser.id),
          });
          break;
        }

        const phoneKey = normalizePhoneKey(trimmed);
        const phoneUser = phoneKey ? userByTelcodePhone.get(phoneKey) : undefined;
        if (phoneUser) {
          addEntity({
            id: phoneUser.id,
            type: 'users',
            name: phoneUser.name,
            subtitle: 'Telcode User',
            href: getTelcodeEntityHref('users', phoneUser.id),
          });
          break;
        }
      }
    }

    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => typeOrder[a.type] - typeOrder[b.type] || a.name.localeCompare(b.name)
    );
    r.matchedEntities = merged;

    if (merged.length === 0) {
      r.matchedEntityType = 'unassigned';
      r.matchedEntityId = undefined;
      r.matchedEntityName = undefined;
    } else if (r.matchedEntityType === 'unassigned') {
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
    if (params.sourceMode === 'virtual_assistant' && !isVirtualAssistantCallRow(r)) {
      return false;
    }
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
    if (params.officeHours === 'after_hours' && !r.isAfterHours) {
      return false;
    }
    if (params.officeHours === 'office_hours' && r.isAfterHours) {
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
  let afterHoursCalls = 0;

  for (const r of filtered) {
    if (r.priority.toUpperCase() === 'URGENT') urgentCalls += 1;
    if (r.matchedEntityType === 'unassigned') unassignedCalls += 1;
    else matchedCalls += 1;
    if (r.direction === 'outbound') outboundCalls += 1;
    else inboundCalls += 1;
    if (r.isAfterHours) afterHoursCalls += 1;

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
      afterHoursCalls,
      byTeam,
      byPriority,
    },
    availableTeams,
    availablePriorities,
  };
}
