'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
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
  ArrowDownRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Search,
  Building2,
  Store,
  Sparkles,
  Calendar,
  Layers,
  Percent,
  ShieldCheck,
  Mountain,
  PieChart,
  AlertTriangle,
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

  // Filter States - Defaults to the latest completed billing month with complete invoices (2026-10)
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-10');
  const [selectedState, setSelectedState] = useState<string>('all');
  const [selectedFranchisee, setSelectedFranchisee] = useState<string>('all');
  const [selectedInvoiceType, setSelectedInvoiceType] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedPartnerChannel, setSelectedPartnerChannel] = useState<string>('all');
  const [useGstInc, setUseGstInc] = useState<boolean>(false);
  const [comparisonMode, setComparisonMode] = useState<'none' | 'mom' | 'qoq' | 'yoy'>('mom');

  // Customer Ledger View, Pagination & Sorting States
  const [customerViewMode, setCustomerViewMode] = useState<'top50' | 'all'>('all');
  const [customerPage, setCustomerPage] = useState<number>(1);
  const [customerPageSize, setCustomerPageSize] = useState<number>(25);
  const [customerSortField, setCustomerSortField] = useState<
    'totalInvoicedExGst' | 'totalCommissionExGst' | 'franchisorRetainedExGst' | 'marginPercent' | 'invoicesCount' | 'customerName'
  >('totalInvoicedExGst');
  const [customerSortAsc, setCustomerSortAsc] = useState<boolean>(false);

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
        if (selectedPartnerChannel && selectedPartnerChannel !== 'all') queryParams.set('partnerChannel', selectedPartnerChannel);
        if (comparisonMode) queryParams.set('compare', comparisonMode);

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
    [selectedMonth, selectedState, selectedFranchisee, selectedInvoiceType, selectedStatus, selectedPartnerChannel, comparisonMode, toast]
  );

  useEffect(() => {
    fetchReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedState, selectedFranchisee, selectedInvoiceType, selectedStatus, selectedPartnerChannel, comparisonMode]);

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

    // Partner Program Breakdown
    if (data.byPartnerChannel && data.byPartnerChannel.length > 0) {
      rows.push('--- PARTNER PROGRAM & CHANNEL BREAKDOWN ---');
      rows.push('Program Channel,Active Accounts,Invoices Count,Total Invoiced (Ex GST),Total Invoiced (Inc GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,National Share %');
      data.byPartnerChannel.forEach((p) => {
        rows.push(
          `"${p.channel}",${p.customersCount},${p.invoicesCount},$${p.totalInvoicedExGst.toFixed(2)},$${p.totalInvoicedIncGst.toFixed(2)},$${p.totalCommissionExGst.toFixed(2)},$${p.franchisorRetainedExGst.toFixed(2)},${p.marginPercent}%,${p.shareOfTotalPercent}%`
        );
      });
      rows.push('');
    }

    // Customer Portfolio Summary
    if (data.customerPortfolio) {
      rows.push('--- CUSTOMER PORTFOLIO SUMMARY ---');
      rows.push(`Total Active Customer Accounts,${data.customerPortfolio.totalCustomersCount}`);
      rows.push(`Top 10 Account Concentration %,${data.customerPortfolio.top10ConcentrationPercent}%`);
      rows.push(`Top 20 Account Concentration %,${data.customerPortfolio.top20ConcentrationPercent}%`);
      rows.push(`Average Spend Per Account (Ex GST),$${data.customerPortfolio.averageSpendPerCustomerExGst.toFixed(2)}`);
      rows.push(`Median Spend Per Account (Ex GST),$${data.customerPortfolio.medianSpendPerCustomerExGst.toFixed(2)}`);
      rows.push(`Single Invoice Accounts,${data.customerPortfolio.singleInvoiceCustomersCount}`);
      rows.push(`Recurring Accounts (>1 Invoice),${data.customerPortfolio.recurringCustomersCount} (${data.customerPortfolio.recurringPercentage}%)`);
      rows.push('');
    }

    // Period Movement / Variance (if available)
    if (data.periodComparison) {
      const pc = data.periodComparison;
      rows.push(`--- PERIOD VARIANCE ANALYSIS (${pc.mode.toUpperCase()}) ---`);
      rows.push(`Current Period: ${pc.currentPeriodLabel} vs Baseline: ${pc.baselinePeriodLabel}`);
      rows.push('Metric,Baseline Period,Current Period,Variance ($ / Units),Variance %,Favorable / Impact');
      rows.push(`Gross Invoiced (Ex GST),$${pc.revenueExGst.prior.toFixed(2)},$${pc.revenueExGst.current.toFixed(2)},$${pc.revenueExGst.delta.toFixed(2)},${pc.revenueExGst.percentDelta}%,${pc.revenueExGst.favorable ? 'Favorable' : 'Unfavorable'}`);
      rows.push(`Franchisee Commission Bills (Ex GST),$${pc.commissionsExGst.prior.toFixed(2)},$${pc.commissionsExGst.current.toFixed(2)},$${pc.commissionsExGst.delta.toFixed(2)},${pc.commissionsExGst.percentDelta}%,${pc.commissionsExGst.favorable ? 'Lower Cost' : 'Higher Cost'}`);
      rows.push(`Net Franchisor Margin (Ex GST),$${pc.retainedMarginExGst.prior.toFixed(2)},$${pc.retainedMarginExGst.current.toFixed(2)},$${pc.retainedMarginExGst.delta.toFixed(2)},${pc.retainedMarginExGst.percentDelta}%,${pc.retainedMarginExGst.favorable ? 'Favorable' : 'Unfavorable'}`);
      rows.push(`Effective Margin %,${pc.effectiveMarginPercent.prior}%,${pc.effectiveMarginPercent.current}%,${pc.effectiveMarginPercent.deltaBps} bps,-,${pc.effectiveMarginPercent.favorable ? 'Favorable' : 'Unfavorable'}`);
      rows.push(`Invoice Volume,${pc.invoicesCount.prior},${pc.invoicesCount.current},${pc.invoicesCount.delta},${pc.invoicesCount.percentDelta}%,-`);
      rows.push(`Active Accounts,${pc.activeCustomersCount.prior},${pc.activeCustomersCount.current},${pc.activeCustomersCount.delta},${pc.activeCustomersCount.percentDelta}%,-`);
      rows.push('');
    }

    // Complete Customer Ledger (Full un-truncated dataset)
    rows.push('--- COMPLETE CUSTOMER ACCOUNTS LEDGER ---');
    rows.push('Customer ID,Customer Name,Program Channel,State,Franchisee,Invoices Count,Total Billed (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,Share %');
    data.byCustomer.forEach((c) => {
      rows.push(
        `"${c.customerId}","${c.customerName.replace(/"/g, '""')}","${c.partnerChannel || 'Standard (BAU)'}",${c.state},"${c.franchiseeName.replace(/"/g, '""')}",${c.invoicesCount},$${c.totalInvoicedExGst.toFixed(2)},$${c.totalCommissionExGst.toFixed(2)},$${c.franchisorRetainedExGst.toFixed(2)},${c.marginPercent}%,${c.shareOfTotalPercent}%`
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

  // Standalone Customer Ledger CSV Export
  const handleExportCustomerLedgerCsv = useCallback(() => {
    if (!data?.byCustomer || data.byCustomer.length === 0) return;

    const rows: string[] = [];
    rows.push(`MailPlus Customer Accounts Ledger - Period: ${formatMonthLabel(data.selectedMonth || 'all')}`);
    rows.push(`Exported: ${new Date().toLocaleString('en-AU')} | Total Records: ${data.byCustomer.length}`);
    rows.push('');
    rows.push('Customer ID,Customer Name,Program Channel,State,Servicing Franchisee,Invoices Count,Total Invoiced (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,National Share %');

    data.byCustomer.forEach((c) => {
      rows.push(
        `"${c.customerId}","${c.customerName.replace(/"/g, '""')}","${c.partnerChannel || 'Standard (BAU)'}",${c.state},"${c.franchiseeName.replace(/"/g, '""')}",${c.invoicesCount},$${c.totalInvoicedExGst.toFixed(2)},$${c.totalCommissionExGst.toFixed(2)},$${c.franchisorRetainedExGst.toFixed(2)},${c.marginPercent}%,${c.shareOfTotalPercent}%`
      );
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.join('\n'));
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute('download', `mailplus-customer-ledger-${data.selectedMonth || 'all'}.csv`);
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

  // Filtered, Sorted, and Paginated Customer Ledger
  const sortedAndFilteredCustomers = useMemo(() => {
    if (!data?.byCustomer) return [];
    let list = data.byCustomer;

    if (customerSearch.trim()) {
      const q = customerSearch.toLowerCase();
      list = list.filter(
        (c) =>
          c.customerName.toLowerCase().includes(q) ||
          c.franchiseeName.toLowerCase().includes(q) ||
          c.state.toLowerCase().includes(q) ||
          (c.partnerChannel && c.partnerChannel.toLowerCase().includes(q))
      );
    }

    return [...list].sort((a, b) => {
      let aVal: any = a[customerSortField];
      let bVal: any = b[customerSortField];
      if (typeof aVal === 'string') {
        aVal = aVal.toLowerCase();
        bVal = (bVal || '').toLowerCase();
        return customerSortAsc ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return customerSortAsc ? (aVal - bVal) : (bVal - aVal);
    });
  }, [data?.byCustomer, customerSearch, customerSortField, customerSortAsc]);

  const viewScopeCustomers = useMemo(() => {
    if (customerViewMode === 'top50') {
      return sortedAndFilteredCustomers.slice(0, 50);
    }
    return sortedAndFilteredCustomers;
  }, [sortedAndFilteredCustomers, customerViewMode]);

  const totalCustomerPages = useMemo(() => {
    if (customerPageSize >= 999999) return 1;
    return Math.max(1, Math.ceil(viewScopeCustomers.length / customerPageSize));
  }, [viewScopeCustomers.length, customerPageSize]);

  const paginatedCustomers = useMemo(() => {
    if (customerPageSize >= 999999) return viewScopeCustomers;
    const start = (customerPage - 1) * customerPageSize;
    return viewScopeCustomers.slice(start, start + customerPageSize);
  }, [viewScopeCustomers, customerPage, customerPageSize]);

  const handleSortCustomer = (field: typeof customerSortField) => {
    if (customerSortField === field) {
      setCustomerSortAsc(!customerSortAsc);
    } else {
      setCustomerSortField(field);
      setCustomerSortAsc(field === 'customerName');
    }
    setCustomerPage(1);
  };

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
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3">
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

          {/* Partner Program / Customer Channel */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
              Partner Program
            </label>
            <Select value={selectedPartnerChannel} onValueChange={setSelectedPartnerChannel}>
              <SelectTrigger className="bg-white border-slate-200 h-9 text-sm">
                <SelectValue placeholder="All Channels" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Channels (Default)</SelectItem>
                <SelectItem value="Secure Cash">🛡️ Secure Cash</SelectItem>
                <SelectItem value="NeoPost">📦 NeoPost</SelectItem>
                <SelectItem value="Iron Mountain">🏔️ Iron Mountain</SelectItem>
                <SelectItem value="Standard (BAU)">Standard / Direct (BAU)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Variance Comparison Baseline */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-slate-400" />
              Comparison Baseline
            </label>
            <Select value={comparisonMode} onValueChange={(val: any) => setComparisonMode(val)}>
              <SelectTrigger className="bg-white border-slate-200 h-9 text-sm font-semibold text-slate-900">
                <SelectValue placeholder="Baseline" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mom">Prior Month (MoM)</SelectItem>
                <SelectItem value="qoq">Prior Quarter (QoQ)</SelectItem>
                <SelectItem value="yoy">Prior Year (YoY)</SelectItem>
                <SelectItem value="none">No Comparison</SelectItem>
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
                  <div className="flex items-center gap-1.5">
                    {data.periodComparison && (
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-bold px-1.5 py-0.5 flex items-center gap-0.5 ${
                          data.periodComparison.revenueExGst.favorable
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border-rose-200'
                        }`}
                      >
                        {data.periodComparison.revenueExGst.delta >= 0 ? (
                          <ArrowUpRight className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3 text-rose-600" />
                        )}
                        {data.periodComparison.revenueExGst.delta >= 0 ? '+' : ''}
                        {data.periodComparison.revenueExGst.percentDelta}% {data.periodComparison.mode.toUpperCase()}
                      </Badge>
                    )}
                    <span className="p-1.5 rounded-lg bg-blue-50 text-blue-700">
                      <DollarSign className="w-4 h-4" />
                    </span>
                  </div>
                </div>
                <CardTitle className="text-2xl font-bold text-slate-900 pt-1">
                  ${(useGstInc ? data.kpis.totalInvoicedIncGst : data.kpis.totalInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  {useGstInc ? 'Inc GST' : 'Ex GST'} • {data.kpis.totalInvoicesCount} invoices
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-3 text-xs text-slate-600 border-t border-slate-100 space-y-1">
                <div className="flex justify-between items-center">
                  <span>Avg Invoice Value:</span>
                  <span className="font-semibold text-slate-900">${data.kpis.averageInvoiceValueExGst.toFixed(2)}</span>
                </div>
                {data.periodComparison && (
                  <div className="flex justify-between items-center text-[11px] text-slate-500 pt-0.5">
                    <span>vs {data.periodComparison.baselinePeriodLabel}:</span>
                    <span className={`font-semibold ${data.periodComparison.revenueExGst.favorable ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {data.periodComparison.revenueExGst.delta >= 0 ? '+' : '-'}${Math.abs(data.periodComparison.revenueExGst.delta).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* KPI 2: Franchisee Commission Bills */}
            <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Franchisee Commissions (Bills)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {data.periodComparison && (
                      <Badge
                        variant="outline"
                        className="text-[10px] font-bold px-1.5 py-0.5 flex items-center gap-0.5 bg-slate-50 text-slate-700 border-slate-200"
                      >
                        {data.periodComparison.commissionsExGst.delta >= 0 ? '+' : ''}
                        {data.periodComparison.commissionsExGst.percentDelta}% {data.periodComparison.mode.toUpperCase()}
                      </Badge>
                    )}
                    <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                      <Store className="w-4 h-4" />
                    </span>
                  </div>
                </div>
                <CardTitle className="text-2xl font-bold text-emerald-600 pt-1">
                  ${(useGstInc ? data.kpis.totalCommissionIncGst : data.kpis.totalCommissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  {useGstInc ? 'Inc GST' : 'Ex GST'} • Network Payouts
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-3 text-xs text-slate-600 border-t border-slate-100 space-y-1">
                <div className="flex justify-between items-center">
                  <span>Avg Commission Rate:</span>
                  <span className="font-semibold text-slate-900">
                    {data.kpis.totalInvoicedExGst > 0
                      ? `${((data.kpis.totalCommissionExGst / data.kpis.totalInvoicedExGst) * 100).toFixed(1)}%`
                      : '0%'}
                  </span>
                </div>
                {data.periodComparison && (
                  <div className="flex justify-between items-center text-[11px] text-slate-500 pt-0.5">
                    <span>vs {data.periodComparison.baselinePeriodLabel}:</span>
                    <span className="font-semibold text-slate-700">
                      {data.periodComparison.commissionsExGst.delta >= 0 ? '+' : '-'}${Math.abs(data.periodComparison.commissionsExGst.delta).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* KPI 3: Franchisor Retained Revenue (Margin) */}
            <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Net Franchisor Margin
                  </span>
                  <div className="flex items-center gap-1.5">
                    {data.periodComparison && (
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-bold px-1.5 py-0.5 flex items-center gap-0.5 ${
                          data.periodComparison.retainedMarginExGst.favorable
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border-rose-200'
                        }`}
                      >
                        {data.periodComparison.retainedMarginExGst.delta >= 0 ? (
                          <ArrowUpRight className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3 text-rose-600" />
                        )}
                        {data.periodComparison.retainedMarginExGst.delta >= 0 ? '+' : ''}
                        {data.periodComparison.retainedMarginExGst.percentDelta}% {data.periodComparison.mode.toUpperCase()}
                      </Badge>
                    )}
                    <span className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700">
                      <TrendingUp className="w-4 h-4" />
                    </span>
                  </div>
                </div>
                <CardTitle className="text-2xl font-bold text-[#095c7b] pt-1">
                  ${data.kpis.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  MailPlus Gross Profit (Ex GST)
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 pb-3 text-xs text-slate-600 border-t border-slate-100 space-y-1">
                <div className="flex justify-between items-center">
                  <span>Effective Margin:</span>
                  <Badge className="bg-[#095c7b] text-white hover:bg-[#07475f] text-[11px] px-2 py-0">
                    {data.kpis.franchisorEffectiveMarginPercent}%
                  </Badge>
                </div>
                {data.periodComparison && (
                  <div className="flex justify-between items-center text-[11px] text-slate-500 pt-0.5">
                    <span>Margin Shift:</span>
                    <span className={`font-semibold ${data.periodComparison.effectiveMarginPercent.favorable ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {data.periodComparison.effectiveMarginPercent.deltaBps >= 0 ? '+' : ''}{data.periodComparison.effectiveMarginPercent.deltaBps} bps
                    </span>
                  </div>
                )}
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
                Customer Ledger ({data.byCustomer.length})
              </TabsTrigger>
              <TabsTrigger value="variance" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <TrendingUp className="w-3.5 h-3.5 mr-1.5" />
                Movement &amp; Variance ({data.periodComparison?.mode.toUpperCase() || 'MOM'})
              </TabsTrigger>
              <TabsTrigger value="partnerPrograms" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3">
                <ShieldCheck className="w-3.5 h-3.5 mr-1.5" />
                Partner Programs ({data.byPartnerChannel?.length || 4})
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

            {/* TAB 5: By Customer (Full Ledger & Concentration) */}
            <TabsContent value="customer" className="space-y-4">
              {/* Portfolio Health Summary Strip */}
              {data.customerPortfolio && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Card className="bg-white border-slate-200/80 shadow-sm p-4 rounded-xl">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span className="font-semibold uppercase tracking-wider">Active Client Accounts</span>
                      <Users className="w-4 h-4 text-slate-400" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900">
                      {data.customerPortfolio.totalCustomersCount.toLocaleString()}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {data.customerPortfolio.recurringCustomersCount} recurring &bull; {data.customerPortfolio.singleInvoiceCustomersCount} single invoice
                    </p>
                  </Card>

                  <Card className="bg-white border-slate-200/80 shadow-sm p-4 rounded-xl">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span className="font-semibold uppercase tracking-wider">Top 10 Concentration</span>
                      <PieChart className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900">
                      {data.customerPortfolio.top10ConcentrationPercent}%
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                      {data.customerPortfolio.top10ConcentrationPercent >= 60 ? (
                        <span className="text-amber-700 font-medium flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3 text-amber-600" /> High Pareto Concentration
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium">Well Diversified Portfolio</span>
                      )}
                    </p>
                  </Card>

                  <Card className="bg-white border-slate-200/80 shadow-sm p-4 rounded-xl">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span className="font-semibold uppercase tracking-wider">Avg Spend / Account</span>
                      <DollarSign className="w-4 h-4 text-emerald-600" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900">
                      ${data.customerPortfolio.averageSpendPerCustomerExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Median: ${data.customerPortfolio.medianSpendPerCustomerExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })} ex GST
                    </p>
                  </Card>

                  <Card className="bg-white border-slate-200/80 shadow-sm p-4 rounded-xl">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span className="font-semibold uppercase tracking-wider">Repeat Client Rate</span>
                      <CheckCircle2 className="w-4 h-4 text-[#095c7b]" />
                    </div>
                    <div className="text-2xl font-bold text-[#095c7b]">
                      {data.customerPortfolio.recurringPercentage}%
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Top 20 accounts hold {data.customerPortfolio.top20ConcentrationPercent}% share
                    </p>
                  </Card>
                </div>
              )}

              {/* Customer Accounts Ledger Table Card */}
              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-lg font-bold text-slate-900">
                        Customer Accounts Ledger &amp; Concentration
                      </CardTitle>
                      <Badge className="bg-slate-100 text-slate-700 text-xs">
                        {sortedAndFilteredCustomers.length} Accounts
                      </Badge>
                    </div>
                    <CardDescription className="text-xs text-slate-500">
                      Browse, sort, and paginate through all active accounts across Australia. Click column headers to sort.
                    </CardDescription>
                  </div>

                  {/* Table Controls (View Mode, Page Size, Export, Search) */}
                  <div className="flex flex-wrap items-center gap-2 no-print">
                    {/* View Mode Toggle */}
                    <div className="flex items-center bg-slate-100 p-0.5 rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerViewMode('top50');
                          setCustomerPage(1);
                        }}
                        className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors ${
                          customerViewMode === 'top50'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Top 50
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerViewMode('all');
                          setCustomerPage(1);
                        }}
                        className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors ${
                          customerViewMode === 'all'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        All ({data.byCustomer.length})
                      </button>
                    </div>

                    {/* Page Size Selector */}
                    {customerViewMode === 'all' && (
                      <div className="flex items-center gap-1 text-xs text-slate-500">
                        <span>Show:</span>
                        <Select
                          value={String(customerPageSize)}
                          onValueChange={(val) => {
                            setCustomerPageSize(Number(val));
                            setCustomerPage(1);
                          }}
                        >
                          <SelectTrigger className="h-8 w-16 text-xs bg-white border-slate-200">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="10">10</SelectItem>
                            <SelectItem value="25">25</SelectItem>
                            <SelectItem value="50">50</SelectItem>
                            <SelectItem value="100">100</SelectItem>
                            <SelectItem value="999999">All</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    {/* Export Customer Ledger */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleExportCustomerLedgerCsv}
                      className="h-8 text-xs bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
                    >
                      <Download className="w-3.5 h-3.5 mr-1" />
                      Export Ledger
                    </Button>

                    {/* Search */}
                    <div className="relative w-full sm:w-48">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                      <Input
                        placeholder="Search customer, state..."
                        value={customerSearch}
                        onChange={(e) => {
                          setCustomerSearch(e.target.value);
                          setCustomerPage(1);
                        }}
                        className="pl-8 h-8 text-xs border-slate-200"
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="w-12 text-center text-xs font-semibold">#</TableHead>
                          <TableHead
                            className="text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortCustomer('customerName')}
                          >
                            <div className="flex items-center gap-1">
                              <span>Customer / Company</span>
                              {customerSortField === 'customerName' ? (
                                customerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-400" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead className="text-xs font-semibold">Program / Channel</TableHead>
                          <TableHead className="text-xs font-semibold">State</TableHead>
                          <TableHead className="text-xs font-semibold">Servicing Franchisee</TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortCustomer('invoicesCount')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Invoices</span>
                              {customerSortField === 'invoicesCount' ? (
                                customerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-400" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortCustomer('totalInvoicedExGst')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Total Invoiced (Ex GST)</span>
                              {customerSortField === 'totalInvoicedExGst' ? (
                                customerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-400" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortCustomer('totalCommissionExGst')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Commission Bills</span>
                              {customerSortField === 'totalCommissionExGst' ? (
                                customerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-400" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortCustomer('franchisorRetainedExGst')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Retained Margin</span>
                              {customerSortField === 'franchisorRetainedExGst' ? (
                                customerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-400" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead className="text-right text-xs font-semibold">Spend Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {paginatedCustomers.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={10} className="text-center py-8 text-sm text-slate-500">
                              No customer accounts match search or filter criteria.
                            </TableCell>
                          </TableRow>
                        ) : (
                          paginatedCustomers.map((c, idx) => {
                            const globalIdx = (customerPage - 1) * (customerPageSize >= 999999 ? 0 : customerPageSize) + idx + 1;
                            return (
                              <TableRow key={c.customerId} className="hover:bg-slate-50/80 transition-colors">
                                <TableCell className="text-center text-xs font-semibold text-slate-500">
                                  {globalIdx}
                                </TableCell>
                                <TableCell className="font-semibold text-slate-900 text-sm max-w-xs truncate" title={c.customerName}>
                                  <div className="flex items-center gap-1.5">
                                    <Building2 className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                                    <span className="truncate">{c.customerName}</span>
                                  </div>
                                </TableCell>
                                <TableCell>
                                  {c.partnerChannel === 'Secure Cash' ? (
                                    <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[11px] font-semibold flex items-center gap-1 w-fit">
                                      <ShieldCheck className="w-3 h-3 text-emerald-600" />
                                      Secure Cash
                                    </Badge>
                                  ) : c.partnerChannel === 'NeoPost' ? (
                                    <Badge className="bg-blue-50 text-blue-800 border-blue-200 text-[11px] font-semibold flex items-center gap-1 w-fit">
                                      <Package className="w-3 h-3 text-blue-600" />
                                      NeoPost
                                    </Badge>
                                  ) : c.partnerChannel === 'Iron Mountain' ? (
                                    <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[11px] font-semibold flex items-center gap-1 w-fit">
                                      <Mountain className="w-3 h-3 text-amber-600" />
                                      Iron Mountain
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline" className="text-slate-600 text-[11px] font-normal border-slate-200">
                                      Standard (BAU)
                                    </Badge>
                                  )}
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
                            );
                          })
                        )}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Ledger Pagination Bar */}
                  {customerViewMode === 'all' && viewScopeCustomers.length > 0 && customerPageSize < 999999 && (
                    <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-slate-100 gap-3 no-print bg-slate-50/50">
                      <p className="text-xs text-slate-500">
                        Showing{' '}
                        <span className="font-semibold text-slate-800">
                          {(customerPage - 1) * customerPageSize + 1}
                        </span>{' '}
                        to{' '}
                        <span className="font-semibold text-slate-800">
                          {Math.min(customerPage * customerPageSize, viewScopeCustomers.length)}
                        </span>{' '}
                        of{' '}
                        <span className="font-semibold text-slate-800">
                          {viewScopeCustomers.length}
                        </span>{' '}
                        accounts
                      </p>

                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCustomerPage((p) => Math.max(1, p - 1))}
                          disabled={customerPage <= 1}
                          className="h-8 text-xs bg-white text-slate-700 border-slate-200"
                        >
                          <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                          Previous
                        </Button>
                        <span className="text-xs text-slate-600 px-2 font-medium">
                          Page {customerPage} of {totalCustomerPages}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCustomerPage((p) => Math.min(totalCustomerPages, p + 1))}
                          disabled={customerPage >= totalCustomerPages}
                          className="h-8 text-xs bg-white text-slate-700 border-slate-200"
                        >
                          Next
                          <ChevronRight className="w-3.5 h-3.5 ml-1" />
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB: Partner Programs (Secure Cash, NeoPost, Iron Mountain, Standard BAU) */}
            <TabsContent value="partnerPrograms" className="space-y-4">
              {/* Partner Channel Overview Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* 1. Secure Cash */}
                {(() => {
                  const sc = data.byPartnerChannel?.find((p) => p.channel === 'Secure Cash');
                  return (
                    <Card className="bg-white border-emerald-200 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
                      <div className="h-1.5 bg-emerald-500 w-full" />
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            Secure Cash
                          </span>
                          <Badge className="bg-emerald-100 text-emerald-900 border-emerald-200 text-[10px] font-semibold">
                            Special Banking
                          </Badge>
                        </div>
                        <CardTitle className="text-2xl font-extrabold text-slate-900 mt-2">
                          ${(useGstInc ? (sc?.totalInvoicedIncGst || 0) : (sc?.totalInvoicedExGst || 0)).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          {sc?.shareOfTotalPercent || 0}% of national billing &bull; {sc?.invoicesCount || 0} invoices
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Active Clients:</span>
                          <span className="font-semibold text-slate-900">{sc?.customersCount || 0}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Commission Bills:</span>
                          <span className="font-semibold text-emerald-700">
                            ${(sc?.totalCommissionExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Retained Margin:</span>
                          <span className="font-semibold text-[#095c7b]">
                            ${(sc?.franchisorRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600 pt-1 border-t border-slate-100">
                          <span>Effective Margin:</span>
                          <Badge className="bg-emerald-50 text-emerald-800 text-[11px] font-semibold">
                            {sc?.marginPercent || 0}%
                          </Badge>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })()}

                {/* 2. NeoPost */}
                {(() => {
                  const np = data.byPartnerChannel?.find((p) => p.channel === 'NeoPost');
                  return (
                    <Card className="bg-white border-blue-200 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
                      <div className="h-1.5 bg-blue-500 w-full" />
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
                            <Package className="w-4 h-4 text-blue-600" />
                            NeoPost
                          </span>
                          <Badge className="bg-blue-100 text-blue-900 border-blue-200 text-[10px] font-semibold">
                            Postage / Franking
                          </Badge>
                        </div>
                        <CardTitle className="text-2xl font-extrabold text-slate-900 mt-2">
                          ${(useGstInc ? (np?.totalInvoicedIncGst || 0) : (np?.totalInvoicedExGst || 0)).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          {np?.shareOfTotalPercent || 0}% of national billing &bull; {np?.invoicesCount || 0} invoices
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Active Clients:</span>
                          <span className="font-semibold text-slate-900">{np?.customersCount || 0}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Commission Bills:</span>
                          <span className="font-semibold text-emerald-700">
                            ${(np?.totalCommissionExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Retained Margin:</span>
                          <span className="font-semibold text-[#095c7b]">
                            ${(np?.franchisorRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600 pt-1 border-t border-slate-100">
                          <span>Effective Margin:</span>
                          <Badge className="bg-blue-50 text-blue-800 text-[11px] font-semibold">
                            {np?.marginPercent || 0}%
                          </Badge>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })()}

                {/* 3. Iron Mountain */}
                {(() => {
                  const im = data.byPartnerChannel?.find((p) => p.channel === 'Iron Mountain');
                  return (
                    <Card className="bg-white border-amber-200 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
                      <div className="h-1.5 bg-amber-500 w-full" />
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                            <Mountain className="w-4 h-4 text-amber-600" />
                            Iron Mountain
                          </span>
                          <Badge className="bg-amber-100 text-amber-900 border-amber-200 text-[10px] font-semibold">
                            Records / Storage
                          </Badge>
                        </div>
                        <CardTitle className="text-2xl font-extrabold text-slate-900 mt-2">
                          ${(useGstInc ? (im?.totalInvoicedIncGst || 0) : (im?.totalInvoicedExGst || 0)).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          {im?.shareOfTotalPercent || 0}% of national billing &bull; {im?.invoicesCount || 0} invoices
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Active Clients:</span>
                          <span className="font-semibold text-slate-900">{im?.customersCount || 0}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Commission Bills:</span>
                          <span className="font-semibold text-emerald-700">
                            ${(im?.totalCommissionExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Retained Margin:</span>
                          <span className="font-semibold text-[#095c7b]">
                            ${(im?.franchisorRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600 pt-1 border-t border-slate-100">
                          <span>Effective Margin:</span>
                          <Badge className="bg-amber-50 text-amber-800 text-[11px] font-semibold">
                            {im?.marginPercent || 0}%
                          </Badge>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })()}

                {/* 4. Standard / Direct (BAU) */}
                {(() => {
                  const std = data.byPartnerChannel?.find((p) => p.channel === 'Standard (BAU)');
                  return (
                    <Card className="bg-white border-slate-200 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
                      <div className="h-1.5 bg-slate-500 w-full" />
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                            <Building2 className="w-4 h-4 text-slate-500" />
                            Standard (BAU)
                          </span>
                          <Badge className="bg-slate-100 text-slate-800 border-slate-200 text-[10px] font-semibold">
                            Core Network
                          </Badge>
                        </div>
                        <CardTitle className="text-2xl font-extrabold text-slate-900 mt-2">
                          ${(useGstInc ? (std?.totalInvoicedIncGst || 0) : (std?.totalInvoicedExGst || 0)).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          {std?.shareOfTotalPercent || 0}% of national billing &bull; {std?.invoicesCount || 0} invoices
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Active Clients:</span>
                          <span className="font-semibold text-slate-900">{std?.customersCount || 0}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Commission Bills:</span>
                          <span className="font-semibold text-emerald-700">
                            ${(std?.totalCommissionExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Retained Margin:</span>
                          <span className="font-semibold text-[#095c7b]">
                            ${(std?.franchisorRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600 pt-1 border-t border-slate-100">
                          <span>Effective Margin:</span>
                          <Badge className="bg-slate-100 text-slate-800 text-[11px] font-semibold">
                            {std?.marginPercent || 0}%
                          </Badge>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })()}
              </div>

              {/* Comparative Partner Programs Table */}
              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100">
                  <CardTitle className="text-lg font-bold text-slate-900">
                    Partner Program Financial Performance Matrix
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Comparison of Secure Cash, NeoPost, Iron Mountain, and Standard customer invoicing and franchisee commission settlements.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">Partner Program / Channel</TableHead>
                          <TableHead className="text-center text-xs font-semibold">Active Clients</TableHead>
                          <TableHead className="text-center text-xs font-semibold">Invoices</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Total Invoiced (Ex GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Total Invoiced (Inc GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Commission Bills (Ex GST)</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Retained Franchisor Margin</TableHead>
                          <TableHead className="text-right text-xs font-semibold">Effective Margin</TableHead>
                          <TableHead className="text-right text-xs font-semibold w-28">National Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {!data.byPartnerChannel || data.byPartnerChannel.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={9} className="text-center py-8 text-sm text-slate-500">
                              No partner channel data recorded for this period.
                            </TableCell>
                          </TableRow>
                        ) : (
                          data.byPartnerChannel.map((p) => (
                            <TableRow key={p.channel} className="hover:bg-slate-50/80 transition-colors">
                              <TableCell className="font-semibold text-slate-900 text-sm">
                                <div className="flex items-center gap-2">
                                  {p.channel === 'Secure Cash' ? (
                                    <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800">
                                      <ShieldCheck className="w-4 h-4" />
                                    </span>
                                  ) : p.channel === 'NeoPost' ? (
                                    <span className="p-1.5 rounded-lg bg-blue-100 text-blue-800">
                                      <Package className="w-4 h-4" />
                                    </span>
                                  ) : p.channel === 'Iron Mountain' ? (
                                    <span className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                                      <Mountain className="w-4 h-4" />
                                    </span>
                                  ) : (
                                    <span className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
                                      <Building2 className="w-4 h-4" />
                                    </span>
                                  )}
                                  <div>
                                    <p className="font-bold text-slate-900">{p.channel}</p>
                                    <p className="text-[11px] text-slate-500 font-normal">
                                      {p.channel === 'Secure Cash'
                                        ? 'Cash in transit & counter banking solutions'
                                        : p.channel === 'NeoPost'
                                        ? 'Postage equipment, franking meters & supplies'
                                        : p.channel === 'Iron Mountain'
                                        ? 'Document archive, shredding & record storage'
                                        : 'Standard business express mail & courier runs'}
                                    </p>
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="text-center text-sm font-semibold text-slate-800">
                                {p.customersCount}
                              </TableCell>
                              <TableCell className="text-center text-sm text-slate-600">
                                {p.invoicesCount}
                              </TableCell>
                              <TableCell className="text-right font-bold text-slate-900 text-sm">
                                ${p.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-600">
                                ${p.totalInvoicedIncGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                                ${p.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-semibold text-[#095c7b] text-sm">
                                ${p.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right">
                                <Badge className="bg-slate-100 text-slate-800 text-[11px] font-semibold border-slate-200">
                                  {p.marginPercent}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <div className="w-12 bg-slate-100 h-2 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        p.channel === 'Secure Cash'
                                          ? 'bg-emerald-500'
                                          : p.channel === 'NeoPost'
                                          ? 'bg-blue-500'
                                          : p.channel === 'Iron Mountain'
                                          ? 'bg-amber-500'
                                          : 'bg-[#095c7b]'
                                      }`}
                                      style={{ width: `${Math.min(100, p.shareOfTotalPercent)}%` }}
                                    />
                                  </div>
                                  <span className="text-xs font-semibold text-slate-700 w-8 text-right">
                                    {p.shareOfTotalPercent}%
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

              {/* Channel Routing Guidance Alert */}
              <div className="bg-white/80 rounded-xl p-4 border border-slate-200/80 shadow-sm flex items-start gap-3 text-xs text-slate-600">
                <ShieldCheck className="w-5 h-5 text-[#095c7b] mt-0.5 flex-shrink-0" />
                <div className="space-y-1">
                  <p className="font-semibold text-slate-900">
                    Partner Channel Identification &amp; Margin Rules
                  </p>
                  <p>
                    Invoices are automatically tagged based on customer profile tags (<code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">specialCustomerType</code>), company name prefixes (<code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">SC -</code>, <code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">NP -</code>, <code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">IM -</code>), and specific billing line item classifications. Use the Partner Program filter in the top toolbar to isolate any partner channel across all dashboard views.
                  </p>
                </div>
              </div>
            </TabsContent>

            {/* TAB: Movement & Variance (MoM, QoQ, YoY) */}
            <TabsContent value="variance" className="space-y-4">
              {data.periodComparison ? (
                <>
                  {/* Variance Header & Period Mode Selector */}
                  <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden p-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="p-1.5 rounded-lg bg-[#095c7b] text-white">
                            <TrendingUp className="w-4 h-4" />
                          </span>
                          <h2 className="text-lg font-bold text-slate-900">
                            C-Suite Financial Movement &amp; Variance Bridge
                          </h2>
                          <Badge className="bg-slate-100 text-slate-800 text-xs font-semibold">
                            {data.periodComparison.mode.toUpperCase()}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Evaluating financial variances between <strong>{data.periodComparison.currentPeriodLabel}</strong> (Current) and <strong>{data.periodComparison.baselinePeriodLabel}</strong> (Baseline).
                        </p>
                      </div>

                      {/* Fast Baseline Switcher */}
                      <div className="flex items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl no-print">
                        <Button
                          variant={comparisonMode === 'mom' ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => setComparisonMode('mom')}
                          className={`text-xs h-7 px-2.5 ${comparisonMode === 'mom' ? 'bg-[#095c7b] text-white' : 'text-slate-600'}`}
                        >
                          Month-on-Month
                        </Button>
                        <Button
                          variant={comparisonMode === 'qoq' ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => setComparisonMode('qoq')}
                          className={`text-xs h-7 px-2.5 ${comparisonMode === 'qoq' ? 'bg-[#095c7b] text-white' : 'text-slate-600'}`}
                        >
                          Quarter-on-Quarter
                        </Button>
                        <Button
                          variant={comparisonMode === 'yoy' ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => setComparisonMode('yoy')}
                          className={`text-xs h-7 px-2.5 ${comparisonMode === 'yoy' ? 'bg-[#095c7b] text-white' : 'text-slate-600'}`}
                        >
                          Year-on-Year
                        </Button>
                      </div>
                    </div>

                    {/* Variance Table */}
                    <div className="overflow-x-auto pt-4">
                      <Table>
                        <TableHeader className="bg-slate-50/80">
                          <TableRow>
                            <TableHead className="text-xs font-semibold">Financial Metric</TableHead>
                            <TableHead className="text-right text-xs font-semibold">
                              Baseline ({data.periodComparison.baselinePeriodLabel})
                            </TableHead>
                            <TableHead className="text-right text-xs font-semibold">
                              Current ({data.periodComparison.currentPeriodLabel})
                            </TableHead>
                            <TableHead className="text-right text-xs font-semibold">Variance ($ / Units)</TableHead>
                            <TableHead className="text-right text-xs font-semibold">% Delta</TableHead>
                            <TableHead className="text-center text-xs font-semibold">Impact Direction</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {/* Row 1: Gross Invoiced Ex GST */}
                          <TableRow className="hover:bg-slate-50/80">
                            <TableCell className="font-bold text-slate-900 text-sm">
                              Gross Invoiced Revenue (Ex GST)
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">
                              ${data.periodComparison.revenueExGst.prior.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-bold text-slate-900 text-sm">
                              ${data.periodComparison.revenueExGst.current.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className={`text-right font-bold text-sm ${data.periodComparison.revenueExGst.favorable ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {data.periodComparison.revenueExGst.delta >= 0 ? '+' : '-'}${Math.abs(data.periodComparison.revenueExGst.delta).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge className={`text-[11px] font-bold ${data.periodComparison.revenueExGst.favorable ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                                {data.periodComparison.revenueExGst.delta >= 0 ? '+' : ''}{data.periodComparison.revenueExGst.percentDelta}%
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center">
                              {data.periodComparison.revenueExGst.favorable ? (
                                <span className="inline-flex items-center text-xs text-emerald-700 font-semibold gap-1">
                                  <ArrowUpRight className="w-3.5 h-3.5" /> Favorable Growth
                                </span>
                              ) : (
                                <span className="inline-flex items-center text-xs text-rose-700 font-semibold gap-1">
                                  <ArrowDownRight className="w-3.5 h-3.5" /> Revenue Headwind
                                </span>
                              )}
                            </TableCell>
                          </TableRow>

                          {/* Row 2: Franchisee Commission Bills */}
                          <TableRow className="hover:bg-slate-50/80">
                            <TableCell className="font-semibold text-slate-800 text-sm">
                              Franchisee Commission Bills (Ex GST)
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">
                              ${data.periodComparison.commissionsExGst.prior.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-semibold text-slate-900 text-sm">
                              ${data.periodComparison.commissionsExGst.current.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-medium text-slate-700 text-sm">
                              {data.periodComparison.commissionsExGst.delta >= 0 ? '+' : '-'}${Math.abs(data.periodComparison.commissionsExGst.delta).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline" className="text-[11px] text-slate-700 border-slate-200">
                                {data.periodComparison.commissionsExGst.delta >= 0 ? '+' : ''}{data.periodComparison.commissionsExGst.percentDelta}%
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center text-xs text-slate-500">
                              Network Payout Cost
                            </TableCell>
                          </TableRow>

                          {/* Row 3: Net Franchisor Retained Margin */}
                          <TableRow className="hover:bg-slate-50/80 bg-slate-50/30">
                            <TableCell className="font-bold text-[#095c7b] text-sm">
                              Net Franchisor Retained Margin (Ex GST)
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">
                              ${data.periodComparison.retainedMarginExGst.prior.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-bold text-[#095c7b] text-sm">
                              ${data.periodComparison.retainedMarginExGst.current.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className={`text-right font-bold text-sm ${data.periodComparison.retainedMarginExGst.favorable ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {data.periodComparison.retainedMarginExGst.delta >= 0 ? '+' : '-'}${Math.abs(data.periodComparison.retainedMarginExGst.delta).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge className={`text-[11px] font-bold ${data.periodComparison.retainedMarginExGst.favorable ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                                {data.periodComparison.retainedMarginExGst.delta >= 0 ? '+' : ''}{data.periodComparison.retainedMarginExGst.percentDelta}%
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center">
                              {data.periodComparison.retainedMarginExGst.favorable ? (
                                <span className="inline-flex items-center text-xs text-emerald-700 font-semibold gap-1">
                                  <ArrowUpRight className="w-3.5 h-3.5" /> Margin Expansion
                                </span>
                              ) : (
                                <span className="inline-flex items-center text-xs text-rose-700 font-semibold gap-1">
                                  <ArrowDownRight className="w-3.5 h-3.5" /> Margin Compression
                                </span>
                              )}
                            </TableCell>
                          </TableRow>

                          {/* Row 4: Effective Margin % */}
                          <TableRow className="hover:bg-slate-50/80">
                            <TableCell className="font-semibold text-slate-800 text-sm">
                              Effective Franchisor Margin %
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">
                              {data.periodComparison.effectiveMarginPercent.prior}%
                            </TableCell>
                            <TableCell className="text-right font-semibold text-slate-900 text-sm">
                              {data.periodComparison.effectiveMarginPercent.current}%
                            </TableCell>
                            <TableCell className={`text-right font-bold text-sm ${data.periodComparison.effectiveMarginPercent.favorable ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {data.periodComparison.effectiveMarginPercent.deltaBps >= 0 ? '+' : ''}{data.periodComparison.effectiveMarginPercent.deltaBps} bps
                            </TableCell>
                            <TableCell className="text-right">
                              <span className="text-xs font-semibold text-slate-500">Basis Points</span>
                            </TableCell>
                            <TableCell className="text-center text-xs text-slate-500">
                              Take Rate Health
                            </TableCell>
                          </TableRow>

                          {/* Row 5: Invoices Count */}
                          <TableRow className="hover:bg-slate-50/80">
                            <TableCell className="font-medium text-slate-700 text-sm">
                              Total Invoice Volume
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">
                              {data.periodComparison.invoicesCount.prior}
                            </TableCell>
                            <TableCell className="text-right font-semibold text-slate-900 text-sm">
                              {data.periodComparison.invoicesCount.current}
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-700 font-medium">
                              {data.periodComparison.invoicesCount.delta >= 0 ? '+' : ''}{data.periodComparison.invoicesCount.delta}
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline" className="text-[11px] text-slate-700">
                                {data.periodComparison.invoicesCount.delta >= 0 ? '+' : ''}{data.periodComparison.invoicesCount.percentDelta}%
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center text-xs text-slate-500">
                              Volume Activity
                            </TableCell>
                          </TableRow>

                          {/* Row 6: Active Customer Accounts */}
                          <TableRow className="hover:bg-slate-50/80">
                            <TableCell className="font-medium text-slate-700 text-sm">
                              Active Client Accounts
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">
                              {data.periodComparison.activeCustomersCount.prior}
                            </TableCell>
                            <TableCell className="text-right font-semibold text-slate-900 text-sm">
                              {data.periodComparison.activeCustomersCount.current}
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-700 font-medium">
                              {data.periodComparison.activeCustomersCount.delta >= 0 ? '+' : ''}{data.periodComparison.activeCustomersCount.delta}
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline" className="text-[11px] text-slate-700">
                                {data.periodComparison.activeCustomersCount.delta >= 0 ? '+' : ''}{data.periodComparison.activeCustomersCount.percentDelta}%
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center text-xs text-slate-500">
                              Client Breadth
                            </TableCell>
                          </TableRow>

                          {/* Row 7: Average Invoice Value */}
                          <TableRow className="hover:bg-slate-50/80">
                            <TableCell className="font-medium text-slate-700 text-sm">
                              Average Invoice Value (Ex GST)
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">
                              ${data.periodComparison.averageInvoiceValueExGst.prior.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-right font-semibold text-slate-900 text-sm">
                              ${data.periodComparison.averageInvoiceValueExGst.current.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-700 font-medium">
                              {data.periodComparison.averageInvoiceValueExGst.delta >= 0 ? '+' : '-'}${Math.abs(data.periodComparison.averageInvoiceValueExGst.delta).toFixed(2)}
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline" className="text-[11px] text-slate-700">
                                {data.periodComparison.averageInvoiceValueExGst.delta >= 0 ? '+' : ''}{data.periodComparison.averageInvoiceValueExGst.percentDelta}%
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center text-xs text-slate-500">
                              Billing Density
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </div>
                  </Card>

                  {/* Account Movement & Churn Watch */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Top Expanding Accounts */}
                    <Card className="bg-white border-emerald-200/80 shadow-sm rounded-xl overflow-hidden">
                      <CardHeader className="p-4 bg-emerald-50/50 border-b border-emerald-100 flex flex-row items-center justify-between">
                        <div>
                          <CardTitle className="text-sm font-bold text-emerald-950 flex items-center gap-1.5">
                            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                            Top Expanding Client Accounts
                          </CardTitle>
                          <CardDescription className="text-[11px] text-emerald-800">
                            Clients with largest positive revenue growth between baseline and current period.
                          </CardDescription>
                        </div>
                        <Badge className="bg-emerald-100 text-emerald-900 text-[10px] font-semibold">
                          Growth Drivers
                        </Badge>
                      </CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader className="bg-slate-50/60">
                            <TableRow>
                              <TableHead className="text-xs font-semibold">Customer</TableHead>
                              <TableHead className="text-xs font-semibold">State</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Prior Spend</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Current Spend</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Growth ($ / %)</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.periodComparison.topExpandingAccounts.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={5} className="text-center py-6 text-xs text-slate-500">
                                  No expanding accounts recorded in this period comparison.
                                </TableCell>
                              </TableRow>
                            ) : (
                              data.periodComparison.topExpandingAccounts.map((a) => (
                                <TableRow key={a.customerId} className="hover:bg-slate-50/80 text-xs">
                                  <TableCell className="font-semibold text-slate-900 max-w-[140px] truncate" title={a.customerName}>
                                    {a.customerName}
                                  </TableCell>
                                  <TableCell>
                                    <Badge variant="outline" className="text-[10px] py-0">
                                      {a.state}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-right text-slate-600">
                                    ${a.priorInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right font-bold text-slate-900">
                                    ${a.currentInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <div className="font-bold text-emerald-700">
                                      +${a.deltaExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                                    </div>
                                    <span className="text-[10px] text-emerald-600">
                                      {a.status === 'new' ? 'New Client' : `+${a.percentDelta}%`}
                                    </span>
                                  </TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>

                    {/* Top Contracting Accounts / Churn Watch */}
                    <Card className="bg-white border-rose-200/80 shadow-sm rounded-xl overflow-hidden">
                      <CardHeader className="p-4 bg-rose-50/50 border-b border-rose-100 flex flex-row items-center justify-between">
                        <div>
                          <CardTitle className="text-sm font-bold text-rose-950 flex items-center gap-1.5">
                            <TrendingDown className="w-4 h-4 text-rose-600" />
                            Top Contracting Client Accounts (Churn Watch)
                          </CardTitle>
                          <CardDescription className="text-[11px] text-rose-800">
                            Clients with largest billing drops — early risk alert for retention teams.
                          </CardDescription>
                        </div>
                        <Badge className="bg-rose-100 text-rose-900 text-[10px] font-semibold">
                          Early Risk Alert
                        </Badge>
                      </CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader className="bg-slate-50/60">
                            <TableRow>
                              <TableHead className="text-xs font-semibold">Customer</TableHead>
                              <TableHead className="text-xs font-semibold">State</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Prior Spend</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Current Spend</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Drop ($ / %)</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.periodComparison.topContractingAccounts.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={5} className="text-center py-6 text-xs text-slate-500">
                                  No contracting accounts recorded in this period comparison.
                                </TableCell>
                              </TableRow>
                            ) : (
                              data.periodComparison.topContractingAccounts.map((a) => (
                                <TableRow key={a.customerId} className="hover:bg-slate-50/80 text-xs">
                                  <TableCell className="font-semibold text-slate-900 max-w-[140px] truncate" title={a.customerName}>
                                    {a.customerName}
                                  </TableCell>
                                  <TableCell>
                                    <Badge variant="outline" className="text-[10px] py-0">
                                      {a.state}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-right text-slate-600">
                                    ${a.priorInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right font-bold text-slate-900">
                                    ${a.currentInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <div className="font-bold text-rose-700">
                                      -${Math.abs(a.deltaExGst).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                                    </div>
                                    <span className="text-[10px] text-rose-600">
                                      {a.status === 'churned' ? 'Full Churn ($0)' : `${a.percentDelta}%`}
                                    </span>
                                  </TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Quarterly Trajectory Matrix (QoQ) */}
                  {data.quarterlyTrends && data.quarterlyTrends.length > 0 && (
                    <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                      <CardHeader className="p-5 border-b border-slate-100">
                        <CardTitle className="text-lg font-bold text-slate-900">
                          Quarterly Performance Matrix (QoQ Trajectory)
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          Rolling quarterly financials showing gross customer billings, franchisee commissions, and quarterly sequential growth rate.
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader className="bg-slate-50/80">
                            <TableRow>
                              <TableHead className="text-xs font-semibold">Fiscal Quarter</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Total Invoiced (Ex GST)</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Commission Bills (Ex GST)</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Retained Franchisor Margin</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Effective Margin</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Invoice Volume</TableHead>
                              <TableHead className="text-right text-xs font-semibold">Sequential QoQ Growth</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {data.quarterlyTrends.map((q) => (
                              <TableRow key={q.quarter} className="hover:bg-slate-50/80 text-sm">
                                <TableCell className="font-bold text-slate-900">
                                  {q.label}
                                </TableCell>
                                <TableCell className="text-right font-bold text-slate-900">
                                  ${q.invoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right font-semibold text-emerald-700">
                                  ${q.commissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right font-semibold text-[#095c7b]">
                                  ${q.retainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right">
                                  <Badge className="bg-slate-100 text-slate-800 text-[11px] font-semibold">
                                    {q.marginPercent}%
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-right text-slate-600">
                                  {q.invoicesCount}
                                </TableCell>
                                <TableCell className="text-right">
                                  {q.qoqGrowthPercent !== 0 ? (
                                    <Badge className={`text-[11px] font-bold ${q.qoqGrowthPercent > 0 ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                                      {q.qoqGrowthPercent > 0 ? '+' : ''}{q.qoqGrowthPercent}%
                                    </Badge>
                                  ) : (
                                    <span className="text-xs text-slate-400">Baseline</span>
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  )}
                </>
              ) : (
                <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl p-8 text-center text-sm text-slate-500">
                  Select a comparison mode (Prior Month, Prior Quarter, or Prior Year) from the toolbar above to activate variance analysis.
                </Card>
              )}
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
