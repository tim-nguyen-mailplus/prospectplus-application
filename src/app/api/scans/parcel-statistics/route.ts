import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import {
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';
import {
  aggregateParcelStatistics,
  normalizeAustralianState,
  resolvePeriodRange,
  type RawParcelInput,
} from '@/lib/parcel-statistics-helper';
import type { ParcelGranularity, ParcelStatisticsResponse } from '@/lib/parcel-statistics-types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface CompanyMeta {
  id: string;
  name: string;
  industry?: string;
  franchisee: string;
  franchisee_id?: string | number;
  franchiseeId?: string | number;
  franchiseeInternalId?: string | number;
  linkedFranchisees?: any[];
  state?: string;
}

interface MetadataCache {
  companyById: Map<string, CompanyMeta>;
  companyByName: Map<string, CompanyMeta>;
  franchiseeStateMap: Map<string, string>;
  franchiseesList: string[];
  timestamp: number;
}

let metadataCache: MetadataCache | null = null;
const METADATA_TTL_MS = 15 * 60 * 1000;

interface ResponseCacheEntry {
  data: ParcelStatisticsResponse;
  timestamp: number;
}

const responseCache = new Map<string, ResponseCacheEntry>();
const RESPONSE_TTL_MS = 5 * 60 * 1000;

async function getMetadata(db: FirebaseFirestore.Firestore, forceRefresh: boolean): Promise<MetadataCache> {
  if (!forceRefresh && metadataCache && Date.now() - metadataCache.timestamp < METADATA_TTL_MS) {
    return metadataCache;
  }

  const [compSnap, franSnap] = await Promise.all([
    db
      .collection('companies')
      .select(
        'internalid',
        'internalId',
        'companyName',
        'industry',
        'franchisee',
        'franchiseeName',
        'franchisee_id',
        'franchiseeId',
        'franchiseeInternalId',
        'linkedFranchisees',
        'state',
        'address'
      )
      .get(),
    db.collection('franchisees').select('name', 'franchiseeName', 'state').get(),
  ]);

  const companyById = new Map<string, CompanyMeta>();
  const companyByName = new Map<string, CompanyMeta>();
  const franchiseeSet = new Set<string>();
  const franchiseeStateMap = new Map<string, string>();

  franSnap.docs.forEach((doc) => {
    const d = doc.data();
    const fname = (d.franchiseeName || d.name || '').toString().trim();
    if (fname) {
      franchiseeSet.add(fname);
      if (d.state) {
        franchiseeStateMap.set(fname.toLowerCase(), String(d.state).trim());
      }
    }
  });

  compSnap.docs.forEach((doc) => {
    const d = doc.data();
    const fran = (d.franchisee || d.franchiseeName || '').toString().trim();
    if (fran && fran.toLowerCase() !== 'unassigned') {
      franchiseeSet.add(fran);
    }
    const meta: CompanyMeta = {
      id: doc.id,
      name: (d.companyName || 'Unknown Company').toString().trim(),
      industry: d.industry ? String(d.industry).trim() : undefined,
      franchisee: fran || 'Unassigned',
      franchisee_id: d.franchisee_id || d.franchiseeId || d.franchiseeInternalId || '',
      franchiseeId: d.franchiseeId || d.franchisee_id || '',
      franchiseeInternalId: d.franchiseeInternalId || '',
      linkedFranchisees: d.linkedFranchisees,
      state: d.state || d.address?.state || undefined,
    };

    companyById.set(doc.id, meta);
    if (d.internalid !== undefined && d.internalid !== null && d.internalid !== '') {
      companyById.set(String(d.internalid), meta);
    }
    if (d.internalId !== undefined && d.internalId !== null && d.internalId !== '') {
      companyById.set(String(d.internalId), meta);
    }
    if (meta.name) {
      companyByName.set(meta.name.toLowerCase(), meta);
    }
  });

  const franchiseesList = Array.from(franchiseeSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  metadataCache = {
    companyById,
    companyByName,
    franchiseeStateMap,
    franchiseesList,
    timestamp: Date.now(),
  };

  return metadataCache;
}

function parseScanDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;

  // Handle DD-MM-YYYY or DD/MM/YYYY (with optional time)
  const dmyMatch = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})(?:[T,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (dmyMatch) {
    const [, dd, mm, yyyy, hh = '00', min = '00', ss = '00'] = dmyMatch;
    const d = new Date(`${yyyy}-${mm}-${dd}T${hh.padStart(2, '0')}:${min}:${ss}`);
    return isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function parseWeightKg(rawWeight: unknown): number | null {
  if (typeof rawWeight === 'number' && !isNaN(rawWeight)) return rawWeight;
  if (typeof rawWeight === 'string') {
    const cleaned = rawWeight.replace(/[^0-9.]/g, '');
    const parsed = parseFloat(cleaned);
    if (!isNaN(parsed)) return parsed;
  }
  return null;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const granularityParam = (searchParams.get('granularity') || 'monthly').toLowerCase() as ParcelGranularity;
    const granularity: ParcelGranularity = ['weekly', 'monthly', 'quarterly', 'yearly', 'custom'].includes(
      granularityParam
    )
      ? granularityParam
      : 'monthly';

    const periodKey = searchParams.get('periodKey');
    const startDateParam = searchParams.get('startDate');
    const endDateParam = searchParams.get('endDate');
    const franchiseeFilter = (searchParams.get('franchisee') || 'all').trim();
    const customerFilter = (searchParams.get('customer') || '').trim().toLowerCase();
    const topNRaw = Number(searchParams.get('topN') || '20');
    const topN = [10, 20, 50].includes(topNRaw) ? topNRaw : 20;
    const forceRefresh = searchParams.get('refresh') === 'true';

    const db = getFirestore(adminApp);

    // Resolve authenticated user & franchisee role scoping
    let userProfile: UserProfile | null = null;
    const authHeader = request.headers.get('Authorization');
    const activeRoleHeader = request.headers.get('X-Active-Role');
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const decoded = await getAuth(adminApp).verifyIdToken(authHeader.substring(7));
        const userDoc = await db.collection('users').doc(decoded.uid).get();
        if (userDoc.exists) {
          userProfile = { uid: decoded.uid, ...(userDoc.data() as any) };
          if (activeRoleHeader) {
            userProfile = { ...userProfile, activeRole: activeRoleHeader } as UserProfile;
          }
        }
      } catch (err) {
        console.warn('Token verification failed in parcel-statistics API:', err);
      }
    }

    const effectiveIsFranchisee = userProfile ? isFranchiseeRole(userProfile) : false;
    const activeFran = userProfile ? getActiveFranchiseeForUser(userProfile) : null;
    const effectiveFranchiseeFilter = effectiveIsFranchisee
      ? activeFran?.name || 'unassigned'
      : franchiseeFilter;

    const period = resolvePeriodRange(granularity, periodKey, startDateParam, endDateParam);
    const cacheKey = `${granularity}|${period.startDateIso}|${period.endDateIso}|${effectiveFranchiseeFilter}|${customerFilter}|${topN}`;

    if (!forceRefresh) {
      const cached = responseCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < RESPONSE_TTL_MS) {
        return NextResponse.json(cached.data);
      }
    }

    const meta = await getMetadata(db, forceRefresh);

    // Query packages within the resolved window (with a 2-day buffer on latest_scan_at)
    const bufferStart = new Date(period.start);
    bufferStart.setUTCDate(bufferStart.getUTCDate() - 2);
    const bufferEnd = new Date(period.end);
    bufferEnd.setUTCDate(bufferEnd.getUTCDate() + 2);

    const selectFields = [
      'code',
      'customer_name',
      'customerInternalId',
      'franchisee_name',
      'manifested_at',
      'latest_scan_at',
      'weight',
      'scans',
    ];

    let query: FirebaseFirestore.Query = db
      .collection('packages')
      .where('latest_scan_at', '>=', bufferStart.toISOString())
      .where('latest_scan_at', '<=', bufferEnd.toISOString());

    if (effectiveIsFranchisee && activeFran?.name) {
      query = query.where('franchisee_name', '==', activeFran.name);
    } else if (effectiveFranchiseeFilter && effectiveFranchiseeFilter.toLowerCase() !== 'all') {
      query = query.where('franchisee_name', '==', effectiveFranchiseeFilter);
    }

    const parcels: RawParcelInput[] = [];
    const seenCodes = new Set<string>();

    for await (const doc of query.select(...selectFields).stream()) {
      const d = (doc as any).data();
      const code = d.code || (doc as any).id;
      if (seenCodes.has(code)) continue;
      seenCodes.add(code);

      const scans: any[] = Array.isArray(d.scans) ? d.scans : [];
      const latestScan = scans.length > 0 ? scans[scans.length - 1] : null;
      const firstScan = scans.length > 0 ? scans[0] : null;

      // Use the latest scan date from scans[] (or latest_scan_at), falling back to manifested_at only if no scan date exists
      let eventDate: Date | null = null;
      for (const s of scans) {
        const parsed = parseScanDate(s?.updated_at);
        if (parsed && (!eventDate || parsed > eventDate)) {
          eventDate = parsed;
        }
      }
      const latestScanAtDate = parseScanDate(d.latest_scan_at);
      if (latestScanAtDate && (!eventDate || latestScanAtDate > eventDate)) {
        eventDate = latestScanAtDate;
      }
      if (!eventDate) {
        eventDate = parseScanDate(d.manifested_at);
      }
      if (!eventDate || eventDate < period.start || eventDate > period.end) {
        continue;
      }

      const nsId =
        d.customerInternalId ||
        latestScan?.customer_ns_id ||
        firstScan?.customer_ns_id ||
        '';
      const compMeta =
        (nsId ? meta.companyById.get(String(nsId)) : undefined) ||
        (d.customer_name ? meta.companyByName.get(String(d.customer_name).toLowerCase().trim()) : undefined);

      if (effectiveIsFranchisee && userProfile && compMeta) {
        if (!isCustomerLinkedToLoggedInFranchisee(compMeta as any, userProfile)) {
          continue;
        }
      }

      const customerName =
        compMeta?.name ||
        (d.customer_name ? String(d.customer_name).trim() : '') ||
        'Unknown Customer';

      if (customerFilter && !customerName.toLowerCase().includes(customerFilter)) {
        continue;
      }

      const franchiseeName =
        (d.franchisee_name ? String(d.franchisee_name).trim() : '') ||
        compMeta?.franchisee ||
        undefined;

      const originStateRaw =
        compMeta?.state ||
        (franchiseeName ? meta.franchiseeStateMap.get(franchiseeName.toLowerCase()) : undefined) ||
        firstScan?.sender_state ||
        undefined;

      const destState = latestScan?.state || firstScan?.state || undefined;
      const destSuburb = latestScan?.receiver_suburb || firstScan?.receiver_suburb || undefined;
      const destPostcode = latestScan?.post_code || firstScan?.post_code || undefined;

      // Fallback state normalization check to ensure clean values
      const normalizedOrigin = normalizeAustralianState(originStateRaw, null) || undefined;

      parcels.push({
        customerKey: compMeta?.id || (nsId ? `ns_${nsId}` : customerName.toLowerCase()),
        customerName,
        industry: compMeta?.industry,
        franchiseeName,
        originState: normalizedOrigin,
        destinationSuburb: destSuburb,
        destinationState: destState,
        destinationPostcode: destPostcode,
        eventDateIso: eventDate.toISOString(),
        weightKg: parseWeightKg(d.weight),
      });
    }

    const { summaryAll, customers, topSharePct } = aggregateParcelStatistics(parcels, topN, granularity);

    const payload: ParcelStatisticsResponse = {
      summaryAll,
      customers,
      meta: {
        granularity,
        periodLabel: period.periodLabel,
        startDateIso: period.startDateIso,
        endDateIso: period.endDateIso,
        totalParcels: parcels.length,
        topN,
        topSharePct,
        franchisees: meta.franchiseesList,
        generatedAt: new Date().toISOString(),
      },
    };

    responseCache.set(cacheKey, { data: payload, timestamp: Date.now() });
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Error in GET /api/scans/parcel-statistics:', error);
    return NextResponse.json({ error: 'Failed to load parcel statistics' }, { status: 500 });
  }
}
