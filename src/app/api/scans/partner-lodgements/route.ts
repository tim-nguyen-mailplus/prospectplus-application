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
  'connote_numbers',
  'manifested_at',
  'weight',
  'order_number',
  'sync_date',
  'latest_scan_at',
  'scans',
  'real_time_status',
  'operator_ns_id',
  'customer_ns_id',
  'franchisee_name',
  'customer_name',
];

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const searchQuery = (searchParams.get('search') || '').trim();
    const dateRange = (searchParams.get('dateRange') || 'this_month').trim();
    const customDate = (searchParams.get('customDate') || '').trim();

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
      } else if (dateRange === 'custom' && customDate) {
        const startD = new Date(`${customDate}T00:00:00.000Z`);
        startD.setDate(startD.getDate() - 1);
        actualStart = startD;
        const endD = new Date(`${customDate}T23:59:59.999Z`);
        endD.setDate(endD.getDate() + 1);
        actualEnd = endD;
      } else {
        actualStart = new Date(now.getFullYear(), now.getMonth() - 6, 1);
      }

      const queryStart = new Date(actualStart);
      if (dateRange !== 'all' && dateRange !== 'custom') {
        queryStart.setDate(queryStart.getDate() - 7);
      }

      const queryStartIso = queryStart.toISOString();
      const actualEndIso = actualEnd ? actualEnd.toISOString() : null;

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
                if (actualEndIso && latestScanAt && latestScanAt > actualEndIso) return;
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
          if (actualEndIso) {
            cq = cq.where('latest_scan_at', '<=', actualEndIso);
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
        if (actualEndIso) {
          q = q.where('latest_scan_at', '<=', actualEndIso);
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
      if (!searchQuery && dateRange !== 'all' && dateRange !== 'custom' && startMs !== null) {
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
      packages: matchedPkgs,
      partnerLocationMap,
      companyMap,
      totalScannedInPeriod: rawPkgs.length,
    });
  } catch (error) {
    console.error('Error in partner-lodgements API:', error);
    return NextResponse.json({ error: 'Failed to load partner location lodgements' }, { status: 500 });
  }
}
