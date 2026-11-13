'use client';

import React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Users, CheckCircle2, Clock, ArrowRight, Building, AlertTriangle } from 'lucide-react';
import { TopCustomerAccount, formatCurrency } from './commission-utils';

interface TopCustomerAccountsProps {
  accounts: TopCustomerAccount[];
  isFranchiseeView: boolean;
  gstMode?: 'ex' | 'inc';
  onFilterByCustomer?: (customerName: string) => void;
  isLoading?: boolean;
}

export function TopCustomerAccounts({
  accounts,
  isFranchiseeView,
  gstMode = 'ex',
  onFilterByCustomer,
  isLoading = false,
}: TopCustomerAccountsProps) {
  if (isLoading) {
    return (
      <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-6 text-center text-slate-500">
        <p className="text-xs">Analyzing customer revenue concentration...</p>
      </Card>
    );
  }

  if (accounts.length === 0) {
    return (
      <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-6 text-center text-slate-400">
        <p className="text-xs">No customer account data available for this selection.</p>
      </Card>
    );
  }

  const topAccountShare = accounts[0]?.shareOfTotalPercent || 0;
  const isHighConcentration = topAccountShare > 30;

  return (
    <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
      <CardHeader className="pb-3 border-b border-slate-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#095c7b]" />
              {isFranchiseeView
                ? 'Top Revenue-Generating Customer Accounts'
                : 'Network Key Customer Accounts & Territory Distribution'}
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              {isFranchiseeView
                ? 'Key business clients driving your territory commission. Monitor volume changes and payment clearing.'
                : 'Highest-volume customer billing accounts across the franchise network.'}
            </CardDescription>
          </div>

          {isHighConcentration && isFranchiseeView && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
              <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
              <span>Top client represents {topAccountShare}% of billing</span>
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">#</th>
                <th className="py-2.5 px-3">Customer Account</th>
                <th className="py-2.5 px-3 text-center">Invoices</th>
                <th className="py-2.5 px-3 text-right">Invoiced (Ex GST)</th>
                <th className="py-2.5 px-3 text-right text-[#095c7b]">
                  {gstMode === 'inc' ? 'Commission (Inc GST)' : 'Commission (Ex GST)'}
                </th>
                <th className="py-2.5 px-3 text-center">Share of Revenue</th>
                <th className="py-2.5 px-3 text-center">Payment Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accounts.map((acc, index) => {
                const commValue =
                  gstMode === 'inc'
                    ? acc.franchiseeCommissionIncGst
                    : acc.franchiseeCommissionExGst;

                return (
                  <tr key={acc.customerId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-400">
                      {index + 1}
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900 truncate max-w-xs">
                        {acc.customerName}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {acc.customerId}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-600">
                      {acc.billsCount}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(acc.customerInvoicedExGst)}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#095c7b] bg-[#095c7b]/5">
                      {formatCurrency(commValue)}
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-16 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${Math.min(100, acc.shareOfTotalPercent)}%` }}
                            className="h-full bg-[#095c7b] rounded-full"
                          />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-700">
                          {acc.shareOfTotalPercent}%
                        </span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      {acc.paymentStatus === 'Paid' && (
                        <Badge
                          variant="outline"
                          className="bg-emerald-50 text-emerald-700 border-emerald-300 text-[10px] font-semibold"
                        >
                          <CheckCircle2 className="h-3 w-3 mr-1 inline" />
                          Cleared
                        </Badge>
                      )}
                      {acc.paymentStatus === 'Awaiting' && (
                        <Badge
                          variant="outline"
                          className="bg-amber-50 text-amber-700 border-amber-300 text-[10px] font-semibold"
                        >
                          <Clock className="h-3 w-3 mr-1 inline" />
                          Awaiting Pay
                        </Badge>
                      )}
                      {acc.paymentStatus === 'Mixed' && (
                        <Badge
                          variant="outline"
                          className="bg-slate-100 text-slate-700 border-slate-300 text-[10px] font-semibold"
                        >
                          {acc.paidBillsCount} Paid / {acc.awaitingBillsCount} Pending
                        </Badge>
                      )}
                    </td>

                    <td className="py-2.5 px-4 text-right">
                      {onFilterByCustomer && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onFilterByCustomer(acc.customerName)}
                          className="h-7 px-2 text-[11px] font-semibold text-[#095c7b] hover:text-[#07475f] hover:bg-[#095c7b]/10 gap-1 cursor-pointer"
                        >
                          <span>Inspect</span>
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
