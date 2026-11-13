'use client';

import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Search,
  Download,
  Users,
  TrendingUp,
  TrendingDown,
  ArrowRight,
} from 'lucide-react';
import {
  FranchiseeLeagueRow,
  formatCurrency,
} from './commission-utils';
import { exportFranchiseeLeagueCsv } from './commission-export';

interface FranchiseeLeagueTableProps {
  rows: FranchiseeLeagueRow[];
  selectedMonth: string;
  selectedMonthLabel: string;
  onSelectFranchisee: (franchiseeId: string) => void;
}

export function FranchiseeLeagueTable({
  rows,
  selectedMonthLabel,
  onSelectFranchisee,
}: FranchiseeLeagueTableProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const filteredRows = useMemo(() => {
    if (!searchTerm.trim()) return rows;
    const term = searchTerm.toLowerCase();
    return rows.filter(
      (r) =>
        r.franchiseeName.toLowerCase().includes(term) ||
        r.franchiseeId.toLowerCase().includes(term)
    );
  }, [rows, searchTerm]);

  // Aggregate totals for the filtered league table
  const totals = useMemo(() => {
    let sales = 0;
    let commEx = 0;
    let commInc = 0;
    let paidInc = 0;
    let awaitingInc = 0;
    let margin = 0;
    let paidBills = 0;
    let totalBills = 0;

    for (const r of filteredRows) {
      sales += r.customerInvoicedExGst;
      commEx += r.totalCommissionExGst;
      commInc += r.totalCommissionIncGst;
      paidInc += r.paidCommissionIncGst;
      awaitingInc += r.awaitingCommissionIncGst;
      margin += r.franchisorRetainedExGst;
      paidBills += r.paidBillsCount;
      totalBills += r.billsCount;
    }

    return {
      sales,
      commEx,
      commInc,
      paidInc,
      awaitingInc,
      margin,
      paidBills,
      totalBills,
    };
  }, [filteredRows]);

  return (
    <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
      <CardHeader className="pb-3 border-b border-slate-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#095c7b]" />
              Franchise Network Commission League — {selectedMonthLabel}
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Comparative analysis of all operating franchisees. Click any franchisee to inspect their itemized customer statement.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <Input
                placeholder="Search Franchisee Name or ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-8 h-8 text-xs bg-slate-50 border-slate-200 focus:bg-white"
              />
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => exportFranchiseeLeagueCsv(filteredRows, selectedMonthLabel)}
              className="h-8 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-[#095c7b]" />
              Export CSV
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                <th className="py-3 px-4">Franchisee</th>
                <th className="py-3 px-3 text-center">Split %</th>
                <th className="py-3 px-3 text-center">Bills (Paid/Total)</th>
                <th className="py-3 px-3 text-right">Customer Sales (Ex GST)</th>
                <th className="py-3 px-3 text-right text-[#095c7b]">
                  Commission (Ex GST)
                </th>
                <th className="py-3 px-3 text-right text-emerald-700">Paid (Inc GST)</th>
                <th className="py-3 px-3 text-right text-amber-700">Awaiting (Inc GST)</th>
                <th className="py-3 px-3 text-right text-slate-700">
                  MailPlus Margin
                </th>
                <th className="py-3 px-3 text-right">MoM Growth</th>
                <th className="py-3 px-4 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-400">
                    No franchisees found matching your search.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const mom = r.momCommissionDelta;
                  return (
                    <tr
                      key={r.franchiseeId}
                      className="hover:bg-slate-50/80 transition-colors group cursor-pointer"
                      onClick={() => onSelectFranchisee(r.franchiseeId)}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span>{r.franchiseeName}</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          ID: {r.franchiseeId}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-[#095c7b] font-bold">
                        {r.defaultCommissionRatePercent}%
                      </td>
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600">
                        {r.paidBillsCount} / {r.billsCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(r.customerInvoicedExGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#095c7b] bg-[#095c7b]/5">
                        {formatCurrency(r.totalCommissionExGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 bg-emerald-50/40">
                        {formatCurrency(r.paidCommissionIncGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-amber-700 bg-amber-50/40">
                        {formatCurrency(r.awaitingCommissionIncGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(r.franchisorRetainedExGst)}{' '}
                        <span className="text-[10px] text-slate-400">
                          ({r.retainedMarginPercent}%)
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {mom.delta !== 0 ? (
                          <span
                            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[11px] font-semibold font-mono tabular-nums ${
                              mom.isPositive
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                          >
                            {mom.isPositive ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {mom.formattedPercent}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-mono text-[11px]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFranchisee(r.franchiseeId);
                          }}
                          className="h-7 text-xs text-[#095c7b] hover:text-[#095c7b] hover:bg-[#095c7b]/10 gap-1"
                        >
                          Statement
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Table Footer Totals */}
            {filteredRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-100/90 text-slate-900 font-bold text-xs">
                  <td className="py-3 px-4">
                    Total ({filteredRows.length} Franchisees)
                  </td>
                  <td className="py-3 px-3 text-center font-mono">—</td>
                  <td className="py-3 px-3 text-center font-mono tabular-nums">
                    {totals.paidBills} / {totals.totalBills}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatCurrency(totals.sales)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#095c7b]">
                    {formatCurrency(totals.commEx)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                    {formatCurrency(totals.paidInc)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700">
                    {formatCurrency(totals.awaitingInc)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatCurrency(totals.margin)}
                  </td>
                  <td colSpan={2} className="py-3 px-4 text-center text-slate-400 font-mono">
                    Network Rollup
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

