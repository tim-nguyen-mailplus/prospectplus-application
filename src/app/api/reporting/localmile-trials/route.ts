import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  TRIAL_SELECT_FIELDS,
  SIGNED_STATUSES,
  parseDateIso,
  computeDaysBetween,
  sanitizeString,
  isExcludedNonTrialEntity,
  classifySourceChannel,
  classifyAccessPath,
  classifyAccessOrigin,
  categorizeEndReason,
  fetchEndReasonsForRecords,
  fetchJobCadenceForRecords,
  fetchScfAttributionForRecords,
  type TrialReportRecord,
  type TrialStage,
} from '@/lib/reporting/trial-reporting-utils';

export const dynamic = 'force-dynamic';

interface CacheEntry {
  timestamp: number;
  data: any;
}

const memoryCacheMap = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 3 * 60 * 1000;

function isLocalMileTrialCandidate(data: any): boolean {
  if (isExcludedNonTrialEntity(data)) return false;

  const status = sanitizeString(data.customerStatus || data.status).toLowerCase();
  const campaign = sanitizeString(data.campaign || data.customerCampaign).toLowerCase();
  const utmCampaign = sanitizeString(data.attribution?.utmCampaign).toLowerCase();
  const pageUrl = sanitizeString(data.inboundPageUrl || data.pageUrl).toLowerCase();

  if (status.includes('shipmate') || campaign.includes('shipmate')) {
    return false;
  }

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

  if (data.isFiveFreeCollections === true || data.createLocalMileAccount === true) return true;
  if (data.localmileTrialInternalID || data.localMileRegistrationSentAt) return true;
  if (data.localMileTrialsRemaining !== undefined && data.localMileTrialsRemaining !== null) return true;
  if (data.localMileTrialStopped === true || data.localMileTrialCancelled === true || data.trialCancelledAt) {
    return true;
  }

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

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const forceRefresh = searchParams.get('refresh') === 'true';

    const cached = memoryCacheMap.get('localmile_trials_v7');
    if (!forceRefresh && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return NextResponse.json(cached.data);
    }

    const db = getFirestore(adminApp);

    const [leadsSnap, companiesSnap] = await Promise.all([
      db.collection('leads').select(...TRIAL_SELECT_FIELDS).get(),
      db.collection('companies').select(...TRIAL_SELECT_FIELDS).get(),
    ]);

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

    const endedTargets: { id: string; isCompanyDoc: boolean }[] = [];
    const startedTargets: { id: string; isCompanyDoc: boolean }[] = [];

    const preliminaries = Array.from(recordMap.values()).map(({ id, data, isCompanyDoc }) => {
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
        endedTargets.push({ id, isCompanyDoc });
      }
      if (hasStarted || (typeof data.jobCount === 'number' && data.jobCount > 0)) {
        startedTargets.push({ id, isCompanyDoc });
      }

      return { id, data, isCompanyDoc, status, isSignedUp, hasStarted, hasEnded };
    });

    const targetIdSet = new Set(recordMap.keys());
    const [activityReasonMap, jobCadenceMap, scfAttributionMap] = await Promise.all([
      fetchEndReasonsForRecords(db, endedTargets),
      fetchJobCadenceForRecords(db, startedTargets, 'localMileJobs'),
      fetchScfAttributionForRecords(db, targetIdSet),
    ]);

    const records: TrialReportRecord[] = preliminaries.map(
      ({ id, data, isCompanyDoc, status, isSignedUp, hasStarted, hasEnded }) => {
        const { channel, detail } = classifySourceChannel(data);
        const { accessOriginType, accessOriginMember } = classifyAccessOrigin(data, channel);
        const scfAttr = scfAttributionMap.get(id);

        let currentStage: TrialStage;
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
          ? explicitReason ||
            (data.localMileTrialsRemaining === 0
              ? 'Exhausted 5 free trial collections without signing up'
              : 'No reason logged')
          : '';

        const assignee =
          sanitizeString(data.accountManagerAssigned) ||
          sanitizeString(data.customerSuccessAssigned) ||
          sanitizeString(data.salesRepAssigned) ||
          sanitizeString(data.fieldRepAssigned) ||
          'Unassigned';

        const cadence = jobCadenceMap.get(id);
        const dateLeadEntered =
          parseDateIso(data.dateLeadEntered) ||
          parseDateIso(data.createdAt) ||
          parseDateIso(data.dateCreated) ||
          parseDateIso(data.localMileRegistrationSentAt);
        const trialStartedAt =
          parseDateIso(data.firstJobCreatedAt) ||
          cadence?.firstJobIso ||
          parseDateIso(data.trialStartedAt) ||
          parseDateIso(data.lastLocalMileJobCreatedAt);
        const lastJobAt =
          parseDateIso(data.lastLocalMileJobCreatedAt) ||
          cadence?.lastJobIso ||
          trialStartedAt;
        const trialEndedAt = parseDateIso(data.trialCancelledAt);
        const signedUpAt =
          parseDateIso(data.signedUpAt) ||
          parseDateIso(data.scfAcceptedAt) ||
          parseDateIso(data.convertedAt);
        const tncAcceptedAt =
          parseDateIso(data.localMileTnCAcceptedAt) ||
          parseDateIso(data.localMileTermsAcceptedAt);
        const registrationSentAt = parseDateIso(data.localMileRegistrationSentAt);
        const tncAccepted = Boolean(
          tncAcceptedAt ||
          data.localMileTermsAccepted === true ||
          data.localMileTermsAccepted === 'yes' ||
          status.toLowerCase() === 'localmile pending' ||
          hasStarted
        );
        const nowIso = new Date().toISOString();
        const accessAnchor = registrationSentAt || tncAcceptedAt || dateLeadEntered;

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
          accessOriginType,
          accessOriginMember,
          franchisee: sanitizeString(data.franchiseeName || data.franchisee) || 'Unassigned',
          franchiseeRaw: sanitizeString(data.franchisee),
          assignee,
          jobCount: typeof data.jobCount === 'number' ? data.jobCount : 0,
          trialsRemaining: typeof data.localMileTrialsRemaining === 'number' ? data.localMileTrialsRemaining : null,
          dateLeadEntered,
          trialStartedAt,
          trialEndedAt,
          signedUpAt,
          endReason,
          endReasonCategory,
          state: sanitizeString(data.state),
          city: sanitizeString(data.city),
          tncAccepted,
          tncAcceptedAt,
          registrationSentAt,
          daysSinceEntered: computeDaysBetween(dateLeadEntered, nowIso),
          daysToFirstJob: computeDaysBetween(dateLeadEntered, trialStartedAt),
          daysToSignUp: computeDaysBetween(trialStartedAt || dateLeadEntered, signedUpAt),
          daysAccessToTnc: computeDaysBetween(registrationSentAt, tncAcceptedAt),
          daysAccessToFirstJob: computeDaysBetween(accessAnchor, trialStartedAt),
          daysLastJobToOutcome: computeDaysBetween(lastJobAt, signedUpAt || trialEndedAt),
          avgDaysBetweenJobs: cadence?.avgDaysBetweenJobs ?? null,
          medianDaysBetweenJobs: cadence?.medianDaysBetweenJobs ?? null,
          daysJob1ToJob2: cadence?.daysJob1ToJob2 ?? null,
          daysJob2ToJob3: cadence?.daysJob2ToJob3 ?? null,
          nudgeCount: typeof data.localMileNudgeCount === 'number' ? data.localMileNudgeCount : 0,
          quoteSent: Boolean(data.quoteSentAt || scfAttr?.hasSentQuote),
          quoteSentBy:
            data.quoteSentAt || scfAttr?.hasSentQuote
              ? scfAttr?.quoteSentBy ||
                sanitizeString(data.salesRepAssigned) ||
                sanitizeString(data.accountManagerAssigned) ||
                sanitizeString(data.customerSuccessAssigned) ||
                'Unknown User'
              : '',
          scfAccepted: Boolean(data.scfAcceptedAt),
          signedUpBy: isSignedUp
            ? sanitizeString(data.signedUpAccountManager) ||
              scfAttr?.signedUpBy ||
              sanitizeString(data.accountManagerAssigned) ||
              sanitizeString(data.salesRepAssigned) ||
              sanitizeString(data.customerSuccessAssigned) ||
              sanitizeString(data.fieldRepAssigned) ||
              'Unknown User'
            : '',
          weeklyParcels: sanitizeString(data.discoveryData?.weeklyParcels),
          accessPath: classifyAccessPath(data, {
            status,
            isSignedUp,
            signedUpAt,
            registrationSentAt,
            trialStartedAt,
          }),
        };
      }
    );

    const payload = {
      records,
      generatedAt: new Date().toISOString(),
      totalRecords: records.length,
    };

    memoryCacheMap.set('localmile_trials_v7', {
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
