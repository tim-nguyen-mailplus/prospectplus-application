'use client'

import React, { useEffect, useState, useMemo } from 'react'
import { useExportAccess } from '@/hooks/use-export-access'
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { AnimatedMetric } from '@/components/ui/animated-number'
import { Loader, FullScreenLoader } from '@/components/ui/loader'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { PageHeader } from '@/components/ui/page-header'
import { SearchableSelect } from '@/components/ui/searchable-select'
import {
  TrendingDown,
  TrendingUp,
  Minus,
  Download,
  FileText,
  ExternalLink,
  RefreshCw,
  Phone,
  PhoneCall,
  Mail,
  Filter,
  RotateCcw,
  Search,
  X,
  Clock,
  CheckCircle2,
  SlidersHorizontal,
} from 'lucide-react'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DateRangePicker } from '@/components/ui/date-range-picker'
import { format } from 'date-fns'
import { cn, getQuickDateRange } from '@/lib/utils'
import Link from 'next/link'
import { LogNoteDialog } from '@/components/log-note-dialog'
import { usePerformance } from '@/hooks/use-performance'
import { useAuth } from '@/hooks/use-auth'
import { logCsCallActivity, logActivity } from '@/services/firebase'
import { initiateOutboundCall, buildInitiatedCallActivity } from '@/lib/telephony'
import {
  isFranchiseeRole,
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
} from '@/lib/lead-permissions'
import { buildFranchiseeLookup, buildFranchiseeFilterOptions } from '@/lib/franchisee-resolver'

interface CustomerStats {
  id: string;
  prospectPlusId?: string;
  companyId?: string;
  type?: 'companies' | 'leads';
  name: string;
  franchisee: string;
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
  lastScanDate: string | Date | null;
  lastContact?: {
    date: string | null;
    type: string | null;
    author: string | null;
    notes: string | null;
  } | null;
}

const getFormattedDateDDMMYYYY = (date: Date | null) => {
  if (!date || isNaN(date.getTime())) return 'N/A';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

const DATE_RANGE_OPTIONS = [
  { value: 'prev_and_this_month', label: 'Prev & This Month' },
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This Week' },
  { value: 'last_7', label: 'Last 7 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'last_30', label: 'Last 30 Days' },
  { value: 'custom', label: 'Custom Date Range' },
];

const MODE_OPTIONS = [
  { value: 'weekly', label: 'Weekly Comparison' },
  { value: 'monthly', label: 'Monthly Comparison' },
];

const SORT_OPTIONS = [
  { value: 'rank', label: 'Rank (Barcodes)' },
  { value: 'color_red', label: 'Drop-off Risk (Red First)' },
  { value: 'color_green', label: 'Growth (Green First)' },
];

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'below', label: 'Below Average (<90%)' },
  { value: 'similar', label: 'Similar (90% - 110%)' },
  { value: 'above', label: 'Above Average (>110%)' },
];

const getUsageStatus = (current: number, average: number) => {
  if (average === 0 && current > 0) return 'above';
  if (average === 0 && current === 0) return 'similar';

  const ratio = current / average;
  if (ratio < 0.9) return 'below';
  if (ratio > 1.1) return 'above';
  return 'similar';
}

const UsageBadge = ({ current, average }: { current: number, average: number }) => {
  const status = getUsageStatus(current, average);
  const diff = Math.round(current - average);
  const pct = average > 0 ? Math.round(((current - average) / average) * 100) : (current > 0 ? 100 : 0);

  if (status === 'below') {
    return (
      <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200/80 flex items-center gap-1 w-max font-medium tabular-nums shadow-2xs">
        <TrendingDown className="h-3 w-3 shrink-0" />
        <span>{diff > 0 ? '+' : ''}{diff.toLocaleString()} ({pct}%)</span>
      </Badge>
    );
  }
  if (status === 'above') {
    return (
      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200/80 flex items-center gap-1 w-max font-medium tabular-nums shadow-2xs">
        <TrendingUp className="h-3 w-3 shrink-0" />
        <span>{diff > 0 ? '+' : ''}{diff.toLocaleString()} ({pct > 0 ? '+' : ''}{pct}%)</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200/80 flex items-center gap-1 w-max font-medium tabular-nums shadow-2xs">
      <Minus className="h-3 w-3 shrink-0" />
      <span>{diff > 0 ? '+' : ''}{diff.toLocaleString()} ({pct > 0 ? '+' : ''}{pct}%)</span>
    </Badge>
  );
}

export function TopUsersClient() {
  const exportAccess = useExportAccess('marketing_scans', 'Top Users Scans')
  const { userProfile } = useAuth();
  const isFranchisee = isFranchiseeRole(userProfile);
  const activeFranchisee = useMemo(() => getActiveFranchiseeForUser(userProfile), [userProfile]);
  const loggedInCsName = userProfile?.displayName || userProfile?.name || userProfile?.email || 'CS Agent';

  const [loading, setLoading] = useState(true)
  const [topUsers, setTopUsers] = useState<CustomerStats[]>([])
  // Draft filter states (bound to UI controls)
  const [searchTerm, setSearchTerm] = useState('')
  const [filterColorCode, setFilterColorCode] = useState('all')
  const [selectedFranchise, setSelectedFranchise] = useState<string[]>([])
  const [filterDateRange, setFilterDateRange] = useState('prev_and_this_month')
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')
  const [sortBy, setSortBy] = useState('rank')
  const [timeframeMode, setTimeframeMode] = useState<'weekly' | 'monthly'>('weekly')

  // Applied filter states (used for API calls & active table filtering)
  const [appliedSearchTerm, setAppliedSearchTerm] = useState('')
  const [appliedColorCode, setAppliedColorCode] = useState('all')
  const [appliedFranchise, setAppliedFranchise] = useState<string[]>([])
  const [appliedFilterDateRange, setAppliedFilterDateRange] = useState('prev_and_this_month')
  const [appliedCustomStartDate, setAppliedCustomStartDate] = useState('')
  const [appliedCustomEndDate, setAppliedCustomEndDate] = useState('')
  const [appliedSortBy, setAppliedSortBy] = useState('rank')
  const [appliedTimeframeMode, setAppliedTimeframeMode] = useState<'weekly' | 'monthly'>('weekly')

  const [selectedCustomerForNote, setSelectedCustomerForNote] = useState<{ id: string; companyName: string; type: 'companies' | 'leads' } | null>(null)

  // Call dialog state
  const [selectedCustomerForCall, setSelectedCustomerForCall] = useState<{ stat: CustomerStats } | null>(null)
  const [callOutcome, setCallOutcome] = useState('Call Back/Follow-up')
  const [callNotes, setCallNotes] = useState('')
  const [submittingCall, setSubmittingCall] = useState(false)

  const { setLoadTime, setPageName, setIsCustom } = usePerformance()

  useEffect(() => {
    setIsCustom(true);
    setPageName("Top Barcode Users");
  }, [setIsCustom, setPageName]);

  const [isRefreshing, setIsRefreshing] = useState(false)
  const [cachedAt, setCachedAt] = useState<string | null>(null)

  const fetchData = async (
    forceRefresh = false,
    rangeToFetch = appliedFilterDateRange,
    startToFetch = appliedCustomStartDate,
    endToFetch = appliedCustomEndDate
  ) => {
    const startTimePerf = performance.now()
    try {
      setLoading(true)
      if (forceRefresh) setIsRefreshing(true)
      let startStr = ''
      let endStr = ''

      const today = new Date()
      today.setHours(23, 59, 59, 999)

      let startDate = new Date(0)
      let endDate = new Date(today)

      if (rangeToFetch && rangeToFetch !== 'all' && rangeToFetch !== 'custom') {
        const range = getQuickDateRange(rangeToFetch === 'last_7' ? 'last7' : (rangeToFetch === 'last_30' ? 'last30' : rangeToFetch))
        startDate = range.from
        endDate = range.to
      } else if (rangeToFetch === 'custom') {
        if (startToFetch) {
          startDate = new Date(startToFetch)
          startDate.setHours(0, 0, 0, 0)
        }
        if (endToFetch) {
          endDate = new Date(endToFetch)
          endDate.setHours(23, 59, 59, 999)
        }
      }

      if (startDate.getTime() !== new Date(0).getTime()) {
        startStr = startDate.toISOString()
      }
      endStr = endDate.toISOString()

      const params = new URLSearchParams({
        startDate: startStr,
        endDate: endStr,
        range: rangeToFetch,
      })
      if (forceRefresh) params.set('refresh', 'true')
      if (isFranchisee) {
        params.set('isFranchisee', 'true')
        if (userProfile?.uid) params.set('uid', userProfile.uid)
        if (activeFranchisee.name) params.set('franchisee', activeFranchisee.name)
        if (activeFranchisee.id) params.set('franchiseeId', activeFranchisee.id)
      }

      const url = `/api/scans/top-users?${params.toString()}`
      const res = await fetch(url)
      if (!res.ok) throw new Error('API request failed')
      const data = await res.json()

      setTopUsers(data.customers || [])
      if (data.cachedAt) {
        setCachedAt(data.cachedAt)
      }
    } catch (error) {
      console.error("Error fetching top users report data:", error)
    } finally {
      setLoading(false)
      setIsRefreshing(false)
      setLoadTime(Math.round(performance.now() - startTimePerf))
    }
  }

  useEffect(() => {
    fetchData(false, appliedFilterDateRange, appliedCustomStartDate, appliedCustomEndDate)
  }, [isFranchisee, activeFranchisee.name, activeFranchisee.id])

  const handleApplyFilters = () => {
    setAppliedSearchTerm(searchTerm);
    setAppliedColorCode(filterColorCode);
    setAppliedFranchise(selectedFranchise);
    setAppliedFilterDateRange(filterDateRange);
    setAppliedCustomStartDate(customStartDate);
    setAppliedCustomEndDate(customEndDate);
    setAppliedSortBy(sortBy);
    setAppliedTimeframeMode(timeframeMode);

    fetchData(false, filterDateRange, customStartDate, customEndDate);
  };

  const handleResetFilters = () => {
    setSearchTerm('');
    setFilterColorCode('all');
    setSelectedFranchise([]);
    setFilterDateRange('prev_and_this_month');
    setCustomStartDate('');
    setCustomEndDate('');
    setSortBy('rank');
    setTimeframeMode('weekly');

    setAppliedSearchTerm('');
    setAppliedColorCode('all');
    setAppliedFranchise([]);
    setAppliedFilterDateRange('prev_and_this_month');
    setAppliedCustomStartDate('');
    setAppliedCustomEndDate('');
    setAppliedSortBy('rank');
    setAppliedTimeframeMode('weekly');

    fetchData(false, 'prev_and_this_month', '', '');
  };

  const handleSaveCallOutcome = async () => {
    if (!selectedCustomerForCall || !selectedCustomerForCall.stat.companyId) return;
    setSubmittingCall(true);
    const stat = selectedCustomerForCall.stat;
    const companyId = stat.companyId;
    if (!companyId) return;
    try {
      await logCsCallActivity(
        companyId,
        {
          outcome: callOutcome,
          notes: callNotes,
          author: loggedInCsName || 'CS Agent',
          salesRecordInternalId: stat.id
        },
        stat.type || 'companies'
      );

      const nowStr = new Date().toISOString();
      setTopUsers(prev => prev.map(u => {
        if (u.id === stat.id) {
          return {
            ...u,
            csCalled: true,
            csCallCount: (u.csCallCount || 0) + 1,
            lastContactedDate: nowStr,
            lastContact: {
              date: nowStr,
              type: 'Update',
              author: loggedInCsName || 'CS Agent',
              notes: `[CS Outcome] ${callOutcome}. Notes: ${callNotes || 'N/A'}`
            }
          };
        }
        return u;
      }));

      setSelectedCustomerForCall(null);
      setCallNotes('');
      setCallOutcome('Call Back/Follow-up');
    } catch (err) {
      console.error("Failed to save CS call activity:", err);
    } finally {
      setSubmittingCall(false);
    }
  };

  const scopedTopUsers = useMemo(() => {
    if (!isFranchisee) return topUsers;
    return topUsers.filter(stat => {
      if (!stat.name || stat.name === 'Unlinked Customer') return false;
      return isCustomerLinkedToLoggedInFranchisee(stat as any, userProfile);
    });
  }, [topUsers, isFranchisee, userProfile]);

  const franchiseeLookup = useMemo(() => {
    return buildFranchiseeLookup([], scopedTopUsers);
  }, [scopedTopUsers]);

  const uniqueFranchisees = useMemo(() => {
    return buildFranchiseeFilterOptions([], scopedTopUsers);
  }, [scopedTopUsers]);

  const filteredStats = useMemo(() => {
    let result = scopedTopUsers.filter(stat => {
      // Search term
      if (appliedSearchTerm && !stat.name.toLowerCase().includes(appliedSearchTerm.toLowerCase()) &&
        !stat.franchisee.toLowerCase().includes(appliedSearchTerm.toLowerCase()) &&
        !stat.id.toLowerCase().includes(appliedSearchTerm.toLowerCase()) &&
        !(stat.prospectPlusId && stat.prospectPlusId.toLowerCase().includes(appliedSearchTerm.toLowerCase())) &&
        !(stat.contactName && stat.contactName.toLowerCase().includes(appliedSearchTerm.toLowerCase())) &&
        !(stat.phone && stat.phone.toLowerCase().includes(appliedSearchTerm.toLowerCase())) &&
        !(stat.email && stat.email.toLowerCase().includes(appliedSearchTerm.toLowerCase()))) {
        return false
      }

      // Franchisee
      if (!isFranchisee && appliedFranchise.length > 0 && !franchiseeLookup.matchesFilter(stat, appliedFranchise)) {
        return false
      }

      // Color Code / Status
      const status = appliedTimeframeMode === 'weekly'
        ? getUsageStatus(stat.currentWeekScans, stat.weeklyAverage)
        : getUsageStatus(stat.currentMonthScans, stat.monthlyAverage)
      if (appliedColorCode !== 'all' && appliedColorCode !== status) {
        return false
      }

      return true
    })

    // Sort
    if (appliedSortBy === 'color_red') {
      result.sort((a, b) => {
        const statusA = appliedTimeframeMode === 'weekly' ? getUsageStatus(a.currentWeekScans, a.weeklyAverage) : getUsageStatus(a.currentMonthScans, a.monthlyAverage)
        const statusB = appliedTimeframeMode === 'weekly' ? getUsageStatus(b.currentWeekScans, b.weeklyAverage) : getUsageStatus(b.currentMonthScans, b.monthlyAverage)
        const valMap = { below: 1, similar: 2, above: 3 }
        return valMap[statusA as keyof typeof valMap] - valMap[statusB as keyof typeof valMap]
      })
    } else if (appliedSortBy === 'color_green') {
      result.sort((a, b) => {
        const statusA = appliedTimeframeMode === 'weekly' ? getUsageStatus(a.currentWeekScans, a.weeklyAverage) : getUsageStatus(a.currentMonthScans, a.monthlyAverage)
        const statusB = appliedTimeframeMode === 'weekly' ? getUsageStatus(b.currentWeekScans, b.weeklyAverage) : getUsageStatus(b.currentMonthScans, b.monthlyAverage)
        const valMap = { above: 1, similar: 2, below: 3 }
        return valMap[statusA as keyof typeof valMap] - valMap[statusB as keyof typeof valMap]
      })
    }

    return result
  }, [scopedTopUsers, isFranchisee, appliedSearchTerm, appliedFranchise, appliedColorCode, appliedSortBy, appliedTimeframeMode, franchiseeLookup])

  const hasPendingFilterChanges = useMemo(() => {
    return (
      searchTerm !== appliedSearchTerm ||
      filterColorCode !== appliedColorCode ||
      filterDateRange !== appliedFilterDateRange ||
      customStartDate !== appliedCustomStartDate ||
      customEndDate !== appliedCustomEndDate ||
      sortBy !== appliedSortBy ||
      timeframeMode !== appliedTimeframeMode ||
      selectedFranchise.length !== appliedFranchise.length ||
      selectedFranchise.some((f, i) => f !== appliedFranchise[i])
    );
  }, [
    searchTerm, appliedSearchTerm,
    filterColorCode, appliedColorCode,
    filterDateRange, appliedFilterDateRange,
    customStartDate, appliedCustomStartDate,
    customEndDate, appliedCustomEndDate,
    sortBy, appliedSortBy,
    timeframeMode, appliedTimeframeMode,
    selectedFranchise, appliedFranchise,
  ]);

  const cohortSummary = useMemo(() => {
    let below = 0;
    let similar = 0;
    let above = 0;
    let pendingCalls = 0;

    for (const stat of filteredStats) {
      const status = appliedTimeframeMode === 'weekly'
        ? getUsageStatus(stat.currentWeekScans, stat.weeklyAverage)
        : getUsageStatus(stat.currentMonthScans, stat.monthlyAverage);
      if (status === 'below') below++;
      else if (status === 'above') above++;
      else similar++;

      if (!stat.csCalled) pendingCalls++;
    }

    return {
      total: filteredStats.length,
      below,
      similar,
      above,
      pendingCalls,
    };
  }, [filteredStats, appliedTimeframeMode]);

  const handleQuickStatusFilter = (status: 'all' | 'below' | 'similar' | 'above') => {
    const nextStatus = appliedColorCode === status ? 'all' : status;
    setFilterColorCode(nextStatus);
    setAppliedColorCode(nextStatus);
  };

  const handleExportCSV = () => {
    const grant = exportAccess.getApprovedGrant('Top Users CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Top Users CSV', 'Top Users Report');
      return;
    }
    const headers = [
      'Rank',
      'Customer Name',
      'Prospect+ ID',
      'Customer NS ID',
      'Franchise',
      'Contact Person',
      'Phone',
      'Email',
      'CS Called',
      'CS Call Count',
      'Last Contacted Date',
      'Total Barcodes (Period)',
      'Last Scan Date',
      'Weekly Avg',
      'Last 7 Days',
      'Weekly Drop-off Status',
      'Monthly Avg',
      'Last 30 Days',
      'Monthly Drop-off Status'
    ]

    const rows = filteredStats.map((stat, idx) => {
      const wStatus = getUsageStatus(stat.currentWeekScans, stat.weeklyAverage)
      const mStatus = getUsageStatus(stat.currentMonthScans, stat.monthlyAverage)

      return [
        idx + 1,
        `"${stat.name.replace(/"/g, '""')}"`,
        `"${(stat.prospectPlusId || stat.companyId || stat.id).replace(/"/g, '""')}"`,
        `"${stat.id.replace(/"/g, '""')}"`,
        `"${(franchiseeLookup.resolveName(stat.franchisee, stat) || stat.franchisee).replace(/"/g, '""')}"`,
        `"${(stat.contactName || '').replace(/"/g, '""')}"`,
        `"${(stat.phone || '').replace(/"/g, '""')}"`,
        `"${(stat.email || '').replace(/"/g, '""')}"`,
        stat.csCalled ? 'Yes' : 'No',
        stat.csCallCount || 0,
        stat.lastContactedDate ? getFormattedDateDDMMYYYY(new Date(stat.lastContactedDate)) : 'N/A',
        stat.allTimeBarcodes,
        getFormattedDateDDMMYYYY(stat.lastScanDate ? new Date(stat.lastScanDate) : null),
        Math.round(stat.weeklyAverage),
        stat.currentWeekScans,
        wStatus,
        Math.round(stat.monthlyAverage),
        stat.currentMonthScans,
        mStatus
      ]
    })

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `top_users_report_${new Date().toISOString().split('T')[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  // Calculate specific date labels for table headers
  const today = new Date()

  const last7Start = new Date(today)
  last7Start.setDate(today.getDate() - 7)
  const last7DaysLabel = `${last7Start.getDate()}/${last7Start.getMonth() + 1} - ${today.getDate()}/${today.getMonth() + 1}`

  const last30Start = new Date(today)
  last30Start.setDate(today.getDate() - 30)
  const last30DaysLabel = `${last30Start.getDate()}/${last30Start.getMonth() + 1} - ${today.getDate()}/${today.getMonth() + 1}`

  if (loading && topUsers.length === 0) {
    return <FullScreenLoader message="Loading top barcode users..." />
  }

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Top 100 Barcode Users"
        description="Spot usage drop-offs early among your top 100 barcode customers."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {cachedAt && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#2A4E43] bg-white border border-[#1A3D33]/10 rounded-lg px-3 py-1.5 font-medium shadow-2xs tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#095c7b]" />
                Updated {new Date(cachedAt).toLocaleString('en-AU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
              </span>
            )}
            <Button
              onClick={() => fetchData(true)}
              disabled={isRefreshing}
              variant="outline"
              className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 hover:border-[#095c7b]/40 shadow-2xs flex items-center gap-2"
            >
              <RefreshCw className={cn("h-4 w-4 text-[#095c7b]", isRefreshing && "animate-spin")} />
              {isRefreshing ? 'Refreshing...' : 'Refresh Data'}
            </Button>
            <Button
              onClick={handleExportCSV}
              variant="outline"
              disabled={filteredStats.length === 0}
              className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 hover:border-[#095c7b]/40 shadow-2xs flex items-center gap-2"
            >
              <Download className="h-4 w-4 text-[#095c7b]" />
              Export CSV
            </Button>
          </div>
        }
      />

      {/* Dedicated Filter Section */}
      <Card id="step-top-filters" className="border border-slate-200/90 bg-white shadow-xs rounded-xl">
        <CardHeader className="pb-3.5 border-b border-slate-100">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2 text-[#1A3D33]">
                <SlidersHorizontal className="h-4 w-4 text-[#095c7b]" />
                Report Filters & Search Controls
              </CardTitle>
              <CardDescription className="text-xs text-slate-500 mt-0.5">
                Configure your filters below and click <strong className="font-medium text-slate-700">Apply Filters</strong> to refresh the leaderboard.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2.5 self-end sm:self-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                className="h-9 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={handleApplyFilters}
                className={cn(
                  "h-9 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white font-medium flex items-center gap-1.5 px-4 shadow-xs transition-all",
                  hasPendingFilterChanges && "ring-2 ring-[#095c7b]/30 ring-offset-1"
                )}
              >
                <Filter className="h-3.5 w-3.5" />
                Apply Filters
                {hasPendingFilterChanges && (
                  <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
                )}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="filter-date-range" className="text-xs font-medium text-slate-600">Scan Date Range</Label>
              <SearchableSelect
                id="filter-date-range"
                value={filterDateRange}
                onValueChange={setFilterDateRange}
                options={DATE_RANGE_OPTIONS}
                placeholder="Scan Date Range"
                searchPlaceholder="Search date range..."
                triggerClassName="bg-white border-slate-200"
              />
            </div>

            {filterDateRange === 'custom' && (
              <div className="space-y-1.5 sm:col-span-2 md:col-span-1 xl:col-span-2">
                <Label className="text-xs font-medium text-slate-600">Custom Date Range</Label>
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
              <Label htmlFor="filter-mode" className="text-xs font-medium text-slate-600">Comparison Mode</Label>
              <SearchableSelect
                id="filter-mode"
                value={timeframeMode}
                onValueChange={(val) => setTimeframeMode(val as 'weekly' | 'monthly')}
                options={MODE_OPTIONS}
                placeholder="Mode"
                searchPlaceholder="Search mode..."
                triggerClassName="bg-white border-slate-200"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-sort" className="text-xs font-medium text-slate-600">Sort By</Label>
              <SearchableSelect
                id="filter-sort"
                value={sortBy}
                onValueChange={setSortBy}
                options={SORT_OPTIONS}
                placeholder="Sort By"
                searchPlaceholder="Search sort..."
                triggerClassName="bg-white border-slate-200"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-status" className="text-xs font-medium text-slate-600">Usage Status</Label>
              <SearchableSelect
                id="filter-status"
                value={filterColorCode}
                onValueChange={setFilterColorCode}
                options={STATUS_FILTER_OPTIONS}
                placeholder="All Statuses"
                searchPlaceholder="Search status..."
                triggerClassName="bg-white border-slate-200"
              />
            </div>

            {!isFranchisee && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Franchise</Label>
                <MultiSelectCombobox
                  options={uniqueFranchisees}
                  selected={selectedFranchise}
                  onSelectedChange={setSelectedFranchise}
                  placeholder="Filter Franchise..."
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="filter-search-customer" className="text-xs font-medium text-slate-600">Search Customer</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <Input
                  id="filter-search-customer"
                  placeholder="Name, ID, contact..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyFilters();
                    }
                  }}
                  className="bg-white border-slate-200 pl-8 pr-8"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded"
                    aria-label="Clear customer search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Operational Pulse Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => handleQuickStatusFilter('all')}
          className={cn(
            "text-left bg-white rounded-xl border px-4 py-3 shadow-2xs transition-all",
            appliedColorCode === 'all'
              ? "border-[#095c7b]/40 ring-1 ring-[#095c7b]/20"
              : "border-slate-200/90 hover:border-slate-300"
          )}
        >
          <div className="text-xs font-medium text-slate-500">Shown Customers</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-[#1A3D33] tabular-nums"><AnimatedMetric value={cohortSummary.total} /></span>
            <span className="text-[11px] text-slate-400 font-medium capitalize">{appliedTimeframeMode} view</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleQuickStatusFilter('below')}
          className={cn(
            "text-left bg-white rounded-xl border px-4 py-3 shadow-2xs transition-all",
            appliedColorCode === 'below'
              ? "border-red-400 ring-1 ring-red-200"
              : "border-slate-200/90 hover:border-red-200"
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-red-700">
            <span className="h-2 w-2 rounded-full bg-red-500" />
            Below Avg (&lt;90%)
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-red-700 tabular-nums"><AnimatedMetric value={cohortSummary.below} /></span>
            <span className="text-[11px] text-slate-400 font-medium">Needs follow-up</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleQuickStatusFilter('similar')}
          className={cn(
            "text-left bg-white rounded-xl border px-4 py-3 shadow-2xs transition-all",
            appliedColorCode === 'similar'
              ? "border-amber-400 ring-1 ring-amber-200"
              : "border-slate-200/90 hover:border-amber-200"
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Similar (90%–110%)
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-amber-700 tabular-nums"><AnimatedMetric value={cohortSummary.similar} /></span>
            <span className="text-[11px] text-slate-400 font-medium">Steady volume</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleQuickStatusFilter('above')}
          className={cn(
            "text-left bg-white rounded-xl border px-4 py-3 shadow-2xs transition-all",
            appliedColorCode === 'above'
              ? "border-emerald-400 ring-1 ring-emerald-200"
              : "border-slate-200/90 hover:border-emerald-200"
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Above Avg (&gt;110%)
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-emerald-700 tabular-nums"><AnimatedMetric value={cohortSummary.above} /></span>
            <span className="text-[11px] text-slate-400 font-medium">Growing volume</span>
          </div>
        </button>

        <div className="col-span-2 sm:col-span-1 bg-white rounded-xl border border-slate-200/90 px-4 py-3 shadow-2xs">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <PhoneCall className="h-3.5 w-3.5 text-[#095c7b]" />
            Pending CS Call
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-[#1A3D33] tabular-nums"><AnimatedMetric value={cohortSummary.pendingCalls} /></span>
            <span className="text-[11px] text-slate-400 font-medium">Not yet called</span>
          </div>
        </div>
      </div>

      <Card className="border border-slate-200/90 bg-white shadow-xs rounded-xl overflow-hidden">
        <CardHeader className="pb-3.5 border-b border-slate-100 flex flex-col xl:flex-row items-start xl:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <CardTitle className="text-base font-semibold text-[#1A3D33]">Top Signed Customers</CardTitle>
              <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200 text-xs font-medium tabular-nums">
                {filteredStats.length} {filteredStats.length === 1 ? 'account' : 'accounts'}
              </Badge>
            </div>
            <CardDescription className="text-xs text-slate-500 mt-1">
              Ranked by scan volume within the selected period. Status badges compare recent scans against historical averages ({appliedTimeframeMode} mode active).
            </CardDescription>
          </div>
          {loading && (
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#095c7b] bg-[#095c7b]/5 px-3 py-1.5 rounded-full">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Updating report...
            </div>
          )}
        </CardHeader>
        <CardContent id="step-top-table" className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/90 border-b border-slate-200">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-14 text-center text-xs font-semibold text-slate-600">Rank</TableHead>
                  <TableHead className="min-w-[200px] text-xs font-semibold text-slate-600">Customer</TableHead>
                  <TableHead className="whitespace-nowrap text-xs font-semibold text-slate-600">Prospect+ ID</TableHead>
                  <TableHead className="min-w-[140px] text-xs font-semibold text-slate-600">Franchise</TableHead>
                  <TableHead className="min-w-[190px] text-xs font-semibold text-slate-600">Contact Details</TableHead>
                  <TableHead className="whitespace-nowrap text-xs font-semibold text-slate-600">Call Tracker</TableHead>
                  <TableHead className="text-right whitespace-nowrap text-xs font-semibold text-slate-600">
                    Total Barcodes
                    <span className="block text-[11px] text-slate-400 font-normal">(In Period)</span>
                  </TableHead>
                  <TableHead className="whitespace-nowrap text-xs font-semibold text-slate-600">Last Scan</TableHead>
                  <TableHead className="min-w-[140px] text-xs font-semibold text-slate-600">Delivery Speeds</TableHead>
                  <TableHead className={cn("text-right whitespace-nowrap text-xs font-semibold", appliedTimeframeMode === 'weekly' ? "text-[#095c7b] bg-[#095c7b]/5" : "text-slate-600")}>
                    Weekly Avg
                  </TableHead>
                  <TableHead className={cn("text-right whitespace-nowrap text-xs font-semibold", appliedTimeframeMode === 'weekly' ? "text-[#095c7b] bg-[#095c7b]/5" : "text-slate-600")}>
                    Last 7 Days
                    <span className="block text-[11px] text-slate-400 font-normal">({last7DaysLabel})</span>
                  </TableHead>
                  <TableHead className={cn("whitespace-nowrap text-xs font-semibold", appliedTimeframeMode === 'weekly' ? "text-[#095c7b] bg-[#095c7b]/5" : "text-slate-600")}>
                    Weekly Drop-off
                  </TableHead>
                  <TableHead className={cn("text-right whitespace-nowrap text-xs font-semibold", appliedTimeframeMode === 'monthly' ? "text-[#095c7b] bg-[#095c7b]/5" : "text-slate-600")}>
                    Monthly Avg
                  </TableHead>
                  <TableHead className={cn("text-right whitespace-nowrap text-xs font-semibold", appliedTimeframeMode === 'monthly' ? "text-[#095c7b] bg-[#095c7b]/5" : "text-slate-600")}>
                    Last 30 Days
                    <span className="block text-[11px] text-slate-400 font-normal">({last30DaysLabel})</span>
                  </TableHead>
                  <TableHead className={cn("whitespace-nowrap text-xs font-semibold", appliedTimeframeMode === 'monthly' ? "text-[#095c7b] bg-[#095c7b]/5" : "text-slate-600")}>
                    Monthly Drop-off
                  </TableHead>
                  <TableHead className="text-right whitespace-nowrap text-xs font-semibold text-slate-600 pr-4">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredStats.map((stat, idx) => {
                  const deliveryEntries = Object.entries(stat.deliverySpeeds || {});

                  return (
                    <TableRow key={stat.id} className="bg-white hover:bg-slate-50/90 transition-colors border-b border-slate-100 last:border-b-0">
                      <TableCell className="text-center font-medium text-slate-400 tabular-nums text-xs">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-semibold">
                        <div className="flex items-center gap-1.5">
                          {stat.companyId ? (
                            <Link
                              href={`/${stat.type}/${stat.companyId}`}
                              target="_blank"
                              className="text-[#095c7b] hover:text-[#07475f] hover:underline underline-offset-2 flex items-center gap-1 group"
                            >
                              <span>{stat.name}</span>
                              <ExternalLink className="h-3 w-3 opacity-40 group-hover:opacity-100 transition-opacity shrink-0" />
                            </Link>
                          ) : (
                            <span className="text-slate-800">{stat.name}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-slate-500 font-mono text-xs whitespace-nowrap">
                        {stat.prospectPlusId || stat.companyId || stat.id}
                      </TableCell>
                      <TableCell className="text-slate-600 text-xs">
                        {franchiseeLookup.resolveName(stat.franchisee, stat) || 'N/A'}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col text-xs gap-1 text-slate-600">
                          <span className="font-medium text-slate-800">{stat.contactName || 'No Contact'}</span>
                          {stat.phone && (
                            <button
                              type="button"
                              onClick={() => {
                                const phone = stat.phone!;
                                initiateOutboundCall(
                                  phone,
                                  userProfile,
                                  undefined,
                                  stat.contactName
                                    ? {
                                        contactName: stat.contactName,
                                        contactType: 'contact',
                                        description: stat.name || 'Top Users Scan',
                                      }
                                    : undefined
                                );
                                const targetId = stat.companyId || stat.id;
                                if (targetId) {
                                  logActivity(
                                    targetId,
                                    buildInitiatedCallActivity(phone, userProfile, {
                                      author: userProfile?.displayName || 'System',
                                      email: userProfile?.email || undefined,
                                      sourceLabel: 'Top Users Scan Report',
                                    }),
                                    'companies'
                                  ).catch(err => console.error('Failed to log call activity:', err));
                                }
                              }}
                              className="flex items-center gap-1.5 hover:text-[#095c7b] cursor-pointer group w-fit tabular-nums"
                              title="Call Phone Number"
                            >
                              <Phone className="h-3 w-3 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                              <span>{stat.phone}</span>
                            </button>
                          )}
                          {stat.email && (
                            <a
                              href={`mailto:${stat.email}`}
                              className="flex items-center gap-1.5 hover:text-[#095c7b] cursor-pointer group w-fit max-w-[180px]"
                              title="Send Email"
                            >
                              <Mail className="h-3 w-3 text-slate-400 group-hover:text-[#095c7b] shrink-0" />
                              <span className="truncate">{stat.email}</span>
                            </a>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          {stat.csCalled ? (
                            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-[11px] font-medium flex items-center gap-1 w-max shadow-none">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              Called {stat.csCallCount ? `(${stat.csCallCount}x)` : ''}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200 text-[11px] font-medium w-max">
                              Pending Call
                            </Badge>
                          )}
                          {stat.lastContactedDate && (
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {getFormattedDateDDMMYYYY(new Date(stat.lastContactedDate))}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-semibold text-slate-900 tabular-nums">
                        {stat.allTimeBarcodes.toLocaleString()}
                      </TableCell>

                      <TableCell className="text-slate-600 whitespace-nowrap text-xs tabular-nums">
                        {getFormattedDateDDMMYYYY(stat.lastScanDate ? new Date(stat.lastScanDate) : null)}
                      </TableCell>

                      <TableCell>
                        {deliveryEntries.length > 0 ? (
                          <div className="flex flex-col gap-0.5 text-[11px] text-slate-500 w-36">
                            {deliveryEntries.map(([speed, count]) => (
                              <div key={speed} className="flex justify-between items-center gap-2">
                                <span className="truncate" title={speed}>{speed}:</span>
                                <span className="font-medium text-slate-700 tabular-nums">{count.toLocaleString()}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </TableCell>

                      <TableCell className={cn("text-right tabular-nums text-slate-600", appliedTimeframeMode === 'weekly' && "bg-[#095c7b]/[0.02]")}>
                        {Math.round(stat.weeklyAverage).toLocaleString()}
                      </TableCell>
                      <TableCell className={cn("text-right font-medium text-slate-900 tabular-nums", appliedTimeframeMode === 'weekly' && "bg-[#095c7b]/[0.02]")}>
                        {stat.currentWeekScans.toLocaleString()}
                      </TableCell>
                      <TableCell className={cn(appliedTimeframeMode === 'weekly' && "bg-[#095c7b]/[0.02]")}>
                        <UsageBadge current={stat.currentWeekScans} average={stat.weeklyAverage} />
                      </TableCell>

                      <TableCell className={cn("text-right tabular-nums text-slate-600", appliedTimeframeMode === 'monthly' && "bg-[#095c7b]/[0.02]")}>
                        {Math.round(stat.monthlyAverage).toLocaleString()}
                      </TableCell>
                      <TableCell className={cn("text-right font-medium text-slate-900 tabular-nums", appliedTimeframeMode === 'monthly' && "bg-[#095c7b]/[0.02]")}>
                        {stat.currentMonthScans.toLocaleString()}
                      </TableCell>
                      <TableCell className={cn(appliedTimeframeMode === 'monthly' && "bg-[#095c7b]/[0.02]")}>
                        <UsageBadge current={stat.currentMonthScans} average={stat.monthlyAverage} />
                      </TableCell>
                      <TableCell className="text-right pr-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {stat.companyId && (
                            <>
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-8 w-8 rounded-lg border-slate-200 text-[#095c7b] hover:bg-[#095c7b]/5 hover:border-[#095c7b]/30"
                                onClick={() => setSelectedCustomerForCall({ stat })}
                                title="Log CS Call"
                                aria-label={`Log CS call for ${stat.name}`}
                              >
                                <PhoneCall className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-8 w-8 rounded-lg border-slate-200 text-[#095c7b] hover:bg-[#095c7b]/5 hover:border-[#095c7b]/30"
                                onClick={() => setSelectedCustomerForNote({ id: stat.companyId!, companyName: stat.name, type: stat.type! })}
                                title="View Notes & Activities"
                                aria-label={`View notes and activities for ${stat.name}`}
                              >
                                <FileText className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
                {filteredStats.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={16} className="h-40 text-center text-slate-500">
                      {loading ? (
                        <div className="flex flex-col items-center justify-center gap-2 py-4">
                          <Loader />
                          <span className="text-sm text-slate-500">Loading top barcode users...</span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-2 py-4">
                          <p className="text-sm font-medium text-slate-700">No customers match your current filters.</p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={handleResetFilters}
                            className="mt-1 text-xs border-slate-200 text-[#095c7b] hover:bg-[#095c7b]/5"
                          >
                            Reset Filters
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {selectedCustomerForNote && (
        <LogNoteDialog
          lead={{ id: selectedCustomerForNote.id, companyName: selectedCustomerForNote.companyName, type: selectedCustomerForNote.type } as any}
          isOpen={!!selectedCustomerForNote}
          onOpenChange={(open) => {
            if (!open) setSelectedCustomerForNote(null)
          }}
          onNoteLogged={(newNote) => {
            setSelectedCustomerForNote(null)
            fetchData()
          }}
        />
      )}

      {selectedCustomerForCall && (
        <Dialog open={!!selectedCustomerForCall} onOpenChange={(open) => !open && setSelectedCustomerForCall(null)}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-[#095c7b]">
                <PhoneCall className="h-5 w-5 text-[#095c7b]" />
                Log CS Call & Outcome
              </DialogTitle>
              <DialogDescription>
                Record a call outcome for <strong>{selectedCustomerForCall?.stat.name}</strong>. This logs activity without changing company status.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Call Outcome</Label>
                <Select value={callOutcome} onValueChange={setCallOutcome}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select outcome" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Spoken to Customer">Spoken to Customer</SelectItem>
                    <SelectItem value="Call Back/Follow-up">Call Back/Follow-up</SelectItem>
                    <SelectItem value="Left Voicemail">Left Voicemail</SelectItem>
                    <SelectItem value="Meeting Scheduled">Meeting Scheduled</SelectItem>
                    <SelectItem value="Account Review Requested">Account Review Requested</SelectItem>
                    <SelectItem value="No Answer">No Answer</SelectItem>
                    <SelectItem value="Issue Escalated">Issue Escalated</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Call Notes & Details</Label>
                <Textarea
                  placeholder="Enter notes from the call..."
                  value={callNotes}
                  onChange={(e) => setCallNotes(e.target.value)}
                  className="min-h-[100px] text-sm"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelectedCustomerForCall(null)} disabled={submittingCall}>
                Cancel
              </Button>
              <Button onClick={handleSaveCallOutcome} disabled={submittingCall} className="bg-[#095c7b] hover:bg-[#074760] text-white">
                {submittingCall ? 'Saving...' : 'Save Call Activity'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  )
}
