'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton } from '@/components/ui/apply-filters-button';
import { AnimatedMetric } from '@/components/ui/animated-number';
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
  ChevronDown,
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
  X,
  Activity,
  CalendarDays,
  Landmark,
  BarChart3,
  Wallet,
  Briefcase,
  Scale,
  Building,
  Fuel,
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
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  ComposedChart,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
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
import { Loader2 } from 'lucide-react';
import { FullScreenLoader, UnifiedLoaderCard } from '@/components/ui/loader';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import {
  ExportRestrictedBanner,
  ExportRequestDialog,
} from '@/components/shared/export-request-dialog';
import type {
  CustomerBreakdownRow,
  FinancialReportPayload,
  InvoiceLedgerRow,
} from '@/lib/financial-reporting-helper';
import { formatMonthLabel } from '@/lib/financial-reporting-helper';
import { resolveFranchiseeDisplayName } from '@/lib/franchisee-resolver';
import { CompactMultiSelect, type MultiSelectOption } from '@/components/ui/compact-multi-select';
import { LeadStatusBadge } from '@/components/lead-status-badge';
import type { LeadStatus } from '@/lib/types';
import {
  canAccessAccountingAndFinance,
  getActiveFranchiseeForUser,
  isFranchiseeRole,
} from '@/lib/lead-permissions';

const FIN_REPORT_CACHE_PREFIX = 'prospectplus_fin_report_v3:';
const FIN_REPORT_CACHE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

function isLostCustomerStatus(status?: string): boolean {
  const normalized = String(status || '').trim().toLowerCase();
  return normalized === 'lost' || normalized === 'lost customer';
}

function getInvoiceStatusBadgeClass(status: string, isPaid: boolean): string {
  if (isPaid) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  const lower = String(status || '').toLowerCase();
  if (lower.includes('credit')) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

function formatSignedAud(value: number): string {
  const abs = Math.abs(value).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `-$${abs}` : `$${abs}`;
}

function formatCancellationDate(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const fmt = (dt: Date) =>
    dt.toLocaleDateString('en-AU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  // Parse YYYY-MM-DD or YYYY/MM/DD cleanly without timezone shift
  const ymdMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymdMatch) {
    const dt = new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]));
    if (!Number.isNaN(dt.getTime())) return fmt(dt);
  }

  // Parse DD/MM/YYYY or DD-MM-YYYY cleanly
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const dt = new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    if (!Number.isNaN(dt.getTime())) return fmt(dt);
  }

  // Normalize 'Sept' -> 'Sep' so Date.parse handles '10 Sept 2026'
  const parsed = new Date(trimmed.replace(/\bSept\b/i, 'Sep'));
  if (!Number.isNaN(parsed.getTime())) return fmt(parsed);
  return trimmed;
}

function readCachedFinancialReport(cacheKey: string): FinancialReportPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${FIN_REPORT_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; data: FinancialReportPayload };
    if (!parsed?.data || !parsed?.ts) return null;
    if (Date.now() - parsed.ts > FIN_REPORT_CACHE_MAX_AGE_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCachedFinancialReport(cacheKey: string, payload: FinancialReportPayload): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${FIN_REPORT_CACHE_PREFIX}${cacheKey}`,
      JSON.stringify({ ts: Date.now(), data: payload })
    );
  } catch {
    // Ignore quota / private browsing errors
  }
}

function sortRowsByField<T>(
  rows: T[],
  field: keyof T,
  asc: boolean,
  stringFields: (keyof T)[] = []
): T[] {
  return [...rows].sort((a, b) => {
    if (stringFields.includes(field)) {
      const aStr = String(a[field] ?? '').toLowerCase();
      const bStr = String(b[field] ?? '').toLowerCase();
      const cmp = aStr.localeCompare(bStr, undefined, { numeric: true });
      return asc ? cmp : -cmp;
    }
    const aNum = Number(a[field] ?? 0);
    const bNum = Number(b[field] ?? 0);
    return asc ? aNum - bNum : bNum - aNum;
  });
}

function renderGenericSortHead<F extends string>(
  label: string,
  field: F,
  activeField: F,
  asc: boolean,
  onSort: (field: F) => void,
  align: 'left' | 'center' | 'right' = 'left',
  extraClassName = ''
) {
  const alignClass =
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  const flexAlignClass =
    align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : '';
  const isActive = activeField === field;
  return (
    <TableHead
      key={field}
      aria-sort={isActive ? (asc ? 'ascending' : 'descending') : 'none'}
      onClick={() => onSort(field)}
      className={`${alignClass} text-xs font-semibold cursor-pointer select-none whitespace-nowrap hover:bg-slate-100/80 hover:text-slate-900 transition-colors ${isActive ? 'text-[#095c7b] bg-slate-100/60' : ''
        } ${extraClassName}`}
    >
      <div className={`flex items-center ${flexAlignClass} gap-1`}>
        <span>{label}</span>
        {isActive ? (
          asc ? (
            <ArrowUp className="w-3 h-3 text-[#095c7b] shrink-0" />
          ) : (
            <ArrowDown className="w-3 h-3 text-[#095c7b] shrink-0" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 text-slate-400/70 shrink-0" />
        )}
      </div>
    </TableHead>
  );
}

export default function FinancialReportingClient() {
  const { toast } = useToast();
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Financial Management Report');

  const isFinanceStaff = useMemo(
    () => canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid),
    [userProfile, isSuperAdmin, user?.uid]
  );
  const isFranchisee = useMemo(
    () =>
      isFranchiseeRole(userProfile) ||
      String(userProfile?.activeRole || userProfile?.role || '').toLowerCase() === 'franchisee' ||
      Boolean(userProfile?.franchiseeId),
    [userProfile]
  );
  const isFranchiseeView = isFranchisee && !isFinanceStaff;
  const activeFranchisee = useMemo(
    () => getActiveFranchiseeForUser(userProfile),
    [userProfile]
  );
  const franchiseeScopeValues = useMemo(() => {
    if (!isFranchiseeView) return [];
    const vals = [activeFranchisee.id, activeFranchisee.name]
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    return Array.from(new Set(vals));
  }, [isFranchiseeView, activeFranchisee.id, activeFranchisee.name]);
  const franchiseeScopeKey = franchiseeScopeValues.join(',');
  const franchiseeScopeLabel =
    activeFranchisee.name ||
    (userProfile as any)?.franchiseeName ||
    (userProfile as any)?.territoryName ||
    activeFranchisee.id ||
    'Your Territory';

  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [data, setData] = useState<FinancialReportPayload | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasAttemptedInitialHydrationRef = useRef(false);

  // Active analytical tab (defaults to Financial Overview)
  const [activeTab, setActiveTab] = useState<string>('executive');
  const [highlightsExpanded, setHighlightsExpanded] = useState(false);

  function getDefaultPreviousBillingMonth(): string {
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const y = prev.getFullYear();
    const m = String(prev.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  const DEFAULT_PREV_BILLING_MONTH = getDefaultPreviousBillingMonth();

  // Filter States - Defaults to previous completed billing month (fast load; user can switch to All Billing Months anytime)
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    periodMode: 'months' as 'months' | 'custom',
    selectedMonths: [DEFAULT_PREV_BILLING_MONTH] as string[],
    startDate: '',
    endDate: '',
    selectedStates: [] as string[],
    selectedFranchisees: [] as string[],
    selectedCustomers: [] as string[],
    selectedCustomerNames: [] as string[],
    selectedInvoiceTypes: [] as string[],
    selectedStatuses: [] as string[],
    selectedPartnerChannels: [] as string[],
    selectedCompanyStatuses: [] as string[],
    selectedScheduledCancellations: [] as string[],
    fuelSurchargeMode: 'with_fuel' as 'with_fuel' | 'without_fuel',
    comparisonMode: 'mom' as 'none' | 'mom' | 'qoq' | 'yoy',
  });
  const [useGstInc, setUseGstInc] = useState<boolean>(false);

  // Month Options for Multi-Select
  const monthOptions: MultiSelectOption[] = useMemo(() => {
    const months = data?.availableMonths || [];
    return months.map((m) => ({
      value: m,
      label: `${formatMonthLabel(m)} (${m})`,
    }));
  }, [data?.availableMonths]);

  // State Options for Multi-Select
  const stateOptions: MultiSelectOption[] = useMemo(
    () => [
      { value: 'NSW', label: 'NSW (New South Wales)' },
      { value: 'VIC', label: 'VIC (Victoria)' },
      { value: 'QLD', label: 'QLD (Queensland)' },
      { value: 'WA', label: 'WA (Western Australia)' },
      { value: 'SA', label: 'SA (South Australia)' },
      { value: 'TAS', label: 'TAS (Tasmania)' },
      { value: 'ACT', label: 'ACT (Australian Capital Territory)' },
      { value: 'NT', label: 'NT (Northern Territory)' },
    ],
    []
  );

  // Franchisee Options: sorted alphabetically by name with active search support
  const franchiseeOptions: MultiSelectOption[] = useMemo(() => {
    const source =
      data?.availableFranchisees && data.availableFranchisees.length > 0
        ? data.availableFranchisees
        : data?.byFranchisee || [];

    return source
      .map((f) => {
        const rawName = f.franchiseeName || f.franchiseeId;
        const resolvedName = resolveFranchiseeDisplayName(rawName) || rawName;
        return {
          value: f.franchiseeId,
          label: resolvedName ? (f.state ? `${resolvedName} (${f.state})` : resolvedName) : f.franchiseeId,
          count: f.invoicesCount,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  }, [data?.availableFranchisees, data?.byFranchisee]);

  const invoiceTypeOptions: MultiSelectOption[] = useMemo(() => {
    if (data?.availableInvoiceTypes && data.availableInvoiceTypes.length > 0) {
      return data.availableInvoiceTypes.map((type) => ({
        value: type,
        label: type,
      }));
    }
    if (data?.byInvoiceType && data.byInvoiceType.length > 0) {
      return [...data.byInvoiceType]
        .map((t) => ({
          value: t.invoiceType,
          label: t.invoiceType,
          count: t.invoicesCount,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    }
    return [];
  }, [data?.availableInvoiceTypes, data?.byInvoiceType]);

  // Daily Average Revenue Search & Sorting States
  const [dailySearch, setDailySearch] = useState<string>('');
  const [dailyCustomerSortField, setDailyCustomerSortField] = useState<
    | 'customerName'
    | 'state'
    | 'invoicesCount'
    | 'workingDays'
    | 'totalInvoicedExGst'
    | 'avgDailyRevenueExGst'
    | 'avgDailyCommissionExGst'
    | 'avgDailyRetainedExGst'
    | 'effectiveMarginPercent'
  >('avgDailyRevenueExGst');
  const [dailyCustomerSortAsc, setDailyCustomerSortAsc] = useState<boolean>(false);
  const [dailyCustomerPage, setDailyCustomerPage] = useState<number>(1);
  const [dailyCustomerPageSize, setDailyCustomerPageSize] = useState<number>(25);

  // Customer Ledger View, Pagination & Sorting States
  const [customerViewMode, setCustomerViewMode] = useState<'top50' | 'all'>('all');
  const [customerPage, setCustomerPage] = useState<number>(1);
  const [customerPageSize, setCustomerPageSize] = useState<number>(25);
  const [customerSortField, setCustomerSortField] = useState<
    | 'customerId'
    | 'customerEntityId'
    | 'companyDocumentId'
    | 'totalInvoicedExGst'
    | 'totalCommissionExGst'
    | 'franchisorRetainedExGst'
    | 'marginPercent'
    | 'invoicesCount'
    | 'lastInvoiceDate'
    | 'customerName'
    | 'companyStatus'
    | 'hasScheduledCancellation'
    | 'cancellationDate'
    | 'state'
    | 'franchiseeName'
    | 'shareOfTotalPercent'
    | 'debtorDays'
  >('totalInvoicedExGst');
  const [customerSortAsc, setCustomerSortAsc] = useState<boolean>(false);
  const [selectedCustomerForInvoices, setSelectedCustomerForInvoices] =
    useState<CustomerBreakdownRow | null>(null);

  // Search States for Tables
  const [franchiseeSearch, setFranchiseeSearch] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');

  // Table Sort States (for all report tables)
  const [franchiseeSortField, setFranchiseeSortField] = useState<
    | 'franchiseeName'
    | 'state'
    | 'invoicesCount'
    | 'uniqueCompaniesCount'
    | 'customerInvoicedExGst'
    | 'commissionExGst'
    | 'franchisorRetainedExGst'
    | 'effectiveMarginPercent'
    | 'shareOfTotalPercent'
  >('customerInvoicedExGst');
  const [franchiseeSortAsc, setFranchiseeSortAsc] = useState<boolean>(false);

  const [stateSortField, setStateSortField] = useState<
    | 'state'
    | 'invoicesCount'
    | 'uniqueCompaniesCount'
    | 'customerInvoicedExGst'
    | 'commissionExGst'
    | 'franchisorRetainedExGst'
    | 'shareOfTotalPercent'
  >('customerInvoicedExGst');
  const [stateSortAsc, setStateSortAsc] = useState<boolean>(false);

  const [dailyStateSortField, setDailyStateSortField] = useState<
    | 'state'
    | 'customersCount'
    | 'invoicesCount'
    | 'workingDays'
    | 'publicHolidaysCount'
    | 'totalInvoicedExGst'
    | 'avgDailyRevenueExGst'
    | 'avgDailyRevenuePerCustomerExGst'
    | 'avgDailyCommissionExGst'
    | 'avgDailyRetainedExGst'
  >('totalInvoicedExGst');
  const [dailyStateSortAsc, setDailyStateSortAsc] = useState<boolean>(false);

  const [serviceSortField, setServiceSortField] = useState<
    | 'serviceName'
    | 'category'
    | 'quantity'
    | 'uniqueCompaniesCount'
    | 'averageUnitRate'
    | 'totalBilledExGst'
    | 'totalCommissionExGst'
    | 'franchisorRetainedExGst'
    | 'marginPercent'
    | 'shareOfTotalPercent'
  >('totalBilledExGst');
  const [serviceSortAsc, setServiceSortAsc] = useState<boolean>(false);

  const [partnerSortField, setPartnerSortField] = useState<
    | 'channel'
    | 'customersCount'
    | 'invoicesCount'
    | 'totalInvoicedExGst'
    | 'totalInvoicedIncGst'
    | 'totalCommissionExGst'
    | 'franchisorRetainedExGst'
    | 'marginPercent'
    | 'shareOfTotalPercent'
  >('totalInvoicedExGst');
  const [partnerSortAsc, setPartnerSortAsc] = useState<boolean>(false);

  const [expandingSortField, setExpandingSortField] = useState<
    'customerName' | 'state' | 'priorInvoicedExGst' | 'currentInvoicedExGst' | 'deltaExGst'
  >('deltaExGst');
  const [expandingSortAsc, setExpandingSortAsc] = useState<boolean>(false);

  const [contractingSortField, setContractingSortField] = useState<
    'customerName' | 'state' | 'priorInvoicedExGst' | 'currentInvoicedExGst' | 'deltaExGst'
  >('deltaExGst');
  const [contractingSortAsc, setContractingSortAsc] = useState<boolean>(true);

  const [quarterlySortField, setQuarterlySortField] = useState<
    | 'quarter'
    | 'invoicedExGst'
    | 'commissionExGst'
    | 'retainedExGst'
    | 'marginPercent'
    | 'invoicesCount'
    | 'qoqGrowthPercent'
  >('quarter');
  const [quarterlySortAsc, setQuarterlySortAsc] = useState<boolean>(true);

  const [modalInvoiceSortField, setModalInvoiceSortField] = useState<
    | 'id'
    | 'documentId'
    | 'invoiceDate'
    | 'invoiceType'
    | 'status'
    | 'subtotalExGst'
    | 'gstAmount'
    | 'totalIncGst'
    | 'commissionExGst'
    | 'retainedExGst'
  >('invoiceDate');
  const [modalInvoiceSortAsc, setModalInvoiceSortAsc] = useState<boolean>(false);

  // Invoice-Level Ledger Tab States
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [ledgerEntryType, setLedgerEntryType] = useState<'all' | 'invoice' | 'credit_memo' | 'journal'>('all');
  const [invoicePage, setInvoicePage] = useState<number>(1);
  const [invoicePageSize, setInvoicePageSize] = useState<number>(100);
  const [remoteInvoicesEffectivePageSize, setRemoteInvoicesEffectivePageSize] = useState<number>(100);
  const [invoiceSortField, setInvoiceSortField] = useState<
    | 'invoiceDate'
    | 'id'
    | 'documentId'
    | 'customerName'
    | 'state'
    | 'franchiseeName'
    | 'invoiceType'
    | 'status'
    | 'lineItemsCount'
    | 'subtotalExGst'
    | 'gstAmount'
    | 'totalIncGst'
    | 'commissionExGst'
    | 'retainedExGst'
  >('invoiceDate');
  const [invoiceSortAsc, setInvoiceSortAsc] = useState<boolean>(false);
  const [expandedInvoiceIds, setExpandedInvoiceIds] = useState<Set<string>>(() => new Set());

  // On-demand server-paginated P&L Ledger (Invoices & Credit Memos) tab state
  const [remoteInvoices, setRemoteInvoices] = useState<InvoiceLedgerRow[]>([]);
  const [remoteInvoicesTotal, setRemoteInvoicesTotal] = useState<number>(0);
  const [remoteInvoicesTotalPages, setRemoteInvoicesTotalPages] = useState<number>(1);
  const [remoteInvoicesTotals, setRemoteInvoicesTotals] = useState<{
    invoicesCount?: number;
    creditMemosCount?: number;
    journalsCount?: number;
    grossSubtotalExGst?: number;
    grossGstAmount?: number;
    grossTotalIncGst?: number;
    grossCommissionExGst?: number;
    grossRetainedExGst?: number;
    creditMemosExGst?: number;
    creditMemosGstAmount?: number;
    creditMemosIncGst?: number;
    creditMemosCommissionExGst?: number;
    creditMemosRetainedExGst?: number;
    journalsNetExGst?: number;
    subtotalExGst: number;
    gstAmount: number;
    totalIncGst: number;
    commissionExGst: number;
    retainedExGst: number;
    lineItemsCount: number;
  }>({
    invoicesCount: 0,
    creditMemosCount: 0,
    journalsCount: 0,
    grossSubtotalExGst: 0,
    grossGstAmount: 0,
    grossTotalIncGst: 0,
    grossCommissionExGst: 0,
    grossRetainedExGst: 0,
    creditMemosExGst: 0,
    creditMemosGstAmount: 0,
    creditMemosIncGst: 0,
    creditMemosCommissionExGst: 0,
    creditMemosRetainedExGst: 0,
    journalsNetExGst: 0,
    subtotalExGst: 0,
    gstAmount: 0,
    totalIncGst: 0,
    commissionExGst: 0,
    retainedExGst: 0,
    lineItemsCount: 0,
  });
  const [remoteInvoicesLoading, setRemoteInvoicesLoading] = useState<boolean>(false);
  const [remoteInvoicesError, setRemoteInvoicesError] = useState<string | null>(null);
  const [remoteInvoicesReloadTick, setRemoteInvoicesReloadTick] = useState<number>(0);

  // On-demand Customer Ledger modal invoices state
  const [customerModalInvoices, setCustomerModalInvoices] = useState<
    CustomerBreakdownRow['invoices']
  >([]);
  const [customerModalLoading, setCustomerModalLoading] = useState<boolean>(false);

  // Fetch Report Data (depends exclusively on appliedFilters)
  const fetchReport = useCallback(
    async (options?: { silent?: boolean; forceRefresh?: boolean }) => {
      if (authLoading) return;
      if (isFranchiseeView && franchiseeScopeValues.length === 0) return;

      const periodMode = appliedFilters.periodMode;
      const selectedMonths = appliedFilters.selectedMonths;
      const startDate = appliedFilters.startDate;
      const endDate = appliedFilters.endDate;
      const customers = appliedFilters.selectedCustomers;
      const states = isFranchiseeView ? [] : appliedFilters.selectedStates;
      const frans = isFranchiseeView
        ? franchiseeScopeValues
        : appliedFilters.selectedFranchisees;
      const fuel = appliedFilters.fuelSurchargeMode;

      const queryParams = new URLSearchParams();
      if (periodMode === 'custom' && (startDate || endDate)) {
        if (startDate) queryParams.set('startDate', startDate);
        if (endDate) queryParams.set('endDate', endDate);
      } else if (selectedMonths.length > 0) {
        queryParams.set('month', selectedMonths.join(','));
      }
      customers.forEach((cid) => queryParams.append('customerId', cid));
      if (states.length > 0) queryParams.set('state', states.join(','));
      if (frans.length > 0) queryParams.set('franchiseeId', frans.join(','));
      appliedFilters.selectedInvoiceTypes.forEach((t) => queryParams.append('invoiceType', t));
      appliedFilters.selectedStatuses.forEach((s) => queryParams.append('status', s));
      appliedFilters.selectedPartnerChannels.forEach((p) => queryParams.append('partnerChannel', p));
      appliedFilters.selectedCompanyStatuses.forEach((cs) => queryParams.append('companyStatus', cs));
      appliedFilters.selectedScheduledCancellations.forEach((sc) => queryParams.append('scheduledCancellation', sc));
      if (appliedFilters.comparisonMode) queryParams.set('compare', appliedFilters.comparisonMode);
      if (user?.uid) queryParams.set('uid', user.uid);
      queryParams.set('fuel', fuel);

      const cacheKey = queryParams.toString();

      // Instant SWR hydration from sessionStorage if not forcing refresh
      if (!options?.forceRefresh && !options?.silent) {
        const cached = readCachedFinancialReport(cacheKey);
        if (cached) {
          setData(cached);
          setLoading(false);
        }
      }

      const isInitialBlockingLoad = !options?.silent && !readCachedFinancialReport(cacheKey);
      if (isInitialBlockingLoad) {
        setLoading(true);
      }
      setIsRefreshing(true);

      // Cancel any superseded in-flight request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (options?.forceRefresh) {
        queryParams.set('refresh', '1');
      }

      // Two-phase fast initial load: fetch only selected + comparison months first,
      // then silently hydrate the full 12-month rolling trend chart in the background.
      const shouldUseFastPhase = isInitialBlockingLoad && !options?.forceRefresh;
      const requestParams = new URLSearchParams(queryParams.toString());
      if (shouldUseFastPhase) {
        requestParams.set('fast', '1');
      }

      try {
        const res = await fetch(`/api/financial-reporting?${requestParams.toString()}`, {
          signal: controller.signal,
        });
        const json = await res.json();

        if (json.success && json.data) {
          setData(json.data);
          if (!shouldUseFastPhase) {
            writeCachedFinancialReport(cacheKey, json.data);
          } else {
            // Hydrate full 12-month trend silently in the background
            fetch(`/api/financial-reporting?${queryParams.toString()}`, {
              signal: controller.signal,
            })
              .then((bgRes) => bgRes.json())
              .then((bgJson) => {
                if (bgJson?.success && bgJson?.data && abortControllerRef.current === controller) {
                  setData(bgJson.data);
                  writeCachedFinancialReport(cacheKey, bgJson.data);
                }
              })
              .catch(() => {
                // Ignore background trend abort/errors; fast phase data is already rendered
              });
          }
        } else {
          toast({
            title: 'Report Load Failed',
            description: json.error || 'Unable to retrieve financial metrics',
            variant: 'destructive',
          });
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        toast({
          title: 'Network Error',
          description: err?.message || 'Failed to fetch financial report',
          variant: 'destructive',
        });
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [appliedFilters, user?.uid, toast, authLoading, isFranchiseeView, franchiseeScopeValues]
  );

  useEffect(() => {
    if (authLoading) return;
    if (isFranchiseeView && franchiseeScopeValues.length === 0) {
      setLoading(false);
      return;
    }

    if (!hasAttemptedInitialHydrationRef.current) {
      hasAttemptedInitialHydrationRef.current = true;
      const initialParams = new URLSearchParams();
      if (appliedFilters.periodMode === 'custom' && (appliedFilters.startDate || appliedFilters.endDate)) {
        if (appliedFilters.startDate) initialParams.set('startDate', appliedFilters.startDate);
        if (appliedFilters.endDate) initialParams.set('endDate', appliedFilters.endDate);
      } else if (appliedFilters.selectedMonths.length > 0) {
        initialParams.set('month', appliedFilters.selectedMonths.join(','));
      }
      if (isFranchiseeView && franchiseeScopeKey) initialParams.set('franchiseeId', franchiseeScopeKey);
      if (appliedFilters.comparisonMode) initialParams.set('compare', appliedFilters.comparisonMode);
      if (user?.uid) initialParams.set('uid', user.uid);
      initialParams.set('fuel', appliedFilters.fuelSurchargeMode);
      const cached = readCachedFinancialReport(initialParams.toString());
      if (cached) {
        setData(cached);
        setLoading(false);
        fetchReport({ silent: true });
        return;
      }
    }
    fetchReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedFilters, authLoading, isFranchiseeView, franchiseeScopeKey]);

  useEffect(() => {
    if (isFranchiseeView && (activeTab === 'franchisee' || activeTab === 'state')) {
      setActiveTab('executive');
    }
  }, [isFranchiseeView, activeTab]);

  // CSV Export
  const handleExportCsv = useCallback(() => {
    if (!data) return;
    const grant = exportAccess.getApprovedGrant('Summary CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(
        'Summary CSV',
        `Period: ${formatMonthLabel(data.selectedMonth || 'all')}`
      );
      return;
    }

    const rows: string[] = [];
    rows.push(`MailPlus Financial Management Report - Period: ${formatMonthLabel(data.selectedMonth)}`);
    rows.push(`Generated: ${new Date().toLocaleString('en-AU')}`);
    rows.push('');

    // KPIs
    rows.push('--- FINANCIAL SUMMARY KPIS ---');
    if (data.pnlSummary) {
      const p = data.pnlSummary;
      rows.push(`Gross Invoiced (Ex GST),$${p.grossSubtotalExGst.toFixed(2)}`);
      rows.push(`Gross Invoiced (Inc GST),$${p.grossTotalIncGst.toFixed(2)}`);
      rows.push(`Less: Credit Memos (Ex GST),-${p.creditMemosExGst > 0 ? `$${p.creditMemosExGst.toFixed(2)}` : '$0.00'}`);
      rows.push(`Less: Credit Memos (Inc GST),-${p.creditMemosIncGst > 0 ? `$${p.creditMemosIncGst.toFixed(2)}` : '$0.00'}`);
      if ((p.journalsCount ?? 0) > 0) {
        const jVal = p.journalsNetExGst ?? 0;
        rows.push(`Manual Journals (Ex GST),${jVal < 0 ? `-$${Math.abs(jVal).toFixed(2)}` : `$${jVal.toFixed(2)}`}`);
      }
      rows.push(`Net P&L Revenue (Ex GST),$${p.subtotalExGst.toFixed(2)}`);
      rows.push(`Net P&L Revenue (Inc GST),$${p.totalIncGst.toFixed(2)}`);
    } else {
      rows.push(`Total Invoiced (Ex GST),$${data.kpis.totalInvoicedExGst.toFixed(2)}`);
      rows.push(`Total Invoiced (Inc GST),$${data.kpis.totalInvoicedIncGst.toFixed(2)}`);
      if ((data.kpis.totalCreditMemosExGst ?? 0) > 0) {
        rows.push(`Less: Credit Memos (Ex GST),-$${(data.kpis.totalCreditMemosExGst ?? 0).toFixed(2)}`);
      }
    }
    rows.push(`Franchisee Commission Bills (Ex GST),$${data.kpis.totalCommissionExGst.toFixed(2)}`);
    rows.push(`Franchisee Commission Bills (Inc GST),$${data.kpis.totalCommissionIncGst.toFixed(2)}`);
    rows.push(`Franchisor Retained Margin (Ex GST),$${data.kpis.franchisorRetainedExGst.toFixed(2)}`);
    rows.push(`Effective Margin %,${data.kpis.franchisorEffectiveMarginPercent}%`);
    rows.push(`Total Invoices Count,${data.kpis.totalInvoicesCount}`);
    rows.push(`Average Invoice Value (Ex GST),$${data.kpis.averageInvoiceValueExGst.toFixed(2)}`);
    rows.push(`Collection Rate %,${data.kpis.collectionRatePercent}%`);
    rows.push(`Debtor Days,${data.kpis.debtorDays != null ? data.kpis.debtorDays.toFixed(1) : 'N/A'}`);
    rows.push(`Outstanding Debt (Inc GST),$${(data.kpis.outstandingDebtIncGst ?? 0).toFixed(2)}`);
    rows.push(`Past 12m Revenue (Inc GST),$${(data.kpis.rolling12MonthsRevenueIncGst ?? 0).toFixed(2)}`);
    rows.push('');

    // Fuel Surcharge Metrics
    if (data.fuelSurchargeMetrics) {
      rows.push('--- SERVICE FUEL SURCHARGE ANALYSIS ---');
      rows.push(`Active Valuation Mode,${data.fuelSurchargeMode === 'without_fuel' ? 'Without Fuel (Base Service Only)' : 'With Fuel Surcharge (Total Billing)'}`);
      rows.push(`Total Fuel Surcharge (Ex GST),$${data.fuelSurchargeMetrics.totalFuelSurchargeExGst.toFixed(2)}`);
      rows.push(`Total Fuel Surcharge (Inc GST),$${data.fuelSurchargeMetrics.totalFuelSurchargeIncGst.toFixed(2)}`);
      rows.push(`Base Service Billing (Excl. Fuel Ex GST),$${data.fuelSurchargeMetrics.serviceRevenueWithoutFuelExGst.toFixed(2)}`);
      rows.push(`Base Service Billing (Excl. Fuel Inc GST),$${data.fuelSurchargeMetrics.serviceRevenueWithoutFuelIncGst.toFixed(2)}`);
      rows.push(`Combined Service Billing (With Fuel Ex GST),$${data.fuelSurchargeMetrics.serviceRevenueWithFuelExGst.toFixed(2)}`);
      rows.push(`Combined Service Billing (With Fuel Inc GST),$${data.fuelSurchargeMetrics.serviceRevenueWithFuelIncGst.toFixed(2)}`);
      rows.push(`Effective Fuel Levy Rate %,${data.fuelSurchargeMetrics.fuelSurchargeEffectiveRatePercent}%`);
      rows.push(`Service Invoices Indexed With Fuel Surcharge,${data.fuelSurchargeMetrics.serviceInvoicesWithFuelCount} of ${data.fuelSurchargeMetrics.totalServiceInvoicesCount}`);
      rows.push('');
    }

    // Franchisee Breakdown
    rows.push('--- FRANCHISEE PERFORMANCE LEADERBOARD ---');
    rows.push('Franchisee Name,State,Invoices Count,Unique Companies,Customer Invoiced (Ex GST),Commission Earned (Ex GST),Retained Margin (Ex GST),Effective Margin %,National Share %');
    data.byFranchisee.forEach((f) => {
      rows.push(
        `"${f.franchiseeName}",${f.state},${f.invoicesCount},${f.uniqueCompaniesCount ?? 0},$${f.customerInvoicedExGst.toFixed(2)},$${f.commissionExGst.toFixed(2)},$${f.franchisorRetainedExGst.toFixed(2)},${f.effectiveMarginPercent}%,${f.shareOfTotalPercent}%`
      );
    });
    if (data.byFranchisee.length > 0) {
      const frTotInv = data.byFranchisee.reduce((acc, f) => acc + f.invoicesCount, 0);
      const frTotComp = data.byFranchisee.reduce((acc, f) => acc + (f.uniqueCompaniesCount ?? 0), 0);
      const frTotInvoiced = data.byFranchisee.reduce((acc, f) => acc + f.customerInvoicedExGst, 0);
      const frTotComm = data.byFranchisee.reduce((acc, f) => acc + f.commissionExGst, 0);
      const frTotRetained = data.byFranchisee.reduce((acc, f) => acc + f.franchisorRetainedExGst, 0);
      const frTotMargin = frTotInvoiced > 0 ? Math.round((frTotRetained / frTotInvoiced) * 1000) / 10 : 0;
      const frTotShare = Math.round(data.byFranchisee.reduce((acc, f) => acc + f.shareOfTotalPercent, 0) * 10) / 10;
      rows.push(
        `"TOTAL (${data.byFranchisee.length} Franchisees)",,${frTotInv},${frTotComp},$${frTotInvoiced.toFixed(2)},$${frTotComm.toFixed(2)},$${frTotRetained.toFixed(2)},${frTotMargin}%,${frTotShare}%`
      );
    }
    rows.push('');

    // State Breakdown
    rows.push('--- STATE & TERRITORY BREAKDOWN ---');
    rows.push('State,Invoices Count,Unique Companies,Customer Invoiced (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,Share %');
    data.byState.forEach((s) => {
      rows.push(
        `${s.state},${s.invoicesCount},${s.uniqueCompaniesCount ?? 0},$${s.customerInvoicedExGst.toFixed(2)},$${s.commissionExGst.toFixed(2)},$${s.franchisorRetainedExGst.toFixed(2)},${s.effectiveMarginPercent}%,${s.shareOfTotalPercent}%`
      );
    });
    if (data.byState.length > 0) {
      const stTotInv = data.byState.reduce((acc, s) => acc + s.invoicesCount, 0);
      const stTotComp = data.byState.reduce((acc, s) => acc + (s.uniqueCompaniesCount ?? 0), 0);
      const stTotInvoiced = data.byState.reduce((acc, s) => acc + s.customerInvoicedExGst, 0);
      const stTotComm = data.byState.reduce((acc, s) => acc + s.commissionExGst, 0);
      const stTotRetained = data.byState.reduce((acc, s) => acc + s.franchisorRetainedExGst, 0);
      const stTotMargin = stTotInvoiced > 0 ? Math.round((stTotRetained / stTotInvoiced) * 1000) / 10 : 0;
      const stTotShare = Math.round(data.byState.reduce((acc, s) => acc + s.shareOfTotalPercent, 0) * 10) / 10;
      rows.push(
        `TOTAL (${data.byState.length} States),${stTotInv},${stTotComp},$${stTotInvoiced.toFixed(2)},$${stTotComm.toFixed(2)},$${stTotRetained.toFixed(2)},${stTotMargin}%,${stTotShare}%`
      );
    }
    rows.push('');

    // Service Breakdown
    rows.push('--- SERVICE LINE ITEMS BREAKDOWN ---');
    rows.push('Service Line Item,Category,Units Sold,Unique Companies,Average Rate (Ex GST),Total Billed (Ex GST),Commission Cost (Ex GST),Retained Margin (Ex GST),Margin %,Share %');
    data.byService.forEach((s) => {
      rows.push(
        `"${s.serviceName}",${s.category},${s.quantity},${s.uniqueCompaniesCount ?? 0},$${s.averageUnitRate.toFixed(2)},$${s.totalBilledExGst.toFixed(2)},$${s.totalCommissionExGst.toFixed(2)},$${s.franchisorRetainedExGst.toFixed(2)},${s.marginPercent}%,${s.shareOfTotalPercent}%`
      );
    });
    if (data.byService.length > 0) {
      const svTotQty = data.byService.reduce((acc, s) => acc + s.quantity, 0);
      const svTotComp = data.byService.reduce((acc, s) => acc + (s.uniqueCompaniesCount ?? 0), 0);
      const svTotBilled = data.byService.reduce((acc, s) => acc + s.totalBilledExGst, 0);
      const svTotComm = data.byService.reduce((acc, s) => acc + s.totalCommissionExGst, 0);
      const svTotRetained = data.byService.reduce((acc, s) => acc + s.franchisorRetainedExGst, 0);
      const svTotMargin = svTotBilled > 0 ? Math.round((svTotRetained / svTotBilled) * 1000) / 10 : 0;
      const svTotShare = Math.round(data.byService.reduce((acc, s) => acc + s.shareOfTotalPercent, 0) * 10) / 10;
      rows.push(
        `"TOTAL (${data.byService.length} Services)",,${svTotQty},${svTotComp},,$${svTotBilled.toFixed(2)},$${svTotComm.toFixed(2)},$${svTotRetained.toFixed(2)},${svTotMargin}%,${svTotShare}%`
      );
    }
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
      const pcTotCust = data.byPartnerChannel.reduce((acc, p) => acc + p.customersCount, 0);
      const pcTotInv = data.byPartnerChannel.reduce((acc, p) => acc + p.invoicesCount, 0);
      const pcTotEx = data.byPartnerChannel.reduce((acc, p) => acc + p.totalInvoicedExGst, 0);
      const pcTotInc = data.byPartnerChannel.reduce((acc, p) => acc + p.totalInvoicedIncGst, 0);
      const pcTotComm = data.byPartnerChannel.reduce((acc, p) => acc + p.totalCommissionExGst, 0);
      const pcTotRet = data.byPartnerChannel.reduce((acc, p) => acc + p.franchisorRetainedExGst, 0);
      const pcTotMargin = pcTotEx > 0 ? Math.round((pcTotRet / pcTotEx) * 1000) / 10 : 0;
      const pcTotShare = Math.round(data.byPartnerChannel.reduce((acc, p) => acc + p.shareOfTotalPercent, 0) * 10) / 10;
      rows.push(
        `"TOTAL (${data.byPartnerChannel.length} Channels)",${pcTotCust},${pcTotInv},$${pcTotEx.toFixed(2)},$${pcTotInc.toFixed(2)},$${pcTotComm.toFixed(2)},$${pcTotRet.toFixed(2)},${pcTotMargin}%,${pcTotShare}%`
      );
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
    const hasLostInExport = data.byCustomer.some((c) => isLostCustomerStatus(c.companyStatus));
    rows.push('--- COMPLETE CUSTOMER ACCOUNTS LEDGER ---');
    rows.push(
      hasLostInExport
        ? 'Customer ID,Company Doc ID,Customer Name,Status,Scheduled Cancellation,Cancellation Date,State,Franchisee,Last Invoice Date,Invoices Count,Total Billed (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,Share %'
        : 'Customer ID,Company Doc ID,Customer Name,Status,Scheduled Cancellation,State,Franchisee,Last Invoice Date,Invoices Count,Total Billed (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,Share %'
    );
    data.byCustomer.forEach((c) => {
      const cancelCol = c.hasScheduledCancellation
        ? c.scheduledCancellationDate
          ? `Yes (${c.scheduledCancellationDate})`
          : 'Yes'
        : 'No';
      const lostCancelDate = isLostCustomerStatus(c.companyStatus)
        ? c.cancellationDate || c.scheduledCancellationDate || ''
        : '';
      const cancelDateCsv = hasLostInExport ? `,"${lostCancelDate.replace(/"/g, '""')}"` : '';
      const lastInvDateCsv = c.lastInvoiceDate || '';
      const entityIdCsv = (c.customerEntityId || '').replace(/"/g, '""');
      const docIdCsv = (c.companyDocumentId || c.customerId || '').replace(/"/g, '""');
      rows.push(
        `"${entityIdCsv}","${docIdCsv}","${c.customerName.replace(/"/g, '""')}","${(c.companyStatus || '').replace(/"/g, '""')}","${cancelCol}"${cancelDateCsv},${c.state},"${c.franchiseeName.replace(/"/g, '""')}","${lastInvDateCsv}",${c.invoicesCount},$${c.totalInvoicedExGst.toFixed(2)},$${c.totalCommissionExGst.toFixed(2)},$${c.franchisorRetainedExGst.toFixed(2)},${c.marginPercent}%,${c.shareOfTotalPercent}%`
      );
    });
    if (data.byCustomer.length > 0) {
      const custTotInv = data.byCustomer.reduce((acc, c) => acc + c.invoicesCount, 0);
      const custTotInvoiced = data.byCustomer.reduce((acc, c) => acc + c.totalInvoicedExGst, 0);
      const custTotComm = data.byCustomer.reduce((acc, c) => acc + c.totalCommissionExGst, 0);
      const custTotRetained = data.byCustomer.reduce((acc, c) => acc + c.franchisorRetainedExGst, 0);
      const custTotMargin = custTotInvoiced > 0 ? Math.round((custTotRetained / custTotInvoiced) * 1000) / 10 : 0;
      const custTotShare = Math.round(data.byCustomer.reduce((acc, c) => acc + c.shareOfTotalPercent, 0) * 10) / 10;
      const cancelDateEmpty = hasLostInExport ? ',' : '';
      rows.push(
        `"TOTAL (${data.byCustomer.length} Customers)",,,,,""${cancelDateEmpty},,,${custTotInv},$${custTotInvoiced.toFixed(2)},$${custTotComm.toFixed(2)},$${custTotRetained.toFixed(2)},${custTotMargin}%,${custTotShare}%`
      );
    }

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
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  }, [data, exportAccess]);

  // Standalone Customer Ledger CSV Export
  const handleExportCustomerLedgerCsv = useCallback(() => {
    if (!data?.byCustomer || data.byCustomer.length === 0) return;
    const grant = exportAccess.getApprovedGrant('Customer Ledger CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(
        'Customer Ledger CSV',
        `Period: ${formatMonthLabel(data.selectedMonth || 'all')}`
      );
      return;
    }

    const rows: string[] = [];
    rows.push(`MailPlus Customer Accounts Ledger - Period: ${formatMonthLabel(data.selectedMonth || 'all')}`);
    rows.push(`Exported: ${new Date().toLocaleString('en-AU')} | Total Records: ${data.byCustomer.length}`);
    rows.push('');
    const hasLostInExport = data.byCustomer.some((c) => isLostCustomerStatus(c.companyStatus));
    rows.push(
      hasLostInExport
        ? 'Customer ID,Company Doc ID,Customer Name,Status,Scheduled Cancellation,Cancellation Date,State,Servicing Franchisee,Last Invoice Date,Invoices Count,Total Invoiced (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,National Share %'
        : 'Customer ID,Company Doc ID,Customer Name,Status,Scheduled Cancellation,State,Servicing Franchisee,Last Invoice Date,Invoices Count,Total Invoiced (Ex GST),Commission Bills (Ex GST),Retained Margin (Ex GST),Margin %,National Share %'
    );

    data.byCustomer.forEach((c) => {
      const cancelCol = c.hasScheduledCancellation
        ? c.scheduledCancellationDate
          ? `Yes (${c.scheduledCancellationDate})`
          : 'Yes'
        : 'No';
      const lostCancelDate = isLostCustomerStatus(c.companyStatus)
        ? c.cancellationDate || c.scheduledCancellationDate || ''
        : '';
      const cancelDateCsv = hasLostInExport ? `,"${lostCancelDate.replace(/"/g, '""')}"` : '';
      const lastInvDateCsv = c.lastInvoiceDate || '';
      const entityIdCsv = (c.customerEntityId || '').replace(/"/g, '""');
      const docIdCsv = (c.companyDocumentId || c.customerId || '').replace(/"/g, '""');
      rows.push(
        `"${entityIdCsv}","${docIdCsv}","${c.customerName.replace(/"/g, '""')}","${(c.companyStatus || '').replace(/"/g, '""')}","${cancelCol}"${cancelDateCsv},${c.state},"${c.franchiseeName.replace(/"/g, '""')}","${lastInvDateCsv}",${c.invoicesCount},$${c.totalInvoicedExGst.toFixed(2)},$${c.totalCommissionExGst.toFixed(2)},$${c.franchisorRetainedExGst.toFixed(2)},${c.marginPercent}%,${c.shareOfTotalPercent}%`
      );
    });
    const custTotInv = data.byCustomer.reduce((acc, c) => acc + c.invoicesCount, 0);
    const custTotInvoiced = data.byCustomer.reduce((acc, c) => acc + c.totalInvoicedExGst, 0);
    const custTotComm = data.byCustomer.reduce((acc, c) => acc + c.totalCommissionExGst, 0);
    const custTotRetained = data.byCustomer.reduce((acc, c) => acc + c.franchisorRetainedExGst, 0);
    const custTotMargin = custTotInvoiced > 0 ? Math.round((custTotRetained / custTotInvoiced) * 1000) / 10 : 0;
    const custTotShare = Math.round(data.byCustomer.reduce((acc, c) => acc + c.shareOfTotalPercent, 0) * 10) / 10;
    const cancelDateEmpty = hasLostInExport ? ',' : '';
    rows.push(
      `"TOTAL (${data.byCustomer.length} Customers)",,,,${cancelDateEmpty},,,,${custTotInv},$${custTotInvoiced.toFixed(2)},$${custTotComm.toFixed(2)},$${custTotRetained.toFixed(2)},${custTotMargin}%,${custTotShare}%`
    );

    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.join('\n'));
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute('download', `mailplus-customer-ledger-${data.selectedMonth || 'all'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  }, [data, exportAccess]);

  const buildAppliedFilterParams = useCallback(() => {
    const periodMode = appliedFilters.periodMode;
    const selectedMonths = appliedFilters.selectedMonths;
    const startDate = appliedFilters.startDate;
    const endDate = appliedFilters.endDate;
    const customers = appliedFilters.selectedCustomers;
    const states = isFranchiseeView ? [] : appliedFilters.selectedStates;
    const frans = isFranchiseeView
      ? franchiseeScopeValues
      : appliedFilters.selectedFranchisees;
    const fuel = appliedFilters.fuelSurchargeMode;

    const queryParams = new URLSearchParams();
    if (periodMode === 'custom' && (startDate || endDate)) {
      if (startDate) queryParams.set('startDate', startDate);
      if (endDate) queryParams.set('endDate', endDate);
    } else if (selectedMonths.length > 0) {
      queryParams.set('month', selectedMonths.join(','));
    }
    customers.forEach((cid) => queryParams.append('customerId', cid));
    if (states.length > 0) queryParams.set('state', states.join(','));
    if (frans.length > 0) queryParams.set('franchiseeId', frans.join(','));
    appliedFilters.selectedInvoiceTypes.forEach((t) => queryParams.append('invoiceType', t));
    appliedFilters.selectedStatuses.forEach((s) => queryParams.append('status', s));
    appliedFilters.selectedPartnerChannels.forEach((p) => queryParams.append('partnerChannel', p));
    appliedFilters.selectedCompanyStatuses.forEach((cs) => queryParams.append('companyStatus', cs));
    appliedFilters.selectedScheduledCancellations.forEach((sc) => queryParams.append('scheduledCancellation', sc));
    if (appliedFilters.comparisonMode) queryParams.set('compare', appliedFilters.comparisonMode);
    if (user?.uid) queryParams.set('uid', user.uid);
    queryParams.set('fuel', fuel);
    return queryParams;
  }, [appliedFilters, user?.uid, isFranchiseeView, franchiseeScopeValues]);

  // Fetch on-demand paginated invoices when Invoices tab is active
  useEffect(() => {
    if (activeTab !== 'invoices' || authLoading) return;
    if (isFranchiseeView && franchiseeScopeValues.length === 0) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setRemoteInvoicesLoading(true);
      setRemoteInvoicesError(null);
      try {
        const params = buildAppliedFilterParams();
        params.set('page', String(invoicePage));
        params.set('pageSize', String(invoicePageSize));
        params.set('sortField', invoiceSortField);
        params.set('sortAsc', invoiceSortAsc ? '1' : '0');
        params.set('entryType', ledgerEntryType);
        if (invoiceSearch.trim()) {
          params.set('search', invoiceSearch.trim());
        }
        const res = await fetch(`/api/financial-reporting/invoices?${params.toString()}`, {
          signal: controller.signal,
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error || `Failed to load invoices (${res.status})`);
        }
        setRemoteInvoices(json.invoices || []);
        setRemoteInvoicesTotal(Number(json.totalCount || 0));
        setRemoteInvoicesTotalPages(Number(json.totalPages || 1));
        setRemoteInvoicesEffectivePageSize(Number(json.pageSize || invoicePageSize));
        if (json.totals) {
          setRemoteInvoicesTotals(json.totals);
        }
        if (json.capped && invoicePage === 1) {
          toast({
            title: 'Large Ledger Paginated',
            description: `Showing ${Number(json.pageSize || 3000).toLocaleString()} entries per page out of ${Number(json.totalCount || 0).toLocaleString()} total to keep loading fast. Use Export P&L Ledger for the full CSV.`,
          });
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Failed to load invoices page:', err);
          setRemoteInvoicesError(err?.message || 'Failed to load invoices');
        }
      } finally {
        if (!controller.signal.aborted) {
          setRemoteInvoicesLoading(false);
        }
      }
    }, invoiceSearch.trim() ? 220 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    activeTab,
    authLoading,
    isFranchiseeView,
    franchiseeScopeValues.length,
    buildAppliedFilterParams,
    invoicePage,
    invoicePageSize,
    invoiceSortField,
    invoiceSortAsc,
    invoiceSearch,
    ledgerEntryType,
    remoteInvoicesReloadTick,
    toast,
  ]);

  // Fetch on-demand customer invoices when Customer Ledger modal opens
  const handleOpenCustomerInvoicesModal = useCallback(
    async (customer: CustomerBreakdownRow) => {
      setSelectedCustomerForInvoices(customer);
      if (customer.invoices && customer.invoices.length > 0) {
        setCustomerModalInvoices(customer.invoices);
        setCustomerModalLoading(false);
        return;
      }
      setCustomerModalInvoices([]);
      setCustomerModalLoading(true);
      try {
        const params = buildAppliedFilterParams();
        params.set('customerId', customer.customerId);
        params.set('page', '1');
        params.set('pageSize', '999999');
        const res = await fetch(`/api/financial-reporting/invoices?${params.toString()}`);
        const json = await res.json();
        if (json.success && Array.isArray(json.invoices)) {
          setCustomerModalInvoices(
            json.invoices.map((inv: InvoiceLedgerRow) => ({
              id: inv.id,
              documentId: inv.documentId,
              invoiceDate: inv.invoiceDate,
              invoiceType: inv.invoiceType,
              status: inv.status,
              isPaid: inv.isPaid,
              subtotalExGst: inv.subtotalExGst,
              gstAmount: inv.gstAmount,
              totalIncGst: inv.totalIncGst,
              commissionExGst: inv.commissionExGst,
              retainedExGst: inv.retainedExGst,
              franchiseeName: inv.franchiseeName,
            }))
          );
        }
      } catch (err) {
        console.error('Failed to fetch customer invoices:', err);
      } finally {
        setCustomerModalLoading(false);
      }
    },
    [buildAppliedFilterParams]
  );

  // Filtered, Sorted, and Paginated Invoice-Level Ledger (backed by server pagination)
  const paginatedInvoices = remoteInvoices;
  const totalInvoicePages = remoteInvoicesTotalPages;
  const totalInvoicesMatchingCount =
    activeTab === 'invoices' && (remoteInvoicesTotal > 0 || !remoteInvoicesLoading)
      ? remoteInvoicesTotal
      : (data?.kpis?.totalInvoicesCount ?? 0);

  const handleSortInvoice = (field: typeof invoiceSortField) => {
    if (invoiceSortField === field) {
      setInvoiceSortAsc(!invoiceSortAsc);
    } else {
      setInvoiceSortField(field);
      setInvoiceSortAsc(
        field === 'id' ||
        field === 'documentId' ||
        field === 'customerName' ||
        field === 'state' ||
        field === 'franchiseeName' ||
        field === 'invoiceType' ||
        field === 'status'
      );
    }
    setInvoicePage(1);
  };

  const renderInvoiceSortHead = (
    label: string,
    field: typeof invoiceSortField,
    align: 'left' | 'right' = 'left'
  ) => {
    const isActive = invoiceSortField === field;
    return (
      <TableHead
        aria-sort={isActive ? (invoiceSortAsc ? 'ascending' : 'descending') : 'none'}
        onClick={() => handleSortInvoice(field)}
        className={`cursor-pointer select-none whitespace-nowrap text-[11px] uppercase tracking-wider font-semibold text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 transition-colors py-3 px-3 ${align === 'right' ? 'text-right' : 'text-left'
          } ${isActive ? 'text-[#095c7b] bg-slate-100/70' : ''}`}
      >
        <div className={`flex items-center gap-1 ${align === 'right' ? 'justify-end' : ''}`}>
          <span>{label}</span>
          {isActive ? (
            remoteInvoicesLoading ? (
              <Loader2 className="w-3 h-3 animate-spin text-[#095c7b] shrink-0" />
            ) : invoiceSortAsc ? (
              <ArrowUp className="w-3 h-3 text-[#095c7b] shrink-0" />
            ) : (
              <ArrowDown className="w-3 h-3 text-[#095c7b] shrink-0" />
            )
          ) : (
            <ArrowUpDown className="w-3 h-3 opacity-30 shrink-0" />
          )}
        </div>
      </TableHead>
    );
  };

  const toggleInvoiceExpanded = useCallback((rowKey: string) => {
    setExpandedInvoiceIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      return next;
    });
  }, []);

  const allVisibleInvoicesExpanded =
    paginatedInvoices.length > 0 &&
    paginatedInvoices.every((inv, idx) =>
      expandedInvoiceIds.has(inv.id || inv.documentId || String(idx))
    );

  const handleToggleExpandAllInvoices = useCallback(() => {
    setExpandedInvoiceIds((prev) => {
      const next = new Set(prev);
      if (allVisibleInvoicesExpanded) {
        paginatedInvoices.forEach((inv, idx) =>
          next.delete(inv.id || inv.documentId || String(idx))
        );
      } else {
        paginatedInvoices.forEach((inv, idx) =>
          next.add(inv.id || inv.documentId || String(idx))
        );
      }
      return next;
    });
  }, [allVisibleInvoicesExpanded, paginatedInvoices]);

  const handleExportInvoicesCsv = useCallback(() => {
    exportAccess.runProtectedExport(
      'P&L Ledger CSV',
      `Period: ${formatMonthLabel(data?.selectedMonth || 'all')}`,
      (approvedRequestId) => {
        const params = buildAppliedFilterParams();
        if (user?.uid && !params.has('uid')) params.set('uid', user.uid);
        if (approvedRequestId) params.set('exportRequestId', approvedRequestId);
        params.set('export', 'invoices');
        params.set('sortField', invoiceSortField);
        params.set('sortAsc', invoiceSortAsc ? '1' : '0');
        params.set('entryType', ledgerEntryType);
        if (invoiceSearch.trim()) params.set('search', invoiceSearch.trim());
        window.location.href = `/api/financial-reporting/invoices?${params.toString()}`;
      },
      { serverConsumesGrant: true }
    );
  }, [exportAccess, data?.selectedMonth, buildAppliedFilterParams, user?.uid, invoiceSortField, invoiceSortAsc, invoiceSearch, ledgerEntryType]);

  const handleExportInvoiceLineItemsCsv = useCallback(() => {
    exportAccess.runProtectedExport(
      'Line Items CSV',
      `Period: ${formatMonthLabel(data?.selectedMonth || 'all')}`,
      (approvedRequestId) => {
        const params = buildAppliedFilterParams();
        if (user?.uid && !params.has('uid')) params.set('uid', user.uid);
        if (approvedRequestId) params.set('exportRequestId', approvedRequestId);
        params.set('export', 'lineItems');
        params.set('sortField', invoiceSortField);
        params.set('sortAsc', invoiceSortAsc ? '1' : '0');
        params.set('entryType', ledgerEntryType);
        if (invoiceSearch.trim()) params.set('search', invoiceSearch.trim());
        window.location.href = `/api/financial-reporting/invoices?${params.toString()}`;
      },
      { serverConsumesGrant: true }
    );
  }, [exportAccess, data?.selectedMonth, buildAppliedFilterParams, user?.uid, invoiceSortField, invoiceSortAsc, invoiceSearch, ledgerEntryType]);

  // Executive Print View
  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  // Filtered & Sorted Tables
  const filteredFranchisees = useMemo(() => {
    if (!data?.byFranchisee) return [];
    const base = !franchiseeSearch.trim()
      ? data.byFranchisee
      : data.byFranchisee.filter((f) => {
        const q = franchiseeSearch.toLowerCase();
        return f.franchiseeName.toLowerCase().includes(q) || f.state.toLowerCase().includes(q);
      });
    return sortRowsByField(base, franchiseeSortField, franchiseeSortAsc, ['franchiseeName', 'state']);
  }, [data?.byFranchisee, franchiseeSearch, franchiseeSortField, franchiseeSortAsc]);

  const sortedStates = useMemo(() => {
    if (!data?.byState) return [];
    return sortRowsByField(data.byState, stateSortField, stateSortAsc, ['state']);
  }, [data?.byState, stateSortField, stateSortAsc]);

  const sortedDailyStates = useMemo(() => {
    const list = data?.dailyRevenueSummary?.stateWorkingDays || [];
    return sortRowsByField(list, dailyStateSortField, dailyStateSortAsc, ['state']);
  }, [data?.dailyRevenueSummary?.stateWorkingDays, dailyStateSortField, dailyStateSortAsc]);

  const filteredServices = useMemo(() => {
    if (!data?.byService) return [];
    const base = !serviceSearch.trim()
      ? data.byService
      : data.byService.filter((s) => {
        const q = serviceSearch.toLowerCase();
        return s.serviceName.toLowerCase().includes(q) || s.category.toLowerCase().includes(q);
      });
    return sortRowsByField(base, serviceSortField, serviceSortAsc, ['serviceName', 'category']);
  }, [data?.byService, serviceSearch, serviceSortField, serviceSortAsc]);

  const sortedPartnerChannels = useMemo(() => {
    if (!data?.byPartnerChannel) return [];
    return sortRowsByField(data.byPartnerChannel, partnerSortField, partnerSortAsc, ['channel']);
  }, [data?.byPartnerChannel, partnerSortField, partnerSortAsc]);

  const sortedExpandingAccounts = useMemo(() => {
    const list = data?.periodComparison?.topExpandingAccounts || [];
    return sortRowsByField(list, expandingSortField, expandingSortAsc, ['customerName', 'state']);
  }, [data?.periodComparison?.topExpandingAccounts, expandingSortField, expandingSortAsc]);

  const sortedContractingAccounts = useMemo(() => {
    const list = data?.periodComparison?.topContractingAccounts || [];
    return sortRowsByField(list, contractingSortField, contractingSortAsc, ['customerName', 'state']);
  }, [data?.periodComparison?.topContractingAccounts, contractingSortField, contractingSortAsc]);

  const sortedQuarterlyTrends = useMemo(() => {
    const list = data?.quarterlyTrends || [];
    return sortRowsByField(list, quarterlySortField, quarterlySortAsc, ['quarter']);
  }, [data?.quarterlyTrends, quarterlySortField, quarterlySortAsc]);

  const sortedModalInvoices = useMemo(() => {
    return sortRowsByField(customerModalInvoices, modalInvoiceSortField, modalInvoiceSortAsc, [
      'id',
      'documentId',
      'invoiceDate',
      'invoiceType',
      'status',
    ]);
  }, [customerModalInvoices, modalInvoiceSortField, modalInvoiceSortAsc]);

  const makeSortHandler = <F extends string>(
    currentField: F,
    currentAsc: boolean,
    setField: (f: F) => void,
    setAsc: (a: boolean) => void,
    defaultAscFields: F[]
  ) => (field: F) => {
    if (currentField === field) {
      setAsc(!currentAsc);
    } else {
      setField(field);
      setAsc(defaultAscFields.includes(field));
    }
  };

  const availableCustomerStatuses = useMemo(() => {
    if (data?.availableCompanyStatuses && data.availableCompanyStatuses.length > 0) {
      return {
        statuses: data.availableCompanyStatuses,
        hasUnknown: Boolean(data.hasUnknownCompanyStatus),
      };
    }
    if (!data?.byCustomer) return { statuses: [] as string[], hasUnknown: false };
    const set = new Set<string>();
    let hasUnknown = false;
    data.byCustomer.forEach((c) => {
      if (c.companyStatus && c.companyStatus.trim()) {
        set.add(c.companyStatus.trim());
      } else {
        hasUnknown = true;
      }
    });
    return {
      statuses: Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      hasUnknown,
    };
  }, [data?.availableCompanyStatuses, data?.hasUnknownCompanyStatus, data?.byCustomer]);

  const availableCustomerCompanies = useMemo(() => {
    if (data?.availableCustomers && data.availableCustomers.length > 0) {
      return data.availableCustomers.map((c) => ({ id: c.customerId, name: c.customerName }));
    }
    if (!data?.byCustomer) return [];
    return [...data.byCustomer]
      .map((c) => ({ id: c.customerId, name: c.customerName }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [data?.availableCustomers, data?.byCustomer]);

  // Filtered, Sorted, and Paginated Customer Ledger
  const sortedAndFilteredCustomers = useMemo(() => {
    if (!data?.byCustomer) return [];
    let list = data.byCustomer;

    if (customerSearch.trim()) {
      const q = customerSearch.toLowerCase();
      list = list.filter(
        (c) =>
          c.customerId.toLowerCase().includes(q) ||
          (c.customerEntityId && c.customerEntityId.toLowerCase().includes(q)) ||
          (c.companyDocumentId && c.companyDocumentId.toLowerCase().includes(q)) ||
          c.customerName.toLowerCase().includes(q) ||
          c.franchiseeName.toLowerCase().includes(q) ||
          c.state.toLowerCase().includes(q) ||
          (c.companyStatus && c.companyStatus.toLowerCase().includes(q)) ||
          (c.scheduledCancellationDate && c.scheduledCancellationDate.toLowerCase().includes(q)) ||
          (c.cancellationDate && c.cancellationDate.toLowerCase().includes(q)) ||
          (c.lastInvoiceDate && c.lastInvoiceDate.toLowerCase().includes(q)) ||
          (c.partnerChannel && c.partnerChannel.toLowerCase().includes(q))
      );
    }

    return [...list].sort((a, b) => {
      if (customerSortField === 'lastInvoiceDate') {
        const aDate = String(a.lastInvoiceDate || '');
        const bDate = String(b.lastInvoiceDate || '');
        if (Boolean(aDate) !== Boolean(bDate)) {
          return aDate ? -1 : 1;
        }
        return customerSortAsc ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
      }

      if (customerSortField === 'hasScheduledCancellation') {
        const aBool = a.hasScheduledCancellation ? 1 : 0;
        const bBool = b.hasScheduledCancellation ? 1 : 0;
        if (aBool !== bBool) {
          return customerSortAsc ? aBool - bBool : bBool - aBool;
        }
        const aDate = String(a.scheduledCancellationDate || '');
        const bDate = String(b.scheduledCancellationDate || '');
        return customerSortAsc ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
      }

      if (customerSortField === 'cancellationDate') {
        const aLost = isLostCustomerStatus(a.companyStatus);
        const bLost = isLostCustomerStatus(b.companyStatus);
        const aDate = aLost ? String(a.cancellationDate || a.scheduledCancellationDate || '') : '';
        const bDate = bLost ? String(b.cancellationDate || b.scheduledCancellationDate || '') : '';
        if (Boolean(aDate) !== Boolean(bDate)) {
          return aDate ? -1 : 1;
        }
        if (aLost !== bLost) {
          return aLost ? -1 : 1;
        }
        return customerSortAsc ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
      }

      if (
        customerSortField === 'customerId' ||
        customerSortField === 'customerEntityId' ||
        customerSortField === 'companyDocumentId'
      ) {
        const aRaw =
          customerSortField === 'customerEntityId'
            ? a.customerEntityId || ''
            : customerSortField === 'companyDocumentId'
              ? a.companyDocumentId || a.customerId || ''
              : a.customerId || '';
        const bRaw =
          customerSortField === 'customerEntityId'
            ? b.customerEntityId || ''
            : customerSortField === 'companyDocumentId'
              ? b.companyDocumentId || b.customerId || ''
              : b.customerId || '';
        const aStr = String(aRaw).toLowerCase();
        const bStr = String(bRaw).toLowerCase();
        return customerSortAsc
          ? aStr.localeCompare(bStr, undefined, { numeric: true })
          : bStr.localeCompare(aStr, undefined, { numeric: true });
      }

      if (
        customerSortField === 'customerName' ||
        customerSortField === 'companyStatus' ||
        customerSortField === 'state' ||
        customerSortField === 'franchiseeName'
      ) {
        const aStr = String(a[customerSortField] || '').toLowerCase();
        const bStr = String(b[customerSortField] || '').toLowerCase();
        return customerSortAsc ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
      }

      if (customerSortField === 'debtorDays') {
        const aVal = a.debtorDays ?? -1;
        const bVal = b.debtorDays ?? -1;
        return customerSortAsc ? aVal - bVal : bVal - aVal;
      }
      const aNum = Number(a[customerSortField] || 0);
      const bNum = Number(b[customerSortField] || 0);
      return customerSortAsc ? aNum - bNum : bNum - aNum;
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

  const hasLostCustomersInTable = useMemo(
    () => sortedAndFilteredCustomers.some((c) => isLostCustomerStatus(c.companyStatus)),
    [sortedAndFilteredCustomers]
  );

  const handleSortCustomer = (field: typeof customerSortField) => {
    if (customerSortField === field) {
      setCustomerSortAsc(!customerSortAsc);
    } else {
      setCustomerSortField(field);
      const defaultAscFields = ['customerId', 'customerEntityId', 'companyDocumentId', 'customerName', 'companyStatus', 'state', 'franchiseeName', 'cancellationDate'];
      setCustomerSortAsc(defaultAscFields.includes(field));
    }
    setCustomerPage(1);
  };

  const renderCustomerSortHead = (
    label: string,
    field: typeof customerSortField,
    align: 'left' | 'right' = 'left'
  ) => (
    <TableHead
      key={field}
      aria-sort={
        customerSortField === field
          ? customerSortAsc
            ? 'ascending'
            : 'descending'
          : 'none'
      }
      className={`${align === 'right' ? 'text-right ' : ''}text-[11px] uppercase tracking-wider font-semibold text-slate-600 whitespace-nowrap py-3 px-3 cursor-pointer hover:bg-slate-100/80 transition-colors select-none`}
      onClick={() => handleSortCustomer(field)}
    >
      <div className={`flex items-center ${align === 'right' ? 'justify-end ' : ''}gap-1`}>
        <span>{label}</span>
        {customerSortField === field ? (
          customerSortAsc ? (
            <ArrowUp className="w-3 h-3 text-[#095c7b] shrink-0" />
          ) : (
            <ArrowDown className="w-3 h-3 text-[#095c7b] shrink-0" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 text-slate-400/80 shrink-0" />
        )}
      </div>
    </TableHead>
  );

  // Standalone Daily Average Revenue CSV Export
  const handleExportDailyCsv = useCallback(() => {
    const states = data?.dailyRevenueSummary?.stateWorkingDays || [];
    const custs = data?.dailyRevenueSummary?.customerDailyAverages || [];
    if (states.length === 0 && custs.length === 0) return;
    const grant = exportAccess.getApprovedGrant('Daily Averages CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(
        'Daily Averages CSV',
        `Period: ${formatMonthLabel(data?.selectedMonth || 'all')}`
      );
      return;
    }

    const rows: string[] = [];
    rows.push(`MailPlus Daily Average Revenue Report - Period: ${formatMonthLabel(data?.selectedMonth || 'all')}`);
    if (appliedFilters.selectedCustomers.length > 0) {
      rows.push(`Customer Filter: ${(appliedFilters.selectedCustomerNames.length > 0 ? appliedFilters.selectedCustomerNames : appliedFilters.selectedCustomers).join(', ')}`);
    }
    if (appliedFilters.selectedStates.length > 0) rows.push(`State Filter: ${appliedFilters.selectedStates.join(', ')}`);
    if (appliedFilters.selectedFranchisees.length > 0) rows.push(`Franchisee Filter: ${appliedFilters.selectedFranchisees.join(', ')}`);
    rows.push(`Calculation Formula: Daily Average Rate = Monthly Invoiced Total ÷ No. of Customers ÷ Working Days in State (accounting for state public holidays)`);
    rows.push(`Exported: ${new Date().toLocaleString('en-AU')}`);
    rows.push('');
    rows.push('--- STATE-BY-STATE WORKING DAYS & DAILY REVENUE AVERAGES ---');
    rows.push('State,Invoices Count,Customers Count,Calendar Days,Working Days,Public Holidays Count,Gazetted Public Holidays,Total Invoiced (Ex GST),Total Invoiced (Inc GST),Daily Avg Rate per Customer (Ex GST),Daily Avg Rate per Customer (Inc GST),State Total Daily Revenue (Ex GST),State Total Daily Revenue (Inc GST),Daily Franchisee Payout / Day,Daily Retained Margin / Day,Effective Margin %');

    states.forEach((s) => {
      const hNames = (s.publicHolidays || []).map((h) => `${h.name} (${h.date})`).join('; ');
      rows.push(
        `"${s.state}",${s.invoicesCount},${s.customersCount},${s.calendarDays},${s.workingDays},${s.publicHolidaysCount},"${hNames}",$${s.totalInvoicedExGst.toFixed(2)},$${s.totalInvoicedIncGst.toFixed(2)},$${(s.avgDailyRevenuePerCustomerExGst ?? s.avgDailyRevenueExGst).toFixed(2)},$${(s.avgDailyRevenuePerCustomerIncGst ?? s.avgDailyRevenueIncGst).toFixed(2)},$${s.avgDailyRevenueExGst.toFixed(2)},$${s.avgDailyRevenueIncGst.toFixed(2)},$${s.avgDailyCommissionExGst.toFixed(2)},$${s.avgDailyRetainedExGst.toFixed(2)},${s.effectiveMarginPercent}%`
      );
    });
    if (states.length > 0) {
      const stTotInv = states.reduce((acc, s) => acc + s.invoicesCount, 0);
      const stTotCust = states.reduce((acc, s) => acc + s.customersCount, 0);
      const stTotEx = states.reduce((acc, s) => acc + s.totalInvoicedExGst, 0);
      const stTotInc = states.reduce((acc, s) => acc + s.totalInvoicedIncGst, 0);
      const stTotPerCustEx = states.reduce((acc, s) => acc + (s.avgDailyRevenuePerCustomerExGst ?? s.avgDailyRevenueExGst), 0);
      const stTotPerCustInc = states.reduce((acc, s) => acc + (s.avgDailyRevenuePerCustomerIncGst ?? s.avgDailyRevenueIncGst), 0);
      const stTotDailyEx = states.reduce((acc, s) => acc + s.avgDailyRevenueExGst, 0);
      const stTotDailyInc = states.reduce((acc, s) => acc + s.avgDailyRevenueIncGst, 0);
      const stTotDailyComm = states.reduce((acc, s) => acc + s.avgDailyCommissionExGst, 0);
      const stTotDailyRet = states.reduce((acc, s) => acc + s.avgDailyRetainedExGst, 0);
      const stTotMargin = stTotEx > 0 ? Math.round((stTotDailyRet / stTotDailyEx) * 1000) / 10 : 0;
      rows.push(
        `"TOTAL (${states.length} States)",${stTotInv},${stTotCust},,,,"",$${stTotEx.toFixed(2)},$${stTotInc.toFixed(2)},$${stTotPerCustEx.toFixed(2)},$${stTotPerCustInc.toFixed(2)},$${stTotDailyEx.toFixed(2)},$${stTotDailyInc.toFixed(2)},$${stTotDailyComm.toFixed(2)},$${stTotDailyRet.toFixed(2)},${stTotMargin}%`
      );
    }

    if (custs.length > 0) {
      rows.push('');
      rows.push('--- CUSTOMER DAILY AVERAGE REVENUE RUN-RATES ---');
      rows.push('Customer ID,Customer Name,State,Invoices Count,State Working Days,Monthly Invoiced (Ex GST),Monthly Invoiced (Inc GST),Daily Avg Rate (Ex GST),Daily Avg Rate (Inc GST),Daily Franchisee Payout / Day,Daily Retained Margin / Day,Effective Margin %');
      custs.forEach((c) => {
        rows.push(
          `"${c.customerId}","${c.customerName}","${c.state}",${c.invoicesCount},${c.workingDays},$${c.totalInvoicedExGst.toFixed(2)},$${c.totalInvoicedIncGst.toFixed(2)},$${c.avgDailyRevenueExGst.toFixed(2)},$${c.avgDailyRevenueIncGst.toFixed(2)},$${c.avgDailyCommissionExGst.toFixed(2)},$${c.avgDailyRetainedExGst.toFixed(2)},${c.effectiveMarginPercent}%`
        );
      });
      const cTotInv = custs.reduce((acc, c) => acc + c.invoicesCount, 0);
      const cTotEx = custs.reduce((acc, c) => acc + c.totalInvoicedExGst, 0);
      const cTotInc = custs.reduce((acc, c) => acc + c.totalInvoicedIncGst, 0);
      const cTotDailyEx = custs.reduce((acc, c) => acc + c.avgDailyRevenueExGst, 0);
      const cTotDailyInc = custs.reduce((acc, c) => acc + c.avgDailyRevenueIncGst, 0);
      const cTotDailyComm = custs.reduce((acc, c) => acc + c.avgDailyCommissionExGst, 0);
      const cTotDailyRet = custs.reduce((acc, c) => acc + c.avgDailyRetainedExGst, 0);
      const cTotMargin = cTotDailyEx > 0 ? Math.round((cTotDailyRet / cTotDailyEx) * 1000) / 10 : 0;
      rows.push(
        `"TOTAL (${custs.length} Customers)",,,${cTotInv},,$${cTotEx.toFixed(2)},$${cTotInc.toFixed(2)},$${cTotDailyEx.toFixed(2)},$${cTotDailyInc.toFixed(2)},$${cTotDailyComm.toFixed(2)},$${cTotDailyRet.toFixed(2)},${cTotMargin}%`
      );
    }

    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.join('\n'));
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute('download', `mailplus-daily-average-revenue-${data?.selectedMonth || 'all'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  }, [data?.dailyRevenueSummary, data?.selectedMonth, appliedFilters.selectedCustomers, appliedFilters.selectedCustomerNames, appliedFilters.selectedStates, appliedFilters.selectedFranchisees, exportAccess]);

  // Filtered & Sorted Customer Daily Average Revenue
  const filteredCustomerDailyAverages = useMemo(() => {
    const list = data?.dailyRevenueSummary?.customerDailyAverages || [];
    let result = list;
    if (dailySearch.trim()) {
      const q = dailySearch.trim().toLowerCase();
      result = result.filter(
        (c) =>
          c.customerName.toLowerCase().includes(q) ||
          c.customerId.toLowerCase().includes(q) ||
          c.state.toLowerCase().includes(q)
      );
    }
    return [...result].sort((a, b) => {
      let aVal: any = (a as any)[dailyCustomerSortField] ?? a.avgDailyRevenueExGst;
      let bVal: any = (b as any)[dailyCustomerSortField] ?? b.avgDailyRevenueExGst;
      if (typeof aVal === 'string') {
        return dailyCustomerSortAsc ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return dailyCustomerSortAsc ? aVal - bVal : bVal - aVal;
    });
  }, [data?.dailyRevenueSummary?.customerDailyAverages, dailySearch, dailyCustomerSortField, dailyCustomerSortAsc]);

  const handleSortDailyCustomer = (field: typeof dailyCustomerSortField) => {
    if (dailyCustomerSortField === field) {
      setDailyCustomerSortAsc(!dailyCustomerSortAsc);
    } else {
      setDailyCustomerSortField(field);
      setDailyCustomerSortAsc(field === 'customerName' || field === 'state');
    }
    setDailyCustomerPage(1);
  };

  const paginatedCustomerDailyAverages = useMemo(() => {
    const start = (dailyCustomerPage - 1) * dailyCustomerPageSize;
    return filteredCustomerDailyAverages.slice(start, start + dailyCustomerPageSize);
  }, [filteredCustomerDailyAverages, dailyCustomerPage, dailyCustomerPageSize]);

  const totalDailyCustomerPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredCustomerDailyAverages.length / dailyCustomerPageSize));
  }, [filteredCustomerDailyAverages.length, dailyCustomerPageSize]);

  const dailyStateChartData = useMemo(() => {
    if (!data?.dailyRevenueSummary?.stateWorkingDays) return [];
    return data.dailyRevenueSummary.stateWorkingDays
      .filter((s) => s.totalInvoicedExGst > 0)
      .map((s) => ({
        state: s.state,
        workingDays: s.workingDays,
        customersCount: s.customersCount,
        avgDailyRevenue: useGstInc ? s.avgDailyRevenueIncGst : s.avgDailyRevenueExGst,
        avgDailyPerCustomer: useGstInc ? s.avgDailyRevenuePerCustomerIncGst : s.avgDailyRevenuePerCustomerExGst,
        avgDailyRetained: s.avgDailyRetainedExGst,
        avgDailyCommission: s.avgDailyCommissionExGst,
      }))
      .sort((a, b) => b.avgDailyRevenue - a.avgDailyRevenue);
  }, [data?.dailyRevenueSummary?.stateWorkingDays, useGstInc]);

  // Partner channel brand colors for visual graphs
  const PARTNER_COLORS: Record<string, string> = useMemo(
    () => ({
      'Standard (BAU)': '#095c7b',
      'Secure Cash': '#10b981',
      'NeoPost': '#3b82f6',
      'Iron Mountain': '#f59e0b',
      'Dashback': '#8b5cf6',
    }),
    []
  );

  // Memoized Chart Datasets for Financial Overview
  const partnerChannelChartData = useMemo(() => {
    if (!data?.byPartnerChannel) return [];
    return data.byPartnerChannel
      .filter((p) => p.totalInvoicedExGst > 0)
      .map((p) => ({
        name: p.channel,
        value: useGstInc ? p.totalInvoicedIncGst : p.totalInvoicedExGst,
        invoicesCount: p.invoicesCount,
        customersCount: p.customersCount,
        share: p.shareOfTotalPercent,
        retainedExGst: useGstInc ? Math.round(p.franchisorRetainedExGst * 1.1 * 100) / 100 : p.franchisorRetainedExGst,
        commissionExGst: useGstInc ? Math.round(p.totalCommissionExGst * 1.1 * 100) / 100 : p.totalCommissionExGst,
        color: PARTNER_COLORS[p.channel] || '#64748b',
      }));
  }, [data?.byPartnerChannel, PARTNER_COLORS, useGstInc]);

  const topFranchiseesChartData = useMemo(() => {
    if (!data?.byFranchisee) return [];
    return data.byFranchisee.slice(0, 8).map((f) => ({
      name: f.franchiseeName.replace(/^MailPlus\s+/i, ''),
      fullName: f.franchiseeName,
      state: f.state,
      invoicedExGst: useGstInc ? f.customerInvoicedIncGst : f.customerInvoicedExGst,
      commissionExGst: useGstInc ? f.commissionIncGst : f.commissionExGst,
      retainedMargin: useGstInc ? Math.round(f.franchisorRetainedExGst * 1.1 * 100) / 100 : f.franchisorRetainedExGst,
      marginPercent: f.effectiveMarginPercent,
    }));
  }, [data?.byFranchisee, useGstInc]);

  const stateChartData = useMemo(() => {
    if (!data?.byState) return [];
    return data.byState.slice(0, 10).map((s) => ({
      state: s.state,
      invoicedExGst: useGstInc ? Math.round(s.customerInvoicedExGst * 1.1 * 100) / 100 : s.customerInvoicedExGst,
      retainedMargin: useGstInc ? Math.round(s.franchisorRetainedExGst * 1.1 * 100) / 100 : s.franchisorRetainedExGst,
      commissionExGst: useGstInc ? Math.round(s.commissionExGst * 1.1 * 100) / 100 : s.commissionExGst,
      share: s.shareOfTotalPercent,
      invoicesCount: s.invoicesCount,
    }));
  }, [data?.byState, useGstInc]);

  const monthlyTrendsChartData = useMemo(() => {
    if (!data?.monthlyTrends) return [];
    return data.monthlyTrends.map((m) => ({
      month: m.month,
      label: m.label,
      invoicedExGst: useGstInc ? Math.round(m.invoicedExGst * 1.1 * 100) / 100 : m.invoicedExGst,
      commissionExGst: useGstInc ? Math.round(m.commissionExGst * 1.1 * 100) / 100 : m.commissionExGst,
      retainedExGst: useGstInc ? Math.round(m.retainedExGst * 1.1 * 100) / 100 : m.retainedExGst,
      marginPercent: m.marginPercent,
      invoicesCount: m.invoicesCount,
    }));
  }, [data?.monthlyTrends, useGstInc]);

  const renderFinancialTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white p-3 rounded-lg border border-slate-200/90 shadow-xl text-xs space-y-1.5 min-w-[200px] z-50">
          <p className="font-bold text-slate-900 border-b border-slate-100 pb-1">{label}</p>
          <div className="space-y-1 pt-0.5">
            {payload.map((entry: any, index: number) => {
              const isPct =
                entry.name?.toLowerCase().includes('%') ||
                entry.name?.toLowerCase().includes('rate') ||
                entry.name?.toLowerCase().includes('margin') ||
                entry.name?.toLowerCase().includes('share');
              return (
                <div key={`entry-${index}`} className="flex items-center justify-between gap-3 text-slate-600">
                  <span className="flex items-center gap-1.5 truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: entry.color || entry.fill }}
                    />
                    <span className="truncate">{entry.name}:</span>
                  </span>
                  <span className="font-bold text-slate-900 shrink-0">
                    {typeof entry.value === 'number'
                      ? isPct
                        ? `${entry.value.toFixed(1)}%`
                        : `$${entry.value.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : entry.value}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      );
    }
    return null;
  };

  if (loading && !data) {
    return (
      <FullScreenLoader
        message="Compiling financial performance data..."
        steps={[
          'Verifying security & permissions',
          'Connecting to Cloud Firestore',
          'Compiling financial performance data',
        ]}
      />
    );
  }

  return (
    <div className="w-full min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8 space-y-8 selection:bg-[#095c7b]/15 selection:text-[#095c7b]">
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

      {/* Unified Executive Command Header & Filter Surface */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden print:border-none print:shadow-none">
        {/* Top Header & Global Controls */}
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#1A3D33]/10 print:p-0 print:border-none">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="font-semibold bg-emerald-50 text-emerald-800 border-emerald-200">
                {isFranchiseeView ? franchiseeScopeLabel : 'National Network'}
              </Badge>
              {data?.selectedMonth && (
                <Badge variant="outline" className="font-semibold bg-slate-50 text-slate-700 border-slate-200">
                  {formatMonthLabel(data.selectedMonth)}
                </Badge>
              )}
            </div>
            <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
              Financial Management Report
            </h1>
            <p className="text-sm text-[#2A4E43] max-w-2xl leading-relaxed">
              {isFranchiseeView
                ? `Review monthly customer billing, earnings, and service margins for ${franchiseeScopeLabel}.`
                : 'Review monthly customer billing, franchisee payouts, and service margins.'}
            </p>
          </div>

          {/* Global Toolbar Action Controls */}
          <div className="flex flex-wrap items-center gap-2.5 no-print shrink-0">
            {/* Segmented GST Switch: Ex GST vs Inc GST */}
            <div
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/80"
              role="group"
              aria-label="GST Calculation Mode"
            >
              <button
                type="button"
                onClick={() => setUseGstInc(false)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${!useGstInc
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
                title="Show all revenue, commissions, and margins excluding Australian GST"
              >
                <Percent className="w-3.5 h-3.5 text-slate-500" />
                <span>Ex GST</span>
              </button>
              <button
                type="button"
                onClick={() => setUseGstInc(true)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${useGstInc
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
                title="Show all revenue, commissions, and billings including 10% Australian GST"
              >
                <Percent className="w-3.5 h-3.5" />
                <span>Inc GST</span>
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={!data || loading}
              className="bg-white text-slate-700 hover:bg-slate-50 border-slate-200 text-xs h-9 font-medium"
            >
              <Download className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
              {exportAccess.canExport || exportAccess.getApprovedGrant('Summary CSV')
                ? 'Export CSV'
                : 'Request CSV Export'}
            </Button>

            <Button
              variant="default"
              size="sm"
              onClick={handlePrint}
              disabled={!data || loading}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white font-medium h-9 shadow-xs"
            >
              <Printer className="w-4 h-4 mr-1.5" />
              Print / Save PDF
            </Button>

            <Button
              variant="outline"
              size="icon"
              onClick={() =>
                fetchReport({
                  forceRefresh: true,
                })
              }
              disabled={loading || isRefreshing}
              className="bg-white text-slate-600 hover:text-slate-900 border-slate-200 h-9 w-9"
              title="Refresh Data"
            >
              <RefreshCw className={`w-4 h-4 ${loading || isRefreshing ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        {/* Filter Bar Controls */}
        <div className="p-5 sm:p-6 bg-slate-50/40 space-y-5 no-print">
          <ExportRestrictedBanner {...exportAccess.bannerProps} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600 mr-1">
                <Filter className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>Quick Periods</span>
              </div>
              {/* 1-Click Finance Manager Period Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(() => {
                  const avail = data?.availableMonths || [];
                  const latestMonth = avail[0] || new Date().toISOString().slice(0, 7);
                  const prevMonth = avail[1] || avail[0] || '';
                  const last3Months = avail.slice(0, 3);
                  const isAllActive =
                    appliedFilters.periodMode === 'months' &&
                    appliedFilters.selectedMonths.length === 0;
                  const isLatestActive =
                    appliedFilters.periodMode === 'months' &&
                    appliedFilters.selectedMonths.length === 1 &&
                    appliedFilters.selectedMonths[0] === latestMonth;
                  const isPrevActive =
                    Boolean(prevMonth) &&
                    appliedFilters.periodMode === 'months' &&
                    appliedFilters.selectedMonths.length === 1 &&
                    appliedFilters.selectedMonths[0] === prevMonth;
                  const isLast3Active =
                    last3Months.length > 1 &&
                    appliedFilters.periodMode === 'months' &&
                    appliedFilters.selectedMonths.length === last3Months.length &&
                    last3Months.every((m) => appliedFilters.selectedMonths.includes(m));

                  const applyPreset = (months: string[]) => {
                    applyFilters((prev) => ({
                      ...prev,
                      periodMode: 'months',
                      selectedMonths: months,
                      startDate: '',
                      endDate: '',
                    }));
                  };

                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => applyPreset([])}
                        className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${isAllActive
                          ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                      >
                        All Billing Months
                      </button>
                      {latestMonth && (
                        <button
                          type="button"
                          onClick={() => applyPreset([latestMonth])}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${isLatestActive
                            ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                          {formatMonthLabel(latestMonth)}
                        </button>
                      )}
                      {prevMonth && prevMonth !== latestMonth && (
                        <button
                          type="button"
                          onClick={() => applyPreset([prevMonth])}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${isPrevActive
                            ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                          {formatMonthLabel(prevMonth)}
                        </button>
                      )}
                      {last3Months.length > 1 && (
                        <button
                          type="button"
                          onClick={() => applyPreset(last3Months)}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${isLast3Active
                            ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                          Last {last3Months.length} Months
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            <ApplyFiltersButton
              onApply={() => applyFilters()}
              onReset={() => resetFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={loading}
              showPendingHint
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            {/* Billing Period: Multi-Select Months or Custom Date Range */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  {draftFilters.periodMode === 'custom' ? 'Custom Date Range' : 'Billing Month(s)'}
                </label>
                <div className="inline-flex items-center rounded-md bg-slate-100 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => updateDraftFilter('periodMode', 'months')}
                    className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${draftFilters.periodMode === 'months'
                      ? 'bg-white text-[#095c7b] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Months
                  </button>
                  <button
                    type="button"
                    onClick={() => updateDraftFilter('periodMode', 'custom')}
                    className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${draftFilters.periodMode === 'custom'
                      ? 'bg-white text-[#095c7b] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Custom Dates
                  </button>
                </div>
              </div>

              {draftFilters.periodMode === 'months' ? (
                <CompactMultiSelect
                  label="Month"
                  placeholder="All Available Periods"
                  options={monthOptions}
                  selected={draftFilters.selectedMonths}
                  onChange={(vals) => updateDraftFilter('selectedMonths', vals)}
                  triggerClassName="w-full h-9 text-sm bg-white border-slate-200"
                  popoverWidth="w-64"
                  searchable={true}
                />
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  <Input
                    type="date"
                    aria-label="Start date"
                    value={draftFilters.startDate}
                    max={draftFilters.endDate || undefined}
                    onChange={(e) => updateDraftFilter('startDate', e.target.value)}
                    className="h-9 text-xs bg-white border-slate-200 px-2"
                  />
                  <Input
                    type="date"
                    aria-label="End date"
                    value={draftFilters.endDate}
                    min={draftFilters.startDate || undefined}
                    onChange={(e) => updateDraftFilter('endDate', e.target.value)}
                    className="h-9 text-xs bg-white border-slate-200 px-2"
                  />
                </div>
              )}
            </div>

            {!isFranchiseeView && (
              <>
                {/* State / Territory (Multi-Select) */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    State / Territory
                  </label>
                  <CompactMultiSelect
                    label="State"
                    placeholder="All States & Territories"
                    options={stateOptions}
                    selected={draftFilters.selectedStates}
                    onChange={(val) => updateDraftFilter('selectedStates', val)}
                    searchable={true}
                    className="w-full bg-white h-9"
                    popoverWidth="w-64"
                  />
                </div>

                {/* Franchisee (Alphabetical, Multi-Select, Searchable) */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                    <Store className="w-3.5 h-3.5 text-slate-400" />
                    Franchisee
                  </label>
                  <CompactMultiSelect
                    label="Franchisee"
                    placeholder="All Franchisees"
                    options={franchiseeOptions}
                    selected={draftFilters.selectedFranchisees}
                    onChange={(val) => updateDraftFilter('selectedFranchisees', val)}
                    searchable={true}
                    className="w-full bg-white h-9"
                    popoverWidth="w-80"
                  />
                </div>
              </>
            )}

            {/* Invoice Type (Multi-Select, Searchable) */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-slate-400" />
                Invoice Type
              </label>
              <CompactMultiSelect
                label="Invoice Type"
                placeholder="All Invoice Types"
                options={invoiceTypeOptions}
                selected={draftFilters.selectedInvoiceTypes}
                onChange={(vals) => updateDraftFilter('selectedInvoiceTypes', vals)}
                searchable={true}
                className="w-full bg-white h-9"
                popoverWidth="w-72"
              />
            </div>

            {/* Payment Status (Multi-Select, Searchable) */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                Payment Status
              </label>
              <CompactMultiSelect
                label="Status"
                placeholder="All Statuses"
                options={[
                  { value: 'paid', label: 'Paid (Cash Collected)' },
                  { value: 'awaiting', label: 'Awaiting Payment (Open)' },
                ]}
                selected={draftFilters.selectedStatuses}
                onChange={(vals) => updateDraftFilter('selectedStatuses', vals)}
                searchable={true}
                className="w-full bg-white h-9"
                popoverWidth="w-64"
              />
            </div>

            {/* Partner Program / Customer Channel (Multi-Select, Searchable) */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                Partner Program
              </label>
              <CompactMultiSelect
                label="Channel"
                placeholder="All Channels (Default)"
                options={[
                  { value: 'Secure Cash', label: 'Secure Cash' },
                  { value: 'NeoPost', label: 'NeoPost' },
                  { value: 'Iron Mountain', label: 'Iron Mountain' },
                  { value: 'Dashback', label: 'Dashback' },
                  { value: 'Standard (BAU)', label: 'Standard / Direct (BAU)' },
                ]}
                selected={draftFilters.selectedPartnerChannels}
                onChange={(vals) => updateDraftFilter('selectedPartnerChannels', vals)}
                searchable={true}
                className="w-full bg-white h-9"
                popoverWidth="w-64"
              />
            </div>

            {/* Variance Comparison Baseline */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-slate-400" />
                Comparison Baseline
              </label>
              <SearchableSelect
                value={draftFilters.comparisonMode}
                onValueChange={(val: any) => updateDraftFilter('comparisonMode', val)}
                placeholder="Baseline"
                searchPlaceholder="Search baseline..."
                sortAlphabetically={false}
                triggerClassName="bg-white border-slate-200 h-9 text-sm font-semibold text-slate-900"
              >
                <SearchableSelectItem value="mom">Prior Month (MoM)</SearchableSelectItem>
                <SearchableSelectItem value="qoq">Prior Quarter (QoQ)</SearchableSelectItem>
                <SearchableSelectItem value="yoy">Prior Year (YoY)</SearchableSelectItem>
                <SearchableSelectItem value="none">No Comparison</SearchableSelectItem>
              </SearchableSelect>
            </div>

            {/* Service Fuel Surcharge Mode Filter */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <Fuel className="w-3.5 h-3.5 text-amber-500" />
                Fuel Surcharge
              </label>
              <SearchableSelect
                value={draftFilters.fuelSurchargeMode}
                onValueChange={(val: any) => updateDraftFilter('fuelSurchargeMode', val)}
                placeholder="Fuel Mode"
                searchPlaceholder="Search fuel mode..."
                sortAlphabetically={false}
                triggerClassName={`bg-white border-slate-200 h-9 text-xs font-medium ${draftFilters.fuelSurchargeMode === 'without_fuel' ? 'border-amber-300 text-amber-800' : 'text-slate-800'}`}
              >
                <SearchableSelectItem value="with_fuel">With Fuel Surcharge (Total)</SearchableSelectItem>
                <SearchableSelectItem value="without_fuel">Without Fuel (Base Only)</SearchableSelectItem>
              </SearchableSelect>
            </div>

            {/* Company Name Filter (Multi-Select, Searchable) */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                Company Name
              </label>
              <CompactMultiSelect
                label="Company"
                placeholder="All Companies"
                options={availableCustomerCompanies.map((comp) => ({
                  value: comp.id,
                  label: comp.name,
                }))}
                selected={draftFilters.selectedCustomers}
                onChange={(vals) => {
                  updateDraftFilter('selectedCustomers', vals);
                  const names = vals.map(
                    (id) => availableCustomerCompanies.find((c) => c.id === id)?.name || id
                  );
                  updateDraftFilter('selectedCustomerNames', names);
                }}
                searchable={true}
                className="w-full bg-white h-9"
                popoverWidth="w-80"
              />
            </div>

            {/* Company Status Filter (Multi-Select, Searchable) */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-slate-400" />
                Company Status
              </label>
              <CompactMultiSelect
                label="Company Status"
                placeholder="All Statuses"
                options={[
                  ...availableCustomerStatuses.statuses.map((st) => ({
                    value: st,
                    label: st,
                  })),
                  ...(availableCustomerStatuses.hasUnknown
                    ? [{ value: '__unknown__', label: 'No Status' }]
                    : []),
                ]}
                selected={draftFilters.selectedCompanyStatuses}
                onChange={(vals) => updateDraftFilter('selectedCompanyStatuses', vals)}
                searchable={true}
                className="w-full bg-white h-9"
                popoverWidth="w-64"
              />
            </div>

            {/* Scheduled Cancellation Filter (Multi-Select, Searchable) */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                Scheduled Cancellation
              </label>
              <CompactMultiSelect
                label="Cancellation"
                placeholder="All Cancellations"
                options={[
                  { value: 'scheduled', label: 'Scheduled Cancellation (Yes)' },
                  { value: 'none', label: 'No Cancellation (No)' },
                ]}
                selected={draftFilters.selectedScheduledCancellations}
                onChange={(vals) => updateDraftFilter('selectedScheduledCancellations', vals)}
                searchable={true}
                className="w-full bg-white h-9"
                popoverWidth="w-64"
              />
            </div>
          </div>

          {/* Active Customer Filter Scope Banner */}
          {appliedFilters.selectedCustomers.length > 0 && (
            <div className="flex items-center justify-between gap-2 p-2.5 px-3 bg-blue-50/80 border border-blue-200/90 rounded-lg text-xs text-blue-900 font-medium">
              <div className="flex items-center gap-2">
                <Filter className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>
                  Scoped to Customer{appliedFilters.selectedCustomers.length > 1 ? 's' : ''}:{' '}
                  <strong className="text-slate-900 font-bold">
                    {(appliedFilters.selectedCustomerNames.length > 0
                      ? appliedFilters.selectedCustomerNames
                      : appliedFilters.selectedCustomers
                    ).join(', ')}
                  </strong>
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  applyFilters((prev) => ({
                    ...prev,
                    selectedCustomers: [],
                    selectedCustomerNames: [],
                  }));
                }}
                className="h-6 px-2 text-blue-700 hover:text-red-700 hover:bg-red-50 text-[11px] font-semibold"
              >
                <X className="w-3.5 h-3.5 mr-1" />
                Clear Customer Scope
              </Button>
            </div>
          )}
        </div>
      </div>

      {loading && !data ? (
        <UnifiedLoaderCard
          mode="inline"
          minHeight="min-h-[45vh]"
          message="Compiling financial performance data..."
        />
      ) : data ? (
        <>
          {/* Executive KPI Summary Cards */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 ${isFranchiseeView ? 'xl:grid-cols-4' : 'xl:grid-cols-5'}`}>
            {/* KPI 1: Net Revenue (P&L Reconciled) */}
            {(() => {
              const pnl = data.pnlSummary;
              const headlineRev = pnl
                ? (useGstInc ? pnl.totalIncGst : pnl.subtotalExGst)
                : (useGstInc ? data.kpis.totalInvoicedIncGst : data.kpis.totalInvoicedExGst);
              const grossVal = pnl
                ? (useGstInc ? pnl.grossTotalIncGst : pnl.grossSubtotalExGst)
                : (useGstInc ? data.kpis.totalInvoicedIncGst + (data.kpis.totalCreditMemosIncGst || 0) : (data.kpis.grossInvoicedExGst ?? data.kpis.totalInvoicedExGst));
              const cmVal = pnl
                ? (useGstInc ? pnl.creditMemosIncGst : pnl.creditMemosExGst)
                : (useGstInc ? (data.kpis.totalCreditMemosIncGst || 0) : (data.kpis.totalCreditMemosExGst || 0));
              const jnlVal = !isFranchiseeView && pnl ? (pnl.journalsNetExGst ?? 0) : 0;
              const jnlCnt = !isFranchiseeView && pnl ? (pnl.journalsCount ?? 0) : 0;
              const fmtAud = (n: number) => n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

              return (
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                  <CardHeader className="pb-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        {!isFranchiseeView && pnl ? 'Net P&L Revenue' : 'Net Invoiced Revenue'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {data.periodComparison && (
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-bold px-2 py-0.5 flex items-center gap-0.5 ${data.periodComparison.revenueExGst.favorable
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
                        <span className="p-1.5 rounded-lg bg-slate-100 text-[#095c7b]">
                          <DollarSign className="w-4 h-4" />
                        </span>
                      </div>
                    </div>
                    <CardTitle className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums pt-1">
                      <AnimatedMetric value={`$${fmtAud(headlineRev)}`} />
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500 font-medium">
                      {useGstInc ? 'Inc GST' : 'Ex GST'} • {data.kpis.totalInvoicesCount.toLocaleString()} invoices
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-2.5 pb-3 text-[11px] text-slate-600 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                      <span>Gross <strong className="text-slate-800">${fmtAud(grossVal)}</strong></span>
                      {cmVal > 0 && (
                        <span className="text-rose-700">− Credits <strong>${fmtAud(cmVal)}</strong></span>
                      )}
                      {jnlCnt > 0 && jnlVal !== 0 && (
                        <span className={jnlVal >= 0 ? 'text-amber-800' : 'text-rose-700'}>
                          {jnlVal >= 0 ? '+' : '−'} Journals <strong>${fmtAud(Math.abs(jnlVal))}</strong>
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* KPI 2: Franchisee Operator Commissions */}
            <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Franchisee Commissions
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {data.periodComparison && (
                      <Badge
                        variant="outline"
                        className="text-[10px] font-bold px-2 py-0.5 flex items-center gap-0.5 bg-slate-50 text-slate-700 border-slate-200"
                      >
                        {data.periodComparison.commissionsExGst.delta >= 0 ? '+' : ''}
                        {data.periodComparison.commissionsExGst.percentDelta}% {data.periodComparison.mode.toUpperCase()}
                      </Badge>
                    )}
                    <span className="p-1.5 rounded-lg bg-amber-50 text-amber-700">
                      <Store className="w-4 h-4" />
                    </span>
                  </div>
                </div>
                <CardTitle className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums pt-1">
                  <AnimatedMetric value={`$${(useGstInc ? data.kpis.totalCommissionIncGst : data.kpis.totalCommissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 font-medium">
                  {useGstInc ? 'Inc GST' : 'Ex GST'} • Network partner payout
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-2.5 pb-3 text-[11px] text-slate-600 border-t border-slate-100 flex items-center justify-between gap-2 tabular-nums">
                <span>
                  Share:{' '}
                  <strong className="text-amber-800">
                    {data.kpis.totalInvoicedExGst > 0
                      ? `${((data.kpis.totalCommissionExGst / data.kpis.totalInvoicedExGst) * 100).toFixed(1)}%`
                      : '0%'}
                  </strong>
                </span>
                {Number(useGstInc ? data.kpis.totalBillCreditsIncGst || 0 : data.kpis.totalBillCreditsExGst || 0) > 0 && (
                  <span className="text-rose-700">
                    −${Number(useGstInc ? data.kpis.totalBillCreditsIncGst || 0 : data.kpis.totalBillCreditsExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} credits
                  </span>
                )}
              </CardContent>
            </Card>

            {/* KPI 3: Franchisor Retained Revenue (Margin) */}
            {!isFranchiseeView && (
              <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                <CardHeader className="pb-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Net Retained Margin
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {data.periodComparison && (
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-bold px-2 py-0.5 flex items-center gap-0.5 ${data.periodComparison.retainedMarginExGst.favorable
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
                      <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                        <TrendingUp className="w-4 h-4" />
                      </span>
                    </div>
                  </div>
                  <CardTitle className="text-2xl sm:text-3xl font-extrabold text-emerald-700 tracking-tight tabular-nums pt-1">
                    <AnimatedMetric value={`$${(useGstInc ? Math.round(data.kpis.franchisorRetainedExGst * 1.1 * 100) / 100 : data.kpis.franchisorRetainedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 font-medium">
                    {useGstInc ? 'Inc GST' : 'Ex GST'} • Franchisor retained profit
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-2.5 pb-3 text-[11px] text-slate-600 border-t border-slate-100 flex items-center justify-between gap-2 tabular-nums">
                  <span className="flex items-center gap-1.5">
                    Rate:
                    <Badge className="bg-[#095c7b] text-white hover:bg-[#07475f] text-[10px] px-1.5 py-0 tabular-nums">
                      {data.kpis.franchisorEffectiveMarginPercent}%
                    </Badge>
                  </span>
                  {data.periodComparison && (
                    <span className={`font-semibold ${data.periodComparison.effectiveMarginPercent.favorable ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {data.periodComparison.effectiveMarginPercent.deltaBps >= 0 ? '+' : ''}{data.periodComparison.effectiveMarginPercent.deltaBps} bps
                    </span>
                  )}
                </CardContent>
              </Card>
            )}

            {/* KPI 4: Working-Day Revenue Pacing */}
            <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Daily Working Run-Rate
                  </span>
                  <span className="p-1.5 rounded-lg bg-blue-50 text-[#095c7b]">
                    <Activity className="w-4 h-4" />
                  </span>
                </div>
                <CardTitle className="text-2xl sm:text-3xl font-extrabold text-[#095c7b] tracking-tight tabular-nums pt-1">
                  <AnimatedMetric value={`$${(useGstInc ? data.dailyRevenueSummary?.averageDailyRevenueIncGst : data.dailyRevenueSummary?.averageDailyRevenueExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 font-medium">
                  {data.dailyRevenueSummary?.totalWorkingDays || 22} business working days
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-2.5 pb-3 text-[11px] text-slate-600 border-t border-slate-100 flex items-center justify-between gap-2 tabular-nums">
                <span>Retained / Day:</span>
                <strong className="text-emerald-700">
                  ${(data.dailyRevenueSummary?.averageDailyRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
              </CardContent>
            </Card>

            {/* KPI 5: Debtor Days */}
            <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
              <CardHeader className="pb-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Debtor Days
                  </span>
                  <span className="p-1.5 rounded-lg bg-amber-50 text-amber-700">
                    <Clock className="w-4 h-4" />
                  </span>
                </div>
                <CardTitle
                  className={`text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums pt-1 ${data.kpis.debtorDays == null
                    ? 'text-slate-400'
                    : data.kpis.debtorDays > 60
                      ? 'text-rose-700'
                      : data.kpis.debtorDays > 30
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                >
                  {data.kpis.debtorDays != null ? <><AnimatedMetric value={data.kpis.debtorDays.toFixed(1)} /> days</> : '—'}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 font-medium">
                  Outstanding / 12m Revenue × 365
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-2.5 pb-3 text-[11px] text-slate-600 border-t border-slate-100 flex items-center justify-between gap-2 tabular-nums">
                <span>Outstanding:</span>
                <strong className="text-slate-900">
                  ${(data.kpis.outstandingDebtIncGst ?? 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
              </CardContent>
            </Card>
          </div>

          {/* Collapsible Monthly Highlights & Briefing Notes */}
          {data.executiveCommentary && data.executiveCommentary.length > 0 && (
            <Card className="bg-white border-slate-200/80 shadow-sm rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setHighlightsExpanded((prev) => !prev)}
                className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50/70 transition-colors"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                  Monthly Performance Highlights
                  <span className="text-xs font-normal text-slate-500">
                    • {data.executiveCommentary.length} insights for {formatMonthLabel(data.selectedMonth)}
                  </span>
                </span>
                <span className="flex items-center gap-1 text-xs font-semibold text-[#095c7b] shrink-0">
                  {highlightsExpanded ? 'Hide' : 'Show'}
                  <ChevronDown className={`w-4 h-4 transition-transform ${highlightsExpanded ? 'rotate-180' : ''}`} />
                </span>
              </button>
              {highlightsExpanded && (
                <CardContent className="px-5 pb-5 pt-3 border-t border-slate-100">
                  <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5 text-sm text-slate-700 leading-relaxed">
                    {data.executiveCommentary.map((note, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#095c7b] mt-2 flex-shrink-0" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              )}
            </Card>
          )}

          {/* Analytical Tabs Container */}
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
            <div className="bg-white border border-slate-200/80 p-1.5 rounded-2xl shadow-sm no-print flex flex-wrap items-center justify-between gap-2">
              <TabsList className="bg-transparent p-0 h-auto flex flex-wrap items-center justify-start gap-1">
                <TabsTrigger
                  value="executive"
                  className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-semibold text-xs sm:text-sm py-2 px-3.5 rounded-xl whitespace-nowrap shrink-0 transition-colors"
                >
                  <BarChart3 className="w-3.5 h-3.5 mr-1.5" />
                  Overview
                </TabsTrigger>
                {!isFranchiseeView && (
                  <TabsTrigger value="franchisee" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3 rounded-xl whitespace-nowrap shrink-0 transition-colors">
                    <Store className="w-3.5 h-3.5 mr-1.5" />
                    Franchisees ({data.byFranchisee.length})
                  </TabsTrigger>
                )}
                <TabsTrigger value="daily" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3 rounded-xl whitespace-nowrap shrink-0 transition-colors">
                  <CalendarDays className="w-3.5 h-3.5 mr-1.5" />
                  Daily Run-Rate
                </TabsTrigger>
                <TabsTrigger value="customer" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3 rounded-xl whitespace-nowrap shrink-0 transition-colors">
                  <Users className="w-3.5 h-3.5 mr-1.5" />
                  Customers ({data.byCustomer.length})
                </TabsTrigger>
                <TabsTrigger value="invoices" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3 rounded-xl whitespace-nowrap shrink-0 transition-colors">
                  <FileText className="w-3.5 h-3.5 mr-1.5" />
                  P&amp;L Ledger ({activeTab === 'invoices' && remoteInvoicesTotal > 0 ? remoteInvoicesTotal : data.kpis.totalInvoicesCount})
                </TabsTrigger>
                <TabsTrigger value="variance" className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white font-medium text-xs sm:text-sm py-2 px-3 rounded-xl whitespace-nowrap shrink-0 transition-colors">
                  <TrendingUp className="w-3.5 h-3.5 mr-1.5" />
                  Variance ({data.periodComparison?.mode.toUpperCase() || 'MOM'})
                </TabsTrigger>
              </TabsList>

              {/* Secondary Analytical Views Selector */}
              <div className="flex items-center pr-1">
                <Select
                  value={
                    ['state', 'service', 'invoiceType', 'partnerPrograms', 'trends'].includes(activeTab)
                      ? activeTab
                      : ''
                  }
                  onValueChange={(val) => {
                    if (val) setActiveTab(val);
                  }}
                >
                  <SelectTrigger
                    className={`h-9 text-xs sm:text-sm rounded-xl border px-3 font-medium transition-colors ${['state', 'service', 'invoiceType', 'partnerPrograms', 'trends'].includes(activeTab)
                      ? 'bg-[#095c7b] text-white border-[#095c7b]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                  >
                    <SelectValue placeholder="More Views…" />
                  </SelectTrigger>
                  <SelectContent align="end" className="bg-white">
                    {!isFranchiseeView && (
                      <SelectItem value="state">
                        By State / Territory ({data.byState.length})
                      </SelectItem>
                    )}
                    <SelectItem value="service">
                      By Service Line Item ({data.byService.length})
                    </SelectItem>
                    <SelectItem value="invoiceType">
                      By Invoice Type ({data.byInvoiceType.length})
                    </SelectItem>
                    <SelectItem value="partnerPrograms">
                      Partner Programs ({data.byPartnerChannel?.length || 5})
                    </SelectItem>
                    <SelectItem value="trends">
                      MoM Trends (12 Mo)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* TAB: Financial Overview */}
            <TabsContent value="executive" className="space-y-6">
              {/* Executive Operational Cockpit: Network Unit Economics & Working-Day Pacing */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* 1. Unit Economics & Distribution Split */}
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                  <CardHeader className="p-5 pb-3 border-b border-slate-100 bg-slate-50/40">
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                          <Scale className="w-4 h-4 text-[#095c7b]" />
                          Network Economics &amp; Distribution Split
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          Reconciliation of gross customer billing between operator earnings and franchisor retained margin.
                        </CardDescription>
                      </div>
                      <Badge variant="outline" className="font-semibold text-xs border-slate-200 bg-white">
                        {useGstInc ? 'Inc GST' : 'Ex GST'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 space-y-4">
                    {/* Visual Segmented Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                        <span className="flex items-center gap-1.5 text-amber-800">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                          Franchisee Commissions ({data.kpis.totalInvoicedExGst > 0 ? ((data.kpis.totalCommissionExGst / data.kpis.totalInvoicedExGst) * 100).toFixed(1) : 0}%)
                        </span>
                        {!isFranchiseeView && (
                          <span className="flex items-center gap-1.5 text-emerald-800">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
                            MailPlus Retained ({data.kpis.franchisorEffectiveMarginPercent}%)
                          </span>
                        )}
                      </div>
                      <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden flex shadow-inner">
                        <div
                          className="bg-amber-500 h-full transition-[width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                          style={{
                            width: `${data.kpis.totalInvoicedExGst > 0 ? Math.min(100, (data.kpis.totalCommissionExGst / data.kpis.totalInvoicedExGst) * 100) : 0}%`,
                          }}
                          title={`Franchisee Commissions: $${data.kpis.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}`}
                        />
                        {!isFranchiseeView && (
                          <div
                            className="bg-emerald-600 h-full transition-[width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                            style={{
                              width: `${Math.min(100, data.kpis.franchisorEffectiveMarginPercent)}%`,
                            }}
                            title={`Retained Margin: $${data.kpis.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })}`}
                          />
                        )}
                      </div>
                    </div>

                    {/* Numeric Grid */}
                    <div className={`grid gap-3 pt-2 ${isFranchiseeView ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                          Gross Billed
                        </span>
                        <span className="text-lg font-extrabold text-slate-900 tracking-tight tabular-nums block">
                          ${(useGstInc ? data.kpis.totalInvoicedIncGst : data.kpis.totalInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                        </span>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {data.kpis.totalInvoicesCount} invoices
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-100 space-y-1">
                        <span className="text-[11px] font-semibold text-amber-800 uppercase tracking-wider block">
                          Franchisee Commissions
                        </span>
                        <span className="text-lg font-extrabold text-amber-900 tracking-tight tabular-nums block">
                          ${(useGstInc ? data.kpis.totalCommissionIncGst : data.kpis.totalCommissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                        </span>
                        <span className="text-[11px] text-amber-700 block truncate">
                          {data.byFranchisee.length} active routes
                        </span>
                      </div>
                      {!isFranchiseeView && (
                        <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-1">
                          <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider block">
                            Net Retained
                          </span>
                          <span className="text-lg font-extrabold text-emerald-900 tracking-tight tabular-nums block">
                            ${(useGstInc ? Math.round(data.kpis.franchisorRetainedExGst * 1.1) : data.kpis.franchisorRetainedExGst).toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                          </span>
                          <span className="text-[11px] text-emerald-700 font-semibold block truncate">
                            {data.kpis.franchisorEffectiveMarginPercent}% margin
                          </span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* 2. Working-Day Velocity & Calendar Pacing */}
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                  <CardHeader className="p-5 pb-3 border-b border-slate-100 bg-slate-50/40">
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                          <Activity className="w-4 h-4 text-[#095c7b]" />
                          Operational Velocity &amp; Working-Day Cadence
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          True daily revenue run-rates divided across valid business working days, excluding state public holidays.
                        </CardDescription>
                      </div>
                      <Badge className="bg-[#095c7b] text-white text-xs font-semibold">
                        {data.dailyRevenueSummary?.totalWorkingDays || 22} Work Days
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 space-y-4">
                    {/* Working-day velocity metrics */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-100 space-y-1">
                        <span className="text-[11px] font-semibold text-[#095c7b] uppercase tracking-wider block">
                          Daily Revenue Run-Rate
                        </span>
                        <span className="text-2xl font-black text-[#095c7b] tracking-tight tabular-nums block">
                          ${(useGstInc ? data.dailyRevenueSummary?.averageDailyRevenueIncGst : data.dailyRevenueSummary?.averageDailyRevenueExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        <span className="text-[11px] text-slate-600 block">
                          per business working day
                        </span>
                      </div>

                      <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-100 space-y-1">
                        <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider block">
                          Daily Net Retained
                        </span>
                        <span className="text-2xl font-black text-emerald-700 tracking-tight tabular-nums block">
                          ${(data.dailyRevenueSummary?.averageDailyRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        <span className="text-[11px] text-slate-600 block">
                          per business working day
                        </span>
                      </div>
                    </div>

                    {/* Operational calendar context pills */}
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs text-slate-700 flex-wrap gap-2">
                      <div className="flex items-center gap-1.5">
                        <CalendarDays className="w-4 h-4 text-slate-400" />
                        <span>
                          <strong>{data.dailyRevenueSummary?.totalWorkingDays || 22}</strong> working days in {formatMonthLabel(data.selectedMonth)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        <span>
                          <strong>{data.dailyRevenueSummary?.stateWorkingDays?.reduce((acc, s) => acc + s.publicHolidaysCount, 0) || 0}</strong> state holidays observed
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-slate-400" />
                        <span>
                          <strong>{data.customerPortfolio?.totalCustomersCount || 0}</strong> active billing accounts
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Primary Graphs Row: Margin Economics + Partner Diversification */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Graph 1: Margin Economics & Waterfall (7 cols) */}
                <Card className="lg:col-span-7 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                          <BarChart3 className="w-4 h-4 text-[#095c7b]" />
                          {isFranchiseeView ? 'Revenue & Franchisee Commissions' : 'Revenue, Commissions & Net Profit'}
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          {isFranchiseeView
                            ? 'Monthly customer billing compared to your franchisee commissions.'
                            : 'Monthly customer billing compared to franchisee commissions and what MailPlus retains.'}
                        </CardDescription>
                      </div>
                      <Badge className="bg-slate-100 text-slate-800 text-[11px] font-semibold border-slate-200 self-start sm:self-auto">
                        Last 12 Months
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 sm:p-6">
                    <div className="h-96 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={monthlyTrendsChartData.slice(-12)}
                          margin={{ top: 15, right: 20, left: 10, bottom: 20 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <YAxis
                            yAxisId="left"
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                            tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                          />
                          {!isFranchiseeView && (
                            <YAxis
                              yAxisId="right"
                              orientation="right"
                              domain={[0, 100]}
                              tick={{ fill: '#64748b', fontSize: 11 }}
                              tickLine={false}
                              axisLine={{ stroke: '#e2e8f0' }}
                              tickFormatter={(v) => `${v}%`}
                            />
                          )}
                          <Tooltip content={renderFinancialTooltip} />
                          <Legend
                            verticalAlign="top"
                            align="right"
                            wrapperStyle={{ paddingBottom: '12px', fontSize: '11px' }}
                          />
                          <Bar
                            yAxisId="left"
                            dataKey="invoicedExGst"
                            fill="#095c7b"
                            name="Gross Invoiced"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={36}
                          />
                          {!isFranchiseeView && (
                            <Bar
                              yAxisId="left"
                              dataKey="retainedExGst"
                              fill="#10b981"
                              name="Net Retained Profit"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={36}
                            />
                          )}
                          <Bar
                            yAxisId="left"
                            dataKey="commissionExGst"
                            fill={isFranchiseeView ? '#10b981' : '#cbd5e1'}
                            name="Franchisee Commissions"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={36}
                          />
                          {!isFranchiseeView && (
                            <Line
                              yAxisId="right"
                              type="monotone"
                              dataKey="marginPercent"
                              stroke="#f59e0b"
                              strokeWidth={3}
                              name="Retained Margin %"
                              dot={{ fill: '#f59e0b', strokeWidth: 2, r: 4 }}
                            />
                          )}
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>

                    {/* Chart Insight Footer */}
                    <div className={`grid gap-3 pt-3 mt-2 border-t border-slate-100 text-center text-xs ${isFranchiseeView ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      <div className="p-2 rounded-lg bg-blue-50/60">
                        <span className="text-[10px] uppercase font-bold text-blue-800 tracking-wider">Total Invoiced</span>
                        <p className="text-sm font-black text-slate-900 mt-0.5">
                          ${data.kpis.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      {isFranchiseeView ? (
                        <div className="p-2 rounded-lg bg-emerald-50/60">
                          <span className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">Franchisee Commissions</span>
                          <p className="text-sm font-black text-emerald-700 mt-0.5">
                            ${data.kpis.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="p-2 rounded-lg bg-emerald-50/60">
                            <span className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">Net Retained Profit</span>
                            <p className="text-sm font-black text-emerald-700 mt-0.5">
                              ${data.kpis.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                          </div>
                          <div className="p-2 rounded-lg bg-amber-50/60">
                            <span className="text-[10px] uppercase font-bold text-amber-800 tracking-wider">Retained Margin</span>
                            <p className="text-sm font-black text-amber-900 mt-0.5">
                              {data.kpis.franchisorEffectiveMarginPercent}%
                            </p>
                          </div>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Graph 2: Partner Channel Breakdown Donut (5 cols) */}
                <Card className="lg:col-span-5 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100">
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      Partner &amp; Channel Breakdown
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Revenue distribution across core runs, partner programs, and special services.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-5">
                    <div className="relative h-64 w-full flex items-center justify-center">
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={partnerChannelChartData}
                            cx="50%"
                            cy="50%"
                            innerRadius={65}
                            outerRadius={95}
                            paddingAngle={4}
                            dataKey="value"
                            nameKey="name"
                          >
                            {partnerChannelChartData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                            ))}
                          </Pie>
                          <Tooltip content={renderFinancialTooltip} />
                        </RechartsPieChart>
                      </ResponsiveContainer>

                      {/* Donut Center Display */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                          Total Invoiced
                        </span>
                        <span className="text-lg font-black text-slate-900">
                          ${data.kpis.totalInvoicedExGst >= 1000
                            ? `${(data.kpis.totalInvoicedExGst / 1000).toFixed(1)}k`
                            : data.kpis.totalInvoicedExGst.toFixed(0)}
                        </span>
                        <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.5 rounded-full mt-0.5">
                          Ex GST
                        </span>
                      </div>
                    </div>

                    {/* Partner Channel Detailed Legend List */}
                    <div className="space-y-2 pt-3 border-t border-slate-100 text-xs">
                      {partnerChannelChartData.map((p) => (
                        <div key={p.name} className="flex items-center justify-between text-slate-700">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                            <span className="font-medium text-slate-800">{p.name}</span>
                          </div>
                          <div className="flex items-center gap-3 text-right">
                            <span className="text-slate-500 text-[11px]">{p.invoicesCount} inv</span>
                            <span className="font-bold text-slate-900 w-20">
                              ${p.value.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                            <Badge className="bg-slate-100 text-slate-800 text-[10px] w-12 justify-center font-bold">
                              {p.share}%
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Secondary Graphs Row: Trajectory + Geographic Exposure */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Graph 3: 12-Month Performance Trajectory (6 cols) */}
                <Card className="lg:col-span-6 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100">
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#095c7b]" />
                      {isFranchiseeView ? '12-Month Revenue & Franchisee Commissions' : '12-Month Revenue & Retained Margin'}
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      {isFranchiseeView
                        ? 'Monthly customer billing and franchisee commissions over the past year.'
                        : 'Monthly customer billing and net retained profit over the past year.'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-5">
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={monthlyTrendsChartData}
                          margin={{ top: 10, right: 20, left: 10, bottom: 20 }}
                        >
                          <defs>
                            <linearGradient id="execInvoicedGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#095c7b" stopOpacity={0.25} />
                              <stop offset="95%" stopColor="#095c7b" stopOpacity={0.0} />
                            </linearGradient>
                            <linearGradient id="execRetainedGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                              <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: '#64748b', fontSize: 10 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <YAxis
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                            tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                          />
                          <Tooltip content={renderFinancialTooltip} />
                          <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: '12px', fontSize: '11px' }} />
                          <Area
                            type="monotone"
                            dataKey="invoicedExGst"
                            stroke="#095c7b"
                            strokeWidth={2.5}
                            fill="url(#execInvoicedGrad)"
                            name="Gross Invoiced"
                          />
                          <Area
                            type="monotone"
                            dataKey={isFranchiseeView ? 'commissionExGst' : 'retainedExGst'}
                            stroke="#10b981"
                            strokeWidth={2.5}
                            fill="url(#execRetainedGrad)"
                            name={isFranchiseeView ? 'Franchisee Commissions' : 'Net Retained Profit'}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>

                {/* Graph 4: Geographic Regional Spread (6 cols) */}
                <Card className="lg:col-span-6 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100">
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-emerald-600" />
                      Revenue by State &amp; Territory
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      {isFranchiseeView
                        ? 'State-by-state billing volume and franchisee commissions.'
                        : 'State-by-state billing volume and retained profit across our national network.'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-5">
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={stateChartData}
                          layout="vertical"
                          margin={{ top: 10, right: 20, left: 30, bottom: 10 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                          <XAxis
                            type="number"
                            tick={{ fill: '#64748b', fontSize: 10 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                            tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                          />
                          <YAxis
                            type="category"
                            dataKey="state"
                            tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <Tooltip content={renderFinancialTooltip} />
                          <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: '12px', fontSize: '11px' }} />
                          <Bar
                            dataKey="invoicedExGst"
                            fill="#095c7b"
                            name="Gross Invoiced"
                            radius={[0, 4, 4, 0]}
                            maxBarSize={16}
                          />
                          <Bar
                            dataKey={isFranchiseeView ? 'commissionExGst' : 'retainedMargin'}
                            fill="#10b981"
                            name={isFranchiseeView ? 'Franchisee Commissions' : 'Net Retained Profit'}
                            radius={[0, 4, 4, 0]}
                            maxBarSize={16}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Row 3: Customer Distribution & Financial Takeaways */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Concentration Risk Meter (5 cols) */}
                <Card className="lg:col-span-5 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100">
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Scale className="w-4 h-4 text-amber-600" />
                      Customer Revenue Distribution
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      How revenue is distributed between top clients and the rest of our customer base.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-5 space-y-4">
                    {/* Visual Segmented Concentration Bar */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-slate-700">Customer Share Breakdown:</span>
                        <span className="text-[11px] text-slate-500 font-medium">100% Portfolio</span>
                      </div>
                      <div className="h-5 w-full bg-slate-100 rounded-lg overflow-hidden flex shadow-inner">
                        <div
                          className="bg-[#095c7b] h-full flex items-center justify-center text-[10px] text-white font-bold transition-all"
                          style={{ width: `${Math.min(100, data.customerPortfolio?.top10ConcentrationPercent || 0)}%` }}
                          title={`Top 10 Accounts: ${data.customerPortfolio?.top10ConcentrationPercent}%`}
                        >
                          {(data.customerPortfolio?.top10ConcentrationPercent || 0) > 12 &&
                            `Top 10: ${data.customerPortfolio?.top10ConcentrationPercent}%`}
                        </div>
                        <div
                          className="bg-[#10b981] h-full flex items-center justify-center text-[10px] text-white font-bold transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(
                                0,
                                (data.customerPortfolio?.top20ConcentrationPercent || 0) -
                                (data.customerPortfolio?.top10ConcentrationPercent || 0)
                              )
                            )}%`,
                          }}
                          title="Top 11-20 Accounts"
                        >
                          {(data.customerPortfolio?.top20ConcentrationPercent || 0) -
                            (data.customerPortfolio?.top10ConcentrationPercent || 0) >
                            12 &&
                            `Top 11-20: ${(
                              (data.customerPortfolio?.top20ConcentrationPercent || 0) -
                              (data.customerPortfolio?.top10ConcentrationPercent || 0)
                            ).toFixed(1)}%`}
                        </div>
                        <div
                          className="bg-slate-300 h-full flex items-center justify-center text-[10px] text-slate-700 font-bold transition-all"
                          style={{
                            width: `${Math.max(0, 100 - (data.customerPortfolio?.top20ConcentrationPercent || 0))}%`,
                          }}
                          title="Other Customers"
                        >
                          {100 - (data.customerPortfolio?.top20ConcentrationPercent || 0) > 15 &&
                            `Other: ${(100 - (data.customerPortfolio?.top20ConcentrationPercent || 0)).toFixed(1)}%`}
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#095c7b]" />
                          Top 10 ({data.customerPortfolio?.top10ConcentrationPercent}%)
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
                          Top 11-20 (
                          {(
                            (data.customerPortfolio?.top20ConcentrationPercent || 0) -
                            (data.customerPortfolio?.top10ConcentrationPercent || 0)
                          ).toFixed(1)}
                          %)
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                          Other Customers (
                          {(100 - (data.customerPortfolio?.top20ConcentrationPercent || 0)).toFixed(1)}%)
                        </span>
                      </div>
                    </div>

                    {/* Key Customer Indicators */}
                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Average Revenue / Customer</span>
                        <p className="text-base font-black text-slate-900 mt-0.5">
                          ${data.customerPortfolio?.averageSpendPerCustomerExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) || '0.00'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Median: ${data.customerPortfolio?.medianSpendPerCustomerExGst.toFixed(2)} ex GST
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Recurring Clients</span>
                        <p className="text-base font-black text-emerald-700 mt-0.5">
                          {data.customerPortfolio?.recurringPercentage || 0}%
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {data.customerPortfolio?.recurringCustomersCount || 0} regular repeat customers
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Financial Health & Key Takeaways (7 cols) */}
                <Card className="lg:col-span-7 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100 bg-slate-50/50">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        Financial Health &amp; Key Takeaways
                      </CardTitle>
                      <Badge className="bg-[#095c7b] text-white text-[10px] font-bold uppercase tracking-wider">
                        Business Highlights
                      </Badge>
                    </div>
                    <CardDescription className="text-xs text-slate-500">
                      Key observations on revenue consistency, variable cost protection, and customer diversification.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-5 space-y-3.5 text-xs text-slate-700">
                    {!isFranchiseeView && (
                      <div className="flex items-start gap-3 p-3 rounded-lg bg-emerald-50/60 border border-emerald-200/70">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                          <strong className="text-slate-900 block font-bold">1. Solid Retained Margin ({data.kpis.franchisorEffectiveMarginPercent}%)</strong>
                          <p className="text-slate-600 mt-0.5">
                            MailPlus retains ${data.kpis.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })} ex GST ({data.kpis.franchisorEffectiveMarginPercent}% of customer invoicing). This ensures strong, dependable cash flow to support our operations and ongoing growth.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="flex items-start gap-3 p-3 rounded-lg bg-blue-50/60 border border-blue-200/70">
                      <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                      <div>
                        <strong className="text-slate-900 block font-bold">{isFranchiseeView ? '1. Commission Earnings' : '2. Variable Commission Model Protects Cash Flow'}</strong>
                        <p className="text-slate-600 mt-0.5">
                          Franchisee commissions (${data.kpis.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })} ex GST) adjust directly with delivery volumes. Because commission earnings align naturally with invoiced work, cash flow stays resilient through any seasonal shifts.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 p-3 rounded-lg bg-purple-50/60 border border-purple-200/70">
                      <CheckCircle2 className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div>
                        <strong className="text-slate-900 block font-bold">{isFranchiseeView ? '2. Well-Balanced Customer & Channel Base' : '3. Well-Balanced Customer & Channel Base'}</strong>
                        <p className="text-slate-600 mt-0.5">
                          Revenue is spread across standard courier deliveries, national partner channels ({data.byPartnerChannel?.map(p => `${p.channel}: $${p.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`).join(' • ')}), and hundreds of regular businesses, keeping the company stable and resilient.
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* TAB 1: By Franchisee (Leaderboard) */}
            <TabsContent value="franchisee" className="space-y-4">
              {/* Top Franchisees Chart Visual */}
              {topFranchiseesChartData.length > 0 && (
                <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-4 border-b border-slate-100 pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-amber-500" />
                        Top Performing Franchisees (Revenue &amp; Retained Margin)
                      </CardTitle>
                      <Badge variant="outline" className="text-[10px] text-slate-500">
                        Top {topFranchiseesChartData.length} Locations
                      </Badge>
                    </div>
                    <CardDescription className="text-xs text-slate-500">
                      Comparing gross client invoicing with retained franchisor margin contribution by franchise unit.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4">
                    <div className="h-60 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={topFranchiseesChartData}
                          layout="vertical"
                          margin={{ top: 5, right: 20, left: 60, bottom: 5 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                          <XAxis
                            type="number"
                            tick={{ fill: '#64748b', fontSize: 10 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                            tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                          />
                          <YAxis
                            type="category"
                            dataKey="name"
                            tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <Tooltip content={renderFinancialTooltip} />
                          <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: '8px', fontSize: '11px' }} />
                          <Bar dataKey="invoicedExGst" fill="#095c7b" name="Gross Invoiced (Ex GST)" radius={[0, 4, 4, 0]} maxBarSize={16} />
                          <Bar dataKey="retainedMargin" fill="#10b981" name="Retained Margin" radius={[0, 4, 4, 0]} maxBarSize={16} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              )}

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
                          {(() => {
                            const onSort = makeSortHandler(franchiseeSortField, franchiseeSortAsc, setFranchiseeSortField, setFranchiseeSortAsc, ['franchiseeName', 'state']);
                            return (
                              <>
                                {renderGenericSortHead('Franchisee', 'franchiseeName', franchiseeSortField, franchiseeSortAsc, onSort, 'left')}
                                {renderGenericSortHead('State', 'state', franchiseeSortField, franchiseeSortAsc, onSort, 'left')}
                                {renderGenericSortHead('Invoices', 'invoicesCount', franchiseeSortField, franchiseeSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Unique Companies', 'uniqueCompaniesCount', franchiseeSortField, franchiseeSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Total Invoiced (Ex GST)', 'customerInvoicedExGst', franchiseeSortField, franchiseeSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Commission Bill (Ex GST)', 'commissionExGst', franchiseeSortField, franchiseeSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Retained Margin', 'franchisorRetainedExGst', franchiseeSortField, franchiseeSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Effective Margin', 'effectiveMarginPercent', franchiseeSortField, franchiseeSortAsc, onSort, 'right')}
                                {renderGenericSortHead('National Share', 'shareOfTotalPercent', franchiseeSortField, franchiseeSortAsc, onSort, 'right', 'w-28')}
                              </>
                            );
                          })()}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredFranchisees.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={10} className="text-center py-8 text-sm text-slate-500">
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
                              <TableCell className="text-right text-sm text-slate-600">
                                {f.uniqueCompaniesCount ?? 0}
                              </TableCell>
                              <TableCell className="text-right font-bold text-slate-900 text-sm">
                                ${(useGstInc ? f.customerInvoicedIncGst : f.customerInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                                ${(useGstInc ? f.commissionIncGst : f.commissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-medium text-[#095c7b] text-sm">
                                ${(useGstInc ? Math.round(f.franchisorRetainedExGst * 1.1 * 100) / 100 : f.franchisorRetainedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
                        {filteredFranchisees.length > 0 && (() => {
                          const totInv = filteredFranchisees.reduce((acc, f) => acc + f.invoicesCount, 0);
                          const totComp = filteredFranchisees.reduce((acc, f) => acc + (f.uniqueCompaniesCount ?? 0), 0);
                          const totInvoiced = filteredFranchisees.reduce(
                            (acc, f) => acc + (useGstInc ? f.customerInvoicedIncGst : f.customerInvoicedExGst),
                            0
                          );
                          const totComm = filteredFranchisees.reduce(
                            (acc, f) => acc + (useGstInc ? f.commissionIncGst : f.commissionExGst),
                            0
                          );
                          const totRetained = filteredFranchisees.reduce(
                            (acc, f) =>
                              acc + (useGstInc ? Math.round(f.franchisorRetainedExGst * 1.1 * 100) / 100 : f.franchisorRetainedExGst),
                            0
                          );
                          const totMargin = totInvoiced > 0 ? Math.round((totRetained / totInvoiced) * 1000) / 10 : 0;
                          const totShare = Math.round(filteredFranchisees.reduce((acc, f) => acc + f.shareOfTotalPercent, 0) * 10) / 10;
                          return (
                            <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                              <TableCell colSpan={3} className="text-right text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                                Total ({filteredFranchisees.length.toLocaleString()} Franchisee{filteredFranchisees.length === 1 ? '' : 's'})
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totInv.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totComp.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-900 tabular-nums py-3 px-3">
                                ${totInvoiced.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-emerald-700 tabular-nums py-3 px-3">
                                ${totComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-[#095c7b] tabular-nums py-3 px-3">
                                ${totRetained.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right py-3 px-3">
                                <Badge className="bg-slate-200 text-slate-900 text-[11px] font-bold border-slate-300">
                                  {totMargin}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                {totShare}%
                              </TableCell>
                            </TableRow>
                          );
                        })()}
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
                          {(() => {
                            const onSort = makeSortHandler(stateSortField, stateSortAsc, setStateSortField, setStateSortAsc, ['state']);
                            return (
                              <>
                                {renderGenericSortHead('State', 'state', stateSortField, stateSortAsc, onSort, 'left')}
                                {renderGenericSortHead('Invoices', 'invoicesCount', stateSortField, stateSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Unique Companies', 'uniqueCompaniesCount', stateSortField, stateSortAsc, onSort, 'right')}
                                {renderGenericSortHead(`Total Invoiced (${useGstInc ? 'Inc GST' : 'Ex GST'})`, 'customerInvoicedExGst', stateSortField, stateSortAsc, onSort, 'right')}
                                {renderGenericSortHead(`Commissions (${useGstInc ? 'Inc GST' : 'Ex GST'})`, 'commissionExGst', stateSortField, stateSortAsc, onSort, 'right')}
                                {renderGenericSortHead(`Retained Margin (${useGstInc ? 'Inc GST' : 'Ex GST'})`, 'franchisorRetainedExGst', stateSortField, stateSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Share %', 'shareOfTotalPercent', stateSortField, stateSortAsc, onSort, 'right')}
                              </>
                            );
                          })()}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sortedStates.map((s) => (
                          <TableRow key={s.state} className="hover:bg-slate-50/80">
                            <TableCell className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                              {s.state}
                            </TableCell>
                            <TableCell className="text-right text-sm text-slate-600">{s.invoicesCount}</TableCell>
                            <TableCell className="text-right text-sm text-slate-600">{s.uniqueCompaniesCount ?? 0}</TableCell>
                            <TableCell className="text-right font-bold text-slate-900 text-sm">
                              ${(useGstInc ? Math.round(s.customerInvoicedExGst * 1.1 * 100) / 100 : s.customerInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                              ${(useGstInc ? Math.round(s.commissionExGst * 1.1 * 100) / 100 : s.commissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-medium text-[#095c7b] text-sm">
                              ${(useGstInc ? Math.round(s.franchisorRetainedExGst * 1.1 * 100) / 100 : s.franchisorRetainedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right text-xs font-semibold text-slate-700">
                              {s.shareOfTotalPercent}%
                            </TableCell>
                          </TableRow>
                        ))}
                        {data.byState.length > 0 && (() => {
                          const totInv = data.byState.reduce((acc, s) => acc + s.invoicesCount, 0);
                          const totComp = data.byState.reduce((acc, s) => acc + (s.uniqueCompaniesCount ?? 0), 0);
                          const totInvoiced = data.byState.reduce(
                            (acc, s) => acc + (useGstInc ? Math.round(s.customerInvoicedExGst * 1.1 * 100) / 100 : s.customerInvoicedExGst),
                            0
                          );
                          const totComm = data.byState.reduce(
                            (acc, s) => acc + (useGstInc ? Math.round(s.commissionExGst * 1.1 * 100) / 100 : s.commissionExGst),
                            0
                          );
                          const totRetained = data.byState.reduce(
                            (acc, s) => acc + (useGstInc ? Math.round(s.franchisorRetainedExGst * 1.1 * 100) / 100 : s.franchisorRetainedExGst),
                            0
                          );
                          const totShare = Math.round(data.byState.reduce((acc, s) => acc + s.shareOfTotalPercent, 0) * 10) / 10;
                          return (
                            <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                              <TableCell className="text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                                Total ({data.byState.length} States)
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totInv.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totComp.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-900 tabular-nums py-3 px-3">
                                ${totInvoiced.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-emerald-700 tabular-nums py-3 px-3">
                                ${totComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-[#095c7b] tabular-nums py-3 px-3">
                                ${totRetained.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                {totShare}%
                              </TableCell>
                            </TableRow>
                          );
                        })()}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                {/* State Chart */}
                <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden flex flex-col">
                  <CardHeader className="p-5 pb-3 border-b border-slate-100">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-lg font-bold text-slate-900">
                          State Revenue Distribution
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500 mt-0.5">
                          Revenue share &amp; margin split by state ({useGstInc ? 'Inc GST' : 'Ex GST'}).
                        </CardDescription>
                      </div>
                      <Badge variant="outline" className="text-[11px] font-semibold border-slate-200 text-slate-700 bg-slate-50 shrink-0">
                        {data.byState.length} Regions
                      </Badge>
                    </div>
                  </CardHeader>

                  {data.byState.length > 0 && (() => {
                    const topState = data.byState[0];
                    const top3Share = Math.round(
                      data.byState.slice(0, 3).reduce((acc, s) => acc + s.shareOfTotalPercent, 0) * 10
                    ) / 10;
                    const totInvoiced = data.byState.reduce(
                      (acc, s) =>
                        acc + (useGstInc ? Math.round(s.customerInvoicedExGst * 1.1 * 100) / 100 : s.customerInvoicedExGst),
                      0
                    );
                    return (
                      <div className="grid grid-cols-3 gap-2 px-5 pt-4">
                        <div className="rounded-lg bg-slate-50/90 border border-slate-100 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Top State</p>
                          <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                            {topState.state} <span className="text-[#095c7b]">· {topState.shareOfTotalPercent}%</span>
                          </p>
                        </div>
                        <div className="rounded-lg bg-slate-50/90 border border-slate-100 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Top 3 Share</p>
                          <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">{top3Share}%</p>
                        </div>
                        <div className="rounded-lg bg-slate-50/90 border border-slate-100 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">Total Billed</p>
                          <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                            ${totInvoiced >= 1000000
                              ? `${(totInvoiced / 1000000).toFixed(2)}M`
                              : `${(totInvoiced / 1000).toFixed(1)}k`}
                          </p>
                        </div>
                      </div>
                    );
                  })()}

                  <CardContent className="p-5 pt-3 flex-1 flex flex-col">
                    <div className="flex-1 min-h-[280px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={stateChartData} layout="vertical" margin={{ top: 8, right: 20, left: 4, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                          <XAxis
                            type="number"
                            tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={{ stroke: '#e2e8f0' }}
                            tickLine={false}
                          />
                          <YAxis
                            dataKey="state"
                            type="category"
                            width={46}
                            interval={0}
                            tick={{ fontSize: 12, fill: '#334155', fontWeight: 600 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: '#f8fafc' }}
                            contentStyle={{
                              borderRadius: '0.5rem',
                              borderColor: '#e2e8f0',
                              fontSize: '12px',
                              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                            }}
                            formatter={(val: any, name: string) => [
                              `$${Number(val).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                              name,
                            ]}
                          />
                          <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                          <Bar
                            dataKey="commissionExGst"
                            stackId="rev"
                            fill="#10b981"
                            radius={[0, 0, 0, 0]}
                            name={`Commissions (${useGstInc ? 'Inc GST' : 'Ex GST'})`}
                          />
                          <Bar
                            dataKey="retainedMargin"
                            stackId="rev"
                            fill="#095c7b"
                            radius={[0, 4, 4, 0]}
                            name={`Retained Margin (${useGstInc ? 'Inc GST' : 'Ex GST'})`}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* TAB: Daily Revenue (Monthly Daily Averages & Working-Day Velocity) */}
            <TabsContent value="daily" className="space-y-5">
              {/* Filter Scope & Context Header */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 bg-white border border-slate-200/90 rounded-2xl shadow-sm">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="p-2 rounded-xl bg-slate-100 text-[#095c7b]">
                      <Scale className="w-4 h-4" />
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      Monthly Working-Day Daily Average Revenue
                    </h3>
                    {appliedFilters.selectedCustomers.length > 0 ? (
                      <Badge className="bg-blue-100 text-blue-900 border-blue-200 text-xs font-semibold">
                        Customer: {appliedFilters.selectedCustomers.length === 1 ? (appliedFilters.selectedCustomerNames[0] || appliedFilters.selectedCustomers[0]) : `${appliedFilters.selectedCustomers.length} Selected`}
                      </Badge>
                    ) : appliedFilters.selectedStates.length > 0 ? (
                      <Badge className="bg-emerald-100 text-emerald-900 border-emerald-200 text-xs font-semibold">
                        State: {appliedFilters.selectedStates.join(', ')}
                      </Badge>
                    ) : appliedFilters.selectedFranchisees.length > 0 ? (
                      <Badge className="bg-amber-100 text-amber-900 border-amber-200 text-xs font-semibold">
                        Franchisees: {appliedFilters.selectedFranchisees.length === 1 ? appliedFilters.selectedFranchisees[0] : `${appliedFilters.selectedFranchisees.length} Selected`}
                      </Badge>
                    ) : appliedFilters.selectedPartnerChannels.length > 0 ? (
                      <Badge className="bg-purple-100 text-purple-900 border-purple-200 text-xs font-semibold">
                        Program: {appliedFilters.selectedPartnerChannels.join(', ')}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs text-slate-600 border-slate-300">
                        National Network
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 max-w-4xl">
                    Monthly billing is averaged across legitimate business working days for each Australian state in {formatMonthLabel(data.selectedMonth)}, accounting for gazetted public holidays. Average daily rate per customer account = Total Invoiced ÷ Active Accounts ÷ State Working Days.
                    {appliedFilters.selectedCustomers.length > 0 && ` Scoped to ${appliedFilters.selectedCustomers.length} selected customer account(s).`}
                    {appliedFilters.selectedStates.length > 0 && ` Scoped to ${appliedFilters.selectedStates.join(', ')} operations.`}
                    {appliedFilters.selectedFranchisees.length > 0 && ` Scoped to ${appliedFilters.selectedFranchisees.length} selected franchisee(s).`}
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0 no-print">
                  {appliedFilters.selectedCustomers.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        applyFilters((prev) => ({
                          ...prev,
                          selectedCustomers: [],
                          selectedCustomerNames: [],
                        }));
                      }}
                      className="h-9 text-xs text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 font-semibold"
                    >
                      <X className="w-3.5 h-3.5 mr-1" />
                      Clear Customer Scope
                    </Button>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportDailyCsv}
                    className="h-9 text-xs bg-white text-slate-700 hover:bg-slate-50 border-slate-200 font-semibold shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
                    {exportAccess.canExport || exportAccess.getApprovedGrant('Daily Averages CSV')
                      ? 'Export Daily Averages (CSV)'
                      : 'Request Daily Averages Export'}
                  </Button>
                </div>
              </div>

              {/* 4 Daily Average & Working Days KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* KPI 1: Average Daily Revenue (Working Day Avg) */}
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Average Daily Revenue
                      </span>
                      <span className="p-2 rounded-xl bg-blue-50 text-[#095c7b]">
                        <Activity className="w-4 h-4" />
                      </span>
                    </div>
                    <CardTitle className="text-2xl sm:text-3xl font-extrabold text-slate-900 pt-1 tracking-tight tabular-nums">
                      <AnimatedMetric value={`$${(useGstInc ? data.dailyRevenueSummary?.averageDailyRevenueIncGst : data.dailyRevenueSummary?.averageDailyRevenueExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500 font-medium">
                      {useGstInc ? 'Inc GST' : 'Ex GST'} • Working day run-rate
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-2 pb-3 text-xs text-slate-600 border-t border-slate-100 flex justify-between items-center">
                    <span className="text-slate-500 font-medium">Active Working Days:</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {data.dailyRevenueSummary?.totalWorkingDays || 0} business days
                    </span>
                  </CardContent>
                </Card>

                {/* KPI 2: Average Daily Revenue Per Customer Account */}
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Avg Daily Rate Per Customer
                      </span>
                      <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                        <Users className="w-4 h-4" />
                      </span>
                    </div>
                    <CardTitle className="text-2xl sm:text-3xl font-extrabold text-emerald-700 pt-1 tracking-tight tabular-nums">
                      <AnimatedMetric value={`$${(useGstInc ? data.dailyRevenueSummary?.averageDailyRevenuePerCustomerIncGst : data.dailyRevenueSummary?.averageDailyRevenuePerCustomerExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500 font-medium">
                      {useGstInc ? 'Inc GST' : 'Ex GST'} • Per account per working day
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-2 pb-3 text-xs text-slate-600 border-t border-slate-100 flex justify-between items-center">
                    <span className="text-slate-500 font-medium">Calculation Base:</span>
                    <span className="font-semibold text-slate-700 tabular-nums">
                      {data.dailyRevenueSummary?.totalCustomersCount || 1} accounts across {data.dailyRevenueSummary?.totalWorkingDays || 22} days
                    </span>
                  </CardContent>
                </Card>

                {/* KPI 3: Average Franchisee Commission / Day */}
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Franchisee Commission / Day
                      </span>
                      <span className="p-2 rounded-xl bg-amber-50 text-amber-700">
                        <Store className="w-4 h-4" />
                      </span>
                    </div>
                    <CardTitle className="text-2xl sm:text-3xl font-extrabold text-slate-900 pt-1 tracking-tight tabular-nums">
                      <AnimatedMetric value={`$${(data.dailyRevenueSummary?.averageDailyCommissionExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500 font-medium">
                      Ex GST variable commission per working day
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-2 pb-3 text-xs text-slate-600 border-t border-slate-100 flex justify-between items-center">
                    <span className="text-slate-500 font-medium">Daily Commission Ratio:</span>
                    <span className="font-bold text-amber-800 tabular-nums">
                      {data.kpis.totalInvoicedExGst > 0
                        ? ((data.dailyRevenueSummary?.averageDailyCommissionExGst || 0) / (data.dailyRevenueSummary?.averageDailyRevenueExGst || 1) * 100).toFixed(1)
                        : '0.0'}% of daily revenue
                    </span>
                  </CardContent>
                </Card>

                {/* KPI 4: Average Retained Profit / Day */}
                {!isFranchiseeView && (
                  <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden hover:shadow-md transition-shadow">
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                          Net Retained / Day
                        </span>
                        <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                          <DollarSign className="w-4 h-4" />
                        </span>
                      </div>
                      <CardTitle className="text-2xl sm:text-3xl font-extrabold text-emerald-700 pt-1 tracking-tight tabular-nums">
                        ${(data.dailyRevenueSummary?.averageDailyRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500 font-medium">
                        Ex GST retained profit per working day
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="pt-2 pb-3 text-xs text-slate-600 border-t border-slate-100 flex justify-between items-center">
                      <span className="text-slate-500 font-medium">Retained Margin:</span>
                      <Badge className="bg-emerald-600 text-white font-bold text-[10px] px-2 py-0 tabular-nums">
                        {data.dailyRevenueSummary?.averageDailyEffectiveMarginPercent || 0}%
                      </Badge>
                    </CardContent>
                  </Card>
                )}
              </div>

              {/* State-by-State Working Days & Daily Revenue Breakdown Table */}
              {data.dailyRevenueSummary?.stateWorkingDays && data.dailyRevenueSummary.stateWorkingDays.length > 0 && (
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden">
                  <CardHeader className="p-5 border-b border-slate-100 bg-slate-50/40">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                          <MapPin className="w-4 h-4 text-[#095c7b]" />
                          State-by-State Working Days &amp; Daily Revenue Run-Rates
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          Each Australian state operates under statutory public holidays (e.g. Labour Day in NSW/SA/ACT, King&apos;s Birthday in QLD, Melbourne Cup Day in VIC). Daily rate per customer = Total Invoiced ÷ Accounts ÷ State Working Days.
                        </CardDescription>
                      </div>
                      <Badge variant="outline" className="text-xs text-slate-700 border-slate-200 bg-white font-semibold self-start sm:self-auto">
                        {data.dailyRevenueSummary.stateWorkingDays.length} States Active
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50/80">
                          <TableRow>
                            {(() => {
                              const onSort = makeSortHandler(dailyStateSortField, dailyStateSortAsc, setDailyStateSortField, setDailyStateSortAsc, ['state']);
                              return (
                                <>
                                  {renderGenericSortHead('State / Territory', 'state', dailyStateSortField, dailyStateSortAsc, onSort, 'left')}
                                  {renderGenericSortHead('Accounts', 'customersCount', dailyStateSortField, dailyStateSortAsc, onSort, 'center')}
                                  {renderGenericSortHead('Invoices', 'invoicesCount', dailyStateSortField, dailyStateSortAsc, onSort, 'center')}
                                  {renderGenericSortHead('Working Days', 'workingDays', dailyStateSortField, dailyStateSortAsc, onSort, 'center')}
                                  {renderGenericSortHead('Gazetted Public Holidays', 'publicHolidaysCount', dailyStateSortField, dailyStateSortAsc, onSort, 'left')}
                                  {renderGenericSortHead(`Total Invoiced (${useGstInc ? 'Inc GST' : 'Ex GST'})`, 'totalInvoicedExGst', dailyStateSortField, dailyStateSortAsc, onSort, 'right')}
                                  {renderGenericSortHead('State Daily Avg Run-Rate', 'avgDailyRevenueExGst', dailyStateSortField, dailyStateSortAsc, onSort, 'right')}
                                  {renderGenericSortHead('Daily Avg per Customer', 'avgDailyRevenuePerCustomerExGst', dailyStateSortField, dailyStateSortAsc, onSort, 'right', 'text-emerald-800 bg-emerald-50/50')}
                                  {renderGenericSortHead('Operator Payout / Day', 'avgDailyCommissionExGst', dailyStateSortField, dailyStateSortAsc, onSort, 'right')}
                                  {renderGenericSortHead('Retained Margin / Day', 'avgDailyRetainedExGst', dailyStateSortField, dailyStateSortAsc, onSort, 'right')}
                                </>
                              );
                            })()}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {sortedDailyStates.map((st) => (
                            <TableRow key={st.state} className="hover:bg-slate-50/80 transition-colors">
                              <TableCell className="font-bold text-slate-900 text-xs">
                                <Badge className="bg-[#095c7b] text-white font-bold text-[10px] px-2 py-0.5">
                                  {st.state}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-center text-xs font-bold text-slate-900 tabular-nums">
                                {st.customersCount}
                              </TableCell>
                              <TableCell className="text-center text-xs text-slate-600 tabular-nums">
                                {st.invoicesCount}
                              </TableCell>
                              <TableCell className="text-center text-xs font-semibold text-slate-900">
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-bold border border-emerald-200 tabular-nums">
                                  {st.workingDays} / {st.calendarDays} Days
                                </span>
                              </TableCell>
                              <TableCell className="text-left text-xs">
                                {st.publicHolidays && st.publicHolidays.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {st.publicHolidays.map((h, i) => (
                                      <Badge key={i} className="bg-amber-50 text-amber-900 border-amber-200 text-[10px] font-medium">
                                        {h.name} ({h.date.slice(8, 10)} {['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][parseInt(h.date.slice(5, 7), 10) - 1]})
                                      </Badge>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-slate-400 text-xs italic">No public holidays in month</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-slate-900 tabular-nums">
                                ${(useGstInc ? st.totalInvoicedIncGst : st.totalInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-xs font-extrabold text-[#095c7b] tabular-nums">
                                ${(useGstInc ? st.avgDailyRevenueIncGst : st.avgDailyRevenueExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                              <TableCell className="text-right text-xs font-black text-emerald-700 bg-emerald-50/50 tabular-nums">
                                <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-200">
                                  ${(useGstInc ? st.avgDailyRevenuePerCustomerIncGst : st.avgDailyRevenuePerCustomerExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / cust
                                </span>
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-amber-800 tabular-nums">
                                ${st.avgDailyCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-emerald-700 tabular-nums">
                                ${st.avgDailyRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                            </TableRow>
                          ))}
                          {data.dailyRevenueSummary.stateWorkingDays.length > 0 && (() => {
                            const list = data.dailyRevenueSummary!.stateWorkingDays;
                            const totCust = list.reduce((acc, st) => acc + st.customersCount, 0);
                            const totInv = list.reduce((acc, st) => acc + st.invoicesCount, 0);
                            const totInvoiced = list.reduce(
                              (acc, st) => acc + (useGstInc ? st.totalInvoicedIncGst : st.totalInvoicedExGst),
                              0
                            );
                            const totDailyRev = list.reduce(
                              (acc, st) => acc + (useGstInc ? st.avgDailyRevenueIncGst : st.avgDailyRevenueExGst),
                              0
                            );
                            const totPerCust = list.reduce(
                              (acc, st) => acc + (useGstInc ? st.avgDailyRevenuePerCustomerIncGst : st.avgDailyRevenuePerCustomerExGst),
                              0
                            );
                            const totDailyComm = list.reduce((acc, st) => acc + st.avgDailyCommissionExGst, 0);
                            const totDailyRet = list.reduce((acc, st) => acc + st.avgDailyRetainedExGst, 0);
                            return (
                              <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                                <TableCell className="text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                                  Total ({list.length} States)
                                </TableCell>
                                <TableCell className="text-center text-xs font-bold text-slate-900 tabular-nums py-3 px-3">
                                  {totCust.toLocaleString('en-AU')}
                                </TableCell>
                                <TableCell className="text-center text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                  {totInv.toLocaleString('en-AU')}
                                </TableCell>
                                <TableCell colSpan={2} className="py-3 px-3" />
                                <TableCell className="text-right text-xs font-bold text-slate-900 tabular-nums py-3 px-3 whitespace-nowrap">
                                  ${totInvoiced.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right text-xs font-extrabold text-[#095c7b] tabular-nums py-3 px-3 whitespace-nowrap">
                                  ${totDailyRev.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                                </TableCell>
                                <TableCell className="text-right text-xs font-black text-emerald-800 bg-emerald-50/50 tabular-nums py-3 px-3 whitespace-nowrap">
                                  ${totPerCust.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / cust
                                </TableCell>
                                <TableCell className="text-right text-xs font-bold text-amber-800 tabular-nums py-3 px-3 whitespace-nowrap">
                                  ${totDailyComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                                </TableCell>
                                <TableCell className="text-right text-xs font-bold text-emerald-700 tabular-nums py-3 px-3 whitespace-nowrap">
                                  ${totDailyRet.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                                </TableCell>
                              </TableRow>
                            );
                          })()}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* State Operational Velocity & Customer Daily Run-Rate Comparison Chart */}
              {dailyStateChartData.length > 0 && (
                <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden p-5">
                  <CardHeader className="p-0 pb-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                          <BarChart3 className="w-4 h-4 text-[#095c7b]" />
                          State Daily Revenue Velocity &amp; Customer Run-Rate Comparison
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          Comparing the daily revenue run-rate and average daily spend per customer account across Australian states.
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-medium">
                        <div className="flex items-center gap-1.5">
                          <span className="w-3 h-3 rounded-sm bg-[#095c7b] inline-block" />
                          <span className="text-slate-700">State Daily Run-Rate</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />
                          <span className="text-slate-700">Avg Spend / Customer / Day</span>
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <div className="h-72 w-full pt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dailyStateChartData} margin={{ top: 10, right: 20, left: 10, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                        <XAxis
                          dataKey="state"
                          stroke="#64748b"
                          fontSize={11}
                          tickLine={false}
                          axisLine={{ stroke: '#e2e8f0' }}
                        />
                        <YAxis
                          yAxisId="left"
                          stroke="#64748b"
                          fontSize={11}
                          tickLine={false}
                          axisLine={{ stroke: '#e2e8f0' }}
                          tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          stroke="#10b981"
                          fontSize={11}
                          tickLine={false}
                          axisLine={{ stroke: '#e2e8f0' }}
                          tickFormatter={(v) => `$${v}`}
                        />
                        <Tooltip content={renderFinancialTooltip} />
                        <Bar
                          yAxisId="left"
                          dataKey="avgDailyRevenue"
                          name={`State Daily Run-Rate (${useGstInc ? 'Inc GST' : 'Ex GST'})`}
                          fill="#095c7b"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={36}
                        />
                        <Bar
                          yAxisId="right"
                          dataKey="avgDailyPerCustomer"
                          name={`Avg Daily per Customer (${useGstInc ? 'Inc GST' : 'Ex GST'})`}
                          fill="#10b981"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={28}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              )}

              {/* Customer-by-Customer Daily Average Revenue Ledger */}
              <Card className="bg-white border border-slate-200/90 shadow-sm rounded-2xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/40">
                  <div className="space-y-0.5">
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#095c7b]" />
                      Customer Account Daily Average Rates
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Calculated from each customer account&apos;s monthly invoice totals divided by the working days in their billing state ({formatMonthLabel(data.selectedMonth)}).
                    </CardDescription>
                  </div>

                  <div className="flex items-center gap-3 w-full md:w-auto">
                    <div className="relative w-full md:w-72">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <Input
                        placeholder="Search customer name, ID, or state..."
                        value={dailySearch}
                        onChange={(e) => {
                          setDailySearch(e.target.value);
                          setDailyCustomerPage(1);
                        }}
                        className="pl-9 h-9 text-xs border-slate-200 rounded-xl bg-white"
                      />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead
                            className="text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('customerName')}
                          >
                            <div className="flex items-center gap-1">
                              <span>Customer Account</span>
                              {dailyCustomerSortField === 'customerName' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('state')}
                          >
                            <div className="flex items-center gap-1">
                              <span>State</span>
                              {dailyCustomerSortField === 'state' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-center text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('workingDays')}
                          >
                            <div className="flex items-center justify-center gap-1">
                              <span>Working Days</span>
                              {dailyCustomerSortField === 'workingDays' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-center text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('invoicesCount')}
                          >
                            <div className="flex items-center justify-center gap-1">
                              <span>Invoices</span>
                              {dailyCustomerSortField === 'invoicesCount' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('totalInvoicedExGst')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Total Invoiced ({useGstInc ? 'Inc GST' : 'Ex GST'})</span>
                              {dailyCustomerSortField === 'totalInvoicedExGst' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none text-emerald-800 bg-emerald-50/50"
                            onClick={() => handleSortDailyCustomer('avgDailyRevenueExGst')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Customer Daily Avg Rate</span>
                              {dailyCustomerSortField === 'avgDailyRevenueExGst' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-emerald-700" /> : <ArrowDown className="w-3 h-3 text-emerald-700" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('avgDailyCommissionExGst')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Operator Payout / Day</span>
                              {dailyCustomerSortField === 'avgDailyCommissionExGst' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('avgDailyRetainedExGst')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Retained Margin / Day</span>
                              {dailyCustomerSortField === 'avgDailyRetainedExGst' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                          <TableHead
                            className="text-right text-xs font-semibold cursor-pointer hover:bg-slate-100/80 transition-colors select-none"
                            onClick={() => handleSortDailyCustomer('effectiveMarginPercent')}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <span>Margin %</span>
                              {dailyCustomerSortField === 'effectiveMarginPercent' && (
                                dailyCustomerSortAsc ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                              )}
                            </div>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {paginatedCustomerDailyAverages.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={9} className="text-center py-10 text-sm text-slate-500">
                              No customer accounts found matching &quot;{dailySearch}&quot;.
                            </TableCell>
                          </TableRow>
                        ) : (
                          paginatedCustomerDailyAverages.map((c) => (
                            <TableRow key={c.customerId} className="hover:bg-slate-50/80 transition-colors">
                              <TableCell className="font-semibold text-slate-900 text-xs">
                                <div>
                                  <p className="font-bold text-slate-900">{c.customerName}</p>
                                  <p className="text-[11px] text-slate-400 font-mono">{c.customerId}</p>
                                </div>
                              </TableCell>
                              <TableCell className="text-xs">
                                <Badge className="bg-[#095c7b] text-white font-bold text-[10px] px-1.5 py-0">
                                  {c.state}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-center text-xs font-semibold text-slate-700 tabular-nums">
                                {c.workingDays} days
                              </TableCell>
                              <TableCell className="text-center text-xs text-slate-600 tabular-nums">
                                {c.invoicesCount}
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-slate-900 tabular-nums">
                                ${(useGstInc ? c.totalInvoicedIncGst : c.totalInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-xs font-black text-emerald-800 bg-emerald-50/50 tabular-nums">
                                <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-200">
                                  ${(useGstInc ? c.avgDailyRevenueIncGst : c.avgDailyRevenueExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                                </span>
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-amber-800 tabular-nums">
                                ${c.avgDailyCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-emerald-700 tabular-nums">
                                ${c.avgDailyRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-slate-700 tabular-nums">
                                {c.effectiveMarginPercent}%
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                        {filteredCustomerDailyAverages.length > 0 && (() => {
                          const totInv = filteredCustomerDailyAverages.reduce((acc, c) => acc + c.invoicesCount, 0);
                          const totInvoiced = filteredCustomerDailyAverages.reduce(
                            (acc, c) => acc + (useGstInc ? c.totalInvoicedIncGst : c.totalInvoicedExGst),
                            0
                          );
                          const totDailyRev = filteredCustomerDailyAverages.reduce(
                            (acc, c) => acc + (useGstInc ? c.avgDailyRevenueIncGst : c.avgDailyRevenueExGst),
                            0
                          );
                          const totDailyComm = filteredCustomerDailyAverages.reduce((acc, c) => acc + c.avgDailyCommissionExGst, 0);
                          const totDailyRet = filteredCustomerDailyAverages.reduce((acc, c) => acc + c.avgDailyRetainedExGst, 0);
                          const totMargin = totDailyRev > 0 ? Math.round((totDailyRet / totDailyRev) * 1000) / 10 : 0;
                          return (
                            <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                              <TableCell colSpan={3} className="text-right text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                                Total ({filteredCustomerDailyAverages.length.toLocaleString()} Customer{filteredCustomerDailyAverages.length === 1 ? '' : 's'})
                              </TableCell>
                              <TableCell className="text-center text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                {totInv.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-slate-900 tabular-nums py-3 px-3 whitespace-nowrap">
                                ${totInvoiced.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-xs font-black text-emerald-800 bg-emerald-50/50 tabular-nums py-3 px-3 whitespace-nowrap">
                                ${totDailyRev.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-amber-800 tabular-nums py-3 px-3 whitespace-nowrap">
                                ${totDailyComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-emerald-700 tabular-nums py-3 px-3 whitespace-nowrap">
                                ${totDailyRet.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / day
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                {totMargin}%
                              </TableCell>
                            </TableRow>
                          );
                        })()}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Pagination Toolbar for Customer Daily Averages */}
                  {filteredCustomerDailyAverages.length > 0 && (
                    <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
                      <div>
                        Showing <strong>{Math.min(filteredCustomerDailyAverages.length, (dailyCustomerPage - 1) * dailyCustomerPageSize + 1)}</strong> to{' '}
                        <strong>{Math.min(filteredCustomerDailyAverages.length, dailyCustomerPage * dailyCustomerPageSize)}</strong> of{' '}
                        <strong>{filteredCustomerDailyAverages.length}</strong> customer accounts
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={dailyCustomerPage <= 1}
                          onClick={() => setDailyCustomerPage((p) => Math.max(1, p - 1))}
                          className="h-8 text-xs font-semibold"
                        >
                          Previous
                        </Button>
                        <span className="font-semibold text-slate-800 px-2">
                          Page {dailyCustomerPage} of {totalDailyCustomerPages}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={dailyCustomerPage >= totalDailyCustomerPages}
                          onClick={() => setDailyCustomerPage((p) => Math.min(totalDailyCustomerPages, p + 1))}
                          className="h-8 text-xs font-semibold"
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 3: By Service Line Item */}
            <TabsContent value="service" className="space-y-4">
              {/* Executive Fuel Surcharge & Baseline Logistics Analysis Strip */}
              {data.fuelSurchargeMetrics && (
                <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <div className="h-1 bg-gradient-to-r from-amber-500 via-[#095c7b] to-emerald-500 w-full" />
                  <CardHeader className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="p-1.5 rounded-lg bg-amber-50 text-amber-700">
                          <Fuel className="w-4 h-4" />
                        </span>
                        <CardTitle className="text-base sm:text-lg font-bold text-slate-900">
                          Service Invoices — Fuel Surcharge &amp; Baseline Service Valuation
                        </CardTitle>
                        <Badge
                          variant="outline"
                          className={`text-xs font-semibold ${appliedFilters.fuelSurchargeMode === 'without_fuel'
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            }`}
                        >
                          {appliedFilters.fuelSurchargeMode === 'without_fuel'
                            ? 'Deducting Fuel Levy (Base Only)'
                            : 'Indexed with Fuel Surcharge (Total)'}
                        </Badge>
                      </div>
                      <CardDescription className="text-xs text-slate-500">
                        Audit and isolate pure base courier, postal run, and freight delivery from variable fuel levy indexation.
                      </CardDescription>
                    </div>

                    {/* Quick Mode Toggle inside Service Tab */}
                    <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200 shrink-0 no-print">
                      <button
                        type="button"
                        onClick={() => {
                          applyFilters((prev) => ({ ...prev, fuelSurchargeMode: 'with_fuel' }));
                        }}
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${appliedFilters.fuelSurchargeMode === 'with_fuel'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        <Fuel className="w-3.5 h-3.5 text-amber-600" />
                        <span>With Fuel Surcharge</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          applyFilters((prev) => ({ ...prev, fuelSurchargeMode: 'without_fuel' }));
                        }}
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${appliedFilters.fuelSurchargeMode === 'without_fuel'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        <Fuel className="w-3.5 h-3.5" />
                        <span>Without Fuel (Base Only)</span>
                      </button>
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 sm:p-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {/* Metric 1: Pure Base Service Delivery (Excl. Fuel) */}
                      <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-semibold uppercase tracking-wider">Base Service (Excl. Fuel)</span>
                          <Package className="w-4 h-4 text-blue-600" />
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-slate-900">
                          ${(useGstInc
                            ? data.fuelSurchargeMetrics.serviceRevenueWithoutFuelIncGst
                            : data.fuelSurchargeMetrics.serviceRevenueWithoutFuelExGst
                          ).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {useGstInc ? 'Inc GST' : 'Ex GST'} • Pure baseline logistics operations
                        </p>
                      </div>

                      {/* Metric 2: Fuel Surcharge Amount */}
                      <div className="bg-amber-50/60 rounded-xl p-4 border border-amber-200/80 space-y-1">
                        <div className="flex items-center justify-between text-xs text-amber-700">
                          <span className="font-semibold uppercase tracking-wider">Fuel Surcharge Collected</span>
                          <Fuel className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-amber-900">
                          ${(useGstInc
                            ? data.fuelSurchargeMetrics.totalFuelSurchargeIncGst
                            : data.fuelSurchargeMetrics.totalFuelSurchargeExGst
                          ).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <p className="text-[11px] text-amber-700">
                          {useGstInc ? 'Inc GST' : 'Ex GST'} across {data.fuelSurchargeMetrics.serviceInvoicesWithFuelCount} indexed service invoices
                        </p>
                      </div>

                      {/* Metric 3: Combined Total Service Billing */}
                      <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-semibold uppercase tracking-wider">Total Service Invoiced</span>
                          <DollarSign className="w-4 h-4 text-emerald-600" />
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-slate-900">
                          ${(useGstInc
                            ? data.fuelSurchargeMetrics.serviceRevenueWithFuelIncGst
                            : data.fuelSurchargeMetrics.serviceRevenueWithFuelExGst
                          ).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {useGstInc ? 'Inc GST' : 'Ex GST'} • Combined Base + Fuel billing
                        </p>
                      </div>

                      {/* Metric 4: Effective Fuel Surcharge Rate % */}
                      <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-semibold uppercase tracking-wider">Effective Fuel Levy Rate</span>
                          <Percent className="w-4 h-4 text-[#095c7b]" />
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-[#095c7b]">
                          {data.fuelSurchargeMetrics.fuelSurchargeEffectiveRatePercent.toFixed(2)}%
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Indexed on base delivery ({data.fuelSurchargeMetrics.serviceInvoicesWithFuelCount} of {data.fuelSurchargeMetrics.totalServiceInvoicesCount} invoices)
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Service Line Items Table */}
              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg font-bold text-slate-900">
                      Service Line Items &amp; Catalog Breakdown
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Volume units, billings ({useGstInc ? 'Inc GST' : 'Ex GST'}), and franchisor margins per service line.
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
                          {(() => {
                            const onSort = makeSortHandler(serviceSortField, serviceSortAsc, setServiceSortField, setServiceSortAsc, ['serviceName', 'category']);
                            return (
                              <>
                                {renderGenericSortHead('Service Name', 'serviceName', serviceSortField, serviceSortAsc, onSort, 'left')}
                                {renderGenericSortHead('Category', 'category', serviceSortField, serviceSortAsc, onSort, 'left')}
                                {renderGenericSortHead('Units Sold', 'quantity', serviceSortField, serviceSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Unique Companies', 'uniqueCompaniesCount', serviceSortField, serviceSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Avg Rate', 'averageUnitRate', serviceSortField, serviceSortAsc, onSort, 'right')}
                                {renderGenericSortHead(`Total Billed (${useGstInc ? 'Inc GST' : 'Ex GST'})`, 'totalBilledExGst', serviceSortField, serviceSortAsc, onSort, 'right')}
                                {renderGenericSortHead(`Commission Cost (${useGstInc ? 'Inc GST' : 'Ex GST'})`, 'totalCommissionExGst', serviceSortField, serviceSortAsc, onSort, 'right')}
                                {renderGenericSortHead(`Retained Margin (${useGstInc ? 'Inc GST' : 'Ex GST'})`, 'franchisorRetainedExGst', serviceSortField, serviceSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Margin %', 'marginPercent', serviceSortField, serviceSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Share %', 'shareOfTotalPercent', serviceSortField, serviceSortAsc, onSort, 'right')}
                              </>
                            );
                          })()}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredServices.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={10} className="text-center py-8 text-sm text-slate-500">
                              No service line items found.
                            </TableCell>
                          </TableRow>
                        ) : (
                          filteredServices.map((s) => {
                            const isFuelRow = s.category === 'Fuel Surcharge' || s.serviceName.toLowerCase().includes('fuel');
                            const billedVal = useGstInc ? Math.round(s.totalBilledExGst * 1.1 * 100) / 100 : s.totalBilledExGst;
                            const commVal = useGstInc ? Math.round(s.totalCommissionExGst * 1.1 * 100) / 100 : s.totalCommissionExGst;
                            const retainedVal = useGstInc ? Math.round(s.franchisorRetainedExGst * 1.1 * 100) / 100 : s.franchisorRetainedExGst;

                            return (
                              <TableRow
                                key={s.serviceName}
                                className={`hover:bg-slate-50/80 transition-colors ${isFuelRow ? 'bg-amber-50/40 font-medium' : ''}`}
                              >
                                <TableCell className="font-semibold text-slate-900 text-sm max-w-xs truncate" title={s.serviceName}>
                                  <div className="flex items-center gap-1.5">
                                    {isFuelRow && <Fuel className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />}
                                    <span>{s.serviceName}</span>
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <Badge
                                    variant="outline"
                                    className={`text-[11px] font-normal ${isFuelRow
                                      ? 'bg-amber-50 text-amber-800 border-amber-300 font-semibold'
                                      : 'border-slate-200'
                                      }`}
                                  >
                                    {s.category}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-right text-sm font-medium text-slate-700">
                                  {s.quantity.toLocaleString()}
                                </TableCell>
                                <TableCell className="text-right text-sm text-slate-600">
                                  {s.uniqueCompaniesCount ?? 0}
                                </TableCell>
                                <TableCell className="text-right text-sm text-slate-600">
                                  ${s.averageUnitRate.toFixed(2)}
                                </TableCell>
                                <TableCell className="text-right font-bold text-slate-900 text-sm">
                                  ${billedVal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right font-semibold text-emerald-700 text-sm">
                                  ${commVal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right font-medium text-[#095c7b] text-sm">
                                  ${retainedVal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
                            );
                          })
                        )}
                        {filteredServices.length > 0 && (() => {
                          const totQty = filteredServices.reduce((acc, s) => acc + s.quantity, 0);
                          const totComp = filteredServices.reduce((acc, s) => acc + (s.uniqueCompaniesCount ?? 0), 0);
                          const totBilled = filteredServices.reduce(
                            (acc, s) => acc + (useGstInc ? Math.round(s.totalBilledExGst * 1.1 * 100) / 100 : s.totalBilledExGst),
                            0
                          );
                          const totComm = filteredServices.reduce(
                            (acc, s) => acc + (useGstInc ? Math.round(s.totalCommissionExGst * 1.1 * 100) / 100 : s.totalCommissionExGst),
                            0
                          );
                          const totRetained = filteredServices.reduce(
                            (acc, s) => acc + (useGstInc ? Math.round(s.franchisorRetainedExGst * 1.1 * 100) / 100 : s.franchisorRetainedExGst),
                            0
                          );
                          const totMargin = totBilled > 0 ? Math.round((totRetained / totBilled) * 1000) / 10 : 0;
                          const totShare = Math.round(filteredServices.reduce((acc, s) => acc + s.shareOfTotalPercent, 0) * 10) / 10;
                          return (
                            <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                              <TableCell colSpan={2} className="text-right text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                                Total ({filteredServices.length.toLocaleString()} Service{filteredServices.length === 1 ? '' : 's'})
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totQty.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totComp.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-xs text-slate-400 py-3 px-3">—</TableCell>
                              <TableCell className="text-right text-sm text-slate-900 tabular-nums py-3 px-3">
                                ${totBilled.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-emerald-700 tabular-nums py-3 px-3">
                                ${totComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-[#095c7b] tabular-nums py-3 px-3">
                                ${totRetained.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right py-3 px-3">
                                <Badge className="bg-slate-200 text-slate-900 text-[11px] font-bold border-slate-300">
                                  {totMargin}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                {totShare}%
                              </TableCell>
                            </TableRow>
                          );
                        })()}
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
                        ${(useGstInc ? Math.round(t.totalInvoicedExGst * 1.1 * 100) / 100 : t.totalInvoicedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500">
                        {useGstInc ? 'Inc GST' : 'Ex GST'} • {t.shareOfTotalPercent}% of monthly total
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="pt-3 space-y-2 text-xs">
                      <div className="flex justify-between items-center text-slate-600">
                        <span>Commission Bills:</span>
                        <span className="font-semibold text-emerald-700">
                          ${(useGstInc ? Math.round(t.totalCommissionExGst * 1.1 * 100) / 100 : t.totalCommissionExGst).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-slate-600">
                        <span>Franchisor Margin:</span>
                        <span className="font-semibold text-[#095c7b]">
                          ${(useGstInc ? Math.round(t.franchisorRetainedExGst * 1.1 * 100) / 100 : t.franchisorRetainedExGst).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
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
                        className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors ${customerViewMode === 'top50'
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
                        className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors ${customerViewMode === 'all'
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
                      {exportAccess.canExport || exportAccess.getApprovedGrant('Customer Ledger CSV')
                        ? 'Export Ledger'
                        : 'Request Ledger Export'}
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
                      <TableHeader className="bg-slate-50/95 border-b border-slate-200">
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="w-12 text-center text-[11px] uppercase tracking-wider font-semibold text-slate-600 py-3 px-3">#</TableHead>
                          {renderCustomerSortHead('Customer ID', 'customerEntityId', 'left')}
                          {renderCustomerSortHead('Company Doc ID', 'companyDocumentId', 'left')}
                          {renderCustomerSortHead('Customer / Company', 'customerName', 'left')}
                          {renderCustomerSortHead('Status', 'companyStatus', 'left')}
                          {renderCustomerSortHead('Scheduled Cancellation', 'hasScheduledCancellation', 'left')}
                          {hasLostCustomersInTable &&
                            renderCustomerSortHead('Cancellation Date', 'cancellationDate', 'left')}
                          {renderCustomerSortHead('State', 'state', 'left')}
                          {renderCustomerSortHead('Servicing Franchisee', 'franchiseeName', 'left')}
                          {renderCustomerSortHead('Last Invoice Date', 'lastInvoiceDate', 'left')}
                          {renderCustomerSortHead('Invoices', 'invoicesCount', 'right')}
                          {renderCustomerSortHead('Total Invoiced (Ex GST)', 'totalInvoicedExGst', 'right')}
                          {renderCustomerSortHead('Commission Bills', 'totalCommissionExGst', 'right')}
                          {renderCustomerSortHead('Retained Margin', 'franchisorRetainedExGst', 'right')}
                          {renderCustomerSortHead('Spend Share', 'shareOfTotalPercent', 'right')}
                          {renderCustomerSortHead('Debtor Days', 'debtorDays', 'right')}
                          <TableHead className="text-center text-[11px] uppercase tracking-wider font-semibold text-slate-600 py-3 px-3 w-24">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="divide-y divide-slate-100">
                        {paginatedCustomers.length === 0 ? (
                          <TableRow>
                            <TableCell
                              colSpan={hasLostCustomersInTable ? 17 : 16}
                              className="text-center py-10 text-sm text-slate-500"
                            >
                              No customer accounts match search or filter criteria.
                            </TableCell>
                          </TableRow>
                        ) : (
                          paginatedCustomers.map((c, idx) => {
                            const globalIdx = (customerPage - 1) * (customerPageSize >= 999999 ? 0 : customerPageSize) + idx + 1;
                            const isLost = isLostCustomerStatus(c.companyStatus);
                            const rawLostDate = isLost ? c.cancellationDate || c.scheduledCancellationDate : undefined;
                            const formattedLostDate = formatCancellationDate(rawLostDate);
                            const formattedSchedDate = formatCancellationDate(c.scheduledCancellationDate);

                            return (
                              <TableRow
                                key={c.customerId}
                                className={`transition-colors ${isLost
                                  ? 'bg-rose-50/25 hover:bg-rose-50/50'
                                  : 'hover:bg-slate-50/80'
                                  }`}
                              >
                                <TableCell className="text-center text-xs font-medium text-slate-400 tabular-nums py-2.5 px-3">
                                  {globalIdx}
                                </TableCell>
                                <TableCell className="text-xs font-mono text-slate-700 tabular-nums py-2.5 px-3 whitespace-nowrap" title={c.customerEntityId || undefined}>
                                  {c.customerEntityId || '—'}
                                </TableCell>
                                <TableCell className="text-xs font-mono text-slate-500 tabular-nums py-2.5 px-3 whitespace-nowrap" title={c.companyDocumentId || c.customerId}>
                                  {c.companyDocumentId || c.customerId || '—'}
                                </TableCell>
                                <TableCell className="font-semibold text-slate-900 text-sm max-w-[220px] py-2.5 px-3" title={c.customerName}>
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span className="truncate">{c.customerName}</span>
                                  </div>
                                </TableCell>
                                <TableCell className="py-2.5 px-3 whitespace-nowrap">
                                  {c.companyStatus ? (
                                    <LeadStatusBadge status={c.companyStatus as LeadStatus} />
                                  ) : (
                                    <span className="text-xs text-slate-300">—</span>
                                  )}
                                </TableCell>
                                <TableCell className="py-2.5 px-3 whitespace-nowrap">
                                  {c.hasScheduledCancellation ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 text-xs font-medium tabular-nums"
                                      title={c.scheduledCancellationDate || 'Scheduled Cancellation'}
                                    >
                                      <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                      <span>{formattedSchedDate ? `Scheduled · ${formattedSchedDate}` : 'Scheduled'}</span>
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-300 select-none">—</span>
                                  )}
                                </TableCell>
                                {hasLostCustomersInTable && (
                                  <TableCell className="py-2.5 px-3 whitespace-nowrap">
                                    {isLost ? (
                                      formattedLostDate ? (
                                        <span
                                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200/80 text-xs font-medium tabular-nums"
                                          title={rawLostDate}
                                        >
                                          <Calendar className="w-3 h-3 text-rose-600 shrink-0" />
                                          <span>{formattedLostDate}</span>
                                        </span>
                                      ) : (
                                        <span className="text-xs text-slate-400 italic">Not recorded</span>
                                      )
                                    ) : (
                                      <span className="text-xs text-slate-300 select-none">—</span>
                                    )}
                                  </TableCell>
                                )}
                                <TableCell className="py-2.5 px-3 whitespace-nowrap">
                                  <Badge variant="outline" className="text-[11px] font-medium border-slate-200 text-slate-700 bg-white">
                                    {c.state}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-sm text-slate-700 py-2.5 px-3 whitespace-nowrap">
                                  {c.franchiseeName}
                                </TableCell>
                                <TableCell className="text-sm text-slate-600 py-2.5 px-3 whitespace-nowrap tabular-nums">
                                  {c.lastInvoiceDate ? (
                                    <span title={c.lastInvoiceDate}>
                                      {formatCancellationDate(c.lastInvoiceDate)}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-300 select-none">—</span>
                                  )}
                                </TableCell>
                                <TableCell className="text-right text-sm text-slate-600 tabular-nums py-2.5 px-3">
                                  {c.invoicesCount > 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenCustomerInvoicesModal(c)}
                                      className="inline-flex items-center justify-end px-2 py-0.5 rounded-md font-semibold text-[#095c7b] bg-[#095c7b]/10 hover:bg-[#095c7b]/20 hover:underline tabular-nums transition-colors cursor-pointer"
                                      title={`View ${c.invoicesCount} invoice${c.invoicesCount === 1 ? '' : 's'} for ${c.customerName}`}
                                    >
                                      {c.invoicesCount}
                                    </button>
                                  ) : (
                                    0
                                  )}
                                </TableCell>
                                <TableCell className="text-right font-semibold text-slate-900 text-sm tabular-nums py-2.5 px-3">
                                  ${c.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right font-semibold text-emerald-700 text-sm tabular-nums py-2.5 px-3">
                                  ${c.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right font-medium text-[#095c7b] text-sm tabular-nums py-2.5 px-3">
                                  ${c.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </TableCell>
                                <TableCell className="text-right text-xs font-semibold text-slate-700 tabular-nums py-2.5 px-3">
                                  {c.shareOfTotalPercent}%
                                </TableCell>
                                <TableCell
                                  className="text-right text-xs font-bold tabular-nums py-2.5 px-3 whitespace-nowrap"
                                  title={
                                    c.debtorDays != null
                                      ? `Outstanding Debt (Inc GST): $${(c.outstandingDebtIncGst ?? 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | 12m Revenue (Inc GST): $${(c.rolling12MonthsRevenueIncGst ?? 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                      : 'No revenue in the past 12 months'
                                  }
                                >
                                  {c.debtorDays != null ? (
                                    <span
                                      className={
                                        c.debtorDays > 60
                                          ? 'text-rose-700'
                                          : c.debtorDays > 30
                                            ? 'text-amber-700'
                                            : 'text-emerald-700'
                                      }
                                    >
                                      {c.debtorDays.toFixed(1)}d
                                    </span>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </TableCell>
                                <TableCell className="text-center py-2.5 px-3">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      applyFilters((prev) => ({
                                        ...prev,
                                        selectedCustomers: [c.customerId],
                                        selectedCustomerNames: [c.customerName],
                                      }));
                                      setActiveTab('daily');
                                    }}
                                    className="h-7 px-2 text-xs font-medium text-[#095c7b] hover:bg-[#095c7b]/10 hover:text-[#095c7b]"
                                    title={`Filter Daily Revenue for ${c.customerName}`}
                                  >
                                    <CalendarDays className="w-3.5 h-3.5 mr-1" />
                                    <span>Daily</span>
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })
                        )}
                        {viewScopeCustomers.length > 0 && (() => {
                          const totInv = viewScopeCustomers.reduce((acc, c) => acc + c.invoicesCount, 0);
                          const totInvoiced = viewScopeCustomers.reduce((acc, c) => acc + c.totalInvoicedExGst, 0);
                          const totComm = viewScopeCustomers.reduce((acc, c) => acc + c.totalCommissionExGst, 0);
                          const totRetained = viewScopeCustomers.reduce((acc, c) => acc + c.franchisorRetainedExGst, 0);
                          const totShare = Math.round(viewScopeCustomers.reduce((acc, c) => acc + c.shareOfTotalPercent, 0) * 10) / 10;
                          return (
                            <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                              <TableCell
                                colSpan={hasLostCustomersInTable ? 10 : 9}
                                className="text-right text-xs uppercase tracking-wider text-slate-600 py-3 px-3"
                              >
                                Total ({viewScopeCustomers.length.toLocaleString()} Customer{viewScopeCustomers.length === 1 ? '' : 's'})
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totInv.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-900 tabular-nums py-3 px-3 whitespace-nowrap">
                                ${totInvoiced.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-emerald-700 tabular-nums py-3 px-3 whitespace-nowrap">
                                ${totComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-[#095c7b] tabular-nums py-3 px-3 whitespace-nowrap">
                                ${totRetained.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                {totShare}%
                              </TableCell>
                              <TableCell className="py-3 px-3" />
                            </TableRow>
                          );
                        })()}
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

            {/* TAB: Invoice-Level Ledger & Line Items */}
            <TabsContent value="invoices" className="space-y-4">
              {/* Finance Manager P&L Reconciliation Strip */}
              {(() => {
                const grossEx = remoteInvoicesTotals.grossSubtotalExGst ?? remoteInvoicesTotals.subtotalExGst;
                const cmEx = remoteInvoicesTotals.creditMemosExGst ?? 0;
                const jnlNetEx = !isFranchiseeView ? (remoteInvoicesTotals.journalsNetExGst ?? 0) : 0;
                const jnlCnt = !isFranchiseeView ? (remoteInvoicesTotals.journalsCount ?? 0) : 0;
                const netEx = remoteInvoicesTotals.subtotalExGst;
                const netInc = remoteInvoicesTotals.totalIncGst;
                const netComm = remoteInvoicesTotals.commissionExGst;
                const netRetained = remoteInvoicesTotals.retainedExGst;
                const invCnt = remoteInvoicesTotals.invoicesCount ?? 0;
                const cmCnt = remoteInvoicesTotals.creditMemosCount ?? 0;
                const creditRatePct = grossEx > 0 ? Math.round((cmEx / grossEx) * 1000) / 10 : 0;
                const netMarginPct = netEx > 0 ? Math.round((netRetained / netEx) * 1000) / 10 : 0;
                const showJournalCard = !isFranchiseeView && jnlCnt > 0;

                return (
                  <Card className="bg-white border-slate-200/80 shadow-sm rounded-2xl px-5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      {/* Left: P&L Equation Bridge */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 tabular-nums">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Gross Invoiced
                          </p>
                          <p className="text-sm sm:text-base font-bold text-slate-900">
                            {formatSignedAud(grossEx)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {invCnt.toLocaleString()} invoice{invCnt === 1 ? '' : 's'}
                          </p>
                        </div>

                        <span className="text-slate-400 font-semibold text-sm">−</span>

                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-700">
                            Credit Memos
                          </p>
                          <p className="text-sm sm:text-base font-bold text-rose-700">
                            {cmEx > 0 ? formatSignedAud(cmEx) : '$0.00'}
                          </p>
                          <p className="text-[11px] text-rose-600/80">
                            {cmCnt.toLocaleString()} memo{cmCnt === 1 ? '' : 's'} ({creditRatePct}%)
                          </p>
                        </div>

                        {showJournalCard && (
                          <>
                            <span className="text-slate-400 font-semibold text-sm">
                              {jnlNetEx >= 0 ? '+' : '−'}
                            </span>
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-800">
                                Manual Journals
                              </p>
                              <p className={`text-sm sm:text-base font-bold ${jnlNetEx < 0 ? 'text-rose-700' : 'text-amber-800'}`}>
                                {formatSignedAud(Math.abs(jnlNetEx))}
                              </p>
                              <p className="text-[11px] text-amber-700/80">
                                {jnlCnt.toLocaleString()} entr{jnlCnt === 1 ? 'y' : 'ies'}
                              </p>
                            </div>
                          </>
                        )}

                        <span className="text-slate-400 font-semibold text-sm">=</span>

                        <div className="pl-3 border-l border-slate-200">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#095c7b]">
                            Net P&amp;L Revenue (Ex GST)
                          </p>
                          <p className="text-base sm:text-lg font-extrabold text-[#095c7b]">
                            {formatSignedAud(netEx)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatSignedAud(netInc)} Inc GST
                          </p>
                        </div>
                      </div>

                      {/* Right: Commission & Retained Margin */}
                      <div className="flex items-center gap-6 pl-4 border-l border-slate-200 tabular-nums">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                            Net Commission
                          </p>
                          <p className="text-sm sm:text-base font-bold text-emerald-700">
                            {formatSignedAud(netComm)}
                          </p>
                          <p className="text-[11px] text-slate-500">Ex GST</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Retained Margin
                          </p>
                          <p className="text-sm sm:text-base font-bold text-[#095c7b]">
                            {formatSignedAud(netRetained)}
                          </p>
                          <p className="text-[11px] text-slate-500">{netMarginPct}% margin</p>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })()}

              <Card className="bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="p-5 border-b border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-lg font-bold text-slate-900">
                        {isFranchiseeView
                          ? 'P&L Revenue Ledger (Invoices & Credit Memos)'
                          : 'P&L Revenue Ledger (Invoices, Credit Memos & Journals)'}
                      </CardTitle>
                      <Badge className="bg-slate-100 text-slate-700 text-xs tabular-nums">
                        {totalInvoicesMatchingCount.toLocaleString()} Entries
                      </Badge>
                      {remoteInvoicesLoading && (
                        <Loader2 className="w-4 h-4 animate-spin text-[#095c7b]" />
                      )}
                    </div>
                    <CardDescription className="text-xs text-slate-500">
                      Chronological revenue &amp; contra-revenue ledger. Invoices appear as positive revenue (+); Credit Memos appear as negative deductions (-). Click any row to inspect line items.
                    </CardDescription>
                  </div>

                  {/* Table Controls */}
                  <div className="flex flex-wrap items-center gap-2 no-print">
                    {/* Segmented Entry Type Filter */}
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setLedgerEntryType('all');
                          setInvoicePage(1);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${ledgerEntryType === 'all'
                          ? 'bg-[#095c7b] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        All Entries
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLedgerEntryType('invoice');
                          setInvoicePage(1);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${ledgerEntryType === 'invoice'
                          ? 'bg-[#095c7b] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                          }`}
                      >
                        Invoices
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLedgerEntryType('credit_memo');
                          setInvoicePage(1);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1 ${ledgerEntryType === 'credit_memo'
                          ? 'bg-rose-700 text-white shadow-xs'
                          : 'text-rose-700 hover:bg-rose-50'
                          }`}
                      >
                        Credit Memos
                        {(remoteInvoicesTotals.creditMemosCount ?? 0) > 0 && (
                          <span
                            className={`px-1.5 py-0 rounded-full text-[10px] font-semibold tabular-nums ${ledgerEntryType === 'credit_memo'
                              ? 'bg-white/20 text-white'
                              : 'bg-rose-100 text-rose-800'
                              }`}
                          >
                            {remoteInvoicesTotals.creditMemosCount}
                          </span>
                        )}
                      </button>
                      {!isFranchiseeView && (
                        <button
                          type="button"
                          onClick={() => {
                            setLedgerEntryType('journal');
                            setInvoicePage(1);
                          }}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1 ${ledgerEntryType === 'journal'
                            ? 'bg-amber-700 text-white shadow-xs'
                            : 'text-amber-800 hover:bg-amber-50'
                            }`}
                        >
                          Journals
                          {(remoteInvoicesTotals.journalsCount ?? 0) > 0 && (
                            <span
                              className={`px-1.5 py-0 rounded-full text-[10px] font-semibold tabular-nums ${ledgerEntryType === 'journal'
                                ? 'bg-white/20 text-white'
                                : 'bg-amber-100 text-amber-800'
                                }`}
                            >
                              {remoteInvoicesTotals.journalsCount}
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleToggleExpandAllInvoices}
                      disabled={paginatedInvoices.length === 0}
                      className="h-8 text-xs bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
                    >
                      {allVisibleInvoicesExpanded ? (
                        <>
                          <ChevronDown className="w-3.5 h-3.5 mr-1" />
                          Collapse All
                        </>
                      ) : (
                        <>
                          <ChevronRight className="w-3.5 h-3.5 mr-1" />
                          Expand All
                        </>
                      )}
                    </Button>

                    <div className="flex items-center gap-1 text-xs text-slate-500">
                      <span>Show:</span>
                      <Select
                        value={String(invoicePageSize)}
                        onValueChange={(val) => {
                          setInvoicePageSize(Number(val));
                          setInvoicePage(1);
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
                          <SelectItem value="500">500</SelectItem>
                          <SelectItem value="999999">All</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExportInvoicesCsv}
                      disabled={totalInvoicesMatchingCount === 0}
                      className="h-8 text-xs bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
                    >
                      <Download className="w-3.5 h-3.5 mr-1" />
                      {exportAccess.canExport || exportAccess.getApprovedGrant('P&L Ledger CSV')
                        ? 'Export P&L Ledger'
                        : 'Request P&L Ledger Export'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExportInvoiceLineItemsCsv}
                      disabled={totalInvoicesMatchingCount === 0}
                      className="h-8 text-xs bg-[#095c7b]/5 text-[#095c7b] hover:bg-[#095c7b]/15 border-[#095c7b]/25 font-medium"
                    >
                      <Download className="w-3.5 h-3.5 mr-1" />
                      {exportAccess.canExport || exportAccess.getApprovedGrant('Line Items CSV')
                        ? 'Export Line Items'
                        : 'Request Line Items Export'}
                    </Button>

                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                      <Input
                        placeholder="Search doc #, credit memo, customer..."
                        value={invoiceSearch}
                        onChange={(e) => {
                          setInvoiceSearch(e.target.value);
                          setInvoicePage(1);
                        }}
                        className="pl-8 h-8 text-xs border-slate-200"
                      />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-0 relative" aria-busy={remoteInvoicesLoading}>
                  {remoteInvoicesLoading && (
                    <div className="h-0.5 w-full bg-slate-100 overflow-hidden">
                      <div className="h-full w-1/3 bg-[#095c7b] animate-[pulse_1s_ease-in-out_infinite] rounded-full" />
                    </div>
                  )}
                  {remoteInvoicesLoading && paginatedInvoices.length > 0 && (
                    <div className="sticky top-12 z-20 flex justify-center pointer-events-none h-0">
                      <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/95 border border-[#095c7b]/25 shadow-md text-xs font-semibold text-[#095c7b] backdrop-blur-sm">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#095c7b]" />
                        <span>Sorting &amp; updating invoices...</span>
                      </div>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/95 border-b border-slate-200">
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="w-10 py-3 px-2" />
                          {renderInvoiceSortHead('Entry ID', 'id', 'left')}
                          {renderInvoiceSortHead('Document ID', 'documentId', 'left')}
                          {renderInvoiceSortHead('Date', 'invoiceDate', 'left')}
                          {renderInvoiceSortHead('Customer', 'customerName', 'left')}
                          {renderInvoiceSortHead('State', 'state', 'left')}
                          {renderInvoiceSortHead('Franchisee', 'franchiseeName', 'left')}
                          {renderInvoiceSortHead('Type', 'invoiceType', 'left')}
                          {renderInvoiceSortHead('Status', 'status', 'left')}
                          {renderInvoiceSortHead('Lines', 'lineItemsCount', 'right')}
                          {renderInvoiceSortHead('Subtotal (Ex GST)', 'subtotalExGst', 'right')}
                          {renderInvoiceSortHead('GST', 'gstAmount', 'right')}
                          {renderInvoiceSortHead('Total (Inc GST)', 'totalIncGst', 'right')}
                          {renderInvoiceSortHead('Commission (Ex GST)', 'commissionExGst', 'right')}
                          {renderInvoiceSortHead('Retained Margin', 'retainedExGst', 'right')}
                        </TableRow>
                      </TableHeader>
                      <TableBody
                        className={`divide-y divide-slate-100 transition-opacity duration-150 ${remoteInvoicesLoading && paginatedInvoices.length > 0
                          ? 'opacity-50 pointer-events-none'
                          : 'opacity-100'
                          }`}
                      >
                        {remoteInvoicesLoading && paginatedInvoices.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={15} className="text-center py-12 text-sm text-slate-500">
                              <div className="inline-flex items-center gap-2">
                                <Loader2 className="w-4 h-4 animate-spin text-[#095c7b]" />
                                <span>Loading invoices &amp; line items...</span>
                              </div>
                            </TableCell>
                          </TableRow>
                        ) : remoteInvoicesError && paginatedInvoices.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={15} className="text-center py-10 text-sm text-rose-600">
                              <div className="flex flex-col items-center gap-2">
                                <span>{remoteInvoicesError}</span>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setRemoteInvoicesReloadTick((t) => t + 1)}
                                  className="h-7 text-xs"
                                >
                                  Retry
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ) : paginatedInvoices.length === 0 ? (
                          <TableRow>
                            <TableCell
                              colSpan={15}
                              className="text-center py-10 text-sm text-slate-500"
                            >
                              No ledger entries match your search or filter criteria.
                            </TableCell>
                          </TableRow>
                        ) : (
                          paginatedInvoices.map((inv: InvoiceLedgerRow, idx: number) => {
                            const isCreditMemoRow = inv.entryType === 'credit_memo';
                            const isJournalRow = inv.entryType === 'journal';
                            const rowKey = `${inv.entryType || 'invoice'}-${inv.id || inv.documentId || idx}`;
                            const isExpanded = expandedInvoiceIds.has(rowKey);
                            const sumQty = inv.lineItems.reduce((acc, li) => acc + li.qty, 0);
                            const sumLinesEx = inv.lineItems.reduce((acc, li) => acc + li.lineTotalExGst, 0);
                            const sumCommEx = inv.lineItems.reduce((acc, li) => acc + li.commissionTotalExGst, 0);
                            const sumRetainedEx = inv.lineItems.reduce((acc, li) => acc + li.retainedExGst, 0);

                            return (
                              <React.Fragment key={rowKey}>
                                <TableRow
                                  onClick={() => toggleInvoiceExpanded(rowKey)}
                                  className={`cursor-pointer transition-colors ${isExpanded
                                    ? isCreditMemoRow
                                      ? 'bg-rose-50/80'
                                      : isJournalRow
                                        ? 'bg-amber-50/80'
                                        : 'bg-[#095c7b]/[0.04]'
                                    : isCreditMemoRow
                                      ? 'bg-rose-50/40 hover:bg-rose-50/70'
                                      : isJournalRow
                                        ? 'bg-amber-50/40 hover:bg-amber-50/70'
                                        : 'hover:bg-slate-50/80'
                                    }`}
                                >
                                  <TableCell className="py-2.5 px-2 text-center">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleInvoiceExpanded(rowKey);
                                      }}
                                      aria-label={isExpanded ? 'Collapse line items' : 'Expand line items'}
                                      className="p-1 rounded-md text-slate-500 hover:text-[#095c7b] hover:bg-slate-100 transition-colors"
                                    >
                                      {isExpanded ? (
                                        <ChevronDown className="w-4 h-4 text-[#095c7b]" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4" />
                                      )}
                                    </button>
                                  </TableCell>
                                  <TableCell className="font-mono text-xs text-slate-600 py-2.5 px-3 whitespace-nowrap">
                                    <div className="flex items-center gap-1.5">
                                      <Badge
                                        variant="outline"
                                        className={`text-[10px] font-semibold px-1.5 py-0 ${isCreditMemoRow
                                          ? 'bg-rose-100 text-rose-800 border-rose-200'
                                          : isJournalRow
                                            ? 'bg-amber-100 text-amber-800 border-amber-200'
                                            : 'bg-slate-100 text-slate-700 border-slate-200'
                                          }`}
                                      >
                                        {isCreditMemoRow ? 'CM' : isJournalRow ? 'JNL' : 'INV'}
                                      </Badge>
                                      <span className="truncate max-w-[110px]" title={inv.id}>
                                        {inv.id || '—'}
                                      </span>
                                    </div>
                                  </TableCell>
                                  <TableCell className="font-semibold text-sm py-2.5 px-3 whitespace-nowrap tabular-nums">
                                    <div className={isCreditMemoRow ? 'text-rose-800' : isJournalRow ? 'text-amber-900' : 'text-slate-900'}>
                                      {inv.documentId || '—'}
                                    </div>
                                    {isCreditMemoRow && inv.linkedInvoiceDocumentId && (
                                      <div className="text-[10px] font-normal text-rose-600/80">
                                        &crarr; Ref: {inv.linkedInvoiceDocumentId}
                                      </div>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-sm text-slate-600 py-2.5 px-3 whitespace-nowrap tabular-nums">
                                    {inv.invoiceDate ? formatCancellationDate(inv.invoiceDate) : '—'}
                                  </TableCell>
                                  <TableCell className="font-medium text-slate-900 text-sm max-w-[220px] py-2.5 px-3" title={inv.customerName}>
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      <span className="truncate">{inv.customerName}</span>
                                    </div>
                                  </TableCell>
                                  <TableCell className="py-2.5 px-3 whitespace-nowrap">
                                    <Badge variant="outline" className="text-[11px] font-medium border-slate-200 text-slate-700 bg-white">
                                      {inv.state}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-sm text-slate-700 py-2.5 px-3 whitespace-nowrap">
                                    {inv.franchiseeName}
                                  </TableCell>
                                  <TableCell className="py-2.5 px-3 whitespace-nowrap">
                                    <Badge
                                      variant="outline"
                                      className={`text-[11px] font-medium ${isCreditMemoRow
                                        ? 'border-rose-200 text-rose-700 bg-rose-50'
                                        : 'border-slate-200 text-slate-700 bg-white'
                                        }`}
                                    >
                                      {inv.invoiceType}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="py-2.5 px-3 whitespace-nowrap">
                                    <Badge
                                      variant="outline"
                                      className={`text-[11px] font-medium ${getInvoiceStatusBadgeClass(inv.status, inv.isPaid)}`}
                                    >
                                      {inv.status}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-right py-2.5 px-3 tabular-nums">
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${isCreditMemoRow
                                        ? 'bg-rose-100 text-rose-700'
                                        : 'bg-[#095c7b]/10 text-[#095c7b]'
                                        }`}
                                    >
                                      {inv.lineItemsCount}
                                    </span>
                                  </TableCell>
                                  <TableCell
                                    className={`text-right font-semibold text-sm tabular-nums py-2.5 px-3 whitespace-nowrap ${isCreditMemoRow ? 'text-rose-700' : 'text-slate-900'
                                      }`}
                                  >
                                    {formatSignedAud(inv.subtotalExGst)}
                                  </TableCell>
                                  <TableCell
                                    className={`text-right text-sm tabular-nums py-2.5 px-3 whitespace-nowrap ${isCreditMemoRow ? 'text-rose-600' : 'text-slate-600'
                                      }`}
                                  >
                                    {formatSignedAud(inv.gstAmount)}
                                  </TableCell>
                                  <TableCell
                                    className={`text-right font-medium text-sm tabular-nums py-2.5 px-3 whitespace-nowrap ${isCreditMemoRow ? 'text-rose-700' : 'text-slate-800'
                                      }`}
                                  >
                                    {formatSignedAud(inv.totalIncGst)}
                                  </TableCell>
                                  <TableCell
                                    className={`text-right font-semibold text-sm tabular-nums py-2.5 px-3 whitespace-nowrap ${isCreditMemoRow ? 'text-rose-700' : 'text-emerald-700'
                                      }`}
                                  >
                                    {formatSignedAud(inv.commissionExGst)}
                                  </TableCell>
                                  <TableCell
                                    className={`text-right font-medium text-sm tabular-nums py-2.5 px-3 whitespace-nowrap ${isCreditMemoRow ? 'text-rose-700' : 'text-[#095c7b]'
                                      }`}
                                  >
                                    {formatSignedAud(inv.retainedExGst)}
                                  </TableCell>
                                </TableRow>

                                {isExpanded && (
                                  <TableRow className="bg-slate-50/70 hover:bg-slate-50/70">
                                    <TableCell colSpan={15} className="p-3 sm:px-6 sm:py-3">
                                      <div className="rounded-lg border border-slate-200/80 bg-white overflow-hidden shadow-xs">
                                        <Table>
                                          <TableHeader className="bg-slate-50 border-b border-slate-200/80">
                                            <TableRow className="hover:bg-transparent">
                                              <TableHead className="w-10 text-center text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">#</TableHead>
                                              <TableHead className="text-left text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">
                                                {isJournalRow ? 'GL Account & Memo' : 'Item / Service'}
                                              </TableHead>
                                              <TableHead className="text-left text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">
                                                {isJournalRow ? 'Account Class' : 'Category'}
                                              </TableHead>
                                              <TableHead className="text-right text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">
                                                {isJournalRow ? 'Debit' : 'Qty'}
                                              </TableHead>
                                              <TableHead className="text-right text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">
                                                {isJournalRow ? 'Credit' : 'Unit Rate (Ex GST)'}
                                              </TableHead>
                                              <TableHead className="text-right text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">
                                                {isJournalRow ? 'Net Impact (Ex GST)' : 'Line Total (Ex GST)'}
                                              </TableHead>
                                              <TableHead className="text-right text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">Commission (Ex GST)</TableHead>
                                              <TableHead className="text-right text-[10px] uppercase tracking-wider font-semibold text-slate-500 py-2 px-3">Retained Margin</TableHead>
                                            </TableRow>
                                          </TableHeader>
                                          <TableBody className="divide-y divide-slate-100">
                                            {inv.lineItems.map((li, liIdx) => (
                                              <TableRow
                                                key={`${rowKey}-li-${liIdx}`}
                                                className={
                                                  li.isCreditMemo
                                                    ? 'bg-rose-50/40 hover:bg-rose-50/60'
                                                    : li.isJournal
                                                      ? 'bg-amber-50/30 hover:bg-amber-50/60'
                                                      : 'hover:bg-slate-50/60'
                                                }
                                              >
                                                <TableCell className="text-center text-xs text-slate-400 tabular-nums py-2 px-3">
                                                  {liIdx + 1}
                                                </TableCell>
                                                <TableCell
                                                  className={`text-xs font-medium py-2 px-3 ${li.isCreditMemo ? 'text-rose-700' : 'text-slate-800'
                                                    }`}
                                                >
                                                  <div>{li.itemName}</div>
                                                  {li.isJournal && li.memo ? (
                                                    <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                                                      {li.memo}
                                                    </div>
                                                  ) : li.itemCode ? (
                                                    <span className="ml-1.5 text-[11px] text-slate-400">
                                                      ({li.itemCode})
                                                    </span>
                                                  ) : null}
                                                </TableCell>
                                                <TableCell className="py-2 px-3 whitespace-nowrap">
                                                  <Badge
                                                    variant="outline"
                                                    className={`text-[10px] font-medium ${li.isCreditMemo
                                                      ? 'border-rose-200 text-rose-700 bg-rose-50'
                                                      : li.isJournal
                                                        ? 'border-amber-200 text-amber-800 bg-amber-50'
                                                        : 'border-slate-200 text-slate-600 bg-slate-50'
                                                      }`}
                                                  >
                                                    {li.category}
                                                  </Badge>
                                                </TableCell>
                                                <TableCell className="text-right text-xs text-slate-700 tabular-nums py-2 px-3">
                                                  {li.isJournal
                                                    ? (li.debit ? formatSignedAud(li.debit) : '—')
                                                    : li.qty.toLocaleString('en-AU')}
                                                </TableCell>
                                                <TableCell
                                                  className={`text-right text-xs tabular-nums py-2 px-3 whitespace-nowrap ${li.isCreditMemo ? 'text-rose-700' : 'text-slate-600'
                                                    }`}
                                                >
                                                  {li.isJournal
                                                    ? (li.credit ? formatSignedAud(li.credit) : '—')
                                                    : formatSignedAud(li.unitRateExGst)}
                                                </TableCell>
                                                <TableCell
                                                  className={`text-right text-xs font-semibold tabular-nums py-2 px-3 whitespace-nowrap ${li.isCreditMemo ? 'text-rose-700' : 'text-slate-900'
                                                    }`}
                                                >
                                                  {formatSignedAud(li.lineTotalExGst)}
                                                </TableCell>
                                                <TableCell
                                                  className={`text-right text-xs font-medium tabular-nums py-2 px-3 whitespace-nowrap ${li.isCreditMemo ? 'text-rose-700' : 'text-emerald-700'
                                                    }`}
                                                >
                                                  {formatSignedAud(li.commissionTotalExGst)}
                                                </TableCell>
                                                <TableCell
                                                  className={`text-right text-xs font-medium tabular-nums py-2 px-3 whitespace-nowrap ${li.isCreditMemo ? 'text-rose-700' : 'text-[#095c7b]'
                                                    }`}
                                                >
                                                  {formatSignedAud(li.retainedExGst)}
                                                </TableCell>
                                              </TableRow>
                                            ))}
                                            {(inv.lineItems.length > 1 ||
                                              inv.lineItems.some((li) => li.isCreditMemo)) && (
                                                <TableRow className="bg-slate-50/90 font-semibold border-t border-slate-200">
                                                  <TableCell colSpan={3} className="text-right text-[11px] uppercase tracking-wider text-slate-500 py-2 px-3">
                                                    Line Items Total
                                                  </TableCell>
                                                  <TableCell className="text-right text-xs text-slate-800 tabular-nums py-2 px-3">
                                                    {sumQty.toLocaleString('en-AU')}
                                                  </TableCell>
                                                  <TableCell className="py-2 px-3" />
                                                  <TableCell className="text-right text-xs text-slate-900 tabular-nums py-2 px-3 whitespace-nowrap">
                                                    {formatSignedAud(sumLinesEx)}
                                                  </TableCell>
                                                  <TableCell className="text-right text-xs text-emerald-700 tabular-nums py-2 px-3 whitespace-nowrap">
                                                    {formatSignedAud(sumCommEx)}
                                                  </TableCell>
                                                  <TableCell className="text-right text-xs text-[#095c7b] tabular-nums py-2 px-3 whitespace-nowrap">
                                                    {formatSignedAud(sumRetainedEx)}
                                                  </TableCell>
                                                </TableRow>
                                              )}
                                          </TableBody>
                                        </Table>
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                )}
                              </React.Fragment>
                            );
                          })
                        )}
                        {paginatedInvoices.length > 0 && (
                          <>
                            {ledgerEntryType === 'all' && (remoteInvoicesTotals.creditMemosCount ?? 0) > 0 && (
                              <>
                                <TableRow className="bg-slate-50/70 hover:bg-slate-50/70 border-t-2 border-slate-200 text-xs">
                                  <TableCell colSpan={10} className="text-right font-semibold uppercase tracking-wider text-slate-500 py-2 px-3">
                                    Gross Invoices ({(remoteInvoicesTotals.invoicesCount ?? 0).toLocaleString()})
                                  </TableCell>
                                  <TableCell className="text-right font-semibold text-slate-800 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(remoteInvoicesTotals.grossSubtotalExGst ?? 0)}
                                  </TableCell>
                                  <TableCell className="text-right text-slate-600 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(remoteInvoicesTotals.grossGstAmount ?? 0)}
                                  </TableCell>
                                  <TableCell className="text-right font-medium text-slate-800 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(remoteInvoicesTotals.grossTotalIncGst ?? 0)}
                                  </TableCell>
                                  <TableCell className="text-right font-semibold text-emerald-700 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(remoteInvoicesTotals.grossCommissionExGst ?? 0)}
                                  </TableCell>
                                  <TableCell className="text-right font-medium text-[#095c7b] tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(remoteInvoicesTotals.grossRetainedExGst ?? 0)}
                                  </TableCell>
                                </TableRow>
                                <TableRow className="bg-rose-50/50 hover:bg-rose-50/50 text-xs">
                                  <TableCell colSpan={10} className="text-right font-semibold uppercase tracking-wider text-rose-700 py-2 px-3">
                                    Less: Credit Memos ({(remoteInvoicesTotals.creditMemosCount ?? 0).toLocaleString()})
                                  </TableCell>
                                  <TableCell className="text-right font-semibold text-rose-700 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(-(remoteInvoicesTotals.creditMemosExGst ?? 0))}
                                  </TableCell>
                                  <TableCell className="text-right text-rose-600 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(-(remoteInvoicesTotals.creditMemosGstAmount ?? 0))}
                                  </TableCell>
                                  <TableCell className="text-right font-medium text-rose-700 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(-(remoteInvoicesTotals.creditMemosIncGst ?? 0))}
                                  </TableCell>
                                  <TableCell className="text-right font-semibold text-rose-700 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(-(remoteInvoicesTotals.creditMemosCommissionExGst ?? 0))}
                                  </TableCell>
                                  <TableCell className="text-right font-medium text-rose-700 tabular-nums py-2 px-3 whitespace-nowrap">
                                    {formatSignedAud(-(remoteInvoicesTotals.creditMemosRetainedExGst ?? 0))}
                                  </TableCell>
                                </TableRow>
                              </>
                            )}
                            {ledgerEntryType === 'all' && !isFranchiseeView && (remoteInvoicesTotals.journalsCount ?? 0) > 0 && (
                              <TableRow className="bg-amber-50/50 hover:bg-amber-50/50 text-xs">
                                <TableCell colSpan={10} className="text-right font-semibold uppercase tracking-wider text-amber-800 py-2 px-3">
                                  Manual Journals ({(remoteInvoicesTotals.journalsCount ?? 0).toLocaleString()})
                                </TableCell>
                                <TableCell className={`text-right font-semibold tabular-nums py-2 px-3 whitespace-nowrap ${(remoteInvoicesTotals.journalsNetExGst ?? 0) < 0 ? 'text-rose-700' : 'text-amber-800'}`}>
                                  {formatSignedAud(remoteInvoicesTotals.journalsNetExGst ?? 0)}
                                </TableCell>
                                <TableCell className="text-right text-slate-500 tabular-nums py-2 px-3 whitespace-nowrap">
                                  $0.00
                                </TableCell>
                                <TableCell className={`text-right font-medium tabular-nums py-2 px-3 whitespace-nowrap ${(remoteInvoicesTotals.journalsNetExGst ?? 0) < 0 ? 'text-rose-700' : 'text-amber-800'}`}>
                                  {formatSignedAud(remoteInvoicesTotals.journalsNetExGst ?? 0)}
                                </TableCell>
                                <TableCell className="text-right text-slate-500 tabular-nums py-2 px-3 whitespace-nowrap">
                                  $0.00
                                </TableCell>
                                <TableCell className={`text-right font-medium tabular-nums py-2 px-3 whitespace-nowrap ${(remoteInvoicesTotals.journalsNetExGst ?? 0) < 0 ? 'text-rose-700' : 'text-amber-800'}`}>
                                  {formatSignedAud(remoteInvoicesTotals.journalsNetExGst ?? 0)}
                                </TableCell>
                              </TableRow>
                            )}
                            <TableRow className="bg-slate-100/90 hover:bg-slate-100/90 border-t-2 border-slate-300 font-bold">
                              <TableCell colSpan={9} className="text-right text-xs uppercase tracking-wider text-slate-700 py-3 px-3">
                                {ledgerEntryType === 'credit_memo'
                                  ? `Credit Memos Total (${totalInvoicesMatchingCount.toLocaleString()})`
                                  : ledgerEntryType === 'invoice'
                                    ? `Gross Invoices Total (${totalInvoicesMatchingCount.toLocaleString()})`
                                    : ledgerEntryType === 'journal'
                                      ? `Manual Journals Total (${totalInvoicesMatchingCount.toLocaleString()})`
                                      : `Net P&L Ledger Total (${totalInvoicesMatchingCount.toLocaleString()} Entries)`}
                              </TableCell>
                              <TableCell className="text-right text-slate-700 text-xs tabular-nums py-3 px-3 whitespace-nowrap">
                                {remoteInvoicesTotals.lineItemsCount.toLocaleString('en-AU')} lines
                              </TableCell>
                              <TableCell
                                className={`text-right text-sm tabular-nums py-3 px-3 whitespace-nowrap ${remoteInvoicesTotals.subtotalExGst < 0 ? 'text-rose-700' : 'text-slate-900'
                                  }`}
                              >
                                {formatSignedAud(remoteInvoicesTotals.subtotalExGst)}
                              </TableCell>
                              <TableCell
                                className={`text-right text-sm tabular-nums py-3 px-3 whitespace-nowrap ${remoteInvoicesTotals.gstAmount < 0 ? 'text-rose-600' : 'text-slate-700'
                                  }`}
                              >
                                {formatSignedAud(remoteInvoicesTotals.gstAmount)}
                              </TableCell>
                              <TableCell
                                className={`text-right text-sm tabular-nums py-3 px-3 whitespace-nowrap ${remoteInvoicesTotals.totalIncGst < 0 ? 'text-rose-700' : 'text-slate-900'
                                  }`}
                              >
                                {formatSignedAud(remoteInvoicesTotals.totalIncGst)}
                              </TableCell>
                              <TableCell
                                className={`text-right text-sm tabular-nums py-3 px-3 whitespace-nowrap ${remoteInvoicesTotals.commissionExGst < 0 ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                              >
                                {formatSignedAud(remoteInvoicesTotals.commissionExGst)}
                              </TableCell>
                              <TableCell
                                className={`text-right text-sm tabular-nums py-3 px-3 whitespace-nowrap ${remoteInvoicesTotals.retainedExGst < 0 ? 'text-rose-700' : 'text-[#095c7b]'
                                  }`}
                              >
                                {formatSignedAud(remoteInvoicesTotals.retainedExGst)}
                              </TableCell>
                            </TableRow>
                          </>
                        )}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Invoice Ledger Pagination Bar */}
                  {totalInvoicesMatchingCount > 0 && (invoicePageSize < 999999 || totalInvoicePages > 1) && (() => {
                    const effectivePageSize =
                      invoicePageSize >= 999999 ? remoteInvoicesEffectivePageSize : invoicePageSize;
                    return (
                      <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-slate-100 gap-3 no-print bg-slate-50/50">
                        <p className="text-xs text-slate-500">
                          Showing{' '}
                          <span className="font-semibold text-slate-800">
                            {((invoicePage - 1) * effectivePageSize + 1).toLocaleString()}
                          </span>{' '}
                          to{' '}
                          <span className="font-semibold text-slate-800">
                            {Math.min(invoicePage * effectivePageSize, totalInvoicesMatchingCount).toLocaleString()}
                          </span>{' '}
                          of{' '}
                          <span className="font-semibold text-slate-800">
                            {totalInvoicesMatchingCount.toLocaleString()}
                          </span>{' '}
                          ledger entries
                        </p>

                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setInvoicePage((p) => Math.max(1, p - 1))}
                            disabled={invoicePage <= 1}
                            className="h-8 text-xs bg-white text-slate-700 border-slate-200"
                          >
                            <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                            Previous
                          </Button>
                          <span className="text-xs text-slate-600 px-2 font-medium">
                            Page {invoicePage} of {totalInvoicePages}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setInvoicePage((p) => Math.min(totalInvoicePages, p + 1))}
                            disabled={invoicePage >= totalInvoicePages}
                            className="h-8 text-xs bg-white text-slate-700 border-slate-200"
                          >
                            Next
                            <ChevronRight className="w-3.5 h-3.5 ml-1" />
                          </Button>
                        </div>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB: Partner Programs (Secure Cash, NeoPost, Iron Mountain, Dashback, Standard BAU) */}
            <TabsContent value="partnerPrograms" className="space-y-4">
              {/* Visual Analytics Grid for Partner Programs */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Donut Chart */}
                <Card className="lg:col-span-5 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-4 border-b border-slate-100 pb-2">
                    <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <PieChart className="w-4 h-4 text-emerald-600" />
                      Partner Channel Revenue Split
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Share of total customer invoicing across programs
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4">
                    <div className="relative h-56 w-full flex items-center justify-center">
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Pie
                            data={partnerChannelChartData}
                            cx="50%"
                            cy="50%"
                            innerRadius={55}
                            outerRadius={80}
                            paddingAngle={4}
                            dataKey="value"
                            nameKey="name"
                          >
                            {partnerChannelChartData.map((entry, index) => (
                              <Cell key={`partner-cell-${index}`} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                            ))}
                          </Pie>
                          <Tooltip content={renderFinancialTooltip} />
                        </RechartsPieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Total</span>
                        <span className="text-base font-black text-slate-900">
                          ${data.kpis.totalInvoicedExGst >= 1000
                            ? `${(data.kpis.totalInvoicedExGst / 1000).toFixed(1)}k`
                            : data.kpis.totalInvoicedExGst.toFixed(0)}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Comparative Bar Chart: Invoiced vs Retained */}
                <Card className="lg:col-span-7 bg-white border-slate-200/80 shadow-sm rounded-xl overflow-hidden">
                  <CardHeader className="p-4 border-b border-slate-100 pb-2">
                    <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-[#095c7b]" />
                      Gross Billed vs Retained Franchisor Margin
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Channel profitability and network commission impact
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4">
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={partnerChannelChartData}
                          margin={{ top: 10, right: 15, left: 0, bottom: 20 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                          <XAxis
                            dataKey="name"
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <YAxis
                            tick={{ fill: '#64748b', fontSize: 10 }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                            tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                          />
                          <Tooltip content={renderFinancialTooltip} />
                          <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: '8px', fontSize: '11px' }} />
                          <Bar dataKey="value" fill="#095c7b" name="Gross Invoiced (Ex GST)" radius={[4, 4, 0, 0]} maxBarSize={32} />
                          <Bar dataKey="retainedExGst" fill="#10b981" name="Retained Margin" radius={[4, 4, 0, 0]} maxBarSize={32} />
                          <Bar dataKey="commissionExGst" fill="#cbd5e1" name="Commission Cost" radius={[4, 4, 0, 0]} maxBarSize={32} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Partner Channel Overview Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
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
                            Cash Services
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

                {/* 4. Dashback */}
                {(() => {
                  const db = data.byPartnerChannel?.find((p) => p.channel === 'Dashback');
                  return (
                    <Card className="bg-white border-purple-200 shadow-sm rounded-xl overflow-hidden hover:shadow-md transition-shadow">
                      <div className="h-1.5 bg-purple-500 w-full" />
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-purple-800 flex items-center gap-1.5">
                            <Briefcase className="w-4 h-4 text-purple-600" />
                            Dashback
                          </span>
                          <Badge className="bg-purple-100 text-purple-900 border-purple-200 text-[10px] font-semibold">
                            Lost Property
                          </Badge>
                        </div>
                        <CardTitle className="text-2xl font-extrabold text-slate-900 mt-2">
                          ${(useGstInc ? (db?.totalInvoicedIncGst || 0) : (db?.totalInvoicedExGst || 0)).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-500">
                          {db?.shareOfTotalPercent || 0}% of national billing &bull; {db?.invoicesCount || 0} invoices
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Active Clients:</span>
                          <span className="font-semibold text-slate-900">{db?.customersCount || 0}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Commission Bills:</span>
                          <span className="font-semibold text-emerald-700">
                            ${(db?.totalCommissionExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Retained Margin:</span>
                          <span className="font-semibold text-[#095c7b]">
                            ${(db?.franchisorRetainedExGst || 0).toLocaleString('en-AU', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600 pt-1 border-t border-slate-100">
                          <span>Effective Margin:</span>
                          <Badge className="bg-purple-50 text-purple-800 text-[11px] font-semibold">
                            {db?.marginPercent || 0}%
                          </Badge>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })()}

                {/* 5. Standard / Direct (BAU) */}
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
                    Comparison of Secure Cash, NeoPost, Iron Mountain, Dashback, and Standard customer invoicing and franchisee commission settlements.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          {(() => {
                            const onSort = makeSortHandler(partnerSortField, partnerSortAsc, setPartnerSortField, setPartnerSortAsc, ['channel']);
                            return (
                              <>
                                {renderGenericSortHead('Partner Program / Channel', 'channel', partnerSortField, partnerSortAsc, onSort, 'left')}
                                {renderGenericSortHead('Active Clients', 'customersCount', partnerSortField, partnerSortAsc, onSort, 'center')}
                                {renderGenericSortHead('Invoices', 'invoicesCount', partnerSortField, partnerSortAsc, onSort, 'center')}
                                {renderGenericSortHead('Total Invoiced (Ex GST)', 'totalInvoicedExGst', partnerSortField, partnerSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Total Invoiced (Inc GST)', 'totalInvoicedIncGst', partnerSortField, partnerSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Commission Bills (Ex GST)', 'totalCommissionExGst', partnerSortField, partnerSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Retained Franchisor Margin', 'franchisorRetainedExGst', partnerSortField, partnerSortAsc, onSort, 'right')}
                                {renderGenericSortHead('Effective Margin', 'marginPercent', partnerSortField, partnerSortAsc, onSort, 'right')}
                                {renderGenericSortHead('National Share', 'shareOfTotalPercent', partnerSortField, partnerSortAsc, onSort, 'right', 'w-28')}
                              </>
                            );
                          })()}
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
                          sortedPartnerChannels.map((p) => (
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
                                  ) : p.channel === 'Dashback' ? (
                                    <span className="p-1.5 rounded-lg bg-purple-100 text-purple-800">
                                      <Briefcase className="w-4 h-4" />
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
                                        ? 'Secure cash in transit & branch deposit transport'
                                        : p.channel === 'NeoPost'
                                          ? 'Postage equipment, franking meters & supplies'
                                          : p.channel === 'Iron Mountain'
                                            ? 'Document archive, shredding & record storage'
                                            : p.channel === 'Dashback'
                                              ? 'Lost property & item return logistics'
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
                                      className={`h-full rounded-full ${p.channel === 'Secure Cash'
                                        ? 'bg-emerald-500'
                                        : p.channel === 'NeoPost'
                                          ? 'bg-blue-500'
                                          : p.channel === 'Iron Mountain'
                                            ? 'bg-amber-500'
                                            : p.channel === 'Dashback'
                                              ? 'bg-purple-500'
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
                        {data.byPartnerChannel && data.byPartnerChannel.length > 0 && (() => {
                          const list = data.byPartnerChannel;
                          const totCust = list.reduce((acc, p) => acc + p.customersCount, 0);
                          const totInv = list.reduce((acc, p) => acc + p.invoicesCount, 0);
                          const totEx = list.reduce((acc, p) => acc + p.totalInvoicedExGst, 0);
                          const totInc = list.reduce((acc, p) => acc + p.totalInvoicedIncGst, 0);
                          const totComm = list.reduce((acc, p) => acc + p.totalCommissionExGst, 0);
                          const totRet = list.reduce((acc, p) => acc + p.franchisorRetainedExGst, 0);
                          const totMargin = totEx > 0 ? Math.round((totRet / totEx) * 1000) / 10 : 0;
                          const totShare = Math.round(list.reduce((acc, p) => acc + p.shareOfTotalPercent, 0) * 10) / 10;
                          return (
                            <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                              <TableCell className="text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                                Total ({list.length} Channels)
                              </TableCell>
                              <TableCell className="text-center text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totCust.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-center text-sm text-slate-800 tabular-nums py-3 px-3">
                                {totInv.toLocaleString('en-AU')}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-900 tabular-nums py-3 px-3">
                                ${totEx.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-slate-700 tabular-nums py-3 px-3">
                                ${totInc.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-emerald-700 tabular-nums py-3 px-3">
                                ${totComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right text-sm text-[#095c7b] tabular-nums py-3 px-3">
                                ${totRet.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right py-3 px-3">
                                <Badge className="bg-slate-200 text-slate-900 text-[11px] font-bold border-slate-300">
                                  {totMargin}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-slate-800 tabular-nums py-3 px-3">
                                {totShare}%
                              </TableCell>
                            </TableRow>
                          );
                        })()}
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
                    Invoices are automatically tagged based on customer profile tags (<code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">specialCustomerType</code>), company name prefixes (<code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">SC -</code>, <code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">NP -</code>, <code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">IM -</code>, <code className="bg-slate-100 px-1 py-0.5 rounded text-[11px]">Dashback -</code>), and specific billing line item classifications. Use the Partner Program filter in the top toolbar to isolate any partner channel across all dashboard views.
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
                          variant={appliedFilters.comparisonMode === 'mom' ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => applyFilters((prev) => ({ ...prev, comparisonMode: 'mom' }))}
                          className={`text-xs h-7 px-2.5 ${appliedFilters.comparisonMode === 'mom' ? 'bg-[#095c7b] text-white' : 'text-slate-600'}`}
                        >
                          Month-on-Month
                        </Button>
                        <Button
                          variant={appliedFilters.comparisonMode === 'qoq' ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => applyFilters((prev) => ({ ...prev, comparisonMode: 'qoq' }))}
                          className={`text-xs h-7 px-2.5 ${appliedFilters.comparisonMode === 'qoq' ? 'bg-[#095c7b] text-white' : 'text-slate-600'}`}
                        >
                          Quarter-on-Quarter
                        </Button>
                        <Button
                          variant={appliedFilters.comparisonMode === 'yoy' ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => applyFilters((prev) => ({ ...prev, comparisonMode: 'yoy' }))}
                          className={`text-xs h-7 px-2.5 ${appliedFilters.comparisonMode === 'yoy' ? 'bg-[#095c7b] text-white' : 'text-slate-600'}`}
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
                              {(() => {
                                const onSort = makeSortHandler(expandingSortField, expandingSortAsc, setExpandingSortField, setExpandingSortAsc, ['customerName', 'state']);
                                return (
                                  <>
                                    {renderGenericSortHead('Customer', 'customerName', expandingSortField, expandingSortAsc, onSort, 'left')}
                                    {renderGenericSortHead('State', 'state', expandingSortField, expandingSortAsc, onSort, 'left')}
                                    {renderGenericSortHead('Prior Spend', 'priorInvoicedExGst', expandingSortField, expandingSortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Current Spend', 'currentInvoicedExGst', expandingSortField, expandingSortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Growth ($ / %)', 'deltaExGst', expandingSortField, expandingSortAsc, onSort, 'right')}
                                  </>
                                );
                              })()}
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
                              sortedExpandingAccounts.map((a) => (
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
                            {data.periodComparison.topExpandingAccounts.length > 0 && (() => {
                              const list = data.periodComparison!.topExpandingAccounts;
                              const totPrior = list.reduce((acc, a) => acc + a.priorInvoicedExGst, 0);
                              const totCurr = list.reduce((acc, a) => acc + a.currentInvoicedExGst, 0);
                              const totDelta = list.reduce((acc, a) => acc + a.deltaExGst, 0);
                              return (
                                <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold text-xs">
                                  <TableCell colSpan={2} className="text-right uppercase tracking-wider text-slate-600 py-2.5 px-3">
                                    Total ({list.length})
                                  </TableCell>
                                  <TableCell className="text-right text-slate-700 tabular-nums py-2.5 px-3">
                                    ${totPrior.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right text-slate-900 tabular-nums py-2.5 px-3">
                                    ${totCurr.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right text-emerald-700 tabular-nums py-2.5 px-3">
                                    +${totDelta.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                </TableRow>
                              );
                            })()}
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
                              {(() => {
                                const onSort = makeSortHandler(contractingSortField, contractingSortAsc, setContractingSortField, setContractingSortAsc, ['customerName', 'state']);
                                return (
                                  <>
                                    {renderGenericSortHead('Customer', 'customerName', contractingSortField, contractingSortAsc, onSort, 'left')}
                                    {renderGenericSortHead('State', 'state', contractingSortField, contractingSortAsc, onSort, 'left')}
                                    {renderGenericSortHead('Prior Spend', 'priorInvoicedExGst', contractingSortField, contractingSortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Current Spend', 'currentInvoicedExGst', contractingSortField, contractingSortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Drop ($ / %)', 'deltaExGst', contractingSortField, contractingSortAsc, onSort, 'right')}
                                  </>
                                );
                              })()}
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
                              sortedContractingAccounts.map((a) => (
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
                            {data.periodComparison.topContractingAccounts.length > 0 && (() => {
                              const list = data.periodComparison!.topContractingAccounts;
                              const totPrior = list.reduce((acc, a) => acc + a.priorInvoicedExGst, 0);
                              const totCurr = list.reduce((acc, a) => acc + a.currentInvoicedExGst, 0);
                              const totDelta = list.reduce((acc, a) => acc + Math.abs(a.deltaExGst), 0);
                              return (
                                <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold text-xs">
                                  <TableCell colSpan={2} className="text-right uppercase tracking-wider text-slate-600 py-2.5 px-3">
                                    Total ({list.length})
                                  </TableCell>
                                  <TableCell className="text-right text-slate-700 tabular-nums py-2.5 px-3">
                                    ${totPrior.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right text-slate-900 tabular-nums py-2.5 px-3">
                                    ${totCurr.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right text-rose-700 tabular-nums py-2.5 px-3">
                                    -${totDelta.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                </TableRow>
                              );
                            })()}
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
                              {(() => {
                                const onSort = makeSortHandler(quarterlySortField, quarterlySortAsc, setQuarterlySortField, setQuarterlySortAsc, ['quarter']);
                                return (
                                  <>
                                    {renderGenericSortHead('Fiscal Quarter', 'quarter', quarterlySortField, quarterlySortAsc, onSort, 'left')}
                                    {renderGenericSortHead('Total Invoiced (Ex GST)', 'invoicedExGst', quarterlySortField, quarterlySortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Commission Bills (Ex GST)', 'commissionExGst', quarterlySortField, quarterlySortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Retained Franchisor Margin', 'retainedExGst', quarterlySortField, quarterlySortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Effective Margin', 'marginPercent', quarterlySortField, quarterlySortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Invoice Volume', 'invoicesCount', quarterlySortField, quarterlySortAsc, onSort, 'right')}
                                    {renderGenericSortHead('Sequential QoQ Growth', 'qoqGrowthPercent', quarterlySortField, quarterlySortAsc, onSort, 'right')}
                                  </>
                                );
                              })()}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {sortedQuarterlyTrends.map((q) => (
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
                            {data.quarterlyTrends.length > 0 && (() => {
                              const list = data.quarterlyTrends!;
                              const totInvoiced = list.reduce((acc, q) => acc + q.invoicedExGst, 0);
                              const totComm = list.reduce((acc, q) => acc + q.commissionExGst, 0);
                              const totRetained = list.reduce((acc, q) => acc + q.retainedExGst, 0);
                              const totInv = list.reduce((acc, q) => acc + q.invoicesCount, 0);
                              const totMargin = totInvoiced > 0 ? Math.round((totRetained / totInvoiced) * 1000) / 10 : 0;
                              return (
                                <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold text-sm">
                                  <TableCell className="text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                                    Total ({list.length} Quarters)
                                  </TableCell>
                                  <TableCell className="text-right text-slate-900 tabular-nums py-3 px-3">
                                    ${totInvoiced.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right text-emerald-700 tabular-nums py-3 px-3">
                                    ${totComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right text-[#095c7b] tabular-nums py-3 px-3">
                                    ${totRetained.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </TableCell>
                                  <TableCell className="text-right py-3 px-3">
                                    <Badge className="bg-slate-200 text-slate-900 text-[11px] font-bold">
                                      {totMargin}%
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-right text-slate-800 tabular-nums py-3 px-3">
                                    {totInv.toLocaleString('en-AU')}
                                  </TableCell>
                                  <TableCell className="text-right text-xs text-slate-400 py-3 px-3">—</TableCell>
                                </TableRow>
                              );
                            })()}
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

      {/* Customer Invoices Drill-Down Modal */}
      <Dialog
        open={Boolean(selectedCustomerForInvoices)}
        onOpenChange={(open) => {
          if (!open) setSelectedCustomerForInvoices(null);
        }}
      >
        <DialogContent className="bg-white max-w-4xl max-h-[85vh] flex flex-col p-0 overflow-hidden">
          {selectedCustomerForInvoices && (
            <>
              <DialogHeader className="p-5 border-b border-slate-100 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                  <div>
                    <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[#095c7b]" />
                      <span>{selectedCustomerForInvoices.customerName} — Invoices</span>
                    </DialogTitle>
                    <DialogDescription className="text-xs text-slate-500 mt-1">
                      {selectedCustomerForInvoices.franchiseeName} &middot; {selectedCustomerForInvoices.state} &middot; Period: {formatMonthLabel(data?.selectedMonth || 'all')}
                    </DialogDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 tabular-nums">
                      {selectedCustomerForInvoices.invoicesCount} Invoice{selectedCustomerForInvoices.invoicesCount === 1 ? '' : 's'}
                    </Badge>
                    <Badge variant="outline" className="bg-slate-50 text-slate-900 border-slate-200 font-semibold tabular-nums">
                      Invoiced Ex GST: ${selectedCustomerForInvoices.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Badge>
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold tabular-nums">
                      Commission: ${selectedCustomerForInvoices.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Badge>
                    <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20 font-semibold tabular-nums">
                      Retained: ${selectedCustomerForInvoices.franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Badge>
                  </div>
                </div>
              </DialogHeader>

              <div className="flex-1 overflow-auto">
                <Table>
                  <TableHeader className="bg-slate-50/95 border-b border-slate-200 sticky top-0 z-10">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-10 text-center text-[11px] uppercase tracking-wider font-semibold text-slate-600 py-2.5 px-3">#</TableHead>
                      {(() => {
                        const onSort = makeSortHandler(modalInvoiceSortField, modalInvoiceSortAsc, setModalInvoiceSortField, setModalInvoiceSortAsc, ['id', 'documentId', 'invoiceType', 'status']);
                        return (
                          <>
                            {renderGenericSortHead('Invoice ID', 'id', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'left', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Document ID', 'documentId', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'left', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Invoice Date', 'invoiceDate', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'left', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Type', 'invoiceType', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'left', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Status', 'status', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'left', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Invoiced (Ex GST)', 'subtotalExGst', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'right', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('GST', 'gstAmount', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'right', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Total (Inc GST)', 'totalIncGst', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'right', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Commission (Ex GST)', 'commissionExGst', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'right', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                            {renderGenericSortHead('Retained Margin', 'retainedExGst', modalInvoiceSortField, modalInvoiceSortAsc, onSort, 'right', 'text-[11px] uppercase tracking-wider text-slate-600 py-2.5 px-3')}
                          </>
                        );
                      })()}
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-slate-100">
                    {customerModalLoading ? (
                      <TableRow>
                        <TableCell colSpan={11} className="text-center py-10 text-sm text-slate-500">
                          <div className="inline-flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin text-[#095c7b]" />
                            <span>Loading customer invoices...</span>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : customerModalInvoices.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={11} className="text-center py-8 text-sm text-slate-500">
                          No invoice records available for this account in the selected period.
                        </TableCell>
                      </TableRow>
                    ) : (
                      sortedModalInvoices.map((inv, idx) => (
                        <TableRow key={inv.id || inv.documentId || idx} className="hover:bg-slate-50/80">
                          <TableCell className="text-center text-xs text-slate-400 tabular-nums py-2.5 px-3">
                            {idx + 1}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-slate-600 py-2.5 px-3 whitespace-nowrap">
                            {inv.id || '—'}
                          </TableCell>
                          <TableCell className="font-medium text-slate-900 text-xs py-2.5 px-3 whitespace-nowrap">
                            {inv.documentId || '—'}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 py-2.5 px-3 whitespace-nowrap tabular-nums">
                            {inv.invoiceDate ? formatCancellationDate(inv.invoiceDate) : '—'}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 py-2.5 px-3 whitespace-nowrap">
                            <Badge variant="outline" className="text-[11px] font-medium border-slate-200 text-slate-700 bg-white">
                              {inv.invoiceType}
                            </Badge>
                          </TableCell>
                          <TableCell className="py-2.5 px-3 whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={`text-[11px] font-medium ${getInvoiceStatusBadgeClass(inv.status, inv.isPaid)}`}
                            >
                              {inv.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-semibold text-slate-900 text-xs tabular-nums py-2.5 px-3">
                            ${inv.subtotalExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right text-slate-600 text-xs tabular-nums py-2.5 px-3">
                            ${inv.gstAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right font-medium text-slate-800 text-xs tabular-nums py-2.5 px-3">
                            ${inv.totalIncGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right font-semibold text-emerald-700 text-xs tabular-nums py-2.5 px-3">
                            ${inv.commissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right font-medium text-[#095c7b] text-xs tabular-nums py-2.5 px-3">
                            ${inv.retainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                    {!customerModalLoading && customerModalInvoices.length > 0 && (() => {
                      const totSub = customerModalInvoices.reduce((acc, inv) => acc + inv.subtotalExGst, 0);
                      const totGst = customerModalInvoices.reduce((acc, inv) => acc + inv.gstAmount, 0);
                      const totInc = customerModalInvoices.reduce((acc, inv) => acc + inv.totalIncGst, 0);
                      const totComm = customerModalInvoices.reduce((acc, inv) => acc + inv.commissionExGst, 0);
                      const totRet = customerModalInvoices.reduce((acc, inv) => acc + inv.retainedExGst, 0);
                      return (
                        <TableRow className="bg-slate-50/95 hover:bg-slate-50/95 border-t-2 border-slate-200 font-bold">
                          <TableCell colSpan={6} className="text-right text-xs uppercase tracking-wider text-slate-600 py-3 px-3">
                            Total ({customerModalInvoices.length.toLocaleString()} Invoice{customerModalInvoices.length === 1 ? '' : 's'})
                          </TableCell>
                          <TableCell className="text-right text-slate-900 text-xs tabular-nums py-3 px-3">
                            ${totSub.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right text-slate-700 text-xs tabular-nums py-3 px-3">
                            ${totGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right text-slate-900 text-xs tabular-nums py-3 px-3">
                            ${totInc.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right text-emerald-700 text-xs tabular-nums py-3 px-3">
                            ${totComm.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          <TableCell className="text-right text-[#095c7b] text-xs tabular-nums py-3 px-3">
                            ${totRet.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                        </TableRow>
                      );
                    })()}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
