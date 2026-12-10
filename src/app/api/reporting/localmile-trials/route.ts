import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

export const dynamic = 'force-dynamic';

interface CacheEntry {
  timestamp: number;
  data: any;
}

const memoryCacheMap = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes

function parseDateIso(val: any): string | null {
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

function sanitizeString(val: any, maxLength = 300): string {
  if (val === null || val === undefined) return '';
  let str = typeof val === 'string' ? val : String(val);
  str = str.replace(/[\t\r\v\f]/g, ' ').replace(/\n+/g, ' ').trim();
  if (maxLength && str.length > maxLength) {
    str = str.slice(0, maxLength);
  }
  return str;
}

const SELECT_FIELDS = [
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
];

const SIGNED_STATUSES = new Set([
  'won',
  'signed',
  'won localmile',
  'localmile customer',
  'signed up',
  'active customer',
  'customer',
]);

function isExcludedNonTrialEntity(data: any): boolean {
  const companyName = sanitizeString(data.companyName);
  const status = sanitizeString(data.customerStatus || data.status).toLowerCase();
  const bucket = sanitizeString(data.bucket).toLowerCase();
  const originalBucket = sanitizeString(data.originalBucket).toLowerCase();
  const campaign = sanitizeString(data.campaign || data.customerCampaign).toLowerCase();
  const source = sanitizeString(data.customerSource || data.source || data.leadSource).toLowerCase();
  const leadType = sanitizeString(data.leadType || data.accountType || data.specialCustomerType).toLowerCase();

  // Exclude all test accounts where company name contains "test"
  if (/test/i.test(companyName)) {
    return true;
  }

  // Exclude all LPO leads / companies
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

  // Exclude all Iron Mountain leads / companies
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

function isLocalMileTrialCandidate(data: any): boolean {
  if (isExcludedNonTrialEntity(data)) return false;

  const status = sanitizeString(data.customerStatus || data.status).toLowerCase();
  const campaign = sanitizeString(data.campaign || data.customerCampaign).toLowerCase();
  const utmCampaign = sanitizeString(data.attribution?.utmCampaign).toLowerCase();
  const pageUrl = sanitizeString(data.inboundPageUrl || data.pageUrl).toLowerCase();

  // Exclude pure ShipMate trials
  if (status.includes('shipmate') || campaign.includes('shipmate')) {
    return false;
  }

  // 1. Explicit LocalMile Trial statuses
  if (
    status === 'localmile opportunity' ||
    status === 'localmile pending' ||
    status === 'trialing localmile' ||
    status === 'localmile trial' ||
    status === 'localmile trial stopped' ||
    status === 'free trial'
  ) {
    return true;
  }

  // 2. Explicit LocalMile Free Trial process markers
  if (data.isFiveFreeCollections === true) return true;
  if (data.localmileTrialInternalID || data.localMileRegistrationSentAt) return true;
  if (data.localMileTrialsRemaining !== undefined && data.localMileTrialsRemaining !== null) return true;
  if (data.localMileTrialStopped === true || data.localMileTrialCancelled === true || data.trialCancelledAt) {
    return true;
  }

  // 3. Explicit LocalMile Free Trial campaign / URL attribution
  if (
    campaign.includes('5 free') ||
    campaign.includes('five free') ||
    (campaign.includes('localmile') && campaign.includes('trial')) ||
    utmCampaign.includes('5-free') ||
    (utmCampaign.includes('localmile') && utmCampaign.includes('trial')) ||
    pageUrl.includes('5-free') ||
    pageUrl.includes('localmile-registration')
  ) {
    return true;
  }

  return false;
}

function classifySourceChannel(data: any): { channel: 'Website' | 'Outbound' | 'Other'; detail: string } {
  const rawSource = sanitizeString(data.customerSource || data.source || data.leadSource).toLowerCase();
  const campaign = sanitizeString(data.campaign || data.customerCampaign).toLowerCase();
  const bucket = sanitizeString(data.bucket).toLowerCase();
  const originalBucket = sanitizeString(data.originalBucket).toLowerCase();
  const marketingChannel = sanitizeString(data.marketingChannel || data.attribution?.channel).toLowerCase();
  const hasLandingPage = Boolean(
    data.inboundPageUrl || data.pageUrl || data.inboundDetails?.landingPage || data.attribution?.landingPage
  );

  // Outbound indicators (check before generic inbound if lead was explicitly outbound-originated)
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
    const detail = data.fieldSales || bucket === 'field_sales' || originalBucket === 'field_sales'
      ? 'Outbound (Field Sales)'
      : data.dialerAssigned
        ? 'Outbound (Dialer)'
        : 'Outbound';
    return { channel: 'Outbound', detail };
  }

  if (isWebsite) {
    return { channel: 'Website', detail: 'Website / Inbound' };
  }

  const fallbackDetail = sanitizeString(data.customerSource || data.leadSource || data.campaign || data.bucket, 60) || 'Account Manager / Direct';
  return { channel: 'Other', detail: fallbackDetail };
}

function categorizeEndReason(rawReason: string, trialsRemaining?: number): string {
  const r = rawReason.toLowerCase().trim();
  if (!r) {
    if (trialsRemaining === 0) return 'Exhausted 5 Free Trials';
    return 'Not Specified';
  }
  if (r.includes('price') || r.includes('pricing') || r.includes('rate') || r.includes('expensive') || r.includes('cost') || r.includes('cheaper') || r.includes('budget')) {
    return 'Pricing / Rate Too High';
  }
  if (r.includes('competitor') || r.includes('auspost') || r.includes('australia post') || r.includes('sendle') || r.includes('aramex') || r.includes('couriers please') || r.includes('startrack') || r.includes('happy with current') || r.includes('existing provider') || r.includes('other provider')) {
    return 'Using Competitor / Current Provider';
  }
  if (r.includes('volume') || r.includes('not enough') || r.includes('no need') || r.includes('don\'t send') || r.includes('dont send') || r.includes('no parcels') || r.includes('too small') || r.includes('closed') || r.includes('out of business')) {
    return 'Low Volume / No Need';
  }
  if (r.includes('unresponsive') || r.includes('no answer') || r.includes('no response') || r.includes('ghost') || r.includes('unreachable') || r.includes('not interested') || r.includes('changed mind')) {
    return 'Unresponsive / No Longer Interested';
  }
  if (r.includes('service') || r.includes('pickup') || r.includes('late') || r.includes('missed') || r.includes('coverage') || r.includes('territory') || r.includes('out of area') || r.includes('cut-off') || r.includes('cutoff') || r.includes('time')) {
    return 'Service / Coverage / Timing Issue';
  }
  if (r.includes('exhausted') || r.includes('5 free') || r.includes('trial ended') || r.includes('trials remaining: 0')) {
    return 'Exhausted 5 Free Trials';
  }
  return 'Other';
}

function extractReasonFromActivities(activities: any[]): string {
  if (!activities || activities.length === 0) return '';
  // Sort newest first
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
      lower.includes('marked as lost') ||
      lower.includes('status changed to lost')
    ) {
      return notes;
    }
  }
  return '';
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const forceRefresh = searchParams.get('refresh') === 'true';

    const cached = memoryCacheMap.get('localmile_trials_v3');
    if (!forceRefresh && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return NextResponse.json(cached.data);
    }

    const db = getFirestore(adminApp);

    const [leadsSnap, companiesSnap] = await Promise.all([
      db.collection('leads').select(...SELECT_FIELDS).get(),
      db.collection('companies').select(...SELECT_FIELDS).get(),
    ]);

    // Merge leads & companies by doc ID (companies takes precedence for signed/converted fields)
    const recordMap = new Map<string, { id: string; data: any; isCompanyDoc: boolean }>();

    for (const doc of leadsSnap.docs) {
      const data = doc.data();
      if (isLocalMileTrialCandidate(data)) {
        recordMap.set(doc.id, { id: doc.id, data, isCompanyDoc: false });
      }
    }

    for (const doc of companiesSnap.docs) {
      const data = doc.data();
      if (isExcludedNonTrialEntity(data)) {
        recordMap.delete(doc.id);
        continue;
      }
      const existing = recordMap.get(doc.id);
      if (existing || isLocalMileTrialCandidate(data)) {
        recordMap.set(doc.id, {
          id: doc.id,
          data: existing ? { ...existing.data, ...data } : data,
          isCompanyDoc: true,
        });
      }
    }

    const rawRecords = Array.from(recordMap.values());

    // Identify ended records to fetch their activity logs for end-reason extraction
    const endedRecordsToFetch: { id: string; isCompanyDoc: boolean }[] = [];

    const preliminaries = rawRecords.map(({ id, data, isCompanyDoc }) => {
      const status = sanitizeString(data.customerStatus || data.status || 'New');
      const statusLower = status.toLowerCase();

      const isSignedUp =
        SIGNED_STATUSES.has(statusLower) ||
        Boolean(data.signedUpAt) ||
        Boolean(data.scfAcceptedAt) ||
        Boolean(data.isConverted) ||
        isCompanyDoc;

      const hasStarted =
        statusLower === 'trialing localmile' ||
        data.hasCreatedJob === true ||
        (typeof data.jobCount === 'number' && data.jobCount > 0) ||
        Boolean(data.firstJobCreatedAt) ||
        Boolean(data.lastLocalMileJobCreatedAt) ||
        Boolean(data.trialStartedAt) ||
        (typeof data.localMileTrialsRemaining === 'number' &&
          data.localMileTrialsRemaining < 5 &&
          !data.localMileTrialStopped &&
          !data.localMileTrialCancelled);

      const hasEnded =
        !isSignedUp &&
        (statusLower === 'localmile trial stopped' ||
          statusLower === 'lost' ||
          data.localMileTrialStopped === true ||
          data.localMileTrialCancelled === true ||
          Boolean(data.trialCancelledAt) ||
          data.localMileTrialsRemaining === 0);

      if (hasEnded) {
        endedRecordsToFetch.push({ id, isCompanyDoc });
      }

      return { id, data, isCompanyDoc, status, statusLower, isSignedUp, hasStarted, hasEnded };
    });

    // Fetch activity subcollections in parallel batches of 25 for ended trials
    const activityReasonMap = new Map<string, string>();
    const BATCH_SIZE = 25;
    for (let i = 0; i < endedRecordsToFetch.length; i += BATCH_SIZE) {
      const batch = endedRecordsToFetch.slice(i, i + BATCH_SIZE);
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

    const records = preliminaries.map(({ id, data, isCompanyDoc, status, isSignedUp, hasStarted, hasEnded }) => {
      const { channel, detail } = classifySourceChannel(data);

      let currentStage: 'Signed Up' | 'Active Trial' | 'Ended / Stopped' | 'Interested (Not Started)';
      if (isSignedUp) {
        currentStage = 'Signed Up';
      } else if (hasEnded) {
        currentStage = 'Ended / Stopped';
      } else if (hasStarted) {
        currentStage = 'Active Trial';
      } else {
        currentStage = 'Interested (Not Started)';
      }

      const explicitReason =
        sanitizeString(data.trialStopReason) ||
        sanitizeString(data.statusReason) ||
        sanitizeString(data.cancellationReason) ||
        sanitizeString(data.cancellationTheme) ||
        activityReasonMap.get(id) ||
        '';

      const endReasonCategory = hasEnded
        ? categorizeEndReason(explicitReason, data.localMileTrialsRemaining)
        : '';

      const endReason = hasEnded
        ? explicitReason || (data.localMileTrialsRemaining === 0 ? 'Exhausted 5 free trial collections without signing up' : 'No reason logged')
        : '';

      const dateEntered =
        parseDateIso(data.dateLeadEntered) ||
        parseDateIso(data.createdAt) ||
        parseDateIso(data.dateCreated) ||
        parseDateIso(data.localMileRegistrationSentAt);

      const trialStartedDate =
        parseDateIso(data.firstJobCreatedAt) ||
        parseDateIso(data.trialStartedAt) ||
        parseDateIso(data.lastLocalMileJobCreatedAt);

      const trialEndedDate = parseDateIso(data.trialCancelledAt);

      const signedUpDate =
        parseDateIso(data.signedUpAt) ||
        parseDateIso(data.scfAcceptedAt) ||
        parseDateIso(data.convertedAt);

      const assignee =
        sanitizeString(data.accountManagerAssigned) ||
        sanitizeString(data.customerSuccessAssigned) ||
        sanitizeString(data.salesRepAssigned) ||
        sanitizeString(data.fieldRepAssigned) ||
        'Unassigned';

      return {
        id,
        companyName: sanitizeString(data.companyName, 140) || 'Unnamed Company',
        prospectPlusId: sanitizeString(data.prospectPlusId),
        isCompanyDoc,
        status,
        currentStage,
        isInterested: true,
        hasStarted,
        hasEnded,
        isSignedUp,
        sourceChannel: channel,
        sourceDetail: detail,
        franchisee: sanitizeString(data.franchiseeName || data.franchisee) || 'Unassigned',
        franchiseeRaw: sanitizeString(data.franchisee),
        assignee,
        jobCount: typeof data.jobCount === 'number' ? data.jobCount : 0,
        trialsRemaining: typeof data.localMileTrialsRemaining === 'number' ? data.localMileTrialsRemaining : null,
        dateLeadEntered: dateEntered,
        trialStartedAt: trialStartedDate,
        trialEndedAt: trialEndedDate,
        signedUpAt: signedUpDate,
        endReason,
        endReasonCategory,
        state: sanitizeString(data.state),
        city: sanitizeString(data.city),
      };
    });

    const payload = {
      records,
      generatedAt: new Date().toISOString(),
      totalRecords: records.length,
    };

    memoryCacheMap.set('localmile_trials_v3', {
      timestamp: Date.now(),
      data: payload,
    });

    return NextResponse.json(payload);
  } catch (error: any) {
    console.error('[localmile-trials reporting API] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to load LocalMile Free Trial reporting data' },
      { status: 500 }
    );
  }
}
