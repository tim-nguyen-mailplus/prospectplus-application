'use client';
import { authFetch } from '@/lib/auth-fetch';

import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { useToast } from '@/hooks/use-toast';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { useAuth } from '@/hooks/use-auth';
import { canManageAccountsEnquiryTypes } from '@/lib/lead-permissions';
import {
  AccountsEnquiry,
  AccountsEnquiryTypeConfig,
} from '@/lib/accounts-enquiry-types';
import {
  ENQUIRY_TYPE_LABELS,
  FINAL_CLOSED_STATUSES,
  formatMultiCustomerLabel,
  formatOwnerWithUserName,
  getCustomerFollowUpDueInfo,
  getEnquiryNoActionStatus,
  getEnquiryOwnerUserName,
  getEnquiryTypeLabel,
  getEnquiryTypes,
  getStatusMetadata,
  isDualTeamEnquiry,
  isNotActionedEnquiry,
  isWaitingOnCustomer,
  isWaitingOnFranchisee,
  STATUS_METADATA_MAP,
} from '@/lib/accounts-enquiry-helper';
import { LogEnquiryDialog } from './log-enquiry-dialog';
import { ManageEnquiryTypesDialog } from './manage-enquiry-types-dialog';
import { EnquiryDetailPanel } from './enquiry-detail-drawer';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  CircleDot,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  Network,
  Paperclip,
  Percent,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';

export function AccountsEnquiriesDashboard() {
  const { toast } = useToast();
  const { userProfile, isSuperAdmin } = useAuth();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Accounts Enquiries');
  const [enquiries, setEnquiries] = useState<AccountsEnquiry[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState('');
  const [franchiseeFilter, setFranchiseeFilter] = useState('all');
  const [enquiryTypeFilter, setEnquiryTypeFilter] = useState<string[]>([]);
  const [typeConfigs, setTypeConfigs] = useState<AccountsEnquiryTypeConfig[]>([]);
  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [statusQuickFilter, setStatusQuickFilter] = useState<
    'all' | 'not_actioned' | 'no_action_3d' | 'waiting_customer' | 'waiting_franchisee' | 'with_cs'
  >('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [colorFilter, setColorFilter] = useState('all');
  const [queueScope, setQueueScope] = useState<
    'finance_action' | 'follow_up_due' | 'with_cs' | 'with_am' | 'franchisee_followup' | 'closed' | 'all'
  >('finance_action');
  const [sortField, setSortField] = useState<
    'companyName' | 'franchisee' | 'enquiryType' | 'monthlySpend' | 'owner' | 'status' | 'createdAt'
  >('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleSort = (
    field:
      | 'companyName'
      | 'franchisee'
      | 'enquiryType'
      | 'monthlySpend'
      | 'owner'
      | 'status'
      | 'createdAt'
  ) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'createdAt' || field === 'monthlySpend' ? 'desc' : 'asc');
    }
  };

  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [selectedEnquiry, setSelectedEnquiry] = useState<AccountsEnquiry | null>(null);
  const [openInEditMode, setOpenInEditMode] = useState(false);

  const loadEnquiries = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/accounts-enquiries');
      const data = await res.json();
      if (data.success) {
        setEnquiries(data.enquiries || []);
      }
    } catch {
      toast({
        title: 'Error',
        description: 'Failed to load accounts enquiries',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEnquiries();
    authFetch('/api/accounts-enquiries/types')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.types)) {
          setTypeConfigs(d.types);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (loading || enquiries.length === 0 || selectedEnquiry) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('enquiryId');
    if (targetId) {
      const match = enquiries.find((e) => e.id === targetId);
      if (match) {
        setSelectedEnquiry(match);
      }
    }
  }, [loading, enquiries, selectedEnquiry]);

  const franchiseeOptions = useMemo(() => {
    const set = new Set<string>();
    enquiries.forEach((e) => {
      if (e.franchisee) set.add(e.franchisee);
    });
    const sorted = Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((f) => ({ value: f, label: f })),
    ];
  }, [enquiries]);

  const statusOptions = useMemo(
    () => [
      { value: 'all', label: 'All Statuses' },
      ...Object.entries(STATUS_METADATA_MAP).map(([value, meta]) => ({
        value,
        label: meta.label,
      })),
    ],
    []
  );

  const ownerOptions = useMemo(
    () => [
      { value: 'all', label: 'All Owners' },
      { value: 'CS + Finance', label: 'CS + Finance (Shared)' },
      { value: 'Accounts', label: 'Accounts' },
      { value: 'Sarah', label: 'Sarah / CS' },
      { value: 'Franchisee', label: 'Franchisee' },
    ],
    []
  );

  const typeLabelMap = useMemo(() => {
    const map: Record<string, string> = { ...ENQUIRY_TYPE_LABELS };
    for (const t of typeConfigs) {
      map[t.key] = t.label;
    }
    return map;
  }, [typeConfigs]);

  const enquiryTypeOptions = useMemo(() => {
    if (typeConfigs.length > 0) {
      return typeConfigs.map((t) => ({ value: t.key, label: t.label }));
    }
    return Object.entries(ENQUIRY_TYPE_LABELS).map(([value, label]) => ({
      value,
      label,
    }));
  }, [typeConfigs]);

  const colorOptions = useMemo(
    () => [
      { value: 'all', label: 'All Outcomes' },
      { value: 'green', label: 'Saved (Current / Same Rate)' },
      { value: 'offer_applied', label: 'Saved (Lower Rate)' },
      { value: 'service_change', label: 'Service Change' },
      { value: 'closed_credit_issued', label: 'Closed (Credit Issued)' },
      { value: 'closed_no_change', label: 'Closed (No Change)' },
      { value: 'cancelled', label: 'Cancelled' },
    ],
    []
  );

  const scopeCounts = useMemo(() => {
    const isFinanceOpen = (e: AccountsEnquiry) =>
      ['logged_not_actioned', 'logged_explaining', 'offer_sent'].includes(e.status) ||
      Boolean(
        e.financeFranchiseeTrack?.enabled && e.financeFranchiseeTrack.status !== 'resolved'
      );
    const isCsOpen = (e: AccountsEnquiry) =>
      ['sarah_cancellation_risk', 'sarah_followup'].includes(e.status) ||
      Boolean(e.csTrack?.enabled && e.csTrack.status !== 'resolved');
    const isAmOpen = (e: AccountsEnquiry) =>
      e.status === 'am_followup' ||
      Boolean(e.amTrack?.enabled && e.amTrack.status !== 'resolved');
    const isFranchiseeOpen = (e: AccountsEnquiry) =>
      e.status === 'franchisee_followup' ||
      Boolean(
        e.financeFranchiseeTrack?.enabled && e.financeFranchiseeTrack.status !== 'resolved'
      );

    const financeAction = enquiries.filter(isFinanceOpen).length;
    const followUpDue = enquiries.filter((e) => getCustomerFollowUpDueInfo(e).isDue).length;
    const withCs = enquiries.filter(isCsOpen).length;
    const withAm = enquiries.filter(isAmOpen).length;
    const franchiseeFollowup = enquiries.filter(isFranchiseeOpen).length;
    const closed = enquiries.filter(
      (e) => FINAL_CLOSED_STATUSES.includes(e.status) && !e.isParallelOwnership
    ).length;
    return {
      financeAction,
      followUpDue,
      withCs,
      withAm,
      franchiseeFollowup,
      closed,
      all: enquiries.length,
    };
  }, [enquiries]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enquiries.filter((item) => {
      if (queueScope === 'finance_action') {
        const finOpen =
          ['logged_not_actioned', 'logged_explaining', 'offer_sent'].includes(item.status) ||
          Boolean(
            item.financeFranchiseeTrack?.enabled &&
              item.financeFranchiseeTrack.status !== 'resolved'
          );
        if (!finOpen) return false;
      } else if (queueScope === 'follow_up_due') {
        if (!getCustomerFollowUpDueInfo(item).isDue) return false;
      } else if (queueScope === 'with_cs') {
        const csOpen =
          ['sarah_cancellation_risk', 'sarah_followup'].includes(item.status) ||
          Boolean(item.csTrack?.enabled && item.csTrack.status !== 'resolved');
        if (!csOpen) return false;
      } else if (queueScope === 'with_am') {
        const amOpen =
          item.status === 'am_followup' ||
          Boolean(item.amTrack?.enabled && item.amTrack.status !== 'resolved');
        if (!amOpen) return false;
      } else if (queueScope === 'franchisee_followup') {
        const franOpen =
          item.status === 'franchisee_followup' ||
          Boolean(
            item.financeFranchiseeTrack?.enabled &&
              item.financeFranchiseeTrack.status !== 'resolved'
          );
        if (!franOpen) return false;
      } else if (queueScope === 'closed') {
        if (
          item.isParallelOwnership ||
          !FINAL_CLOSED_STATUSES.includes(item.status)
        ) {
          return false;
        }
      }
      if (franchiseeFilter !== 'all' && item.franchisee !== franchiseeFilter) return false;
      if (enquiryTypeFilter.length > 0) {
        const itemTypes = getEnquiryTypes(item);
        if (!enquiryTypeFilter.some((t) => itemTypes.includes(t))) return false;
      }
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (statusQuickFilter !== 'all') {
        if (statusQuickFilter === 'not_actioned') {
          if (!isNotActionedEnquiry(item)) return false;
        } else if (statusQuickFilter === 'no_action_3d') {
          if (!getEnquiryNoActionStatus(item).noAction3PlusWorkingDays) return false;
        } else if (statusQuickFilter === 'waiting_customer') {
          if (!isWaitingOnCustomer(item)) return false;
        } else if (statusQuickFilter === 'waiting_franchisee') {
          if (!isWaitingOnFranchisee(item)) return false;
        } else if (statusQuickFilter === 'with_cs') {
          const withCs =
            ['sarah_followup', 'sarah_cancellation_risk'].includes(item.status) ||
            Boolean(item.csTrack?.enabled && item.csTrack.status !== 'resolved');
          if (!withCs) return false;
        }
      }
      if (ownerFilter !== 'all') {
        if (ownerFilter === 'CS + Finance') {
          if (!isDualTeamEnquiry(item)) return false;
        } else if (ownerFilter === 'Sarah') {
          const hasCs =
            item.owner === 'Sarah' ||
            Boolean(item.csTrack?.enabled && item.csTrack.status !== 'resolved');
          if (!hasCs) return false;
        } else if (ownerFilter === 'Accounts') {
          const hasFinance =
            item.owner === 'Accounts' ||
            Boolean(
              item.financeFranchiseeTrack?.enabled &&
                item.financeFranchiseeTrack.status !== 'resolved'
            );
          if (!hasFinance) return false;
        } else if (ownerFilter === 'Franchisee') {
          const hasFranchisee =
            item.owner === 'Franchisee' || isWaitingOnFranchisee(item);
          if (!hasFranchisee) return false;
        } else if (item.owner !== ownerFilter) {
          return false;
        }
      }
      if (colorFilter !== 'all') {
        if (colorFilter === 'green') {
          if (!['resolved_full_rate', 'saved'].includes(item.status)) return false;
        } else if (colorFilter === 'offer_applied') {
          if (item.status !== 'offer_applied') return false;
        } else if (colorFilter === 'service_change') {
          if (!['saved_service_change', 'service_change_completed'].includes(item.status)) {
            return false;
          }
        } else if (colorFilter === 'closed_credit_issued') {
          if (item.status !== 'closed_credit_issued') return false;
        } else if (colorFilter === 'closed_no_change') {
          if (item.status !== 'closed_no_change') return false;
        } else if (colorFilter === 'cancelled') {
          if (item.status !== 'cancelled') return false;
        } else if (item.colorCode !== colorFilter) {
          return false;
        }
      }
      if (q) {
        const hay = `${item.companyName} ${item.franchisee} ${item.netsuiteId || ''} ${item.summary} ${item.contactName} ${item.currentHandler || ''} ${item.loggedBy || ''} ${item.ppPic || ''} ${item.assignedCsUserName || ''} ${item.closedBy || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      switch (sortField) {
        case 'companyName':
          return a.companyName.localeCompare(b.companyName) * dir;
        case 'franchisee':
          return (a.franchisee || '').localeCompare(b.franchisee || '') * dir;
        case 'enquiryType':
          return (
            getEnquiryTypeLabel(a.enquiryType, typeLabelMap).localeCompare(
              getEnquiryTypeLabel(b.enquiryType, typeLabelMap)
            ) * dir
          );
        case 'monthlySpend':
          return (Number(a.monthlySpend || 0) - Number(b.monthlySpend || 0)) * dir;
        case 'owner': {
          const ownerCmp = (a.owner || '').localeCompare(b.owner || '');
          if (ownerCmp !== 0) return ownerCmp * dir;
          return (
            (getEnquiryOwnerUserName(a) || '').localeCompare(
              getEnquiryOwnerUserName(b) || ''
            ) * dir
          );
        }
        case 'status':
          return getStatusMetadata(a.status).label.localeCompare(getStatusMetadata(b.status).label) * dir;
        case 'createdAt':
        default:
          return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
      }
    });
  }, [enquiries, queueScope, searchTerm, franchiseeFilter, enquiryTypeFilter, statusFilter, statusQuickFilter, ownerFilter, colorFilter, sortField, sortDir, typeLabelMap]);

  const noAction3DaysCount = useMemo(
    () => enquiries.filter((item) => getEnquiryNoActionStatus(item).noAction3PlusWorkingDays).length,
    [enquiries]
  );

  const kpis = useMemo(() => {
    const openAccounts = enquiries.filter(
      (e) => e.owner === 'Accounts' && (e.colorCode === 'amber' || e.colorCode === 'slate')
    ).length;
    const sameRateResolved = enquiries.filter((e) => e.colorCode === 'green').length;
    const lowerRateResolved = enquiries.filter((e) => e.colorCode === 'teal').length;
    const greenResolved = sameRateResolved + lowerRateResolved;
    const csFollowUp = enquiries.filter((e) => e.status === 'sarah_followup').length;
    const franchiseeFollowUp = enquiries.filter((e) =>
      isWaitingOnFranchisee(e)
    ).length;
    const franchiseeChasedCount = enquiries.filter(
      (e) => isWaitingOnFranchisee(e) && (e.franchiseeChaseCount || 0) > 0
    ).length;
    const redRiskItems = enquiries.filter((e) => e.colorCode === 'red');
    const redRiskMrr = redRiskItems.reduce(
      (sum, e) => sum + Number(e.monthlySpend || 0),
      0
    );
    return {
      openAccounts,
      sameRateResolved,
      lowerRateResolved,
      greenResolved,
      csFollowUp,
      franchiseeFollowUp,
      franchiseeChasedCount,
      redRiskCount: redRiskItems.length,
      redRiskMrr,
    };
  }, [enquiries]);

  const handleUpdated = (updated: AccountsEnquiry) => {
    setEnquiries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    setSelectedEnquiry(updated);
  };

  const canManageTypes = useMemo(
    () => canManageAccountsEnquiryTypes(userProfile, isSuperAdmin),
    [userProfile, isSuperAdmin]
  );
  const canExport = canManageTypes;

  const handleExportCsv = () => {
    const grant = exportAccess.getApprovedGrant('Accounts Enquiries CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Accounts Enquiries CSV', `Queue: ${queueScope}`);
      return;
    }
    const rows = [
      [
        'Company',
        'Franchisee',
        'NetSuite ID',
        'Channel',
        'Enquiry Type',
        'Monthly Spend ($)',
        'Current Rate (%)',
        'Offered Rate (%)',
        'Owner',
        'Status',
        'Colour',
        'Current Handler',
        'Closed By',
        'Summary',
        'Logged At',
        'Closed At',
      ],
      ...filtered.map((item) => {
        const meta = getStatusMetadata(
          item.status,
          item.sarahFollowUpAttempts?.length || 0
        );
        return [
          item.companyName,
          item.franchisee,
          item.netsuiteId || '',
          item.channel,
          ENQUIRY_TYPE_LABELS[item.enquiryType],
          Number(item.monthlySpend || 0).toFixed(2),
          String(item.currentFuelSurchargeRate ?? ''),
          String(item.offeredFuelSurchargeRate ?? ''),
          meta.owner,
          meta.label,
          meta.colorCode,
          item.currentHandler || item.loggedBy || '',
          item.closedBy || '',
          item.summary || '',
          item.createdAt,
          item.closedAt || item.resolvedAt || '',
        ];
      }),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `accounts-enquiries-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedIndex = useMemo(() => {
    if (!selectedEnquiry) return -1;
    return filtered.findIndex((item) => item.id === selectedEnquiry.id);
  }, [filtered, selectedEnquiry]);

  const handleSelectPrev = () => {
    if (selectedIndex > 0) {
      setSelectedEnquiry(filtered[selectedIndex - 1]);
    }
  };

  const handleSelectNext = () => {
    if (selectedIndex >= 0 && selectedIndex < filtered.length - 1) {
      setSelectedEnquiry(filtered[selectedIndex + 1]);
    }
  };

  const renderStatusBadge = (
    item: AccountsEnquiry,
    compact = false
  ) => {
    const meta = getStatusMetadata(
      item.status,
      item.sarahFollowUpAttempts?.length || 0
    );
    const Icon =
      meta.colorCode === 'red'
        ? ShieldAlert
        : meta.colorCode === 'amber'
          ? Clock
          : meta.colorCode === 'slate'
            ? CircleDot
            : meta.colorCode === 'teal'
              ? Percent
              : CheckCircle2;
    const labelText =
      item.status === 'offer_applied' && item.offeredFuelSurchargeRate !== undefined
        ? `Saved (${item.offeredFuelSurchargeRate}%)`
        : meta.label;
    return (
      <Badge
        className={`${meta.badgeClass} inline-flex items-center gap-1 shrink-0 font-medium ${
          compact ? 'text-[11px] px-2 py-0.5' : ''
        }`}
      >
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{labelText}</span>
      </Badge>
    );
  };

  const renderDualTrackPills = (item: AccountsEnquiry, compact = false) => {
    const hasAm = Boolean(item.amTrack?.enabled || item.status === 'am_followup');
    if (!isDualTeamEnquiry(item) && !hasAm) return null;
    const csStatus = item.csTrack?.status || 'pending';
    const csLabel =
      csStatus === 'resolved'
        ? 'CS: Done'
        : csStatus === 'in_progress'
          ? 'CS: In Progress'
          : 'CS: Pending';
    const csCls =
      csStatus === 'resolved'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : csStatus === 'in_progress'
          ? 'bg-amber-50 text-amber-800 border-amber-200'
          : 'bg-rose-50 text-rose-800 border-rose-200';

    const amStatus = item.amTrack?.status || 'pending';
    const amLabel =
      amStatus === 'resolved'
        ? `AM: Done`
        : amStatus === 'in_progress'
          ? `AM: In Progress`
          : `AM: ${item.amTrack?.assignedToName || item.accountManager || 'Pending'}`;
    const amCls =
      amStatus === 'resolved'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : 'bg-amber-100 text-amber-900 border-amber-300';

    const finStatus = item.financeFranchiseeTrack?.status || 'pending_chase';
    const finLabel =
      finStatus === 'resolved'
        ? 'Finance: Done'
        : finStatus === 'chasing_franchisee'
          ? 'Finance: Chasing Franchisee'
          : finStatus === 'awaiting_adjustment'
            ? 'Finance: Awaiting Adjustment'
            : 'Finance: Needs Chase';
    const finCls =
      finStatus === 'resolved'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : finStatus === 'chasing_franchisee'
          ? 'bg-orange-50 text-orange-800 border-orange-200'
          : finStatus === 'awaiting_adjustment'
            ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
            : 'bg-amber-50 text-amber-800 border-amber-200';

    return (
      <div className={`flex flex-wrap items-center gap-1 ${compact ? 'mt-1' : ''}`}>
        {item.csTrack?.enabled && (
          <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium border ${csCls}`}>
            {csLabel}
          </span>
        )}
        {hasAm && (
          <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium border ${amCls}`}>
            {amLabel}
          </span>
        )}
        {item.financeFranchiseeTrack?.enabled && (
          <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium border ${finCls}`}>
            {finLabel}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 md:p-6 space-y-5">
      {/* Header */}
      <PageHeader
        title="Accounts Enquiries"
        description="Track customer invoice questions, franchisee follow-ups, and Customer Success handoffs in one place."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleExportCsv} className="bg-white">
              <Download className="h-4 w-4 mr-1.5" />
              {exportAccess.canExport || exportAccess.getApprovedGrant('Accounts Enquiries CSV')
                ? 'Export CSV'
                : 'Request Export'}
            </Button>
            {canManageTypes && (
              <Button variant="outline" size="sm" onClick={() => setManageTypesOpen(true)} className="bg-white">
                Manage Enquiry Types
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={loadEnquiries} disabled={loading} className="bg-white">
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setLogDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-1.5" />
              Log Enquiry
            </Button>
          </>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="bg-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-500" />
              Open (Accounts)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{kpis.openAccounts}</div>
            <p className="text-xs text-slate-500">Explaining or awaiting &ldquo;Yes&rdquo;</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-emerald-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-emerald-700 uppercase flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Resolved (Rate Outcomes)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700 tabular-nums">
              {kpis.greenResolved}
            </div>
            <p className="text-xs text-slate-600 tabular-nums">
              <span className="font-medium text-emerald-700">
                {kpis.sameRateResolved} current rate
              </span>{' '}
              &bull;{' '}
              <span className="font-medium text-cyan-700">
                {kpis.lowerRateResolved} lower rate
              </span>
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-amber-400">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-amber-700 uppercase">
              Sarah / CS Follow-up
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">
              {kpis.csFollowUp}
            </div>
            <p className="text-xs text-slate-500">3 CS contact attempts</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-amber-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-amber-800 uppercase">
              Franchisee Follow-up
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-800">
              {kpis.franchiseeFollowUp}
            </div>
            <p className="text-xs text-slate-500">
              {kpis.franchiseeChasedCount} chased • next-service ask
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-rose-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-rose-700 uppercase flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
              Cancellation Risk (Red)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-700">{kpis.redRiskCount}</div>
            <p className="text-xs text-slate-500">
              ${kpis.redRiskMrr.toFixed(2)}/mo at risk
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Enquiries Log */}
      <div className="space-y-4">
          {/* Finance-First Queue Scope Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border p-2 shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Finance Queue Views">
              {[
                { id: 'finance_action' as const, label: 'Needs Finance Action', count: scopeCounts.financeAction },
                { id: 'follow_up_due' as const, label: 'Follow-up Due (3+ wd)', count: scopeCounts.followUpDue },
                { id: 'with_cs' as const, label: 'CS Follow-up (Sarah)', count: scopeCounts.withCs },
                { id: 'with_am' as const, label: 'AM Escalated', count: scopeCounts.withAm },
                { id: 'franchisee_followup' as const, label: 'Franchisee Follow-up', count: scopeCounts.franchiseeFollowup },
                { id: 'closed' as const, label: 'Closed / Resolved', count: scopeCounts.closed },
                { id: 'all' as const, label: 'All Enquiries', count: scopeCounts.all },
              ].map((tab) => {
                const active = queueScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setQueueScope(tab.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                      active
                        ? 'bg-[#095c7b] text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-slate-500 px-2">
              CS-only escalations leave Finance&rsquo;s queue; shared CS + Finance enquiries stay active in both.
            </span>
          </div>

          {noAction3DaysCount > 0 && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-950 shadow-xs"
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                <div className="text-xs sm:text-sm">
                  <span className="font-semibold text-rose-900">
                    {noAction3DaysCount} {noAction3DaysCount === 1 ? 'enquiry has' : 'enquiries have'} had no action for 3+ working days
                  </span>
                  <span className="text-rose-800 ml-1.5">
                    — no first reply or CS contact has been recorded yet.
                  </span>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant={statusQuickFilter === 'no_action_3d' ? 'outline' : 'destructive'}
                onClick={() => {
                  if (statusQuickFilter === 'no_action_3d') {
                    setStatusQuickFilter('all');
                  } else {
                    setQueueScope('all');
                    setStatusQuickFilter('no_action_3d');
                  }
                }}
                className="cursor-pointer shrink-0 text-xs"
              >
                {statusQuickFilter === 'no_action_3d'
                  ? 'Clear 3+ Day Filter'
                  : `View ${noAction3DaysCount} Unactioned`}
              </Button>
            </div>
          )}

          {/* Filter Bar */}
          <Card className="bg-white">
            <CardContent className="p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search customer, NS ID, notes..."
                    aria-label="Search enquiries"
                    className="pl-9"
                  />
                </div>
                <SearchableSelect
                  value={franchiseeFilter}
                  onValueChange={setFranchiseeFilter}
                  options={franchiseeOptions}
                  placeholder="Franchisee"
                />
                <MultiSelectCombobox
                  selected={enquiryTypeFilter}
                  onSelectedChange={setEnquiryTypeFilter}
                  options={enquiryTypeOptions}
                  placeholder="All Enquiry Types"
                  searchPlaceholder="Search enquiry types..."
                  sortAlphabetically={false}
                />
                <SearchableSelect
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={statusOptions}
                  placeholder="Status"
                />
                <SearchableSelect
                  value={ownerFilter}
                  onValueChange={setOwnerFilter}
                  options={ownerOptions}
                  placeholder="Owner"
                />
                <SearchableSelect
                  value={colorFilter}
                  onValueChange={setColorFilter}
                  options={colorOptions}
                  placeholder="Outcome"
                />
              </div>

              {/* Status Quick Filter */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                <span className="text-[11px] font-medium text-slate-600 mr-1">
                  Statuses:
                </span>
                {[
                  { code: 'all' as const, label: 'All', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
                  { code: 'not_actioned' as const, label: 'Not Actioned', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
                  { code: 'no_action_3d' as const, label: 'No Action (3+ wd)', cls: 'bg-rose-600 text-white border-rose-700' },
                  { code: 'waiting_customer' as const, label: 'Waiting on Customer', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
                  { code: 'waiting_franchisee' as const, label: 'Waiting on Franchisee', cls: 'bg-orange-100 text-orange-900 border-orange-300' },
                  { code: 'with_cs' as const, label: 'With CS / Escalated', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
                ].map((pill) => {
                  const active = statusQuickFilter === pill.code;
                  return (
                    <button
                      key={pill.code}
                      type="button"
                      onClick={() => setStatusQuickFilter(pill.code)}
                      aria-pressed={active}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        pill.cls
                      } ${active ? 'ring-2 ring-[#095c7b] ring-offset-1 font-semibold' : 'opacity-80 hover:opacity-100'}`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>

              {/* Final Outcome Quick Filter */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-100">
                <span className="text-[11px] font-medium text-slate-600 mr-1">
                  Outcomes:
                </span>
                {[
                  { code: 'all', label: 'All', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
                  { code: 'green', label: 'Saved (Current / Same Rate)', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
                  { code: 'offer_applied', label: 'Saved (Lower Rate)', cls: 'bg-cyan-100 text-cyan-900 border-cyan-300' },
                  { code: 'service_change', label: 'Service Change', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
                  { code: 'closed_credit_issued', label: 'Credit Issued', cls: 'bg-teal-100 text-teal-900 border-teal-300' },
                  { code: 'closed_no_change', label: 'No Change', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
                  { code: 'cancelled', label: 'Cancelled', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
                ].map((pill) => {
                  const active = colorFilter === pill.code;
                  return (
                    <button
                      key={pill.code}
                      type="button"
                      onClick={() => setColorFilter(pill.code)}
                      aria-pressed={active}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        pill.cls
                      } ${active ? 'ring-2 ring-[#095c7b] ring-offset-1 font-semibold' : 'opacity-80 hover:opacity-100'}`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Enquiries Table OR Master-Detail Split Workspace */}
          {selectedEnquiry ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left: Compact Queue */}
              <Card className="hidden lg:block lg:col-span-5 bg-white overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50/70">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-700 tabular-nums">
                    Enquiries Queue ({filtered.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedEnquiry(null)}
                    className="text-xs font-medium text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                  >
                    Expand full table
                  </button>
                </div>
                {filtered.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500">
                    No enquiries match the current filters.
                  </div>
                ) : (
                  <div className="max-h-[calc(100vh-220px)] overflow-y-auto divide-y divide-slate-200">
                    {filtered.map((item) => {
                      const meta = getStatusMetadata(
                        item.status,
                        item.sarahFollowUpAttempts?.length || 0
                      );
                      const isActive = item.id === selectedEnquiry.id;
                      const ownerUserName = getEnquiryOwnerUserName(item);
                      const ownerLabel = isDualTeamEnquiry(item)
                        ? `CS (${item.csTrack?.assignedToName || item.assignedCsUserName || 'Sarah'}) + Finance`
                        : formatOwnerWithUserName(meta.owner, ownerUserName);
                      const followUpInfo = getCustomerFollowUpDueInfo(item);
                      const noActionStatus = getEnquiryNoActionStatus(item);
                      const invStatus = item.invoiceStatus || (item.dateInvoicePaid ? 'Paid in Full' : undefined);
                      const compactRowHighlight = noActionStatus.noAction3PlusWorkingDays
                        ? 'border-l-4 border-l-rose-600 bg-rose-100/70 hover:bg-rose-100'
                        : noActionStatus.awaitingReplyUrgent
                        ? 'bg-rose-50/40 hover:bg-rose-50/70'
                        : `${meta.rowClass} hover:bg-slate-100/70`;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedEnquiry(item)}
                          aria-current={isActive ? 'true' : undefined}
                          className={`w-full text-left px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b] ${
                            isActive
                              ? `${compactRowHighlight} ring-2 ring-inset ring-[#095c7b]`
                              : compactRowHighlight
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-sm text-slate-900 truncate">
                              {item.companyName}
                            </span>
                            {renderStatusBadge(item, true)}
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-600">
                            <span className="truncate">{item.franchisee}</span>
                            <span className="font-semibold text-slate-800 tabular-nums shrink-0">
                              ${Number(item.monthlySpend || 0).toFixed(0)}/mo
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              {item.channel === 'phone' ? (
                                <Phone className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Mail className="h-3 w-3" aria-hidden="true" />
                              )}
                              {ENQUIRY_TYPE_LABELS[item.enquiryType]} &bull;{' '}
                              <span
                                className={
                                  meta.colorCode === 'red'
                                    ? 'font-semibold text-rose-800'
                                    : ''
                                }
                              >
                                {ownerLabel}
                              </span>
                            </span>
                            <span className="tabular-nums shrink-0">
                              {new Date(item.createdAt).toLocaleDateString('en-AU')}
                            </span>
                          </div>
                          {(noActionStatus.awaitingReplyUrgent || followUpInfo.isDue || invStatus) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {noActionStatus.noAction3PlusWorkingDays ? (
                                <span
                                  title={`No action or reply recorded in ${noActionStatus.workingDaysWaiting} working days (flagged critical after 3+ working days)`}
                                  className="inline-flex items-center gap-1 rounded border border-rose-700 bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                                >
                                  <AlertTriangle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                  No action · {noActionStatus.workingDaysWaiting}wd
                                </span>
                              ) : noActionStatus.awaitingReplyUrgent ? (
                                <span
                                  title="No reply or CS contact recorded yet (flagged red after 24 hours or 1+ working day)"
                                  className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-rose-600" aria-hidden="true" />
                                  Needs reply
                                </span>
                              ) : null}
                              {followUpInfo.isDue && (
                                <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                  Follow-up due · {followUpInfo.workingDaysSinceLastContact}wd
                                </span>
                              )}
                              {invStatus && (
                                <span
                                  className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                    invStatus.toLowerCase().includes('paid')
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : invStatus.toLowerCase().includes('overdue')
                                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                                      : 'border-slate-200 bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  {item.invoiceNumber ? `${item.invoiceNumber} · ` : 'Inv: '}
                                  {invStatus}
                                </span>
                              )}
                            </div>
                          )}
                          {renderDualTrackPills(item, true)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* Right: Inline Detail & Action Workspace */}
              <div className="lg:col-span-7">
                <EnquiryDetailPanel
                  enquiry={selectedEnquiry}
                  defaultEditMode={openInEditMode}
                  onUpdated={handleUpdated}
                  onDeleted={(deletedId) => {
                    setEnquiries((prev) => prev.filter((item) => item.id !== deletedId));
                    setSelectedEnquiry((prev) => (prev?.id === deletedId ? null : prev));
                    setOpenInEditMode(false);
                  }}
                  onClose={() => {
                    setSelectedEnquiry(null);
                    setOpenInEditMode(false);
                  }}
                  onPrev={handleSelectPrev}
                  onNext={handleSelectNext}
                  hasPrev={selectedIndex > 0}
                  hasNext={selectedIndex >= 0 && selectedIndex < filtered.length - 1}
                  positionLabel={
                    selectedIndex >= 0
                      ? `${selectedIndex + 1} of ${filtered.length}`
                      : undefined
                  }
                />
              </div>
            </div>
          ) : (
            <Card className="bg-white overflow-hidden">
              <CardContent className="p-0">
                {loading ? (
                  <div className="py-16 flex justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="py-16 text-center text-sm text-slate-500">
                    No enquiries match the current filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                        <tr>
                          {(
                            [
                              { key: 'companyName', label: 'Customer' },
                              { key: 'franchisee', label: 'Franchisee' },
                              { key: 'enquiryType', label: 'Channel / Type' },
                              { key: 'monthlySpend', label: 'Monthly Spend' },
                              { key: 'owner', label: 'Owner' },
                              { key: 'status', label: 'Status (Colour)' },
                              { key: 'createdAt', label: 'Logged' },
                            ] as const
                          ).map((col) => {
                            const active = sortField === col.key;
                            const Icon = active ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
                            return (
                              <th key={col.key} className="px-4 py-3 text-left">
                                <button
                                  type="button"
                                  onClick={() => toggleSort(col.key)}
                                  className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                                >
                                  <span>{col.label}</span>
                                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#095c7b]' : 'text-slate-400'}`} aria-hidden="true" />
                                </button>
                              </th>
                            );
                          })}
                          <th className="px-4 py-3 text-left">Invoice Status</th>
                          <th className="px-4 py-3 text-left">Proof</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {filtered.map((item) => {
                          const meta = getStatusMetadata(
                            item.status,
                            item.sarahFollowUpAttempts?.length || 0
                          );
                          const noActionStatus = getEnquiryNoActionStatus(item);
                          const desktopRowClass = noActionStatus.noAction3PlusWorkingDays
                            ? 'bg-rose-100/70 hover:bg-rose-100'
                            : noActionStatus.awaitingReplyUrgent
                            ? 'bg-rose-50/40 hover:bg-rose-50/70'
                            : `${meta.rowClass} hover:bg-slate-100/70`;
                          return (
                            <tr
                              key={item.id}
                              tabIndex={0}
                              onClick={() => setSelectedEnquiry(item)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedEnquiry(item);
                                }
                              }}
                              className={`cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b] transition-colors ${desktopRowClass}`}
                            >
                              <td
                                className={`px-4 py-3 ${
                                  noActionStatus.noAction3PlusWorkingDays ? 'border-l-4 border-l-rose-600' : ''
                                }`}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900">
                                    {item.companyName}
                                  </span>
                                  {item.isMultiCustomer && (
                                    <Badge
                                      title={formatMultiCustomerLabel(item)}
                                      className="bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-50 text-[10px] font-medium gap-1 px-1.5 py-0"
                                    >
                                      <Network className="h-2.5 w-2.5" aria-hidden="true" />
                                      Multi-Customer
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 truncate max-w-[220px]">
                                  {item.summary}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-slate-700">{item.franchisee}</td>
                              <td className="px-4 py-3">
                                <div className="flex flex-wrap items-center gap-1 text-xs font-medium text-slate-700">
                                  {item.channel === 'phone' ? (
                                    <Phone className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                  ) : (
                                    <Mail className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                  )}
                                  {getEnquiryTypes(item)
                                    .slice(0, 2)
                                    .map((t) => (
                                      <Badge
                                        key={t}
                                        variant="outline"
                                        className="text-[11px] font-normal bg-white"
                                      >
                                        {getEnquiryTypeLabel(t, typeLabelMap)}
                                      </Badge>
                                    ))}
                                  {getEnquiryTypes(item).length > 2 && (
                                    <Badge variant="outline" className="text-[10px] bg-slate-100">
                                      +{getEnquiryTypes(item).length - 2}
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <span className="font-medium tabular-nums">
                                  ${Number(item.monthlySpend || 0).toFixed(0)}/mo
                                </span>
                                {item.isHighValue500Plus && (
                                  <Badge variant="destructive" className="ml-1.5 text-[10px]">
                                    $500+
                                  </Badge>
                                )}
                              </td>
                              <td className="px-4 py-3 font-medium text-slate-800">
                                {isDualTeamEnquiry(item) ? (
                                  <div className="flex flex-col items-start gap-1">
                                    <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/25">
                                      CS + Finance
                                    </span>
                                    <span className="text-xs text-slate-700">
                                      CS: {item.csTrack?.assignedToName || item.assignedCsUserName || 'Sarah Hart'}
                                    </span>
                                    <span className="text-xs text-slate-600">
                                      Finance: Franchisee Chase
                                    </span>
                                  </div>
                                ) : (
                                  <div
                                    className={
                                      meta.colorCode === 'red'
                                        ? 'font-semibold text-rose-800'
                                        : ''
                                    }
                                  >
                                    <span>{meta.owner}</span>
                                    {(() => {
                                      const ownerUserName = getEnquiryOwnerUserName(item);
                                      return ownerUserName ? (
                                        <span className="block text-xs font-normal text-slate-500 mt-0.5">
                                          {ownerUserName}
                                        </span>
                                      ) : null;
                                    })()}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex flex-col items-start gap-1">
                                  {renderStatusBadge(item)}
                                  {renderDualTrackPills(item)}
                                  {noActionStatus.noAction3PlusWorkingDays ? (
                                    <span
                                      title={`No action or reply recorded in ${noActionStatus.workingDaysWaiting} working days (flagged critical after 3+ working days)`}
                                      className="inline-flex items-center gap-1 rounded border border-rose-700 bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-help"
                                    >
                                      <AlertTriangle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                      No action · {noActionStatus.workingDaysWaiting}wd
                                    </span>
                                  ) : noActionStatus.awaitingReplyUrgent ? (
                                    <span
                                      title="No reply or CS contact recorded yet (flagged red after 24 hours or 1+ working day)"
                                      className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 cursor-help"
                                    >
                                      <span className="h-1.5 w-1.5 rounded-full bg-rose-600" aria-hidden="true" />
                                      Needs reply
                                    </span>
                                  ) : null}
                                  {(() => {
                                    const followUpInfo = getCustomerFollowUpDueInfo(item);
                                    return followUpInfo.isDue ? (
                                      <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                        Follow-up due · {followUpInfo.workingDaysSinceLastContact}wd
                                      </span>
                                    ) : null;
                                  })()}
                                  {(item.status === 'franchisee_followup' ||
                                    item.financeFranchiseeTrack?.enabled) && (
                                    <span
                                      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                        (item.franchiseeChaseCount || 0) > 0
                                          ? 'bg-sky-50 text-sky-800 border border-sky-200'
                                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                                      }`}
                                    >
                                      {(item.franchiseeChaseCount || 0) > 0
                                        ? `Chased ${item.franchiseeChaseCount}×${
                                            item.lastFranchiseeChasedAt
                                              ? ` • Last ${new Date(item.lastFranchiseeChasedAt).toLocaleDateString('en-AU')}`
                                              : ''
                                          }`
                                        : 'Not Chased Yet'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">
                                {new Date(item.createdAt).toLocaleDateString('en-AU')}
                              </td>
                              <td className="px-4 py-3">
                                {(() => {
                                  const invStatus =
                                    item.invoiceStatus ||
                                    (item.dateInvoicePaid ? 'Paid in Full' : undefined);
                                  if (!invStatus) {
                                    return (
                                      <span className="text-xs text-slate-400">
                                        {item.invoiceNumber ? item.invoiceNumber : '—'}
                                      </span>
                                    );
                                  }
                                  const lower = invStatus.toLowerCase();
                                  const cls = lower.includes('paid')
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                    : lower.includes('overdue')
                                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                                    : 'border-amber-200 bg-amber-50 text-amber-800';
                                  return (
                                    <div className="flex flex-col items-start gap-0.5">
                                      <span
                                        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${cls}`}
                                      >
                                        {invStatus}
                                      </span>
                                      {item.invoiceNumber && (
                                        <span className="text-[10px] font-mono text-slate-500">
                                          {item.invoiceNumber}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="px-4 py-3">
                                {item.proofAttachments && item.proofAttachments.length > 0 ? (
                                  <div className="flex flex-col items-start gap-1 max-w-[170px]">
                                    {item.proofAttachments.slice(0, 2).map((att) => (
                                      <a
                                        key={att.id}
                                        href={att.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        title={`View ${att.name}`}
                                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-[#095c7b] hover:bg-sky-50 hover:border-[#095c7b]/40 max-w-full transition-colors"
                                      >
                                        <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        <span className="truncate">{att.name}</span>
                                        <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-60" aria-hidden="true" />
                                      </a>
                                    ))}
                                    {item.proofAttachments.length > 2 && (
                                      <span className="text-[10px] font-medium text-slate-500 pl-0.5">
                                        +{item.proofAttachments.length - 2} more
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenInEditMode(true);
                                      setSelectedEnquiry(item);
                                    }}
                                    className="text-xs text-[#095c7b] hover:text-[#074861]"
                                  >
                                    Edit
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenInEditMode(false);
                                      setSelectedEnquiry(item);
                                    }}
                                  >
                                    Manage
                                  </Button>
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
      </div>

      <LogEnquiryDialog
        open={logDialogOpen}
        onOpenChange={setLogDialogOpen}
        onCreated={(created) => {
          setEnquiries((prev) => [created, ...prev]);
          setSelectedEnquiry(created);
        }}
      />
      {canManageTypes && (
        <ManageEnquiryTypesDialog
          open={manageTypesOpen}
          onOpenChange={setManageTypesOpen}
          onUpdated={(types) => setTypeConfigs(types)}
        />
      )}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
