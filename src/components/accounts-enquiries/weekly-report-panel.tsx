'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { useToast } from '@/hooks/use-toast';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import {
  AccountsEnquiryTypeConfig,
  WeeklyEnquiryReportMetrics,
} from '@/lib/accounts-enquiry-types';
import {
  ENQUIRY_TYPE_LABELS,
  formatOwnerWithUserName,
  getEnquiryTypeLabel,
  getStatusMetadata,
} from '@/lib/accounts-enquiry-helper';
import {
  ExcelMasterReportTable,
  ReportScope,
  ReportSortField,
} from './excel-master-report-table';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingDown,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

type DatePreset = '7d' | '30d' | 'month' | 'custom';

function toDateInputValue(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function WeeklyReportPanel() {
  const { toast } = useToast();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Accounts Enquiries Weekly Report');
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
  const [reportScope, setReportScope] = useState<ReportScope>('all');
  const [enquiryTypeFilter, setEnquiryTypeFilter] = useState<string[]>([]);
  const [typeConfigs, setTypeConfigs] = useState<AccountsEnquiryTypeConfig[]>([]);
  const [colorFilter, setColorFilter] = useState('all');
  const [handlerFilter, setHandlerFilter] = useState('all');
  const [closerFilter, setCloserFilter] = useState('all');
  const [sortField, setSortField] = useState<ReportSortField>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleSort = (field: ReportSortField) => {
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
    const grant = exportAccess.getApprovedGrant('Accounts Enquiries Weekly CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Accounts Enquiries Weekly CSV', `Range: ${startDate} to ${endDate}`);
      return;
    }
    const fmtCsvDate = (iso?: string) => (iso ? iso.slice(0, 10) : '');
    const rows = [
      [
        'ID',
        'Company Name',
        'Franchisee',
        'Contact Person',
        'Enquiry Types',
        'Invoice #',
        'AVE Inv Value (Ex Fuel & GST)',
        'Surcharge billed (est.)',
        'Large account ($500+)',
        'Contact method',
        'Date of 1st customer contact',
        'Template sent',
        'Date accounts replied',
        'Working days to reply',
        'Date 22.8% offer sent',
        'Customer response',
        'Date escalated to Sarah',
        'Escalation reason',
        'Sarah contact attempts',
        'Sarah outcome',
        'Final surcharge %',
        'Other price / service reduction per month ($)',
        'One-Off Credit Issued ($)',
        'Fuel surcharge conceded per month',
        'Total conceded per month',
        'Date of Latest correspondence',
        'Franchisee Chases',
        'Email link',
        'Date Invoice Paid',
        'Current owner',
        'Status',
        'Days open',
        'PP PIC',
        'Next step / comments',
      ],
      ...filteredRows.map((r) => [
        r.netsuiteId || '',
        r.companyName,
        r.franchisee,
        r.contactName || '',
        (r.enquiryTypes || [r.enquiryType])
          .map((t) => getEnquiryTypeLabel(t, typeLabelMap))
          .join(', '),
        r.invoiceNumber || '',
        String(r.aveInvValueExFuelGst ?? 0),
        r.isFuelSurcharge ? String(r.surchargeBilledEst ?? 0) : '',
        r.isHighValue500Plus ? 'Yes' : 'No',
        r.channel,
        fmtCsvDate(r.firstCustomerContactAt),
        r.templateSentLabel || '',
        fmtCsvDate(r.firstAccountsReplyAt),
        r.workingDaysToReply !== null ? String(r.workingDaysToReply) : '',
        r.isFuelSurcharge ? fmtCsvDate(r.offerSentAt) : '',
        r.customerResponseLabel || '',
        fmtCsvDate(r.dateEscalatedToSarah),
        r.escalationReasonLabel || '',
        r.sarahAttemptCount > 0 ? `${r.sarahAttemptCount}/3` : '',
        r.sarahOutcomeLabel || '',
        r.isFuelSurcharge && r.finalSurchargeRate !== undefined
          ? `${r.finalSurchargeRate.toFixed(2)}%`
          : '',
        String(r.otherMonthlyReduction || 0),
        String(r.creditIssuedAmount || 0),
        r.isFuelSurcharge ? String(r.fuelSurchargeConcededPerMonth || 0) : '0',
        String(r.totalConcededPerMonth || 0),
        fmtCsvDate(r.latestCorrespondenceAt),
        String(r.franchiseeChaseCount || 0),
        r.emailThreadUrl || '',
        fmtCsvDate(r.dateInvoicePaid),
        r.closedAt
          ? formatOwnerWithUserName('Closed', r.closedBy || r.currentHandler)
          : formatOwnerWithUserName(r.owner, r.currentHandler),
        r.dateInvoicePaid
          ? 'Closed - invoice paid'
          : getStatusMetadata(r.status).label,
        r.daysOpen !== null ? String(r.daysOpen) : '',
        r.ppPic || '',
        r.nextStepComments || '',
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `accounts-enquiries-excel-master-${startDate}-to-${endDate}.csv`;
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
      if (reportScope === 'fuel_surcharge' && !r.isFuelSurcharge) return false;
      if (reportScope === 'other' && r.isFuelSurcharge) return false;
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
  }, [metrics, reportScope, ledgerSearch, enquiryTypeFilter, colorFilter, handlerFilter, closerFilter, sortField, sortDir, typeLabelMap]);

  const scopeCounts = useMemo(() => {
    const rows = metrics?.enquiryRows || [];
    let fuel = 0;
    let other = 0;
    for (const r of rows) {
      if (r.isFuelSurcharge) fuel += 1;
      else other += 1;
    }
    return { all: rows.length, fuel, other };
  }, [metrics]);

  const hasActiveFilters =
    ledgerSearch.trim().length > 0 ||
    enquiryTypeFilter.length > 0 ||
    colorFilter !== 'all' ||
    handlerFilter !== 'all' ||
    closerFilter !== 'all';

  const clearFilters = () => {
    setLedgerSearch('');
    setEnquiryTypeFilter([]);
    setColorFilter('all');
    setHandlerFilter('all');
    setCloserFilter('all');
  };

  if (loading && !metrics) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading accounts enquiries report">
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 rounded-md bg-slate-200" />
            <div className="h-8 w-24 rounded-md bg-slate-100" />
            <div className="h-8 w-24 rounded-md bg-slate-100" />
            <div className="h-8 w-36 rounded-md bg-slate-100 ml-2" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 rounded-md bg-slate-100" />
            <div className="h-8 w-32 rounded-md bg-slate-200" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5 animate-pulse">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-sm space-y-2.5">
              <div className="h-3 w-20 rounded bg-slate-200" />
              <div className="h-7 w-16 rounded bg-slate-200" />
              <div className="h-3 w-28 rounded bg-slate-100" />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-sm space-y-3 animate-pulse">
          <div className="h-5 w-48 rounded bg-slate-200" />
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-11 w-full rounded-lg bg-slate-100" />
          ))}
        </div>
      </div>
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
              className="cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              className="cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
              {exportAccess.canExport || exportAccess.getApprovedGrant('Accounts Enquiries Weekly CSV')
                ? 'Export Excel CSV'
                : 'Request Export'}
            </Button>
            <Button
              size="sm"
              className="bg-[#095c7b] hover:bg-[#07475f] text-white cursor-pointer"
              onClick={handleSendReport}
              disabled={sending}
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden="true" />
              ) : (
                <Mail className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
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
                {metrics.parallelOwnershipCount} shared (CS + Finance)
              </p>
            )}
            {(metrics.totalOneOffCreditsIssued || 0) > 0 && (
              <p className="text-[11px] text-emerald-700 font-medium mt-0.5 tabular-nums">
                ${metrics.totalOneOffCreditsIssued?.toFixed(2)} one-off credits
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

        <Card className="bg-white border-slate-200/90 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900">
              Open Enquiries by Stage
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {(() => {
              const stages = [
                { label: 'Not Actioned', count: metrics.funnelCounts.byOpenStage.notActioned, dot: 'bg-slate-400', bar: 'bg-slate-400' },
                { label: 'Accounts Explaining', count: metrics.funnelCounts.byOpenStage.explaining, dot: 'bg-amber-400', bar: 'bg-amber-400' },
                { label: 'Offer Sent (Awaiting Reply)', count: metrics.funnelCounts.byOpenStage.offerSent, dot: 'bg-amber-500', bar: 'bg-amber-500' },
                { label: 'CS Follow-up (Sarah • 1–3 Attempts)', count: metrics.funnelCounts.byOpenStage.sarahFollowup, dot: 'bg-orange-500', bar: 'bg-orange-500' },
                { label: 'Franchisee Follow-up', count: metrics.funnelCounts.byOpenStage.franchiseeFollowup, dot: 'bg-yellow-500', bar: 'bg-yellow-500' },
                { label: 'CS Escalated (Pending)', count: metrics.funnelCounts.byOpenStage.csPending, dot: 'bg-rose-500', bar: 'bg-rose-500' },
              ];
              const maxStage = Math.max(1, ...stages.map((s) => s.count));
              return stages.map((stage) => (
                <div key={stage.label} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-slate-700 font-medium">
                      <span className={`h-2 w-2 rounded-full ${stage.dot}`} aria-hidden="true" />
                      {stage.label}
                    </span>
                    <span className="font-bold tabular-nums text-slate-900">{stage.count}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${stage.bar}`}
                      style={{ width: `${Math.round((stage.count / maxStage) * 100)}%` }}
                    />
                  </div>
                </div>
              ));
            })()}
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
      <Card className="bg-white border-slate-200/90 shadow-sm overflow-hidden">
        <CardHeader className="pb-4 border-b border-slate-100 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  Enquiry Reporting Ledger
                  <span className="ml-2 text-xs font-semibold text-slate-500 tabular-nums">
                    ({filteredRows.length})
                  </span>
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any row chevron to inspect full SLA, escalation, and concession audit details.
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Report enquiry scope"
              className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200 text-xs"
            >
              {(
                [
                  { id: 'all', label: 'All Enquiries', count: scopeCounts.all },
                  { id: 'fuel_surcharge', label: 'Fuel Surcharge', count: scopeCounts.fuel },
                  { id: 'other', label: 'Other Invoice Enquiries', count: scopeCounts.other },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={reportScope === tab.id}
                  onClick={() => setReportScope(tab.id)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                    reportScope === tab.id
                      ? 'bg-[#095c7b] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                      reportScope === tab.id
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center gap-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 flex-1">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <Input
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search company, franchisee..."
                  aria-label="Search report ledger by company or franchisee"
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

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                className="h-8 px-2.5 text-xs text-slate-600 hover:text-slate-900 shrink-0 cursor-pointer"
              >
                <X className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                Clear filters
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredRows.length === 0 ? (
            <div className="py-14 px-4 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700">
                No enquiries match the selected filters in this date range.
              </p>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={clearFilters}
                  className="cursor-pointer"
                >
                  Reset filters
                </Button>
              )}
            </div>
          ) : (
            <ExcelMasterReportTable
              rows={filteredRows}
              scope={reportScope}
              typeLabelMap={typeLabelMap}
              sortField={sortField}
              sortDir={sortDir}
              onSort={toggleSort}
            />
          )}
        </CardContent>
      </Card>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
