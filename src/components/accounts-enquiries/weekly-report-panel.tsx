'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { useToast } from '@/hooks/use-toast';
import {
  AccountsEnquiryTypeConfig,
  WeeklyEnquiryReportMetrics,
} from '@/lib/accounts-enquiry-types';
import {
  ENQUIRY_TYPE_LABELS,
  getEnquiryTypeLabel,
  getStatusMetadata,
} from '@/lib/accounts-enquiry-helper';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingDown,
  UserCheck,
  Users,
} from 'lucide-react';

type DatePreset = '7d' | '30d' | 'month' | 'custom';

function toDateInputValue(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function WeeklyReportPanel() {
  const { toast } = useToast();
  const [metrics, setMetrics] = useState<WeeklyEnquiryReportMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const [preset, setPreset] = useState<DatePreset>('30d');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toDateInputValue(d);
  });
  const [endDate, setEndDate] = useState(() => toDateInputValue(new Date()));

  const [ledgerSearch, setLedgerSearch] = useState('');
  const [enquiryTypeFilter, setEnquiryTypeFilter] = useState<string[]>([]);
  const [typeConfigs, setTypeConfigs] = useState<AccountsEnquiryTypeConfig[]>([]);
  const [colorFilter, setColorFilter] = useState('all');
  const [handlerFilter, setHandlerFilter] = useState('all');
  const [closerFilter, setCloserFilter] = useState('all');
  const [sortField, setSortField] = useState<
    | 'companyName'
    | 'enquiryType'
    | 'status'
    | 'currentHandler'
    | 'closedBy'
    | 'emailsSentCount'
    | 'callsMadeCount'
    | 'franchiseeChaseCount'
    | 'monthlySpend'
    | 'createdAt'
  >('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleSort = (
    field:
      | 'companyName'
      | 'enquiryType'
      | 'status'
      | 'currentHandler'
      | 'closedBy'
      | 'emailsSentCount'
      | 'callsMadeCount'
      | 'franchiseeChaseCount'
      | 'monthlySpend'
      | 'createdAt'
  ) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(
        field === 'createdAt' ||
          field === 'monthlySpend' ||
          field === 'emailsSentCount' ||
          field === 'callsMadeCount'
          ? 'desc'
          : 'asc'
      );
    }
  };

  const fetchReport = async (s = startDate, e = endDate) => {
    setLoading(true);
    setLoadError(null);
    try {
      const startIso = new Date(`${s}T00:00:00.000Z`).toISOString();
      const endIso = new Date(`${e}T23:59:59.999Z`).toISOString();
      const res = await fetch(
        `/api/accounts-enquiries/weekly-report?start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load accounts enquiries report');
      }
      setMetrics(data.metrics);
    } catch (err: any) {
      const msg = err?.message || 'Failed to load accounts enquiries report';
      setLoadError(msg);
      toast({
        title: 'Error',
        description: msg,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(startDate, endDate);
  }, []);

  const applyPreset = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'custom') return;
    const now = new Date();
    const start = new Date();
    if (nextPreset === '7d') {
      start.setDate(now.getDate() - 7);
    } else if (nextPreset === '30d') {
      start.setDate(now.getDate() - 30);
    } else if (nextPreset === 'month') {
      start.setDate(1);
    }
    const s = toDateInputValue(start);
    const e = toDateInputValue(now);
    setStartDate(s);
    setEndDate(e);
    fetchReport(s, e);
  };

  const handleSendReport = async () => {
    setSending(true);
    try {
      const res = await fetch('/api/accounts-enquiries/weekly-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          periodStart: new Date(`${startDate}T00:00:00.000Z`).toISOString(),
          periodEnd: new Date(`${endDate}T23:59:59.999Z`).toISOString(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to send report');
      }
      toast({
        title: 'Report Sent',
        description: 'Emailed to Accounts, Sarah, and Leadership.',
      });
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Failed to send report',
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  };

  const handleExportCsv = () => {
    if (!metrics) return;
    const rows = [
      [
        'Company',
        'Franchisee',
        'Type',
        'Channel',
        'Status',
        'Colour',
        'Current Handler',
        'Closed By',
        'Monthly Spend ($)',
        'Emails Sent Count',
        'Emails Sent Details (Fuel Surcharge Templates)',
        'Calls Made Count (Finance / Sarah)',
        'Calls Made Details',
        'Franchisee Chases',
        'Source',
        'Service Change Details',
        'Created At',
        'Closed At',
      ],
      ...filteredRows.map((r) => [
        r.companyName,
        r.franchisee,
        (r.enquiryTypes && r.enquiryTypes.length > 0
          ? r.enquiryTypes
          : [r.enquiryType]
        )
          .map((t) => getEnquiryTypeLabel(t, typeLabelMap))
          .join(', '),
        r.channel,
        getStatusMetadata(r.status).label,
        r.colorCode,
        r.currentHandler,
        r.closedBy || '',
        r.monthlySpend.toFixed(2),
        String(r.emailsSentCount),
        r.emailsSent
          .map((e) => `${e.templateLabel} -> ${e.to || 'N/A'}`)
          .join('; '),
        String(r.callsMadeCount),
        r.callsMade
          .map((c) => `${c.callerName} (${c.callerRole})`)
          .join('; '),
        String(r.franchiseeChaseCount || 0),
        r.source || 'accounts_dashboard',
        r.serviceChangeSummary || '',
        r.createdAt,
        r.closedAt || '',
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `accounts-enquiries-report-${startDate}-to-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlerOptions = useMemo(() => {
    const set = new Set<string>();
    (metrics?.enquiryRows || []).forEach((r) => {
      if (r.currentHandler) set.add(r.currentHandler);
    });
    return [
      { value: 'all', label: 'All Current Handlers' },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b))
        .map((h) => ({ value: h, label: h })),
    ];
  }, [metrics]);

  const closerOptions = useMemo(() => {
    const set = new Set<string>();
    (metrics?.enquiryRows || []).forEach((r) => {
      if (r.closedBy) set.add(r.closedBy);
    });
    return [
      { value: 'all', label: 'All Closers' },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b))
        .map((c) => ({ value: c, label: c })),
    ];
  }, [metrics]);

  const typeLabelMap = useMemo(() => {
    const map: Record<string, string> = { ...ENQUIRY_TYPE_LABELS };
    for (const t of typeConfigs) {
      map[t.key] = t.label;
    }
    return map;
  }, [typeConfigs]);

  useEffect(() => {
    fetch('/api/accounts-enquiries/types')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.types)) {
          setTypeConfigs(d.types);
        }
      })
      .catch(() => {});
  }, []);

  const filteredRows = useMemo(() => {
    const rows = metrics?.enquiryRows || [];
    const q = ledgerSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (enquiryTypeFilter.length > 0) {
        const rTypes =
          r.enquiryTypes && r.enquiryTypes.length > 0 ? r.enquiryTypes : [r.enquiryType];
        if (!enquiryTypeFilter.some((t) => rTypes.includes(t))) return false;
      }
      if (colorFilter !== 'all' && r.colorCode !== colorFilter) return false;
      if (handlerFilter !== 'all' && r.currentHandler !== handlerFilter) return false;
      if (closerFilter !== 'all' && r.closedBy !== closerFilter) return false;
      if (q) {
        const hay = `${r.companyName} ${r.franchisee} ${r.currentHandler} ${r.closedBy || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      switch (sortField) {
        case 'companyName':
          return a.companyName.localeCompare(b.companyName) * dir;
        case 'enquiryType':
          return (
            getEnquiryTypeLabel(a.enquiryType, typeLabelMap).localeCompare(
              getEnquiryTypeLabel(b.enquiryType, typeLabelMap)
            ) * dir
          );
        case 'status':
          return getStatusMetadata(a.status).label.localeCompare(getStatusMetadata(b.status).label) * dir;
        case 'currentHandler':
          return (a.currentHandler || '').localeCompare(b.currentHandler || '') * dir;
        case 'closedBy':
          return (a.closedBy || '').localeCompare(b.closedBy || '') * dir;
        case 'emailsSentCount':
          return (a.emailsSentCount - b.emailsSentCount) * dir;
        case 'callsMadeCount':
          return (a.callsMadeCount - b.callsMadeCount) * dir;
        case 'franchiseeChaseCount':
          return ((a.franchiseeChaseCount || 0) - (b.franchiseeChaseCount || 0)) * dir;
        case 'monthlySpend':
          return (a.monthlySpend - b.monthlySpend) * dir;
        case 'createdAt':
        default:
          return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
      }
    });
  }, [metrics, ledgerSearch, enquiryTypeFilter, colorFilter, handlerFilter, closerFilter, sortField, sortDir, typeLabelMap]);

  if (loading && !metrics) {
    return (
      <Card className="bg-white">
        <CardContent className="py-16 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </CardContent>
      </Card>
    );
  }

  if (!metrics) {
    return (
      <Card className="bg-white">
        <CardContent className="py-12 flex flex-col items-center justify-center gap-3 text-center">
          <AlertCircle className="h-6 w-6 text-rose-500" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Could not load enquiries report
            </p>
            <p className="text-xs text-slate-600">
              {loadError || 'An unexpected error occurred while fetching report metrics.'}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => fetchReport(startDate, endDate)}
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const totalSavedAll =
    metrics.outcomeBreakdown.savedSameRate.count +
    metrics.outcomeBreakdown.savedLowerRate.count +
    metrics.outcomeBreakdown.savedServiceChange.count;
  const totalCancelled = metrics.outcomeBreakdown.processedCancellation.count;
  const saveRatePercent =
    totalSavedAll + totalCancelled > 0
      ? Math.round((totalSavedAll / (totalSavedAll + totalCancelled)) * 100)
      : 100;

  return (
    <div className="space-y-5">
      {/* Date Range & Action Toolbar */}
      <Card className="bg-white">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'month', label: 'This Month' },
                { id: 'custom', label: 'Custom' },
              ] as Array<{ id: DatePreset; label: string }>
            ).map((p) => (
              <Button
                key={p.id}
                size="sm"
                variant={preset === p.id ? 'default' : 'outline'}
                className={preset === p.id ? 'bg-[#095c7b] hover:bg-[#07475f] text-white' : ''}
                onClick={() => applyPreset(p.id)}
              >
                {p.label}
              </Button>
            ))}

            <div className="flex items-center gap-1.5 ml-1">
              <Input
                type="date"
                aria-label="Report start date"
                value={startDate}
                onChange={(e) => {
                  setPreset('custom');
                  setStartDate(e.target.value);
                }}
                className="h-8 w-36 text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <Input
                type="date"
                aria-label="Report end date"
                value={endDate}
                onChange={(e) => {
                  setPreset('custom');
                  setEndDate(e.target.value);
                }}
                className="h-8 w-36 text-xs"
              />
              {preset === 'custom' && (
                <Button size="sm" variant="outline" onClick={() => fetchReport(startDate, endDate)}>
                  Apply
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchReport(startDate, endDate)}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5 mr-1.5" />
              Export CSV
            </Button>
            <Button
              size="sm"
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
              onClick={handleSendReport}
              disabled={sending}
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Mail className="h-3.5 w-3.5 mr-1.5" />
              )}
              Email Report Now
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Top Pipeline Health KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
        <Card className="bg-white">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              Total Received
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-slate-900">
              {metrics.totalReceived}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {metrics.byChannel.phone} Phone • {metrics.byChannel.email} Email
            </p>
            <p className="text-[11px] text-slate-500">
              {metrics.totalEmailsSent} FS emails • {metrics.totalCallsMade} Finance/Sarah calls
            </p>
            {(metrics.debtManagementSourcedCount || 0) > 0 && (
              <p className="text-[11px] text-[#095c7b] font-medium mt-0.5">
                {metrics.debtManagementSourcedCount} from Debt Management
              </p>
            )}
            {(metrics.parallelOwnershipCount || 0) > 0 && (
              <p className="text-[11px] text-indigo-700 font-medium mt-0.5">
                {metrics.parallelOwnershipCount} parallel (CS + Finance)
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5 text-slate-500" />
              Not Actioned
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-slate-800">
              {metrics.funnelCounts.notActionedCount}
            </div>
            <p className="text-xs text-slate-500 mt-1">Logged, awaiting 1st action</p>
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-amber-700 uppercase tracking-wide flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              Open / In Progress
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-amber-700">
              {metrics.funnelCounts.openInProgressCount}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {metrics.funnelCounts.closedCount} closed in period
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wide flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Save Rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-emerald-700">
              {saveRatePercent}%
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {totalSavedAll} saved vs {totalCancelled} cancelled
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-teal-700 uppercase tracking-wide flex items-center gap-1">
              <TrendingDown className="h-3.5 w-3.5 text-teal-600" />
              Conceded
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-teal-700">
              ${metrics.conceded.estimatedMonthlyConcession.toFixed(2)}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              /mo across {metrics.conceded.count} accounts
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-rose-700 uppercase tracking-wide flex items-center gap-1">
              <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
              MRR At Risk
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums text-rose-700">
              ${metrics.atRisk.totalMonthlySpendAtRisk.toFixed(2)}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              /mo ({metrics.atRisk.count} open risk accounts)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Colour-Coded Outcome Breakdown & Open Stage Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="bg-white lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900">
              Colour-Coded Resolution Outcomes
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-900">
                    Saved — Same Rate
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                </div>
                <div className="text-xl font-bold tabular-nums text-emerald-800 mt-1">
                  {metrics.outcomeBreakdown.savedSameRate.count}
                </div>
                <div className="text-xs text-emerald-700 tabular-nums">
                  ${metrics.outcomeBreakdown.savedSameRate.mrr.toFixed(2)}/mo retained
                </div>
              </div>

              <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-teal-900">
                    Saved — Lower Rate
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
                </div>
                <div className="text-xl font-bold tabular-nums text-teal-800 mt-1">
                  {metrics.outcomeBreakdown.savedLowerRate.count}
                </div>
                <div className="text-xs text-teal-700 tabular-nums">
                  ${metrics.outcomeBreakdown.savedLowerRate.mrr.toFixed(2)}/mo spend
                </div>
              </div>

              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-sky-900">
                    Saved — Service Change
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                </div>
                <div className="text-xl font-bold tabular-nums text-sky-800 mt-1">
                  {metrics.outcomeBreakdown.savedServiceChange.count}
                </div>
                <div className="text-xs text-sky-700">Frequency or price adjusted</div>
              </div>

              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-900">
                    Change of Service
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                </div>
                <div className="text-xl font-bold tabular-nums text-indigo-800 mt-1">
                  {metrics.outcomeBreakdown.changeOfService.count}
                </div>
                <div className="text-xs text-indigo-700 tabular-nums">
                  ${metrics.outcomeBreakdown.changeOfService.mrr.toFixed(2)}/mo
                </div>
              </div>

              <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-rose-900">
                    Processed Cancellation
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                </div>
                <div className="text-xl font-bold tabular-nums text-rose-800 mt-1">
                  {metrics.outcomeBreakdown.processedCancellation.count}
                </div>
                <div className="text-xs text-rose-700 tabular-nums">
                  ${metrics.outcomeBreakdown.processedCancellation.mrr.toFixed(2)}/mo lost
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900">
              Open Enquiries by Stage
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {[
              { label: 'Not Actioned', count: metrics.funnelCounts.byOpenStage.notActioned, dot: 'bg-slate-400' },
              { label: 'Accounts Explaining', count: metrics.funnelCounts.byOpenStage.explaining, dot: 'bg-amber-400' },
              { label: 'Offer Sent (Awaiting Reply)', count: metrics.funnelCounts.byOpenStage.offerSent, dot: 'bg-amber-500' },
              { label: 'CS Follow-up (Sarah • 1–3 Attempts)', count: metrics.funnelCounts.byOpenStage.sarahFollowup, dot: 'bg-orange-500' },
              { label: 'Franchisee Follow-up (Next Service)', count: metrics.funnelCounts.byOpenStage.franchiseeFollowup, dot: 'bg-yellow-500' },
              { label: 'CS Escalated (Pending)', count: metrics.funnelCounts.byOpenStage.csPending, dot: 'bg-rose-500' },
            ].map((stage) => (
              <div key={stage.label} className="flex items-center justify-between border-b border-slate-100 pb-1.5 last:border-b-0">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
                  {stage.label}
                </span>
                <span className="font-bold tabular-nums text-slate-900">{stage.count}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Breakdown by Enquiry Type */}
      {metrics.byEnquiryType && metrics.byEnquiryType.length > 0 && (
        <Card className="bg-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900">
              Breakdown by Invoice Enquiry Type
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {metrics.byEnquiryType.map((item) => (
                <div
                  key={item.enquiryType}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 bg-slate-50/60"
                >
                  <span className="font-medium text-slate-800 truncate pr-2">
                    {getEnquiryTypeLabel(item.enquiryType, typeLabelMap)}
                  </span>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <Badge variant="outline" className="bg-white">
                      {item.count}
                    </Badge>
                    <span className="text-slate-600">${item.mrr.toFixed(0)}/mo</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Handler & Closer Accountability */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="bg-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[#095c7b]" />
              Currently Handling (Open Enquiries)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {metrics.byHandler.length === 0 ? (
              <p className="text-sm text-slate-500">No open enquiries in this period.</p>
            ) : (
              <div className="space-y-2">
                {metrics.byHandler.map((h) => (
                  <div
                    key={h.handler}
                    className="flex items-center justify-between text-xs border-b border-slate-100 pb-2 last:border-b-0"
                  >
                    <span className="font-medium text-slate-900">{h.handler}</span>
                    <div className="flex items-center gap-3 tabular-nums">
                      <Badge variant="outline">{h.openCount} open</Badge>
                      <span className="text-slate-600">${h.mrrAtStake.toFixed(2)}/mo</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-emerald-600" />
              Closed By (Completed Enquiries)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {metrics.byCloser.length === 0 ? (
              <p className="text-sm text-slate-500">No closed enquiries in this period.</p>
            ) : (
              <div className="space-y-2">
                {metrics.byCloser.map((c) => (
                  <div
                    key={c.closer}
                    className="flex items-center justify-between text-xs border-b border-slate-100 pb-2 last:border-b-0"
                  >
                    <span className="font-medium text-slate-900">{c.closer}</span>
                    <div className="flex items-center gap-2 tabular-nums">
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                        {c.savedCount} saved
                      </Badge>
                      {c.cancelledCount > 0 && (
                        <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200">
                          {c.cancelledCount} cancelled
                        </Badge>
                      )}
                      <span className="font-semibold text-slate-700">{c.saveRatePercent}%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Filterable Enquiry Reporting Ledger */}
      <Card className="bg-white overflow-hidden">
        <CardHeader className="pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-sm font-bold text-slate-900">
              Enquiry Reporting Ledger ({filteredRows.length})
            </CardTitle>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 w-full lg:w-auto">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search company..."
                  aria-label="Search report ledger by company"
                  className="pl-8 h-8 text-xs"
                />
              </div>
              <MultiSelectCombobox
                selected={enquiryTypeFilter}
                onSelectedChange={setEnquiryTypeFilter}
                options={
                  typeConfigs.length > 0
                    ? typeConfigs.map((t) => ({ value: t.key, label: t.label }))
                    : Object.entries(ENQUIRY_TYPE_LABELS).map(([value, label]) => ({
                        value,
                        label,
                      }))
                }
                placeholder="All Enquiry Types"
                searchPlaceholder="Search enquiry types..."
                sortAlphabetically={false}
              />
              <SearchableSelect
                value={colorFilter}
                onValueChange={setColorFilter}
                options={[
                  { value: 'all', label: 'All Outcome Colours' },
                  { value: 'green', label: 'Green — Saved (Same Rate)' },
                  { value: 'teal', label: 'Teal — Saved (Lower Rate)' },
                  { value: 'blue', label: 'Blue — Saved (Service Change)' },
                  { value: 'indigo', label: 'Indigo — Change of Service' },
                  { value: 'red', label: 'Red — Cancellation / Risk' },
                  { value: 'amber', label: 'Amber — In Progress' },
                  { value: 'slate', label: 'Slate — Not Actioned' },
                ]}
                placeholder="Outcome Colour"
              />
              <SearchableSelect
                value={handlerFilter}
                onValueChange={setHandlerFilter}
                options={handlerOptions}
                placeholder="Current Handler"
              />
              <SearchableSelect
                value={closerFilter}
                onValueChange={setCloserFilter}
                options={closerOptions}
                placeholder="Closed By"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredRows.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No enquiries match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-slate-500 uppercase">
                  <tr>
                    {(
                      [
                        { key: 'companyName', label: 'Customer', align: 'left' },
                        { key: 'enquiryType', label: 'Type / Channel', align: 'left' },
                        { key: 'status', label: 'Outcome / Status', align: 'left' },
                        { key: 'currentHandler', label: 'Current Handler', align: 'left' },
                        { key: 'closedBy', label: 'Closed By', align: 'left' },
                        { key: 'emailsSentCount', label: 'FS Template Emails', align: 'left' },
                        { key: 'callsMadeCount', label: 'Calls (Finance / Sarah)', align: 'left' },
                        { key: 'franchiseeChaseCount', label: 'Franchisee Chases', align: 'left' },
                        { key: 'monthlySpend', label: 'Monthly Spend', align: 'right' },
                        { key: 'createdAt', label: 'Created', align: 'left' },
                      ] as const
                    ).map((col) => {
                      const active = sortField === col.key;
                      const Icon = active ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
                      return (
                        <th key={col.key} className={`px-4 py-2.5 text-${col.align}`}>
                          <button
                            type="button"
                            onClick={() => toggleSort(col.key)}
                            className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                          >
                            <span>{col.label}</span>
                            <Icon className={`h-3 w-3 ${active ? 'text-[#095c7b]' : 'text-slate-400'}`} aria-hidden="true" />
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredRows.map((row) => {
                    const meta = getStatusMetadata(row.status);
                    return (
                      <tr key={row.id} className={meta.rowClass}>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{row.companyName}</div>
                          <div className="text-slate-500">{row.franchisee}</div>
                          {row.serviceChangeSummary && (
                            <div className="text-sky-700 mt-0.5">{row.serviceChangeSummary}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          <div className="flex flex-wrap items-center gap-1">
                            {row.channel === 'phone' ? (
                              <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                            ) : (
                              <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                            )}
                            {(row.enquiryTypes && row.enquiryTypes.length > 0
                              ? row.enquiryTypes
                              : [row.enquiryType]
                            ).map((t) => (
                              <Badge key={t} variant="outline" className="text-[10px] bg-white font-normal">
                                {getEnquiryTypeLabel(t, typeLabelMap)}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-col items-start gap-1">
                            <Badge className={meta.badgeClass}>{meta.label}</Badge>
                            {row.isParallelOwnership && (
                              <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium bg-indigo-50 text-indigo-800 border border-indigo-200">
                                Parallel: CS + Finance
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">
                          {row.currentHandler}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {row.closedBy || <span className="text-slate-400">Open</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-800 tabular-nums">
                            {row.emailsSentCount} {row.emailsSentCount === 1 ? 'email' : 'emails'}
                          </div>
                          {row.emailsSent.length > 0 && (
                            <div className="text-[11px] text-slate-500 space-y-0.5 mt-0.5">
                              {row.emailsSent.map((em) => (
                                <div key={em.id}>
                                  {em.templateLabel}
                                  {em.to ? ` (${em.to})` : ''}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-800 tabular-nums">
                            {row.callsMadeCount} {row.callsMadeCount === 1 ? 'call' : 'calls'}
                          </div>
                          {row.callsMade.length > 0 && (
                            <div className="text-[11px] text-slate-500 space-y-0.5 mt-0.5">
                              {row.callsMade.map((call) => (
                                <div key={call.id}>
                                  {call.callerName} ({call.callerRole})
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {(row.franchiseeChaseCount || 0) > 0 ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium bg-sky-50 text-sky-800 border border-sky-200">
                                Chased {row.franchiseeChaseCount}×
                              </span>
                              {row.lastFranchiseeChasedAt && (
                                <div className="text-[11px] text-slate-500 tabular-nums">
                                  Last {new Date(row.lastFranchiseeChasedAt).toLocaleDateString('en-AU')}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                          ${row.monthlySpend.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 tabular-nums">
                          {new Date(row.createdAt).toLocaleDateString('en-AU')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
