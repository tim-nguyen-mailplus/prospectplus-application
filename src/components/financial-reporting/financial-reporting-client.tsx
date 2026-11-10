'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  DollarSign,
  TrendingUp,
  Trophy,
  MapPin,
  Package,
  FileText,
  Users,
  Download,
  Printer,
  RefreshCw,
  Filter,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  Search,
  Building2,
  Store,
  Sparkles,
  Calendar,
  Layers,
  Percent,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  BarChart,
  Bar,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import type { FinancialReportPayload } from '@/lib/financial-reporting-helper';
import { formatMonthLabel } from '@/lib/financial-reporting-helper';

export default function FinancialReportingClient() {
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<FinancialReportPayload | null>(null);

  // Filter States
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedState, setSelectedState] = useState<string>('all');
  const [selectedFranchisee, setSelectedFranchisee] = useState<string>('all');
  const [selectedInvoiceType, setSelectedInvoiceType] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [useGstInc, setUseGstInc] = useState<boolean>(false);

  // Search States for Tables
  const [franchiseeSearch, setFranchiseeSearch] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');

  // Fetch Report Data
  const fetchReport = useCallback(
    async (overrideMonth?: string) => {
      setLoading(true);
      try {
        const queryParams = new URLSearchParams();
        const m = overrideMonth !== undefined ? overrideMonth : selectedMonth;
        if (m && m !== 'all') queryParams.set('month', m);
        if (selectedState && selectedState !== 'all') queryParams.set('state', selectedState);
        if (selectedFranchisee && selectedFranchisee !== 'all') queryParams.set('franchiseeId', selectedFranchisee);
        if (selectedInvoiceType && selectedInvoiceType !== 'all') queryParams.set('invoiceType', selectedInvoiceType);
        if (selectedStatus && selectedStatus !== 'all') queryParams.set('status', selectedStatus);

        const res = await fetch(`/api/financial-reporting?${queryParams.toString()}`);
        const json = await res.json();

        if (json.success && json.data) {
          setData(json.data);
          if (overrideMonth !== undefined) {
            setSelectedMonth(overrideMonth);
          }
        } else {
          toast({
            title: 'Report Load Failed',
            description: json.error || 'Unable to retrieve financial metrics',
            variant: 'destructive',
          });
        }
      } catch (err: any) {
        toast({
          title: 'Network Error',
          description: err?.message || 'Failed to fetch financial report',
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
      }
    },
    [selectedMonth, selectedState, selectedFranchisee, selectedInvoiceType, selectedStatus, toast]
  );

  useEffect(() => {
    fetchReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedState, selectedFranchisee, selectedInvoiceType, selectedStatus]);

  // Executive CSV Export
  const handleExportCsv = useCallback(() => {
    if (!data) return;

    const rows: string[] = [];
    rows.push(`MailPlus Financial Management Report - Period: ${formatMonthLabel(data.selectedMonth)}`);
    rows.push(`Generated: ${new Date().toLocaleString('en-AU')}`);
    rows.push('');

    // KPIs
    rows.push('--- EXECUTIVE KPIS ---');
    rows.push(`Total Invoiced (Ex GST),$${data.kpis.totalInvoicedExGst.toFixed(2)}`);
    rows.push(`Total Invoiced (Inc GST),$${data.kpis.totalInvoicedIncGst.toFixed(2)}`);
    rows.push(`Franchisee Commission Bills (Ex GST),$${data.kpis.totalCommissionExGst.toFixed(2)}`);
    rows.push(`Franchisee Commission Bills (Inc GST),$${data.kpis.totalCommissionIncGst.toFixed(2)}`);
    rows.push(`Franchisor Retained Margin (Ex GST),$${data.kpis.franchisorRetainedExGst.toFixed(2)}`);
    rows.push(`Effective Margin %,${data.kpis.franchisorEffectiveMarginPercent}%`);
    rows.push(`Total Invoices Count,${data.kpis.totalInvoicesCount}`);
    rows.push(`Average Invoice Value (Ex GST),$${data.kpis.averageInvoiceValueExGst.toFixed(2)}`);
    rows.push(`Collection Rate %,${data.kpis.collectionRatePercent}%`);
    rows.push('');

    // Franchisee Breakdown
    rows.push('--- FRANCHISEE PERFORMANCE LEADERBOARD ---');
    rows.push('Franchisee Name,State,Invoices Count,Customer Invoiced (Ex GST),Commission Earned (Ex GST),Retained Margin (Ex GST),Effective Margin %,National Share %');
    data.byFranchisee.forEach((f) => {
      rows.push(
        `"${f.franchiseeName}",${f.state},${f.invoicesCount},$${f.customerInvoicedExGst.toFixed(2)},$${f.commissionExGst.toFixed(2)},$${f.franchisorRetainedExGst.toFixed(2)},${f.effectiveMarginPercent}%,${f.shareOfTotalPercent}%`
      );
    });
    rows.push('');

    // State Breakdown
    rows.push('--- STATE & TERRITORY BREAKDOWN ---');
    rows.push('State,Invoices Count,Customer Invoiced (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,Share %');
    data.byState.forEach((s) => {
      rows.push(
        `${s.state},${s.invoicesCount},$${s.customerInvoicedExGst.toFixed(2)},$${s.commissionExGst.toFixed(2)},$${s.franchisorRetainedExGst.toFixed(2)},${s.effectiveMarginPercent}%,${s.shareOfTotalPercent}%`
      );
    });
    rows.push('');

    // Service Breakdown
    rows.push('--- SERVICE LINE ITEMS BREAKDOWN ---');
    rows.push('Service Line Item,Category,Units Sold,Average Rate (Ex GST),Total Billed (Ex GST),Commission Cost (Ex GST),Retained Margin (Ex GST),Margin %,Share %');
    data.byService.forEach((s) => {
      rows.push(
        `"${s.serviceName}",${s.category},${s.quantity},$${s.averageUnitRate.toFixed(2)},$${s.totalBilledExGst.toFixed(2)},$${s.totalCommissionExGst.toFixed(2)},$${s.franchisorRetainedExGst.toFixed(2)},${s.marginPercent}%,${s.shareOfTotalPercent}%`
      );
    });
    rows.push('');

    // Top Customers
    rows.push('--- TOP CUSTOMER ACCOUNTS ---');
    rows.push('Customer Name,State,Franchisee,Invoices Count,Total Billed (Ex GST),Commission (Ex GST),Retained Margin (Ex GST),Share %');
    data.byCustomer.forEach((c) => {
      rows.push(
        `"${c.customerName}",${c.state},"${c.franchiseeName}",${c.invoicesCount},$${c.totalInvoicedExGst.toFixed(2)},$${c.totalCommissionExGst.toFixed(2)},$${c.franchisorRetainedExGst.toFixed(2)},${c.shareOfTotalPercent}%`
      );
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.join('\n'));
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute(
      'download',
      `mailplus-financial-report-${data.selectedMonth || 'all'}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [data]);

  // Executive Print View
  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  // Filtered Tables
  const filteredFranchisees = useMemo(() => {
    if (!data?.byFranchisee) return [];
    if (!franchiseeSearch.trim()) return data.byFranchisee;
    const q = franchiseeSearch.toLowerCase();
    return data.byFranchisee.filter(
      (f) =>
        f.franchiseeName.toLowerCase().includes(q) ||
        f.state.toLowerCase().includes(q)
    );
  }, [data?.byFranchisee, franchiseeSearch]);

  const filteredServices = useMemo(() => {
    if (!data?.byService) return [];
    if (!serviceSearch.trim()) return data.byService;
    const q = serviceSearch.toLowerCase();
    return data.byService.filter(
      (s) =>
        s.serviceName.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [data?.byService, serviceSearch]);

  const filteredCustomers = useMemo(() => {
    if (!data?.byCustomer) return [];
    if (!customerSearch.trim()) return data.byCustomer;
    const q = customerSearch.toLowerCase();
    return data.byCustomer.filter(
      (c) =>
        c.customerName.toLowerCase().includes(q) ||
        c.franchiseeName.toLowerCase().includes(q) ||
        c.state.toLowerCase().includes(q)
    );
  }, [data?.byCustomer, customerSearch]);

  return (
    <div className="w-full min-h-screen bg-[#d0dfcd] p-4 md:p-6 lg:p-8 space-y-6">
      {/* Print Stylesheet Overrides */}
      <style jsx global>{`
        @media print {
          body {
            background-color: #ffffff !important;
            color: #0f172a !important;
          }
          .no-print {
            display: none !important;
          }
          .print-full-width {
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .page-break {
            page-break-before: always;
          }
        }
      `}</style>

      {/* Top Header & Executive Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white/95 backdrop-blur-sm p-5 rounded-2xl border border-slate-200/80 shadow-sm print:border-none print:shadow-none print:p-0">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center p-2 rounded-xl bg-[#095c7b] text-white">
              <DollarSign className="w-5 h-5" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Financial Management Report
            </h1>
            <Badge variant="outline" className="ml-2 font-semibold bg-emerald-50 text-emerald-700 border-emerald-200">
              Management &amp; Board
            </Badge>
          </div>
          <p className="text-sm text-slate-600">
            Monthly executive overview of customer invoicing, franchisee commission bills, regional performance, and line item margins.
          </p>
        </div>

        {/* Global Toolbar Action Controls */}
        <div className="flex flex-wrap items-center gap-2 no-print">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setUseGstInc(!useGstInc)}
            className={`font-medium ${useGstInc ? 'bg-amber-50 text-amber-900 border-amber-300' : 'bg-white text-slate-700'}`}
          >
            <Percent className="w-4 h-4 mr-1 text-slate-500" />
            {useGstInc ? 'Viewing Inc GST' : 'Viewing Ex GST (Default)'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={!data || loading}
            className="bg-white text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4 mr-1 text-slate-500" />
            Export CSV
          </Button>

          <Button
            variant="default"
            size="sm"
            onClick={handlePrint}
            disabled={!data || loading}
            className="bg-[#095c7b] hover:bg-[#07475f] text-white font-medium shadow-sm"
          >
            <Printer className="w-4 h-4 mr-1" />
            Executive Print / PDF
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => fetchReport()}
            disabled={loading}
            className="text-slate-600 hover:text-slate-900"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Filter Bar Controls */}
      <div className="bg-white/95 backdrop-blur-sm p-4 rounded-xl border border-slate-200/80 shadow-sm space-y-3 no-print">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
          <Filter className="w-3.5 h-3.5" />
          Report Filters &amp; Dimensions
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          {/* Month Selector */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              Billing Month
            </label>
            <Select
              value={selectedMonth}
              onValueChange={(val) => {
                setSelectedMonth(val);
                fetchReport(val);
              }}
            >
              <SelectTrigger className="bg-white border-slate-200 h-9 text-sm">
                <SelectValue placeholder="Select Month" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Available Periods</SelectItem>
                {data?.availableMonths?.map((m) => (
                  <SelectItem key={m} value={m}>
                    {formatMonthLabel(m)} ({m})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* State / Territory */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              State / Territory
            </label>
            <Select value={selectedState} onValueChange={setSelectedState}>
              <SelectTrigger className="bg-white border-slate-200 h-9 text-sm">
                <SelectValue placeholder="All States" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All States &amp; Territories</SelectItem>
                <SelectItem value="NSW">NSW (New South Wales)</SelectItem>
                <SelectItem value="VIC">VIC (Victoria)</SelectItem>
                <SelectItem value="QLD">QLD (Queensland)</SelectItem>
                <SelectItem value="WA">WA (Western Australia)</SelectItem>
                <SelectItem value="SA">SA (South Australia)</SelectItem>
                <SelectItem value="TAS">TAS (Tasmania)</SelectItem>
                <SelectItem value="ACT">ACT (Australian Capital Territory)</SelectItem>
                <SelectItem value="NT">NT (Northern Territory)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Franchisee */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
              <Store className="w-3.5 h-3.5 text-slate-400" />
              Franchisee
            </label>
            <Select value={selectedFranchisee} onValueChange={setSelectedFranchisee}>
              <SelectTrigger className="bg-white border-slate-200 h-9 text-sm">
                <SelectValue placeholder="All Franchisees" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Franchisees</SelectItem>
                {data?.byFranchisee?.map((f) => (
                  <SelectItem key={f.franchiseeId} value={f.franchiseeId}>
                    {f.franchiseeName} ({f.state})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Invoice Type */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-slate-400" />
              Invoice Type
            </label>
            <Select value={selectedInvoiceType} onValueChange={setSelectedInvoiceType}>
              <SelectTrigger className="bg-white border-slate-200 h-9 text-sm">
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Invoice Types</SelectItem>
                <SelectItem value="Service">Service (Postal, Courier, Runs)</SelectItem>
                <SelectItem value="MP Products">MP Products &amp; Consumables</SelectItem>
                <SelectItem value="Standard">Standard / Other</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Payment Status */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Payment Status
            </label>
            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger className="bg-white border-slate-200 h-9 text-sm">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="paid">Paid (Cash Collected)</SelectItem>
                <SelectItem value="awaiting">Awaiting Payment (Open)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white/80 rounded-2xl border border-slate-200 shadow-sm space-y-3">
          <Loader2 className="w-8 h-8 text-[#095c7b] animate-spin" />
          <p className="text-sm font-medium text-slate-600">Compiling financial performance data...</p>
        </div>
      ) : data ? (
        <>
          {/* Executive KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1: Total Invoiced Value */}
            <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Gross Invoiced Revenue
                  </span>
                  <span className="p-1.5 rounded-lg bg-blue-50 text-blue-700">
                    <DollarSign className="w-4 h-4" />
                  </span>
                </div>
                <CardTitle className="text-2xl font-bold text-slate-900 pt-1">
                  ${(useGstInc ? data.kpis.totalInvoicedIncGst : data.kpis.totalInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  {useGstInc ? 'Inc GST' : 'Ex GST'} • {data.kpis.totalInvoicesCount} invoices
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-3 text-xs text-slate-600 border-t border-slate-100 flex justify-between items-center">
                <span>Avg Invoice Value:</span>
                <span className="font-semibold text-slate-900">${data.kpis.averageInvoiceValueExGst.toFixed(2)}</span>
              </CardContent>
            </Card>

            {/* KPI 2: Franchisee Commission Bills */}
            <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Franchisee Commissions (Bills)
                  </span>
                  <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                    <Store className="w-4 h-4" />
                  </span>
                </div>
                <CardTitle className="text-2xl font-bold text-emerald-600 pt-1">
                  ${(useGstInc ? data.kpis.totalCommissionIncGst : data.kpis.totalCommissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  {useGstInc ? 'Inc GST' : 'Ex GST'} • Network Payouts
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-3 text-xs text-slate-600 border-t border-slate-100 flex justify-between items-center">
                <span>Avg Commission Rate:</span>
                <span className="font-semibold text-slate-900">
                  {data.kpis.totalInvoicedExGst > 0
                    ? `${((data.kpis.totalCommissionExGst / data.kpis.totalInvoicedExGst) * 100).toFixed(1)}%`
                    : '0%'}
                </span>
              </CardContent>
            </Card>

            {/* KPI 3: Franchisor Retained Revenue (Margin) */}
            <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Net Franchisor Margin
                  </span>
                  <span className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700">
                    <TrendingUp className="w-4 h-4" />
                  </span>
                </div>
                <CardTitle className="text-2xl font-bold text-[#095c7b] pt-1">
                  ${data.kpis.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  MailPlus Gross Profit (Ex GST)
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-3 text-xs text-slate-600 border-t border-slate-100 flex justify-between items-center">
                <span>Effective Margin:</span>
                <Badge className="bg-[#095c7b] text-white hover:bg-[#07475f] text-[11px] px-2 py-0">
                  {data.kpis.franchisorEffectiveMarginPercent}%
                </Badge>
              </CardContent>
            </Card>

            {/* KPI 4: Top Franchisee Spotlight */}
            <Card className="bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-white bg-white border-amber-200/80 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                    Top Franchisee of Month
                  </span>
                  <span className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                    <Trophy className="w-4 h-4" />
                  </span>
                </div>
                <CardTitle className="text-lg font-bold text-slate-900 truncate pt-1" title={data.kpis.topFranchisee?.name || 'N/A'}>
                  {data.kpis.topFranchisee ? data.kpis.topFranchisee.name : 'No Activity'}
                </CardTitle>
                <CardDescription className="text-xs text-slate-600 font-medium">
                  {data.kpis.topFranchisee
                    ? `$${data.kpis.topFranchisee.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })} (${data.kpis.topFranchisee.shareOfTotalPercent}% share)`
                    : 'N/A'}
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-3 text-xs text-slate-600 border-t border-amber-100 flex justify-between items-center">
                <span>Commission Earned:</span>
                <span className="font-semibold text-emerald-700">
                  {data.kpis.topFranchisee
                    ? `$${data.kpis.topFranchisee.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}`
                    : '$0.00'}
                </span>
              </CardContent>
            </Card>
          </div>

          {/* Executive Commentary Banner for Management Sharing */}
          {data.executiveCommentary && data.executiveCommentary.length > 0 && (
            <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
              <CardHeader className="bg-slate-50/70 border-b border-slate-100 py-3 px-5">
                <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  Executive Performance Highlights &amp; Briefing Notes
                  <span className="text-xs font-normal text-slate-500 ml-auto">
                    Period: <strong>{formatMonthLabel(data.selectedMonth)}</strong>
                  </span>
                </div>
              </CardHeader>
              <CardContent className="p-5">
                <ul className="space-y-2 text-sm text-slate-700">
                  {data.executiveCommentary.map((note, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#095c7b] mt-2 flex-shrink-0" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {/* Analytical Tabs Container */}
          <Tabs defaultValue="franchisee" className="space-y-4">
            <TabsList className="bg-white/95 border border-slate-200/80 p-1 rounded-xl shadow-sm no-print flex flex-wrap h-auto gap-1">
              <TabsTrigger value="franchisee" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <Store className="w-3.5 h-3.5 mr-1.5" />
                By Franchisee ({data.byFranchisee.length})
              </TabsTrigger>
              <TabsTrigger value="state" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <MapPin className="w-3.5 h-3.5 mr-1.5" />
                By State / Territory ({data.byState.length})
              </TabsTrigger>
              <TabsTrigger value="service" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <Package className="w-3.5 h-3.5 mr-1.5" />
                By Service Line Item ({data.byService.length})
              </TabsTrigger>
              <TabsTrigger value="invoiceType" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <Layers className="w-3.5 h-3.5 mr-1.5" />
                By Invoice Type ({data.byInvoiceType.length})
              </TabsTrigger>
              <TabsTrigger value="customer" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <Users className="w-3.5 h-3.5 mr-1.5" />
                By Customer ({data.byCustomer.length})
              </TabsTrigger>
              <TabsTrigger value="trends" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <TrendingUp className="w-3.5 h-3.5 mr-1.5" />
                MoM Trends (12 Mo)
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: By Franchisee (Leaderboard) */}
            <TabsContent value="franchisee" className="space-y-4">
              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg font-bold text-slate-900">
                      Franchisee Revenue &amp; Commission Leaderboard
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Ranked by gross customer invoicing, commission bills earned, and franchisor margin contribution.
                    </CardDescription>
                  </div>
                  <div className="relative w-full md:w-64 no-print">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <Input
                      placeholder="Search franchisee or state..."
                      value={franchiseeSearch}
                      onChange={(e) => setFranchiseeSearch(e.target.value)}
                      className="pl-9 h-9 text-xs border-slate-200"
                    />
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="w-12 text-center text-xs font-semibold">Rank</TableHead>
                          <TableHead className="text-xs font-semibold">Franchisee</TableHead>
                          <TableHead className="text-xs font-semibold">State</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Invoices</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Total Invoiced (Ex GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Commission Bill (Ex GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Retained Margin</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Effective Margin</TableHead>
                          <TableHead className="text-right text-xs font-semibold w-28">National Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredFranchisees.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={9} className="text-center py-8 text-sm text-slate-500">
                              No franchisees match the filter criteria.
                            </TableCell>
                          </TableRow>
                        ) : (
                          filteredFranchisees.map((f, idx) => (
                            <TableRow key={f.franchiseeId} className="hover:bg-slate-50/80 transition-colors">
                              <TableCell className="text-center font-medium text-xs text-slate-500">
                                {idx === 0 ? (
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-800 font-bold text-xs">
                                    1
                                  </span>
                                ) : idx === 1 ? (
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold text-xs">
                                    2
                                  </span>
                                ) : idx === 2 ? (
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-700/20 text-amber-900 font-bold text-xs">
                                    3
                                  </span>
                                ) : (
                                  idx + 1
                                )}
                              </TableCell>
                              <TableCell className="font-semibold text-slate-900 text-sm">
                                {f.franchiseeName}
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="text-[11px] font-medium border-slate-200">
                                  {f.state}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-600">
                                {f.invoicesCount}
                              </TableCell>
                              <TableCell className="text-right font-bold text-slate-900 text-sm">
                                ${(useGstInc ? f.customerInvoicedIncGst : f.customerInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                                ${(useGstInc ? f.commissionIncGst : f.commissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-medium text-[#095c7b] text-sm">
                                ${f.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right">
                                <Badge className="bg-slate-100 text-slate-800 text-[11px] font-semibold border-slate-200">
                                  {f.effectiveMarginPercent}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <div className="w-12 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                    <div
                                      className="bg-[#095c7b] h-1.5 rounded-full"
                                      style={{ width: `${Math.min(100, f.shareOfTotalPercent)}%` }}
                                    />
                                  </div>
                                  <span className="text-xs text-slate-600 font-medium">
                                    {f.shareOfTotalPercent}%
                                  </span>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 2: By State / Territory */}
            <TabsContent value="state" className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* State Table */}
                <Card className="lg:col-span-2 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100">
                    <CardTitle className="text-lg font-bold text-slate-900">
                      State &amp; Territory Performance
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Geographic distribution of invoicing, franchisee bills, and market share.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">State</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Invoices</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Total Invoiced (Ex GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Commissions</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Retained Margin</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Share %</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.byState.map((s) => (
                          <TableRow key={s.state} className="hover:bg-slate-50/80">
                            <TableCell className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                              {s.state}
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">{s.invoicesCount}</TableCell>
                            <TableCell className="text-right font-bold text-slate-900 text-sm">
                              ${s.customerInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                              ${s.commissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-medium text-[#095c7b] text-sm">
                              ${s.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right text-xs font-semibold text-slate-700">
                              {s.shareOfTotalPercent}%
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                {/* State Chart */}
                <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden p-5 flex flex-col justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-1">State Revenue Distribution</h3>
                    <p className="text-xs text-slate-500 mb-4">Revenue share by Australian state.</p>
                  </div>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.byState} layout="vertical" margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                        <XAxis type="number" tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} textAnchor="end" height={25} />
                        <YAxis dataKey="state" type="category" width={40} tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(val: any) => [`$${Number(val).toLocaleString('en-AU', { minimumFractionDigits: 2 })}`, 'Invoiced']}
                        />
                        <Bar dataKey="customerInvoicedExGst" fill="#095c7b" radius={[0, 4, 4, 0]} name="Invoiced (Ex GST)" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              </div>
            </TabsContent>

            {/* TAB 3: By Service Line Item */}
            <TabsContent value="service" className="space-y-4">
              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg font-bold text-slate-900">
                      Service Line Items &amp; Catalog Breakdown
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Volume units, billings, and profitability per service category.
                    </CardDescription>
                  </div>
                  <div className="relative w-full md:w-64 no-print">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <Input
                      placeholder="Search service item..."
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      className="pl-9 h-9 text-xs border-slate-200"
                    />
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">Service Name</TableHead>
                          <TableHead className="text-xs font-semibold">Category</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Units Sold</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Avg Rate</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Total Billed (Ex GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Commission Cost</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Retained Margin</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Margin %</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Share %</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredServices.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={9} className="text-center py-8 text-sm text-slate-500">
                              No service line items found.
                            </TableCell>
                          </TableRow>
                        ) : (
                          filteredServices.map((s) => (
                            <TableRow key={s.serviceName} className="hover:bg-slate-50/80">
                              <TableCell className="font-semibold text-slate-900 text-sm max-w-xs truncate" title={s.serviceName}>
                                {s.serviceName}
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="text-[11px] font-normal border-slate-200">
                                  {s.category}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right text-sm font-medium text-slate-700">
                                {s.quantity.toLocaleString()}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-600">
                                ${s.averageUnitRate.toFixed(2)}
                              </TableCell>
                              <TableCell className="text-right font-bold text-slate-900 text-sm">
                                ${s.totalBilledExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                                ${s.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-medium text-[#095c7b] text-sm">
                                ${s.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right">
                                <Badge className="bg-slate-100 text-slate-800 text-[11px] font-semibold border-slate-200">
                                  {s.marginPercent}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-slate-700">
                                {s.shareOfTotalPercent}%
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 4: By Invoice Type */}
            <TabsContent value="invoiceType" className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {data.byInvoiceType.map((t) => (
                  <Card key={t.invoiceType} className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                    <CardHeader className="pb-3 border-b border-slate-100">
                      <div className="flex items-center justify-between">
                        <Badge className="bg-slate-900 text-white font-semibold">{t.invoiceType}</Badge>
                        <span className="text-xs text-slate-500">{t.invoicesCount} invoices</span>
                      </div>
                      <CardTitle className="text-2xl font-bold text-slate-900 pt-2">
                        ${t.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500">
                        {t.shareOfTotalPercent}% of monthly total
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="pt-3 space-y-2 text-xs">
                      <div className="flex justify-between items-center text-slate-600">
                        <span>Commission Bills:</span>
                        <span className="font-semibold text-emerald-700">
                          ${t.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-slate-600">
                        <span>Franchisor Margin:</span>
                        <span className="font-semibold text-[#095c7b]">
                          ${t.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-slate-600 pt-1 border-t border-slate-100">
                        <span>Margin %:</span>
                        <Badge className="bg-emerald-50 text-emerald-800 text-[11px]">
                          {t.marginPercent}%
                        </Badge>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </TabsContent>

            {/* TAB 5: By Customer (Concentration) */}
            <TabsContent value="customer" className="space-y-4">
              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg font-bold text-slate-900">
                      Key Client Accounts &amp; Concentration Risk
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Top 50 customer accounts ranked by spend, invoice frequency, and servicing franchisee.
                    </CardDescription>
                  </div>
                  <div className="relative w-full md:w-64 no-print">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <Input
                      placeholder="Search customer, franchisee, state..."
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      className="pl-9 h-9 text-xs border-slate-200"
                    />
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="w-12 text-center text-xs font-semibold">#</TableHead>
                          <TableHead className="text-xs font-semibold">Customer / Company</TableHead>
                          <TableHead className="text-xs font-semibold">State</TableHead>
                          <TableHead className="text-xs font-semibold">Servicing Franchisee</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Invoices</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Total Invoiced (Ex GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Commission Bills</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Retained Margin</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Spend Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredCustomers.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={9} className="text-center py-8 text-sm text-slate-500">
                              No customer accounts match search.
                            </TableCell>
                          </TableRow>
                        ) : (
                          filteredCustomers.map((c, idx) => (
                            <TableRow key={c.customerId} className="hover:bg-slate-50/80">
                              <TableCell className="text-center text-xs font-semibold text-slate-500">
                                {idx + 1}
                              </TableCell>
                              <TableCell className="font-semibold text-slate-900 text-sm max-w-xs truncate" title={c.customerName}>
                                <div className="flex items-center gap-1.5">
                                  <Building2 className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                                  <span className="truncate">{c.customerName}</span>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="text-[11px] font-medium border-slate-200">
                                  {c.state}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-sm text-slate-700">
                                {c.franchiseeName}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-600">
                                {c.invoicesCount}
                              </TableCell>
                              <TableCell className="text-right font-bold text-slate-900 text-sm">
                                ${c.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                                ${c.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-medium text-[#095c7b] text-sm">
                                ${c.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-slate-700">
                                {c.shareOfTotalPercent}%
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 6: MoM Trends */}
            <TabsContent value="trends" className="space-y-4">
              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden p-5">
                <CardHeader className="p-0 pb-4">
                  <CardTitle className="text-lg font-bold text-slate-900">
                    12-Month Revenue &amp; Commission Trajectory
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Gross customer billing vs franchisee commissions vs net franchisor margin over the past 12 months.
                  </CardDescription>
                </CardHeader>
                <div className="h-80 w-full pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.monthlyTrends} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorInvoiced" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#095c7b" stopOpacity={0.8} />
                          <stop offset="95%" stopColor="#095c7b" stopOpacity={0.05} />
                        </linearGradient>
                        <linearGradient id="colorCommission" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.8} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0.05} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="label" stroke="#64748b" fontSize={12} />
                      <YAxis stroke="#64748b" fontSize={12} tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <Tooltip
                        formatter={(val: any) => [`$${Number(val).toLocaleString('en-AU', { minimumFractionDigits: 2 })}`]}
                      />
                      <Legend />
                      <Area type="monotone" dataKey="invoicedExGst" name="Gross Invoiced (Ex GST)" stroke="#095c7b" fillOpacity={1} fill="url(#colorInvoiced)" />
                      <Area type="monotone" dataKey="commissionExGst" name="Franchisee Commission (Bills)" stroke="#10b981" fillOpacity={1} fill="url(#colorCommission)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      ) : null}
    </div>
  );
}
