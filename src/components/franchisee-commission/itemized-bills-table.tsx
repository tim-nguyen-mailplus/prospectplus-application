'use client';

import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Search,
  Download,
  FileText,
  CheckCircle2,
  Clock,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  RefreshCw,
  ArrowUpDown,
} from 'lucide-react';
import { FranchiseeBill } from '@/lib/accounting-types';
import {
  formatCurrency,
  isBillPaid,
  isBillVoided,
  isBillCredited,
  getEffectiveBillPayableIncGst,
} from './commission-utils';
import { exportItemizedBillsCsv } from './commission-export';

interface ItemizedBillsTableProps {
  bills: FranchiseeBill[];
  selectedMonthLabel: string;
  franchiseeName?: string;
  isFranchiseeView: boolean;
  isCapped?: boolean;
  totalMatchingBills?: number;
  isLoading?: boolean;
  gstMode?: 'ex' | 'inc';
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  statusFilter?: 'all' | 'paid' | 'awaiting' | 'overdue';
  onStatusFilterChange?: (s: 'all' | 'paid' | 'awaiting' | 'overdue') => void;
}

export function ItemizedBillsTable({
  bills,
  selectedMonthLabel,
  franchiseeName,
  isFranchiseeView,
  isCapped = false,
  totalMatchingBills,
  isLoading = false,
  gstMode = 'ex',
  searchQuery: externalSearch,
  onSearchQueryChange,
  statusFilter: externalStatus,
  onStatusFilterChange,
}: ItemizedBillsTableProps) {
  const [internalSearch, setInternalSearch] = useState('');
  const [internalStatus, setInternalStatus] = useState<'all' | 'paid' | 'awaiting' | 'overdue'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<'customerName' | 'invoiceDate' | 'customerInvoiceSubtotalExGst' | 'billSubtotalExGst' | 'status'>('invoiceDate');
  const [sortAsc, setSortAsc] = useState(false);
  const pageSize = 50;

  const searchTerm = externalSearch !== undefined ? externalSearch : internalSearch;
  const statusFilter = externalStatus !== undefined ? externalStatus : internalStatus;

  const handleSearchChange = (val: string) => {
    if (onSearchQueryChange) {
      onSearchQueryChange(val);
    } else {
      setInternalSearch(val);
    }
  };

  const handleStatusChange = (val: 'all' | 'paid' | 'awaiting' | 'overdue') => {
    if (onStatusFilterChange) {
      onStatusFilterChange(val);
    } else {
      setInternalStatus(val);
    }
  };

  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      if (isBillVoided(b)) return false;

      // Status filter
      const isPaid = isBillPaid(b);
      if (statusFilter === 'paid' && !isPaid) return false;
      if (statusFilter === 'awaiting' && isPaid) return false;

      // Search filter
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const custName = (b.customerName || '').toLowerCase();
        const custId = String(b.customerId || '').toLowerCase();
        const compId = String((b as any).linkedCompanyId || '').toLowerCase();
        const invId = String(b.linkedInvoiceId || '').toLowerCase();
        const invDocId = String((b as any).linkedInvoiceDocumentId || '').toLowerCase();
        const billNum = String(b.billNumber || b.billDocumentNumber || b.id || '').toLowerCase();
        const franName = (b.franchiseeName || '').toLowerCase();

        return (
          custName.includes(term) ||
          custId.includes(term) ||
          compId.includes(term) ||
          invId.includes(term) ||
          invDocId.includes(term) ||
          billNum.includes(term) ||
          franName.includes(term)
        );
      }

      return true;
    });
  }, [bills, searchTerm, statusFilter]);

  // Sort bills
  const sortedBills = useMemo(() => {
    return [...filteredBills].sort((a, b) => {
      let valA: any = a[sortField];
      let valB: any = b[sortField];

      if (sortField === 'customerInvoiceSubtotalExGst') {
        valA = Number(a.customerInvoiceSubtotalExGst || 0);
        valB = Number(b.customerInvoiceSubtotalExGst || 0);
      } else if (sortField === 'billSubtotalExGst') {
        valA = Number(a.billSubtotalExGst || 0);
        valB = Number(b.billSubtotalExGst || 0);
      } else {
        valA = String(valA || '');
        valB = String(valB || '');
      }

      if (valA < valB) return sortAsc ? -1 : 1;
      if (valA > valB) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [filteredBills, sortField, sortAsc]);

  // Reset pagination when filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, bills]);

  const totalPages = Math.max(1, Math.ceil(sortedBills.length / pageSize));
  const paginatedBills = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedBills.slice(start, start + pageSize);
  }, [sortedBills, currentPage, pageSize]);

  // Aggregate totals for the filtered list
  const totals = useMemo(() => {
    let sales = 0;
    let commEx = 0;
    let commGst = 0;
    let commInc = 0;
    let retainedEx = 0;
    let paidCount = 0;
    let awaitingCount = 0;

    for (const b of filteredBills) {
      const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
      const sub = Number(b.billSubtotalExGst || 0);
      const gst = Number(b.billGstTotal || 0);
      const tot = Number(b.billTotalIncGst || 0);
      const retained = Number(b.franchisorRetainedExGst || 0);

      sales += custSub;
      commEx += sub;
      commGst += gst;
      commInc += tot;
      retainedEx += retained;

      if (isBillPaid(b)) {
        paidCount++;
      } else {
        awaitingCount++;
      }
    }

    return { sales, commEx, commGst, commInc, retainedEx, paidCount, awaitingCount };
  }, [filteredBills]);

  const toggleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false); // default descending
    }
  };

  return (
    <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden space-y-0">
      {/* Capped Warning Notice if > 6,000 bills returned */}
      {isCapped && (
        <div className="bg-blue-50/80 border-b border-blue-200 px-4 py-2.5 flex items-center justify-between text-xs text-blue-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-blue-600 shrink-0" />
            <span>
              Showing the latest <strong>{bills.length.toLocaleString()}</strong> bills out of{' '}
              <strong>{totalMatchingBills?.toLocaleString()}</strong> cumulative records. Select a specific billing month above for targeted monthly statements.
            </span>
          </div>
        </div>
      )}

      <CardHeader className="pb-3 border-b border-slate-100">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#095c7b]" />
              Itemized Customer Invoices &amp; Commission Statements
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              {isFranchiseeView
                ? `Line-item audit of customer billings, earned split commissions, and remittance clearing for ${selectedMonthLabel}.`
                : `Auditable listing of all customer invoices linked to franchisee commission bills for ${selectedMonthLabel}.`}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status Pills */}
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => handleStatusChange('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({bills.length})
              </button>
              <button
                type="button"
                onClick={() => handleStatusChange('paid')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                  statusFilter === 'paid'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                Cleared ({totals.paidCount})
              </button>
              <button
                type="button"
                onClick={() => handleStatusChange('awaiting')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                  statusFilter === 'awaiting'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-amber-700 hover:bg-amber-50'
                }`}
              >
                <Clock className="h-3 w-3" />
                Awaiting ({totals.awaitingCount})
              </button>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-60">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <Input
                placeholder="Search Customer, Inv #, Bill #..."
                value={searchTerm}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="pl-8 h-8 text-xs bg-slate-50 border-slate-200 focus:bg-white"
              />
            </div>

            {/* Export CSV Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportItemizedBillsCsv(filteredBills, selectedMonthLabel, franchiseeName, isFranchiseeView)
              }
              className="h-8 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 shrink-0 cursor-pointer shadow-xs"
            >
              <Download className="h-3.5 w-3.5 text-[#095c7b]" />
              Export Statement CSV
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                <th
                  onClick={() => toggleSort('customerName')}
                  className="py-3 px-4 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center gap-1">
                    <span>Customer &amp; Reference</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                {!isFranchiseeView && <th className="py-3 px-3">Franchisee</th>}
                <th
                  onClick={() => toggleSort('invoiceDate')}
                  className="py-3 px-3 text-center cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Invoice Date</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('customerInvoiceSubtotalExGst')}
                  className="py-3 px-3 text-right cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Customer Invoiced (Ex GST)</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-3 text-center">Split %</th>
                <th
                  onClick={() => toggleSort('billSubtotalExGst')}
                  className="py-3 px-3 text-right text-[#095c7b] cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Commission (Ex GST)</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-3 text-right">GST (10%)</th>
                <th className="py-3 px-3 text-right font-bold text-slate-900">
                  Total (Inc GST)
                </th>
                <th className="py-3 px-3 text-center">Settlement Status</th>
                <th className="py-3 px-4 text-center">Remittance Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={isFranchiseeView ? 9 : 10}
                    className="py-16 text-center text-slate-500"
                  >
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="h-5 w-5 text-[#095c7b] animate-spin" />
                      <span className="font-semibold text-xs text-slate-700">
                        Loading itemized customer bills...
                      </span>
                    </div>
                  </td>
                </tr>
              ) : paginatedBills.length === 0 ? (
                <tr>
                  <td
                    colSpan={isFranchiseeView ? 9 : 10}
                    className="py-12 text-center text-slate-400"
                  >
                    No customer invoices match the selected filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedBills.map((b) => {
                  const isCredited = isBillCredited(b);
                  const isPaid = !isCredited && isBillPaid(b);
                  const billNum = b.billNumber || b.billDocumentNumber || b.id;
                  const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
                  const commSub = Number(b.billSubtotalExGst || 0);
                  const commGst = Number(b.billGstTotal || 0);
                  const commTot = Number(b.billTotalIncGst || 0);
                  const bcInc = Number((b as any).billCreditTotalIncGst || 0);
                  const netPayableInc = getEffectiveBillPayableIncGst(b);
                  const clawbackInc = Number((b as any).postTransferClawbackIncGst || 0);

                  return (
                    <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {b.customerName || 'Direct Customer'}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] font-mono text-slate-500">
                          <span>Inv #{b.linkedInvoiceDocumentId || b.linkedInvoiceId || 'N/A'}</span>
                          {(b as any).customerInvoiceStatus && (
                            <Badge
                              variant="outline"
                              className={`text-[9px] font-sans px-1.5 py-0 ${
                                String((b as any).customerInvoiceStatus).toLowerCase().includes('paid')
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}
                            >
                              Inv: {(b as any).customerInvoiceStatus}
                            </Badge>
                          )}
                          <span>&bull;</span>
                          <span className="text-[#095c7b] font-medium">Bill #{billNum}</span>
                        </div>
                      </td>

                      {!isFranchiseeView && (
                        <td className="py-3 px-3 text-slate-700">
                          <div className="font-medium text-slate-800">{b.franchiseeName || 'Unassigned'}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {b.franchiseeId}
                          </div>
                        </td>
                      )}

                      <td className="py-3 px-3 text-center font-mono text-slate-600">
                        {b.invoiceDate || b.billingMonth || '—'}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 font-medium">
                        {formatCurrency(custSub)}
                      </td>

                      <td className="py-3 px-3 text-center font-mono tabular-nums font-bold text-[#095c7b]">
                        {Number(b.commissionRatePercent || 0).toFixed(0)}%
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#095c7b] bg-[#095c7b]/5">
                        {formatCurrency(commSub)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500">
                        {formatCurrency(commGst)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900 bg-slate-50">
                        <div>{formatCurrency(bcInc > 0 ? netPayableInc : commTot)}</div>
                        {bcInc > 0 && (
                          <div className="text-[10px] font-semibold text-rose-600">
                            Credit: -{formatCurrency(bcInc)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center space-y-1">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-semibold uppercase tracking-wider ${
                            isCredited
                              ? 'bg-teal-50 text-teal-700 border-teal-300'
                              : isPaid
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                              : 'bg-amber-50 text-amber-700 border-amber-300'
                          }`}
                        >
                          {isCredited ? (
                            <span>Credited</span>
                          ) : isPaid ? (
                            <span className="flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              Cleared
                            </span>
                          ) : (
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              Awaiting Pay
                            </span>
                          )}
                        </Badge>
                        {!isCredited && bcInc > 0 && (
                          <div>
                            <Badge variant="outline" className="text-[9px] bg-sky-50 text-sky-700 border-sky-200">
                              Partial Credit
                            </Badge>
                          </div>
                        )}
                        {clawbackInc > 0 && (
                          <div>
                            <Badge className="text-[9px] bg-rose-600 text-white">
                              Offset {formatCurrency(clawbackInc)}
                            </Badge>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center font-mono text-slate-500 text-[11px]">
                        {b.paidAt ||
                          b.paymentDate ||
                          (isPaid
                            ? 'Settled'
                            : b.dueDate
                              ? `Due: ${b.dueDate}`
                              : 'Pending')}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Table Footer Totals */}
            {filteredBills.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-100/90 text-slate-900 font-bold text-xs">
                  <td className="py-3 px-4" colSpan={isFranchiseeView ? 2 : 3}>
                    Total ({filteredBills.length} Invoices: {totals.paidCount} Cleared, {totals.awaitingCount} Awaiting)
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatCurrency(totals.sales)}
                  </td>
                  <td className="py-3 px-3 text-center font-mono">—</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#095c7b]">
                    {formatCurrency(totals.commEx)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                    {formatCurrency(totals.commGst)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                    {formatCurrency(totals.commInc)}
                  </td>
                  <td colSpan={2} className="py-3 px-4 text-center text-slate-500 font-mono text-[11px]">
                    {Math.round((totals.paidCount / filteredBills.length) * 100)}% Cleared
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredBills.length > pageSize && (
          <div className="p-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-slate-50/50">
            <span className="text-slate-600">
              Showing{' '}
              <strong>
                {((currentPage - 1) * pageSize + 1).toLocaleString()}
              </strong>{' '}
              to{' '}
              <strong>
                {Math.min(currentPage * pageSize, filteredBills.length).toLocaleString()}
              </strong>{' '}
              of <strong>{filteredBills.length.toLocaleString()}</strong> bills
            </span>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="h-8 px-2.5 text-xs bg-white border-slate-200 text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                Previous
              </Button>
              <span className="text-slate-600 px-1 font-medium font-mono text-[11px]">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="h-8 px-2.5 text-xs bg-white border-slate-200 text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
