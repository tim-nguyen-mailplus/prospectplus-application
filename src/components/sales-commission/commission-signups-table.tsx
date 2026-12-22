'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ExternalLink,
  Lock,
  Loader2,
  ShieldCheck,
  PauseCircle,
  Ban,
  Send,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type {
  FinanceCommissionStatus,
  SalesCommissionRecord,
  SalesManagerOption,
} from '@/lib/sales-commission-types';
import { ServiceBreakdownPopover } from '@/components/sales-commission/service-breakdown-popover';
import { cn } from '@/lib/utils';

type SortField =
  | 'serviceStartDate'
  | 'signedDate'
  | 'companyName'
  | 'currentAccountManager'
  | 'signedUpAccountManager'
  | 'mrr';
type SortDir = 'asc' | 'desc';

type AccountsTab =
  | 'all'
  | 'sm_confirmed'
  | 'not_sm_confirmed'
  | 'sm_review_requested'
  | 'finance_pending'
  | 'finance_approved'
  | 'qualified_3m'
  | 'building_1_2m'
  | 'not_invoiced'
  | 'discrepancy';

interface CommissionSignupsTableProps {
  records: SalesCommissionRecord[];
  accountManagerOptions: string[];
  salesManagerOptions: SalesManagerOption[];
  isLoading: boolean;
  canConfirmFinance: boolean;
  canConfirmSm: boolean;
  onLockSignupAm: (companyId: string, accountManager: string, smConfirm?: boolean) => Promise<void>;
  onSmConfirm: (companyIds: string[], attribution?: 'am_signed' | 'head_office') => Promise<void>;
  onRequestSmReview: (companyIds: string[], salesManagerUid?: string, note?: string) => Promise<void>;
  onFinanceConfirm: (
    companyIds: string[],
    status: FinanceCommissionStatus,
    notes?: string
  ) => Promise<void>;
  onResetFilters: () => void;
}

const currencyFmt = new Intl.NumberFormat('en-AU', {
  style: 'currency',
  currency: 'AUD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatDisplayDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatShortMonth(ym: string | null): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return '—';
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-AU', {
    month: 'short',
    year: 'numeric',
  });
}

export function CommissionSignupsTable({
  records,
  accountManagerOptions,
  salesManagerOptions,
  isLoading,
  canConfirmFinance,
  canConfirmSm,
  onLockSignupAm,
  onSmConfirm,
  onRequestSmReview,
  onFinanceConfirm,
  onResetFilters,
}: CommissionSignupsTableProps) {
  const [sortField, setSortField] = useState<SortField>('serviceStartDate');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [activeTab, setActiveTab] = useState<AccountsTab>('all');
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [selectedAm, setSelectedAm] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkFinanceSaving, setIsBulkFinanceSaving] = useState<boolean>(false);
  const [bulkFinanceNote, setBulkFinanceNote] = useState<string>('');
  const [savingFinanceId, setSavingFinanceId] = useState<string | null>(null);
  const [savingSmId, setSavingSmId] = useState<string | null>(null);
  const [isBulkSmSaving, setIsBulkSmSaving] = useState<boolean>(false);
  const [smReviewTarget, setSmReviewTarget] = useState<'bulk' | string | null>(null);
  const [selectedSmUid, setSelectedSmUid] = useState<string>('all');
  const [smReviewNote, setSmReviewNote] = useState<string>('');
  const [isSendingSmReview, setIsSendingSmReview] = useState<boolean>(false);

  const smSelectOptions = useMemo(() => {
    const sorted = [...salesManagerOptions].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'all', label: 'All Sales Managers' },
      ...sorted.map((sm) => ({ value: sm.uid, label: sm.name })),
    ];
  }, [salesManagerOptions]);

  const tabCounts = useMemo(() => {
    let smConfirmed = 0;
    let notSmConfirmed = 0;
    let smReviewRequested = 0;
    let financePending = 0;
    let financeApproved = 0;
    let qualified = 0;
    let building = 0;
    let notInvoiced = 0;
    let discrepancy = 0;
    for (const r of records) {
      if (r.smConfirmed) {
        smConfirmed += 1;
      } else {
        notSmConfirmed += 1;
        if (r.smReviewRequestedAt) smReviewRequested += 1;
      }
      if (r.financeCommissionStatus === 'approved') financeApproved += 1;
      else if (r.financeCommissionStatus === 'pending') financePending += 1;
      if (r.invoiceSummary.commissionQualification === 'qualified_3m') qualified += 1;
      else if (r.invoiceSummary.commissionQualification === 'building_1_2m') building += 1;
      else notInvoiced += 1;
      if (r.hasAmDiscrepancy) discrepancy += 1;
    }
    return {
      all: records.length,
      sm_confirmed: smConfirmed,
      not_sm_confirmed: notSmConfirmed,
      sm_review_requested: smReviewRequested,
      finance_pending: financePending,
      finance_approved: financeApproved,
      qualified_3m: qualified,
      building_1_2m: building,
      not_invoiced: notInvoiced,
      discrepancy,
    };
  }, [records]);

  const sortedRecords = useMemo(() => {
    const filteredByTab = records.filter((r) => {
      if (activeTab === 'sm_confirmed') return r.smConfirmed;
      if (activeTab === 'not_sm_confirmed') return !r.smConfirmed;
      if (activeTab === 'sm_review_requested') return !r.smConfirmed && Boolean(r.smReviewRequestedAt);
      if (activeTab === 'finance_pending') return r.financeCommissionStatus === 'pending';
      if (activeTab === 'finance_approved') return r.financeCommissionStatus === 'approved';
      if (activeTab === 'qualified_3m') return r.invoiceSummary.commissionQualification === 'qualified_3m';
      if (activeTab === 'building_1_2m') return r.invoiceSummary.commissionQualification === 'building_1_2m';
      if (activeTab === 'not_invoiced') return r.invoiceSummary.commissionQualification === 'not_invoiced';
      if (activeTab === 'discrepancy') return r.hasAmDiscrepancy;
      return true;
    });
    const copy = [...filteredByTab];
    copy.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'serviceStartDate':
          cmp = (a.serviceStartDate || '').localeCompare(b.serviceStartDate || '');
          break;
        case 'signedDate':
          cmp = (a.signedDate || '').localeCompare(b.signedDate || '');
          break;
        case 'companyName':
          cmp = a.companyName.localeCompare(b.companyName, undefined, { sensitivity: 'base' });
          break;
        case 'currentAccountManager':
          cmp = a.currentAccountManager.localeCompare(b.currentAccountManager, undefined, {
            sensitivity: 'base',
          });
          break;
        case 'signedUpAccountManager':
          cmp = a.signedUpAccountManager.localeCompare(b.signedUpAccountManager, undefined, {
            sensitivity: 'base',
          });
          break;
        case 'mrr':
          cmp = a.mrr - b.mrr;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [records, activeTab, sortField, sortDir]);

  const { totalMrr, eligibleMrr, financeApprovedMrr } = useMemo(() => {
    let total = 0;
    let eligible = 0;
    let approved = 0;
    for (const r of sortedRecords) {
      total += r.mrr;
      if (r.invoiceSummary.commissionEligible) eligible += r.mrr;
      if (r.financeCommissionStatus === 'approved') approved += r.mrr;
    }
    return { totalMrr: total, eligibleMrr: eligible, financeApprovedMrr: approved };
  }, [sortedRecords]);

  const handleSingleFinanceConfirm = async (
    companyId: string,
    status: FinanceCommissionStatus,
    notes?: string
  ) => {
    setSavingFinanceId(companyId);
    try {
      await onFinanceConfirm([companyId], status, notes);
    } finally {
      setSavingFinanceId(null);
    }
  };

  const handleBulkFinanceConfirm = async (status: FinanceCommissionStatus) => {
    if (selectedIds.length === 0) return;
    setIsBulkFinanceSaving(true);
    try {
      await onFinanceConfirm(selectedIds, status, bulkFinanceNote.trim() || undefined);
      setSelectedIds([]);
      setBulkFinanceNote('');
    } finally {
      setIsBulkFinanceSaving(false);
    }
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(
        field === 'serviceStartDate' || field === 'signedDate' || field === 'mrr' ? 'desc' : 'asc'
      );
    }
  };

  const handleSaveAm = async (companyId: string, smConfirm = false) => {
    if (!selectedAm) return;
    setSavingId(companyId);
    try {
      await onLockSignupAm(companyId, selectedAm, smConfirm);
      setEditingCompanyId(null);
    } finally {
      setSavingId(null);
    }
  };

  const handleSingleSmConfirm = async (
    companyId: string,
    attribution: 'am_signed' | 'head_office' = 'am_signed'
  ) => {
    setSavingSmId(companyId);
    try {
      await onSmConfirm([companyId], attribution);
    } finally {
      setSavingSmId(null);
    }
  };

  const handleBulkSmConfirm = async (attribution: 'am_signed' | 'head_office' = 'am_signed') => {
    if (selectedIds.length === 0) return;
    setIsBulkSmSaving(true);
    try {
      await onSmConfirm(selectedIds, attribution);
      setSelectedIds([]);
    } finally {
      setIsBulkSmSaving(false);
    }
  };

  const handleSendSmReview = async (companyIds: string[]) => {
    if (companyIds.length === 0) return;
    setIsSendingSmReview(true);
    try {
      await onRequestSmReview(
        companyIds,
        selectedSmUid !== 'all' ? selectedSmUid : undefined,
        smReviewNote.trim() || undefined
      );
      setSmReviewTarget(null);
      setSmReviewNote('');
      if (smReviewTarget === 'bulk') {
        setSelectedIds([]);
      }
    } finally {
      setIsSendingSmReview(false);
    }
  };

  const renderSortHeader = (label: string, field: SortField, alignRight = false) => {
    const isActive = sortField === field;
    return (
      <button
        type="button"
        onClick={() => toggleSort(field)}
        className={cn(
          'inline-flex items-center gap-1 font-semibold text-[11px] uppercase tracking-wider text-slate-500 hover:text-[#095c7b] transition-colors whitespace-nowrap',
          isActive && 'text-[#095c7b]',
          alignRight && 'ml-auto'
        )}
      >
        <span>{label}</span>
        {isActive ? (
          sortDir === 'asc' ? (
            <ArrowUp className="h-3 w-3 text-[#095c7b]" />
          ) : (
            <ArrowDown className="h-3 w-3 text-[#095c7b]" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 text-slate-400" />
        )}
      </button>
    );
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-4 space-y-3">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-12 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (sortedRecords.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-12 text-center">
        <p className="text-sm font-semibold text-slate-800">
          No service-started companies match these filters
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Try clearing the service start period, signup period, account manager, or customer search.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onResetFilters}
          className="mt-4"
        >
          Reset Filters
        </Button>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
      {/* Accounts Workflow Quick-Tabs */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Accounts', count: tabCounts.all },
              { id: 'sm_confirmed', label: 'SM Confirmed', count: tabCounts.sm_confirmed },
              { id: 'not_sm_confirmed', label: 'Not SM Confirmed', count: tabCounts.not_sm_confirmed },
              { id: 'sm_review_requested', label: 'Sent to SM', count: tabCounts.sm_review_requested },
              { id: 'finance_pending', label: 'Pending Finance', count: tabCounts.finance_pending },
              { id: 'finance_approved', label: 'Finance Approved', count: tabCounts.finance_approved },
              { id: 'qualified_3m', label: 'Ready (3+ Mo Invoiced)', count: tabCounts.qualified_3m },
              { id: 'building_1_2m', label: 'In 1–2 Mo Window', count: tabCounts.building_1_2m },
              { id: 'not_invoiced', label: 'No Invoices Yet', count: tabCounts.not_invoiced },
              { id: 'discrepancy', label: 'Needs AM Audit', count: tabCounts.discrepancy },
            ] as const
          ).map((t) => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                  isActive
                    ? 'bg-[#095c7b] text-white shadow-2xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300 hover:text-slate-900'
                )}
              >
                <span>{t.label}</span>
                <span
                  className={cn(
                    'tabular-nums rounded-full px-1.5 py-0 text-[10px] font-semibold',
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  )}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
        <span className="text-[11px] text-slate-500">
          Commission requires 1–3 months of invoicing
        </span>
      </div>

      {selectedIds.length > 0 && (
        <div className="px-4 py-2.5 bg-[#095c7b]/[0.06] border-b border-[#095c7b]/20 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Badge className="bg-[#095c7b] text-white text-[11px] font-semibold tabular-nums">
              {selectedIds.length} selected
            </Badge>
            <span className="text-xs font-semibold text-slate-800 tabular-nums">
              {currencyFmt.format(
                sortedRecords
                  .filter((r) => selectedIds.includes(r.companyId))
                  .reduce((sum, r) => sum + r.mrr, 0)
              )}{' '}
              MRR
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 underline cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Popover
              open={smReviewTarget === 'bulk'}
              onOpenChange={(open) => {
                setSmReviewTarget(open ? 'bulk' : null);
                if (!open) setSmReviewNote('');
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-[11px] font-semibold border-[#095c7b]/40 bg-white text-[#095c7b] hover:bg-[#095c7b]/5 cursor-pointer whitespace-nowrap"
                >
                  <Send className="h-3 w-3 mr-1" />
                  Send to Sales Manager
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-3 bg-white">
                <div className="text-xs font-semibold text-slate-900 mb-1">
                  Send to Sales Manager for Review
                </div>
                <p className="text-[11px] text-slate-500 mb-2.5">
                  Notify Sales Manager via bell &amp; email to review {selectedIds.length}{' '}
                  {selectedIds.length === 1 ? 'account' : 'accounts'}.
                </p>
                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700">
                      Recipient Sales Manager
                    </label>
                    <SearchableSelect
                      value={selectedSmUid}
                      onValueChange={setSelectedSmUid}
                      options={smSelectOptions}
                      placeholder="All Sales Managers"
                      searchPlaceholder="Search sales manager..."
                      sortAlphabetically={false}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-700">
                      Optional Note
                    </label>
                    <Input
                      value={smReviewNote}
                      onChange={(e) => setSmReviewNote(e.target.value)}
                      placeholder="e.g. Please confirm AM attribution..."
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setSmReviewTarget(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSendingSmReview}
                      onClick={() => handleSendSmReview(selectedIds)}
                      className="h-7 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1"
                    >
                      {isSendingSmReview ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Send className="h-3 w-3" />
                      )}
                      Send Request
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            {canConfirmSm && (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={isBulkSmSaving}
                  onClick={() => handleBulkSmConfirm('am_signed')}
                  className="h-7 px-2.5 text-[11px] font-semibold bg-[#095c7b] hover:bg-[#07475f] text-white cursor-pointer whitespace-nowrap"
                >
                  <ShieldCheck className="h-3 w-3 mr-1" />
                  Confirm SM
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBulkSmSaving}
                  onClick={() => handleBulkSmConfirm('head_office')}
                  className="h-7 px-2.5 text-[11px] font-semibold border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  Head Office
                </Button>
              </>
            )}

            {canConfirmFinance && (
              <>
                <Input
                  value={bulkFinanceNote}
                  onChange={(e) => setBulkFinanceNote(e.target.value)}
                  placeholder="Optional finance note..."
                  className="h-7 w-48 text-xs bg-white"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={isBulkFinanceSaving}
                  onClick={() => handleBulkFinanceConfirm('approved')}
                  className="h-7 px-2.5 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  Approve Commission
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBulkFinanceSaving}
                  onClick={() => handleBulkFinanceConfirm('on_hold')}
                  className="h-7 px-2.5 text-[11px] font-semibold border-amber-300 bg-white text-amber-800 hover:bg-amber-50 cursor-pointer whitespace-nowrap"
                >
                  <PauseCircle className="h-3 w-3 mr-1" />
                  Hold
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBulkFinanceSaving}
                  onClick={() => handleBulkFinanceConfirm('ineligible')}
                  className="h-7 px-2.5 text-[11px] font-semibold border-rose-300 bg-white text-rose-700 hover:bg-rose-50 cursor-pointer whitespace-nowrap"
                >
                  <Ban className="h-3 w-3 mr-1" />
                  Ineligible
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader className="bg-slate-50/95 border-b border-slate-200">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10 pl-4 pr-2 text-center">
                <Checkbox
                  aria-label="Select all visible commission records"
                  checked={
                    sortedRecords.length > 0 &&
                    sortedRecords.every((r) => selectedIds.includes(r.companyId))
                  }
                  onCheckedChange={(checked) => {
                    if (checked) {
                      setSelectedIds(sortedRecords.map((r) => r.companyId));
                    } else {
                      setSelectedIds([]);
                    }
                  }}
                />
              </TableHead>
              <TableHead className="min-w-[230px] py-3">
                {renderSortHeader('Customer', 'companyName')}
              </TableHead>
              <TableHead className="w-[120px] py-3">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Status
                </span>
              </TableHead>
              <TableHead className="min-w-[160px] py-3">
                {renderSortHeader('Current AM', 'currentAccountManager')}
              </TableHead>
              <TableHead className="min-w-[185px] py-3">
                {renderSortHeader('Signed Up', 'signedDate')}
              </TableHead>
              <TableHead className="w-[130px] py-3">
                {renderSortHeader('Service Start', 'serviceStartDate')}
              </TableHead>
              <TableHead className="min-w-[220px] py-3">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Services
                </span>
              </TableHead>
              <TableHead className="w-[120px] py-3 text-right">
                {renderSortHeader('MRR (Ex-GST)', 'mrr', true)}
              </TableHead>
              <TableHead className="min-w-[255px] py-3">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  1st Invoice & 1–3 Mo Rule
                </span>
              </TableHead>
              <TableHead className="min-w-[215px] py-3">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  SM &amp; Finance Sign-Off
                </span>
              </TableHead>
              <TableHead className="w-[100px] py-3 text-right">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Audit
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-slate-100">
            {sortedRecords.map((row) => {
              const amChoices = Array.from(
                new Set(
                  [
                    ...accountManagerOptions,
                    row.signedUpAccountManager,
                    row.currentAccountManager,
                    row.quoteSentBy,
                    row.resellBy,
                    row.salesRepAssigned,
                    row.leadAccountManager,
                  ].filter((v) => v && v !== 'Unassigned')
                )
              ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

              const isUnassignedCurrent =
                !row.currentAccountManager || row.currentAccountManager === 'Unassigned';

              const timing = row.invoiceSummary.commissionTiming;

              const isRowSelected = selectedIds.includes(row.companyId);
              const isSavingFin = savingFinanceId === row.companyId || (isBulkFinanceSaving && isRowSelected);

              return (
                <TableRow
                  key={row.companyId}
                  className={cn(
                    'transition-colors',
                    isRowSelected ? 'bg-[#095c7b]/[0.05] hover:bg-[#095c7b]/[0.08]' : 'bg-white hover:bg-slate-50/75'
                  )}
                >
                  <TableCell className="w-10 pl-4 pr-2 text-center align-top py-3.5">
                    <Checkbox
                      aria-label={`Select ${row.companyName}`}
                      checked={isRowSelected}
                      onCheckedChange={(checked) => {
                        setSelectedIds((prev) =>
                          checked
                            ? Array.from(new Set([...prev, row.companyId]))
                            : prev.filter((id) => id !== row.companyId)
                        );
                      }}
                    />
                  </TableCell>
                  {/* 1. Customer */}
                  <TableCell className="align-top py-3.5">
                    <Link
                      href={`/companies/${row.companyId}`}
                      className="font-semibold text-sm text-[#095c7b] hover:underline inline-flex items-center gap-1 leading-snug"
                    >
                      <span className="truncate max-w-[220px]" title={row.companyName}>
                        {row.companyName}
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                        {row.entityId}
                      </span>
                      {row.franchisee && (
                        <span className="truncate max-w-[140px]">
                          {row.franchisee}
                          {row.state ? ` · ${row.state}` : ''}
                        </span>
                      )}
                    </div>
                  </TableCell>

                  {/* 2. Status & Event Type */}
                  <TableCell className="align-top py-3.5">
                    <div className="flex flex-col items-start gap-1">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[11px] font-medium whitespace-nowrap',
                          row.customerStatus.toLowerCase().includes('trial')
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        )}
                      >
                        {row.customerStatus}
                      </Badge>
                      <span
                        className={cn(
                          'text-[11px] font-medium',
                          row.eventType === 'resell' ? 'text-[#095c7b]' : 'text-slate-500'
                        )}
                      >
                        {row.eventType === 'resell' ? 'Resell' : 'New Signup'}
                      </span>
                    </div>
                  </TableCell>

                  {/* 3. Current AM */}
                  <TableCell className="align-top py-3.5">
                    <div
                      className={cn(
                        'text-sm font-semibold leading-snug',
                        isUnassignedCurrent ? 'text-slate-400 italic font-normal' : 'text-slate-900'
                      )}
                    >
                      {row.currentAccountManager}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 truncate max-w-[155px]">
                      {row.customerSource || 'Direct / Unspecified'}
                    </div>
                  </TableCell>

                  {/* 4. Signed Up (Who & When + Audit badge) */}
                  <TableCell
                    className={cn(
                      'align-top py-3.5',
                      row.hasAmDiscrepancy && 'bg-amber-50/45'
                    )}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900 leading-snug">
                        {row.signedUpAccountManager}
                      </span>
                      {row.isAmLocked ? (
                        <Badge
                          variant="outline"
                          className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] px-1.5 py-0 gap-0.5"
                        >
                          <Lock className="h-2.5 w-2.5" />
                          Locked
                        </Badge>
                      ) : row.hasAmDiscrepancy ? (
                        <Badge
                          variant="outline"
                          className="bg-amber-100/80 text-amber-900 border-amber-300 text-[10px] px-1.5 py-0 gap-0.5"
                        >
                          <AlertTriangle className="h-2.5 w-2.5" />
                          Differs
                        </Badge>
                      ) : (
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-emerald-600 shrink-0"
                          aria-label="Matches current AM"
                        />
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDisplayDate(row.signedDate)}
                    </div>
                  </TableCell>

                  {/* 5. Service Start Date */}
                  <TableCell className="align-top py-3.5">
                    <div className="text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatDisplayDate(row.serviceStartDate)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {formatShortMonth(row.serviceStartMonth)}
                    </div>
                  </TableCell>

                  {/* 6. Services */}
                  <TableCell className="align-top py-3.5">
                    <ServiceBreakdownPopover
                      companyName={row.companyName}
                      services={row.services}
                      mrr={row.mrr}
                    />
                  </TableCell>

                  {/* 7. MRR */}
                  <TableCell className="align-top py-3.5 text-right font-bold text-sm text-slate-900 tabular-nums whitespace-nowrap">
                    {currencyFmt.format(row.mrr)}
                  </TableCell>

                  {/* 8. 1st Invoice & 1–3 Month Commission Qualification */}
                  <TableCell className="align-top py-3.5 text-xs">
                    <div className="space-y-1.5">
                      {/* 1st Invoice Date + Timing Pill */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-slate-800 tabular-nums">
                          {row.invoiceSummary.firstInvoiceDate
                            ? `1st Inv: ${formatDisplayDate(row.invoiceSummary.firstInvoiceDate)}`
                            : 'No 1st invoice'}
                        </span>
                        {timing === 'start_month' ? (
                          <Badge
                            variant="outline"
                            className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] px-1.5 py-0 font-semibold"
                          >
                            Start Mo
                          </Badge>
                        ) : timing === 'next_month' ? (
                          <Badge
                            variant="outline"
                            className="bg-sky-50 text-[#095c7b] border-sky-200 text-[10px] px-1.5 py-0 font-semibold"
                          >
                            +1 Mo Carryover
                          </Badge>
                        ) : timing === 'delayed_invoice' ? (
                          <Badge
                            variant="outline"
                            className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] px-1.5 py-0 font-semibold tabular-nums"
                          >
                            +{row.invoiceSummary.monthsAfterServiceStart ?? '?'} mo delayed
                          </Badge>
                        ) : null}
                      </div>

                      {/* 3-Month Invoicing Progress Stepper */}
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1" aria-label={`${row.invoiceSummary.invoicedMonthsCount} of 3 months invoiced`}>
                          {[1, 2, 3].map((step) => (
                            <span
                              key={step}
                              className={cn(
                                'h-2 w-4 rounded-full transition-colors',
                                row.invoiceSummary.invoicedMonthsCount >= step
                                  ? row.invoiceSummary.invoicedMonthsCount >= 3
                                    ? 'bg-emerald-500'
                                    : 'bg-[#095c7b]'
                                  : 'bg-slate-200'
                              )}
                            />
                          ))}
                        </div>
                        <span
                          className={cn(
                            'text-[11px] font-semibold tabular-nums',
                            row.invoiceSummary.commissionQualification === 'qualified_3m'
                              ? 'text-emerald-700'
                              : row.invoiceSummary.commissionQualification === 'building_1_2m'
                                ? 'text-[#095c7b]'
                                : 'text-slate-400'
                          )}
                        >
                          {row.invoiceSummary.invoicedMonthsCount}/3 mo
                          {row.invoiceSummary.commissionQualification === 'qualified_3m'
                            ? ' · Qualified'
                            : row.invoiceSummary.commissionQualification === 'building_1_2m'
                              ? ' · In Window'
                              : ' · Not Eligible'}
                        </span>
                      </div>

                      {row.invoiceSummary.totalInvoices > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-600 tabular-nums">
                          <span>
                            {row.invoiceSummary.paidInvoices} paid / {row.invoiceSummary.unpaidInvoices} unpaid
                          </span>
                          <span className="text-slate-300">·</span>
                          <span>
                            Svc {row.invoiceSummary.serviceInvoices} / MP {row.invoiceSummary.mpProductInvoices}
                          </span>
                          {row.invoiceSummary.mrrMatchStatus === 'matched' ? (
                            <Badge
                              variant="outline"
                              className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] px-1.5 py-0"
                            >
                              Matches MRR
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] px-1.5 py-0 tabular-nums"
                            >
                              {row.invoiceSummary.mrrVariance > 0 ? '+' : ''}
                              {currencyFmt.format(row.invoiceSummary.mrrVariance)} vs MRR
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>
                  </TableCell>

                  {/* 9. SM & Finance Sign-Off */}
                  <TableCell className="align-top py-3.5">
                    <div className="flex flex-col items-start gap-1.5">
                      {/* Sales Manager sign-off */}
                      {row.smConfirmed ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap"
                          title={row.amConfirmedBy ? `SM Confirmed by ${row.amConfirmedBy}` : 'Sales Manager Confirmed'}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          SM Confirmed
                        </span>
                      ) : row.commissionAttribution === 'head_office' ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 whitespace-nowrap"
                          title={row.amConfirmedBy ? `Marked Head Office by ${row.amConfirmedBy}` : 'Head Office Attribution'}
                        >
                          Head Office
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1">
                          {row.smReviewRequestedAt ? (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap"
                              title={`Sent to ${row.smReviewTargetName || 'Sales Manager'} by ${row.smReviewRequestedBy || 'User'} on ${formatDisplayDate(row.smReviewRequestedAt)}${row.smReviewRequestedNote ? ` — "${row.smReviewRequestedNote}"` : ''}`}
                            >
                              <Send className="h-2.5 w-2.5" />
                              Sent to SM
                            </span>
                          ) : (
                            <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                              Pending SM Review
                            </span>
                          )}

                          <Popover
                            open={smReviewTarget === row.companyId}
                            onOpenChange={(open) => {
                              setSmReviewTarget(open ? row.companyId : null);
                              if (!open) setSmReviewNote('');
                            }}
                          >
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border border-[#095c7b]/30 text-[#095c7b] bg-white hover:bg-[#095c7b]/5 cursor-pointer whitespace-nowrap"
                                title="Send to Sales Manager for approval or review"
                              >
                                <Send className="h-2.5 w-2.5" />
                                Send to SM
                              </button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-72 p-3 bg-white">
                              <div className="text-xs font-semibold text-slate-900 mb-1">
                                Send to Sales Manager
                              </div>
                              <p className="text-[11px] text-slate-500 mb-2">
                                Request SM approval for <span className="font-medium text-slate-700">{row.companyName}</span>.
                              </p>
                              <div className="space-y-2">
                                <SearchableSelect
                                  value={selectedSmUid}
                                  onValueChange={setSelectedSmUid}
                                  options={smSelectOptions}
                                  placeholder="All Sales Managers"
                                  searchPlaceholder="Search sales manager..."
                                  sortAlphabetically={false}
                                />
                                <Input
                                  value={smReviewNote}
                                  onChange={(e) => setSmReviewNote(e.target.value)}
                                  placeholder="Optional review note..."
                                  className="h-8 text-xs bg-white"
                                />
                                <div className="flex justify-end gap-2 pt-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 text-xs"
                                    onClick={() => setSmReviewTarget(null)}
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={isSendingSmReview}
                                    onClick={() => handleSendSmReview([row.companyId])}
                                    className="h-7 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1"
                                  >
                                    {isSendingSmReview ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Send className="h-3 w-3" />
                                    )}
                                    Send
                                  </Button>
                                </div>
                              </div>
                            </PopoverContent>
                          </Popover>

                          {canConfirmSm && (
                            <button
                              type="button"
                              disabled={savingSmId === row.companyId || isBulkSmSaving}
                              onClick={() => handleSingleSmConfirm(row.companyId, 'am_signed')}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#095c7b] text-white hover:bg-[#07475f] cursor-pointer whitespace-nowrap disabled:opacity-50"
                              title="Confirm Sales Manager approval"
                            >
                              {savingSmId === row.companyId ? (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              ) : (
                                <Check className="h-2.5 w-2.5" />
                              )}
                              Confirm SM
                            </button>
                          )}
                        </div>
                      )}

                      {/* Finance Manager confirmation */}
                      {canConfirmFinance ? (
                        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isSavingFin}
                            onClick={() => handleSingleFinanceConfirm(row.companyId, 'approved')}
                            className={cn(
                              'px-2 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap',
                              row.financeCommissionStatus === 'approved'
                                ? 'bg-emerald-600 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            )}
                            title="Approve commission based on generated invoices"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={isSavingFin}
                            onClick={() => handleSingleFinanceConfirm(row.companyId, 'on_hold')}
                            className={cn(
                              'px-2 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap',
                              row.financeCommissionStatus === 'on_hold'
                                ? 'bg-amber-500 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            )}
                            title="Hold pending invoice or MRR check"
                          >
                            Hold
                          </button>
                          <button
                            type="button"
                            disabled={isSavingFin}
                            onClick={() => handleSingleFinanceConfirm(row.companyId, 'ineligible')}
                            className={cn(
                              'px-2 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap',
                              row.financeCommissionStatus === 'ineligible'
                                ? 'bg-rose-600 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            )}
                            title="Mark ineligible for commission"
                          >
                            Ineligible
                          </button>
                        </div>
                      ) : row.financeCommissionStatus === 'approved' ? (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] whitespace-nowrap">
                          Finance Approved
                        </Badge>
                      ) : row.financeCommissionStatus === 'on_hold' ? (
                        <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] whitespace-nowrap">
                          On Hold
                        </Badge>
                      ) : row.financeCommissionStatus === 'ineligible' ? (
                        <Badge className="bg-rose-100 text-rose-800 border-rose-200 text-[10px] whitespace-nowrap">
                          Ineligible
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-slate-600 border-slate-200 bg-slate-50 text-[10px] whitespace-nowrap">
                          Pending Finance
                        </Badge>
                      )}
                      {row.financeCommissionNotes && (
                        <span className="text-[10px] text-slate-500 max-w-[195px] truncate" title={row.financeCommissionNotes}>
                          {row.financeCommissionNotes}
                        </span>
                      )}
                    </div>
                  </TableCell>

                  {/* 10. Audit Action */}
                  <TableCell className="align-top py-3.5 text-right">
                    <Popover
                      open={editingCompanyId === row.companyId}
                      onOpenChange={(open) => {
                        if (open) {
                          setEditingCompanyId(row.companyId);
                          setSelectedAm(row.signedUpAccountManager);
                        } else {
                          setEditingCompanyId(null);
                        }
                      }}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant={row.hasAmDiscrepancy ? 'default' : 'outline'}
                          size="sm"
                          className={cn(
                            'h-7 px-2.5 text-xs',
                            row.hasAmDiscrepancy && 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                          )}
                        >
                          {row.isAmLocked ? 'Change' : 'Confirm'}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-72 p-3 bg-white">
                        <div className="text-xs font-semibold text-slate-900 mb-1">
                          Lock Commission Attribution
                        </div>
                        <p className="text-[11px] text-slate-500 mb-2.5">
                          Confirm who gets commission for{' '}
                          <span className="font-medium text-slate-700">{row.companyName}</span>.
                        </p>
                        <SearchableSelect
                          value={selectedAm}
                          onValueChange={setSelectedAm}
                          options={amChoices.map((am) => ({ value: am, label: am }))}
                          placeholder="Select account manager..."
                          searchPlaceholder="Search account manager..."
                          sortAlphabetically
                        />
                        <div className="mt-3 flex items-center justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => setEditingCompanyId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={!selectedAm || savingId === row.companyId}
                            onClick={() => handleSaveAm(row.companyId, false)}
                            className="h-7 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1"
                          >
                            {savingId === row.companyId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            Save
                          </Button>
                          {canConfirmSm && !row.smConfirmed && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={!selectedAm || savingId === row.companyId}
                              onClick={() => handleSaveAm(row.companyId, true)}
                              className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              Save &amp; SM Confirm
                            </Button>
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Table Footer Summary */}
      <div className="bg-slate-50/90 border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span className="tabular-nums">
          Showing <span className="font-semibold text-slate-900">{sortedRecords.length}</span>{' '}
          {sortedRecords.length === 1 ? 'company' : 'companies'}
        </span>
        <div className="flex flex-wrap items-center gap-4 tabular-nums">
          <span>
            Finance Approved MRR:{' '}
            <span className="font-bold text-emerald-700">{currencyFmt.format(financeApprovedMrr)}</span>
          </span>
          <span>
            Eligible MRR:{' '}
            <span className="font-bold text-slate-700">{currencyFmt.format(eligibleMrr)}</span>
          </span>
          <span>
            Total MRR:{' '}
            <span className="font-bold text-[#095c7b]">{currencyFmt.format(totalMrr)}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
