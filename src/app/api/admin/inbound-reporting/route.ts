import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

interface CacheEntry {
  timestamp: number;
  data: {
    leads: any[];
    companies: any[];
    activities: any[];
    appointments: any[];
    users: string[];
  };
}

// In-memory cache keyed by startISO (5-minute TTL)
const memoryCacheMap = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000;

const LEAD_SELECT_FIELDS = [
  'prospectPlusId',
  'companyName',
  'accountManagerAssigned',
  'salesRepAssigned',
  'assignedToDialerAt',
  'status',
  'customerStatus',
  'netsuiteLeadStatus',
  'statusReason',
  'reason',
  'cancellationReason',
  'statusReasonDetails',
  'bucket',
  'originalBucket',
  'wasInbound',
  'wasInboundBucket',
  'bucketHistory',
  'customerSource',
  'source',
  'leadSource',
  'campaign',
  'customerCampaign',
  'inboundDetails',
  'inboundPageUrl',
  'pageURL',
  'pageUrl',
  'sourcePageUrl',
  'dateLeadEntered',
  'createdAt',
  'acceptedAt',
  'dateRegistrationSent',
  'registrationSentAt',
  'firstJobCreatedAt',
  'dateSigned',
  'signedAt',
  'wonAt',
  'lostAt',
  'archivedAt',
  'franchisee',
  'fieldSales',
  'address',
  'city',
  'state',
  'customerPhone',
  'customerServiceEmail',
  'discoveryData',
  'interestedIn',
  'leadType',
  'scfLinks',
  'selectedServiceOption',
  'sofDetails',
  'weeklyParcels',
  'emails',
  'isDuplicate',
  'jobCount',
  'localMileTrialsRemaining',
];

const ACTIVITY_SELECT_FIELDS = [
  'author',
  'callId',
  'date',
  'duration',
  'event',
  'notes',
  'status',
  'type',
];

const APPOINTMENT_SELECT_FIELDS = [
  'leadId',
  'date',
  'duedate',
  'appointmentDate',
  'starttime',
  'createdAt',
  'appointmentStatus',
  'notes',
  'assignedTo',
  'amName',
  'dialerAssigned',
  'acceptedAt',
];

function serializeValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    if (typeof val.toDate === 'function') {
      const d = val.toDate();
      return isNaN(d.getTime()) ? null : d.toISOString();
    }
    if (val instanceof Date) {
      return isNaN(val.getTime()) ? null : val.toISOString();
    }
    if (Array.isArray(val)) {
      return val.map(serializeValue);
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function isInboundDoc(l: Record<string, any>): boolean {
  const currentBucket = (l.bucket || '').toLowerCase();
  if (currentBucket === 'inbound') return true;
  if (
    (l.originalBucket || '').toLowerCase() === 'inbound' ||
    l.wasInbound === true ||
    l.wasInboundBucket === true
  ) {
    return true;
  }
  if (
    Array.isArray(l.bucketHistory) &&
    l.bucketHistory.some(
      (bh: any) =>
        (bh?.oldBucket || '').toLowerCase() === 'inbound' ||
        (bh?.newBucket || '').toLowerCase() === 'inbound'
    )
  ) {
    return true;
  }

  const sourceStr = (l.customerSource || l.source || l.leadSource || '').toLowerCase().trim();
  if (
    sourceStr === 'website' ||
    !!l.inboundDetails ||
    !!l.inboundPageUrl ||
    !!l.pageURL
  ) {
    return true;
  }
  return false;
}

async function runInBatches<T, R>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkResults = await Promise.all(chunk.map(fn));
    results.push(...chunkResults);
  }
  return results;
}

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireUser(req, { disallowedRoles: ['user', 'franchisee'] });
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const startDateParam = searchParams.get('startDate');
    const forceRefresh = searchParams.get('refresh') === 'true';

    const now = Date.now();
    const defaultLimit = new Date();
    defaultLimit.setDate(defaultLimit.getDate() - 60);
    let startISO = defaultLimit.toISOString();

    if (startDateParam) {
      const parsedStart = new Date(startDateParam);
      if (!isNaN(parsedStart.getTime())) {
        startISO = parsedStart.toISOString();
      }
    }

    const cacheKey = startISO;
    const cachedEntry = memoryCacheMap.get(cacheKey);
    if (!forceRefresh && cachedEntry && now - cachedEntry.timestamp < CACHE_TTL_MS) {
      return NextResponse.json({
        success: true,
        cached: true,
        cachedAt: new Date(cachedEntry.timestamp).toISOString(),
        data: cachedEntry.data,
      });
    }

    const db = getFirestore(adminApp);

    // 1. Fetch leads, companies (entered >= startISO, projected fields), and users in parallel
    const [leadsSnap, companiesSnap, usersSnap] = await Promise.all([
      db
        .collection('leads')
        .where('dateLeadEntered', '>=', startISO)
        .select(...LEAD_SELECT_FIELDS)
        .get(),
      db
        .collection('companies')
        .where('dateLeadEntered', '>=', startISO)
        .select(...LEAD_SELECT_FIELDS)
        .get(),
      db
        .collection('users')
        .select('firstName', 'lastName', 'displayName')
        .get()
        .catch(() => ({ docs: [] as any[] })),
    ]);

    const processDoc = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
      const raw = serializeValue(doc.data());
      const history =
        Array.isArray(raw.bucketHistory) && raw.bucketHistory.length > 0
          ? raw.bucketHistory
          : [];
      return { id: doc.id, ...raw, bucketHistory: history };
    };

    const fetchedLeads = leadsSnap.docs.map(processDoc).filter(isInboundDoc);
    const fetchedCompanies = companiesSnap.docs.map(processDoc).filter(isInboundDoc);

    const userList = usersSnap.docs
      .map((doc: any) => {
        const data = doc.data();
        return `${data.firstName || ''} ${data.lastName || ''}`.trim() || data.displayName;
      })
      .filter(Boolean);

    // 2. Fetch activity & appointments subcollections ONLY for the inbound leads/companies
    //    instead of scanning the entire database with collectionGroup.
    const parentRefs: Array<{ id: string; ref: FirebaseFirestore.DocumentReference }> = [];
    const seenIds = new Set<string>();

    // Prefer companies over leads if duplicate ID exists, matching client leadMap behavior
    for (const comp of fetchedCompanies) {
      if (!seenIds.has(comp.id)) {
        seenIds.add(comp.id);
        parentRefs.push({ id: comp.id, ref: db.collection('companies').doc(comp.id) });
      }
    }
    for (const lead of fetchedLeads) {
      if (!seenIds.has(lead.id)) {
        seenIds.add(lead.id);
        parentRefs.push({ id: lead.id, ref: db.collection('leads').doc(lead.id) });
      }
    }

    const subcollectionResults = await runInBatches(parentRefs, 50, async ({ id, ref }) => {
      const [actSnap, apptSnap] = await Promise.all([
        ref
          .collection('activity')
          .where('date', '>=', startISO)
          .select(...ACTIVITY_SELECT_FIELDS)
          .get()
          .catch(() => ({ docs: [] as any[] })),
        ref
          .collection('appointments')
          .select(...APPOINTMENT_SELECT_FIELDS)
          .get()
          .catch(() => ({ docs: [] as any[] })),
      ]);

      const acts = actSnap.docs.map((d: any) => ({
        ...serializeValue(d.data()),
        id: d.id,
        leadId: id,
      }));

      const appts = apptSnap.docs.map((d: any) => {
        const data = serializeValue(d.data());
        return {
          id: d.id,
          ...data,
          leadId: data?.leadId || id,
        };
      });

      return { acts, appts };
    });

    const activities: any[] = [];
    const appointments: any[] = [];
    for (const res of subcollectionResults) {
      activities.push(...res.acts);
      appointments.push(...res.appts);
    }

    const payload = {
      leads: fetchedLeads,
      companies: fetchedCompanies,
      activities,
      appointments,
      users: userList,
    };

    memoryCacheMap.set(cacheKey, {
      timestamp: now,
      data: payload,
    });

    return NextResponse.json({
      success: true,
      cached: false,
      data: payload,
    });
  } catch (error: any) {
    console.error('[API /admin/inbound-reporting] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to load inbound reporting data',
      },
      { status: 500 }
    );
  }
}
