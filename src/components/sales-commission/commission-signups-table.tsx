'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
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

type SortField = 'signedDate' | 'quoteSentDate' | 'companyName' | 'signedUpAccountManager' | 'mrr';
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

export function CommissionSignupsTable({
  records,
  accountManagerOptions,
  isLoading,
  onLockSignupAm,
  onResetFilters,
}: CommissionSignupsTableProps) {
  const [sortField, setSortField] = useState<SortField>('signedDate');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [selectedAm, setSelectedAm] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const sortedRecords = useMemo(() => {
    const copy = [...records];
    copy.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'signedDate':
          cmp = (a.signedDate || '').localeCompare(b.signedDate || '');
          break;
        case 'quoteSentDate':
          cmp = (a.quoteSentDate || '').localeCompare(b.quoteSentDate || '');
          break;
        case 'companyName':
          cmp = a.companyName.localeCompare(b.companyName, undefined, { sensitivity: 'base' });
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

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'signedDate' || field === 'mrr' ? 'desc' : 'asc');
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

  const renderSortHeader = (label: string, field: SortField, alignRight = false) => (
    <button
      type="button"
      onClick={() => toggleSort(field)}
      className={cn(
        'inline-flex items-center gap-1 font-semibold text-xs text-slate-700 hover:text-[#095c7b] transition-colors',
        alignRight && 'ml-auto'
      )}
    >
      <span>{label}</span>
      <ArrowUpDown
        className={cn(
          'h-3.5 w-3.5',
          sortField === field ? 'text-[#095c7b]' : 'text-slate-400'
        )}
      />
    </button>
  );

  if (isLoading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-4 space-y-3">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-11 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (sortedRecords.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-10 text-center">
        <p className="text-sm font-semibold text-slate-800">
          No signed companies match these filters
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Try clearing the month, account manager, or customer name search to view all signups.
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
          <TableHeader className="bg-slate-50/90 border-b border-slate-200">
            <TableRow>
              <TableHead className="min-w-[240px]">
                {renderSortHeader('Customer', 'companyName')}
              </TableHead>
              <TableHead className="w-[115px]">
                <span className="font-semibold text-xs text-slate-700">Status</span>
              </TableHead>
              <TableHead className="w-[125px]">
                {renderSortHeader('Signed Date', 'signedDate')}
              </TableHead>
              <TableHead className="min-w-[165px]">
                {renderSortHeader('Quote Sent', 'quoteSentDate')}
              </TableHead>
              <TableHead className="min-w-[230px]">
                {renderSortHeader('Commission Owner (Quote / Signup / Resell)', 'signedUpAccountManager')}
              </TableHead>
              <TableHead className="min-w-[260px]">
                <span className="font-semibold text-xs text-slate-700">Services Signed Up</span>
              </TableHead>
              <TableHead className="w-[130px] text-right">
                {renderSortHeader('MRR (Ex-GST)', 'mrr', true)}
              </TableHead>
              <TableHead className="min-w-[205px]">
                <span className="font-semibold text-xs text-slate-700">Invoices & MRR Check</span>
              </TableHead>
              <TableHead className="min-w-[150px]">
                <span className="font-semibold text-xs text-slate-700">Lead Source</span>
              </TableHead>
              <TableHead className="w-[120px] text-right">
                <span className="font-semibold text-xs text-slate-700">Audit</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedRecords.map((row) => {
              const amChoices = Array.from(
                new Set(
                  [
                    ...accountManagerOptions,
                    row.signedUpAccountManager,
                    row.currentAccountManager,
                    row.salesRepAssigned,
                    row.leadAccountManager,
                  ].filter((v) => v && v !== 'Unassigned')
                )
              ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

              return (
                <TableRow
                  key={row.companyId}
                  className={cn(
                    'hover:bg-slate-50/80 transition-colors',
                    row.hasAmDiscrepancy && 'bg-amber-50/35'
                  )}
                >
                  <TableCell className="align-top py-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/companies/${row.companyId}`}
                          className="font-semibold text-sm text-[#095c7b] hover:underline inline-flex items-center gap-1"
                        >
                          <span className="truncate max-w-[230px]">{row.companyName}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                            {row.entityId}
                          </span>
                          {row.franchisee && (
                            <span>
                              {row.franchisee}
                              {row.state ? ` · ${row.state}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="align-top py-3">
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
                  </TableCell>

                  <TableCell className="align-top py-3 text-xs text-slate-700 tabular-nums whitespace-nowrap">
                    <div>{formatDisplayDate(row.signedDate)}</div>
                    <div className="mt-1 flex items-center gap-1">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[10px] px-1.5 py-0',
                          row.eventType === 'resell'
                            ? 'bg-sky-50 text-[#095c7b] border-sky-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        )}
                      >
                        {row.eventType === 'resell' ? 'Resell' : 'New Signup'}
                      </Badge>
                    </div>
                  </TableCell>

                  <TableCell className="align-top py-3 text-xs text-slate-700">
                    <div className="tabular-nums font-medium text-slate-800 whitespace-nowrap">
                      {formatDisplayDate(row.quoteSentDate)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 truncate max-w-[160px]">
                      {row.quoteSentBy ? `By ${row.quoteSentBy}` : '—'}
                    </div>
                  </TableCell>

                  <TableCell className="align-top py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900">
                        {row.signedUpAccountManager}
                      </span>
                      {row.isAmLocked ? (
                        <Badge
                          variant="outline"
                          className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] px-1.5 py-0 gap-1"
                        >
                          <Lock className="h-2.5 w-2.5" />
                          Locked
                        </Badge>
                      ) : row.hasAmDiscrepancy ? (
                        <Badge
                          variant="outline"
                          className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] px-1.5 py-0 gap-1"
                        >
                          <AlertTriangle className="h-2.5 w-2.5" />
                          Differs
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] px-1.5 py-0 gap-1"
                        >
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Match
                        </Badge>
                      )}
                    </div>
                    {(row.quoteSentBy || row.resellBy) && (
                      <div className="mt-1 text-[11px] text-slate-600 space-x-2">
                        {row.quoteSentBy && (
                          <span>
                            Quote: <span className="font-medium text-slate-800">{row.quoteSentBy}</span>
                          </span>
                        )}
                        {row.resellBy && (
                          <span>
                            · Resell: <span className="font-medium text-[#095c7b]">{row.resellBy}</span>
                          </span>
                        )}
                      </div>
                    )}
                    {row.hasAmDiscrepancy && (
                      <div className="mt-0.5 text-[11px] text-amber-800">
                        Current AM: <span className="font-medium">{row.currentAccountManager}</span>
                        {row.leadAccountManager && row.leadAccountManager !== row.currentAccountManager
                          ? ` · Lead: ${row.leadAccountManager}`
                          : ''}
                      </div>
                    )}
                  </TableCell>

                  <TableCell className="align-top py-3">
                    <ServiceBreakdownPopover
                      companyName={row.companyName}
                      services={row.services}
                      mrr={row.mrr}
                    />
                  </TableCell>

                  <TableCell className="align-top py-3 text-right font-semibold text-sm text-slate-900 tabular-nums whitespace-nowrap">
                    {currencyFmt.format(row.mrr)}
                  </TableCell>

                  <TableCell className="align-top py-3 text-xs">
                    {row.invoiceSummary.totalInvoices === 0 ? (
                      <div className="text-slate-400 italic">No invoices raised</div>
                    ) : (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                          <span className="font-semibold text-slate-800">
                            {row.invoiceSummary.totalInvoices} raised
                          </span>
                          <span className="text-emerald-700 font-medium">
                            · {row.invoiceSummary.paidInvoices} paid
                          </span>
                          {row.invoiceSummary.unpaidInvoices > 0 && (
                            <span className="text-amber-700 font-medium">
                              / {row.invoiceSummary.unpaidInvoices} unpaid
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          Svc: {row.invoiceSummary.serviceInvoices} · MP Prod: {row.invoiceSummary.mpProductInvoices}
                        </div>
                        <div>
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
                  </TableCell>

                  <TableCell className="align-top py-3 text-xs text-slate-600">
                    {row.customerSource || '—'}
                  </TableCell>

                  <TableCell className="align-top py-3 text-right">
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
                          {row.isAmLocked ? 'Change' : 'Confirm AM'}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-72 p-3 bg-white">
                        <div className="text-xs font-semibold text-slate-900 mb-1">
                          Lock Signup Account Manager
                        </div>
                        <p className="text-[11px] text-slate-500 mb-2.5">
                          Confirm who signed up <span className="font-medium text-slate-700">{row.companyName}</span> for commission attribution.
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
    </div>
  );
}
