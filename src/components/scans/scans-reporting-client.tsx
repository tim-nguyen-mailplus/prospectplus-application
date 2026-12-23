'use client'

import React, { useEffect, useState, useMemo } from 'react'
import { firestore } from '@/lib/firebase'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { AnimatedMetric } from '@/components/ui/animated-number'
import { Loader } from '@/components/ui/loader'
import { PercentageLoader } from '@/components/ui/percentage-loader'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts'
import { Package, Scan, Users, Building, AlertTriangle, Clock, CheckCircle, MapPin, TrendingDown, TrendingUp, UserPlus, UserMinus, Activity, RefreshCw, Info, Filter, RotateCcw } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SearchableSelect, SearchableSelectItem } from "@/components/ui/searchable-select"
import { DateRangePicker } from "@/components/ui/date-range-picker"
import { format } from "date-fns"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Switch } from '@/components/ui/switch'
import Link from 'next/link'
import { getQuickDateRange } from '@/lib/utils'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { useAuth } from '@/hooks/use-auth'
import { isFranchiseeRole, getActiveFranchiseeForUser } from '@/lib/lead-permissions'

const SectionHelp = ({ content }: { content: React.ReactNode }) => (
  <Popover>
    <PopoverTrigger asChild>
      <button
        type="button"
        className="inline-flex items-center justify-center rounded-full w-4.5 h-4.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus:outline-none shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <Info className="h-3.5 w-3.5" />
      </button>
    </PopoverTrigger>
    <PopoverContent className="w-80 p-4 text-xs space-y-2 shadow-lg border bg-popover text-popover-foreground z-50 leading-relaxed font-normal" onClick={(e) => e.stopPropagation()}>
      {content}
    </PopoverContent>
  </Popover>
);

type ChartPeriod = 'week' | 'month' | 'quarter' | 'year';

const CHART_PERIOD_OPTIONS: { value: ChartPeriod; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
];

const RETENTION_PERIOD_META: Record<ChartPeriod, { titleSuffix: string; dialogTitle: string; dialogDescription: string }> = {
  week: {
    titleSuffix: 'Last 7 Days',
    dialogTitle: 'Last 7 Days Context',
    dialogDescription: 'New and lost customers over the last 7 days.',
  },
  month: {
    titleSuffix: 'Last 30 Days',
    dialogTitle: 'Last 30 Days Context',
    dialogDescription: 'New and lost customers over the last 30 days.',
  },
  quarter: {
    titleSuffix: 'Rolling 12 Weeks',
    dialogTitle: 'Rolling 12 Weeks Context',
    dialogDescription: 'New and lost customers over the last 12 weeks.',
  },
  year: {
    titleSuffix: 'Last 12 Months',
    dialogTitle: 'Last 12 Months Context',
    dialogDescription: 'New and lost customers over the last 12 months.',
  },
};

const SCANS_PERIOD_META: Record<ChartPeriod, { title: string; description: string }> = {
  week: {
    title: 'Scans per Day',
    description: 'Volume of scan events over the last 7 days (filtered)',
  },
  month: {
    title: 'Scans per Day',
    description: 'Volume of scan events over the last 30 days (filtered)',
  },
  quarter: {
    title: 'Scans per Week',
    description: 'Volume of scan events over the last 12 weeks (filtered)',
  },
  year: {
    title: 'Scans per Month',
    description: 'Volume of scan events over the last 12 months (filtered)',
  },
};

const PRODUCT_TYPES_PERIOD_META: Record<ChartPeriod, { title: string; description: string }> = {
  week: {
    title: 'Product Types per Day',
    description: 'Scan volume by product type over the last 7 days (filtered)',
  },
  month: {
    title: 'Product Types per Day',
    description: 'Scan volume by product type over the last 30 days (filtered)',
  },
  quarter: {
    title: 'Product Types per Week',
    description: 'Scan volume by product type over the last 12 weeks (filtered)',
  },
  year: {
    title: 'Product Types per Month',
    description: 'Scan volume by product type over the last 12 months (filtered)',
  },
};

const ChartPeriodToggle = ({
  value,
  onChange,
}: {
  value: ChartPeriod;
  onChange: (val: ChartPeriod) => void;
}) => (
  <div
    className="inline-flex items-center rounded-lg bg-slate-200/70 p-0.5 border border-slate-200/80 shrink-0 self-start sm:self-auto"
    onClick={(e) => e.stopPropagation()}
  >
    {CHART_PERIOD_OPTIONS.map((opt) => {
      const active = value === opt.value;
      return (
        <button
          key={opt.value}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(opt.value);
          }}
          className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${active
            ? 'bg-[#095c7b] text-white shadow-sm'
            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);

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
}

const COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];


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
}

const toYMD = (d: Date | string) => {
  const date = typeof d === 'string' ? new Date(d) : d;
  if (!date || isNaN(date.getTime())) return '';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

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
}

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

  // Clean up any remaining underscores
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
      currentStart.setHours(0, 0, 0, 0);
    } else {
      currentStart = new Date(0);
    }
    if (customEndDate) {
      currentEnd = new Date(customEndDate);
      currentEnd.setHours(23, 59, 59, 999);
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

const SCANS_REPORT_CACHE_PREFIX = 'prospectplus_scans_report_v1'

function getScansReportCacheKey(
  filters: {
    filterBarcode: string
    filterConnoteNumber: string
    filterCustomer: string
    filterUnlinked: boolean
    filterDateRange: string
    customStartDate: string
    customEndDate: string
    selectedSpeed: string[]
    selectedScanType: string[]
    selectedCourier: string[]
    selectedFranchise: string[]
  },
  isFranchisee: boolean,
  activeFranchiseeId?: string
): string {
  const scope = isFranchisee ? `fran:${activeFranchiseeId || 'default'}` : 'admin'
  return `${SCANS_REPORT_CACHE_PREFIX}:${scope}:${JSON.stringify(filters)}`
}

export function ScansReportingClient({
  hideFilters = false,
  hideExtraCharts = false,
  onlyTimelineCharts = false,
  externalDateRange
}: {
  hideFilters?: boolean;
  hideExtraCharts?: boolean;
  onlyTimelineCharts?: boolean;
  externalDateRange?: { from?: Date; to?: Date };
} = {}) {
  const { userProfile } = useAuth()
  const isFranchisee = isFranchiseeRole(userProfile)
  const activeFranchisee = useMemo(() => getActiveFranchiseeForUser(userProfile), [userProfile])
  const [loading, setLoading] = useState(true)
  const [reportData, setReportData] = useState<{
    metrics: any;
    filtersOptions: {
      uniqueScanTypes: { label: string, value: string }[];
      uniqueCouriers: { label: string, value: string }[];
      uniqueSpeeds: { label: string, value: string }[];
      uniqueFranchisees: { label: string, value: string }[];
    }
  } | null>(null)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Individual Chart Timeframe Selectors (Week / Month / Quarter / Year)
  const [retentionPeriod, setRetentionPeriod] = useState<ChartPeriod>('quarter')
  const [scansTimelinePeriod, setScansTimelinePeriod] = useState<ChartPeriod>('month')
  const [productTypesPeriod, setProductTypesPeriod] = useState<ChartPeriod>('month')

  // Pending Filters State (UI Inputs)
  const [filterBarcode, setFilterBarcode] = useState('')
  const [filterConnoteNumber, setFilterConnoteNumber] = useState('')
  const [filterCustomer, setFilterCustomer] = useState('')
  const [filterUnlinked, setFilterUnlinked] = useState(false)
  const [filterDateRange, setFilterDateRange] = useState('this_month')
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')
  const [selectedSpeed, setSelectedSpeed] = useState<string[]>([])
  const [selectedScanType, setSelectedScanType] = useState<string[]>([])
  const [selectedCourier, setSelectedCourier] = useState<string[]>([])
  const [selectedFranchise, setSelectedFranchise] = useState<string[]>([])

  // Applied Filters State (triggers API fetch)
  const [appliedFilters, setAppliedFilters] = useState({
    filterBarcode: '',
    filterConnoteNumber: '',
    filterCustomer: '',
    filterUnlinked: false,
    filterDateRange: 'this_month',
    customStartDate: '',
    customEndDate: '',
    selectedSpeed: [] as string[],
    selectedScanType: [] as string[],
    selectedCourier: [] as string[],
    selectedFranchise: [] as string[],
  })

  // Filter options accumulator state
  const [filterOptions, setFilterOptions] = useState<{
    uniqueScanTypes: { label: string, value: string }[];
    uniqueCouriers: { label: string, value: string }[];
    uniqueSpeeds: { label: string, value: string }[];
    uniqueFranchisees: { label: string, value: string }[];
  }>({
    uniqueScanTypes: [],
    uniqueCouriers: [],
    uniqueSpeeds: [],
    uniqueFranchisees: []
  })

  useEffect(() => {
    if (externalDateRange) {
      const rangeVal = externalDateRange.from ? 'custom' : 'all'
      const startVal = externalDateRange.from ? toYMD(externalDateRange.from) : ''
      const endVal = externalDateRange.to ? toYMD(externalDateRange.to) : (externalDateRange.from ? toYMD(externalDateRange.from) : '')

      setFilterDateRange(rangeVal)
      setCustomStartDate(startVal)
      setCustomEndDate(endVal)

      setAppliedFilters(prev => ({
        ...prev,
        filterDateRange: rangeVal,
        customStartDate: startVal,
        customEndDate: endVal
      }))
    }
  }, [externalDateRange])

  const handleApplyFilters = () => {
    setAppliedFilters({
      filterBarcode,
      filterConnoteNumber,
      filterCustomer,
      filterUnlinked,
      filterDateRange,
      customStartDate,
      customEndDate,
      selectedSpeed,
      selectedScanType,
      selectedCourier,
      selectedFranchise,
    })
  }

  const handleResetFilters = () => {
    const defaultDateRange = externalDateRange ? (externalDateRange.from ? 'custom' : 'all') : 'this_month'
    const defaultStart = externalDateRange?.from ? toYMD(externalDateRange.from) : ''
    const defaultEnd = externalDateRange?.to ? toYMD(externalDateRange.to) : (externalDateRange?.from ? toYMD(externalDateRange.from) : '')

    setFilterBarcode('')
    setFilterConnoteNumber('')
    setFilterCustomer('')
    setFilterUnlinked(false)
    setFilterDateRange(defaultDateRange)
    setCustomStartDate(defaultStart)
    setCustomEndDate(defaultEnd)
    setSelectedSpeed([])
    setSelectedScanType([])
    setSelectedCourier([])
    setSelectedFranchise([])

    setAppliedFilters({
      filterBarcode: '',
      filterConnoteNumber: '',
      filterCustomer: '',
      filterUnlinked: false,
      filterDateRange: defaultDateRange,
      customStartDate: defaultStart,
      customEndDate: defaultEnd,
      selectedSpeed: [],
      selectedScanType: [],
      selectedCourier: [],
      selectedFranchise: [],
    })
  }

  useEffect(() => {
    const controller = new AbortController()
    const cacheKey = getScansReportCacheKey(appliedFilters, isFranchisee, activeFranchisee.id)
    let hasHydratedFromCache = false

    const applyFilterOptions = (incomingOptions?: {
      uniqueScanTypes?: { label: string, value: string }[];
      uniqueCouriers?: { label: string, value: string }[];
      uniqueSpeeds?: { label: string, value: string }[];
      uniqueFranchisees?: { label: string, value: string }[];
    }) => {
      if (!incomingOptions) return
      setFilterOptions(prev => {
        const merge = (existing: { label: string, value: string }[], incoming?: { label: string, value: string }[]) => {
          const map = new Map<string, string>();
          existing.forEach(o => map.set(o.value, o.label));
          incoming?.forEach(o => map.set(o.value, o.label));
          return Array.from(map.entries())
            .map(([value, label]) => ({ label, value }))
            .sort((a, b) => a.label.localeCompare(b.label));
        };
        return {
          uniqueScanTypes: merge(prev.uniqueScanTypes, incomingOptions.uniqueScanTypes),
          uniqueCouriers: merge(prev.uniqueCouriers, incomingOptions.uniqueCouriers),
          uniqueSpeeds: merge(prev.uniqueSpeeds, incomingOptions.uniqueSpeeds),
          uniqueFranchisees: merge(prev.uniqueFranchisees, incomingOptions.uniqueFranchisees),
        };
      });
    }

    if (!isRefreshing && typeof window !== 'undefined') {
      try {
        const cachedRaw = sessionStorage.getItem(cacheKey)
        if (cachedRaw) {
          const cachedData = JSON.parse(cachedRaw)
          if (cachedData?.metrics) {
            setReportData(cachedData)
            applyFilterOptions(cachedData.filtersOptions)
            setLoading(false)
            setFetchError(null)
            hasHydratedFromCache = true
          }
        }
      } catch {
        // Ignore sessionStorage parse/read errors
      }
    }

    async function fetchData() {
      if (!hasHydratedFromCache && !isRefreshing) {
        setLoading(true)
      }
      setFetchError(null)
      try {
        const params = new URLSearchParams()
        if (appliedFilters.filterBarcode) params.set('filterBarcode', appliedFilters.filterBarcode)
        if (appliedFilters.filterConnoteNumber) params.set('filterConnoteNumber', appliedFilters.filterConnoteNumber)
        if (appliedFilters.filterCustomer) params.set('filterCustomer', appliedFilters.filterCustomer)
        if (appliedFilters.filterUnlinked) params.set('filterUnlinked', 'true')
        params.set('filterDateRange', appliedFilters.filterDateRange)
        if (appliedFilters.customStartDate) params.set('customStartDate', appliedFilters.customStartDate)
        if (appliedFilters.customEndDate) params.set('customEndDate', appliedFilters.customEndDate)

        if (appliedFilters.selectedSpeed.length > 0) params.set('selectedSpeed', appliedFilters.selectedSpeed.join(','))
        if (appliedFilters.selectedScanType.length > 0) params.set('selectedScanType', appliedFilters.selectedScanType.join(','))
        if (appliedFilters.selectedCourier.length > 0) params.set('selectedCourier', appliedFilters.selectedCourier.join(','))
        if (!isFranchisee && appliedFilters.selectedFranchise.length > 0) params.set('selectedFranchise', appliedFilters.selectedFranchise.join(','))
        if (isFranchisee) {
          params.set('isFranchisee', 'true')
          if (userProfile?.uid) params.set('uid', userProfile.uid)
          if (activeFranchisee.name) params.set('franchisee', activeFranchisee.name)
          if (activeFranchisee.id) params.set('franchiseeId', activeFranchisee.id)
        }
        if (isRefreshing) params.set('refresh', 'true')

        const res = await fetch(`/api/scans/report?${params.toString()}`, {
          signal: controller.signal,
        })
        if (!res.ok) {
          const errData = await res.json().catch(() => null)
          throw new Error(errData?.error || `Server responded with status ${res.status}`)
        }
        const data = await res.json()
        if (controller.signal.aborted) return

        setReportData(data)
        applyFilterOptions(data.filtersOptions)

        if (typeof window !== 'undefined') {
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify(data))
          } catch {
            // Ignore sessionStorage quota errors
          }
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        if (controller.signal.aborted) return
        console.error("Error fetching report data:", error)
        if (!hasHydratedFromCache) {
          setFetchError(error instanceof Error ? error.message : 'Failed to fetch scans report data')
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
          setIsRefreshing(false)
        }
      }
    }

    fetchData()
    return () => controller.abort()
  }, [appliedFilters, isRefreshing, isFranchisee, userProfile?.uid, activeFranchisee.name, activeFranchisee.id])

  const metrics = reportData?.metrics
  const uniqueScanTypes = filterOptions.uniqueScanTypes.length > 0 ? filterOptions.uniqueScanTypes : (reportData?.filtersOptions?.uniqueScanTypes || [])
  const uniqueCouriers = filterOptions.uniqueCouriers.length > 0 ? filterOptions.uniqueCouriers : (reportData?.filtersOptions?.uniqueCouriers || [])
  const uniqueSpeeds = filterOptions.uniqueSpeeds.length > 0 ? filterOptions.uniqueSpeeds : (reportData?.filtersOptions?.uniqueSpeeds || [])
  const uniqueFranchisees = filterOptions.uniqueFranchisees.length > 0 ? filterOptions.uniqueFranchisees : (reportData?.filtersOptions?.uniqueFranchisees || [])

  if (loading && !reportData) {
    if (onlyTimelineCharts) {
      return (
        <div className="grid gap-6 md:grid-cols-1 lg:grid-cols-2">
          <div className="h-[380px] rounded-2xl border border-slate-200/80 bg-white p-6 animate-pulse" />
          <div className="h-[380px] rounded-2xl border border-slate-200/80 bg-white p-6 animate-pulse" />
        </div>
      )
    }
    return (
      <PercentageLoader
        label="Aggregating Scan Reports"
        sublabel="Analyzing and aggregating package scan events..."
        minHeight="min-h-[220px]"
      />
    )
  }

  if (fetchError && !metrics) {
    return (
      <div className="flex flex-col items-center justify-center p-12 min-h-[350px] text-center border border-red-200 rounded-xl bg-red-50/50 my-6">
        <div className="p-3 bg-red-100 rounded-full text-red-600 mb-4">
          <AlertTriangle className="h-8 w-8" />
        </div>
        <h3 className="text-lg font-semibold text-slate-900 mb-1">Failed to Load Scan Report</h3>
        <p className="text-sm text-slate-600 max-w-md mb-6">{fetchError}</p>
        <div className="flex items-center gap-3">
          <Button
            onClick={() => {
              setFetchError(null)
              setIsRefreshing(true)
            }}
            className="bg-[#095c7b] hover:bg-[#074b64] text-white"
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            Retry
          </Button>
          <Button
            variant="outline"
            onClick={handleResetFilters}
          >
            Reset Filters
          </Button>
        </div>
      </div>
    )
  }

  if (!metrics) {
    return (
      <div className="flex flex-col items-center justify-center p-8 min-h-[250px] text-center">
        <p className="text-slate-600">No scan metrics available.</p>
        <Button onClick={handleResetFilters} variant="outline" className="mt-4">Reset Filters</Button>
      </div>
    )
  }

  return (
    <div className="space-y-6 pb-12 max-w-[1700px] mx-auto">
      {!hideFilters && (
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <Badge className="bg-white text-[#095c7b] border border-[#095c7b]/20 text-xs font-semibold px-2.5 py-0.5 shadow-2xs">
                Courier &amp; Freight Telemetry
              </Badge>
            </div>
            <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">Scan Reporting</h1>
            <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
              See live parcel scan volume, transit times, courier exceptions, and customer trends.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFetchError(null)
                setIsRefreshing(true)
              }}
              disabled={loading}
              className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 transition-all text-xs font-semibold h-9 gap-2"
            >
              <RefreshCw className={`h-4 w-4 text-[#095c7b] ${loading ? 'animate-spin' : ''}`} />
              Refresh Data
            </Button>
          </div>
        </div>
      )}

      {!hideFilters && (
        <Card id="step-report-filters" className="border border-slate-200/80 bg-white shadow-sm rounded-2xl overflow-hidden">
          <CardHeader className="pb-3.5 pt-4 px-5 border-b border-slate-100 bg-slate-50/60">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm sm:text-base font-bold flex items-center gap-2 text-slate-900">
                  <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                    <Filter className="h-4 w-4" />
                  </div>
                  Report Filters &amp; Search Controls
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  Configure your desired filters below and click <strong className="font-semibold text-[#095c7b]">Apply Filters</strong> to update the report.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2.5 self-end sm:self-auto shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleResetFilters}
                  className="h-9 text-xs text-slate-600 hover:text-slate-900 flex items-center gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={handleApplyFilters}
                  className="h-9 text-xs bg-[#095c7b] hover:bg-[#074760] text-white font-semibold flex items-center gap-1.5 px-4 shadow-sm"
                >
                  <Filter className="h-3.5 w-3.5" />
                  Apply Filters
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-5">
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 block">Search Barcode</label>
                <Input
                  placeholder="E.g. MP123456"
                  value={filterBarcode}
                  onChange={e => setFilterBarcode(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleApplyFilters()}
                  className="h-9 text-xs bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 block">Connote Number</label>
                <Input
                  placeholder="E.g. CON-123"
                  value={filterConnoteNumber}
                  onChange={e => setFilterConnoteNumber(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleApplyFilters()}
                  className="h-9 text-xs bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-semibold text-slate-600 block">Signed Customer</label>
                  {!isFranchisee && (
                    <div className="flex items-center gap-1.5">
                      <Switch id="unlinked-filter" checked={filterUnlinked} onCheckedChange={setFilterUnlinked} className="scale-75 data-[state=checked]:bg-[#095c7b]" />
                      <label htmlFor="unlinked-filter" className="text-[10px] font-semibold text-slate-500 cursor-pointer">Unlinked Only</label>
                    </div>
                  )}
                </div>
                <Input
                  placeholder="E.g. Acme Corp"
                  value={filterCustomer}
                  onChange={e => setFilterCustomer(e.target.value)}
                  disabled={!isFranchisee && filterUnlinked}
                  className={!isFranchisee && filterUnlinked ? "h-9 text-xs opacity-50 bg-slate-50" : "h-9 text-xs bg-white"}
                  onKeyDown={e => e.key === 'Enter' && handleApplyFilters()}
                />
              </div>
              {!isFranchisee && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 block">Franchise</label>
                  <MultiSelectCombobox options={uniqueFranchisees} selected={selectedFranchise} onSelectedChange={setSelectedFranchise} placeholder="Select Franchise..." />
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 block">Scan / Sync Date Range</label>
                <SearchableSelect
                  value={filterDateRange}
                  onValueChange={setFilterDateRange}
                  placeholder="Select timeframe"
                  searchPlaceholder="Search timeframe..."
                  sortAlphabetically={false}
                  triggerClassName="h-9 text-xs bg-white w-full"
                >
                  <SearchableSelectItem value="all">All Time</SearchableSelectItem>
                  <SearchableSelectItem value="today">Today</SearchableSelectItem>
                  <SearchableSelectItem value="yesterday">Yesterday</SearchableSelectItem>
                  <SearchableSelectItem value="this_week">This Week</SearchableSelectItem>
                  <SearchableSelectItem value="last_7">Last 7 Days</SearchableSelectItem>
                  <SearchableSelectItem value="this_month">This Month</SearchableSelectItem>
                  <SearchableSelectItem value="last_month">Last Month</SearchableSelectItem>
                  <SearchableSelectItem value="last_30">Last 30 Days</SearchableSelectItem>
                  <SearchableSelectItem value="custom">Custom Date Range</SearchableSelectItem>
                </SearchableSelect>
              </div>
              {filterDateRange === 'custom' && (
                <div className="space-y-1.5 w-64">
                  <label className="text-xs font-semibold text-slate-600 block">Custom Date Range</label>
                  <DateRangePicker
                    value={{
                      from: customStartDate ? new Date(customStartDate) : undefined,
                      to: customEndDate ? new Date(customEndDate) : undefined,
                    }}
                    onChange={(range) => {
                      setCustomStartDate(range?.from ? format(range.from, 'yyyy-MM-dd') : '')
                      setCustomEndDate(range?.to ? format(range.to, 'yyyy-MM-dd') : '')
                    }}
                    placeholder="Select custom dates..."
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 block">Speed</label>
                <MultiSelectCombobox options={uniqueSpeeds} selected={selectedSpeed} onSelectedChange={setSelectedSpeed} placeholder="Select Speed..." />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 block">Scan Type</label>
                <MultiSelectCombobox options={uniqueScanTypes} selected={selectedScanType} onSelectedChange={setSelectedScanType} placeholder="Select Type..." />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 block">Courier</label>
                <MultiSelectCombobox options={uniqueCouriers} selected={selectedCourier} onSelectedChange={setSelectedCourier} placeholder="Select Courier..." />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {!onlyTimelineCharts && (
        <>
          {/* KPI Stats */}
          <div id="step-report-metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#095c7b] via-sky-500 to-[#103d39]" />
              <CardContent className="p-5 flex flex-row items-start justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Filtered Packages</p>
                    <SectionHelp content="Total number of scanned packages that match your active filter criteria." />
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums tracking-tight"><AnimatedMetric value={metrics.totalPackages} /></div>
                  <p className="text-[11px] font-medium text-slate-500">Matched scan records</p>
                </div>
                <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b] group-hover:bg-[#095c7b] group-hover:text-white transition-colors">
                  <Package className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-orange-400 to-yellow-500" />
              <CardContent className="p-5 flex flex-row items-start justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Missing Real-time Status</p>
                    <SectionHelp content="Packages that have scan records but lack a real-time status update from the courier service." />
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-amber-600 tabular-nums tracking-tight"><AnimatedMetric value={metrics.missingRealTimeStatusCount} /></div>
                  <p className="text-[11px] font-medium text-slate-500">Awaiting courier telemetry</p>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 group-hover:bg-amber-500 group-hover:text-white transition-colors">
                  <RefreshCw className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-rose-500 via-red-400 to-pink-600" />
              <CardContent className="p-5 flex flex-row items-start justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Status: Not Delivered</p>
                    <SectionHelp content="Packages that are currently in transit, delayed, or otherwise not yet delivered to the destination." />
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-rose-600 tabular-nums tracking-tight"><AnimatedMetric value={metrics.notDeliveredCount} /></div>
                  <p className="text-[11px] font-medium text-slate-500">In transit or pending</p>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-600 group-hover:bg-rose-600 group-hover:text-white transition-colors">
                  <Clock className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-green-600" />
              <CardContent className="p-5 flex flex-row items-start justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Avg Transit Time</p>
                    <SectionHelp content="Average business days elapsed from the first scan to delivery. Excludes weekends and Australian public holidays." />
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-emerald-600 tabular-nums tracking-tight"><AnimatedMetric value={metrics.avgTransitDays} /> {metrics.avgTransitDays !== 'N/A' && <span className="text-base font-bold">days</span>}</div>
                  <p className="text-[11px] font-medium text-slate-500">First scan to delivered</p>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                  <Clock className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-teal-500 via-[#103d39] to-emerald-600" />
              <CardContent className="p-5 flex flex-row items-start justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">On-Time Delivery Rate</p>
                    <SectionHelp content="Percentage of delivered packages that arrived within the courier's estimated delivery speed timeframe." />
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-teal-700 tabular-nums tracking-tight"><AnimatedMetric value={metrics.onTimeRate !== 'N/A' ? `${metrics.onTimeRate}%` : 'N/A'} /></div>
                  <p className="text-[11px] font-medium text-slate-500">Within speed benchmark</p>
                </div>
                <div className="p-2.5 rounded-xl bg-teal-500/10 text-teal-600 group-hover:bg-teal-600 group-hover:text-white transition-colors">
                  <CheckCircle className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Dialog>
              <DialogTrigger asChild>
                <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 hover:border-rose-300 transition-all duration-200">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-rose-500 via-red-500 to-pink-600" />
                  <CardContent className="p-5 flex flex-row items-start justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Exceptions</p>
                        <SectionHelp content="Count of packages flagged by the courier with status exceptions (such as returned to sender, damaged, or delayed)." />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-rose-600 tabular-nums tracking-tight"><AnimatedMetric value={metrics.exceptionCount} /></div>
                      <p className="text-[11px] font-semibold text-rose-600/80 group-hover:underline">Click to inspect exceptions →</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-600 group-hover:bg-rose-600 group-hover:text-white transition-colors">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                  </CardContent>
                </Card>
              </DialogTrigger>
              <DialogContent className="max-w-5xl max-h-[80vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="text-[#095c7b] font-bold">Active Exceptions ({metrics.activeExceptions.length})</DialogTitle>
                </DialogHeader>
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead>Package</TableHead>
                      <TableHead>Customer</TableHead>
                      <TableHead>Status &amp; Location</TableHead>
                      <TableHead>Last Updated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metrics.activeExceptions.map((item: any, idx: number) => (
                      <TableRow key={idx}>
                        <TableCell>
                          <Link href={`/scans?barcode=${item.barcode}`} className="text-[#095c7b] hover:underline font-bold block">
                            {item.barcode}
                          </Link>
                          {item.order_number && item.order_number !== 'N/A' && (
                            <span className="text-xs text-muted-foreground">Ord: {item.order_number}</span>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[150px] truncate" title={item.customer}>
                          {item.companyId ? (
                            <Link href={`/companies/${item.companyId}`} className="text-[#095c7b] hover:underline font-medium">
                              {item.customer}
                            </Link>
                          ) : (
                            item.customer
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium text-sm truncate max-w-[250px]" title={item.status}>{item.status}</span>
                            {item.last_location && item.last_location !== 'Unknown' && (
                              <span className="text-xs text-slate-500 truncate max-w-[250px]" title={item.last_location}>{item.last_location}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm whitespace-nowrap">{item.updated_at}</TableCell>
                      </TableRow>
                    ))}
                    {metrics.activeExceptions.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground h-24">No active exceptions found.</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </DialogContent>
            </Dialog>

            <Dialog>
              <DialogTrigger asChild>
                <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white cursor-pointer hover:shadow-lg hover:-translate-y-0.5 hover:border-amber-300 transition-all duration-200">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-orange-400 to-yellow-500" />
                  <CardContent className="p-5 flex flex-row items-start justify-between">
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Late Deliveries {"&gt;"} 2 Days</p>
                      <div className="text-2xl sm:text-3xl font-black text-amber-600 tabular-nums tracking-tight">{metrics.lateDeliveries.length}</div>
                      <p className="text-[11px] font-semibold text-amber-600/80 group-hover:underline">Click to view delayed →</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 group-hover:bg-amber-500 group-hover:text-white transition-colors">
                      <Scan className="h-5 w-5" />
                    </div>
                  </CardContent>
                </Card>
              </DialogTrigger>
              <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="text-[#095c7b] font-bold">Late Deliveries ({metrics.lateDeliveries.length})</DialogTitle>
                </DialogHeader>
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead>Package</TableHead>
                      <TableHead>Customer</TableHead>
                      <TableHead>Status &amp; Location</TableHead>
                      <TableHead>Timeline</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metrics.lateDeliveries.map((item: any, idx: number) => (
                      <TableRow key={idx}>
                        <TableCell>
                          <Link href={`/scans?barcode=${item.barcode}`} className="text-[#095c7b] hover:underline font-bold block">
                            {item.barcode}
                          </Link>
                          {item.order_number && item.order_number !== 'N/A' && (
                            <span className="text-xs text-muted-foreground">Ord: {item.order_number}</span>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[150px] truncate" title={item.customer}>
                          {item.companyId ? (
                            <Link href={`/companies/${item.companyId}`} className="text-[#095c7b] hover:underline font-medium">
                              {item.customer}
                            </Link>
                          ) : (
                            item.customer
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium text-sm truncate max-w-[250px]" title={item.status}>{item.status}</span>
                            {item.last_location && item.last_location !== 'Unknown' && (
                              <span className="text-xs text-slate-500 truncate max-w-[250px]" title={item.last_location}>{item.last_location}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex flex-col text-xs">
                            <span><span className="text-slate-500">Sync:</span> {item.sync_date}</span>
                            <span><span className="text-slate-500">Delivered:</span> {item.delivered_date}</span>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                    {metrics.lateDeliveries.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground h-24">No late deliveries found.</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </DialogContent>
            </Dialog>

            <Card className="group relative overflow-hidden border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 via-sky-400 to-cyan-600" />
              <CardContent className="p-5 flex flex-row items-start justify-between">
                <div className="space-y-1.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Unique Customers</p>
                  <div className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums tracking-tight"><AnimatedMetric value={metrics.totalUniqueCustomers} /></div>
                  <p className="text-[11px] font-medium text-slate-500">
                    {isFranchisee ? 'Active scanning customers' : `${metrics.totalUniqueFranchisees} Franchisees involved`}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                  <Users className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Customer Health Stats */}
          <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
            <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Activity className="h-4 w-4 text-[#095c7b]" />
                    Customer Health &amp; Retention
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Cohort comparison based on selected date range ({metrics.currentPeriodString} vs {metrics.prevPeriodString})
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <Dialog>
                  <DialogTrigger asChild>
                    <Card className="group relative overflow-hidden border border-slate-200/80 rounded-xl cursor-pointer hover:shadow-md hover:border-blue-300 transition-all bg-slate-50/40 hover:bg-white">
                      <div className="absolute top-0 left-0 right-0 h-1 bg-blue-500" />
                      <CardContent className="p-4 flex flex-col justify-center items-center space-y-1.5 h-full">
                        <div className="p-2 rounded-lg bg-blue-500/10 text-blue-600 mb-0.5">
                          <Activity className="h-5 w-5" />
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums"><AnimatedMetric value={metrics.activeCustomersList.length} /></div>
                        <p className="text-xs font-bold text-slate-600 text-center">Active Customers</p>
                      </CardContent>
                    </Card>
                  </DialogTrigger>
                  <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle className="text-[#095c7b] font-bold">Active Customers ({metrics.activeCustomersList.length})</DialogTitle>
                    </DialogHeader>
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead>Customer</TableHead>
                          <TableHead>Scans (Current Period) <span className="font-normal text-xs text-muted-foreground ml-1">{metrics.currentPeriodString}</span></TableHead>
                          <TableHead>Scans (Previous Period) <span className="font-normal text-xs text-muted-foreground ml-1">{metrics.prevPeriodString}</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {metrics.activeCustomersList.map((c: any, i: number) => (
                          <TableRow key={i}>
                            <TableCell className="font-medium">
                              {c.companyId ? (
                                <Link href={`/companies/${c.companyId}`} className="text-[#095c7b] hover:underline font-semibold">
                                  {c.name}
                                </Link>
                              ) : (
                                c.name
                              )}
                            </TableCell>
                            <TableCell className="tabular-nums font-semibold">{c.currentPeriodScans}</TableCell>
                            <TableCell className="tabular-nums">{c.prevPeriodScans}</TableCell>
                          </TableRow>
                        ))}
                        {metrics.activeCustomersList.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={3} className="text-center text-muted-foreground h-24">No active customers found for this period.</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </DialogContent>
                </Dialog>

                <Dialog>
                  <DialogTrigger asChild>
                    <Card className="group relative overflow-hidden border border-slate-200/80 rounded-xl cursor-pointer hover:shadow-md hover:border-emerald-300 transition-all bg-slate-50/40 hover:bg-white">
                      <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-500" />
                      <CardContent className="p-4 flex flex-col justify-center items-center space-y-1.5 h-full">
                        <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 mb-0.5">
                          <UserPlus className="h-5 w-5" />
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-emerald-600 tabular-nums"><AnimatedMetric value={metrics.newCustomersList.length} /></div>
                        <p className="text-xs font-bold text-slate-600 text-center">New Customers</p>
                      </CardContent>
                    </Card>
                  </DialogTrigger>
                  <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle className="text-[#095c7b] font-bold">New Customers ({metrics.newCustomersList.length})</DialogTitle>
                    </DialogHeader>
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead>Customer</TableHead>
                          <TableHead>First Scan</TableHead>
                          <TableHead>Scans (Current Period) <span className="font-normal text-xs text-muted-foreground ml-1">{metrics.currentPeriodString}</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {metrics.newCustomersList.map((c: any, i: number) => (
                          <TableRow key={i}>
                            <TableCell className="font-medium">
                              {c.companyId ? (
                                <Link href={`/companies/${c.companyId}`} className="text-[#095c7b] hover:underline font-semibold">
                                  {c.name}
                                </Link>
                              ) : (
                                c.name
                              )}
                            </TableCell>
                            <TableCell>{c.firstScanDate ? getFormattedDateDDMMYYYY(toYMD(c.firstScanDate)) : 'Unknown'}</TableCell>
                            <TableCell className="tabular-nums font-semibold">{c.currentPeriodScans}</TableCell>
                          </TableRow>
                        ))}
                        {metrics.newCustomersList.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={3} className="text-center text-muted-foreground h-24">No new customers found for this period.</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </DialogContent>
                </Dialog>

                <Dialog>
                  <DialogTrigger asChild>
                    <Card className="group relative overflow-hidden border border-slate-200/80 rounded-xl cursor-pointer hover:shadow-md hover:border-rose-300 transition-all bg-slate-50/40 hover:bg-white">
                      <div className="absolute top-0 left-0 right-0 h-1 bg-rose-500" />
                      <CardContent className="p-4 flex flex-col justify-center items-center space-y-1.5 h-full">
                        <div className="p-2 rounded-lg bg-rose-500/10 text-rose-600 mb-0.5">
                          <UserMinus className="h-5 w-5" />
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-rose-600 tabular-nums"><AnimatedMetric value={metrics.droppedCustomersList.length} /></div>
                        <p className="text-xs font-bold text-slate-600 text-center">Dropped Customers</p>
                      </CardContent>
                    </Card>
                  </DialogTrigger>
                  <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle className="text-[#095c7b] font-bold">Dropped Customers ({metrics.droppedCustomersList.length})</DialogTitle>
                    </DialogHeader>
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead>Customer</TableHead>
                          <TableHead>Scans (Current Period) <span className="font-normal text-xs text-muted-foreground ml-1">{metrics.currentPeriodString}</span></TableHead>
                          <TableHead>Scans (Previous Period) <span className="font-normal text-xs text-muted-foreground ml-1">{metrics.prevPeriodString}</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {metrics.droppedCustomersList.map((c: any, i: number) => (
                          <TableRow key={i}>
                            <TableCell className="font-medium">
                              {c.companyId ? (
                                <Link href={`/companies/${c.companyId}`} className="text-[#095c7b] hover:underline font-semibold">
                                  {c.name}
                                </Link>
                              ) : (
                                c.name
                              )}
                            </TableCell>
                            <TableCell className="text-rose-600 font-bold tabular-nums">{c.currentPeriodScans}</TableCell>
                            <TableCell className="tabular-nums">{c.prevPeriodScans}</TableCell>
                          </TableRow>
                        ))}
                        {metrics.droppedCustomersList.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={3} className="text-center text-muted-foreground h-24">No dropped customers found for this period.</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </DialogContent>
                </Dialog>

                <Dialog>
                  <DialogTrigger asChild>
                    <Card className="group relative overflow-hidden border border-slate-200/80 rounded-xl cursor-pointer hover:shadow-md hover:border-amber-300 transition-all bg-slate-50/40 hover:bg-white">
                      <div className="absolute top-0 left-0 right-0 h-1 bg-amber-500" />
                      <CardContent className="p-4 flex flex-col justify-center items-center space-y-1.5 h-full">
                        <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 mb-0.5">
                          <TrendingDown className="h-5 w-5" />
                        </div>
                        <div className="text-2xl sm:text-3xl font-black text-amber-600 tabular-nums"><AnimatedMetric value={metrics.atRiskCustomersList.length} /></div>
                        <p className="text-xs font-bold text-slate-600 text-center">At-Risk Customers</p>
                      </CardContent>
                    </Card>
                  </DialogTrigger>
                  <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle className="text-[#095c7b] font-bold">At-Risk Customers ({metrics.atRiskCustomersList.length})</DialogTitle>
                      <DialogDescription>Customers whose scan volume dropped by more than 50% compared to the previous period.</DialogDescription>
                    </DialogHeader>
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead>Customer</TableHead>
                          <TableHead>Scans (Current Period) <span className="font-normal text-xs text-muted-foreground ml-1">{metrics.currentPeriodString}</span></TableHead>
                          <TableHead>Scans (Previous Period) <span className="font-normal text-xs text-muted-foreground ml-1">{metrics.prevPeriodString}</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {metrics.atRiskCustomersList.map((c: any, i: number) => (
                          <TableRow key={i}>
                            <TableCell className="font-medium">
                              {c.companyId ? (
                                <Link href={`/companies/${c.companyId}`} className="text-[#095c7b] hover:underline font-semibold">
                                  {c.name}
                                </Link>
                              ) : (
                                c.name
                              )}
                            </TableCell>
                            <TableCell className="text-amber-600 font-bold tabular-nums">{c.currentPeriodScans}</TableCell>
                            <TableCell className="tabular-nums">{c.prevPeriodScans}</TableCell>
                          </TableRow>
                        ))}
                        {metrics.atRiskCustomersList.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={3} className="text-center text-muted-foreground h-24">No at-risk customers found.</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </DialogContent>
                </Dialog>

                <Card className="relative overflow-hidden border border-slate-200/80 rounded-xl bg-slate-50/40">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-[#095c7b]" />
                  <CardContent className="p-4 flex flex-col justify-center items-center space-y-1.5 h-full">
                    <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b] mb-0.5">
                      <TrendingUp className="h-5 w-5" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-[#095c7b] tabular-nums"><AnimatedMetric value={metrics.retentionRate !== 'N/A' ? `${metrics.retentionRate}%` : 'N/A'} /></div>
                    <p className="text-xs font-bold text-slate-600 text-center">Retention Rate</p>
                  </CardContent>
                </Card>

                <Card className="relative overflow-hidden border border-slate-200/80 rounded-xl bg-slate-50/40">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-teal-500" />
                  <CardContent className="p-4 flex flex-col justify-center items-center space-y-1.5 h-full">
                    <div className="p-2 rounded-lg bg-teal-500/10 text-teal-600 mb-0.5">
                      <Package className="h-5 w-5" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-teal-700 tabular-nums"><AnimatedMetric value={metrics.avgUniqueBarcodesPerActive} /></div>
                    <p className="text-xs font-bold text-slate-600 text-center">Avg Barcodes / Active</p>
                  </CardContent>
                </Card>
              </div>
            </CardContent>
          </Card>

          {/* Rolling Customers Retention Metric (Week / Month / Quarter / Year) */}
          <div className="grid gap-4 md:grid-cols-1 lg:grid-cols-1">
            <Dialog>
              <DialogTrigger asChild>
                <Card className="cursor-pointer border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:shadow-md hover:border-[#095c7b]/40 transition-all overflow-hidden">
                  <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-1.5">
                          <span>New Customers vs Lost Customers — {RETENTION_PERIOD_META[retentionPeriod].titleSuffix}</span>
                          <SectionHelp content="Compares newly acquired customers (first scan seen in selected period) against lost customers (no scans seen for 8 weeks after previously scanning)." />
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500 mt-0.5">Click chart to view the detailed list of new and lost customers.</CardDescription>
                      </div>
                      <ChartPeriodToggle value={retentionPeriod} onChange={setRetentionPeriod} />
                    </div>
                  </CardHeader>
                  <CardContent className="p-6">
                    <div className="h-[260px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={metrics.customerRetentionByPeriod?.[retentionPeriod]?.chartData ?? metrics.twelveWeeksData}
                          margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                          stackOffset="sign"
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="weekLabel" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                          <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                          <Tooltip />
                          <Legend verticalAlign="bottom" height={36} />
                          <Bar dataKey="newCount" name="New customers" fill="#10b981" radius={[4, 4, 0, 0]} stackId="stack" />
                          <Bar dataKey="lostCount" name="Lost customers (shown negative)" fill="#ef4444" radius={[0, 0, 4, 4]} stackId="stack" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              </DialogTrigger>
              <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-6">
                    <div>
                      <DialogTitle className="text-[#095c7b] font-bold">{RETENTION_PERIOD_META[retentionPeriod].dialogTitle}</DialogTitle>
                      <DialogDescription>{RETENTION_PERIOD_META[retentionPeriod].dialogDescription}</DialogDescription>
                    </div>
                    <ChartPeriodToggle value={retentionPeriod} onChange={setRetentionPeriod} />
                  </div>
                </DialogHeader>
                {(() => {
                  const periodNewList = metrics.customerRetentionByPeriod?.[retentionPeriod]?.newCustomers ?? metrics.newCustomersLast12Weeks ?? [];
                  const periodLostList = metrics.customerRetentionByPeriod?.[retentionPeriod]?.lostCustomers ?? metrics.lostCustomersLast12Weeks ?? [];
                  return (
                    <div className="grid gap-6 md:grid-cols-2 mt-4">
                      <div>
                        <h3 className="font-bold text-slate-900 mb-2 text-sm">New Customers ({periodNewList.length})</h3>
                        <div className="border rounded-xl overflow-hidden">
                          <Table>
                            <TableHeader className="bg-slate-50">
                              <TableRow>
                                <TableHead>Customer</TableHead>
                                <TableHead>First Seen</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {periodNewList.map((c: any, i: number) => (
                                <TableRow key={i}>
                                  <TableCell className="font-medium">
                                    {c.companyId ? (
                                      <Link href={`/companies/${c.companyId}`} className="text-[#095c7b] hover:underline font-semibold">
                                        {c.name}
                                      </Link>
                                    ) : c.name}
                                  </TableCell>
                                  <TableCell>{c.firstScanDate ? getFormattedDateDDMMYYYY(toYMD(c.firstScanDate)) : 'Unknown'}</TableCell>
                                </TableRow>
                              ))}
                              {periodNewList.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={2} className="text-center text-muted-foreground h-16">No new customers found.</TableCell>
                                </TableRow>
                              )}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 mb-2 text-sm">Lost Customers ({periodLostList.length})</h3>
                        <div className="border rounded-xl overflow-hidden">
                          <Table>
                            <TableHeader className="bg-slate-50">
                              <TableRow>
                                <TableHead>Customer</TableHead>
                                <TableHead>Last Seen</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {periodLostList.map((c: any, i: number) => (
                                <TableRow key={i}>
                                  <TableCell className="font-medium">
                                    {c.companyId ? (
                                      <Link href={`/companies/${c.companyId}`} className="text-[#095c7b] hover:underline font-semibold">
                                        {c.name}
                                      </Link>
                                    ) : c.name}
                                  </TableCell>
                                  <TableCell>{c.lastScanDate ? getFormattedDateDDMMYYYY(toYMD(c.lastScanDate)) : 'Unknown'}</TableCell>
                                </TableRow>
                              ))}
                              {periodLostList.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={2} className="text-center text-muted-foreground h-16">No lost customers found.</TableCell>
                                </TableRow>
                              )}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </DialogContent>
            </Dialog>
          </div>
        </>
      )}

      {/* Charts Row 1: Timeline */}
      <div id="step-report-charts" className="grid gap-6 md:grid-cols-1 lg:grid-cols-2">
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-1.5">
                  <span>{SCANS_PERIOD_META[scansTimelinePeriod].title}</span>
                  <SectionHelp content="Volume of package scan events over the selected timeframe (Week, Month, Quarter, or Year)." />
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  {SCANS_PERIOD_META[scansTimelinePeriod].description}
                </CardDescription>
              </div>
              <ChartPeriodToggle value={scansTimelinePeriod} onChange={setScansTimelinePeriod} />
            </div>
          </CardHeader>
          <CardContent className="p-6">
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={metrics.timelineByPeriod?.[scansTimelinePeriod] ?? metrics.timelineData}
                  margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="scans" fill="#095c7b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-1.5">
                  <span>{PRODUCT_TYPES_PERIOD_META[productTypesPeriod].title}</span>
                  <SectionHelp content="Scan volume breakdown by product types (e.g., Satchels, Parcels, Letters) over the selected timeframe." />
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  {PRODUCT_TYPES_PERIOD_META[productTypesPeriod].description}
                </CardDescription>
              </div>
              <ChartPeriodToggle value={productTypesPeriod} onChange={setProductTypesPeriod} />
            </div>
          </CardHeader>
          <CardContent className="p-6">
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={metrics.productTypeByPeriod?.[productTypesPeriod] ?? metrics.productTypeDailyData}
                  margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Legend verticalAlign="bottom" height={36} />
                  {metrics.productTypes.map((pt: any, i: number) => (
                    <Bar key={pt} dataKey={pt} stackId="a" fill={COLORS[i % COLORS.length]} radius={metrics.productTypes.length === 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {!hideExtraCharts && (
        <>
          {/* Charts Row 2: Franchisee & Customers */}
          <div className={`grid gap-6 ${isFranchisee ? 'md:grid-cols-1 lg:grid-cols-1' : 'md:grid-cols-2 lg:grid-cols-2'}`}>
            {!isFranchisee && (
              <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
                <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                  <CardTitle className="text-sm sm:text-base font-bold text-slate-800">Scans by Franchisee</CardTitle>
                  <CardDescription className="text-xs text-slate-500">Top 15 franchisees by scan volume (filtered)</CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.franchiseeData} layout="vertical" margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis dataKey="name" type="category" tick={{ fontSize: 10, fill: '#334155' }} width={100} axisLine={false} tickLine={false} />
                        <Tooltip />
                        <Bar dataKey="value" fill="#f59e0b" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
              <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800">Top 15 Customers by Scans</CardTitle>
                <CardDescription className="text-xs text-slate-500">Customers generating the most scan events (filtered)</CardDescription>
              </CardHeader>
              <CardContent className="p-6">
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.customerData} margin={{ top: 5, right: 30, left: 20, bottom: 60 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} angle={-45} textAnchor="end" height={80} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="value" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 md:grid-cols-1 lg:grid-cols-1">
            <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
              <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800">Top 15 Partner Locations by Scans</CardTitle>
                <CardDescription className="text-xs text-slate-500">Partner locations handling the most scan events (filtered)</CardDescription>
              </CardHeader>
              <CardContent className="p-6">
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.partnerLocationData} margin={{ top: 5, right: 30, left: 20, bottom: 60 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} angle={-45} textAnchor="end" height={80} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="value" fill="#ec4899" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Charts Row 2.5: Statuses & Bottlenecks */}
          <div className="grid gap-6 md:grid-cols-1 lg:grid-cols-2">
            <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
              <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800">Real Time Statuses</CardTitle>
                <CardDescription className="text-xs text-slate-500">Current tracking status distribution across packages</CardDescription>
              </CardHeader>
              <CardContent className="p-6">
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.statusData} margin={{ top: 5, right: 30, left: 20, bottom: 60 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} angle={-45} textAnchor="end" height={80} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="value" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
              <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800">Geographic Bottlenecks</CardTitle>
                <CardDescription className="text-xs text-slate-500">Last known locations for undelivered packages</CardDescription>
              </CardHeader>
              <CardContent className="p-6">
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.locationData} layout="vertical" margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis dataKey="name" type="category" tick={{ fontSize: 10, fill: '#334155' }} width={100} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="value" fill="#ef4444" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Charts Row 3: Couriers & Speeds */}
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            <Card className="lg:col-span-1 border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
              <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800">Couriers</CardTitle>
                <CardDescription className="text-xs text-slate-500">Distribution of couriers handling packages (filtered)</CardDescription>
              </CardHeader>
              <CardContent className="p-6">
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.courierData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={80}
                        paddingAngle={5}
                        dataKey="value"
                      >
                        {metrics.courierData.map((entry: any, index: number) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend verticalAlign="bottom" height={36} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2 border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
              <CardHeader className="py-4 px-6 border-b border-slate-100 bg-slate-50/50">
                <CardTitle className="text-sm sm:text-base font-bold text-slate-800">Delivery Speeds</CardTitle>
                <CardDescription className="text-xs text-slate-500">Scans categorized by delivery speeds (filtered)</CardDescription>
              </CardHeader>
              <CardContent className="p-6">
                <div className="h-[300px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.speedData} layout="vertical" margin={{ top: 5, right: 30, left: 50, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis dataKey="name" type="category" tick={{ fontSize: 10, fill: '#334155' }} width={120} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Legend />
                      <Bar name="Packages" dataKey="value" fill="#10b981" radius={[0, 4, 4, 0]} />
                      <Bar name="Customers" dataKey="customers" fill="#8b5cf6" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
