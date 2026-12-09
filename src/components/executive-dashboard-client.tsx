"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { authFetch } from '@/lib/auth-fetch';
import { startOfMonth, endOfMonth } from 'date-fns';
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronRight,
  DollarSign,
  FileSpreadsheet,
  RefreshCw,
  Scan,
  TrendingDown,
  TrendingUp,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PercentageLoader } from '@/components/ui/percentage-loader';
import { ScansReportingClient } from '@/components/scans/scans-reporting-client';
import { getStatusColor } from '@/lib/status-colors';
import {
  CLICKABLE_LEAD_STATUSES,
  type ExecutiveDashboardPayload,
  type LeadStatusBucket,
} from '@/lib/executive-dashboard-helper';

const FALLBACK_STATUS_COLORS = [
  '#095c7b',
  '#10b981',
  '#f59e0b',
  '#0ea5e9',
  '#8b5cf6',
  '#e11d48',
  '#64748b',
];

const audFormatter = new Intl.NumberFormat('en-AU', {
  style: 'currency',
  currency: 'AUD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatAud(value: number): string {
  return audFormatter.format(Number(value) || 0);
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

const CLIENT_CACHE_TTL_MS = 3 * 60 * 1000;

export default function ExecutiveDashboardClient() {
  const { userProfile, loading: authLoading } = useAuth();
  const [gstMode, setGstMode] = useState<'ex' | 'inc'>('ex');
  const [loading, setLoading] = useState(true);
  const [fetchProgress, setFetchProgress] = useState(15);
  const [refreshing, setRefreshing] = useState(false);
  const [isCached, setIsCached] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ExecutiveDashboardPayload | null>(null);
  const [selectedStatusBucket, setSelectedStatusBucket] = useState<LeadStatusBucket | null>(null);
  const [movementModalType, setMovementModalType] = useState<'signed' | 'cancelled' | null>(null);
  const [showPriorCreditDetails, setShowPriorCreditDetails] = useState(false);

  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const currentMonthRange = useMemo(() => {
    const now = new Date();
    return {
      from: startOfMonth(now),
      to: endOfMonth(now),
    };
  }, []);

  const cacheStorageKey = userProfile?.uid
    ? `exec_dashboard_v9:${currentMonthKey}:${userProfile.uid}`
    : null;

  const fetchDashboard = useCallback(
    async (forceRefresh = false, silentBackground = false) => {
      if (!userProfile?.uid) return;
      if (forceRefresh) {
        setRefreshing(true);
        if (cacheStorageKey && typeof window !== 'undefined') {
          try {
            window.sessionStorage.removeItem(cacheStorageKey);
          } catch {
            // Ignore sessionStorage errors
          }
        }
      } else if (!silentBackground) {
        setLoading(true);
        setFetchProgress(20);
      }
      setError(null);

      try {
        const params = new URLSearchParams({
          month: currentMonthKey,
        });
        if (forceRefresh) params.set('refresh', '1');

        if (!silentBackground) setFetchProgress(45);
        const res = await authFetch(`/api/admin/executive-dashboard?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!silentBackground) setFetchProgress(80);
        const json = await res.json();
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || 'Failed to load executive dashboard data.');
        }

        const payload = json.data as ExecutiveDashboardPayload;
        const servedFromCache = Boolean(json.cached);
        setData(payload);
        setIsCached(servedFromCache);
        if (!silentBackground) setFetchProgress(100);

        if (cacheStorageKey && typeof window !== 'undefined') {
          try {
            window.sessionStorage.setItem(
              cacheStorageKey,
              JSON.stringify({ savedAt: Date.now(), payload, cached: servedFromCache })
            );
          } catch {
            // Ignore sessionStorage quota errors
          }
        }
      } catch (err: any) {
        if (!silentBackground) {
          setError(err?.message || 'Unable to load executive dashboard.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [cacheStorageKey, currentMonthKey, userProfile?.uid]
  );

  useEffect(() => {
    if (authLoading || !userProfile?.uid) return;

    if (cacheStorageKey && typeof window !== 'undefined') {
      try {
        const raw = window.sessionStorage.getItem(cacheStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            savedAt: number;
            payload: ExecutiveDashboardPayload;
            cached?: boolean;
          };
          const age = Date.now() - Number(parsed?.savedAt || 0);
          if (parsed?.payload && age < CLIENT_CACHE_TTL_MS) {
            setData(parsed.payload);
            setIsCached(true);
            setLoading(false);
            if (age > 60_000) {
              fetchDashboard(false, true);
            }
            return;
          }
        }
      } catch {
        // Ignore malformed cache
      }
    }

    fetchDashboard(false, false);
  }, [authLoading, userProfile?.uid, cacheStorageKey, fetchDashboard]);

  if (loading || authLoading) {
    return (
      <PercentageLoader
        value={fetchProgress}
        label="Loading Executive Dashboard..."
        sublabel="Reconciling invoices, franchisee bills, credit memos, leads & cancellations..."
      />
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-[1440px] mx-auto">
        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white">
          <CardContent className="p-8 text-center space-y-4">
            <h1 className="text-xl font-bold text-slate-900">Executive Dashboard</h1>
            <p className="text-sm text-rose-600">{error || 'No dashboard data available.'}</p>
            <Button
              type="button"
              onClick={() => fetchDashboard(true)}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white rounded-xl cursor-pointer"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const fin = data.financial;
  const leads = data.leads;
  const movement = data.customerMovement;

  const grossInvoiced = gstMode === 'ex' ? fin.grossInvoicedExGst : fin.grossInvoicedIncGst;
  const creditMemos = gstMode === 'ex' ? fin.creditMemosExGst : fin.creditMemosIncGst;
  const netRevenue = gstMode === 'ex' ? fin.netRevenueExGst : fin.netRevenueIncGst;

  const grossBills = gstMode === 'ex' ? fin.grossBillsExGst : fin.grossBillsIncGst;
  const billCredits = gstMode === 'ex' ? fin.billCreditsExGst : fin.billCreditsIncGst;
  const netBills = gstMode === 'ex' ? fin.netBillsExGst : fin.netBillsIncGst;

  const gstSuffix = gstMode === 'ex' ? 'Ex GST' : 'Inc GST';
  const netMovementPositive = movement.netMovement >= 0;

  const chartHeight = Math.max(360, leads.statusBreakdown.length * 40);
  const maxCancelReasonCount =
    movement.cancelledReasons.length > 0
      ? Math.max(...movement.cancelledReasons.map((r) => r.count))
      : 1;

  const signedChannels = [
    { key: 'outbound', label: 'Outbound', count: movement.signedByChannel.outbound, color: 'bg-[#095c7b]' },
    { key: 'inbound', label: 'Inbound', count: movement.signedByChannel.inbound, color: 'bg-emerald-600' },
    { key: 'field', label: 'Field Sales', count: movement.signedByChannel.field, color: 'bg-amber-500' },
  ];

  return (
    <div className="max-w-[1440px] mx-auto space-y-6 pb-10">
      {/* Command Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <Badge
              variant="secondary"
              className="bg-white text-[#095c7b] hover:bg-white border border-[#1A3D33]/10 font-semibold gap-1.5 px-2.5 py-0.5 rounded-lg shadow-2xs"
            >
              <Calendar className="h-3.5 w-3.5" />
              {data.monthLabel}
            </Badge>
          </div>
          <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
            Executive Dashboard
          </h1>
          <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
            See this month&apos;s revenue, lead pipeline, customer movement, and parcel scan volume.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {data.generatedAt && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold tabular-nums border ${isCached
                  ? 'bg-slate-50 text-slate-600 border-slate-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${isCached ? 'bg-slate-400' : 'bg-emerald-500'
                  }`}
              />
              {isCached ? 'Cached' : 'Live'} ·{' '}
              {new Date(data.generatedAt).toLocaleTimeString('en-AU', {
                hour: 'numeric',
                minute: '2-digit',
              })}
            </span>
          )}

          <div
            role="group"
            aria-label="GST display mode"
            className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80"
          >
            <button
              type="button"
              onClick={() => setGstMode('ex')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${gstMode === 'ex'
                  ? 'bg-[#095c7b] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              Ex GST
            </button>
            <button
              type="button"
              onClick={() => setGstMode('inc')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${gstMode === 'inc'
                  ? 'bg-[#095c7b] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              Inc GST
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => fetchDashboard(true, false)}
            className="h-9 rounded-xl border-[#095c7b]/30 bg-white text-[#095c7b] hover:bg-[#095c7b]/5 font-semibold cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Loading Latest...' : 'Load Latest Data'}
          </Button>
        </div>
      </header>

      {/* Row 1: Current Month Headline Strip */}
      <section aria-label="Current month headline metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white hover:shadow-md transition-shadow duration-200">
          <CardContent className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Net Customer Revenue ({gstSuffix})
              </span>
              <span className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                <DollarSign className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
              {formatAud(netRevenue)}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
              Gross {formatAud(grossInvoiced)} less {formatAud(creditMemos)} credit memos
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white hover:shadow-md transition-shadow duration-200">
          <CardContent className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Current Month Leads
              </span>
              <span className="p-2 rounded-xl bg-sky-500/10 text-sky-700">
                <Users className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
              {leads.totalLeads.toLocaleString('en-AU')}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
              Outbound {leads.channelTotals.outbound} · Inbound {leads.channelTotals.inbound} · Field {leads.channelTotals.field}
            </p>
          </CardContent>
        </Card>

        <Card
          onClick={() => setMovementModalType('signed')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setMovementModalType('signed');
            }
          }}
          tabIndex={0}
          role="button"
          className="border-slate-200/90 rounded-2xl shadow-sm bg-white hover:shadow-md hover:border-emerald-300/80 transition-all duration-200 cursor-pointer"
        >
          <CardContent className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Customers Signed
              </span>
              <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-700">
                <UserCheck className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-2xl font-extrabold text-emerald-700 tabular-nums tracking-tight">
              {movement.signedCount.toLocaleString('en-AU')}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums flex items-center justify-between gap-1">
              <span>Outbound {movement.signedByChannel.outbound} · Inbound {movement.signedByChannel.inbound} · Field {movement.signedByChannel.field}</span>
              <ChevronRight className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            </p>
          </CardContent>
        </Card>

        <Card
          onClick={() => setMovementModalType('cancelled')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setMovementModalType('cancelled');
            }
          }}
          tabIndex={0}
          role="button"
          className="border-slate-200/90 rounded-2xl shadow-sm bg-white hover:shadow-md hover:border-rose-300/80 transition-all duration-200 cursor-pointer"
        >
          <CardContent className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Customers Cancelled
              </span>
              <span className="p-2 rounded-xl bg-rose-500/10 text-rose-700">
                <UserMinus className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2.5">
              <span className="text-2xl font-extrabold text-rose-700 tabular-nums tracking-tight">
                {movement.cancelledCount.toLocaleString('en-AU')}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${netMovementPositive
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                  }`}
              >
                {netMovementPositive ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                Net {movement.netMovement > 0 ? `+${movement.netMovement}` : movement.netMovement}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 flex items-center justify-between gap-1">
              <span>Signed minus cancelled in {data.monthLabel}</span>
              <ChevronRight className="h-3.5 w-3.5 text-rose-600 shrink-0" />
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Row 2: Financial Situation */}
      <section aria-label="Current month financial situation" className="space-y-4">
        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white">
          <CardContent className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                <FileSpreadsheet className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">Financial Situation</h2>
                <p className="text-xs text-slate-500">
                  Invoices, credit memos, franchisee bills, and bill credits for {data.monthLabel} ({gstSuffix}).
                </p>
              </div>
            </div>
            <Link href="/admin/financial-reporting">
              <Button variant="outline" size="sm" className="rounded-xl text-xs border-slate-200 cursor-pointer">
                View Financial Reporting
                <ArrowUpRight className="h-3.5 w-3.5 ml-1.5" />
              </Button>
            </Link>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white overflow-hidden">
          <CardContent className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {/* Customer Invoices & Credit Memos */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-2.5">
              <div className="text-xs font-semibold text-slate-600">Customer Billing</div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Gross Invoices ({fin.totalInvoicesCount})</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatAud(grossInvoiced)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-rose-600">
                <span>Less Credit Memos ({fin.creditMemosCount})</span>
                <span className="font-semibold tabular-nums">-{formatAud(creditMemos)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-sm font-bold text-[#095c7b]">
                <span>Net Revenue</span>
                <span className="tabular-nums">{formatAud(netRevenue)}</span>
              </div>
            </div>

            {/* Franchisee Bills & Bill Credits */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-2.5">
              <div className="text-xs font-semibold text-slate-600">Franchisee Payouts</div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Gross Franchisee Bills</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatAud(grossBills)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-amber-700">
                <span>Less Bill Credits ({fin.billCreditsCount})</span>
                <span className="font-semibold tabular-nums">-{formatAud(billCredits)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-sm font-bold text-amber-700">
                <span>Net Bills Payable</span>
                <span className="tabular-nums">{formatAud(netBills)}</span>
              </div>
            </div>

            {/* Franchisor Retained Margin */}
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 flex flex-col justify-between space-y-2.5">
              <div className="text-xs font-semibold text-emerald-800">Franchisor Retained Margin</div>
              <div className="text-2xl font-extrabold text-emerald-700 tabular-nums tracking-tight">
                {formatAud(fin.retainedMarginExGst)}
              </div>
              <div className="flex items-center justify-between text-xs text-emerald-800 pt-2 border-t border-emerald-200/60">
                <span>Effective Margin (Ex GST)</span>
                <span className="font-bold tabular-nums">{fin.marginPercent.toFixed(1)}%</span>
              </div>
            </div>

            {/* Collection & Settlement */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Invoice Settlement</span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#095c7b] tabular-nums">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {fin.collectionRatePercent.toFixed(1)}%
                </span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#095c7b] rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, fin.collectionRatePercent))}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                <span>Paid Invoices</span>
                <span className="font-semibold text-emerald-700 tabular-nums">{fin.paidInvoicesCount}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Awaiting Payment</span>
                <span className="font-semibold text-amber-700 tabular-nums">{fin.awaitingInvoicesCount}</span>
              </div>
            </div>
          </CardContent>
          {(fin.priorMonthCreditMemosCount > 0 || fin.priorMonthBillCreditsCount > 0) && (
            <div className="px-6 py-5 bg-slate-50/70 border-t border-slate-100 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Prior-Month Linked Credits by Original Invoice &amp; Bill Date
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Credits issued in {data.monthLabel} against invoices and franchisee bills from earlier periods ({gstSuffix}).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {fin.priorMonthCreditMemosCount > 0 && (
                    <Badge
                      variant="secondary"
                      className="bg-rose-50 text-rose-700 border border-rose-200/80 font-semibold tabular-nums px-2.5 py-1 rounded-lg"
                    >
                      {fin.priorMonthCreditMemosCount} Credit Memo{fin.priorMonthCreditMemosCount === 1 ? '' : 's'} ·{' '}
                      {formatAud(gstMode === 'ex' ? fin.priorMonthCreditMemosExGst : fin.priorMonthCreditMemosIncGst)}
                    </Badge>
                  )}
                  {fin.priorMonthBillCreditsCount > 0 && (
                    <Badge
                      variant="secondary"
                      className="bg-amber-50 text-amber-800 border border-amber-200/80 font-semibold tabular-nums px-2.5 py-1 rounded-lg"
                    >
                      {fin.priorMonthBillCreditsCount} Bill Credit{fin.priorMonthBillCreditsCount === 1 ? '' : 's'} ·{' '}
                      {formatAud(gstMode === 'ex' ? fin.priorMonthBillCreditsExGst : fin.priorMonthBillCreditsIncGst)}
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowPriorCreditDetails((prev) => !prev)}
                    className="h-7 px-2.5 text-xs rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {showPriorCreditDetails ? 'Hide Document List' : 'View Document List'}
                  </Button>
                </div>
              </div>

              {fin.priorMonthCreditsByDate && fin.priorMonthCreditsByDate.length > 0 && (
                <div className="bg-white border border-slate-200/80 rounded-xl p-4">
                  <div className="w-full" style={{ height: '230px' }}>
                    <ResponsiveContainer width="100%" height={230}>
                      <BarChart
                        data={fin.priorMonthCreditsByDate.map((pt) => ({
                          ...pt,
                          creditMemosVal: gstMode === 'ex' ? pt.creditMemosExGst : pt.creditMemosIncGst,
                          billCreditsVal: gstMode === 'ex' ? pt.billCreditsExGst : pt.billCreditsIncGst,
                        }))}
                        margin={{ top: 8, right: 16, left: 8, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis
                          dataKey="dateLabel"
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v: number) => `$${v.toLocaleString('en-AU')}`}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          width={68}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const pt = payload[0]?.payload;
                            if (!pt) return null;
                            return (
                              <div className="bg-white border border-slate-200 rounded-xl shadow-md p-3 text-xs space-y-2 max-w-xs">
                                <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                                  Original Date: {pt.dateLabel}
                                </div>
                                {pt.creditMemosCount > 0 && (
                                  <div className="space-y-0.5">
                                    <div className="flex items-center justify-between gap-4 text-rose-700 font-semibold tabular-nums">
                                      <span>Credit Memos ({pt.creditMemosCount})</span>
                                      <span>{formatAud(pt.creditMemosVal)}</span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 break-words">
                                      {pt.creditMemoLabels.join(', ')}
                                    </p>
                                  </div>
                                )}
                                {pt.billCreditsCount > 0 && (
                                  <div className="space-y-0.5">
                                    <div className="flex items-center justify-between gap-4 text-amber-700 font-semibold tabular-nums">
                                      <span>Bill Credits ({pt.billCreditsCount})</span>
                                      <span>{formatAud(pt.billCreditsVal)}</span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 break-words">
                                      {pt.billCreditLabels.join(', ')}
                                    </p>
                                  </div>
                                )}
                              </div>
                            );
                          }}
                        />
                        <Legend
                          verticalAlign="bottom"
                          height={28}
                          wrapperStyle={{ fontSize: '12px' }}
                        />
                        <Bar
                          dataKey="creditMemosVal"
                          name={`Credit Memos (${gstSuffix})`}
                          fill="#e11d48"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={32}
                        />
                        <Bar
                          dataKey="billCreditsVal"
                          name={`Bill Credits (${gstSuffix})`}
                          fill="#f59e0b"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={32}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {showPriorCreditDetails && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  {fin.priorMonthCreditMemosCount > 0 && (
                    <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-rose-700">
                        Credit Memos Linked to Older Invoices ({fin.priorMonthCreditMemosCount})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {fin.priorMonthCreditMemoLabels.map((lbl) => (
                          <span
                            key={lbl}
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200/70 text-[11px] font-medium tabular-nums"
                          >
                            {lbl}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {fin.priorMonthBillCreditsCount > 0 && (
                    <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-amber-800">
                        Bill Credits Linked to Older Franchisee Bills ({fin.priorMonthBillCreditsCount})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {fin.priorMonthBillCreditLabels.map((lbl) => (
                          <span
                            key={lbl}
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200/70 text-[11px] font-medium tabular-nums"
                          >
                            {lbl}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
      </section>

      {/* Row 3: Current Month Leads by Status (Equal-Height Peer Cards — Zero Dead Space) */}
      <section aria-label="Current month leads by status" className="space-y-4">
        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white">
          <CardContent className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                <Users className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">Leads &amp; Pipeline</h2>
                <p className="text-xs text-slate-500">
                  Lead volume and status distribution for leads created in {data.monthLabel}.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/reports">
                <Button variant="outline" size="sm" className="rounded-xl text-xs border-slate-200 cursor-pointer">
                  View Outbound Report
                  <ArrowUpRight className="h-3.5 w-3.5 ml-1.5" />
                </Button>
              </Link>
              <Link href="/inbound-reporting">
                <Button variant="outline" size="sm" className="rounded-xl text-xs border-slate-200 cursor-pointer">
                  View Inbound Report
                  <ArrowUpRight className="h-3.5 w-3.5 ml-1.5" />
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <Card className="lg:col-span-7 border-slate-200/90 rounded-2xl shadow-sm bg-white overflow-hidden flex flex-col">
            <CardHeader className="px-6 py-4 border-b border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900">
                    Leads by Status — {data.monthLabel}
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Distribution of all {leads.totalLeads} leads entered this month across every status.
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-xs font-semibold tabular-nums border-slate-200 text-slate-700">
                  {leads.statusBreakdown.length} statuses
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="p-6 flex-1 flex flex-col justify-between gap-4">
              {leads.statusBreakdown.length > 0 ? (
                <>
                  <div className="w-full flex-1" style={{ minHeight: `${chartHeight}px` }}>
                    <ResponsiveContainer width="100%" height={chartHeight}>
                      <BarChart
                        data={leads.statusBreakdown}
                        layout="vertical"
                        margin={{ top: 6, right: 52, left: 8, bottom: 6 }}
                        barCategoryGap="22%"
                      >
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          dataKey="status"
                          type="category"
                          width={132}
                          tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(val: any, _name: any, item: any) => [
                            `${val} leads (${item?.payload?.percentage ?? 0}%)`,
                            'Count',
                          ]}
                          contentStyle={{
                            borderRadius: '12px',
                            border: '1px solid #e2e8f0',
                            fontSize: '12px',
                          }}
                        />
                        <Bar
                          dataKey="count"
                          radius={[0, 6, 6, 0]}
                          maxBarSize={24}
                          onClick={(barData: any) => {
                            const bucket = barData?.payload as LeadStatusBucket | undefined;
                            if (bucket && CLICKABLE_LEAD_STATUSES.has(bucket.status)) {
                              setSelectedStatusBucket(bucket);
                            }
                          }}
                        >
                          {leads.statusBreakdown.map((entry, idx) => (
                            <Cell
                              key={entry.status}
                              className={CLICKABLE_LEAD_STATUSES.has(entry.status) ? 'cursor-pointer' : undefined}
                              fill={getStatusColor(
                                entry.status,
                                FALLBACK_STATUS_COLORS[idx % FALLBACK_STATUS_COLORS.length]
                              )}
                            />
                          ))}
                          <LabelList
                            dataKey="count"
                            position="right"
                            formatter={(val: any) => `${val}`}
                            style={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Channel Summary Footer inside Chart Card */}
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 font-medium">Outbound</span>
                      <span className="font-bold text-slate-900 tabular-nums">{leads.channelTotals.outbound}</span>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 font-medium">Inbound</span>
                      <span className="font-bold text-slate-900 tabular-nums">{leads.channelTotals.inbound}</span>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 font-medium">Field Sales</span>
                      <span className="font-bold text-slate-900 tabular-nums">{leads.channelTotals.field}</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="h-[260px] flex items-center justify-center text-sm text-slate-500">
                  No leads recorded for {data.monthLabel} yet.
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-5 border-slate-200/90 rounded-2xl shadow-sm bg-white overflow-hidden flex flex-col">
            <CardHeader className="px-6 py-4 border-b border-slate-100">
              <CardTitle className="text-base font-bold text-slate-900">Lead Status Breakdown</CardTitle>
              <CardDescription className="text-xs text-slate-500 mt-0.5">
                Counts leads created in {data.monthLabel} (by Date Created / Date Entered) across acquisition channels.
              </CardDescription>
            </CardHeader>

            <CardContent className="p-0 flex-1 flex flex-col justify-between">
              {leads.statusBreakdown.length > 0 ? (
                <div className="overflow-x-auto flex-1">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-slate-50/80 hover:bg-slate-50/80 border-slate-100">
                        <TableHead className="text-xs font-semibold text-slate-500 px-4 py-2.5 h-auto">Status</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-500 text-right px-3 py-2.5 h-auto">Out</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-500 text-right px-3 py-2.5 h-auto">In</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-500 text-right px-3 py-2.5 h-auto">Field</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-500 text-right px-4 py-2.5 h-auto">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {leads.statusBreakdown.map((row, idx) => {
                        const dotColor = getStatusColor(
                          row.status,
                          FALLBACK_STATUS_COLORS[idx % FALLBACK_STATUS_COLORS.length]
                        );
                        const isClickable = CLICKABLE_LEAD_STATUSES.has(row.status);
                        const isWonSigned = row.status === 'Won / Signed';

                        return (
                          <TableRow
                            key={row.status}
                            onClick={isClickable ? () => setSelectedStatusBucket(row) : undefined}
                            onKeyDown={
                              isClickable
                                ? (e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedStatusBucket(row);
                                  }
                                }
                                : undefined
                            }
                            tabIndex={isClickable ? 0 : undefined}
                            role={isClickable ? 'button' : undefined}
                            className={
                              isWonSigned
                                ? 'border-emerald-200/80 bg-emerald-50/80 hover:bg-emerald-100/70 cursor-pointer transition-colors'
                                : isClickable
                                  ? 'border-slate-100 hover:bg-slate-50/80 cursor-pointer transition-colors'
                                  : 'border-slate-100 hover:bg-slate-50/40'
                            }
                          >
                            <TableCell
                              className={`px-4 py-2.5 text-xs ${isWonSigned ? 'font-bold text-emerald-900' : 'font-medium text-slate-800'
                                }`}
                            >
                              <span className="inline-flex items-center gap-2">
                                {isWonSigned ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                ) : (
                                  <span
                                    className="h-2.5 w-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: dotColor }}
                                  />
                                )}
                                <span>{row.status}</span>
                              </span>
                            </TableCell>
                            <TableCell
                              className={`px-3 py-2.5 text-xs text-right tabular-nums ${isWonSigned ? 'font-semibold text-emerald-800' : 'text-slate-600'
                                }`}
                            >
                              {row.outbound}
                            </TableCell>
                            <TableCell
                              className={`px-3 py-2.5 text-xs text-right tabular-nums ${isWonSigned ? 'font-semibold text-emerald-800' : 'text-slate-600'
                                }`}
                            >
                              {row.inbound}
                            </TableCell>
                            <TableCell
                              className={`px-3 py-2.5 text-xs text-right tabular-nums ${isWonSigned ? 'font-semibold text-emerald-800' : 'text-slate-600'
                                }`}
                            >
                              {row.field}
                            </TableCell>
                            <TableCell
                              className={`px-4 py-2.5 text-xs text-right font-bold tabular-nums ${isWonSigned ? 'text-emerald-800' : 'text-slate-900'
                                }`}
                            >
                              <span className="inline-flex items-center justify-end gap-1">
                                <span>
                                  {row.count}{' '}
                                  <span
                                    className={`font-normal ${isWonSigned ? 'text-emerald-700/80' : 'text-slate-400'
                                      }`}
                                  >
                                    ({row.percentage}%)
                                  </span>
                                </span>
                                {isClickable && (
                                  <ChevronRight
                                    className={`h-3.5 w-3.5 ${isWonSigned ? 'text-emerald-600' : 'text-slate-400'
                                      }`}
                                  />
                                )}
                              </span>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                    <TableFooter className="bg-slate-50/90 border-t border-slate-200">
                      <TableRow className="hover:bg-slate-50/90">
                        <TableCell className="px-4 py-2.5 text-xs font-bold text-slate-900">Total</TableCell>
                        <TableCell className="px-3 py-2.5 text-xs text-right font-bold text-slate-900 tabular-nums">
                          {leads.channelTotals.outbound}
                        </TableCell>
                        <TableCell className="px-3 py-2.5 text-xs text-right font-bold text-slate-900 tabular-nums">
                          {leads.channelTotals.inbound}
                        </TableCell>
                        <TableCell className="px-3 py-2.5 text-xs text-right font-bold text-slate-900 tabular-nums">
                          {leads.channelTotals.field}
                        </TableCell>
                        <TableCell className="px-4 py-2.5 text-xs text-right font-extrabold text-[#095c7b] tabular-nums">
                          {leads.totalLeads}
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              ) : (
                <div className="p-6 text-sm text-slate-500 text-center">
                  No lead statuses to display for {data.monthLabel}.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Row 4: Customer Movement (Signed Channels & Cancellations) */}
      <section aria-label="Customer signings and cancellations" className="space-y-4">
        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white">
          <CardContent className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                <UserCheck className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">Customer Movement &amp; Cancellations</h2>
                <p className="text-xs text-slate-500">
                  Signed customers and cancellation reasons recorded in {data.monthLabel}.
                </p>
              </div>
            </div>
            <Link href="/customer-success/cancellation-reporting">
              <Button variant="outline" size="sm" className="rounded-xl text-xs border-slate-200 cursor-pointer">
                View Cancellation Reporting
                <ArrowUpRight className="h-3.5 w-3.5 ml-1.5" />
              </Button>
            </Link>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 border-slate-200/90 rounded-2xl shadow-sm bg-white overflow-hidden">
            <CardHeader className="px-6 py-4 border-b border-slate-100 flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  Signed Customers — {data.monthLabel}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  {movement.signedCount} customer{movement.signedCount === 1 ? '' : 's'} signed in {data.monthLabel} (by Signed Date) — includes leads originally created in prior months.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setMovementModalType('signed')}
                className="text-xs text-[#095c7b] hover:text-[#07475f] shrink-0 cursor-pointer"
              >
                View List <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
              </Button>
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              {signedChannels.map((ch) => {
                const pct =
                  movement.signedCount > 0
                    ? Math.round((ch.count / movement.signedCount) * 100)
                    : 0;
                return (
                  <div key={ch.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{ch.label}</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {ch.count} <span className="font-normal text-slate-400">({pct}%)</span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${ch.color} rounded-full transition-all duration-300`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card className="lg:col-span-7 border-slate-200/90 rounded-2xl shadow-sm bg-white overflow-hidden">
            <CardHeader className="px-6 py-4 border-b border-slate-100 flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  Cancellations — {data.monthLabel}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  {movement.cancelledCount} customer{movement.cancelledCount === 1 ? '' : 's'} cancelled this month.
                </CardDescription>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setMovementModalType('cancelled')}
                  className="text-xs text-[#095c7b] hover:text-[#07475f] cursor-pointer"
                >
                  View List <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                </Button>
                <Link href="/customer-success/cancellation-reporting">
                  <Button variant="ghost" size="sm" className="text-xs text-[#095c7b] hover:text-[#07475f] cursor-pointer">
                    Details <ArrowUpRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              {movement.cancelledReasons.length > 0 ? (
                <div className="space-y-3">
                  {movement.cancelledReasons.slice(0, 5).map((item) => {
                    const barPct = Math.round((item.count / maxCancelReasonCount) * 100);
                    return (
                      <div key={item.reason} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700 font-medium truncate pr-4">{item.reason}</span>
                          <span className="font-bold text-rose-700 tabular-nums shrink-0">{item.count}</span>
                        </div>
                        <div className="w-full h-1.5 bg-rose-50 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-rose-500 rounded-full transition-all duration-300"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-4 text-center">
                  No cancellations recorded for {data.monthLabel}.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Row 5: Scan Reporting (Scans per Day & Product Types per Day only) */}
      <section aria-label="Scan reporting" className="space-y-4">
        <Card className="border-slate-200/90 rounded-2xl shadow-sm bg-white">
          <CardContent className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
                <Scan className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">Scan Reporting</h2>
                <p className="text-xs text-slate-500">
                  Daily scan volume and product type mix for {data.monthLabel}.
                </p>
              </div>
            </div>
            <Link href="/scans">
              <Button variant="outline" size="sm" className="rounded-xl text-xs border-slate-200 cursor-pointer">
                View Scan Reporting
                <ArrowUpRight className="h-3.5 w-3.5 ml-1.5" />
              </Button>
            </Link>
          </CardContent>
        </Card>

        <ScansReportingClient
          hideFilters={true}
          hideExtraCharts={true}
          onlyTimelineCharts={true}
          externalDateRange={currentMonthRange}
        />
      </section>

      {/* Lead Status Drilldown Modal */}
      <Dialog
        open={Boolean(selectedStatusBucket)}
        onOpenChange={(open) => {
          if (!open) setSelectedStatusBucket(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[82vh] flex flex-col bg-white rounded-2xl border-slate-200">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              {selectedStatusBucket?.status === 'Won / Signed' && (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              )}
              <span>{selectedStatusBucket?.status}</span>
              <Badge
                variant="secondary"
                className={
                  selectedStatusBucket?.status === 'Won / Signed'
                    ? 'bg-emerald-100 text-emerald-800 border-0 tabular-nums'
                    : 'bg-slate-100 text-slate-800 border-0 tabular-nums'
                }
              >
                {selectedStatusBucket?.count ?? 0} leads
              </Badge>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Leads entered in {data.monthLabel} currently in {selectedStatusBucket?.status}. Click any company to open its lead record.
            </DialogDescription>
          </DialogHeader>

          <div className="overflow-y-auto flex-1 border border-slate-200/80 rounded-xl mt-2">
            {selectedStatusBucket?.leads && selectedStatusBucket.leads.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 hover:bg-slate-50">
                    <TableHead className="text-xs font-semibold text-slate-600">Company</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Channel</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Franchisee</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Owner</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600 text-right">Date Entered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedStatusBucket.leads.map((lead) => (
                    <TableRow key={lead.id} className="hover:bg-slate-50/70">
                      <TableCell className="text-xs font-semibold">
                        <Link
                          href={`/leads/${lead.id}`}
                          className="text-[#095c7b] hover:underline inline-flex items-center gap-1"
                        >
                          <span>{lead.companyName}</span>
                          <ArrowUpRight className="h-3 w-3 shrink-0" />
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline" className="text-[11px] font-medium border-slate-200 text-slate-700">
                          {lead.channel}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{lead.franchisee}</TableCell>
                      <TableCell className="text-xs text-slate-600">{lead.owner || '—'}</TableCell>
                      <TableCell className="text-xs text-right text-slate-500 tabular-nums whitespace-nowrap">
                        {lead.dateEntered || '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">
                Refresh the dashboard to load the latest lead details for this status.
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Signed / Cancelled Customers Drilldown Modal */}
      <Dialog
        open={Boolean(movementModalType)}
        onOpenChange={(open) => {
          if (!open) setMovementModalType(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[82vh] flex flex-col bg-white rounded-2xl border-slate-200">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              {movementModalType === 'signed' ? (
                <>
                  <UserCheck className="h-5 w-5 text-emerald-600" />
                  <span>Signed Customers — {data.monthLabel}</span>
                  <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 border-0 tabular-nums">
                    {movement.signedCount} signed
                  </Badge>
                </>
              ) : (
                <>
                  <UserMinus className="h-5 w-5 text-rose-600" />
                  <span>Cancelled Customers — {data.monthLabel}</span>
                  <Badge variant="secondary" className="bg-rose-100 text-rose-800 border-0 tabular-nums">
                    {movement.cancelledCount} cancelled
                  </Badge>
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {movementModalType === 'signed'
                ? `All customers signed in ${data.monthLabel} (by Signed Date). Click any company to open its record.`
                : `All customers cancelled in ${data.monthLabel}.`}
            </DialogDescription>
          </DialogHeader>

          <div className="overflow-y-auto flex-1 border border-slate-200/80 rounded-xl mt-2">
            {movementModalType === 'signed' ? (
              movement.signedCustomers && movement.signedCustomers.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 hover:bg-slate-50">
                      <TableHead className="text-xs font-semibold text-slate-600">Company</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-600">Channel</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-600">Franchisee</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-600">Owner</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-600 text-right">Date Signed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {movement.signedCustomers.map((cust) => (
                      <TableRow key={cust.id} className="hover:bg-slate-50/70">
                        <TableCell className="text-xs font-semibold">
                          <Link
                            href={`/leads/${cust.id}`}
                            className="text-[#095c7b] hover:underline inline-flex items-center gap-1"
                          >
                            <span>{cust.companyName}</span>
                            <ArrowUpRight className="h-3 w-3 shrink-0" />
                          </Link>
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline" className="text-[11px] font-medium border-slate-200 text-slate-700">
                            {cust.channel}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">{cust.franchisee}</TableCell>
                        <TableCell className="text-xs text-slate-600">{cust.owner || '—'}</TableCell>
                        <TableCell className="text-xs text-right text-slate-500 tabular-nums whitespace-nowrap">
                          {cust.dateSigned || '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <div className="p-8 text-center text-xs text-slate-500">
                  No signed customers found for {data.monthLabel}.
                </div>
              )
            ) : movement.cancelledCustomers && movement.cancelledCustomers.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 hover:bg-slate-50">
                    <TableHead className="text-xs font-semibold text-slate-600">Company</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Reason</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Franchisee</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600">Status</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-600 text-right">Cancel Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movement.cancelledCustomers.map((cust) => (
                    <TableRow key={cust.id} className="hover:bg-slate-50/70">
                      <TableCell className="text-xs font-semibold">
                        {cust.leadId ? (
                          <Link
                            href={`/leads/${cust.leadId}`}
                            className="text-[#095c7b] hover:underline inline-flex items-center gap-1"
                          >
                            <span>{cust.companyName}</span>
                            <ArrowUpRight className="h-3 w-3 shrink-0" />
                          </Link>
                        ) : (
                          <span className="text-slate-800">{cust.companyName}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">{cust.reason}</TableCell>
                      <TableCell className="text-xs text-slate-600">{cust.franchisee}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline" className="text-[11px] font-medium border-rose-200 bg-rose-50 text-rose-700">
                          {cust.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-right text-slate-500 tabular-nums whitespace-nowrap">
                        {cust.cancellationDate || '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">
                No cancelled customers found for {data.monthLabel}.
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
