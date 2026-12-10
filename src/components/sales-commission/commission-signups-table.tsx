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
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import type { SalesCommissionRecord } from '@/lib/sales-commission-types';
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

interface CommissionSignupsTableProps {
  records: SalesCommissionRecord[];
  accountManagerOptions: string[];
  isLoading: boolean;
  onLockSignupAm: (companyId: string, accountManager: string) => Promise<void>;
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
  isLoading,
  onLockSignupAm,
  onResetFilters,
}: CommissionSignupsTableProps) {
  const [sortField, setSortField] = useState<SortField>('serviceStartDate');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [selectedAm, setSelectedAm] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const sortedRecords = useMemo(() => {
    const copy = [...records];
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
  }, [records, sortField, sortDir]);

  const { totalMrr, eligibleMrr } = useMemo(() => {
    let total = 0;
    let eligible = 0;
    for (const r of sortedRecords) {
      total += r.mrr;
      if (r.invoiceSummary.commissionEligible) eligible += r.mrr;
    }
    return { totalMrr: total, eligibleMrr: eligible };
  }, [sortedRecords]);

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

  const handleSaveAm = async (companyId: string) => {
    if (!selectedAm) return;
    setSavingId(companyId);
    try {
      await onLockSignupAm(companyId, selectedAm);
      setEditingCompanyId(null);
    } finally {
      setSavingId(null);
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
      <div className="overflow-x-auto">
        <Table>
          <TableHeader className="bg-slate-50/95 border-b border-slate-200">
            <TableRow className="hover:bg-transparent">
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
              <TableHead className="min-w-[225px] py-3">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Commission & Invoices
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

              return (
                <TableRow
                  key={row.companyId}
                  className="bg-white hover:bg-slate-50/75 transition-colors"
                >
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

                  {/* 8. Commission Payout & Invoices */}
                  <TableCell className="align-top py-3.5 text-xs">
                    <div className="space-y-1.5">
                      <div>
                        {timing === 'start_month' ? (
                          <Badge
                            variant="outline"
                            className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px] px-2 py-0.5 font-semibold"
                          >
                            Commission · {formatShortMonth(row.invoiceSummary.commissionPayoutMonth)}
                          </Badge>
                        ) : timing === 'next_month' ? (
                          <Badge
                            variant="outline"
                            className="bg-sky-50 text-[#095c7b] border-sky-200 text-[11px] px-2 py-0.5 font-semibold"
                          >
                            Carryover · {formatShortMonth(row.invoiceSummary.commissionPayoutMonth)}
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="bg-slate-100 text-slate-600 border-slate-200 text-[11px] px-2 py-0.5 font-medium"
                          >
                            No M0/M1 Invoice
                          </Badge>
                        )}
                      </div>

                      {row.invoiceSummary.totalInvoices === 0 ? (
                        <div className="text-[11px] text-slate-400 italic">No invoices raised</div>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1 flex-wrap tabular-nums text-[11px] text-slate-700">
                            <span className="font-semibold">
                              {row.invoiceSummary.totalInvoices} raised
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-emerald-700 font-medium">
                              {row.invoiceSummary.paidInvoices} paid
                            </span>
                            {row.invoiceSummary.unpaidInvoices > 0 && (
                              <>
                                <span className="text-slate-300">/</span>
                                <span className="text-amber-700 font-medium">
                                  {row.invoiceSummary.unpaidInvoices} unpaid
                                </span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              Svc {row.invoiceSummary.serviceInvoices} · MP {row.invoiceSummary.mpProductInvoices}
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
                        </div>
                      )}
                    </div>
                  </TableCell>

                  {/* 9. Audit Action */}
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
                            onClick={() => handleSaveAm(row.companyId)}
                            className="h-7 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1"
                          >
                            {savingId === row.companyId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            Save
                          </Button>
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
            Eligible MRR:{' '}
            <span className="font-bold text-emerald-700">{currencyFmt.format(eligibleMrr)}</span>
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
