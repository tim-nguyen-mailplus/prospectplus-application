import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import {
  isFranchiseeRole,
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
} from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface ScanRecord {
  scan_type: string;
  courier: string;
  updated_at: string;
  customer_ns_id?: string;
  delivery_speed?: string;
}

interface PackageRecord {
  code: string;
  order_number: string;
  sync_date: string;
  scans: ScanRecord[];
  latest_scan_at?: string;
}

interface CompanyMapEntry {
  id: string;
  prospectPlusId?: string;
  name: string;
  franchisee: string;
  franchisee_id?: string | number;
  type: 'companies' | 'leads';
  contactName?: string;
  phone?: string;
  email?: string;
  csCalled?: boolean;
  csCallCount?: number;
  lastContactedDate?: string | null;
}

interface CustomerStats {
  id: string;
  prospectPlusId?: string;
  companyId?: string;
  type?: 'companies' | 'leads';
  name: string;
  franchisee: string;
  franchisee_id?: string | number;
  contactName?: string;
  phone?: string;
  email?: string;
  csCalled?: boolean;
  csCallCount?: number;
  lastContactedDate?: string | null;
  allTimeBarcodes: number;
  currentWeekScans: number;
  currentMonthScans: number;
  weeklyAverage: number;
  monthlyAverage: number;
  deliverySpeeds: Record<string, number>;
  lastScanDate: string | null;
  lastContact?: {
    date: string | null;
    type: string | null;
    author: string | null;
    notes: string | null;
  } | null;
}

// In-memory cache variables
let cache: {
  packages: PackageRecord[];
  timestamp: number;
} | null = null;

const franchiseePackageCache = new Map<
  string,
  {
    packages: PackageRecord[];
    timestamp: number;
  }
>();

const CACHE_DURATION_MS = 5 * 60 * 1000; // 5 minutes

const parseDateString = (dateStr: string) => {
  if (!dateStr) return new Date(NaN);
  if (typeof dateStr !== 'string') return new Date(dateStr);
  
  if (dateStr.match(/^\d{2}-\d{2}-\d{4}/)) {
    const [dd, mm, yyyy] = dateStr.split('T')[0].split(' ')[0].split('-');
    return new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
  }
  
  if (dateStr.match(/^\d{2}\/\d{2}\/\d{4}/)) {
    const [dd, mm, yyyy] = dateStr.split(' ')[0].split('/');
    return new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
  }

  return new Date(dateStr);
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const startDateParam = searchParams.get('startDate');
  const endDateParam = searchParams.get('endDate');
  const rangeParam = searchParams.get('range');
  const refreshParam = searchParams.get('refresh') === 'true';
  const uidParam = (searchParams.get('uid') || '').trim();
  const franchiseeParam = (searchParams.get('franchisee') || '').trim();
  const franchiseeIdParam = (searchParams.get('franchiseeId') || '').trim();
  const isFranchiseeParam = searchParams.get('isFranchisee') === 'true';
  const validRanges = ['today', 'yesterday', 'this_week', 'last_7', 'last_30', 'this_month', 'last_month', 'prev_and_this_month'];

  const db = getFirestore(adminApp);

  try {
    let userProfile: UserProfile | null = null;
    if (uidParam) {
      try {
        const userSnap = await db.collection('users').doc(uidParam).get();
        if (userSnap.exists) {
          userProfile = { uid: uidParam, ...(userSnap.data() as any) } as UserProfile;
        }
      } catch (e) {
        console.warn('Failed to load user profile in top-users API:', e);
      }
    }

    const effectiveIsFranchisee = isFranchiseeParam || isFranchiseeRole(userProfile);

    // 1. Try to read from pre-cached range document in Firestore (skip if explicit refresh requested or franchisee-scoped)
    if (!effectiveIsFranchisee && !refreshParam && rangeParam && validRanges.includes(rangeParam)) {
      try {
        const cachedDoc = await db.collection('reports')
          .doc('top_users')
          .collection('ranges')
          .doc(rangeParam)
          .get();

        if (cachedDoc.exists) {
          const data = cachedDoc.data();
          if (data && data.customers) {
            return NextResponse.json({
              customers: data.customers,
              cachedAt: data.cachedAt || new Date().toISOString()
            });
          }
        }
      } catch (err) {
        console.error(`Failed to read top-users cache for range ${rangeParam}:`, err);
        // Fall back to live query
      }
    }

    const now = Date.now();

    // Determine search window dynamically to avoid fetching unnecessary historic documents
    let limitDays = 35;
    if (startDateParam) {
      const start = new Date(startDateParam);
      if (!isNaN(start.getTime())) {
        const diffDays = Math.ceil((now - start.getTime()) / (1000 * 60 * 60 * 24));
        limitDays = Math.max(diffDays + 5, 7);
      }
    } else if (rangeParam) {
      if (rangeParam === 'today' || rangeParam === 'yesterday') limitDays = 3;
      else if (rangeParam === 'this_week' || rangeParam === 'last_7') limitDays = 10;
      else if (rangeParam === 'prev_and_this_month' || rangeParam === 'last_month') limitDays = 65;
      else limitDays = 35;
    }

    const limitDate = new Date(now - limitDays * 24 * 60 * 60 * 1000);
    const limitDateStr = limitDate.toISOString();

    const statsMap: Record<string, CustomerStats> = {};
    const franchiseeCompanyMap: Record<string, CompanyMapEntry> = {};
    const franchiseeCompanyByNameMap: Record<string, CompanyMapEntry> = {};
    let packages: PackageRecord[] = [];
    let preCachedGlobalCustomers: CustomerStats[] = [];

    if (effectiveIsFranchisee) {
      const activeFromProfile = getActiveFranchiseeForUser(userProfile);
      let targetFranName = franchiseeParam || activeFromProfile.name || '';
      let targetFranId = franchiseeIdParam || activeFromProfile.id || '';
      if (targetFranId === 'default') targetFranId = '';

      // If neither franchisee name nor id was resolved yet, look up from franchisees collection by user uid/email
      if (!targetFranName && !targetFranId && (uidParam || userProfile?.email)) {
        try {
          const frSnap = await db.collection('franchisees').get();
          const uEmail = (userProfile?.email || '').toLowerCase().trim();
          for (const fDoc of frSnap.docs) {
            const fData = fDoc.data() || {};
            const fEmail = String(fData.email || fData.linkedUserEmail || '').toLowerCase().trim();
            const linkedIds: string[] = Array.isArray(fData.linkedUserIds) ? fData.linkedUserIds : [];
            if ((uEmail && fEmail === uEmail) || (uidParam && (fData.currentOwnerUserId === uidParam || linkedIds.includes(uidParam)))) {
              targetFranName = String(fData.name || '').trim();
              targetFranId = String(fData.internalId || fDoc.id || '').trim();
              if (targetFranName) break;
            }
          }
        } catch (e) {
          console.warn('Failed to resolve franchisee from franchisees collection:', e);
        }
      }

      const scopedProfile: Partial<UserProfile> = {
        ...(userProfile || {}),
        role: 'Franchisee',
        activeRole: 'Franchisee',
        franchisee: targetFranName || userProfile?.franchisee,
        franchiseeId: targetFranId || userProfile?.franchiseeId,
        franchiseeInternalId: targetFranId || userProfile?.franchiseeInternalId,
        activeFranchiseeId: targetFranId || (userProfile as any)?.activeFranchiseeId,
        linkedFranchisees: targetFranName
          ? [
              {
                franchiseeId: targetFranId,
                franchiseeName: targetFranName,
                relationship: 'owner',
              },
            ]
          : userProfile?.linkedFranchisees,
        linkedFranchiseeIds: targetFranId ? [targetFranId] : userProfile?.linkedFranchiseeIds,
      };

      const COMPANY_SELECT_FIELDS = [
        'internalid',
        'internalId',
        'companyName',
        'company_name',
        'name',
        'franchisee',
        'franchiseeName',
        'franchisee_id',
        'franchiseeId',
        'franchiseeInternalId',
        'linkedFranchisees',
        'prospectPlusId',
        'contacts',
        'discoveryData',
        'contactPerson',
        'contactName',
        'customerPhone',
        'phone',
        'customerServiceEmail',
        'email',
        'csCalled',
        'csCallCount',
        'lastContactedDate',
      ];

      const candidateQueries: Promise<{ snap: any; type: 'companies' | 'leads' } | null>[] = [];
      const addCollectionQueries = (colName: 'companies' | 'leads') => {
        if (targetFranName) {
          candidateQueries.push(
            db.collection(colName).where('franchisee', '==', targetFranName).select(...COMPANY_SELECT_FIELDS).get().then(snap => ({ snap, type: colName })).catch(() => null)
          );
        }
        if (targetFranId) {
          candidateQueries.push(
            db.collection(colName).where('franchisee_id', '==', targetFranId).select(...COMPANY_SELECT_FIELDS).get().then(snap => ({ snap, type: colName })).catch(() => null),
            db.collection(colName).where('franchiseeId', '==', targetFranId).select(...COMPANY_SELECT_FIELDS).get().then(snap => ({ snap, type: colName })).catch(() => null)
          );
          if (!isNaN(Number(targetFranId))) {
            const numId = Number(targetFranId);
            candidateQueries.push(
              db.collection(colName).where('franchisee_id', '==', numId).select(...COMPANY_SELECT_FIELDS).get().then(snap => ({ snap, type: colName })).catch(() => null),
              db.collection(colName).where('franchiseeId', '==', numId).select(...COMPANY_SELECT_FIELDS).get().then(snap => ({ snap, type: colName })).catch(() => null)
            );
          }
        }
      };

      addCollectionQueries('companies');
      addCollectionQueries('leads');

      const registerFranchiseeDoc = (doc: any, type: 'companies' | 'leads') => {
        const data = doc.data();
        if (!isCustomerLinkedToLoggedInFranchisee(data, scopedProfile)) return;

        const internalId = data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : String(doc.id);
        const prospectPlusId = data.prospectPlusId || doc.id;
        const primaryContact = data.contacts && data.contacts.length > 0 ? data.contacts[0] : null;
        const contactName = primaryContact?.name || data.discoveryData?.personSpokenWithName || data.contactPerson || data.contactName || '';
        const phone = data.customerPhone || primaryContact?.phone || data.phone || '';
        const email = data.customerServiceEmail || primaryContact?.email || data.email || '';
        const cName = data.companyName || data.company_name || data.name || 'Unknown Company';

        const entry: CompanyMapEntry = {
          id: doc.id,
          prospectPlusId,
          name: cName,
          franchisee: data.franchisee || data.franchiseeName || targetFranName || 'Unassigned',
          franchisee_id: data.franchisee_id || data.franchiseeId || data.franchiseeInternalId || targetFranId || '',
          type,
          contactName,
          phone,
          email,
          csCalled: data.csCalled || false,
          csCallCount: data.csCallCount || 0,
          lastContactedDate: data.lastContactedDate || null,
        };

        franchiseeCompanyMap[internalId] = entry;
        if (data.internalId) franchiseeCompanyMap[String(data.internalId)] = entry;
        franchiseeCompanyMap[doc.id] = entry;
        if (cName && cName !== 'Unknown Company') {
          franchiseeCompanyByNameMap[cName.toLowerCase().trim()] = entry;
        }
      };

      // Also read the pre-cached range doc in parallel if available
      const preCachedRangePromise =
        rangeParam && validRanges.includes(rangeParam)
          ? db.collection('reports').doc('top_users').collection('ranges').doc(rangeParam).get().catch(() => null)
          : Promise.resolve(null);

      const [queryResults, cachedRangeDoc] = await Promise.all([
        candidateQueries.length > 0 ? Promise.all(candidateQueries) : Promise.resolve([]),
        preCachedRangePromise,
      ]);

      queryResults.forEach(res => {
        if (!res || !res.snap) return;
        res.snap.docs.forEach((doc: any) => registerFranchiseeDoc(doc, res.type));
      });

      // Lightweight fallback on companies collection only (never full leads scan) if exact queries returned 0 docs
      if (Object.keys(franchiseeCompanyMap).length === 0) {
        const allCompSnap = await db.collection('companies').select(...COMPANY_SELECT_FIELDS).get().catch(() => null);
        if (allCompSnap) {
          allCompSnap.docs.forEach((doc: any) => registerFranchiseeDoc(doc, 'companies'));
        }
      }

      if (cachedRangeDoc && cachedRangeDoc.exists) {
        const cData = cachedRangeDoc.data();
        if (cData && Array.isArray(cData.customers)) {
          preCachedGlobalCustomers = cData.customers.filter((c: CustomerStats) => {
            if (!c || !c.name || c.name === 'Unlinked Customer') return false;
            if (franchiseeCompanyMap[String(c.id)] || (c.companyId && franchiseeCompanyMap[String(c.companyId)])) {
              return true;
            }
            return isCustomerLinkedToLoggedInFranchisee(c as any, scopedProfile);
          });
        }
      }

      // Fetch packages scoped ONLY to this franchisee (never download all global packages across Australia!)
      const franCacheKey = `${targetFranName.toLowerCase()}|${targetFranId}`;
      const cachedFranPkgs = franchiseePackageCache.get(franCacheKey);
      if (!refreshParam && cachedFranPkgs && now - cachedFranPkgs.timestamp < CACHE_DURATION_MS) {
        packages = cachedFranPkgs.packages;
      } else {
        const pkgMap = new Map<string, PackageRecord>();
        const pkgQueries: Promise<any>[] = [];

        if (targetFranName) {
          pkgQueries.push(
            db.collection('packages')
              .where('franchisee_name', '==', targetFranName)
              .select('scans', 'sync_date', 'latest_scan_at', 'customer_name', 'franchisee_name')
              .get()
              .catch(() => null)
          );
        }

        // Also query by customer_name in chunks of 30 using the (customer_name, latest_scan_at) composite index
        const uniqueCustomerNames = Array.from(
          new Set(
            Object.values(franchiseeCompanyMap)
              .map(c => c.name?.trim())
              .filter((n): n is string => Boolean(n && n !== 'Unknown Company'))
          )
        ).slice(0, 150);

        for (let i = 0; i < uniqueCustomerNames.length; i += 30) {
          const nameChunk = uniqueCustomerNames.slice(i, i + 30);
          pkgQueries.push(
            db.collection('packages')
              .where('customer_name', 'in', nameChunk)
              .where('latest_scan_at', '>=', limitDateStr)
              .select('scans', 'sync_date', 'latest_scan_at', 'customer_name', 'franchisee_name')
              .get()
              .catch(() => null)
          );
        }

        if (pkgQueries.length > 0) {
          const pkgSnaps = await Promise.all(pkgQueries);
          pkgSnaps.forEach(snap => {
            if (!snap || snap.empty) return;
            snap.docs.forEach((d: any) => {
              pkgMap.set(d.id, d.data() as PackageRecord);
            });
          });
        }

        packages = Array.from(pkgMap.values());
        franchiseePackageCache.set(franCacheKey, {
          packages,
          timestamp: now,
        });
      }
    } else {
      // Non-franchisee global flow: Refresh cache if expired, empty, or explicit refresh requested
      if (!cache || (now - cache.timestamp > CACHE_DURATION_MS) || refreshParam) {
        const packagesSnap = await db.collection('packages')
          .where('latest_scan_at', '>=', limitDateStr)
          .select('scans', 'sync_date', 'latest_scan_at')
          .get();

        packages = packagesSnap.docs.map(doc => doc.data() as PackageRecord);

        cache = {
          packages,
          timestamp: now
        };
      } else {
        packages = cache.packages;
      }
    }

    // Parse date ranges
    let today = new Date();
    today.setHours(23, 59, 59, 999);

    let startDate = new Date(0);
    let endDate = new Date(today);

    if (startDateParam) {
      startDate = new Date(startDateParam);
      startDate.setHours(0, 0, 0, 0);
    }
    if (endDateParam) {
      endDate = new Date(endDateParam);
      endDate.setHours(23, 59, 59, 999);
    }

    const t = endDate.getTime();
    const currentWeekStart = t - 7 * 24 * 60 * 60 * 1000;
    const currentMonthStart = t - 30 * 24 * 60 * 60 * 1000;
    
    const weeklyAvgStart = t - 35 * 24 * 60 * 60 * 1000;
    const weeklyAvgEnd = currentWeekStart;
    
    const monthlyAvgStart = t - 120 * 24 * 60 * 60 * 1000;
    const monthlyAvgEnd = currentMonthStart;

    packages.forEach(pkg => {
      const hasExcludedScan = pkg.scans?.some(scan => {
        const type = scan.scan_type?.toLowerCase() || '';
        return type.includes('allocate') || type.includes('stockzee');
      });
      if (hasExcludedScan) return;

      let customerNsId: string | null = null;
      if (pkg.scans && pkg.scans.length > 0) {
        const scanWithNsId = pkg.scans.find(s => s.customer_ns_id);
        if (scanWithNsId && scanWithNsId.customer_ns_id) {
          customerNsId = String(scanWithNsId.customer_ns_id);
        }
      }

      if (effectiveIsFranchisee) {
        let matchedEntry = customerNsId ? franchiseeCompanyMap[customerNsId] : undefined;
        if (!matchedEntry && (pkg as any).customer_name) {
          matchedEntry = franchiseeCompanyByNameMap[String((pkg as any).customer_name).toLowerCase().trim()];
          if (matchedEntry && !customerNsId) {
            customerNsId = matchedEntry.id;
          }
        }
        if (!matchedEntry || !customerNsId) {
          return;
        }
      } else {
        if (!customerNsId) return;
      }

      if (!statsMap[customerNsId]) {
        statsMap[customerNsId] = {
          id: String(customerNsId),
          name: 'Unlinked Customer',
          franchisee: 'Unassigned',
          allTimeBarcodes: 0,
          currentWeekScans: 0,
          currentMonthScans: 0,
          weeklyAverage: 0,
          monthlyAverage: 0,
          deliverySpeeds: {},
          lastScanDate: null
        };
      }

      let scanDate = parseDateString(pkg.latest_scan_at || '');
      if (isNaN(scanDate.getTime())) {
        scanDate = parseDateString(pkg.sync_date);
      }
      if (isNaN(scanDate.getTime()) && pkg.scans && pkg.scans.length > 0) {
        scanDate = parseDateString(pkg.scans[0].updated_at);
      }

      if (!isNaN(scanDate.getTime())) {
        const st = scanDate.getTime();

        const currentLastScan = statsMap[customerNsId].lastScanDate ? new Date(statsMap[customerNsId].lastScanDate!) : null;
        if (!currentLastScan || scanDate > currentLastScan) {
          statsMap[customerNsId].lastScanDate = scanDate.toISOString();
        }

        if (st >= startDate.getTime() && st <= endDate.getTime()) {
          statsMap[customerNsId].allTimeBarcodes += 1;
          
          const seenSpeeds = new Set<string>();
          pkg.scans?.forEach(s => {
            if (s.delivery_speed && !seenSpeeds.has(s.delivery_speed)) {
              seenSpeeds.add(s.delivery_speed);
              statsMap[customerNsId].deliverySpeeds[s.delivery_speed] = (statsMap[customerNsId].deliverySpeeds[s.delivery_speed] || 0) + 1;
            }
          });
        }

        if (st >= currentWeekStart && st <= t) {
          statsMap[customerNsId].currentWeekScans += 1;
        } else if (st >= weeklyAvgStart && st < weeklyAvgEnd) {
          statsMap[customerNsId].weeklyAverage += 0.25;
        }

        if (st >= currentMonthStart && st <= t) {
          statsMap[customerNsId].currentMonthScans += 1;
        } else if (st >= monthlyAvgStart && st < monthlyAvgEnd) {
          statsMap[customerNsId].monthlyAverage += 1/3;
        }
      }
    });

    // Merge any pre-cached global top customers belonging to this franchisee that weren't already in statsMap
    if (effectiveIsFranchisee && preCachedGlobalCustomers.length > 0) {
      preCachedGlobalCustomers.forEach(c => {
        if (!statsMap[c.id]) {
          statsMap[c.id] = { ...c };
        }
      });
    }

    // Filter and extract top 100
    const top100 = Object.values(statsMap)
      .filter(stat => stat.allTimeBarcodes > 0 || stat.weeklyAverage > 0 || stat.monthlyAverage > 0)
      .sort((a, b) => b.allTimeBarcodes - a.allTimeBarcodes)
      .slice(0, 100);

    // Fetch company/lead details for only the top 100 customers
    const top100NsIds = top100.map(s => s.id);
    const companyMap: Record<string, CompanyMapEntry> = effectiveIsFranchisee ? { ...franchiseeCompanyMap } : {};

    if (!effectiveIsFranchisee && top100NsIds.length > 0) {
      const companyPromises = [];
      const leadPromises = [];

      for (let i = 0; i < top100NsIds.length; i += 30) {
        const chunk = top100NsIds.slice(i, i + 30);
        const chunkNum = chunk.map(id => Number(id)).filter(id => !isNaN(id));

        companyPromises.push(db.collection('companies').where(FieldPath.documentId(), 'in', chunk).get());
        if (chunkNum.length > 0) {
          companyPromises.push(db.collection('companies').where('internalid', 'in', chunkNum).get());
        }
        leadPromises.push(db.collection('leads').where(FieldPath.documentId(), 'in', chunk).get());
        if (chunkNum.length > 0) {
          leadPromises.push(db.collection('leads').where('internalid', 'in', chunkNum).get());
        }
      }

      const [cSnaps, lSnaps] = await Promise.all([
        Promise.all(companyPromises),
        Promise.all(leadPromises)
      ]);

      const processDocs = (snaps: any[], type: 'companies' | 'leads') => {
        snaps.forEach(snap => {
          snap.docs.forEach((doc: any) => {
            const data = doc.data();
            const internalId = String(data.internalid || doc.id);
            const prospectPlusId = data.prospectPlusId || doc.id;
            const primaryContact = data.contacts && data.contacts.length > 0 ? data.contacts[0] : null;
            const contactName = primaryContact?.name || data.discoveryData?.personSpokenWithName || data.contactPerson || data.contactName || '';
            const phone = data.customerPhone || primaryContact?.phone || data.phone || '';
            const email = data.customerServiceEmail || primaryContact?.email || data.email || '';

            const entry: CompanyMapEntry = {
              id: doc.id,
              prospectPlusId,
              name: data.companyName || 'Unknown Company',
              franchisee: data.franchisee || 'Unassigned',
              franchisee_id: data.franchisee_id || data.franchiseeId || data.franchiseeInternalId || '',
              type,
              contactName,
              phone,
              email,
              csCalled: data.csCalled || false,
              csCallCount: data.csCallCount || 0,
              lastContactedDate: data.lastContactedDate || null
            };

            companyMap[internalId] = entry;
            companyMap[doc.id] = entry;
          });
        });
      };

      processDocs(cSnaps, 'companies');
      processDocs(lSnaps, 'leads');
    }

    if (top100NsIds.length > 0) {
      // Populate company details back into top100 stats
      top100.forEach(stat => {
        const company = companyMap[stat.id];
        if (company) {
          stat.companyId = company.id;
          stat.prospectPlusId = company.prospectPlusId;
          stat.type = company.type;
          stat.name = company.name;
          stat.franchisee = company.franchisee;
          stat.franchisee_id = company.franchisee_id;
          stat.contactName = company.contactName;
          stat.phone = company.phone;
          stat.email = company.email;
          stat.csCalled = company.csCalled;
          stat.csCallCount = company.csCallCount;
          stat.lastContactedDate = company.lastContactedDate;
        }
      });
    }

    // Fetch last activity for top 100 customers in parallel
    await Promise.all(top100.map(async (stat) => {
      if (!stat.companyId || !stat.type) {
        stat.lastContact = null;
        return;
      }
      try {
        const activitySnap = await db.collection(stat.type)
          .doc(stat.companyId)
          .collection('activity')
          .limit(3)
          .get();

        if (!activitySnap.empty) {
          const activities = activitySnap.docs.map(d => d.data());
          activities.sort((a: any, b: any) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
          const act = activities[0];
          stat.lastContact = {
            date: act.date || null,
            type: act.type || null,
            author: act.author || null,
            notes: act.notes || null
          };
        } else {
          stat.lastContact = null;
        }
      } catch (err) {
        console.error(`Failed to fetch activity for ${stat.companyId}`, err);
        stat.lastContact = null;
      }
    }));

    // Save to Firestore ranges cache if we computed a global preset range (never overwrite with franchisee-scoped subset)
    if (!effectiveIsFranchisee && rangeParam && validRanges.includes(rangeParam)) {
      try {
        await db.collection('reports')
          .doc('top_users')
          .collection('ranges')
          .doc(rangeParam)
          .set({
            customers: top100,
            cachedAt: new Date(now).toISOString()
          });
      } catch (err) {
        console.error(`Failed to update top-users Firestore cache for range ${rangeParam}:`, err);
      }
    }

    return NextResponse.json({
      customers: top100,
      cachedAt: new Date(now).toISOString()
    });
  } catch (error) {
    console.error('Failed to aggregate top users:', error);
    if (!isFranchiseeParam && rangeParam && validRanges.includes(rangeParam)) {
      try {
        const cachedDoc = await db.collection('reports')
          .doc('top_users')
          .collection('ranges')
          .doc(rangeParam)
          .get();

        if (cachedDoc.exists) {
          const data = cachedDoc.data();
          if (data && data.customers) {
            return NextResponse.json({
              customers: data.customers,
              cachedAt: data.cachedAt || new Date().toISOString()
            });
          }
        }
      } catch (fallbackErr) {
        console.error(`Fallback cache read failed for range ${rangeParam}:`, fallbackErr);
      }
    }
    return NextResponse.json({ error: 'Failed to aggregate top users' }, { status: 500 });
  }
}
