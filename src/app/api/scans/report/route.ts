import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getQuickDateRange } from '@/lib/utils';
import {
  isFranchiseeRole,
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
} from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface CompanyMetadataInfo {
  id: string;
  name: string;
  franchisee?: string;
  franchisee_id?: string | number;
  franchiseeId?: string | number;
  franchiseeInternalId?: string | number;
  linkedFranchisees?: any[];
  dateEntered?: string | null;
  createdAt?: string | null;
}

interface MetadataCache {
  partnerLocationMap: Record<string, { id: string, name: string }>;
  companyLookupMap: Map<string, CompanyMetadataInfo>;
  companyByNameMap: Map<string, CompanyMetadataInfo>;
  timestamp: number;
}

let metadataCache: MetadataCache | null = null;
const METADATA_CACHE_DURATION_MS = 15 * 60 * 1000; // 15 minutes

interface ResponseCacheEntry {
  data: any;
  timestamp: number;
}

const responseCache = new Map<string, ResponseCacheEntry>();
const RESPONSE_CACHE_DURATION_MS = 5 * 60 * 1000; // 5 minutes in memory

const SCANS_SUMMARY_FRESH_TTL_MS = 30 * 60 * 1000; // 30 minutes fresh
const SCANS_SUMMARY_STALE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours stale-while-revalidate
const inFlightSummaryRefresh = new Map<string, Promise<void>>();

interface PackagesCache {
  items: PackageRecord[];
  minDateIso: string;
  timestamp: number;
}

let packagesCache: PackagesCache | null = null;
let inFlightPackagesPromise: Promise<PackageRecord[]> | null = null;
const PACKAGES_CACHE_DURATION_MS = 5 * 60 * 1000; // 5 minutes in memory

function projectPackageRecord(raw: any): PackageRecord {
  const scans: ScanRecord[] = Array.isArray(raw.scans)
    ? raw.scans.map((s: any) => ({
        id: s.id,
        scan_type: s.scan_type,
        courier: s.courier,
        updated_at: s.updated_at,
        customer_ns_id: s.customer_ns_id,
        delivery_speed: s.delivery_speed,
        product_type: s.product_type,
        depot_id: s.depot_id,
      }))
    : [];
  return {
    code: raw.code,
    order_number: raw.order_number,
    sync_date: raw.sync_date,
    scans,
    real_time_status: raw.real_time_status
      ? {
          status: raw.real_time_status.status,
          last_location: raw.real_time_status.last_location,
          estimated_delivery_date: raw.real_time_status.estimated_delivery_date,
          updated_at: raw.real_time_status.updated_at,
        }
      : undefined,
    latest_scan_at: raw.latest_scan_at,
    franchisee_name: raw.franchisee_name,
    customer_name: raw.customer_name,
  };
}


interface ScanRecord {
  id: number;
  scan_type: string;
  courier: string;
  updated_at: string;
  customer_ns_id?: string;
  delivery_speed?: string;
  product_type?: string;
  depot_id?: string;
}

interface PackageRecord {
  code: string;
  order_number: string;
  sync_date: string;
  scans: ScanRecord[];
  real_time_status?: {
    status: string;
    last_location?: string;
    estimated_delivery_date?: string;
    updated_at: string;
  };
  latest_scan_at?: string;
  franchisee_name?: string;
  customer_name?: string;
  connote_number?: string;
  connote_numbers?: string[];
}

const AU_HOLIDAYS = [
  '2024-01-01', '2024-01-26', '2024-03-29', '2024-04-01', '2024-04-25', '2024-06-10', '2024-12-25', '2024-12-26',
  '2025-01-01', '2025-01-27', '2025-04-18', '2025-04-21', '2025-04-25', '2025-06-09', '2025-12-25', '2025-12-26',
  '2026-01-01', '2026-01-26', '2026-04-03', '2026-04-06', '2026-04-25', '2026-06-08', '2026-12-25', '2026-12-28',
  '2027-01-01', '2027-01-26', '2027-03-26', '2027-03-29', '2027-04-25', '2027-06-14', '2027-12-25', '2027-12-28'
];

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

const toYMD = (d: Date) => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const getFormattedDateDDMMYYYY = (dateString?: string) => {
  if (!dateString) return 'Unknown';
  const d = parseDateString(dateString);
  if (isNaN(d.getTime())) return 'Unknown';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${dd}-${mm}-${yyyy}`;
};

const addWorkingDays = (startDate: Date | string, days: number) => {
  let date = typeof startDate === 'string' ? parseDateString(startDate) : new Date(startDate);
  if (isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  let count = 0;
  while (count < days) {
    date.setDate(date.getDate() + 1);
    const dayOfWeek = date.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      if (!AU_HOLIDAYS.includes(toYMD(date))) {
        count++;
      }
    }
  }
  return date;
};

const getLocalIsoDate = (dateString?: string) => {
  if (!dateString) return 'Unknown';
  const d = parseDateString(dateString);
  if (isNaN(d.getTime())) return 'Unknown';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const getSortableTime = (str: string) => {
  if (!str) return 0;
  let d = new Date(str);
  if (!isNaN(d.getTime())) return d.getTime();
  const match = str.match(/^(\d{2})[-/](\d{2})[-/](\d{4})(?:[ T](\d{2}:\d{2}:\d{2}))?/);
  if (match) {
    d = new Date(`${match[3]}-${match[2]}-${match[1]}T${match[4] || '00:00:00'}`);
    if (!isNaN(d.getTime())) return d.getTime();
  }
  return 0;
};

const normalizeStatus = (status: string) => {
  if (!status) return 'Unknown';
  const lower = status.toLowerCase();
  
  if (lower.includes('in transit') || lower.includes('in_transit')) {
    return 'In Transit';
  }
  
  if (lower.includes('awaiting collection') || lower.includes('collection at') || lower.includes('ready for collection')) {
    return 'Awaiting Collection';
  }
  
  if (lower.includes('delivered') || lower.includes('collected')) {
    return 'Delivered / Collected';
  }
  
  if (lower.includes('onboard for delivery') || lower.includes('out for delivery')) {
    return 'Out for Delivery';
  }
  
  if (lower.includes('arrived at depot') || lower.includes('at depot') || lower.includes('facility')) {
    return 'At Facility / Depot';
  }
  
  if (lower.includes('exception') || lower.includes('delay') || lower.includes('lost') || lower.includes('alert') || lower.includes('attempt') || lower.includes('futile')) {
    return 'Exception / Delayed';
  }
  
  return status.replace(/_/g, ' ');
};

const getPeriods = (filterDateRange: string, customStartDate: string, customEndDate: string) => {
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  let currentStart = new Date(todayStart);
  let currentEnd = new Date(today);
  let prevStart = new Date(todayStart);
  let prevEnd = new Date(today);

  const normalized = filterDateRange?.toLowerCase().replace(/[^a-z0-9]/g, '');

  if (normalized === 'thismonth') {
    const range = getQuickDateRange('thismonth');
    currentStart = new Date(range.from);
    currentStart.setHours(0, 0, 0, 0);
    currentEnd = new Date(range.to);
    currentEnd.setHours(23, 59, 59, 999);
    
    const prevRange = getQuickDateRange('lastmonth');
    prevStart = new Date(prevRange.from);
    prevStart.setHours(0, 0, 0, 0);
    prevEnd = new Date(prevRange.to);
    prevEnd.setHours(23, 59, 59, 999);
  } else if (normalized === 'lastmonth') {
    const range = getQuickDateRange('lastmonth');
    currentStart = new Date(range.from);
    currentStart.setHours(0, 0, 0, 0);
    currentEnd = new Date(range.to);
    currentEnd.setHours(23, 59, 59, 999);
    
    const twoMonthsAgo = new Date(currentStart);
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 1);
    prevStart = new Date(twoMonthsAgo.getFullYear(), twoMonthsAgo.getMonth(), 1, 0, 0, 0, 0);
    prevEnd = new Date(twoMonthsAgo.getFullYear(), twoMonthsAgo.getMonth() + 1, 0, 23, 59, 59, 999);
  } else if (normalized === 'thisweek') {
    const range = getQuickDateRange('thisweek');
    currentStart = new Date(range.from);
    currentStart.setHours(0, 0, 0, 0);
    currentEnd = new Date(range.to);
    currentEnd.setHours(23, 59, 59, 999);
    
    const prevRange = getQuickDateRange('lastweek');
    prevStart = new Date(prevRange.from);
    prevStart.setHours(0, 0, 0, 0);
    prevEnd = new Date(prevRange.to);
    prevEnd.setHours(23, 59, 59, 999);
  } else if (filterDateRange && filterDateRange !== 'all' && filterDateRange !== 'custom') {
    const helperParam = filterDateRange === 'last_7' ? 'last7' : (filterDateRange === 'last_30' ? 'last30' : filterDateRange);
    const range = getQuickDateRange(helperParam);
    currentStart = new Date(range.from);
    currentStart.setHours(0, 0, 0, 0);
    currentEnd = new Date(range.to || range.from);
    currentEnd.setHours(23, 59, 59, 999);
    
    const diffTime = currentEnd.getTime() - currentStart.getTime();
    prevEnd = new Date(currentStart.getTime() - 1);
    prevStart = new Date(prevEnd.getTime() - diffTime);
  } else if (filterDateRange === 'custom') {
    if (customStartDate) {
      currentStart = new Date(customStartDate);
      currentStart.setHours(0,0,0,0);
    } else {
      currentStart = new Date(0);
    }
    if (customEndDate) {
      currentEnd = new Date(customEndDate);
      currentEnd.setHours(23,59,59,999);
    }
    const diffTime = currentEnd.getTime() - currentStart.getTime();
    prevEnd = new Date(currentStart.getTime() - 1);
    prevStart = new Date(prevEnd.getTime() - diffTime);
  } else { // 'all'
    currentStart = new Date(0);
    prevStart = new Date(0);
    prevEnd = new Date(0);
  }

  return { currentStart, currentEnd, prevStart, prevEnd };
};

const COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    // Filters
    const filterBarcode = searchParams.get('filterBarcode') || '';
    const filterConnoteNumber = searchParams.get('filterConnoteNumber') || '';
    const filterCustomer = searchParams.get('filterCustomer') || '';
    const filterUnlinked = searchParams.get('filterUnlinked') === 'true';
    const filterDateRange = searchParams.get('filterDateRange') || 'this_month';
    const customStartDate = searchParams.get('customStartDate') || '';
    const customEndDate = searchParams.get('customEndDate') || '';
    const refreshParam = searchParams.get('refresh') === 'true';
    const isBgRefresh = searchParams.get('bg') === '1';

    // Multi-select lists (comma-separated strings)
    const selectedSpeed = searchParams.get('selectedSpeed') ? searchParams.get('selectedSpeed')!.split(',').filter(Boolean) : [];
    const selectedScanType = searchParams.get('selectedScanType') ? searchParams.get('selectedScanType')!.split(',').filter(Boolean) : [];
    const selectedCourier = searchParams.get('selectedCourier') ? searchParams.get('selectedCourier')!.split(',').filter(Boolean) : [];
    const selectedFranchise = searchParams.get('selectedFranchise') ? searchParams.get('selectedFranchise')!.split(',').filter(Boolean) : [];

    // Franchisee scoping parameters
    const uidParam = (searchParams.get('uid') || '').trim();
    const franchiseeParam = (searchParams.get('franchisee') || '').trim();
    const franchiseeIdParam = (searchParams.get('franchiseeId') || '').trim();
    const isFranchiseeParam = searchParams.get('isFranchisee') === 'true';

    const now = new Date();
    const nowTime = now.getTime();

    const db = getFirestore(adminApp);

    let userProfile: UserProfile | null = null;
    const hasExplicitFranchiseeParams = isFranchiseeParam && Boolean(franchiseeParam) && Boolean(franchiseeIdParam);
    if (uidParam && !hasExplicitFranchiseeParams) {
      try {
        const userSnap = await db.collection('users').doc(uidParam).get();
        if (userSnap.exists) {
          userProfile = { uid: uidParam, ...(userSnap.data() as any) } as UserProfile;
        }
      } catch (e) {
        console.warn('Failed to load user profile in scans report API:', e);
      }
    }

    const effectiveIsFranchisee = isFranchiseeParam || isFranchiseeRole(userProfile);
    const activeFromProfile = getActiveFranchiseeForUser(userProfile);
    const targetFranName = franchiseeParam || activeFromProfile.name || '';
    const targetFranId = franchiseeIdParam || activeFromProfile.id || '';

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

    // Cache key for identical requests (isolated per franchisee when effectiveIsFranchisee is true)
    const cacheKey = `${effectiveIsFranchisee ? `fran:${uidParam}:${targetFranName}:${targetFranId}|` : ''}${filterBarcode}|${filterConnoteNumber}|${filterCustomer}|${filterUnlinked}|${filterDateRange}|${customStartDate}|${customEndDate}|${selectedSpeed.join(',')}|${selectedScanType.join(',')}|${selectedCourier.join(',')}|${selectedFranchise.join(',')}`;

    if (!refreshParam) {
      const cached = responseCache.get(cacheKey);
      if (cached && (nowTime - cached.timestamp < RESPONSE_CACHE_DURATION_MS)) {
        return NextResponse.json(cached.data);
      }
    } else {
      // Clear response cache on explicit refresh
      responseCache.clear();
    }

    const isDefaultPreset = (
      !effectiveIsFranchisee &&
      !filterBarcode &&
      !filterConnoteNumber &&
      !filterCustomer &&
      !filterUnlinked &&
      selectedSpeed.length === 0 &&
      selectedScanType.length === 0 &&
      selectedCourier.length === 0 &&
      selectedFranchise.length === 0 &&
      ['this_month', 'last_month', 'this_week', 'last_7', 'last_30', 'all'].includes(filterDateRange)
    );

    // Fast persistent cache check from Firestore for preset ranges (<80ms response) with Stale-While-Revalidate
    if (isDefaultPreset && !refreshParam && !isBgRefresh) {
      try {
        const cachedDoc = await db.collection('reports')
          .doc('scans_summary')
          .collection('ranges')
          .doc(filterDateRange)
          .get();

        if (cachedDoc.exists) {
          const cachedData = cachedDoc.data();
          if (
            cachedData &&
            cachedData.payload &&
            cachedData.cachedAt &&
            cachedData.payload?.metrics?.timelineByPeriod &&
            cachedData.payload?.metrics?.productTypeByPeriod &&
            cachedData.payload?.metrics?.customerRetentionByPeriod
          ) {
            const ageMs = nowTime - new Date(cachedData.cachedAt).getTime();
            if (ageMs < SCANS_SUMMARY_FRESH_TTL_MS) {
              responseCache.set(cacheKey, { data: cachedData.payload, timestamp: nowTime });
              return NextResponse.json(cachedData.payload);
            }
            if (ageMs < SCANS_SUMMARY_STALE_TTL_MS) {
              responseCache.set(cacheKey, { data: cachedData.payload, timestamp: nowTime });
              if (!inFlightSummaryRefresh.has(filterDateRange)) {
                const bgUrl = new URL(request.url);
                bgUrl.searchParams.set('bg', '1');
                bgUrl.searchParams.set('refresh', 'true');
                const refreshPromise = GET(new Request(bgUrl.toString()))
                  .then(() => undefined)
                  .catch((err) => {
                    console.warn('Background scans_summary SWR refresh failed:', err);
                  })
                  .finally(() => {
                    inFlightSummaryRefresh.delete(filterDateRange);
                  });
                inFlightSummaryRefresh.set(filterDateRange, refreshPromise);
              }
              return NextResponse.json(cachedData.payload);
            }
          }
        }
      } catch (err) {
        console.warn('Could not read from Firestore scans_summary cache:', err);
      }
    }

    // Determine query date range
    let dateLimit = new Date(now.getFullYear(), now.getMonth() - 1, 1); // default to start of previous month
    const { prevStart, currentStart, currentEnd, prevEnd } = getPeriods(filterDateRange, customStartDate, customEndDate);
    if (prevStart && !isNaN(prevStart.getTime()) && prevStart.getTime() > 0) {
      dateLimit = prevStart;
    }

    if (filterDateRange === 'all') {
      dateLimit = new Date(now.getFullYear(), now.getMonth() - 6, 1); // limit all-time to last 6 months to prevent crashing
    }

    // Shifting query limit date back by 3 days buffer for edge-case scan events,
    // and ensure at least 14 months of history so Week / Month / Quarter / Year chart views have complete data
    const chartHistoryStart = new Date(now.getFullYear() - 1, now.getMonth() - 2, 1, 0, 0, 0, 0);
    const queryDateLimit = new Date(dateLimit);
    if (filterDateRange !== 'all') {
      queryDateLimit.setDate(queryDateLimit.getDate() - 3);
    }
    if (queryDateLimit > chartHistoryStart) {
      queryDateLimit.setTime(chartHistoryStart.getTime());
    }

    // Pre-fetch partner locations and companies with in-memory caching
    let partnerLocationMap: Record<string, { id: string, name: string }>;
    let companyLookupMap: Map<string, CompanyMetadataInfo>;
    let companyByNameMap: Map<string, CompanyMetadataInfo>;

    if (!refreshParam && metadataCache && (nowTime - metadataCache.timestamp < METADATA_CACHE_DURATION_MS)) {
      partnerLocationMap = metadataCache.partnerLocationMap;
      companyLookupMap = metadataCache.companyLookupMap;
      companyByNameMap = metadataCache.companyByNameMap;
    } else {
      partnerLocationMap = {};
      companyLookupMap = new Map();
      companyByNameMap = new Map();

      // Only query partner_locations and companies (avoid loading 30,000 un-won leads which spiked RAM)
      const [pLocSnap, compSnap] = await Promise.all([
        db.collection('partner_locations').get(),
        db.collection('companies').select(
          'internalid',
          'internalId',
          'companyName',
          'franchisee',
          'franchiseeName',
          'franchisee_id',
          'franchiseeId',
          'franchiseeInternalId',
          'linkedFranchisees',
          'dateLeadEntered',
          'createdAt',
          'customerSince'
        ).get()
      ]);

      pLocSnap.docs.forEach((doc: any) => {
        const data = doc.data();
        if (data.internalId || doc.id) {
          const key = String(data.internalId || doc.id);
          partnerLocationMap[key] = { id: doc.id, name: data.name || 'Unknown Location' };
        }
      });

      compSnap.docs.forEach((doc: any) => {
        const data = doc.data();
        const info: CompanyMetadataInfo = {
          id: doc.id,
          name: data.companyName || 'Unknown Company',
          franchisee: data.franchisee || data.franchiseeName || 'Unassigned',
          franchisee_id: data.franchisee_id || data.franchiseeId || data.franchiseeInternalId || '',
          franchiseeId: data.franchiseeId || data.franchisee_id || '',
          franchiseeInternalId: data.franchiseeInternalId || '',
          linkedFranchisees: data.linkedFranchisees,
          dateEntered: data.dateLeadEntered || data.customerSince || null,
          createdAt: data.createdAt || null
        };
        if (data.internalid !== undefined && data.internalid !== null && data.internalid !== '') {
          companyLookupMap.set(String(data.internalid), info);
        }
        if (data.internalId !== undefined && data.internalId !== null && data.internalId !== '') {
          companyLookupMap.set(String(data.internalId), info);
        }
        companyLookupMap.set(doc.id, info);
        if (data.companyName) {
          companyByNameMap.set(data.companyName.toLowerCase().trim(), info);
        }
      });

      metadataCache = {
        partnerLocationMap,
        companyLookupMap,
        companyByNameMap,
        timestamp: Date.now()
      };
    }

    const courierCount: Record<string, number> = {};
    const speedCount: Record<string, number> = {};
    const speedCustomerCount: Record<string, Set<string>> = {};
    const franchiseeCount: Record<string, number> = {};
    const partnerLocationCount: Record<string, number> = {};
    const customerCount: Record<string, number> = {};
    const dateCount: Record<string, number> = {};
    const productTypeDaily: Record<string, Record<string, number>> = {};
    const uniqueProductTypes = new Set<string>();
    const statusCount: Record<string, number> = {};
    const locationCount: Record<string, number> = {};
    let totalTransitDays = 0;
    let deliveredWithTransitTimeCount = 0;
    let onTimeDeliveryCount = 0;
    let totalDeliveredWithSyncDate = 0;
    let exceptionCount = 0;
    let missingRealTimeStatusCount = 0;
    let notDeliveredCount = 0;
    let etaVarianceSum = 0;
    let totalScans = 0;
    const lateDeliveries: Array<any> = [];
    const activeExceptions: Array<any> = [];

    // Filter sets for options passed to UI
    const uniqueScanTypesSet = new Set<string>();
    const uniqueCouriersSet = new Set<string>();
    const uniqueSpeedsSet = new Set<string>();
    const uniqueFranchiseesSet = new Set<string>();

    // Customer Health Metrics
    const customerUsage: Record<string, {
      name: string;
      companyId: string | null;
      firstScanDate: Date | null;
      lastScanDate: Date | null;
      currentPeriodScans: number;
      prevPeriodScans: number;
      currentPeriodUniquePackages: Set<string>;
    }> = {};

    // Time-Series Chart Accumulators (for Week / Month / Quarter / Year views)
    const chartDateCount: Record<string, number> = {};
    const chartProductTypeDaily: Record<string, Record<string, number>> = {};
    const chartCustomerUsage: Record<string, {
      name: string;
      companyId: string | null;
      firstScanDate: Date | null;
      lastScanDate: Date | null;
    }> = {};

    let filteredCount = 0;

    const getCompanyInfo = (nsId: string) => {
      const key = String(nsId);
      return companyLookupMap.get(key) || null;
    };

    // Load packages using shared 5-minute in-memory projected cache (with single-flight deduplication)
    const requiredLimitIso = queryDateLimit.toISOString();
    const packageSelectFields = ['code', 'order_number', 'sync_date', 'scans', 'real_time_status', 'latest_scan_at', 'customer_name', 'franchisee_name'] as const;

    if (refreshParam && !isBgRefresh) {
      packagesCache = null;
    }

    const isPackagesCacheWarm =
      !refreshParam &&
      packagesCache !== null &&
      (nowTime - packagesCache.timestamp < PACKAGES_CACHE_DURATION_MS) &&
      packagesCache.minDateIso <= requiredLimitIso;

    let packagesList: PackageRecord[];

    if (isPackagesCacheWarm && packagesCache) {
      packagesList = packagesCache.items;
    } else if (effectiveIsFranchisee) {
      const normalizedTargetFranName = (targetFranName || '').trim();
      const franchiseeCustomerNames = new Set<string>();
      companyByNameMap.forEach((comp) => {
        if (isCustomerLinkedToLoggedInFranchisee(comp, scopedProfile) && comp.name && comp.name !== 'Unknown Company') {
          franchiseeCustomerNames.add(comp.name);
        }
      });

      const pkgDocMap = new Map<string, PackageRecord>();
      const pkgPromises: Promise<any>[] = [];

      if (normalizedTargetFranName) {
        pkgPromises.push(
          db.collection('packages')
            .where('franchisee_name', '==', normalizedTargetFranName)
            .select(...packageSelectFields)
            .get()
            .then(snap => {
              snap.docs.forEach(doc => {
                const d = doc.data();
                if (!d.latest_scan_at || d.latest_scan_at >= requiredLimitIso) {
                  pkgDocMap.set(doc.id, projectPackageRecord(d));
                }
              });
            })
            .catch(() => {})
        );
      }

      const customerNamesList = Array.from(franchiseeCustomerNames);
      for (let i = 0; i < customerNamesList.length; i += 30) {
        const nameChunk = customerNamesList.slice(i, i + 30);
        if (nameChunk.length === 0) continue;
        pkgPromises.push(
          db.collection('packages')
            .where('customer_name', 'in', nameChunk)
            .where('latest_scan_at', '>=', requiredLimitIso)
            .select(...packageSelectFields)
            .get()
            .then(snap => {
              snap.docs.forEach(doc => {
                pkgDocMap.set(doc.id, projectPackageRecord(doc.data()));
              });
            })
            .catch(() => {})
        );
      }

      await Promise.all(pkgPromises);
      packagesList = Array.from(pkgDocMap.values());
    } else {
      if (!refreshParam && inFlightPackagesPromise) {
        packagesList = await inFlightPackagesPromise;
      } else {
        const loadPromise = (async () => {
          const items: PackageRecord[] = [];
          const query = db.collection('packages')
            .where('latest_scan_at', '>=', requiredLimitIso)
            .select(...packageSelectFields);
          for await (const doc of query.stream()) {
            items.push(projectPackageRecord((doc as any).data()));
          }
          packagesCache = {
            items,
            minDateIso: requiredLimitIso,
            timestamp: Date.now(),
          };
          return items;
        })().finally(() => {
          if (inFlightPackagesPromise === loadPromise) {
            inFlightPackagesPromise = null;
          }
        });
        inFlightPackagesPromise = loadPromise;
        packagesList = await loadPromise;
      }
    }

    for (const pkg of packagesList) {

      let customerNsId = null;
      if (pkg.scans && pkg.scans.length > 0) {
        const scanWithNsId = pkg.scans.find(s => s.customer_ns_id);
        if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id;
      }

      let companyName = pkg.customer_name || '';
      let franchisee = pkg.franchisee_name || 'Unassigned';
      let companyId: string | null = null;
      let resolvedCompany: CompanyMetadataInfo | null = null;

      // Resolve company info if needed
      const rawStatus = pkg.real_time_status?.status || 'Unknown';
      const rtStatus = normalizeStatus(rawStatus);
      const isDelivered = rtStatus.toLowerCase().includes('delivered');
      const isException = rtStatus.toLowerCase().includes('exception') || rtStatus.toLowerCase().includes('delay') || rtStatus.toLowerCase().includes('lost') || rtStatus.toLowerCase().includes('alert') || rtStatus.toLowerCase().includes('attempt');
      
      const needsLookup = effectiveIsFranchisee || !pkg.customer_name || !pkg.franchisee_name || isException || (isDelivered && pkg.sync_date);

      if (customerNsId && needsLookup) {
        const company = getCompanyInfo(customerNsId);
        if (company) {
          resolvedCompany = company;
          companyName = company.name;
          franchisee = company.franchisee || 'Unassigned';
          companyId = company.id;
        }
      } else if (!customerNsId && effectiveIsFranchisee && pkg.customer_name) {
        const company = companyByNameMap.get(pkg.customer_name.toLowerCase().trim()) || null;
        if (company) {
          resolvedCompany = company;
          companyName = company.name;
          franchisee = company.franchisee || 'Unassigned';
          companyId = company.id;
        }
      }

      // Strictly scope Franchisee users to packages belonging to their logged-in franchisee's customers
      if (effectiveIsFranchisee) {
        if (!companyName || companyName === 'Unlinked') {
          continue;
        }
        const customerCandidate = resolvedCompany || {
          franchisee,
          franchisee_id: (pkg as any).franchisee_id || (pkg as any).franchiseeId,
        };
        if (!isCustomerLinkedToLoggedInFranchisee(customerCandidate, scopedProfile)) {
          continue;
        }
      }

      // Extract unique items for filtering options (scoped to accessible packages)
      pkg.scans?.forEach(scan => {
        if (scan.scan_type) uniqueScanTypesSet.add(scan.scan_type);
        if (scan.courier) uniqueCouriersSet.add(scan.courier);
        if (scan.delivery_speed) uniqueSpeedsSet.add(scan.delivery_speed);
      });
      if (franchisee && franchisee !== 'Unassigned') {
        uniqueFranchiseesSet.add(franchisee);
      } else if (pkg.franchisee_name) {
        uniqueFranchiseesSet.add(pkg.franchisee_name);
      }

      const companyLower = companyName.toLowerCase();

      // Filter check
      let matchesFilter = true;

      if (filterUnlinked && (companyName !== '' && companyName !== 'Unlinked')) matchesFilter = false;

      if (matchesFilter && filterBarcode && (!pkg.code || typeof pkg.code !== 'string' || !pkg.code.toLowerCase().includes(filterBarcode.toLowerCase()))) matchesFilter = false;
      if (matchesFilter && filterConnoteNumber) {
        let hasConnoteMatch = false;
        if (pkg.connote_number && typeof pkg.connote_number === 'string' && pkg.connote_number.toLowerCase().includes(filterConnoteNumber.toLowerCase())) {
          hasConnoteMatch = true;
        } else if (pkg.connote_numbers && Array.isArray(pkg.connote_numbers) && pkg.connote_numbers.some((num: string) => num.toLowerCase().includes(filterConnoteNumber.toLowerCase()))) {
          hasConnoteMatch = true;
        } else if (pkg.scans && Array.isArray(pkg.scans) && pkg.scans.some((s: any) => s.connote_number && typeof s.connote_number === 'string' && s.connote_number.toLowerCase().includes(filterConnoteNumber.toLowerCase()))) {
          hasConnoteMatch = true;
        }
        if (!hasConnoteMatch) matchesFilter = false;
      }
      if (matchesFilter && !filterUnlinked && filterCustomer && !companyLower.includes(filterCustomer.toLowerCase())) matchesFilter = false;
      
      const isSpecificSearch = filterBarcode.trim() !== '' || filterConnoteNumber.trim() !== '';

      let latestScanFilter = pkg.scans?.[pkg.scans.length - 1];
      if (matchesFilter && pkg.scans && pkg.scans.length > 0) {
        latestScanFilter = pkg.scans.reduce((latest, current) => {
          return getSortableTime(latest.updated_at) > getSortableTime(current.updated_at) ? latest : current;
        }, pkg.scans[0]);
      }

      if (matchesFilter && selectedSpeed.length > 0 && (!latestScanFilter?.delivery_speed || !selectedSpeed.includes(latestScanFilter.delivery_speed))) matchesFilter = false;
      if (matchesFilter && selectedScanType.length > 0 && (!latestScanFilter?.scan_type || !selectedScanType.includes(latestScanFilter.scan_type))) matchesFilter = false;
      if (matchesFilter && selectedCourier.length > 0 && (!latestScanFilter?.courier || !selectedCourier.includes(latestScanFilter.courier))) matchesFilter = false;
      if (matchesFilter && selectedFranchise.length > 0 && (!franchisee || !selectedFranchise.includes(franchisee))) matchesFilter = false;

      // Exclude packages if they contain a "Futile", "Allocate", or "Stockzee" scan
      if (matchesFilter) {
        const hasExcludedScan = pkg.scans?.some(scan => {
          const type = scan.scan_type?.toLowerCase() || '';
          return type.includes('futile') || type.includes('allocate') || type.includes('stockzee');
        });
        if (hasExcludedScan) matchesFilter = false;
      }

      if (!matchesFilter) continue;

      // Collect all scan/sync dates for this package
      const allDates: Date[] = [];
      if (pkg.sync_date) {
        const d = parseDateString(pkg.sync_date);
        if (d && !isNaN(d.getTime())) allDates.push(d);
      }
      pkg.scans?.forEach(s => {
        if (s.updated_at) {
          const d = parseDateString(s.updated_at);
          if (d && !isNaN(d.getTime())) allDates.push(d);
        }
      });

      const custHealthName = companyName || 'Unlinked';

      // Accumulate time-series chart data across the full 14-month history for packages matching filters
      if (custHealthName !== 'Unlinked') {
        if (!chartCustomerUsage[custHealthName]) {
          chartCustomerUsage[custHealthName] = {
            name: custHealthName,
            companyId: companyId,
            firstScanDate: null,
            lastScanDate: null,
          };
        } else if (companyId && !chartCustomerUsage[custHealthName].companyId) {
          chartCustomerUsage[custHealthName].companyId = companyId;
        }
        allDates.forEach(d => {
          if (!chartCustomerUsage[custHealthName].firstScanDate || d < chartCustomerUsage[custHealthName].firstScanDate!) {
            chartCustomerUsage[custHealthName].firstScanDate = d;
          }
          if (!chartCustomerUsage[custHealthName].lastScanDate || d > chartCustomerUsage[custHealthName].lastScanDate!) {
            chartCustomerUsage[custHealthName].lastScanDate = d;
          }
        });
      }

      const chartSeenDates = new Set<string>();
      const chartSeenDateProd = new Set<string>();
      pkg.scans?.forEach(scan => {
        const scanDate = parseDateString(scan.updated_at);
        if (!scanDate || isNaN(scanDate.getTime())) return;
        if (filterDateRange === 'custom' && (scanDate < currentStart || scanDate > currentEnd)) return;
        const date = getLocalIsoDate(scan.updated_at);
        if (date === 'Unknown') return;
        if (!chartSeenDates.has(date)) {
          chartSeenDates.add(date);
          chartDateCount[date] = (chartDateCount[date] || 0) + 1;
        }
        const prodType = scan.product_type || 'Unknown';
        uniqueProductTypes.add(prodType);
        const dateProdKey = `${date}|${prodType}`;
        if (!chartSeenDateProd.has(dateProdKey)) {
          chartSeenDateProd.add(dateProdKey);
          if (!chartProductTypeDaily[date]) chartProductTypeDaily[date] = {};
          chartProductTypeDaily[date][prodType] = (chartProductTypeDaily[date][prodType] || 0) + 1;
        }
      });

      // Determine if package has activity in current period and/or previous comparison period
      let inCurrentPeriod = false;
      let inPrevPeriod = false;

      if (filterDateRange === 'all' || isSpecificSearch) {
        inCurrentPeriod = true;
      } else {
        inCurrentPeriod = allDates.some(d => d >= currentStart && d <= currentEnd);
        if (prevStart && prevEnd && !isNaN(prevStart.getTime()) && prevStart.getTime() > 0) {
          inPrevPeriod = allDates.some(d => d >= prevStart && d <= prevEnd);
        }
      }

      // If package has no activity in either current or previous period, skip it
      if (!inCurrentPeriod && !inPrevPeriod) continue;

      // Customer Health Metrics (calculated for packages matching active filters in either period)
      if (!customerUsage[custHealthName]) {
        customerUsage[custHealthName] = {
          name: custHealthName,
          companyId: companyId,
          firstScanDate: null,
          lastScanDate: null,
          currentPeriodScans: 0,
          prevPeriodScans: 0,
          currentPeriodUniquePackages: new Set<string>()
        };
      } else if (companyId && !customerUsage[custHealthName].companyId) {
        customerUsage[custHealthName].companyId = companyId;
      }

      allDates.forEach(d => {
        if (!customerUsage[custHealthName].firstScanDate || d < customerUsage[custHealthName].firstScanDate!) {
          customerUsage[custHealthName].firstScanDate = d;
        }
        if (!customerUsage[custHealthName].lastScanDate || d > customerUsage[custHealthName].lastScanDate!) {
          customerUsage[custHealthName].lastScanDate = d;
        }
      });

      if (pkg.scans && pkg.scans.length > 0) {
        pkg.scans.forEach(s => {
          if (!s.updated_at) return;
          const d = parseDateString(s.updated_at);
          if (!d || isNaN(d.getTime())) return;
          if (filterDateRange === 'all' || isSpecificSearch || (d >= currentStart && d <= currentEnd)) {
            customerUsage[custHealthName].currentPeriodScans++;
          } else if (d >= prevStart && d <= prevEnd) {
            customerUsage[custHealthName].prevPeriodScans++;
          }
        });
      } else if (pkg.sync_date) {
        const d = parseDateString(pkg.sync_date);
        if (d && !isNaN(d.getTime())) {
          if (filterDateRange === 'all' || isSpecificSearch || (d >= currentStart && d <= currentEnd)) {
            customerUsage[custHealthName].currentPeriodScans++;
          } else if (d >= prevStart && d <= prevEnd) {
            customerUsage[custHealthName].prevPeriodScans++;
          }
        }
      }

      if (pkg.code && inCurrentPeriod) {
        customerUsage[custHealthName].currentPeriodUniquePackages.add(pkg.code);
      }

      // ONLY continue to current period dashboard metrics & charts if this package was active in the current period
      if (!inCurrentPeriod) continue;

      filteredCount++;

      const seenDates = new Set<string>();
      const seenDateProd = new Set<string>();
      const seenCouriers = new Set<string>();
      const seenSpeeds = new Set<string>();
      const scanLen = pkg.scans?.length || 0;

      totalScans += scanLen;
      if (scanLen > 0) {
        franchiseeCount[franchisee] = (franchiseeCount[franchisee] || 0) + 1;
        customerCount[companyName || 'Unlinked'] = (customerCount[companyName || 'Unlinked'] || 0) + 1;
        
        let latestScan = pkg.scans?.[pkg.scans.length - 1];
        if (pkg.scans && pkg.scans.length > 0) {
          latestScan = pkg.scans.reduce((latest, current) => {
            return getSortableTime(latest.updated_at) > getSortableTime(current.updated_at) ? latest : current;
          }, pkg.scans[0]);
        }
        
        const depotId = latestScan?.depot_id;
        if (depotId && partnerLocationMap[depotId]) {
          const locName = partnerLocationMap[depotId].name;
          partnerLocationCount[locName] = (partnerLocationCount[locName] || 0) + 1;
        }
      }

      statusCount[rtStatus] = (statusCount[rtStatus] || 0) + 1;

      const isMissingRealTime = !pkg.real_time_status || (pkg.real_time_status.status && (
        pkg.real_time_status.status.toLowerCase().includes('shipping information approved by australia post') ||
        pkg.real_time_status.status.toLowerCase().includes('shipping information approved')
      ));

      if (isMissingRealTime) {
        missingRealTimeStatusCount++;
      } else if (!rtStatus.toLowerCase().includes('delivered')) {
        notDeliveredCount++;
      }

      if (isException) {
        exceptionCount++;
        activeExceptions.push({
          barcode: pkg.code,
          status: pkg.real_time_status?.status || 'Unknown',
          last_location: pkg.real_time_status?.last_location || 'Unknown',
          updated_at: getLocalIsoDate(pkg.real_time_status?.updated_at),
          customer: companyName || 'Unlinked',
          order_number: pkg.order_number || 'N/A',
          companyId: companyId
        });
      }

      if (!isDelivered && pkg.real_time_status?.last_location) {
        const loc = pkg.real_time_status.last_location;
        locationCount[loc] = (locationCount[loc] || 0) + 1;
      }

      if (isDelivered && pkg.scans && pkg.scans.length > 0 && pkg.real_time_status?.updated_at) {
        const firstScan = pkg.scans.reduce((earliest, current) => {
          return getSortableTime(earliest.updated_at) < getSortableTime(current.updated_at) ? earliest : current;
        }, pkg.scans[0]);
        
        const firstScanDate = new Date(firstScan.updated_at);
        const deliveredDate = new Date(pkg.real_time_status.updated_at);
        
        if (!isNaN(firstScanDate.getTime()) && !isNaN(deliveredDate.getTime())) {
          const diffTime = deliveredDate.getTime() - firstScanDate.getTime();
          if (diffTime >= 0) {
            const diffDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
            totalTransitDays += diffDays;
            deliveredWithTransitTimeCount++;
          }
        }

        if (pkg.sync_date) {
           const syncDateObj = parseDateString(pkg.sync_date);
           const expectedDeliveryDate = addWorkingDays(syncDateObj, 2);
           const dDateOnly = new Date(deliveredDate.getFullYear(), deliveredDate.getMonth(), deliveredDate.getDate());
           
           if (expectedDeliveryDate && !isNaN(dDateOnly.getTime())) {
             totalDeliveredWithSyncDate++;
             if (dDateOnly <= expectedDeliveryDate) {
               onTimeDeliveryCount++;
             } else {
               lateDeliveries.push({
                 barcode: pkg.code,
                 delivered_date: getFormattedDateDDMMYYYY(pkg.real_time_status.updated_at),
                 sync_date: getFormattedDateDDMMYYYY(pkg.sync_date),
                 status: pkg.real_time_status.status || 'Unknown',
                 last_location: pkg.real_time_status.last_location || 'Unknown',
                 customer: companyName || 'Unlinked',
                 order_number: pkg.order_number || 'N/A',
                 companyId: companyId
               });
             }
             const diffDays = (dDateOnly.getTime() - expectedDeliveryDate.getTime()) / (1000 * 60 * 60 * 24);
             etaVarianceSum += diffDays;
           }
        }
      }

      pkg.scans?.forEach(scan => {
        const courier = scan.courier ? scan.courier.replace('_', ' ') : 'Unknown';
        if (!seenCouriers.has(courier)) {
          seenCouriers.add(courier);
          courierCount[courier] = (courierCount[courier] || 0) + 1;
        }
        
        const speed = scan.delivery_speed || 'Unknown';
        if (!seenSpeeds.has(speed)) {
          seenSpeeds.add(speed);
          speedCount[speed] = (speedCount[speed] || 0) + 1;
        }

        const custName = companyName || 'Unlinked';
        if (!speedCustomerCount[speed]) {
          speedCustomerCount[speed] = new Set<string>();
        }
        speedCustomerCount[speed].add(custName);

        const scanDate = parseDateString(scan.updated_at);
        const isScanInCurrent = filterDateRange === 'all' || isSpecificSearch || (scanDate && !isNaN(scanDate.getTime()) && scanDate >= currentStart && scanDate <= currentEnd);
        if (isScanInCurrent) {
          const date = getLocalIsoDate(scan.updated_at);
          if (!seenDates.has(date)) {
            seenDates.add(date);
            dateCount[date] = (dateCount[date] || 0) + 1;
          }
          
          const prodType = scan.product_type || 'Unknown';
          uniqueProductTypes.add(prodType);
          const dateProdKey = `${date}|${prodType}`;
          if (!seenDateProd.has(dateProdKey)) {
            seenDateProd.add(dateProdKey);
            if (!productTypeDaily[date]) productTypeDaily[date] = {};
            productTypeDaily[date][prodType] = (productTypeDaily[date][prodType] || 0) + 1;
          }
        }
      });
    }

    const activeCustomers: any[] = [];
    const newCustomers: any[] = [];
    const droppedCustomers: any[] = [];
    const atRiskCustomers: any[] = [];

    // Verify candidate new customers against account registration date and historical package data
    const candidateNewCustomers = Object.values(customerUsage).filter(cu =>
      cu.name !== 'Unlinked' &&
      cu.currentPeriodScans > 0 &&
      cu.firstScanDate &&
      cu.firstScanDate >= currentStart &&
      cu.firstScanDate <= currentEnd
    );

    const verifiedNewCustomers = new Set<string>();

    if (candidateNewCustomers.length > 0) {
      // Step A: Immediately rule out established accounts using in-memory CRM company metadata (0ms)
      const unconfirmedCandidates: typeof candidateNewCustomers = [];

      for (const cu of candidateNewCustomers) {
        const compInfo = (cu.companyId ? companyLookupMap.get(cu.companyId) : null) || companyByNameMap.get(cu.name.toLowerCase().trim());
        let isKnownExisting = false;

        // Fast in-memory check against full 14-month chartCustomerUsage first (0ms, 0 Firestore reads)
        const historyFirstScan = chartCustomerUsage[cu.name]?.firstScanDate;
        if (historyFirstScan && historyFirstScan < currentStart) {
          isKnownExisting = true;
        }

        if (!isKnownExisting && compInfo) {
          const dateVal = compInfo.dateEntered || compInfo.createdAt;
          if (dateVal) {
            const dObj = parseDateString(dateVal);
            if (!isNaN(dObj.getTime()) && dObj.getTime() < (currentStart.getTime() - (14 * 24 * 60 * 60 * 1000))) {
              isKnownExisting = true;
            }
          }
        }

        if (!isKnownExisting) {
          unconfirmedCandidates.push(cu);
        }
      }

      // Step B: For unconfirmed candidates, query historical scans with safe single-field query & bounded batch
      if (unconfirmedCandidates.length > 0) {
        const candidatesToCheck = unconfirmedCandidates
          .sort((a, b) => b.currentPeriodScans - a.currentPeriodScans)
          .slice(0, 15);
        const BATCH_SIZE = 5;
        for (let i = 0; i < candidatesToCheck.length; i += BATCH_SIZE) {
          const batch = candidatesToCheck.slice(i, i + BATCH_SIZE);
          await Promise.all(batch.map(async (cu) => {
            let hasPriorScan = false;
            try {
              const snap = await db.collection('packages')
                .where('customer_name', '==', cu.name)
                .limit(5)
                .get();

              for (const doc of snap.docs) {
                const d = doc.data();
                const scanTime = d.latest_scan_at ? new Date(d.latest_scan_at) : (d.sync_date ? parseDateString(d.sync_date) : null);
                if (scanTime && !isNaN(scanTime.getTime()) && scanTime < currentStart) {
                  hasPriorScan = true;
                  break;
                }
              }
            } catch (err) {
              // Ignore query error to avoid crashing the whole report
            }

            if (!hasPriorScan) {
              verifiedNewCustomers.add(cu.name);
            }
          }));
        }
      }
    }

    // Time-Series Buckets for Week (7d), Month (30d), Quarter (12w), and Year (12m)
    const todayEnd = (filterDateRange === 'custom' && customEndDate && !isNaN(currentEnd.getTime()))
      ? new Date(currentEnd)
      : new Date();
    todayEnd.setHours(23, 59, 59, 999);

    type RetentionBucket = {
      weekLabel: string;
      startDate: Date;
      endDate: Date;
      startYmd: string;
      endYmd: string;
      newCount: number;
      lostCount: number;
    };

    const weekRetentionBuckets: RetentionBucket[] = [];
    for (let i = 6; i >= 0; i--) {
      const dEnd = new Date(todayEnd);
      dEnd.setDate(todayEnd.getDate() - i);
      dEnd.setHours(23, 59, 59, 999);
      const dStart = new Date(dEnd);
      dStart.setHours(0, 0, 0, 0);
      const ymd = toYMD(dStart);
      weekRetentionBuckets.push({
        weekLabel: getFormattedDateDDMMYYYY(ymd),
        startDate: dStart,
        endDate: dEnd,
        startYmd: ymd,
        endYmd: ymd,
        newCount: 0,
        lostCount: 0,
      });
    }

    const monthRetentionBuckets: RetentionBucket[] = [];
    for (let i = 29; i >= 0; i--) {
      const dEnd = new Date(todayEnd);
      dEnd.setDate(todayEnd.getDate() - i);
      dEnd.setHours(23, 59, 59, 999);
      const dStart = new Date(dEnd);
      dStart.setHours(0, 0, 0, 0);
      const ymd = toYMD(dStart);
      monthRetentionBuckets.push({
        weekLabel: getFormattedDateDDMMYYYY(ymd),
        startDate: dStart,
        endDate: dEnd,
        startYmd: ymd,
        endYmd: ymd,
        newCount: 0,
        lostCount: 0,
      });
    }

    const twelveWeeksData: RetentionBucket[] = [];
    for (let i = 11; i >= 0; i--) {
      const wEnd = new Date(todayEnd);
      wEnd.setDate(todayEnd.getDate() - (i * 7));
      wEnd.setHours(23, 59, 59, 999);
      const wStart = new Date(wEnd);
      wStart.setDate(wEnd.getDate() - 6);
      wStart.setHours(0, 0, 0, 0);
      const startYmd = toYMD(wStart);
      const endYmd = toYMD(wEnd);
      twelveWeeksData.push({
        weekLabel: getFormattedDateDDMMYYYY(startYmd),
        startDate: wStart,
        endDate: wEnd,
        startYmd,
        endYmd,
        newCount: 0,
        lostCount: 0,
      });
    }

    const yearRetentionBuckets: RetentionBucket[] = [];
    for (let i = 11; i >= 0; i--) {
      const mStart = new Date(todayEnd.getFullYear(), todayEnd.getMonth() - i, 1, 0, 0, 0, 0);
      const mEnd = i === 0
        ? new Date(todayEnd)
        : new Date(todayEnd.getFullYear(), todayEnd.getMonth() - i + 1, 0, 23, 59, 59, 999);
      const startYmd = toYMD(mStart);
      const endYmd = toYMD(mEnd);
      const monthLabel = mStart.toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
      yearRetentionBuckets.push({
        weekLabel: monthLabel,
        startDate: mStart,
        endDate: mEnd,
        startYmd,
        endYmd,
        newCount: 0,
        lostCount: 0,
      });
    }

    const newCustomersByPeriod: Record<'week' | 'month' | 'quarter' | 'year', any[]> = {
      week: [],
      month: [],
      quarter: [],
      year: [],
    };
    const lostCustomersByPeriod: Record<'week' | 'month' | 'quarter' | 'year', any[]> = {
      week: [],
      month: [],
      quarter: [],
      year: [],
    };

    // Populate customer retention buckets across Week, Month, Quarter, and Year using full 14-month chartCustomerUsage
    const newCustomerThresholdDate = new Date(chartHistoryStart.getTime() + 14 * 24 * 60 * 60 * 1000);
    Object.values(chartCustomerUsage).forEach(cu => {
      if (cu.name === 'Unlinked') return;

      if (cu.firstScanDate && cu.firstScanDate >= newCustomerThresholdDate) {
        const firstIso = cu.firstScanDate.toISOString();
        const wBucket = weekRetentionBuckets.find(b => cu.firstScanDate! >= b.startDate && cu.firstScanDate! <= b.endDate);
        if (wBucket) {
          wBucket.newCount++;
          newCustomersByPeriod.week.push({ name: cu.name, companyId: cu.companyId, firstScanDate: firstIso });
        }
        const mBucket = monthRetentionBuckets.find(b => cu.firstScanDate! >= b.startDate && cu.firstScanDate! <= b.endDate);
        if (mBucket) {
          mBucket.newCount++;
          newCustomersByPeriod.month.push({ name: cu.name, companyId: cu.companyId, firstScanDate: firstIso });
        }
        const qBucket = twelveWeeksData.find(b => cu.firstScanDate! >= b.startDate && cu.firstScanDate! <= b.endDate);
        if (qBucket) {
          qBucket.newCount++;
          newCustomersByPeriod.quarter.push({ name: cu.name, companyId: cu.companyId, firstScanDate: firstIso });
        }
        const yBucket = yearRetentionBuckets.find(b => cu.firstScanDate! >= b.startDate && cu.firstScanDate! <= b.endDate);
        if (yBucket) {
          yBucket.newCount++;
          newCustomersByPeriod.year.push({ name: cu.name, companyId: cu.companyId, firstScanDate: firstIso });
        }
      }

      if (cu.lastScanDate) {
        const lostDate = new Date(cu.lastScanDate);
        lostDate.setDate(lostDate.getDate() + 56); // 8 weeks later
        const lastIso = cu.lastScanDate.toISOString();

        const wLost = weekRetentionBuckets.find(b => lostDate >= b.startDate && lostDate <= b.endDate);
        if (wLost) {
          wLost.lostCount++;
          lostCustomersByPeriod.week.push({ name: cu.name, companyId: cu.companyId, lastScanDate: lastIso });
        }
        const mLost = monthRetentionBuckets.find(b => lostDate >= b.startDate && lostDate <= b.endDate);
        if (mLost) {
          mLost.lostCount++;
          lostCustomersByPeriod.month.push({ name: cu.name, companyId: cu.companyId, lastScanDate: lastIso });
        }
        const qLost = twelveWeeksData.find(b => lostDate >= b.startDate && lostDate <= b.endDate);
        if (qLost) {
          qLost.lostCount++;
          lostCustomersByPeriod.quarter.push({ name: cu.name, companyId: cu.companyId, lastScanDate: lastIso });
        }
        const yLost = yearRetentionBuckets.find(b => lostDate >= b.startDate && lostDate <= b.endDate);
        if (yLost) {
          yLost.lostCount++;
          lostCustomersByPeriod.year.push({ name: cu.name, companyId: cu.companyId, lastScanDate: lastIso });
        }
      }
    });

    const newCustomersLast12Weeks = newCustomersByPeriod.quarter;
    const lostCustomersLast12Weeks = lostCustomersByPeriod.quarter;

    let totalActiveCurrentScans = 0;
    let totalActiveCurrentUniquePackages = 0;

    Object.values(customerUsage).forEach(cu => {
      if (cu.name === 'Unlinked') return;

      if (cu.currentPeriodScans > 0) {
        activeCustomers.push({
          name: cu.name,
          companyId: cu.companyId,
          currentPeriodScans: cu.currentPeriodScans,
          prevPeriodScans: cu.prevPeriodScans
        });
        totalActiveCurrentScans += cu.currentPeriodScans;
        totalActiveCurrentUniquePackages += cu.currentPeriodUniquePackages.size;

        // New customer check
        if (verifiedNewCustomers.has(cu.name) && cu.firstScanDate && cu.firstScanDate >= currentStart && cu.firstScanDate <= currentEnd) {
          newCustomers.push({
            name: cu.name,
            companyId: cu.companyId,
            firstScanDate: cu.firstScanDate.toISOString(),
            currentPeriodScans: cu.currentPeriodScans
          });
        }

        // At risk check
        if (cu.prevPeriodScans > 10 && cu.currentPeriodScans < (cu.prevPeriodScans * 0.5)) {
          atRiskCustomers.push({
            name: cu.name,
            companyId: cu.companyId,
            currentPeriodScans: cu.currentPeriodScans,
            prevPeriodScans: cu.prevPeriodScans
          });
        }
      } else if (cu.prevPeriodScans > 0) {
        droppedCustomers.push({
          name: cu.name,
          companyId: cu.companyId,
          currentPeriodScans: cu.currentPeriodScans,
          prevPeriodScans: cu.prevPeriodScans
        });
      }
    });

    const avgUniqueBarcodesPerActive = activeCustomers.length > 0 ? (totalActiveCurrentUniquePackages / activeCustomers.length).toFixed(1) : '0';
    
    let prevActiveCount = 0;
    let retainedCount = 0;
    Object.values(customerUsage).forEach(cu => {
      if (cu.name === 'Unlinked') return;
      if (cu.prevPeriodScans > 0) {
        prevActiveCount++;
        if (cu.currentPeriodScans > 0) {
          retainedCount++;
        }
      }
    });
    const retentionRate = prevActiveCount > 0 ? ((retainedCount / prevActiveCount) * 100).toFixed(1) : 'N/A';

    const toChartData = (obj: Record<string, number>, limit = 20) => {
      return Object.entries(obj)
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value)
        .slice(0, limit);
    };

    const todayYmd = toYMD(todayEnd);
    const weekStartYmd = weekRetentionBuckets[0].startYmd;
    const monthStartYmd = monthRetentionBuckets[0].startYmd;

    const allSortedTimeline = Object.entries(chartDateCount)
      .map(([date, scans]) => ({ date, scans }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const allSortedProductTypeDaily = Object.entries(chartProductTypeDaily)
      .map(([date, counts]) => ({ date, ...counts }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const aggregateTimelineBuckets = (buckets: RetentionBucket[]) =>
      buckets.map(b => {
        let scans = 0;
        for (const [d, val] of Object.entries(chartDateCount)) {
          if (d >= b.startYmd && d <= b.endYmd) {
            scans += val;
          }
        }
        return { date: b.weekLabel, scans };
      });

    const aggregateProductTypeBuckets = (buckets: RetentionBucket[]) =>
      buckets.map(b => {
        const counts: Record<string, number> = {};
        for (const [d, prodMap] of Object.entries(chartProductTypeDaily)) {
          if (d >= b.startYmd && d <= b.endYmd) {
            for (const [pt, val] of Object.entries(prodMap)) {
              counts[pt] = (counts[pt] || 0) + val;
            }
          }
        }
        return { date: b.weekLabel, ...counts };
      });

    const timelineByPeriod = {
      week: allSortedTimeline.filter(item => item.date >= weekStartYmd && item.date <= todayYmd),
      month: allSortedTimeline.filter(item => item.date >= monthStartYmd && item.date <= todayYmd),
      quarter: aggregateTimelineBuckets(twelveWeeksData),
      year: aggregateTimelineBuckets(yearRetentionBuckets),
    };

    const productTypeByPeriod = {
      week: allSortedProductTypeDaily.filter(item => item.date >= weekStartYmd && item.date <= todayYmd),
      month: allSortedProductTypeDaily.filter(item => item.date >= monthStartYmd && item.date <= todayYmd),
      quarter: aggregateProductTypeBuckets(twelveWeeksData),
      year: aggregateProductTypeBuckets(yearRetentionBuckets),
    };

    const customerRetentionByPeriod = {
      week: {
        chartData: weekRetentionBuckets.map(w => ({ weekLabel: w.weekLabel, newCount: w.newCount, lostCount: -w.lostCount })),
        newCustomers: newCustomersByPeriod.week.sort((a, b) => new Date(b.firstScanDate).getTime() - new Date(a.firstScanDate).getTime()),
        lostCustomers: lostCustomersByPeriod.week.sort((a, b) => new Date(b.lastScanDate).getTime() - new Date(a.lastScanDate).getTime()),
      },
      month: {
        chartData: monthRetentionBuckets.map(w => ({ weekLabel: w.weekLabel, newCount: w.newCount, lostCount: -w.lostCount })),
        newCustomers: newCustomersByPeriod.month.sort((a, b) => new Date(b.firstScanDate).getTime() - new Date(a.firstScanDate).getTime()),
        lostCustomers: lostCustomersByPeriod.month.sort((a, b) => new Date(b.lastScanDate).getTime() - new Date(a.lastScanDate).getTime()),
      },
      quarter: {
        chartData: twelveWeeksData.map(w => ({ weekLabel: w.weekLabel, newCount: w.newCount, lostCount: -w.lostCount })),
        newCustomers: newCustomersByPeriod.quarter.sort((a, b) => new Date(b.firstScanDate).getTime() - new Date(a.firstScanDate).getTime()),
        lostCustomers: lostCustomersByPeriod.quarter.sort((a, b) => new Date(b.lastScanDate).getTime() - new Date(a.lastScanDate).getTime()),
      },
      year: {
        chartData: yearRetentionBuckets.map(w => ({ weekLabel: w.weekLabel, newCount: w.newCount, lostCount: -w.lostCount })),
        newCustomers: newCustomersByPeriod.year.sort((a, b) => new Date(b.firstScanDate).getTime() - new Date(a.firstScanDate).getTime()),
        lostCustomers: lostCustomersByPeriod.year.sort((a, b) => new Date(b.lastScanDate).getTime() - new Date(a.lastScanDate).getTime()),
      },
    };

    const productTypeDailyArr = productTypeByPeriod.month.slice(-14);
    const timelineArr = timelineByPeriod.month.slice(-14);

    // Compute unique options for filters to pass back so client doesn't need to compute them
    const scanTypes = Array.from(uniqueScanTypesSet)
      .map(s => ({label: s, value: s})).sort((a, b) => a.label.localeCompare(b.label));
    const couriers = Array.from(uniqueCouriersSet)
      .map(c => ({label: c.replace('_', ' '), value: c})).sort((a, b) => a.label.localeCompare(b.label));
    const speeds = Array.from(uniqueSpeedsSet)
      .map(s => ({label: s, value: s})).sort((a, b) => a.label.localeCompare(b.label));
    const franchisees = Array.from(uniqueFranchiseesSet)
      .map(f => ({label: f, value: f})).sort((a, b) => a.label.localeCompare(b.label));

    const responseData = {
      metrics: {
        totalPackages: filteredCount,
        missingRealTimeStatusCount,
        notDeliveredCount,
        totalScans,
        avgTransitDays: deliveredWithTransitTimeCount > 0 ? (totalTransitDays / deliveredWithTransitTimeCount).toFixed(1) : 'N/A',
        onTimeRate: totalDeliveredWithSyncDate > 0 ? ((onTimeDeliveryCount / totalDeliveredWithSyncDate) * 100).toFixed(1) : 'N/A',
        avgEtaVariance: totalDeliveredWithSyncDate > 0 ? (etaVarianceSum / totalDeliveredWithSyncDate).toFixed(1) : 'N/A',
        lateDeliveries,
        activeExceptions,
        exceptionCount,
        courierData: toChartData(courierCount),
        speedData: Object.entries(speedCount)
          .map(([name, value]) => ({
            name,
            value,
            customers: speedCustomerCount[name] ? speedCustomerCount[name].size : 0
          }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 10),
        franchiseeData: toChartData(franchiseeCount, 15),
        partnerLocationData: toChartData(partnerLocationCount, 15),
        customerData: toChartData(customerCount, 15),
        totalUniqueCustomers: Object.keys(customerCount).length,
        totalUniqueFranchisees: Object.keys(franchiseeCount).length,
        statusData: toChartData(statusCount, 20),
        locationData: toChartData(locationCount, 15),
        timelineData: timelineArr,
        productTypeDailyData: productTypeDailyArr,
        timelineByPeriod,
        productTypeByPeriod,
        customerRetentionByPeriod,
        productTypes: Array.from(uniqueProductTypes),
        retentionRate,
        avgUniqueBarcodesPerActive,
        activeCustomersList: activeCustomers.sort((a,b) => b.currentPeriodScans - a.currentPeriodScans),
        newCustomersList: newCustomers.sort((a,b) => b.currentPeriodScans - a.currentPeriodScans),
        droppedCustomersList: droppedCustomers.sort((a,b) => b.prevPeriodScans - a.prevPeriodScans),
        atRiskCustomersList: atRiskCustomers.sort((a,b) => b.prevPeriodScans - a.prevPeriodScans),
        twelveWeeksData: customerRetentionByPeriod.quarter.chartData,
        newCustomersLast12Weeks: customerRetentionByPeriod.quarter.newCustomers,
        lostCustomersLast12Weeks: customerRetentionByPeriod.quarter.lostCustomers,
        prevPeriodString: filterDateRange !== 'all' ? `(${getFormattedDateDDMMYYYY(toYMD(prevStart))} to ${getFormattedDateDDMMYYYY(toYMD(prevEnd))})` : '',
        currentPeriodString: filterDateRange !== 'all' ? `(${getFormattedDateDDMMYYYY(toYMD(currentStart))} to ${getFormattedDateDDMMYYYY(toYMD(currentEnd))})` : '',
      },
      filtersOptions: {
        uniqueScanTypes: scanTypes,
        uniqueCouriers: couriers,
        uniqueSpeeds: speeds,
        uniqueFranchisees: franchisees
      }
    };

    // Cache response for 5 minutes in memory
    if (responseCache.size >= 50) {
      const oldestKey = responseCache.keys().next().value;
      if (oldestKey) responseCache.delete(oldestKey);
    }
    responseCache.set(cacheKey, { data: responseData, timestamp: Date.now() });

    // Persist default preset to Firestore in the background (non-blocking) for multi-instance instant loading
    if (isDefaultPreset) {
      try {
        const cleanPayload = JSON.parse(JSON.stringify(responseData));
        void db.collection('reports')
          .doc('scans_summary')
          .collection('ranges')
          .doc(filterDateRange)
          .set({
            cachedAt: new Date().toISOString(),
            filterDateRange,
            payload: cleanPayload
          })
          .catch((cacheErr) => {
            console.error('Failed to write Firestore scans_summary cache:', cacheErr);
          });
      } catch (cacheErr) {
        console.error('Failed to serialize Firestore scans_summary cache:', cacheErr);
      }
    }

    return NextResponse.json(responseData);
  } catch (error) {
    console.error('Failed to aggregate scans report:', error);
    // Resilient fallback: return previously cached Firestore document if available (only for non-franchisee requests)
    try {
      const url = new URL(request.url);
      if (url.searchParams.get('isFranchisee') !== 'true') {
        const db = getFirestore(adminApp);
        const rangeParam = url.searchParams.get('filterDateRange') || 'this_month';
        const cachedDoc = await db.collection('reports')
          .doc('scans_summary')
          .collection('ranges')
          .doc(rangeParam)
          .get();

        if (cachedDoc.exists) {
          const cachedData = cachedDoc.data();
          if (cachedData?.payload) {
            console.warn('Returning fallback cached scans report due to error');
            return NextResponse.json(cachedData.payload);
          }
        }
      }
    } catch (fallbackErr) {
      // Fallback failed, continue to 500
    }
    return NextResponse.json({ error: 'Failed to aggregate scans report' }, { status: 500 });
  }
}
