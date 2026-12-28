'use client'

import React, { useEffect, useState, useMemo, useCallback } from 'react'
import { useAuth } from '@/hooks/use-auth'
import { useExportAccess } from '@/hooks/use-export-access'
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog'
import {
  isFranchiseeRole,
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
} from '@/lib/lead-permissions'
import {
  classifyPartnerLodgementPackage,
  groupPartnerLodgementsByLocation,
  sortItemsMissingExternalFirst,
  type PartnerLocationEntry,
  type PartnerPackageInput,
  type PartnerLodgementClassification,
} from '@/lib/partner-lodgement-scans'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { FullScreenLoader } from '@/components/ui/loader'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import {
  ChevronDown,
  ChevronRight,
  Truck,
  ExternalLink,
  RefreshCw,
  Download,
  Copy,
  PlusCircle,
  AlertTriangle,
  CheckCircle2,
  Search,
  MapPin,
  Calendar,
  Filter,
  Layers,
  List,
} from 'lucide-react'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import Link from 'next/link'
import { toast } from 'sonner'
import { useStagedFilters } from '@/hooks/use-staged-filters'
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button'
import { PageHeader } from '@/components/ui/page-header'
import { SearchableSelect } from '@/components/ui/searchable-select'

interface PackageRecord extends PartnerPackageInput {
  code: string
  manifested_at: string | null
  weight: string
  order_number: string
  connote_number?: string
  connote_numbers?: string[]
  sync_date: string
  scans: NonNullable<PartnerPackageInput['scans']>
  real_time_status?: {
    status: string
    updated_at: string
    delivered: boolean
    estimated_delivery_date?: string | null
    last_location?: string | null
  }
  operator_ns_id?: string
}

interface CompanyInfo {
  id: string
  name: string
  franchisee?: string
  franchisee_id?: string | number
  franchiseeId?: string | number
  franchiseeInternalId?: string | number
  linkedFranchisees?: any[]
  prospectPlusId?: string
  entityId?: string
}

interface EnrichedPartnerPackage {
  pkg: PackageRecord
  classification: PartnerLodgementClassification
  company: CompanyInfo | null
  customerNsId?: string
  franchiseeName: string
}

const DATE_RANGE_OPTIONS = [
  { value: 'this_week', label: 'This Week' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last_week', label: 'Last Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'all', label: 'Last 6 Months' },
  { value: 'custom', label: 'Custom Date' },
]

const COURIER_OPTIONS = [
  { value: 'all', label: 'All (TGE & StarTrack)' },
  { value: 'StarTrack', label: 'StarTrack' },
  { value: 'TGE', label: 'TGE' },
]

const formatScanDateParts = (dateStr?: string | null) => {
  if (!dateStr) return { date: '-', time: '' }
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return { date: '-', time: '' }
  return {
    date: d.toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', hour12: true }),
  }
}

const getScanTypeBadgeClass = (type?: string) => {
  const t = (type || '').toLowerCase()
  if (t.includes('futile')) return 'bg-red-50 text-red-700 border-red-200'
  if (t.includes('lodgement')) return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (t.includes('pickup')) return 'bg-orange-50 text-orange-700 border-orange-200'
  return 'bg-sky-50 text-[#095c7b] border-sky-200'
}

export function PartnerLodgementsClient() {
  const exportAccess = useExportAccess('marketing_scans', 'Partner Location Lodgements')
  const { user, userProfile, loading: authLoading } = useAuth()
  const isFranchisee = isFranchiseeRole(userProfile)

  const [packages, setPackages] = useState<PackageRecord[]>([])
  const [companyMap, setCompanyMap] = useState<Record<string, CompanyInfo>>({})
  const [partnerLocationMap, setPartnerLocationMap] = useState<Record<string, PartnerLocationEntry>>({})
  const [totalScannedInPeriod, setTotalScannedInPeriod] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [initialLoaded, setInitialLoaded] = useState(false)
  const [statusLoading, setStatusLoading] = useState<Record<string, boolean>>({})
  const [bulkSyncing, setBulkSyncing] = useState(false)
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set())
  const [selectedBarcodes, setSelectedBarcodes] = useState<Set<string>>(new Set())
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped')
  const [activeLocationId, setActiveLocationId] = useState<string | null>(null)
  const [drawerSearch, setDrawerSearch] = useState('')
  const [drawerMissingOnly, setDrawerMissingOnly] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 100

  const {
    draftFilters: stagedFilters,
    appliedFilters,
    updateDraftFilter: setStagedField,
    applyFilters,
    resetFilters,
    hasUnappliedFilters: filtersDirty,
    hasActiveFilters,
  } = useStagedFilters({
    searchQuery: '',
    partnerLocationId: 'all',
    courier: 'all',
    franchisee: 'all',
    dateRange: 'this_month',
    customDate: '',
    missingExternalOnly: false,
    fetchLimit: 5000,
  })

  useEffect(() => {
    setCurrentPage(1)
  }, [appliedFilters])

  useEffect(() => {
    if (authLoading || !user) return

    async function fetchData() {
      setLoading(true)
      try {
        const token = await user!.getIdToken()
        const params = new URLSearchParams({
          dateRange: appliedFilters.dateRange,
        })
        if (appliedFilters.searchQuery.trim()) {
          params.set('search', appliedFilters.searchQuery.trim())
        }
        if (appliedFilters.dateRange === 'custom' && appliedFilters.customDate) {
          params.set('customDate', appliedFilters.customDate)
        }
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
        }
        if (userProfile?.activeRole) {
          headers['X-Active-Role'] = userProfile.activeRole
        }

        const res = await fetch(`/api/scans/partner-lodgements?${params.toString()}`, { headers })
        if (!res.ok) {
          throw new Error(`Request failed with status ${res.status}`)
        }
        const data = await res.json()
        setPartnerLocationMap(data.partnerLocationMap || {})
        setCompanyMap(data.companyMap || {})
        setPackages(data.packages || [])
        setTotalScannedInPeriod(typeof data.totalScannedInPeriod === 'number' ? data.totalScannedInPeriod : null)
      } catch (err) {
        console.error('Error fetching partner lodgement scans:', err)
        toast.error('Failed to load partner location lodgements')
      } finally {
        setLoading(false)
        setInitialLoaded(true)
      }
    }

    fetchData()
  }, [
    authLoading,
    user,
    appliedFilters.searchQuery,
    appliedFilters.dateRange,
    appliedFilters.customDate,
    userProfile?.activeRole,
    userProfile?.activeFranchiseeId,
    userProfile?.franchisee,
  ])

  const getPackageCompanyInfo = useCallback(
    (pkg: PackageRecord) => {
      let customerNsId = (pkg as any).customer_ns_id
      if (!customerNsId && pkg.scans?.length) {
        const found = pkg.scans.find((s) => s.customer_ns_id)
        if (found) customerNsId = found.customer_ns_id
      }
      const company = customerNsId ? companyMap[String(customerNsId)] || null : null
      return {
        customerNsId: customerNsId ? String(customerNsId) : undefined,
        company,
        franchiseeName: company?.franchisee || pkg.franchisee_name || '',
      }
    },
    [companyMap]
  )

  const enrichedPackages = useMemo<EnrichedPartnerPackage[]>(() => {
    return packages
      .map((pkg) => {
        const classification = classifyPartnerLodgementPackage(pkg, partnerLocationMap)
        const { company, customerNsId, franchiseeName } = getPackageCompanyInfo(pkg)
        return { pkg, classification, company, customerNsId, franchiseeName }
      })
      .filter((item) => {
        if (!item.classification.isPartnerLodged || item.classification.isFutile) {
          return false
        }
        if (isFranchisee && userProfile) {
          const activeFranchisee = getActiveFranchiseeForUser(userProfile)
          const targetFranName = (activeFranchisee.name || '').trim().toLowerCase()
          const pkgFran = (item.pkg.franchisee_name || '').trim().toLowerCase()
          if (item.company) {
            if (!isCustomerLinkedToLoggedInFranchisee(item.company, userProfile)) return false
          } else if (targetFranName && pkgFran !== targetFranName) {
            return false
          }
        }
        return true
      })
  }, [packages, partnerLocationMap, getPackageCompanyInfo, isFranchisee, userProfile])

  const courierOptions = useMemo(() => {
    const names = new Set<string>()
    enrichedPackages.forEach((item) => {
      if (item.classification.courier) names.add(item.classification.courier)
    })
    const sorted = Array.from(names)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
      .map((name) => ({ value: name, label: name }))
    return [{ value: 'all', label: 'All Carriers' }, ...sorted]
  }, [enrichedPackages])

  const partnerLocationOptions = useMemo(() => {
    const unique = new Map<string, string>()
    Object.entries(partnerLocationMap).forEach(([depotId, entry]) => {
      unique.set(depotId, entry.name)
    })
    enrichedPackages.forEach((item) => {
      const id = item.classification.partnerLocationId
      if (id && !unique.has(id)) {
        unique.set(id, item.classification.partnerLocationName)
      }
    })
    const sorted = Array.from(unique.entries())
      .sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true, sensitivity: 'base' }))
      .map(([value, label]) => ({ value, label: `${label} (${value})` }))
    return [{ value: 'all', label: 'All Partner Locations' }, ...sorted]
  }, [partnerLocationMap, enrichedPackages])

  const franchiseeOptions = useMemo(() => {
    const names = new Set<string>()
    enrichedPackages.forEach((item) => {
      if (item.franchiseeName) names.add(item.franchiseeName)
    })
    const sorted = Array.from(names)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
      .map((name) => ({ value: name, label: name }))
    return [{ value: 'all', label: 'All Franchisees' }, ...sorted]
  }, [enrichedPackages])

  const filteredItems = useMemo(() => {
    return enrichedPackages
      .filter((item) => {
        const { pkg, classification, franchiseeName } = item

        if (
          appliedFilters.partnerLocationId !== 'all' &&
          classification.partnerLocationId !== appliedFilters.partnerLocationId
        ) {
          return false
        }

        if (appliedFilters.courier !== 'all' && classification.courier !== appliedFilters.courier) {
          return false
        }

        if (appliedFilters.franchisee !== 'all' && franchiseeName !== appliedFilters.franchisee) {
          return false
        }

        if (appliedFilters.missingExternalOnly && classification.hasExternalScan) {
          return false
        }

        if (appliedFilters.dateRange === 'custom' && appliedFilters.customDate) {
          const target = new Date(`${appliedFilters.customDate}T00:00:00`).toLocaleDateString('en-AU')
          const scanDate = classification.lodgementDate
            ? new Date(classification.lodgementDate).toLocaleDateString('en-AU')
            : ''
          if (scanDate !== target) return false
        }

        return true
      })
      .sort((a, b) => {
        // Surface missing external scan rows first when dates match, otherwise newest lodgement first
        const tA = a.classification.lodgementDate ? new Date(a.classification.lodgementDate).getTime() : 0
        const tB = b.classification.lodgementDate ? new Date(b.classification.lodgementDate).getTime() : 0
        if (tA !== tB) return tB - tA
        return Number(a.classification.hasExternalScan) - Number(b.classification.hasExternalScan)
      })
  }, [enrichedPackages, appliedFilters])

  const summaryStats = useMemo(() => {
    const total = filteredItems.length
    let missingExternal = 0
    let confirmedExternal = 0
    let deliveredCount = 0
    let inTransitCount = 0
    const activeDepots = new Set<string>()
    const carrierCounts = {
      StarTrack: { total: 0, missing: 0, confirmed: 0 },
      TGE: { total: 0, missing: 0, confirmed: 0 },
    }

    filteredItems.forEach((item) => {
      const courier = item.classification.courier
      const hasExternal = item.classification.hasExternalScan
      if (hasExternal) {
        confirmedExternal++
        const rtStatus = (item.pkg.real_time_status?.status || '').toLowerCase()
        if (item.pkg.real_time_status?.delivered || rtStatus.includes('delivered')) {
          deliveredCount++
        } else {
          inTransitCount++
        }
      } else {
        missingExternal++
      }

      if (courier === 'StarTrack' || courier === 'TGE') {
        carrierCounts[courier].total++
        if (hasExternal) carrierCounts[courier].confirmed++
        else carrierCounts[courier].missing++
      }

      if (item.classification.partnerLocationId) {
        activeDepots.add(item.classification.partnerLocationId)
      }
    })

    const missingPct = total > 0 ? Math.round((missingExternal / total) * 100) : 0
    const coveragePct = total > 0 ? Math.round((confirmedExternal / total) * 100) : 0
    const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

    return {
      total,
      missingExternal,
      confirmedExternal,
      deliveredCount,
      inTransitCount,
      missingPct,
      coveragePct,
      activeDepots: activeDepots.size,
      startrack: {
        ...carrierCounts.StarTrack,
        coveragePct: pct(carrierCounts.StarTrack.confirmed, carrierCounts.StarTrack.total),
      },
      tge: {
        ...carrierCounts.TGE,
        coveragePct: pct(carrierCounts.TGE.confirmed, carrierCounts.TGE.total),
      },
    }
  }, [filteredItems])

  const groupedLocations = useMemo(
    () => groupPartnerLodgementsByLocation(filteredItems),
    [filteredItems]
  )

  const topMissingLocations = useMemo(
    () => groupedLocations.filter((g) => g.missingExternalCount > 0).slice(0, 3),
    [groupedLocations]
  )

  const activeLocationGroup = useMemo(
    () => groupedLocations.find((g) => g.partnerLocationId === activeLocationId) || null,
    [groupedLocations, activeLocationId]
  )

  const drawerItems = useMemo(() => {
    if (!activeLocationGroup) return []
    const q = drawerSearch.trim().toLowerCase()
    const filtered = activeLocationGroup.items.filter((item) => {
      if (drawerMissingOnly && item.classification.hasExternalScan) return false
      if (!q) return true
      const barcode = item.pkg.code.toLowerCase()
      const connote = (
        item.pkg.connote_number ||
        item.classification.latestScan?.connote_number ||
        ''
      ).toLowerCase()
      const customer = (item.company?.name || item.pkg.customer_name || '').toLowerCase()
      const franchisee = item.franchiseeName.toLowerCase()
      return (
        barcode.includes(q) ||
        connote.includes(q) ||
        customer.includes(q) ||
        franchisee.includes(q)
      )
    })
    return sortItemsMissingExternalFirst(filtered)
  }, [activeLocationGroup, drawerSearch, drawerMissingOnly])

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / itemsPerPage))
  const paginatedItems = sortItemsMissingExternalFirst(filteredItems).slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  )

  const syncSingleTracking = async (item: EnrichedPartnerPackage) => {
    const { pkg, classification } = item
    const identifier = pkg.connote_number || pkg.code
    setStatusLoading((prev) => ({ ...prev, [pkg.code]: true }))
    try {
      const typeParam = classification.courier === 'TGE' ? 'tge' : 'startrack'
      const res = await fetch(
        `/api/tracking?identifier=${encodeURIComponent(identifier)}&type=${typeParam}&packageId=${encodeURIComponent(pkg.code)}`
      )
      if (!res.ok) throw new Error('Tracking request failed')
      const data = await res.json()
      setPackages((prev) =>
        prev.map((p) => (p.code === pkg.code ? { ...p, real_time_status: data } : p))
      )
      toast.success(`Synced ${pkg.code}: ${data.status || 'Unknown'}`)
    } catch {
      toast.error(`Failed to sync tracking for ${pkg.code}`)
    } finally {
      setStatusLoading((prev) => ({ ...prev, [pkg.code]: false }))
    }
  }

  const syncBatchTargets = async (targets: EnrichedPartnerPackage[]) => {
    if (targets.length === 0) return
    setBulkSyncing(true)
    let updatedCount = 0

    try {
      const batchSize = 5
      for (let i = 0; i < targets.length; i += batchSize) {
        const chunk = targets.slice(i, i + batchSize)
        await Promise.all(
          chunk.map(async (item) => {
            const identifier = item.pkg.connote_number || item.pkg.code
            const typeParam = item.classification.courier === 'TGE' ? 'tge' : 'startrack'
            setStatusLoading((prev) => ({ ...prev, [item.pkg.code]: true }))
            try {
              const res = await fetch(
                `/api/tracking?identifier=${encodeURIComponent(identifier)}&type=${typeParam}&packageId=${encodeURIComponent(item.pkg.code)}`
              )
              if (res.ok) {
                const data = await res.json()
                setPackages((prev) =>
                  prev.map((p) => (p.code === item.pkg.code ? { ...p, real_time_status: data } : p))
                )
                updatedCount++
              }
            } finally {
              setStatusLoading((prev) => ({ ...prev, [item.pkg.code]: false }))
            }
          })
        )
      }
      toast.success(`Synced real-time carrier status for ${updatedCount} of ${targets.length} barcode(s)`)
    } finally {
      setBulkSyncing(false)
    }
  }

  const syncSelectedTracking = async () => {
    const targets = filteredItems.filter((item) => selectedBarcodes.has(item.pkg.code))
    await syncBatchTargets(targets)
  }

  const handleExportCsv = () => {
    const grant = exportAccess.getApprovedGrant('Partner Location Lodgements CSV')
    if (!grant) {
      exportAccess.openExportRequest(
        'Partner Location Lodgements CSV',
        `${filteredItems.length} partner-lodged TGE/StarTrack barcodes`
      )
      return
    }

    const headers = [
      'Barcode',
      'Connote',
      'Partner Location',
      'Depot ID',
      'Lodgement Date',
      'Courier',
      'MailPlus Scan Type',
      'External Scan Present',
      'External Carrier Status',
      'External Last Location',
      'External Updated At',
      'Customer',
      'Franchisee',
    ]

    const escapeCsv = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`
    const rows = filteredItems.map(({ pkg, classification, company, franchiseeName }) => [
      pkg.code,
      pkg.connote_number || classification.latestScan?.connote_number || '',
      classification.partnerLocationName,
      classification.partnerLocationId,
      classification.lodgementDate || '',
      classification.courier || '',
      classification.lodgementScan?.scan_type || classification.latestScan?.scan_type || '',
      classification.hasExternalScan ? 'Yes' : 'No',
      pkg.real_time_status?.status || 'Not checked',
      pkg.real_time_status?.last_location || '',
      pkg.real_time_status?.updated_at || '',
      company?.name || pkg.customer_name || '',
      franchiseeName || '',
    ])

    const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `partner-location-lodgements-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
    toast.success(`Exported ${filteredItems.length} barcode(s)`)
  }

  const toggleRow = (code: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })
  }

  const toggleAllVisible = (checked: boolean) => {
    if (!checked) {
      setSelectedBarcodes(new Set())
      return
    }
    setSelectedBarcodes(new Set(paginatedItems.map((i) => i.pkg.code)))
  }

  const toggleOne = (code: string, checked: boolean) => {
    setSelectedBarcodes((prev) => {
      const next = new Set(prev)
      if (checked) next.add(code)
      else next.delete(code)
      return next
    })
  }

  if ((authLoading || loading) && !initialLoaded) {
    return (
      <FullScreenLoader
        message="Loading Partner Location Lodgements"
        sublabel="Checking partner depot scans and external TGE / StarTrack carrier events..."
      />
    )
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] pb-12">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
        <PageHeader
          title="Partner Location Lodgements"
          description="Monitor TGE and StarTrack barcodes lodged at partner locations and highlight parcels missing external carrier scans."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {selectedBarcodes.size > 0 && (
                <Button
                  size="sm"
                  onClick={syncSelectedTracking}
                  disabled={bulkSyncing}
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white h-9"
                >
                  <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${bulkSyncing ? 'animate-spin' : ''}`} />
                  Sync Selected ({selectedBarcodes.size})
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={filteredItems.length === 0}
                className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 h-9"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Export CSV
              </Button>
            </div>
          }
        />

        <ExportRestrictedBanner
          canExport={exportAccess.canExport}
          allowedRolesLabel={exportAccess.allowedRolesLabel}
          managerName={exportAccess.managerName}
          hasManager={exportAccess.hasManager}
          approvedGrants={exportAccess.approvedGrants}
        />

        {/* Operational Reporting Strip */}
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-sm grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80">
          {/* Panel 1: Overall Coverage & Status Breakdown */}
          <div className="lg:col-span-5 p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  External Carrier Scan Coverage
                </p>
                <div className="mt-1 flex items-baseline gap-2.5">
                  <span className="text-3xl font-semibold text-slate-900 tabular-nums">
                    {summaryStats.coveragePct}%
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {summaryStats.confirmedExternal.toLocaleString()} of{' '}
                    {summaryStats.total.toLocaleString()} lodged barcodes scanned externally
                  </span>
                </div>
              </div>
              <Badge
                variant="outline"
                className="bg-slate-50 text-slate-700 border-slate-200 text-xs tabular-nums shrink-0"
              >
                {summaryStats.activeDepots} Partner {summaryStats.activeDepots === 1 ? 'Depot' : 'Depots'}
              </Badge>
            </div>

            {/* Segmented Coverage Bar */}
            <div className="space-y-2">
              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                {summaryStats.total > 0 && (
                  <>
                    <div
                      className="h-full bg-emerald-600 transition-all"
                      style={{
                        width: `${(summaryStats.deliveredCount / summaryStats.total) * 100}%`,
                      }}
                      title={`Delivered: ${summaryStats.deliveredCount}`}
                    />
                    <div
                      className="h-full bg-[#095c7b] transition-all"
                      style={{
                        width: `${(summaryStats.inTransitCount / summaryStats.total) * 100}%`,
                      }}
                      title={`In Transit: ${summaryStats.inTransitCount}`}
                    />
                    <div
                      className="h-full bg-amber-500 transition-all"
                      style={{
                        width: `${(summaryStats.missingExternal / summaryStats.total) * 100}%`,
                      }}
                      title={`Missing External Scan: ${summaryStats.missingExternal}`}
                    />
                  </>
                )}
              </div>

              <div className="grid grid-cols-4 gap-2 pt-1 text-xs">
                <div>
                  <span className="text-slate-500 block">Lodged</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {summaryStats.total.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-amber-800 flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-amber-500 inline-block" />
                    No Scan
                  </span>
                  <span className="font-semibold text-amber-900 tabular-nums">
                    {summaryStats.missingExternal.toLocaleString()} ({summaryStats.missingPct}%)
                  </span>
                </div>
                <div>
                  <span className="text-slate-600 flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#095c7b] inline-block" />
                    In Transit
                  </span>
                  <span className="font-semibold text-[#095c7b] tabular-nums">
                    {summaryStats.inTransitCount.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-slate-600 flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-600 inline-block" />
                    Delivered
                  </span>
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    {summaryStats.deliveredCount.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Panel 2: Carrier Breakdown (StarTrack vs TGE) */}
          <div className="lg:col-span-3 p-5 flex flex-col justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Carrier Breakdown
            </p>
            <div className="space-y-3">
              {(
                [
                  { label: 'StarTrack', stats: summaryStats.startrack },
                  { label: 'TGE', stats: summaryStats.tge },
                ] as const
              ).map(({ label, stats }) => (
                <div key={label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">{label}</span>
                    <div className="flex items-center gap-2 tabular-nums">
                      {stats.missing > 0 ? (
                        <span className="text-amber-800 font-semibold">
                          {stats.missing} missing
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium">0 missing</span>
                      )}
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600">{stats.total.toLocaleString()} total</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          stats.missing > 0 ? 'bg-amber-500' : 'bg-emerald-600'
                        }`}
                        style={{ width: `${stats.coveragePct}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-slate-600 tabular-nums w-8 text-right">
                      {stats.coveragePct}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Panel 3: Top Partner Locations Needing Attention */}
          <div className="lg:col-span-4 p-5 flex flex-col justify-between gap-2.5 bg-amber-50/30">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Top Locations Missing External Scans
              </p>
              <AlertTriangle
                className={`h-4 w-4 ${
                  topMissingLocations.length > 0 ? 'text-amber-600' : 'text-emerald-600'
                }`}
              />
            </div>

            {topMissingLocations.length === 0 ? (
              <div className="flex items-center gap-2 py-2 text-xs text-emerald-800 font-medium">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                All partner-lodged barcodes in this view have external carrier scans.
              </div>
            ) : (
              <div className="space-y-1.5">
                {topMissingLocations.map((loc) => (
                  <button
                    key={loc.partnerLocationId}
                    type="button"
                    onClick={() => {
                      setDrawerSearch('')
                      setDrawerMissingOnly(true)
                      setActiveLocationId(loc.partnerLocationId)
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-amber-200/90 hover:border-amber-400 hover:bg-amber-50/70 transition-colors text-left"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {loc.partnerLocationName}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Depot {loc.partnerLocationId} · {loc.totalCount} lodged
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge
                        variant="outline"
                        className="bg-amber-100 text-amber-900 border-amber-300 text-[11px] font-semibold tabular-nums"
                      >
                        {loc.missingExternalCount} missing
                      </Badge>
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Staged Filter Bar */}
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-sm p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Barcode or Connote
              </label>
              <Input
                placeholder="Search barcode or connote..."
                value={stagedFilters.searchQuery}
                onChange={(e) => setStagedField('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="h-9 bg-white text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-500" />
                Partner Location
              </label>
              <SearchableSelect
                options={partnerLocationOptions}
                value={stagedFilters.partnerLocationId}
                onValueChange={(v) => setStagedField('partnerLocationId', v || 'all')}
                placeholder="All Partner Locations"
                searchPlaceholder="Search partner location..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5 text-slate-500" />
                External Carrier
              </label>
              <SearchableSelect
                options={courierOptions}
                value={stagedFilters.courier}
                onValueChange={(v) => setStagedField('courier', v || 'all')}
                placeholder="All Carriers"
                searchPlaceholder="Search carrier..."
              />
            </div>

            {!isFranchisee && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Filter className="h-3.5 w-3.5 text-slate-500" />
                  Franchisee
                </label>
                <SearchableSelect
                  options={franchiseeOptions}
                  value={stagedFilters.franchisee}
                  onValueChange={(v) => setStagedField('franchisee', v || 'all')}
                  placeholder="All Franchisees"
                  searchPlaceholder="Search franchisee..."
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                Date Range
              </label>
              <div className="flex gap-2">
                <SearchableSelect
                  options={DATE_RANGE_OPTIONS}
                  value={stagedFilters.dateRange}
                  onValueChange={(v) => setStagedField('dateRange', v || 'this_month')}
                  placeholder="This Month"
                  searchPlaceholder="Select range..."
                />
                {stagedFilters.dateRange === 'custom' && (
                  <Input
                    type="date"
                    value={stagedFilters.customDate}
                    onChange={(e) => setStagedField('customDate', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                    className="h-9 bg-white text-sm w-36"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <Switch
                checked={stagedFilters.missingExternalOnly}
                onCheckedChange={(checked) => setStagedField('missingExternalOnly', checked)}
              />
              <span className="text-xs font-medium text-slate-700">
                Show only barcodes missing TGE / StarTrack external scan events
              </span>
            </label>

            <div className="flex items-center gap-2">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                hasUnappliedFilters={filtersDirty}
                hasActiveFilters={hasActiveFilters}
                onReset={() => resetFilters()}
                showReset
                isLoading={loading}
              />
            </div>
          </div>
        </div>

        {/* Highlighted Legend + Table */}
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="font-semibold text-slate-700 tabular-nums">
                {viewMode === 'grouped'
                  ? `Showing ${groupedLocations.length.toLocaleString()} partner location(s) (${filteredItems.length.toLocaleString()} barcodes)`
                  : `Showing ${filteredItems.length.toLocaleString()} barcode(s)`}
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-900">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-300 border border-amber-500 inline-block" />
                {viewMode === 'grouped'
                  ? 'Highlighted locations have barcodes missing external TGE / StarTrack scans — click any row to inspect'
                  : 'Highlighted rows have no external TGE / StarTrack scan event'}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('grouped')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    viewMode === 'grouped'
                      ? 'bg-[#095c7b] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Grouped by Location
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('flat')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    viewMode === 'flat'
                      ? 'bg-[#095c7b] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                  All Barcodes
                </button>
              </div>
              {viewMode === 'flat' && (
                <span className="text-xs text-slate-500 tabular-nums">
                  Page {currentPage} of {totalPages}
                </span>
              )}
            </div>
          </div>

          {viewMode === 'grouped' ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/90">
                  <TableRow>
                    <TableHead className="pl-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Partner Location
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Couriers
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">
                      Total Barcodes Lodged
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">
                      No External Scan
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">
                      External Scan Confirmed
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Carrier Scan Coverage
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Latest Lodgement
                    </TableHead>
                    <TableHead className="pr-5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Inspect
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <TableRow key={idx}>
                        <TableCell colSpan={8} className="py-3 px-4">
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : groupedLocations.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-12 text-center">
                        <div className="max-w-md mx-auto space-y-1.5">
                          <p className="text-sm font-semibold text-slate-800">
                            No partner location lodgements match these filters
                          </p>
                          <p className="text-xs text-slate-500">
                            Try widening the date range, clearing the partner location filter, or resetting filters.
                          </p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    groupedLocations.map((group) => {
                      const hasMissing = group.missingExternalCount > 0
                      const coveragePct =
                        group.totalCount > 0
                          ? Math.round((group.confirmedExternalCount / group.totalCount) * 100)
                          : 0
                      const latestParts = formatScanDateParts(group.latestLodgementDate)

                      return (
                        <TableRow
                          key={group.partnerLocationId}
                          onClick={() => {
                            setDrawerSearch('')
                            setDrawerMissingOnly(false)
                            setActiveLocationId(group.partnerLocationId)
                          }}
                          className={`cursor-pointer transition-colors ${
                            hasMissing
                              ? 'bg-amber-50/90 hover:bg-amber-100/80 border-b border-amber-200/80'
                              : 'bg-white hover:bg-slate-50/80'
                          }`}
                        >
                          <TableCell className="pl-5 py-3.5">
                            <div className="flex items-start gap-2.5">
                              <MapPin
                                className={`h-4 w-4 mt-0.5 shrink-0 ${
                                  hasMissing ? 'text-amber-700' : 'text-[#095c7b]'
                                }`}
                              />
                              <div>
                                <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                                  <span>{group.partnerLocationName}</span>
                                  {!group.hasMatchedPartnerLocation && (
                                    <Badge
                                      variant="outline"
                                      className="bg-slate-100 text-slate-600 border-slate-300 text-[10px] font-medium"
                                    >
                                      Unmapped
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 tabular-nums">
                                  Depot {group.partnerLocationId}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              {group.couriers.map((c) => (
                                <Badge
                                  key={c}
                                  variant="outline"
                                  className="bg-white text-slate-700 border-slate-300 text-[11px]"
                                >
                                  {c}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-semibold text-sm text-slate-900 tabular-nums">
                            {group.totalCount.toLocaleString()}
                          </TableCell>
                          <TableCell className="text-right">
                            {hasMissing ? (
                              <Badge
                                variant="outline"
                                className="bg-amber-100 text-amber-900 border-amber-300 font-semibold text-xs tabular-nums gap-1"
                              >
                                <AlertTriangle className="h-3 w-3 text-amber-700" />
                                {group.missingExternalCount.toLocaleString()}
                              </Badge>
                            ) : (
                              <span className="text-xs font-medium text-slate-500 tabular-nums">0</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <span className="text-sm font-medium text-emerald-700 tabular-nums">
                              {group.confirmedExternalCount.toLocaleString()}
                            </span>
                          </TableCell>
                          <TableCell className="min-w-[150px]">
                            <div className="flex items-center gap-2.5">
                              <div className="h-2 flex-1 rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    hasMissing ? 'bg-amber-500' : 'bg-emerald-600'
                                  }`}
                                  style={{ width: `${coveragePct}%` }}
                                />
                              </div>
                              <span className="text-xs font-medium text-slate-700 tabular-nums w-9 text-right">
                                {coveragePct}%
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap tabular-nums">
                            <div className="font-medium text-slate-900">{latestParts.date}</div>
                            {latestParts.time && (
                              <div className="text-[11px] text-slate-500">{latestParts.time}</div>
                            )}
                          </TableCell>
                          <TableCell className="pr-5 text-right whitespace-nowrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs bg-white border-slate-300 text-[#095c7b] hover:bg-slate-50"
                            >
                              View Barcodes
                              <ChevronRight className="h-3.5 w-3.5 ml-1" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          ) : (
          <>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/90">
                <TableRow>
                  <TableHead className="w-10 pl-4">
                    <Checkbox
                      checked={
                        paginatedItems.length > 0 &&
                        paginatedItems.every((i) => selectedBarcodes.has(i.pkg.code))
                      }
                      onCheckedChange={(c) => toggleAllVisible(Boolean(c))}
                      aria-label="Select all visible barcodes"
                    />
                  </TableHead>
                  <TableHead className="w-9" />
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Lodgement Date
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Barcode
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Connote
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Partner Location
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Courier &amp; Speed
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    MailPlus Scan
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    External Carrier Scan (TGE / StarTrack)
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Customer
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Franchisee
                  </TableHead>
                  <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 pr-4 text-right">
                    Sync
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <TableRow key={idx}>
                      <TableCell colSpan={12} className="py-3 px-4">
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : paginatedItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={12} className="py-12 text-center">
                      <div className="max-w-md mx-auto space-y-1.5">
                        <p className="text-sm font-semibold text-slate-800">
                          No partner location lodgements match these filters
                        </p>
                        <p className="text-xs text-slate-500">
                          Try widening the date range, clearing the partner location filter, or resetting filters.
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedItems.map((item) => {
                    const { pkg, classification, company, customerNsId, franchiseeName } = item
                    const isExpanded = expandedRows.has(pkg.code)
                    const isMissingExternal = !classification.hasExternalScan
                    const dateParts = formatScanDateParts(classification.lodgementDate)
                    const connote =
                      pkg.connote_number || classification.latestScan?.connote_number || '-'
                    const scanType =
                      classification.lodgementScan?.scan_type ||
                      classification.latestScan?.scan_type ||
                      '-'
                    const rtStatus = pkg.real_time_status?.status
                    const rtDelivered =
                      pkg.real_time_status?.delivered ||
                      (rtStatus || '').toLowerCase().includes('delivered')

                    return (
                      <React.Fragment key={pkg.code}>
                        <TableRow
                          onClick={() => toggleRow(pkg.code)}
                          className={`cursor-pointer transition-colors ${
                            isMissingExternal
                              ? 'bg-amber-50/90 hover:bg-amber-100/80 border-b border-amber-200/80'
                              : 'bg-white hover:bg-slate-50/80'
                          }`}
                        >
                          <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={selectedBarcodes.has(pkg.code)}
                              onCheckedChange={(c) => toggleOne(pkg.code, Boolean(c))}
                              aria-label={`Select ${pkg.code}`}
                            />
                          </TableCell>
                          <TableCell className="text-slate-500">
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap tabular-nums">
                            <div className="font-medium text-slate-900">{dateParts.date}</div>
                            {dateParts.time && (
                              <div className="text-[11px] text-slate-500">{dateParts.time}</div>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                                {pkg.code}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  navigator.clipboard.writeText(pkg.code)
                                  toast.success('Barcode copied')
                                }}
                                className="text-slate-400 hover:text-slate-700 p-0.5"
                                title="Copy barcode"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                            {connote}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <div className="font-medium text-slate-900">
                              {classification.partnerLocationName}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              Depot {classification.partnerLocationId}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <div className="font-medium text-slate-900">{classification.courier}</div>
                            <div className="text-[11px] text-slate-500">
                              {classification.latestScan?.delivery_speed || '-'}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge variant="outline" className={`text-[11px] ${getScanTypeBadgeClass(scanType)}`}>
                              {scanType}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {isMissingExternal ? (
                              <div className="flex flex-col items-start gap-0.5">
                                <Badge
                                  variant="outline"
                                  className="bg-amber-100 text-amber-900 border-amber-300 text-[11px] font-semibold gap-1"
                                >
                                  <AlertTriangle className="h-3 w-3 text-amber-700" />
                                  No External Scan
                                </Badge>
                                <span className="text-[11px] text-amber-800">
                                  {rtStatus || 'Not checked'}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-start gap-0.5">
                                <Badge
                                  variant="outline"
                                  className={
                                    rtDelivered
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]'
                                      : 'bg-sky-50 text-[#095c7b] border-sky-200 text-[11px]'
                                  }
                                >
                                  {rtStatus}
                                </Badge>
                                {pkg.real_time_status?.last_location && (
                                  <span className="text-[11px] text-slate-500 truncate max-w-[180px]">
                                    {pkg.real_time_status.last_location}
                                  </span>
                                )}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            {company ? (
                              <Link
                                href={`/companies/${company.id}`}
                                target="_blank"
                                className="text-[#095c7b] hover:text-[#07475f] hover:underline inline-flex items-center gap-1 font-medium max-w-[160px]"
                              >
                                <span className="truncate">{company.name}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </Link>
                            ) : (
                              <span className="text-slate-400">
                                {customerNsId ? `NS ID: ${customerNsId}` : 'Unlinked'}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-slate-700 whitespace-nowrap">
                            {franchiseeName || '-'}
                          </TableCell>
                          <TableCell className="pr-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => syncSingleTracking(item)}
                              disabled={Boolean(statusLoading[pkg.code])}
                              className="h-7 px-2.5 text-xs bg-white border-slate-300 hover:bg-slate-50"
                            >
                              <RefreshCw
                                className={`h-3 w-3 mr-1 ${
                                  statusLoading[pkg.code] ? 'animate-spin' : ''
                                }`}
                              />
                              Sync
                            </Button>
                          </TableCell>
                        </TableRow>

                        {isExpanded && (
                          <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                            <TableCell colSpan={12} className="p-0 border-b border-slate-200">
                              <div className="px-6 sm:px-12 py-5 space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                  <div className="bg-white p-3.5 rounded-lg border border-slate-200/90">
                                    <h5 className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">
                                      Package Details
                                    </h5>
                                    <div className="space-y-1 text-xs text-slate-700">
                                      <p className="tabular-nums">
                                        <span className="font-medium text-slate-900">Manifested At:</span>{' '}
                                        {pkg.manifested_at
                                          ? new Date(pkg.manifested_at).toLocaleString()
                                          : '-'}
                                      </p>
                                      <p className="tabular-nums">
                                        <span className="font-medium text-slate-900">Weight:</span>{' '}
                                        {pkg.weight || '-'}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="bg-white p-3.5 rounded-lg border border-slate-200/90">
                                    <h5 className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">
                                      Partner Location &amp; Delivery
                                    </h5>
                                    <div className="space-y-1 text-xs text-slate-700">
                                      <p>
                                        <span className="font-medium text-slate-900">Partner Location:</span>{' '}
                                        {classification.partnerLocationName}
                                      </p>
                                      <p className="tabular-nums">
                                        <span className="font-medium text-slate-900">Depot ID:</span>{' '}
                                        {classification.partnerLocationId}
                                      </p>
                                      <p>
                                        <span className="font-medium text-slate-900">Speed / Zone:</span>{' '}
                                        {classification.latestScan?.delivery_speed || '-'} /{' '}
                                        {classification.latestScan?.delivery_zone || '-'}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="bg-white p-3.5 rounded-lg border border-slate-200/90">
                                    <h5 className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">
                                      Recipient Details
                                    </h5>
                                    <div className="space-y-1 text-xs text-slate-700">
                                      <p className="font-semibold text-slate-900">
                                        {classification.latestScan?.receiver_name || '-'}
                                      </p>
                                      <p>{classification.latestScan?.email || '-'}</p>
                                      <p className="text-slate-500">
                                        {[
                                          classification.latestScan?.address1,
                                          classification.latestScan?.receiver_suburb,
                                          classification.latestScan?.state,
                                          classification.latestScan?.post_code,
                                        ]
                                          .filter(Boolean)
                                          .join(', ') || '-'}
                                      </p>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between pt-1">
                                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-2">
                                    <Truck className="h-4 w-4 text-[#095c7b]" />
                                    MailPlus Scan History ({pkg.scans?.length || 0})
                                  </h4>
                                  <Link
                                    href={`/admin/tickets/create?identifier=${pkg.code}`}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-8 text-xs font-medium text-[#095c7b] border-[#095c7b]/30 bg-white hover:bg-[#095c7b]/5"
                                    >
                                      <PlusCircle className="h-3.5 w-3.5 mr-1.5" />
                                      Create Ticket
                                    </Button>
                                  </Link>
                                </div>

                                {pkg.scans && pkg.scans.length > 0 && (
                                  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                                    <Table>
                                      <TableHeader className="bg-slate-50">
                                        <TableRow>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                            Date
                                          </TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                            Type
                                          </TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                            Courier
                                          </TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                            Depot ID
                                          </TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                            Details
                                          </TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {pkg.scans.map((scan, sIdx) => (
                                          <TableRow key={sIdx}>
                                            <TableCell className="text-xs tabular-nums">
                                              {scan.updated_at
                                                ? new Date(scan.updated_at).toLocaleString('en-AU')
                                                : '-'}
                                            </TableCell>
                                            <TableCell>
                                              <Badge
                                                variant="outline"
                                                className={`text-[11px] ${getScanTypeBadgeClass(scan.scan_type)}`}
                                              >
                                                {scan.scan_type || '-'}
                                              </Badge>
                                            </TableCell>
                                            <TableCell className="text-xs">{scan.courier || '-'}</TableCell>
                                            <TableCell className="text-xs tabular-nums">
                                              {scan.depot_id || '-'}
                                            </TableCell>
                                            <TableCell className="text-xs text-slate-600">
                                              {scan.futile_reason || scan.receiver_name || '-'}
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-slate-200/80 flex items-center justify-between bg-slate-50/40">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="bg-white h-8 text-xs"
              >
                Previous
              </Button>
              <span className="text-xs text-slate-600 tabular-nums">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="bg-white h-8 text-xs"
              >
                Next
              </Button>
            </div>
          )}
          </>
          )}
        </div>
      </div>

      {/* Partner Location Drill-Down Slide-Over Drawer */}
      <Sheet
        open={Boolean(activeLocationGroup)}
        onOpenChange={(open) => {
          if (!open) setActiveLocationId(null)
        }}
      >
        <SheetContent
          side="right"
          className="w-full sm:max-w-[92vw] lg:max-w-5xl p-0 flex flex-col bg-white"
        >
          {activeLocationGroup && (
            <>
              <SheetHeader className="px-6 py-5 border-b border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3 pr-8">
                  <div className="space-y-1">
                    <SheetTitle className="text-xl font-semibold text-slate-900 flex items-center gap-2">
                      <MapPin className="h-5 w-5 text-[#095c7b] shrink-0" />
                      {activeLocationGroup.partnerLocationName}
                    </SheetTitle>
                    <SheetDescription className="text-xs text-slate-600 tabular-nums">
                      Depot {activeLocationGroup.partnerLocationId} · Barcodes missing external TGE / StarTrack scans are pinned to the top
                    </SheetDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeLocationGroup.missingExternalCount > 0 && (
                      <Button
                        size="sm"
                        disabled={bulkSyncing}
                        onClick={() =>
                          syncBatchTargets(
                            activeLocationGroup.items.filter((i) => !i.classification.hasExternalScan)
                          )
                        }
                        className="bg-[#095c7b] hover:bg-[#07475f] text-white h-8 text-xs"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${bulkSyncing ? 'animate-spin' : ''}`} />
                        Sync All Missing ({activeLocationGroup.missingExternalCount})
                      </Button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Badge variant="outline" className="bg-white text-slate-800 border-slate-300 tabular-nums">
                    Total Lodged: {activeLocationGroup.totalCount.toLocaleString()}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={
                      activeLocationGroup.missingExternalCount > 0
                        ? 'bg-amber-100 text-amber-900 border-amber-300 font-semibold tabular-nums gap-1'
                        : 'bg-slate-100 text-slate-600 border-slate-200 tabular-nums'
                    }
                  >
                    {activeLocationGroup.missingExternalCount > 0 && (
                      <AlertTriangle className="h-3 w-3 text-amber-700" />
                    )}
                    No External Scan: {activeLocationGroup.missingExternalCount.toLocaleString()}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="bg-emerald-50 text-emerald-700 border-emerald-200 tabular-nums"
                  >
                    External Scan Confirmed: {activeLocationGroup.confirmedExternalCount.toLocaleString()}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      placeholder="Filter barcode, connote, customer..."
                      value={drawerSearch}
                      onChange={(e) => setDrawerSearch(e.target.value)}
                      className="h-8 pl-8 bg-white text-xs"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <Switch
                      checked={drawerMissingOnly}
                      onCheckedChange={setDrawerMissingOnly}
                    />
                    <span className="text-xs font-medium text-slate-700">
                      Missing External Scan Only
                    </span>
                  </label>
                </div>
              </SheetHeader>

              <div className="flex-1 overflow-y-auto">
                <Table>
                  <TableHeader className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                    <TableRow>
                      <TableHead className="w-8 pl-4" />
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Lodgement Date
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Barcode &amp; Connote
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Courier
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        MailPlus Scan
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        External Carrier Scan
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Customer
                      </TableHead>
                      <TableHead className="pr-4 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {drawerItems.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="py-12 text-center text-xs text-slate-500">
                          No barcodes match this search in {activeLocationGroup.partnerLocationName}.
                        </TableCell>
                      </TableRow>
                    ) : (
                      drawerItems.map((item) => {
                        const { pkg, classification, company, customerNsId } = item
                        const isMissingExternal = !classification.hasExternalScan
                        const isExpanded = expandedRows.has(pkg.code)
                        const dateParts = formatScanDateParts(classification.lodgementDate)
                        const connote =
                          pkg.connote_number || classification.latestScan?.connote_number || '-'
                        const scanType =
                          classification.lodgementScan?.scan_type ||
                          classification.latestScan?.scan_type ||
                          '-'
                        const rtStatus = pkg.real_time_status?.status
                        const rtDelivered =
                          pkg.real_time_status?.delivered ||
                          (rtStatus || '').toLowerCase().includes('delivered')

                        return (
                          <React.Fragment key={pkg.code}>
                            <TableRow
                              onClick={() => toggleRow(pkg.code)}
                              className={`cursor-pointer transition-colors ${
                                isMissingExternal
                                  ? 'bg-amber-50/90 hover:bg-amber-100/80 border-b border-amber-200/80'
                                  : 'bg-white hover:bg-slate-50/80'
                              }`}
                            >
                              <TableCell className="pl-4 text-slate-500">
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4" />
                                ) : (
                                  <ChevronRight className="h-4 w-4" />
                                )}
                              </TableCell>
                              <TableCell className="text-xs whitespace-nowrap tabular-nums">
                                <div className="font-medium text-slate-900">{dateParts.date}</div>
                                {dateParts.time && (
                                  <div className="text-[11px] text-slate-500">{dateParts.time}</div>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                                    {pkg.code}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      navigator.clipboard.writeText(pkg.code)
                                      toast.success('Barcode copied')
                                    }}
                                    className="text-slate-400 hover:text-slate-700 p-0.5"
                                    title="Copy barcode"
                                  >
                                    <Copy className="h-3 w-3" />
                                  </button>
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  {connote}
                                </div>
                              </TableCell>
                              <TableCell className="text-xs whitespace-nowrap">
                                <div className="font-medium text-slate-900">
                                  {classification.courier}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {classification.latestScan?.delivery_speed || '-'}
                                </div>
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                <Badge
                                  variant="outline"
                                  className={`text-[11px] ${getScanTypeBadgeClass(scanType)}`}
                                >
                                  {scanType}
                                </Badge>
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                {isMissingExternal ? (
                                  <div className="flex flex-col items-start gap-0.5">
                                    <Badge
                                      variant="outline"
                                      className="bg-amber-100 text-amber-900 border-amber-300 text-[11px] font-semibold gap-1"
                                    >
                                      <AlertTriangle className="h-3 w-3 text-amber-700" />
                                      No External Scan
                                    </Badge>
                                    <span className="text-[11px] text-amber-800">
                                      {rtStatus || 'Not checked'}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="flex flex-col items-start gap-0.5">
                                    <Badge
                                      variant="outline"
                                      className={
                                        rtDelivered
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]'
                                          : 'bg-sky-50 text-[#095c7b] border-sky-200 text-[11px]'
                                      }
                                    >
                                      {rtStatus}
                                    </Badge>
                                    {pkg.real_time_status?.last_location && (
                                      <span className="text-[11px] text-slate-500 truncate max-w-[160px]">
                                        {pkg.real_time_status.last_location}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell
                                className="text-xs whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {company ? (
                                  <Link
                                    href={`/companies/${company.id}`}
                                    target="_blank"
                                    className="text-[#095c7b] hover:text-[#07475f] hover:underline inline-flex items-center gap-1 font-medium max-w-[150px]"
                                  >
                                    <span className="truncate">{company.name}</span>
                                    <ExternalLink className="h-3 w-3 shrink-0" />
                                  </Link>
                                ) : (
                                  <span className="text-slate-400">
                                    {customerNsId ? `NS ID: ${customerNsId}` : 'Unlinked'}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell
                                className="pr-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => syncSingleTracking(item)}
                                    disabled={Boolean(statusLoading[pkg.code])}
                                    className="h-7 px-2.5 text-xs bg-white border-slate-300 hover:bg-slate-50"
                                  >
                                    <RefreshCw
                                      className={`h-3 w-3 mr-1 ${
                                        statusLoading[pkg.code] ? 'animate-spin' : ''
                                      }`}
                                    />
                                    Sync
                                  </Button>
                                  <Link href={`/admin/tickets/create?identifier=${pkg.code}`}>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-xs text-[#095c7b] hover:bg-sky-50"
                                      title="Create Ticket"
                                    >
                                      <PlusCircle className="h-3.5 w-3.5" />
                                    </Button>
                                  </Link>
                                </div>
                              </TableCell>
                            </TableRow>

                            {isExpanded && (
                              <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                                <TableCell colSpan={8} className="p-0 border-b border-slate-200">
                                  <div className="px-6 py-4 space-y-3">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                      <div className="bg-white p-3 rounded-lg border border-slate-200/90 text-xs space-y-1">
                                        <p className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                                          Recipient
                                        </p>
                                        <p className="font-semibold text-slate-900">
                                          {classification.latestScan?.receiver_name || '-'}
                                        </p>
                                        <p className="text-slate-600">
                                          {[
                                            classification.latestScan?.address1,
                                            classification.latestScan?.receiver_suburb,
                                            classification.latestScan?.state,
                                            classification.latestScan?.post_code,
                                          ]
                                            .filter(Boolean)
                                            .join(', ') || '-'}
                                        </p>
                                      </div>
                                      <div className="bg-white p-3 rounded-lg border border-slate-200/90 text-xs space-y-1">
                                        <p className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                                          Package &amp; Speed
                                        </p>
                                        <p className="tabular-nums">
                                          <span className="font-medium text-slate-900">Weight:</span>{' '}
                                          {pkg.weight || '-'} ·{' '}
                                          <span className="font-medium text-slate-900">Zone:</span>{' '}
                                          {classification.latestScan?.delivery_zone || '-'}
                                        </p>
                                        <p className="tabular-nums">
                                          <span className="font-medium text-slate-900">
                                            Manifested:
                                          </span>{' '}
                                          {pkg.manifested_at
                                            ? new Date(pkg.manifested_at).toLocaleString('en-AU')
                                            : '-'}
                                        </p>
                                      </div>
                                    </div>

                                    {pkg.scans && pkg.scans.length > 0 && (
                                      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                                        <Table>
                                          <TableHeader className="bg-slate-50">
                                            <TableRow>
                                              <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                                Date
                                              </TableHead>
                                              <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                                Type
                                              </TableHead>
                                              <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                                Courier
                                              </TableHead>
                                              <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                                Details
                                              </TableHead>
                                            </TableRow>
                                          </TableHeader>
                                          <TableBody>
                                            {pkg.scans.map((scan, sIdx) => (
                                              <TableRow key={sIdx}>
                                                <TableCell className="text-xs tabular-nums">
                                                  {scan.updated_at
                                                    ? new Date(scan.updated_at).toLocaleString('en-AU')
                                                    : '-'}
                                                </TableCell>
                                                <TableCell>
                                                  <Badge
                                                    variant="outline"
                                                    className={`text-[11px] ${getScanTypeBadgeClass(scan.scan_type)}`}
                                                  >
                                                    {scan.scan_type || '-'}
                                                  </Badge>
                                                </TableCell>
                                                <TableCell className="text-xs">
                                                  {scan.courier || '-'}
                                                </TableCell>
                                                <TableCell className="text-xs text-slate-600">
                                                  {scan.futile_reason || scan.receiver_name || '-'}
                                                </TableCell>
                                              </TableRow>
                                            ))}
                                          </TableBody>
                                        </Table>
                                      </div>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  )
}
