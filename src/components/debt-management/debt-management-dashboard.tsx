'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import {
  DebtAccount,
  DebtAgingSummary,
  DebtAssignedUser,
  DebtAgingBucket,
  DebtStatus,
} from '@/lib/debt-management-types';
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
  ChevronRight,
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DebtActionDrawer } from './debt-action-drawer';
import { SplitWorkloadDialog } from './split-workload-dialog';
import { canManageDebtAllocations } from '@/lib/lead-permissions';
import { useToast } from '@/hooks/use-toast';

type WorkflowTab = 'all' | 'action_today' | 'my_accounts' | 'unassigned' | 'critical_60';
type SortField = 'balance' | 'days_overdue' | 'name' | 'invoices_count' | 'invoice_id';
type SortDirection = 'asc' | 'desc';

export default function DebtManagementDashboard() {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const [accounts, setAccounts] = useState<DebtAccount[]>([]);
  const [summary, setSummary] = useState<DebtAgingSummary | null>(null);
  const [teamMembers, setTeamMembers] = useState<DebtAssignedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Workflow Tabs & Filters
  const [activeTab, setActiveTab] = useState<WorkflowTab>('all');
  const [search, setSearch] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [agingFilter, setAgingFilter] = useState<DebtAgingBucket | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<DebtStatus | 'all'>('all');

  // Sorting
  const [sortField, setSortField] = useState<SortField>('balance');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  // Multi-selection
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);

  // Modals & Drawer
  const [activeAccount, setActiveAccount] = useState<DebtAccount | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSplitDialogOpen, setIsSplitDialogOpen] = useState(false);

  // Copied indicator
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Permissions (Finance Manager / Admin / SuperAdmin)
  const canDistribute = canManageDebtAllocations(userProfile, isSuperAdmin, user?.uid);

  const fetchAccounts = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const userRole = userProfile?.activeRole || userProfile?.role || '';
      const params = new URLSearchParams();
      if (user?.uid) params.set('userUid', user.uid);
      if (userRole) params.set('userRole', userRole);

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
    } catch (err: any) {
      toast({
        title: 'Error loading debt collection data',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, [user?.uid, userProfile?.activeRole, userProfile?.role]);

  // Ensure regular users cannot stay on manager-only tabs
  useEffect(() => {
    if (!canDistribute && (activeTab === 'unassigned' || activeTab === 'my_accounts')) {
      setActiveTab('all');
    }
  }, [canDistribute, activeTab]);

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Strict role scoping:
  // Managers (Admins, Superadmins, Finance Manager) see all accounts (assigned & unassigned).
  // Non-managers (regular Finance collectors) see ONLY accounts assigned to them.
  const visibleAccounts = useMemo(() => {
    if (canDistribute) return accounts;
    return accounts.filter((a) => a.assignedTo && a.assignedTo.uid === user?.uid);
  }, [accounts, canDistribute, user?.uid]);

  // Quick Tab Counts computed strictly from visible accounts
  const tabCounts = useMemo(() => {
    const actionTodayCount = visibleAccounts.filter(
      (a) =>
        (a.nextCallbackDate && a.nextCallbackDate <= todayStr) ||
        (a.promiseToPayDate && a.promiseToPayDate <= todayStr)
    ).length;

    const myAccountsCount = visibleAccounts.filter(
      (a) => a.assignedTo && a.assignedTo.uid === user?.uid
    ).length;

    const unassignedCount = canDistribute
      ? visibleAccounts.filter((a) => !a.assignedTo).length
      : 0;

    const criticalCount = visibleAccounts.filter(
      (a) => a.maxDaysOverdue >= 60 || a.cancellationRequested
    ).length;

    return {
      all: visibleAccounts.length,
      action_today: actionTodayCount,
      my_accounts: myAccountsCount,
      unassigned: unassignedCount,
      critical_60: criticalCount,
    };
  }, [visibleAccounts, todayStr, user?.uid, canDistribute]);

  // Filtered & Sorted accounts
  const processedAccounts = useMemo(() => {
    let result = visibleAccounts.filter((acc) => {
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
      }

      // Search Query
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const matchesName = acc.companyName.toLowerCase().includes(q);
        const matchesAccNo = acc.accountNumber.toLowerCase().includes(q);
        const matchesPhone = acc.phone.toLowerCase().includes(q);
        const matchesInvoices = acc.invoices.some((inv) =>
          inv.invoiceDocumentID.toLowerCase().includes(q)
        );
        if (!matchesName && !matchesAccNo && !matchesPhone && !matchesInvoices) return false;
      }

      // Assignee Dropdown
      if (assigneeFilter === 'my_accounts') {
        if (!acc.assignedTo || acc.assignedTo.uid !== user?.uid) return false;
      } else if (assigneeFilter === 'unassigned') {
        if (acc.assignedTo) return false;
      } else if (assigneeFilter !== 'all') {
        if (acc.assignedTo?.uid !== assigneeFilter) return false;
      }

      // Aging Bucket Dropdown
      if (agingFilter !== 'all' && acc.agingBucket !== agingFilter) {
        return false;
      }

      // Status Dropdown
      if (statusFilter !== 'all' && acc.debtStatus !== statusFilter) {
        return false;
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
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [
    visibleAccounts,
    activeTab,
    search,
    assigneeFilter,
    agingFilter,
    statusFilter,
    sortField,
    sortDirection,
    todayStr,
    user?.uid,
  ]);

  const unassignedAccounts = useMemo(() => {
    if (!canDistribute) return [];
    return accounts.filter((a) => !a.assignedTo);
  }, [accounts, canDistribute]);

  const selectedAccounts = useMemo(() => {
    return visibleAccounts.filter((a) => selectedCompanyIds.includes(a.companyId));
  }, [visibleAccounts, selectedCompanyIds]);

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
    setActiveAccount(account);
    setIsDrawerOpen(true);
  };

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
      'Debt Status',
      'Assigned Collector',
      'Next Callback Date',
      'Promise to Pay Date',
      'Promised Amount',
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
      escapeCsv(a.debtStatus),
      escapeCsv(a.assignedTo?.name || 'Unassigned'),
      escapeCsv(a.nextCallbackDate || ''),
      escapeCsv(a.promiseToPayDate || ''),
      a.promisedAmount != null ? a.promisedAmount.toFixed(2) : '',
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
      description: `Downloaded CSV with ${processedAccounts.length} delinquent accounts.`,
    });
  };

  const getAgingBadgeClass = (bucket: DebtAgingBucket) => {
    switch (bucket) {
      case '1-15':
        return 'bg-amber-50 text-amber-900 border-amber-300';
      case '16-30':
        return 'bg-orange-50 text-orange-900 border-orange-300';
      case '31-60':
        return 'bg-rose-50 text-rose-900 border-rose-300';
      case '60+':
        return 'bg-red-600 text-white border-red-700 shadow-2xs font-extrabold';
    }
  };

  const getStatusBadge = (status: DebtStatus) => {
    switch (status) {
      case 'Promise to Pay':
        return <Badge className="bg-emerald-600 text-white font-semibold shadow-xs">Promise to Pay</Badge>;
      case 'Callback Scheduled':
        return <Badge className="bg-sky-600 text-white font-semibold shadow-xs">Callback Due</Badge>;
      case 'Disputed':
        return <Badge className="bg-amber-600 text-white font-semibold shadow-xs">Disputed</Badge>;
      case 'Escalated to CS':
        return <Badge variant="destructive" className="font-bold shadow-xs">Escalated to CS</Badge>;
      case 'Pending Call':
      default:
        return <Badge variant="outline" className="text-slate-600 border-slate-300 bg-slate-50/50">Pending Call</Badge>;
    }
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-6 lg:p-8 space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-black uppercase tracking-wider bg-[#095c7b] text-white shadow-xs">
              Finance &amp; Collections
            </span>
            <span className="text-xs text-slate-800 font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Live Queue (Past-Due Invoices Only)
            </span>
          </div>
          <h1 className="text-2xl lg:text-3xl font-black text-slate-900 tracking-tight mt-1.5">
            Debt Management &amp; Call Down Workbench
          </h1>
          <p className="text-xs lg:text-sm text-slate-700 font-medium mt-0.5">
            Systematic calling queue for delinquent accounts, promise-to-pay commitments, and concessions
          </p>
        </div>

        {/* Global Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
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
            onClick={exportCsv}
            className="bg-white hover:bg-slate-50 text-slate-800 text-xs gap-1.5 border-slate-300 shadow-xs font-semibold active:scale-95 transition-all"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </Button>

          {canDistribute && (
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
          )}
        </div>
      </div>

      {/* Interactive KPI Cards (Click to filter) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Overdue Debt */}
        <div
          onClick={() => {
            setActiveTab('all');
            setAgingFilter('all');
            setStatusFilter('all');
          }}
          className={`p-5 rounded-2xl bg-white shadow-xs border transition-all cursor-pointer hover:shadow-md hover:border-[#095c7b]/40 flex flex-col justify-between ${
            activeTab === 'all' && agingFilter === 'all' ? 'ring-2 ring-[#095c7b]/30 border-[#095c7b]' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total Overdue Debt
            </span>
            <div className="p-2 rounded-xl bg-rose-50 text-rose-600 border border-rose-100">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl lg:text-3xl font-black text-rose-600 font-mono tracking-tight">
              ${(summary?.totalOverdueAmount ?? 0).toLocaleString('en-AU', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
            <div className="text-xs text-slate-500 font-medium mt-1 flex items-center gap-1.5">
              <span>{summary?.totalOverdueAccounts ?? 0} delinquent accounts</span>
              <span>•</span>
              <span>{summary?.totalOverdueInvoices ?? 0} invoices</span>
            </div>
          </div>
        </div>

        {/* Card 2: Due for Callback Today */}
        <div
          onClick={() => {
            setActiveTab('action_today');
            setAgingFilter('all');
          }}
          className={`p-5 rounded-2xl bg-white shadow-xs border transition-all cursor-pointer hover:shadow-md hover:border-sky-400 flex flex-col justify-between ${
            activeTab === 'action_today' ? 'ring-2 ring-sky-500/30 border-sky-500' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Action Due Today
            </span>
            <div className="p-2 rounded-xl bg-sky-50 text-sky-600 border border-sky-100">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl lg:text-3xl font-black text-sky-700 font-mono tracking-tight">
              {summary?.callbacksDueToday ?? 0}
            </div>
            <div className="text-xs text-slate-500 font-medium mt-1 flex items-center gap-1">
              <span>Scheduled callback reminders for today</span>
            </div>
          </div>
        </div>

        {/* Card 3: Promised Payments */}
        <div
          onClick={() => {
            setStatusFilter('Promise to Pay');
            setActiveTab('all');
          }}
          className={`p-5 rounded-2xl bg-white shadow-xs border transition-all cursor-pointer hover:shadow-md hover:border-emerald-400 flex flex-col justify-between ${
            statusFilter === 'Promise to Pay' ? 'ring-2 ring-emerald-500/30 border-emerald-500' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Payment Commitments
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl lg:text-3xl font-black text-emerald-700 font-mono tracking-tight">
              {summary?.promisesDueToday ?? 0}
              <span className="text-xs text-slate-400 font-medium ml-1.5 font-sans">Due Today</span>
            </div>
            <div className="text-xs text-slate-500 font-medium mt-1">
              {summary?.brokenPromises ?? 0} broken promises past commitment date
            </div>
          </div>
        </div>

        {/* Card 4: Aging Breakdown Tiers */}
        <div className="p-5 rounded-2xl bg-white shadow-xs border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Aging Tiers Filter
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-100">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <div
              onClick={() => {
                setAgingFilter(agingFilter === '1-15' ? 'all' : '1-15');
                setActiveTab('all');
              }}
              className={`p-1.5 rounded-lg border cursor-pointer transition-all ${
                agingFilter === '1-15'
                  ? 'bg-amber-100 border-amber-400 font-bold ring-1 ring-amber-400'
                  : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100/70'
              }`}
            >
              <div className="text-[10px] text-slate-500 font-semibold">1-15 Days</div>
              <div className="font-bold text-amber-900 font-mono">
                ${summary?.bucket1to15.amount.toFixed(0) || '0'}
              </div>
            </div>

            <div
              onClick={() => {
                setAgingFilter(agingFilter === '16-30' ? 'all' : '16-30');
                setActiveTab('all');
              }}
              className={`p-1.5 rounded-lg border cursor-pointer transition-all ${
                agingFilter === '16-30'
                  ? 'bg-orange-100 border-orange-400 font-bold ring-1 ring-orange-400'
                  : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100/70'
              }`}
            >
              <div className="text-[10px] text-slate-500 font-semibold">16-30 Days</div>
              <div className="font-bold text-orange-900 font-mono">
                ${summary?.bucket16to30.amount.toFixed(0) || '0'}
              </div>
            </div>

            <div
              onClick={() => {
                setAgingFilter(agingFilter === '31-60' ? 'all' : '31-60');
                setActiveTab('all');
              }}
              className={`p-1.5 rounded-lg border cursor-pointer transition-all ${
                agingFilter === '31-60'
                  ? 'bg-rose-100 border-rose-400 font-bold ring-1 ring-rose-400'
                  : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100/70'
              }`}
            >
              <div className="text-[10px] text-slate-500 font-semibold">31-60 Days</div>
              <div className="font-bold text-rose-900 font-mono">
                ${summary?.bucket31to60.amount.toFixed(0) || '0'}
              </div>
            </div>

            <div
              onClick={() => {
                setAgingFilter(agingFilter === '60+' ? 'all' : '60+');
                setActiveTab('all');
              }}
              className={`p-1.5 rounded-lg border cursor-pointer transition-all ${
                agingFilter === '60+'
                  ? 'bg-red-600 text-white border-red-700 font-bold ring-2 ring-red-400'
                  : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100/70'
              }`}
            >
              <div className={`text-[10px] font-semibold ${agingFilter === '60+' ? 'text-white/80' : 'text-slate-500'}`}>60+ Days</div>
              <div className={`font-bold font-mono ${agingFilter === '60+' ? 'text-white' : 'text-red-700'}`}>
                ${summary?.bucket60Plus.amount.toFixed(0) || '0'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="rounded-2xl bg-white shadow-sm border border-slate-200 overflow-hidden">
        {/* Workflow Action Tabs */}
        <div className="border-b border-slate-200 bg-slate-50/60 px-5 pt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3.5 py-2 rounded-t-lg text-xs font-bold transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'all'
                  ? 'border-[#095c7b] text-[#095c7b] bg-white shadow-2xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              {canDistribute ? 'All Delinquent Queue' : 'My Assigned Queue'}
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-slate-200 text-slate-700">
                {tabCounts.all}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('action_today')}
              className={`px-3.5 py-2 rounded-t-lg text-xs font-bold transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'action_today'
                  ? 'border-sky-600 text-sky-700 bg-white shadow-2xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-sky-600" />
              Action Today
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-sky-100 text-sky-800">
                {tabCounts.action_today}
              </span>
            </button>

            {canDistribute && (
              <button
                type="button"
                onClick={() => setActiveTab('my_accounts')}
                className={`px-3.5 py-2 rounded-t-lg text-xs font-bold transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'my_accounts'
                    ? 'border-[#095c7b] text-[#095c7b] bg-white shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-[#095c7b]" />
                My Accounts
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-[#095c7b]/10 text-[#095c7b]">
                  {tabCounts.my_accounts}
                </span>
              </button>
            )}

            {canDistribute && (
              <button
                type="button"
                onClick={() => setActiveTab('unassigned')}
                className={`px-3.5 py-2 rounded-t-lg text-xs font-bold transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'unassigned'
                    ? 'border-amber-600 text-amber-800 bg-white shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                Unallocated Pool
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800">
                  {tabCounts.unassigned}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('critical_60')}
              className={`px-3.5 py-2 rounded-t-lg text-xs font-bold transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'critical_60'
                  ? 'border-red-600 text-red-700 bg-white shadow-2xs'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Flame className="w-3.5 h-3.5 text-red-600" />
              Critical (60+ Days)
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-red-100 text-red-800">
                {tabCounts.critical_60}
              </span>
            </button>
          </div>
        </div>

        {/* Toolbar & Filters */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-white flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="flex flex-1 items-center gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                type="text"
                placeholder="Search by customer, account #, phone, or invoice..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 text-xs bg-slate-50 border-slate-200 focus-visible:ring-[#095c7b]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Assignee Filter (Only Managers can filter by other collectors / unassigned) */}
            {canDistribute && (
              <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
                <SelectTrigger className="h-8 text-xs bg-slate-50 border-slate-200 w-36">
                  <SelectValue placeholder="All Accounts" />
                </SelectTrigger>
                <SelectContent className="bg-white">
                  <SelectItem value="all" className="text-xs">All Collectors</SelectItem>
                  <SelectItem value="my_accounts" className="text-xs font-semibold text-[#095c7b]">
                    My Accounts
                  </SelectItem>
                  <SelectItem value="unassigned" className="text-xs text-amber-800">
                    Unassigned ({unassignedAccounts.length})
                  </SelectItem>
                  {teamMembers.map((m) => (
                    <SelectItem key={m.uid} value={m.uid} className="text-xs">
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {/* Aging Filter */}
            <Select value={agingFilter} onValueChange={(val: any) => setAgingFilter(val)}>
              <SelectTrigger className="h-8 text-xs bg-slate-50 border-slate-200 w-32">
                <SelectValue placeholder="Aging Bucket" />
              </SelectTrigger>
              <SelectContent className="bg-white">
                <SelectItem value="all" className="text-xs">All Aging</SelectItem>
                <SelectItem value="1-15" className="text-xs">1-15 Days</SelectItem>
                <SelectItem value="16-30" className="text-xs">16-30 Days</SelectItem>
                <SelectItem value="31-60" className="text-xs">31-60 Days</SelectItem>
                <SelectItem value="60+" className="text-xs">60+ Days</SelectItem>
              </SelectContent>
            </Select>

            {/* Status Filter */}
            <Select value={statusFilter} onValueChange={(val: any) => setStatusFilter(val)}>
              <SelectTrigger className="h-8 text-xs bg-slate-50 border-slate-200 w-36">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent className="bg-white">
                <SelectItem value="all" className="text-xs">All Statuses</SelectItem>
                <SelectItem value="Pending Call" className="text-xs">Pending Call</SelectItem>
                <SelectItem value="Callback Scheduled" className="text-xs">Callback Due</SelectItem>
                <SelectItem value="Promise to Pay" className="text-xs">Promise to Pay</SelectItem>
                <SelectItem value="Disputed" className="text-xs">Disputed</SelectItem>
                <SelectItem value="Escalated to CS" className="text-xs">Escalated to CS</SelectItem>
              </SelectContent>
            </Select>

            {/* Reset Filters button if any active */}
            {(search || assigneeFilter !== 'all' || agingFilter !== 'all' || statusFilter !== 'all' || activeTab !== 'all') && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setActiveTab('all');
                  setAssigneeFilter('all');
                  setAgingFilter('all');
                  setStatusFilter('all');
                }}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Clear
              </Button>
            )}
          </div>
        </div>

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
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[11px] font-bold">
              <tr>
                {canDistribute && (
                  <th className="py-3.5 px-4 w-10">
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
                  className="py-3.5 px-4 cursor-pointer hover:bg-slate-100/70 transition-colors select-none"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Customer Account</span>
                    {sortField === 'name' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('balance')}
                  className="py-3.5 px-4 text-right cursor-pointer hover:bg-slate-100/70 transition-colors select-none"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Overdue Balance</span>
                    {sortField === 'balance' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('invoice_id')}
                  className="py-3.5 px-4 cursor-pointer hover:bg-slate-100/70 transition-colors select-none"
                >
                  <div className="flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5 text-[#095c7b]" />
                    <span>Overdue Invoice ID(s)</span>
                    {sortField === 'invoice_id' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('days_overdue')}
                  className="py-3.5 px-4 cursor-pointer hover:bg-slate-100/70 transition-colors select-none"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Aging Tier</span>
                    {sortField === 'days_overdue' && (
                      sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-[#095c7b]" /> : <ArrowDown className="w-3 h-3 text-[#095c7b]" />
                    )}
                  </div>
                </th>
                <th className="py-3.5 px-4">Assigned Collector</th>
                <th className="py-3.5 px-4">Follow-up / Promise</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-right">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={canDistribute ? 9 : 8} className="py-20 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="w-6 h-6 animate-spin text-[#095c7b]" />
                      <span className="font-semibold text-slate-600">Loading live debt collection queue...</span>
                    </div>
                  </td>
                </tr>
              ) : processedAccounts.length === 0 ? (
                <tr>
                  <td colSpan={canDistribute ? 9 : 8} className="py-20 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="p-3 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200">
                        <CheckCircle2 className="w-8 h-8" />
                      </div>
                      <span className="font-bold text-slate-800 text-sm">
                        No overdue accounts found in this view!
                      </span>
                      <span className="text-xs text-slate-500 max-w-sm">
                        All invoices are current or paid up. Switch tabs or clear search filters to view other records.
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                processedAccounts.map((acc) => {
                  const isSelected = selectedCompanyIds.includes(acc.companyId);
                  return (
                    <tr
                      key={acc.companyId}
                      className={`hover:bg-slate-50/90 transition-colors ${
                        isSelected ? 'bg-[#095c7b]/5' : ''
                      }`}
                    >
                      {canDistribute && (
                        <td className="py-3.5 px-4">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelectRow(acc.companyId)}
                            aria-label={`Select ${acc.companyName}`}
                          />
                        </td>
                      )}

                      {/* Customer Name & Account */}
                      <td className="py-3.5 px-4">
                        <div
                          className="font-bold text-slate-900 hover:text-[#095c7b] cursor-pointer leading-snug flex items-center gap-1.5"
                          onClick={() => openActionDrawer(acc)}
                        >
                          <span>{acc.companyName}</span>
                          {acc.cancellationRequested && (
                            <span className="text-[10px] font-black uppercase px-1.5 py-0.2 rounded bg-rose-500 text-white animate-pulse">
                              Cancelled
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                          <span
                            onClick={() => copyToClipboard(acc.accountNumber, acc.accountNumber)}
                            className="font-mono hover:text-slate-800 cursor-pointer inline-flex items-center gap-0.5 text-slate-500 font-semibold"
                            title="Click to copy account number"
                          >
                            {acc.accountNumber}
                            {copiedId === acc.accountNumber ? (
                              <Check className="w-2.5 h-2.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-2.5 h-2.5 text-slate-400 opacity-60" />
                            )}
                          </span>
                          <span>•</span>
                          <span>{acc.franchiseeName || 'MailPlus'}</span>
                          {acc.phone && (
                            <>
                              <span>•</span>
                              <a
                                href={`tel:${acc.phone.replace(/\s+/g, '')}`}
                                className="font-semibold text-slate-700 hover:text-[#095c7b] inline-flex items-center gap-1"
                              >
                                <Phone className="w-2.5 h-2.5 text-slate-400" />
                                {acc.phone}
                              </a>
                            </>
                          )}
                        </div>
                      </td>

                      {/* Overdue Balance */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-black text-slate-900 text-sm font-mono">
                          ${acc.totalOverdueBalance.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-slate-400 uppercase font-semibold">inc GST</div>
                      </td>

                      {/* Overdue Invoice ID(s) */}
                      <td className="py-3.5 px-4">
                        {acc.invoices && acc.invoices.length > 0 ? (
                          <div className="flex flex-col items-start gap-1">
                            <div className="flex flex-wrap items-center gap-1.5 max-w-[240px]">
                              {acc.invoices.slice(0, 2).map((inv) => (
                                <div
                                  key={inv.id}
                                  className="inline-flex items-center rounded-md border border-slate-200/90 overflow-hidden shadow-2xs"
                                >
                                  {/* 1-Click Copy Badge */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      copyToClipboard(inv.invoiceDocumentID, inv.invoiceDocumentID);
                                    }}
                                    className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 cursor-pointer transition-all active:scale-95"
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
                                    className={`inline-flex items-center justify-center px-1.5 py-0.5 border-l cursor-pointer transition-all active:scale-95 ${
                                      inv.isTaggedByCurrentUser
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
                              <span>Due {acc.oldestDueDate}</span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic font-mono">No invoice ID</span>
                        )}
                      </td>

                      {/* Aging Badge */}
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getAgingBadgeClass(
                            acc.agingBucket
                          )}`}
                        >
                          {acc.maxDaysOverdue}d overdue
                        </span>
                      </td>

                      {/* Assigned Collector / Inline Reassignment */}
                      <td className="py-3.5 px-4">
                        {canDistribute ? (
                          <Select
                            value={acc.assignedTo?.uid || 'none'}
                            onValueChange={(val) => handleInlineReassign(acc.companyId, val)}
                          >
                            <SelectTrigger className="h-7 text-xs bg-white border-slate-200 w-34 shadow-2xs">
                              <SelectValue placeholder="Unassigned" />
                            </SelectTrigger>
                            <SelectContent className="bg-white">
                              <SelectItem value="none" className="text-xs text-amber-800">
                                Unassigned
                              </SelectItem>
                              {teamMembers.map((m) => (
                                <SelectItem key={m.uid} value={m.uid} className="text-xs">
                                  {m.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : acc.assignedTo ? (
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                            <span className="font-semibold text-slate-800">
                              {acc.assignedTo.name}
                            </span>
                          </div>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-amber-800 border-amber-200 bg-amber-50">
                            Unassigned
                          </Badge>
                        )}
                      </td>

                      {/* Follow-up / Promise */}
                      <td className="py-3.5 px-4">
                        {acc.promiseToPayDate ? (
                          <div className="text-emerald-800">
                            <div className="font-bold flex items-center gap-1 text-xs">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              Pay: {acc.promiseToPayDate}
                            </div>
                            <div className="text-[10px] text-emerald-600 font-mono font-bold">
                              ${(acc.promisedAmount ?? acc.totalOverdueBalance).toFixed(2)}
                            </div>
                          </div>
                        ) : acc.nextCallbackDate ? (
                          <div className="text-sky-900">
                            <div className="font-bold flex items-center gap-1 text-xs">
                              <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                              Call: {acc.nextCallbackDate}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">No schedule set</span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 text-center">
                        {getStatusBadge(acc.debtStatus)}
                      </td>

                      {/* Action */}
                      <td className="py-3.5 px-4 text-right">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => openActionDrawer(acc)}
                          className="bg-slate-900 hover:bg-[#095c7b] text-white text-xs h-7.5 px-3 font-bold shadow-xs gap-1.5 active:scale-95 transition-all"
                        >
                          <PhoneCall className="w-3 h-3" />
                          Work Account
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer info bar */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <div>
            Showing <strong>{processedAccounts.length}</strong> of <strong>{visibleAccounts.length}</strong> delinquent accounts
          </div>
          <div className="text-slate-400 flex items-center gap-2">
            <span>MailPlus Debt Engine</span>
            <span>•</span>
            <span>{canDistribute ? 'Manager View (All Accounts)' : 'Collector View (My Assigned Invoices)'}</span>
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
    </div>
  );
}
