'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { addMonths, format, parse, subMonths } from 'date-fns';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  Percent,
  RefreshCw,
  Receipt,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { PageHeader } from '@/components/ui/page-header';
import { FullScreenLoader, UnifiedLoaderCard } from '@/components/ui/loader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect, SearchableSelectOption } from '@/components/ui/searchable-select';
import { ApplyFiltersButton } from '@/components/ui/apply-filters-button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface MissingFsInvoice {
  invoiceId: string;
  invoiceDocumentID: string;
  companyId: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
  billingMonthKey: string;
  billingMonthLabel: string;
  periodStartDate: string;
  periodEndDate: string;
  invoiceDate: string;
  currentFuelSurchargePercent: number;
  currentFuelSurchargeAmount: number;
  invoiceTotal: number;
  websiteFuelSurchargePercent: number | null;
  isWebsiteRateAvailable: boolean;
  fuelSurchargeSourceMonth: string | null;
  fuelSurchargeStatus: string;
}

interface MissingFsFranchiseeGroup {
  franchiseeId: string;
  franchiseeName: string;
  invoiceCount: number;
  readyToRecalculateCount: number;
  billingMonths: string[];
  invoices: MissingFsInvoice[];
}

interface FilterState {
  month: string;
  franchiseeId: string;
}

function getDefaultBillingMonth(): string {
  const now = new Date();
  const targetDate = now.getDate() <= 14 ? subMonths(now, 1) : now;
  return format(targetDate, 'yyyy-MM');
}

function formatBillingMonthLabel(yearMonth: string): string {
  try {
    const parsed = parse(`${yearMonth}-01`, 'yyyy-MM-dd', new Date());
    return format(parsed, 'MMMM yyyy');
  } catch {
    return yearMonth;
  }
}

export default function MissingFuelSurchargeClient() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const initialFilters = useMemo<FilterState>(
    () => ({
      month: getDefaultBillingMonth(),
      franchiseeId: 'all',
    }),
    []
  );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<FilterState>(initialFilters);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [franchisees, setFranchisees] = useState<MissingFsFranchiseeGroup[]>([]);
  const [websiteRates, setWebsiteRates] = useState<
    Record<string, { monthKey: string; monthLabel: string; rate: number; isPublishedOnWebsite: boolean }>
  >({});
  const [allFranchisees, setAllFranchisees] = useState<Array<{ id: string; name: string }>>([]);
  const [totalInvoices, setTotalInvoices] = useState<number>(0);
  const [totalReadyToRecalculate, setTotalReadyToRecalculate] = useState<number>(0);
  const [expandedFranchisees, setExpandedFranchisees] = useState<Record<string, boolean>>({});
  const [recalculatingKeys, setRecalculatingKeys] = useState<Record<string, boolean>>({});
  const [selectedInvoiceKeys, setSelectedInvoiceKeys] = useState<Record<string, boolean>>({});

  const callerUid = userProfile?.uid || user?.uid || '';
  const callerRole = userProfile?.activeRole || userProfile?.role || '';
  const callerEmail = userProfile?.email || user?.email || '';

  const callerHeaders = useMemo(
    () => ({
      'x-user-uid': callerUid,
      'x-user-role': callerRole,
      'x-user-email': callerEmail,
    }),
    [callerUid, callerRole, callerEmail]
  );

  const activeFetchAbortRef = useRef<AbortController | null>(null);

  const fetchMissingFsData = useCallback(
    async (filters: FilterState, isManualRefresh = false) => {
      activeFetchAbortRef.current?.abort();
      const controller = new AbortController();
      activeFetchAbortRef.current = controller;

      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const params = new URLSearchParams();
        if (filters.month && filters.month !== 'all') {
          params.set('month', filters.month);
        }
        if (filters.franchiseeId && filters.franchiseeId !== 'all') {
          params.set('franchiseeId', filters.franchiseeId);
        }
        if (isManualRefresh) {
          params.set('refresh', '1');
        }

        const res = await fetch(`/api/invoices/missing-fuel-surcharge?${params.toString()}`, {
          headers: callerHeaders,
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data?.error || 'Failed to load missing fuel surcharge data.');
        }

        const groups: MissingFsFranchiseeGroup[] = Array.isArray(data.franchisees)
          ? data.franchisees
          : [];
        setFranchisees(groups);
        setWebsiteRates(data.websiteRates && typeof data.websiteRates === 'object' ? data.websiteRates : {});
        setAllFranchisees(Array.isArray(data.allFranchisees) ? data.allFranchisees : []);
        setTotalInvoices(Number(data.totalInvoices || 0));
        setTotalReadyToRecalculate(Number(data.totalReadyToRecalculate || 0));
        setSelectedInvoiceKeys({});

        setExpandedFranchisees((prev) => {
          const next = { ...prev };
          for (const g of groups) {
            if (next[g.franchiseeId] === undefined) {
              next[g.franchiseeId] = groups.length <= 5;
            }
          }
          return next;
        });
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        toast({
          title: 'Failed to load Missing Fuel Surcharge',
          description: err?.message || 'An unexpected error occurred.',
          variant: 'destructive',
        });
      } finally {
        if (activeFetchAbortRef.current === controller) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [callerHeaders, toast]
  );

  useEffect(() => {
    if (!callerUid) return;
    fetchMissingFsData(appliedFilters);
    return () => {
      activeFetchAbortRef.current?.abort();
    };
  }, [appliedFilters, fetchMissingFsData, callerUid]);

  // Same month options & ordering as Customer Invoicing (last 12 months + current + next month)
  const monthOptions: SearchableSelectOption[] = useMemo(() => {
    const now = new Date();
    const list: Array<{ value: string; label: string }> = [];
    for (let offset = -11; offset <= 1; offset++) {
      const d = addMonths(now, offset);
      list.push({ value: format(d, 'yyyy-MM'), label: format(d, 'MMMM yyyy') });
    }
    if (draftFilters.month && !list.some((m) => m.value === draftFilters.month)) {
      list.push({ value: draftFilters.month, label: formatBillingMonthLabel(draftFilters.month) });
    }
    return list
      .sort((a, b) => b.value.localeCompare(a.value))
      .map((m) => {
        const rateInfo = websiteRates[m.value];
        const isSet = Boolean(rateInfo?.isPublishedOnWebsite && typeof rateInfo.rate === 'number');
        return {
          value: m.value,
          label: m.label,
          badge: isSet ? `${rateInfo!.rate.toFixed(2)}% Set` : 'Not Set',
          badgeClassName: isSet
            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            : 'bg-slate-100 text-slate-600 border border-slate-200',
        };
      });
  }, [draftFilters.month, websiteRates]);

  const franchiseeOptions: SearchableSelectOption[] = useMemo(() => {
    const sorted = [...allFranchisees].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((f) => ({
        value: f.id,
        label: f.name,
        sublabel: f.id !== 'unassigned' ? `ID: ${f.id}` : undefined,
      })),
    ];
  }, [allFranchisees]);

  const handleRecalculateInvoices = async (
    targets: Array<{ companyId: string; invoiceId: string }>,
    key: string
  ) => {
    if (targets.length === 0) return;
    setRecalculatingKeys((prev) => ({ ...prev, [key]: true }));
    try {
      const res = await fetch('/api/invoices/recalculate-fuel-surcharge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...callerHeaders,
        },
        body: JSON.stringify({
          invoices: targets,
          requestorUid: userProfile?.uid || user?.uid,
          requestorName:
            userProfile?.displayName ||
            userProfile?.name ||
            user?.displayName ||
            user?.email ||
            'Administrator',
          requestorRole: userProfile?.activeRole || userProfile?.role || 'Admin',
          requestorEmail: user?.email || userProfile?.email || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'Failed to recalculate fuel surcharge.');
      }

      const succeeded = Number(data.succeededCount ?? (targets.length === 1 ? 1 : 0));
      const failed = Number(data.failedCount ?? 0);

      toast({
        title: 'Fuel Surcharge Recalculated',
        description:
          failed > 0
            ? `Updated ${succeeded} invoice(s) and synced to NetSuite. ${failed} failed.`
            : `Successfully updated ${succeeded} invoice(s) and synced to NetSuite.`,
      });

      await fetchMissingFsData(appliedFilters, true);
    } catch (err: any) {
      toast({
        title: 'Recalculation Failed',
        description: err?.message || 'Could not recalculate fuel surcharge.',
        variant: 'destructive',
      });
    } finally {
      setRecalculatingKeys((prev) => ({ ...prev, [key]: false }));
    }
  };

  const allReadyTargets = useMemo(() => {
    const list: Array<{ companyId: string; invoiceId: string }> = [];
    for (const f of franchisees) {
      for (const inv of f.invoices) {
        if (inv.isWebsiteRateAvailable) {
          list.push({ companyId: inv.companyId, invoiceId: inv.invoiceId });
        }
      }
    }
    return list;
  }, [franchisees]);

  const getSelectionKey = (companyId: string, invoiceId: string) => `${companyId}::${invoiceId}`;

  const selectedTargets = useMemo(() => {
    return allReadyTargets.filter((t) => selectedInvoiceKeys[getSelectionKey(t.companyId, t.invoiceId)]);
  }, [allReadyTargets, selectedInvoiceKeys]);

  const toggleInvoiceSelection = (companyId: string, invoiceId: string, checked: boolean) => {
    const key = getSelectionKey(companyId, invoiceId);
    setSelectedInvoiceKeys((prev) => {
      if (!checked) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: true };
    });
  };

  const toggleTargetsSelection = (
    targets: Array<{ companyId: string; invoiceId: string }>,
    checked: boolean
  ) => {
    setSelectedInvoiceKeys((prev) => {
      const next = { ...prev };
      for (const t of targets) {
        const key = getSelectionKey(t.companyId, t.invoiceId);
        if (checked) {
          next[key] = true;
        } else {
          delete next[key];
        }
      }
      return next;
    });
  };

  const isBulkBusy = Boolean(recalculatingKeys['bulk_selected'] || recalculatingKeys['bulk_all']);

  const toggleFranchisee = (id: string) => {
    setExpandedFranchisees((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading && franchisees.length === 0) {
    return (
      <FullScreenLoader message="Scanning invoices & checking live MailPlus surcharge rates..." />
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8 space-y-6">
      <PageHeader
        title="Missing Fuel Surcharge"
        description="Franchisees with invoices created before the billing month's Fuel Surcharge was published on the MailPlus website. Once the rate is set on the website, recalculate invoices here to update totals and sync to NetSuite."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="bg-white hover:bg-slate-50"
              onClick={() => fetchMissingFsData(appliedFilters, true)}
              disabled={refreshing || loading}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh Website FS
            </Button>
            {totalReadyToRecalculate > 0 && (
              <Button
                size="sm"
                className="bg-[#095c7b] hover:bg-[#074a63] text-white"
                onClick={() => handleRecalculateInvoices(allReadyTargets, 'bulk_all')}
                disabled={Boolean(recalculatingKeys['bulk_all'])}
              >
                {recalculatingKeys['bulk_all'] ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Percent className="h-4 w-4 mr-2" />
                )}
                Recalculate All Ready ({totalReadyToRecalculate})
              </Button>
            )}
          </div>
        }
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Affected Franchisees</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">{franchisees.length}</p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-amber-50 flex items-center justify-center text-amber-600">
              <Building2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Affected Invoices</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">{totalInvoices}</p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700">
              <Receipt className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Ready to Recalculate</p>
              <p className="text-2xl font-semibold text-emerald-700 mt-1">
                {totalReadyToRecalculate}
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Staged Filter Bar */}
      <Card className="bg-white border-slate-200 shadow-sm">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                Billing Month
              </label>
              <SearchableSelect
                value={draftFilters.month}
                onValueChange={(val) => updateDraftFilter('month', val)}
                options={monthOptions}
                placeholder="Select billing month"
                searchPlaceholder="Search month..."
                sortAlphabetically={false}
                triggerClassName="h-10 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-slate-500" />
                Franchisee
              </label>
              <SearchableSelect
                value={draftFilters.franchiseeId}
                onValueChange={(val) => updateDraftFilter('franchiseeId', val)}
                options={franchiseeOptions}
                placeholder="Select franchisee"
                searchPlaceholder="Search franchisee..."
                triggerClassName="h-10 text-sm"
              />
            </div>

            <div className="flex items-center justify-start md:justify-end">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={loading || refreshing}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main Franchisee List */}
      {loading ? (
        <UnifiedLoaderCard
          mode="inline"
          minHeight="min-h-[45vh]"
          message="Scanning invoices & checking live MailPlus surcharge rates..."
        />
      ) : franchisees.length === 0 ? (
        <Card className="bg-white border-slate-200 shadow-sm">
          <CardContent className="py-14 flex flex-col items-center justify-center text-center gap-2">
            <CheckCircle2 className="h-10 w-10 text-emerald-600" />
            <h3 className="text-base font-semibold text-slate-900">
              No Franchisees Missing Fuel Surcharge
            </h3>
            <p className="text-sm text-slate-500 max-w-md">
              All eligible customer invoices for the selected filters have the published website Fuel Surcharge rate applied.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {allReadyTargets.length > 0 && (
            <Card className="bg-white border-slate-200 shadow-sm">
              <CardContent className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Checkbox
                    id="select-all-ready-invoices"
                    checked={
                      selectedTargets.length === allReadyTargets.length
                        ? true
                        : selectedTargets.length > 0
                          ? 'indeterminate'
                          : false
                    }
                    onCheckedChange={(checked) =>
                      toggleTargetsSelection(allReadyTargets, Boolean(checked))
                    }
                    disabled={isBulkBusy}
                    aria-label="Select all ready invoices"
                  />
                  <label
                    htmlFor="select-all-ready-invoices"
                    className="text-sm font-medium text-slate-700 cursor-pointer select-none"
                  >
                    Select all ready invoices ({allReadyTargets.length})
                  </label>
                  <span
                    role="status"
                    aria-atomic="true"
                    className="text-xs text-slate-500"
                  >
                    {selectedTargets.length > 0
                      ? `${selectedTargets.length} of ${allReadyTargets.length} ready invoices selected`
                      : 'Select invoices to recalculate and sync to NetSuite'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {selectedTargets.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedInvoiceKeys({})}
                      disabled={isBulkBusy}
                      className="text-slate-600 hover:text-slate-900"
                    >
                      Clear
                    </Button>
                  )}
                  <Button
                    size="sm"
                    className="bg-[#095c7b] hover:bg-[#074a63] text-white"
                    disabled={selectedTargets.length === 0 || isBulkBusy}
                    onClick={() => handleRecalculateInvoices(selectedTargets, 'bulk_selected')}
                  >
                    {recalculatingKeys['bulk_selected'] ? (
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Percent className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Recalculate Selected ({selectedTargets.length})
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {franchisees.map((group) => {
            const isExpanded = Boolean(expandedFranchisees[group.franchiseeId]);
            const readyTargets = group.invoices
              .filter((inv) => inv.isWebsiteRateAvailable)
              .map((inv) => ({ companyId: inv.companyId, invoiceId: inv.invoiceId }));
            const bulkKey = `fran_${group.franchiseeId}`;
            const groupSelectedCount = readyTargets.filter(
              (t) => selectedInvoiceKeys[getSelectionKey(t.companyId, t.invoiceId)]
            ).length;
            const groupAllSelected =
              readyTargets.length > 0 && groupSelectedCount === readyTargets.length;
            const groupSomeSelected =
              groupSelectedCount > 0 && groupSelectedCount < readyTargets.length;

            return (
              <Card key={group.franchiseeId} className="bg-white border-slate-200 shadow-sm overflow-hidden">
                <CardHeader
                  className="py-3.5 px-4 cursor-pointer hover:bg-slate-50/80 transition-colors border-b border-slate-100"
                  onClick={() => toggleFranchisee(group.franchiseeId)}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                      )}
                      <div>
                        <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                          {group.franchiseeName}
                          <Badge variant="secondary" className="font-normal text-xs">
                            {group.invoiceCount} {group.invoiceCount === 1 ? 'invoice' : 'invoices'}
                          </Badge>
                        </CardTitle>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Billing Months: {group.billingMonths.join(', ')}
                        </p>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {group.readyToRecalculateCount > 0 ? (
                        <Button
                          size="sm"
                          className="bg-[#095c7b] hover:bg-[#074a63] text-white"
                          onClick={() => handleRecalculateInvoices(readyTargets, bulkKey)}
                          disabled={Boolean(recalculatingKeys[bulkKey])}
                        >
                          {recalculatingKeys[bulkKey] ? (
                            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                          ) : (
                            <Percent className="h-3.5 w-3.5 mr-1.5" />
                          )}
                          Recalculate Ready ({group.readyToRecalculateCount})
                        </Button>
                      ) : (
                        <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50">
                          <AlertTriangle className="h-3 w-3 mr-1" />
                          Awaiting Website FS
                        </Badge>
                      )}
                    </div>
                  </div>
                </CardHeader>

                {isExpanded && (
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-slate-50/60">
                            <TableHead className="w-10 text-center">
                              <Checkbox
                                checked={
                                  groupAllSelected
                                    ? true
                                    : groupSomeSelected
                                      ? 'indeterminate'
                                      : false
                                }
                                onCheckedChange={(checked) =>
                                  toggleTargetsSelection(readyTargets, Boolean(checked))
                                }
                                disabled={readyTargets.length === 0 || isBulkBusy}
                                aria-label={`Select all ready invoices for ${group.franchiseeName}`}
                              />
                            </TableHead>
                            <TableHead className="text-xs">Invoice #</TableHead>
                            <TableHead className="text-xs">Customer</TableHead>
                            <TableHead className="text-xs">Billing Month</TableHead>
                            <TableHead className="text-xs">Applied FS</TableHead>
                            <TableHead className="text-xs">Website FS</TableHead>
                            <TableHead className="text-xs text-right">Current Total</TableHead>
                            <TableHead className="text-xs text-right">Action</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {group.invoices.map((inv) => {
                            const rowKey = `inv_${inv.companyId}_${inv.invoiceId}`;
                            const isRecalculating = Boolean(recalculatingKeys[rowKey]);
                            const isRowSelected = Boolean(
                              selectedInvoiceKeys[getSelectionKey(inv.companyId, inv.invoiceId)]
                            );

                            return (
                              <TableRow
                                key={rowKey}
                                className={isRowSelected ? 'bg-[#095c7b]/5' : undefined}
                              >
                                <TableCell className="w-10 text-center">
                                  <Checkbox
                                    checked={isRowSelected}
                                    onCheckedChange={(checked) =>
                                      toggleInvoiceSelection(
                                        inv.companyId,
                                        inv.invoiceId,
                                        Boolean(checked)
                                      )
                                    }
                                    disabled={!inv.isWebsiteRateAvailable || isBulkBusy || isRecalculating}
                                    aria-label={`Select invoice ${inv.invoiceDocumentID}`}
                                    title={
                                      inv.isWebsiteRateAvailable
                                        ? 'Select for bulk recalculation'
                                        : 'Awaiting published website rate'
                                    }
                                  />
                                </TableCell>
                                <TableCell className="font-medium text-sm">
                                  <Link
                                    href={`/companies/${inv.companyId}`}
                                    className="text-[#095c7b] hover:underline inline-flex items-center gap-1"
                                  >
                                    {inv.invoiceDocumentID}
                                    <ExternalLink className="h-3 w-3" />
                                  </Link>
                                </TableCell>
                                <TableCell className="text-sm text-slate-700">
                                  {inv.companyName}
                                </TableCell>
                                <TableCell className="text-sm text-slate-600">
                                  {inv.billingMonthLabel}
                                </TableCell>
                                <TableCell className="text-sm">
                                  <span className="font-medium text-amber-700">
                                    {inv.currentFuelSurchargePercent.toFixed(2)}%
                                  </span>
                                  {inv.fuelSurchargeSourceMonth && (
                                    <span className="block text-[11px] text-slate-400">
                                      from {inv.fuelSurchargeSourceMonth}
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="text-sm">
                                  {inv.isWebsiteRateAvailable && inv.websiteFuelSurchargePercent !== null ? (
                                    <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50">
                                      {inv.websiteFuelSurchargePercent.toFixed(2)}% Published
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline" className="text-slate-500">
                                      Not Set Yet
                                    </Badge>
                                  )}
                                </TableCell>
                                <TableCell className="text-sm text-right font-medium">
                                  ${inv.invoiceTotal.toFixed(2)}
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button
                                    size="sm"
                                    variant={inv.isWebsiteRateAvailable ? 'default' : 'outline'}
                                    className={
                                      inv.isWebsiteRateAvailable
                                        ? 'bg-[#095c7b] hover:bg-[#074a63] text-white'
                                        : ''
                                    }
                                    disabled={!inv.isWebsiteRateAvailable || isRecalculating}
                                    onClick={() =>
                                      handleRecalculateInvoices(
                                        [{ companyId: inv.companyId, invoiceId: inv.invoiceId }],
                                        rowKey
                                      )
                                    }
                                  >
                                    {isRecalculating ? (
                                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                                    )}
                                    Recalculate FS
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
