'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import {
  RefreshCw,
  DollarSign,
  CheckCircle2,
  Clock,
  Store,
  Building2,
  FileText,
  Download,
  Search,
  ArrowRight,
  ArrowUpRight,
  Hash,
  Layers,
  TrendingUp,
  Plus,
  Loader2,
  Eye,
  RotateCcw,
  BookOpen,
  Package,
  BarChart3,
  Calendar,
  ArrowUp,
  ArrowDown,
  X,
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
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { resolveFranchiseeDisplayName } from '@/lib/franchisee-resolver';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import {
  type FranchiseeBill,
  type GLJournalEntry,
  type ChartOfAccountDoc,
  type GLAccountType,
  compareFranchiseeBillsByInvoiceDateDesc,
} from '@/lib/accounting-types';
import type { Invoice } from '@/lib/types';
import { safeFormatDate } from '@/lib/utils';
import { FranchiseeBillDialog } from '@/components/admin/franchisee-bill-dialog';
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog';

interface AccountBalanceRow extends ChartOfAccountDoc {
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
  transactionCount: number;
}

interface FranchiseeSummaryRow {
  franchiseeId: string;
  franchiseeName: string;
  defaultCommissionRatePercent: number;
  billsCount: number;
  paidBillsCount: number;
  awaitingBillsCount: number;
  customerInvoicedExGst: number;
  totalCommissionExGst: number;
  totalCommissionIncGst: number;
  paidCommissionIncGst: number;
  awaitingCommissionIncGst: number;
  franchisorRetainedExGst: number;
}

interface MonthlyTrendRow {
  month: string;
  invoicedExGst: number;
  customerPaidIncGst: number;
  franchiseeCommissionExGst: number;
  franchiseePaidExGst: number;
  franchisorMarginExGst: number;
  invoicesCount: number;
}

const THEME_COLORS = {
  primary: '#095C7B',
  secondary: '#A8763A',
  emerald: '#059669',
  amber: '#D97706',
};

function formatCurrency(val: number | undefined | null): string {
  const num = Number(val || 0);
  return `$${num.toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function FinancialDashboardClient({
  defaultTab = 'cascade',
}: {
  defaultTab?: 'cascade' | 'coa' | 'franchisees' | 'analytics';
} = {}) {
  const { toast } = useToast();

  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isSyncingBackfill, setIsSyncingBackfill] = useState<boolean>(false);
  const [processingBillId, setProcessingBillId] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>('');

  // Filters
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedFranchisee, setSelectedFranchisee] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [invoiceDateSortDir, setInvoiceDateSortDir] = useState<'desc' | 'asc'>('desc');
  const [activeTab, setActiveTab] = useState<
    'cascade' | 'coa' | 'franchisees' | 'analytics'
  >(defaultTab);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (
        tabParam === 'cascade' ||
        tabParam === 'coa' ||
        tabParam === 'franchisees' ||
        tabParam === 'analytics'
      ) {
        setActiveTab(tabParam);
      }
    }
  }, []);
  const [selectedGlAccountFilter, setSelectedGlAccountFilter] = useState<string>('all');

  // Data state
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [kpis, setKpis] = useState({
    totalInvoicesCount: 0,
    paidBillsCount: 0,
    awaitingBillsCount: 0,
    totalInvoicedExGst: 0,
    totalInvoicedGst: 0,
    totalInvoicedIncGst: 0,
    totalCustomerPaidExGst: 0,
    totalCustomerPaidIncGst: 0,
    totalReceivablesIncGst: 0,
    totalBillsRaisedExGst: 0,
    totalBillsRaisedGst: 0,
    totalBillsRaisedIncGst: 0,
    totalBillsPaidExGst: 0,
    totalBillsPaidIncGst: 0,
    totalBillsPayableIncGst: 0,
    totalFranchisorRetainedExGst: 0,
    realizedFranchisorRetainedExGst: 0,
  });
  const [accountBalances, setAccountBalances] = useState<AccountBalanceRow[]>([]);
  const [monthlyTrend, setMonthlyTrend] = useState<MonthlyTrendRow[]>([]);
  const [franchiseeSummaries, setFranchiseeSummaries] = useState<FranchiseeSummaryRow[]>([]);
  const [bills, setBills] = useState<FranchiseeBill[]>([]);
  const [journalEntries, setJournalEntries] = useState<GLJournalEntry[]>([]);

  // Selected Bill Dialog
  const [selectedBill, setSelectedBill] = useState<FranchiseeBill | null>(null);
  const [isBillDialogOpen, setIsBillDialogOpen] = useState<boolean>(false);

  // Selected Customer Invoice Dialog
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedInvoiceMeta, setSelectedInvoiceMeta] = useState<{
    companyId?: string;
    companyName?: string;
    companyAbn?: string;
    maapBankAcctNo?: string;
    companyAddress?: Record<string, any>;
    franchiseeName?: string;
  }>({});
  const [isInvoiceDialogOpen, setIsInvoiceDialogOpen] = useState<boolean>(false);
  const [loadingInvoiceId, setLoadingInvoiceId] = useState<string | null>(null);

  // Add/Edit Chart of Account Modal
  const [isAccountModalOpen, setIsAccountModalOpen] = useState<boolean>(false);
  const [newAccountForm, setNewAccountForm] = useState<{
    code: string;
    name: string;
    type: GLAccountType;
    category: string;
    description: string;
  }>({
    code: '',
    name: '',
    type: 'Revenue',
    category: 'Operating Revenue',
    description: '',
  });
  const [isSavingAccount, setIsSavingAccount] = useState<boolean>(false);

  const loadAccountingData = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setLoading(true);

      try {
        const params = new URLSearchParams({
          month: selectedMonth,
          franchiseeId: selectedFranchisee,
          status: selectedStatus,
        });
        const res = await fetch(`/api/accounting/overview?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load accounting data');
        }

        setAvailableMonths(data.availableMonths || []);
        if (data.kpis) setKpis(data.kpis);
        setAccountBalances(data.accountBalances || []);
        setMonthlyTrend(data.monthlyTrend || []);
        setFranchiseeSummaries(data.franchiseeSummaries || []);
        setBills(data.bills || []);
        setJournalEntries(data.journalEntries || []);

        const now = new Date();
        const formatTime = now.toLocaleTimeString('en-AU', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        });
        const formatDate = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;
        setLastUpdated(`${formatDate} at ${formatTime.toLowerCase()}`);
      } catch (err: any) {
        console.error('Failed to load accounting overview:', err);
        toast({
          variant: 'destructive',
          title: 'Failed to load accounting overview',
          description: err?.message || 'Could not fetch financial data.',
        });
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [selectedMonth, selectedFranchisee, selectedStatus, toast]
  );

  useEffect(() => {
    loadAccountingData();
  }, [loadAccountingData]);

  // Unique franchisees for dropdown
  const franchiseeOptions = useMemo(() => {
    const map = new Map<string, string>();
    franchiseeSummaries.forEach((f) => {
      if (f.franchiseeId) {
        const resolved = resolveFranchiseeDisplayName(f.franchiseeName || f.franchiseeId) || f.franchiseeName || f.franchiseeId;
        map.set(f.franchiseeId, resolved);
      }
    });
    bills.forEach((b) => {
      if (b.franchiseeId) {
        const resolved = resolveFranchiseeDisplayName(b.franchiseeName || b.franchiseeId) || b.franchiseeName || b.franchiseeId;
        map.set(b.franchiseeId, resolved);
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));
  }, [franchiseeSummaries, bills]);

  // Search-filtered and Invoice-Date-sorted bills (latest invoice date on top by default)
  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matching = !q
      ? [...bills]
      : bills.filter((b) => {
          const formattedDate = safeFormatDate(b.billDate, 'dd MMM yyyy').toLowerCase();
          return (
            b.billNumber?.toLowerCase().includes(q) ||
            b.linkedInvoiceId?.toLowerCase().includes(q) ||
            b.customerName?.toLowerCase().includes(q) ||
            b.franchiseeName?.toLowerCase().includes(q) ||
            b.billingMonth?.toLowerCase().includes(q) ||
            b.billDate?.toLowerCase().includes(q) ||
            formattedDate.includes(q) ||
            (b.lines || []).some(
              (l) =>
                l.itemName?.toLowerCase().includes(q) ||
                l.revenueAccountCode?.toLowerCase().includes(q) ||
                l.commissionAccountCode?.toLowerCase().includes(q)
            )
          );
        });

    return matching.sort((a, b) => {
      const cmp = compareFranchiseeBillsByInvoiceDateDesc(a, b);
      return invoiceDateSortDir === 'desc' ? cmp : -cmp;
    });
  }, [bills, searchQuery, invoiceDateSortDir]);

  // Filtered Journal Entries for COA tab
  const filteredJournalEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return journalEntries.filter((je) => {
      if (selectedGlAccountFilter !== 'all') {
        const hasAccount = (je.lines || []).some(
          (l) => l.accountCode === selectedGlAccountFilter
        );
        if (!hasAccount) return false;
      }
      if (!q) return true;
      return (
        je.entryNumber?.toLowerCase().includes(q) ||
        je.linkedInvoiceId?.toLowerCase().includes(q) ||
        je.linkedBillId?.toLowerCase().includes(q) ||
        je.customerName?.toLowerCase().includes(q) ||
        je.franchiseeName?.toLowerCase().includes(q) ||
        je.description?.toLowerCase().includes(q)
      );
    });
  }, [journalEntries, selectedGlAccountFilter, searchQuery]);

  const handleSyncBackfill = async () => {
    setIsSyncingBackfill(true);
    try {
      const res = await fetch('/api/accounting/backfill', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Sync failed');
      }
      toast({
        title: 'Accounting Ledger Synchronized',
        description: data.message,
      });
      await loadAccountingData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Synchronization Failed',
        description: err?.message || 'Could not synchronize franchisee bills.',
      });
    } finally {
      setIsSyncingBackfill(false);
    }
  };

  const handleOpenCustomerInvoice = async (bill: FranchiseeBill) => {
    setLoadingInvoiceId(bill.linkedInvoiceId);
    try {
      const res = await fetch(
        `/api/accounting/payments?invoiceId=${encodeURIComponent(
          bill.linkedInvoiceId
        )}&companyId=${encodeURIComponent(
          bill.linkedCompanyId || bill.customerId || ''
        )}&includeInvoice=true`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);

      if (res.ok && data?.success && data?.invoice) {
        setSelectedInvoice(data.invoice as Invoice);
        setSelectedInvoiceMeta({
          companyId: data.company?.companyId || bill.linkedCompanyId || bill.customerId,
          companyName: data.company?.companyName || bill.customerName,
          companyAbn: data.company?.companyAbn || '',
          maapBankAcctNo: data.company?.maapBankAcctNo || '',
          companyAddress: data.company?.companyAddress || {},
          franchiseeName: data.company?.franchiseeName || bill.franchiseeName,
        });
        setIsInvoiceDialogOpen(true);

        if (data.bill && data.bill.billSubtotalExGst !== bill.billSubtotalExGst) {
          setBills((prev) =>
            prev.map((b) => (b.id === data.bill.id ? data.bill : b))
          );
        }
        return;
      }

      // Client-side fallback: construct the Invoice view directly from the linked FranchiseeBill
      const fallbackInvoice = {
        id: bill.linkedInvoiceId,
        invoiceDocumentID: bill.linkedInvoiceDocumentId || bill.linkedInvoiceId,
        invoiceDate: bill.billDate,
        dueDate: bill.dueDate || undefined,
        periodStartDate: bill.periodStartDate || undefined,
        periodEndDate: bill.periodEndDate || undefined,
        invoiceStatus: bill.status === 'Paid' ? 'Paid' : 'Open',
        invoiceType: 'Service',
        subtotalExGst: bill.customerInvoiceSubtotalExGst,
        gstTotal: bill.customerInvoiceGstTotal,
        totalIncGst: bill.customerInvoiceTotalIncGst,
        invoiceTotal: String(bill.customerInvoiceTotalIncGst || 0),
        companyId: bill.linkedCompanyId || bill.customerId,
        companyName: bill.customerName,
        franchiseeName: bill.franchiseeName,
        items: (bill.lines || []).map((l) => ({
          itemId: l.itemId || '',
          itemCode: l.itemCode || '',
          itemName: l.itemName || 'Service',
          service: l.itemName || 'Service',
          qty: l.qty || 1,
          rate: l.customerUnitRate || l.customerLineTotalExGst || 0,
          totalAmount: l.customerLineTotalExGst || 0,
          gstApplicable: l.gstApplicable || 'Yes',
          itemDetails: l.itemDetails || '',
        })),
      } as unknown as Invoice;

      setSelectedInvoice(fallbackInvoice);
      setSelectedInvoiceMeta({
        companyId: bill.linkedCompanyId || bill.customerId,
        companyName: bill.customerName,
        companyAbn: '',
        maapBankAcctNo: '',
        companyAddress: {},
        franchiseeName: bill.franchiseeName,
      });
      setIsInvoiceDialogOpen(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Could Not Open Invoice',
        description: err?.message || 'Failed to fetch customer invoice details.',
      });
    } finally {
      setLoadingInvoiceId(null);
    }
  };

  const handlePaymentCascade = async (
    bill: FranchiseeBill,
    action: 'mark_paid' | 'mark_unpaid'
  ) => {
    setProcessingBillId(bill.id);
    try {
      const res = await fetch('/api/accounting/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: bill.linkedInvoiceId,
          billId: bill.id,
          companyId: bill.linkedCompanyId,
          action,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update payment status');
      }
      toast({
        title:
          action === 'mark_paid'
            ? 'Customer Invoice & Franchisee Bill Paid'
            : 'Reverted to Awaiting Payment',
        description: data.message,
      });
      await loadAccountingData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Payment Update Failed',
        description: err?.message || 'Could not update payment status.',
      });
    } finally {
      setProcessingBillId(null);
    }
  };

  const handleSaveAccountCode = async () => {
    if (!newAccountForm.code.trim() || !newAccountForm.name.trim()) {
      toast({
        variant: 'destructive',
        title: 'Missing Fields',
        description: 'Account Code and Account Name are required.',
      });
      return;
    }
    setIsSavingAccount(true);
    try {
      const res = await fetch('/api/accounting/chart-of-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newAccountForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save account');
      }
      toast({
        title: 'Accounting Number Saved',
        description: `Account ${newAccountForm.code} - ${newAccountForm.name} saved to Chart of Accounts.`,
      });
      setIsAccountModalOpen(false);
      setNewAccountForm({
        code: '',
        name: '',
        type: 'Revenue',
        category: 'Operating Revenue',
        description: '',
      });
      await loadAccountingData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Save Account',
        description: err?.message || 'Could not save account code.',
      });
    } finally {
      setIsSavingAccount(false);
    }
  };

  const handleExportCsv = () => {
    if (activeTab === 'coa') {
      const headers = [
        'Account Code',
        'Account Name',
        'Type',
        'Category',
        'Normal Balance',
        'Total Debit ($)',
        'Total Credit ($)',
        'Net Balance ($)',
        'Transaction Count',
      ];
      const rows = accountBalances.map((a) => [
        `"${a.code}"`,
        `"${a.name}"`,
        `"${a.type}"`,
        `"${a.category}"`,
        `"${a.normalBalance}"`,
        a.totalDebit.toFixed(2),
        a.totalCredit.toFixed(2),
        a.netBalance.toFixed(2),
        a.transactionCount,
      ]);
      const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mailplus-chart-of-accounts-${selectedMonth}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const headers = [
      'Customer Invoice #',
      'Invoice Date',
      'Linked Franchisee Bill #',
      'Billing Month',
      'Customer Name',
      'Franchisee Name',
      'Franchisee Default Rate (%)',
      'Customer Invoice Ex GST ($)',
      'Customer Invoice Inc GST ($)',
      'Franchisee Bill Ex GST ($)',
      'Franchisee Bill GST ($)',
      'Franchisee Bill Inc GST ($)',
      'MailPlus Retained Ex GST ($)',
      'Customer Invoice Status',
      'Franchisee Bill Status',
      'AR Account Code',
      'AP Account Code',
      'Revenue Account Codes',
      'Commission Account Codes',
    ];
    const rows = filteredBills.map((b) => {
      const revCodes = Array.from(
        new Set((b.lines || []).map((l) => l.revenueAccountCode))
      ).join(';');
      const commCodes = Array.from(
        new Set((b.lines || []).map((l) => l.commissionAccountCode))
      ).join(';');
      return [
        `"${b.linkedInvoiceId}"`,
        `"${safeFormatDate(b.billDate, 'dd MMM yyyy')}"`,
        `"${b.billNumber}"`,
        `"${b.billingMonth}"`,
        `"${(b.customerName || '').replace(/"/g, '""')}"`,
        `"${(b.franchiseeName || '').replace(/"/g, '""')}"`,
        Math.round((b.franchiseeDefaultCommissionRate || 0.7) * 100),
        Number(b.customerInvoiceSubtotalExGst || 0).toFixed(2),
        Number(b.customerInvoiceTotalIncGst || 0).toFixed(2),
        Number(b.billSubtotalExGst || 0).toFixed(2),
        Number(b.billGstTotal || 0).toFixed(2),
        Number(b.billTotalIncGst || 0).toFixed(2),
        Number(b.franchisorRetainedExGst || 0).toFixed(2),
        `"${b.customerInvoiceStatus}"`,
        `"${b.status}"`,
        `"${b.arAccountCode || '1200'}"`,
        `"${b.apAccountCode || '2100'}"`,
        `"${revCodes}"`,
        `"${commCodes}"`,
      ];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mailplus-invoices-and-franchisee-bills-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedMonth !== 'all' ||
    selectedFranchisee !== 'all' ||
    selectedStatus !== 'all';

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedMonth('all');
    setSelectedFranchisee('all');
    setSelectedStatus('all');
  };

  return (
    <div className="flex flex-col gap-6 w-full max-w-7xl mx-auto pb-16 bg-background">
      {/* Top Hero Card with 2-Page Module Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-6 space-y-4">
        {/* Clean 2-Page Module Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="inline-flex items-center rounded-xl bg-slate-100/90 p-1 gap-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-white text-[#095c7b] shadow-xs">
              <DollarSign className="h-3.5 w-3.5" />
              Accounting &amp; Bills
            </span>
            <Link
              href="/admin/services"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-white/60 transition-all"
            >
              <Package className="h-3.5 w-3.5 text-[#095c7b]" />
              Service Commissions
            </Link>
          </div>

          <div className="flex items-center gap-3">
            {lastUpdated && (
              <span className="text-[11px] text-slate-500 hidden sm:inline">
                Synced {lastUpdated}
              </span>
            )}
            <Link
              href="/admin/customer-invoicing"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#095c7b] hover:underline"
            >
              Go to Customer Invoicing
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Hero Title & Primary Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center shrink-0 mt-0.5">
              <DollarSign className="h-6 w-6 text-[#095c7b]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  Accounting &amp; Franchisee Billing
                </h1>
                <Badge
                  variant="outline"
                  className="bg-[#095c7b]/5 text-[#095c7b] border-[#095c7b]/20 text-xs font-semibold"
                >
                  AR 1200 &rarr; AP 2100 Auto-Cascade
                </Badge>
              </div>
              <p className="text-sm text-slate-600 mt-1 max-w-3xl">
                Every customer invoice generates a linked franchisee commission bill calculated per
                service commission structure. Paying the customer invoice automatically settles the
                franchisee bill and posts General Ledger entries.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Link href="/financial-reporting">
                <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
                Financial Management Report
              </Link>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => loadAccountingData(true)}
              disabled={isRefreshing || loading}
              className="h-9 bg-white border-slate-200 text-slate-700 hover:bg-slate-50 text-xs gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  isRefreshing ? 'animate-spin text-[#095c7b]' : 'text-slate-500'
                }`}
              />
              Refresh
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleSyncBackfill}
              disabled={isSyncingBackfill}
              className="h-9 bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              {isSyncingBackfill ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5" />
              )}
              Sync Invoices &rarr; Bills &amp; GL
            </Button>

            <Button
              size="sm"
              onClick={handleExportCsv}
              className="h-9 bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-semibold gap-1.5 shadow-xs cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        </div>
      </div>

      {/* Row 1: Executive Accounting KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Gross Customer Invoices Raised */}
        <div className="rounded-2xl p-5 text-white shadow-sm flex flex-col justify-between bg-[#095c7b] border border-[#095c7b]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-white/85">
              Customer Invoices (AR 1200)
            </span>
            <div className="h-8 w-8 rounded-lg bg-white/10 flex items-center justify-center">
              <FileText className="h-4 w-4 text-white" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tracking-tight">
              {formatCurrency(kpis.totalInvoicedExGst)}{' '}
              <span className="text-xs font-normal text-white/80">ex GST</span>
            </div>
            <div className="text-xs text-white/85 mt-1 font-mono">
              {formatCurrency(kpis.totalInvoicedIncGst)} inc GST &bull; {kpis.totalInvoicesCount}{' '}
              invoices
            </div>
          </div>
          <div className="text-[11px] text-white/85 mt-3 pt-2.5 border-t border-white/15 flex justify-between items-center">
            <span>Open Receivables:</span>
            <span className="font-mono font-bold">
              {formatCurrency(kpis.totalReceivablesIncGst)} inc GST
            </span>
          </div>
        </div>

        {/* KPI 2: Linked Franchisee Bills (Commissions) */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 text-slate-900 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-emerald-800">
              Franchisee Bills (AP 2100)
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 border border-emerald-200/60 flex items-center justify-center">
              <Store className="h-4 w-4 text-emerald-700" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tracking-tight text-emerald-700">
              {formatCurrency(kpis.totalBillsRaisedExGst)}{' '}
              <span className="text-xs font-normal text-slate-500">ex GST</span>
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono">
              {formatCurrency(kpis.totalBillsRaisedIncGst)} inc GST total commissions
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-3 pt-2.5 border-t border-slate-100 flex justify-between items-center">
            <span>Awaiting Customer Pay:</span>
            <span className="font-mono font-bold text-amber-700">
              {formatCurrency(kpis.totalBillsPayableIncGst)} ({kpis.awaitingBillsCount})
            </span>
          </div>
        </div>

        {/* KPI 3: Settled Payments & Disbursed Commissions */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 text-slate-900 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-slate-600">
              Settled Cascade (1100 / 1110)
            </span>
            <div className="h-8 w-8 rounded-lg bg-sky-50 border border-sky-200/60 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4 text-[#095c7b]" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900">
              {formatCurrency(kpis.totalCustomerPaidIncGst)}{' '}
              <span className="text-xs font-normal text-slate-500">collected</span>
            </div>
            <div className="text-xs text-emerald-700 font-semibold mt-1 font-mono">
              &rarr; {formatCurrency(kpis.totalBillsPaidIncGst)} inc GST paid to franchisees
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-3 pt-2.5 border-t border-slate-100 flex justify-between items-center">
            <span>Settled Invoice/Bill Pairs:</span>
            <span className="font-mono font-bold text-emerald-700">
              {kpis.paidBillsCount} / {kpis.totalInvoicesCount} Paid
            </span>
          </div>
        </div>

        {/* KPI 4: MailPlus Net Retained Margin */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 text-slate-900 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-[#095c7b]">
              MailPlus Retained Margin
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center">
              <TrendingUp className="h-4 w-4 text-[#095c7b]" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tracking-tight text-[#095c7b]">
              {formatCurrency(kpis.totalFranchisorRetainedExGst)}{' '}
              <span className="text-xs font-normal text-slate-500">ex GST</span>
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Invoice Subtotal minus Franchisee Commission Bills
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-3 pt-2.5 border-t border-slate-100 flex justify-between items-center">
            <span>Realized Cash Margin (Paid):</span>
            <span className="font-mono font-bold text-[#095c7b]">
              {formatCurrency(kpis.realizedFranchisorRetainedExGst)} ex GST
            </span>
          </div>
        </div>
      </div>

      {/* Unified Segmented Tabs + Filter Toolbar Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-4">
        {/* Segmented Pill Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('cascade')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'cascade'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Invoices &amp; Linked Bills</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  activeTab === 'cascade'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {filteredBills.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('coa')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'coa'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Hash className="h-3.5 w-3.5" />
              <span>Chart of Accounts &amp; GL</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  activeTab === 'coa'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {accountBalances.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('franchisees')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'franchisees'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              <span>Franchisee Statements</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  activeTab === 'franchisees'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {franchiseeSummaries.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'analytics'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Money Flow Charts</span>
            </button>
          </div>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              className="h-8 text-xs text-slate-600 hover:text-slate-900 gap-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Clear Filters
            </Button>
          )}
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <Input
              placeholder="Search Invoice #, Bill #, Customer, Franchisee..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-xs bg-slate-50/60 border-slate-200 focus:bg-white"
            />
          </div>

          <Select value={selectedMonth} onValueChange={setSelectedMonth}>
            <SelectTrigger className="h-9 text-xs bg-slate-50/60 border-slate-200">
              <SelectValue placeholder="Billing Month" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Billing Months</SelectItem>
              {availableMonths.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <SearchableSelect 
            value={selectedFranchisee} 
            onValueChange={setSelectedFranchisee}
            placeholder="All Franchisees"
            searchPlaceholder="Search franchisee..."
            sortAlphabetically={true}
            triggerClassName="h-9 text-xs bg-slate-50/60 border-slate-200"
          >
            <SearchableSelectItem value="all">All Franchisees</SearchableSelectItem>
            {franchiseeOptions.map(([id, name]) => (
              <SearchableSelectItem key={id} value={id}>
                {name}
              </SearchableSelectItem>
            ))}
          </SearchableSelect>

          <Select value={selectedStatus} onValueChange={setSelectedStatus}>
            <SelectTrigger className="h-9 text-xs bg-slate-50/60 border-slate-200">
              <SelectValue placeholder="Payment & Bill Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="awaiting">Open &rarr; Bill Awaiting Payment</SelectItem>
              <SelectItem value="paid">Paid &rarr; Invoice &amp; Bill Settled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* TAB 1: Customer Invoices & Linked Franchisee Bills Cascade */}
      {activeTab === 'cascade' && (
        <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-bold text-slate-900">
                Customer Invoices &harr; Linked Franchisee Commission Bills
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Every customer invoice generates a linked franchisee bill calculated per service
                commission structure (e.g. $100 service at 70% franchisee commission = $70 bill).
                Paying the customer invoice automatically pays the franchisee bill.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
              <span>
                Showing <strong className="text-slate-900">{filteredBills.length}</strong> linked
                records
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="py-14 flex items-center justify-center text-sm text-slate-500 gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-[#095c7b]" />
                Loading invoices and linked franchisee commission bills...
              </div>
            ) : filteredBills.length === 0 ? (
              <div className="py-14 text-center space-y-3 px-4">
                <p className="text-sm text-slate-600">
                  No linked franchisee commission bills found for the selected filter criteria.
                </p>
                <Button
                  size="sm"
                  onClick={handleSyncBackfill}
                  disabled={isSyncingBackfill}
                  className="bg-[#095c7b] hover:bg-[#074860] text-white text-xs cursor-pointer"
                >
                  {isSyncingBackfill ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : null}
                  Generate Linked Bills from Existing Customer Invoices
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                      <th className="py-3 px-4">Customer Invoice</th>
                      <th className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setInvoiceDateSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                          }
                          title={
                            invoiceDateSortDir === 'desc'
                              ? 'Sorted by Invoice Date: Latest first (click to sort Oldest first)'
                              : 'Sorted by Invoice Date: Oldest first (click to sort Latest first)'
                          }
                          className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer uppercase tracking-wider"
                        >
                          <span>Invoice Date</span>
                          {invoiceDateSortDir === 'desc' ? (
                            <ArrowDown className="h-3 w-3 text-[#095c7b]" />
                          ) : (
                            <ArrowUp className="h-3 w-3 text-[#095c7b]" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-3">Linked Bill #</th>
                      <th className="py-3 px-3">Customer</th>
                      <th className="py-3 px-3">Franchisee (Rate)</th>
                      <th className="py-3 px-3 text-right">Invoice (Ex GST)</th>
                      <th className="py-3 px-3">Commission Structure</th>
                      <th className="py-3 px-3 text-right text-emerald-800">
                        Franchisee Bill (Ex GST)
                      </th>
                      <th className="py-3 px-3 text-right text-[#095c7b]">
                        MailPlus Margin
                      </th>
                      <th className="py-3 px-3">Cascade Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBills.map((bill) => {
                      const isPaid = bill.status === 'Paid';
                      const isProcessing = processingBillId === bill.id;
                      const primaryModel =
                        bill.lines?.[0]?.commissionModel ||
                        'Percentage of Sales - Franchisee Defined';
                      const franRatePct = Math.round(
                        (bill.franchiseeDefaultCommissionRate || 0.7) * 100
                      );
                      const formattedInvoiceDate = safeFormatDate(bill.billDate, 'dd MMM yyyy');

                      return (
                        <tr
                          key={bill.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleOpenCustomerInvoice(bill)}
                              title={`View Customer Invoice #${bill.linkedInvoiceId}`}
                              className="text-[#095c7b] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              {loadingInvoiceId === bill.linkedInvoiceId ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <FileText className="h-3 w-3 text-[#095c7b]/80" />
                              )}
                              <span>#{bill.linkedInvoiceId}</span>
                            </button>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-900 flex items-center gap-1">
                              <Calendar className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>
                                {formattedInvoiceDate !== '-' ? formattedInvoiceDate : bill.billDate || bill.billingMonth}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              Period: {bill.billingMonth}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 font-mono font-semibold text-[#095c7b] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBill(bill);
                                setIsBillDialogOpen(true);
                              }}
                              className="hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              {bill.billNumber}
                            </button>
                          </td>
                          <td className="py-3.5 px-3">
                            <div
                              className="font-semibold text-slate-900 max-w-[220px] truncate"
                              title={bill.customerName}
                            >
                              {bill.customerName}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                              {bill.customerId ? `ID: ${bill.customerId} • ` : ''}AR:{' '}
                              {bill.arAccountCode || '1200'}
                            </div>
                          </td>
                          <td className="py-3.5 px-3">
                            <div
                              className="font-semibold text-slate-900 max-w-[200px] truncate flex items-center gap-1.5"
                              title={bill.franchiseeName}
                            >
                              <Store className="h-3 w-3 text-[#095c7b] shrink-0" />
                              <span className="truncate">{bill.franchiseeName}</span>
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              Rate: <strong className="font-mono text-slate-700">{franRatePct}%</strong>{' '}
                              &bull; AP: <span className="font-mono">{bill.apAccountCode || '2100'}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap">
                            <div className="font-bold text-slate-900">
                              {formatCurrency(bill.customerInvoiceSubtotalExGst)}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {formatCurrency(bill.customerInvoiceTotalIncGst)} inc GST
                            </div>
                          </td>
                          <td className="py-3.5 px-3">
                            <div
                              className="text-[11px] font-medium text-slate-800 max-w-[190px] truncate"
                              title={primaryModel}
                            >
                              {primaryModel}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {(bill.lines || []).length} service line
                              {(bill.lines || []).length === 1 ? '' : 's'}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono bg-emerald-50/40 whitespace-nowrap">
                            <div className="font-bold text-emerald-700">
                              {formatCurrency(bill.billSubtotalExGst)}
                            </div>
                            <div className="text-[10px] text-emerald-800/80 mt-0.5">
                              {formatCurrency(bill.billTotalIncGst)} inc GST
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono whitespace-nowrap">
                            <div className="font-bold text-[#095c7b]">
                              {formatCurrency(bill.franchisorRetainedExGst)}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {Number(bill.franchisorEffectiveMarginPercent || 0).toFixed(1)}%
                            </div>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <Badge
                              className={
                                isPaid
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold px-2.5 py-0.5 shadow-none'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold px-2.5 py-0.5 shadow-none'
                              }
                            >
                              {isPaid
                                ? 'Invoice Paid → Bill Paid'
                                : 'Open • Bill Awaiting Payment'}
                            </Badge>
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={loadingInvoiceId === bill.linkedInvoiceId}
                                onClick={() => handleOpenCustomerInvoice(bill)}
                                title={`View Customer Invoice #${bill.linkedInvoiceId}`}
                                className="h-7 px-2.5 text-[11px] bg-white border-slate-200 hover:bg-slate-50 cursor-pointer"
                              >
                                {loadingInvoiceId === bill.linkedInvoiceId ? (
                                  <Loader2 className="h-3 w-3 mr-1 animate-spin text-[#095c7b]" />
                                ) : (
                                  <FileText className="h-3 w-3 mr-1 text-[#095c7b]" />
                                )}
                                Invoice
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSelectedBill(bill);
                                  setIsBillDialogOpen(true);
                                }}
                                title={`View Franchisee Bill ${bill.billNumber}`}
                                className="h-7 px-2.5 text-[11px] bg-white border-slate-200 hover:bg-slate-50 cursor-pointer"
                              >
                                <Eye className="h-3 w-3 mr-1 text-emerald-700" />
                                Bill
                              </Button>

                              {!isPaid ? (
                                <Button
                                  size="sm"
                                  disabled={isProcessing}
                                  onClick={() => handlePaymentCascade(bill, 'mark_paid')}
                                  className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                                >
                                  {isProcessing ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <>
                                      <CheckCircle2 className="h-3 w-3 mr-1" />
                                      Mark Paid
                                    </>
                                  )}
                                </Button>
                              ) : (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={isProcessing}
                                  onClick={() => handlePaymentCascade(bill, 'mark_unpaid')}
                                  title="Revert to Open / Unpaid"
                                  className="h-7 px-2 text-[11px] bg-white border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                                >
                                  {isProcessing ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <RotateCcw className="h-3 w-3" />
                                  )}
                                </Button>
                              )}
                            </div>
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
      )}

      {/* TAB 2: Chart of Accounts & General Ledger (Where Money Goes) */}
      {activeTab === 'coa' && (
        <div className="space-y-6">
          <Card className="bg-white border border-border rounded-xl shadow-sm">
            <CardHeader className="pb-3 border-b border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-primary">
                  Chart of Accounts (Accounting Numbers &amp; Trial Balance)
                </CardTitle>
                <CardDescription className="text-xs">
                  Finance reporting numbers showing exactly where money is coming from (Revenue{' '}
                  <code className="font-mono">4100–4900</code>) and where it is going (Franchisee
                  Commissions <code className="font-mono">5100</code>, AP{' '}
                  <code className="font-mono">2100</code>, AR{' '}
                  <code className="font-mono">1200</code>, Bank{' '}
                  <code className="font-mono">1100</code>). Click any account row to drill down
                  into its journal entries.
                </CardDescription>
              </div>
              <Button
                size="sm"
                onClick={() => setIsAccountModalOpen(true)}
                className="bg-[#095c7b] hover:bg-[#074860] text-white text-xs gap-1.5 shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Accounting Number
              </Button>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-border bg-slate-50 text-slate-600 font-semibold">
                      <th className="py-2.5 px-3">Account #</th>
                      <th className="py-2.5 px-3">Account Name</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3 text-right">Total Debits (DR)</th>
                      <th className="py-2.5 px-3 text-right">Total Credits (CR)</th>
                      <th className="py-2.5 px-3 text-right">Net Balance</th>
                      <th className="py-2.5 px-3 text-right">Entries</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {accountBalances.map((acc) => {
                      const isSelected = selectedGlAccountFilter === acc.code;
                      return (
                        <tr
                          key={acc.code}
                          onClick={() =>
                            setSelectedGlAccountFilter(isSelected ? 'all' : acc.code)
                          }
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#095c7b]/10 font-semibold'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-[#095c7b]">
                            {acc.code}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{acc.name}</div>
                            <div className="text-[11px] text-slate-500">{acc.description}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <Badge variant="outline" className="text-[10px]">
                              {acc.type}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{acc.category}</td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {formatCurrency(acc.totalDebit)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {formatCurrency(acc.totalCredit)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            {formatCurrency(acc.netBalance)}{' '}
                            <span className="text-[10px] font-normal text-slate-500">
                              ({acc.normalBalance === 'Debit' ? 'DR' : 'CR'})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {acc.transactionCount}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Double-Entry General Ledger Journal Entries Drill-down */}
          <Card className="bg-white border border-border rounded-xl shadow-sm">
            <CardHeader className="pb-3 border-b border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-primary" />
                <div>
                  <CardTitle className="text-base font-bold text-primary">
                    Double-Entry General Ledger Journal Entries
                    {selectedGlAccountFilter !== 'all'
                      ? ` — Filtered by Account #${selectedGlAccountFilter}`
                      : ''}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Audit trail of all Debit and Credit postings across Customer Invoices and
                    Franchisee Bills.
                  </CardDescription>
                </div>
              </div>
              {selectedGlAccountFilter !== 'all' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedGlAccountFilter('all')}
                  className="text-xs h-8 bg-white"
                >
                  Clear Account Filter (#{selectedGlAccountFilter})
                </Button>
              )}
            </CardHeader>
            <CardContent className="pt-4 space-y-3">
              {filteredJournalEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  No journal entries match the current filter.
                </div>
              ) : (
                filteredJournalEntries.slice(0, 50).map((je) => (
                  <div
                    key={je.id}
                    className="border border-slate-200 rounded-xl overflow-hidden bg-white"
                  >
                    <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#095c7b]">
                          {je.entryNumber}
                        </span>
                        <Badge
                          variant="outline"
                          className={
                            je.eventType === 'CUSTOMER_PAYMENT_AND_BILL_SETTLED'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]'
                              : 'bg-sky-50 text-sky-800 border-sky-200 text-[10px]'
                          }
                        >
                          {je.eventType === 'CUSTOMER_PAYMENT_AND_BILL_SETTLED'
                            ? 'Payment & Bill Settlement'
                            : 'Invoice & Bill Accrual'}
                        </Badge>
                        <span className="text-slate-700 font-medium">{je.description}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Period: {je.billingMonth} &bull; Balanced:{' '}
                        {formatCurrency(je.totalDebit)}
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-slate-100 text-slate-500 text-[11px]">
                            <th className="py-1.5 px-4 w-28">Account #</th>
                            <th className="py-1.5 px-4">Account Name</th>
                            <th className="py-1.5 px-4">Memo / Narration</th>
                            <th className="py-1.5 px-4 text-right w-32">Debit (DR)</th>
                            <th className="py-1.5 px-4 text-right w-32">Credit (CR)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(je.lines || []).map((line, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/50">
                              <td className="py-1.5 px-4 font-mono font-bold text-[#095c7b]">
                                {line.accountCode}
                              </td>
                              <td className="py-1.5 px-4 font-medium text-slate-800">
                                {line.accountName}
                              </td>
                              <td className="py-1.5 px-4 text-slate-600">{line.memo}</td>
                              <td className="py-1.5 px-4 text-right font-mono">
                                {line.debit > 0 ? formatCurrency(line.debit) : '—'}
                              </td>
                              <td className="py-1.5 px-4 text-right font-mono">
                                {line.credit > 0 ? formatCurrency(line.credit) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: Franchisee Commission Summary */}
      {activeTab === 'franchisees' && (
        <Card className="bg-white border border-border rounded-xl shadow-sm">
          <CardHeader className="pb-3 border-b border-border/60">
            <CardTitle className="text-base font-bold text-primary">
              Franchisee Commission Payable &amp; Payout Summary
            </CardTitle>
            <CardDescription className="text-xs">
              Aggregated commission bills by franchisee showing total customer sales, franchisee
              commission bills, paid commissions, and balances awaiting customer payment.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-border bg-slate-50 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">Franchisee</th>
                    <th className="py-2.5 px-3 text-center">Default Comm %</th>
                    <th className="py-2.5 px-3 text-center">Bills (Paid / Total)</th>
                    <th className="py-2.5 px-3 text-right">Customer Sales (Ex GST)</th>
                    <th className="py-2.5 px-3 text-right text-emerald-800">
                      Total Commission (Ex GST)
                    </th>
                    <th className="py-2.5 px-3 text-right text-emerald-700">
                      Paid to Franchisee (Inc GST)
                    </th>
                    <th className="py-2.5 px-3 text-right text-amber-700">
                      Awaiting Customer Pay (Inc GST)
                    </th>
                    <th className="py-2.5 px-3 text-right text-[#095c7b]">
                      MailPlus Retained (Ex GST)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {franchiseeSummaries.map((f) => (
                    <tr
                      key={f.franchiseeId || f.franchiseeName}
                      onClick={() => {
                        if (f.franchiseeId) {
                          setSelectedFranchisee(f.franchiseeId);
                          setActiveTab('cascade');
                        }
                      }}
                      className="hover:bg-slate-50/80 cursor-pointer"
                    >
                      <td className="py-3 px-3 font-semibold text-slate-900">
                        <div>{f.franchiseeName}</div>
                        <div className="text-[10px] font-mono text-slate-500">
                          ID: {f.franchiseeId}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-[#095c7b]">
                        {f.defaultCommissionRatePercent}%
                      </td>
                      <td className="py-3 px-3 text-center font-mono">
                        {f.paidBillsCount} / {f.billsCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-medium">
                        {formatCurrency(f.customerInvoicedExGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-emerald-800 bg-emerald-50/30">
                        {formatCurrency(f.totalCommissionExGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700">
                        {formatCurrency(f.paidCommissionIncGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-amber-700">
                        {formatCurrency(f.awaitingCommissionIncGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-[#095c7b]">
                        {formatCurrency(f.franchisorRetainedExGst)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 4: Visual Money Flow Charts */}
      {activeTab === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-white border border-border rounded-xl shadow-sm">
            <CardHeader className="pb-3 border-b border-border/60">
              <CardTitle className="text-base font-bold text-primary">
                Monthly Revenue vs. Franchisee Bills vs. MailPlus Margin (Ex GST)
              </CardTitle>
              <CardDescription className="text-xs">
                Comparison of total customer invoiced revenue, franchisee commission bills, and
                MailPlus retained margin per billing month.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={monthlyTrend}
                    margin={{ top: 10, right: 15, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis dataKey="month" fontSize={11} />
                    <YAxis
                      fontSize={11}
                      tickFormatter={(val) => `$${(val / 1000).toFixed(0)}k`}
                    />
                    <Tooltip formatter={(val: any) => formatCurrency(Number(val))} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Area
                      type="monotone"
                      dataKey="invoicedExGst"
                      name="Customer Revenue (Ex GST)"
                      stroke={THEME_COLORS.primary}
                      fill={THEME_COLORS.primary}
                      fillOpacity={0.15}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="franchiseeCommissionExGst"
                      name="Franchisee Commission Bills"
                      stroke={THEME_COLORS.emerald}
                      fill={THEME_COLORS.emerald}
                      fillOpacity={0.15}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="franchisorMarginExGst"
                      name="MailPlus Retained Margin"
                      stroke={THEME_COLORS.secondary}
                      fill={THEME_COLORS.secondary}
                      fillOpacity={0.15}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-border rounded-xl shadow-sm">
            <CardHeader className="pb-3 border-b border-border/60">
              <CardTitle className="text-base font-bold text-primary">
                Where the Money Goes — Balance by Accounting Code
              </CardTitle>
              <CardDescription className="text-xs">
                Net movement across Revenue (`4xxx`) and Direct Commission Expense (`5xxx`) GL
                accounts.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={accountBalances.filter(
                      (a) =>
                        (a.type === 'Revenue' || a.type === 'Expense') &&
                        (a.totalDebit > 0 || a.totalCredit > 0)
                    )}
                    margin={{ top: 10, right: 15, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis dataKey="code" fontSize={11} />
                    <YAxis
                      fontSize={11}
                      tickFormatter={(val) => `$${(val / 1000).toFixed(1)}k`}
                    />
                    <Tooltip
                      formatter={(val: any, _name: any, props: any) => [
                        formatCurrency(Number(val)),
                        props?.payload?.name || 'Balance',
                      ]}
                    />
                    <Bar
                      dataKey="netBalance"
                      name="Net Account Balance ($)"
                      fill={THEME_COLORS.primary}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Franchisee Commission Bill / RCTI Modal */}
      <FranchiseeBillDialog
        isOpen={isBillDialogOpen}
        onOpenChange={setIsBillDialogOpen}
        bill={selectedBill}
        onViewCustomerInvoice={(b) => {
          setIsBillDialogOpen(false);
          handleOpenCustomerInvoice(b);
        }}
        onPaymentCascadeUpdated={(updatedBill) => {
          setSelectedBill(updatedBill);
          loadAccountingData(true);
        }}
      />

      {/* Customer Invoice Detail / Print / Edit Modal */}
      <InvoiceDetailsDialog
        isOpen={isInvoiceDialogOpen}
        onOpenChange={setIsInvoiceDialogOpen}
        invoice={selectedInvoice}
        companyId={selectedInvoiceMeta.companyId}
        companyName={selectedInvoiceMeta.companyName}
        companyAbn={selectedInvoiceMeta.companyAbn}
        maapBankAcctNo={selectedInvoiceMeta.maapBankAcctNo}
        companyAddress={selectedInvoiceMeta.companyAddress}
        franchiseeName={selectedInvoiceMeta.franchiseeName}
        onInvoiceUpdated={() => {
          loadAccountingData(true);
        }}
        onInvoiceDeleted={() => {
          setIsInvoiceDialogOpen(false);
          loadAccountingData(true);
        }}
      />

      {/* Add / Edit Accounting Number Modal */}
      <Dialog open={isAccountModalOpen} onOpenChange={setIsAccountModalOpen}>
        <DialogContent className="max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#095c7b]">
              Add / Update Accounting Number (GL Code)
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Account Number (GL Code)</Label>
              <Input
                placeholder="e.g. 4600 or 5120"
                value={newAccountForm.code}
                onChange={(e) =>
                  setNewAccountForm((prev) => ({ ...prev, code: e.target.value }))
                }
                className="h-9 text-xs font-mono bg-white"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Account Name</Label>
              <Input
                placeholder="e.g. Special Courier Revenue"
                value={newAccountForm.name}
                onChange={(e) =>
                  setNewAccountForm((prev) => ({ ...prev, name: e.target.value }))
                }
                className="h-9 text-xs bg-white"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Account Type</Label>
              <Select
                value={newAccountForm.type}
                onValueChange={(val: GLAccountType) =>
                  setNewAccountForm((prev) => ({ ...prev, type: val }))
                }
              >
                <SelectTrigger className="h-9 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Asset">Asset (1000–1999)</SelectItem>
                  <SelectItem value="Liability">Liability (2000–2999)</SelectItem>
                  <SelectItem value="Equity">Equity (3000–3999)</SelectItem>
                  <SelectItem value="Revenue">Revenue (4000–4999)</SelectItem>
                  <SelectItem value="Expense">Expense / Direct Cost (5000–5999)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Category</Label>
              <Input
                placeholder="e.g. Operating Revenue or Direct Cost (COGS)"
                value={newAccountForm.category}
                onChange={(e) =>
                  setNewAccountForm((prev) => ({ ...prev, category: e.target.value }))
                }
                className="h-9 text-xs bg-white"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Description</Label>
              <Input
                placeholder="Purpose of this accounting code for Finance reporting..."
                value={newAccountForm.description}
                onChange={(e) =>
                  setNewAccountForm((prev) => ({ ...prev, description: e.target.value }))
                }
                className="h-9 text-xs bg-white"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAccountModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={isSavingAccount}
              onClick={handleSaveAccountCode}
              className="bg-[#095c7b] hover:bg-[#074860] text-white"
            >
              {isSavingAccount ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : null}
              Save Account Code
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
