'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { getAllFranchisees } from '@/services/firebase';
import type { Franchisee } from '@/lib/types';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FullScreenLoader } from '@/components/ui/loader';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import {
  Users,
  PlayCircle,
  StopCircle,
  CheckCircle2,
  Clock,
  Globe,
  PhoneOutgoing,
  Download,
  RefreshCw,
  Copy,
  Printer,
  Search,
  Filter,
  Calendar,
  Building2,
  UserCheck,
  ExternalLink,
  AlertCircle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Layers,
} from 'lucide-react';
import { format, parseISO, isValid } from 'date-fns';

export interface LocalMileTrialRecord {
  id: string;
  companyName: string;
  prospectPlusId: string;
  isCompanyDoc: boolean;
  status: string;
  currentStage: 'Signed Up' | 'Active Trial' | 'Ended / Stopped' | 'Interested (Not Started)';
  isInterested: boolean;
  hasStarted: boolean;
  hasEnded: boolean;
  isSignedUp: boolean;
  sourceChannel: 'Website' | 'Outbound' | 'Other';
  sourceDetail: string;
  franchisee: string;
  franchiseeRaw: string;
  assignee: string;
  jobCount: number;
  trialsRemaining: number | null;
  dateLeadEntered: string | null;
  trialStartedAt: string | null;
  trialEndedAt: string | null;
  signedUpAt: string | null;
  endReason: string;
  endReasonCategory: string;
  state: string;
  city: string;
}

type SortField = 'companyName' | 'sourceChannel' | 'currentStage' | 'franchisee' | 'dateLeadEntered' | 'jobCount';
type SortOrder = 'asc' | 'desc';

const REASON_COLORS = [
  '#e11d48',
  '#f97316',
  '#eab308',
  '#095c7b',
  '#6366f1',
  '#8b5cf6',
  '#64748b',
  '#94a3b8',
];

function formatDateDisplay(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = parseISO(iso);
    if (!isValid(d)) return '—';
    return format(d, 'dd MMM yyyy');
  } catch {
    return '—';
  }
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes('"') || s.includes(',') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function LocalMileTrialReportingClient() {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('sales_leads_reporting', 'LocalMile Free Trial Report');

  const [records, setRecords] = useState<LocalMileTrialRecord[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [sortField, setSortField] = useState<SortField>('dateLeadEntered');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    searchQuery: '',
    sourceChannel: 'all' as 'all' | 'Website' | 'Outbound' | 'Other',
    stage: 'all' as 'all' | 'Interested (Not Started)' | 'Active Trial' | 'Ended / Stopped' | 'Signed Up' | 'started_any',
    endReasonCategory: 'all',
    franchisee: 'all',
    assignee: 'all',
    dateField: 'dateLeadEntered' as 'dateLeadEntered' | 'trialStartedAt' | 'trialEndedAt' | 'signedUpAt',
    dateFrom: '',
    dateTo: '',
  });

  const fetchData = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const res = await fetch(`/api/reporting/localmile-trials${forceRefresh ? '?refresh=true' : ''}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to load LocalMile trial report');
      }
      const data = await res.json();
      setRecords(data.records || []);
      setGeneratedAt(data.generatedAt || new Date().toISOString());
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error loading report',
        description: error.message || 'Could not fetch LocalMile Free Trial data.',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData(false);
    getAllFranchisees().then(setFranchisees).catch(console.error);
  }, [fetchData]);

  // Build alphabetically sorted franchisee options (pinned 'All Franchisees' at top)
  const franchiseeOptions = useMemo(() => {
    const names = new Set<string>();
    franchisees.forEach(f => {
      if (f.name) names.add(f.name);
    });
    records.forEach(r => {
      if (r.franchisee && r.franchisee !== 'Unassigned') names.add(r.franchisee);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [franchisees, records]);

  // Build alphabetically sorted assignee options
  const assigneeOptions = useMemo(() => {
    const names = new Set<string>();
    records.forEach(r => {
      if (r.assignee && r.assignee !== 'Unassigned') names.add(r.assignee);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [records]);

  // Build end reason category options
  const endReasonCategoryOptions = useMemo(() => {
    const cats = new Set<string>();
    records.forEach(r => {
      if (r.endReasonCategory) cats.add(r.endReasonCategory);
    });
    return Array.from(cats).sort((a, b) => a.localeCompare(b));
  }, [records]);

  // Apply filters (excluding stage & endReasonCategory for top-level KPIs if needed, OR apply all filters so KPIs reflect the slice)
  const baseFilteredRecords = useMemo(() => {
    const {
      searchQuery,
      sourceChannel,
      franchisee,
      assignee,
      dateField,
      dateFrom,
      dateTo,
    } = appliedFilters;

    const q = searchQuery.trim().toLowerCase();
    const fromDate = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
    const toDate = dateTo ? new Date(`${dateTo}T23:59:59.999`) : null;

    return records.filter(r => {
      if (sourceChannel !== 'all' && r.sourceChannel !== sourceChannel) return false;
      if (franchisee !== 'all' && r.franchisee !== franchisee) return false;
      if (assignee !== 'all' && r.assignee !== assignee) return false;

      if (fromDate || toDate) {
        const rawDate = r[dateField];
        if (!rawDate) return false;
        const d = new Date(rawDate);
        if (isNaN(d.getTime())) return false;
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
      }

      if (q) {
        const matches =
          r.companyName.toLowerCase().includes(q) ||
          r.franchisee.toLowerCase().includes(q) ||
          r.assignee.toLowerCase().includes(q) ||
          r.sourceDetail.toLowerCase().includes(q) ||
          r.endReason.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q) ||
          r.prospectPlusId.toLowerCase().includes(q);
        if (!matches) return false;
      }

      return true;
    });
  }, [records, appliedFilters]);

  // Final table records (also filtered by stage and endReasonCategory)
  const tableRecords = useMemo(() => {
    const { stage, endReasonCategory } = appliedFilters;
    return baseFilteredRecords.filter(r => {
      if (stage === 'started_any') {
        if (!r.hasStarted) return false;
      } else if (stage !== 'all' && r.currentStage !== stage) {
        return false;
      }
      if (endReasonCategory !== 'all' && r.endReasonCategory !== endReasonCategory) {
        return false;
      }
      return true;
    });
  }, [baseFilteredRecords, appliedFilters]);

  // Sort table records
  const sortedRecords = useMemo(() => {
    return [...tableRecords].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'companyName') cmp = a.companyName.localeCompare(b.companyName);
      else if (sortField === 'sourceChannel') cmp = a.sourceChannel.localeCompare(b.sourceChannel);
      else if (sortField === 'currentStage') cmp = a.currentStage.localeCompare(b.currentStage);
      else if (sortField === 'franchisee') cmp = a.franchisee.localeCompare(b.franchisee);
      else if (sortField === 'jobCount') cmp = a.jobCount - b.jobCount;
      else if (sortField === 'dateLeadEntered') {
        const da = a.dateLeadEntered ? new Date(a.dateLeadEntered).getTime() : 0;
        const db = b.dateLeadEntered ? new Date(b.dateLeadEntered).getTime() : 0;
        cmp = da - db;
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [tableRecords, sortField, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(sortedRecords.length / pageSize));
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedRecords.slice(start, start + pageSize);
  }, [sortedRecords, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [appliedFilters, sortField, sortOrder]);

  // Executive KPIs (computed over baseFilteredRecords so channel/date/franchisee filters apply, while stage cards remain consistent)
  const kpis = useMemo(() => {
    const totalInterested = baseFilteredRecords.length;
    const notStarted = baseFilteredRecords.filter(r => r.currentStage === 'Interested (Not Started)').length;
    const started = baseFilteredRecords.filter(r => r.hasStarted).length;
    const activeTrial = baseFilteredRecords.filter(r => r.currentStage === 'Active Trial').length;
    const ended = baseFilteredRecords.filter(r => r.hasEnded).length;
    const signedUp = baseFilteredRecords.filter(r => r.isSignedUp).length;

    const websiteCount = baseFilteredRecords.filter(r => r.sourceChannel === 'Website').length;
    const outboundCount = baseFilteredRecords.filter(r => r.sourceChannel === 'Outbound').length;
    const otherCount = baseFilteredRecords.filter(r => r.sourceChannel === 'Other').length;

    const startRate = totalInterested > 0 ? ((started / totalInterested) * 100).toFixed(1) : '0.0';
    const signUpFromInterestedRate = totalInterested > 0 ? ((signedUp / totalInterested) * 100).toFixed(1) : '0.0';
    const signUpFromStartedRate = started > 0 ? ((signedUp / started) * 100).toFixed(1) : '0.0';
    const endedRate = totalInterested > 0 ? ((ended / totalInterested) * 100).toFixed(1) : '0.0';

    return {
      totalInterested,
      notStarted,
      started,
      activeTrial,
      ended,
      signedUp,
      websiteCount,
      outboundCount,
      otherCount,
      startRate,
      signUpFromInterestedRate,
      signUpFromStartedRate,
      endedRate,
    };
  }, [baseFilteredRecords]);

  // Channel comparison metrics (Website vs Outbound vs Other)
  const channelComparison = useMemo(() => {
    const channels: Array<'Website' | 'Outbound' | 'Other'> = ['Website', 'Outbound', 'Other'];
    return channels.map(ch => {
      const subset = baseFilteredRecords.filter(r => r.sourceChannel === ch);
      const interested = subset.length;
      const notStarted = subset.filter(r => r.currentStage === 'Interested (Not Started)').length;
      const started = subset.filter(r => r.hasStarted).length;
      const active = subset.filter(r => r.currentStage === 'Active Trial').length;
      const ended = subset.filter(r => r.hasEnded).length;
      const signedUp = subset.filter(r => r.isSignedUp).length;
      const startRate = interested > 0 ? ((started / interested) * 100).toFixed(1) : '0.0';
      const signUpRate = interested > 0 ? ((signedUp / interested) * 100).toFixed(1) : '0.0';
      const startedToSignUpRate = started > 0 ? ((signedUp / started) * 100).toFixed(1) : '0.0';

      return {
        channel: ch,
        interested,
        notStarted,
        started,
        active,
        ended,
        signedUp,
        startRate,
        signUpRate,
        startedToSignUpRate,
      };
    });
  }, [baseFilteredRecords]);

  // End Reasons Breakdown
  const endReasonsBreakdown = useMemo(() => {
    const endedLeads = baseFilteredRecords.filter(r => r.hasEnded);
    const map = new Map<string, { category: string; count: number; samples: string[] }>();

    for (const r of endedLeads) {
      const cat = r.endReasonCategory || 'Not Specified';
      const entry = map.get(cat) || { category: cat, count: 0, samples: [] };
      entry.count += 1;
      if (r.endReason && r.endReason !== 'No reason logged' && entry.samples.length < 3 && !entry.samples.includes(r.endReason)) {
        entry.samples.push(r.endReason);
      }
      map.set(cat, entry);
    }

    const totalEnded = endedLeads.length;
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .map(item => ({
        ...item,
        percentage: totalEnded > 0 ? ((item.count / totalEnded) * 100).toFixed(1) : '0.0',
      }));
  }, [baseFilteredRecords]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const handleQuickStageFilter = (stageVal: typeof draftFilters.stage) => {
    const next = { ...draftFilters, stage: stageVal };
    updateDraftFilter('stage', stageVal);
    applyFilters(next);
  };

  const handleQuickReasonFilter = (category: string) => {
    const nextStage = appliedFilters.stage === 'Ended / Stopped' ? 'Ended / Stopped' : 'Ended / Stopped';
    const next = {
      ...draftFilters,
      stage: nextStage as typeof draftFilters.stage,
      endReasonCategory: category === appliedFilters.endReasonCategory ? 'all' : category,
    };
    updateDraftFilter('stage', next.stage);
    updateDraftFilter('endReasonCategory', next.endReasonCategory);
    applyFilters(next);
  };

  const handleCopyManagementSummary = async () => {
    const dateRangeLabel =
      appliedFilters.dateFrom || appliedFilters.dateTo
        ? `${appliedFilters.dateFrom || 'Start'} to ${appliedFilters.dateTo || 'Present'} (${appliedFilters.dateField})`
        : 'All Time';

    const topReasonsText =
      endReasonsBreakdown.length > 0
        ? endReasonsBreakdown
            .slice(0, 5)
            .map(r => `  - ${r.category}: ${r.count} (${r.percentage}%)`)
            .join('\n')
        : '  - No ended trials in selected range';

    const channelText = channelComparison
      .filter(c => c.interested > 0)
      .map(
        c =>
          `  - ${c.channel}: ${c.interested} interested | ${c.started} started (${c.startRate}%) | ${c.ended} ended | ${c.signedUp} signed up (${c.signUpRate}%)`
      )
      .join('\n');

    const summary = `LOCALMILE FREE TRIAL - MANAGEMENT REPORT
Date Range: ${dateRangeLabel}
Generated: ${format(new Date(), 'dd MMM yyyy HH:mm')}

EXECUTIVE SUMMARY
- Total Interested / Pipeline: ${kpis.totalInterested} (Website: ${kpis.websiteCount} | Outbound: ${kpis.outboundCount} | Other: ${kpis.otherCount})
- Trials Started: ${kpis.started} (${kpis.startRate}% of interested)
- Currently Active in Trial: ${kpis.activeTrial}
- Trials Ended / Stopped: ${kpis.ended} (${kpis.endedRate}% of interested)
- Signed Up (Won): ${kpis.signedUp} (${kpis.signUpFromInterestedRate}% of interested | ${kpis.signUpFromStartedRate}% of started)

CHANNEL BREAKDOWN (WEBSITE VS OUTBOUND)
${channelText}

WHY TRIALS ENDED (${kpis.ended} total)
${topReasonsText}`;

    try {
      await navigator.clipboard.writeText(summary);
      toast({
        title: 'Management Summary Copied',
        description: 'Ready to paste into an email, Teams, or Slack message.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Copy Failed',
        description: 'Could not access clipboard.',
      });
    }
  };

  const handleExportCsv = () => {
    const grant = exportAccess.getApprovedGrant('LocalMile Free Trial Report CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('LocalMile Free Trial Report CSV', `${sortedRecords.length} records`);
      return;
    }

    const headers = [
      'Company Name',
      'ProspectPlus ID',
      'Source Channel',
      'Source Detail',
      'Current Stage',
      'CRM Status',
      'Has Started Trial',
      'Has Ended',
      'Is Signed Up',
      'Jobs Used',
      'Trials Remaining',
      'Franchisee',
      'Assignee',
      'Date Entered',
      'Trial Started At',
      'Trial Ended At',
      'Signed Up At',
      'End Reason Category',
      'End Reason Details',
      'City',
      'State',
    ];

    const rows = sortedRecords.map(r => [
      r.companyName,
      r.prospectPlusId,
      r.sourceChannel,
      r.sourceDetail,
      r.currentStage,
      r.status,
      r.hasStarted ? 'Yes' : 'No',
      r.hasEnded ? 'Yes' : 'No',
      r.isSignedUp ? 'Yes' : 'No',
      r.jobCount,
      r.trialsRemaining ?? '',
      r.franchisee,
      r.assignee,
      formatDateDisplay(r.dateLeadEntered),
      formatDateDisplay(r.trialStartedAt),
      formatDateDisplay(r.trialEndedAt),
      formatDateDisplay(r.signedUpAt),
      r.endReasonCategory,
      r.endReason,
      r.city,
      r.state,
    ]);

    const csvContent = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map(row => row.map(escapeCsvCell).join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `localmile-free-trial-report-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);

    toast({
      title: 'CSV Exported',
      description: `Exported ${sortedRecords.length} LocalMile Free Trial records.`,
    });
  };

  if (isLoading) {
    return <FullScreenLoader />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8 space-y-6 print:bg-white print:p-0">
      <div className="max-w-[1600px] mx-auto space-y-6">
        <PageHeader
          eyebrow={
            <Badge className="bg-[#095c7b]/15 text-[#095c7b] border-[#095c7b]/30 font-semibold">
              Management Report • LocalMile Free Trial
            </Badge>
          }
          title="LocalMile Free Trial Report"
          description="Track LocalMile Free Trial interest, trial starts, active trials, ended trials (with reasons), and final sign-ups across Website and Outbound channels."
          actions={
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchData(true)}
                disabled={isRefreshing}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-4 w-4 mr-1.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyManagementSummary}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-4 w-4 mr-1.5" />
                Copy Summary
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4 mr-1.5" />
                Print / PDF
              </Button>
              <Button
                size="sm"
                onClick={handleExportCsv}
                className="bg-[#095c7b] hover:bg-[#074861] text-white"
              >
                <Download className="h-4 w-4 mr-1.5" />
                Export CSV
              </Button>
            </div>
          }
        />

        {!exportAccess.canExport && (
          <div className="print:hidden">
            <ExportRestrictedBanner
              canExport={exportAccess.canExport}
              allowedRolesLabel={exportAccess.allowedRolesLabel}
              managerName={exportAccess.managerName}
              hasManager={exportAccess.hasManager}
              approvedGrants={exportAccess.approvedGrants}
            />
          </div>
        )}

        {/* Filter Bar */}
        <Card className="bg-white border-slate-200/80 shadow-sm print:hidden">
          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Filter className="h-4 w-4 text-[#095c7b]" />
                Report Filters
              </div>
              {generatedAt && (
                <span className="text-xs text-slate-500">
                  Last updated: {format(parseISO(generatedAt), 'dd MMM yyyy, h:mm a')}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {/* Search */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  Search
                </label>
                <Input
                  placeholder="Company, reason, ID..."
                  value={draftFilters.searchQuery}
                  onChange={e => updateDraftFilter('searchQuery', e.target.value)}
                  onKeyDown={e => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white border-slate-200 h-9 text-sm"
                />
              </div>

              {/* Source Channel */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-slate-400" />
                  Lead Source
                </label>
                <SearchableSelect
                  value={draftFilters.sourceChannel}
                  onValueChange={val => updateDraftFilter('sourceChannel', val as any)}
                  placeholder="All Sources"
                >
                  <SearchableSelectItem value="all">All Sources (Website & Outbound)</SearchableSelectItem>
                  <SearchableSelectItem value="Website">Website / Inbound</SearchableSelectItem>
                  <SearchableSelectItem value="Outbound">Outbound (Dialer / Field)</SearchableSelectItem>
                  <SearchableSelectItem value="Other">Other / Account Manager</SearchableSelectItem>
                </SearchableSelect>
              </div>

              {/* Trial Stage */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-slate-400" />
                  Trial Stage
                </label>
                <SearchableSelect
                  value={draftFilters.stage}
                  onValueChange={val => updateDraftFilter('stage', val as any)}
                  placeholder="All Stages"
                >
                  <SearchableSelectItem value="all">All Stages (Total Interested)</SearchableSelectItem>
                  <SearchableSelectItem value="Interested (Not Started)">Interested (Not Started)</SearchableSelectItem>
                  <SearchableSelectItem value="started_any">All Started Trials</SearchableSelectItem>
                  <SearchableSelectItem value="Active Trial">Currently Active in Trial</SearchableSelectItem>
                  <SearchableSelectItem value="Ended / Stopped">Ended / Stopped</SearchableSelectItem>
                  <SearchableSelectItem value="Signed Up">Signed Up (Won)</SearchableSelectItem>
                </SearchableSelect>
              </div>

              {/* Franchisee */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" />
                  Franchisee
                </label>
                <SearchableSelect
                  value={draftFilters.franchisee}
                  onValueChange={val => updateDraftFilter('franchisee', val)}
                  placeholder="All Franchisees"
                >
                  <SearchableSelectItem value="all">All Franchisees</SearchableSelectItem>
                  {franchiseeOptions.map(f => (
                    <SearchableSelectItem key={f} value={f}>
                      {f}
                    </SearchableSelectItem>
                  ))}
                </SearchableSelect>
              </div>

              {/* Assignee */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                  Assignee / AM
                </label>
                <SearchableSelect
                  value={draftFilters.assignee}
                  onValueChange={val => updateDraftFilter('assignee', val)}
                  placeholder="All Assignees"
                >
                  <SearchableSelectItem value="all">All Assignees</SearchableSelectItem>
                  {assigneeOptions.map(a => (
                    <SearchableSelectItem key={a} value={a}>
                      {a}
                    </SearchableSelectItem>
                  ))}
                </SearchableSelect>
              </div>

              {/* Date Field */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  Date Filter By
                </label>
                <SearchableSelect
                  value={draftFilters.dateField}
                  onValueChange={val => updateDraftFilter('dateField', val as any)}
                  placeholder="Date Entered"
                >
                  <SearchableSelectItem value="dateLeadEntered">Date Lead Entered</SearchableSelectItem>
                  <SearchableSelectItem value="trialStartedAt">Date Trial Started</SearchableSelectItem>
                  <SearchableSelectItem value="trialEndedAt">Date Trial Ended</SearchableSelectItem>
                  <SearchableSelectItem value="signedUpAt">Date Signed Up</SearchableSelectItem>
                </SearchableSelect>
              </div>

              {/* Date From */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  From Date
                </label>
                <Input
                  type="date"
                  value={draftFilters.dateFrom}
                  onChange={e => updateDraftFilter('dateFrom', e.target.value)}
                  onKeyDown={e => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white border-slate-200 h-9 text-sm"
                />
              </div>

              {/* Date To */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  To Date
                </label>
                <Input
                  type="date"
                  value={draftFilters.dateTo}
                  onChange={e => updateDraftFilter('dateTo', e.target.value)}
                  onKeyDown={e => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white border-slate-200 h-9 text-sm"
                />
              </div>

              {/* End Reason Category */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 text-slate-400" />
                  End Reason Category
                </label>
                <SearchableSelect
                  value={draftFilters.endReasonCategory}
                  onValueChange={val => updateDraftFilter('endReasonCategory', val)}
                  placeholder="All End Reasons"
                >
                  <SearchableSelectItem value="all">All End Reasons</SearchableSelectItem>
                  {endReasonCategoryOptions.map(cat => (
                    <SearchableSelectItem key={cat} value={cat}>
                      {cat}
                    </SearchableSelectItem>
                  ))}
                </SearchableSelect>
              </div>

              {/* Apply / Reset */}
              <div className="flex items-end pb-0.5">
                <ApplyFiltersButton
                  onApply={() => applyFilters()}
                  hasUnappliedFilters={hasUnappliedFilters}
                  hasActiveFilters={hasActiveFilters}
                  onReset={() => resetFilters()}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Executive Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <Card
            onClick={() => handleQuickStageFilter('all')}
            className={`bg-white cursor-pointer transition-all hover:shadow-md border-l-4 border-l-[#095c7b] ${
              appliedFilters.stage === 'all' ? 'ring-2 ring-[#095c7b]/40' : ''
            }`}
          >
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Total Interested
                </span>
                <Users className="h-5 w-5 text-[#095c7b]" />
              </div>
              <div className="mt-2 text-3xl font-bold text-slate-900">{kpis.totalInterested}</div>
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-slate-600">
                <span className="bg-sky-50 text-sky-700 px-1.5 py-0.5 rounded font-medium">
                  Website: {kpis.websiteCount}
                </span>
                <span className="bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded font-medium">
                  Outbound: {kpis.outboundCount}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card
            onClick={() => handleQuickStageFilter('started_any')}
            className={`bg-white cursor-pointer transition-all hover:shadow-md border-l-4 border-l-indigo-600 ${
              appliedFilters.stage === 'started_any' ? 'ring-2 ring-indigo-500/40' : ''
            }`}
          >
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Trials Started
                </span>
                <PlayCircle className="h-5 w-5 text-indigo-600" />
              </div>
              <div className="mt-2 text-3xl font-bold text-slate-900">{kpis.started}</div>
              <div className="mt-2 text-xs text-slate-600">
                <span className="font-semibold text-indigo-700">{kpis.startRate}%</span> of interested leads started
              </div>
            </CardContent>
          </Card>

          <Card
            onClick={() => handleQuickStageFilter('Active Trial')}
            className={`bg-white cursor-pointer transition-all hover:shadow-md border-l-4 border-l-cyan-600 ${
              appliedFilters.stage === 'Active Trial' ? 'ring-2 ring-cyan-500/40' : ''
            }`}
          >
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Active in Trial
                </span>
                <Clock className="h-5 w-5 text-cyan-600" />
              </div>
              <div className="mt-2 text-3xl font-bold text-slate-900">{kpis.activeTrial}</div>
              <div className="mt-2 text-xs text-slate-600">
                {kpis.notStarted} interested not yet started
              </div>
            </CardContent>
          </Card>

          <Card
            onClick={() => handleQuickStageFilter('Ended / Stopped')}
            className={`bg-white cursor-pointer transition-all hover:shadow-md border-l-4 border-l-rose-600 ${
              appliedFilters.stage === 'Ended / Stopped' ? 'ring-2 ring-rose-500/40' : ''
            }`}
          >
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Trials Ended
                </span>
                <StopCircle className="h-5 w-5 text-rose-600" />
              </div>
              <div className="mt-2 text-3xl font-bold text-slate-900">{kpis.ended}</div>
              <div className="mt-2 text-xs text-slate-600">
                <span className="font-semibold text-rose-700">{kpis.endedRate}%</span> of interested stopped/lost
              </div>
            </CardContent>
          </Card>

          <Card
            onClick={() => handleQuickStageFilter('Signed Up')}
            className={`bg-white cursor-pointer transition-all hover:shadow-md border-l-4 border-l-emerald-600 ${
              appliedFilters.stage === 'Signed Up' ? 'ring-2 ring-emerald-500/40' : ''
            }`}
          >
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Signed Up (Won)
                </span>
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              </div>
              <div className="mt-2 text-3xl font-bold text-emerald-700">{kpis.signedUp}</div>
              <div className="mt-2 text-xs text-slate-600">
                <span className="font-semibold text-emerald-700">{kpis.signUpFromInterestedRate}%</span> of interested •{' '}
                <span className="font-semibold text-emerald-700">{kpis.signUpFromStartedRate}%</span> of started
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Channel Breakdown & End Reasons Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Website vs Outbound Comparison */}
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Globe className="h-5 w-5 text-[#095c7b]" />
                Source Breakdown: Website vs Outbound
              </CardTitle>
              <CardDescription>
                Comparison of LocalMile Free Trial funnel performance by acquisition channel.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={channelComparison.filter(c => c.interested > 0)}
                    margin={{ top: 10, right: 16, left: 0, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="channel" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="interested" name="Interested" fill="#095c7b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="started" name="Started" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="ended" name="Ended" fill="#e11d48" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="signedUp" name="Signed Up" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="text-xs font-semibold">Channel</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Interested</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Started</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Ended</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Signed Up</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Sign-Up %</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {channelComparison.map(row => (
                      <TableRow key={row.channel}>
                        <TableCell className="font-medium text-xs flex items-center gap-1.5">
                          {row.channel === 'Website' && <Globe className="h-3.5 w-3.5 text-sky-600" />}
                          {row.channel === 'Outbound' && <PhoneOutgoing className="h-3.5 w-3.5 text-amber-600" />}
                          {row.channel === 'Other' && <Users className="h-3.5 w-3.5 text-slate-500" />}
                          {row.channel}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold">{row.interested}</TableCell>
                        <TableCell className="text-right text-xs">
                          {row.started} <span className="text-slate-400">({row.startRate}%)</span>
                        </TableCell>
                        <TableCell className="text-right text-xs text-rose-600 font-medium">{row.ended}</TableCell>
                        <TableCell className="text-right text-xs text-emerald-700 font-semibold">{row.signedUp}</TableCell>
                        <TableCell className="text-right text-xs font-semibold text-emerald-700">{row.signUpRate}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          {/* Why Trials Ended Breakdown */}
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-rose-600" />
                Why Trials Ended ({kpis.ended} total)
              </CardTitle>
              <CardDescription>
                Categorized reasons from trial stop logs, status reasons, and cancellation notes. Click a row to filter.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {endReasonsBreakdown.length > 0 ? (
                <>
                  <div className="h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={endReasonsBreakdown}
                        layout="vertical"
                        margin={{ top: 5, right: 24, left: 10, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                        <YAxis
                          dataKey="category"
                          type="category"
                          width={175}
                          tick={{ fontSize: 11 }}
                        />
                        <Tooltip />
                        <Bar dataKey="count" name="Ended Trials" radius={[0, 4, 4, 0]}>
                          {endReasonsBreakdown.map((entry, idx) => (
                            <Cell key={entry.category} fill={REASON_COLORS[idx % REASON_COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="border rounded-lg overflow-hidden max-h-[220px] overflow-y-auto">
                    <Table>
                      <TableHeader className="bg-slate-50 sticky top-0">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">Reason Category</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Count</TableHead>
                          <TableHead className="text-xs font-semibold text-right">% of Ended</TableHead>
                          <TableHead className="text-xs font-semibold">Sample Notes</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {endReasonsBreakdown.map(item => {
                          const isSelected = appliedFilters.endReasonCategory === item.category;
                          return (
                            <TableRow
                              key={item.category}
                              onClick={() => handleQuickReasonFilter(item.category)}
                              className={`cursor-pointer hover:bg-slate-50 ${isSelected ? 'bg-rose-50/70' : ''}`}
                            >
                              <TableCell className="text-xs font-semibold text-slate-800">{item.category}</TableCell>
                              <TableCell className="text-xs text-right font-bold text-rose-700">{item.count}</TableCell>
                              <TableCell className="text-xs text-right text-slate-600">{item.percentage}%</TableCell>
                              <TableCell className="text-xs text-slate-500 max-w-[220px] truncate">
                                {item.samples[0] || '—'}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </>
              ) : (
                <div className="h-[260px] flex items-center justify-center text-sm text-slate-500 italic">
                  No ended or stopped LocalMile trials match the current filters.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Detailed Lead-Level Table */}
        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-semibold text-slate-900">
                  Trial Lead & Outcome Details ({sortedRecords.length})
                </CardTitle>
                <CardDescription>
                  Complete breakdown of leads interested in or trialing LocalMile Free Trial, including source, trial activity, and end reasons.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50 border-y">
                  <TableRow>
                    <TableHead
                      onClick={() => handleSort('companyName')}
                      className="cursor-pointer text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Company <ArrowUpDown className="h-3 w-3" />
                      </span>
                    </TableHead>
                    <TableHead
                      onClick={() => handleSort('sourceChannel')}
                      className="cursor-pointer text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Source <ArrowUpDown className="h-3 w-3" />
                      </span>
                    </TableHead>
                    <TableHead
                      onClick={() => handleSort('currentStage')}
                      className="cursor-pointer text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Trial Stage <ArrowUpDown className="h-3 w-3" />
                      </span>
                    </TableHead>
                    <TableHead
                      onClick={() => handleSort('jobCount')}
                      className="cursor-pointer text-xs font-semibold text-slate-700 text-right whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Jobs <ArrowUpDown className="h-3 w-3" />
                      </span>
                    </TableHead>
                    <TableHead
                      onClick={() => handleSort('franchisee')}
                      className="cursor-pointer text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Franchisee <ArrowUpDown className="h-3 w-3" />
                      </span>
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 whitespace-nowrap">Assignee</TableHead>
                    <TableHead
                      onClick={() => handleSort('dateLeadEntered')}
                      className="cursor-pointer text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Entered <ArrowUpDown className="h-3 w-3" />
                      </span>
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 whitespace-nowrap">Started</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 whitespace-nowrap">Ended / Signed</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 min-w-[220px]">Why It Ended</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedRecords.length > 0 ? (
                    paginatedRecords.map(r => {
                      const profileHref = r.isCompanyDoc || r.isSignedUp ? `/companies/${r.id}` : `/leads/${r.id}`;
                      return (
                        <TableRow key={r.id} className="hover:bg-slate-50/70">
                          <TableCell className="font-medium text-xs">
                            <Link
                              href={profileHref}
                              className="text-[#095c7b] hover:underline inline-flex items-center gap-1 font-semibold"
                            >
                              {r.companyName}
                              <ExternalLink className="h-3 w-3 opacity-60 print:hidden" />
                            </Link>
                            <div className="text-[11px] text-slate-400">{r.status}</div>
                          </TableCell>
                          <TableCell className="text-xs">
                            <Badge
                              variant="outline"
                              className={
                                r.sourceChannel === 'Website'
                                  ? 'bg-sky-50 text-sky-700 border-sky-200'
                                  : r.sourceChannel === 'Outbound'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                              }
                            >
                              {r.sourceChannel}
                            </Badge>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[160px]" title={r.sourceDetail}>
                              {r.sourceDetail}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            <Badge
                              variant="outline"
                              className={
                                r.currentStage === 'Signed Up'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : r.currentStage === 'Active Trial'
                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                    : r.currentStage === 'Ended / Stopped'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                              }
                            >
                              {r.currentStage}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-right font-mono">{r.jobCount}</TableCell>
                          <TableCell className="text-xs text-slate-700">{r.franchisee}</TableCell>
                          <TableCell className="text-xs text-slate-600">{r.assignee}</TableCell>
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {formatDateDisplay(r.dateLeadEntered)}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {formatDateDisplay(r.trialStartedAt)}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                            {r.isSignedUp
                              ? formatDateDisplay(r.signedUpAt)
                              : r.hasEnded
                                ? formatDateDisplay(r.trialEndedAt)
                                : '—'}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 max-w-[280px]">
                            {r.hasEnded ? (
                              <div>
                                <span className="font-semibold text-rose-700">{r.endReasonCategory}</span>
                                {r.endReason && r.endReason !== 'No reason logged' && (
                                  <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5" title={r.endReason}>
                                    {r.endReason}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  ) : (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-12 text-sm text-slate-500 italic">
                        No LocalMile Free Trial records match the selected filters.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t bg-slate-50/50 print:hidden">
                <div className="text-xs text-slate-500">
                  Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, sortedRecords.length)} of{' '}
                  {sortedRecords.length}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="h-8 text-xs"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                    Previous
                  </Button>
                  <span className="text-xs font-medium text-slate-700">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="h-8 text-xs"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
