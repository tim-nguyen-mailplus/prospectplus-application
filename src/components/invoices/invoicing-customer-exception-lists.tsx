'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  CheckCircle2,
  Download,
  Info,
  Search,
  UserMinus,
} from 'lucide-react';
import {
  buildCancellationRequestsCsv,
  buildNotInvoicedCsv,
  type CancellationCustomerExportItem,
  type NotInvoicedCustomerReportItem,
} from '@/lib/invoicing-completion-reporting';
import type { CancellationCsStage, FranchiseeCompletionRow } from '@/lib/invoicing-completion-utils';

export type ExceptionDialogTab = 'not_invoiced' | 'cancellations';

type NotInvoicedSortCol =
  | 'companyName'
  | 'franchiseeName'
  | 'partnerProgram'
  | 'reason'
  | 'notes';

type CancelSortCol =
  | 'companyName'
  | 'franchiseeName'
  | 'cancellationDate'
  | 'cancellationReason'
  | 'csStageLabel'
  | 'csProcessedBy';

function compareText(a?: string | null, b?: string | null, dir: 1 | -1 = 1): number {
  const sa = String(a || '').trim();
  const sb = String(b || '').trim();
  if (!sa && sb) return 1;
  if (sa && !sb) return -1;
  return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' }) * dir;
}

interface InvoicingCustomerExceptionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab: ExceptionDialogTab;
  initialNoServicesOnly?: boolean;
  billingMonth: string;
  billingMonthLabel: string;
  notInvoicedCustomers: NotInvoicedCustomerReportItem[];
  completedRows: FranchiseeCompletionRow[];
  isLoadingNotInvoiced: boolean;
  isLoadingCancellations: boolean;
  canExportLabel: string;
  onExportCsv: (csvContent: string, filename: string, reportTitle: string) => void;
}

function getReasonBadgeClass(reason: NotInvoicedCustomerReportItem['reason']): string {
  switch (reason) {
    case 'No Services':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    case 'Accounts Assistance':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Sales Follow-Up':
      return 'bg-sky-50 text-[#095c7b] border-sky-200';
    case 'Uninvoiced':
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200';
  }
}

function getCsStageBadgeClass(stage?: CancellationCsStage | null): string {
  switch (stage) {
    case 'saved':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'cancelled':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'scheduled':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'in_progress':
      return 'bg-sky-50 text-[#095c7b] border-sky-200';
    case 'pending':
    default:
      return 'bg-amber-50 text-amber-800 border-amber-200';
  }
}

export function InvoicingCustomerExceptionDialog({
  open,
  onOpenChange,
  initialTab,
  initialNoServicesOnly = false,
  billingMonth,
  billingMonthLabel,
  notInvoicedCustomers,
  completedRows,
  isLoadingNotInvoiced,
  isLoadingCancellations,
  canExportLabel,
  onExportCsv,
}: InvoicingCustomerExceptionDialogProps) {
  const [activeTab, setActiveTab] = useState<ExceptionDialogTab>(initialTab);
  const [noServicesOnly, setNoServicesOnly] = useState<boolean>(initialNoServicesOnly);
  const [localSearch, setLocalSearch] = useState('');
  const [notInvSortCol, setNotInvSortCol] = useState<NotInvoicedSortCol>('franchiseeName');
  const [notInvSortDir, setNotInvSortDir] = useState<'asc' | 'desc'>('asc');
  const [cancelSortCol, setCancelSortCol] = useState<CancelSortCol>('franchiseeName');
  const [cancelSortDir, setCancelSortDir] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setNoServicesOnly(initialNoServicesOnly);
      setLocalSearch('');
    }
  }, [open, initialTab, initialNoServicesOnly]);

  const cancellationItems = useMemo(() => {
    const items: Array<
      CancellationCustomerExportItem & { csStage?: CancellationCsStage | null }
    > = [];
    for (const row of completedRows) {
      if (!row.isCompleted) continue;
      for (const c of row.cancelledCustomers) {
        items.push({
          companyId: c.companyId,
          companyName: c.companyName,
          entityId: c.entityId || null,
          franchiseeName: row.franchiseeName,
          state: row.state,
          cancellationDate: c.cancellationDate || null,
          cancellationReason: c.cancellationReason || c.issueReason || c.notes || null,
          csStageLabel: c.csStageLabel || 'Awaiting CS Review',
          csStage: c.csStage || 'pending',
          csProcessedBy: c.csProcessedBy || null,
          csSaveStrategy: c.csSaveStrategy || null,
        });
      }
    }
    return items.sort(
      (a, b) =>
        a.franchiseeName.localeCompare(b.franchiseeName, undefined, { numeric: true }) ||
        a.companyName.localeCompare(b.companyName, undefined, { numeric: true })
    );
  }, [completedRows]);

  const query = localSearch.trim().toLowerCase();

  const filteredNotInvoiced = useMemo(() => {
    const base = noServicesOnly
      ? notInvoicedCustomers.filter((item) => item.reason === 'No Services')
      : notInvoicedCustomers;
    const filtered = !query
      ? base
      : base.filter((item) =>
          [item.companyName, item.franchiseeName, item.partnerProgram, item.reason, item.notes]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(query)
        );
    const dir = notInvSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const cmp = compareText(a[notInvSortCol], b[notInvSortCol], dir);
      if (cmp !== 0) return cmp;
      return compareText(a.companyName, b.companyName, 1);
    });
  }, [notInvoicedCustomers, noServicesOnly, query, notInvSortCol, notInvSortDir]);

  const filteredCancellations = useMemo(() => {
    const filtered = !query
      ? cancellationItems
      : cancellationItems.filter((item) =>
          [
            item.companyName,
            item.franchiseeName,
            item.cancellationReason,
            item.csStageLabel,
            item.csProcessedBy,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(query)
        );
    const dir = cancelSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const cmp = compareText(a[cancelSortCol], b[cancelSortCol], dir);
      if (cmp !== 0) return cmp;
      return compareText(a.companyName, b.companyName, 1);
    });
  }, [cancellationItems, query, cancelSortCol, cancelSortDir]);

  const handleNotInvSort = (col: NotInvoicedSortCol) => {
    if (notInvSortCol === col) {
      setNotInvSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setNotInvSortCol(col);
    setNotInvSortDir('asc');
  };

  const handleCancelSort = (col: CancelSortCol) => {
    if (cancelSortCol === col) {
      setCancelSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setCancelSortCol(col);
    setCancelSortDir(col === 'cancellationDate' ? 'desc' : 'asc');
  };

  const renderSortIcon = (active: boolean, dir: 'asc' | 'desc') => {
    if (!active) {
      return (
        <ArrowUpDown
          className="h-3 w-3 text-slate-400 opacity-60 group-hover:opacity-100 transition-opacity"
          aria-hidden="true"
        />
      );
    }
    return dir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
    );
  };

  const handleExportActiveList = () => {
    if (activeTab === 'not_invoiced') {
      if (filteredNotInvoiced.length === 0) return;
      const csv = buildNotInvoicedCsv(filteredNotInvoiced);
      const suffix = noServicesOnly ? 'no-services' : 'not-invoiced';
      const title = noServicesOnly
        ? `Customers With No Services (${billingMonth})`
        : `Customers Not Invoiced (${billingMonth})`;
      onExportCsv(csv, `customers-${suffix}-${billingMonth}.csv`, title);
      return;
    }

    if (filteredCancellations.length === 0) return;
    const csv = buildCancellationRequestsCsv(filteredCancellations);
    onExportCsv(
      csv,
      `customers-requested-to-cancel-${billingMonth}.csv`,
      `Customers Requested to Cancel (${billingMonth})`
    );
  };

  const isExportDisabled =
    activeTab === 'not_invoiced'
      ? isLoadingNotInvoiced || filteredNotInvoiced.length === 0
      : isLoadingCancellations || filteredCancellations.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[85vh] flex flex-col p-0 gap-0 bg-white overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-slate-200 space-y-1">
          <DialogTitle className="text-lg font-semibold text-[#1A3D33]">
            {activeTab === 'not_invoiced'
              ? noServicesOnly
                ? 'Customers With No Services'
                : 'Customers Not Invoiced'
              : 'Customers Requested to Cancel'}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Completed franchisees for {billingMonthLabel}. Scroll to review or export the list to CSV.
          </DialogDescription>
        </DialogHeader>

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-slate-200 bg-slate-50/70">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Customer exception lists"
              className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'not_invoiced'}
                onClick={() => setActiveTab('not_invoiced')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === 'not_invoiced'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserMinus className="h-3.5 w-3.5" />
                <span>Not Invoiced</span>
                <span
                  className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    activeTab === 'not_invoiced'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {isLoadingNotInvoiced ? '…' : filteredNotInvoiced.length}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'cancellations'}
                onClick={() => setActiveTab('cancellations')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === 'cancellations'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Ban className="h-3.5 w-3.5" />
                <span>Requested to Cancel</span>
                <span
                  className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    activeTab === 'cancellations'
                      ? 'bg-white/20 text-white'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {isLoadingCancellations ? '…' : filteredCancellations.length}
                </span>
              </button>
            </div>

            {activeTab === 'not_invoiced' && (
              <button
                type="button"
                onClick={() => setNoServicesOnly((prev) => !prev)}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  noServicesOnly
                    ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b]'
                    : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                }`}
              >
                No Services Only
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Filter customer, franchisee..."
                aria-label="Filter customer list"
                className="h-8 pl-8 text-xs bg-white"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportActiveList}
              disabled={isExportDisabled}
              className="h-8 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {canExportLabel}
            </Button>
          </div>
        </div>

        {/* Scrollable List Body */}
        <div className="flex-1 overflow-y-auto min-h-[260px]">
          {activeTab === 'not_invoiced' && !isLoadingNotInvoiced && (() => {
            const productInvoicedCount = filteredNotInvoiced.filter((i) => i.hasInvoiceForMonth).length;
            if (productInvoicedCount === 0) return null;
            return (
              <div className="flex items-start gap-2.5 border-b border-emerald-200/80 bg-emerald-50/60 px-6 py-2.5 text-xs text-emerald-900">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span>
                  <strong className="font-semibold tabular-nums">{productInvoicedCount}</strong>{' '}
                  {productInvoicedCount === 1 ? 'customer' : 'customers'} marked &ldquo;No Services&rdquo; also
                  received an invoice (e.g. MP Products) this month — counted under{' '}
                  <strong className="font-semibold">Customers Invoiced</strong> in the Customer Outcomes chart.
                </span>
              </div>
            );
          })()}
          {activeTab === 'not_invoiced' ? (
            <Table>
              <TableHeader className="sticky top-0 bg-slate-50/95 z-10">
                <TableRow className="hover:bg-slate-50/95">
                  <TableHead
                    aria-sort={notInvSortCol === 'companyName' ? (notInvSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleNotInvSort('companyName')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Customer</span>
                      {renderSortIcon(notInvSortCol === 'companyName', notInvSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={notInvSortCol === 'franchiseeName' ? (notInvSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleNotInvSort('franchiseeName')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Franchisee</span>
                      {renderSortIcon(notInvSortCol === 'franchiseeName', notInvSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={notInvSortCol === 'partnerProgram' ? (notInvSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleNotInvSort('partnerProgram')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Partner Program</span>
                      {renderSortIcon(notInvSortCol === 'partnerProgram', notInvSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={notInvSortCol === 'reason' ? (notInvSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleNotInvSort('reason')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Reason / Status</span>
                      {renderSortIcon(notInvSortCol === 'reason', notInvSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={notInvSortCol === 'notes' ? (notInvSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleNotInvSort('notes')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Notes</span>
                      {renderSortIcon(notInvSortCol === 'notes', notInvSortDir)}
                    </button>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoadingNotInvoiced ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <TableRow key={idx}>
                      <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-48" /></TableCell>
                    </TableRow>
                  ))
                ) : filteredNotInvoiced.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-32 text-center text-xs text-slate-500">
                      No matching customers found for {billingMonthLabel}.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredNotInvoiced.map((item, idx) => (
                    <TableRow key={`${item.franchiseeName}-${item.companyId}-${idx}`} className="hover:bg-slate-50/70">
                      <TableCell className="text-xs font-medium">
                        {item.companyId ? (
                          <Link
                            href={`/companies/${encodeURIComponent(item.companyId)}`}
                            className="text-[#095c7b] hover:underline"
                          >
                            {item.companyName}
                          </Link>
                        ) : (
                          <span className="text-slate-900">{item.companyName}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {item.franchiseeName}
                        {item.state ? <span className="text-slate-400"> · {item.state}</span> : null}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{item.partnerProgram}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className={`text-[11px] ${getReasonBadgeClass(item.reason)}`}>
                            {item.reason}
                          </Badge>
                          {item.hasInvoiceForMonth && (
                            <Badge
                              variant="outline"
                              className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] gap-1"
                            >
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              Invoiced{item.invoicedTypes && item.invoicedTypes.length > 0 ? ` (${item.invoicedTypes.join(', ')})` : ''}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 max-w-[280px] truncate" title={item.notes}>
                        {item.notes || '—'}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-slate-50/95 z-10">
                <TableRow className="hover:bg-slate-50/95">
                  <TableHead
                    aria-sort={cancelSortCol === 'companyName' ? (cancelSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleCancelSort('companyName')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Customer</span>
                      {renderSortIcon(cancelSortCol === 'companyName', cancelSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={cancelSortCol === 'franchiseeName' ? (cancelSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleCancelSort('franchiseeName')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Franchisee</span>
                      {renderSortIcon(cancelSortCol === 'franchiseeName', cancelSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={cancelSortCol === 'cancellationDate' ? (cancelSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleCancelSort('cancellationDate')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Effective Date</span>
                      {renderSortIcon(cancelSortCol === 'cancellationDate', cancelSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={cancelSortCol === 'cancellationReason' ? (cancelSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleCancelSort('cancellationReason')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>Reason</span>
                      {renderSortIcon(cancelSortCol === 'cancellationReason', cancelSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={cancelSortCol === 'csStageLabel' ? (cancelSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleCancelSort('csStageLabel')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>CS Stage</span>
                      {renderSortIcon(cancelSortCol === 'csStageLabel', cancelSortDir)}
                    </button>
                  </TableHead>
                  <TableHead
                    aria-sort={cancelSortCol === 'csProcessedBy' ? (cancelSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="text-xs font-semibold text-slate-700"
                  >
                    <button
                      type="button"
                      onClick={() => handleCancelSort('csProcessedBy')}
                      className="group inline-flex items-center gap-1 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5"
                    >
                      <span>CS Owner</span>
                      {renderSortIcon(cancelSortCol === 'csProcessedBy', cancelSortDir)}
                    </button>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoadingCancellations ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <TableRow key={idx}>
                      <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                    </TableRow>
                  ))
                ) : filteredCancellations.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-xs text-slate-500">
                      No customers requested to cancel in {billingMonthLabel}.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredCancellations.map((item, idx) => (
                    <TableRow key={`${item.franchiseeName}-${item.companyId}-${idx}`} className="hover:bg-slate-50/70">
                      <TableCell className="text-xs font-medium">
                        {item.companyId ? (
                          <Link
                            href={`/companies/${encodeURIComponent(item.companyId)}`}
                            className="text-[#095c7b] hover:underline"
                          >
                            {item.companyName}
                          </Link>
                        ) : (
                          <span className="text-slate-900">{item.companyName}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {item.franchiseeName}
                        {item.state ? <span className="text-slate-400"> · {item.state}</span> : null}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {item.cancellationDate || '—'}
                      </TableCell>
                      <TableCell
                        className="text-xs text-slate-600 max-w-[220px] truncate"
                        title={item.cancellationReason || ''}
                      >
                        {item.cancellationReason || '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={`text-[11px] ${getCsStageBadgeClass(item.csStage)}`}>
                          {item.csStageLabel || 'Awaiting CS Review'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {item.csProcessedBy || <span className="text-slate-400">Unassigned</span>}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>

        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-500">
          <span className="tabular-nums">
            {activeTab === 'not_invoiced'
              ? `${filteredNotInvoiced.length} customer${filteredNotInvoiced.length === 1 ? '' : 's'}`
              : `${filteredCancellations.length} cancellation request${filteredCancellations.length === 1 ? '' : 's'}`}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
