"use client";

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { PageHeader } from '@/components/ui/page-header';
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
  ChevronsLeft,
  ChevronsRight,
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
  UserCheck,
  Layers,
  DollarSign,
  Loader2,
  Download,
  AlertTriangle,
  Bell,
  Send,
  ChevronDown,
  ChevronUp,
  Sparkles,
  ArrowRight,
  LifeBuoy,
  PhoneForwarded,
  Package,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { format, subMonths, addMonths, parse } from 'date-fns';
import { toast as sonnerToast } from 'sonner';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { FullScreenLoader } from '@/components/ui/loader';
import { CompactMultiSelect, type MultiSelectOption } from '@/components/ui/compact-multi-select';

import {
  getCompaniesFromFirebase,
  getAllCompanyInvoicesFromFirebase,
  getCompanyInvoicesByIdsFromFirebase,
  resolveInvoicesForMonthFromGrouped,
  resolveMpProductsInvoicesForMonthFromGrouped,
  type MpProductsMonthSummary,
  extractInvoiceYearMonth,
  hasExcludedCustomerInvoicingLineItems,
  isExcludedCustomerInvoicingInvoice,
  getAllFranchisees,
  parseInvoiceTimestamp,
} from '@/services/firebase';
import {
  isSignedOrWonCompany,
  isLostCustomerOrLead,
  isFranchiseeRole,
  canFranchiseeAccessLead,
  canManageInvoiceTemplatesImport,
  canViewInvoiceCreationDate,
  canEditLockedHeadOfficeInvoice,
} from '@/lib/lead-permissions';
import { isCompanyOwnedFranchisee } from '@/lib/accounting-types';
import {
  getInvoiceCreationDateRaw,
  parseFlexibleDateTimestamp,
  matchesInvoiceCreatedDateRange,
  matchesInvoiceIdQuery,
  sortCustomerInvoicingCompanies,
  isHistoricalLockedBillingMonth,
  isHistoricalLockedInvoice,
  type InvoicingSortColumn,
  type InvoicingSortDirection,
} from '@/lib/customer-invoicing-utils';
import {
  isEligibleCustomerForBillingMonth,
  buildCustomerQueueItem,
  resolveCompanyCancellationYmd,
  ymdToDmy,
} from '@/lib/service-period-proration';
import {
  extractViewerFranchiseeIdentity,
  resolveCustomerBillingWindowForFranchisee,
} from '@/lib/customer-territory-transfer';
import {
  resolveSpecialCustomerInfo,
  isEligibleForCustomerInvoicingList,
  isEligibleOrNpCustomerForInvoicing,
  isNpPrefixedCustomer,
  isDashbackCustomer,
} from '@/lib/special-customer-utils';
import {
  resolveCustomerPartnerChannel,
  type CustomerPartnerChannel,
} from '@/lib/financial-reporting-helper';
import { useAuth } from '@/hooks/use-auth';
import type { Lead, Invoice, Franchisee } from '@/lib/types';
import { buildFranchiseeLookup, resolveFranchiseeDisplayName } from '@/lib/franchisee-resolver';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { safeFormatDate, getInvoiceLineItems } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import dynamic from 'next/dynamic';
import { CreateInvoiceDialog } from '@/components/create-invoice-dialog';
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog';
import {
  InvoicePeriodLockBar,
  type PeriodLockPolicyState,
} from '@/components/invoices/invoice-period-lock-bar';

const ImportInvoiceTemplatesDialog = dynamic(
  () => import('@/components/admin/bulk-import-invoice-templates').then(m => m.ImportInvoiceTemplatesDialog),
  { ssr: false }
);

export type InvoiceOriginKey = 'prospectplus_app' | 'imported' | 'netsuite_sync';

export interface FilterState {
  franchisee: string;
  customerId: string;
  companyName: string;
  companyId: string;
  invoiceId: string;
  invoiceStatus: 'all' | 'not_invoiced_for_month' | 'invoiced_for_month';
  invoiceType: string;
  partnerPrograms: string[];
  invoiceSource: 'all' | InvoiceOriginKey;
  createdInProspectPlus: 'all' | 'yes' | 'no';
  invoiceCreatedFrom: string;
  invoiceCreatedTo: string;
}

const DEFAULT_FILTERS: FilterState = {
  franchisee: 'all',
  customerId: 'all',
  companyName: '',
  companyId: '',
  invoiceId: '',
  invoiceStatus: 'all',
  invoiceType: 'all',
  partnerPrograms: [],
  invoiceSource: 'all',
  createdInProspectPlus: 'all',
  invoiceCreatedFrom: '',
  invoiceCreatedTo: '',
};

const PARTNER_PROGRAM_OPTIONS: MultiSelectOption[] = [
  { value: 'Secure Cash', label: 'Secure Cash (SC)' },
  { value: 'NeoPost', label: 'NeoPost (NP)' },
  { value: 'Iron Mountain', label: 'Iron Mountain (IM)' },
  { value: 'Dashback', label: 'Dashback' },
  { value: 'Standard (BAU)', label: 'Standard / Direct (BAU)' },
];

const VALID_INVOICE_SOURCES: ReadonlyArray<FilterState['invoiceSource']> = [
  'all',
  'prospectplus_app',
  'imported',
  'netsuite_sync',
];

const VALID_CREATED_IN_PROSPECT_PLUS: ReadonlyArray<FilterState['createdInProspectPlus']> = [
  'all',
  'yes',
  'no',
];

const VALID_INVOICE_STATUSES: ReadonlyArray<FilterState['invoiceStatus']> = [
  'all',
  'not_invoiced_for_month',
  'invoiced_for_month',
];

const VALID_PAGE_SIZES = [10, 25, 50, 100] as const;

export const INVOICING_QUEUE_STORAGE_KEY = 'prospectplus_invoicing_queue';
export const INVOICING_FILTERS_STORAGE_KEY = 'prospectplus_customer_invoicing_filters';

export interface PersistedInvoicingViewState {
  selectedMonth: string;
  filters: FilterState;
  currentPage: number;
  pageSize: number;
  updatedAt?: number;
}

export function readPersistedInvoicingState(
  searchParams: { get: (key: string) => string | null } | null | undefined,
  defaultMonth: string,
  isFranchisee = false
): PersistedInvoicingViewState {
  let stored: Partial<PersistedInvoicingViewState> | null = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(INVOICING_FILTERS_STORAGE_KEY);
      if (raw) {
        stored = JSON.parse(raw);
      }
    } catch {
      stored = null;
    }
  }

  const paramMonth = searchParams?.get('month');
  const storedMonth = stored?.selectedMonth;
  const selectedMonth =
    paramMonth && /^\d{4}-\d{2}$/.test(paramMonth)
      ? paramMonth
      : storedMonth && /^\d{4}-\d{2}$/.test(storedMonth)
        ? storedMonth
        : defaultMonth;

  const storedFilters: Partial<FilterState> = stored?.filters || {};

  const rawFranchisee = searchParams?.get('franchisee') ?? storedFilters.franchisee ?? 'all';
  const franchisee = isFranchisee ? 'all' : String(rawFranchisee || 'all').trim() || 'all';

  const rawCustomerId = searchParams?.get('customerId') ?? storedFilters.customerId ?? 'all';
  const customerId = String(rawCustomerId || 'all').trim() || 'all';

  const rawCompanyName = searchParams?.get('companyName') ?? storedFilters.companyName ?? '';
  const companyName = typeof rawCompanyName === 'string' ? rawCompanyName : '';

  const rawCompanyId = searchParams?.get('companyId') ?? storedFilters.companyId ?? '';
  const companyId = typeof rawCompanyId === 'string' ? rawCompanyId : '';

  const rawInvoiceId = searchParams?.get('invoiceId') ?? storedFilters.invoiceId ?? '';
  const invoiceId = typeof rawInvoiceId === 'string' ? rawInvoiceId : '';

  const rawStatus = searchParams?.get('invoiceStatus') ?? storedFilters.invoiceStatus ?? 'all';
  const invoiceStatus: FilterState['invoiceStatus'] = VALID_INVOICE_STATUSES.includes(
    rawStatus as FilterState['invoiceStatus']
  )
    ? (rawStatus as FilterState['invoiceStatus'])
    : 'all';

  const rawInvoiceType = searchParams?.get('invoiceType') ?? storedFilters.invoiceType ?? 'all';
  const invoiceType = String(rawInvoiceType || 'all').trim() || 'all';

  const rawUrlPartnerProgram = searchParams?.get('partnerProgram') || '';
  const urlPartnerPrograms: string[] = rawUrlPartnerProgram
    ? rawUrlPartnerProgram
        .split(',')
        .map((v) => v.trim())
        .filter((v) => v && v !== 'all')
    : [];
  const storedPartnerPrograms: string[] = Array.isArray((storedFilters as any).partnerPrograms)
    ? ((storedFilters as any).partnerPrograms as unknown[])
        .map((v) => String(v || '').trim())
        .filter((v) => v && v !== 'all')
    : typeof (storedFilters as any).partnerProgram === 'string' &&
        (storedFilters as any).partnerProgram.trim() !== '' &&
        (storedFilters as any).partnerProgram.trim() !== 'all'
      ? [(storedFilters as any).partnerProgram.trim()]
      : [];
  const partnerPrograms: string[] = Array.from(
    new Set(urlPartnerPrograms.length > 0 ? urlPartnerPrograms : storedPartnerPrograms)
  );

  const rawInvoiceSource = searchParams?.get('invoiceSource') ?? storedFilters.invoiceSource ?? 'all';
  const invoiceSource: FilterState['invoiceSource'] = VALID_INVOICE_SOURCES.includes(
    rawInvoiceSource as FilterState['invoiceSource']
  )
    ? (rawInvoiceSource as FilterState['invoiceSource'])
    : 'all';

  const rawCreatedInProspectPlus =
    searchParams?.get('createdInProspectPlus') ?? storedFilters.createdInProspectPlus ?? 'all';
  const createdInProspectPlus: FilterState['createdInProspectPlus'] =
    !isFranchisee &&
    VALID_CREATED_IN_PROSPECT_PLUS.includes(
      rawCreatedInProspectPlus as FilterState['createdInProspectPlus']
    )
      ? (rawCreatedInProspectPlus as FilterState['createdInProspectPlus'])
      : 'all';

  const rawCreatedFrom = searchParams?.get('invoiceCreatedFrom') ?? storedFilters.invoiceCreatedFrom ?? '';
  const invoiceCreatedFrom =
    !isFranchisee && typeof rawCreatedFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawCreatedFrom.trim())
      ? rawCreatedFrom.trim()
      : '';

  const rawCreatedTo = searchParams?.get('invoiceCreatedTo') ?? storedFilters.invoiceCreatedTo ?? '';
  const invoiceCreatedTo =
    !isFranchisee && typeof rawCreatedTo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawCreatedTo.trim())
      ? rawCreatedTo.trim()
      : '';

  const rawPage = Number(searchParams?.get('page') ?? stored?.currentPage ?? 1);
  const currentPage = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  const rawPageSize = Number(searchParams?.get('pageSize') ?? stored?.pageSize ?? 25);
  const pageSize = (VALID_PAGE_SIZES as readonly number[]).includes(rawPageSize)
    ? rawPageSize
    : 25;

  return {
    selectedMonth,
    filters: {
      franchisee,
      customerId,
      companyName,
      companyId,
      invoiceId,
      invoiceStatus,
      invoiceType,
      partnerPrograms,
      invoiceSource,
      createdInProspectPlus,
      invoiceCreatedFrom,
      invoiceCreatedTo,
    },
    currentPage,
    pageSize,
  };
}

export function savePersistedInvoicingState(state: PersistedInvoicingViewState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      INVOICING_FILTERS_STORAGE_KEY,
      JSON.stringify({
        ...state,
        updatedAt: Date.now(),
      })
    );
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function buildCustomerInvoicingQueryString(
  state: PersistedInvoicingViewState & { complete?: boolean }
): string {
  const params = new URLSearchParams();
  if (state.selectedMonth) {
    params.set('month', state.selectedMonth);
  }
  const { filters, currentPage, pageSize, complete } = state;
  if (filters) {
    if (filters.franchisee && filters.franchisee !== 'all') {
      params.set('franchisee', filters.franchisee);
    }
    if (filters.customerId && filters.customerId !== 'all') {
      params.set('customerId', filters.customerId);
    }
    if (filters.companyName && filters.companyName.trim() !== '') {
      params.set('companyName', filters.companyName);
    }
    if (filters.companyId && filters.companyId.trim() !== '') {
      params.set('companyId', filters.companyId);
    }
    if (filters.invoiceId && filters.invoiceId.trim() !== '') {
      params.set('invoiceId', filters.invoiceId.trim());
    }
    if (filters.invoiceStatus && filters.invoiceStatus !== 'all') {
      params.set('invoiceStatus', filters.invoiceStatus);
    }
    if (filters.invoiceType && filters.invoiceType !== 'all') {
      params.set('invoiceType', filters.invoiceType);
    }
    if (Array.isArray(filters.partnerPrograms) && filters.partnerPrograms.length > 0) {
      params.set('partnerProgram', filters.partnerPrograms.join(','));
    }
    if (filters.invoiceSource && filters.invoiceSource !== 'all') {
      params.set('invoiceSource', filters.invoiceSource);
    }
    if (filters.createdInProspectPlus && filters.createdInProspectPlus !== 'all') {
      params.set('createdInProspectPlus', filters.createdInProspectPlus);
    }
    if (filters.invoiceCreatedFrom && filters.invoiceCreatedFrom.trim() !== '') {
      params.set('invoiceCreatedFrom', filters.invoiceCreatedFrom.trim());
    }
    if (filters.invoiceCreatedTo && filters.invoiceCreatedTo.trim() !== '') {
      params.set('invoiceCreatedTo', filters.invoiceCreatedTo.trim());
    }
  }
  if (currentPage && currentPage > 1) {
    params.set('page', String(currentPage));
  }
  if (pageSize && pageSize !== 25) {
    params.set('pageSize', String(pageSize));
  }
  if (complete) {
    params.set('complete', 'true');
  }
  return params.toString();
}

const DEFAULT_INVOICE_TYPES = ['Service', 'MP Products', 'Product', 'Adhoc', 'Consumables'] as const;

export function resolveInvoiceOrigin(inv: Invoice | null | undefined): {
  key: InvoiceOriginKey;
  label: string;
  shortLabel: string;
  tooltip: string;
  badgeClass: string;
} {
  const rawSource = String((inv as any)?.source || '').trim().toLowerCase();
  if (
    rawSource === 'prospectplus_app' ||
    rawSource === 'manual_invoice_creation' ||
    rawSource === 'manual_invoice_update' ||
    (inv as any)?.appCreated === true ||
    Boolean(inv?.createdByUser?.uid || inv?.createdByUser?.name || (inv as any)?.createdBy)
  ) {
    return {
      key: 'prospectplus_app',
      label: 'Created in Prospect+',
      shortLabel: 'Prospect+ App',
      tooltip: inv?.createdByUser?.name
        ? `Created via Customer Invoicing by ${inv.createdByUser.name}`
        : 'Created via Customer Invoicing in Prospect+',
      badgeClass: 'bg-sky-50 text-[#095c7b] border-sky-200',
    };
  }
  if (rawSource.includes('csv') || rawSource.includes('import')) {
    return {
      key: 'imported',
      label: 'Imported',
      shortLabel: 'Imported',
      tooltip: 'Imported into Prospect+ via CSV / bulk import',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    key: 'netsuite_sync',
    label: 'NetSuite Sync',
    shortLabel: 'NS Sync',
    tooltip: 'Synced or auto-generated from NetSuite',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  };
}

export function normalizeInvoiceTypeLabel(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s || s === '- None -') return 'Service';
  const lower = s.toLowerCase();
  if (
    lower === 'service' ||
    lower === 'service invoice' ||
    lower === 'serivce invoice' ||
    lower === 'serivce' ||
    lower === 'standard service'
  ) {
    return 'Service';
  }
  if (lower === 'mp products' || lower === 'mp product' || lower.includes('mp products')) {
    return 'MP Products';
  }
  if (lower === 'product' || lower === 'products') {
    return 'Product';
  }
  if (lower === 'adhoc' || lower === 'ad-hoc' || lower === 'ad hoc') {
    return 'Adhoc';
  }
  if (lower === 'consumables' || lower === 'consumable') {
    return 'Consumables';
  }
  return s;
}

function parseInvoiceAmount(inv: Invoice | null | undefined): number {
  if (!inv) return 0;
  const raw = inv.invoiceTotal ?? (inv as any).totalAmount ?? (inv as any).totalIncGst ?? 0;
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  const parsed = parseFloat(String(raw).replace(/[^0-9.-]/g, ''));
  return isNaN(parsed) ? 0 : parsed;
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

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
  const { user, userProfile, isSuperAdmin } = useAuth();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Customer Invoicing');
  const isFranchisee = isFranchiseeRole(userProfile) && !isSuperAdmin;
  const canImportTemplates = canManageInvoiceTemplatesImport(
    userProfile,
    isSuperAdmin,
    user?.uid
  );
  const canSeeInvoiceCreationDate = canViewInvoiceCreationDate(
    userProfile,
    isSuperAdmin,
    user?.uid
  );

  // Billing month & filter state (restores from URL query params or sessionStorage)
  const defaultMonthInfo = useMemo(() => getDefaultBillingMonth(), []);
  const initialPersistedState = useMemo(
    () => readPersistedInvoicingState(searchParams, defaultMonthInfo.yearMonth, isFranchisee),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const {
    draftFilters: draftInvoicingState,
    appliedFilters: appliedInvoicingState,
    setDraftFilters: setDraftInvoicingState,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
  } = useStagedFilters({
    selectedMonth: initialPersistedState.selectedMonth,
    filters: initialPersistedState.filters,
    trackerStatusFilter: 'pending' as 'all' | 'pending' | 'started_prospect_plus' | 'completed',
  });
  const { selectedMonth, filters, trackerStatusFilter } = appliedInvoicingState;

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
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [groupedInvoices, setGroupedInvoices] = useState<Record<string, Invoice[]>>({});
  const [loadingInvoices, setLoadingInvoices] = useState<boolean>(true);
  const [isSearchingInvoiceId, setIsSearchingInvoiceId] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resolvedFranchiseeName, setResolvedFranchiseeName] = useState<string>('');

  useEffect(() => {
    getAllFranchisees().then(setFranchisees).catch(console.error);
  }, []);

  const franchiseeLookup = useMemo(
    () => buildFranchiseeLookup(franchisees, companies as any),
    [franchisees, companies]
  );

  const isCompanyHeadOfficeOwned = useCallback(
    (comp?: { franchisee?: string; franchiseeId?: string } | null) => {
      if (!comp) return false;
      const franId = String(comp.franchiseeId || '').trim();
      const franName = String(comp.franchisee || '').trim();
      const matched = franchisees.find(
        (f) =>
          (franId && (String(f.internalId || '') === franId || String(f.id || '') === franId)) ||
          (franName && String(f.name || '').trim().toLowerCase() === franName.toLowerCase())
      );
      return isCompanyOwnedFranchisee(matched || null, franName);
    },
    [franchisees]
  );

  // Monthly completion state
  const [monthCompletion, setMonthCompletion] = useState<any | null>(null);
  const [allMonthCompletions, setAllMonthCompletions] = useState<Record<string, any>>({});
  const [allMonthReminders, setAllMonthReminders] = useState<Record<string, any>>({});
  const [isTrackerExpanded, setIsTrackerExpanded] = useState<boolean>(false);
  const [isBreakdownExpanded, setIsBreakdownExpanded] = useState<boolean>(false);
  const [isMoreFiltersOpen, setIsMoreFiltersOpen] = useState<boolean>(false);
  const [trackerSearchQuery, setTrackerSearchQuery] = useState<string>('');
  const [remindingFranchiseeKey, setRemindingFranchiseeKey] = useState<string | null>(null);
  const [isBulkReminding, setIsBulkReminding] = useState<boolean>(false);
  const [showStickyCompletionBar, setShowStickyCompletionBar] = useState<boolean>(false);

  // Active dialogs state
  const [createInvoiceCompany, setCreateInvoiceCompany] = useState<Lead | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedInvoiceCompany, setSelectedInvoiceCompany] = useState<Lead | null>(null);
  const [isImportTemplatesDialogOpen, setIsImportTemplatesDialogOpen] = useState<boolean>(false);

  const removeInvoiceFromGroupedState = useCallback((companyId: string | undefined, deletedInvoiceId: string) => {
    const cleanTarget = String(deletedInvoiceId || '').trim().replace(/^#/, '');
    if (!cleanTarget) return;

    setGroupedInvoices((prev) => {
      const next = { ...prev };
      const keys = companyId && next[companyId] ? [companyId] : Object.keys(next);
      for (const cid of keys) {
        if (!Array.isArray(next[cid])) continue;
        next[cid] = next[cid].filter((inv) => {
          const candidates = [
            inv.id,
            inv.documentId,
            inv.invoiceDocumentID,
            inv.invoiceInternalID,
          ].map((v) => String(v || '').trim().replace(/^#/, ''));
          return !candidates.includes(cleanTarget);
        });
      }
      return next;
    });
  }, []);

  // Pagination & Sorting state (filter state is managed by useStagedFilters above)
  const [currentPage, setCurrentPage] = useState<number>(initialPersistedState.currentPage);
  const [pageSize, setPageSize] = useState<number>(initialPersistedState.pageSize);
  const [sortColumn, setSortColumn] = useState<InvoicingSortColumn | null>(null);
  const [sortDirection, setSortDirection] = useState<InvoicingSortDirection>('asc');

  const handleSort = useCallback((col: InvoicingSortColumn) => {
    setSortColumn((prevCol) => {
      if (prevCol === col) {
        setSortDirection((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'));
        return prevCol;
      }
      setSortDirection(col === 'invoiceCreated' || col === 'lastInvoice' ? 'desc' : 'asc');
      return col;
    });
    setCurrentPage(1);
  }, []);

  const renderSortIcon = useCallback(
    (col: InvoicingSortColumn) => {
      if (sortColumn !== col) {
        return <ArrowUpDown className="h-3.5 w-3.5 opacity-45 shrink-0" aria-hidden="true" />;
      }
      return sortDirection === 'asc' ? (
        <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
      ) : (
        <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" aria-hidden="true" />
      );
    },
    [sortColumn, sortDirection]
  );

  // Persist active filters, selectedMonth, currentPage, and pageSize so returning from invoice creation restores them
  useEffect(() => {
    savePersistedInvoicingState({
      selectedMonth,
      filters,
      currentPage,
      pageSize,
    });
    if (typeof window !== 'undefined') {
      try {
        const currentParams = new URLSearchParams(window.location.search);
        const isCompleteParam = currentParams.get('complete') === 'true';
        const qs = buildCustomerInvoicingQueryString({
          selectedMonth,
          filters,
          currentPage,
          pageSize,
          complete: isCompleteParam,
        });
        const newUrl = qs
          ? `${window.location.pathname}?${qs}`
          : window.location.pathname;
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (newUrl !== currentUrl) {
          window.history.replaceState(window.history.state, '', newUrl);
        }
      } catch {
        // ignore history replace errors
      }
    }
  }, [selectedMonth, filters, currentPage, pageSize]);

  const userUid = userProfile?.uid || '';
  const userEmail = userProfile?.email || '';

  const linkedFranchiseesList = useMemo(() => {
    if (!userProfile || !Array.isArray(userProfile.linkedFranchisees)) return [];
    return userProfile.linkedFranchisees.filter(
      (f) => f && (f.franchiseeName || (f as any).name || f.franchiseeId)
    );
  }, [userProfile]);

  const hasMultipleLinkedFranchisees = linkedFranchiseesList.length > 1;

  // Resolve the active global franchisee selected in the header (FranchiseeSwitcher)
  const activeGlobalFranchisee = useMemo(() => {
    if (!userProfile) return { id: '', name: '' };
    if (linkedFranchiseesList.length > 0) {
      const targetId = String(
        (userProfile as any).activeFranchiseeId ||
        userProfile.franchiseeId ||
        userProfile.franchiseeInternalId ||
        ''
      ).trim();
      const targetName = String(userProfile.franchisee || '').trim().toLowerCase();
      const matched =
        (targetId
          ? linkedFranchiseesList.find((f) => String(f.franchiseeId || '').trim() === targetId)
          : undefined) ||
        (targetName
          ? linkedFranchiseesList.find(
            (f) =>
              String(f.franchiseeName || (f as any).name || '')
                .trim()
                .toLowerCase() === targetName
          )
          : undefined) ||
        linkedFranchiseesList.find((f) => f.isDefault) ||
        linkedFranchiseesList[0];
      if (matched) {
        return {
          id: String(matched.franchiseeId || targetId || '').trim(),
          name: String(
            matched.franchiseeName || (matched as any).name || userProfile.franchisee || ''
          ).trim(),
        };
      }
    }
    return {
      id: String(
        (userProfile as any)?.activeFranchiseeId ||
        userProfile?.franchiseeId ||
        userProfile?.franchiseeInternalId ||
        ''
      ).trim(),
      name: String(userProfile?.franchisee || '').trim(),
    };
  }, [userProfile, linkedFranchiseesList]);

  const userFranchisee = activeGlobalFranchisee.name;
  const userFranchiseeId = activeGlobalFranchisee.id;
  const prevGlobalFranchiseeKeyRef = useRef<string | null>(null);

  // Keep local filter & pagination synchronized ONLY when a franchisee user switches their global header franchisee
  useEffect(() => {
    if (isFranchisee && userFranchisee) {
      setResolvedFranchiseeName(userFranchisee);
    } else if (!isFranchisee) {
      setResolvedFranchiseeName('');
    }

    const currentKey = `${isFranchisee}::${userFranchisee}::${userFranchiseeId}`;
    if (prevGlobalFranchiseeKeyRef.current === null) {
      prevGlobalFranchiseeKeyRef.current = currentKey;
      return;
    }

    if (prevGlobalFranchiseeKeyRef.current !== currentKey) {
      prevGlobalFranchiseeKeyRef.current = currentKey;
      if (isFranchisee) {
        setCurrentPage(1);
        applyFilters((prev) => ({
          ...prev,
          filters: {
            ...prev.filters,
            customerId: 'all',
            createdInProspectPlus: 'all',
          },
        }));
      }
    }
  }, [userFranchisee, userFranchiseeId, isFranchisee]);

  const loadedCompanyInvoiceIdsRef = useRef<Set<string>>(new Set());
  const pageSizeRef = useRef<number>(pageSize);
  pageSizeRef.current = pageSize;
  const selectedMonthRef = useRef<string>(selectedMonth);
  selectedMonthRef.current = selectedMonth;
  const filtersRef = useRef<FilterState>(filters);
  filtersRef.current = filters;
  const currentPageRef = useRef<number>(currentPage);
  currentPageRef.current = currentPage;

  const [pendingCapturedExtrasByCompanyId, setPendingCapturedExtrasByCompanyId] = useState<
    Record<string, { count: number; totalQty: number; totalAmount: number }>
  >({});

  const fetchPendingCapturedExtrasSummary = useCallback((month: string) => {
    if (!month) return;
    fetch(`/api/invoices/captured-extras?billingMonth=${encodeURIComponent(month)}&status=pending`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.summaryByCompanyId && typeof data.summaryByCompanyId === 'object') {
          setPendingCapturedExtrasByCompanyId(data.summaryByCompanyId);
        } else {
          setPendingCapturedExtrasByCompanyId({});
        }
      })
      .catch(() => {
        // Non-blocking badge fetch
      });
  }, []);

  useEffect(() => {
    fetchPendingCapturedExtrasSummary(selectedMonth);
  }, [selectedMonth, fetchPendingCapturedExtrasSummary]);

  const mergeGroupedInvoices = useCallback((incoming: Record<string, Invoice[]>) => {
    if (!incoming || Object.keys(incoming).length === 0) return;
    setGroupedInvoices((prev) => {
      const next = { ...prev };
      for (const [cid, list] of Object.entries(incoming)) {
        if (!Array.isArray(list)) continue;
        const existing = next[cid] || [];
        if (existing.length === 0) {
          next[cid] = list;
        } else {
          const map = new Map<string, Invoice>();
          for (const inv of existing) {
            const key = String(inv.id || inv.documentId || inv.invoiceDocumentID || '');
            if (key) map.set(key, inv);
          }
          for (const inv of list) {
            const key = String(inv.id || inv.documentId || inv.invoiceDocumentID || '');
            if (key) map.set(key, inv);
          }
          const merged = Array.from(map.values());
          merged.sort((a, b) => {
            const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
            if (diff !== 0) return diff;
            return String(b.id || '').localeCompare(String(a.id || ''));
          });
          next[cid] = merged;
        }
      }
      return next;
    });
  }, []);

  const fetchInvoicesForCompanyIds = useCallback(
    async (companyIds: string[], force = false) => {
      const targetIds = Array.from(
        new Set(
          companyIds
            .map((id) => String(id || '').trim())
            .filter((id) => id && (force || !loadedCompanyInvoiceIdsRef.current.has(id)))
        )
      );
      if (targetIds.length === 0) return;

      for (const id of targetIds) {
        loadedCompanyInvoiceIdsRef.current.add(id);
      }

      const CHUNK_SIZE = 100;
      for (let i = 0; i < targetIds.length; i += CHUNK_SIZE) {
        const chunk = targetIds.slice(i, i + CHUNK_SIZE);
        let fetchedChunk: Record<string, Invoice[]> | null = null;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          const chunkParams = new URLSearchParams({
            onlyInvoices: 'true',
            companyIds: chunk.join(','),
          });
          if (userUid) chunkParams.set('uid', userUid);
          chunkParams.set('isFranchisee', isFranchisee ? 'true' : 'false');
          const res = await fetch(
            `/api/invoices/customer-invoicing?${chunkParams.toString()}`,
            { cache: 'no-store', signal: controller.signal }
          );
          clearTimeout(timer);
          if (res.ok) {
            const payload = await res.json();
            if (payload?.success && payload.groupedInvoices) {
              fetchedChunk = payload.groupedInvoices;
            }
          }
        } catch {
          // Fall back to client SDK for this chunk
        }

        if (!fetchedChunk) {
          try {
            fetchedChunk = await getCompanyInvoicesByIdsFromFirebase(chunk);
          } catch (err) {
            console.warn('Fallback getCompanyInvoicesByIdsFromFirebase failed:', err);
          }
        }

        if (fetchedChunk) {
          mergeGroupedInvoices(fetchedChunk);
        }
      }
    },
    [mergeGroupedInvoices]
  );

  const fetchGlobalInvoicesSummary = useCallback(
    async (month: string) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const res = await fetch(
          `/api/invoices/customer-invoicing?onlyInvoices=true&billingMonth=${encodeURIComponent(
            month
          )}`,
          { cache: 'no-store', signal: controller.signal }
        );
        clearTimeout(timer);
        if (res.ok) {
          const payload = await res.json();
          if (payload?.success && payload.groupedInvoices) {
            mergeGroupedInvoices(payload.groupedInvoices);
            return;
          }
        }
      } catch {
        // Ignore timeout/abort and try lightweight client fallback
      }

      try {
        const grouped = await getAllCompanyInvoicesFromFirebase();
        mergeGroupedInvoices(grouped);
      } catch (err) {
        console.warn('Global invoice summary fallback failed:', err);
      }
    },
    [mergeGroupedInvoices]
  );

  // Fetch companies & invoices (primary: server-side Admin SDK endpoint to avoid client WebChannel 404/Listen stream stalls; fallback: scoped client SDK queries)
  const fetchCompanies = useCallback(async () => {
    if (!userProfile) return;
    setLoading(true);
    setLoadingInvoices(true);
    loadedCompanyInvoiceIdsRef.current.clear();

    try {
      let loadedCompanies: Lead[] | null = null;
      let initialInvoices: Record<string, Invoice[]> | null = null;

      // 1. Primary: Server-side API route (/api/invoices/customer-invoicing) with fast timeout
      try {
        const params = new URLSearchParams();
        if (userUid) params.set('uid', userUid);
        if (userEmail) params.set('email', userEmail);
        if (isFranchisee) {
          if (userFranchisee) params.set('franchisee', userFranchisee);
          if (userFranchiseeId) params.set('franchiseeId', String(userFranchiseeId));
        }
        params.set('isFranchisee', isFranchisee ? 'true' : 'false');
        params.set('includeInvoices', isFranchisee ? 'true' : 'false');

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        const res = await fetch(`/api/invoices/customer-invoicing?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (res.ok) {
          const payload = await res.json();
          if (payload?.success && Array.isArray(payload.companies)) {
            if (isFranchisee) {
              if (payload.resolvedFranchiseeName) {
                setResolvedFranchiseeName(payload.resolvedFranchiseeName);
              } else if (userFranchisee) {
                setResolvedFranchiseeName(userFranchisee);
              }
            }
            loadedCompanies = payload.companies;
            if (payload.groupedInvoices && Object.keys(payload.groupedInvoices).length > 0) {
              initialInvoices = payload.groupedInvoices;
            }
          }
        }
      } catch (apiErr) {
        console.warn('Server API customer-invoicing fetch failed, falling back to client SDK:', apiErr);
      }

      // 2. Fallback: Client-side Firebase SDK if server route failed or timed out
      if (!loadedCompanies) {
        let franchiseeQuery = isFranchisee ? userFranchisee : undefined;

        if (isFranchisee && !franchiseeQuery && userEmail) {
          const allFrs = await getAllFranchisees();
          const matched = allFrs.find(
            (f) => f.email?.toLowerCase().trim() === userEmail.toLowerCase().trim()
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

        const lookbackYm = format(subMonths(new Date(), 12), 'yyyy-MM');
        let signedWonOnly = data.filter(
          (c) => isSignedOrWonCompany(c) || isEligibleCustomerForBillingMonth(c, lookbackYm)
        );

        if (isFranchisee) {
          const activeFranName = (franchiseeQuery || userFranchisee || '').trim();
          const activeFranId = String(userFranchiseeId || '').trim();
          const scopedProfile = {
            ...userProfile,
            franchisee: activeFranName || userProfile.franchisee,
            franchiseeId: activeFranId || userProfile.franchiseeId,
            franchiseeInternalId: activeFranId || userProfile.franchiseeInternalId,
            activeFranchiseeId: activeFranId || (userProfile as any).activeFranchiseeId,
            linkedFranchisees: activeFranName
              ? [
                {
                  franchiseeId: activeFranId,
                  franchiseeName: activeFranName,
                  relationship: 'owner' as const,
                },
              ]
              : userProfile.linkedFranchisees,
            linkedFranchiseeIds: activeFranId ? [activeFranId] : undefined,
          };
          signedWonOnly = signedWonOnly.filter((c) => canFranchiseeAccessLead(c, scopedProfile));
        }

        const companiesById = new Map(data.map((c) => [c.id, c]));
        signedWonOnly = signedWonOnly.filter((c) =>
          isEligibleOrNpCustomerForInvoicing(c, companiesById)
        );

        signedWonOnly.sort((a, b) =>
          (a.companyName || '').localeCompare(b.companyName || '')
        );

        loadedCompanies = signedWonOnly;
      }

      // Immediately render the signed companies list & dropdowns!
      setCompanies(loadedCompanies);
      setLoading(false);

      const allIds = loadedCompanies.map((c) => c.id);
      if (allIds.length === 0) {
        setGroupedInvoices({});
        setLoadingInvoices(false);
        return;
      }

      if (initialInvoices) {
        setGroupedInvoices(initialInvoices);
        for (const id of allIds) {
          loadedCompanyInvoiceIdsRef.current.add(id);
        }
        setLoadingInvoices(false);
        return;
      }

      if (isFranchisee || allIds.length <= 250) {
        await fetchInvoicesForCompanyIds(allIds, true);
        setLoadingInvoices(false);
      } else {
        // SuperAdmin / Admin global view (7,900+ companies):
        // Prioritize loading invoices for companies matching active restored filters
        const activeFilters = filtersRef.current;
        const scopedCompanies = loadedCompanies.filter((c) => {
          if (
            activeFilters.franchisee !== 'all' &&
            !franchiseeLookup.matchesFilter(c as any, [activeFilters.franchisee])
          ) {
            return false;
          }
          if (activeFilters.customerId !== 'all' && c.id !== activeFilters.customerId) {
            return false;
          }
          if (activeFilters.companyName.trim()) {
            const q = activeFilters.companyName.trim().toLowerCase();
            if (!(c.companyName || '').toLowerCase().includes(q)) return false;
          }
          if (activeFilters.companyId.trim()) {
            const q = activeFilters.companyId.trim().toLowerCase();
            const matches =
              String(c.entityId || '').toLowerCase().includes(q) ||
              String(c.prospectPlusId || '').toLowerCase().includes(q) ||
              String(c.internalId || c.internalid || '').toLowerCase().includes(q) ||
              String(c.id || '').toLowerCase().includes(q) ||
              String(c.linkedSpecialAccountId || '').toLowerCase().includes(q);
            if (!matches) return false;
          }
          return true;
        });

        const pageStart = Math.max(0, (currentPageRef.current - 1) * pageSizeRef.current);
        const initialTargetIds =
          scopedCompanies.length > 0 && scopedCompanies.length <= 300
            ? scopedCompanies.map((c) => c.id)
            : (scopedCompanies.length > 0 ? scopedCompanies : loadedCompanies)
              .slice(pageStart, pageStart + pageSizeRef.current)
              .map((c) => c.id);

        if (
          activeFilters.invoiceStatus !== 'all' ||
          activeFilters.invoiceType !== 'all' ||
          (!isFranchisee && activeFilters.createdInProspectPlus !== 'all') ||
          activeFilters.invoiceCreatedFrom !== '' ||
          activeFilters.invoiceCreatedTo !== ''
        ) {
          await Promise.all([
            fetchInvoicesForCompanyIds(initialTargetIds, true),
            fetchGlobalInvoicesSummary(selectedMonthRef.current),
          ]);
          setLoadingInvoices(false);
        } else {
          // 1. Immediately load invoices for the visible/filtered slice so the table renders in <500ms
          await fetchInvoicesForCompanyIds(initialTargetIds, true);
          setLoadingInvoices(false);

          // 2. Load global month invoice summaries in the background without blocking UI
          void fetchGlobalInvoicesSummary(selectedMonthRef.current);
        }
      }
    } catch (error) {
      console.error('Error fetching companies for invoicing:', error);
      toast({
        title: 'Error loading companies',
        description: 'Failed to retrieve signed customers from the database.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
      setLoadingInvoices(false);
    }
  }, [
    isFranchisee,
    userUid,
    userEmail,
    userFranchisee,
    userFranchiseeId,
    userProfile,
    fetchInvoicesForCompanyIds,
    fetchGlobalInvoicesSummary,
    toast,
  ]);

  // Fetch companies and invoices on initial mount / territory switch
  useEffect(() => {
    fetchCompanies();
  }, [fetchCompanies]);

  // Companies eligible for the selected billing month (excludes pre-month Lost Customers & uninvoiced NP - accounts)
  const monthEligibleCompanies = useMemo(() => {
    const eligible = companies.filter((c) =>
      isEligibleCustomerForBillingMonth(c, selectedMonth)
    );
    const npIds = eligible.filter((c) => isNpPrefixedCustomer(c)).map((c) => c.id);
    if (npIds.length === 0) return eligible;
    const { monthInvoicesMap: npInvoicesMap } = resolveInvoicesForMonthFromGrouped(
      groupedInvoices,
      npIds,
      selectedMonth
    );
    return eligible.filter((c) => !isNpPrefixedCustomer(c) || Boolean(npInvoicesMap[c.id]));
  }, [companies, selectedMonth, groupedInvoices]);

  // Unique sorted list of franchisees
  const uniqueFranchisees = useMemo(() => {
    const counts: Record<string, number> = {};
    monthEligibleCompanies.forEach((c) => {
      const f = resolveFranchiseeDisplayName(c.franchisee, c, franchisees) || (c.franchisee || '').trim();
      if (f) {
        counts[f] = (counts[f] || 0) + 1;
      }
    });

    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [monthEligibleCompanies, franchisees]);

  // Active franchisee name for completion tracking
  const activeFranchiseeName = useMemo(() => {
    if (isFranchisee) {
      return (
        userFranchisee ||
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
  }, [isFranchisee, userFranchisee, userProfile, resolvedFranchiseeName, uniqueFranchisees, filters.franchisee]);

  // Scope companies by selectedMonth eligibility + selected franchisee (for accurate franchisee-level completion & customer selector)
  const franchiseeScopedCompanies = useMemo(() => {
    const monthEligible = companies.filter((c) =>
      isEligibleCustomerForBillingMonth(c, selectedMonth)
    );
    if (isFranchisee) {
      const targetName = (userFranchisee || resolvedFranchiseeName || '').trim().toLowerCase();
      const targetId = String(userFranchiseeId || '').trim().toLowerCase();
      if (!targetName && !targetId) return monthEligible;
      return monthEligible.filter((c) => {
        const cName = String(c.franchisee || '').trim().toLowerCase();
        const cId = String(
          c.franchisee_id || (c as any).franchiseeId || (c as any).franchiseeInternalId || ''
        )
          .trim()
          .toLowerCase();
        if (targetName && cName) {
          return cName === targetName;
        }
        if (targetId && cId) {
          return cId === targetId;
        }
        return targetName ? cName === targetName : true;
      });
    }
    if (filters.franchisee === 'all') return monthEligible;
    return monthEligible.filter((c) =>
      franchiseeLookup.matchesFilter(c as any, [filters.franchisee])
    );
  }, [companies, selectedMonth, filters.franchisee, franchiseeLookup, isFranchisee, userFranchisee, resolvedFranchiseeName, userFranchiseeId]);

  // Synchronously derive monthly invoice status & last invoice maps from in-memory `groupedInvoices`
  const { monthInvoicesMap, lastInvoicesMap, mpProductsMonthMap } = useMemo(() => {
    if (franchiseeScopedCompanies.length === 0) {
      return {
        monthInvoicesMap: {} as Record<string, Invoice | null>,
        lastInvoicesMap: {} as Record<string, Invoice | null>,
        mpProductsMonthMap: {} as Record<string, MpProductsMonthSummary>,
      };
    }
    const targetIds = franchiseeScopedCompanies.map((c) => c.id);
    const resolved = resolveInvoicesForMonthFromGrouped(groupedInvoices, targetIds, selectedMonth);
    const mpProducts = resolveMpProductsInvoicesForMonthFromGrouped(
      groupedInvoices,
      targetIds,
      selectedMonth
    );
    return {
      ...resolved,
      mpProductsMonthMap: mpProducts,
    };
  }, [franchiseeScopedCompanies, groupedInvoices, selectedMonth]);

  // Visible companies: exclude NP - customers unless an invoice has already been created for them this month
  const visibleFranchiseeScopedCompanies = useMemo(() => {
    return franchiseeScopedCompanies.filter((c) => {
      if (isNpPrefixedCustomer(c)) {
        return Boolean(monthInvoicesMap[c.id]);
      }
      return true;
    });
  }, [franchiseeScopedCompanies, monthInvoicesMap]);

  // Cap customer dropdown items so rendering 7,900+ SelectItems doesn't freeze the UI when unfiltered
  const MAX_CUSTOMER_DROPDOWN_OPTIONS = 150;
  const customerDropdownCompanies = useMemo(() => {
    const query = filters.companyName.trim().toLowerCase();
    const baseList = query
      ? visibleFranchiseeScopedCompanies.filter((c) =>
        (c.companyName || '').toLowerCase().includes(query)
      )
      : visibleFranchiseeScopedCompanies;

    const sliced = baseList.slice(0, MAX_CUSTOMER_DROPDOWN_OPTIONS);
    if (
      filters.customerId !== 'all' &&
      !sliced.some((c) => c.id === filters.customerId)
    ) {
      const selectedComp = visibleFranchiseeScopedCompanies.find(
        (c) => c.id === filters.customerId
      );
      if (selectedComp) {
        return [selectedComp, ...sliced];
      }
    }
    return sliced;
  }, [visibleFranchiseeScopedCompanies, filters.companyName, filters.customerId]);

  // Fetch completion status for the active franchisee + selectedMonth (and all territories for Admins)
  const fetchMonthCompletionStatus = useCallback(async () => {
    if (!selectedMonth) return;
    try {
      if (activeFranchiseeName) {
        const res = await fetch(
          `/api/invoices/complete-month?franchisee=${encodeURIComponent(
            activeFranchiseeName
          )}&billingMonth=${encodeURIComponent(selectedMonth)}`
        );
        if (res.ok) {
          const data = await res.json();
          setMonthCompletion(data.completed ? data.completion : null);
        }
      }
      if (userProfile && !isFranchisee) {
        const allRes = await fetch(
          `/api/invoices/complete-month?all=true&billingMonth=${encodeURIComponent(selectedMonth)}`
        );
        if (allRes.ok) {
          const allData = await allRes.json();
          if (allData.completions) setAllMonthCompletions(allData.completions);
          if (allData.reminders) setAllMonthReminders(allData.reminders);
        }
      }
    } catch (e) {
      console.error('Error checking monthly completion status:', e);
    }
  }, [activeFranchiseeName, selectedMonth, isFranchisee, userProfile]);

  useEffect(() => {
    fetchMonthCompletionStatus();
  }, [fetchMonthCompletionStatus]);

  const completeInvoicingUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set('month', selectedMonth);
    if (!isFranchisee && filters.franchisee !== 'all') {
      params.set('franchisee', filters.franchisee);
    }
    return `/admin/customer-invoicing/complete?${params.toString()}`;
  }, [selectedMonth, isFranchisee, filters.franchisee]);

  const navigateToCompleteInvoicing = useCallback(() => {
    savePersistedInvoicingState({
      selectedMonth,
      filters,
      currentPage,
      pageSize,
    });
    router.push(completeInvoicingUrl);
  }, [selectedMonth, filters, currentPage, pageSize, router, completeInvoicingUrl]);

  // Auto-redirect to dedicated completion page if `?complete=true` is in URL
  useEffect(() => {
    if (searchParams?.get('complete') === 'true') {
      router.replace(completeInvoicingUrl);
    }
  }, [searchParams, router, completeInvoicingUrl]);

  // Map of reconciled dispositions (from monthCompletion if already completed)
  const reconciliationByCompanyId = useMemo(() => {
    const map: Record<
      string,
      {
        action: 'no_services' | 'cancel' | 'accounts_assistance' | 'sales_followup';
        notes?: string;
        issueReason?: string;
        cancellationReason?: string;
      }
    > = {};
    const list = monthCompletion?.reconciliations;
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item?.companyId && !item?.isMissingCustomer) {
          map[item.companyId] = item;
        }
      }
    }
    return map;
  }, [monthCompletion]);

  // Helper to resolve partner program for a company + invoice
  const resolveInvoicedPartnerProgram = useCallback(
    (company: Lead, inv: Invoice): CustomerPartnerChannel => {
      const channel = resolveCustomerPartnerChannel(company, inv);
      if (isNpPrefixedCustomer(company) && channel === 'Standard (BAU)') {
        return 'NeoPost';
      }
      return channel;
    },
    []
  );

  // Helper to get non-excluded invoices for a company in `selectedMonth`, optionally filtered by `invoiceType`
  const getMatchingMonthInvoicesForType = useCallback(
    (companyId: string, invoiceType: string): Invoice[] => {
      const companyInvs = groupedInvoices[companyId] || [];
      return companyInvs.filter((inv) => {
        if (hasExcludedCustomerInvoicingLineItems(inv)) return false;
        if (!extractInvoiceYearMonth(inv).includes(selectedMonth)) return false;
        if (invoiceType === 'all') return true;
        const t = normalizeInvoiceTypeLabel(
          inv.invoiceType || (inv as any).type || (inv as any).invoice_type
        );
        return t === invoiceType;
      });
    },
    [groupedInvoices, selectedMonth]
  );

  // Companies matching search/customer filters (without `invoiceStatus`, `invoiceType`, or `partnerProgram`)
  const searchFilteredCompanies = useMemo(() => {
    return visibleFranchiseeScopedCompanies.filter((c) => {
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

      // 4. Invoice ID filter (e.g. "INV1380471")
      if (filters.invoiceId.trim()) {
        const companyInvoices = groupedInvoices[c.id] || [];
        if (!companyInvoices.some((inv) => matchesInvoiceIdQuery(inv, filters.invoiceId))) {
          return false;
        }
      }

      return true;
    });
  }, [
    visibleFranchiseeScopedCompanies,
    filters.customerId,
    filters.companyName,
    filters.companyId,
    filters.invoiceId,
    groupedInvoices,
  ]);

  // Companies matching all filters except `invoiceType` and `partnerProgram`
  const baseFilteredCompanies = useMemo(() => {
    if (filters.invoiceStatus === 'all') return searchFilteredCompanies;
    return searchFilteredCompanies.filter((c) => {
      const isInvoicedForMonth = Boolean(monthInvoicesMap[c.id]);
      if (filters.invoiceStatus === 'invoiced_for_month') return isInvoicedForMonth;
      if (filters.invoiceStatus === 'not_invoiced_for_month') return !isInvoicedForMonth;
      return true;
    });
  }, [searchFilteredCompanies, filters.invoiceStatus, monthInvoicesMap]);

  // Companies matching all filters except `invoiceStatus` (used for KPI cards & status tab counts)
  const reportScopedCompanies = useMemo(() => {
    let list = searchFilteredCompanies;
    if (filters.invoiceType !== 'all') {
      list = list.filter((c) => getMatchingMonthInvoicesForType(c.id, filters.invoiceType).length > 0);
    }
    if (filters.partnerPrograms.length > 0) {
      list = list.filter((c) => {
        const monthInvs = getMatchingMonthInvoicesForType(c.id, filters.invoiceType);
        if (monthInvs.length > 0) {
          return monthInvs.some((inv) =>
            filters.partnerPrograms.includes(resolveInvoicedPartnerProgram(c, inv))
          );
        }
        const monthInv = monthInvoicesMap[c.id];
        if (!monthInv) return false;
        return filters.partnerPrograms.includes(resolveInvoicedPartnerProgram(c, monthInv));
      });
    }
    if (filters.invoiceSource !== 'all') {
      list = list.filter((c) => {
        if (filters.invoiceType !== 'all') {
          return getMatchingMonthInvoicesForType(c.id, filters.invoiceType).some(
            (inv) => resolveInvoiceOrigin(inv).key === filters.invoiceSource
          );
        }
        const monthInv = monthInvoicesMap[c.id];
        if (!monthInv) return false;
        return resolveInvoiceOrigin(monthInv).key === filters.invoiceSource;
      });
    }
    if (!isFranchisee && filters.createdInProspectPlus !== 'all') {
      const wantProspectPlus = filters.createdInProspectPlus === 'yes';
      list = list.filter((c) => {
        if (filters.invoiceType !== 'all') {
          return getMatchingMonthInvoicesForType(c.id, filters.invoiceType).some(
            (inv) => (resolveInvoiceOrigin(inv).key === 'prospectplus_app') === wantProspectPlus
          );
        }
        const monthInv = monthInvoicesMap[c.id];
        if (!monthInv) return false;
        return (resolveInvoiceOrigin(monthInv).key === 'prospectplus_app') === wantProspectPlus;
      });
    }
    if (
      canSeeInvoiceCreationDate &&
      (filters.invoiceCreatedFrom.trim() !== '' || filters.invoiceCreatedTo.trim() !== '')
    ) {
      list = list.filter((c) => {
        if (filters.invoiceType !== 'all') {
          return getMatchingMonthInvoicesForType(c.id, filters.invoiceType).some((inv) =>
            matchesInvoiceCreatedDateRange(
              inv,
              filters.invoiceCreatedFrom,
              filters.invoiceCreatedTo
            )
          );
        }
        return matchesInvoiceCreatedDateRange(
          monthInvoicesMap[c.id],
          filters.invoiceCreatedFrom,
          filters.invoiceCreatedTo
        );
      });
    }
    return list;
  }, [
    searchFilteredCompanies,
    filters.invoiceType,
    filters.partnerPrograms,
    filters.invoiceSource,
    filters.createdInProspectPlus,
    filters.invoiceCreatedFrom,
    filters.invoiceCreatedTo,
    isFranchisee,
    canSeeInvoiceCreationDate,
    getMatchingMonthInvoicesForType,
    monthInvoicesMap,
    resolveInvoicedPartnerProgram,
  ]);

  // Filtered companies (including `invoiceStatus`, `invoiceType`, and `partnerProgram` filters for the selected month)
  const filteredCompanies = useMemo(() => {
    if (filters.invoiceStatus === 'all') return reportScopedCompanies;
    return reportScopedCompanies.filter((c) => {
      const isInvoicedForMonth = Boolean(monthInvoicesMap[c.id]);
      if (filters.invoiceStatus === 'invoiced_for_month') return isInvoicedForMonth;
      if (filters.invoiceStatus === 'not_invoiced_for_month') return !isInvoicedForMonth;
      return true;
    });
  }, [reportScopedCompanies, filters.invoiceStatus, monthInvoicesMap]);

  // Breakdown of invoiced customers by Partner Program for the selectedMonth
  const partnerProgramBreakdown = useMemo(() => {
    const programOrder: CustomerPartnerChannel[] = [
      'Standard (BAU)',
      'Secure Cash',
      'NeoPost',
      'Iron Mountain',
      'Dashback',
    ];
    const totals: Record<
      string,
      {
        program: CustomerPartnerChannel;
        count: number;
        totalAmount: number;
        isAutoGeneratedInNs: boolean;
      }
    > = {};
    for (const p of programOrder) {
      totals[p] = {
        program: p,
        count: 0,
        totalAmount: 0,
        isAutoGeneratedInNs: p === 'Dashback',
      };
    }

    let allCount = 0;
    let allTotalAmount = 0;

    for (const c of baseFilteredCompanies) {
      const monthInv = monthInvoicesMap[c.id];
      if (!monthInv) continue;
      let amt: number;
      if (filters.invoiceType !== 'all') {
        const matchingInvs = getMatchingMonthInvoicesForType(c.id, filters.invoiceType);
        if (matchingInvs.length === 0) continue;
        amt = matchingInvs.reduce((sum, inv) => sum + parseInvoiceAmount(inv), 0);
      } else {
        amt = parseInvoiceAmount(monthInv);
      }
      const program = resolveInvoicedPartnerProgram(c, monthInv);
      if (!totals[program]) {
        totals[program] = {
          program,
          count: 0,
          totalAmount: 0,
          isAutoGeneratedInNs: program === 'Dashback',
        };
      }
      totals[program].count += 1;
      totals[program].totalAmount += amt;
      allCount += 1;
      allTotalAmount += amt;
    }

    const items = programOrder
      .map((p) => totals[p])
      .filter((item) => item && item.count > 0);

    const activeTotalAmount =
      filters.partnerPrograms.length === 0
        ? allTotalAmount
        : filters.partnerPrograms.reduce((sum, p) => sum + (totals[p]?.totalAmount ?? 0), 0);
    const activeTotalCount =
      filters.partnerPrograms.length === 0
        ? allCount
        : filters.partnerPrograms.reduce((sum, p) => sum + (totals[p]?.count ?? 0), 0);

    return {
      items,
      allCount,
      allTotalAmount,
      activeTotalAmount,
      activeTotalCount,
      hasDashback: (totals['Dashback']?.count ?? 0) > 0,
    };
  }, [
    baseFilteredCompanies,
    monthInvoicesMap,
    resolveInvoicedPartnerProgram,
    filters.partnerPrograms,
    filters.invoiceType,
    getMatchingMonthInvoicesForType,
  ]);

  // Breakdown of invoice totals by invoiceType for the currently applied filters and selectedMonth
  const invoiceTypeBreakdown = useMemo(() => {
    const typeTotals: Record<string, { type: string; count: number; totalAmount: number }> = {};
    for (const defaultType of DEFAULT_INVOICE_TYPES) {
      typeTotals[defaultType] = { type: defaultType, count: 0, totalAmount: 0 };
    }

    let allTypesCount = 0;
    let allTypesTotalAmount = 0;

    // Aggregate across baseFilteredCompanies (and active partnerPrograms if set)
    for (const c of baseFilteredCompanies) {
      if (filters.partnerPrograms.length > 0) {
        const monthInv = monthInvoicesMap[c.id];
        if (!monthInv || !filters.partnerPrograms.includes(resolveInvoicedPartnerProgram(c, monthInv))) {
          continue;
        }
      }
      const companyInvs = getMatchingMonthInvoicesForType(c.id, 'all');
      for (const inv of companyInvs) {
        const typeLabel = normalizeInvoiceTypeLabel(
          inv.invoiceType || (inv as any).type || (inv as any).invoice_type
        );
        const amt = parseInvoiceAmount(inv);

        if (!typeTotals[typeLabel]) {
          typeTotals[typeLabel] = { type: typeLabel, count: 0, totalAmount: 0 };
        }
        typeTotals[typeLabel].count += 1;
        typeTotals[typeLabel].totalAmount += amt;

        allTypesCount += 1;
        allTypesTotalAmount += amt;
      }
    }

    const items = Object.values(typeTotals)
      .filter((item) => item.totalAmount > 0)
      .sort((a, b) => {
        const idxA = DEFAULT_INVOICE_TYPES.indexOf(a.type as any);
        const idxB = DEFAULT_INVOICE_TYPES.indexOf(b.type as any);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return b.totalAmount - a.totalAmount;
      });

    const activeTotalAmount =
      filters.invoiceType === 'all'
        ? allTypesTotalAmount
        : typeTotals[filters.invoiceType]?.totalAmount ?? 0;
    const activeTotalCount =
      filters.invoiceType === 'all'
        ? allTypesCount
        : typeTotals[filters.invoiceType]?.count ?? 0;

    return {
      items,
      allTypesCount,
      allTypesTotalAmount,
      activeTotalAmount,
      activeTotalCount,
    };
  }, [
    baseFilteredCompanies,
    filters.invoiceType,
    filters.partnerPrograms,
    monthInvoicesMap,
    resolveInvoicedPartnerProgram,
    getMatchingMonthInvoicesForType,
  ]);

  // Breakdown of invoiced customers by Invoice Origin/Source (Created in Prospect+ vs NetSuite Sync vs Imported)
  const invoiceSourceBreakdown = useMemo(() => {
    const sourceOrder: InvoiceOriginKey[] = ['prospectplus_app', 'netsuite_sync', 'imported'];
    const labels: Record<InvoiceOriginKey, string> = {
      prospectplus_app: 'Created in Prospect+',
      netsuite_sync: 'NetSuite Sync',
      imported: 'Imported',
    };
    const totals: Record<
      InvoiceOriginKey,
      { source: InvoiceOriginKey; label: string; count: number; totalAmount: number }
    > = {
      prospectplus_app: { source: 'prospectplus_app', label: labels.prospectplus_app, count: 0, totalAmount: 0 },
      netsuite_sync: { source: 'netsuite_sync', label: labels.netsuite_sync, count: 0, totalAmount: 0 },
      imported: { source: 'imported', label: labels.imported, count: 0, totalAmount: 0 },
    };

    let allCount = 0;
    let allTotalAmount = 0;

    for (const c of baseFilteredCompanies) {
      const monthInv = monthInvoicesMap[c.id];
      if (!monthInv) continue;
      if (
        filters.partnerPrograms.length > 0 &&
        !filters.partnerPrograms.includes(resolveInvoicedPartnerProgram(c, monthInv))
      ) {
        continue;
      }

      if (filters.invoiceType !== 'all') {
        const matchingInvs = getMatchingMonthInvoicesForType(c.id, filters.invoiceType);
        if (matchingInvs.length === 0) continue;
        for (const inv of matchingInvs) {
          const origin = resolveInvoiceOrigin(inv).key;
          const amt = parseInvoiceAmount(inv);
          totals[origin].count += 1;
          totals[origin].totalAmount += amt;
          allCount += 1;
          allTotalAmount += amt;
        }
      } else {
        const origin = resolveInvoiceOrigin(monthInv).key;
        const amt = parseInvoiceAmount(monthInv);
        totals[origin].count += 1;
        totals[origin].totalAmount += amt;
        allCount += 1;
        allTotalAmount += amt;
      }
    }

    const items = sourceOrder
      .map((s) => totals[s])
      .filter((item) => item.count > 0);

    const activeTotalAmount =
      filters.invoiceSource === 'all'
        ? allTotalAmount
        : totals[filters.invoiceSource]?.totalAmount ?? 0;
    const activeTotalCount =
      filters.invoiceSource === 'all'
        ? allCount
        : totals[filters.invoiceSource]?.count ?? 0;

    return {
      items,
      allCount,
      allTotalAmount,
      activeTotalAmount,
      activeTotalCount,
    };
  }, [
    baseFilteredCompanies,
    monthInvoicesMap,
    filters.partnerPrograms,
    filters.invoiceType,
    filters.invoiceSource,
    resolveInvoicedPartnerProgram,
    getMatchingMonthInvoicesForType,
  ]);

  // Reset invoiceType filter to 'all' if the selected type has $0 value in the current month/scope
  useEffect(() => {
    if (
      !loading &&
      !loadingInvoices &&
      filters.invoiceType !== 'all' &&
      !invoiceTypeBreakdown.items.some((item) => item.type === filters.invoiceType)
    ) {
      applyFilters((prev) => ({
        ...prev,
        filters: { ...prev.filters, invoiceType: 'all' },
      }));
    }
  }, [loading, loadingInvoices, filters.invoiceType, invoiceTypeBreakdown.items]);

  // Prune any selected partnerPrograms that have 0 invoiced items in the current month/scope
  useEffect(() => {
    if (loading || loadingInvoices || filters.partnerPrograms.length === 0) return;
    const valid = filters.partnerPrograms.filter((p) =>
      partnerProgramBreakdown.items.some((item) => item.program === p)
    );
    if (valid.length !== filters.partnerPrograms.length) {
      applyFilters((prev) => ({
        ...prev,
        filters: { ...prev.filters, partnerPrograms: valid },
      }));
    }
  }, [loading, loadingInvoices, filters.partnerPrograms, partnerProgramBreakdown.items]);

  // Sort filtered companies when a column header sort is active
  const sortedCompanies = useMemo(() => {
    return sortCustomerInvoicingCompanies({
      companies: filteredCompanies,
      sortColumn,
      sortDirection,
      monthInvoicesMap,
      lastInvoicesMap,
      reconciliationByCompanyId,
      resolveFranchiseeName: (c) =>
        resolveFranchiseeDisplayName(c.franchisee, c, franchisees) || c.franchisee || 'Unassigned',
    });
  }, [
    filteredCompanies,
    sortColumn,
    sortDirection,
    monthInvoicesMap,
    lastInvoicesMap,
    reconciliationByCompanyId,
    franchisees,
  ]);

  // Total pages and Paginated subset
  const totalPages = Math.max(1, Math.ceil(sortedCompanies.length / pageSize));

  // Clamp currentPage if restored page exceeds totalPages once data has loaded
  useEffect(() => {
    if (!loading && !loadingInvoices && sortedCompanies.length > 0 && currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [loading, loadingInvoices, sortedCompanies.length, currentPage, totalPages]);

  const paginatedCompanies = useMemo(() => {
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * pageSize;
    return sortedCompanies.slice(start, start + pageSize);
  }, [sortedCompanies, currentPage, totalPages, pageSize]);

  // On-demand invoice fetch when Admin pages through companies or filters by a specific Franchisee
  useEffect(() => {
    if (loading || companies.length === 0) return;
    if (!isFranchisee && filters.franchisee !== 'all' && franchiseeScopedCompanies.length <= 300) {
      void fetchInvoicesForCompanyIds(franchiseeScopedCompanies.map((c) => c.id));
    } else if (paginatedCompanies.length > 0) {
      void fetchInvoicesForCompanyIds(paginatedCompanies.map((c) => c.id));
    }
  }, [
    loading,
    companies.length,
    isFranchisee,
    filters.franchisee,
    franchiseeScopedCompanies,
    paginatedCompanies,
    fetchInvoicesForCompanyIds,
  ]);

  // When Admin switches billing month, fetch that month's global invoice summaries in the background
  useEffect(() => {
    if (loading || isFranchisee || companies.length <= 250) return;
    void fetchGlobalInvoicesSummary(selectedMonth);
  }, [selectedMonth, loading, isFranchisee, companies.length, fetchGlobalInvoicesSummary]);

  // When searching by Invoice ID (e.g. "INV1380471"), also query the server across all months
  useEffect(() => {
    const query = filters.invoiceId.trim();
    if (!query || loading || isFranchisee || companies.length === 0) {
      setIsSearchingInvoiceId(false);
      return;
    }

    const controller = new AbortController();
    setIsSearchingInvoiceId(true);

    const searchParams = new URLSearchParams({
      onlyInvoices: 'true',
      invoiceId: query,
    });
    if (userUid) searchParams.set('uid', userUid);
    searchParams.set('isFranchisee', isFranchisee ? 'true' : 'false');

    fetch(
      `/api/invoices/customer-invoicing?${searchParams.toString()}`,
      { cache: 'no-store', signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.success && payload.groupedInvoices) {
          mergeGroupedInvoices(payload.groupedInvoices);
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          console.warn('Invoice ID server lookup failed:', err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsSearchingInvoiceId(false);
        }
      });

    return () => controller.abort();
  }, [filters.invoiceId, loading, isFranchisee, companies.length, mergeGroupedInvoices]);

  // Refresh invoices (uses server API or scoped company subcollections for franchisees)
  const refreshMonthInvoices = useCallback(async () => {
    setLoadingInvoices(true);
    try {
      const targetIds = franchiseeScopedCompanies.map((c) => c.id);
      if (isFranchisee || (targetIds.length > 0 && targetIds.length <= 300)) {
        await fetchInvoicesForCompanyIds(targetIds, true);
      } else {
        const visibleIds = paginatedCompanies.map((c) => c.id);
        await Promise.all([
          fetchInvoicesForCompanyIds(visibleIds, true),
          fetchGlobalInvoicesSummary(selectedMonth),
        ]);
      }
    } catch (err) {
      console.error('Failed to refresh invoices:', err);
    } finally {
      setLoadingInvoices(false);
    }
  }, [
    isFranchisee,
    franchiseeScopedCompanies,
    paginatedCompanies,
    selectedMonth,
    fetchInvoicesForCompanyIds,
    fetchGlobalInvoicesSummary,
  ]);

  // Monthly statistics & Uninvoiced customers list for the active franchisee scope
  const monthlyStats = useMemo(() => {
    let totalSigned = 0;
    let invoicedCount = 0;
    let totalInvoicedAmount = 0;
    const uninvoicedList: Lead[] = [];

    for (const c of visibleFranchiseeScopedCompanies) {
      const inv = monthInvoicesMap[c.id];
      if (inv) {
        totalSigned++;
        invoicedCount++;
        const amt = Number(inv.invoiceTotal ?? (inv as any).totalAmount ?? 0);
        if (!isNaN(amt)) totalInvoicedAmount += amt;
      } else if (!isLostCustomerOrLead(c)) {
        totalSigned++;
        const lastInv = lastInvoicesMap[c.id];
        const isRestrictedForFranchisee =
          isFranchisee && (isNpPrefixedCustomer(c) || isDashbackCustomer(c, lastInv));
        if (!isRestrictedForFranchisee) {
          uninvoicedList.push(c);
        }
      }
    }

    return {
      totalSigned,
      invoicedCount,
      notInvoicedCount: uninvoicedList.length,
      totalInvoicedAmount,
      uninvoicedList,
    };
  }, [visibleFranchiseeScopedCompanies, monthInvoicesMap, lastInvoicesMap, isFranchisee]);

  // Filtered monthly statistics for the KPI cards & filter-region status tabs (respects all active filters except `invoiceStatus`)
  const filteredMonthlyStats = useMemo(() => {
    let invoicedCount = 0;
    let notInvoicedCount = 0;
    let totalInvoicedAmount = 0;

    for (const c of reportScopedCompanies) {
      if (filters.invoiceType !== 'all') {
        const matchingInvs = getMatchingMonthInvoicesForType(c.id, filters.invoiceType);
        if (matchingInvs.length > 0) {
          invoicedCount++;
          for (const inv of matchingInvs) {
            totalInvoicedAmount += parseInvoiceAmount(inv);
          }
        } else {
          notInvoicedCount++;
        }
      } else {
        const inv = monthInvoicesMap[c.id];
        if (inv) {
          invoicedCount++;
          const amt = Number(inv.invoiceTotal ?? (inv as any).totalAmount ?? 0);
          if (!isNaN(amt)) totalInvoicedAmount += amt;
        } else {
          notInvoicedCount++;
        }
      }
    }

    return {
      totalSigned: reportScopedCompanies.length,
      invoicedCount,
      notInvoicedCount,
      totalInvoicedAmount,
    };
  }, [reportScopedCompanies, filters.invoiceType, getMatchingMonthInvoicesForType, monthInvoicesMap]);

  // Admin Territory Completion Tracker Matrix (across all franchisees)
  const adminFranchiseeTrackerList = useMemo(() => {
    if (!userProfile || isFranchisee || uniqueFranchisees.length === 0) return [];
    const byFranchisee: Record<
      string,
      {
        name: string;
        totalSigned: number;
        invoicedCount: number;
        prospectPlusInvoicedCount: number;
        totalAmount: number;
      }
    > = {};

    for (const f of uniqueFranchisees) {
      byFranchisee[f.name] = {
        name: f.name,
        totalSigned: 0,
        invoicedCount: 0,
        prospectPlusInvoicedCount: 0,
        totalAmount: 0,
      };
    }

    for (const c of companies) {
      if (!isEligibleCustomerForBillingMonth(c, selectedMonth)) continue;
      const fName = resolveFranchiseeDisplayName(c.franchisee, c, franchisees) || (c.franchisee || '').trim();
      if (!fName || !byFranchisee[fName]) continue;
      const invs = groupedInvoices[c.id] || [];
      const monthInv = invs.find(
        (inv) =>
          !isExcludedCustomerInvoicingInvoice(inv) &&
          extractInvoiceYearMonth(inv).includes(selectedMonth)
      );
      if (isNpPrefixedCustomer(c) && !monthInv) {
        continue;
      }
      if (isLostCustomerOrLead(c) && !monthInv) {
        continue;
      }
      byFranchisee[fName].totalSigned += 1;
      if (monthInv) {
        byFranchisee[fName].invoicedCount += 1;
        byFranchisee[fName].totalAmount += parseInvoiceAmount(monthInv);
        const hasProspectPlusMonthInv = invs.some(
          (inv) =>
            !isExcludedCustomerInvoicingInvoice(inv) &&
            extractInvoiceYearMonth(inv).includes(selectedMonth) &&
            resolveInvoiceOrigin(inv).key === 'prospectplus_app'
        );
        if (hasProspectPlusMonthInv) {
          byFranchisee[fName].prospectPlusInvoicedCount += 1;
        }
      }
    }

    return Object.values(byFranchisee)
      .map((item) => {
        const keyLower = item.name.trim().toLowerCase();
        const sanitizedKey = `${keyLower.replace(/[^a-z0-9_-]/g, '_')}_${selectedMonth}`;
        const completion =
          allMonthCompletions[keyLower] || allMonthCompletions[sanitizedKey] || null;
        const reminder =
          allMonthReminders[keyLower] || allMonthReminders[sanitizedKey] || null;
        const uninvoicedCount = Math.max(0, item.totalSigned - item.invoicedCount);
        const pct =
          item.totalSigned > 0 ? Math.round((item.invoicedCount / item.totalSigned) * 100) : 0;

        return {
          ...item,
          uninvoicedCount,
          pct,
          isCompleted: Boolean(completion),
          completion,
          reminder,
        };
      })
      .sort((a, b) => {
        if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
        if (b.pct !== a.pct) return b.pct - a.pct;
        return a.name.localeCompare(b.name);
      });
  }, [
    userProfile,
    isFranchisee,
    uniqueFranchisees,
    companies,
    groupedInvoices,
    selectedMonth,
    allMonthCompletions,
    allMonthReminders,
  ]);

  const adminTrackerSummary = useMemo(() => {
    const total = adminFranchiseeTrackerList.length;
    const completed = adminFranchiseeTrackerList.filter((f) => f.isCompleted).length;
    const pending = total - completed;
    const readyButUnmarked = adminFranchiseeTrackerList.filter(
      (f) => !f.isCompleted && f.totalSigned > 0 && f.invoicedCount > 0
    ).length;
    const startedProspectPlus = adminFranchiseeTrackerList.filter(
      (f) => !f.isCompleted && f.prospectPlusInvoicedCount > 0
    ).length;
    return { total, completed, pending, readyButUnmarked, startedProspectPlus };
  }, [adminFranchiseeTrackerList]);

  const filteredTrackerList = useMemo(() => {
    const query = trackerSearchQuery.trim().toLowerCase();
    return adminFranchiseeTrackerList.filter((item) => {
      if (trackerStatusFilter === 'pending' && item.isCompleted) return false;
      if (
        trackerStatusFilter === 'started_prospect_plus' &&
        (item.isCompleted || item.prospectPlusInvoicedCount === 0)
      ) {
        return false;
      }
      if (trackerStatusFilter === 'completed' && !item.isCompleted) return false;
      if (query && !item.name.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [adminFranchiseeTrackerList, trackerStatusFilter, trackerSearchQuery]);

  const handleSendFranchiseeReminder = useCallback(
    async (target: {
      name: string;
      totalSigned: number;
      invoicedCount: number;
      uninvoicedCount: number;
      totalAmount: number;
    }) => {
      setRemindingFranchiseeKey(target.name);
      try {
        const res = await fetch('/api/invoices/remind-franchisee', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            billingMonth: selectedMonth,
            billingMonthLabel: selectedMonthLabel,
            remindedByUid: userProfile?.uid,
            remindedByName:
              userProfile?.displayName ||
              [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
              'MailPlus Accounts',
            targets: [
              {
                franchiseeName: target.name,
                totalSignedCustomers: target.totalSigned,
                invoicedCustomersCount: target.invoicedCount,
                uninvoicedCustomersCount: target.uninvoicedCount,
                totalInvoicedAmount: target.totalAmount,
              },
            ],
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to send reminder');

        const keyLower = target.name.trim().toLowerCase();
        setAllMonthReminders((prev) => ({
          ...prev,
          [keyLower]: {
            franchiseeName: target.name,
            billingMonth: selectedMonth,
            lastRemindedAt: new Date().toISOString(),
            lastRemindedByName: userProfile?.displayName || 'Admin',
            reminderCount: (prev[keyLower]?.reminderCount || 0) + 1,
          },
        }));

        toast({
          title: `Reminder Sent to ${target.name}`,
          description: `Email and in-app notification sent for ${selectedMonthLabel} invoicing completion.`,
        });
      } catch (err: any) {
        toast({
          variant: 'destructive',
          title: 'Failed to Send Reminder',
          description: err?.message || 'Could not send reminder.',
        });
      } finally {
        setRemindingFranchiseeKey(null);
      }
    },
    [selectedMonth, selectedMonthLabel, userProfile, toast]
  );

  const handleBulkRemindPending = useCallback(async () => {
    const pendingTargets = adminFranchiseeTrackerList.filter((f) => !f.isCompleted);
    if (pendingTargets.length === 0) return;

    const confirmed = window.confirm(
      `Send a monthly invoicing completion reminder (Email + In-App Notification) to all ${pendingTargets.length} pending franchisee(s) for ${selectedMonthLabel}?`
    );
    if (!confirmed) return;

    setIsBulkReminding(true);
    try {
      const res = await fetch('/api/invoices/remind-franchisee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billingMonth: selectedMonth,
          billingMonthLabel: selectedMonthLabel,
          remindedByUid: userProfile?.uid,
          remindedByName:
            userProfile?.displayName ||
            [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
            'MailPlus Accounts',
          targets: pendingTargets.map((t) => ({
            franchiseeName: t.name,
            totalSignedCustomers: t.totalSigned,
            invoicedCustomersCount: t.invoicedCount,
            uninvoicedCustomersCount: t.uninvoicedCount,
            totalInvoicedAmount: t.totalAmount,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send bulk reminders');

      await fetchMonthCompletionStatus();
      toast({
        title: `Sent ${pendingTargets.length} Completion Reminders`,
        description: `All pending franchisees have been notified via email and in-app notification for ${selectedMonthLabel}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Bulk Reminder Error',
        description: err?.message || 'Failed to send bulk reminders.',
      });
    } finally {
      setIsBulkReminding(false);
    }
  }, [adminFranchiseeTrackerList, selectedMonth, selectedMonthLabel, userProfile, fetchMonthCompletionStatus, toast]);

  // Show sticky bottom completion bar when scrolling down the page
  useEffect(() => {
    const onScroll = () => {
      if (typeof window === 'undefined') return;
      setShowStickyCompletionBar(window.scrollY > 280);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Track latest completion & stats for exit-intent reminder toast when franchisee navigates away
  const exitReminderStateRef = useRef({
    isFranchisee: false,
    hasCompleted: false,
    invoicedCount: 0,
    totalSigned: 0,
    selectedMonth: '',
    selectedMonthLabel: '',
  });
  exitReminderStateRef.current = {
    isFranchisee,
    hasCompleted: Boolean(monthCompletion),
    invoicedCount: monthlyStats.invoicedCount,
    totalSigned: monthlyStats.totalSigned,
    selectedMonth,
    selectedMonthLabel,
  };

  useEffect(() => {
    return () => {
      const st = exitReminderStateRef.current;
      if (typeof window === 'undefined') return;
      // Don't show exit toast if navigating into the customer invoice creation workbench
      if (window.location.pathname.includes('/invoices/create')) return;
      if (!st.hasCompleted && st.invoicedCount > 0 && st.totalSigned > 0) {
        sonnerToast.warning(`Mandatory Step Pending: ${st.selectedMonthLabel} Invoicing`, {
          description: `You have invoiced ${st.invoicedCount} of ${st.totalSigned} customers, but haven't clicked "Complete Invoicing" to notify Accounts yet.`,
          duration: 9000,
          action: {
            label: 'Complete Now',
            onClick: () => {
              window.location.href = `/admin/customer-invoicing?month=${encodeURIComponent(
                st.selectedMonth
              )}&complete=true`;
            },
          },
        });
      }
    };
  }, []);

  // Save the current customer queue and active filters into sessionStorage and navigate to the workbench
  const navigateToCustomerInvoiceWorkbench = useCallback(
    (targetCompany: Lead, sourceList: Lead[] = filteredCompanies) => {
      savePersistedInvoicingState({
        selectedMonth,
        filters,
        currentPage,
        pageSize,
      });

      try {
        const queueList = (sourceList.length > 0 ? sourceList : visibleFranchiseeScopedCompanies)
          .filter((c) => {
            if (isNpPrefixedCustomer(c)) return false;
            if (
              isFranchisee &&
              isDashbackCustomer(c, monthInvoicesMap[c.id] || lastInvoicesMap[c.id])
            ) {
              return false;
            }
            return true;
          })
          .map((c) => buildCustomerQueueItem(c, Boolean(monthInvoicesMap[c.id]), selectedMonth));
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

      const targetUrl = `/companies/${targetCompany.id}/invoices/create?month=${encodeURIComponent(
        selectedMonth
      )}`;
      if (typeof window !== 'undefined') {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      } else {
        router.push(targetUrl);
      }
    },
    [
      filteredCompanies,
      franchiseeScopedCompanies,
      monthInvoicesMap,
      selectedMonth,
      filters,
      currentPage,
      pageSize,
      activeFranchiseeName,
      router,
    ]
  );

  // Navigate to Prev / Next Month (staged in draft until Apply Filters)
  const handleStepMonth = (delta: number) => {
    try {
      const current = parse(`${draftInvoicingState.selectedMonth}-01`, 'yyyy-MM-dd', new Date());
      const next = addMonths(current, delta);
      setDraftInvoicingState((prev) => ({ ...prev, selectedMonth: format(next, 'yyyy-MM') }));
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
    resetFilters({
      selectedMonth: defaultMonthInfo.yearMonth,
      filters: {
        franchisee: isFranchisee && activeFranchiseeName ? activeFranchiseeName : 'all',
        customerId: 'all',
        companyName: '',
        companyId: '',
        invoiceId: '',
        invoiceStatus: 'all',
        invoiceType: 'all',
        partnerPrograms: [],
        invoiceSource: 'all',
        createdInProspectPlus: 'all',
        invoiceCreatedFrom: '',
        invoiceCreatedTo: '',
      },
      trackerStatusFilter: 'pending',
    });
    setCurrentPage(1);
  };

  const hasActiveFilters =
    filters.franchisee !== 'all' ||
    filters.customerId !== 'all' ||
    filters.companyName.trim() !== '' ||
    filters.companyId.trim() !== '' ||
    filters.invoiceId.trim() !== '' ||
    filters.invoiceStatus !== 'all' ||
    filters.invoiceType !== 'all' ||
    filters.partnerPrograms.length > 0 ||
    filters.invoiceSource !== 'all' ||
    (!isFranchisee && filters.createdInProspectPlus !== 'all') ||
    (canSeeInvoiceCreationDate &&
      (filters.invoiceCreatedFrom.trim() !== '' || filters.invoiceCreatedTo.trim() !== ''));

  const handleExportCsv = useCallback(() => {
    if (filteredCompanies.length === 0) {
      toast({
        title: 'No Data to Export',
        description: 'There are no customer records matching your current filters.',
        variant: 'destructive',
      });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Customer Invoicing CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Customer Invoicing CSV', `Month: ${selectedMonthLabel}`);
      return;
    }

    const headers = [
      'Company ID',
      'Company Name',
      'ABN',
      'Suburb / City',
      'State',
      'Postcode',
      'Franchisee',
      'Special Billing',
      'Template Saved',
      'Services Configured',
      'Billing Period',
      `${selectedMonthLabel} Status`,
      `${selectedMonthLabel} Invoice Number`,
      `${selectedMonthLabel} Invoice Type`,
      `${selectedMonthLabel} Invoice Date`,
      ...(canSeeInvoiceCreationDate ? [`${selectedMonthLabel} Invoice Created`] : []),
      `${selectedMonthLabel} Invoice Total ($)`,
      'Last Invoice Number',
      'Last Invoice Type',
      'Last Invoice Date',
      'Last Invoice Total ($)',
    ];

    const rows = sortedCompanies.map((company) => {
      const primaryId =
        company.entityId ||
        company.prospectPlusId ||
        company.internalId ||
        company.internalid ||
        company.id;

      const suburb = company.address?.city || (company.address as any)?.suburb || '';
      const state = company.address?.state || '';
      const postcode = company.address?.zip || (company.address as any)?.postcode || '';

      const spec = resolveSpecialCustomerInfo(company);
      const specialBillingStr =
        spec.isSpecial && spec.type === 'Secure Cash'
          ? `Secure Cash • Parent Billed${company.linkedSpecialAccountName
            ? ` (Linked: ${company.linkedSpecialAccountName})`
            : ''
          }`
          : '';

      const hasServices = Array.isArray(company.services) && company.services.length > 0;
      const servicesStr = hasServices
        ? company
          .services!.map((srv: any) => {
            if (typeof srv === 'string') return srv;
            const title = srv.name || srv.serviceName || 'Service';
            const rate = srv.rate !== undefined && srv.rate !== '' ? ` ($${srv.rate})` : '';
            return `${title}${rate}`;
          })
          .filter(Boolean)
          .join('; ')
        : 'Default Services';

      const companyMonthInvoices = (groupedInvoices[company.id] || []).filter((inv) => {
        if (hasExcludedCustomerInvoicingLineItems(inv)) return false;
        if (!extractInvoiceYearMonth(inv).includes(selectedMonth)) return false;
        if (filters.invoiceType !== 'all') {
          const t = normalizeInvoiceTypeLabel(
            inv.invoiceType || (inv as any).type || (inv as any).invoice_type
          );
          if (t !== filters.invoiceType) return false;
        }
        if (filters.partnerPrograms.length > 0) {
          if (!filters.partnerPrograms.includes(resolveInvoicedPartnerProgram(company, inv))) {
            return false;
          }
        }
        return true;
      });

      const primaryMonthInvoice =
        filters.invoiceType !== 'all'
          ? companyMonthInvoices[0] || monthInvoicesMap[company.id] || null
          : monthInvoicesMap[company.id] || companyMonthInvoices[0] || null;

      const monthInvoice = monthInvoicesMap[company.id];
      const isInvoicedForMonth = Boolean(monthInvoice);
      const reconciledDisposition = reconciliationByCompanyId[company.id];
      const isCancellationRequested =
        (company as any).cancellationRequested === true ||
        company.customerStatus === 'Cancellation Requested' ||
        reconciledDisposition?.action === 'cancel';

      let statusLabel = 'Needs Invoicing';
      if (isInvoicedForMonth) {
        statusLabel = 'Invoiced';
      } else if (isCancellationRequested) {
        statusLabel = 'Cancellation Requested';
      } else if (reconciledDisposition?.action === 'accounts_assistance') {
        statusLabel = 'Assistance from Accounts';
      } else if (reconciledDisposition?.action === 'sales_followup') {
        statusLabel = 'Follow-up from Sales';
      } else if (reconciledDisposition?.action === 'no_services') {
        statusLabel = 'No Services';
      }

      const monthInvoiceNumbers =
        companyMonthInvoices.length > 1
          ? companyMonthInvoices
            .map(
              (inv) =>
                inv.invoiceDocumentID || inv.documentId || inv.id || inv.invoiceInternalID || 'INV'
            )
            .join('; ')
          : primaryMonthInvoice
            ? String(
              primaryMonthInvoice.invoiceDocumentID ||
              primaryMonthInvoice.documentId ||
              primaryMonthInvoice.id ||
              primaryMonthInvoice.invoiceInternalID ||
              'INV'
            )
            : '';

      const monthInvoiceTypes =
        companyMonthInvoices.length > 1
          ? Array.from(
            new Set(
              companyMonthInvoices.map((inv) =>
                normalizeInvoiceTypeLabel(
                  inv.invoiceType || (inv as any).type || (inv as any).invoice_type
                )
              )
            )
          ).join('; ')
          : primaryMonthInvoice
            ? normalizeInvoiceTypeLabel(
              primaryMonthInvoice.invoiceType ||
              (primaryMonthInvoice as any).type ||
              (primaryMonthInvoice as any).invoice_type
            )
            : '';

      const monthInvoiceDateRaw =
        primaryMonthInvoice?.invoiceDate ||
        (primaryMonthInvoice as any)?.tranDate ||
        (primaryMonthInvoice as any)?.createdAt;
      const monthInvoiceDateStr = monthInvoiceDateRaw ? safeFormatDate(monthInvoiceDateRaw) : '';
      const monthInvoiceCreatedRaw = getInvoiceCreationDateRaw(primaryMonthInvoice);
      const monthInvoiceCreatedStr = monthInvoiceCreatedRaw
        ? safeFormatDate(monthInvoiceCreatedRaw, 'MMM d, yyyy h:mm a')
        : '';

      const monthInvoiceTotalVal =
        companyMonthInvoices.length > 1
          ? companyMonthInvoices.reduce((sum, inv) => sum + parseInvoiceAmount(inv), 0).toFixed(2)
          : primaryMonthInvoice
            ? parseInvoiceAmount(primaryMonthInvoice).toFixed(2)
            : '';

      const lastInvoice = lastInvoicesMap[company.id] || null;
      const lastInvoiceDocId = lastInvoice
        ? String(
          lastInvoice.invoiceDocumentID ||
          lastInvoice.documentId ||
          lastInvoice.id ||
          lastInvoice.invoiceInternalID ||
          'Invoice'
        )
        : '';
      const lastInvoiceTypeLabel = lastInvoice
        ? normalizeInvoiceTypeLabel(
          lastInvoice.invoiceType ||
          (lastInvoice as any).type ||
          (lastInvoice as any).invoice_type
        )
        : '';
      const lastInvoiceDateRaw =
        lastInvoice?.invoiceDate ||
        (lastInvoice as any)?.tranDate ||
        (lastInvoice as any)?.createdAt;
      const lastInvoiceDateStr = lastInvoiceDateRaw ? safeFormatDate(lastInvoiceDateRaw) : '';
      const lastInvoiceTotalStr = lastInvoice ? parseInvoiceAmount(lastInvoice).toFixed(2) : '';

      return [
        escapeCsvCell(primaryId),
        escapeCsvCell(company.companyName || ''),
        escapeCsvCell(company.abn || ''),
        escapeCsvCell(suburb),
        escapeCsvCell(state),
        escapeCsvCell(postcode),
        escapeCsvCell(resolveFranchiseeDisplayName(company.franchisee, company, franchisees) || 'Unassigned'),
        escapeCsvCell(specialBillingStr),
        escapeCsvCell(company.hasInvoiceTemplate ? 'Yes' : 'No'),
        escapeCsvCell(servicesStr),
        escapeCsvCell(selectedMonthLabel),
        escapeCsvCell(statusLabel),
        escapeCsvCell(monthInvoiceNumbers),
        escapeCsvCell(monthInvoiceTypes),
        escapeCsvCell(monthInvoiceDateStr),
        ...(canSeeInvoiceCreationDate ? [escapeCsvCell(monthInvoiceCreatedStr)] : []),
        escapeCsvCell(monthInvoiceTotalVal),
        escapeCsvCell(lastInvoiceDocId),
        escapeCsvCell(lastInvoiceTypeLabel),
        escapeCsvCell(lastInvoiceDateStr),
        escapeCsvCell(lastInvoiceTotalStr),
      ].join(',');
    });

    const csvContent = [headers.map((h) => escapeCsvCell(h)).join(','), ...rows].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const scopeSlug = (activeFranchiseeName || 'all')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const fileName = `customer_invoicing_${selectedMonth}_${scopeSlug || 'all'}_${format(
      new Date(),
      'yyyy-MM-dd'
    )}.csv`;

    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'CSV Exported',
      description: `Exported ${filteredCompanies.length.toLocaleString()} customer invoicing ${filteredCompanies.length === 1 ? 'record' : 'records'
        } for ${selectedMonthLabel}.`,
    });
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  }, [
    exportAccess,
    sortedCompanies,
    filteredCompanies.length,
    canSeeInvoiceCreationDate,
    selectedMonth,
    selectedMonthLabel,
    groupedInvoices,
    filters.invoiceType,
    filters.partnerPrograms,
    monthInvoicesMap,
    lastInvoicesMap,
    reconciliationByCompanyId,
    activeFranchiseeName,
    resolveInvoicedPartnerProgram,
    franchisees,
    toast,
  ]);

  const handleExportLineItemsCsv = useCallback(() => {
    if (sortedCompanies.length === 0) {
      toast({
        title: 'No Data to Export',
        description: 'There are no customer records matching your current filters.',
        variant: 'destructive',
      });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Customer Invoicing Line Items CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Customer Invoicing Line Items CSV', `Month: ${selectedMonthLabel}`);
      return;
    }

    const headers = [
      'Company ID',
      'Company Name',
      'ABN',
      'Suburb / City',
      'State',
      'Postcode',
      'Franchisee',
      'Partner Program',
      'Billing Period',
      'Invoice Number',
      'Invoice Internal ID',
      'Invoice Type',
      'Invoice Status',
      'Invoice Date',
      ...(canSeeInvoiceCreationDate ? ['Invoice Created'] : []),
      'Invoice Total ($)',
      'Line #',
      'Line Item',
      'Line Details',
      'Quantity',
      'Unit Rate ($)',
      'Line Amount ($)',
      'GST Applicable',
    ];

    const rows: string[] = [];

    for (const company of sortedCompanies) {
      const companyMonthInvoices = (groupedInvoices[company.id] || []).filter((inv) => {
        if (hasExcludedCustomerInvoicingLineItems(inv)) return false;
        if (!extractInvoiceYearMonth(inv).includes(selectedMonth)) return false;
        if (filters.invoiceType !== 'all') {
          const t = normalizeInvoiceTypeLabel(
            inv.invoiceType || (inv as any).type || (inv as any).invoice_type
          );
          if (t !== filters.invoiceType) return false;
        }
        if (filters.partnerPrograms.length > 0) {
          if (!filters.partnerPrograms.includes(resolveInvoicedPartnerProgram(company, inv))) {
            return false;
          }
        }
        return true;
      });

      if (companyMonthInvoices.length === 0) continue;

      const primaryId =
        company.entityId ||
        company.prospectPlusId ||
        company.internalId ||
        company.internalid ||
        company.id;
      const suburb = company.address?.city || (company.address as any)?.suburb || '';
      const state = company.address?.state || '';
      const postcode = company.address?.zip || (company.address as any)?.postcode || '';
      const franchiseeLabel =
        resolveFranchiseeDisplayName(company.franchisee, company, franchisees) || 'Unassigned';

      for (const inv of companyMonthInvoices) {
        const partnerProgram = resolveInvoicedPartnerProgram(company, inv);
        const invoiceNumber = String(
          inv.invoiceDocumentID || inv.documentId || inv.id || inv.invoiceInternalID || 'INV'
        );
        const invoiceInternalId = String(inv.invoiceInternalID || '');
        const invoiceTypeLabel = normalizeInvoiceTypeLabel(
          inv.invoiceType || (inv as any).type || (inv as any).invoice_type
        );
        const invoiceStatusLabel = String(inv.invoiceStatus || (inv as any).status || '');
        const invoiceDateRaw = inv.invoiceDate || (inv as any).tranDate || (inv as any).createdAt;
        const invoiceDateStr = invoiceDateRaw ? safeFormatDate(invoiceDateRaw) : '';
        const invoiceCreatedRaw = getInvoiceCreationDateRaw(inv);
        const invoiceCreatedStr = invoiceCreatedRaw
          ? safeFormatDate(invoiceCreatedRaw, 'MMM d, yyyy h:mm a')
          : '';
        const invoiceTotalStr = parseInvoiceAmount(inv).toFixed(2);

        const lineItems = getInvoiceLineItems(inv);

        if (lineItems.length === 0) {
          rows.push(
            [
              escapeCsvCell(primaryId),
              escapeCsvCell(company.companyName || ''),
              escapeCsvCell(company.abn || ''),
              escapeCsvCell(suburb),
              escapeCsvCell(state),
              escapeCsvCell(postcode),
              escapeCsvCell(franchiseeLabel),
              escapeCsvCell(partnerProgram),
              escapeCsvCell(selectedMonthLabel),
              escapeCsvCell(invoiceNumber),
              escapeCsvCell(invoiceInternalId),
              escapeCsvCell(invoiceTypeLabel),
              escapeCsvCell(invoiceStatusLabel),
              escapeCsvCell(invoiceDateStr),
              ...(canSeeInvoiceCreationDate ? [escapeCsvCell(invoiceCreatedStr)] : []),
              escapeCsvCell(invoiceTotalStr),
              escapeCsvCell(''),
              escapeCsvCell('(No line item breakdown)'),
              escapeCsvCell(''),
              escapeCsvCell(''),
              escapeCsvCell(''),
              escapeCsvCell(invoiceTotalStr),
              escapeCsvCell(''),
            ].join(',')
          );
          continue;
        }

        lineItems.forEach((item, idx) => {
          rows.push(
            [
              escapeCsvCell(primaryId),
              escapeCsvCell(company.companyName || ''),
              escapeCsvCell(company.abn || ''),
              escapeCsvCell(suburb),
              escapeCsvCell(state),
              escapeCsvCell(postcode),
              escapeCsvCell(franchiseeLabel),
              escapeCsvCell(partnerProgram),
              escapeCsvCell(selectedMonthLabel),
              escapeCsvCell(invoiceNumber),
              escapeCsvCell(invoiceInternalId),
              escapeCsvCell(invoiceTypeLabel),
              escapeCsvCell(invoiceStatusLabel),
              escapeCsvCell(invoiceDateStr),
              ...(canSeeInvoiceCreationDate ? [escapeCsvCell(invoiceCreatedStr)] : []),
              escapeCsvCell(invoiceTotalStr),
              escapeCsvCell(idx + 1),
              escapeCsvCell(item.service || ''),
              escapeCsvCell(item.itemDetails || ''),
              escapeCsvCell(item.qty),
              escapeCsvCell(item.rate.toFixed(2)),
              escapeCsvCell(item.totalAmount.toFixed(2)),
              escapeCsvCell(item.gstApplicable || ''),
            ].join(',')
          );
        });
      }
    }

    if (rows.length === 0) {
      toast({
        title: 'No Invoice Line Items to Export',
        description: `No invoiced records with line items matched your filters for ${selectedMonthLabel}.`,
        variant: 'destructive',
      });
      return;
    }

    const csvContent = [headers.map((h) => escapeCsvCell(h)).join(','), ...rows].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const scopeSlug = (activeFranchiseeName || 'all')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const fileName = `customer_invoicing_line_items_${selectedMonth}_${scopeSlug || 'all'}_${format(
      new Date(),
      'yyyy-MM-dd'
    )}.csv`;

    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Line Items CSV Exported',
      description: `Exported ${rows.length.toLocaleString()} line ${rows.length === 1 ? 'item' : 'items'} across matching invoices for ${selectedMonthLabel}.`,
    });
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  }, [
    exportAccess,
    sortedCompanies,
    canSeeInvoiceCreationDate,
    selectedMonth,
    selectedMonthLabel,
    groupedInvoices,
    filters.invoiceType,
    filters.partnerPrograms,
    activeFranchiseeName,
    resolveInvoicedPartnerProgram,
    franchisees,
    toast,
  ]);

  const handleExportTrackerCsv = useCallback(() => {
    if (!userProfile || isFranchisee) return;
    if (filteredTrackerList.length === 0) {
      toast({
        title: 'No Territories to Export',
        description: 'There are no franchisee territories matching your current tracker filter.',
        variant: 'destructive',
      });
      return;
    }

    const grant = exportAccess.getApprovedGrant('Franchisee Completion Tracker CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(
        'Franchisee Completion Tracker CSV',
        `Month: ${selectedMonthLabel} • ${filteredTrackerList.length} territories`
      );
      return;
    }

    const headers = [
      'Billing Month',
      'Franchisee',
      'Completion Status',
      'Signed Customers',
      'Invoiced Customers',
      'Uninvoiced Customers',
      'Completion (%)',
      'Invoiced Total ($)',
      'Invoiced via Prospect+',
      'Completed At',
      'Last Reminded At',
      'Reminder Count',
    ];

    const rows = filteredTrackerList.map((item) => {
      const statusLabel = item.isCompleted
        ? 'Completed'
        : item.invoicedCount > 0 && item.uninvoicedCount === 0
          ? '100% Billed - Unmarked'
          : 'Pending';

      return [
        escapeCsvCell(selectedMonthLabel),
        escapeCsvCell(item.name),
        escapeCsvCell(statusLabel),
        escapeCsvCell(item.totalSigned),
        escapeCsvCell(item.invoicedCount),
        escapeCsvCell(item.uninvoicedCount),
        escapeCsvCell(`${item.pct}%`),
        escapeCsvCell(item.totalAmount.toFixed(2)),
        escapeCsvCell(item.prospectPlusInvoicedCount),
        escapeCsvCell(item.completion?.completedAt ? safeFormatDate(item.completion.completedAt) : ''),
        escapeCsvCell(item.reminder?.lastRemindedAt ? safeFormatDate(item.reminder.lastRemindedAt) : ''),
        escapeCsvCell(item.reminder?.reminderCount ?? 0),
      ].join(',');
    });

    const csvContent = [headers.map((h) => escapeCsvCell(h)).join(','), ...rows].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const filterSlug = trackerStatusFilter.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
    const fileName = `franchisee_completion_tracker_${selectedMonth}_${filterSlug}_${format(
      new Date(),
      'yyyy-MM-dd'
    )}.csv`;

    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Tracker CSV Exported',
      description: `Exported ${filteredTrackerList.length.toLocaleString()} ${
        filteredTrackerList.length === 1 ? 'territory' : 'territories'
      } for ${selectedMonthLabel}.`,
    });
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  }, [
    userProfile,
    isFranchisee,
    filteredTrackerList,
    exportAccess,
    selectedMonthLabel,
    selectedMonth,
    trackerStatusFilter,
    toast,
  ]);

  const [periodLockPolicy, setPeriodLockPolicy] = useState<PeriodLockPolicyState | null>(null);
  const isSelectedMonthHistoricalLocked = isHistoricalLockedBillingMonth(
    selectedMonth,
    periodLockPolicy?.lockedUpToMonth,
    periodLockPolicy?.unlockedOverrides
  );
  const firstUninvoicedCustomer = monthlyStats.uninvoicedList[0] || null;

  if (loading || loadingInvoices) {
    return <FullScreenLoader message="Loading Customer Invoicing Hub..." />;
  }

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto pb-12">
      {/* Top Heading & Actions */}
      <PageHeader
        title={`Customer Invoicing — ${selectedMonthLabel}`}
        description={
          <>
            Review signed customers requiring invoicing for{' '}
            <strong className="font-semibold text-[#1A3D33]">{selectedMonthLabel}</strong>. Once an
            invoice is submitted for a customer, it is locked. When finished, click{' '}
            <strong className="font-semibold text-[#1A3D33]">Complete Invoicing</strong> to
            reconcile uninvoiced accounts and notify Accounts.
            {defaultMonthInfo.isFirstTwoWeeksRule &&
              selectedMonth === defaultMonthInfo.yearMonth && (
                <span className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-200/80 bg-amber-50/90 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                  Auto-selected previous month (first 2 weeks of month)
                </span>
              )}
          </>
        }
        actionsClassName="lg:flex-col lg:items-end gap-2"
        actions={
          <>
            <div className="flex flex-wrap items-center gap-2">
              {firstUninvoicedCustomer && !isSelectedMonthHistoricalLocked && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigateToCustomerInvoiceWorkbench(
                      firstUninvoicedCustomer,
                      franchiseeScopedCompanies
                    )
                  }
                  className="bg-white text-[#095c7b] hover:bg-[#095c7b]/5 border-[#095c7b]/25 font-semibold text-xs h-9 px-3.5 shadow-xs transition-colors"
                >
                  <Play className="h-3.5 w-3.5 mr-1.5 fill-[#095c7b]" aria-hidden="true" />
                  {monthlyStats.invoicedCount > 0
                    ? 'Continue Invoicing Queue'
                    : 'Start Invoicing Queue'}
                </Button>
              )}

              <Button
                size="sm"
                onClick={navigateToCompleteInvoicing}
                disabled={loading || loadingInvoices || franchiseeScopedCompanies.length === 0}
                className="bg-[#095c7b] hover:bg-[#07465e] text-white font-semibold text-xs h-9 px-4 shadow-xs transition-colors"
              >
                <MailCheck className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {monthCompletion
                  ? `Completed (${selectedMonthLabel})`
                  : `Complete Invoicing for ${selectedMonthLabel}`}
              </Button>
            </div>

            <div
              className="inline-flex items-center rounded-lg border border-[#1A3D33]/15 bg-white shadow-xs divide-x divide-[#1A3D33]/10 overflow-hidden"
              role="group"
              aria-label="Invoicing utilities"
            >
              {canImportTemplates && (
                <button
                  type="button"
                  onClick={() => setIsImportTemplatesDialogOpen(true)}
                  disabled={loading || loadingInvoices}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[#1A3D33] hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b]"
                  title="Bulk import customer invoicing templates via CSV (Admin, SuperAdmin, Finance Manager only)"
                >
                  <Bookmark className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                  <span>Import Templates</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={loading || loadingInvoices || filteredCompanies.length === 0}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[#1A3D33] hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b]"
                title="Export filtered customer invoicing summary to CSV"
              >
                <Download className="h-3.5 w-3.5 text-[#2A4E43]" aria-hidden="true" />
                <span>
                  {exportAccess.canExport || exportAccess.getApprovedGrant('Customer Invoicing CSV')
                    ? 'Export CSV'
                    : 'Request Export'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportLineItemsCsv}
                disabled={loading || loadingInvoices || filteredCompanies.length === 0}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[#095c7b] hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b]"
                title="Export each line item per invoice per customer to CSV"
              >
                <Download className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                <span>
                  {exportAccess.canExport || exportAccess.getApprovedGrant('Customer Invoicing Line Items CSV')
                    ? 'Export Line Items'
                    : 'Request Line Items'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  fetchCompanies();
                  fetchMonthCompletionStatus();
                }}
                disabled={loading || loadingInvoices}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[#1A3D33] hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                title="Refresh customer invoicing data"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#2A4E43] ${loading || loadingInvoices ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </div>
          </>
        }
      />

      {/* Finance Manager Period Lock Control */}
      <InvoicePeriodLockBar
        selectedMonth={selectedMonth}
        selectedMonthLabel={selectedMonthLabel}
        onPolicyChange={setPeriodLockPolicy}
      />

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
                <Badge className="bg-slate-800 text-white text-[10px] gap-1">
                  <Lock className="h-3 w-3" />
                  Invoices Locked
                </Badge>
              </div>
              <p className="text-xs text-emerald-800 mt-0.5">
                Submitted by <strong>{monthCompletion.submittedByName}</strong> on{' '}
                {safeFormatDate(monthCompletion.completedAt)} &bull;{' '}
                <strong>{monthCompletion.invoicedCustomersCount}</strong> Invoiced ($
                {Number(monthCompletion.totalInvoicedAmount || 0).toFixed(2)}),{' '}
                <strong>{monthCompletion.noServicesCount || 0}</strong> No Services,{' '}
                <strong>{monthCompletion.accountsAssistanceCount || 0}</strong> Accounts Assistance,{' '}
                <strong>{monthCompletion.salesFollowupCount || 0}</strong> Sales Follow-up,{' '}
                <strong>{monthCompletion.cancelledCount || 0}</strong> Cancelled.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={navigateToCompleteInvoicing}
            className="border-emerald-300 text-emerald-900 hover:bg-emerald-100 text-xs shrink-0"
          >
            View Summary (Locked)
          </Button>
        </div>
      )}

      {/* Pending Mandatory Monthly Completion Banner (When Not Yet Marked Completed) */}
      {!monthCompletion && monthlyStats.totalSigned > 0 && (isFranchisee || filters.franchisee !== 'all') && (
        <div
          role="region"
          aria-label={`Mandatory Monthly Invoicing Status for ${selectedMonthLabel}`}
          className={`rounded-xl border px-4 py-3 shadow-xs transition-colors ${monthlyStats.notInvoicedCount === 0
            ? 'border-rose-200 bg-white'
            : 'border-amber-200 bg-white'
            }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${monthlyStats.notInvoicedCount === 0
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-amber-100 text-amber-700'
                  }`}
              >
                <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    className={`text-[10px] font-bold uppercase tracking-wider border-0 ${monthlyStats.notInvoicedCount === 0
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-500 text-white'
                      }`}
                  >
                    {monthlyStats.notInvoicedCount === 0
                      ? 'Final Step Required'
                      : 'Monthly Invoicing Pending'}
                  </Badge>
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {monthlyStats.notInvoicedCount === 0
                      ? `All ${monthlyStats.totalSigned} customers invoiced — complete & lock ${selectedMonthLabel}`
                      : `${monthlyStats.invoicedCount} of ${monthlyStats.totalSigned} invoiced for ${selectedMonthLabel}`}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5 truncate">
                  {monthlyStats.notInvoicedCount === 0
                    ? `Click Complete Invoicing to compare against your 3-month average, notify Accounts, and lock ${selectedMonthLabel}.`
                    : `${monthlyStats.notInvoicedCount} uninvoiced account${monthlyStats.notInvoicedCount === 1 ? '' : 's'} remaining — invoice or reconcile as No Services / Cancel to finish.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {firstUninvoicedCustomer && !isSelectedMonthHistoricalLocked && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigateToCustomerInvoiceWorkbench(
                      firstUninvoicedCustomer,
                      franchiseeScopedCompanies
                    )
                  }
                  className="border-[#095c7b]/30 text-[#095c7b] hover:bg-sky-50 font-bold text-xs h-8 px-3"
                >
                  <Play className="h-3 w-3 mr-1.5 fill-[#095c7b]" />
                  {monthlyStats.invoicedCount > 0
                    ? `Invoice Remaining (${monthlyStats.notInvoicedCount})`
                    : 'Start Invoicing Queue'}
                </Button>
              )}

              <Button
                size="sm"
                onClick={navigateToCompleteInvoicing}
                className="bg-[#095c7b] hover:bg-[#074861] text-white font-bold text-xs h-8 px-3.5 shadow-xs"
              >
                <MailCheck className="h-3.5 w-3.5 mr-1.5 text-[#eaf143]" />
                Complete Invoicing for {selectedMonthLabel}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Franchisee Monthly Completion Tracker & One-Click Nudge Drawer (Non-Franchisee Users Only) */}
      {Boolean(userProfile) && !isFranchisee && adminFranchiseeTrackerList.length > 0 && (
        <section
          aria-label={`Franchisee Completion Tracker for ${selectedMonthLabel}`}
          className="rounded-xl border border-slate-200/90 bg-white shadow-xs overflow-hidden"
        >
          {/* Header Bar */}
          <div className="px-4 py-3.5 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70 border-b border-slate-200/80">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                <Bell className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm font-semibold text-slate-900 tracking-tight">
                    Franchisee Completion Tracker — {selectedMonthLabel}
                  </h2>
                  <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                    <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
                      {adminTrackerSummary.completed} / {adminTrackerSummary.total} Completed
                    </span>
                    <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                      {adminTrackerSummary.pending} Pending
                    </span>
                    {adminTrackerSummary.startedProspectPlus > 0 && (
                      <span className="inline-flex items-center rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-[#095c7b] ring-1 ring-inset ring-[#095c7b]/20">
                        {adminTrackerSummary.startedProspectPlus} Started in Prospect+
                      </span>
                    )}
                    {adminTrackerSummary.readyButUnmarked > 0 && (
                      <span className="inline-flex items-center rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800 ring-1 ring-inset ring-rose-600/20">
                        {adminTrackerSummary.readyButUnmarked} Invoiced &amp; Unsubmitted
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Per-franchisee invoicing progress and monthly sign-off status for {selectedMonthLabel}.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleExportTrackerCsv}
                disabled={filteredTrackerList.length === 0}
                title="Export visible franchisee completion tracker records to CSV"
                className="h-8 text-xs font-semibold border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900"
              >
                {exportAccess.canExport || exportAccess.getApprovedGrant('Franchisee Completion Tracker CSV') ? (
                  <>
                    <Download className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" aria-hidden="true" />
                    Export CSV ({filteredTrackerList.length})
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 mr-1.5 text-amber-600" aria-hidden="true" />
                    Request Export ({filteredTrackerList.length})
                  </>
                )}
              </Button>

              {adminTrackerSummary.pending > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBulkReminding}
                  onClick={handleBulkRemindPending}
                  className="h-8 text-xs border-amber-300 bg-amber-50/90 hover:bg-amber-100 text-amber-900 font-semibold"
                >
                  {isBulkReminding ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                      Sending Reminders...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5 mr-1.5 text-amber-700" aria-hidden="true" />
                      Remind All Pending ({adminTrackerSummary.pending})
                    </>
                  )}
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setIsTrackerExpanded((prev) => !prev)}
                aria-expanded={isTrackerExpanded}
                className="h-8 text-xs font-semibold text-[#095c7b] hover:bg-sky-50 hover:text-[#07475f]"
              >
                {isTrackerExpanded ? (
                  <>
                    <ChevronUp className="h-4 w-4 mr-1" aria-hidden="true" />
                    Hide Territories
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-4 w-4 mr-1" aria-hidden="true" />
                    View Territories ({adminFranchiseeTrackerList.length})
                  </>
                )}
              </Button>
            </div>
          </div>

          {isTrackerExpanded && (
            <div className="divide-y divide-slate-100">
              {/* Filter & Search Toolbar */}
              <div className="px-4 py-3 sm:px-5 bg-white flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div
                    role="tablist"
                    aria-label="Filter territories by completion status"
                    className="inline-flex items-center bg-slate-100/90 rounded-lg p-0.5 text-xs tabular-nums flex-wrap"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={draftInvoicingState.trackerStatusFilter === 'pending'}
                      onClick={() => setDraftInvoicingState((prev) => ({ ...prev, trackerStatusFilter: 'pending' }))}
                      className={`px-3 py-1.5 rounded-md font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        draftInvoicingState.trackerStatusFilter === 'pending'
                          ? 'bg-white text-amber-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Pending Completion ({adminTrackerSummary.pending})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={draftInvoicingState.trackerStatusFilter === 'started_prospect_plus'}
                      onClick={() =>
                        setDraftInvoicingState((prev) => ({
                          ...prev,
                          trackerStatusFilter: 'started_prospect_plus',
                        }))
                      }
                      className={`px-3 py-1.5 rounded-md font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        draftInvoicingState.trackerStatusFilter === 'started_prospect_plus'
                          ? 'bg-white text-[#095c7b] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Started in Prospect+ ({adminTrackerSummary.startedProspectPlus})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={draftInvoicingState.trackerStatusFilter === 'completed'}
                      onClick={() => setDraftInvoicingState((prev) => ({ ...prev, trackerStatusFilter: 'completed' }))}
                      className={`px-3 py-1.5 rounded-md font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        draftInvoicingState.trackerStatusFilter === 'completed'
                          ? 'bg-white text-emerald-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Completed ({adminTrackerSummary.completed})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={draftInvoicingState.trackerStatusFilter === 'all'}
                      onClick={() => setDraftInvoicingState((prev) => ({ ...prev, trackerStatusFilter: 'all' }))}
                      className={`px-3 py-1.5 rounded-md font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        draftInvoicingState.trackerStatusFilter === 'all'
                          ? 'bg-white text-[#095c7b] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All ({adminTrackerSummary.total})
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" aria-hidden="true" />
                    <Input
                      value={trackerSearchQuery}
                      onChange={(e) => setTrackerSearchQuery(e.target.value)}
                      onKeyDown={(e) =>
                        onFilterKeyDown(e, () => {
                          applyFilters();
                          setCurrentPage(1);
                        })
                      }
                      placeholder="Search franchisee..."
                      aria-label="Search franchisee territories"
                      className="h-8 w-52 pl-8 pr-7 text-xs bg-white border-slate-200 focus-visible:ring-[#095c7b]"
                    />
                    {trackerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setTrackerSearchQuery('')}
                        className="absolute right-2 top-2 text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:text-slate-900"
                        aria-label="Clear franchisee search"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between xl:justify-end gap-3 flex-wrap">
                  <p className="text-[11px] text-slate-500">
                    <strong className="font-semibold text-slate-700">Notify</strong> sends an HTML email reminder &amp; in-app Bell link.
                  </p>
                  <ApplyFiltersButton
                    onApply={() => {
                      applyFilters();
                      setCurrentPage(1);
                    }}
                    hasUnappliedFilters={hasUnappliedFilters}
                    isLoading={loading || loadingInvoices}
                  />
                </div>
              </div>

              {/* Territory Grid */}
              <div className="p-4 sm:p-5 bg-slate-50/40">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[420px] overflow-y-auto pr-1">
                  {filteredTrackerList.length === 0 ? (
                    <div className="col-span-full py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-white">
                      <p className="text-sm font-medium text-slate-700">
                        No franchisee territories match your current filter.
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Clear your search query or switch to the All tab to inspect every territory.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTrackerSearchQuery('');
                          setDraftInvoicingState((prev) => ({ ...prev, trackerStatusFilter: 'all' }));
                          applyFilters((prev) => ({ ...prev, trackerStatusFilter: 'all' }));
                        }}
                        className="mt-3 h-8 text-xs font-semibold"
                      >
                        Show All Territories
                      </Button>
                    </div>
                  ) : (
                    filteredTrackerList.map((item) => {
                      const isSelectedFran = filters.franchisee === item.name;
                      const isRemindingThis = remindingFranchiseeKey === item.name;
                      const isReadyUnmarked = !item.isCompleted && item.invoicedCount > 0 && item.uninvoicedCount === 0;

                      return (
                        <div
                          key={item.name}
                          className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-all duration-150 bg-white ${
                            item.isCompleted
                              ? 'border-emerald-200/90 bg-emerald-50/15'
                              : isReadyUnmarked
                                ? 'border-rose-200 bg-rose-50/20'
                                : 'border-slate-200 hover:border-slate-300 hover:shadow-xs'
                          } ${isSelectedFran ? 'ring-2 ring-[#095c7b] border-[#095c7b]' : ''}`}
                        >
                          {/* Top Row: Territory Name & Status Badge */}
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  applyFilters((prev) => ({
                                    ...prev,
                                    filters: {
                                      ...prev.filters,
                                      franchisee:
                                        prev.filters.franchisee === item.name ? 'all' : item.name,
                                      customerId: 'all',
                                    },
                                  }));
                                  setCurrentPage(1);
                                }}
                                className="text-left font-semibold text-xs sm:text-sm text-slate-900 hover:text-[#095c7b] truncate block min-w-0 focus-visible:outline-none focus-visible:underline"
                                title={`Filter customer table by ${item.name}`}
                              >
                                {item.name}
                              </button>

                              {item.isCompleted ? (
                                <Badge className="bg-emerald-600 text-white border-0 text-[10px] font-semibold px-2 py-0.5 shrink-0">
                                  <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                                  Completed
                                </Badge>
                              ) : isReadyUnmarked ? (
                                <Badge className="bg-rose-600 text-white border-0 text-[10px] font-semibold px-2 py-0.5 shrink-0">
                                  100% Billed • Unmarked
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] font-semibold px-2 py-0.5 shrink-0"
                                >
                                  Pending
                                </Badge>
                              )}
                            </div>

                            {/* Metrics + Progress Bar */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                                <div className="text-slate-600 truncate">
                                  <span className="font-semibold text-slate-800">
                                    {item.invoicedCount}
                                  </span>{' '}
                                  / {item.totalSigned} invoiced
                                  {item.totalAmount > 0 && (
                                    <span className="text-slate-700 font-medium">
                                      {' '}• ${item.totalAmount.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                    </span>
                                  )}
                                  {item.prospectPlusInvoicedCount > 0 && (
                                    <span className="text-[#095c7b] font-semibold">
                                      {' '}• {item.prospectPlusInvoicedCount} via Prospect+
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`font-bold shrink-0 ${
                                    item.isCompleted
                                      ? 'text-emerald-700'
                                      : isReadyUnmarked
                                        ? 'text-rose-700'
                                        : 'text-slate-700'
                                  }`}
                                >
                                  {item.pct}%
                                </span>
                              </div>

                              <div
                                className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden"
                                role="progressbar"
                                aria-valuenow={item.pct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label={`${item.name} invoicing completion`}
                              >
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    item.isCompleted
                                      ? 'bg-emerald-500'
                                      : isReadyUnmarked
                                        ? 'bg-rose-500'
                                        : 'bg-[#095c7b]'
                                  }`}
                                  style={{ width: `${Math.min(100, Math.max(0, item.pct))}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Card Footer: Timestamp & Actions */}
                          <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                            <div className="text-[11px] text-slate-500 truncate min-w-0">
                              {item.isCompleted && item.completion?.completedAt ? (
                                <span className="text-emerald-700 font-medium">
                                  Done {safeFormatDate(item.completion.completedAt)}
                                </span>
                              ) : item.reminder?.lastRemindedAt ? (
                                <span className="text-amber-800 font-medium">
                                  Reminded {safeFormatDate(item.reminder.lastRemindedAt)}
                                  {item.reminder.reminderCount > 1
                                    ? ` (${item.reminder.reminderCount}×)`
                                    : ''}
                                </span>
                              ) : (
                                <span>No reminder sent</span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <Button
                                type="button"
                                size="sm"
                                variant={isSelectedFran ? 'secondary' : 'outline'}
                                onClick={() => {
                                  applyFilters((prev) => ({
                                    ...prev,
                                    filters: {
                                      ...prev.filters,
                                      franchisee:
                                        prev.filters.franchisee === item.name ? 'all' : item.name,
                                      customerId: 'all',
                                    },
                                  }));
                                  setCurrentPage(1);
                                }}
                                className={`h-7 px-2.5 text-[11px] font-semibold ${
                                  isSelectedFran
                                    ? 'bg-[#095c7b] text-white hover:bg-[#07475f]'
                                    : 'border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-[#095c7b]'
                                }`}
                              >
                                <Filter className="h-3 w-3 mr-1" aria-hidden="true" />
                                {isSelectedFran ? 'Filtered' : 'Filter'}
                              </Button>

                              {!item.isCompleted && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isRemindingThis}
                                  onClick={() => handleSendFranchiseeReminder(item)}
                                  className="h-7 px-2.5 text-[11px] border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b] hover:text-white font-semibold transition-colors duration-150"
                                >
                                  {isRemindingThis ? (
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <>
                                      <Bell className="h-3 w-3 mr-1" aria-hidden="true" />
                                      Notify
                                    </>
                                  )}
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Unified 4-Column Financial & Territory Summary Strip */}
      <section
        aria-label={`Monthly invoicing summary for ${selectedMonthLabel}`}
        className="rounded-xl border border-slate-200/90 bg-white shadow-xs overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200">
          {/* Column 1: Signed Customers */}
          <button
            type="button"
            onClick={() => {
              applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, invoiceStatus: 'all' } }));
              setCurrentPage(1);
            }}
            className={`text-left p-4 sm:p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset ${
              filters.invoiceStatus === 'all' ? 'bg-sky-50/50' : 'hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Signed Customers
              </span>
              <Building2 className="h-4 w-4 text-[#095c7b] shrink-0" aria-hidden="true" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
              {loading ? <Skeleton className="h-8 w-16" /> : filteredMonthlyStats.totalSigned.toLocaleString()}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Active signed accounts</p>
          </button>

          {/* Column 2: Needs Invoicing */}
          <button
            type="button"
            onClick={() => {
              applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, invoiceStatus: 'not_invoiced_for_month' } }));
              setCurrentPage(1);
            }}
            className={`text-left p-4 sm:p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-inset ${
              filters.invoiceStatus === 'not_invoiced_for_month' ? 'bg-amber-50/60' : 'hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                Needs Invoicing ({selectedMonthLabel})
              </span>
              <Clock className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
            </div>
            <div className="text-2xl font-bold text-amber-700 mt-1.5 tabular-nums">
              {loading || loadingInvoices ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                filteredMonthlyStats.notInvoicedCount.toLocaleString()
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Click to filter pending customers</p>
          </button>

          {/* Column 3: Invoiced */}
          <button
            type="button"
            onClick={() => {
              applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, invoiceStatus: 'invoiced_for_month' } }));
              setCurrentPage(1);
            }}
            className={`text-left p-4 sm:p-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-inset ${
              filters.invoiceStatus === 'invoiced_for_month' ? 'bg-emerald-50/60' : 'hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                Invoiced ({selectedMonthLabel})
              </span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
            </div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-2xl font-bold text-emerald-700">
                {loading || loadingInvoices ? (
                  <Skeleton className="h-8 w-16" />
                ) : (
                  filteredMonthlyStats.invoicedCount.toLocaleString()
                )}
              </span>
              {!loading && !loadingInvoices && filteredMonthlyStats.totalInvoicedAmount > 0 && (
                <span className="text-xs font-semibold text-emerald-800">
                  (${filteredMonthlyStats.totalInvoicedAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {monthCompletion ? 'Completed & locked for period' : 'Submitted for period'}
            </p>
          </button>

          {/* Column 4: Territory Scope & Progress */}
          <div className="p-4 sm:p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {isFranchisee ? 'Franchise Territory' : 'Active Scope'}
                </span>
                <Store className="h-4 w-4 text-[#095c7b] shrink-0" aria-hidden="true" />
              </div>
              <div
                className="text-lg font-bold text-slate-900 mt-1.5 truncate"
                title={activeFranchiseeName}
              >
                {loading ? <Skeleton className="h-7 w-24" /> : activeFranchiseeName}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {filteredMonthlyStats.totalSigned > 0
                  ? `${Math.round(
                      (filteredMonthlyStats.invoicedCount / filteredMonthlyStats.totalSigned) * 100
                    )}% invoiced for ${selectedMonthLabel}`
                  : 'Assigned territory'}
              </p>
            </div>
            {!loading && !loadingInvoices && filteredMonthlyStats.totalSigned > 0 && (
              <div className="mt-3 pt-2.5 border-t border-slate-100">
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((filteredMonthlyStats.invoicedCount / filteredMonthlyStats.totalSigned) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Revenue Breakdown Toggle Bar */}
        {(invoiceTypeBreakdown.items.length > 0 ||
          partnerProgramBreakdown.items.length > 0 ||
          invoiceSourceBreakdown.items.length > 0) && (
          <div className="border-t border-slate-200 bg-slate-50/70">
            <div className="px-4 py-2.5 sm:px-5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0 tabular-nums">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Breakdown
                </span>
                {invoiceTypeBreakdown.items.length > 0 && (
                  <span className="text-slate-600">
                    All Types:{' '}
                    <strong className="text-slate-900">
                      ${invoiceTypeBreakdown.allTypesTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </span>
                )}
                {partnerProgramBreakdown.items.length > 0 && (
                  <span className="text-slate-600">
                    <span className="text-slate-300 mx-1">·</span>
                    Invoiced:{' '}
                    <strong className="text-emerald-800">
                      ${partnerProgramBreakdown.allTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>{' '}
                    ({partnerProgramBreakdown.allCount})
                  </span>
                )}
                {filters.invoiceType !== 'all' && (
                  <span className="inline-flex items-center rounded bg-[#095c7b]/10 px-2 py-0.5 text-[11px] font-semibold text-[#095c7b]">
                    Type: {filters.invoiceType}
                  </span>
                )}
                {filters.partnerPrograms.length > 0 && (
                  <span className="inline-flex items-center rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Programs: {filters.partnerPrograms.join(', ')}
                  </span>
                )}
                {filters.invoiceSource !== 'all' && (
                  <span className="inline-flex items-center rounded bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-[#095c7b]">
                    Source: {filters.invoiceSource === 'prospectplus_app' ? 'Prospect+' : 'NetSuite Sync'}
                  </span>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setIsBreakdownExpanded((prev) => !prev)}
                aria-expanded={isBreakdownExpanded}
                className="h-7 px-2.5 text-xs font-semibold text-[#095c7b] hover:bg-sky-50 hover:text-[#07475f] shrink-0"
              >
                {isBreakdownExpanded ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Hide Breakdowns
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    Type, Program &amp; Source
                  </>
                )}
              </Button>
            </div>

            {isBreakdownExpanded && (
              <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
                {/* Inline Invoice Type Breakdown Bar */}
                {invoiceTypeBreakdown.items.length > 0 && (
                  <div className="px-4 py-2.5 sm:px-5 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-600 mr-1">
                        By Type:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          applyFilters((prev) => ({
                            ...prev,
                            filters: { ...prev.filters, invoiceType: 'all' },
                          }));
                          setCurrentPage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors tabular-nums ${
                          filters.invoiceType === 'all'
                            ? 'border-[#095c7b] bg-[#095c7b] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>All Types</span>
                        <span className="opacity-85">
                          ${invoiceTypeBreakdown.allTypesTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </button>

                      {invoiceTypeBreakdown.items.map((item) => {
                        const isSelected = filters.invoiceType === item.type;
                        return (
                          <button
                            key={item.type}
                            type="button"
                            onClick={() => {
                              applyFilters((prev) => ({
                                ...prev,
                                filters: {
                                  ...prev.filters,
                                  invoiceType: prev.filters.invoiceType === item.type ? 'all' : item.type,
                                },
                              }));
                              setCurrentPage(1);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors tabular-nums ${
                              isSelected
                                ? 'border-[#095c7b] bg-[#095c7b] text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span>{item.type}</span>
                            <span className="opacity-85">
                              ${item.totalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({item.count})
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-[11px] text-slate-600 tabular-nums">
                      Total:{' '}
                      <strong className="text-slate-900">
                        ${invoiceTypeBreakdown.activeTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>{' '}
                      ({invoiceTypeBreakdown.activeTotalCount})
                    </div>
                  </div>
                )}

                {/* Partner Program Breakdown Bar for Invoiced Customers */}
                {partnerProgramBreakdown.items.length > 0 && (
                  <div className="px-4 py-2.5 sm:px-5 bg-emerald-50/30 flex flex-col gap-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-emerald-800 mr-1">
                          By Partner Program:
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            applyFilters((prev) => ({
                              ...prev,
                              filters: { ...prev.filters, partnerPrograms: [] },
                            }));
                            setCurrentPage(1);
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors tabular-nums ${
                            filters.partnerPrograms.length === 0
                              ? 'border-emerald-700 bg-emerald-700 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span>All Programs</span>
                          <span className="opacity-85">
                            ${partnerProgramBreakdown.allTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({partnerProgramBreakdown.allCount})
                          </span>
                        </button>

                        {partnerProgramBreakdown.items.map((item) => {
                          const isSelected = filters.partnerPrograms.includes(item.program);
                          const isDashbackItem = item.program === 'Dashback';
                          return (
                            <button
                              key={item.program}
                              type="button"
                              onClick={() => {
                                applyFilters((prev) => {
                                  const current = prev.filters.partnerPrograms || [];
                                  const next = current.includes(item.program)
                                    ? current.filter((p) => p !== item.program)
                                    : [...current, item.program];
                                  return {
                                    ...prev,
                                    filters: {
                                      ...prev.filters,
                                      partnerPrograms: next,
                                    },
                                  };
                                });
                                setCurrentPage(1);
                              }}
                              title={
                                isDashbackItem
                                  ? 'Dashback invoices are generated automatically in NetSuite and synced to Prospect+ (not created by the franchisee).'
                                  : undefined
                              }
                              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors tabular-nums ${
                                isSelected
                                  ? isDashbackItem
                                    ? 'border-purple-700 bg-purple-700 text-white'
                                    : 'border-emerald-700 bg-emerald-700 text-white'
                                  : isDashbackItem
                                    ? 'border-purple-200 bg-purple-50/70 text-purple-900 hover:bg-purple-100'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <span>{item.program}</span>
                              {isDashbackItem && (
                                <span
                                  className={`rounded px-1 py-0 text-[9.5px] font-bold uppercase tracking-wide ${
                                    isSelected
                                      ? 'bg-white/20 text-white'
                                      : 'bg-purple-200/70 text-purple-900'
                                  }`}
                                >
                                  NS Auto
                                </span>
                              )}
                              <span className="opacity-85">
                                ${item.totalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({item.count})
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="text-[11px] text-slate-600 tabular-nums">
                        Invoiced Total:{' '}
                        <strong className="text-slate-900">
                          ${partnerProgramBreakdown.activeTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </strong>{' '}
                        ({partnerProgramBreakdown.activeTotalCount})
                      </div>
                    </div>

                    {partnerProgramBreakdown.hasDashback && (
                      <p className="text-[11px] text-purple-800 flex items-center gap-1.5">
                        <Sparkles className="h-3 w-3 text-purple-600 shrink-0" aria-hidden="true" />
                        <span>
                          Dashback invoices are generated automatically in NetSuite and synced to Prospect+ — these invoices are not created by the franchisee.
                        </span>
                      </p>
                    )}
                  </div>
                )}

                {/* Invoice Origin / Source Breakdown Bar */}
                {invoiceSourceBreakdown.items.length > 0 && (
                  <div className="px-4 py-2.5 sm:px-5 bg-sky-50/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#095c7b] mr-1">
                        By Source:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          applyFilters((prev) => ({
                            ...prev,
                            filters: { ...prev.filters, invoiceSource: 'all' },
                          }));
                          setCurrentPage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors tabular-nums ${
                          filters.invoiceSource === 'all'
                            ? 'border-[#095c7b] bg-[#095c7b] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>All Sources</span>
                        <span className="opacity-85">
                          ${invoiceSourceBreakdown.allTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({invoiceSourceBreakdown.allCount})
                        </span>
                      </button>

                      {invoiceSourceBreakdown.items.map((item) => {
                        const isSelected = filters.invoiceSource === item.source;
                        return (
                          <button
                            key={item.source}
                            type="button"
                            onClick={() => {
                              applyFilters((prev) => ({
                                ...prev,
                                filters: {
                                  ...prev.filters,
                                  invoiceSource: prev.filters.invoiceSource === item.source ? 'all' : item.source,
                                },
                              }));
                              setCurrentPage(1);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors tabular-nums ${
                              isSelected
                                ? 'border-[#095c7b] bg-[#095c7b] text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span>{item.label}</span>
                            <span className="opacity-85">
                              ${item.totalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({item.count})
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-[11px] text-slate-600 tabular-nums">
                      Source Total:{' '}
                      <strong className="text-slate-900">
                        ${invoiceSourceBreakdown.activeTotalAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>{' '}
                      ({invoiceSourceBreakdown.activeTotalCount})
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Streamlined Filter Toolbar */}
      <Card className="border-slate-200/90 shadow-xs bg-white">
        <CardHeader className="py-3.5 px-4 sm:px-5 border-b border-slate-100 bg-slate-50/50 rounded-t-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
              <CardTitle className="text-sm font-semibold text-slate-900">
                Filter Signed Customers
              </CardTitle>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(() => {
                const secondaryCount =
                  (draftInvoicingState.filters.customerId !== 'all' ? 1 : 0) +
                  (draftInvoicingState.filters.companyId.trim() !== '' ? 1 : 0) +
                  (draftInvoicingState.filters.invoiceType !== 'all' ? 1 : 0) +
                  (!isFranchisee && draftInvoicingState.filters.createdInProspectPlus !== 'all' ? 1 : 0) +
                  (canSeeInvoiceCreationDate &&
                  (draftInvoicingState.filters.invoiceCreatedFrom.trim() !== '' ||
                    draftInvoicingState.filters.invoiceCreatedTo.trim() !== '')
                    ? 1
                    : 0);

                return (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIsMoreFiltersOpen((prev) => !prev)}
                    aria-expanded={isMoreFiltersOpen}
                    className={`h-8 px-3 text-xs font-semibold border-slate-200 bg-white hover:bg-slate-50 ${
                      isMoreFiltersOpen || secondaryCount > 0
                        ? 'text-[#095c7b] border-[#095c7b]/40'
                        : 'text-slate-700'
                    }`}
                  >
                    <Filter className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                    More Filters
                    {secondaryCount > 0 && (
                      <span className="ml-1.5 inline-flex items-center justify-center rounded-full bg-[#095c7b] text-white text-[10px] font-bold h-4 min-w-4 px-1 tabular-nums">
                        {secondaryCount}
                      </span>
                    )}
                    {isMoreFiltersOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 ml-1" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 ml-1" aria-hidden="true" />
                    )}
                  </Button>
                );
              })()}

              <ApplyFiltersButton
                onApply={() => {
                  applyFilters();
                  setCurrentPage(1);
                }}
                onReset={handleResetFilters}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={loading || loadingInvoices || isSearchingInvoiceId}
                showPendingHint
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-5">
          {/* Primary Filter Row (Single, Focused Row) */}
          <div
            className={`grid grid-cols-1 gap-3.5 items-end ${
              isFranchisee
                ? 'sm:grid-cols-2 lg:grid-cols-5'
                : 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6'
            }`}
          >
            {/* 1. Billing Month Switcher */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                Billing Month
              </label>
              <div className="flex items-center h-9 bg-white border border-slate-200 rounded-md px-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => handleStepMonth(-1)}
                  className="h-7 w-7 text-slate-600 hover:bg-slate-100 hover:text-slate-900 rounded shrink-0"
                  title="Previous Billing Month"
                  aria-label="Previous Billing Month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <Select
                  value={draftInvoicingState.selectedMonth}
                  onValueChange={(val) => {
                    setDraftInvoicingState((prev) => ({ ...prev, selectedMonth: val }));
                  }}
                >
                  <SelectTrigger className="h-7 flex-1 bg-transparent border-0 text-slate-800 font-semibold text-xs focus:ring-0 focus:ring-offset-0 px-1.5">
                    <SelectValue />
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
                  className="h-7 w-7 text-slate-600 hover:bg-slate-100 hover:text-slate-900 rounded shrink-0"
                  title="Next Billing Month"
                  aria-label="Next Billing Month"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* 2. Franchisee Filter (Non-Franchisee Users Only) */}
            {!isFranchisee && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Store className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Franchisee
                </label>
                <SearchableSelect
                  value={draftInvoicingState.filters.franchisee}
                  onValueChange={(val) => {
                    setDraftInvoicingState((prev) => ({
                      ...prev,
                      filters: { ...prev.filters, franchisee: val, customerId: 'all' },
                    }));
                  }}
                  placeholder="All Franchisees"
                  searchPlaceholder="Search franchisee..."
                  sortAlphabetically={true}
                  triggerClassName="w-full h-9 bg-white border-slate-200 text-xs"
                >
                  <SearchableSelectItem value="all" className="font-semibold text-slate-700 text-xs">
                    All Franchisees ({monthEligibleCompanies.length})
                  </SearchableSelectItem>
                  {draftInvoicingState.filters.franchisee !== 'all' &&
                    !uniqueFranchisees.some((f) => f.name === draftInvoicingState.filters.franchisee) && (
                      <SearchableSelectItem value={draftInvoicingState.filters.franchisee} className="text-xs">
                        {draftInvoicingState.filters.franchisee}
                      </SearchableSelectItem>
                    )}
                  {uniqueFranchisees.map((f) => (
                    <SearchableSelectItem key={f.name} value={f.name} className="text-xs">
                      {f.name} ({f.count})
                    </SearchableSelectItem>
                  ))}
                </SearchableSelect>
              </div>
            )}

            {/* 3. Search Customer Name */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Search Customer
              </label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                <Input
                  type="text"
                  placeholder="Type customer name..."
                  value={draftInvoicingState.filters.companyName}
                  onChange={(e) => {
                    setDraftInvoicingState((prev) => ({
                      ...prev,
                      filters: { ...prev.filters, companyName: e.target.value },
                    }));
                  }}
                  onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setCurrentPage(1); })}
                  className="pl-9 pr-8 h-9 bg-white border-slate-200 text-xs"
                />
                {draftInvoicingState.filters.companyName && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftInvoicingState((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, companyName: '' },
                      }));
                    }}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    aria-label="Clear customer search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* 4. Search Invoice ID */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Receipt className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Search Invoice ID
              </label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                <Input
                  type="text"
                  placeholder="e.g. INV1380471..."
                  value={draftInvoicingState.filters.invoiceId}
                  onChange={(e) => {
                    setDraftInvoicingState((prev) => ({
                      ...prev,
                      filters: { ...prev.filters, invoiceId: e.target.value },
                    }));
                  }}
                  onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setCurrentPage(1); })}
                  className="pl-9 pr-8 h-9 bg-white border-slate-200 text-xs"
                  aria-label="Search by Invoice ID"
                />
                {draftInvoicingState.filters.invoiceId && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftInvoicingState((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, invoiceId: '' },
                      }));
                    }}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    aria-label="Clear invoice ID search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* 5. Monthly Billing Status */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Billing Status
              </label>
              <Select
                value={draftInvoicingState.filters.invoiceStatus}
                onValueChange={(val: FilterState['invoiceStatus']) => {
                  setDraftInvoicingState((prev) => ({
                    ...prev,
                    filters: { ...prev.filters, invoiceStatus: val },
                  }));
                }}
              >
                <SelectTrigger className="w-full h-9 bg-white border-slate-200 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">
                    All Signed Customers ({filteredMonthlyStats.totalSigned})
                  </SelectItem>
                  <SelectItem value="not_invoiced_for_month" className="text-xs">
                    Needs Invoicing ({filteredMonthlyStats.notInvoicedCount})
                  </SelectItem>
                  <SelectItem value="invoiced_for_month" className="text-xs">
                    Invoiced ({filteredMonthlyStats.invoicedCount})
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 6. Partner Programs (Multi-Select, Searchable) */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Partner Programs
              </label>
              <CompactMultiSelect
                label="Partner Program"
                placeholder="All Programs"
                options={PARTNER_PROGRAM_OPTIONS}
                selected={draftInvoicingState.filters.partnerPrograms}
                onChange={(vals) => {
                  setDraftInvoicingState((prev) => ({
                    ...prev,
                    filters: { ...prev.filters, partnerPrograms: vals },
                  }));
                }}
                searchable={true}
                triggerClassName="w-full h-9 bg-white border-slate-200 text-xs"
                popoverWidth="w-64"
              />
            </div>
          </div>

          {/* Collapsible Secondary / Power-User Filters */}
          {isMoreFiltersOpen && (
            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end">
              {/* Select Customer (Searchable) */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Select Customer
                </label>
                <SearchableSelect
                  value={draftInvoicingState.filters.customerId}
                  onValueChange={(val) => {
                    setDraftInvoicingState((prev) => ({
                      ...prev,
                      filters: { ...prev.filters, customerId: val || 'all' },
                    }));
                  }}
                  placeholder="All Customers"
                  searchPlaceholder="Search customer..."
                  triggerClassName="w-full h-9 bg-white border-slate-200 text-xs"
                >
                  <SearchableSelectItem value="all" className="font-semibold text-slate-700 text-xs">
                    All Customers ({franchiseeScopedCompanies.length})
                  </SearchableSelectItem>
                  {draftInvoicingState.filters.customerId !== 'all' &&
                    !customerDropdownCompanies.some((c) => c.id === draftInvoicingState.filters.customerId) && (
                      <SearchableSelectItem value={draftInvoicingState.filters.customerId} className="text-xs">
                        {companies.find((c) => c.id === draftInvoicingState.filters.customerId)?.companyName ||
                          draftInvoicingState.filters.customerId}
                      </SearchableSelectItem>
                    )}
                  {customerDropdownCompanies.map((c) => {
                    const isInv = Boolean(monthInvoicesMap[c.id]);
                    return (
                      <SearchableSelectItem key={c.id} value={c.id} className="text-xs">
                        {isInv ? '✓ ' : '• '}
                        {c.companyName}
                      </SearchableSelectItem>
                    );
                  })}
                </SearchableSelect>
              </div>

              {/* Company ID / NetSuite ID */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Hash className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Company ID / NetSuite ID
                </label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                  <Input
                    type="text"
                    placeholder="e.g. 10425, CUST-1002..."
                    value={draftInvoicingState.filters.companyId}
                    onChange={(e) => {
                      setDraftInvoicingState((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, companyId: e.target.value },
                      }));
                    }}
                    onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setCurrentPage(1); })}
                    className="pl-9 pr-8 h-9 bg-white border-slate-200 text-xs"
                  />
                  {draftInvoicingState.filters.companyId && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftInvoicingState((prev) => ({
                          ...prev,
                          filters: { ...prev.filters, companyId: '' },
                        }));
                      }}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                      aria-label="Clear ID search"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Invoice Type */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Invoice Type ({selectedMonthLabel})
                </label>
                <SearchableSelect
                  value={draftInvoicingState.filters.invoiceType}
                  onValueChange={(val) => {
                    setDraftInvoicingState((prev) => ({
                      ...prev,
                      filters: { ...prev.filters, invoiceType: val || 'all' },
                    }));
                  }}
                  placeholder="All Invoice Types"
                  searchPlaceholder="Search invoice type..."
                  triggerClassName="w-full h-9 bg-white border-slate-200 text-xs"
                >
                  <SearchableSelectItem value="all" className="text-xs font-semibold">
                    All Invoice Types ($
                    {invoiceTypeBreakdown.allTypesTotalAmount.toLocaleString('en-AU', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    )
                  </SearchableSelectItem>
                  {invoiceTypeBreakdown.items.map((item) => (
                    <SearchableSelectItem key={item.type} value={item.type} className="text-xs">
                      {item.type} ({item.count} • $
                      {item.totalAmount.toLocaleString('en-AU', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                      )
                    </SearchableSelectItem>
                  ))}
                </SearchableSelect>
              </div>

              {/* Created in Prospect+ App Filter (Non-Franchisee users only) */}
              {!isFranchisee && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Created in Prospect+ App
                  </label>
                  <SearchableSelect
                    value={draftInvoicingState.filters.createdInProspectPlus}
                    onValueChange={(val) => {
                      setDraftInvoicingState((prev) => ({
                        ...prev,
                        filters: {
                          ...prev.filters,
                          createdInProspectPlus: (val as FilterState['createdInProspectPlus']) || 'all',
                        },
                      }));
                    }}
                    placeholder="All Invoices"
                    searchPlaceholder="Search option..."
                    triggerClassName="w-full h-9 bg-white border-slate-200 text-xs"
                    aria-label="Filter by Created in Prospect+ App"
                  >
                    <SearchableSelectItem value="all" className="text-xs font-semibold">
                      All Invoices
                    </SearchableSelectItem>
                    <SearchableSelectItem value="yes" className="text-xs">
                      Yes — Created in Prospect+ App
                    </SearchableSelectItem>
                    <SearchableSelectItem value="no" className="text-xs">
                      No — Not Created in Prospect+ App
                    </SearchableSelectItem>
                  </SearchableSelect>
                </div>
              )}

              {/* Invoice Creation Date Range Filter (Admins, SuperAdmins, Finance, Finance Managers only) */}
              {canSeeInvoiceCreationDate && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      Invoice Created From
                    </label>
                    <Input
                      type="date"
                      value={draftInvoicingState.filters.invoiceCreatedFrom}
                      onChange={(e) => {
                        setDraftInvoicingState((prev) => ({
                          ...prev,
                          filters: { ...prev.filters, invoiceCreatedFrom: e.target.value },
                        }));
                      }}
                      onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setCurrentPage(1); })}
                      className="h-9 bg-white border-slate-200 text-xs tabular-nums"
                      aria-label="Invoice created from date"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      Invoice Created To
                    </label>
                    <Input
                      type="date"
                      value={draftInvoicingState.filters.invoiceCreatedTo}
                      onChange={(e) => {
                        setDraftInvoicingState((prev) => ({
                          ...prev,
                          filters: { ...prev.filters, invoiceCreatedTo: e.target.value },
                        }));
                      }}
                      onKeyDown={(e) => onFilterKeyDown(e, () => { applyFilters(); setCurrentPage(1); })}
                      className="h-9 bg-white border-slate-200 text-xs tabular-nums"
                      aria-label="Invoice created to date"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* Active Filter Pills Strip */}
          {hasActiveFilters && (
            <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">Active Filters:</span>
              {filters.franchisee !== 'all' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>Franchisee: {filters.franchisee}</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, franchisee: 'all', customerId: 'all' } }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove franchisee filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {filters.customerId !== 'all' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>
                    Customer:{' '}
                    {franchiseeScopedCompanies.find((c) => c.id === filters.customerId)
                      ?.companyName || filters.customerId}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, customerId: 'all' } }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove customer filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {filters.companyName.trim() !== '' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>Name: &ldquo;{filters.companyName.trim()}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, companyName: '' } }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove company name filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {filters.companyId.trim() !== '' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>ID: &ldquo;{filters.companyId.trim()}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, companyId: '' } }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove company ID filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {filters.invoiceId.trim() !== '' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>Invoice ID: &ldquo;{filters.invoiceId.trim()}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, invoiceId: '' } }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove invoice ID filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {filters.invoiceStatus !== 'all' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>
                    Status:{' '}
                    {filters.invoiceStatus === 'invoiced_for_month'
                      ? 'Invoiced'
                      : 'Needs Invoicing'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({ ...prev, filters: { ...prev.filters, invoiceStatus: 'all' } }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove status filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {filters.invoiceType !== 'all' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>Type: {filters.invoiceType}</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, invoiceType: 'all' },
                      }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove invoice type filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {filters.partnerPrograms.map((program) => (
                <Badge
                  key={program}
                  variant="secondary"
                  className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>Partner Program: {program}</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({
                        ...prev,
                        filters: {
                          ...prev.filters,
                          partnerPrograms: prev.filters.partnerPrograms.filter((p) => p !== program),
                        },
                      }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-emerald-200/60 rounded-full p-0.5"
                    aria-label={`Remove ${program} filter`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              {filters.invoiceSource !== 'all' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>
                    Source:{' '}
                    {filters.invoiceSource === 'prospectplus_app'
                      ? 'Created in Prospect+'
                      : filters.invoiceSource === 'imported'
                        ? 'Imported'
                        : 'NetSuite Sync'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, invoiceSource: 'all' },
                      }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove invoice source filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {!isFranchisee && filters.createdInProspectPlus !== 'all' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>
                    Prospect+ App:{' '}
                    {filters.createdInProspectPlus === 'yes' ? 'Yes' : 'No'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, createdInProspectPlus: 'all' },
                      }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove Created in Prospect+ App filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {canSeeInvoiceCreationDate && filters.invoiceCreatedFrom.trim() !== '' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>Created From: {safeFormatDate(filters.invoiceCreatedFrom)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, invoiceCreatedFrom: '' },
                      }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove invoice created from filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {canSeeInvoiceCreationDate && filters.invoiceCreatedTo.trim() !== '' && (
                <Badge
                  variant="secondary"
                  className="bg-sky-50 text-[#095c7b] border border-sky-200 text-xs font-medium gap-1.5 pr-1.5"
                >
                  <span>Created To: {safeFormatDate(filters.invoiceCreatedTo)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyFilters((prev) => ({
                        ...prev,
                        filters: { ...prev.filters, invoiceCreatedTo: '' },
                      }));
                      setCurrentPage(1);
                    }}
                    className="hover:bg-sky-200/60 rounded-full p-0.5"
                    aria-label="Remove invoice created to filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
            </div>
          )}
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

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={loading || loadingInvoices || filteredCompanies.length === 0}
              className="h-8 text-xs font-semibold border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-[#095c7b] gap-1.5"
            >
              <Download className="h-3.5 w-3.5 text-[#095c7b]" />
              {exportAccess.canExport || exportAccess.getApprovedGrant('Customer Invoicing CSV')
                ? `Export CSV (${filteredCompanies.length.toLocaleString()})`
                : `Request Export (${filteredCompanies.length.toLocaleString()})`}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExportLineItemsCsv}
              disabled={loading || loadingInvoices || filteredCompanies.length === 0}
              className="h-8 text-xs font-semibold border-[#095c7b]/30 bg-[#095c7b]/5 text-[#095c7b] hover:bg-[#095c7b]/15 gap-1.5"
              title="Export each line item per invoice per customer to CSV"
            >
              <Download className="h-3.5 w-3.5 text-[#095c7b]" />
              {exportAccess.canExport || exportAccess.getApprovedGrant('Customer Invoicing Line Items CSV')
                ? 'Export Line Items (CSV)'
                : 'Request Line Items (CSV)'}
            </Button>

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
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/80">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[130px] font-bold text-slate-700 text-xs uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => handleSort('companyId')}
                      className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer select-none uppercase"
                    >
                      <span>Company ID</span>
                      {renderSortIcon('companyId')}
                    </button>
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => handleSort('companyName')}
                      className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer select-none uppercase"
                    >
                      <span>Company Name &amp; Suburb</span>
                      {renderSortIcon('companyName')}
                    </button>
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => handleSort('franchisee')}
                      className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer select-none uppercase"
                    >
                      <span>Franchisee</span>
                      {renderSortIcon('franchisee')}
                    </button>
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => handleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer select-none uppercase"
                    >
                      <span>{selectedMonthLabel} Status</span>
                      {renderSortIcon('status')}
                    </button>
                  </TableHead>
                  {canSeeInvoiceCreationDate && (
                    <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                      <button
                        type="button"
                        onClick={() => handleSort('invoiceCreated')}
                        className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer select-none uppercase"
                      >
                        <span>Invoice Created</span>
                        {renderSortIcon('invoiceCreated')}
                      </button>
                    </TableHead>
                  )}
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => handleSort('lastInvoice')}
                      className="inline-flex items-center gap-1 hover:text-[#095c7b] transition-colors cursor-pointer select-none uppercase"
                    >
                      <span>Last Invoice</span>
                      {renderSortIcon('lastInvoice')}
                    </button>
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
                        <Skeleton className="h-5 w-28" />
                      </TableCell>
                      {canSeeInvoiceCreationDate && (
                        <TableCell>
                          <Skeleton className="h-5 w-24" />
                        </TableCell>
                      )}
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
                    <TableCell colSpan={canSeeInvoiceCreationDate ? 7 : 6} className="h-48 text-center">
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
                    const lastInvoice = lastInvoicesMap[company.id] || null;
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
                    const lastInvoiceTypeLabel = lastInvoice
                      ? normalizeInvoiceTypeLabel(
                        lastInvoice.invoiceType ||
                        (lastInvoice as any).type ||
                        (lastInvoice as any).invoice_type
                      )
                      : null;

                    const monthInvoiceDocId =
                      monthInvoice?.invoiceDocumentID ||
                      monthInvoice?.documentId ||
                      monthInvoice?.id ||
                      'INV';
                    const monthInvoiceTotal =
                      monthInvoice?.invoiceTotal ?? (monthInvoice as any)?.totalAmount;
                    const monthInvoiceTypeLabel = monthInvoice
                      ? normalizeInvoiceTypeLabel(
                        monthInvoice.invoiceType ||
                        (monthInvoice as any).type ||
                        (monthInvoice as any).invoice_type
                      )
                      : null;

                    const isNpCustomer = isNpPrefixedCustomer(company);
                    const viewerFranIdentity = extractViewerFranchiseeIdentity(userProfile);
                    const territoryWindow = isFranchisee
                      ? resolveCustomerBillingWindowForFranchisee(
                          company,
                          viewerFranIdentity.ids,
                          viewerFranIdentity.names,
                          selectedMonth
                        )
                      : null;
                    const rowPartnerProgram = monthInvoice
                      ? resolveInvoicedPartnerProgram(company, monthInvoice)
                      : resolveCustomerPartnerChannel(company, lastInvoice || {});
                    const isDashbackAccount = rowPartnerProgram === 'Dashback';

                    return (
                      <TableRow
                        key={company.id}
                        className={`transition-colors group ${isInvoicedForMonth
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
                              target="_blank"
                              rel="noopener noreferrer"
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
                              if (isNpCustomer) {
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    <Badge className="bg-indigo-50 text-indigo-800 border-indigo-200 text-[10px] py-0 h-4 font-semibold gap-1">
                                      NeoPost (NP) • Admin Only
                                    </Badge>
                                  </div>
                                );
                              }
                              if (isDashbackAccount) {
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    <Badge
                                      className="bg-purple-50 text-purple-800 border-purple-200 text-[10px] py-0 h-4 font-semibold gap-1"
                                      title="Dashback invoices are generated automatically in NetSuite and synced to Prospect+ (not created by franchisee)."
                                    >
                                      Dashback • NS Auto-Generated (Not Franchisee)
                                    </Badge>
                                  </div>
                                );
                              }
                              if (rowPartnerProgram === 'Iron Mountain') {
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] py-0 h-4 font-semibold gap-1">
                                      Iron Mountain
                                    </Badge>
                                  </div>
                                );
                              }
                              return null;
                            })()}
                            {pendingCapturedExtrasByCompanyId[company.id] && (
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <Badge
                                  variant="outline"
                                  className="bg-teal-50 text-teal-800 border-teal-300 text-[10px] py-0 h-4 font-semibold gap-1"
                                  title="Mobile-captured extras pending for this billing month"
                                >
                                  +{pendingCapturedExtrasByCompanyId[company.id].count} Mobile Extra{pendingCapturedExtrasByCompanyId[company.id].count === 1 ? '' : 's'} (${pendingCapturedExtrasByCompanyId[company.id].totalAmount.toFixed(2)})
                                </Badge>
                              </div>
                            )}
                            {territoryWindow?.isSplitMonth && (
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                {territoryWindow.role === 'outgoing' ? (
                                  <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] py-0 h-4 font-semibold gap-1">
                                    {isInvoicedForMonth
                                      ? 'Final Handover Invoice Raised'
                                      : `Handover Out · Bill ${territoryWindow.periodStartDmy.slice(0, 5)}–${territoryWindow.periodEndDmy.slice(0, 5)}`}
                                  </Badge>
                                ) : (
                                  <Badge className="bg-sky-50 text-sky-800 border-sky-200 text-[10px] py-0 h-4 font-semibold gap-1">
                                    Transferred In · Bill {territoryWindow.periodStartDmy.slice(0, 5)}–{territoryWindow.periodEndDmy.slice(0, 5)}
                                  </Badge>
                                )}
                              </div>
                            )}
                            {(() => {
                              const cancelYmd = resolveCompanyCancellationYmd(company);
                              const isLostCancelled =
                                isLostCustomerOrLead(company) && Boolean(cancelYmd);
                              if (!isLostCancelled || !cancelYmd) return null;
                              return (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  <Badge className="bg-rose-50 text-rose-800 border-rose-200 text-[10px] py-0 h-4 font-semibold gap-1">
                                    <CalendarOff className="w-2.5 h-2.5 text-rose-600" />
                                    Cancelled · Last Day {ymdToDmy(cancelYmd)}
                                  </Badge>
                                  {!isInvoicedForMonth && (
                                    <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] py-0 h-4 font-semibold">
                                      Final Invoice Due
                                    </Badge>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </TableCell>

                        {/* Franchisee */}
                        <TableCell>
                          {company.franchisee ? (
                            <Badge className="bg-sky-50 text-sky-800 hover:bg-sky-100 border-sky-200 font-medium text-xs">
                              {resolveFranchiseeDisplayName(company.franchisee, company, franchisees) || company.franchisee}
                            </Badge>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Unassigned</span>
                          )}
                        </TableCell>

                        {/* Monthly Billing Status */}
                        <TableCell>
                          {loadingInvoices ? (
                            <Skeleton className="h-5 w-24" />
                          ) : isInvoicedForMonth ? (
                            <div className="flex flex-col items-start gap-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (monthInvoice) {
                                    setSelectedInvoice(monthInvoice);
                                    setSelectedInvoiceCompany(company);
                                  }
                                }}
                                title="Click to preview submitted invoice"
                                className="inline-flex items-center rounded-md bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300 px-2 py-0.5 text-[11px] font-semibold gap-1 transition-colors cursor-pointer"
                              >
                                <Lock className="h-3 w-3 text-emerald-700" />
                                Invoiced ({monthInvoiceDocId})
                              </button>
                              <div className="flex items-center flex-wrap gap-1.5 pl-1">
                                {monthInvoiceTotal !== undefined && (
                                  <span className="text-[11px] font-bold text-emerald-700">
                                    ${parseInvoiceAmount(monthInvoice).toFixed(2)}
                                  </span>
                                )}
                                {monthInvoiceTypeLabel && (
                                  <span className="text-[10px] font-medium text-slate-500">
                                    • {monthInvoiceTypeLabel}
                                  </span>
                                )}
                                {monthInvoice && (() => {
                                  const origin = resolveInvoiceOrigin(monthInvoice);
                                  return (
                                    <Badge
                                      variant="outline"
                                      title={origin.tooltip}
                                      className={`text-[9.5px] px-1.5 py-0 h-4 font-semibold ${origin.badgeClass}`}
                                    >
                                      {origin.shortLabel}
                                    </Badge>
                                  );
                                })()}
                              </div>
                            </div>
                          ) : isCancellationRequested ? (
                            <Badge className="bg-rose-100 text-rose-800 border-rose-300 text-[11px] font-semibold gap-1">
                              <Ban className="h-3 w-3 text-rose-700" />
                              Cancellation Requested
                            </Badge>
                          ) : reconciledDisposition?.action === 'accounts_assistance' ? (
                            <Badge
                              className="bg-amber-100 text-amber-900 border-amber-300 text-[11px] font-semibold gap-1"
                              title={reconciledDisposition.notes || reconciledDisposition.issueReason || 'Assistance from Accounts requested'}
                            >
                              <LifeBuoy className="h-3 w-3 text-amber-700" />
                              Assistance from Accounts
                            </Badge>
                          ) : reconciledDisposition?.action === 'sales_followup' ? (
                            <Badge
                              className="bg-purple-100 text-purple-900 border-purple-300 text-[11px] font-semibold gap-1"
                              title={reconciledDisposition.notes || reconciledDisposition.issueReason || 'Follow-up from Sales requested'}
                            >
                              <PhoneForwarded className="h-3 w-3 text-purple-700" />
                              Follow-up from Sales
                            </Badge>
                          ) : reconciledDisposition?.action === 'no_services' ? (
                            <Badge className="bg-slate-100 text-slate-700 border-slate-300 text-[11px] font-medium gap-1">
                              <CalendarOff className="h-3 w-3 text-slate-500" />
                              No Services ({selectedMonthLabel})
                            </Badge>
                          ) : (
                            <div className="flex flex-col items-start gap-1">
                              <Badge className="bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 text-[11px] font-medium gap-1">
                                <Clock className="h-3 w-3 text-amber-600" />
                                Needs Invoicing
                              </Badge>
                              {mpProductsMonthMap[company.id] && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const firstMpInv = mpProductsMonthMap[company.id]?.invoices?.[0];
                                    if (firstMpInv) {
                                      setSelectedInvoice(firstMpInv);
                                      setSelectedInvoiceCompany(company);
                                    }
                                  }}
                                  title="An MP Products invoice already exists for this month. You only need to Create Invoice if they also had courier/postal services."
                                  className="inline-flex items-center rounded-md bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 text-[10.5px] font-semibold gap-1 transition-colors cursor-pointer tabular-nums"
                                >
                                  <Package className="h-3 w-3 text-indigo-600 shrink-0" />
                                  <span>
                                    MP Products: ${mpProductsMonthMap[company.id].totalAmount.toFixed(2)}
                                    {mpProductsMonthMap[company.id].invoiceDocIds[0]
                                      ? ` (${mpProductsMonthMap[company.id].invoiceDocIds[0]})`
                                      : ''}
                                  </span>
                                </button>
                              )}
                            </div>
                          )}
                        </TableCell>

                        {/* Invoice Created (Admins, SuperAdmins, Finance, Finance Managers only) */}
                        {canSeeInvoiceCreationDate && (
                          <TableCell>
                            {loadingInvoices ? (
                              <Skeleton className="h-4 w-24" />
                            ) : monthInvoice ? (
                              (() => {
                                const createdRaw = getInvoiceCreationDateRaw(monthInvoice);
                                const createdTs = parseFlexibleDateTimestamp(createdRaw);
                                const hasTime =
                                  typeof createdRaw === 'string' && createdRaw.includes('T');
                                if (!createdRaw || createdTs <= 0) {
                                  return (
                                    <span className="text-xs text-slate-400 italic">—</span>
                                  );
                                }
                                return (
                                  <div className="flex flex-col gap-0.5 tabular-nums">
                                    <span className="text-xs font-medium text-slate-800">
                                      {safeFormatDate(createdRaw, 'MMM d, yyyy')}
                                    </span>
                                    {hasTime && (
                                      <span className="text-[11px] text-slate-500">
                                        {format(new Date(createdTs), 'h:mm a')}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()
                            ) : (
                              <span className="text-xs text-slate-400 italic">—</span>
                            )}
                          </TableCell>
                        )}

                        {/* Last Invoice */}
                        <TableCell>
                          {loadingInvoices && lastInvoicesMap[company.id] === undefined ? (
                            <Skeleton className="h-4 w-20" />
                          ) : lastInvoice ? (
                            <div className="flex flex-col gap-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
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
                                {lastInvoiceTypeLabel && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 h-4 border-slate-200 text-slate-500 font-medium"
                                  >
                                    {lastInvoiceTypeLabel}
                                  </Badge>
                                )}
                                {(() => {
                                  const origin = resolveInvoiceOrigin(lastInvoice);
                                  return (
                                    <Badge
                                      variant="outline"
                                      title={origin.tooltip}
                                      className={`text-[9.5px] px-1.5 py-0 h-4 font-semibold ${origin.badgeClass}`}
                                    >
                                      {origin.shortLabel}
                                    </Badge>
                                  );
                                })()}
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                                <span>{safeFormatDate(invoiceDateStr)}</span>
                                {invoiceTotalVal !== undefined && (
                                  <span className="font-bold text-slate-700">
                                    ${parseInvoiceAmount(lastInvoice).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : territoryWindow?.role === 'current' && territoryWindow.transfer ? (
                            <span className="text-[11px] text-slate-500 italic">
                              Transferred In ({territoryWindow.periodStartDmy.slice(0, 5)}) · No prior territory invoice
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 italic">No invoices</span>
                          )}
                        </TableCell>

                        {/* Action Button */}
                        <TableCell className="text-right">
                          {isInvoicedForMonth ? (() => {
                            const isRowHistoricalLocked = isHistoricalLockedInvoice(
                              monthInvoice,
                              selectedMonth,
                              periodLockPolicy?.lockedUpToMonth,
                              periodLockPolicy?.unlockedOverrides
                            );
                            const isRowLockedReadOnly =
                              isRowHistoricalLocked ||
                              ((monthCompletion || (monthInvoice as any)?.isLocked) &&
                                !canEditLockedHeadOfficeInvoice(
                                  userProfile,
                                  isSuperAdmin,
                                  isCompanyHeadOfficeOwned(company)
                                )) ||
                              isDashbackAccount ||
                              (isFranchisee && isNpCustomer);
                            return (
                              <div className="flex items-center justify-end gap-1.5">
                                {isRowLockedReadOnly ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      if (monthInvoice) {
                                        setSelectedInvoice(monthInvoice);
                                        setSelectedInvoiceCompany(company);
                                      }
                                    }}
                                    className="border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs h-8 px-3"
                                    title={
                                      isRowHistoricalLocked
                                        ? 'Invoices from Oct 2026 and earlier are permanently locked — view only'
                                        : isDashbackAccount
                                          ? 'Dashback invoices are auto-generated in NetSuite and synced to Prospect+ — view only'
                                          : isFranchisee && isNpCustomer
                                            ? 'NP - customer invoices are managed by Admin — view only'
                                            : 'Monthly invoicing is completed and locked — view only'
                                    }
                                  >
                                    <Lock className="h-3.5 w-3.5 mr-1.5 text-slate-600" />
                                    {isDashbackAccount
                                      ? 'View (NS Auto)'
                                      : isFranchisee && isNpCustomer
                                        ? 'View (Admin Only)'
                                        : 'View (Locked)'}
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      navigateToCustomerInvoiceWorkbench(company, filteredCompanies)
                                    }
                                    className={
                                      monthCompletion || (monthInvoice as any)?.isLocked
                                        ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-100 text-amber-900 font-semibold text-xs h-8 px-3'
                                        : 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900 font-semibold text-xs h-8 px-3'
                                    }
                                    title={
                                      monthCompletion || (monthInvoice as any)?.isLocked
                                        ? isSuperAdmin
                                          ? 'Invoice is locked for this period — Superadmin edit override enabled'
                                          : 'Invoice is locked for this period — Head Office edit override enabled'
                                        : 'View or edit submitted invoice for this month'
                                    }
                                  >
                                    {monthCompletion || (monthInvoice as any)?.isLocked ? (
                                      <Lock className="h-3.5 w-3.5 mr-1.5 text-amber-700" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5 mr-1.5 text-emerald-700" />
                                    )}
                                    {monthCompletion || (monthInvoice as any)?.isLocked
                                      ? 'View / Edit (Locked)'
                                      : 'View / Edit'}
                                  </Button>
                                )}
                              </div>
                            );
                          })() : isFranchisee && (isNpCustomer || isDashbackAccount) ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled
                              title={
                                isDashbackAccount
                                  ? 'Dashback invoices are auto-generated in NetSuite — franchisee users cannot create or edit them'
                                  : 'Franchisee users cannot create invoices for NP - customers'
                              }
                              className="border-slate-200 bg-slate-50 text-slate-400 font-medium text-xs h-8 px-3 cursor-not-allowed"
                            >
                              <Ban className="h-3.5 w-3.5 mr-1.5" />
                              {isDashbackAccount ? 'NS Auto Only' : 'Admin Only'}
                            </Button>
                          ) : monthCompletion || isSelectedMonthHistoricalLocked ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled
                              title={
                                isSelectedMonthHistoricalLocked
                                  ? 'Invoices from Oct 2026 and earlier are permanently locked'
                                  : 'Monthly invoicing for this period has been completed and locked'
                              }
                              className="border-slate-200 bg-slate-50 text-slate-400 font-medium text-xs h-8 px-3 cursor-not-allowed"
                            >
                              <Lock className="h-3.5 w-3.5 mr-1.5" />
                              Locked
                            </Button>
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
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage === 1}
                  className="h-8 w-8 p-0 bg-white"
                  title="First Page"
                  aria-label="First Page"
                >
                  <ChevronsLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className="h-8 w-8 p-0 bg-white"
                  title="Previous Page"
                  aria-label="Previous Page"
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
                  title="Next Page"
                  aria-label="Next Page"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage === totalPages}
                  className="h-8 w-8 p-0 bg-white"
                  title="Last Page"
                  aria-label="Last Page"
                >
                  <ChevronsRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Floating Sticky Bottom Bar for Mandatory Monthly Completion */}
      {!monthCompletion &&
        monthlyStats.totalSigned > 0 &&
        showStickyCompletionBar &&
        (isFranchisee || filters.franchisee !== 'all') && (
          <div className="fixed bottom-4 left-4 right-4 z-40 max-w-5xl mx-auto pointer-events-none">
            <div className="pointer-events-auto rounded-2xl border border-[#095c7b]/30 bg-gradient-to-r from-[#064259] via-[#095c7b] to-[#0c7296] text-white px-4 py-3 sm:px-6 sm:py-3.5 shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-[#eaf143]/20 text-[#eaf143] flex items-center justify-center shrink-0">
                  <MailCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-extrabold text-white truncate">
                      {monthlyStats.notInvoicedCount === 0
                        ? `All ${monthlyStats.totalSigned} Customers Invoiced — Mark ${selectedMonthLabel} Completed!`
                        : `Mandatory Step Pending: Complete ${selectedMonthLabel} Invoicing`}
                    </span>
                    <Badge className="bg-[#eaf143] text-[#095c7b] hover:bg-[#eaf143] border-0 text-[10px] font-bold">
                      {monthlyStats.invoicedCount}/{monthlyStats.totalSigned} Invoiced ($
                      {monthlyStats.totalInvoicedAmount.toFixed(0)})
                    </Badge>
                  </div>
                  <p className="text-[11px] text-sky-100 truncate">
                    {monthlyStats.notInvoicedCount === 0
                      ? 'Click Complete Invoicing to send your confirmation to accounts@mailplus.com.au'
                      : `${monthlyStats.notInvoicedCount} uninvoiced customer${monthlyStats.notInvoicedCount === 1 ? '' : 's'
                      } remaining to invoice or reconcile as No Services / Cancel`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {firstUninvoicedCustomer && !isSelectedMonthHistoricalLocked && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      navigateToCustomerInvoiceWorkbench(
                        firstUninvoicedCustomer,
                        franchiseeScopedCompanies
                      )
                    }
                    className="h-8 text-xs bg-white/10 hover:bg-white/20 text-white border-white/25 font-semibold"
                  >
                    <Play className="h-3 w-3 mr-1.5 fill-white" />
                    Next Customer
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={navigateToCompleteInvoicing}
                  className="h-8 text-xs bg-[#eaf143] hover:bg-[#dce336] text-[#095c7b] font-extrabold px-4 shadow-md"
                >
                  <MailCheck className="h-3.5 w-3.5 mr-1.5" />
                  Complete Invoicing Now
                </Button>
              </div>
            </div>
          </div>
        )}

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
          isLocked={
            Boolean(monthCompletion) ||
            Boolean((selectedInvoice as any)?.isLocked) ||
            isHistoricalLockedInvoice(
              selectedInvoice,
              selectedMonth,
              periodLockPolicy?.lockedUpToMonth,
              periodLockPolicy?.unlockedOverrides
            )
          }
          isCompanyOwned={isCompanyHeadOfficeOwned(selectedInvoiceCompany)}
          companyId={selectedInvoiceCompany?.id}
          companyName={selectedInvoiceCompany?.companyName}
          companyAbn={selectedInvoiceCompany?.abn}
          maapBankAcctNo={
            selectedInvoiceCompany?.maapBankAcctNo ||
            (selectedInvoiceCompany as any)?.maap_bank_acct_no ||
            (selectedInvoiceCompany as any)?.maapBankAccountNo
          }
          companyAddress={selectedInvoiceCompany?.address}
          onInvoiceDeleted={(deletedId) => {
            removeInvoiceFromGroupedState(selectedInvoiceCompany?.id, deletedId);
          }}
          onInvoiceUpdated={(updatedInv) => {
            setSelectedInvoice(updatedInv);
            const cid = selectedInvoiceCompany?.id;
            if (cid) {
              setGroupedInvoices((prev) => {
                const list = prev[cid] || [];
                const targetId = String(
                  updatedInv.id || updatedInv.documentId || updatedInv.invoiceDocumentID || ''
                ).trim();
                const updatedList = list.map((inv) => {
                  const invId = String(
                    inv.id || inv.documentId || inv.invoiceDocumentID || ''
                  ).trim();
                  return invId === targetId ? { ...inv, ...updatedInv } : inv;
                });
                return { ...prev, [cid]: updatedList };
              });
            }
          }}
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
          initialBillingMonth={selectedMonth}
          onInvoiceCreated={(invoiceId) => {
            toast({
              title: 'Invoice Created Successfully',
              description: `NetSuite invoice ${invoiceId} has been created for ${createInvoiceCompany.companyName}.`,
            });
            void fetchInvoicesForCompanyIds([createInvoiceCompany.id], true);
            refreshMonthInvoices();
            fetchPendingCapturedExtrasSummary(selectedMonth);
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

      {/* Bulk Import Customer Invoicing Templates Dialog (Restricted to Admin, SuperAdmin, Finance Manager) */}
      {canImportTemplates && (
        <ImportInvoiceTemplatesDialog
          open={isImportTemplatesDialogOpen}
          onOpenChange={setIsImportTemplatesDialogOpen}
          companies={filteredCompanies.length > 0 ? filteredCompanies : franchiseeScopedCompanies}
          onImportSuccess={(importedIds) => {
            if (importedIds.length > 0) {
              const idSet = new Set(importedIds);
              setCompanies((prev) =>
                prev.map((c) => (idSet.has(c.id) ? { ...c, hasInvoiceTemplate: true } : c))
              );
            } else {
              fetchCompanies();
            }
          }}
        />
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
