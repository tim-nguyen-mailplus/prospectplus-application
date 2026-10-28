"use client";

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { 
  Building2, 
  Search, 
  Filter, 
  RefreshCw, 
  PlusCircle, 
  CheckCircle2, 
  ExternalLink, 
  SlidersHorizontal, 
  X,
  ChevronLeft,
  ChevronRight,
  Receipt,
  Clock,
  Store,
  Hash,
  Copy,
  Check,
  Bookmark,
  ShieldCheck,
  Link2,
  Calendar,
  Lock,
  MailCheck,
  Play,
  Eye,
  Ban,
  CalendarOff,
  UserCheck
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { format, subMonths, addMonths, parse } from 'date-fns';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';

import {
  getCompaniesFromFirebase,
  getInvoicesForCompaniesByMonth,
  getAllFranchisees,
} from '@/services/firebase';
import { isSignedOrWonCompany, isFranchiseeRole, canFranchiseeAccessLead } from '@/lib/lead-permissions';
import { resolveSpecialCustomerInfo } from '@/lib/special-customer-utils';
import { useAuth } from '@/hooks/use-auth';
import type { Lead, Invoice } from '@/lib/types';
import { safeFormatDate } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { CreateInvoiceDialog } from '@/components/create-invoice-dialog';
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog';
import { CompleteMonthlyInvoicingDialog } from '@/components/admin/complete-monthly-invoicing-dialog';

interface FilterState {
  franchisee: string;
  customerId: string;
  companyName: string;
  companyId: string;
  invoiceStatus: 'all' | 'not_invoiced_for_month' | 'invoiced_for_month';
}

export const INVOICING_QUEUE_STORAGE_KEY = 'prospectplus_invoicing_queue';

/**
 * Default Billing Month Rule:
 * If the user logs in during the 1st 2 weeks of a new month (day <= 14),
 * default to the previous month. Otherwise (day >= 15), default to the current month.
 */
export function getDefaultBillingMonth(): { yearMonth: string; isFirstTwoWeeksRule: boolean } {
  const now = new Date();
  const isFirstTwoWeeks = now.getDate() <= 14;
  const targetDate = isFirstTwoWeeks ? subMonths(now, 1) : now;
  return {
    yearMonth: format(targetDate, 'yyyy-MM'),
    isFirstTwoWeeksRule: isFirstTwoWeeks,
  };
}

export function formatBillingMonthLabel(yearMonth: string): string {
  try {
    const parsed = parse(`${yearMonth}-01`, 'yyyy-MM-dd', new Date());
    return format(parsed, 'MMMM yyyy');
  } catch {
    return yearMonth;
  }
}

export function CustomerInvoicingClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { userProfile, isSuperAdmin } = useAuth();
  const isFranchisee = isFranchiseeRole(userProfile) && !isSuperAdmin;

  // Billing month state (respects ?month=YYYY-MM query param or defaults via 1st 2 weeks rule)
  const defaultMonthInfo = useMemo(() => getDefaultBillingMonth(), []);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const paramMonth = searchParams?.get('month');
    if (paramMonth && /^\d{4}-\d{2}$/.test(paramMonth)) {
      return paramMonth;
    }
    return defaultMonthInfo.yearMonth;
  });

  const selectedMonthLabel = useMemo(
    () => formatBillingMonthLabel(selectedMonth),
    [selectedMonth]
  );

  // Available months for the dropdown (last 12 months + current + next month)
  const monthOptions = useMemo(() => {
    const now = new Date();
    const list: Array<{ value: string; label: string }> = [];
    for (let offset = -11; offset <= 1; offset++) {
      const d = addMonths(now, offset);
      const ym = format(d, 'yyyy-MM');
      const lbl = format(d, 'MMMM yyyy');
      list.push({ value: ym, label: lbl });
    }
    // Ensure selectedMonth is in the list
    if (!list.some((m) => m.value === selectedMonth)) {
      list.push({ value: selectedMonth, label: formatBillingMonthLabel(selectedMonth) });
    }
    return list.sort((a, b) => b.value.localeCompare(a.value));
  }, [selectedMonth]);

  const [companies, setCompanies] = useState<Lead[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [monthInvoicesMap, setMonthInvoicesMap] = useState<Record<string, Invoice | null>>({});
  const [lastInvoicesMap, setLastInvoicesMap] = useState<Record<string, Invoice | null>>({});
  const [loadingInvoices, setLoadingInvoices] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resolvedFranchiseeName, setResolvedFranchiseeName] = useState<string>('');

  // Monthly completion state
  const [monthCompletion, setMonthCompletion] = useState<any | null>(null);
  const [isCompleteDialogOpen, setIsCompleteDialogOpen] = useState<boolean>(false);

  // Active dialogs state
  const [createInvoiceCompany, setCreateInvoiceCompany] = useState<Lead | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedInvoiceCompany, setSelectedInvoiceCompany] = useState<Lead | null>(null);

  // Filter state
  const [filters, setFilters] = useState<FilterState>({
    franchisee: 'all',
    customerId: 'all',
    companyName: '',
    companyId: '',
    invoiceStatus: 'all',
  });

  // Pagination state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Fetch companies from Firebase
  const fetchCompanies = useCallback(async () => {
    setLoading(true);
    try {
      let franchiseeQuery = isFranchisee ? userProfile?.franchisee : undefined;

      // If user is a franchisee but franchisee name isn't directly on userProfile, try finding it from franchisee docs
      if (isFranchisee && !franchiseeQuery && userProfile?.email) {
        const allFrs = await getAllFranchisees();
        const matched = allFrs.find(
          (f) => f.email?.toLowerCase().trim() === userProfile.email?.toLowerCase().trim()
        );
        if (matched) {
          franchiseeQuery = matched.name;
        }
      }

      if (franchiseeQuery) {
        setResolvedFranchiseeName(franchiseeQuery);
      }

      const data = await getCompaniesFromFirebase({
        skipCoordinateCheck: true,
        franchisee: franchiseeQuery || undefined,
      });

      // List down companies with the status as signed/won only
      let signedWonOnly = data.filter((c) => isSignedOrWonCompany(c));

      // Extra safety check for franchisee role
      if (isFranchisee) {
        signedWonOnly = signedWonOnly.filter((c) => canFranchiseeAccessLead(c, userProfile));
      }

      // Secure Cash Special Customer rule:
      // In the customer invoicing page, show only the account where billing happens to the parent account.
      signedWonOnly = signedWonOnly.filter((c) => {
        const specInfo = resolveSpecialCustomerInfo(c);
        if (specInfo.isSpecial && specInfo.type === 'Secure Cash') {
          const isParentBilled =
            c.specialBillingRole === 'Parent Company' || specInfo.role === 'Parent Company';
          return isParentBilled;
        }
        return true;
      });

      // Sort alphabetically by companyName for consistent sequential invoicing
      signedWonOnly.sort((a, b) =>
        (a.companyName || '').localeCompare(b.companyName || '')
      );

      setCompanies(signedWonOnly);
    } catch (error) {
      console.error('Error fetching companies for invoicing:', error);
      toast({
        title: 'Error loading companies',
        description: 'Failed to retrieve signed customers from the database.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [isFranchisee, userProfile, toast]);

  useEffect(() => {
    fetchCompanies();
  }, [fetchCompanies]);

  // Unique sorted list of franchisees
  const uniqueFranchisees = useMemo(() => {
    const counts: Record<string, number> = {};
    companies.forEach((c) => {
      const f = (c.franchisee || '').trim();
      if (f) {
        counts[f] = (counts[f] || 0) + 1;
      }
    });

    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [companies]);

  // Active franchisee name for completion tracking
  const activeFranchiseeName = useMemo(() => {
    if (isFranchisee) {
      return (
        userProfile?.franchisee ||
        resolvedFranchiseeName ||
        uniqueFranchisees[0]?.name ||
        userProfile?.displayName ||
        'Franchisee'
      );
    }
    if (filters.franchisee !== 'all') {
      return filters.franchisee;
    }
    if (uniqueFranchisees.length === 1) {
      return uniqueFranchisees[0].name;
    }
    return 'All Territories';
  }, [isFranchisee, userProfile, resolvedFranchiseeName, uniqueFranchisees, filters.franchisee]);

  // Scope companies by selected franchisee (for accurate franchisee-level completion & customer selector)
  const franchiseeScopedCompanies = useMemo(() => {
    if (filters.franchisee === 'all') return companies;
    return companies.filter((c) => (c.franchisee || '').trim() === filters.franchisee);
  }, [companies, filters.franchisee]);

  // Load monthly invoice status for all companies in the active scope when `selectedMonth` or `franchiseeScopedCompanies` changes
  const refreshMonthInvoices = useCallback(async () => {
    if (franchiseeScopedCompanies.length === 0) {
      setMonthInvoicesMap({});
      return;
    }

    setLoadingInvoices(true);
    try {
      const targetIds = franchiseeScopedCompanies.map((c) => c.id);
      const { monthInvoicesMap: mMap, lastInvoicesMap: lMap } =
        await getInvoicesForCompaniesByMonth(targetIds, selectedMonth);
      setMonthInvoicesMap(mMap);
      setLastInvoicesMap((prev) => ({ ...prev, ...lMap }));
    } catch (err) {
      console.error('Failed to load monthly invoices:', err);
    } finally {
      setLoadingInvoices(false);
    }
  }, [franchiseeScopedCompanies, selectedMonth]);

  useEffect(() => {
    refreshMonthInvoices();
  }, [refreshMonthInvoices]);

  // Fetch completion status for the active franchisee + selectedMonth
  const fetchMonthCompletionStatus = useCallback(async () => {
    if (!selectedMonth || !activeFranchiseeName) return;
    try {
      const res = await fetch(
        `/api/invoices/complete-month?franchisee=${encodeURIComponent(
          activeFranchiseeName
        )}&billingMonth=${encodeURIComponent(selectedMonth)}`
      );
      if (res.ok) {
        const data = await res.json();
        setMonthCompletion(data.completed ? data.completion : null);
      }
    } catch (e) {
      console.error('Error checking monthly completion status:', e);
    }
  }, [activeFranchiseeName, selectedMonth]);

  useEffect(() => {
    fetchMonthCompletionStatus();
  }, [fetchMonthCompletionStatus]);

  // Auto-open completion modal if `?complete=true` is in URL
  useEffect(() => {
    if (!loading && !loadingInvoices && searchParams?.get('complete') === 'true') {
      setIsCompleteDialogOpen(true);
    }
  }, [loading, loadingInvoices, searchParams]);

  // Map of reconciled dispositions (from monthCompletion if already completed)
  const reconciliationByCompanyId = useMemo(() => {
    const map: Record<string, { action: 'no_services' | 'cancel'; notes?: string; cancellationReason?: string }> = {};
    const list = monthCompletion?.reconciliations;
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item?.companyId) {
          map[item.companyId] = item;
        }
      }
    }
    return map;
  }, [monthCompletion]);

  // Filtered companies
  const filteredCompanies = useMemo(() => {
    return franchiseeScopedCompanies.filter((c) => {
      // 1. Specific Customer selector filter
      if (filters.customerId !== 'all' && c.id !== filters.customerId) {
        return false;
      }

      // 2. Company Name filter
      if (filters.companyName.trim()) {
        const query = filters.companyName.trim().toLowerCase();
        const name = (c.companyName || '').toLowerCase();
        if (!name.includes(query)) return false;
      }

      // 3. Company ID / NetSuite ID filter
      if (filters.companyId.trim()) {
        const query = filters.companyId.trim().toLowerCase();
        const entityId = String(c.entityId || '').toLowerCase();
        const prospectPlusId = String(c.prospectPlusId || '').toLowerCase();
        const internalId = String(c.internalId || c.internalid || '').toLowerCase();
        const docId = String(c.id || '').toLowerCase();
        const linkedId = String(c.linkedSpecialAccountId || '').toLowerCase();

        const matchesId =
          entityId.includes(query) ||
          prospectPlusId.includes(query) ||
          internalId.includes(query) ||
          docId.includes(query) ||
          linkedId.includes(query);
        if (!matchesId) return false;
      }

      // 4. Monthly Invoicing status filter for `selectedMonth`
      if (filters.invoiceStatus !== 'all') {
        const isInvoicedForMonth = Boolean(monthInvoicesMap[c.id]);
        if (filters.invoiceStatus === 'invoiced_for_month' && !isInvoicedForMonth) {
          return false;
        }
        if (filters.invoiceStatus === 'not_invoiced_for_month' && isInvoicedForMonth) {
          return false;
        }
      }

      return true;
    });
  }, [franchiseeScopedCompanies, filters, monthInvoicesMap]);

  // Total pages and Paginated subset
  const totalPages = Math.max(1, Math.ceil(filteredCompanies.length / pageSize));

  const paginatedCompanies = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCompanies.slice(start, start + pageSize);
  }, [filteredCompanies, currentPage, pageSize]);

  // Monthly statistics & Uninvoiced customers list for the active franchisee scope
  const monthlyStats = useMemo(() => {
    let invoicedCount = 0;
    let totalInvoicedAmount = 0;
    const uninvoicedList: Lead[] = [];

    for (const c of franchiseeScopedCompanies) {
      const inv = monthInvoicesMap[c.id];
      if (inv) {
        invoicedCount++;
        const amt = Number(inv.invoiceTotal ?? (inv as any).totalAmount ?? 0);
        if (!isNaN(amt)) totalInvoicedAmount += amt;
      } else {
        uninvoicedList.push(c);
      }
    }

    return {
      totalSigned: franchiseeScopedCompanies.length,
      invoicedCount,
      notInvoicedCount: uninvoicedList.length,
      totalInvoicedAmount,
      uninvoicedList,
    };
  }, [franchiseeScopedCompanies, monthInvoicesMap]);

  // Save the current customer queue into sessionStorage and navigate to the workbench
  const navigateToCustomerInvoiceWorkbench = useCallback(
    (targetCompany: Lead, sourceList: Lead[] = filteredCompanies) => {
      try {
        const queueList = (sourceList.length > 0 ? sourceList : franchiseeScopedCompanies).map(
          (c) => ({
            id: c.id,
            companyName: c.companyName || 'Unknown Customer',
            entityId: String(
              c.entityId || c.prospectPlusId || c.internalId || c.internalid || c.id
            ),
            isInvoiced: Boolean(monthInvoicesMap[c.id]),
          })
        );
        sessionStorage.setItem(
          INVOICING_QUEUE_STORAGE_KEY,
          JSON.stringify({
            billingMonth: selectedMonth,
            franchisee: activeFranchiseeName,
            customers: queueList,
            updatedAt: Date.now(),
          })
        );
      } catch (e) {
        console.warn('Could not persist invoicing queue to sessionStorage:', e);
      }

      router.push(
        `/companies/${targetCompany.id}/invoices/create?month=${encodeURIComponent(
          selectedMonth
        )}`
      );
    },
    [filteredCompanies, franchiseeScopedCompanies, monthInvoicesMap, selectedMonth, activeFranchiseeName, router]
  );

  // Navigate to Prev / Next Month
  const handleStepMonth = (delta: number) => {
    try {
      const current = parse(`${selectedMonth}-01`, 'yyyy-MM-dd', new Date());
      const next = addMonths(current, delta);
      setSelectedMonth(format(next, 'yyyy-MM'));
      setCurrentPage(1);
    } catch {
      // ignore
    }
  };

  // Helper to handle copying Company ID
  const handleCopyId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    toast({
      title: 'Copied to clipboard',
      description: `Company ID "${id}" copied.`,
    });
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Reset filters
  const handleResetFilters = () => {
    setFilters({
      franchisee: 'all',
      customerId: 'all',
      companyName: '',
      companyId: '',
      invoiceStatus: 'all',
    });
    setCurrentPage(1);
  };

  const hasActiveFilters =
    filters.franchisee !== 'all' ||
    filters.customerId !== 'all' ||
    filters.companyName.trim() !== '' ||
    filters.companyId.trim() !== '' ||
    filters.invoiceStatus !== 'all';

  const firstUninvoicedCustomer = monthlyStats.uninvoicedList[0] || null;

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto pb-12">
      {/* Top Banner & Heading */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5 bg-gradient-to-r from-[#095c7b] to-[#127fa8] p-6 rounded-2xl text-white shadow-lg shadow-[#095c7b]/10 border border-[#095c7b]/20">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-[#eaf143] text-[#095c7b] font-bold text-xs hover:bg-[#eaf143]/90">
              {isFranchisee ? 'Franchisee Invoicing Portal' : 'Customer Invoicing Hub'}
            </Badge>
            <Badge className="bg-white/15 text-white border-white/20 text-xs font-medium">
              Billing Period: {selectedMonthLabel}
            </Badge>
            {defaultMonthInfo.isFirstTwoWeeksRule &&
              selectedMonth === defaultMonthInfo.yearMonth && (
                <Badge className="bg-amber-400/20 text-amber-100 border border-amber-300/30 text-[11px] font-medium">
                  <Clock className="h-3 w-3 mr-1" />
                  Auto-selected previous month (1st 2 weeks of month)
                </Badge>
              )}
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">
            Customer Invoicing — {selectedMonthLabel}
          </h1>
          <p className="text-white/85 text-sm max-w-2xl">
            Review signed customers requiring invoicing for <strong>{selectedMonthLabel}</strong>.
            Once an invoice is submitted for a customer, it is locked. When finished, click{' '}
            <strong>Complete Invoicing</strong> to reconcile uninvoiced accounts and notify Accounts.
          </p>
        </div>

        {/* Right Controls: Month Switcher + Start / Complete Actions */}
        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center">
          {/* Month Switcher */}
          <div className="flex items-center bg-white/10 backdrop-blur-sm rounded-xl p-1 border border-white/20">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => handleStepMonth(-1)}
              className="h-8 w-8 text-white hover:bg-white/20 hover:text-white rounded-lg"
              title="Previous Billing Month"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>

            <Select
              value={selectedMonth}
              onValueChange={(val) => {
                setSelectedMonth(val);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-8 min-w-[165px] bg-transparent border-0 text-white font-semibold text-xs focus:ring-0 focus:ring-offset-0">
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#eaf143]" />
                  <SelectValue />
                </div>
              </SelectTrigger>
              <SelectContent>
                {monthOptions.map((m) => (
                  <SelectItem key={m.value} value={m.value} className="text-xs font-medium">
                    {m.label}
                    {m.value === defaultMonthInfo.yearMonth ? ' (Default)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => handleStepMonth(1)}
              className="h-8 w-8 text-white hover:bg-white/20 hover:text-white rounded-lg"
              title="Next Billing Month"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {firstUninvoicedCustomer && (
            <Button
              size="sm"
              onClick={() =>
                navigateToCustomerInvoiceWorkbench(
                  firstUninvoicedCustomer,
                  franchiseeScopedCompanies
                )
              }
              className="bg-white text-[#095c7b] hover:bg-sky-50 font-bold text-xs h-9 px-3.5 shadow-sm"
            >
              <Play className="h-3.5 w-3.5 mr-1.5 fill-[#095c7b]" />
              {monthlyStats.invoicedCount > 0
                ? 'Continue Invoicing Queue'
                : 'Start Invoicing Queue'}
            </Button>
          )}

          <Button
            size="sm"
            onClick={() => setIsCompleteDialogOpen(true)}
            disabled={loading || loadingInvoices || franchiseeScopedCompanies.length === 0}
            className="bg-[#eaf143] hover:bg-[#dce336] text-[#095c7b] font-bold text-xs h-9 px-4 shadow-md"
          >
            <MailCheck className="h-4 w-4 mr-1.5" />
            {monthCompletion
              ? `Completed (${selectedMonthLabel})`
              : `Complete Invoicing for ${selectedMonthLabel}`}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              fetchCompanies();
              refreshMonthInvoices();
              fetchMonthCompletionStatus();
            }}
            disabled={loading || loadingInvoices}
            className="bg-white/10 hover:bg-white/20 text-white border-white/20 font-medium h-9"
          >
            <RefreshCw
              className={`h-4 w-4 mr-1.5 ${loading || loadingInvoices ? 'animate-spin' : ''}`}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Completion Status Banner if Month Already Completed */}
      {monthCompletion && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start sm:items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-emerald-950">
                  Monthly Invoicing Completed for {selectedMonthLabel}
                </h3>
                <Badge className="bg-emerald-600 text-white text-[10px]">
                  Sent to accounts@mailplus.com.au
                </Badge>
              </div>
              <p className="text-xs text-emerald-800 mt-0.5">
                Submitted by <strong>{monthCompletion.submittedByName}</strong> on{' '}
                {safeFormatDate(monthCompletion.completedAt)} &bull;{' '}
                <strong>{monthCompletion.invoicedCustomersCount}</strong> Invoiced ($
                {Number(monthCompletion.totalInvoicedAmount || 0).toFixed(2)}),{' '}
                <strong>{monthCompletion.noServicesCount || 0}</strong> No Services,{' '}
                <strong>{monthCompletion.cancelledCount || 0}</strong> Cancelled.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsCompleteDialogOpen(true)}
            className="border-emerald-300 text-emerald-900 hover:bg-emerald-100 text-xs shrink-0"
          >
            View / Resend Summary
          </Button>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card
          onClick={() => {
            setFilters((prev) => ({ ...prev, invoiceStatus: 'all' }));
            setCurrentPage(1);
          }}
          className={`cursor-pointer border transition-all ${
            filters.invoiceStatus === 'all'
              ? 'border-[#095c7b] ring-1 ring-[#095c7b]/20 shadow-sm'
              : 'border-slate-200 shadow-sm hover:border-slate-300'
          }`}
        >
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Signed Customers
              </p>
              <h3 className="text-2xl font-bold text-slate-800 mt-1">
                {loading ? (
                  <Skeleton className="h-8 w-16" />
                ) : (
                  monthlyStats.totalSigned.toLocaleString()
                )}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Active signed accounts</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-blue-50 text-[#095c7b] flex items-center justify-center font-bold">
              <Building2 className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            setFilters((prev) => ({ ...prev, invoiceStatus: 'not_invoiced_for_month' }));
            setCurrentPage(1);
          }}
          className={`cursor-pointer border transition-all ${
            filters.invoiceStatus === 'not_invoiced_for_month'
              ? 'border-amber-500 ring-1 ring-amber-500/20 shadow-sm'
              : 'border-slate-200 shadow-sm hover:border-amber-300'
          }`}
        >
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                Needs Invoicing ({selectedMonthLabel})
              </p>
              <h3 className="text-2xl font-bold text-amber-600 mt-1">
                {loading || loadingInvoices ? (
                  <Skeleton className="h-8 w-16" />
                ) : (
                  monthlyStats.notInvoicedCount.toLocaleString()
                )}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Click to filter pending customers</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <Clock className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            setFilters((prev) => ({ ...prev, invoiceStatus: 'invoiced_for_month' }));
            setCurrentPage(1);
          }}
          className={`cursor-pointer border transition-all ${
            filters.invoiceStatus === 'invoiced_for_month'
              ? 'border-emerald-600 ring-1 ring-emerald-600/20 shadow-sm'
              : 'border-slate-200 shadow-sm hover:border-emerald-300'
          }`}
        >
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                Invoiced ({selectedMonthLabel})
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <h3 className="text-2xl font-bold text-emerald-600">
                  {loading || loadingInvoices ? (
                    <Skeleton className="h-8 w-16" />
                  ) : (
                    monthlyStats.invoicedCount.toLocaleString()
                  )}
                </h3>
                {!loading && !loadingInvoices && monthlyStats.totalInvoicedAmount > 0 && (
                  <span className="text-xs font-semibold text-emerald-700">
                    (${monthlyStats.totalInvoicedAmount.toFixed(2)})
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Submitted & locked for period</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <CheckCircle2 className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm hover:shadow transition-shadow">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {isFranchisee ? 'Franchise Territory' : 'Active Scope'}
              </p>
              <h3
                className="text-xl font-bold text-slate-800 mt-1 truncate max-w-[190px]"
                title={activeFranchiseeName}
              >
                {loading ? <Skeleton className="h-8 w-24" /> : activeFranchiseeName}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {monthlyStats.totalSigned > 0
                  ? `${Math.round(
                      (monthlyStats.invoicedCount / monthlyStats.totalSigned) * 100
                    )}% invoiced for ${selectedMonthLabel}`
                  : 'Assigned territory'}
              </p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-sky-50 text-[#095c7b] flex items-center justify-center font-bold">
              <Store className="h-6 w-6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter Toolbar */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3 border-b border-slate-100 bg-slate-50/50 rounded-t-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#095c7b]" />
              <CardTitle className="text-base font-bold text-slate-800">
                Filter Signed Customers & Billing Status
              </CardTitle>
            </div>
            <div className="flex items-center gap-2">
              {/* Quick status filter pills */}
              <div className="hidden md:flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setFilters((prev) => ({ ...prev, invoiceStatus: 'all' }));
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    filters.invoiceStatus === 'all'
                      ? 'bg-[#095c7b] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({monthlyStats.totalSigned})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilters((prev) => ({
                      ...prev,
                      invoiceStatus: 'not_invoiced_for_month',
                    }));
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    filters.invoiceStatus === 'not_invoiced_for_month'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Needs Invoicing ({monthlyStats.notInvoicedCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilters((prev) => ({ ...prev, invoiceStatus: 'invoiced_for_month' }));
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    filters.invoiceStatus === 'invoiced_for_month'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Invoiced ({monthlyStats.invoicedCount})
                </button>
              </div>

              {hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleResetFilters}
                  className="h-8 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                >
                  <X className="h-3.5 w-3.5 mr-1" />
                  Clear Filters
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {/* 1. Franchisee Filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Store className="h-3.5 w-3.5 text-slate-400" />
                Franchisee
              </label>
              <Select
                value={filters.franchisee}
                disabled={isFranchisee}
                onValueChange={(val) => {
                  setFilters((prev) => ({ ...prev, franchisee: val, customerId: 'all' }));
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="w-full h-9 bg-white border-slate-200 text-xs">
                  <SelectValue
                    placeholder={
                      isFranchisee ? activeFranchiseeName : 'All Franchisees'
                    }
                  />
                </SelectTrigger>
                <SelectContent className="max-h-[300px]">
                  <SelectItem value="all" className="font-semibold text-slate-700 text-xs">
                    {isFranchisee
                      ? `${activeFranchiseeName} (${companies.length})`
                      : `All Franchisees (${companies.length})`}
                  </SelectItem>
                  {!isFranchisee &&
                    uniqueFranchisees.map((f) => (
                      <SelectItem key={f.name} value={f.name} className="text-xs">
                        {f.name} ({f.count})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {/* 2. Customer Dropdown Filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                Select Customer
              </label>
              <Select
                value={filters.customerId}
                onValueChange={(val) => {
                  setFilters((prev) => ({ ...prev, customerId: val }));
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="w-full h-9 bg-white border-slate-200 text-xs">
                  <SelectValue placeholder="All Customers" />
                </SelectTrigger>
                <SelectContent className="max-h-[320px]">
                  <SelectItem value="all" className="font-semibold text-slate-700 text-xs">
                    All Customers ({franchiseeScopedCompanies.length})
                  </SelectItem>
                  {franchiseeScopedCompanies.map((c) => {
                    const isInv = Boolean(monthInvoicesMap[c.id]);
                    return (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {isInv ? '✓ ' : '• '}
                        {c.companyName}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {/* 3. Search by Customer Name */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                Search Customer Name
              </label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="text"
                  placeholder="Type customer name..."
                  value={filters.companyName}
                  onChange={(e) => {
                    setFilters((prev) => ({ ...prev, companyName: e.target.value }));
                    setCurrentPage(1);
                  }}
                  className="pl-9 h-9 bg-white border-slate-200 text-xs"
                />
                {filters.companyName && (
                  <button
                    onClick={() => {
                      setFilters((prev) => ({ ...prev, companyName: '' }));
                      setCurrentPage(1);
                    }}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* 4. Company ID / NetSuite ID Filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5 text-slate-400" />
                Company ID / NetSuite ID
              </label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="text"
                  placeholder="e.g. 10425, CUST-1002..."
                  value={filters.companyId}
                  onChange={(e) => {
                    setFilters((prev) => ({ ...prev, companyId: e.target.value }));
                    setCurrentPage(1);
                  }}
                  className="pl-9 h-9 bg-white border-slate-200 text-xs"
                />
                {filters.companyId && (
                  <button
                    onClick={() => {
                      setFilters((prev) => ({ ...prev, companyId: '' }));
                      setCurrentPage(1);
                    }}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* 5. Monthly Invoicing Status Filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-400" />
                {selectedMonthLabel} Status
              </label>
              <Select
                value={filters.invoiceStatus}
                onValueChange={(val: FilterState['invoiceStatus']) => {
                  setFilters((prev) => ({ ...prev, invoiceStatus: val }));
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="w-full h-9 bg-white border-slate-200 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">
                    All Signed Customers ({monthlyStats.totalSigned})
                  </SelectItem>
                  <SelectItem value="not_invoiced_for_month" className="text-xs">
                    Needs Invoicing for {selectedMonthLabel} ({monthlyStats.notInvoicedCount})
                  </SelectItem>
                  <SelectItem value="invoiced_for_month" className="text-xs">
                    Invoiced for {selectedMonthLabel} ({monthlyStats.invoicedCount})
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Signed Customers Table */}
      <Card className="border-slate-200 shadow-sm overflow-hidden">
        <CardHeader className="p-4 sm:p-5 border-b border-slate-100 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <span>Signed Customers — {selectedMonthLabel}</span>
              <Badge variant="secondary" className="font-semibold bg-slate-100 text-slate-700">
                {filteredCompanies.length}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs text-slate-500 mt-0.5">
              Customers invoiced for {selectedMonthLabel} are locked from editing. Click any
              pending customer to open the invoicing workbench and move sequentially through your
              queue.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>Show</span>
            <Select
              value={String(pageSize)}
              onValueChange={(val) => {
                setPageSize(Number(val));
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-8 w-20 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10</SelectItem>
                <SelectItem value="25">25</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
              </SelectContent>
            </Select>
            <span>per page</span>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/80">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[130px] font-bold text-slate-700 text-xs uppercase tracking-wider">
                    Company ID
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    Company Name & Suburb
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    Franchisee
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    Services Configured
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    {selectedMonthLabel} Status
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    Last Invoice
                  </TableHead>
                  <TableHead className="text-right font-bold text-slate-700 text-xs uppercase tracking-wider w-[190px]">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell>
                        <Skeleton className="h-5 w-20" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-5 w-48 mb-1" />
                        <Skeleton className="h-3.5 w-28" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-5 w-24" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-5 w-36" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-5 w-28" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-5 w-28" />
                      </TableCell>
                      <TableCell className="text-right">
                        <Skeleton className="h-8 w-28 ml-auto" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : paginatedCompanies.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-48 text-center">
                      <div className="flex flex-col items-center justify-center text-slate-500">
                        <Building2 className="h-10 w-10 text-slate-300 mb-2" />
                        <p className="font-semibold text-slate-700 text-base">
                          No customers found
                        </p>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm">
                          {hasActiveFilters
                            ? 'No signed customers match your current filter criteria. Try adjusting or clearing filters.'
                            : 'No signed customer records found in the database.'}
                        </p>
                        {hasActiveFilters && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={handleResetFilters}
                            className="mt-3 text-xs"
                          >
                            Clear Filters
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedCompanies.map((company) => {
                    const primaryId =
                      company.entityId ||
                      company.prospectPlusId ||
                      company.internalId ||
                      company.internalid ||
                      company.id;
                    const addressStr = [
                      company.address?.city || (company.address as any)?.suburb,
                      company.address?.state,
                    ]
                      .filter(Boolean)
                      .join(', ');

                    const monthInvoice = monthInvoicesMap[company.id];
                    const lastInvoice = monthInvoice || lastInvoicesMap[company.id];
                    const isInvoicedForMonth = Boolean(monthInvoice);
                    const reconciledDisposition = reconciliationByCompanyId[company.id];
                    const isCancellationRequested =
                      (company as any).cancellationRequested === true ||
                      company.customerStatus === 'Cancellation Requested' ||
                      reconciledDisposition?.action === 'cancel';

                    const hasServices =
                      Array.isArray(company.services) && company.services.length > 0;
                    const invoiceDateStr =
                      lastInvoice?.invoiceDate ||
                      (lastInvoice as any)?.tranDate ||
                      (lastInvoice as any)?.createdAt;
                    const invoiceTotalVal =
                      lastInvoice?.invoiceTotal ?? (lastInvoice as any)?.totalAmount;

                    const monthInvoiceDocId =
                      monthInvoice?.invoiceDocumentID ||
                      monthInvoice?.documentId ||
                      monthInvoice?.id ||
                      'INV';
                    const monthInvoiceTotal =
                      monthInvoice?.invoiceTotal ?? (monthInvoice as any)?.totalAmount;

                    return (
                      <TableRow
                        key={company.id}
                        className={`transition-colors group ${
                          isInvoicedForMonth
                            ? 'bg-emerald-50/25 hover:bg-emerald-50/50'
                            : 'hover:bg-slate-50/60'
                        }`}
                      >
                        {/* Company ID */}
                        <TableCell className="font-mono text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded border border-slate-200/80">
                              {primaryId}
                            </span>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    onClick={() => handleCopyId(String(primaryId))}
                                    className="text-slate-400 hover:text-slate-700 p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                                  >
                                    {copiedId === primaryId ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="text-xs">
                                  Copy ID
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                        </TableCell>

                        {/* Company Name & Location */}
                        <TableCell>
                          <div className="flex flex-col">
                            <Link
                              href={`/companies/${company.id}`}
                              className="font-bold text-slate-900 hover:text-[#095c7b] hover:underline flex items-center gap-1.5 text-sm"
                            >
                              {company.companyName}
                              <ExternalLink className="h-3 w-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </Link>
                            <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500">
                              {addressStr && <span>{addressStr}</span>}
                              {company.abn && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 h-4 border-slate-200 font-mono text-slate-600"
                                >
                                  ABN: {company.abn}
                                </Badge>
                              )}
                            </div>
                            {(() => {
                              const spec = resolveSpecialCustomerInfo(company);
                              if (spec.isSpecial && spec.type === 'Secure Cash') {
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    <Badge className="bg-emerald-50 text-emerald-800 border-emerald-300 text-[10px] py-0 h-4 font-semibold gap-1">
                                      <ShieldCheck className="w-2.5 h-2.5 text-emerald-600" />
                                      Secure Cash • Parent Billed
                                    </Badge>
                                    {company.linkedSpecialAccountName && (
                                      <span className="text-[10px] text-slate-500 flex items-center gap-1">
                                        <Link2 className="w-2.5 h-2.5 text-slate-400" />
                                        Linked:{' '}
                                        <strong className="text-slate-700">
                                          {company.linkedSpecialAccountName}
                                        </strong>
                                      </span>
                                    )}
                                  </div>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        </TableCell>

                        {/* Franchisee */}
                        <TableCell>
                          {company.franchisee ? (
                            <Badge className="bg-sky-50 text-sky-800 hover:bg-sky-100 border-sky-200 font-medium text-xs">
                              {company.franchisee}
                            </Badge>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Unassigned</span>
                          )}
                        </TableCell>

                        {/* Services Configured */}
                        <TableCell>
                          <div className="flex flex-col gap-1 items-start">
                            {company.hasInvoiceTemplate && (
                              <Badge className="text-[10px] bg-teal-50 text-teal-700 hover:bg-teal-100 border-teal-200 font-semibold px-1.5 py-0 h-4 gap-1 flex items-center mb-0.5">
                                <Bookmark className="w-2.5 h-2.5 fill-teal-600/30 text-teal-700" />
                                Template Saved
                              </Badge>
                            )}
                            {hasServices ? (
                              <div className="flex flex-wrap gap-1 max-w-[240px]">
                                {company.services!.slice(0, 2).map((srv: any, idx: number) => {
                                  const title =
                                    typeof srv === 'string'
                                      ? srv
                                      : srv.name || srv.serviceName || 'Service';
                                  const rate =
                                    typeof srv === 'object' && srv.rate !== undefined
                                      ? `$${srv.rate}`
                                      : '';
                                  return (
                                    <Badge
                                      key={idx}
                                      variant="secondary"
                                      className="text-[11px] bg-slate-100 text-slate-700 border-slate-200"
                                    >
                                      {title}{' '}
                                      {rate && (
                                        <span className="text-slate-500 ml-1 font-mono">
                                          ({rate})
                                        </span>
                                      )}
                                    </Badge>
                                  );
                                })}
                                {company.services!.length > 2 && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] text-slate-500 border-slate-200"
                                  >
                                    +{company.services!.length - 2} more
                                  </Badge>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">Default Services</span>
                            )}
                          </div>
                        </TableCell>

                        {/* Monthly Billing Status */}
                        <TableCell>
                          {loadingInvoices ? (
                            <Skeleton className="h-5 w-24" />
                          ) : isInvoicedForMonth ? (
                            <div className="flex flex-col items-start gap-0.5">
                              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border-emerald-300 text-[11px] font-semibold gap-1">
                                <Lock className="h-3 w-3 text-emerald-700" />
                                Invoiced ({monthInvoiceDocId})
                              </Badge>
                              {monthInvoiceTotal !== undefined && (
                                <span className="text-[11px] font-bold text-emerald-700 pl-1">
                                  ${Number(monthInvoiceTotal).toFixed(2)}
                                </span>
                              )}
                            </div>
                          ) : isCancellationRequested ? (
                            <Badge className="bg-rose-100 text-rose-800 border-rose-300 text-[11px] font-semibold gap-1">
                              <Ban className="h-3 w-3 text-rose-700" />
                              Cancellation Requested
                            </Badge>
                          ) : reconciledDisposition?.action === 'no_services' ? (
                            <Badge className="bg-slate-100 text-slate-700 border-slate-300 text-[11px] font-medium gap-1">
                              <CalendarOff className="h-3 w-3 text-slate-500" />
                              No Services ({selectedMonthLabel})
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 text-[11px] font-medium gap-1">
                              <Clock className="h-3 w-3 text-amber-600" />
                              Needs Invoicing
                            </Badge>
                          )}
                        </TableCell>

                        {/* Last Invoice */}
                        <TableCell>
                          {loadingInvoices && lastInvoicesMap[company.id] === undefined ? (
                            <Skeleton className="h-4 w-20" />
                          ) : lastInvoice ? (
                            <div className="flex flex-col gap-0.5">
                              <button
                                onClick={() => {
                                  setSelectedInvoice(lastInvoice);
                                  setSelectedInvoiceCompany(company);
                                }}
                                className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#095c7b] hover:underline"
                              >
                                <Receipt className="h-3 w-3" />
                                {lastInvoice.invoiceDocumentID ||
                                  lastInvoice.documentId ||
                                  lastInvoice.id ||
                                  'Invoice'}
                              </button>
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                <span>{safeFormatDate(invoiceDateStr)}</span>
                                {invoiceTotalVal !== undefined && (
                                  <span className="font-bold text-slate-700">
                                    ${Number(invoiceTotalVal).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">No invoices</span>
                          )}
                        </TableCell>

                        {/* Action Button */}
                        <TableCell className="text-right">
                          {isInvoicedForMonth ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  navigateToCustomerInvoiceWorkbench(company, filteredCompanies)
                                }
                                className="border-emerald-300 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900 font-semibold text-xs h-8 px-3"
                                title="Invoice is submitted and locked for this month"
                              >
                                <Eye className="h-3.5 w-3.5 mr-1.5 text-emerald-700" />
                                View Submitted
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() =>
                                navigateToCustomerInvoiceWorkbench(company, filteredCompanies)
                              }
                              className="bg-[#095c7b] hover:bg-[#084c66] text-white font-medium text-xs shadow-sm h-8 px-3"
                            >
                              <PlusCircle className="h-3.5 w-3.5 mr-1.5 text-[#eaf143]" />
                              Create Invoice
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination Footer */}
          {!loading && filteredCompanies.length > 0 && (
            <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Showing{' '}
                <span className="font-semibold text-slate-800">
                  {Math.min(filteredCompanies.length, (currentPage - 1) * pageSize + 1)}
                </span>{' '}
                to{' '}
                <span className="font-semibold text-slate-800">
                  {Math.min(filteredCompanies.length, currentPage * pageSize)}
                </span>{' '}
                of{' '}
                <span className="font-semibold text-slate-800">{filteredCompanies.length}</span>{' '}
                customers
              </p>

              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className="h-8 w-8 p-0 bg-white"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <div className="flex items-center gap-1 px-2 text-xs font-medium text-slate-700">
                  Page {currentPage} of {totalPages}
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className="h-8 w-8 p-0 bg-white"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Complete Monthly Invoicing & Uninvoiced Reconciliation Dialog */}
      <CompleteMonthlyInvoicingDialog
        open={isCompleteDialogOpen}
        onOpenChange={setIsCompleteDialogOpen}
        billingMonth={selectedMonth}
        billingMonthLabel={selectedMonthLabel}
        franchiseeName={activeFranchiseeName}
        franchiseeId={(userProfile as any)?.franchiseeId}
        submittedByUid={userProfile?.uid}
        submittedByName={
          userProfile?.displayName ||
          [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
          userProfile?.email ||
          'Franchisee User'
        }
        submittedByEmail={userProfile?.email || undefined}
        totalSignedCustomers={monthlyStats.totalSigned}
        invoicedCustomersCount={monthlyStats.invoicedCount}
        totalInvoicedAmount={monthlyStats.totalInvoicedAmount}
        uninvoicedCustomers={monthlyStats.uninvoicedList}
        existingCompletion={monthCompletion}
        onCompleted={(comp) => {
          setMonthCompletion(comp);
          fetchCompanies();
        }}
        onInvoiceCustomer={(company) => {
          navigateToCustomerInvoiceWorkbench(company, franchiseeScopedCompanies);
        }}
      />

      {/* Invoice Details Dialog */}
      {selectedInvoice && (
        <InvoiceDetailsDialog
          isOpen={Boolean(selectedInvoice)}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedInvoice(null);
              setSelectedInvoiceCompany(null);
            }
          }}
          invoice={selectedInvoice}
          companyName={selectedInvoiceCompany?.companyName}
          companyAbn={selectedInvoiceCompany?.abn}
          companyAddress={selectedInvoiceCompany?.address}
        />
      )}

      {/* Create Invoice Dialog */}
      {createInvoiceCompany && (
        <CreateInvoiceDialog
          open={Boolean(createInvoiceCompany)}
          onOpenChange={(open) => {
            if (!open) setCreateInvoiceCompany(null);
          }}
          company={createInvoiceCompany}
          onInvoiceCreated={(invoiceId) => {
            toast({
              title: 'Invoice Created Successfully',
              description: `NetSuite invoice ${invoiceId} has been created for ${createInvoiceCompany.companyName}.`,
            });
            refreshMonthInvoices();
            setCompanies((prev) =>
              prev.map((c) =>
                c.id === createInvoiceCompany.id ? { ...c, hasInvoiceTemplate: true } : c
              )
            );
            setCreateInvoiceCompany(null);
          }}
          onTemplateChanged={(hasTemplate) => {
            setCompanies((prev) =>
              prev.map((c) =>
                c.id === createInvoiceCompany.id ? { ...c, hasInvoiceTemplate: hasTemplate } : c
              )
            );
          }}
        />
      )}
    </div>
  );
}
