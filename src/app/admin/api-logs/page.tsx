'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Eye,
  RefreshCw,
  Search,
  ShieldAlert,
  Terminal,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { PageHeader } from '@/components/ui/page-header';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ExternalApiLogItem {
  id: string;
  method: string | null;
  endpoint: string | null;
  route: string | null;
  companyId: string | null;
  query: Record<string, string>;
  body: any;
  statusCode: number | null;
  outcome: string | null;
  userAgent: string | null;
  createdAtIso: string | null;
}

interface ApiLogFilters {
  route: string;
  method: string;
  statusCode: string;
  search: string;
  limit: string;
}

const INITIAL_FILTERS: ApiLogFilters = {
  route: '/api/telcode/caller-lookup',
  method: 'all',
  statusCode: 'all',
  search: '',
  limit: '50',
};

const ROUTE_OPTIONS = [
  { value: 'all', label: 'All Routes' },
  { value: '/api/telcode/caller-lookup', label: '/api/telcode/caller-lookup (Chloe Lookup)' },
  { value: '/api/v1/companies', label: '/api/v1/companies' },
  { value: '/api/companies', label: '/api/companies' },
];

const METHOD_OPTIONS = [
  { value: 'all', label: 'All Methods' },
  { value: 'POST', label: 'POST' },
  { value: 'GET', label: 'GET' },
  { value: 'PATCH', label: 'PATCH' },
  { value: 'PUT', label: 'PUT' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All Status Codes' },
  { value: '200', label: '200 OK' },
  { value: '400', label: '400 Bad Request' },
  { value: '401', label: '401 Unauthorized' },
  { value: '403', label: '403 Forbidden' },
  { value: '500', label: '500 Server Error' },
];

const LIMIT_OPTIONS = [
  { value: '25', label: '25 logs' },
  { value: '50', label: '50 logs' },
  { value: '100', label: '100 logs' },
  { value: '200', label: '200 logs' },
];

function formatTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-AU', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Australia/Sydney',
  });
}

function getStatusBadge(statusCode: number | null) {
  if (statusCode === null || statusCode === undefined) {
    return <Badge variant="outline">Unknown</Badge>;
  }
  if (statusCode >= 200 && statusCode < 300) {
    return (
      <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-50">
        {statusCode}
      </Badge>
    );
  }
  if (statusCode >= 400 && statusCode < 500) {
    return (
      <Badge className="bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-50">
        {statusCode}
      </Badge>
    );
  }
  return (
    <Badge className="bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-50">
      {statusCode}
    </Badge>
  );
}

function extractCallerSummary(log: ExternalApiLogItem): string {
  const q = log.query || {};
  const b = log.body && typeof log.body === 'object' ? log.body : {};
  const reqObj = b.request && typeof b.request === 'object' ? b.request : b;
  const phone =
    q.caller_number ||
    q.phone ||
    q.from ||
    q.caller ||
    q.number ||
    reqObj.caller_number ||
    reqObj.phone ||
    reqObj.from ||
    reqObj.caller ||
    reqObj.number ||
    '';

  return typeof phone === 'string' && phone.trim() ? phone.trim() : '—';
}

export default function AdminApiLogsPage() {
  const { user, loading: authLoading, isSuperAdmin } = useAuth();
  const hasSuperAdminAccess = Boolean(
    isSuperAdmin || (user?.uid && SUPER_ADMIN_UIDS.includes(user.uid))
  );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<ApiLogFilters>(INITIAL_FILTERS);

  const [logs, setLogs] = useState<ExternalApiLogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<ExternalApiLogItem | null>(null);

  const fetchLogs = useCallback(
    async (filters: ApiLogFilters) => {
      if (!user || !hasSuperAdminAccess) return;
      setLoading(true);
      setError(null);
      try {
        const token = await user.getIdToken();
        const params = new URLSearchParams();
        params.set('limit', filters.limit || '50');
        if (filters.route && filters.route !== 'all') params.set('route', filters.route);
        if (filters.method && filters.method !== 'all') params.set('method', filters.method);
        if (filters.statusCode && filters.statusCode !== 'all') {
          params.set('statusCode', filters.statusCode);
        }
        if (filters.search.trim()) params.set('search', filters.search.trim());

        const res = await fetch(`/api/admin/external-api-logs?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || data.error || 'Failed to load API logs.');
        }
        setLogs(Array.isArray(data.logs) ? data.logs : []);
      } catch (err: any) {
        setError(err?.message || 'Failed to load API logs.');
      } finally {
        setLoading(false);
      }
    },
    [user, hasSuperAdminAccess]
  );

  useEffect(() => {
    if (!authLoading && hasSuperAdminAccess) {
      void fetchLogs(appliedFilters);
    }
  }, [authLoading, hasSuperAdminAccess, appliedFilters, fetchLogs]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-6">
        <div className="max-w-7xl mx-auto bg-white rounded-xl border border-slate-200 p-8 text-sm text-slate-600">
          Checking permissions...
        </div>
      </div>
    );
  }

  if (!hasSuperAdminAccess) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-6">
        <div className="max-w-3xl mx-auto bg-white rounded-xl border border-rose-200 p-8 flex items-start gap-4 shadow-sm">
          <ShieldAlert className="h-6 w-6 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Super Admin Access Required</h2>
            <p className="text-sm text-slate-600 mt-1">
              External API request logs are restricted to Super Administrators.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const matchedCount = logs.filter((l) => l.statusCode === 200 && String(l.outcome || '').startsWith('matched:')).length;
  const errorCount = logs.filter((l) => (l.statusCode ?? 0) >= 400).length;

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <PageHeader
          eyebrow={
            <Badge className="bg-[#1A3D33]/10 text-[#1A3D33] border-[#1A3D33]/20 hover:bg-[#1A3D33]/10">
              Super Admin Monitoring
            </Badge>
          }
          title="External API & Webhook Logs"
          description="Monitor incoming requests to ProspectPlus external endpoints, including Telcode/Chloe caller lookups, response status codes, latency, and matched records."
          actions={
            <Button
              variant="outline"
              size="sm"
              className="bg-white"
              onClick={() => void fetchLogs(appliedFilters)}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          }
        />

        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Visible Requests
              </p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">{logs.length}</p>
            </div>
            <Activity className="h-5 w-5 text-[#1A3D33]" />
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Matched Lookups
              </p>
              <p className="text-2xl font-semibold text-emerald-700 mt-1">{matchedCount}</p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                4xx / 5xx Errors
              </p>
              <p className="text-2xl font-semibold text-rose-700 mt-1">{errorCount}</p>
            </div>
            <XCircle className="h-5 w-5 text-rose-600" />
          </div>
        </div>

        {/* Staged Filter Bar */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-slate-500" />
                Endpoint Route
              </label>
              <SearchableSelect
                value={draftFilters.route}
                onValueChange={(val) => updateDraftFilter('route', val)}
                options={ROUTE_OPTIONS}
                placeholder="Select route"
                searchPlaceholder="Search route..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                Method
              </label>
              <SearchableSelect
                value={draftFilters.method}
                onValueChange={(val) => updateDraftFilter('method', val)}
                options={METHOD_OPTIONS}
                placeholder="All Methods"
                searchPlaceholder="Search method..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                Status Code
              </label>
              <SearchableSelect
                value={draftFilters.statusCode}
                onValueChange={(val) => updateDraftFilter('statusCode', val)}
                options={STATUS_OPTIONS}
                placeholder="All Status Codes"
                searchPlaceholder="Search status..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                Limit
              </label>
              <SearchableSelect
                value={draftFilters.limit}
                onValueChange={(val) => updateDraftFilter('limit', val)}
                options={LIMIT_OPTIONS}
                placeholder="50 logs"
                searchPlaceholder="Search limit..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Search (Phone / Business / Outcome)
              </label>
              <Input
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                placeholder="e.g. 0412345678 or Parcel Post"
                className="h-9"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              onReset={() => resetFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={loading}
              showReset
            />
          </div>
        </div>

        {/* Logs Table */}
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          {error && (
            <div className="p-4 bg-rose-50 border-b border-rose-200 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Timestamp (AEST/AEDT)</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Caller / Input</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && logs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      Loading API logs...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      No API logs found matching the current filters.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                        {formatTimestamp(log.createdAtIso)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Badge variant="outline" className="font-mono text-xs">
                          {log.method || '—'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {log.route || log.endpoint || '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {getStatusBadge(log.statusCode)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-800">
                        {extractCallerSummary(log)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 max-w-md truncate">
                        {log.outcome || '—'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedLog(log)}
                          className="h-8 px-2.5 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5 mr-1" />
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Payload Inspection Dialog */}
      <Dialog open={Boolean(selectedLog)} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span>API Request Log</span>
              {selectedLog && getStatusBadge(selectedLog.statusCode)}
            </DialogTitle>
            <DialogDescription>
              {selectedLog?.method} {selectedLog?.endpoint || selectedLog?.route} •{' '}
              {formatTimestamp(selectedLog?.createdAtIso || null)}
            </DialogDescription>
          </DialogHeader>

          {selectedLog && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div>
                  <span className="font-semibold text-slate-600 block">Outcome</span>
                  <span className="text-slate-900">{selectedLog.outcome || '—'}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-600 block">Company ID</span>
                  <span className="font-mono text-slate-900">{selectedLog.companyId || '—'}</span>
                </div>
                <div className="col-span-2">
                  <span className="font-semibold text-slate-600 block">User-Agent</span>
                  <span className="font-mono text-slate-900 break-all">
                    {selectedLog.userAgent || '—'}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="font-semibold text-slate-700 mb-1.5">Query Parameters</h4>
                <pre className="bg-slate-950 text-slate-100 p-3 rounded-lg overflow-x-auto font-mono text-[11px]">
                  {JSON.stringify(selectedLog.query || {}, null, 2)}
                </pre>
              </div>

              <div>
                <h4 className="font-semibold text-slate-700 mb-1.5">Request / Response Payload</h4>
                <pre className="bg-slate-950 text-slate-100 p-3 rounded-lg overflow-x-auto font-mono text-[11px]">
                  {JSON.stringify(selectedLog.body ?? null, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
