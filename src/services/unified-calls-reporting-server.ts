import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getPhoneVariations } from './firebase-server';
import { getTelephonySettingsServer } from './telephony-server';
import {
  fetchAircallCalls,
  getAircallNumbers,
  formatMissedReason,
  normalizePhoneDigits,
  resolveRepFromNumber,
  type MatchedLeadInfo,
  type MatchedPartnerInfo,
  type ActivityFollowupInfo,
} from './aircall-reporting-server';
import {
  fetchDialpadCallsInRange,
  fetchDialpadNumbers,
  fetchDialpadUsers,
  type DialpadNumber,
  type DialpadUser,
} from './telephony/dialpad-provider';
import { parseDialpadTimestamp } from './telephony/dialpad-sync';
import {
  fetchTelcodeCallsInRange,
  fetchTelcodeNumbers,
  fetchTelcodeUsers,
  getTelcodeApiKey,
  type TelcodeCallRecord,
  type TelcodeNumber,
  type TelcodeUser,
} from './telephony/telcode-provider';

import {
  enrich8x8CdrsWithCallLegs,
  fetch8x8CallLegsInRange,
  fetch8x8CdrsInRange,
  get8x8AudioProxyUrl,
  list8x8RecordingObjects,
  match8x8RecordingFromList,
  type EightByEightCdrRecord,
} from './telephony/eight-by-eight-provider';

const db = getFirestore(adminApp);

export type CallProvider = 'aircall' | 'dialpad' | 'telcode' | '8x8';
export type CallDirection = 'inbound' | 'outbound';

export interface TelephonyUserOption {
  uid: string;
  displayName: string;
  email: string;
  role: string;
  providers: CallProvider[];
  aircallUserId?: string;
  aircallPhoneNumber?: string;
  dialpadUserId?: string;
  dialpadPhoneNumber?: string;
  telcodeUserId?: string;
  telcodePhoneNumber?: string;
  eightByEightExtension?: string;
  eightByEightPhoneNumber?: string;
}

export interface UnifiedPhoneLine {
  lineKey: string; // e.g. "aircall:12345" or "dialpad:+612..."
  provider: CallProvider;
  lineId: string;
  name: string;
  digits: string;
  assignedUserName: string;
  assignedUserId?: string;
  totalCalls: number;
  inboundTotal: number;
  inboundAnswered: number;
  inboundMissed: number;
  outboundTotal: number;
  outboundConnected: number;
  missedRate: number;
  followupRate: number;
  unaddressedMissed: number;
  totalDurationSeconds: number;
}

export interface UserCallMetric {
  uid: string;
  displayName: string;
  email: string;
  role: string;
  providers: CallProvider[];
  aircallPhoneNumber?: string;
  dialpadPhoneNumber?: string;
  telcodePhoneNumber?: string;
  eightByEightPhoneNumber?: string;
  totalCalls: number;
  inboundTotal: number;
  inboundAnswered: number;
  inboundMissed: number;
  outboundTotal: number;
  outboundConnected: number;
  outboundUnanswered: number;
  totalDurationSeconds: number;
  avgDurationSeconds: number;
  answerRate: number;
  outboundConnectRate?: number;
  unaddressedMissed: number;
  ringAttempts?: number;
  missedRingAttempts?: number;
  isQueueOrExtension?: boolean;
  lineKey?: string;
  answeredByBreakdown?: Array<{ uid?: string; name: string; count: number }>;
}

export interface UnifiedCallRecord {
  id: string;
  rawId: string;
  provider: CallProvider;
  direction: CallDirection;
  callType: 'answered' | 'missed';
  startedAt: string;
  startedAtTimestamp: number; // Unix seconds
  endedAt?: string;
  duration: number; // seconds
  callerOrRecipientNumber: string;
  lineKey: string;
  lineName: string;
  lineDigits: string;
  userId?: string;
  userName: string;
  userEmail?: string;
  userRole?: string;
  missedReason: string;
  isOutOfHours: boolean;
  status: string;
  recordingUrl?: string;
  summary?: string;
  transcript?: string;
  aiAgentName?: string;
  isVirtualAssistant?: boolean;
  ivrOption?: string;
  ivrLabel?: string;
  ivrDestinationName?: string;
  aaPath?: string;
  callSource?: string;
  matchedLead: MatchedLeadInfo | null;
  matchedPartner?: MatchedPartnerInfo | null;
  isLinked?: boolean;
  linkedEntity?: {
    id: string;
    type: 'companies' | 'leads' | 'franchisees' | 'operators';
    name?: string;
  };
  matchedEntities?: Array<{
    id: string;
    type: 'companies' | 'leads' | 'franchisees' | 'operators' | 'users';
    name: string;
    subtitle?: string;
    href: string;
  }>;
  followup: ActivityFollowupInfo;
  hasCallback: boolean;
  callbackDetails?: {
    date: string;
    author: string;
    notes?: string;
    duration?: number;
  };
}

export interface ProviderHealthStatus {
  configured: boolean;
  ok: boolean;
  callCount: number;
  lineCount: number;
  error?: string;
}

export interface UnifiedCallsReportResponse {
  summary: {
    totalCalls: number;
    totalInbound: number;
    totalOutbound: number;
    inboundAnswered: number;
    inboundMissed: number;
    outboundConnected: number;
    outboundUnanswered: number;
    answerRate: number;
    missedRate: number;
    inHoursMissed: number;
    outOfHoursMissed: number;
    outOfHoursTotal: number;
    unreturnedCount: number;
    resolvedCount: number;
    followupRate: number;
    totalDurationSeconds: number;
    avgDurationSeconds: number;
    avgResponseTimeMinutes: number;
    matchedLeadsCount: number;
    activeTelephonyUsersCount: number;
  };
  providerStatus: {
    aircall: ProviderHealthStatus;
    dialpad: ProviderHealthStatus;
    telcode?: ProviderHealthStatus;
    eightByEight?: ProviderHealthStatus;
  };
  telephonyUsers: TelephonyUserOption[];
  userBreakdown: UserCallMetric[];
  linesBreakdown: UnifiedPhoneLine[];
  reasonsBreakdown: { reason: string; label: string; count: number; percentage: number }[];
  ivrBreakdown: { option: string; label: string; count: number; answered: number; missed: number; percentage: number }[];
  hourlyDistribution: {
    hour: number;
    label: string;
    totalCalls: number;
    inboundAnswered: number;
    inboundMissed: number;
    outboundCount: number;
  }[];
  dayOfWeekDistribution: {
    day: string;
    totalCalls: number;
    inboundCount: number;
    outboundCount: number;
    missedCount: number;
  }[];
  calls: UnifiedCallRecord[];
}

function isOutOfBusinessHours(epochSeconds: number): boolean {
  try {
    const d = new Date(epochSeconds * 1000);
    if (isNaN(d.getTime())) return false;
    const parts = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney',
      hour12: false,
      hour: 'numeric',
      weekday: 'short',
    }).formatToParts(d);
    const hourPart = parts.find((p) => p.type === 'hour')?.value;
    const weekdayPart = parts.find((p) => p.type === 'weekday')?.value;
    if (!hourPart || !weekdayPart) return false;
    const hour = parseInt(hourPart, 10) % 24;
    const isWeekend = weekdayPart === 'Sat' || weekdayPart === 'Sun';
    const isOutsideTime = hour < 9 || hour >= 17;
    return isWeekend || isOutsideTime;
  } catch {
    return false;
  }
}

async function fetchTelephonyUsersFromFirestore(): Promise<TelephonyUserOption[]> {
  try {
    const snap = await db.collection('users').get();
    const users: TelephonyUserOption[] = [];

    snap.forEach((doc) => {
      const d = doc.data() || {};
      if (d.disabled) return;

      // AirCall licenses suspended: only include active Dialpad/Telcode users
      const hasAircall = false;
      const hasDialpad = Boolean(
        (d.dialpadUserId && String(d.dialpadUserId).trim()) ||
          (d.dialpadPhoneNumber && String(d.dialpadPhoneNumber).trim())
      );
      const hasTelcode = Boolean(
        (d.telcodeUserId && String(d.telcodeUserId).trim()) ||
          (d.telcodePhoneNumber && String(d.telcodePhoneNumber).trim())
      );
      const hasEightByEight = Boolean(
        (d.eightByEightExtension && String(d.eightByEightExtension).trim()) ||
          (d.eightByEightPhoneNumber && String(d.eightByEightPhoneNumber).trim())
      );

      if (!hasAircall && !hasDialpad && !hasTelcode && !hasEightByEight) return;

      const providers: CallProvider[] = [];
      if (hasEightByEight) providers.push('8x8');
      if (hasTelcode) providers.push('telcode');
      if (hasAircall) providers.push('aircall');
      if (hasDialpad) providers.push('dialpad');

      const displayName =
        String(d.displayName || `${d.firstName || ''} ${d.lastName || ''}`.trim() || d.name || d.email || 'Unknown User').trim();

      users.push({
        uid: doc.id,
        displayName,
        email: String(d.email || '').trim().toLowerCase(),
        role: String(d.activeRole || d.role || (Array.isArray(d.assignedRoles) ? d.assignedRoles[0] : '') || 'User'),
        providers,
        aircallUserId: d.aircallUserId ? String(d.aircallUserId).trim() : undefined,
        aircallPhoneNumber: d.aircallPhoneNumber ? String(d.aircallPhoneNumber).trim() : undefined,
        dialpadUserId: d.dialpadUserId ? String(d.dialpadUserId).trim() : undefined,
        dialpadPhoneNumber: d.dialpadPhoneNumber ? String(d.dialpadPhoneNumber).trim() : undefined,
        telcodeUserId: d.telcodeUserId ? String(d.telcodeUserId).trim() : undefined,
        telcodePhoneNumber: d.telcodePhoneNumber ? String(d.telcodePhoneNumber).trim() : undefined,
        eightByEightExtension: d.eightByEightExtension ? String(d.eightByEightExtension).trim() : undefined,
        eightByEightPhoneNumber: d.eightByEightPhoneNumber ? String(d.eightByEightPhoneNumber).trim() : undefined,
      });
    });

    users.sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base', numeric: true }));
    return users;
  } catch (err) {
    console.warn('[Unified Calls] Failed to fetch users from Firestore:', err);
    return [];
  }
}

function buildMatchedLeadInfo(
  id: string,
  type: 'leads' | 'companies',
  data: Record<string, any>,
  fallbackPhone: string
): MatchedLeadInfo {
  const companyName = data.companyName || (type === 'leads' ? 'Unnamed Lead' : 'Unnamed Company');
  const contacts = Array.isArray(data.contacts) ? data.contacts : [];
  const primaryContact = contacts.find((c: any) => c.primary) || contacts[0];
  const contactName = primaryContact ? `${primaryContact.firstName || ''} ${primaryContact.lastName || ''}`.trim() : '';

  return {
    id,
    type,
    companyName,
    status: type === 'companies' ? (data.customerStatus || data.status || 'New') : (data.status || 'New'),
    assignedRep: data.dialerAssigned || data.salesRepAssigned || data.accountManager || undefined,
    contactName: contactName || undefined,
    contactEmail: primaryContact?.email || data.customerServiceEmail || undefined,
    phone: primaryContact?.phone || data.customerPhone || fallbackPhone,
    leadUrl: type === 'companies' ? `/companies/${id}` : `/leads/${id}`,
  };
}

async function batchResolveLeadProfiles(phoneNumbers: string[]): Promise<Map<string, MatchedLeadInfo>> {
  const resultMap = new Map<string, MatchedLeadInfo>();

  // Deduplicate by normalized digits and skip non-numeric placeholders (e.g. "Unknown", "anonymous")
  const normToRawPhones = new Map<string, string[]>();
  const variationToNormKeys = new Map<string, Set<string>>();

  for (const rawPhone of phoneNumbers) {
    if (!rawPhone || rawPhone === 'Unknown') continue;
    const norm = normalizePhoneDigits(rawPhone);
    if (!norm || norm.length < 4) continue;

    if (!normToRawPhones.has(norm)) {
      normToRawPhones.set(norm, []);
      for (const v of getPhoneVariations(rawPhone)) {
        if (!variationToNormKeys.has(v)) variationToNormKeys.set(v, new Set());
        variationToNormKeys.get(v)!.add(norm);
      }
    }
    const list = normToRawPhones.get(norm)!;
    if (!list.includes(rawPhone)) list.push(rawPhone);
  }

  const allVariations = Array.from(variationToNormKeys.keys());
  if (allVariations.length === 0) return resultMap;

  const chunks: string[][] = [];
  for (let i = 0; i < allVariations.length; i += 30) {
    chunks.push(allVariations.slice(i, i + 30));
  }

  const matchedByNorm = new Map<string, MatchedLeadInfo>();
  const pendingParentRefs = new Map<string, { normKeys: Set<string>; type: 'leads' | 'companies'; id: string }>();

  const shouldReplaceMatch = (normKey: string, candidateType: 'leads' | 'companies'): boolean => {
    const existing = matchedByNorm.get(normKey);
    return !existing || (existing.type === 'leads' && candidateType === 'companies');
  };

  const registerMatchedDoc = (
    matchedValue: string | undefined,
    id: string,
    type: 'leads' | 'companies',
    data: Record<string, any>
  ) => {
    if (!matchedValue) return;
    const normKeys = variationToNormKeys.get(matchedValue);
    if (!normKeys) return;
    for (const normKey of normKeys) {
      if (shouldReplaceMatch(normKey, type)) {
        const fallback = normToRawPhones.get(normKey)?.[0] || matchedValue;
        matchedByNorm.set(normKey, buildMatchedLeadInfo(id, type, data, fallback));
      }
    }
  };

  const queueParentRef = (matchedValue: string | undefined, type: 'leads' | 'companies', id: string) => {
    if (!matchedValue || !id) return;
    const normKeys = variationToNormKeys.get(matchedValue);
    if (!normKeys) return;
    const refKey = `${type}/${id}`;
    if (!pendingParentRefs.has(refKey)) {
      pendingParentRefs.set(refKey, { normKeys: new Set(), type, id });
    }
    const entry = pendingParentRefs.get(refKey)!;
    for (const nk of normKeys) {
      if (shouldReplaceMatch(nk, type)) entry.normKeys.add(nk);
    }
  };

  // Query all sources in parallel using 30-item Firestore `in` batches (companies take priority over leads)
  await Promise.allSettled([
    ...chunks.map(async (chunk) => {
      const snap = await db.collection('companies').where('customerPhone', 'in', chunk).get();
      snap.forEach((doc) => {
        const d = doc.data() || {};
        registerMatchedDoc(d.customerPhone, doc.id, 'companies', d);
      });
    }),
    ...chunks.map(async (chunk) => {
      const snap = await db.collection('companies').where('accountsPhone', 'in', chunk).get();
      snap.forEach((doc) => {
        const d = doc.data() || {};
        registerMatchedDoc(d.accountsPhone, doc.id, 'companies', d);
      });
    }),
    ...chunks.map(async (chunk) => {
      const snap = await db.collection('leads').where('customerPhone', 'in', chunk).get();
      snap.forEach((doc) => {
        const d = doc.data() || {};
        registerMatchedDoc(d.customerPhone, doc.id, 'leads', d);
      });
    }),
    ...chunks.map(async (chunk) => {
      const snap = await db.collectionGroup('contacts').where('phone', 'in', chunk).get();
      snap.forEach((contactDoc) => {
        const parentRef = contactDoc.ref.parent.parent;
        if (parentRef && (parentRef.parent?.id === 'leads' || parentRef.parent?.id === 'companies')) {
          const phoneVal = contactDoc.data()?.phone;
          queueParentRef(phoneVal, parentRef.parent.id as 'leads' | 'companies', parentRef.id);
        }
      });
    }),
    ...(['cs_requests', 'cancellations', 'onboarding_requests'] as const).flatMap((reqCol) =>
      chunks.map(async (chunk) => {
        const snap = await db.collection(reqCol).where('contactPhone', 'in', chunk).get();
        snap.forEach((reqDoc) => {
          const reqData = reqDoc.data() || {};
          if (reqData.leadId) {
            queueParentRef(reqData.contactPhone, 'companies', String(reqData.leadId));
          }
        });
      })
    ),
  ]);

  // Batch-fetch only unresolved parent documents (or company parents that should override a lead match)
  const refsToFetch = Array.from(pendingParentRefs.values()).filter((entry) =>
    Array.from(entry.normKeys).some((nk) => shouldReplaceMatch(nk, entry.type))
  );

  if (refsToFetch.length > 0) {
    const docRefs = refsToFetch.map((e) => db.collection(e.type).doc(e.id));
    for (let i = 0; i < docRefs.length; i += 100) {
      const refBatch = docRefs.slice(i, i + 100);
      const entryBatch = refsToFetch.slice(i, i + 100);
      try {
        const docs = await db.getAll(...refBatch);
        docs.forEach((docSnap, idx) => {
          if (!docSnap.exists) return;
          const entry = entryBatch[idx];
          const data = docSnap.data() || {};
          for (const nk of entry.normKeys) {
            if (shouldReplaceMatch(nk, entry.type)) {
              const fallback = normToRawPhones.get(nk)?.[0] || '';
              matchedByNorm.set(nk, buildMatchedLeadInfo(entry.id, entry.type, data, fallback));
            }
          }
        });
      } catch {
        // ignore batch fetch errors
      }
    }
  }

  // Map resolved profiles back to every raw phone string key
  for (const [normKey, info] of matchedByNorm.entries()) {
    for (const rawPhone of normToRawPhones.get(normKey) || []) {
      resultMap.set(rawPhone, info);
    }
  }

  return resultMap;
}

async function batchResolvePartnerProfiles(): Promise<Map<string, MatchedPartnerInfo[]>> {
  const map = new Map<string, MatchedPartnerInfo[]>();
  try {
    const [franSnap, opSnap] = await Promise.all([
      db.collection('franchisees').get(),
      db.collection('operators').get(),
    ]);

    const register = (phone: string | undefined | null, info: MatchedPartnerInfo) => {
      const norm = normalizePhoneDigits(phone);
      if (!norm) return;
      const list = map.get(norm) || [];
      if (!list.some((item) => item.kind === info.kind && item.id === info.id)) {
        list.push(info);
        map.set(norm, list);
      }
    };

    const franchiseeNameById = new Map<string, string>();

    franSnap.forEach((doc) => {
      const d = doc.data() || {};
      const franchiseeName = String(
        d.name || d.franchiseeName || d.companyName || d.mainContact || 'Franchisee'
      ).trim();
      franchiseeNameById.set(doc.id, franchiseeName);
      if (d.internalId) franchiseeNameById.set(String(d.internalId), franchiseeName);

      const info: MatchedPartnerInfo = {
        id: doc.id,
        kind: 'franchisee',
        name: franchiseeName,
        franchiseeName,
        contactName:
          d.mainContact ||
          d.contactName ||
          `${d.firstName || ''} ${d.lastName || ''}`.trim() ||
          undefined,
        email: d.email,
        phone: d.phone || d.mobile,
        status: d.status,
        url: `/admin/franchisees/directory`,
      };
      register(d.phone, info);
      register(d.mobile, info);
      register(d.phoneNumber, info);

      const subLists = [
        ...(Array.isArray(d.owners) ? d.owners : []),
        ...(Array.isArray(d.linkedUsers) ? d.linkedUsers : []),
        ...(Array.isArray(d.investors) ? d.investors : []),
      ];
      for (const person of subLists) {
        if (person?.mobile || person?.phone) {
          register(person.mobile || person.phone, {
            ...info,
            contactName: person.name || info.contactName,
            email: person.email || info.email,
            phone: person.mobile || person.phone,
          });
        }
      }
    });

    opSnap.forEach((doc) => {
      const d = doc.data() || {};
      const fullName =
        d.operatorName ||
        [d.givenNames, d.surname].filter(Boolean).join(' ').trim() ||
        `${d.firstName || ''} ${d.lastName || ''}`.trim() ||
        'Operator';
      const franchiseeName =
        d.franchiseeName ||
        (d.mainFranchiseeId ? franchiseeNameById.get(String(d.mainFranchiseeId)) : undefined);

      const info: MatchedPartnerInfo = {
        id: doc.id,
        kind: 'operator',
        name: fullName,
        franchiseeName,
        contactName: fullName !== 'Operator' ? fullName : undefined,
        email: d.contactEmail || d.email,
        phone: d.contactPhone || d.phone || d.mobile,
        status: d.operatorStatus || d.status,
        url: `/admin/franchisees/operators`,
      };
      register(d.contactPhone, info);
      register(d.phone, info);
      register(d.mobile, info);
      register(d.phoneNumber, info);
    });
  } catch (err) {
    console.warn('[Unified Calls] Partner profile batch resolution error:', err);
  }
  return map;
}

async function batchFetchManualResolutions(callIds: string[]): Promise<Map<string, any>> {
  const resMap = new Map<string, any>();
  if (callIds.length === 0) return resMap;

  const strIds = Array.from(new Set(callIds.map((id) => String(id))));
  const chunkSize = 30;
  for (let i = 0; i < strIds.length; i += chunkSize) {
    const chunk = strIds.slice(i, i + chunkSize);
    try {
      const snap = await db.collection('missed_call_resolutions').where('callId', 'in', chunk).get();
      snap.forEach((doc) => {
        const data = doc.data();
        if (data.callId) resMap.set(String(data.callId), data);
      });
    } catch {
      // ignore chunk error
    }
  }
  return resMap;
}

function buildUserMatcher(users: TelephonyUserOption[]) {
  const byAircallId = new Map<string, TelephonyUserOption>();
  const byDialpadId = new Map<string, TelephonyUserOption>();
  const byTelcodeId = new Map<string, TelephonyUserOption>();
  const byEightByEightExt = new Map<string, TelephonyUserOption>();
  const byEmail = new Map<string, TelephonyUserOption>();
  const byPhone = new Map<string, TelephonyUserOption>();
  const byName = new Map<string, TelephonyUserOption>();

  for (const u of users) {
    if (u.aircallUserId) byAircallId.set(u.aircallUserId, u);
    if (u.dialpadUserId) byDialpadId.set(u.dialpadUserId, u);
    if (u.telcodeUserId) byTelcodeId.set(u.telcodeUserId, u);
    if (u.eightByEightExtension) byEightByEightExt.set(u.eightByEightExtension.trim(), u);
    if (u.email) byEmail.set(u.email.toLowerCase(), u);
    if (u.aircallPhoneNumber) {
      const norm = normalizePhoneDigits(u.aircallPhoneNumber);
      if (norm) byPhone.set(norm, u);
    }
    if (u.dialpadPhoneNumber) {
      const norm = normalizePhoneDigits(u.dialpadPhoneNumber);
      if (norm) byPhone.set(norm, u);
    }
    if (u.telcodePhoneNumber) {
      const norm = normalizePhoneDigits(u.telcodePhoneNumber);
      if (norm) byPhone.set(norm, u);
    }
    if (u.eightByEightPhoneNumber) {
      const norm = normalizePhoneDigits(u.eightByEightPhoneNumber);
      if (norm) byPhone.set(norm, u);
    }
    if (u.displayName) byName.set(u.displayName.toLowerCase(), u);
  }

  return (opts: {
    provider: CallProvider;
    providerUserId?: string;
    email?: string;
    lineDigits?: string;
    name?: string;
  }): TelephonyUserOption | undefined => {
    if (opts.provider === 'aircall' && opts.providerUserId && byAircallId.has(opts.providerUserId)) {
      return byAircallId.get(opts.providerUserId);
    }
    if (opts.provider === 'dialpad' && opts.providerUserId && byDialpadId.has(opts.providerUserId)) {
      return byDialpadId.get(opts.providerUserId);
    }
    if (opts.provider === 'telcode' && opts.providerUserId && byTelcodeId.has(opts.providerUserId)) {
      return byTelcodeId.get(opts.providerUserId);
    }
    if (opts.provider === '8x8' && opts.providerUserId && byEightByEightExt.has(opts.providerUserId.trim())) {
      return byEightByEightExt.get(opts.providerUserId.trim());
    }
    if (opts.email && byEmail.has(opts.email.toLowerCase())) {
      return byEmail.get(opts.email.toLowerCase());
    }
    if (opts.lineDigits) {
      const norm = normalizePhoneDigits(opts.lineDigits);
      if (norm && byPhone.has(norm)) return byPhone.get(norm);
    }
    if (opts.name && byName.has(opts.name.toLowerCase())) {
      return byName.get(opts.name.toLowerCase());
    }
    return undefined;
  };
}

export interface UnifiedCallsReportParams {
  fromSeconds: number;
  toSeconds: number;
  provider?: 'all' | 'aircall' | 'dialpad' | 'telcode' | '8x8';
  direction?: 'all' | 'inbound' | 'outbound';
  lineKeys?: string[];
  userIds?: string[];
}

export async function generateUnifiedCallsReport(
  params: UnifiedCallsReportParams
): Promise<UnifiedCallsReportResponse> {
  const {
    fromSeconds,
    toSeconds,
    provider = 'all',
    direction = 'all',
    lineKeys,
    userIds,
  } = params;

  const settings = await getTelephonySettingsServer();
  // AirCall licenses suspended: force disabled
  const aircallEnabled = false;
  const aircallConfigured = false;
  const dialpadApiKey = (settings.dialpad?.apiKey || process.env.DIALPAD_API_KEY || '').trim();
  const dialpadConfigured = Boolean(dialpadApiKey);
  const telcodeApiKey = (settings.telcode?.apiKey || getTelcodeApiKey() || '').trim();
  const telcodeConfigured = Boolean(telcodeApiKey) && settings.telcode?.enabled !== false;
  const eightByEightApiKey = (settings.eightByEight?.apiKey || process.env.EIGHT_BY_EIGHT_API_KEY || '').trim();
  const eightByEightConfigured = Boolean(eightByEightApiKey) && settings.eightByEight?.enabled !== false;

  // 1. Fetch Firestore telephony users + AirCall + DialPad + Telcode + 8x8 in parallel
  const shouldFetchAircall = aircallConfigured && (provider === 'all' || provider === 'aircall');
  const shouldFetchDialpad = dialpadConfigured && (provider === 'all' || provider === 'dialpad');
  const shouldFetchTelcode = settings.telcode?.enabled !== false && (provider === 'all' || provider === 'telcode');
  const shouldFetchEightByEight = settings.eightByEight?.enabled !== false && (provider === 'all' || provider === '8x8');

  const aircallStatus: ProviderHealthStatus = {
    configured: aircallConfigured,
    ok: false,
    callCount: 0,
    lineCount: 0,
  };
  const dialpadStatus: ProviderHealthStatus = {
    configured: dialpadConfigured,
    ok: false,
    callCount: 0,
    lineCount: 0,
  };
  const telcodeStatus: ProviderHealthStatus = {
    configured: telcodeConfigured,
    ok: false,
    callCount: 0,
    lineCount: 0,
  };
  const eightByEightStatus: ProviderHealthStatus = {
    configured: eightByEightConfigured,
    ok: false,
    callCount: 0,
    lineCount: 0,
  };

  const [
    telephonyUsers,
    aircallResult,
    dialpadResult,
    telcodeResult,
    eightByEightResult,
  ] = await Promise.all([
    fetchTelephonyUsersFromFirestore(),
    shouldFetchAircall
      ? (async () => {
          try {
            const [numbers, calls] = await Promise.all([
              getAircallNumbers(),
              fetchAircallCalls(fromSeconds, toSeconds),
            ]);
            aircallStatus.ok = true;
            aircallStatus.lineCount = numbers.length;
            aircallStatus.callCount = calls.inboundCalls.length + calls.outboundCalls.length;
            return { numbers, inboundCalls: calls.inboundCalls, outboundCalls: calls.outboundCalls };
          } catch (err: any) {
            aircallStatus.error = err?.message || 'Failed to fetch AirCall data';
            return { numbers: [], inboundCalls: [] as any[], outboundCalls: [] as any[] };
          }
        })()
      : Promise.resolve({ numbers: [], inboundCalls: [] as any[], outboundCalls: [] as any[] }),
    shouldFetchDialpad
      ? (async () => {
          try {
            const [dpUsers, dpNumbers, dpCalls] = await Promise.all([
              fetchDialpadUsers(dialpadApiKey),
              fetchDialpadNumbers(dialpadApiKey),
              fetchDialpadCallsInRange(fromSeconds * 1000, toSeconds * 1000, dialpadApiKey),
            ]);
            dialpadStatus.ok = true;
            dialpadStatus.lineCount = dpNumbers.length;
            dialpadStatus.callCount = dpCalls.length;
            return { dpUsers, dpNumbers, dpCalls };
          } catch (err: any) {
            dialpadStatus.error = err?.message || 'Failed to fetch Dialpad data';
            return { dpUsers: [] as DialpadUser[], dpNumbers: [] as DialpadNumber[], dpCalls: [] as any[] };
          }
        })()
      : Promise.resolve({ dpUsers: [] as DialpadUser[], dpNumbers: [] as DialpadNumber[], dpCalls: [] as any[] }),
    shouldFetchTelcode
      ? (async () => {
          try {
            const fromIso = new Date(fromSeconds * 1000).toISOString();
            const toIso = new Date(toSeconds * 1000).toISOString();

            const [apiResult, firestoreCalls] = await Promise.all([
              telcodeConfigured
                ? (async () => {
                    try {
                      const [tcUsers, tcNumbers, tcCalls] = await Promise.all([
                        fetchTelcodeUsers(telcodeApiKey, settings.telcode?.baseUrl),
                        fetchTelcodeNumbers(telcodeApiKey, settings.telcode?.baseUrl),
                        fetchTelcodeCallsInRange(
                          fromSeconds * 1000,
                          toSeconds * 1000,
                          telcodeApiKey,
                          settings.telcode?.baseUrl
                        ),
                      ]);
                      return { ok: true, tcUsers, tcNumbers, tcCalls, error: undefined as string | undefined };
                    } catch (err: any) {
                      return {
                        ok: false,
                        tcUsers: [] as TelcodeUser[],
                        tcNumbers: [] as TelcodeNumber[],
                        tcCalls: [] as TelcodeCallRecord[],
                        error: err?.message || 'Failed to fetch Telcode API data',
                      };
                    }
                  })()
                : Promise.resolve({
                    ok: false,
                    tcUsers: [] as TelcodeUser[],
                    tcNumbers: [] as TelcodeNumber[],
                    tcCalls: [] as TelcodeCallRecord[],
                    error: undefined as string | undefined,
                  }),
              (async (): Promise<TelcodeCallRecord[]> => {
                const records: TelcodeCallRecord[] = [];
                try {
                  const [actSnap, unassignedSnap] = await Promise.all([
                    db
                      .collectionGroup('activity')
                      .where('type', '==', 'Call')
                      .where('date', '>=', fromIso)
                      .where('date', '<=', toIso)
                      .orderBy('date', 'desc')
                      .limit(500)
                      .get(),
                    db
                      .collection('unassigned_calls')
                      .where('telephonyProvider', '==', 'telcode')
                      .get(),
                  ]);

                  const mapDocToTelcodeRecord = (d: Record<string, any>, docId: string): TelcodeCallRecord | null => {
                    if (d.telephonyProvider !== 'telcode') return null;
                    const rawId = String(d.callId || docId.replace(/^telcode_/, '') || '').trim();
                    if (!rawId) return null;
                    const tsMs = d.date ? new Date(d.date).getTime() : NaN;
                    if (!isNaN(tsMs) && (tsMs < fromSeconds * 1000 || tsMs > toSeconds * 1000)) {
                      return null;
                    }
                    const dir: 'inbound' | 'outbound' = String(d.direction || '').toLowerCase().includes('out')
                      ? 'outbound'
                      : 'inbound';
                    const rawPayload =
                      d.rawTelcodePayload?.data?.call ||
                      d.rawTelcodePayload?.call ||
                      d.rawTelcodePayload?.data ||
                      d.rawTelcodePayload ||
                      {};
                    return {
                      call_id: rawId,
                      id: rawId,
                      direction: dir,
                      status: String(d.telephonyStatus || d.disposition || d.status || 'completed'),
                      from:
                        dir === 'inbound'
                          ? d.phoneNumber || rawPayload.from || rawPayload.caller || rawPayload.caller_number || ''
                          : rawPayload.from || rawPayload.agent_number || '',
                      to:
                        dir === 'outbound'
                          ? d.phoneNumber || rawPayload.to || rawPayload.destination || rawPayload.called_number || ''
                          : rawPayload.to || rawPayload.destination || rawPayload.called_number || '',
                      agent_id: rawPayload.user?.extension || rawPayload.agent_id || rawPayload.user_id || undefined,
                      agent_name: d.author && d.author !== 'Telcode' ? d.author : (rawPayload.user?.name || rawPayload.agent_name || undefined),
                      agent_email: d.email || rawPayload.user?.email || rawPayload.agent_email || undefined,
                      agent_number: rawPayload.agent_number || rawPayload.line_number || undefined,
                      started_at: rawPayload.started_at || d.date,
                      ended_at: rawPayload.ended_at || d.date,
                      duration_seconds: Number(d.durationSeconds ?? rawPayload.duration_seconds ?? rawPayload.duration ?? 0) || 0,
                      recording_url: d.recordingUrl || rawPayload.recording_url || undefined,
                      summary: d.transcriptSummary || rawPayload.summary || undefined,
                      transcript: typeof d.transcript === 'string' ? d.transcript : undefined,
                      ...(d.aiAgentName || d.rawTelcodePayload?.agent
                        ? { aiAgentName: String(d.aiAgentName || d.rawTelcodePayload?.agent).trim() }
                        : {}),
                      ...(d.rawTelcodePayload?.details ? { aiDetails: d.rawTelcodePayload.details } : {}),
                    } as TelcodeCallRecord & { aiAgentName?: string; aiDetails?: Record<string, any> };
                  };

                  for (const docSnap of actSnap.docs) {
                    const rec = mapDocToTelcodeRecord(docSnap.data(), docSnap.id);
                    if (rec) records.push(rec);
                  }
                  for (const docSnap of unassignedSnap.docs) {
                    const rec = mapDocToTelcodeRecord(docSnap.data(), docSnap.id);
                    if (rec) records.push(rec);
                  }
                } catch (fsErr) {
                  console.warn('[Unified Calls] Firestore Telcode query failed:', fsErr);
                }
                return records;
              })(),
            ]);

            const mergedMap = new Map<string, TelcodeCallRecord>();
            for (const c of apiResult.tcCalls) {
              const id = String(c.call_id || c.id || '').trim();
              if (id) mergedMap.set(id, c);
            }
            for (const fc of firestoreCalls) {
              const existing = mergedMap.get(fc.call_id);
              if (!existing) {
                mergedMap.set(fc.call_id, fc);
              } else {
                mergedMap.set(fc.call_id, {
                  ...fc,
                  ...existing,
                  recording_url: existing.recording_url || fc.recording_url,
                  agent_name: existing.agent_name || fc.agent_name,
                  agent_email: existing.agent_email || fc.agent_email,
                  from: existing.from || fc.from,
                  to: existing.to || fc.to,
                });
              }
            }

            const mergedCalls = Array.from(mergedMap.values());
            telcodeStatus.configured = telcodeConfigured || mergedCalls.length > 0;
            telcodeStatus.ok = apiResult.ok || mergedCalls.length > 0;
            telcodeStatus.lineCount = apiResult.tcNumbers.length;
            telcodeStatus.callCount = mergedCalls.length;
            if (!telcodeStatus.ok && apiResult.error) {
              telcodeStatus.error = apiResult.error;
            }
            return { tcUsers: apiResult.tcUsers, tcNumbers: apiResult.tcNumbers, tcCalls: mergedCalls };
          } catch (err: any) {
            telcodeStatus.error = err?.message || 'Failed to fetch Telcode data';
            return { tcUsers: [] as TelcodeUser[], tcNumbers: [] as TelcodeNumber[], tcCalls: [] as TelcodeCallRecord[] };
          }
        })()
      : Promise.resolve({ tcUsers: [] as TelcodeUser[], tcNumbers: [] as TelcodeNumber[], tcCalls: [] as TelcodeCallRecord[] }),
    shouldFetchEightByEight
      ? (async (): Promise<EightByEightCdrRecord[]> => {
          try {
            const fromIso = new Date(fromSeconds * 1000).toISOString();
            const toIso = new Date(toSeconds * 1000).toISOString();
            const [apiCdrsRaw, callLegs, fsCalls] = await Promise.all([
              eightByEightConfigured
                ? fetch8x8CdrsInRange(new Date(fromSeconds * 1000), new Date(toSeconds * 1000), {
                    pageSize: 200,
                    pbxId: settings.eightByEight?.pbxId,
                    apiKey: eightByEightApiKey,
                    apiSecret: settings.eightByEight?.apiSecret,
                  }).catch((err: any) => {
                    eightByEightStatus.error = err?.message || 'Failed to fetch 8x8 CDRs';
                    return [] as EightByEightCdrRecord[];
                  })
                : Promise.resolve([] as EightByEightCdrRecord[]),
              eightByEightConfigured
                ? fetch8x8CallLegsInRange(new Date(fromSeconds * 1000), new Date(toSeconds * 1000), {
                    pageSize: 200,
                    maxPages: 50,
                    pbxId: settings.eightByEight?.pbxId,
                    apiKey: eightByEightApiKey,
                    apiSecret: settings.eightByEight?.apiSecret,
                  }).catch((err: any) => {
                    console.warn('[Unified Calls] Failed to fetch 8x8 call legs:', err?.message || err);
                    return [];
                  })
                : Promise.resolve([]),
              (async (): Promise<EightByEightCdrRecord[]> => {
                const records: EightByEightCdrRecord[] = [];
                try {
                  const [actSnap, unassignedSnap] = await Promise.all([
                    db
                      .collectionGroup('activity')
                      .where('type', '==', 'Call')
                      .where('date', '>=', fromIso)
                      .where('date', '<=', toIso)
                      .orderBy('date', 'desc')
                      .limit(500)
                      .get(),
                    db
                      .collection('unassigned_calls')
                      .where('telephonyProvider', '==', '8x8')
                      .get(),
                  ]);

                  const mapDoc = (
                    d: Record<string, any>,
                    linked?: { id: string; type: 'companies' | 'leads' | 'franchisees' | 'operators' }
                  ): EightByEightCdrRecord | null => {
                    if (d.telephonyProvider !== '8x8') return null;
                    const callId = String(d.callId || '').trim();
                    if (!callId) return null;
                    const tsMs = d.date ? new Date(d.date).getTime() : NaN;
                    if (!isNaN(tsMs) && (tsMs < fromSeconds * 1000 || tsMs > toSeconds * 1000)) {
                      return null;
                    }
                    const isOutbound = String(d.direction || '').toLowerCase().includes('out');
                    return {
                      callId,
                      direction: isOutbound ? 'Outbound' : 'Inbound',
                      caller: isOutbound ? d.agentExtension : d.phoneNumber,
                      callerExtension: isOutbound ? d.agentExtension : undefined,
                      callee: isOutbound ? d.phoneNumber : d.agentExtension,
                      calleeExtension: isOutbound ? undefined : d.agentExtension,
                      startTime: d.date,
                      duration: Number(d.durationSeconds || 0),
                      recordingUrl: d.recordingUrl || undefined,
                      aaPath: d.aaPath || undefined,
                      ivrOption: d.ivrOption || undefined,
                      ivrDestinationName: d.ivrDestinationName || undefined,
                      ivrLabel: d.ivrLabel || undefined,
                      raw: {
                        ...d,
                        ...(linked
                          ? {
                              _isLinked: true,
                              _linkedEntity: {
                                id: linked.id,
                                type: linked.type,
                                name: d.matchedEntityName || undefined,
                              },
                            }
                          : {}),
                      },
                    };
                  };

                  const LINKABLE_COLS = new Set(['leads', 'companies', 'franchisees', 'operators']);
                  actSnap.docs.forEach((doc) => {
                    const parentDoc = doc.ref.parent.parent;
                    const parentCol = parentDoc?.parent.id;
                    const linked =
                      parentDoc && parentCol && LINKABLE_COLS.has(parentCol)
                        ? {
                            id: parentDoc.id,
                            type: parentCol as 'companies' | 'leads' | 'franchisees' | 'operators',
                          }
                        : undefined;
                    const mapped = mapDoc(doc.data() || {}, linked);
                    if (mapped) records.push(mapped);
                  });
                  unassignedSnap.docs.forEach((doc) => {
                    const mapped = mapDoc(doc.data() || {});
                    if (mapped) records.push(mapped);
                  });
                } catch (err) {
                  console.warn('[Unified Calls] Failed to load Firestore 8x8 calls:', err);
                }
                return records;
              })(),
            ]);

            const apiCdrs = enrich8x8CdrsWithCallLegs(apiCdrsRaw, callLegs);
            // Deduplicate any child call-record whose parentCallId is already present in call-records
            // (already merged into the parent record via enrich8x8CdrsWithCallLegs).
            const apiCallIds = new Set(apiCdrs.map((c) => c.callId));
            const childToParent = new Map<string, string>();
            for (const leg of callLegs) {
              if (leg.callId && leg.parentCallId && apiCallIds.has(String(leg.parentCallId))) {
                childToParent.set(String(leg.callId), String(leg.parentCallId));
              }
            }
            const dedupedApiCdrs = apiCdrs.filter((c) => !childToParent.has(c.callId));

            const byId = new Map<string, EightByEightCdrRecord>();
            for (const c of fsCalls) {
              if (!childToParent.has(c.callId)) byId.set(c.callId, c);
            }
            for (const c of dedupedApiCdrs) {
              const prev = byId.get(c.callId);
              byId.set(
                c.callId,
                prev
                  ? {
                      ...prev,
                      ...c,
                      recordingUrl: c.recordingUrl || prev.recordingUrl,
                      aaPath: c.aaPath || prev.aaPath,
                      ivrOption: c.ivrOption || prev.ivrOption,
                      ivrDestinationName: c.ivrDestinationName || prev.ivrDestinationName,
                      ivrLabel: c.ivrLabel || prev.ivrLabel,
                      raw: {
                        ...(prev.raw || {}),
                        ...(c.raw || {}),
                      },
                    }
                  : c
              );
            }
            const merged = Array.from(byId.values());

            // Hydrate missing recordingUrl for 8x8 calls from Cloud Storage v3 in one batch call
            const missingRecording = merged.filter((c) => !c.recordingUrl);
            if (missingRecording.length > 0 && eightByEightConfigured && settings.eightByEight?.apiSecret) {
              try {
                const { items, region } = await list8x8RecordingObjects({
                  pbxId: settings.eightByEight?.pbxId,
                  apiKey: eightByEightApiKey,
                  apiSecret: settings.eightByEight?.apiSecret,
                  storageRegion: settings.eightByEight?.storageRegion,
                  limit: 100,
                });
                if (items.length > 0) {
                  for (const c of missingRecording) {
                    const match = match8x8RecordingFromList(items, region, {
                      callId: c.callId,
                      startTime: c.startTime,
                      caller: c.caller,
                      callee: c.callee,
                    });
                    if (match?.objectId) {
                      c.recordingUrl = get8x8AudioProxyUrl(match.objectId, match.region);
                    }
                  }
                }
              } catch (recErr) {
                console.warn('[Unified Calls] Failed to hydrate 8x8 recordings from Cloud Storage:', recErr);
              }
            }

            eightByEightStatus.configured = eightByEightConfigured || merged.length > 0;
            eightByEightStatus.ok = !eightByEightStatus.error || merged.length > 0;
            eightByEightStatus.callCount = merged.length;
            return merged;
          } catch (err: any) {
            eightByEightStatus.error = err?.message || 'Failed to fetch 8x8 calls';
            return [];
          }
        })()
      : Promise.resolve([] as EightByEightCdrRecord[]),
  ]);

  const matchUser = buildUserMatcher(telephonyUsers);

  // 2. Register all known Phone Lines (AirCall + Dialpad)
  const lineRegistry = new Map<string, UnifiedPhoneLine>();
  const aircallNumMap = new Map<number, (typeof aircallResult.numbers)[number]>();

  for (const num of aircallResult.numbers) {
    aircallNumMap.set(num.id, num);
    const lineKey = `aircall:${num.id}`;
    const assignedName = resolveRepFromNumber(num.name, num.assignedUsers);
    const matched = matchUser({
      provider: 'aircall',
      providerUserId: num.assignedUsers?.[0]?.id ? String(num.assignedUsers[0].id) : undefined,
      email: num.assignedUsers?.[0]?.email,
      lineDigits: num.digits,
      name: assignedName,
    });

    lineRegistry.set(lineKey, {
      lineKey,
      provider: 'aircall',
      lineId: String(num.id),
      name: num.name || num.digits || `AirCall #${num.id}`,
      digits: num.digits || '',
      assignedUserName: matched?.displayName || assignedName,
      assignedUserId: matched?.uid,
      totalCalls: 0,
      inboundTotal: 0,
      inboundAnswered: 0,
      inboundMissed: 0,
      outboundTotal: 0,
      outboundConnected: 0,
      missedRate: 0,
      followupRate: 0,
      unaddressedMissed: 0,
      totalDurationSeconds: 0,
    });
  }

  const dpUserById = new Map<string, DialpadUser>();
  for (const du of dialpadResult.dpUsers) {
    dpUserById.set(String(du.id), du);
  }

  const dpNumberByDigits = new Map<string, DialpadNumber>();
  for (const dn of dialpadResult.dpNumbers) {
    const norm = normalizePhoneDigits(dn.number);
    if (norm) dpNumberByDigits.set(norm, dn);
    const lineKey = `dialpad:${norm || dn.id}`;
    const assignedDpUser = dn.assigned_to?.id ? dpUserById.get(String(dn.assigned_to.id)) : undefined;
    const matched = matchUser({
      provider: 'dialpad',
      providerUserId: dn.assigned_to?.id ? String(dn.assigned_to.id) : undefined,
      email: assignedDpUser?.email,
      lineDigits: dn.number,
      name: dn.assigned_to?.name || assignedDpUser?.display_name,
    });

    lineRegistry.set(lineKey, {
      lineKey,
      provider: 'dialpad',
      lineId: String(dn.id),
      name: dn.name || dn.formatted_number || dn.number || `DialPad #${dn.id}`,
      digits: dn.formatted_number || dn.number || '',
      assignedUserName:
        matched?.displayName ||
        dn.assigned_to?.name ||
        assignedDpUser?.display_name ||
        'DialPad Line',
      assignedUserId: matched?.uid,
      totalCalls: 0,
      inboundTotal: 0,
      inboundAnswered: 0,
      inboundMissed: 0,
      outboundTotal: 0,
      outboundConnected: 0,
      missedRate: 0,
      followupRate: 0,
      unaddressedMissed: 0,
      totalDurationSeconds: 0,
    });
  }

  // 3. Normalize all calls into intermediate raw unified items
  interface IntermediateCall {
    id: string;
    rawId: string;
    provider: CallProvider;
    direction: CallDirection;
    isMissed: boolean;
    startedAtTimestamp: number;
    startedAt: string;
    endedAt?: string;
    duration: number;
    callerOrRecipientNumber: string;
    lineKey: string;
    lineName: string;
    lineDigits: string;
    user?: TelephonyUserOption;
    userName: string;
    userEmail?: string;
    missedReason: string;
    isOutOfHours: boolean;
    status: string;
    recordingUrl?: string;
    summary?: string;
    transcript?: string;
    aiAgentName?: string;
    isVirtualAssistant?: boolean;
    ivrOption?: string;
    ivrLabel?: string;
    ivrDestinationName?: string;
    aaPath?: string;
    queueLineKey?: string;
    callSourceHint?: string;
    isShortHangup?: boolean;
    ringAttemptExtensions?: string[];
    isLinked?: boolean;
    linkedEntity?: {
      id: string;
      type: 'companies' | 'leads' | 'franchisees' | 'operators';
      name?: string;
    };
  }

  const allNormalized: IntermediateCall[] = [];
  const outboundByNormPhone = new Map<string, { timestamp: number; author: string; duration: number; connected: boolean; rawId: string }[]>();
  const inboundAnsweredByNormPhone = new Map<string, { timestamp: number; author: string; duration: number; rawId: string }[]>();

  // 3a. Normalize AirCall calls
  const rawAircallAll = [
    ...aircallResult.inboundCalls.map((c) => ({ ...c, _dir: 'inbound' as const })),
    ...aircallResult.outboundCalls.map((c) => ({ ...c, _dir: 'outbound' as const })),
  ];

  for (const call of rawAircallAll) {
    const dir: CallDirection = call.direction === 'outbound' ? 'outbound' : 'inbound';
    const numObj = call.number?.id ? aircallNumMap.get(call.number.id) : undefined;
    const lineKey = call.number?.id ? `aircall:${call.number.id}` : 'aircall:unknown';
    const lineName = call.number?.name || numObj?.name || 'AirCall Line';
    const lineDigits = call.number?.digits || numObj?.digits || '';

    if (!lineRegistry.has(lineKey)) {
      lineRegistry.set(lineKey, {
        lineKey,
        provider: 'aircall',
        lineId: String(call.number?.id || 'unknown'),
        name: lineName,
        digits: lineDigits,
        assignedUserName: resolveRepFromNumber(lineName, numObj?.assignedUsers),
        totalCalls: 0,
        inboundTotal: 0,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundTotal: 0,
        outboundConnected: 0,
        missedRate: 0,
        followupRate: 0,
        unaddressedMissed: 0,
        totalDurationSeconds: 0,
      });
    }

    const assignedUserFromNum = numObj?.assignedUsers?.[0];
    const matchedUser = matchUser({
      provider: 'aircall',
      providerUserId: call.user?.id ? String(call.user.id) : assignedUserFromNum?.id ? String(assignedUserFromNum.id) : undefined,
      email: call.user?.email || assignedUserFromNum?.email,
      lineDigits,
      name: call.user?.name || resolveRepFromNumber(lineName, numObj?.assignedUsers),
    });

    const userName =
      matchedUser?.displayName ||
      call.user?.name ||
      resolveRepFromNumber(lineName, numObj?.assignedUsers) ||
      'Unassigned';

    const startedSec = Number(call.started_at || 0);
    const durationSec = Math.max(0, Number(call.duration || 0));
    const isMissed =
      dir === 'inbound'
        ? call.status === 'missed' || !call.answered_at || Boolean(call.missed_call_reason)
        : durationSec === 0 && !call.answered_at;
    const isOOH = call.missed_call_reason === 'out_of_opening_hours' || isOutOfBusinessHours(startedSec);
    const externalNum = call.raw_digits || call.contact?.phone_number || 'Unknown';

    if (dir === 'outbound') {
      const norm = normalizePhoneDigits(externalNum);
      if (norm) {
        if (!outboundByNormPhone.has(norm)) outboundByNormPhone.set(norm, []);
        outboundByNormPhone.get(norm)!.push({
          timestamp: startedSec,
          author: userName,
          duration: durationSec,
          connected: !isMissed,
          rawId: String(call.id),
        });
      }
    }

    allNormalized.push({
      id: `aircall:${call.id}`,
      rawId: String(call.id),
      provider: 'aircall',
      direction: dir,
      isMissed,
      startedAtTimestamp: startedSec,
      startedAt: new Date(startedSec * 1000).toISOString(),
      endedAt: call.ended_at ? new Date(call.ended_at * 1000).toISOString() : undefined,
      duration: durationSec,
      callerOrRecipientNumber: externalNum,
      lineKey,
      lineName,
      lineDigits,
      user: matchedUser,
      userName,
      userEmail: matchedUser?.email || call.user?.email,
      missedReason: isMissed
        ? dir === 'inbound'
          ? formatMissedReason(call.missed_call_reason, isOOH)
          : 'No Answer'
        : dir === 'inbound'
        ? 'Answered'
        : 'Connected',
      isOutOfHours: isOOH,
      status: call.status || (isMissed ? 'missed' : 'done'),
      recordingUrl: call.recording || undefined,
    });
  }

  // 3b. Normalize DialPad calls
  for (const call of dialpadResult.dpCalls) {
    const rawId = String(call.call_id || call.id || '');
    if (!rawId) continue;

    const dir: CallDirection = String(call.direction || '').toLowerCase() === 'outbound' ? 'outbound' : 'inbound';
    const { timestampMs, dateStr } = parseDialpadTimestamp(call.date_started || call.started_at || call.created_at);
    const startedSec = Math.floor(timestampMs / 1000);

    let durationSec = 0;
    if (call.date_connected && call.date_ended) {
      const connMs = parseDialpadTimestamp(call.date_connected).timestampMs;
      const endMs = parseDialpadTimestamp(call.date_ended).timestampMs;
      if (endMs > connMs) durationSec = Math.round((endMs - connMs) / 1000);
    } else if (typeof call.duration === 'number' && call.duration > 0) {
      durationSec = call.duration > 36000 ? Math.round(call.duration / 1000) : Math.round(call.duration);
    }

    const stateLower = String(call.state || '').toLowerCase();
    const isMissed =
      stateLower === 'missed' ||
      stateLower === 'abandoned' ||
      (dir === 'inbound' && !call.date_connected && durationSec === 0) ||
      (dir === 'outbound' && durationSec === 0 && !call.date_connected);

    const isOOH = isOutOfBusinessHours(startedSec);
    const externalNum =
      call.external_number ||
      (dir === 'inbound' ? call.from_number : call.to_number) ||
      call.contact?.phone ||
      'Unknown';

    const internalNum = call.internal_number || call.target?.phone_number || '';
    const normInternal = normalizePhoneDigits(internalNum);
    const dpNum = normInternal ? dpNumberByDigits.get(normInternal) : undefined;
    const lineKey = `dialpad:${normInternal || dpNum?.id || call.target?.id || 'unknown'}`;
    const lineName = dpNum?.name || dpNum?.formatted_number || internalNum || call.target?.name || 'DialPad Line';
    const lineDigits = dpNum?.formatted_number || internalNum || '';

    const targetDpUser = call.target?.id ? dpUserById.get(String(call.target.id)) : undefined;
    const matchedUser = matchUser({
      provider: 'dialpad',
      providerUserId: call.target?.id ? String(call.target.id) : undefined,
      email: call.target?.email || targetDpUser?.email,
      lineDigits: internalNum,
      name: call.target?.name || targetDpUser?.display_name,
    });

    if (!lineRegistry.has(lineKey)) {
      lineRegistry.set(lineKey, {
        lineKey,
        provider: 'dialpad',
        lineId: String(dpNum?.id || call.target?.id || 'unknown'),
        name: lineName,
        digits: lineDigits,
        assignedUserName: matchedUser?.displayName || call.target?.name || 'DialPad Line',
        assignedUserId: matchedUser?.uid,
        totalCalls: 0,
        inboundTotal: 0,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundTotal: 0,
        outboundConnected: 0,
        missedRate: 0,
        followupRate: 0,
        unaddressedMissed: 0,
        totalDurationSeconds: 0,
      });
    }

    const userName = matchedUser?.displayName || call.target?.name || targetDpUser?.display_name || 'Unassigned';

    if (dir === 'outbound') {
      const norm = normalizePhoneDigits(externalNum);
      if (norm) {
        if (!outboundByNormPhone.has(norm)) outboundByNormPhone.set(norm, []);
        outboundByNormPhone.get(norm)!.push({
          timestamp: startedSec,
          author: userName,
          duration: durationSec,
          connected: !isMissed,
          rawId,
        });
      }
    }

    allNormalized.push({
      id: `dialpad:${rawId}`,
      rawId,
      provider: 'dialpad',
      direction: dir,
      isMissed,
      startedAtTimestamp: startedSec,
      startedAt: dateStr,
      endedAt: call.date_ended ? parseDialpadTimestamp(call.date_ended).dateStr : undefined,
      duration: durationSec,
      callerOrRecipientNumber: externalNum,
      lineKey,
      lineName,
      lineDigits,
      user: matchedUser,
      userName,
      userEmail: matchedUser?.email || call.target?.email || targetDpUser?.email,
      missedReason: isMissed
        ? isOOH
          ? 'Out of Opening Hours'
          : stateLower === 'missed'
          ? 'Missed Call'
          : 'Unanswered'
        : dir === 'inbound'
        ? 'Answered'
        : 'Connected',
      isOutOfHours: isOOH,
      status: call.state || (isMissed ? 'missed' : 'connected'),
      recordingUrl: call.recording_url || undefined,
    });
  }

  // 3c. Normalize Telcode calls
  const tcNumberByDigits = new Map<string, TelcodeNumber>();
  for (const num of telcodeResult.tcNumbers) {
    const norm = normalizePhoneDigits(num.number);
    if (norm) tcNumberByDigits.set(norm, num);
  }
  const tcUserById = new Map<string, TelcodeUser>();
  for (const u of telcodeResult.tcUsers) {
    if (u.id) tcUserById.set(String(u.id), u);
  }

  for (const call of telcodeResult.tcCalls) {
    const rawId = String(call.call_id || call.id || '');
    if (!rawId) continue;

    const dir: CallDirection = String(call.direction || '').toLowerCase().includes('out') ? 'outbound' : 'inbound';
    const startedMs = call.started_at ? new Date(call.started_at).getTime() : Date.now();
    const startedSec = Math.floor((isNaN(startedMs) ? Date.now() : startedMs) / 1000);
    const durationSec = Math.round(Number(call.duration_seconds ?? call.duration ?? 0) || 0);
    const stateLower = String(call.status || call.disposition || '').toLowerCase();
    const isMissed =
      stateLower === 'missed' ||
      stateLower === 'abandoned' ||
      stateLower === 'no_answer' ||
      (dir === 'inbound' && durationSec === 0);

    const isOOH = isOutOfBusinessHours(startedSec);
    const externalNum =
      (dir === 'inbound' ? (call.from || call.caller_number) : (call.to || call.callee_number)) || 'Unknown';
    const internalNum =
      call.agent_number || (dir === 'inbound' ? (call.to || call.callee_number) : (call.from || call.caller_number)) || '';
    const normInternal = normalizePhoneDigits(internalNum);
    const tcNum = normInternal ? tcNumberByDigits.get(normInternal) : undefined;
    const lineKey = `telcode:${normInternal || tcNum?.id || call.agent_id || 'unknown'}`;
    const lineName = tcNum?.name || internalNum || call.agent_name || 'Telcode Line';
    const lineDigits = tcNum?.number || internalNum || '';

    const tcUser = call.agent_id ? tcUserById.get(String(call.agent_id)) : undefined;
    const matchedUser = matchUser({
      provider: 'telcode',
      providerUserId: call.agent_id ? String(call.agent_id) : undefined,
      email: call.agent_email || tcUser?.email,
      lineDigits: internalNum,
      name: call.agent_name || tcUser?.name,
    });

    if (!lineRegistry.has(lineKey)) {
      lineRegistry.set(lineKey, {
        lineKey,
        provider: 'telcode',
        lineId: String(tcNum?.id || call.agent_id || 'unknown'),
        name: lineName,
        digits: lineDigits,
        assignedUserName: matchedUser?.displayName || call.agent_name || 'Telcode Line',
        assignedUserId: matchedUser?.uid,
        totalCalls: 0,
        inboundTotal: 0,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundTotal: 0,
        outboundConnected: 0,
        missedRate: 0,
        followupRate: 0,
        unaddressedMissed: 0,
        totalDurationSeconds: 0,
      });
    }

    const userName = matchedUser?.displayName || call.agent_name || tcUser?.name || 'Unassigned';

    if (dir === 'outbound') {
      const norm = normalizePhoneDigits(externalNum);
      if (norm) {
        if (!outboundByNormPhone.has(norm)) outboundByNormPhone.set(norm, []);
        outboundByNormPhone.get(norm)!.push({
          timestamp: startedSec,
          author: userName,
          duration: durationSec,
          connected: !isMissed,
          rawId,
        });
      }
    }

    const anyCall = call as TelcodeCallRecord & { aiAgentName?: string; aiDetails?: Record<string, any> };
    const aiAgentName = anyCall.aiAgentName || undefined;
    const isVA = Boolean(
      aiAgentName ||
        anyCall.aiDetails?.call_reason ||
        anyCall.aiDetails?.message_team ||
        anyCall.aiDetails?.priority
    );
    const transcriptStr =
      typeof call.transcript === 'string'
        ? call.transcript
        : Array.isArray(call.transcript)
        ? call.transcript
            .map((u: any) => `${u?.speaker || 'Speaker'}: ${u?.text || u?.content || ''}`)
            .join('\n')
        : undefined;

    allNormalized.push({
      id: `telcode:${rawId}`,
      rawId,
      provider: 'telcode',
      direction: dir,
      isMissed,
      startedAtTimestamp: startedSec,
      startedAt: new Date(startedSec * 1000).toISOString(),
      endedAt: call.ended_at ? new Date(call.ended_at).toISOString() : undefined,
      duration: durationSec,
      callerOrRecipientNumber: externalNum,
      lineKey,
      lineName,
      lineDigits,
      user: matchedUser,
      userName,
      userEmail: matchedUser?.email || call.agent_email || tcUser?.email,
      missedReason: isMissed
        ? isOOH
          ? 'Out of Opening Hours'
          : stateLower === 'missed'
          ? 'Missed Call'
          : 'Unanswered'
        : dir === 'inbound'
        ? 'Answered'
        : 'Connected',
      isOutOfHours: isOOH,
      status: call.status || (isMissed ? 'missed' : 'connected'),
      recordingUrl: call.recording_url || undefined,
      summary: call.summary || undefined,
      transcript: transcriptStr || undefined,
      aiAgentName,
      isVirtualAssistant: isVA,
    });
  }

  // 3d. Normalize 8x8 Work calls
  let eightByEightLineCount = 0;
  for (const cdr of eightByEightResult) {
    const rawId = String(cdr.callId || '').trim();
    if (!rawId) continue;

    // Exclude internal-to-internal dials (e.g. Ext 6966 -> Ext 614) from external inbound/outbound reporting
    const rawDirLower = String(cdr.direction || '').toLowerCase();
    const callerTrimmed = String(cdr.caller || '').trim();
    const calleeTrimmed = String(cdr.callee || '').trim();
    const isInternalCall =
      Boolean(cdr.isInternal) ||
      rawDirLower.includes('internal') ||
      (/^\d{2,6}$/.test(callerTrimmed) && /^\d{2,6}$/.test(calleeTrimmed));
    if (isInternalCall) continue;

    const dir: CallDirection = rawDirLower.includes('out') ? 'outbound' : 'inbound';
    const startedMs = cdr.startTime ? new Date(cdr.startTime).getTime() : Date.now();
    const startedSec = Math.floor((isNaN(startedMs) ? Date.now() : startedMs) / 1000);
    const durationSec = Math.round(
      Number(
        (typeof cdr.talkTime === 'number' && cdr.talkTime > 0 ? cdr.talkTime : undefined) ??
          cdr.duration ??
          cdr.talkTime ??
          0
      ) || 0
    );
    const totalCallSpanSec = Math.round(Number(cdr.callTime ?? cdr.duration ?? cdr.talkTime ?? 0) || 0);
    const stateLower = String(cdr.disposition || cdr.raw?.status || '').toLowerCase();
    const isMissed =
      stateLower === 'missed' ||
      stateLower === 'abandoned' ||
      stateLower === 'no_answer' ||
      stateLower === 'noanswer' ||
      stateLower === 'busy' ||
      stateLower === 'failed' ||
      stateLower === 'canceled' ||
      stateLower === 'cancelled' ||
      durationSec <= 0;
    const isShortHangup = Boolean(dir === 'inbound' && isMissed && totalCallSpanSec <= 2);

    const isOOH = isOutOfBusinessHours(startedSec);
    const externalNum = (dir === 'inbound' ? cdr.caller : cdr.callee) || 'Unknown';
    const rawExt = (dir === 'outbound' ? cdr.callerExtension : cdr.calleeExtension) || '';
    const choseIvrOptionOn4000 =
      dir === 'inbound' &&
      rawExt === '4000' &&
      Boolean(cdr.ivrOption) &&
      !String(cdr.ivrLabel || '').endsWith('No Option');
    const resolved4000Ext =
      (cdr.answeredByExtension && cdr.answeredByExtension !== '4000' ? cdr.answeredByExtension : undefined) ||
      (cdr.ivrDestinationExt && cdr.ivrDestinationExt !== '4000' ? cdr.ivrDestinationExt : undefined);
    const ext =
      dir === 'inbound' && rawExt === '4000'
        ? resolved4000Ext || (choseIvrOptionOn4000 ? `ivr:${cdr.ivrOption}` : rawExt)
        : rawExt;
    const queueExt =
      dir === 'inbound'
        ? (cdr.ivrDestinationExt && cdr.ivrDestinationExt !== '4000'
            ? cdr.ivrDestinationExt
            : choseIvrOptionOn4000
              ? `ivr:${cdr.ivrOption}`
              : undefined)
        : undefined;
    const queueLineKey = queueExt ? `8x8:${queueExt}` : undefined;
    const lineKey = `8x8:${ext || 'pbx'}`;
    const lineName = ext
      ? ext === '4000'
        ? '8×8 Ext 4000 (Main AA)'
        : ext.startsWith('ivr:')
          ? `8×8 IVR (${cdr.ivrLabel || cdr.ivrDestinationName || cdr.ivrOption})`
          : cdr.ivrDestinationExt === ext && cdr.ivrDestinationName
            ? `8×8 Ext ${ext} (${cdr.ivrDestinationName})`
            : `8×8 Ext ${ext}`
      : '8×8 Work';
    const matchedUser = matchUser({
      provider: '8x8',
      providerUserId: ext || undefined,
      lineDigits: ext || undefined,
      email: cdr.raw?.agentEmail || undefined,
      name: cdr.raw?.agentName || undefined,
    });

    if (queueLineKey && !lineRegistry.has(queueLineKey)) {
      const qExt = queueExt!;
      const qName = qExt.startsWith('ivr:')
        ? `8×8 IVR (${cdr.ivrLabel || cdr.ivrDestinationName || cdr.ivrOption})`
        : cdr.ivrDestinationExt === qExt && cdr.ivrDestinationName
          ? `8×8 Ext ${qExt} (${cdr.ivrDestinationName})`
          : `8×8 Ext ${qExt}`;
      lineRegistry.set(queueLineKey, {
        lineKey: queueLineKey,
        provider: '8x8',
        lineId: qExt,
        name: qName,
        digits: qExt,
        assignedUserName: cdr.ivrDestinationName || cdr.ivrLabel || `Ext ${qExt}`,
        assignedUserId: undefined,
        totalCalls: 0,
        inboundTotal: 0,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundTotal: 0,
        outboundConnected: 0,
        missedRate: 0,
        followupRate: 100,
        unaddressedMissed: 0,
        totalDurationSeconds: 0,
      });
    }

    if (!lineRegistry.has(lineKey)) {
      eightByEightLineCount++;
      lineRegistry.set(lineKey, {
        lineKey,
        provider: '8x8',
        lineId: ext || 'pbx',
        name: lineName,
        digits: matchedUser?.eightByEightPhoneNumber || ext || '',
        assignedUserName:
          matchedUser?.displayName ||
          (ext.startsWith('ivr:')
            ? cdr.ivrDestinationName || cdr.ivrLabel || cdr.ivrOption || 'IVR Queue'
            : ext
              ? `Ext ${ext}`
              : '8x8 Work'),
        assignedUserId: matchedUser?.uid,
        totalCalls: 0,
        inboundTotal: 0,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundTotal: 0,
        outboundConnected: 0,
        missedRate: 0,
        followupRate: 0,
        unaddressedMissed: 0,
        totalDurationSeconds: 0,
      });
    }

    const userName =
      matchedUser?.displayName ||
      (ext.startsWith('ivr:')
        ? cdr.ivrDestinationName || cdr.ivrLabel || cdr.ivrOption || 'IVR Queue'
        : ext
          ? `Ext ${ext}`
          : 'Unassigned');

    if (dir === 'outbound') {
      const norm = normalizePhoneDigits(externalNum);
      if (norm) {
        if (!outboundByNormPhone.has(norm)) outboundByNormPhone.set(norm, []);
        outboundByNormPhone.get(norm)!.push({
          timestamp: startedSec,
          author: userName,
          duration: durationSec,
          connected: !isMissed,
          rawId,
        });
      }
    } else if (!isMissed && durationSec > 0) {
      const norm = normalizePhoneDigits(externalNum);
      if (norm) {
        if (!inboundAnsweredByNormPhone.has(norm)) inboundAnsweredByNormPhone.set(norm, []);
        inboundAnsweredByNormPhone.get(norm)!.push({
          timestamp: startedSec,
          author: userName,
          duration: durationSec,
          rawId,
        });
      }
    }

    allNormalized.push({
      id: `8x8:${rawId}`,
      rawId,
      provider: '8x8',
      direction: dir,
      isMissed,
      isShortHangup,
      ringAttemptExtensions: cdr.ringAttemptExtensions,
      startedAtTimestamp: startedSec,
      startedAt: new Date(startedSec * 1000).toISOString(),
      endedAt: cdr.endTime || undefined,
      duration: durationSec,
      callerOrRecipientNumber: externalNum,
      lineKey,
      lineName,
      lineDigits: matchedUser?.eightByEightPhoneNumber || ext || '',
      user: matchedUser,
      userName,
      userEmail: matchedUser?.email,
      missedReason: isMissed
        ? isShortHangup
          ? 'Short Hang-up (≤2s)'
          : isOOH
          ? 'Out of Opening Hours'
          : stateLower === 'missed'
          ? 'Missed Call'
          : 'Unanswered'
        : dir === 'inbound'
        ? 'Answered'
        : 'Connected',
      isOutOfHours: isOOH,
      status: cdr.disposition || (isMissed ? 'missed' : 'connected'),
      recordingUrl: cdr.recordingUrl || undefined,
      summary: cdr.raw?.transcriptSummary || undefined,
      transcript: cdr.transcriptText || undefined,
      ...(cdr.ivrOption || (dir === 'inbound' && ext === '4000' && !cdr.ivrLabel)
        ? { ivrOption: cdr.ivrOption || 'No Option Chosen' }
        : {}),
      ...(cdr.ivrLabel || (dir === 'inbound' && ext === '4000')
        ? { ivrLabel: cdr.ivrLabel || 'Main AA · No Option' }
        : {}),
      ...(cdr.ivrDestinationName ? { ivrDestinationName: cdr.ivrDestinationName } : {}),
      ...(cdr.aaPath ? { aaPath: cdr.aaPath } : {}),
      ...(queueLineKey ? { queueLineKey } : {}),
      ...(cdr.raw?._isLinked ? { isLinked: true } : {}),
      ...(cdr.raw?._linkedEntity ? { linkedEntity: cdr.raw._linkedEntity } : {}),
      ...(cdr.raw
        ? {
            callSourceHint: cdr.raw.ticketId
              ? 'Ticketing Page'
              : cdr.raw.csRequestId
                ? 'CS Requests'
                : cdr.raw.enquiryId
                  ? 'Accounts Enquiries'
                  : cdr.raw.callTargetType === 'franchisee' ||
                      cdr.raw.entityCollection === 'franchisees' ||
                      cdr.raw.contactType === 'operator'
                    ? 'Franchisee / Operator'
                    : cdr.raw.entityCollection === 'companies'
                      ? 'Company Profile'
                      : cdr.raw.entityCollection === 'leads'
                        ? 'Lead Profile'
                        : undefined,
          }
        : {}),
    });
  }
  eightByEightStatus.lineCount = eightByEightLineCount;

  // Sort newest first
  allNormalized.sort((a, b) => b.startedAtTimestamp - a.startedAtTimestamp);

  // 4. Filter by Direction, Phone Line, and User (if requested at API level)
  const lineKeySet = lineKeys && lineKeys.length > 0 ? new Set(lineKeys) : null;
  const userIdSet = userIds && userIds.length > 0 ? new Set(userIds) : null;

  const filteredNormalized = allNormalized.filter((c) => {
    if (direction !== 'all' && c.direction !== direction) return false;
    if (
      lineKeySet &&
      !lineKeySet.has(c.lineKey) &&
      (!c.queueLineKey || !lineKeySet.has(c.queueLineKey))
    ) {
      return false;
    }
    if (userIdSet && (!c.user?.uid || !userIdSet.has(c.user.uid))) return false;
    return true;
  });

  // 5. Batch resolve CRM Leads, Partners, and Manual Resolutions
  const uniqueExternalNumbers = filteredNormalized.map((c) => c.callerOrRecipientNumber).filter(Boolean);
  const missedRawIds = filteredNormalized.filter((c) => c.isMissed && c.direction === 'inbound').map((c) => c.rawId);

  const [leadMatchMap, partnerByPhone, resolutionsMap] = await Promise.all([
    batchResolveLeadProfiles(uniqueExternalNumbers),
    batchResolvePartnerProfiles(),
    batchFetchManualResolutions(missedRawIds),
  ]);

  // 6. Initialize Per-User Breakdown for ALL users with AirCall or DialPad accounts
  const userStatsMap = new Map<string, UserCallMetric>();
  for (const u of telephonyUsers) {
    userStatsMap.set(u.uid, {
      uid: u.uid,
      displayName: u.displayName,
      email: u.email,
      role: u.role,
      providers: u.providers,
      aircallPhoneNumber: u.aircallPhoneNumber,
      dialpadPhoneNumber: u.dialpadPhoneNumber,
      telcodePhoneNumber: u.telcodePhoneNumber,
      totalCalls: 0,
      inboundTotal: 0,
      inboundAnswered: 0,
      inboundMissed: 0,
      outboundTotal: 0,
      outboundConnected: 0,
      outboundUnanswered: 0,
      totalDurationSeconds: 0,
      avgDurationSeconds: 0,
      answerRate: 0,
      unaddressedMissed: 0,
      ringAttempts: 0,
      missedRingAttempts: 0,
    });
  }

  const reasonsCount: Record<string, number> = {};
  const hourlyStats = Array.from({ length: 24 }, () => ({
    totalCalls: 0,
    inboundAnswered: 0,
    inboundMissed: 0,
    outboundCount: 0,
  }));
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayStats: Record<string, { totalCalls: number; inboundCount: number; outboundCount: number; missedCount: number }> = {
    Mon: { totalCalls: 0, inboundCount: 0, outboundCount: 0, missedCount: 0 },
    Tue: { totalCalls: 0, inboundCount: 0, outboundCount: 0, missedCount: 0 },
    Wed: { totalCalls: 0, inboundCount: 0, outboundCount: 0, missedCount: 0 },
    Thu: { totalCalls: 0, inboundCount: 0, outboundCount: 0, missedCount: 0 },
    Fri: { totalCalls: 0, inboundCount: 0, outboundCount: 0, missedCount: 0 },
    Sat: { totalCalls: 0, inboundCount: 0, outboundCount: 0, missedCount: 0 },
    Sun: { totalCalls: 0, inboundCount: 0, outboundCount: 0, missedCount: 0 },
  };

  let totalInbound = 0;
  let totalOutbound = 0;
  let inboundAnswered = 0;
  let inboundMissed = 0;
  let outboundConnected = 0;
  let outboundUnanswered = 0;
  let inHoursMissed = 0;
  let outOfHoursMissed = 0;
  let unreturnedCount = 0;
  let resolvedCount = 0;
  let totalDurationSeconds = 0;
  let totalResponseTimeMinutes = 0;
  let responseTimeCount = 0;
  let matchedLeadsCount = 0;

  // Track line follow-ups and queue-level totals (including calls answered by individual reps)
  const lineFollowedUp = new Map<string, number>();
  const queueStatsMap = new Map<
    string,
    {
      totalCalls: number;
      inboundTotal: number;
      inboundAnswered: number;
      inboundMissed: number;
      outboundTotal: number;
      outboundConnected: number;
      outboundConnectRate: number; // not used here, kept minimal
      totalDurationSeconds: number;
      unaddressedMissed: number;
      answeredByUsers: Map<string, { uid?: string; name: string; count: number }>;
    }
  >();

  const userByTelcodeExt = new Map<string, TelephonyUserOption>();
  const userByTelcodePhoneDigits = new Map<string, TelephonyUserOption>();
  for (const u of telephonyUsers) {
    if (u.telcodeUserId) {
      userByTelcodeExt.set(u.telcodeUserId.trim(), u);
    }
    const normTc = normalizePhoneDigits(u.telcodePhoneNumber);
    if (normTc) {
      userByTelcodePhoneDigits.set(normTc, u);
    }
  }

  const enrichedCalls: UnifiedCallRecord[] = filteredNormalized.map((call) => {
    const rawExternal = (call.callerOrRecipientNumber || '').trim();
    const normExt = normalizePhoneDigits(rawExternal);
    const matchedLead = leadMatchMap.get(call.callerOrRecipientNumber) || null;
    const partnerMatches = normExt ? partnerByPhone.get(normExt) || [] : [];
    const matchedPartner = partnerMatches[0] || null;

    const matchedEntities: NonNullable<UnifiedCallRecord['matchedEntities']> = [];
    const seenEntities = new Set<string>();
    const addEntity = (entity: NonNullable<UnifiedCallRecord['matchedEntities']>[number]) => {
      const key = `${entity.type}:${entity.id}`;
      if (!seenEntities.has(key)) {
        seenEntities.add(key);
        matchedEntities.push(entity);
      }
    };

    if (matchedLead) {
      addEntity({
        id: matchedLead.id,
        type: matchedLead.type === 'companies' ? 'companies' : 'leads',
        name: matchedLead.companyName,
        subtitle: matchedLead.status,
        href: matchedLead.leadUrl,
      });
    }
    for (const p of partnerMatches) {
      addEntity({
        id: p.id,
        type: p.kind === 'franchisee' ? 'franchisees' : 'operators',
        name: p.name,
        subtitle: p.franchiseeName || (p.kind === 'franchisee' ? 'Franchisee' : 'Operator'),
        href: p.url,
      });
    }

    const digitsOnly = rawExternal.replace(/\D/g, '');
    const extUser =
      (digitsOnly && digitsOnly.length <= 6 ? userByTelcodeExt.get(digitsOnly) : undefined) ||
      (normExt ? userByTelcodePhoneDigits.get(normExt) : undefined);
    if (extUser) {
      addEntity({
        id: extUser.uid,
        type: 'users',
        name: extUser.displayName,
        subtitle: extUser.telcodeUserId ? `Ext ${extUser.telcodeUserId}` : 'Telcode User',
        href: '/admin/settings/telephony',
      });
    }

    if (matchedLead || matchedPartner || extUser) matchedLeadsCount++;

    totalDurationSeconds += call.duration;

    // Follow-up resolution for missed inbound calls
    let followup: ActivityFollowupInfo = {
      status: call.isMissed && call.direction === 'inbound' && !call.isShortHangup ? 'unreturned' : 'not_applicable',
      label:
        call.direction === 'inbound'
          ? call.isMissed
            ? call.isShortHangup
              ? 'Short Hang-up (≤2s)'
              : 'Action Needed'
            : 'Call Answered'
          : call.isMissed
          ? 'Unanswered Outbound'
          : 'Connected',
      actionType: 'none',
    };
    let hasCallback = false;
    let callbackDetails: UnifiedCallRecord['callbackDetails'] = undefined;

    if (call.direction === 'inbound' && call.isMissed) {
      inboundMissed++;
      if (call.isOutOfHours) outOfHoursMissed++;
      else inHoursMissed++;

      reasonsCount[call.missedReason] = (reasonsCount[call.missedReason] || 0) + 1;

      if (call.isShortHangup) {
        // 1-2s hang-ups do not require action and are excluded from unreturnedCount
      } else {
        const manualRes = resolutionsMap.get(call.rawId);
        if (manualRes) {
        const resLabels: Record<string, string> = {
          callback_manual: 'Outbound Callback Made',
          left_voicemail: 'Left Voicemail',
          emailed: 'Contacted via Email',
          spam_wrong_number: 'Marked Spam / Wrong Number',
          handled_external: 'Handled Externally',
          other: 'Resolved',
        };
        const label = resLabels[manualRes.resolutionType] || 'Resolved Manually';
        const resTimeMs = manualRes.resolvedAt ? new Date(manualRes.resolvedAt).getTime() : 0;
        const diffMin =
          resTimeMs > call.startedAtTimestamp * 1000
            ? Math.round((resTimeMs - call.startedAtTimestamp * 1000) / 60000)
            : undefined;

        followup = {
          status: 'resolved_manually',
          label,
          actionType: 'manual',
          performedAt: manualRes.resolvedAt,
          performedAtTimestamp: resTimeMs ? Math.floor(resTimeMs / 1000) : undefined,
          author: manualRes.authorName || 'Staff Member',
          notes: manualRes.notes || undefined,
          responseTimeMinutes: diffMin,
          resolutionType: manualRes.resolutionType,
        };
        hasCallback = true;
        callbackDetails = {
          date: manualRes.resolvedAt || new Date().toISOString(),
          author: manualRes.authorName || 'Staff Member',
          notes: manualRes.notes || label,
        };
        resolvedCount++;
        if (diffMin !== undefined && diffMin >= 0) {
          totalResponseTimeMinutes += diffMin;
          responseTimeCount++;
        }
        } else {
          const matchingOutbounds = (normExt ? outboundByNormPhone.get(normExt) : undefined) || [];
          const subsequentOutbound = matchingOutbounds
            .filter((out) => out.timestamp > call.startedAtTimestamp && out.rawId !== call.rawId)
            .sort((a, b) => a.timestamp - b.timestamp)[0];

          const matchingInboundAnswered = (normExt ? inboundAnsweredByNormPhone.get(normExt) : undefined) || [];
          const subsequentInbound = matchingInboundAnswered
            .filter((inc) => inc.timestamp > call.startedAtTimestamp && inc.rawId !== call.rawId)
            .sort((a, b) => a.timestamp - b.timestamp)[0];

          if (subsequentOutbound && (!subsequentInbound || subsequentOutbound.timestamp <= subsequentInbound.timestamp)) {
            const diffMin = Math.max(0, Math.round((subsequentOutbound.timestamp - call.startedAtTimestamp) / 60));
            followup = {
              status: subsequentOutbound.connected ? 'callback_connected' : 'callback_attempted',
              label: subsequentOutbound.connected
                ? `Callback Connected (${Math.floor(subsequentOutbound.duration / 60)}m ${subsequentOutbound.duration % 60}s)`
                : 'Callback Attempted (No Answer)',
              actionType: 'call',
              performedAt: new Date(subsequentOutbound.timestamp * 1000).toISOString(),
              performedAtTimestamp: subsequentOutbound.timestamp,
              author: subsequentOutbound.author,
              duration: subsequentOutbound.duration,
              responseTimeMinutes: diffMin,
            };
            hasCallback = true;
            callbackDetails = {
              date: new Date(subsequentOutbound.timestamp * 1000).toISOString(),
              author: subsequentOutbound.author,
              duration: subsequentOutbound.duration,
            };
            resolvedCount++;
            totalResponseTimeMinutes += diffMin;
            responseTimeCount++;
          } else if (subsequentInbound) {
            const diffMin = Math.max(0, Math.round((subsequentInbound.timestamp - call.startedAtTimestamp) / 60));
            followup = {
              status: 'callback_connected',
              label: `Caller Reconnected (${Math.floor(subsequentInbound.duration / 60)}m ${subsequentInbound.duration % 60}s)`,
              actionType: 'call',
              performedAt: new Date(subsequentInbound.timestamp * 1000).toISOString(),
              performedAtTimestamp: subsequentInbound.timestamp,
              author: subsequentInbound.author,
              duration: subsequentInbound.duration,
              responseTimeMinutes: diffMin,
            };
            hasCallback = true;
            callbackDetails = {
              date: new Date(subsequentInbound.timestamp * 1000).toISOString(),
              author: subsequentInbound.author,
              duration: subsequentInbound.duration,
            };
            resolvedCount++;
            totalResponseTimeMinutes += diffMin;
            responseTimeCount++;
          } else {
            unreturnedCount++;
          }
        }
      }
    }

    // Counters
    if (call.direction === 'inbound') {
      totalInbound++;
      if (!call.isMissed) inboundAnswered++;
    } else {
      totalOutbound++;
      if (call.isMissed) outboundUnanswered++;
      else outboundConnected++;
    }

    // Update Line Stats
    const lineStat = lineRegistry.get(call.lineKey);
    if (lineStat) {
      lineStat.totalCalls++;
      lineStat.totalDurationSeconds += call.duration;
      if (call.direction === 'inbound') {
        lineStat.inboundTotal++;
        if (call.isMissed) {
          lineStat.inboundMissed++;
          if (followup.status === 'unreturned') lineStat.unaddressedMissed++;
          else lineFollowedUp.set(call.lineKey, (lineFollowedUp.get(call.lineKey) || 0) + 1);
        } else {
          lineStat.inboundAnswered++;
        }
      } else {
        lineStat.outboundTotal++;
        if (!call.isMissed) lineStat.outboundConnected++;
      }
    }

    // Update Queue-level Stats (tracks full IVR queue volume even when answered by a rep's personal ext)
    if (call.queueLineKey) {
      const qStat = queueStatsMap.get(call.queueLineKey) || {
        totalCalls: 0,
        inboundTotal: 0,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundTotal: 0,
        outboundConnected: 0,
        outboundConnectRate: 0,
        totalDurationSeconds: 0,
        unaddressedMissed: 0,
        answeredByUsers: new Map<string, { uid?: string; name: string; count: number }>(),
      };
      qStat.totalCalls++;
      qStat.totalDurationSeconds += call.duration;
      if (call.direction === 'inbound') {
        qStat.inboundTotal++;
        if (call.isMissed) {
          qStat.inboundMissed++;
          if (followup.status === 'unreturned') qStat.unaddressedMissed++;
        } else {
          qStat.inboundAnswered++;
          const ansKey = call.user?.uid || call.userName || 'Unknown';
          const ansName = call.user?.displayName || call.userName || 'Unknown';
          const prevAns = qStat.answeredByUsers.get(ansKey) || {
            uid: call.user?.uid,
            name: ansName,
            count: 0,
          };
          prevAns.count++;
          qStat.answeredByUsers.set(ansKey, prevAns);
        }
      } else {
        qStat.outboundTotal++;
        if (!call.isMissed) qStat.outboundConnected++;
      }
      queueStatsMap.set(call.queueLineKey, qStat);
    }

    // Update Per-User Stats
    if (call.user?.uid && userStatsMap.has(call.user.uid)) {
      const us = userStatsMap.get(call.user.uid)!;
      us.totalCalls++;
      us.totalDurationSeconds += call.duration;
      if (call.direction === 'inbound') {
        us.inboundTotal++;
        if (call.isMissed) {
          us.inboundMissed++;
          if (followup.status === 'unreturned') us.unaddressedMissed++;
        } else {
          us.inboundAnswered++;
        }
      } else {
        us.outboundTotal++;
        if (call.isMissed) us.outboundUnanswered++;
        else us.outboundConnected++;
      }
    }

    // Track ring attempts for queue members (including unanswered ring legs)
    if (call.ringAttemptExtensions && call.ringAttemptExtensions.length > 0) {
      for (const ringExt of call.ringAttemptExtensions) {
        const ringUser = matchUser({
          provider: '8x8',
          providerUserId: ringExt,
          lineDigits: ringExt,
        });
        if (ringUser?.uid && userStatsMap.has(ringUser.uid)) {
          const us = userStatsMap.get(ringUser.uid)!;
          us.ringAttempts = (us.ringAttempts || 0) + 1;
          if (call.isMissed) {
            us.missedRingAttempts = (us.missedRingAttempts || 0) + 1;
          }
        }
      }
    }

    // Hourly & Day-of-Week Stats (Australia/Sydney)
    try {
      const d = new Date(call.startedAtTimestamp * 1000);
      const sydneyDate = new Date(d.toLocaleString('en-US', { timeZone: 'Australia/Sydney' }));
      const h = sydneyDate.getHours();
      if (h >= 0 && h < 24) {
        hourlyStats[h].totalCalls++;
        if (call.direction === 'inbound') {
          if (call.isMissed) hourlyStats[h].inboundMissed++;
          else hourlyStats[h].inboundAnswered++;
        } else {
          hourlyStats[h].outboundCount++;
        }
      }
      const dName = dayNames[sydneyDate.getDay()];
      if (dName && dayStats[dName]) {
        dayStats[dName].totalCalls++;
        if (call.direction === 'inbound') {
          dayStats[dName].inboundCount++;
          if (call.isMissed) dayStats[dName].missedCount++;
        } else {
          dayStats[dName].outboundCount++;
        }
      }
    } catch {
      // ignore timezone parse error
    }

    return {
      id: call.id,
      rawId: call.rawId,
      provider: call.provider,
      direction: call.direction,
      callType: call.isMissed ? 'missed' : 'answered',
      startedAt: call.startedAt,
      startedAtTimestamp: call.startedAtTimestamp,
      endedAt: call.endedAt,
      duration: call.duration,
      callerOrRecipientNumber: call.callerOrRecipientNumber,
      lineKey: call.lineKey,
      lineName: call.lineName,
      lineDigits: call.lineDigits,
      userId: call.user?.uid,
      userName: call.userName,
      userEmail: call.userEmail,
      userRole: call.user?.role,
      missedReason: call.missedReason,
      isOutOfHours: call.isOutOfHours,
      status: call.status,
      recordingUrl: call.recordingUrl || (call.transcript as any)?.recordingUrl,
      summary: call.summary,
      transcript: call.transcript,
      aiAgentName: call.aiAgentName,
      isVirtualAssistant: call.isVirtualAssistant,
      ...(call.ivrOption ? { ivrOption: call.ivrOption } : {}),
      ...(call.ivrLabel ? { ivrLabel: call.ivrLabel } : {}),
      ...(call.ivrDestinationName ? { ivrDestinationName: call.ivrDestinationName } : {}),
      ...(call.aaPath ? { aaPath: call.aaPath } : {}),
      callSource:
        call.callSourceHint ||
        (matchedPartner || matchedEntities.some((e) => e.type === 'franchisees' || e.type === 'operators')
          ? 'Franchisee / Operator'
          : matchedLead?.leadUrl?.includes('/companies/') || matchedEntities.some((e) => e.type === 'companies')
            ? 'Company Profile'
            : matchedLead || matchedEntities.some((e) => e.type === 'leads')
              ? 'Lead Profile'
              : 'Direct / Unmatched'),
      matchedLead,
      matchedPartner,
      ...(call.isLinked ? { isLinked: true } : {}),
      ...(call.linkedEntity ? { linkedEntity: call.linkedEntity } : {}),
      ...(matchedEntities.length > 0 ? { matchedEntities } : {}),
      followup,
      hasCallback,
      callbackDetails,
    };
  });

  // Finalize Line Breakdown rates
  const linesBreakdown: UnifiedPhoneLine[] = Array.from(lineRegistry.values())
    .map((line) => {
      const followed = lineFollowedUp.get(line.lineKey) || 0;
      return {
        ...line,
        missedRate: line.inboundTotal > 0 ? Math.round((line.inboundMissed / line.inboundTotal) * 1000) / 10 : 0,
        followupRate: line.inboundMissed > 0 ? Math.round((followed / line.inboundMissed) * 1000) / 10 : 100,
      };
    })
    .sort((a, b) => b.totalCalls - a.totalCalls || a.name.localeCompare(b.name));

  // Finalize User Breakdown rates and append unassigned department extensions / IVR queues
  const queueAndExtensionMetrics: UserCallMetric[] = linesBreakdown
    .filter((line) => !line.assignedUserId && (line.totalCalls > 0 || (queueStatsMap.get(line.lineKey)?.totalCalls || 0) > 0))
    .map((line) => {
      const qStat = queueStatsMap.get(line.lineKey);
      const useQueueStats = Boolean(qStat && qStat.totalCalls >= line.totalCalls);
      const totalCalls = useQueueStats ? qStat!.totalCalls : line.totalCalls;
      const inboundTotal = useQueueStats ? qStat!.inboundTotal : line.inboundTotal;
      const inboundAnswered = useQueueStats ? qStat!.inboundAnswered : line.inboundAnswered;
      const inboundMissed = useQueueStats ? qStat!.inboundMissed : line.inboundMissed;
      const outboundTotal = useQueueStats ? qStat!.outboundTotal : line.outboundTotal;
      const outboundConnected = useQueueStats ? qStat!.outboundConnected : line.outboundConnected;
      const totalDurationSeconds = useQueueStats ? qStat!.totalDurationSeconds : line.totalDurationSeconds;
      const unaddressedMissed = useQueueStats ? qStat!.unaddressedMissed : line.unaddressedMissed;
      const answeredByBreakdown = qStat
        ? Array.from(qStat.answeredByUsers.values()).sort((a, b) => b.count - a.count)
        : undefined;

      return {
        uid: line.lineKey,
        displayName: line.name,
        email: '',
        role: line.lineId.startsWith('ivr:') || qStat ? 'IVR Queue' : 'Extension / Line',
        providers: [line.provider],
        eightByEightPhoneNumber: line.provider === '8x8' ? line.digits || line.lineId : undefined,
        dialpadPhoneNumber: line.provider === 'dialpad' ? line.digits || line.lineId : undefined,
        telcodePhoneNumber: line.provider === 'telcode' ? line.digits || line.lineId : undefined,
        aircallPhoneNumber: line.provider === 'aircall' ? line.digits || line.lineId : undefined,
        totalCalls,
        inboundTotal,
        inboundAnswered,
        inboundMissed,
        outboundTotal,
        outboundConnected,
        outboundUnanswered: Math.max(0, outboundTotal - outboundConnected),
        totalDurationSeconds,
        avgDurationSeconds: totalCalls > 0 ? Math.round(totalDurationSeconds / totalCalls) : 0,
        answerRate: inboundTotal > 0 ? Math.round((inboundAnswered / inboundTotal) * 1000) / 10 : 0,
        outboundConnectRate: outboundTotal > 0 ? Math.round((outboundConnected / outboundTotal) * 1000) / 10 : 0,
        unaddressedMissed,
        isQueueOrExtension: true,
        lineKey: line.lineKey,
        ...(answeredByBreakdown && answeredByBreakdown.length > 0 ? { answeredByBreakdown } : {}),
      };
    });

  const userBreakdown: UserCallMetric[] = [
    ...Array.from(userStatsMap.values()).map((u) => ({
      ...u,
      avgDurationSeconds: u.totalCalls > 0 ? Math.round(u.totalDurationSeconds / u.totalCalls) : 0,
      answerRate: u.inboundTotal > 0 ? Math.round((u.inboundAnswered / u.inboundTotal) * 1000) / 10 : 0,
      outboundConnectRate: u.outboundTotal > 0 ? Math.round((u.outboundConnected / u.outboundTotal) * 1000) / 10 : 0,
    })),
    ...queueAndExtensionMetrics,
  ].sort((a, b) => b.totalCalls - a.totalCalls || a.displayName.localeCompare(b.displayName));

  const reasonsBreakdown = Object.entries(reasonsCount)
    .map(([reason, count]) => ({
      reason,
      label: reason,
      count,
      percentage: inboundMissed > 0 ? Math.round((count / inboundMissed) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const ivrMap = new Map<string, { label: string; count: number; answered: number; missed: number }>();
  let totalIvrCalls = 0;
  for (const call of enrichedCalls) {
    if (call.direction !== 'inbound' || !call.ivrLabel) continue;
    totalIvrCalls++;
    const key = call.ivrLabel;
    const entry = ivrMap.get(key) || { label: key, count: 0, answered: 0, missed: 0 };
    entry.count++;
    if (call.callType === 'missed') entry.missed++;
    else entry.answered++;
    ivrMap.set(key, entry);
  }
  const ivrBreakdown = Array.from(ivrMap.entries())
    .map(([option, s]) => ({
      option,
      label: s.label,
      count: s.count,
      answered: s.answered,
      missed: s.missed,
      percentage: totalIvrCalls > 0 ? Math.round((s.count / totalIvrCalls) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const hourlyDistribution = hourlyStats.map((s, hour) => ({
    hour,
    label: `${hour.toString().padStart(2, '0')}:00`,
    ...s,
  }));

  const dayOfWeekDistribution = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => ({
    day,
    ...dayStats[day],
  }));

  const totalCalls = enrichedCalls.length;
  const outOfHoursTotal = enrichedCalls.filter((c) => c.isOutOfHours).length;

  return {
    summary: {
      totalCalls,
      totalInbound,
      totalOutbound,
      inboundAnswered,
      inboundMissed,
      outboundConnected,
      outboundUnanswered,
      answerRate: totalInbound > 0 ? Math.round((inboundAnswered / totalInbound) * 1000) / 10 : 0,
      missedRate: totalInbound > 0 ? Math.round((inboundMissed / totalInbound) * 1000) / 10 : 0,
      inHoursMissed,
      outOfHoursMissed,
      outOfHoursTotal,
      unreturnedCount,
      resolvedCount,
      followupRate: inboundMissed > 0 ? Math.round((resolvedCount / inboundMissed) * 1000) / 10 : 100,
      totalDurationSeconds,
      avgDurationSeconds: totalCalls > 0 ? Math.round(totalDurationSeconds / totalCalls) : 0,
      avgResponseTimeMinutes: responseTimeCount > 0 ? Math.round(totalResponseTimeMinutes / responseTimeCount) : 0,
      matchedLeadsCount,
      activeTelephonyUsersCount: telephonyUsers.length,
    },
    providerStatus: {
      aircall: aircallStatus,
      dialpad: dialpadStatus,
      telcode: telcodeStatus,
      eightByEight: eightByEightStatus,
    },
    telephonyUsers,
    userBreakdown,
    linesBreakdown,
    reasonsBreakdown,
    ivrBreakdown,
    hourlyDistribution,
    dayOfWeekDistribution,
    calls: enrichedCalls,
  };
}
