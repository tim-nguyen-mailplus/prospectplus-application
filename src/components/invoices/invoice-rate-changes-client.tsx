'use client';
import { authFetch } from '@/lib/auth-fetch';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { PageHeader } from '@/components/ui/page-header';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Filter,
  History,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  UserCheck,
} from 'lucide-react';

interface RateChangeRecord {
  id: string;
  companyId: string;
  companyName: string;
  franchiseeId?: string | null;
  franchiseeName?: string | null;
  franchiseeEmail?: string | null;
  invoiceId: string;
  invoiceDocumentId: string;
  billingMonth?: string | null;
  periodStartDate?: string | null;
  periodEndDate?: string | null;
  mode: 'create' | 'update';
  itemName: string;
  itemCode?: string | null;
  previousRate: number;
  newRate: number;
  rateSource: 'company_record' | 'previous_invoice';
  companyRateAtChange?: number | null;
  updateRateMovingForward: boolean;
  status:
  | 'pending_review'
  | 'verified_company_updated'
  | 'franchisee_queried'
  | 'reverted_to_old_rate';
  changedBy: string;
  changedByEmail?: string | null;
  changedAt: string;
  liveCompanyRate: number | null;
  companyRateMatchesNew: boolean;
  companyRateMatchesOld: boolean;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  revertedBy?: string | null;
  revertedAt?: string | null;
  revertReason?: string | null;
  franchiseeChecks?: Array<{
    checkedBy: string;
    checkedAt: string;
    note?: string | null;
    emailSent?: boolean;
    emailSentTo?: string | null;
  }>;
}

interface FranchiseeOption {
  id: string;
  name: string;
  email?: string;
}

interface FilterState {
  billingMonth: string;
  franchiseeId: string;
  status: string;
  scope: string;
  mode: string;
  search: string;
}

const INITIAL_FILTERS: FilterState = {
  billingMonth: 'all',
  franchiseeId: 'all',
  status: 'all',
  scope: 'all',
  mode: 'all',
  search: '',
};

function buildBillingMonthOptions(): Array<{ value: string; label: string }> {
  const opts: Array<{ value: string; label: string }> = [
    { value: 'all', label: 'All Billing Months' },
  ];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
    opts.push({ value: val, label });
  }
  return opts;
}

export function InvoiceRateChangesClient() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const {
    draftFilters,
    appliedFilters,
    hasUnappliedFilters,
    hasActiveFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
  } = useStagedFilters<FilterState>(INITIAL_FILTERS);

  const [records, setRecords] = useState<RateChangeRecord[]>([]);
  const [franchisees, setFranchisees] = useState<FranchiseeOption[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [submittingActionId, setSubmittingActionId] = useState<string | null>(null);

  // Check with Franchisee dialog state
  const [checkDialogRecord, setCheckDialogRecord] = useState<RateChangeRecord | null>(null);
  const [checkNote, setCheckNote] = useState<string>('');
  const [checkSendEmail, setCheckSendEmail] = useState<boolean>(true);
  const [checkFranchiseeEmail, setCheckFranchiseeEmail] = useState<string>('');

  // Revert to Old Rate dialog state
  const [revertDialogRecord, setRevertDialogRecord] = useState<RateChangeRecord | null>(null);
  const [revertReason, setRevertReason] = useState<string>('');

  const billingMonthOptions = useMemo(() => buildBillingMonthOptions(), []);

  const sortedFranchisees = useMemo(() => {
    return [...franchisees].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    );
  }, [franchisees]);

  const fetchRateChanges = useCallback(
    async (filtersToApply: FilterState) => {
      if (!user?.uid) return;
      setLoading(true);
      try {
        const params = new URLSearchParams({
          requestorUid: user.uid,
          billingMonth: filtersToApply.billingMonth,
          franchiseeId: filtersToApply.franchiseeId,
          status: filtersToApply.status,
          scope: filtersToApply.scope,
          mode: filtersToApply.mode,
          search: filtersToApply.search,
        });
        const res = await fetch(`/api/invoices/rate-changes?${params.toString()}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load invoice rate changes');
        }
        setRecords(Array.isArray(data.rateChanges) ? data.rateChanges : []);
        if (Array.isArray(data.franchisees)) {
          setFranchisees(data.franchisees);
        }
      } catch (err: any) {
        toast({
          title: 'Error Loading Rate Changes',
          description: err?.message || 'Unable to fetch rate change audit records.',
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
      }
    },
    [user?.uid, toast]
  );

  useEffect(() => {
    void fetchRateChanges(appliedFilters);
  }, [appliedFilters, fetchRateChanges]);

  const summary = useMemo(() => {
    return {
      total: records.length,
      pendingReview: records.filter((r) => r.status === 'pending_review').length,
      movingForward: records.filter((r) => Boolean(r.updateRateMovingForward)).length,
      reverted: records.filter((r) => r.status === 'reverted_to_old_rate').length,
    };
  }, [records]);

  const actorName = useMemo(() => {
    return (
      userProfile?.displayName ||
      userProfile?.name ||
      user?.displayName ||
      user?.email ||
      'Finance User'
    );
  }, [userProfile, user]);

  const handleVerifyCompanyRate = async (rec: RateChangeRecord) => {
    if (!user?.uid) return;
    setSubmittingActionId(rec.id);
    try {
      const res = await authFetch(`/api/invoices/rate-changes/${encodeURIComponent(rec.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_company_rate',
          requestorUid: user.uid,
          requestorName: actorName,
          requestorEmail: user.email,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to verify company rate');
      }
      toast({
        title: 'Company Rate Verified',
        description: `Verified ${rec.itemName} rate on ${rec.companyName}.`,
      });
      await fetchRateChanges(appliedFilters);
    } catch (err: any) {
      toast({
        title: 'Verification Failed',
        description: err?.message || 'Could not verify company rate.',
        variant: 'destructive',
      });
    } finally {
      setSubmittingActionId(null);
    }
  };

  const openCheckFranchiseeDialog = (rec: RateChangeRecord) => {
    setCheckDialogRecord(rec);
    setCheckNote('');
    setCheckFranchiseeEmail(rec.franchiseeEmail || '');
    setCheckSendEmail(Boolean(rec.franchiseeEmail));
  };

  const handleSubmitCheckFranchisee = async () => {
    if (!checkDialogRecord || !user?.uid) return;
    setSubmittingActionId(checkDialogRecord.id);
    try {
      const res = await authFetch(
        `/api/invoices/rate-changes/${encodeURIComponent(checkDialogRecord.id)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'check_with_franchisee',
            requestorUid: user.uid,
            requestorName: actorName,
            requestorEmail: user.email,
            note: checkNote,
            sendEmail: checkSendEmail,
            franchiseeEmail: checkFranchiseeEmail,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to record franchisee check');
      }
      toast({
        title: data.emailSent ? 'Franchisee Emailed & Logged' : 'Franchisee Check Logged',
        description: data.emailSent
          ? `Confirmation email sent to ${data.emailSentTo} and logged on the company & invoice.`
          : 'Follow-up note recorded on the company & invoice activity.',
      });
      setCheckDialogRecord(null);
      await fetchRateChanges(appliedFilters);
    } catch (err: any) {
      toast({
        title: 'Action Failed',
        description: err?.message || 'Could not complete franchisee check.',
        variant: 'destructive',
      });
    } finally {
      setSubmittingActionId(null);
    }
  };

  const openRevertDialog = (rec: RateChangeRecord) => {
    setRevertDialogRecord(rec);
    setRevertReason('');
  };

  const handleSubmitRevertRate = async () => {
    if (!revertDialogRecord || !user?.uid) return;
    setSubmittingActionId(revertDialogRecord.id);
    try {
      const res = await authFetch(
        `/api/invoices/rate-changes/${encodeURIComponent(revertDialogRecord.id)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'revert_to_old_rate',
            requestorUid: user.uid,
            requestorName: actorName,
            requestorEmail: user.email,
            revertReason,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to revert company rate');
      }
      toast({
        title: 'Company Rate Reverted',
        description: `${revertDialogRecord.itemName} on ${revertDialogRecord.companyName} restored to $${revertDialogRecord.previousRate.toFixed(2)} moving forward.`,
      });
      setRevertDialogRecord(null);
      await fetchRateChanges(appliedFilters);
    } catch (err: any) {
      toast({
        title: 'Revert Failed',
        description: err?.message || 'Could not revert company rate.',
        variant: 'destructive',
      });
    } finally {
      setSubmittingActionId(null);
    }
  };

  const renderStatusBadge = (status: RateChangeRecord['status']) => {
    switch (status) {
      case 'verified_company_updated':
        return (
          <Badge className="whitespace-nowrap bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-50">
            Verified
          </Badge>
        );
      case 'franchisee_queried':
        return (
          <Badge className="whitespace-nowrap bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-50">
            Franchisee Queried
          </Badge>
        );
      case 'reverted_to_old_rate':
        return (
          <Badge className="whitespace-nowrap bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-50">
            Reverted to Old Rate
          </Badge>
        );
      default:
        return (
          <Badge className="whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-50">
            Pending Review
          </Badge>
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8 space-y-6">
      <PageHeader
        title="Invoice Rate Changes"
        description="Audit item rate changes made during invoice creation or editing, verify company-level rates, check with franchisees, or revert moving-forward rates."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchRateChanges(appliedFilters)}
            disabled={loading}
            className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Total Rate Changes
              </p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{summary.total}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
              <History className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Pending Review
              </p>
              <p className="text-2xl font-bold text-amber-700 mt-1">{summary.pendingReview}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600">
              <AlertCircle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Moving Forward
              </p>
              <p className="text-2xl font-bold text-[#095c7b] mt-1">{summary.movingForward}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-sky-50 text-sky-700">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Reverted to Old Rate
              </p>
              <p className="text-2xl font-bold text-rose-700 mt-1">{summary.reverted}</p>
            </div>
            <div className="p-2.5 rounded-lg bg-rose-50 text-rose-600">
              <RotateCcw className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Staged Filter Region */}
      <Card className="bg-white border-slate-200/80 shadow-sm">
        <CardContent className="p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                Billing Month
              </label>
              <SearchableSelect
                value={draftFilters.billingMonth}
                onValueChange={(v) => updateDraftFilter('billingMonth', v || 'all')}
                placeholder="All Billing Months"
                searchPlaceholder="Search month..."
                sortAlphabetically={false}
              >
                {billingMonthOptions.map((opt) => (
                  <SearchableSelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SearchableSelectItem>
                ))}
              </SearchableSelect>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-slate-500" />
                Franchisee
              </label>
              <SearchableSelect
                value={draftFilters.franchiseeId}
                onValueChange={(v) => updateDraftFilter('franchiseeId', v || 'all')}
                placeholder="All Franchisees"
                searchPlaceholder="Search franchisee..."
                sortAlphabetically={false}
              >
                <SearchableSelectItem value="all">All Franchisees</SearchableSelectItem>
                {sortedFranchisees.map((f) => (
                  <SearchableSelectItem key={f.id} value={f.id}>
                    {f.name}
                  </SearchableSelectItem>
                ))}
              </SearchableSelect>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-500" />
                Review Status
              </label>
              <SearchableSelect
                value={draftFilters.status}
                onValueChange={(v) => updateDraftFilter('status', v || 'all')}
                placeholder="All Statuses"
                searchPlaceholder="Search status..."
                sortAlphabetically={false}
              >
                <SearchableSelectItem value="all">All Statuses</SearchableSelectItem>
                <SearchableSelectItem value="pending_review">Pending Review</SearchableSelectItem>
                <SearchableSelectItem value="verified_company_updated">Verified</SearchableSelectItem>
                <SearchableSelectItem value="franchisee_queried">Franchisee Queried</SearchableSelectItem>
                <SearchableSelectItem value="reverted_to_old_rate">Reverted to Old Rate</SearchableSelectItem>
              </SearchableSelect>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-slate-500" />
                Scope
              </label>
              <SearchableSelect
                value={draftFilters.scope}
                onValueChange={(v) => updateDraftFilter('scope', v || 'all')}
                placeholder="All Scopes"
                searchPlaceholder="Search scope..."
                sortAlphabetically={false}
              >
                <SearchableSelectItem value="all">All Scopes</SearchableSelectItem>
                <SearchableSelectItem value="moving_forward">Moving Forward</SearchableSelectItem>
                <SearchableSelectItem value="one_off">1-Off Only</SearchableSelectItem>
              </SearchableSelect>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5 text-slate-500" />
                Action Mode
              </label>
              <SearchableSelect
                value={draftFilters.mode}
                onValueChange={(v) => updateDraftFilter('mode', v || 'all')}
                placeholder="All Modes"
                searchPlaceholder="Search mode..."
                sortAlphabetically={false}
              >
                <SearchableSelectItem value="all">All Modes</SearchableSelectItem>
                <SearchableSelectItem value="create">Invoice Created</SearchableSelectItem>
                <SearchableSelectItem value="update">Invoice Edited</SearchableSelectItem>
              </SearchableSelect>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Search
              </label>
              <Input
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                placeholder="Company, Invoice #, Item..."
                className="h-9 bg-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-end">
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              onReset={() => resetFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={loading}
              showPendingHint
            />
          </div>
        </CardContent>
      </Card>

      {/* Rate Changes Audit Table */}
      <Card className="bg-white border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Rate Change Audit Log</h2>
            {!loading && (
              <Badge
                variant="secondary"
                className="bg-slate-100 text-slate-700 font-mono text-[11px] px-2 py-0.5 tabular-nums"
              >
                {records.length} {records.length === 1 ? 'record' : 'records'}
              </Badge>
            )}
          </div>
          {hasActiveFilters && !loading && (
            <span className="text-xs text-slate-500">Filtered view</span>
          )}
        </div>
        <Table>
          <TableHeader className="bg-slate-50/90">
            <TableRow>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 whitespace-nowrap">
                Date &amp; User
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 min-w-[170px]">
                Company
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 min-w-[120px]">
                Franchisee
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 whitespace-nowrap">
                Invoice #
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 min-w-[130px]">
                Item
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 text-right whitespace-nowrap">
                Old → New Rate
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 whitespace-nowrap">
                Live Company Rate
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 whitespace-nowrap">
                Scope
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 whitespace-nowrap">
                Status
              </TableHead>
              <TableHead className="px-3 h-10 text-xs font-semibold text-slate-700 text-right whitespace-nowrap">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={10} className="h-36 text-center text-sm text-slate-500">
                  <div className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
                    Loading rate change audit records...
                  </div>
                </TableCell>
              </TableRow>
            ) : records.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="h-36 text-center text-sm text-slate-500">
                  No invoice rate changes match the current filters.
                </TableCell>
              </TableRow>
            ) : (
              records.map((rec) => {
                const isBusy = submittingActionId === rec.id;
                const changedDate = rec.changedAt ? new Date(rec.changedAt) : null;
                const formattedDatePart = changedDate
                  ? changedDate.toLocaleDateString('en-AU', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })
                  : '—';
                const formattedTimePart = changedDate
                  ? changedDate.toLocaleTimeString('en-AU', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                  : '';
                const prevRate = Number(rec.previousRate || 0);
                const nextRate = Number(rec.newRate || 0);
                const rateDiff = nextRate - prevRate;
                const latestCheck =
                  rec.franchiseeChecks && rec.franchiseeChecks.length > 0
                    ? rec.franchiseeChecks[rec.franchiseeChecks.length - 1]
                    : null;

                return (
                  <TableRow key={rec.id} className="hover:bg-slate-50/70">
                    <TableCell className="px-3 py-3 text-xs align-top min-w-[130px]">
                      <div className="font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        {formattedDatePart}
                      </div>
                      {formattedTimePart && (
                        <div className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                          {formattedTimePart}
                        </div>
                      )}
                      <div className="text-slate-600 mt-1 break-words leading-snug">
                        {rec.changedBy}
                      </div>
                      <Badge
                        variant="outline"
                        className="mt-1.5 text-[10px] px-1.5 py-0 border-slate-200 text-slate-600 whitespace-nowrap"
                      >
                        {rec.mode === 'create' ? 'Created' : 'Edited'}
                      </Badge>
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs align-top min-w-[170px] max-w-[230px]">
                      <Link
                        href={`/companies/${encodeURIComponent(rec.companyId)}`}
                        className="font-semibold text-[#095c7b] hover:underline inline-flex items-start gap-1 max-w-full whitespace-normal break-words leading-snug"
                      >
                        <span className="break-words">{rec.companyName}</span>
                        <ExternalLink className="h-3 w-3 shrink-0 mt-0.5" />
                      </Link>
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs text-slate-700 align-top min-w-[120px] max-w-[170px] whitespace-normal break-words leading-snug">
                      {rec.franchiseeName || '—'}
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs align-top font-mono whitespace-nowrap">
                      <Link
                        href={`/companies/${encodeURIComponent(rec.companyId)}/invoices/${encodeURIComponent(rec.invoiceId)}`}
                        className="font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1"
                      >
                        #{rec.invoiceDocumentId || rec.invoiceId}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </Link>
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs font-medium text-slate-800 align-top min-w-[130px] max-w-[190px] whitespace-normal break-words leading-snug">
                      {rec.itemName}
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs text-right font-mono align-top whitespace-nowrap tabular-nums">
                      <div>
                        <span className="text-slate-500">${prevRate.toFixed(2)}</span>
                        <span className="mx-1.5 text-slate-400">→</span>
                        <span className="font-bold text-[#095c7b]">
                          ${nextRate.toFixed(2)}
                        </span>
                      </div>
                      {rateDiff !== 0 && (
                        <div
                          className={`text-[11px] mt-0.5 font-medium ${
                            rateDiff > 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {rateDiff > 0 ? '+' : '-'}${Math.abs(rateDiff).toFixed(2)}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs align-top whitespace-nowrap">
                      {rec.liveCompanyRate === null ? (
                        <span className="text-slate-400">Not on company</span>
                      ) : (
                        <div className="space-y-1">
                          <span className="font-mono font-semibold text-slate-800 tabular-nums">
                            ${rec.liveCompanyRate.toFixed(2)}
                          </span>
                          <div>
                            {rec.companyRateMatchesNew ? (
                              <Badge className="whitespace-nowrap bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] hover:bg-emerald-50">
                                Matches New
                              </Badge>
                            ) : rec.companyRateMatchesOld ? (
                              <Badge className="whitespace-nowrap bg-slate-100 text-slate-700 border-slate-200 text-[10px] hover:bg-slate-100">
                                At Old Rate
                              </Badge>
                            ) : (
                              <Badge className="whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200 text-[10px] hover:bg-amber-50">
                                Differs
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs align-top whitespace-nowrap">
                      {rec.updateRateMovingForward ? (
                        <Badge className="whitespace-nowrap bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-50">
                          Moving Forward
                        </Badge>
                      ) : (
                        <Badge className="whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-50">
                          1-Off Only
                        </Badge>
                      )}
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs align-top min-w-[130px]">
                      <div className="space-y-1">
                        {renderStatusBadge(rec.status)}
                        {rec.status === 'verified_company_updated' && rec.verifiedBy && (
                          <div className="text-[11px] text-slate-500 leading-tight">
                            by {rec.verifiedBy}
                          </div>
                        )}
                        {rec.status === 'reverted_to_old_rate' && rec.revertedBy && (
                          <div className="text-[11px] text-slate-500 leading-tight">
                            by {rec.revertedBy}
                            {rec.revertReason ? ` — "${rec.revertReason}"` : ''}
                          </div>
                        )}
                        {rec.status === 'franchisee_queried' && latestCheck && (
                          <div className="text-[11px] text-slate-500 leading-tight">
                            by {latestCheck.checkedBy}
                            {rec.franchiseeChecks && rec.franchiseeChecks.length > 1
                              ? ` (${rec.franchiseeChecks.length})`
                              : ''}
                          </div>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="px-3 py-3 text-xs text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {rec.status !== 'verified_company_updated' &&
                          rec.status !== 'reverted_to_old_rate' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void handleVerifyCompanyRate(rec)}
                              className="h-7 px-2 text-xs bg-white border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              title="Verify company-level rate"
                            >
                              <UserCheck className="h-3.5 w-3.5 mr-1" />
                              Verify
                            </Button>
                          )}

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => openCheckFranchiseeDialog(rec)}
                          className="h-7 px-2 text-xs bg-white border-sky-200 text-sky-700 hover:bg-sky-50"
                          title="Check with Franchisee"
                        >
                          <MessageSquare className="h-3.5 w-3.5 mr-1" />
                          Franchisee
                        </Button>

                        {rec.status !== 'reverted_to_old_rate' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => openRevertDialog(rec)}
                            className="h-7 px-2 text-xs bg-white border-rose-200 text-rose-700 hover:bg-rose-50"
                            title="Revert company rate back to old rate moving forward"
                          >
                            <RotateCcw className="h-3.5 w-3.5 mr-1" />
                            Revert
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Check with Franchisee Dialog */}
      <Dialog
        open={Boolean(checkDialogRecord)}
        onOpenChange={(open) => {
          if (!open) setCheckDialogRecord(null);
        }}
      >
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <Mail className="h-4 w-4 text-[#095c7b]" />
              Check with Franchisee
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Follow up with{' '}
              <strong>{checkDialogRecord?.franchiseeName || 'the franchisee'}</strong>{' '}
              regarding the rate change on{' '}
              <strong>{checkDialogRecord?.companyName}</strong> (Invoice #
              {checkDialogRecord?.invoiceDocumentId}).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-md bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div className="font-semibold text-slate-800">{checkDialogRecord?.itemName}</div>
              <div className="font-mono text-slate-600">
                ${Number(checkDialogRecord?.previousRate || 0).toFixed(2)} →{' '}
                <strong className="text-[#095c7b]">
                  ${Number(checkDialogRecord?.newRate || 0).toFixed(2)}
                </strong>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="send-franchisee-email"
                checked={checkSendEmail}
                onCheckedChange={(checked) => setCheckSendEmail(Boolean(checked))}
              />
              <label
                htmlFor="send-franchisee-email"
                className="text-xs font-medium text-slate-700 cursor-pointer"
              >
                Send confirmation email to franchisee
              </label>
            </div>

            {checkSendEmail && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  Franchisee Email
                </label>
                <Input
                  type="email"
                  value={checkFranchiseeEmail}
                  onChange={(e) => setCheckFranchiseeEmail(e.target.value)}
                  placeholder="franchisee@mailplus.com.au"
                  className="bg-white"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Follow-up Note
              </label>
              <Textarea
                value={checkNote}
                onChange={(e) => setCheckNote(e.target.value)}
                placeholder="Add context or question for the franchisee (logged to invoice & company activity)..."
                rows={3}
                className="bg-white text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCheckDialogRecord(null)}
              disabled={Boolean(submittingActionId)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleSubmitCheckFranchisee()}
              disabled={
                Boolean(submittingActionId) ||
                (checkSendEmail && !checkFranchiseeEmail.trim())
              }
              className="bg-[#095c7b] hover:bg-[#084e68] text-white"
            >
              {submittingActionId ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
              ) : null}
              {checkSendEmail ? 'Send Email & Log' : 'Log Check'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revert to Old Rate Dialog */}
      <Dialog
        open={Boolean(revertDialogRecord)}
        onOpenChange={(open) => {
          if (!open) setRevertDialogRecord(null);
        }}
      >
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <RotateCcw className="h-4 w-4" />
              Revert Company Rate to Old Rate
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              This will restore <strong>{revertDialogRecord?.itemName}</strong> on{' '}
              <strong>{revertDialogRecord?.companyName}</strong>&apos;s company &amp; lead
              records back to{' '}
              <strong className="font-mono">
                ${Number(revertDialogRecord?.previousRate || 0).toFixed(2)}
              </strong>{' '}
              so future invoices do not use{' '}
              <strong className="font-mono">
                ${Number(revertDialogRecord?.newRate || 0).toFixed(2)}
              </strong>{' '}
              moving forward.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                Reason for Reverting (Optional)
              </label>
              <Textarea
                value={revertReason}
                onChange={(e) => setRevertReason(e.target.value)}
                placeholder="e.g. Franchisee confirmed this was a 1-off adjustment only..."
                rows={3}
                className="bg-white text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRevertDialogRecord(null)}
              disabled={Boolean(submittingActionId)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleSubmitRevertRate()}
              disabled={Boolean(submittingActionId)}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {submittingActionId ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
              ) : null}
              Confirm Revert to ${Number(revertDialogRecord?.previousRate || 0).toFixed(2)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
