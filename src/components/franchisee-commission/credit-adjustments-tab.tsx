'use client';

import React, { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ChevronDown, ChevronRight, FileMinus2, Search } from 'lucide-react';
import type { CreditAdjustmentItem } from '@/lib/commission-server';

interface CreditAdjustmentsTabProps {
  items: CreditAdjustmentItem[];
  isFranchiseeView: boolean;
  gstMode: 'inc' | 'ex';
}

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(
    val || 0
  );

export function CreditAdjustmentsTab({
  items,
  isFranchiseeView,
  gstMode,
}: CreditAdjustmentsTabProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'Credit Memo' | 'Bill Credit'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter !== 'all' && item.recordType !== typeFilter) return false;
      if (!q) return true;
      return (
        item.documentNumber.toLowerCase().includes(q) ||
        item.invoiceDocumentNumber.toLowerCase().includes(q) ||
        (item.linkedCreditMemoNumber || '').toLowerCase().includes(q) ||
        (item.customerName || '').toLowerCase().includes(q) ||
        item.franchiseeName.toLowerCase().includes(q)
      );
    });
  }, [items, typeFilter, search]);

  const totalCreditMemos = useMemo(
    () =>
      items
        .filter((i) => i.recordType === 'Credit Memo')
        .reduce((s, i) => s + (gstMode === 'inc' ? i.amountIncGst : i.amountExGst), 0),
    [items, gstMode]
  );

  const totalBillCredits = useMemo(
    () =>
      items
        .filter((i) => i.recordType === 'Bill Credit')
        .reduce((s, i) => s + (gstMode === 'inc' ? i.amountIncGst : i.amountExGst), 0),
    [items, gstMode]
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FileMinus2 className="w-4 h-4 text-[#095c7b]" />
            Credit Memos &amp; Bill Credits Ledger
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {isFranchiseeView
              ? 'Customer Credit Memos and Franchisee Bill Credit adjustments applied to your territory bills and payouts.'
              : 'Full audit ledger of imported NetSuite Customer Credit Memos (AR) and Franchisee Bill Credits (AP) with GL traceability.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-xs">
            <span className="text-teal-700 font-medium">Credit Memos: </span>
            <strong className="font-mono text-teal-900">-{fmtCurrency(totalCreditMemos)}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs">
            <span className="text-amber-700 font-medium">Bill Credits: </span>
            <strong className="font-mono text-amber-900">-{fmtCurrency(totalBillCredits)}</strong>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search CM #, BC #, Invoice #, Customer..."
            className="pl-8 h-9 text-xs"
          />
        </div>
        <Select value={typeFilter} onValueChange={(v: any) => setTypeFilter(v)}>
          <SelectTrigger className="w-44 h-9 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Adjustments ({items.length})</SelectItem>
            <SelectItem value="Credit Memo">Credit Memos (AR)</SelectItem>
            <SelectItem value="Bill Credit">Bill Credits (AP)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-12 text-xs text-slate-500 border border-dashed rounded-xl">
          No Credit Memos or Bill Credits match the current filters.
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Type</TableHead>
                <TableHead>Document #</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Invoice #</TableHead>
                <TableHead>Linked CM / Customer</TableHead>
                {!isFranchiseeView && <TableHead>Territory</TableHead>}
                <TableHead>Scope</TableHead>
                <TableHead className="text-right">
                  Amount ({gstMode === 'inc' ? 'Inc-GST' : 'Ex-GST'})
                </TableHead>
                {!isFranchiseeView && <TableHead>GL Voucher</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((item) => {
                const isExpanded = expandedId === item.id;
                const displayAmt = gstMode === 'inc' ? item.amountIncGst : item.amountExGst;
                return (
                  <React.Fragment key={item.id}>
                    <TableRow
                      className="cursor-pointer hover:bg-slate-50/70"
                      onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    >
                      <TableCell className="text-slate-400">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          className={`text-[10px] ${
                            item.recordType === 'Credit Memo'
                              ? 'bg-teal-100 text-teal-800 border-teal-200'
                              : 'bg-amber-100 text-amber-800 border-amber-200'
                          }`}
                        >
                          {item.recordType}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold">
                        {item.documentNumber}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{item.creditDate || '—'}</TableCell>
                      <TableCell className="font-mono text-xs">{item.invoiceDocumentNumber}</TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {item.recordType === 'Bill Credit'
                          ? item.linkedCreditMemoNumber
                            ? `CM: ${item.linkedCreditMemoNumber}`
                            : '—'
                          : item.customerName || '—'}
                      </TableCell>
                      {!isFranchiseeView && (
                        <TableCell className="text-xs text-slate-600">
                          {item.franchiseeName || '—'}
                        </TableCell>
                      )}
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {item.creditType}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold text-rose-700">
                        -{fmtCurrency(displayAmt)}
                      </TableCell>
                      {!isFranchiseeView && (
                        <TableCell className="font-mono text-[11px] text-slate-500">
                          {item.linkedJournalEntryId || '—'}
                        </TableCell>
                      )}
                    </TableRow>

                    {isExpanded && Array.isArray(item.lines) && item.lines.length > 0 && (
                      <TableRow className="bg-slate-50/70">
                        <TableCell colSpan={isFranchiseeView ? 8 : 10} className="p-3">
                          <div className="text-[11px] font-semibold text-slate-700 mb-1.5">
                            Line-Item Breakdown
                          </div>
                          <div className="space-y-1 pl-3 border-l-2 border-[#095c7b]/30">
                            {item.lines.map((line: any, idx: number) => (
                              <div
                                key={idx}
                                className="flex flex-wrap items-center justify-between text-xs text-slate-700 gap-2"
                              >
                                <span>
                                  {line.quantity} × <strong>{line.itemName}</strong>{' '}
                                  {line.customerUnitRateExGst || line.itemRate
                                    ? `@ $${Number(line.customerUnitRateExGst || line.itemRate).toFixed(2)}`
                                    : ''}
                                  {line.effectiveCommissionPercent
                                    ? ` (${line.effectiveCommissionPercent}% comm.)`
                                    : ''}
                                </span>
                                <span className="font-mono font-semibold text-rose-700">
                                  -{fmtCurrency(line.billLineCreditExGst ?? line.amountExGst ?? 0)}{' '}
                                  ex GST
                                </span>
                              </div>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
