'use client';

import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Search,
  Download,
  Users,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  ArrowUpDown,
  Trophy,
  MapPin,
  CheckCircle2,
} from 'lucide-react';
import {
  FranchiseeLeagueRow,
  formatCurrency,
  AUSTRALIAN_STATES,
} from './commission-utils';
import { exportFranchiseeLeagueCsv } from './commission-export';

interface FranchiseeLeagueTableProps {
  rows: FranchiseeLeagueRow[];
  selectedMonth: string;
  selectedMonthLabel: string;
  onSelectFranchisee: (franchiseeId: string) => void;
  gstMode?: 'ex' | 'inc';
  selectedState?: string;
  onSelectState?: (state: string) => void;
  canExport?: boolean;
  onExportCsv?: (filteredRows: FranchiseeLeagueRow[]) => void;
}

type SortField =
  | 'totalCommissionExGst'
  | 'customerInvoicedExGst'
  | 'franchisorRetainedExGst'
  | 'retainedMarginPercent'
  | 'clearanceRate'
  | 'franchiseeName';

export function FranchiseeLeagueTable({
  rows,
  selectedMonthLabel,
  onSelectFranchisee,
  gstMode = 'ex',
  selectedState = 'ALL',
  onSelectState,
  canExport = true,
  onExportCsv,
}: FranchiseeLeagueTableProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState<SortField>('totalCommissionExGst');
  const [sortAsc, setSortAsc] = useState(false);

  // Filter rows by search term and state
  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      // State filter
      if (selectedState && selectedState !== 'ALL') {
        if (r.state && r.state.toUpperCase() !== selectedState.toUpperCase()) {
          return false;
        }
      }

      // Search term
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matchesName = r.franchiseeName.toLowerCase().includes(term);
        const matchesId = r.franchiseeId.toLowerCase().includes(term);
        const matchesState = (r.state || '').toLowerCase().includes(term);
        if (!matchesName && !matchesId && !matchesState) return false;
      }

      return true;
    });
  }, [rows, searchTerm, selectedState]);

  // Sort rows
  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let valA: any = a[sortField as keyof FranchiseeLeagueRow];
      let valB: any = b[sortField as keyof FranchiseeLeagueRow];

      if (sortField === 'clearanceRate') {
        const netA = a.netCommissionPayableIncGst ?? a.totalCommissionIncGst;
        const netB = b.netCommissionPayableIncGst ?? b.totalCommissionIncGst;
        valA = netA > 0 ? a.paidCommissionIncGst / netA : 0;
        valB = netB > 0 ? b.paidCommissionIncGst / netB : 0;
      } else if (sortField === 'totalCommissionExGst') {
        valA = a.netCommissionPayableExGst ?? a.totalCommissionExGst;
        valB = b.netCommissionPayableExGst ?? b.totalCommissionExGst;
      } else if (sortField === 'franchiseeName') {
        valA = a.franchiseeName.toLowerCase();
        valB = b.franchiseeName.toLowerCase();
      } else {
        valA = Number(valA || 0);
        valB = Number(valB || 0);
      }

      if (valA < valB) return sortAsc ? -1 : 1;
      if (valA > valB) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [filteredRows, sortField, sortAsc]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false); // default descending
    }
  };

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
      commEx += r.netCommissionPayableExGst ?? r.totalCommissionExGst;
      commInc += r.netCommissionPayableIncGst ?? r.totalCommissionIncGst;
      paidInc += r.paidCommissionIncGst;
      awaitingInc += r.awaitingCommissionIncGst;
      margin += r.franchisorRetainedExGst;
      paidBills += r.paidBillsCount;
      totalBills += r.billsCount;
    }

    const marginPct = sales > 0 ? Number(((margin / sales) * 100).toFixed(1)) : 0;
    const clearancePct = commInc > 0 ? Math.round((paidInc / commInc) * 100) : 0;

    return {
      sales,
      commEx,
      commInc,
      paidInc,
      awaitingInc,
      margin,
      marginPct,
      clearancePct,
      paidBills,
      totalBills,
    };
  }, [filteredRows]);

  return (
    <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
      <CardHeader className="pb-3 border-b border-slate-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#095c7b]" />
              Franchise Network Commission League — {selectedMonthLabel}
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Comparative performance across all operating franchise territories. Click any territory to inspect their itemized customer statement.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Search Input */}
            <div className="relative w-full sm:w-60">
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
              onClick={() =>
                onExportCsv
                  ? onExportCsv(filteredRows)
                  : exportFranchiseeLeagueCsv(filteredRows, selectedMonthLabel)
              }
              className="h-8 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 shadow-xs cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#095c7b]" />
              {canExport ? 'Export League CSV' : 'Request League Export'}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                <th className="py-3 px-3 text-center w-12">Rank</th>
                <th
                  onClick={() => toggleSort('franchiseeName')}
                  className="py-3 px-4 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center gap-1">
                    <span>Franchise Territory</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-2 text-center">State</th>
                <th className="py-3 px-3 text-center">Split %</th>
                <th className="py-3 px-3 text-center">Bills</th>
                <th
                  onClick={() => toggleSort('customerInvoicedExGst')}
                  className="py-3 px-3 text-right cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Sales (Ex GST)</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('totalCommissionExGst')}
                  className="py-3 px-3 text-right text-[#095c7b] cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Commission ({gstMode === 'inc' ? 'Inc GST' : 'Ex GST'})</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('franchisorRetainedExGst')}
                  className="py-3 px-3 text-right cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Retained Margin</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('clearanceRate')}
                  className="py-3 px-3 text-center cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Clearance Rate</span>
                    <ArrowUpDown className="h-3 w-3 text-slate-400" />
                  </div>
                </th>
                <th className="py-3 px-3 text-center">MoM Growth</th>
                <th className="py-3 px-4 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400">
                    No franchisees found matching the filter criteria.
                  </td>
                </tr>
              ) : (
                sortedRows.map((row, index) => {
                  const netEx = row.netCommissionPayableExGst ?? row.totalCommissionExGst;
                  const netInc = row.netCommissionPayableIncGst ?? row.totalCommissionIncGst;
                  const commVal = gstMode === 'inc' ? netInc : netEx;
                  const billCredits =
                    gstMode === 'inc'
                      ? Number(row.totalBillCreditsIncGst || 0)
                      : Number(row.totalBillCreditsExGst || 0);
                  const clearancePct =
                    netInc > 0
                      ? Math.round((row.paidCommissionIncGst / netInc) * 100)
                      : 0;

                  return (
                    <tr
                      key={row.franchiseeId}
                      className="hover:bg-slate-50/80 transition-colors group cursor-pointer"
                      onClick={() => onSelectFranchisee(row.franchiseeId)}
                    >
                      <td className="py-3 px-3 text-center font-mono font-bold">
                        {index === 0 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">
                            1
                          </span>
                        ) : index === 1 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-700 text-xs font-bold">
                            2
                          </span>
                        ) : index === 2 ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold">
                            3
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">{index + 1}</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 group-hover:text-[#095c7b] transition-colors">
                          {row.franchiseeName}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {row.franchiseeId}
                        </div>
                      </td>

                      <td className="py-3 px-2 text-center">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold font-mono bg-slate-100 text-slate-700">
                          {row.state || 'NSW'}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600">
                        {row.defaultCommissionRatePercent}%
                      </td>

                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600">
                        {row.billsCount}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.customerInvoicedExGst)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#095c7b] bg-[#095c7b]/5">
                        <div>{formatCurrency(commVal)}</div>
                        {billCredits > 0 && (
                          <div className="text-[10px] font-medium text-rose-600">
                            −{formatCurrency(billCredits)} credits
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        <div>{formatCurrency(row.franchisorRetainedExGst)}</div>
                        <div className="text-[10px] text-slate-400">{row.retainedMarginPercent}% share</div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <div className="w-12 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${Math.min(100, clearancePct)}%` }}
                              className="h-full bg-emerald-500 rounded-full"
                            />
                          </div>
                          <span className="font-mono text-[10px] font-bold text-emerald-700">
                            {clearancePct}%
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        {row.momCommissionDelta && (
                          <span
                            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold font-mono tabular-nums ${
                              row.momCommissionDelta.isPositive
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {row.momCommissionDelta.isPositive ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {row.momCommissionDelta.formattedPercent}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFranchisee(row.franchiseeId);
                          }}
                          className="h-7 px-2 text-[11px] font-semibold text-[#095c7b] hover:text-[#07475f] hover:bg-[#095c7b]/10 gap-1 cursor-pointer"
                        >
                          <span>Statement</span>
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Table Totals Footer */}
            {sortedRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-100/90 text-slate-900 font-bold text-xs">
                  <td className="py-3 px-4 text-center font-mono" colSpan={4}>
                    Network Totals ({sortedRows.length} Territories)
                  </td>
                  <td className="py-3 px-3 text-center font-mono tabular-nums">
                    {totals.totalBills}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatCurrency(totals.sales)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#095c7b]">
                    {formatCurrency(gstMode === 'inc' ? totals.commInc : totals.commEx)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatCurrency(totals.margin)}
                  </td>
                  <td className="py-3 px-3 text-center font-mono text-emerald-700">
                    {totals.clearancePct}% Cleared
                  </td>
                  <td colSpan={2} className="py-3 px-4 text-right font-mono text-slate-500 text-[11px]">
                    {totals.marginPct}% Retained Margin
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
