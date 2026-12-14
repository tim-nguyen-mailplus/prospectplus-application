'use client';

import * as React from 'react';
import Link from 'next/link';
import { format, subDays } from 'date-fns';
import {
  AlertTriangle,
  Bot,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  PhoneCall,
  Search,
  UserCheck,
  Users,
  Volume2,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { TelcodeCallReportRow, TelcodeCallsReportResponse } from '@/services/telcode-reporting-server';

interface TelcodeFilterState {
  fromDate: string;
  toDate: string;
  priority: string;
  messageTeam: string;
  matchStatus: 'all' | 'matched' | 'unassigned';
  search: string;
}

export default function TelcodeCallsClient() {
  const initialFilters = React.useMemo<TelcodeFilterState>(() => {
    const today = new Date();
    return {
      fromDate: format(subDays(today, 14), 'yyyy-MM-dd'),
      toDate: format(today, 'yyyy-MM-dd'),
      priority: 'all',
      messageTeam: 'all',
      matchStatus: 'all',
      search: '',
    };
  }, []);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<TelcodeFilterState>(initialFilters);

  const [report, setReport] = React.useState<TelcodeCallsReportResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [selectedCall, setSelectedCall] = React.useState<TelcodeCallReportRow | null>(null);

  const fetchReport = React.useCallback(async (filters: TelcodeFilterState) => {
    setLoading(true);
    setError(null);
    try {
      const fromIso = new Date(`${filters.fromDate}T00:00:00`).toISOString();
      const toIso = new Date(`${filters.toDate}T23:59:59`).toISOString();
      const params = new URLSearchParams({
        from: fromIso,
        to: toIso,
        priority: filters.priority,
        messageTeam: filters.messageTeam,
        matchStatus: filters.matchStatus,
        search: filters.search,
      });
      const res = await fetch(`/api/reports/telcode-calls?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to load Telcode calls report');
      }
      setReport(json);
    } catch (err: any) {
      setError(err?.message || 'Failed to load Telcode calls report');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchReport(appliedFilters);
  }, [appliedFilters, fetchReport]);

  const handleApply = () => {
    applyFilters();
  };

  const handleReset = () => {
    resetFilters();
  };

  const handleExportCsv = () => {
    if (!report?.calls?.length) return;
    const headers = [
      'Date',
      'Direction',
      'User / Agent',
      'Call ID',
      'Caller Name',
      'External Number',
      'Callback Number',
      'Business Name',
      'Matched Entity',
      'Matched Type',
      'Priority',
      'Message Team',
      'Call Reason',
      'Duration (s)',
      'Summary',
    ];
    const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...report.calls.map((c) =>
        [
          c.date,
          c.direction,
          c.author,
          c.callId,
          c.callerName,
          c.callerNumber,
          c.callbackNumber,
          c.businessName,
          c.matchedEntityName || '',
          c.matchedEntityType,
          c.priority,
          c.messageTeam,
          c.callReason,
          c.durationSeconds,
          c.summary,
        ]
          .map(escape)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `telcode-calls-report-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const priorityOptions = React.useMemo(
    () => [
      { value: 'all', label: 'All Priorities' },
      ...(report?.availablePriorities || []).map((p) => ({ value: p, label: p })),
    ],
    [report?.availablePriorities]
  );

  const teamOptions = React.useMemo(
    () => [
      { value: 'all', label: 'All Teams' },
      ...(report?.availableTeams || []).map((t) => ({ value: t, label: t })),
    ],
    [report?.availableTeams]
  );

  const matchStatusOptions = [
    { value: 'all', label: 'All Call Records' },
    { value: 'matched', label: 'Matched to Lead / Company' },
    { value: 'unassigned', label: 'Unassigned' },
  ];

  const getEntityHref = (row: TelcodeCallReportRow) => {
    if (!row.matchedEntityId) return null;
    if (row.matchedEntityType === 'companies') return `/companies/${row.matchedEntityId}`;
    if (row.matchedEntityType === 'leads') return `/leads/${row.matchedEntityId}`;
    return null;
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <PageHeader
        title="Telcode & Virtual Assistant Calls"
        description="Inbound AI assistant & Telcode webhook calls matched by normalized Australian phone number (+61 / 04) against ProspectPlus leads and companies."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="bg-white">
              <Link href="/calls">
                <PhoneCall className="h-4 w-4 mr-1.5" />
                Unified Calls Report
              </Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={!report?.calls?.length}
              className="bg-white"
            >
              <Download className="h-4 w-4 mr-1.5" />
              Export CSV
            </Button>
          </div>
        }
      />

      {/* Filter Bar */}
      <Card className="bg-white shadow-sm border-slate-200/80">
        <CardContent className="pt-5 pb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                From Date
              </label>
              <Input
                type="date"
                value={draftFilters.fromDate}
                onChange={(e) => updateDraftFilter('fromDate', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                To Date
              </label>
              <Input
                type="date"
                value={draftFilters.toDate}
                onChange={(e) => updateDraftFilter('toDate', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-slate-500" />
                Priority
              </label>
              <SearchableSelect
                value={draftFilters.priority}
                onValueChange={(v) => updateDraftFilter('priority', v || 'all')}
                options={priorityOptions}
                placeholder="All Priorities"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-slate-500" />
                Message Team
              </label>
              <SearchableSelect
                value={draftFilters.messageTeam}
                onValueChange={(v) => updateDraftFilter('messageTeam', v || 'all')}
                options={teamOptions}
                placeholder="All Teams"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-slate-500" />
                CRM Match Status
              </label>
              <SearchableSelect
                value={draftFilters.matchStatus}
                onValueChange={(v) =>
                  updateDraftFilter('matchStatus', (v as TelcodeFilterState['matchStatus']) || 'all')
                }
                options={matchStatusOptions}
                placeholder="All Call Records"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Search
              </label>
              <Input
                placeholder="Phone, business, reason..."
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
              />
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <ApplyFiltersButton
              onApply={handleApply}
              onReset={handleReset}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={loading}
            />
          </div>
        </CardContent>
      </Card>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-white shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider flex items-center justify-between">
              Total Telcode Calls
              <Bot className="h-4 w-4 text-[#095c7b]" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{report?.summary.totalCalls ?? 0}</div>
          </CardContent>
        </Card>

        <Card className="bg-white shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider flex items-center justify-between">
              Urgent Priority
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-700">{report?.summary.urgentCalls ?? 0}</div>
          </CardContent>
        </Card>

        <Card className="bg-white shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider flex items-center justify-between">
              Matched to CRM Profile
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{report?.summary.matchedCalls ?? 0}</div>
          </CardContent>
        </Card>

        <Card className="bg-white shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase tracking-wider flex items-center justify-between">
              Unassigned Calls
              <Building2 className="h-4 w-4 text-amber-600" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">{report?.summary.unassignedCalls ?? 0}</div>
          </CardContent>
        </Card>
      </div>

      {/* Results Table */}
      <Card className="bg-white shadow-sm">
        <CardContent className="p-0">
          {error ? (
            <div className="p-6 text-sm text-rose-600">{error}</div>
          ) : loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading Telcode call records...</div>
          ) : !report?.calls?.length ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No Telcode webhook call records found for the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Date / Time</th>
                    <th className="text-left px-4 py-3 font-semibold">Direction &amp; User / Agent</th>
                    <th className="text-left px-4 py-3 font-semibold">External Contact &amp; Number</th>
                    <th className="text-left px-4 py-3 font-semibold">Business / CRM Profile</th>
                    <th className="text-left px-4 py-3 font-semibold">Team &amp; Priority</th>
                    <th className="text-left px-4 py-3 font-semibold">Reason &amp; Summary</th>
                    <th className="text-left px-4 py-3 font-semibold">Duration</th>
                    <th className="text-right px-4 py-3 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.calls.map((row) => {
                    const href = getEntityHref(row);
                    const isUrgent = row.priority.toUpperCase() === 'URGENT';
                    const isOutbound = row.direction === 'outbound';
                    return (
                      <tr key={row.callId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                          {row.date ? format(new Date(row.date), 'dd MMM yyyy, HH:mm') : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant="outline"
                            className={
                              isOutbound
                                ? 'text-[11px] bg-blue-50 text-blue-700 border-blue-200'
                                : 'text-[11px] bg-emerald-50 text-emerald-700 border-emerald-200'
                            }
                          >
                            {isOutbound ? 'Outbound' : 'Inbound'}
                          </Badge>
                          <div className="text-xs font-medium text-slate-800 mt-1">
                            {row.author || row.aiAgentName || 'Telcode'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {row.callerName || row.matchedEntityName || (isOutbound ? 'Called Contact' : 'Unknown Caller')}
                          </div>
                          <div className="text-xs text-slate-500 font-mono">{row.callerNumber || row.callbackNumber || '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {row.matchedEntityName || row.businessName || 'Unmatched'}
                          </div>
                          {href ? (
                            <Link
                              href={href}
                              className="inline-flex items-center gap-1 text-xs text-[#095c7b] hover:underline mt-0.5"
                            >
                              View {row.matchedEntityType === 'companies' ? 'Company' : 'Lead'}
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          ) : (
                            <Badge variant="outline" className="text-[11px] bg-amber-50 text-amber-800 border-amber-200 mt-0.5">
                              Unassigned
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 space-y-1">
                          {row.priority && (
                            <Badge
                              variant={isUrgent ? 'destructive' : 'secondary'}
                              className="text-[11px] mr-1"
                            >
                              {row.priority}
                            </Badge>
                          )}
                          {row.messageTeam && (
                            <div className="text-xs text-slate-600">{row.messageTeam}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 max-w-md">
                          {row.callReason && (
                            <div className="text-xs font-semibold text-slate-800">{row.callReason}</div>
                          )}
                          <div className="text-xs text-slate-600 line-clamp-2">{row.summary || '—'}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                          {row.durationLabel || `${row.durationSeconds}s`}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setSelectedCall(row)}
                          >
                            <FileText className="h-3.5 w-3.5 mr-1" />
                            Inspect
                          </Button>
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

      {/* Transcript & Recording Dialog */}
      <Dialog open={Boolean(selectedCall)} onOpenChange={(open) => !open && setSelectedCall(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {selectedCall && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span>{selectedCall.businessName || selectedCall.callerName || selectedCall.callerNumber}</span>
                  {selectedCall.priority && (
                    <Badge variant={selectedCall.priority.toUpperCase() === 'URGENT' ? 'destructive' : 'secondary'}>
                      {selectedCall.priority}
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription>
                  {selectedCall.direction === 'outbound' ? 'Outbound' : 'Inbound'} • User/Agent: {selectedCall.author || selectedCall.aiAgentName || 'Telcode'} • Call ID: {selectedCall.callId}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">Caller Number</div>
                    <div className="font-mono">{selectedCall.callerNumber || '—'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Callback Number</div>
                    <div className="font-mono">{selectedCall.callbackNumber || '—'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Message Team</div>
                    <div>{selectedCall.messageTeam || '—'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Call Reason</div>
                    <div>{selectedCall.callReason || '—'}</div>
                  </div>
                </div>

                {selectedCall.recordingUrl && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Volume2 className="h-3.5 w-3.5" />
                      Call Recording
                    </div>
                    <audio controls src={selectedCall.recordingUrl} className="w-full" />
                  </div>
                )}

                {selectedCall.summary && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-slate-700">AI Summary</div>
                    <p className="text-slate-700 bg-slate-50 p-3 rounded-md border border-slate-200">
                      {selectedCall.summary}
                    </p>
                  </div>
                )}

                {selectedCall.transcript && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-slate-700">Transcript</div>
                    <pre className="whitespace-pre-wrap text-xs text-slate-700 bg-slate-50 p-3 rounded-md border border-slate-200 font-sans leading-relaxed">
                      {selectedCall.transcript}
                    </pre>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
