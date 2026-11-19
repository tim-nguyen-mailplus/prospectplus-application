'use client';

import React from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  FileText,
  Printer,
  Download,
  Building2,
  CheckCircle2,
  Clock,
  ShieldCheck,
  CreditCard,
  DollarSign,
  AlertCircle,
} from 'lucide-react';
import { MonthlyCommissionSummary, formatCurrency, formatBillingMonth } from './commission-utils';
import { exportItemizedBillsCsv } from './commission-export';
import { FranchiseeBill } from '@/lib/accounting-types';

interface RemittanceStatementTabProps {
  summary: MonthlyCommissionSummary;
  bills: FranchiseeBill[];
  selectedMonth: string;
  franchiseeName: string;
  franchiseeId: string;
  isFranchiseeView: boolean;
}

export function RemittanceStatementTab({
  summary,
  bills,
  selectedMonth,
  franchiseeName,
  franchiseeId,
  isFranchiseeView,
}: RemittanceStatementTabProps) {
  const monthLabel = formatBillingMonth(selectedMonth);
  const now = new Date();
  const issueDateFormatted = now.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const grossCommExGst = summary.totalCommissionExGst;
  const billCreditsExGst = Number(summary.totalBillCreditsExGst || 0);
  const billCreditsIncGst = Number(summary.totalBillCreditsIncGst || 0);
  const commExGst = summary.netCommissionPayableExGst ?? Math.max(0, grossCommExGst - billCreditsExGst);
  const commIncGst = summary.netCommissionPayableIncGst ?? Math.max(0, summary.totalCommissionIncGst - billCreditsIncGst);
  const commGst = Number(Math.max(0, commIncGst - commExGst).toFixed(2));

  const paidIncGst = summary.paidCommissionIncGst;
  const awaitingIncGst = summary.awaitingCommissionIncGst;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Action Toolbar (Non-printable) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs print:hidden">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#095c7b]" />
            Recipient Created Tax Invoice (RCTI) &amp; BAS Statement
          </h2>
          <p className="text-xs text-slate-500">
            Official monthly tax statement and remittance advice for Australian GST and BAS compliance.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="h-8 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 cursor-pointer shadow-xs"
          >
            <Printer className="h-3.5 w-3.5 text-[#095c7b]" />
            Print Statement
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => exportItemizedBillsCsv(bills, monthLabel, franchiseeName, isFranchiseeView)}
            className="h-8 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 cursor-pointer shadow-xs"
          >
            <Download className="h-3.5 w-3.5 text-[#095c7b]" />
            Export Statement CSV
          </Button>
        </div>
      </div>

      {/* Printable Statement Document (A4 Ratio Styling) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 sm:p-10 max-w-4xl mx-auto space-y-8 print:border-none print:shadow-none print:p-0">
        {/* Document Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-6 border-b border-slate-200 pb-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xl font-black text-[#095c7b] tracking-tight">MailPlus</span>
              <span className="text-xs font-semibold text-slate-400">| Australia</span>
            </div>
            <p className="text-xs text-slate-500 font-medium leading-relaxed">
              MailPlus Australia Pty Ltd
              <br />
              ABN: 51 093 331 432
              <br />
              Level 2, 650 Chapel Street, South Yarra VIC 3141
              <br />
              finance@mailplus.com.au &bull; 1300 65 65 95
            </p>
          </div>

          <div className="sm:text-right space-y-1">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-[#095c7b]/10 text-[#095c7b]">
              Recipient Created Tax Invoice
            </span>
            <div className="text-xs font-mono text-slate-600 mt-2">
              Statement ID: <strong className="text-slate-900">RCTI-{selectedMonth || 'ALL'}-{franchiseeId || 'NET'}</strong>
            </div>
            <div className="text-xs text-slate-500">
              Billing Period: <strong className="text-slate-800">{monthLabel}</strong>
            </div>
            <div className="text-xs text-slate-500">
              Statement Date: <strong className="text-slate-800">{issueDateFormatted}</strong>
            </div>
          </div>
        </div>

        {/* Recipient Details & Territory Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 bg-slate-50/70 p-5 rounded-xl border border-slate-200/80">
          <div>
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Recipient (Franchisee Supplier)
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-1">{franchiseeName}</h3>
            <p className="text-xs text-slate-600 font-mono mt-0.5">
              Franchise Territory ID: {franchiseeId || 'National Network'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Authorized MailPlus Franchise Territory Operator
            </p>
          </div>

          <div className="sm:text-right space-y-1">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Settlement Status
            </span>
            <div className="pt-1">
              <Badge
                variant="outline"
                className={`text-xs font-semibold px-3 py-1 ${
                  summary.awaitingBillsCount === 0
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-amber-50 text-amber-800 border-amber-300'
                }`}
              >
                {summary.awaitingBillsCount === 0
                  ? 'All Invoices Cleared & Remitted'
                  : `${summary.paidBillsCount} of ${summary.billsCount} Invoices Cleared`}
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500 pt-1 font-mono">
              Commission Split: {summary.averageCommissionRate}%
            </p>
          </div>
        </div>

        {/* Financial Reconciliation Ledger Table */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Statement Ledger &amp; GST Reconciliation
          </h4>
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100/90 text-slate-700 font-semibold border-b border-slate-200">
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-3 text-center">Items</th>
                  <th className="py-3 px-3 text-right">Calculation Base</th>
                  <th className="py-3 px-4 text-right">Amount (AUD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                <tr>
                  <td className="py-3 px-4 font-sans text-slate-800">
                    Gross Customer Freight &amp; Courier Sales Billed
                  </td>
                  <td className="py-3 px-3 text-center text-slate-500">
                    {summary.billsCount} bills
                  </td>
                  <td className="py-3 px-3 text-right text-slate-500">Total Billed</td>
                  <td className="py-3 px-4 text-right tabular-nums text-slate-900 font-bold">
                    {formatCurrency(summary.customerInvoicedExGst)}
                  </td>
                </tr>

                <tr className="bg-slate-50/50">
                  <td className="py-3 px-4 font-sans text-slate-800">
                    Franchisee Commission (Taxable Supply, Ex GST)
                  </td>
                  <td className="py-3 px-3 text-center text-slate-500">
                    {summary.billsCount}
                  </td>
                  <td className="py-3 px-3 text-right text-slate-500">
                    {summary.averageCommissionRate}% Avg Split
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-[#095c7b] font-bold">
                    {formatCurrency(grossCommExGst)}
                  </td>
                </tr>

                {billCreditsExGst > 0 && (
                  <tr className="bg-rose-50/40">
                    <td className="py-3 px-4 font-sans text-rose-700">
                      Less: Franchisee Bill Credits Applied (Ex GST)
                    </td>
                    <td className="py-3 px-3 text-center text-rose-600">
                      {summary.creditedBillsCount || '—'}
                    </td>
                    <td className="py-3 px-3 text-right text-rose-600">Credit Adjustment</td>
                    <td className="py-3 px-4 text-right tabular-nums text-rose-700 font-bold">
                      −{formatCurrency(billCreditsExGst)}
                    </td>
                  </tr>
                )}

                <tr>
                  <td className="py-3 px-4 font-sans text-slate-800">
                    Goods &amp; Services Tax (GST 10%)
                  </td>
                  <td className="py-3 px-3 text-center text-slate-500">—</td>
                  <td className="py-3 px-3 text-right text-slate-500">10.0% GST</td>
                  <td className="py-3 px-4 text-right tabular-nums text-slate-700">
                    {formatCurrency(commGst)}
                  </td>
                </tr>

                <tr className="bg-slate-100/90 font-bold border-t-2 border-slate-300 text-slate-900">
                  <td className="py-3.5 px-4 font-sans text-sm">
                    Total Franchisee Remittance (Inc GST)
                  </td>
                  <td className="py-3.5 px-3 text-center">{summary.billsCount}</td>
                  <td className="py-3.5 px-3 text-right text-slate-500">Gross Remittance</td>
                  <td className="py-3.5 px-4 text-right text-sm tabular-nums text-slate-900">
                    {formatCurrency(commIncGst)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Disbursement Flow Breakdown */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Cleared &amp; Disbursed to Bank Account</span>
            </div>
            <div className="text-xl font-bold font-mono text-emerald-700 mt-2">
              {formatCurrency(paidIncGst)}
            </div>
            <p className="text-[11px] text-emerald-800/80 mt-1">
              {summary.paidBillsCount} customer invoices settled and remitted.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Clock className="h-4 w-4 text-amber-600 shrink-0" />
              <span>Pending Customer Settlement</span>
            </div>
            <div className="text-xl font-bold font-mono text-amber-700 mt-2">
              {formatCurrency(awaitingIncGst)}
            </div>
            <p className="text-[11px] text-amber-800/80 mt-1">
              {summary.awaitingBillsCount} customer invoices currently in payment terms.
            </p>
          </div>
        </div>

        {/* Australian Tax / RCTI Compliance Legal Notice */}
        <div className="pt-4 border-t border-slate-200 text-[11px] text-slate-500 space-y-2 leading-relaxed">
          <div className="flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 text-[#095c7b] shrink-0 mt-0.5" />
            <p>
              <strong>Recipient Created Tax Invoice (RCTI) Agreement:</strong> Issued in accordance with Australian Taxation Office Ruling GSTR 2000/10. The recipient (MailPlus Australia Pty Ltd) and the supplier agree that the recipient issues tax invoices on behalf of the supplier. The supplier agrees not to issue tax invoices in respect of the supplies covered by this statement. Both parties acknowledge registration for GST.
            </p>
          </div>
          <p className="text-[10px] text-slate-400">
            MailPlus Australia Pty Ltd &bull; Business logistics, made simple &bull; For remittance enquiries, email finance@mailplus.com.au.
          </p>
        </div>
      </div>
    </div>
  );
}
