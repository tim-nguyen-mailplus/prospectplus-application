import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getQuickDateRange } from '@/lib/utils';
import {
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import {
  classifyPartnerLodgementPackage,
  type PartnerLocationEntry,
  type PartnerPackageInput,
} from '@/lib/partner-lodgement-scans';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PACKAGE_SELECT_FIELDS = [
  'code',
  'connote_number',
  'manifested_at',
  'weight',
  'sync_date',
  'latest_scan_at',
  'scans',
  'real_time_status',
  'ghost_parcel',
  'customer_ns_id',
  'franchisee_name',
  'customer_name',
];

function compactObject<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== '') {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

/**
 * Projects a Firestore package document down to only the fields used by the
 * Partner Locations Lodgements UI, stripping heavy nested payloads (e.g.
 * tracking event histories inside `real_time_status` or unused `scans` fields)
 * so responses stay well below Cloud Run's 32 MiB limit.
 */
function projectPartnerPackage(raw: PartnerPackageInput): PartnerPackageInput {
  const scans = Array.isArray(raw.scans)
    ? raw.scans.map((s) =>
        compactObject({
          scan_type: s.scan_type,
          courier: s.courier,
          updated_at: s.updated_at,
          depot_id: s.depot_id,
          delivery_speed: s.delivery_speed,
          delivery_zone: s.delivery_zone,
          receiver_name: s.receiver_name,
          receiver_suburb: s.receiver_suburb,
          post_code: s.post_code,
          address1: s.address1,
          customer_ns_id: s.customer_ns_id,
          connote_number: s.connote_number,
          futile_reason: s.futile_reason,
        })
      )
    : undefined;

  const real_time_status = raw.real_time_status
    ? compactObject({
        status: raw.real_time_status.status,
        updated_at: raw.real_time_status.updated_at,
        first_external_scan_at: raw.real_time_status.first_external_scan_at,
        delivered: raw.real_time_status.delivered,
        last_location: raw.real_time_status.last_location,
        manual: raw.real_time_status.manual,
        manual_note: raw.real_time_status.manual_note,
        marked_by: raw.real_time_status.marked_by,
      })
    : undefined;

  const ghost_parcel = raw.ghost_parcel
    ? compactObject({
        is_ghost: raw.ghost_parcel.is_ghost,
        marked_at: raw.ghost_parcel.marked_at,
        marked_by: raw.ghost_parcel.marked_by,
        note: raw.ghost_parcel.note,
      })
    : undefined;

  return {
    code: raw.code,
    ...compactObject({
      connote_number: raw.connote_number,
      manifested_at: raw.manifested_at,
      weight: raw.weight,
      sync_date: raw.sync_date,
      customer_ns_id: raw.customer_ns_id,
      franchisee_name: raw.franchisee_name,
      customer_name: raw.customer_name,
    }),
    ...(scans && scans.length > 0 ? { scans } : {}),
    ...(real_time_status && Object.keys(real_time_status).length > 0 ? { real_time_status } : {}),
    ...(ghost_parcel && Object.keys(ghost_parcel).length > 0 ? { ghost_parcel } : {}),
  } as PartnerPackageInput;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const searchQuery = (searchParams.get('search') || '').trim();
    const dateRange = (searchParams.get('dateRange') || 'this_month').trim();
    const customDate = (searchParams.get('customDate') || '').trim();
    const startDateParam = (searchParams.get('startDate') || '').trim();
    const endDateParam = (searchParams.get('endDate') || '').trim();

    const db = getFirestore(adminApp);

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
        console.warn('Token verification failed in partner-lodgements API:', err);
      }
    }

    if (!userProfile) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const effectiveIsFranchisee = isFranchiseeRole(userProfile);
    const activeFran = effectiveIsFranchisee ? getActiveFranchiseeForUser(userProfile) : null;
    const targetFranName = (activeFran?.name || '').trim();

    // 1. Load partner locations map
    const partnerLocationMap: Record<string, PartnerLocationEntry> = {};
    const pLocSnap = await db.collection('partner_locations').get();
    pLocSnap.docs.forEach((doc) => {
      const data = doc.data();
      const key = String(data.internalId || doc.id || '');
      if (key) {
        partnerLocationMap[key] = { id: doc.id, name: data.name || 'Unknown Location' };
      }
    });

    let actualStart: Date | null = null;
    let actualEnd: Date | null = null;

    // 2. Query packages (all packages in period via Admin SDK .select)
    let rawPkgs: PartnerPackageInput[] = [];

    if (searchQuery) {
      const [barcodeSnap, connoteSnap] = await Promise.all([
        db
          .collection('packages')
          .where('code', '==', searchQuery)
          .select(...PACKAGE_SELECT_FIELDS)
          .get(),
        db
          .collection('packages')
          .where('connote_numbers', 'array-contains', searchQuery)
          .select(...PACKAGE_SELECT_FIELDS)
          .get(),
      ]);
      const seen = new Map<string, PartnerPackageInput>();
      barcodeSnap.docs.forEach((doc) => seen.set(doc.id, doc.data() as PartnerPackageInput));
      connoteSnap.docs.forEach((doc) => seen.set(doc.id, doc.data() as PartnerPackageInput));
      rawPkgs = Array.from(seen.values());
    } else {
      const rangeNameMap: Record<string, string> = {
        today: 'Today',
        yesterday: 'Yesterday',
        this_week: 'This Week',
        last_week: 'Last Week',
        this_month: 'This Month',
        last_month: 'Last Month',
      };

      const now = new Date();

      if (dateRange !== 'all' && dateRange !== 'custom') {
        const mappedName = rangeNameMap[dateRange];
        if (mappedName) {
          const range = getQuickDateRange(mappedName);
          actualStart = range.from;
          actualEnd = range.to;
        } else {
          actualStart = new Date(now.getFullYear(), now.getMonth(), 1);
        }
      } else if (dateRange === 'custom' && (startDateParam || customDate)) {
        const effectiveStartStr = startDateParam || customDate;
        const effectiveEndStr = endDateParam || startDateParam || customDate;
        const [sDate, eDate] =
          effectiveStartStr <= effectiveEndStr
            ? [effectiveStartStr, effectiveEndStr]
            : [effectiveEndStr, effectiveStartStr];
        // Australia/Sydney is UTC+10/+11; pad queryStart slightly and filter strictly by Sydney dayKey below
        actualStart = new Date(`${sDate}T00:00:00+11:00`);
        actualEnd = new Date(`${eDate}T23:59:59.999+11:00`);
      } else {
        actualStart = new Date(now.getFullYear(), now.getMonth() - 6, 1);
      }

      const queryStart = new Date(actualStart);
      if (dateRange !== 'all') {
        queryStart.setDate(queryStart.getDate() - 7);
      }

      const queryEnd = actualEnd ? new Date(actualEnd) : null;
      if (queryEnd && dateRange !== 'all') {
        queryEnd.setDate(queryEnd.getDate() + 30);
      }

      const queryStartIso = queryStart.toISOString();
      const queryEndIso = queryEnd ? queryEnd.toISOString() : null;

      if (effectiveIsFranchisee && targetFranName) {
        const pkgMap = new Map<string, PartnerPackageInput>();
        const queries: Promise<void>[] = [];

        queries.push(
          db
            .collection('packages')
            .where('franchisee_name', '==', targetFranName)
            .select(...PACKAGE_SELECT_FIELDS)
            .get()
            .then((snap) => {
              snap.docs.forEach((doc) => {
                const data = doc.data() as PartnerPackageInput & { latest_scan_at?: string };
                const latestScanAt = data.latest_scan_at || data.sync_date || '';
                if (latestScanAt && latestScanAt < queryStartIso) return;
                if (queryEndIso && latestScanAt && latestScanAt > queryEndIso) return;
                pkgMap.set(doc.id, data);
              });
            })
        );

        const compSnap = await db
          .collection('companies')
          .where('franchisee', '==', targetFranName)
          .get();
        const customerNames: string[] = [];
        compSnap.docs.forEach((doc) => {
          const d = doc.data();
          if (d.companyName && isCustomerLinkedToLoggedInFranchisee(d, userProfile)) {
            customerNames.push(d.companyName);
          }
        });

        for (let i = 0; i < customerNames.length; i += 30) {
          const chunk = customerNames.slice(i, i + 30);
          if (chunk.length === 0) continue;
          let cq: FirebaseFirestore.Query = db
            .collection('packages')
            .where('customer_name', 'in', chunk)
            .where('latest_scan_at', '>=', queryStartIso);
          if (queryEndIso) {
            cq = cq.where('latest_scan_at', '<=', queryEndIso);
          }
          queries.push(
            cq
              .select(...PACKAGE_SELECT_FIELDS)
              .get()
              .then((snap) => {
                snap.docs.forEach((doc) => {
                  pkgMap.set(doc.id, doc.data() as PartnerPackageInput);
                });
              })
          );
        }

        await Promise.all(queries);
        rawPkgs = Array.from(pkgMap.values());
      } else {
        let q: FirebaseFirestore.Query = db
          .collection('packages')
          .where('latest_scan_at', '>=', queryStartIso);
        if (queryEndIso) {
          q = q.where('latest_scan_at', '<=', queryEndIso);
        }
        if (dateRange === 'all') {
          q = q.orderBy('latest_scan_at', 'desc').limit(15000);
        }
        const snap = await q.select(...PACKAGE_SELECT_FIELDS).get();
        rawPkgs = snap.docs.map((doc) => doc.data() as PartnerPackageInput);
      }
    }

    // 3. Filter to partner-lodged (depot_id present, excluding Futile) within the exact date window
    const startMs = actualStart ? actualStart.getTime() : null;
    const endMs = actualEnd ? actualEnd.getTime() : null;
    const matchedPkgs = rawPkgs.filter((pkg) => {
      const cls = classifyPartnerLodgementPackage(pkg, partnerLocationMap);
      if (!cls.isPartnerLodged || cls.isFutile) return false;
      if (!searchQuery && dateRange !== 'all' && startMs !== null) {
        const lodgementMs = cls.lodgementDate ? new Date(cls.lodgementDate).getTime() : NaN;
        if (Number.isNaN(lodgementMs)) return false;
        if (lodgementMs < startMs) return false;
        if (endMs !== null && lodgementMs > endMs) return false;
      }
      return true;
    });

    // 4. Hydrate company metadata for matched packages only
    const uniqueNsIds = new Set<string>();
    matchedPkgs.forEach((pkg) => {
      let nsId = pkg.customer_ns_id;
      if (!nsId && pkg.scans?.length) {
        const found = pkg.scans.find((s) => s.customer_ns_id);
        if (found) nsId = found.customer_ns_id;
      }
      if (nsId) uniqueNsIds.add(String(nsId));
    });

    const queryTerms: (string | number)[] = [];
    uniqueNsIds.forEach((id) => {
      queryTerms.push(id);
      const num = Number(id);
      if (!isNaN(num) && String(num) === id) queryTerms.push(num);
    });

    const companyMap: Record<string, any> = {};
    if (queryTerms.length > 0) {
      const promises: Promise<void>[] = [];
      const processSnap = (snap: FirebaseFirestore.QuerySnapshot) => {
        snap.docs.forEach((doc) => {
          const data = doc.data();
          const keys = [
            data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : null,
            data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : null,
            doc.id,
          ].filter(Boolean) as string[];
          keys.forEach((key) => {
            companyMap[key] = {
              id: doc.id,
              name: data.companyName || data.company_name || data.name || 'Unknown Company',
              franchisee: data.franchisee || data.franchiseeName || data.franchisee_name || '',
              franchisee_id: data.franchisee_id || data.franchiseeId || data.franchiseeInternalId || '',
              franchiseeId: data.franchiseeId || data.franchisee_id || '',
              franchiseeInternalId: data.franchiseeInternalId || '',
              linkedFranchisees: data.linkedFranchisees,
              prospectPlusId: data.prospectPlusId,
              entityId: data.entityId,
            };
          });
        });
      };

      for (let i = 0; i < queryTerms.length; i += 30) {
        const chunk = queryTerms.slice(i, i + 30);
        promises.push(db.collection('companies').where('internalid', 'in', chunk).get().then(processSnap));
        promises.push(db.collection('leads').where('internalid', 'in', chunk).get().then(processSnap));
      }
      await Promise.all(promises);
    }

    return NextResponse.json({
      packages: matchedPkgs.map(projectPartnerPackage),
      partnerLocationMap,
      companyMap,
      totalScannedInPeriod: rawPkgs.length,
    });
  } catch (error) {
    console.error('Error in partner-lodgements API:', error);
    return NextResponse.json({ error: 'Failed to load partner location lodgements' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const db = getFirestore(adminApp);
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let decodedUid = '';
    let markedBy = '';
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(authHeader.substring(7));
      decodedUid = decoded.uid;
      const userDoc = await db.collection('users').doc(decoded.uid).get();
      const userData = userDoc.exists ? (userDoc.data() as any) : null;
      markedBy = userData?.displayName || userData?.name || decoded.email || decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!decodedUid) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const action = body?.action as 'manual_scan' | 'mark_ghost' | undefined;
    const packageCode = String(body?.packageCode || '').trim();

    if (!packageCode || !action) {
      return NextResponse.json({ error: 'Missing packageCode or action' }, { status: 400 });
    }

    if (action === 'mark_ghost') {
      const markedAt = new Date().toISOString();
      const ghost_parcel = {
        is_ghost: true,
        marked_at: markedAt,
        marked_by: markedBy,
        note: body?.note ? String(body.note).trim() : null,
      };
      await db.collection('packages').doc(packageCode).set({ ghost_parcel }, { merge: true });
      return NextResponse.json({ ok: true, packageCode, ghost_parcel });
    }

    if (action === 'manual_scan') {
      const status = String(body?.status || '').trim();
      if (!status) {
        return NextResponse.json({ error: 'Missing scan status' }, { status: 400 });
      }
      const updatedAt = body?.scanTime ? new Date(body.scanTime).toISOString() : new Date().toISOString();
      const delivered = Boolean(body?.delivered) || status.toLowerCase().includes('delivered');
      const real_time_status = {
        status,
        delivered,
        estimated_delivery_date: null,
        last_location: body?.lastLocation ? String(body.lastLocation).trim() : null,
        updated_at: updatedAt,
        manual: true,
        manual_note: body?.note ? String(body.note).trim() : null,
        marked_by: markedBy,
      };
      await db.collection('packages').doc(packageCode).set({ real_time_status }, { merge: true });
      return NextResponse.json({ ok: true, packageCode, real_time_status });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (error) {
    console.error('Error in partner-lodgements POST API:', error);
    return NextResponse.json({ error: 'Failed to update barcode status' }, { status: 500 });
  }
}
