'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import {
  DebtAccount,
  DebtAgingSummary,
  DebtAssignedUser,
  DebtAgingBucket,
  DebtStatus,
  DebtMaapUploadMetadata,
  formatCurrency,
  formatCurrencyRounded,
  isAccountAssignedToUser,
  resolveNextAssignedAccount,
  resolvePrevAssignedAccount,
} from '@/lib/debt-management-types';
import {
  compareLastContacted,
  evaluateLastContact,
  LastContactFilterValue,
  matchesLastContactFilter,
} from '@/lib/debt-management/last-contact';
import {
  DollarSign,
  Users,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Search,
  Filter,
  Download,
  Shuffle,
  PhoneCall,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ShieldAlert,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Building2,
  FileSpreadsheet,
  Zap,
  Phone,
  Mail,
  Copy,
  Check,
  Flame,
  AlertCircle,
  Receipt,
  Bell,
  BellRing,
  BarChart3,
  X,
  UserPlus,
  Sliders,
  ChevronDown,
  Upload,
  Banknote,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { LeadStatusBadge } from '@/components/lead-status-badge';
import type { LeadStatus } from '@/lib/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { DebtActionDrawer } from './debt-action-drawer';
import { DebtActionWorkbench } from './debt-action-workbench';
import { InvoicePortalEditor } from './invoice-portal-editor';
import { DebtAnalyticsSection } from './debt-analytics-section';
import { SplitWorkloadDialog } from './split-workload-dialog';
import { MaapUploadDialog } from './maap-upload-dialog';
import { evaluateContactVerification } from '@/lib/debt-management/contact-verification';
import { LogEnquiryDialog } from '@/components/accounts-enquiries/log-enquiry-dialog';
import { canManageDebtAllocations } from '@/lib/lead-permissions';
import { useToast } from '@/hooks/use-toast';
import { FullScreenLoader } from '@/components/ui/loader';

type WorkflowTab = 'all' | 'action_today' | 'my_accounts' | 'unassigned' | 'critical_60' | 'contact_review';
type SortField = 'balance' | 'days_overdue' | 'name' | 'invoices_count' | 'invoice_id' | 'oldest_due_date' | 'debtor_days' | 'last_contacted';
type SortDirection = 'asc' | 'desc';

export default function DebtManagementDashboard() {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Debt Management');

  const [accounts, setAccounts] = useState<DebtAccount[]>([]);
  const [summary, setSummary] = useState<DebtAgingSummary | null>(null);
  const [teamMembers, setTeamMembers] = useState<DebtAssignedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  // Workflow Tabs & Filters
  const [activeTab, setActiveTab] = useState<WorkflowTab>('all');
  const [pendingCompanyId, setPendingCompanyId] = useState<string | null>(null);
  const [addingToListId, setAddingToListId] = useState<string | null>(null);
  const hasInitializedDefaultTab = useRef(false);

  // Permissions (Finance Manager / Admin / SuperAdmin)
  const canDistribute = canManageDebtAllocations(userProfile, isSuperAdmin, user?.uid);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const searchParam = params.get('search');
    const companyIdParam = params.get('companyId');

    if (searchParam) {
      applyFilters((prev) => ({ ...prev, search: searchParam }));
      setActiveTab('all');
      hasInitializedDefaultTab.current = true;
    }
    if (companyIdParam) {
      setPendingCompanyId(companyIdParam);
      setActiveTab('all');
      hasInitializedDefaultTab.current = true;
    }
    if (
      tabParam === 'contact_review' ||
      tabParam === 'action_today' ||
      tabParam === 'critical_60' ||
      tabParam === 'my_accounts' ||
      tabParam === 'unassigned' ||
      tabParam === 'all'
    ) {
      setActiveTab(tabParam);
      hasInitializedDefaultTab.current = true;
    } else if (!hasInitializedDefaultTab.current && userProfile) {
      if (!canDistribute) {
        setActiveTab('my_accounts');
      }
      hasInitializedDefaultTab.current = true;
    }
  }, [canDistribute, userProfile]);
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    search: string;
    assigneeFilter: string;
    franchiseeFilter: string;
    companyStatusFilter: string;
    agingFilter: DebtAgingBucket | 'all';
    statusFilter: DebtStatus | 'all';
    lastContactFilter: LastContactFilterValue;
    maapPaymentFilter: 'all' | 'exclude_maap' | 'only_maap';
    invoiceScopeFilter: 'overdue_only' | 'include_within_terms' | 'within_terms_only';
  }>({
    search: '',
    assigneeFilter: 'all',
    franchiseeFilter: 'all',
    companyStatusFilter: 'all',
    agingFilter: 'all',
    statusFilter: 'all',
    lastContactFilter: 'all',
    maapPaymentFilter: 'all',
    invoiceScopeFilter: 'overdue_only',
  });

  // Sorting
  const [sortField, setSortField] = useState<SortField>('balance');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  // Multi-selection
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);
  const [isLogEnquiryOpen, setIsLogEnquiryOpen] = useState(false);
  const [enquiryAccount, setEnquiryAccount] = useState<DebtAccount | null>(null);

  // Modals & Drawer & Workbench View
  const [activeAccount, setActiveAccount] = useState<DebtAccount | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'queue' | 'workbench'>('queue');
  const [isSplitDialogOpen, setIsSplitDialogOpen] = useState(false);
  const [isMaapUploadOpen, setIsMaapUploadOpen] = useState(false);
  const [maapMetadata, setMaapMetadata] = useState<DebtMaapUploadMetadata | null>(null);

  // Copied indicator
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showCharts, setShowCharts] = useState<boolean>(true);
  const [expandedCompanyIds, setExpandedCompanyIds] = useState<Record<string, boolean>>({});

  const toggleExpandRow = (companyId: string) => {
    setExpandedCompanyIds((prev) => ({
      ...prev,
      [companyId]: !prev[companyId],
    }));
  };

  const fetchAccounts = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const userRole = userProfile?.activeRole || userProfile?.role || '';
      const params = new URLSearchParams();
      if (user?.uid) params.set('userUid', user.uid);
      if (userRole) params.set('userRole', userRole);
      if (isManualRefresh) params.set('refresh', '1');
      if (appliedFilters.invoiceScopeFilter !== 'overdue_only') {
        params.set('includeWithinTerms', 'true');
      }

      const res = await fetch(`/api/debt-management?${params.toString()}`, {
        headers: {
          'x-user-uid': user?.uid || '',
          'x-user-email': userProfile?.email || user?.email || '',
          'x-user-role': userRole,
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to fetch accounts');
      }

      setAccounts(data.accounts || []);
      setSummary(data.summary || null);
      setTeamMembers(data.teamMembers || []);
      setMaapMetadata(data.maapMetadata || null);

      // If currently working an account in the workbench, sync its latest data
      if (activeAccount) {
        const refreshed = (data.accounts || []).find(
          (a: DebtAccount) => a.companyId === activeAccount.companyId
        );
        if (refreshed) {
          setActiveAccount(refreshed);
        }
      }
    } catch (err: any) {
      toast({
        title: 'Error loading debt collection data',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
      setHasLoadedOnce(true);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, [user?.uid, userProfile?.activeRole, userProfile?.role, appliedFilters.invoiceScopeFilter]);

  useEffect(() => {
    if (!pendingCompanyId || accounts.length === 0) return;
    const match = accounts.find((a) => a.companyId === pendingCompanyId);
    if (match) {
      setActiveAccount(match);
      setViewMode('workbench');
      setPendingCompanyId(null);
    }
  }, [pendingCompanyId, accounts]);

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // All authorized Debt Management users can view/search overdue accounts so they can
  // chase unassigned/other accounts and add them to their own list.
  // Non-managers default to the "My List" (my_accounts) tab on load.
  const visibleAccounts = useMemo(() => {
    return accounts;
  }, [accounts]);

  // Accounts filtered by all applied queue filters (excluding the active workflow tab)
  const baseFilteredAccounts = useMemo(() => {
    return visibleAccounts.filter((acc) => {
      // Search Query
      if (appliedFilters.search.trim()) {
        const q = appliedFilters.search.trim().toLowerCase();
        const matchesName = acc.companyName.toLowerCase().includes(q);
        const matchesAccNo = acc.accountNumber.toLowerCase().includes(q);
        const matchesPhone = acc.phone.toLowerCase().includes(q);
        const matchesInvoices =
          acc.invoices.some((inv) => inv.invoiceDocumentID.toLowerCase().includes(q)) ||
          (appliedFilters.invoiceScopeFilter !== 'overdue_only' &&
            (acc.withinTermsInvoices || []).some((inv) =>
              inv.invoiceDocumentID.toLowerCase().includes(q)
            ));
        if (!matchesName && !matchesAccNo && !matchesPhone && !matchesInvoices) return false;
      }

      // Invoice Scope Filter (Overdue vs Within Terms)
      const withinTermsCount = acc.withinTermsInvoices?.length || 0;
      if (appliedFilters.invoiceScopeFilter === 'overdue_only') {
        if (acc.overdueInvoicesCount <= 0) return false;
      } else if (appliedFilters.invoiceScopeFilter === 'within_terms_only') {
        if (withinTermsCount <= 0) return false;
      } else if (appliedFilters.invoiceScopeFilter === 'include_within_terms') {
        if (acc.overdueInvoicesCount <= 0 && withinTermsCount <= 0) return false;
      }

      // Assignee Dropdown
      if (appliedFilters.assigneeFilter === 'my_accounts') {
        if (!acc.assignedTo || acc.assignedTo.uid !== user?.uid) return false;
      } else if (appliedFilters.assigneeFilter === 'unassigned') {
        if (acc.assignedTo) return false;
      } else if (appliedFilters.assigneeFilter !== 'all') {
        if (acc.assignedTo?.uid !== appliedFilters.assigneeFilter) return false;
      }

      // Franchisee Dropdown
      if (appliedFilters.franchiseeFilter !== 'all') {
        const franLabel = (acc.franchiseeName || '').trim() || 'MailPlus';
        if (franLabel !== appliedFilters.franchiseeFilter) return false;
      }

      // Company Status Dropdown
      if (appliedFilters.companyStatusFilter !== 'all') {
        const rawStatus = (acc.companyStatus || '').trim();
        const normalizedStatus = rawStatus === 'Won' ? 'Signed' : (rawStatus || 'Unknown');
        if (normalizedStatus !== appliedFilters.companyStatusFilter) return false;
      }

      // Aging Bucket Dropdown
      if (appliedFilters.agingFilter !== 'all' && acc.agingBucket !== appliedFilters.agingFilter) {
        return false;
      }

      // Status Dropdown
      if (appliedFilters.statusFilter !== 'all' && acc.debtStatus !== appliedFilters.statusFilter) {
        return false;
      }

      // Last Contacted Filter
      if (
        appliedFilters.lastContactFilter !== 'all' &&
        !matchesLastContactFilter(acc.lastContactedAt, appliedFilters.lastContactFilter)
      ) {
        return false;
      }

      // MAAP Payment Filter
      const hasMaapPayment = Boolean(acc.maapPaymentMatch?.hasPayment);
      if (appliedFilters.maapPaymentFilter === 'exclude_maap' && hasMaapPayment) {
        return false;
      }
      if (appliedFilters.maapPaymentFilter === 'only_maap' && !hasMaapPayment) {
        return false;
      }

      return true;
    });
  }, [visibleAccounts, appliedFilters, user?.uid]);

  const maapMatchedCount = useMemo(
    () => visibleAccounts.filter((a) => Boolean(a.maapPaymentMatch?.hasPayment)).length,
    [visibleAccounts]
  );

  // Quick Tab Counts computed from accounts matching active filters
  const tabCounts = useMemo(() => {
    const actionTodayCount = baseFilteredAccounts.filter(
      (a) =>
        (a.nextCallbackDate && a.nextCallbackDate <= todayStr) ||
        (a.promiseToPayDate && a.promiseToPayDate <= todayStr)
    ).length;

    const myAccountsCount = baseFilteredAccounts.filter(
      (a) => a.assignedTo && a.assignedTo.uid === user?.uid
    ).length;

    const unassignedCount = baseFilteredAccounts.filter((a) => !a.assignedTo).length;

    const criticalCount = baseFilteredAccounts.filter(
      (a) => a.maxDaysOverdue >= 60 || a.cancellationRequested
    ).length;

    const contactReviewCount = baseFilteredAccounts.filter(
      (a) => evaluateContactVerification(a).isReminderDue
    ).length;

    return {
      all: baseFilteredAccounts.length,
      action_today: actionTodayCount,
      my_accounts: myAccountsCount,
      unassigned: unassignedCount,
      critical_60: criticalCount,
      contact_review: contactReviewCount,
    };
  }, [baseFilteredAccounts, todayStr, user?.uid]);

  // Filtered & Sorted accounts
  const processedAccounts = useMemo(() => {
    let result = baseFilteredAccounts.filter((acc) => {
      // Workflow Tab Filter
      if (activeTab === 'action_today') {
        const isCallbackDue = acc.nextCallbackDate && acc.nextCallbackDate <= todayStr;
        const isPromiseDue = acc.promiseToPayDate && acc.promiseToPayDate <= todayStr;
        if (!isCallbackDue && !isPromiseDue) return false;
      } else if (activeTab === 'my_accounts') {
        if (!acc.assignedTo || acc.assignedTo.uid !== user?.uid) return false;
      } else if (activeTab === 'unassigned') {
        if (acc.assignedTo) return false;
      } else if (activeTab === 'critical_60') {
        if (acc.maxDaysOverdue < 60 && !acc.cancellationRequested) return false;
      } else if (activeTab === 'contact_review') {
        if (!evaluateContactVerification(acc).isReminderDue) return false;
      }

      return true;
    });

    // Sorting
    result.sort((a, b) => {
      let comparison = 0;
      if (sortField === 'balance') {
        comparison = a.totalOverdueBalance - b.totalOverdueBalance;
      } else if (sortField === 'days_overdue') {
        comparison = a.maxDaysOverdue - b.maxDaysOverdue;
      } else if (sortField === 'name') {
        comparison = a.companyName.localeCompare(b.companyName);
      } else if (sortField === 'invoices_count') {
        comparison = a.overdueInvoicesCount - b.overdueInvoicesCount;
      } else if (sortField === 'invoice_id') {
        const idA = a.invoices[0]?.invoiceDocumentID || '';
        const idB = b.invoices[0]?.invoiceDocumentID || '';
        comparison = idA.localeCompare(idB);
      } else if (sortField === 'oldest_due_date') {
        const dateA = a.oldestDueDate || a.invoices[0]?.dueDate || a.invoices[0]?.invoiceDate || '';
        const dateB = b.oldestDueDate || b.invoices[0]?.dueDate || b.invoices[0]?.invoiceDate || '';
        comparison = dateA.localeCompare(dateB);
      } else if (sortField === 'debtor_days') {
        comparison = (a.debtorDays ?? -1) - (b.debtorDays ?? -1);
      } else if (sortField === 'last_contacted') {
        comparison = compareLastContacted(a.lastContactedAt, b.lastContactedAt);
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [
    baseFilteredAccounts,
    activeTab,
    sortField,
    sortDirection,
    todayStr,
    user?.uid,
  ]);

  const unassignedAccounts = useMemo(() => {
    if (!canDistribute) return [];
    return accounts.filter((a) => !a.assignedTo);
  }, [accounts, canDistribute]);

  const franchiseeOptions = useMemo(() => {
    const names = new Set<string>();
    visibleAccounts.forEach((acc) => {
      names.add((acc.franchiseeName || '').trim() || 'MailPlus');
    });
    const sorted = Array.from(names).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((name) => ({ value: name, label: name })),
    ];
  }, [visibleAccounts]);

  const companyStatusOptions = useMemo(() => {
    const statuses = new Set<string>();
    visibleAccounts.forEach((acc) => {
      const raw = (acc.companyStatus || '').trim();
      const normalized = raw === 'Won' ? 'Signed' : (raw || 'Unknown');
      statuses.add(normalized);
    });
    const sorted = Array.from(statuses).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'all', label: 'All Company Statuses' },
      ...sorted.map((st) => ({ value: st, label: st })),
    ];
  }, [visibleAccounts]);

  const selectedAccounts = useMemo(() => {
    return visibleAccounts.filter((a) => selectedCompanyIds.includes(a.companyId));
  }, [visibleAccounts, selectedCompanyIds]);

  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  const getInitials = (name: string) => {
    if (!name) return 'MP';
    const words = name.replace(/[^\w\s]/g, '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  };

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, appliedFilters, pageSize]);

  const totalPages = Math.max(1, Math.ceil(processedAccounts.length / pageSize));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  const paginatedAccounts = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return processedAccounts.slice(startIndex, startIndex + pageSize);
  }, [processedAccounts, currentPage, pageSize]);

  const filteredTotalBalance = useMemo(() => {
    return processedAccounts.reduce((sum, a) => sum + a.totalOverdueBalance, 0);
  }, [processedAccounts]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  const toggleSelectAll = () => {
    if (selectedCompanyIds.length === processedAccounts.length) {
      setSelectedCompanyIds([]);
    } else {
      setSelectedCompanyIds(processedAccounts.map((a) => a.companyId));
    }
  };

  const toggleSelectRow = (companyId: string) => {
    setSelectedCompanyIds((prev) =>
      prev.includes(companyId) ? prev.filter((id) => id !== companyId) : [...prev, companyId]
    );
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
    toast({
      title: 'Copied to clipboard',
      description: text,
    });
  };

  const openActionDrawer = (account: DebtAccount) => {
    window.open(
      `/admin/debt-management/${encodeURIComponent(account.companyId)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  // Queue Index & Quick Switcher for Workbench View (Prioritizes assigned accounts)
  const userAssignedAccounts = useMemo(() => {
    const uid = user?.uid;
    const email = userProfile?.email || user?.email;
    return processedAccounts.filter((a) => isAccountAssignedToUser(a, uid, email));
  }, [processedAccounts, user?.uid, user?.email, userProfile?.email]);

  const nextAssignedAccount = useMemo(() => {
    return resolveNextAssignedAccount(
      processedAccounts,
      activeAccount,
      user?.uid,
      userProfile?.email || user?.email
    );
  }, [processedAccounts, activeAccount, user?.uid, user?.email, userProfile?.email]);

  const prevAssignedAccount = useMemo(() => {
    return resolvePrevAssignedAccount(
      processedAccounts,
      activeAccount,
      user?.uid,
      userProfile?.email || user?.email
    );
  }, [processedAccounts, activeAccount, user?.uid, user?.email, userProfile?.email]);

  const hasNextAccount = Boolean(nextAssignedAccount);
  const hasPrevAccount = Boolean(prevAssignedAccount);

  const handleNextAccount = () => {
    if (nextAssignedAccount) {
      setActiveAccount(nextAssignedAccount);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrevAccount = () => {
    if (prevAssignedAccount) {
      setActiveAccount(prevAssignedAccount);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const queueLabel = useMemo(() => {
    if (!activeAccount) return undefined;
    const uid = user?.uid;
    const email = userProfile?.email || user?.email;
    const isAssigned = isAccountAssignedToUser(activeAccount, uid, email);

    if (userAssignedAccounts.length > 0 && isAssigned) {
      const idx = userAssignedAccounts.findIndex((a) => a.companyId === activeAccount.companyId);
      if (idx >= 0) {
        return `Account ${idx + 1} of ${userAssignedAccounts.length} assigned to you`;
      }
    }

    if (userAssignedAccounts.length > 0 && !isAssigned) {
      return `General Queue · ${userAssignedAccounts.length} assigned to you`;
    }

    const generalIdx = processedAccounts.findIndex((a) => a.companyId === activeAccount.companyId);
    if (generalIdx >= 0) {
      return `Account ${generalIdx + 1} of ${processedAccounts.length} in queue`;
    }

    return undefined;
  }, [activeAccount, userAssignedAccounts, processedAccounts, user?.uid, user?.email, userProfile?.email]);

  const handleInlineReassign = async (companyId: string, newUid: string) => {
    try {
      const selectedMember = teamMembers.find((m) => m.uid === newUid) || null;
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': userProfile?.displayName || user?.displayName || 'Finance Manager',
          'x-user-email': userProfile?.email || user?.email || '',
          'x-user-uid': user?.uid || '',
        },
        body: JSON.stringify({
          action: 'assign_single',
          companyId,
          assignedTo: selectedMember
            ? {
              uid: selectedMember.uid,
              name: selectedMember.name,
              email: selectedMember.email,
            }
            : null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update assignment.');
      }

      toast({
        title: 'Assigned',
        description: data.message,
      });

      fetchAccounts(false);
    } catch (err: any) {
      toast({
        title: 'Assignment Failed',
        description: err.message,
        variant: 'destructive',
      });
    }
  };

  const handleAddToMyList = async (companyId: string) => {
    if (!user?.uid) {
      toast({
        title: 'Sign in required',
        description: 'You must be signed in to add an account to your list.',
        variant: 'destructive',
      });
      return;
    }

    setAddingToListId(companyId);
    try {
      const userRole = userProfile?.activeRole || userProfile?.role || '';
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': userProfile?.displayName || user?.displayName || userProfile?.firstName || 'Debt Specialist',
          'x-user-email': userProfile?.email || user?.email || '',
          'x-user-uid': user.uid,
          'x-user-role': userRole,
        },
        body: JSON.stringify({
          action: 'add_to_my_list',
          companyId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to add account to your list.');
      }

      if (data.assignedTo) {
        setAccounts((prev) =>
          prev.map((acc) =>
            acc.companyId === companyId ? { ...acc, assignedTo: data.assignedTo } : acc
          )
        );
        setActiveAccount((prev) =>
          prev && prev.companyId === companyId ? { ...prev, assignedTo: data.assignedTo } : prev
        );
      }

      toast({
        title: 'Added to My List',
        description: data.message || 'Account assigned to your list.',
      });

      fetchAccounts(false);
    } catch (err: any) {
      toast({
        title: 'Action Failed',
        description: err.message || 'Could not add account to your list.',
        variant: 'destructive',
      });
    } finally {
      setAddingToListId(null);
    }
  };

  const handleToggleWatch = async (
    companyId: string,
    invoiceId: string,
    invoiceDocumentID: string
  ) => {
    if (!user?.uid) {
      toast({
        title: 'Sign in required',
        description: 'You must be signed in to tag invoices for payment alerts.',
        variant: 'destructive',
      });
      return;
    }

    const currentAcc = accounts.find((a) => a.companyId === companyId);
    const targetInv = currentAcc?.invoices.find(
      (i) => i.id === invoiceId || i.invoiceDocumentID === invoiceDocumentID
    );
    const willBeTagged = !targetInv?.isTaggedByCurrentUser;

    // Optimistic UI update across accounts & activeAccount
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.companyId !== companyId) return acc;
        return {
          ...acc,
          invoices: acc.invoices.map((inv) => {
            if (inv.id !== invoiceId && inv.invoiceDocumentID !== invoiceDocumentID) return inv;
            const watchers = inv.paymentWatchers || [];
            const nextWatchers = willBeTagged
              ? [
                ...watchers.filter((w) => w.uid !== user.uid),
                {
                  uid: user.uid,
                  name: userProfile?.displayName || user.displayName || 'Me',
                  email: userProfile?.email || user.email || '',
                  taggedAt: new Date().toISOString(),
                },
              ]
              : watchers.filter((w) => w.uid !== user.uid);

            return {
              ...inv,
              isTaggedByCurrentUser: willBeTagged,
              paymentWatchers: nextWatchers,
            };
          }),
        };
      })
    );

    setActiveAccount((prev) => {
      if (!prev || prev.companyId !== companyId) return prev;
      return {
        ...prev,
        invoices: prev.invoices.map((inv) => {
          if (inv.id !== invoiceId && inv.invoiceDocumentID !== invoiceDocumentID) return inv;
          const watchers = inv.paymentWatchers || [];
          const nextWatchers = willBeTagged
            ? [
              ...watchers.filter((w) => w.uid !== user.uid),
              {
                uid: user.uid,
                name: userProfile?.displayName || user.displayName || 'Me',
                email: userProfile?.email || user.email || '',
                taggedAt: new Date().toISOString(),
              },
            ]
            : watchers.filter((w) => w.uid !== user.uid);

          return {
            ...inv,
            isTaggedByCurrentUser: willBeTagged,
            paymentWatchers: nextWatchers,
          };
        }),
      };
    });

    try {
      const userRole = userProfile?.activeRole || userProfile?.role || '';
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': user.uid,
          'x-user-email': userProfile?.email || user.email || '',
          'x-user-role': userRole,
          'x-user-name': userProfile?.displayName || user.displayName || 'Debt Collector',
        },
        body: JSON.stringify({
          action: 'toggle_invoice_payment_watch',
          companyId,
          invoiceId,
          invoiceDocumentID,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update alert preference');
      }

      toast({
        title: data.isTagged ? '🔔 Alert Activated' : '🔕 Alert Removed',
        description: data.isTagged
          ? `You will receive an email & in-app alert when invoice #${invoiceDocumentID} is paid.`
          : `Alert disabled for invoice #${invoiceDocumentID}.`,
      });
    } catch (err: any) {
      // Revert optimistic changes on failure
      fetchAccounts(false);
      toast({
        title: 'Could not update alert',
        description: err.message,
        variant: 'destructive',
      });
    }
  };

  // CSV Export
  const exportCsv = () => {
    if (!processedAccounts.length) {
      toast({
        title: 'No data to export',
        description: 'There are no accounts matching the current filters.',
      });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Debt Collection CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Debt Collection CSV', `Tab: ${activeTab}`);
      return;
    }

    const headers = [
      'Account Number',
      'Company Name',
      'Overdue Invoice IDs',
      'Contact Person',
      'Phone',
      'Email',
      'Franchisee',
      'Overdue Balance',
      'Overdue Invoices Count',
      'Max Days Overdue',
      'Aging Bucket',
      'Invoice Terms',
      'Customer Invoice Terms',
      'Requires Portal Submission',
      'Invoice Portal URL',
      'Debtor Days',
      'Debt Status',
      'Assigned Collector',
      'Next Callback Date',
      'Promise to Pay Date',
      'Promised Amount',
      'Last Contacted At',
      'Last Contact Outcome',
      'Last Contacted By',
      'Cancellation Escalated',
    ];

    const escapeCsv = (val: any) => {
      const str = String(val ?? '');
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = processedAccounts.map((a) => [
      escapeCsv(a.accountNumber),
      escapeCsv(a.companyName),
      escapeCsv(a.invoices.map((i) => i.invoiceDocumentID).join('; ')),
      escapeCsv(a.contactName),
      escapeCsv(a.phone),
      escapeCsv(a.email),
      escapeCsv(a.franchiseeName || 'MailPlus'),
      a.totalOverdueBalance.toFixed(2),
      a.overdueInvoicesCount,
      a.maxDaysOverdue,
      escapeCsv(a.agingBucket),
      escapeCsv(a.invoiceTerms || ''),
      escapeCsv(a.customerInvoiceTerms || ''),
      a.requiresPortalInvoiceSubmission ? 'YES' : 'NO',
      escapeCsv(a.invoicePortalUrl || ''),
      a.debtorDays != null ? a.debtorDays.toFixed(1) : '',
      escapeCsv(a.debtStatus),
      escapeCsv(a.assignedTo?.name || 'Unassigned'),
      escapeCsv(a.nextCallbackDate || ''),
      escapeCsv(a.promiseToPayDate || ''),
      a.promisedAmount != null ? a.promisedAmount.toFixed(2) : '',
      escapeCsv(a.lastContactedAt || ''),
      escapeCsv(a.lastContactOutcome || ''),
      escapeCsv(a.lastContactedBy?.name || ''),
      a.cancellationRequested ? 'YES' : 'NO',
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `mailplus-debt-collection-report-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: 'Report Exported',
      description: `Downloaded CSV with ${processedAccounts.length} overdue accounts.`,
    });
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  };

  const getAgingBadgeClass = (bucket: DebtAgingBucket) => {
    switch (bucket) {
      case '1-15':
        return 'bg-amber-50 text-amber-900 border-amber-300/80';
      case '16-30':
        return 'bg-orange-50 text-orange-900 border-orange-300/80';
      case '31-60':
        return 'bg-rose-50 text-rose-900 border-rose-300/80';
      case '60+':
        return 'bg-red-600 text-white border-red-700 shadow-2xs font-extrabold';
    }
  };

  const getStatusBadge = (status: DebtStatus) => {
    switch (status) {
      case 'Promise to Pay':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            Promise to Pay
          </span>
        );
      case 'Callback Scheduled':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-300 shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-500"></span>
            Callback Due
          </span>
        );
      case 'Disputed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-300 shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            Disputed
          </span>
        );
      case 'Escalated to CS':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-300 shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse"></span>
            Escalated to CS
          </span>
        );
      case 'Pending Call':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
            Pending Call
          </span>
        );
    }
  };

  if (loading && !hasLoadedOnce) {
    return <FullScreenLoader message="Loading Debt Management & Call Down Workbench..." />;
  }

  if (viewMode === 'workbench' && activeAccount) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
        <DebtActionWorkbench
          account={activeAccount}
          onClose={() => {
            setViewMode('queue');
            setActiveAccount(null);
          }}
          onUpdated={() => fetchAccounts(false)}
          currentUser={{
            name: userProfile?.displayName || user?.displayName || userProfile?.firstName || 'Staff',
            email: userProfile?.email || user?.email || '',
            uid: user?.uid,
          }}
          teamMembers={teamMembers}
          canManageAllocations={canDistribute}
          onToggleWatch={handleToggleWatch}
          onNavigatePrev={hasPrevAccount ? handlePrevAccount : undefined}
          onNavigateNext={hasNextAccount ? handleNextAccount : undefined}
          queueLabel={queueLabel}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-6 lg:p-8 space-y-6">
      {/* Header Banner */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white text-[#1A3D33] border border-[#1A3D33]/10 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Live Queue · Past-Due Invoices
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
            Debt Management &amp; Call Down Workbench
          </h1>
          <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
            Review overdue accounts, track aging balances, and work through the collections queue.
          </p>
        </div>

        {/* Global Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowCharts((prev) => !prev)}
            className={`text-xs gap-1.5 shadow-xs active:scale-95 transition-all ${showCharts
              ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/15 font-semibold'
              : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300'
              }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            {showCharts ? 'Hide Charts' : 'Show Charts'}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchAccounts(true)}
            disabled={refreshing}
            className="bg-white hover:bg-slate-50 text-slate-800 text-xs gap-1.5 border-slate-300 shadow-xs active:scale-95 transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsLogEnquiryOpen(true)}
            className="bg-white hover:bg-slate-50 text-[#095c7b] text-xs gap-1.5 border-[#095c7b]/30 shadow-xs font-semibold active:scale-95 transition-all"
          >
            Log Enquiry
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsMaapUploadOpen(true)}
            className={`text-xs gap-1.5 shadow-xs font-semibold active:scale-95 transition-all ${
              maapMatchedCount > 0
                ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300'
            }`}
          >
            <Upload className="w-3.5 h-3.5 text-amber-600" />
            Upload MAAP
            {maapMatchedCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-amber-200/80 text-amber-950 text-[10px] font-extrabold">
                {maapMatchedCount}
              </span>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportCsv}
            className="bg-white hover:bg-slate-50 text-slate-800 text-xs gap-1.5 border-slate-300 shadow-xs font-semibold active:scale-95 transition-all"
          >
            <Download className="w-3.5 h-3.5" />
            {exportAccess.canExport || exportAccess.getApprovedGrant('Debt Collection CSV')
              ? 'Export CSV'
              : 'Request Export'}
          </Button>

          {canDistribute && (
            <>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="bg-white hover:bg-slate-50 text-[#095c7b] text-xs gap-1.5 border-[#095c7b]/30 shadow-xs font-semibold active:scale-95 transition-all"
              >
                <Link href="/admin/debt-management/allocations">
                  <Sliders className="w-3.5 h-3.5" />
                  Allocations &amp; Quotas
                </Link>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setIsSplitDialogOpen(true)}
                className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs gap-1.5 font-bold shadow-md active:scale-95 transition-all"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Evenly Split Workload
                {selectedCompanyIds.length > 0
                  ? ` (${selectedCompanyIds.length} Selected)`
                  : unassignedAccounts.length > 0
                    ? ` (${unassignedAccounts.length} Unassigned)`
                    : ''}
              </Button>
            </>
          )}
        </div>
      </header>

      {/* Executive Summary & Visual Analytics */}
      <DebtAnalyticsSection
        accounts={visibleAccounts}
        summary={summary}
        canDistribute={canDistribute}
        activeTab={activeTab}
        agingFilter={appliedFilters.agingFilter}
        statusFilter={appliedFilters.statusFilter}
        assigneeFilter={appliedFilters.assigneeFilter}
        showCharts={showCharts}
        onSelectAgingBucket={(bucket) => {
          applyFilters((prev) => ({ ...prev, agingFilter: bucket }));
          setActiveTab('all');
        }}
        onSelectStatus={(status) => {
          applyFilters((prev) => ({ ...prev, statusFilter: status }));
          setActiveTab('all');
        }}
        onSelectAssignee={(assigneeUid) => {
          applyFilters((prev) => ({ ...prev, assigneeFilter: assigneeUid }));
          setActiveTab('all');
        }}
        onSelectTab={(tab) => setActiveTab(tab)}
        onOpenAccount={openActionDrawer}
      />

      {/* Dedicated Filter Region Card */}
      <div className="rounded-2xl bg-white/95 backdrop-blur-sm shadow-sm border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <Filter className="w-3.5 h-3.5 text-[#095c7b]" />
            Queue Filters &amp; Search
          </div>
          <ApplyFiltersButton
            onApply={() => applyFilters()}
            hasUnappliedFilters={hasUnappliedFilters}
            hasActiveFilters={hasActiveFilters || activeTab !== 'all'}
            onReset={() => {
              setActiveTab('all');
              resetFilters();
            }}
            resetLabel="Clear"
            showPendingHint
          />
        </div>

        <div className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 ${canDistribute ? 'xl:grid-cols-8' : 'xl:grid-cols-7'} gap-3.5 items-end`}>
          {/* Search Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              Search Accounts
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                type="text"
                placeholder="Customer, account #, phone, invoice..."
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="pl-9 h-9 text-xs bg-white border-slate-200 focus-visible:ring-[#095c7b]"
              />
            </div>
          </div>

          {/* Assignee Filter (Only Managers can filter by other collectors / unassigned) */}
          {canDistribute && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                Assigned Collector
              </label>
              <SearchableSelect
                value={draftFilters.assigneeFilter}
                onValueChange={(val) => updateDraftFilter('assigneeFilter', val)}
                placeholder="All Collectors"
                searchPlaceholder="Search collectors..."
                options={[
                  { value: "all", label: "All Collectors" },
                  { value: "my_accounts", label: "My Accounts" },
                  { value: "unassigned", label: `Unassigned (${unassignedAccounts.length})` },
                  ...teamMembers.map((m) => ({ value: m.uid, label: m.name }))
                ]}
                triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
              />
            </div>
          )}

          {/* Franchisee Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
              Franchisee
            </label>
            <SearchableSelect
              value={draftFilters.franchiseeFilter}
              onValueChange={(val) => updateDraftFilter('franchiseeFilter', val)}
              placeholder="All Franchisees"
              searchPlaceholder="Search franchisees..."
              options={franchiseeOptions}
              triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
            />
          </div>

          {/* Company Status Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              Company Status
            </label>
            <SearchableSelect
              value={draftFilters.companyStatusFilter}
              onValueChange={(val) => updateDraftFilter('companyStatusFilter', val)}
              placeholder="All Company Statuses"
              searchPlaceholder="Search company statuses..."
              options={companyStatusOptions}
              triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
            />
          </div>

          {/* Aging Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Aging Tier
            </label>
            <SearchableSelect
              value={draftFilters.agingFilter}
              onValueChange={(val: any) => updateDraftFilter('agingFilter', val)}
              placeholder="All Aging"
              searchPlaceholder="Search aging..."
              options={[
                { value: "all", label: "All Aging" },
                { value: "1-15", label: "1-15 Days" },
                { value: "16-30", label: "16-30 Days" },
                { value: "31-60", label: "31-60 Days" },
                { value: "60+", label: "60+ Days" },
              ]}
              triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
            />
          </div>

          {/* Status Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
              Collection Status
            </label>
            <SearchableSelect
              value={draftFilters.statusFilter}
              onValueChange={(val: any) => updateDraftFilter('statusFilter', val)}
              placeholder="All Statuses"
              searchPlaceholder="Search statuses..."
              options={[
                { value: "all", label: "All Statuses" },
                { value: "Pending Call", label: "Pending Call" },
                { value: "Callback Scheduled", label: "Callback Due" },
                { value: "Promise to Pay", label: "Promise to Pay" },
                { value: "Disputed", label: "Disputed" },
                { value: "Escalated to CS", label: "Escalated to CS" },
              ]}
              triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
            />
          </div>

          {/* Last Contacted Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <PhoneCall className="w-3.5 h-3.5 text-slate-400" />
              Last Contacted
            </label>
            <SearchableSelect
              value={draftFilters.lastContactFilter}
              onValueChange={(val: any) => updateDraftFilter('lastContactFilter', val)}
              placeholder="All Contact States"
              searchPlaceholder="Search contact state..."
              options={[
                { value: "all", label: "All Contact States" },
                { value: "never", label: "Never Contacted" },
                { value: "7d_plus", label: "Needs Follow-up (7+ Days / Never)" },
                { value: "14d_plus", label: "Critical Stale (14+ Days / Never)" },
                { value: "recent_7d", label: "Contacted Last 7 Days" },
              ]}
              triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
            />
          </div>

          {/* MAAP Payments Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <Banknote className="w-3.5 h-3.5 text-amber-600" />
              MAAP Payments
            </label>
            <SearchableSelect
              value={draftFilters.maapPaymentFilter}
              onValueChange={(val: any) => updateDraftFilter('maapPaymentFilter', val)}
              placeholder="All Accounts"
              searchPlaceholder="Filter MAAP status..."
              options={[
                { value: 'all', label: 'All Accounts' },
                { value: 'exclude_maap', label: 'Hide MAAP Payments' },
                { value: 'only_maap', label: 'Only MAAP Payments' },
              ]}
              triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
            />
          </div>

          {/* Invoice Scope Filter (Within Terms) */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-[#095c7b]" />
              Invoice Scope
            </label>
            <SearchableSelect
              value={draftFilters.invoiceScopeFilter}
              onValueChange={(val: any) => updateDraftFilter('invoiceScopeFilter', val)}
              placeholder="Overdue Only (Default)"
              searchPlaceholder="Filter invoice scope..."
              options={[
                { value: 'overdue_only', label: 'Overdue Only (Default)' },
                { value: 'include_within_terms', label: 'Include Within Terms' },
                { value: 'within_terms_only', label: 'Within Terms Only' },
              ]}
              triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
            />
          </div>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200 overflow-hidden">
        {/* Workflow Action Tabs */}
        <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'all'
                ? 'bg-[#095c7b] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
            >
              All Overdue Queue
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${activeTab === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
              >
                {tabCounts.all}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('action_today')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'action_today'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
            >
              <Clock className={`w-3.5 h-3.5 ${activeTab === 'action_today' ? 'text-white' : 'text-sky-600'}`} />
              Action Today
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${activeTab === 'action_today' ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-800'
                  }`}
              >
                {tabCounts.action_today}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('my_accounts')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'my_accounts'
                ? 'bg-[#095c7b] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
            >
              <Users className={`w-3.5 h-3.5 ${activeTab === 'my_accounts' ? 'text-white' : 'text-[#095c7b]'}`} />
              My List
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${activeTab === 'my_accounts' ? 'bg-white/20 text-white' : 'bg-[#095c7b]/10 text-[#095c7b]'
                  }`}
              >
                {tabCounts.my_accounts}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('unassigned')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'unassigned'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
            >
              <AlertCircle className={`w-3.5 h-3.5 ${activeTab === 'unassigned' ? 'text-white' : 'text-amber-600'}`} />
              Unallocated Pool
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${activeTab === 'unassigned' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                  }`}
              >
                {tabCounts.unassigned}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('critical_60')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'critical_60'
                ? 'bg-red-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
            >
              <Flame className={`w-3.5 h-3.5 ${activeTab === 'critical_60' ? 'text-white' : 'text-red-600'}`} />
              Critical (60+ Days)
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${activeTab === 'critical_60' ? 'bg-white/20 text-white' : 'bg-red-100 text-red-800'
                  }`}
              >
                {tabCounts.critical_60}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('contact_review')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'contact_review'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
            >
              <BellRing className={`w-3.5 h-3.5 ${activeTab === 'contact_review' ? 'text-white' : 'text-amber-600'}`} />
              Contact Review
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${activeTab === 'contact_review' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                  }`}
              >
                {tabCounts.contact_review}
              </span>
            </button>
          </div>
        </div>

        {/* Active Chart / Quick Filter Pills */}
        {(appliedFilters.agingFilter !== 'all' ||
          appliedFilters.statusFilter !== 'all' ||
          appliedFilters.assigneeFilter !== 'all' ||
          appliedFilters.franchiseeFilter !== 'all' ||
          appliedFilters.companyStatusFilter !== 'all' ||
          appliedFilters.maapPaymentFilter !== 'all' ||
          appliedFilters.invoiceScopeFilter !== 'overdue_only') && (
            <div className="px-5 py-2 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Active Filters:
              </span>
              {appliedFilters.franchiseeFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, franchiseeFilter: 'all' }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <span>Franchisee: {appliedFilters.franchiseeFilter}</span>
                  <X className="w-3 h-3 text-slate-500" />
                </button>
              )}
              {appliedFilters.companyStatusFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, companyStatusFilter: 'all' }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <span>Company Status: {appliedFilters.companyStatusFilter}</span>
                  <X className="w-3 h-3 text-slate-500" />
                </button>
              )}
              {appliedFilters.agingFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, agingFilter: 'all' }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <span>Aging: {appliedFilters.agingFilter} Days</span>
                  <X className="w-3 h-3 text-slate-500" />
                </button>
              )}
              {appliedFilters.statusFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, statusFilter: 'all' }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <span>Status: {appliedFilters.statusFilter}</span>
                  <X className="w-3 h-3 text-slate-500" />
                </button>
              )}
              {appliedFilters.assigneeFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, assigneeFilter: 'all' }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-slate-300 text-slate-800 font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <span>
                    Collector:{' '}
                    {appliedFilters.assigneeFilter === 'unassigned'
                      ? 'Unassigned'
                      : appliedFilters.assigneeFilter === 'my_accounts'
                        ? 'My Accounts'
                        : teamMembers.find((m) => m.uid === appliedFilters.assigneeFilter)?.name ||
                        'Selected'}
                  </span>
                  <X className="w-3 h-3 text-slate-500" />
                </button>
              )}
              {appliedFilters.maapPaymentFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, maapPaymentFilter: 'all' }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer"
                >
                  <span>
                    MAAP:{' '}
                    {appliedFilters.maapPaymentFilter === 'exclude_maap'
                      ? 'Hidden'
                      : 'Only MAAP Payments'}
                  </span>
                  <X className="w-3 h-3 text-amber-700" />
                </button>
              )}
              {appliedFilters.invoiceScopeFilter !== 'overdue_only' && (
                <button
                  type="button"
                  onClick={() => applyFilters((prev) => ({ ...prev, invoiceScopeFilter: 'overdue_only' }))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 border border-sky-300 text-sky-900 font-semibold hover:bg-sky-100 cursor-pointer"
                >
                  <span>
                    Scope:{' '}
                    {appliedFilters.invoiceScopeFilter === 'within_terms_only'
                      ? 'Within Terms Only'
                      : 'Incl. Within Terms'}
                  </span>
                  <X className="w-3 h-3 text-sky-700" />
                </button>
              )}
              <span className="ml-auto text-[11px] font-bold text-slate-600 tabular-nums">
                Showing {processedAccounts.length} accounts ({formatCurrencyRounded(filteredTotalBalance)})
              </span>
            </div>
          )}

        {/* Selected Rows Banner */}
        {selectedCompanyIds.length > 0 && (
          <div className="bg-[#095c7b]/10 border-b border-[#095c7b]/20 px-5 py-2.5 flex items-center justify-between text-xs text-[#095c7b]">
            <div className="font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#095c7b]" />
              <span>{selectedCompanyIds.length} customer account(s) selected</span>
              <button
                type="button"
                onClick={() => setSelectedCompanyIds([])}
                className="ml-2 text-xs text-slate-500 underline hover:text-slate-800"
              >
                Deselect all
              </button>
            </div>
            <div className="flex items-center gap-2">
              {canDistribute && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsSplitDialogOpen(true)}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs h-7.5 px-3 gap-1.5 font-bold shadow-xs active:scale-95 transition-all"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Distribute Selected Evenly
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Accounts Table */}
        <div className="overflow-x-auto relative">
          <table className="w-full text-left text-xs min-w-[1020px]">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200/90 text-slate-700 uppercase tracking-wider text-[11px] font-bold shadow-2xs">
              <tr>
                {canDistribute && (
                  <th className="py-3 px-4 w-10">
                    <Checkbox
                      checked={
                        processedAccounts.length > 0 &&
                        selectedCompanyIds.length === processedAccounts.length
                      }
                      onCheckedChange={toggleSelectAll}
                      aria-label="Select all"
                    />
                  </th>
                )}
                <th
                  onClick={() => toggleSort('name')}
                  className={`py-3 px-4 cursor-pointer select-none transition-colors duration-150 ${sortField === 'name'
                    ? 'bg-[#095c7b]/10 text-[#095c7b] font-black'
                    : 'hover:bg-slate-100/80 text-slate-700'
                    }`}
                  title="Sort by Customer Name"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Customer Account</span>
                    {sortField === 'name' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#095c7b] shrink-0" /> : <ArrowDown className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('balance')}
                  className={`py-3 px-4 text-right cursor-pointer select-none transition-colors duration-150 ${sortField === 'balance'
                    ? 'bg-[#095c7b]/10 text-[#095c7b] font-black'
                    : 'hover:bg-slate-100/80 text-slate-700'
                    }`}
                  title="Sort by Overdue Balance"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Overdue Balance</span>
                    {sortField === 'balance' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#095c7b] shrink-0" /> : <ArrowDown className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('invoice_id')}
                  className={`py-3 px-4 cursor-pointer select-none transition-colors duration-150 ${sortField === 'invoice_id'
                    ? 'bg-[#095c7b]/10 text-[#095c7b] font-black'
                    : 'hover:bg-slate-100/80 text-slate-700'
                    }`}
                  title="Sort by Invoice ID"
                >
                  <div className="flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5 text-[#095c7b]" />
                    <span>Overdue Invoice ID(s)</span>
                    {sortField === 'invoice_id' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#095c7b] shrink-0" /> : <ArrowDown className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('days_overdue')}
                  className={`py-3 px-4 cursor-pointer select-none transition-colors duration-150 ${sortField === 'days_overdue'
                    ? 'bg-[#095c7b]/10 text-[#095c7b] font-black'
                    : 'hover:bg-slate-100/80 text-slate-700'
                    }`}
                  title="Sort by Days Overdue"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Aging Tier</span>
                    {sortField === 'days_overdue' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#095c7b] shrink-0" /> : <ArrowDown className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 text-left whitespace-nowrap">Invoice Terms</th>
                <th className="py-3 px-4 text-left whitespace-nowrap">Customer Invoice Terms</th>
                <th className="py-3 px-4 text-left whitespace-nowrap">Invoice Portal</th>
                <th
                  onClick={() => toggleSort('debtor_days')}
                  className={`py-3 px-4 text-right cursor-pointer select-none transition-colors duration-150 whitespace-nowrap ${sortField === 'debtor_days'
                    ? 'bg-[#095c7b]/10 text-[#095c7b] font-black'
                    : 'hover:bg-slate-100/80 text-slate-700'
                    }`}
                  title="Sort by Debtor Days = (Outstanding Debt Inc GST / Past 12m Revenue Inc GST) × 365"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Debtor Days</span>
                    {sortField === 'debtor_days' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#095c7b] shrink-0" /> : <ArrowDown className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 text-left">Assigned Collector</th>
                <th
                  onClick={() => toggleSort('last_contacted')}
                  className={`py-3 px-4 text-left cursor-pointer select-none transition-colors duration-150 whitespace-nowrap ${sortField === 'last_contacted'
                    ? 'bg-[#095c7b]/10 text-[#095c7b] font-black'
                    : 'hover:bg-slate-100/80 text-slate-700'
                    }`}
                  title="Sort by Last Contacted Date"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Last Contacted</span>
                    {sortField === 'last_contacted' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#095c7b] shrink-0" /> : <ArrowDown className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 text-left">Follow-up / Promise</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse border-b border-slate-100">
                    {canDistribute && (
                      <td className="py-3 px-4 w-10">
                        <div className="w-4 h-4 bg-slate-200 rounded" />
                      </td>
                    )}
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-slate-200 shrink-0" />
                        <div className="space-y-1.5 flex-1">
                          <div className="h-3.5 bg-slate-200 rounded w-40" />
                          <div className="h-2.5 bg-slate-100 rounded w-28" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="h-4 bg-slate-200 rounded w-20 ml-auto" />
                      <div className="h-2 bg-slate-100 rounded w-10 ml-auto mt-1" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-6 bg-slate-200 rounded-md w-28" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-5 bg-slate-200 rounded-full w-24" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-5 bg-slate-200 rounded w-20" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-5 bg-slate-200 rounded w-20" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-5 bg-slate-200 rounded w-16" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="h-5 bg-slate-200 rounded w-16 ml-auto" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-7 bg-slate-200 rounded-md w-32" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-5 bg-slate-200 rounded w-24" />
                    </td>
                    <td className="py-3 px-4">
                      <div className="h-5 bg-slate-200 rounded w-24" />
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="h-5 bg-slate-200 rounded-full w-20 mx-auto" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="h-8 bg-slate-200 rounded-lg w-28 ml-auto" />
                    </td>
                  </tr>
                ))
              ) : processedAccounts.length === 0 ? (
                <tr>
                  <td colSpan={canDistribute ? 14 : 13} className="py-20 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2.5 max-w-md mx-auto">
                      <div className="p-3.5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 shadow-xs">
                        <CheckCircle2 className="w-8 h-8" />
                      </div>
                      <span className="font-bold text-slate-900 text-sm">
                        No overdue accounts found in this view!
                      </span>
                      <span className="text-xs text-slate-500 leading-relaxed">
                        All invoices are current or paid up. Switch tabs or clear your search filters to explore other overdue records.
                      </span>
                      {(hasActiveFilters || activeTab !== 'all') && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setActiveTab('all');
                            resetFilters();
                          }}
                          className="mt-2 text-xs text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/10 font-bold"
                        >
                          Clear Active Filters
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedAccounts.map((acc) => {
                  const isSelected = selectedCompanyIds.includes(acc.companyId);
                  const isExpanded = Boolean(expandedCompanyIds[acc.companyId]);
                  const hasMaapPayment = Boolean(acc.maapPaymentMatch?.hasPayment);
                  return (
                    <React.Fragment key={acc.companyId}>
                      <tr
                        className={`transition-colors duration-150 ${
                          isSelected
                            ? 'bg-[#095c7b]/[0.06] ring-1 ring-inset ring-[#095c7b]/20'
                            : hasMaapPayment
                              ? 'bg-amber-50/90 hover:bg-amber-100/80 border-l-4 border-l-amber-500'
                              : 'hover:bg-slate-50/90'
                        }`}
                      >
                        {canDistribute && (
                          <td className="py-3 px-4 w-10">
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleSelectRow(acc.companyId)}
                              aria-label={`Select ${acc.companyName}`}
                            />
                          </td>
                        )}

                        {/* Customer Name & Account */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpandRow(acc.companyId);
                              }}
                              className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${isExpanded
                                  ? 'bg-[#095c7b] text-white border-[#095c7b]'
                                  : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-800'
                                }`}
                              title={
                                isExpanded
                                  ? 'Hide unpaid invoices'
                                  : `Show ${acc.invoices.length} unpaid invoice${acc.invoices.length === 1 ? '' : 's'}`
                              }
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? `Collapse invoices for ${acc.companyName}` : `Expand invoices for ${acc.companyName}`}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {/* Company Initials Avatar */}
                            <div
                              onClick={() => openActionDrawer(acc)}
                              className="w-8 h-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20 font-black text-xs flex items-center justify-center shrink-0 select-none cursor-pointer hover:bg-[#095c7b]/20 transition-colors"
                              title={`Open ${acc.companyName}`}
                            >
                              {getInitials(acc.companyName)}
                            </div>

                            <div className="min-w-0">
                              <div
                                className="font-bold text-slate-900 hover:text-[#095c7b] cursor-pointer leading-tight flex items-center gap-1.5 text-xs group"
                                onClick={() => openActionDrawer(acc)}
                                title={acc.companyName}
                              >
                                <span className="truncate max-w-[260px] group-hover:underline">
                                  {acc.companyName}
                                </span>
                                {acc.companyStatus && (
                                  <span
                                    className="shrink-0 inline-flex items-center [&_div>div]:text-[10px] [&_div>div]:px-1.5 [&_div>div]:py-0 [&_div>div]:h-4 [&_div>div]:leading-none"
                                    title={`Company Status: ${acc.companyStatus}`}
                                  >
                                    <LeadStatusBadge status={acc.companyStatus as LeadStatus} />
                                  </span>
                                )}
                                {acc.cancellationRequested && (
                                  <Badge
                                    variant="destructive"
                                    className="text-[9px] uppercase px-1.5 py-0 h-4 font-black tracking-wider animate-pulse shrink-0"
                                  >
                                    Cancellation Req
                                  </Badge>
                                )}
                                {acc.maapPaymentMatch && (
                                  <Badge
                                    variant="outline"
                                    className="text-[9.5px] px-1.5 py-0 h-4 font-bold bg-amber-100 text-amber-900 border-amber-300 shrink-0 gap-1"
                                    title={`MAAP Payment Received: ${formatCurrency(acc.maapPaymentMatch.totalAmount)} (${acc.maapPaymentMatch.paymentCount} payment${acc.maapPaymentMatch.paymentCount === 1 ? '' : 's'}) • Doc #: ${acc.maapPaymentMatch.documentNumbers.join(', ') || '-'} • MAAP Acct: ${acc.maapPaymentMatch.maapClientAccount || '-'}${acc.maapPaymentMatch.latestPaymentDate ? ` • Latest: ${acc.maapPaymentMatch.latestPaymentDate}` : ''}`}
                                  >
                                    <Banknote className="w-2.5 h-2.5 text-amber-700" />
                                    MAAP Paid: {formatCurrency(acc.maapPaymentMatch.totalAmount)}
                                  </Badge>
                                )}
                              </div>

                              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 font-medium">
                                {/* Account Number Copy Pill */}
                                <span
                                  onClick={() => copyToClipboard(acc.accountNumber, acc.accountNumber)}
                                  className="font-mono text-slate-700 hover:text-[#095c7b] cursor-pointer inline-flex items-center gap-0.5 font-bold bg-slate-100 hover:bg-slate-200/90 px-1.5 py-0.2 rounded text-[10.5px] border border-slate-200/80 transition-colors"
                                  title="Click to copy account number"
                                >
                                  {acc.accountNumber}
                                  {copiedId === acc.accountNumber ? (
                                    <Check className="w-2.5 h-2.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-2.5 h-2.5 text-slate-400 opacity-60" />
                                  )}
                                </span>
                                <span className="text-slate-300">•</span>
                                <span
                                  className="text-slate-600 text-[11px] truncate max-w-[130px]"
                                  title={acc.franchiseeName || 'MailPlus'}
                                >
                                  {acc.franchiseeName || 'MailPlus'}
                                </span>
                                {(acc.phone || acc.customerPhone) && (
                                  <>
                                    <span className="text-slate-300">•</span>
                                    <a
                                      href={`tel:${(acc.phone || acc.customerPhone || '').replace(/\s+/g, '')}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="font-semibold text-slate-700 hover:text-[#095c7b] inline-flex items-center gap-1 hover:underline transition-colors"
                                      title={`Call ${acc.phone || acc.customerPhone}`}
                                    >
                                      <Phone className="w-2.5 h-2.5 text-slate-400" />
                                      <span>{acc.phone || acc.customerPhone}</span>
                                    </a>
                                  </>
                                )}
                                {(() => {
                                  const cv = evaluateContactVerification(acc);
                                  if (!cv.isReminderDue) return null;
                                  return (
                                    <>
                                      <span className="text-slate-300">•</span>
                                      <span
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${cv.state === 'needs_update'
                                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                                            : 'bg-amber-50 text-amber-700 border-amber-200'
                                          }`}
                                        title={cv.description}
                                      >
                                        {cv.badgeLabel}
                                      </span>
                                    </>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Overdue Balance */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="font-black text-slate-900 text-sm font-mono tracking-tight">
                            ${acc.totalOverdueBalance.toLocaleString('en-AU', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </div>
                          <div className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">
                            inc GST
                          </div>
                          {appliedFilters.invoiceScopeFilter !== 'overdue_only' &&
                            (acc.withinTermsInvoices?.length || 0) > 0 && (
                              <div className="text-[10px] font-semibold text-sky-700 font-mono mt-0.5">
                                +$
                                {(acc.withinTermsInvoices || [])
                                  .reduce((s, i) => s + (Number(i.invoiceTotal) || 0), 0)
                                  .toLocaleString('en-AU', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}{' '}
                                within terms
                              </div>
                            )}
                        </td>

                        {/* Overdue Invoice ID(s) */}
                        <td className="py-3 px-4">
                          {acc.invoices && acc.invoices.length > 0 ? (
                            <div className="flex flex-col items-start gap-1">
                              <div className="flex flex-wrap items-center gap-1.5 max-w-[250px]">
                                {acc.invoices.slice(0, 2).map((inv) => (
                                  <div
                                    key={inv.id}
                                    className="inline-flex items-center rounded-md border border-slate-200/90 overflow-hidden shadow-2xs bg-white text-xs"
                                  >
                                    {/* 1-Click Copy Badge */}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        copyToClipboard(inv.invoiceDocumentID, inv.invoiceDocumentID);
                                      }}
                                      className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 cursor-pointer transition-colors active:scale-95"
                                      title={`Click to copy Invoice ID: ${inv.invoiceDocumentID}`}
                                    >
                                      <Receipt className="w-2.5 h-2.5 text-[#095c7b]" />
                                      <span>{inv.invoiceDocumentID}</span>
                                      {copiedId === inv.invoiceDocumentID ? (
                                        <Check className="w-2.5 h-2.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-2.5 h-2.5 text-slate-400 opacity-60" />
                                      )}
                                    </button>

                                    {/* Tag / Watch Bell Button */}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleToggleWatch(acc.companyId, inv.id, inv.invoiceDocumentID);
                                      }}
                                      className={`inline-flex items-center justify-center px-1.5 py-0.5 border-l cursor-pointer transition-colors active:scale-95 ${inv.isTaggedByCurrentUser
                                        ? 'bg-emerald-100 border-emerald-300 text-emerald-800 hover:bg-emerald-200'
                                        : 'bg-slate-100/90 border-slate-200 text-slate-400 hover:text-slate-700 hover:bg-slate-200'
                                        }`}
                                      title={
                                        inv.isTaggedByCurrentUser
                                          ? `🔔 Alert active! You will be emailed and notified when #${inv.invoiceDocumentID} is paid. Click to untag.`
                                          : `Tag #${inv.invoiceDocumentID} to get notified via email & in-app when paid.`
                                      }
                                    >
                                      {inv.isTaggedByCurrentUser ? (
                                        <BellRing className="w-2.5 h-2.5 text-emerald-700" />
                                      ) : (
                                        <Bell className="w-2.5 h-2.5" />
                                      )}
                                    </button>
                                  </div>
                                ))}

                                {acc.invoices.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openActionDrawer(acc);
                                    }}
                                    className="text-[10px] font-extrabold text-[#095c7b] bg-[#095c7b]/10 hover:bg-[#095c7b]/20 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                                    title={`Click to view all ${acc.invoices.length} invoices: ${acc.invoices.map((i) => i.invoiceDocumentID).join(', ')}`}
                                  >
                                    +{acc.invoices.length - 2} more
                                  </button>
                                )}
                              </div>

                              <div className="text-[10px] text-slate-400 flex items-center gap-1.5 font-medium">
                                <span className="font-semibold text-slate-600">
                                  {acc.overdueInvoicesCount} {acc.overdueInvoicesCount === 1 ? 'inv' : 'invs'}
                                </span>
                                <span>•</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSort('oldest_due_date');
                                  }}
                                  className="hover:text-[#095c7b] hover:underline cursor-pointer transition-colors"
                                  title="Click to sort table by oldest due date"
                                >
                                  Due {acc.oldestDueDate}
                                </button>
                              </div>
                            </div>
                          ) : appliedFilters.invoiceScopeFilter !== 'overdue_only' &&
                            acc.withinTermsInvoices &&
                            acc.withinTermsInvoices.length > 0 ? (
                            <div className="flex flex-col items-start gap-1">
                              <div className="flex flex-wrap items-center gap-1.5 max-w-[250px]">
                                {acc.withinTermsInvoices.slice(0, 2).map((inv) => (
                                  <button
                                    key={inv.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      copyToClipboard(inv.invoiceDocumentID, inv.invoiceDocumentID);
                                    }}
                                    className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                                    title={`Within terms · Due ${inv.dueDate || '-'}`}
                                  >
                                    <Receipt className="w-2.5 h-2.5 text-sky-600" />
                                    <span>{inv.invoiceDocumentID}</span>
                                  </button>
                                ))}
                                {acc.withinTermsInvoices.length > 2 && (
                                  <span className="text-[10px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                                    +{acc.withinTermsInvoices.length - 2} more
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-sky-700 font-medium">
                                {acc.withinTermsInvoices.length} within terms
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic font-mono">No invoice ID</span>
                          )}
                        </td>

                        {/* Aging Badge */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          {acc.overdueInvoicesCount === 0 && (acc.withinTermsInvoices?.length || 0) > 0 ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-sky-50 text-sky-700 border-sky-200 shadow-2xs">
                              <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                              <span>Within Terms</span>
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border shadow-2xs ${getAgingBadgeClass(
                                acc.agingBucket
                              )}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${acc.agingBucket === '60+'
                                  ? 'bg-white animate-pulse'
                                  : acc.agingBucket === '31-60'
                                    ? 'bg-rose-500'
                                    : acc.agingBucket === '16-30'
                                      ? 'bg-orange-500'
                                      : 'bg-amber-500'
                                  }`}
                              />
                              <span>{acc.maxDaysOverdue}d overdue</span>
                            </span>
                          )}
                        </td>

                        {/* Invoice Terms */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          {acc.invoiceTerms ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium">
                              {acc.invoiceTerms}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>

                        {/* Customer Invoice Terms */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          {acc.customerInvoiceTerms ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-[#095c7b] border border-blue-200/80 text-[11px] font-semibold">
                              {acc.customerInvoiceTerms}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>

                        {/* Invoice Portal */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <InvoicePortalEditor
                            companyId={acc.companyId}
                            companyName={acc.companyName}
                            requiresPortalInvoiceSubmission={acc.requiresPortalInvoiceSubmission}
                            invoicePortalUrl={acc.invoicePortalUrl}
                            currentUser={{
                              name: userProfile?.displayName || user?.displayName || userProfile?.firstName || 'Staff',
                              email: userProfile?.email || user?.email || '',
                              uid: user?.uid,
                            }}
                            variant="compact"
                            onUpdated={(next) => {
                              setAccounts((prev) =>
                                prev.map((item) =>
                                  item.companyId === next.companyId
                                    ? {
                                      ...item,
                                      requiresPortalInvoiceSubmission:
                                        next.requiresPortalInvoiceSubmission,
                                      invoicePortalUrl: next.invoicePortalUrl,
                                    }
                                    : item
                                )
                              );
                            }}
                          />
                        </td>

                        {/* Debtor Days */}
                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          title={
                            acc.debtorDays != null
                              ? `Outstanding Debt (inc GST): ${formatCurrency(acc.outstandingDebtIncGst ?? acc.totalOverdueBalance)} | Past 12m Revenue (inc GST): ${formatCurrency(acc.past12MonthsRevenueIncGst ?? 0)}`
                              : 'No revenue in the past 12 months to compute Debtor Days'
                          }
                        >
                          {acc.debtorDays != null ? (
                            <div className="flex flex-col items-end">
                              <span
                                className={`text-xs font-extrabold tabular-nums ${acc.debtorDays > 60
                                  ? 'text-rose-700'
                                  : acc.debtorDays > 30
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                                  }`}
                              >
                                {acc.debtorDays.toFixed(1)}d
                              </span>
                              <span className="text-[10px] text-slate-400 tabular-nums">
                                12m: {formatCurrencyRounded(acc.past12MonthsRevenueIncGst ?? 0)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>

                        {/* Assigned Collector / Inline Reassignment */}
                        <td className="py-3 px-4">
                          {canDistribute ? (
                            <div className="flex flex-col items-start gap-1">
                              <Select
                                value={acc.assignedTo?.uid || 'none'}
                                onValueChange={(val) => handleInlineReassign(acc.companyId, val)}
                              >
                                <SelectTrigger className="h-7.5 text-xs bg-white border-slate-200 w-36 shadow-2xs hover:border-slate-300">
                                  <SelectValue placeholder="Unassigned" />
                                </SelectTrigger>
                                <SelectContent className="bg-white">
                                  <SelectItem value="none" className="text-xs text-amber-800 font-semibold">
                                    Unassigned
                                  </SelectItem>
                                  {teamMembers.map((m) => (
                                    <SelectItem key={m.uid} value={m.uid} className="text-xs">
                                      <div className="flex items-center gap-1.5">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        <span>{m.name}</span>
                                      </div>
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              {acc.assignedTo?.uid !== user?.uid && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={addingToListId === acc.companyId}
                                  onClick={() => handleAddToMyList(acc.companyId)}
                                  className="h-6 px-2 text-[11px] font-semibold text-[#095c7b] hover:text-[#074760] hover:bg-[#095c7b]/10 gap-1 cursor-pointer"
                                >
                                  <UserPlus className="w-3 h-3" />
                                  <span>{addingToListId === acc.companyId ? 'Adding...' : 'Add to My List'}</span>
                                </Button>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col items-start gap-1.5">
                              {acc.assignedTo ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                                  <span className="font-semibold text-slate-800 text-xs truncate max-w-[130px]">
                                    {acc.assignedTo.uid === user?.uid ? 'Assigned to You' : acc.assignedTo.name}
                                  </span>
                                </div>
                              ) : (
                                <Badge variant="outline" className="text-[10px] text-amber-800 border-amber-200 bg-amber-50">
                                  Unassigned
                                </Badge>
                              )}
                              {acc.assignedTo?.uid !== user?.uid && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={addingToListId === acc.companyId}
                                  onClick={() => handleAddToMyList(acc.companyId)}
                                  className="h-6.5 px-2 text-[11px] font-semibold bg-white hover:bg-[#095c7b]/5 text-[#095c7b] border-[#095c7b]/30 gap-1 cursor-pointer"
                                >
                                  <UserPlus className="w-3 h-3" />
                                  <span>{addingToListId === acc.companyId ? 'Adding...' : 'Add to My List'}</span>
                                </Button>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Last Contacted */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          {(() => {
                            const lc = evaluateLastContact(acc.lastContactedAt);
                            const pillClass =
                              lc.status === 'never'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : lc.status === 'stale'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : lc.status === 'aging'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                            const titleParts = [
                              lc.formattedDateTime ? `Last contacted: ${lc.formattedDateTime}` : 'Never contacted by Debt Management',
                              acc.lastContactOutcome ? `Outcome: ${acc.lastContactOutcome}` : null,
                              acc.lastContactedBy?.name ? `By: ${acc.lastContactedBy.name}` : null,
                            ].filter(Boolean);
                            return (
                              <div className="space-y-0.5" title={titleParts.join(' • ')}>
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${pillClass}`}
                                >
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>{lc.label}</span>
                                </span>
                                {lc.formattedDate && (
                                  <div className="text-[10px] text-slate-500 font-medium truncate max-w-[140px]">
                                    {lc.formattedDate}
                                    {acc.lastContactedBy?.name ? ` • ${acc.lastContactedBy.name.split(' ')[0]}` : ''}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Follow-up / Promise */}
                        <td className="py-3 px-4 min-w-[130px]">
                          {acc.promiseToPayDate ? (
                            <div
                              className={`p-1.5 rounded-lg border text-xs ${acc.promiseToPayDate < todayStr
                                ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                                : acc.promiseToPayDate === todayStr
                                  ? 'bg-amber-50/90 border-amber-200 text-amber-950 font-bold'
                                  : 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
                                }`}
                            >
                              <div className="font-bold flex items-center gap-1 text-[11px]">
                                <CheckCircle2
                                  className={`w-3 h-3 shrink-0 ${acc.promiseToPayDate < todayStr ? 'text-rose-600' : 'text-emerald-600'
                                    }`}
                                />
                                <span>Pay: {acc.promiseToPayDate}</span>
                              </div>
                              <div className="text-[10px] font-mono font-bold mt-0.5 text-slate-700">
                                {formatCurrency(acc.promisedAmount ?? acc.totalOverdueBalance)}
                              </div>
                            </div>
                          ) : acc.nextCallbackDate ? (
                            <div
                              className={`p-1.5 rounded-lg border text-xs ${acc.nextCallbackDate < todayStr
                                ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                                : acc.nextCallbackDate === todayStr
                                  ? 'bg-sky-50/90 border-sky-300 text-sky-950 font-bold'
                                  : 'bg-slate-50 border-slate-200 text-slate-800'
                                }`}
                            >
                              <div className="font-bold flex items-center gap-1 text-[11px]">
                                <Clock className="w-3 h-3 text-sky-600 shrink-0" />
                                <span>Call: {acc.nextCallbackDate}</span>
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400 italic text-[11px]">No follow-up set</span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          {getStatusBadge(acc.debtStatus)}
                        </td>

                        {/* Action */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEnquiryAccount(acc);
                                setIsLogEnquiryOpen(true);
                              }}
                              className="bg-white hover:bg-slate-50 text-[#095c7b] border-[#095c7b]/30 text-xs h-8 px-2.5 font-semibold shadow-2xs active:scale-95 transition-all cursor-pointer"
                              title="Raise an Accounts Enquiry directly for this customer"
                            >
                              Raise Enquiry
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openActionDrawer(acc)}
                              className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs h-8 px-3 font-bold shadow-xs gap-1.5 active:scale-95 transition-all cursor-pointer"
                            >
                              <PhoneCall className="w-3 h-3" />
                              <span>Work Account</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/80 border-b border-slate-200">
                          <td colSpan={canDistribute ? 14 : 13} className="px-6 py-3">
                            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden shadow-2xs">
                              {acc.maapPaymentMatch && (
                                <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                                  <div className="flex items-center gap-2 font-semibold">
                                    <Banknote className="w-4 h-4 text-amber-700 shrink-0" />
                                    <span>
                                      MAAP Payment Detected: {formatCurrency(acc.maapPaymentMatch.totalAmount)} across{' '}
                                      {acc.maapPaymentMatch.paymentCount} payment
                                      {acc.maapPaymentMatch.paymentCount === 1 ? '' : 's'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-amber-800 flex flex-wrap items-center gap-3">
                                    {acc.maapPaymentMatch.maapClientAccount && (
                                      <span>
                                        MAAP Acct: <strong className="font-mono">{acc.maapPaymentMatch.maapClientAccount}</strong>
                                      </span>
                                    )}
                                    {acc.maapPaymentMatch.proposedCustomer && (
                                      <span>
                                        Proposed Customer: <strong>{acc.maapPaymentMatch.proposedCustomer}</strong>
                                      </span>
                                    )}
                                    {acc.maapPaymentMatch.documentNumbers.length > 0 && (
                                      <span>
                                        Doc #: <strong className="font-mono">{acc.maapPaymentMatch.documentNumbers.join(', ')}</strong>
                                      </span>
                                    )}
                                    {acc.maapPaymentMatch.latestPaymentDate && (
                                      <span>
                                        Date: <strong>{acc.maapPaymentMatch.latestPaymentDate}</strong>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )}
                              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                                <div className="font-bold text-slate-800 flex items-center gap-2">
                                  <Receipt className="w-3.5 h-3.5 text-[#095c7b]" />
                                  <span>
                                    Unpaid Overdue Invoices for {acc.companyName} ({acc.invoices.length})
                                  </span>
                                </div>
                                <div className="text-[11px] font-semibold text-slate-600">
                                  Total Overdue:{' '}
                                  <span className="font-mono font-bold text-slate-900">
                                    {formatCurrency(acc.totalOverdueBalance)}
                                  </span>
                                </div>
                              </div>
                              <table className="w-full text-xs text-left">
                                <thead className="bg-slate-50/70 text-[11px] font-semibold text-slate-500 border-b border-slate-100">
                                  <tr>
                                    <th className="py-2 px-3.5">Invoice #</th>
                                    <th className="py-2 px-3.5">Invoice Date</th>
                                    <th className="py-2 px-3.5">Due Date</th>
                                    <th className="py-2 px-3.5">Days Overdue</th>
                                    <th className="py-2 px-3.5">Status</th>
                                    <th className="py-2 px-3.5 text-right">Amount (inc GST)</th>
                                    <th className="py-2 px-3.5 text-right">Watch Alert</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {acc.invoices.map((inv) => (
                                    <tr key={inv.id} className="hover:bg-slate-50/80">
                                      <td className="py-2 px-3.5 font-mono font-bold text-slate-800">
                                        <button
                                          type="button"
                                          onClick={() => copyToClipboard(inv.invoiceDocumentID, inv.invoiceDocumentID)}
                                          className="inline-flex items-center gap-1.5 hover:text-[#095c7b] cursor-pointer"
                                          title={`Copy Invoice ID ${inv.invoiceDocumentID}`}
                                        >
                                          <span>{inv.invoiceDocumentID}</span>
                                          {copiedId === inv.invoiceDocumentID ? (
                                            <Check className="w-3 h-3 text-emerald-600" />
                                          ) : (
                                            <Copy className="w-3 h-3 text-slate-400" />
                                          )}
                                        </button>
                                      </td>
                                      <td className="py-2 px-3.5 text-slate-600">
                                        {inv.invoiceDate || '—'}
                                      </td>
                                      <td className="py-2 px-3.5 text-slate-600">
                                        {inv.dueDate || '—'}
                                      </td>
                                      <td className="py-2 px-3.5">
                                        <span
                                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${inv.daysOverdue >= 60
                                              ? 'bg-rose-600 text-white border-rose-700'
                                              : inv.daysOverdue >= 31
                                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                : inv.daysOverdue >= 16
                                                  ? 'bg-orange-50 text-orange-700 border-orange-200'
                                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                                            }`}
                                        >
                                          {inv.daysOverdue}d overdue
                                        </span>
                                      </td>
                                      <td className="py-2 px-3.5">
                                        <Badge variant="outline" className="text-[10px] font-semibold bg-white">
                                          {inv.invoiceStatus || inv.status || 'Open'}
                                        </Badge>
                                      </td>
                                      <td className="py-2 px-3.5 text-right font-mono font-bold text-slate-900">
                                        {formatCurrency(inv.invoiceTotal)}
                                      </td>
                                      <td className="py-2 px-3.5 text-right">
                                        <button
                                          type="button"
                                          onClick={() => handleToggleWatch(acc.companyId, inv.id, inv.invoiceDocumentID)}
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${inv.isTaggedByCurrentUser
                                              ? 'bg-emerald-100 border-emerald-300 text-emerald-800 hover:bg-emerald-200'
                                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                            }`}
                                        >
                                          {inv.isTaggedByCurrentUser ? (
                                            <>
                                              <BellRing className="w-3 h-3 text-emerald-700" />
                                              <span>Watching</span>
                                            </>
                                          ) : (
                                            <>
                                              <Bell className="w-3 h-3" />
                                              <span>Watch</span>
                                            </>
                                          )}
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Polished Pagination & Summary Bar */}
        <div className="p-4 bg-slate-50/90 border-t border-slate-200 flex flex-col md:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          {/* Left: Row counts, Page Size Selector, and Filtered Total */}
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Showing{' '}
              <strong>
                {processedAccounts.length === 0
                  ? 0
                  : (currentPage - 1) * pageSize + 1}
                –{Math.min(currentPage * pageSize, processedAccounts.length)}
              </strong>{' '}
              of <strong>{processedAccounts.length}</strong> overdue accounts
              {processedAccounts.length !== visibleAccounts.length && (
                <span className="text-slate-400 ml-1">
                  (filtered from {visibleAccounts.length})
                </span>
              )}
            </span>

            <span className="text-slate-300 hidden sm:inline">|</span>

            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span>Per page:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(val) => {
                  setPageSize(Number(val));
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="h-7 w-16 text-xs bg-white border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white">
                  <SelectItem value="15" className="text-xs">15</SelectItem>
                  <SelectItem value="25" className="text-xs">25</SelectItem>
                  <SelectItem value="50" className="text-xs">50</SelectItem>
                  <SelectItem value="100" className="text-xs">100</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <span className="text-slate-300 hidden sm:inline">|</span>

            <div className="text-xs text-slate-600">
              <span>Filtered Balance: </span>
              <strong className="font-mono text-slate-900 font-bold">
                ${filteredTotalBalance.toLocaleString('en-AU', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </strong>
            </div>
          </div>

          {/* Right: Page Navigation Buttons */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 mr-2 font-medium">
              Page {currentPage} of {totalPages}
            </span>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(1)}
              className="h-7 w-7 p-0 bg-white hover:bg-slate-100 disabled:opacity-40"
              title="First Page"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="h-7 w-7 p-0 bg-white hover:bg-slate-100 disabled:opacity-40"
              title="Previous Page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </Button>

            {/* Page number buttons */}
            {Array.from({ length: Math.min(5, totalPages) }, (_, idx) => {
              let pageNum = currentPage;
              if (totalPages <= 5) {
                pageNum = idx + 1;
              } else if (currentPage <= 3) {
                pageNum = idx + 1;
              } else if (currentPage >= totalPages - 2) {
                pageNum = totalPages - 4 + idx;
              } else {
                pageNum = currentPage - 2 + idx;
              }

              return (
                <Button
                  key={pageNum}
                  type="button"
                  size="sm"
                  variant={currentPage === pageNum ? 'default' : 'outline'}
                  onClick={() => setCurrentPage(pageNum)}
                  className={`h-7 w-7 p-0 text-xs font-bold ${currentPage === pageNum
                    ? 'bg-[#095c7b] hover:bg-[#074760] text-white shadow-2xs'
                    : 'bg-white hover:bg-slate-100 text-slate-700'
                    }`}
                >
                  {pageNum}
                </Button>
              );
            })}

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="h-7 w-7 p-0 bg-white hover:bg-slate-100 disabled:opacity-40"
              title="Next Page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(totalPages)}
              className="h-7 w-7 p-0 bg-white hover:bg-slate-100 disabled:opacity-40"
              title="Last Page"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Action Slide-Over Drawer */}
      <DebtActionDrawer
        open={isDrawerOpen}
        onOpenChange={setIsDrawerOpen}
        account={activeAccount}
        onUpdated={() => fetchAccounts(false)}
        currentUser={{
          name: userProfile?.displayName || user?.displayName || userProfile?.firstName || 'Staff',
          email: userProfile?.email || user?.email || '',
          uid: user?.uid,
        }}
        teamMembers={teamMembers}
        canManageAllocations={canDistribute}
        onToggleWatch={handleToggleWatch}
      />

      {/* Even Workload Allocation Dialog (Managers Only) */}
      {canDistribute && (
        <SplitWorkloadDialog
          open={isSplitDialogOpen}
          onOpenChange={setIsSplitDialogOpen}
          unassignedAccounts={unassignedAccounts}
          selectedAccounts={selectedAccounts}
          teamMembers={teamMembers}
          onSuccess={() => {
            setSelectedCompanyIds([]);
            fetchAccounts(false);
          }}
          currentUser={{
            name: userProfile?.displayName || user?.displayName || 'Finance Manager',
            email: userProfile?.email || user?.email || '',
            uid: user?.uid,
          }}
        />
      )}

      <LogEnquiryDialog
        open={isLogEnquiryOpen}
        onOpenChange={(open) => {
          setIsLogEnquiryOpen(open);
          if (!open) setEnquiryAccount(null);
        }}
        source="debt_management"
        preselectedCustomer={
          enquiryAccount
            ? {
              leadId: enquiryAccount.companyId,
              netsuiteId: enquiryAccount.accountNumber,
              companyName: enquiryAccount.companyName,
              franchisee: enquiryAccount.franchiseeName,
              contactName: enquiryAccount.contactName,
              contactEmail: enquiryAccount.email,
              contactPhone: enquiryAccount.customerPhone || enquiryAccount.phone,
              monthlySpend: enquiryAccount.past12MonthsRevenueIncGst
                ? Number((enquiryAccount.past12MonthsRevenueIncGst / 12).toFixed(2))
                : undefined,
              currentFuelSurchargeRate: enquiryAccount.serviceFuelSurchargeValue
                ? Number(enquiryAccount.serviceFuelSurchargeValue)
                : undefined,
            }
            : null
        }
      />
      <ExportRequestDialog {...exportAccess.dialogProps} />
      <MaapUploadDialog
        open={isMaapUploadOpen}
        onOpenChange={setIsMaapUploadOpen}
        accounts={accounts}
        activeMetadata={maapMetadata}
        userHeaders={{
          'x-user-uid': user?.uid || '',
          'x-user-email': userProfile?.email || user?.email || '',
          'x-user-name': userProfile?.displayName || user?.displayName || '',
          'x-user-role': userProfile?.activeRole || userProfile?.role || '',
        }}
        onSuccess={() => fetchAccounts(true)}
      />
    </div>
  );
}
