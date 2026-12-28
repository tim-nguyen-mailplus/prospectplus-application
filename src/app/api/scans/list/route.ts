import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getQuickDateRange } from '@/lib/utils';
import {
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import type { Operator, UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface CompanyMeta {
  id: string;
  name: string;
  franchisee?: string;
  franchisee_id?: string | number;
  franchiseeId?: string | number;
  franchiseeInternalId?: string | number;
  linkedFranchisees?: any[];
  prospectPlusId?: string;
  entityId?: string;
}

interface MetadataCache {
  companyById: Record<string, CompanyMeta>;
  operatorById: Record<string, Operator>;
  partnerLocationMap: Record<string, { id: string; name: string }>;
  timestamp: number;
}

let metadataCache: MetadataCache | null = null;
const METADATA_TTL_MS = 15 * 60 * 1000;

async function getMetadata(db: FirebaseFirestore.Firestore): Promise<MetadataCache> {
  if (metadataCache && Date.now() - metadataCache.timestamp < METADATA_TTL_MS) {
    return metadataCache;
  }

  const [compSnap, leadSnap, opSnap, pLocSnap] = await Promise.all([
    db
      .collection('companies')
      .select(
        'internalid',
        'internalId',
        'companyName',
        'company_name',
        'name',
        'franchisee',
        'franchiseeName',
        'franchisee_name',
        'franchisee_id',
        'franchiseeId',
        'franchiseeInternalId',
        'linkedFranchisees',
        'prospectPlusId',
        'entityId'
      )
      .get(),
    db
      .collection('leads')
      .select(
        'internalid',
        'internalId',
        'companyName',
        'company_name',
        'name',
        'franchisee',
        'franchiseeName',
        'franchisee_name',
        'franchisee_id',
        'franchiseeId',
        'franchiseeInternalId',
        'linkedFranchisees',
        'prospectPlusId',
        'entityId'
      )
      .get(),
    db.collection('operators').get(),
    db.collection('partner_locations').select('internalId', 'name').get(),
  ]);

  const companyById: Record<string, CompanyMeta> = {};
  const processCompanySnap = (snap: FirebaseFirestore.QuerySnapshot) => {
    snap.docs.forEach((doc) => {
      const data = doc.data();
      const keys = [
        data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : null,
        data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : null,
        doc.id,
      ].filter(Boolean) as string[];

      const meta: CompanyMeta = {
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

      keys.forEach((key) => {
        companyById[key] = meta;
      });
    });
  };

  processCompanySnap(leadSnap);
  processCompanySnap(compSnap);

  const operatorById: Record<string, Operator> = {};
  opSnap.docs.forEach((doc) => {
    operatorById[doc.id] = { ...(doc.data() as Operator), internalId: doc.id };
  });

  const partnerLocationMap: Record<string, { id: string; name: string }> = {};
  pLocSnap.docs.forEach((doc) => {
    const data = doc.data();
    const key = String(data.internalId || doc.id);
    partnerLocationMap[key] = { id: doc.id, name: data.name || 'Unknown Location' };
  });

  metadataCache = {
    companyById,
    operatorById,
    partnerLocationMap,
    timestamp: Date.now(),
  };

  return metadataCache;
}

export async function GET(request: Request) {
  try {
    const db = getFirestore(adminApp);
    const authHeader = request.headers.get('Authorization');
    const activeRoleHeader = request.headers.get('X-Active-Role');

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let userProfile: UserProfile | null = null;
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(authHeader.substring(7));
      const userDoc = await db.collection('users').doc(decoded.uid).get();
      if (userDoc.exists) {
        userProfile = { uid: decoded.uid, ...(userDoc.data() as any) };
        if (activeRoleHeader) {
          userProfile = { ...userProfile, activeRole: activeRoleHeader } as UserProfile;
        }
      }
    } catch {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const barcode = (searchParams.get('barcode') || '').trim();
    const connote = (searchParams.get('connote') || '').trim();
    const dateRange = (searchParams.get('dateRange') || 'this_month').trim();
    const customDate = (searchParams.get('customDate') || '').trim();
    const cursorDocId = (searchParams.get('cursor') || '').trim();
    const pageSizeRaw = Number(searchParams.get('pageSize') || '1000');
    const pageSize = Math.min(Math.max(Number.isFinite(pageSizeRaw) ? pageSizeRaw : 1000, 50), 2500);

    const isFranchisee = userProfile ? isFranchiseeRole(userProfile) : false;
    const metadata = await getMetadata(db);

    let pkgs: any[] = [];
    let nextCursorDocId: string | null = null;
    let hasMore = false;

    if (barcode) {
      const snap = await db.collection('packages').where('code', '==', barcode).get();
      pkgs = snap.docs.map((doc) => ({ _docId: doc.id, ...doc.data() }));
    } else if (connote) {
      const snap = await db
        .collection('packages')
        .where('connote_numbers', 'array-contains', connote)
        .get();
      pkgs = snap.docs.map((doc) => ({ _docId: doc.id, ...doc.data() }));
    } else {
      const rangeNameMap: Record<string, string> = {
        today: 'Today',
        yesterday: 'Yesterday',
        this_week: 'This Week',
        last_week: 'Last Week',
        this_month: 'This Month',
        last_month: 'Last Month',
      };

      let queryStartIso: string | null = null;
      let queryEndIso: string | null = null;

      if (dateRange !== 'all' && dateRange !== 'custom') {
        const mappedName = rangeNameMap[dateRange];
        if (mappedName) {
          const range = getQuickDateRange(mappedName);
          const start = new Date(range.from);
          start.setDate(start.getDate() - 30);
          queryStartIso = start.toISOString();
        }
      } else if (dateRange === 'custom' && customDate) {
        const startD = new Date(`${customDate}T00:00:00.000Z`);
        startD.setDate(startD.getDate() - 1);
        queryStartIso = startD.toISOString();
        const endD = new Date(`${customDate}T23:59:59.999Z`);
        endD.setDate(endD.getDate() + 1);
        queryEndIso = endD.toISOString();
      }

      if (isFranchisee && userProfile) {
        const activeFranchisee = getActiveFranchiseeForUser(userProfile);
        const targetFranName = (activeFranchisee.name || '').trim();
        const pkgMap = new Map<string, any>();

        if (targetFranName) {
          const [franSnap, compSnap] = await Promise.all([
            db
              .collection('packages')
              .where('franchisee_name', '==', targetFranName)
              .limit(pageSize)
              .get(),
            db.collection('companies').where('franchisee', '==', targetFranName).get(),
          ]);

          franSnap.docs.forEach((doc) => {
            const data = doc.data();
            const latestScan = data.latest_scan_at || data.sync_date || '';
            if (queryStartIso && latestScan && latestScan < queryStartIso) return;
            if (queryEndIso && latestScan && latestScan > queryEndIso) return;
            pkgMap.set(doc.id, { _docId: doc.id, ...data });
          });

          const customerNames: string[] = [];
          compSnap.docs.forEach((doc) => {
            const d = doc.data();
            if (d.companyName && isCustomerLinkedToLoggedInFranchisee(d, userProfile)) {
              customerNames.push(d.companyName);
            }
          });

          const chunkPromises: Promise<void>[] = [];
          for (let i = 0; i < customerNames.length; i += 30) {
            const chunk = customerNames.slice(i, i + 30);
            if (chunk.length === 0) continue;
            let cq: FirebaseFirestore.Query = db
              .collection('packages')
              .where('customer_name', 'in', chunk);
            if (queryStartIso) {
              cq = cq.where('latest_scan_at', '>=', queryStartIso);
            }
            if (queryEndIso) {
              cq = cq.where('latest_scan_at', '<=', queryEndIso);
            }
            cq = cq.orderBy('latest_scan_at', 'desc').limit(pageSize);
            chunkPromises.push(
              cq.get().then((snap) => {
                snap.docs.forEach((doc) => {
                  pkgMap.set(doc.id, { _docId: doc.id, ...doc.data() });
                });
              })
            );
          }
          await Promise.all(chunkPromises);
        }

        pkgs = Array.from(pkgMap.values())
          .sort((a, b) => {
            const aTime = a.latest_scan_at || a.sync_date || '';
            const bTime = b.latest_scan_at || b.sync_date || '';
            return bTime.localeCompare(aTime);
          })
          .slice(0, pageSize);
      } else {
        let q: FirebaseFirestore.Query = db.collection('packages');
        if (queryStartIso) {
          q = q.where('latest_scan_at', '>=', queryStartIso);
        }
        if (queryEndIso) {
          q = q.where('latest_scan_at', '<=', queryEndIso);
        }
        q = q.orderBy('latest_scan_at', 'desc');

        if (cursorDocId) {
          const cursorSnap = await db.collection('packages').doc(cursorDocId).get();
          if (cursorSnap.exists) {
            q = q.startAfter(cursorSnap);
          }
        }

        const snap = await q.limit(pageSize + 1).get();
        hasMore = snap.docs.length > pageSize;
        const docsToReturn = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        pkgs = docsToReturn.map((doc) => ({ _docId: doc.id, ...doc.data() }));
        if (hasMore && docsToReturn.length > 0) {
          nextCursorDocId = docsToReturn[docsToReturn.length - 1].id;
        }
      }
    }

    // Extract only the company & operator metadata referenced by this batch
    const referencedCompanies: Record<string, CompanyMeta> = {};
    const referencedOperators: Record<string, Operator> = {};

    pkgs.forEach((pkg) => {
      let customerNsId = pkg.customer_ns_id;
      if (!customerNsId && Array.isArray(pkg.scans) && pkg.scans.length > 0) {
        const scanWithNsId = pkg.scans.find((s: any) => s.customer_ns_id);
        if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id;
      }
      if (customerNsId && metadata.companyById[String(customerNsId)]) {
        referencedCompanies[String(customerNsId)] = metadata.companyById[String(customerNsId)];
      }

      let operatorNsId = pkg.operator_ns_id;
      if (!operatorNsId && Array.isArray(pkg.scans) && pkg.scans.length > 0) {
        const scanWithOpNsId = pkg.scans.find((s: any) => s.operator_ns_id);
        if (scanWithOpNsId) operatorNsId = scanWithOpNsId.operator_ns_id;
      }
      if (operatorNsId && metadata.operatorById[String(operatorNsId)]) {
        referencedOperators[String(operatorNsId)] = metadata.operatorById[String(operatorNsId)];
      }
    });

    return NextResponse.json({
      items: pkgs,
      companyMap: referencedCompanies,
      operatorMap: referencedOperators,
      partnerLocationMap: metadata.partnerLocationMap,
      nextCursorDocId,
      hasMore,
    });
  } catch (error: any) {
    console.error('Error in GET /api/scans/list:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to load scans list' },
      { status: 500 }
    );
  }
}
