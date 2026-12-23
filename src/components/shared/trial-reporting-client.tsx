'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { getAllFranchisees } from '@/services/firebase';
import type { Franchisee } from '@/lib/types';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { AnimatedMetric } from '@/components/ui/animated-number';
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
  FileDown,
  FileSpreadsheet,
  Timer,
  FileCheck2,
  Package,
  AlertTriangle,
} from 'lucide-react';
import { format, parseISO, isValid } from 'date-fns';
import type { TrialReportRecord, AccessOriginType } from '@/lib/reporting/trial-reporting-utils';

export interface TrialReportingClientProps {
  productName: 'LocalMile' | 'ShipMate';
  apiEndpoint: string;
  reportTitle: string;
  reportDescription: string;
  csvFilePrefix: string;
  jobColumnLabel?: string;
}

type SortField = 'companyName' | 'status' | 'sourceChannel' | 'currentStage' | 'franchisee' | 'dateLeadEntered' | 'jobCount';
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

function formatDateCsv(iso: string | null): string {
  if (!iso) return '';
  try {
    const d = parseISO(iso);
    if (!isValid(d)) return '';
    return format(d, 'yyyy-MM-dd');
  } catch {
    return '';
  }
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes('"') || s.includes(',') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function TrialReportingClient({
  productName,
  apiEndpoint,
  reportTitle,
  reportDescription,
  csvFilePrefix,
  jobColumnLabel = 'Jobs',
}: TrialReportingClientProps) {
  const { toast } = useToast();
  const exportAccess = useExportAccess('sales_leads_reporting', reportTitle);

  const [records, setRecords] = useState<TrialReportRecord[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [sortField, setSortField] = useState<SortField>('dateLeadEntered');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [originTab, setOriginTab] = useState<'all' | AccessOriginType>('all');
  const [showAllOrigins, setShowAllOrigins] = useState(false);
  const [showAllQuoteUsers, setShowAllQuoteUsers] = useState(false);
  const [tableDrilldown, setTableDrilldown] = useState<{
    id: string;
    label: string;
    predicate: (r: TrialReportRecord) => boolean;
  } | null>(null);
  const metricsPdfRef = useRef<HTMLDivElement>(null);
  const mainTableRef = useRef<HTMLDivElement>(null);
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
    accessPath: 'Free Trial' as 'all' | 'Free Trial' | 'Direct / Post-Sign Access',
    sourceChannel: 'all' as 'all' | 'Website' | 'Outbound' | 'Other',
    stage: 'all' as 'all' | 'Interested (Not Started)' | 'Active Trial' | 'Ended / Stopped' | 'Signed Up' | 'started_any',
    endReasonCategory: 'all',
    franchisee: 'all',
    assignee: 'all',
    dateField: 'dateLeadEntered' as 'dateLeadEntered' | 'trialStartedAt' | 'trialEndedAt' | 'signedUpAt',
    dateFrom: '',
    dateTo: '',
  });

  const fetchData = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      try {
        const res = await fetch(`${apiEndpoint}${forceRefresh ? '?refresh=true' : ''}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Failed to load ${productName} trial report`);
        }
        const data = await res.json();
        setRecords(data.records || []);
        setGeneratedAt(data.generatedAt || new Date().toISOString());
      } catch (error: any) {
        toast({
          variant: 'destructive',
          title: 'Error loading report',
          description: error.message || `Could not fetch ${productName} Free Trial data.`,
        });
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [apiEndpoint, productName, toast]
  );

  useEffect(() => {
    fetchData(false);
    getAllFranchisees().then(setFranchisees).catch(console.error);
  }, [fetchData]);

  // Hydrate filters from URL query params when opened from an exported PDF/Excel link
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.search) return;
    const params = new URLSearchParams(window.location.search);
    const nextFilters = { ...draftFilters };
    let hasParam = false;

    const ap = params.get('accessPath');
    if (ap === 'all' || ap === 'Free Trial' || ap === 'Direct / Post-Sign Access') {
      nextFilters.accessPath = ap;
      hasParam = true;
    }
    const sc = params.get('sourceChannel');
    if (sc === 'all' || sc === 'Website' || sc === 'Outbound' || sc === 'Other') {
      nextFilters.sourceChannel = sc;
      hasParam = true;
    }
    const st = params.get('stage');
    if (
      st === 'all' ||
      st === 'Interested (Not Started)' ||
      st === 'Active Trial' ||
      st === 'Ended / Stopped' ||
      st === 'Signed Up' ||
      st === 'started_any'
    ) {
      nextFilters.stage = st;
      hasParam = true;
    }
    const er = params.get('endReasonCategory');
    if (er) {
      nextFilters.endReasonCategory = er;
      hasParam = true;
    }
    const fr = params.get('franchisee');
    if (fr) {
      nextFilters.franchisee = fr;
      hasParam = true;
    }
    const as = params.get('assignee');
    if (as) {
      nextFilters.assignee = as;
      hasParam = true;
    }
    const df = params.get('dateField');
    if (df === 'dateLeadEntered' || df === 'trialStartedAt' || df === 'trialEndedAt' || df === 'signedUpAt') {
      nextFilters.dateField = df;
      hasParam = true;
    }
    const dFrom = params.get('dateFrom');
    if (dFrom !== null) {
      nextFilters.dateFrom = dFrom;
      hasParam = true;
    }
    const dTo = params.get('dateTo');
    if (dTo !== null) {
      nextFilters.dateTo = dTo;
      hasParam = true;
    }
    const sq = params.get('searchQuery');
    if (sq !== null) {
      nextFilters.searchQuery = sq;
      hasParam = true;
    }

    if (hasParam) {
      (Object.keys(nextFilters) as Array<keyof typeof nextFilters>).forEach(k => {
        updateDraftFilter(k, nextFilters[k]);
      });
      applyFilters(nextFilters);
    }
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buildShareableReportUrl = useCallback(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams();
    if (appliedFilters.accessPath !== 'Free Trial') params.set('accessPath', appliedFilters.accessPath);
    if (appliedFilters.sourceChannel !== 'all') params.set('sourceChannel', appliedFilters.sourceChannel);
    if (appliedFilters.stage !== 'all') params.set('stage', appliedFilters.stage);
    if (appliedFilters.endReasonCategory !== 'all') params.set('endReasonCategory', appliedFilters.endReasonCategory);
    if (appliedFilters.franchisee !== 'all') params.set('franchisee', appliedFilters.franchisee);
    if (appliedFilters.assignee !== 'all') params.set('assignee', appliedFilters.assignee);
    if (appliedFilters.dateField !== 'dateLeadEntered') params.set('dateField', appliedFilters.dateField);
    if (appliedFilters.dateFrom) params.set('dateFrom', appliedFilters.dateFrom);
    if (appliedFilters.dateTo) params.set('dateTo', appliedFilters.dateTo);
    if (appliedFilters.searchQuery) params.set('searchQuery', appliedFilters.searchQuery);
    const qs = params.toString();
    return `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ''}`;
  }, [appliedFilters]);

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

  const assigneeOptions = useMemo(() => {
    const names = new Set<string>();
    records.forEach(r => {
      if (r.assignee && r.assignee !== 'Unassigned') names.add(r.assignee);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [records]);

  const endReasonCategoryOptions = useMemo(() => {
    const cats = new Set<string>();
    records.forEach(r => {
      if (r.endReasonCategory) cats.add(r.endReasonCategory);
    });
    return Array.from(cats).sort((a, b) => a.localeCompare(b));
  }, [records]);

  const baseFilteredRecords = useMemo(() => {
    const { searchQuery, accessPath, sourceChannel, franchisee, assignee, dateField, dateFrom, dateTo } = appliedFilters;

    const q = searchQuery.trim().toLowerCase();
    const fromDate = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
    const toDate = dateTo ? new Date(`${dateTo}T23:59:59.999`) : null;

    return records.filter(r => {
      if (accessPath !== 'all' && r.accessPath !== accessPath) return false;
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

  const mainTableRecords = useMemo(() => {
    if (!tableDrilldown) return tableRecords;
    return tableRecords.filter(tableDrilldown.predicate);
  }, [tableRecords, tableDrilldown]);

  const sortedRecords = useMemo(() => {
    return [...mainTableRecords].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'companyName') cmp = a.companyName.localeCompare(b.companyName);
      else if (sortField === 'status') cmp = a.status.localeCompare(b.status);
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
  }, [mainTableRecords, sortField, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(sortedRecords.length / pageSize));
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedRecords.slice(start, start + pageSize);
  }, [sortedRecords, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [appliedFilters, sortField, sortOrder, tableDrilldown]);

  useEffect(() => {
    setTableDrilldown(null);
  }, [appliedFilters]);

  const handleTableDrilldown = useCallback(
    (id: string, label: string, predicate: (r: TrialReportRecord) => boolean) => {
      setTableDrilldown(prev => {
        if (prev?.id === id) return null;
        return { id, label, predicate };
      });
      setTimeout(() => {
        mainTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    },
    []
  );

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

  const channelComparison = useMemo(() => {
    const channels: Array<'Website' | 'Outbound' | 'Other'> = ['Website', 'Outbound', 'Other'];
    return channels.map(ch => {
      const subset = tableRecords.filter(r => r.sourceChannel === ch);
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
  }, [tableRecords]);

  const endReasonsBreakdown = useMemo(() => {
    const endedLeads = tableRecords.filter(r => r.hasEnded);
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
  }, [tableRecords]);

  // Velocity & Activation KPIs
  const velocityMetrics = useMemo(() => {
    const tncCount = tableRecords.filter(r => r.tncAccepted).length;
    const tncRate = tableRecords.length > 0 ? ((tncCount / tableRecords.length) * 100).toFixed(1) : '0.0';

    const firstJobDays = tableRecords
      .map(r => r.daysToFirstJob)
      .filter((d): d is number => d !== null);
    const avgDaysToFirstJob =
      firstJobDays.length > 0 ? (firstJobDays.reduce((a, b) => a + b, 0) / firstJobDays.length).toFixed(1) : '—';

    const signUpDays = tableRecords
      .map(r => r.daysToSignUp)
      .filter((d): d is number => d !== null);
    const avgDaysToSignUp =
      signUpDays.length > 0 ? (signUpDays.reduce((a, b) => a + b, 0) / signUpDays.length).toFixed(1) : '—';

    const stalledOver7Days = tableRecords.filter(
      r => r.currentStage === 'Interested (Not Started)' && (r.daysSinceEntered ?? 0) >= 7
    ).length;

    return {
      tncCount,
      tncRate,
      avgDaysToFirstJob,
      avgDaysToSignUp,
      stalledOver7Days,
    };
  }, [tableRecords]);

  // Onboarding & Inter-Job Cadence Metrics
  const cadenceMetrics = useMemo(() => {
    const calcStats = (vals: number[]) => {
      if (vals.length === 0) return { avg: '—', median: '—', count: 0 };
      const avg = (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1);
      const sorted = [...vals].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const medianVal = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      return { avg, median: medianVal.toFixed(1), count: vals.length };
    };

    const accessToTnc = calcStats(
      tableRecords.map(r => r.daysAccessToTnc).filter((d): d is number => d !== null)
    );
    const accessToFirstJob = calcStats(
      tableRecords.map(r => r.daysAccessToFirstJob).filter((d): d is number => d !== null)
    );
    const betweenJobs = calcStats(
      tableRecords.map(r => r.avgDaysBetweenJobs).filter((d): d is number => d !== null)
    );
    const job1ToJob2 = calcStats(
      tableRecords.map(r => r.daysJob1ToJob2).filter((d): d is number => d !== null)
    );
    const job2ToJob3 = calcStats(
      tableRecords.map(r => r.daysJob2ToJob3).filter((d): d is number => d !== null)
    );
    const lastJobToSignUp = calcStats(
      tableRecords
        .filter(r => r.isSignedUp)
        .map(r => r.daysLastJobToOutcome)
        .filter((d): d is number => d !== null)
    );
    const lastJobToEnd = calcStats(
      tableRecords
        .filter(r => r.hasEnded)
        .map(r => r.daysLastJobToOutcome)
        .filter((d): d is number => d !== null)
    );

    return {
      accessToTnc,
      accessToFirstJob,
      betweenJobs,
      job1ToJob2,
      job2ToJob3,
      lastJobToSignUp,
      lastJobToEnd,
    };
  }, [tableRecords]);

  // Activation Speed Distribution (Access Granted -> 1st Job)
  const activationSpeedBuckets = useMemo(() => {
    const buckets = [
      { label: '≤ 24 Hours', count: 0 },
      { label: '1–3 Days', count: 0 },
      { label: '4–7 Days', count: 0 },
      { label: '8–14 Days', count: 0 },
      { label: '15+ Days', count: 0 },
    ];
    for (const r of tableRecords) {
      const d = r.daysAccessToFirstJob;
      if (d === null) continue;
      if (d <= 1) buckets[0].count += 1;
      else if (d <= 3) buckets[1].count += 1;
      else if (d <= 7) buckets[2].count += 1;
      else if (d <= 14) buckets[3].count += 1;
      else buckets[4].count += 1;
    }
    return buckets;
  }, [tableRecords]);

  // Post-Trial Commercial Funnel & Nudge Effectiveness
  const postTrialFunnelAndNudges = useMemo(() => {
    const started = tableRecords.filter(r => r.hasStarted);
    const quoteSent = tableRecords.filter(r => r.quoteSent).length;
    const scfAccepted = tableRecords.filter(r => r.scfAccepted).length;
    const signedUp = tableRecords.filter(r => r.isSignedUp).length;

    const nudge0List = tableRecords.filter(r => r.nudgeCount === 0);
    const nudge1PlusList = tableRecords.filter(r => r.nudgeCount > 0);

    const summarizeNudge = (list: TrialReportRecord[]) => {
      const total = list.length;
      const st = list.filter(r => r.hasStarted).length;
      const su = list.filter(r => r.isSignedUp).length;
      return {
        total,
        started: st,
        signedUp: su,
        startRate: total > 0 ? ((st / total) * 100).toFixed(1) : '0.0',
        signUpRate: total > 0 ? ((su / total) * 100).toFixed(1) : '0.0',
      };
    };

    return {
      funnelData: [
        { stage: 'Filtered Leads', count: tableRecords.length },
        { stage: 'Started Trial', count: started.length },
        { stage: 'Quote Sent', count: quoteSent },
        { stage: 'SCF Accepted', count: scfAccepted },
        { stage: 'Signed Up', count: signedUp },
      ],
      nudge0: summarizeNudge(nudge0List),
      nudge1Plus: summarizeNudge(nudge1PlusList),
    };
  }, [tableRecords]);

  // Top 10 Franchisees Performance
  const franchiseePerformance = useMemo(() => {
    const map = new Map<
      string,
      {
        franchisee: string;
        interested: number;
        zeroJob: number;
        started: number;
        ended: number;
        signedUp: number;
        firstJobDays: number[];
      }
    >();
    for (const r of tableRecords) {
      const key = r.franchisee || 'Unassigned';
      const entry = map.get(key) || {
        franchisee: key,
        interested: 0,
        zeroJob: 0,
        started: 0,
        ended: 0,
        signedUp: 0,
        firstJobDays: [],
      };
      entry.interested += 1;
      if (!r.hasStarted && !r.hasEnded && !r.isSignedUp && r.jobCount === 0) entry.zeroJob += 1;
      if (r.hasStarted) entry.started += 1;
      if (r.hasEnded) entry.ended += 1;
      if (r.isSignedUp) entry.signedUp += 1;
      if (r.daysAccessToFirstJob !== null) entry.firstJobDays.push(r.daysAccessToFirstJob);
      map.set(key, entry);
    }
    return Array.from(map.values())
      .sort((a, b) => b.interested - a.interested)
      .slice(0, 10)
      .map(row => ({
        franchisee: row.franchisee,
        interested: row.interested,
        zeroJob: row.zeroJob,
        started: row.started,
        ended: row.ended,
        signedUp: row.signedUp,
        avgDaysTo1stJob:
          row.firstJobDays.length > 0
            ? `${(row.firstJobDays.reduce((a, b) => a + b, 0) / row.firstJobDays.length).toFixed(1)}d`
            : '—',
        signUpRate: row.interested > 0 ? ((row.signedUp / row.interested) * 100).toFixed(1) : '0.0',
      }));
  }, [tableRecords]);

  // Access Granted / Interested with 0 Jobs Created Report
  const zeroJobReport = useMemo(() => {
    const zeroJobLeads = tableRecords.filter(
      r => !r.hasStarted && !r.hasEnded && !r.isSignedUp && r.jobCount === 0
    );
    const total = zeroJobLeads.length;
    const website = zeroJobLeads.filter(r => r.sourceChannel === 'Website').length;
    const outbound = zeroJobLeads.filter(r => r.sourceChannel === 'Outbound').length;
    const other = zeroJobLeads.filter(r => r.sourceChannel === 'Other').length;
    const tncAccepted = zeroJobLeads.filter(r => r.tncAccepted).length;
    const tncPending = total - tncAccepted;

    const agingBuckets = [
      { bucket: '0–3 Days', count: 0 },
      { bucket: '4–7 Days', count: 0 },
      { bucket: '8–14 Days', count: 0 },
      { bucket: '15+ Days (Stalled)', count: 0 },
    ];
    for (const r of zeroJobLeads) {
      const d = r.daysSinceEntered ?? 0;
      if (d <= 3) agingBuckets[0].count += 1;
      else if (d <= 7) agingBuckets[1].count += 1;
      else if (d <= 14) agingBuckets[2].count += 1;
      else agingBuckets[3].count += 1;
    }

    const byAssigneeMap = new Map<string, number>();
    for (const r of zeroJobLeads) {
      const a = r.assignee || 'Unassigned';
      byAssigneeMap.set(a, (byAssigneeMap.get(a) || 0) + 1);
    }
    const topAssignees = Array.from(byAssigneeMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      total,
      website,
      outbound,
      other,
      tncAccepted,
      tncPending,
      agingBuckets,
      topAssignees,
    };
  }, [tableRecords]);

  // Monthly Cohort Trend (Interested vs Started vs Signed Up)
  const monthlyTrend = useMemo(() => {
    const map = new Map<string, { monthKey: string; label: string; interested: number; started: number; signedUp: number; ended: number }>();
    for (const r of tableRecords) {
      if (!r.dateLeadEntered) continue;
      const d = parseISO(r.dateLeadEntered);
      if (!isValid(d)) continue;
      const monthKey = format(d, 'yyyy-MM');
      const label = format(d, 'MMM yy');
      const entry = map.get(monthKey) || { monthKey, label, interested: 0, started: 0, signedUp: 0, ended: 0 };
      entry.interested += 1;
      if (r.hasStarted) entry.started += 1;
      if (r.isSignedUp) entry.signedUp += 1;
      if (r.hasEnded) entry.ended += 1;
      map.set(monthKey, entry);
    }
    return Array.from(map.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .slice(-12);
  }, [tableRecords]);

  // Jobs Used vs Sign-Up Conversion Rate
  const jobsUsedConversion = useMemo(() => {
    const buckets = [
      { label: '0 Jobs', total: 0, signedUp: 0 },
      { label: '1 Job', total: 0, signedUp: 0 },
      { label: '2–3 Jobs', total: 0, signedUp: 0 },
      { label: '4–5 Jobs', total: 0, signedUp: 0 },
      { label: '6+ Jobs', total: 0, signedUp: 0 },
    ];
    for (const r of tableRecords) {
      const j = r.jobCount || 0;
      const idx = j === 0 ? 0 : j === 1 ? 1 : j <= 3 ? 2 : j <= 5 ? 3 : 4;
      buckets[idx].total += 1;
      if (r.isSignedUp) buckets[idx].signedUp += 1;
    }
    return buckets.map(b => ({
      ...b,
      conversionRate: b.total > 0 ? Number(((b.signedUp / b.total) * 100).toFixed(1)) : 0,
    }));
  }, [tableRecords]);

  // Trial Access Origin Breakdown (Website vs Outbound Team Member vs Account Manager)
  const trialAccessOriginStats = useMemo(() => {
    const channelTotals: Record<
      AccessOriginType,
      { type: AccessOriginType; total: number; started: number; quoted: number; signedUp: number }
    > = {
      Website: { type: 'Website', total: 0, started: 0, quoted: 0, signedUp: 0 },
      'Outbound Team': { type: 'Outbound Team', total: 0, started: 0, quoted: 0, signedUp: 0 },
      'Account Manager': { type: 'Account Manager', total: 0, started: 0, quoted: 0, signedUp: 0 },
      Other: { type: 'Other', total: 0, started: 0, quoted: 0, signedUp: 0 },
    };

    const memberMap = new Map<
      string,
      {
        key: string;
        accessOriginType: AccessOriginType;
        accessOriginMember: string;
        total: number;
        started: number;
        quoted: number;
        signedUp: number;
      }
    >();

    for (const r of tableRecords) {
      const originType: AccessOriginType = r.accessOriginType || 'Other';
      const originMember = r.accessOriginMember || 'Unassigned';

      const ch = channelTotals[originType];
      ch.total += 1;
      if (r.hasStarted) ch.started += 1;
      if (r.quoteSent) ch.quoted += 1;
      if (r.isSignedUp) ch.signedUp += 1;

      const key = `${originType}::${originMember}`;
      const entry = memberMap.get(key) || {
        key,
        accessOriginType: originType,
        accessOriginMember: originMember,
        total: 0,
        started: 0,
        quoted: 0,
        signedUp: 0,
      };
      entry.total += 1;
      if (r.hasStarted) entry.started += 1;
      if (r.quoteSent) entry.quoted += 1;
      if (r.isSignedUp) entry.signedUp += 1;
      memberMap.set(key, entry);
    }

    const totalLeads = tableRecords.length;
    const summaryByType = (Object.values(channelTotals) as Array<typeof channelTotals[AccessOriginType]>).map(ch => ({
      ...ch,
      sharePct: totalLeads > 0 ? ((ch.total / totalLeads) * 100).toFixed(1) : '0.0',
      quoteRate: ch.total > 0 ? ((ch.quoted / ch.total) * 100).toFixed(1) : '0.0',
      signUpRate: ch.total > 0 ? ((ch.signedUp / ch.total) * 100).toFixed(1) : '0.0',
    }));

    const rows = Array.from(memberMap.values())
      .sort((a, b) => b.total - a.total || b.signedUp - a.signedUp || a.accessOriginMember.localeCompare(b.accessOriginMember))
      .map(row => ({
        ...row,
        quoteRate: row.total > 0 ? ((row.quoted / row.total) * 100).toFixed(1) : '0.0',
        signUpRate: row.total > 0 ? ((row.signedUp / row.total) * 100).toFixed(1) : '0.0',
      }));

    return { totalLeads, summaryByType, rows };
  }, [tableRecords]);

  // Quote & Sign-Up Attribution by User (from filtered trial access leads)
  const quoteAndSignUpAttribution = useMemo(() => {
    const totalAccess = tableRecords.length;
    let quotedCount = 0;
    let signedUpCount = 0;
    let quotedAndSignedCount = 0;

    const userMap = new Map<
      string,
      {
        user: string;
        quotesSent: number;
        signedUp: number;
        websiteOrigin: number;
        outboundOrigin: number;
        amOrigin: number;
        touchedIds: Set<string>;
      }
    >();

    const ensureUser = (name: string) => {
      const existing = userMap.get(name);
      if (existing) return existing;
      const created = {
        user: name,
        quotesSent: 0,
        signedUp: 0,
        websiteOrigin: 0,
        outboundOrigin: 0,
        amOrigin: 0,
        touchedIds: new Set<string>(),
      };
      userMap.set(name, created);
      return created;
    };

    const addOriginTouch = (entry: ReturnType<typeof ensureUser>, r: TrialReportRecord) => {
      if (entry.touchedIds.has(r.id)) return;
      entry.touchedIds.add(r.id);
      if (r.accessOriginType === 'Website') entry.websiteOrigin += 1;
      else if (r.accessOriginType === 'Outbound Team') entry.outboundOrigin += 1;
      else if (r.accessOriginType === 'Account Manager') entry.amOrigin += 1;
    };

    for (const r of tableRecords) {
      if (r.quoteSent) quotedCount += 1;
      if (r.isSignedUp) signedUpCount += 1;
      if (r.quoteSent && r.isSignedUp) quotedAndSignedCount += 1;

      if (r.quoteSent) {
        const qUser = r.quoteSentBy || 'Unknown User';
        const entry = ensureUser(qUser);
        entry.quotesSent += 1;
        addOriginTouch(entry, r);
      }

      if (r.isSignedUp) {
        const sUser = r.signedUpBy || 'Unknown User';
        const entry = ensureUser(sUser);
        entry.signedUp += 1;
        addOriginTouch(entry, r);
      }
    }

    const users = Array.from(userMap.values())
      .sort((a, b) => b.signedUp - a.signedUp || b.quotesSent - a.quotesSent || a.user.localeCompare(b.user))
      .map(u => ({
        user: u.user,
        quotesSent: u.quotesSent,
        signedUp: u.signedUp,
        websiteOrigin: u.websiteOrigin,
        outboundOrigin: u.outboundOrigin,
        amOrigin: u.amOrigin,
        quoteToSignRate: u.quotesSent > 0 ? `${((u.signedUp / u.quotesSent) * 100).toFixed(1)}%` : '—',
      }));

    return {
      totalAccess,
      quotedCount,
      signedUpCount,
      quotedAndSignedCount,
      quoteRate: totalAccess > 0 ? ((quotedCount / totalAccess) * 100).toFixed(1) : '0.0',
      signUpRate: totalAccess > 0 ? ((signedUpCount / totalAccess) * 100).toFixed(1) : '0.0',
      quoteToSignRate: quotedCount > 0 ? ((quotedAndSignedCount / quotedCount) * 100).toFixed(1) : '0.0',
      users,
    };
  }, [tableRecords]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const handleQuickStageFilter = (stageVal: typeof draftFilters.stage) => {
    const nextStage =
      stageVal !== 'all' && appliedFilters.stage === stageVal ? ('all' as typeof draftFilters.stage) : stageVal;
    const next = { ...draftFilters, stage: nextStage };
    updateDraftFilter('stage', nextStage);
    applyFilters(next);
  };

  const handleQuickReasonFilter = (category: string) => {
    const next = {
      ...draftFilters,
      stage: 'Ended / Stopped' as typeof draftFilters.stage,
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

    const summary = `${productName.toUpperCase()} FREE TRIAL - MANAGEMENT REPORT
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
    const grant = exportAccess.getApprovedGrant(`${reportTitle} CSV`);
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(`${reportTitle} CSV`, `${sortedRecords.length} records`);
      return;
    }

    const headers = [
      'Company Name',
      'ProspectPlus ID',
      'Access Path',
      'Access Origin',
      'Access Origin Member',
      'Source Channel',
      'Source Detail',
      'Current Stage',
      'Lead Status',
      'Has Started Trial',
      'Quote Sent',
      'Quote Sent By',
      'Has Ended',
      'Is Signed Up',
      'Signed Up By',
      jobColumnLabel,
      'Trials Remaining',
      'Franchisee',
      'Assignee',
      'Date Entered',
      'Trial Started At',
      'Trial Ended At',
      'Signed Up At',
      'Access to 1st Job (Days)',
      'Avg Days Between Jobs',
      '1st to 2nd Job (Days)',
      'Nudge Count',
      'End Reason Category',
      'End Reason Details',
      'City',
      'State',
    ];

    const rows = sortedRecords.map(r => [
      r.companyName,
      r.prospectPlusId,
      r.accessPath,
      r.accessOriginType,
      r.accessOriginMember,
      r.sourceChannel,
      r.sourceDetail,
      r.currentStage,
      r.status,
      r.hasStarted ? 'Yes' : 'No',
      r.quoteSent ? 'Yes' : 'No',
      r.quoteSentBy,
      r.hasEnded ? 'Yes' : 'No',
      r.isSignedUp ? 'Yes' : 'No',
      r.signedUpBy,
      r.jobCount,
      r.trialsRemaining ?? '',
      r.franchisee,
      r.assignee,
      formatDateCsv(r.dateLeadEntered),
      formatDateCsv(r.trialStartedAt),
      formatDateCsv(r.trialEndedAt),
      formatDateCsv(r.signedUpAt),
      r.daysAccessToFirstJob ?? '',
      r.avgDaysBetweenJobs ?? '',
      r.daysJob1ToJob2 ?? '',
      r.nudgeCount,
      r.endReasonCategory,
      r.endReason,
      r.city,
      r.state,
    ]);

    const csvContent = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map(row => row.map(escapeCsvCell).join(',')),
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${csvFilePrefix}-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);

    toast({
      title: 'CSV Exported',
      description: `Exported ${sortedRecords.length} ${productName} Free Trial records.`,
    });
  };

  const handleExportMetricsPdf = async () => {
    if (!metricsPdfRef.current) return;
    setIsExportingPdf(true);
    try {
      const { jsPDF } = await import('jspdf');
      const html2canvas = (await import('html2canvas-pro')).default;

      // Collect atomic sections so no chart, KPI row, or table is ever sliced across page breaks
      const rawChildren = Array.from(metricsPdfRef.current.children) as HTMLElement[];
      const sections: HTMLElement[] = [];
      for (const child of rawChildren) {
        if (child.dataset.pdfSplit === 'true') {
          sections.push(...(Array.from(child.children) as HTMLElement[]));
        } else {
          sections.push(child);
        }
      }

      const captures: Array<{ canvas: HTMLCanvasElement; widthMm: number; heightMm: number }> = [];
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth(); // 297mm
      const pageHeight = pdf.internal.pageSize.getHeight(); // 210mm
      const marginX = 12;
      const headerHeight = 20;
      const footerHeight = 9;
      const topContentY = headerHeight + 4;
      const maxContentY = pageHeight - footerHeight - 4;
      const usableWidth = pageWidth - marginX * 2;
      const maxSectionHeightMm = maxContentY - topContentY;

      for (const section of sections) {
        if (section.offsetHeight === 0 || section.offsetWidth === 0) continue;
        const canvas = await html2canvas(section, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          ignoreElements: el =>
            el instanceof HTMLElement &&
            (el.classList.contains('print:hidden') || el.dataset.pdfIgnore === 'true'),
        });
        if (canvas.width === 0 || canvas.height === 0) continue;

        let widthMm = usableWidth;
        let heightMm = (canvas.height * widthMm) / canvas.width;
        if (heightMm > maxSectionHeightMm) {
          const scaleRatio = maxSectionHeightMm / heightMm;
          heightMm = maxSectionHeightMm;
          widthMm = widthMm * scaleRatio;
        }
        captures.push({ canvas, widthMm, heightMm });
      }

      // Pack sections into pages cleanly
      const pages: Array<Array<{ canvas: HTMLCanvasElement; widthMm: number; heightMm: number; yMm: number }>> = [];
      let currentPageItems: Array<{ canvas: HTMLCanvasElement; widthMm: number; heightMm: number; yMm: number }> = [];
      let cursorY = topContentY;
      const sectionGapMm = 4.5;

      for (const cap of captures) {
        if (currentPageItems.length > 0 && cursorY + cap.heightMm > maxContentY) {
          pages.push(currentPageItems);
          currentPageItems = [];
          cursorY = topContentY;
        }
        currentPageItems.push({ ...cap, yMm: cursorY });
        cursorY += cap.heightMm + sectionGapMm;
      }
      if (currentPageItems.length > 0) {
        pages.push(currentPageItems);
      }

      const dateLabel =
        appliedFilters.dateFrom || appliedFilters.dateTo
          ? `${appliedFilters.dateFrom || 'Start'} to ${appliedFilters.dateTo || 'Present'} (${appliedFilters.dateField})`
          : 'All Time';
      const sourceLabel = appliedFilters.sourceChannel === 'all' ? 'All Channels' : appliedFilters.sourceChannel;
      const accessLabel = appliedFilters.accessPath === 'all' ? 'All Access Paths' : appliedFilters.accessPath;
      const generatedLabel = format(new Date(), 'dd MMM yyyy, HH:mm');
      const totalPagesCount = Math.max(1, pages.length);
      const liveReportUrl = buildShareableReportUrl();

      const drawPageChrome = (pageNum: number) => {
        // Navy executive header bar
        pdf.setFillColor(9, 92, 123);
        pdf.rect(0, 0, pageWidth, headerHeight, 'F');

        pdf.setFontSize(13);
        pdf.setTextColor(255, 255, 255);
        const titleText = `${reportTitle} — Management Graphs & Metrics`;
        pdf.text(titleText, marginX, 8.5);
        if (liveReportUrl) {
          pdf.link(marginX, 3, pdf.getTextWidth(titleText) + 4, 7.5, { url: liveReportUrl });
        }

        // Clickable "Open Live Report" pill on top-right of header
        if (liveReportUrl) {
          const pillW = 38;
          const pillH = 6.5;
          const pillX = pageWidth - marginX - pillW;
          const pillY = 3.2;
          pdf.setFillColor(255, 255, 255);
          pdf.roundedRect(pillX, pillY, pillW, pillH, 1.5, 1.5, 'F');
          pdf.setFontSize(8);
          pdf.setTextColor(9, 92, 123);
          pdf.text('Open Live Report ->', pillX + pillW / 2, pillY + 4.4, { align: 'center' });
          pdf.link(pillX, pillY, pillW, pillH, { url: liveReportUrl });
        }

        pdf.setFontSize(8.5);
        pdf.setTextColor(220, 238, 244);
        pdf.text(
          `Range: ${dateLabel}   |   Access: ${accessLabel}   |   Source: ${sourceLabel}   |   Leads: ${tableRecords.length}`,
          marginX,
          15
        );

        pdf.text(`Generated ${generatedLabel}`, pageWidth - marginX, 15, { align: 'right' });

        // Footer divider & page numbers
        pdf.setDrawColor(226, 232, 240);
        pdf.line(marginX, pageHeight - footerHeight, pageWidth - marginX, pageHeight - footerHeight);
        pdf.setFontSize(8);
        pdf.setTextColor(100, 116, 139);
        const footerLeft = 'MailPlus Australia • Click header or "Open Live Report" to view interactive dashboard';
        pdf.text(footerLeft, marginX, pageHeight - 4);
        if (liveReportUrl) {
          pdf.link(marginX, pageHeight - 7.5, pdf.getTextWidth(footerLeft), 5, { url: liveReportUrl });
        }
        pdf.text(`Page ${pageNum} of ${totalPagesCount}`, pageWidth - marginX, pageHeight - 4, { align: 'right' });
      };

      pages.forEach((items, idx) => {
        if (idx > 0) pdf.addPage();
        drawPageChrome(idx + 1);
        for (const item of items) {
          const xMm = marginX + (usableWidth - item.widthMm) / 2;
          const imgData = item.canvas.toDataURL('image/png');
          pdf.addImage(imgData, 'PNG', xMm, item.yMm, item.widthMm, item.heightMm);
        }
      });

      pdf.save(`${csvFilePrefix}-management-report-${format(new Date(), 'yyyy-MM-dd')}.pdf`);
      toast({
        title: 'Management PDF Exported',
        description: `Saved ${totalPagesCount}-page formatted report ready to email to management.`,
      });
    } catch (error: any) {
      console.error('Failed to export PDF:', error);
      toast({
        variant: 'destructive',
        title: 'PDF Export Failed',
        description: error.message || 'Could not generate PDF.',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportMetricsExcel = async () => {
    const grant = exportAccess.getApprovedGrant(`${reportTitle} Excel`);
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(`${reportTitle} Excel`, `${sortedRecords.length} records`);
      return;
    }

    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const liveUrl = buildShareableReportUrl();
      const dateLabel =
        appliedFilters.dateFrom || appliedFilters.dateTo
          ? `${appliedFilters.dateFrom || 'Start'} to ${appliedFilters.dateTo || 'Present'} (${appliedFilters.dateField})`
          : 'All Time';

      const setColWidths = (ws: any, widths: number[]) => {
        ws['!cols'] = widths.map(wch => ({ wch }));
      };

      // 1. Executive Summary Sheet
      const summaryRows: any[][] = [
        [`${reportTitle} — Management Summary`],
        ['Generated At', format(new Date(), 'dd MMM yyyy HH:mm')],
        ['Date Range', dateLabel],
        ['Access Path Filter', appliedFilters.accessPath],
        ['Source Channel Filter', appliedFilters.sourceChannel],
        ['Live Interactive Report URL', liveUrl],
        [],
        ['EXECUTIVE KPIs', 'Value', 'Notes'],
        ['Total Interested / Trial Access', kpis.totalInterested, `Website: ${kpis.websiteCount} | Outbound: ${kpis.outboundCount} | Other: ${kpis.otherCount}`],
        ['Trials Started', kpis.started, `${kpis.startRate}% of interested`],
        ['Active in Trial', kpis.activeTrial, `${kpis.notStarted} interested not yet started`],
        ['Trials Ended / Stopped', kpis.ended, `${kpis.endedRate}% of interested`],
        ['Signed Up (Won)', kpis.signedUp, `${kpis.signUpFromInterestedRate}% of interested | ${kpis.signUpFromStartedRate}% of started`],
        [],
        ['VELOCITY & CADENCE', 'Value', 'Details'],
        ['T&C Accepted', `${velocityMetrics.tncCount} (${velocityMetrics.tncRate}%)`, ''],
        ['Avg Days to 1st Job', velocityMetrics.avgDaysToFirstJob === '—' ? '—' : `${velocityMetrics.avgDaysToFirstJob}d`, 'Lead entry to 1st job'],
        ['Avg Days to Sign Up', velocityMetrics.avgDaysToSignUp === '—' ? '—' : `${velocityMetrics.avgDaysToSignUp}d`, 'Trial start to signed up'],
        ['Stalled > 7 Days (0 Jobs)', velocityMetrics.stalledOver7Days, 'Interested / access granted with 0 jobs'],
        ['Access -> T&C Accepted (Avg / Median)', cadenceMetrics.accessToTnc.avg === '—' ? '—' : `${cadenceMetrics.accessToTnc.avg}d / ${cadenceMetrics.accessToTnc.median}d`, `n=${cadenceMetrics.accessToTnc.count}`],
        ['Access Granted -> 1st Job (Avg / Median)', cadenceMetrics.accessToFirstJob.avg === '—' ? '—' : `${cadenceMetrics.accessToFirstJob.avg}d / ${cadenceMetrics.accessToFirstJob.median}d`, `n=${cadenceMetrics.accessToFirstJob.count}`],
        ['Time Between Jobs (Avg / Median)', cadenceMetrics.betweenJobs.avg === '—' ? '—' : `${cadenceMetrics.betweenJobs.avg}d / ${cadenceMetrics.betweenJobs.median}d`, `n=${cadenceMetrics.betweenJobs.count}`],
      ];
      const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
      if (liveUrl && wsSummary['B6']) {
        wsSummary['B6'].l = { Target: liveUrl, Tooltip: 'Open Live Interactive Report' };
      }
      setColWidths(wsSummary, [38, 28, 52]);
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');

      // 2. Trial Access Origin Sheet
      const originRows: any[][] = [
        ['CHANNEL SUMMARY'],
        ['Origin Channel', 'Trial Access', 'Share %', 'Started', 'Quote Sent', 'Quote Rate %', 'Signed Up', 'Sign-Up Rate %'],
        ...trialAccessOriginStats.summaryByType.map(s => [
          s.type,
          s.total,
          Number(s.sharePct),
          s.started,
          s.quoted,
          Number(s.quoteRate),
          s.signedUp,
          Number(s.signUpRate),
        ]),
        [],
        ['TEAM MEMBER / ORIGIN BREAKDOWN'],
        ['Origin Channel', 'Team Member / Source', 'Trial Access', 'Started', 'Quote Sent', 'Quote Rate %', 'Signed Up', 'Sign-Up Rate %'],
        ...trialAccessOriginStats.rows.map(r => [
          r.accessOriginType,
          r.accessOriginMember,
          r.total,
          r.started,
          r.quoted,
          Number(r.quoteRate),
          r.signedUp,
          Number(r.signUpRate),
        ]),
      ];
      const wsOrigin = XLSX.utils.aoa_to_sheet(originRows);
      setColWidths(wsOrigin, [20, 30, 14, 12, 12, 14, 12, 14]);
      XLSX.utils.book_append_sheet(wb, wsOrigin, 'Trial Access Origin');

      // 3. Quote & Sign-Up Attribution Sheet
      const quoteUserRows: any[][] = [
        ['TRIAL TO QUOTE & SIGN-UP FUNNEL'],
        ['Trial Access Leads', quoteAndSignUpAttribution.totalAccess],
        ['Quotes Sent', quoteAndSignUpAttribution.quotedCount, `${quoteAndSignUpAttribution.quoteRate}% of trial access`],
        ['Signed Up (Won)', quoteAndSignUpAttribution.signedUpCount, `${quoteAndSignUpAttribution.signUpRate}% of trial access`],
        ['Quoted & Signed Up', quoteAndSignUpAttribution.quotedAndSignedCount, `${quoteAndSignUpAttribution.quoteToSignRate}% of quoted`],
        [],
        ['USER ATTRIBUTION'],
        ['User', 'Quotes Sent', 'Signed Up', 'Quote -> Sign-Up %', 'Website Origin', 'Outbound Origin', 'AM Origin'],
        ...quoteAndSignUpAttribution.users.map(u => [
          u.user,
          u.quotesSent,
          u.signedUp,
          u.quoteToSignRate,
          u.websiteOrigin,
          u.outboundOrigin,
          u.amOrigin,
        ]),
      ];
      const wsQuoteUsers = XLSX.utils.aoa_to_sheet(quoteUserRows);
      setColWidths(wsQuoteUsers, [28, 14, 14, 18, 16, 16, 14]);
      XLSX.utils.book_append_sheet(wb, wsQuoteUsers, 'Quote & Sign-Up Users');

      // 4. Channel & Funnel Charts Data Sheet
      const funnelSheetRows: any[][] = [
        ['SOURCE CHANNEL COMPARISON'],
        ['Channel', 'Interested', 'Not Started', 'Started', 'Active', 'Ended', 'Signed Up', 'Start %', 'Sign-Up %'],
        ...channelComparison.map(c => [
          c.channel,
          c.interested,
          c.notStarted,
          c.started,
          c.active,
          c.ended,
          c.signedUp,
          Number(c.startRate),
          Number(c.signUpRate),
        ]),
        [],
        ['POST-TRIAL COMMERCIAL FUNNEL'],
        ['Stage', 'Count'],
        ...postTrialFunnelAndNudges.funnelData.map(f => [f.stage, f.count]),
        [],
        ['TRIAL ENGAGEMENT VS SIGN-UP CONVERSION'],
        ['Jobs Bucket', 'Total Leads', 'Signed Up', 'Sign-Up Rate %'],
        ...jobsUsedConversion.map(b => [b.label, b.total, b.signedUp, b.conversionRate]),
        [],
        ['ACTIVATION SPEED (ACCESS -> 1ST JOB)'],
        ['Bucket', 'Count'],
        ...activationSpeedBuckets.map(b => [b.label, b.count]),
      ];
      const wsFunnel = XLSX.utils.aoa_to_sheet(funnelSheetRows);
      setColWidths(wsFunnel, [28, 14, 14, 12, 12, 12, 12, 12, 12]);
      XLSX.utils.book_append_sheet(wb, wsFunnel, 'Channel & Funnel');

      // 5. Monthly Cohort Trend Sheet
      const trendRows: any[][] = [
        ['Month', 'Month Key', 'Interested', 'Started', 'Ended', 'Signed Up'],
        ...monthlyTrend.map(m => [m.label, m.monthKey, m.interested, m.started, m.ended, m.signedUp]),
      ];
      const wsTrend = XLSX.utils.aoa_to_sheet(trendRows);
      setColWidths(wsTrend, [14, 14, 12, 12, 12, 12]);
      XLSX.utils.book_append_sheet(wb, wsTrend, 'Monthly Cohort Trend');

      // 6. End Reasons & Franchisees Sheet
      const reasonFranchiseeRows: any[][] = [
        ['WHY TRIALS ENDED'],
        ['Category', 'Count', 'Share %', 'Sample Notes'],
        ...endReasonsBreakdown.map(e => [e.category, e.count, Number(e.percentage), e.samples.join(' | ')]),
        [],
        ['TOP 10 FRANCHISEES'],
        ['Franchisee', 'Interested', '0-Job (Unactivated)', 'Started', 'Ended', 'Signed Up', 'Avg Days to 1st Job', 'Sign-Up %'],
        ...franchiseePerformance.map(f => [
          f.franchisee,
          f.interested,
          f.zeroJob,
          f.started,
          f.ended,
          f.signedUp,
          f.avgDaysTo1stJob,
          Number(f.signUpRate),
        ]),
      ];
      const wsReasons = XLSX.utils.aoa_to_sheet(reasonFranchiseeRows);
      setColWidths(wsReasons, [34, 12, 18, 50, 12, 12, 18, 12]);
      XLSX.utils.book_append_sheet(wb, wsReasons, 'End Reasons & Franchisees');

      // 7. Lead Details Sheet
      const leadHeaders = [
        'Company Name',
        'ProspectPlus ID',
        'Access Path',
        'Access Origin',
        'Access Origin Member',
        'Source Channel',
        'Source Detail',
        'Current Stage',
        'Lead Status',
        'Has Started Trial',
        'Quote Sent',
        'Quote Sent By',
        'Has Ended',
        'Is Signed Up',
        'Signed Up By',
        jobColumnLabel,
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
      const leadRows = sortedRecords.map(r => [
        r.companyName,
        r.prospectPlusId,
        r.accessPath,
        r.accessOriginType,
        r.accessOriginMember,
        r.sourceChannel,
        r.sourceDetail,
        r.currentStage,
        r.status,
        r.hasStarted ? 'Yes' : 'No',
        r.quoteSent ? 'Yes' : 'No',
        r.quoteSentBy,
        r.hasEnded ? 'Yes' : 'No',
        r.isSignedUp ? 'Yes' : 'No',
        r.signedUpBy,
        r.jobCount,
        r.trialsRemaining ?? '',
        r.franchisee,
        r.assignee,
        formatDateCsv(r.dateLeadEntered),
        formatDateCsv(r.trialStartedAt),
        formatDateCsv(r.trialEndedAt),
        formatDateCsv(r.signedUpAt),
        r.endReasonCategory,
        r.endReason,
        r.city,
        r.state,
      ]);
      const wsLeads = XLSX.utils.aoa_to_sheet([leadHeaders, ...leadRows]);
      setColWidths(wsLeads, [28, 16, 16, 18, 22, 14, 24, 20, 18, 14, 12, 22, 12, 12, 22, 10, 14, 22, 22, 14, 14, 14, 14, 24, 36, 16, 10]);
      XLSX.utils.book_append_sheet(wb, wsLeads, 'Lead Details');

      XLSX.writeFile(wb, `${csvFilePrefix}-management-metrics-${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
      toast({
        title: 'Excel Workbook Exported',
        description: `Saved multi-sheet Excel report (${sortedRecords.length} leads + chart data) for management.`,
      });
    } catch (error: any) {
      console.error('Failed to export Excel:', error);
      toast({
        variant: 'destructive',
        title: 'Excel Export Failed',
        description: error.message || 'Could not generate Excel workbook.',
      });
    }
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
              Management Report • {productName} Free Trial
            </Badge>
          }
          title={reportTitle}
          description={reportDescription}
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
                onClick={handleExportMetricsPdf}
                disabled={isExportingPdf}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <FileDown className="h-4 w-4 mr-1.5" />
                {isExportingPdf ? 'Generating PDF...' : 'Export PDF (Graphs)'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportMetricsExcel}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-4 w-4 mr-1.5 text-emerald-700" />
                Export Excel (Metrics)
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4 mr-1.5" />
                Print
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

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-slate-400" />
                  Access Path
                </label>
                <SearchableSelect
                  value={draftFilters.accessPath}
                  onValueChange={val => updateDraftFilter('accessPath', val as any)}
                  placeholder="Free Trial Only"
                >
                  <SearchableSelectItem value="Free Trial">Free Trial Only</SearchableSelectItem>
                  <SearchableSelectItem value="Direct / Post-Sign Access">Direct / Post-Sign Access</SearchableSelectItem>
                  <SearchableSelectItem value="all">All Access Paths</SearchableSelectItem>
                </SearchableSelect>
              </div>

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

              <div className="flex items-end pb-0.5">
                <ApplyFiltersButton
                  onApply={() => applyFilters()}
                  hasUnappliedFilters={hasUnappliedFilters}
                  hasActiveFilters={hasActiveFilters}
                  onReset={() => {
                  setTableDrilldown(null);
                  resetFilters();
                }}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Exportable Metrics & Graphs Container */}
        <div ref={metricsPdfRef} className="space-y-6">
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
              <div className="mt-2 text-3xl font-bold text-slate-900"><AnimatedMetric value={kpis.totalInterested} /></div>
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
              <div className="mt-2 text-3xl font-bold text-slate-900"><AnimatedMetric value={kpis.started} /></div>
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
              <div className="mt-2 text-3xl font-bold text-slate-900"><AnimatedMetric value={kpis.activeTrial} /></div>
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
              <div className="mt-2 text-3xl font-bold text-slate-900"><AnimatedMetric value={kpis.ended} /></div>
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
              <div className="mt-2 text-3xl font-bold text-emerald-700"><AnimatedMetric value={kpis.signedUp} /></div>
              <div className="mt-2 text-xs text-slate-600">
                <span className="font-semibold text-emerald-700">{kpis.signUpFromInterestedRate}%</span> of interested •{' '}
                <span className="font-semibold text-emerald-700">{kpis.signUpFromStartedRate}%</span> of started
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Channel Breakdown & End Reasons Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Globe className="h-5 w-5 text-[#095c7b]" />
                Source Breakdown: Website vs Outbound
              </CardTitle>
              <CardDescription>
                Comparison of {productName} Free Trial funnel performance by acquisition channel.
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

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-rose-600" />
                Why Trials Ended ({tableRecords.filter(r => r.hasEnded).length} total)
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
                        <YAxis dataKey="category" type="category" width={175} tick={{ fontSize: 11 }} />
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
                  No ended or stopped {productName} trials match the current filters.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Velocity & Activation Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase">T&amp;C Accepted Rate</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">{velocityMetrics.tncRate}%</p>
                <p className="text-xs text-slate-500 mt-0.5">{velocityMetrics.tncCount} of {kpis.totalInterested} accepted</p>
              </div>
              <FileCheck2 className="h-7 w-7 text-[#095c7b]/70" />
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase">Avg Days to 1st Job</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">
                  {velocityMetrics.avgDaysToFirstJob === '—' ? '—' : `${velocityMetrics.avgDaysToFirstJob}d`}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Lead entry → first trial job</p>
              </div>
              <Timer className="h-7 w-7 text-indigo-600/70" />
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase">Avg Days to Sign Up</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">
                  {velocityMetrics.avgDaysToSignUp === '—' ? '—' : `${velocityMetrics.avgDaysToSignUp}d`}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Trial start → Won / Signed</p>
              </div>
              <CheckCircle2 className="h-7 w-7 text-emerald-600/70" />
            </CardContent>
          </Card>

          <Card
            onClick={() => handleQuickStageFilter('Interested (Not Started)')}
            className="bg-white border-slate-200/80 shadow-sm cursor-pointer hover:shadow-md transition-all"
          >
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase">Stalled &gt;7 Days (0 Jobs)</p>
                <p className="text-2xl font-bold text-amber-700 mt-1">{velocityMetrics.stalledOver7Days}</p>
                <p className="text-xs text-slate-500 mt-0.5">Access/interest, 0 jobs created</p>
              </div>
              <AlertTriangle className="h-7 w-7 text-amber-600/80" />
            </CardContent>
          </Card>
        </div>

        {/* Access Granted — 0 Jobs Created Report */}
        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardHeader className="pb-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <Package className="h-5 w-5 text-amber-600" />
                  Access Granted — No Job Created Yet ({zeroJobReport.total})
                </CardTitle>
                <CardDescription>
                  Leads with {productName} trial access or interest that have created 0 jobs so far (excluding ended/signed accounts).
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleQuickStageFilter('Interested (Not Started)')}
                className="text-xs border-amber-300 text-amber-800 hover:bg-amber-50 print:hidden"
              >
                View {zeroJobReport.total} in Table
              </Button>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2">
            {/* Summary Breakdown */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">By Source</p>
                  <div className="mt-1.5 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-sky-700 font-medium">Website:</span>
                      <span className="font-bold">{zeroJobReport.website}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-amber-700 font-medium">Outbound:</span>
                      <span className="font-bold">{zeroJobReport.outbound}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 font-medium">Other:</span>
                      <span className="font-bold">{zeroJobReport.other}</span>
                    </div>
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">Onboarding Status</p>
                  <div className="mt-1.5 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-emerald-700 font-medium">T&amp;C Accepted:</span>
                      <span className="font-bold">{zeroJobReport.tncAccepted}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 font-medium">Pending T&amp;C:</span>
                      <span className="font-bold">{zeroJobReport.tncPending}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                <p className="text-[11px] font-semibold text-slate-500 uppercase mb-1.5">Top Assignees with 0-Job Leads</p>
                {zeroJobReport.topAssignees.length > 0 ? (
                  <div className="space-y-1 text-xs">
                    {zeroJobReport.topAssignees.map(a => (
                      <div key={a.name} className="flex justify-between">
                        <span className="text-slate-700 truncate max-w-[180px]">{a.name}</span>
                        <span className="font-semibold text-slate-900">{a.count}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">None</p>
                )}
              </div>
            </div>

            {/* Aging Chart */}
            <div className="lg:col-span-2 h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={zeroJobReport.agingBuckets} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="bucket" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" name="0-Job Leads" fill="#d97706" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Monthly Trend & Jobs Used Conversion Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900">
                Monthly Cohort Trend
              </CardTitle>
              <CardDescription>
                Monthly volume of Interested, Started, Ended, and Signed Up leads (by Date Entered).
              </CardDescription>
            </CardHeader>
            <CardContent>
              {monthlyTrend.length > 0 ? (
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlyTrend} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="interested" name="Interested" fill="#095c7b" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="started" name="Started" fill="#4f46e5" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="signedUp" name="Signed Up" fill="#059669" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-[250px] flex items-center justify-center text-sm text-slate-500 italic">
                  No dated records available for trend chart.
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900">
                Trial Engagement vs. Sign-Up Conversion
              </CardTitle>
              <CardDescription>
                How the number of {jobColumnLabel.toLowerCase()} completed during trial impacts final sign-up rate (%).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={jobsUsedConversion} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 12 }} allowDecimals={false} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} unit="%" domain={[0, 100]} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar yAxisId="left" dataKey="total" name="Total Leads" fill="#095c7b" radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="left" dataKey="signedUp" name="Signed Up" fill="#059669" radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="right" dataKey="conversionRate" name="Sign-Up Rate %" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Trial Access Origin & Quote/Sign-Up Attribution */}
        <div data-pdf-split="true" className="space-y-6">
          {/* Section 1: How Leads Got Access to Free Trial */}
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                    <UserCheck className="h-5 w-5 text-[#095c7b]" />
                    {productName} Trial Access Origin
                  </CardTitle>
                  <CardDescription>
                    How leads gained access to the {productName} free trial — direct from Website, Outbound Team member, or Account Manager.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                  {(['all', 'Website', 'Outbound Team', 'Account Manager', 'Other'] as const).map(tab => {
                    const tabSummary =
                      tab === 'all'
                        ? { total: trialAccessOriginStats.totalLeads }
                        : trialAccessOriginStats.summaryByType.find(s => s.type === tab);
                    const count = tabSummary?.total ?? 0;
                    if (tab === 'Other' && count === 0) return null;
                    const isActive = originTab === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setOriginTab(tab)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors border ${
                          isActive
                            ? 'bg-[#095c7b] text-white border-[#095c7b]'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {tab === 'all' ? 'All Origins' : tab}{' '}
                        <span className={`ml-1 tabular-nums ${isActive ? 'text-white/90' : 'text-slate-500'}`}>
                          ({count})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Origin Channel Summary Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200/80 rounded-lg bg-slate-50/70">
                {trialAccessOriginStats.summaryByType
                  .filter(s => s.type !== 'Other')
                  .map(s => (
                    <div key={s.type} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                          {s.type === 'Website' && <Globe className="h-3.5 w-3.5 text-sky-600 shrink-0" />}
                          {s.type === 'Outbound Team' && <PhoneOutgoing className="h-3.5 w-3.5 text-amber-600 shrink-0" />}
                          {s.type === 'Account Manager' && <UserCheck className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />}
                          <span className="truncate">{s.type}</span>
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                          {s.total > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleTableDrilldown(
                                  `origin-summary-${s.type}`,
                                  `${s.type} Access`,
                                  r => (r.accessOriginType || 'Other') === s.type
                                )
                              }
                              title={`Filter table to ${s.type} access leads`}
                              className={`text-xl font-bold tabular-nums underline decoration-dotted underline-offset-4 transition-colors ${
                                tableDrilldown?.id === `origin-summary-${s.type}`
                                  ? 'text-[#095c7b]'
                                  : 'text-slate-900 hover:text-[#095c7b]'
                              }`}
                            >
                              {s.total}
                            </button>
                          ) : (
                            <span className="text-xl font-bold text-slate-900 tabular-nums">{s.total}</span>
                          )}
                          <span className="text-xs text-slate-500 tabular-nums">{s.sharePct}% of access</span>
                        </div>
                      </div>
                      <div className="text-right text-xs shrink-0 space-y-0.5 tabular-nums">
                        <div className="text-slate-600">
                          Quoted:{' '}
                          {s.quoted > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleTableDrilldown(
                                  `origin-summary-quoted-${s.type}`,
                                  `${s.type} • Quote Sent`,
                                  r => (r.accessOriginType || 'Other') === s.type && r.quoteSent
                                )
                              }
                              className="font-semibold text-indigo-700 underline decoration-dotted underline-offset-2 hover:text-indigo-900"
                            >
                              {s.quoted}
                            </button>
                          ) : (
                            <span className="font-semibold text-indigo-700">{s.quoted}</span>
                          )}
                        </div>
                        <div className="text-slate-600">
                          Signed:{' '}
                          {s.signedUp > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleTableDrilldown(
                                  `origin-summary-signed-${s.type}`,
                                  `${s.type} • Signed Up`,
                                  r => (r.accessOriginType || 'Other') === s.type && r.isSignedUp
                                )
                              }
                              className="font-semibold text-emerald-700 underline decoration-dotted underline-offset-2 hover:text-emerald-900"
                            >
                              {s.signedUp}
                            </button>
                          ) : (
                            <span className="font-semibold text-emerald-700">{s.signedUp}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>

              {/* Member-Level Access Origin Table */}
              {(() => {
                const filteredOriginRows =
                  originTab === 'all'
                    ? trialAccessOriginStats.rows
                    : trialAccessOriginStats.rows.filter(r => r.accessOriginType === originTab);
                const visibleOriginRows = showAllOrigins ? filteredOriginRows : filteredOriginRows.slice(0, 12);

                if (filteredOriginRows.length === 0) {
                  return (
                    <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                      No trial access records match the selected origin and filters.
                    </div>
                  );
                }

                return (
                  <div className="border border-slate-200/80 rounded-lg overflow-hidden">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50 border-b">
                          <TableRow>
                            <TableHead className="text-xs font-semibold">Origin Channel</TableHead>
                            <TableHead className="text-xs font-semibold">Team Member / Source</TableHead>
                            <TableHead className="text-xs font-semibold text-right">Trial Access</TableHead>
                            <TableHead className="text-xs font-semibold text-right">Started</TableHead>
                            <TableHead className="text-xs font-semibold text-right">Quote Sent</TableHead>
                            <TableHead className="text-xs font-semibold text-right">Signed Up</TableHead>
                            <TableHead className="text-xs font-semibold text-right">Sign-Up %</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {visibleOriginRows.map(row => (
                            <TableRow key={row.key} className="hover:bg-slate-50/70">
                              <TableCell className="text-xs">
                                <Badge
                                  variant="outline"
                                  className={`font-medium ${
                                    row.accessOriginType === 'Website'
                                      ? 'border-sky-200 bg-sky-50 text-sky-800'
                                      : row.accessOriginType === 'Outbound Team'
                                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                                        : row.accessOriginType === 'Account Manager'
                                          ? 'border-[#095c7b]/30 bg-[#095c7b]/10 text-[#095c7b]'
                                          : 'border-slate-200 bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  {row.accessOriginType}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs font-medium text-slate-800">
                                {row.accessOriginMember}
                              </TableCell>
                              <TableCell className="text-xs text-right font-semibold text-slate-900 tabular-nums">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleTableDrilldown(
                                      `origin-total-${row.key}`,
                                      `${row.accessOriginMember} (${row.accessOriginType})`,
                                      r =>
                                        (r.accessOriginType || 'Other') === row.accessOriginType &&
                                        (r.accessOriginMember || 'Unassigned') === row.accessOriginMember
                                    )
                                  }
                                  className="underline decoration-dotted underline-offset-2 hover:text-[#095c7b]"
                                >
                                  {row.total}
                                </button>
                              </TableCell>
                              <TableCell className="text-xs text-right text-slate-700 tabular-nums">
                                {row.started > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleTableDrilldown(
                                        `origin-started-${row.key}`,
                                        `${row.accessOriginMember} • Started`,
                                        r =>
                                          (r.accessOriginType || 'Other') === row.accessOriginType &&
                                          (r.accessOriginMember || 'Unassigned') === row.accessOriginMember &&
                                          r.hasStarted
                                      )
                                    }
                                    className="underline decoration-dotted underline-offset-2 hover:text-[#095c7b]"
                                  >
                                    {row.started}
                                  </button>
                                ) : (
                                  row.started
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-right text-indigo-700 font-medium tabular-nums">
                                {row.quoted > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleTableDrilldown(
                                        `origin-quoted-${row.key}`,
                                        `${row.accessOriginMember} • Quote Sent`,
                                        r =>
                                          (r.accessOriginType || 'Other') === row.accessOriginType &&
                                          (r.accessOriginMember || 'Unassigned') === row.accessOriginMember &&
                                          r.quoteSent
                                      )
                                    }
                                    className="underline decoration-dotted underline-offset-2 hover:text-indigo-900"
                                  >
                                    {row.quoted}
                                  </button>
                                ) : (
                                  row.quoted
                                )}{' '}
                                <span className="text-[11px] text-slate-400 font-normal">({row.quoteRate}%)</span>
                              </TableCell>
                              <TableCell className="text-xs text-right text-emerald-700 font-semibold tabular-nums">
                                {row.signedUp > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleTableDrilldown(
                                        `origin-signed-${row.key}`,
                                        `${row.accessOriginMember} • Signed Up`,
                                        r =>
                                          (r.accessOriginType || 'Other') === row.accessOriginType &&
                                          (r.accessOriginMember || 'Unassigned') === row.accessOriginMember &&
                                          r.isSignedUp
                                      )
                                    }
                                    className="underline decoration-dotted underline-offset-2 hover:text-emerald-900"
                                  >
                                    {row.signedUp}
                                  </button>
                                ) : (
                                  row.signedUp
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-right font-semibold text-emerald-700 tabular-nums">
                                {row.signUpRate}%
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    {filteredOriginRows.length > 12 && (
                      <div className="px-4 py-2 bg-slate-50/70 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-600">
                        <span>
                          Showing {visibleOriginRows.length} of {filteredOriginRows.length} origins
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setShowAllOrigins(prev => !prev)}
                          className="h-7 text-xs text-[#095c7b] hover:text-[#07475f]"
                        >
                          {showAllOrigins ? 'Show Top 12' : `Show All (${filteredOriginRows.length})`}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          {/* Section 2: Quotes & Sign-Ups from Free Trial Leads by User */}
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-[#095c7b]" />
                Quote &amp; Sign-Up Attribution by User
              </CardTitle>
              <CardDescription>
                Of the {quoteAndSignUpAttribution.totalAccess} filtered {productName} trial leads,{' '}
                {quoteAndSignUpAttribution.quotedCount} received a quote ({quoteAndSignUpAttribution.quoteRate}%) and{' '}
                {quoteAndSignUpAttribution.signedUpCount} signed up ({quoteAndSignUpAttribution.signUpRate}%), broken down by the user who sent the quote or completed the sign-up.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Conversion Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200/80 rounded-lg bg-slate-50/70">
                <div className="p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">Trial Access Leads</p>
                  <button
                    type="button"
                    onClick={() => setTableDrilldown(null)}
                    title="Show all filtered trial leads in table"
                    className="text-xl font-bold text-slate-900 mt-1 tabular-nums underline decoration-dotted underline-offset-4 hover:text-[#095c7b]"
                  >
                    {quoteAndSignUpAttribution.totalAccess}
                  </button>
                  <p className="text-xs text-slate-500 mt-0.5">Filtered cohort</p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">Quote Sent</p>
                  {quoteAndSignUpAttribution.quotedCount > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleTableDrilldown('funnel-quoted', 'Quote Sent', r => r.quoteSent)
                      }
                      className="text-xl font-bold text-indigo-700 mt-1 tabular-nums underline decoration-dotted underline-offset-4 hover:text-indigo-900"
                    >
                      {quoteAndSignUpAttribution.quotedCount}
                    </button>
                  ) : (
                    <p className="text-xl font-bold text-indigo-700 mt-1 tabular-nums">
                      {quoteAndSignUpAttribution.quotedCount}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {quoteAndSignUpAttribution.quoteRate}% of trial access
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">Signed Up (Won)</p>
                  {quoteAndSignUpAttribution.signedUpCount > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleTableDrilldown('funnel-signed', 'Signed Up (Won)', r => r.isSignedUp)
                      }
                      className="text-xl font-bold text-emerald-700 mt-1 tabular-nums underline decoration-dotted underline-offset-4 hover:text-emerald-900"
                    >
                      {quoteAndSignUpAttribution.signedUpCount}
                    </button>
                  ) : (
                    <p className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
                      {quoteAndSignUpAttribution.signedUpCount}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {quoteAndSignUpAttribution.signUpRate}% of trial access
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">Quoted → Signed Up</p>
                  <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                    {quoteAndSignUpAttribution.quoteToSignRate}%
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {quoteAndSignUpAttribution.quotedAndSignedCount > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleTableDrilldown(
                            'funnel-quoted-and-signed',
                            'Quoted & Signed Up',
                            r => r.quoteSent && r.isSignedUp
                          )
                        }
                        className="underline decoration-dotted underline-offset-2 hover:text-[#095c7b]"
                      >
                        {quoteAndSignUpAttribution.quotedAndSignedCount} of {quoteAndSignUpAttribution.quotedCount} quoted
                      </button>
                    ) : (
                      `${quoteAndSignUpAttribution.quotedAndSignedCount} of ${quoteAndSignUpAttribution.quotedCount} quoted`
                    )}
                  </p>
                </div>
              </div>

              {/* User Attribution Table */}
              {quoteAndSignUpAttribution.users.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                  No quotes sent or sign-ups recorded for the current filter selection.
                </div>
              ) : (
                <div className="border border-slate-200/80 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50 border-b">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">User (Quote Sender / Sign-Up Closer)</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Quotes Sent</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Signed Up</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Quote → Sign-Up %</TableHead>
                          <TableHead className="text-xs font-semibold">Lead Access Origin Mix</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(showAllQuoteUsers
                          ? quoteAndSignUpAttribution.users
                          : quoteAndSignUpAttribution.users.slice(0, 12)
                        ).map(row => (
                          <TableRow key={row.user} className="hover:bg-slate-50/70">
                            <TableCell className="text-xs font-medium text-slate-800">{row.user}</TableCell>
                            <TableCell className="text-xs text-right font-semibold text-indigo-700 tabular-nums">
                              {row.quotesSent > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleTableDrilldown(
                                      `user-quoted-${row.user}`,
                                      `Quoted by ${row.user}`,
                                      r => r.quoteSent && (r.quoteSentBy || 'Unknown User') === row.user
                                    )
                                  }
                                  className="underline decoration-dotted underline-offset-2 hover:text-indigo-900"
                                >
                                  {row.quotesSent}
                                </button>
                              ) : (
                                row.quotesSent
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-right font-semibold text-emerald-700 tabular-nums">
                              {row.signedUp > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleTableDrilldown(
                                      `user-signed-${row.user}`,
                                      `Signed Up by ${row.user}`,
                                      r => r.isSignedUp && (r.signedUpBy || 'Unknown User') === row.user
                                    )
                                  }
                                  className="underline decoration-dotted underline-offset-2 hover:text-emerald-900"
                                >
                                  {row.signedUp}
                                </button>
                              ) : (
                                row.signedUp
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-right font-semibold text-slate-800 tabular-nums">
                              {row.quoteToSignRate}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600 tabular-nums">
                              <div className="flex flex-wrap items-center gap-2">
                                {row.websiteOrigin > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleTableDrilldown(
                                        `user-origin-web-${row.user}`,
                                        `${row.user} • Website Origin`,
                                        r =>
                                          ((r.quoteSent && (r.quoteSentBy || 'Unknown User') === row.user) ||
                                            (r.isSignedUp && (r.signedUpBy || 'Unknown User') === row.user)) &&
                                          r.accessOriginType === 'Website'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] bg-sky-50 text-sky-800 border border-sky-200/80 px-1.5 py-0.5 rounded hover:bg-sky-100 transition-colors"
                                  >
                                    Web: {row.websiteOrigin}
                                  </button>
                                )}
                                {row.outboundOrigin > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleTableDrilldown(
                                        `user-origin-outbound-${row.user}`,
                                        `${row.user} • Outbound Origin`,
                                        r =>
                                          ((r.quoteSent && (r.quoteSentBy || 'Unknown User') === row.user) ||
                                            (r.isSignedUp && (r.signedUpBy || 'Unknown User') === row.user)) &&
                                          r.accessOriginType === 'Outbound Team'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 border border-amber-200/80 px-1.5 py-0.5 rounded hover:bg-amber-100 transition-colors"
                                  >
                                    Outbound: {row.outboundOrigin}
                                  </button>
                                )}
                                {row.amOrigin > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleTableDrilldown(
                                        `user-origin-am-${row.user}`,
                                        `${row.user} • AM Origin`,
                                        r =>
                                          ((r.quoteSent && (r.quoteSentBy || 'Unknown User') === row.user) ||
                                            (r.isSignedUp && (r.signedUpBy || 'Unknown User') === row.user)) &&
                                          r.accessOriginType === 'Account Manager'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20 px-1.5 py-0.5 rounded hover:bg-[#095c7b]/20 transition-colors"
                                  >
                                    AM: {row.amOrigin}
                                  </button>
                                )}
                                {row.websiteOrigin === 0 && row.outboundOrigin === 0 && row.amOrigin === 0 && (
                                  <span className="text-slate-400">—</span>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {quoteAndSignUpAttribution.users.length > 12 && (
                    <div className="px-4 py-2 bg-slate-50/70 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-600">
                      <span>
                        Showing {showAllQuoteUsers ? quoteAndSignUpAttribution.users.length : 12} of{' '}
                        {quoteAndSignUpAttribution.users.length} users
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAllQuoteUsers(prev => !prev)}
                        className="h-7 text-xs text-[#095c7b] hover:text-[#07475f]"
                      >
                        {showAllQuoteUsers ? 'Show Top 12' : `Show All (${quoteAndSignUpAttribution.users.length})`}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Onboarding & Inter-Job Cadence Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase">Access → T&amp;C Accepted</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">
                {cadenceMetrics.accessToTnc.avg === '—' ? '—' : `${cadenceMetrics.accessToTnc.avg}d`}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Median: {cadenceMetrics.accessToTnc.median === '—' ? '—' : `${cadenceMetrics.accessToTnc.median}d`} (n={cadenceMetrics.accessToTnc.count})
              </p>
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase">Access Granted → 1st Job</p>
              <p className="text-2xl font-bold text-indigo-700 mt-1">
                {cadenceMetrics.accessToFirstJob.avg === '—' ? '—' : `${cadenceMetrics.accessToFirstJob.avg}d`}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Median: {cadenceMetrics.accessToFirstJob.median === '—' ? '—' : `${cadenceMetrics.accessToFirstJob.median}d`} (n={cadenceMetrics.accessToFirstJob.count})
              </p>
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase">Time Between Jobs</p>
              <p className="text-2xl font-bold text-[#095c7b] mt-1">
                {cadenceMetrics.betweenJobs.avg === '—' ? '—' : `${cadenceMetrics.betweenJobs.avg}d`}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                1st→2nd: {cadenceMetrics.job1ToJob2.avg === '—' ? '—' : `${cadenceMetrics.job1ToJob2.avg}d`} • 2nd→3rd: {cadenceMetrics.job2ToJob3.avg === '—' ? '—' : `${cadenceMetrics.job2ToJob3.avg}d`}
              </p>
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase">Last Job → Outcome</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">
                {cadenceMetrics.lastJobToSignUp.avg === '—' ? '—' : `${cadenceMetrics.lastJobToSignUp.avg}d`}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                To Sign-Up • To End: {cadenceMetrics.lastJobToEnd.avg === '—' ? '—' : `${cadenceMetrics.lastJobToEnd.avg}d`}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Activation Speed & Commercial Funnel / Nudge Impact */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900">
                Activation Speed (Access Granted → 1st Job)
              </CardTitle>
              <CardDescription>
                How quickly trialists create their first job once given portal access.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activationSpeedBuckets} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Activated Trials" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border-slate-200/80 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg font-semibold text-slate-900">
                Commercial Funnel &amp; Nudge Effectiveness
              </CardTitle>
              <CardDescription>
                Post-trial quote/SCF progression and impact of trial nudges on activation &amp; sign-ups.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="h-[175px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={postTrialFunnelAndNudges.funnelData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Leads" fill="#095c7b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 text-xs">
                  <p className="font-semibold text-slate-700">0 Nudges Sent ({postTrialFunnelAndNudges.nudge0.total})</p>
                  <p className="text-slate-600 mt-1">
                    Started: <span className="font-bold">{postTrialFunnelAndNudges.nudge0.startRate}%</span> • Signed Up:{' '}
                    <span className="font-bold text-emerald-700">{postTrialFunnelAndNudges.nudge0.signUpRate}%</span>
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 text-xs">
                  <p className="font-semibold text-slate-700">1+ Nudges Sent ({postTrialFunnelAndNudges.nudge1Plus.total})</p>
                  <p className="text-slate-600 mt-1">
                    Started: <span className="font-bold">{postTrialFunnelAndNudges.nudge1Plus.startRate}%</span> • Signed Up:{' '}
                    <span className="font-bold text-emerald-700">{postTrialFunnelAndNudges.nudge1Plus.signUpRate}%</span>
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Franchisee Performance Summary */}
        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
              <Building2 className="h-5 w-5 text-[#095c7b]" />
              Franchisee Performance (Top 10)
            </CardTitle>
            <CardDescription>
              Trial volume, 0-job unactivated leads, average activation speed, and sign-up rate by franchisee.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50 border-y">
                  <TableRow>
                    <TableHead className="text-xs font-semibold">Franchisee</TableHead>
                    <TableHead className="text-xs font-semibold text-right">Interested</TableHead>
                    <TableHead className="text-xs font-semibold text-right">0-Job (Unactivated)</TableHead>
                    <TableHead className="text-xs font-semibold text-right">Started</TableHead>
                    <TableHead className="text-xs font-semibold text-right">Avg Access → 1st Job</TableHead>
                    <TableHead className="text-xs font-semibold text-right">Ended</TableHead>
                    <TableHead className="text-xs font-semibold text-right">Signed Up</TableHead>
                    <TableHead className="text-xs font-semibold text-right">Sign-Up %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {franchiseePerformance.map(row => (
                    <TableRow key={row.franchisee}>
                      <TableCell className="text-xs font-medium text-slate-800">{row.franchisee}</TableCell>
                      <TableCell className="text-xs text-right font-semibold">{row.interested}</TableCell>
                      <TableCell className="text-xs text-right text-amber-700 font-medium">{row.zeroJob}</TableCell>
                      <TableCell className="text-xs text-right text-indigo-700">{row.started}</TableCell>
                      <TableCell className="text-xs text-right text-slate-600">{row.avgDaysTo1stJob}</TableCell>
                      <TableCell className="text-xs text-right text-rose-600">{row.ended}</TableCell>
                      <TableCell className="text-xs text-right text-emerald-700 font-semibold">{row.signedUp}</TableCell>
                      <TableCell className="text-xs text-right font-semibold text-emerald-700">{row.signUpRate}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
        </div>

        {/* Detailed Lead-Level Table */}
        <Card ref={mainTableRef} className="bg-white border-slate-200/80 shadow-sm scroll-mt-4">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold text-slate-900">
                    Trial Lead & Outcome Details ({sortedRecords.length})
                  </CardTitle>
                  {tableDrilldown && (
                    <Badge
                      variant="outline"
                      className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 text-xs font-medium flex items-center gap-1.5"
                    >
                      <span>Filtered: {tableDrilldown.label}</span>
                      <button
                        type="button"
                        onClick={() => setTableDrilldown(null)}
                        className="ml-0.5 rounded-sm px-1 hover:bg-[#095c7b]/20 font-semibold"
                        aria-label="Clear table drilldown filter"
                      >
                        ×
                      </button>
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  Complete breakdown of leads interested in or trialing {productName} Free Trial, including source, trial activity, and end reasons.
                </CardDescription>
              </div>
              {tableDrilldown && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setTableDrilldown(null)}
                  className="text-xs h-7 shrink-0"
                >
                  Clear Drilldown
                </Button>
              )}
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
                      onClick={() => handleSort('status')}
                      className="cursor-pointer text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        Lead Status <ArrowUpDown className="h-3 w-3" />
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
                        {jobColumnLabel} <ArrowUpDown className="h-3 w-3" />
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
                            <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                              <span
                                className={
                                  r.accessPath === 'Direct / Post-Sign Access'
                                    ? 'px-1.5 py-0 rounded bg-purple-50 text-purple-700 border border-purple-200 font-medium'
                                    : 'px-1.5 py-0 rounded bg-teal-50 text-teal-700 border border-teal-200 font-medium'
                                }
                              >
                                {r.accessPath === 'Direct / Post-Sign Access' ? 'Direct Access' : 'Free Trial'}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className="bg-slate-50 text-slate-700 border-slate-200 font-medium"
                            >
                              {r.status || '—'}
                            </Badge>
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
                      <TableCell colSpan={11} className="text-center py-12 text-sm text-slate-500 italic">
                        No {productName} Free Trial records match the selected filters.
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
