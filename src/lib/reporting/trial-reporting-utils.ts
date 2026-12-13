import type { Firestore } from 'firebase-admin/firestore';

export type TrialStage =
  | 'Signed Up'
  | 'Active Trial'
  | 'Ended / Stopped'
  | 'Interested (Not Started)';

export type SourceChannel = 'Website' | 'Outbound' | 'Other';
export type AccessPath = 'Free Trial' | 'Direct / Post-Sign Access';
export type AccessOriginType = 'Website' | 'Outbound Team' | 'Account Manager' | 'Other';

export interface TrialReportRecord {
  id: string;
  companyName: string;
  prospectPlusId: string;
  isCompanyDoc: boolean;
  status: string;
  currentStage: TrialStage;
  isInterested: boolean;
  hasStarted: boolean;
  hasEnded: boolean;
  isSignedUp: boolean;
  sourceChannel: SourceChannel;
  sourceDetail: string;
  accessOriginType: AccessOriginType;
  accessOriginMember: string;
  franchisee: string;
  franchiseeRaw: string;
  assignee: string;
  jobCount: number;
  trialsRemaining: number | null;
  dateLeadEntered: string | null;
  trialStartedAt: string | null;
  trialEndedAt: string | null;
  signedUpAt: string | null;
  endReason: string;
  endReasonCategory: string;
  state: string;
  city: string;
  tncAccepted: boolean;
  tncAcceptedAt: string | null;
  registrationSentAt: string | null;
  daysSinceEntered: number | null;
  daysToFirstJob: number | null;
  daysToSignUp: number | null;
  daysAccessToTnc: number | null;
  daysAccessToFirstJob: number | null;
  daysLastJobToOutcome: number | null;
  avgDaysBetweenJobs: number | null;
  medianDaysBetweenJobs: number | null;
  daysJob1ToJob2: number | null;
  daysJob2ToJob3: number | null;
  nudgeCount: number;
  quoteSent: boolean;
  quoteSentBy: string;
  scfAccepted: boolean;
  signedUpBy: string;
  weeklyParcels: string;
  accessPath: AccessPath;
}

export const SIGNED_STATUSES = new Set([
  'won',
  'signed',
  'won localmile',
  'localmile customer',
  'won shipmate',
  'shipmate customer',
  'signed up',
  'active customer',
  'customer',
]);

export const TRIAL_SELECT_FIELDS = [
  'companyName',
  'prospectPlusId',
  'entityId',
  'customerEntityId',
  'internalid',
  'status',
  'customerStatus',
  'statusReason',
  'cancellationReason',
  'cancellationTheme',
  'cancellationCategory',
  'trialStopReason',
  'bucket',
  'originalBucket',
  'wasOutbound',
  'fieldSales',
  'dialerAssigned',
  'salesRepAssigned',
  'accountManagerAssigned',
  'signedUpAccountManager',
  'fieldRepAssigned',
  'customerSuccessAssigned',
  'franchisee',
  'franchiseeName',
  'dateLeadEntered',
  'createdAt',
  'dateCreated',
  'trialStartedAt',
  'firstJobCreatedAt',
  'lastLocalMileJobCreatedAt',
  'trialCancelledAt',
  'signedUpAt',
  'scfAcceptedAt',
  'quoteSentAt',
  'localMileRegistrationSentAt',
  'localMileTnCAcceptedAt',
  'localMileTermsAccepted',
  'localMileTermsAcceptedAt',
  'localMileTrialsRemaining',
  'localMileTrialStopped',
  'localMileTrialCancelled',
  'localmileTrialInternalID',
  'hasCreatedJob',
  'jobCount',
  'hasShipMateJob',
  'shipMateJobCount',
  'selectedServiceOption',
  'isFiveFreeCollections',
  'leadType',
  'campaign',
  'customerCampaign',
  'customerSource',
  'leadSource',
  'source',
  'marketingChannel',
  'inboundPageUrl',
  'pageUrl',
  'attribution',
  'inboundDetails',
  'isConverted',
  'convertedAt',
  'state',
  'city',
  'zip',
  'activeJourneys',
  'lpoLeadId',
  'lpo_lead_id',
  'isLpoLead',
  'lpoPlusOpportunity',
  'lpoPlusStatus',
  'specialCustomerType',
  'accountType',
  'localMileNudgeCount',
  'discoveryData',
  'rate',
  'pmpoRate',
  'createLocalMileAccount',
];

export function parseDateIso(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val.toISOString();
  if (typeof val === 'object' && typeof val.toDate === 'function') {
    const d = val.toDate();
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === 'object' && '_seconds' in val) {
    const d = new Date(val._seconds * 1000 + (val._nanoseconds || 0) / 1000000);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

export function computeDaysBetween(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (isNaN(s) || isNaN(e) || e < s) return null;
  return Math.round(((e - s) / (1000 * 60 * 60 * 24)) * 10) / 10;
}

export function classifyAccessPath(
  data: any,
  opts: {
    status: string;
    isSignedUp: boolean;
    signedUpAt: string | null;
    registrationSentAt: string | null;
    trialStartedAt: string | null;
  }
): AccessPath {
  const statusLower = opts.status.toLowerCase();
  const hasExplicitTrialStatus =
    statusLower === 'localmile opportunity' ||
    statusLower === 'localmile pending' ||
    statusLower === 'trialing localmile' ||
    statusLower === 'localmile trial' ||
    statusLower === 'localmile trial stopped' ||
    statusLower === 'trialing shipmate' ||
    statusLower === 'shipmate trial' ||
    statusLower === 'shipmate trial stopped' ||
    statusLower === 'free trial';

  // If signed up BEFORE registration or first trial job (>1 hour gap), access was granted post-signup
  if (opts.isSignedUp && opts.signedUpAt) {
    const signedMs = new Date(opts.signedUpAt).getTime();
    const regMs = opts.registrationSentAt ? new Date(opts.registrationSentAt).getTime() : null;
    const startMs = opts.trialStartedAt ? new Date(opts.trialStartedAt).getTime() : null;
    const earliestTrialMs =
      regMs && startMs ? Math.min(regMs, startMs) : regMs || startMs;
    if (earliestTrialMs && !isNaN(signedMs) && signedMs + 60 * 60 * 1000 < earliestTrialMs) {
      return 'Direct / Post-Sign Access';
    }
  }

  // Direct signup with createLocalMileAccount checked and no Free Trial workflow markers
  if (
    data.createLocalMileAccount === true &&
    data.isFiveFreeCollections !== true &&
    !hasExplicitTrialStatus &&
    data.localMileTrialsRemaining === undefined
  ) {
    return 'Direct / Post-Sign Access';
  }

  return 'Free Trial';
}

export function sanitizeString(val: any, maxLength = 300): string {
  if (val === null || val === undefined) return '';
  let str = typeof val === 'string' ? val : String(val);
  str = str.replace(/[\t\r\v\f]/g, ' ').replace(/\n+/g, ' ').trim();
  if (maxLength && str.length > maxLength) {
    str = str.slice(0, maxLength);
  }
  return str;
}

/**
 * Excludes test accounts, LPO leads/companies, and Iron Mountain accounts.
 */
export function isExcludedNonTrialEntity(data: any): boolean {
  const companyName = sanitizeString(data.companyName);
  const status = sanitizeString(data.customerStatus || data.status).toLowerCase();
  const bucket = sanitizeString(data.bucket).toLowerCase();
  const originalBucket = sanitizeString(data.originalBucket).toLowerCase();
  const campaign = sanitizeString(data.campaign || data.customerCampaign).toLowerCase();
  const source = sanitizeString(data.customerSource || data.source || data.leadSource).toLowerCase();
  const leadType = sanitizeString(data.leadType || data.accountType || data.specialCustomerType).toLowerCase();

  if (/test/i.test(companyName)) {
    return true;
  }

  if (
    bucket === 'lpo_network' ||
    bucket === 'lpo network' ||
    originalBucket === 'lpo_network' ||
    originalBucket === 'lpo network' ||
    Boolean(data.lpoLeadId || data.lpo_lead_id || data.isLpoLead || data.lpoPlusOpportunity || data.lpoPlusStatus) ||
    /\blpo\b/i.test(companyName) ||
    /post\s*office/i.test(companyName) ||
    /\blpo\b/i.test(status) ||
    /\blpo\b/i.test(campaign) ||
    /\blpo\b/i.test(source) ||
    /\blpo\b/i.test(leadType)
  ) {
    return true;
  }

  if (
    /iron\s*mountain/i.test(companyName) ||
    /^IM\s*-/i.test(companyName) ||
    /iron\s*mountain/i.test(campaign) ||
    /iron\s*mountain/i.test(source) ||
    /iron\s*mountain/i.test(leadType) ||
    /iron\s*mountain/i.test(bucket)
  ) {
    return true;
  }

  return false;
}

export function classifySourceChannel(data: any): { channel: SourceChannel; detail: string } {
  const rawSource = sanitizeString(data.customerSource || data.source || data.leadSource).toLowerCase();
  const campaign = sanitizeString(data.campaign || data.customerCampaign).toLowerCase();
  const bucket = sanitizeString(data.bucket).toLowerCase();
  const originalBucket = sanitizeString(data.originalBucket).toLowerCase();
  const marketingChannel = sanitizeString(data.marketingChannel || data.attribution?.channel).toLowerCase();
  const hasLandingPage = Boolean(
    data.inboundPageUrl || data.pageUrl || data.inboundDetails?.landingPage || data.attribution?.landingPage
  );

  const isExplicitOutbound =
    data.wasOutbound === true ||
    originalBucket === 'outbound' ||
    originalBucket === 'field_sales' ||
    bucket === 'outbound' ||
    bucket === 'field_sales' ||
    data.fieldSales === true ||
    Boolean(data.dialerAssigned) ||
    Boolean(data.fieldRepAssigned) ||
    rawSource.includes('outbound') ||
    rawSource.includes('cold') ||
    rawSource.includes('door') ||
    rawSource.includes('field') ||
    rawSource.includes('dialer') ||
    campaign === 'outbound' ||
    campaign.includes('outbound') ||
    campaign.includes('field');

  const isWebsite =
    data.isFiveFreeCollections === true ||
    rawSource.includes('website') ||
    rawSource.includes('web') ||
    rawSource.includes('inbound') ||
    rawSource.includes('5 free') ||
    originalBucket === 'inbound' ||
    (bucket === 'inbound' && !isExplicitOutbound) ||
    hasLandingPage ||
    campaign.includes('5 free') ||
    campaign === 'inbound';

  if (isWebsite && !isExplicitOutbound) {
    const detail = data.isFiveFreeCollections
      ? 'Website (5 Free Collections)'
      : marketingChannel
        ? `Website (${sanitizeString(data.marketingChannel || data.attribution?.channel, 60)})`
        : 'Website / Inbound';
    return { channel: 'Website', detail };
  }

  if (isExplicitOutbound) {
    const detail =
      data.fieldSales || bucket === 'field_sales' || originalBucket === 'field_sales'
        ? 'Outbound (Field Sales)'
        : data.dialerAssigned
          ? 'Outbound (Dialer)'
          : 'Outbound';
    return { channel: 'Outbound', detail };
  }

  if (isWebsite) {
    return { channel: 'Website', detail: 'Website / Inbound' };
  }

  const fallbackDetail =
    sanitizeString(data.customerSource || data.leadSource || data.campaign || data.bucket, 60) ||
    'Account Manager / Direct';
  return { channel: 'Other', detail: fallbackDetail };
}

/**
 * Resolves how a lead gained access to the free trial:
 * - Directly from Website
 * - Outbound Team (with specific member: dialerAssigned / fieldRepAssigned / salesRepAssigned)
 * - Account Manager (with specific AM: accountManagerAssigned / customerSuccessAssigned / salesRepAssigned)
 * - Other (fallback when no channel or owner is recorded)
 */
export function classifyAccessOrigin(
  data: any,
  channel: SourceChannel
): { accessOriginType: AccessOriginType; accessOriginMember: string } {
  if (channel === 'Website') {
    return {
      accessOriginType: 'Website',
      accessOriginMember: 'Website (Direct)',
    };
  }

  if (channel === 'Outbound') {
    const outboundMember =
      sanitizeString(data.dialerAssigned) ||
      sanitizeString(data.fieldRepAssigned) ||
      sanitizeString(data.salesRepAssigned) ||
      'Unassigned Outbound';
    return {
      accessOriginType: 'Outbound Team',
      accessOriginMember: outboundMember,
    };
  }

  const amMember =
    sanitizeString(data.accountManagerAssigned) ||
    sanitizeString(data.customerSuccessAssigned) ||
    sanitizeString(data.salesRepAssigned);

  if (amMember) {
    return {
      accessOriginType: 'Account Manager',
      accessOriginMember: amMember,
    };
  }

  return {
    accessOriginType: 'Other',
    accessOriginMember: 'Unassigned',
  };
}

export function categorizeEndReason(rawReason: string, trialsRemaining?: number | null): string {
  const r = rawReason.toLowerCase().trim();
  if (!r) {
    if (trialsRemaining === 0) return 'Exhausted 5 Free Trials';
    return 'Not Specified';
  }
  if (
    r.includes('price') ||
    r.includes('pricing') ||
    r.includes('rate') ||
    r.includes('expensive') ||
    r.includes('cost') ||
    r.includes('cheaper') ||
    r.includes('budget')
  ) {
    return 'Pricing / Rate Too High';
  }
  if (
    r.includes('competitor') ||
    r.includes('auspost') ||
    r.includes('australia post') ||
    r.includes('sendle') ||
    r.includes('aramex') ||
    r.includes('couriers please') ||
    r.includes('startrack') ||
    r.includes('happy with current') ||
    r.includes('existing provider') ||
    r.includes('other provider')
  ) {
    return 'Using Competitor / Current Provider';
  }
  if (
    r.includes('volume') ||
    r.includes('not enough') ||
    r.includes('no need') ||
    r.includes("don't send") ||
    r.includes('dont send') ||
    r.includes('no parcels') ||
    r.includes('too small') ||
    r.includes('closed') ||
    r.includes('out of business')
  ) {
    return 'Low Volume / No Need';
  }
  if (
    r.includes('unresponsive') ||
    r.includes('no answer') ||
    r.includes('no response') ||
    r.includes('ghost') ||
    r.includes('unreachable') ||
    r.includes('not interested') ||
    r.includes('changed mind')
  ) {
    return 'Unresponsive / No Longer Interested';
  }
  if (
    r.includes('service') ||
    r.includes('pickup') ||
    r.includes('late') ||
    r.includes('missed') ||
    r.includes('coverage') ||
    r.includes('territory') ||
    r.includes('out of area') ||
    r.includes('cut-off') ||
    r.includes('cutoff') ||
    r.includes('time')
  ) {
    return 'Service / Coverage / Timing Issue';
  }
  if (r.includes('exhausted') || r.includes('5 free') || r.includes('trial ended') || r.includes('trials remaining: 0')) {
    return 'Exhausted 5 Free Trials';
  }
  return 'Other';
}

export function extractReasonFromActivities(activities: any[]): string {
  if (!activities || activities.length === 0) return '';
  const sorted = [...activities].sort((a, b) => {
    const da = new Date(a.date || 0).getTime();
    const db = new Date(b.date || 0).getTime();
    return db - da;
  });

  for (const act of sorted) {
    const notes = sanitizeString(act.notes, 500);
    if (!notes) continue;
    const reasonMatch = notes.match(/Reason:\s*(.+?)(?:\s*Status changed to|$)/i);
    if (reasonMatch && reasonMatch[1]?.trim()) {
      return reasonMatch[1].trim();
    }
    const lower = notes.toLowerCase();
    if (
      lower.includes('free trial stopped') ||
      lower.includes('free trial cancelled') ||
      lower.includes('localmile trial stopped') ||
      lower.includes('shipmate trial stopped') ||
      lower.includes('marked as lost') ||
      lower.includes('status changed to lost')
    ) {
      return notes;
    }
  }
  return '';
}

export interface JobCadenceStats {
  avgDaysBetweenJobs: number | null;
  medianDaysBetweenJobs: number | null;
  daysJob1ToJob2: number | null;
  daysJob2ToJob3: number | null;
  firstJobIso: string | null;
  lastJobIso: string | null;
}

export async function fetchJobCadenceForRecords(
  db: Firestore,
  targets: { id: string; isCompanyDoc: boolean }[],
  subcollectionName: 'localMileJobs' | 'shipMateJobs'
): Promise<Map<string, JobCadenceStats>> {
  const cadenceMap = new Map<string, JobCadenceStats>();
  const BATCH_SIZE = 25;

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async ({ id, isCompanyDoc }) => {
        try {
          const colName = isCompanyDoc ? 'companies' : 'leads';
          let snap = await db.collection(colName).doc(id).collection(subcollectionName).get();
          if (snap.empty && isCompanyDoc) {
            snap = await db.collection('leads').doc(id).collection(subcollectionName).get();
          }
          if (snap.empty) return;

          const timestamps = snap.docs
            .map(d => {
              const data = d.data();
              return parseDateIso(data.createdAt || data.dateCreated || data.jobCreatedAt);
            })
            .filter((t): t is string => t !== null)
            .map(t => new Date(t).getTime())
            .filter(ms => !isNaN(ms))
            .sort((a, b) => a - b);

          if (timestamps.length === 0) return;

          const firstJobIso = new Date(timestamps[0]).toISOString();
          const lastJobIso = new Date(timestamps[timestamps.length - 1]).toISOString();

          const gaps: number[] = [];
          for (let j = 1; j < timestamps.length; j++) {
            const diffDays = Math.round(((timestamps[j] - timestamps[j - 1]) / (1000 * 60 * 60 * 24)) * 10) / 10;
            if (diffDays >= 0) gaps.push(diffDays);
          }

          let avgDaysBetweenJobs: number | null = null;
          let medianDaysBetweenJobs: number | null = null;
          if (gaps.length > 0) {
            avgDaysBetweenJobs = Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10;
            const sortedGaps = [...gaps].sort((a, b) => a - b);
            const mid = Math.floor(sortedGaps.length / 2);
            medianDaysBetweenJobs =
              sortedGaps.length % 2 === 0
                ? Math.round(((sortedGaps[mid - 1] + sortedGaps[mid]) / 2) * 10) / 10
                : sortedGaps[mid];
          }

          cadenceMap.set(id, {
            avgDaysBetweenJobs,
            medianDaysBetweenJobs,
            daysJob1ToJob2: gaps.length >= 1 ? gaps[0] : null,
            daysJob2ToJob3: gaps.length >= 2 ? gaps[1] : null,
            firstJobIso,
            lastJobIso,
          });
        } catch {
          // ignore individual subcollection read errors
        }
      })
    );
  }

  return cadenceMap;
}

export async function fetchEndReasonsForRecords(
  db: Firestore,
  endedTargets: { id: string; isCompanyDoc: boolean }[]
): Promise<Map<string, string>> {
  const activityReasonMap = new Map<string, string>();
  const BATCH_SIZE = 25;

  for (let i = 0; i < endedTargets.length; i += BATCH_SIZE) {
    const batch = endedTargets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async ({ id, isCompanyDoc }) => {
        try {
          const colName = isCompanyDoc ? 'companies' : 'leads';
          const actSnap = await db.collection(colName).doc(id).collection('activity').limit(30).get();
          let acts = actSnap.docs.map(d => d.data());
          if (acts.length === 0 && isCompanyDoc) {
            const leadActSnap = await db.collection('leads').doc(id).collection('activity').limit(30).get();
            acts = leadActSnap.docs.map(d => d.data());
          }
          const reason = extractReasonFromActivities(acts);
          if (reason) {
            activityReasonMap.set(id, reason);
          }
        } catch {
          // ignore individual subcollection read errors
        }
      })
    );
  }

  return activityReasonMap;
}

export interface ScfTrialAttribution {
  hasSentQuote: boolean;
  quoteSentBy: string;
  quoteSentTs: string;
  signedUpBy: string;
  signedUpTs: string;
}

const QUOTE_SENT_SCF_STATUSES = new Set(['sent', 'accepted', 'signed', 'quote accepted', 'completed']);
const SIGNED_SCF_STATUSES = new Set(['accepted', 'signed', 'quote accepted', 'completed']);

/**
 * Fetches SCF (quote/sign-up form) author attribution for the given lead/company IDs.
 */
export async function fetchScfAttributionForRecords(
  db: Firestore,
  targetIds: Set<string>
): Promise<Map<string, ScfTrialAttribution>> {
  const result = new Map<string, ScfTrialAttribution>();
  if (targetIds.size === 0) return result;

  try {
    const scfSnap = await db
      .collectionGroup('scfs')
      .select('createdByName', 'createdByEmail', 'status', 'sentAt', 'acceptedAt', 'signedAt', 'createdAt')
      .get();

    for (const scfDoc of scfSnap.docs) {
      const parentId = scfDoc.ref.parent.parent?.id;
      if (!parentId || !targetIds.has(parentId)) continue;

      const d = scfDoc.data() as Record<string, any>;
      const statusLower = sanitizeString(d.status).toLowerCase();
      const author = sanitizeString(d.createdByName || d.createdByEmail, 120);

      const sentIso = parseDateIso(d.sentAt || d.acceptedAt || d.signedAt || d.createdAt) || '';
      const acceptedIso = parseDateIso(d.acceptedAt || d.signedAt || d.createdAt) || '';

      const isSent =
        Boolean(d.sentAt || d.acceptedAt || d.signedAt) ||
        QUOTE_SENT_SCF_STATUSES.has(statusLower);
      const isSigned =
        Boolean(d.acceptedAt || d.signedAt) ||
        SIGNED_SCF_STATUSES.has(statusLower);

      const current = result.get(parentId) || {
        hasSentQuote: false,
        quoteSentBy: '',
        quoteSentTs: '',
        signedUpBy: '',
        signedUpTs: '',
      };

      if (isSent) {
        current.hasSentQuote = true;
        if (author && (!current.quoteSentBy || sentIso >= current.quoteSentTs)) {
          current.quoteSentBy = author;
          current.quoteSentTs = sentIso;
        }
      }

      if (isSigned && author && (!current.signedUpBy || acceptedIso >= current.signedUpTs)) {
        current.signedUpBy = author;
        current.signedUpTs = acceptedIso;
      }

      result.set(parentId, current);
    }
  } catch (err) {
    console.warn('[trial-reporting-utils] CollectionGroup scfs query failed:', err);
  }

  return result;
}
