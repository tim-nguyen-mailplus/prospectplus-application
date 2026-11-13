'use client';

import React from 'react';
import Link from 'next/link';
import {
  TrendingUp,
  Clock,
  FileText,
  Building2,
  PieChart,
  Mail,
  Home,
  BarChart2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FinancialReportingComingSoonProps {
  franchiseeName?: string;
  franchiseeId?: string;
  onPreviewLiveDashboard?: () => void;
  canPreviewLive?: boolean;
}

export function FinancialReportingComingSoon({
  franchiseeName,
  franchiseeId,
  onPreviewLiveDashboard,
  canPreviewLive = false,
}: FinancialReportingComingSoonProps) {
  return (
    <div className="min-h-[82vh] flex items-center justify-center p-4 sm:p-6 lg:p-8 bg-[#d0dfcd]">
      <div className="w-full max-w-2xl bg-white border border-slate-200/90 rounded-3xl shadow-xl overflow-hidden">
        {/* Navy Header Banner */}
        <div className="bg-[#095c7b] px-6 py-8 text-center text-white relative overflow-hidden">
          <div className="absolute -right-8 -top-8 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none" />
          <div className="absolute -left-8 -bottom-8 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none" />

          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-xs font-semibold tracking-wide uppercase text-white/95 mb-4">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Franchise Partner Portal • Early Access</span>
          </div>

          <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-white mx-auto shadow-sm mb-4">
            <TrendingUp className="w-8 h-8" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Financial Reporting
          </h1>
          <p className="mt-2 text-sm sm:text-base text-white/80 max-w-lg mx-auto leading-relaxed">
            We&apos;re putting the finishing touches on your dedicated territory financial &amp; invoicing analytics.
          </p>

          {/* Territory Scope Tag if available */}
          {(franchiseeName || franchiseeId) && (
            <div className="mt-4 inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-black/20 border border-white/10 text-xs font-mono text-white/90">
              <Building2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                {franchiseeName || 'Franchise Territory'}
                {franchiseeId ? ` (ID: ${franchiseeId})` : ''}
              </span>
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="p-6 sm:p-8 space-y-6">
          {/* Status Box */}
          <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl p-4 flex items-start gap-3.5">
            <div className="h-8 w-8 rounded-xl bg-amber-100 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
              <Clock className="h-4 w-4" />
            </div>
            <div className="space-y-1 text-xs">
              <div className="font-bold text-amber-900">
                Rollout in Progress — Coming Soon
              </div>
              <p className="text-amber-800/90 leading-relaxed">
                Territory-scoped financial reporting and customer invoice analytics are undergoing final validation with the MailPlus National Finance Team.
              </p>
            </div>
          </div>

          {/* Features Preview Grid */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              What&apos;s Arriving in Your Portal:
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
                <div className="h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
                  <FileText className="h-3.5 w-3.5" />
                </div>
                <div className="text-xs font-bold text-slate-900">Linked Invoices</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Track invoices across all customer companies linked to your franchise territory.
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
                <div className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/50 flex items-center justify-center">
                  <BarChart2 className="h-3.5 w-3.5" />
                </div>
                <div className="text-xs font-bold text-slate-900">MoM Performance</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Month-on-month billing trends, payment status, and revenue summaries.
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
                <div className="h-7 w-7 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200/50 flex items-center justify-center">
                  <PieChart className="h-3.5 w-3.5" />
                </div>
                <div className="text-xs font-bold text-slate-900">Service Breakdown</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Clear breakdown by service type, customer account, and billing period.
                </div>
              </div>
            </div>
          </div>

          {/* Action & Support Footer */}
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
            <Button
              asChild
              className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#07475f] text-white font-medium text-xs rounded-xl shadow-xs"
            >
              <Link href="/">
                <Home className="h-3.5 w-3.5 mr-1.5" />
                Return to Dashboard
              </Link>
            </Button>

            <a
              href="mailto:accounts@mailplus.com.au?subject=Financial%20Reporting%20Inquiry"
              className="text-xs text-slate-500 hover:text-[#095c7b] flex items-center gap-1.5 transition-colors"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Need reporting details? Contact Finance</span>
            </a>
          </div>

          {/* SuperAdmin Preview Switch (if allowed) */}
          {canPreviewLive && onPreviewLiveDashboard && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={onPreviewLiveDashboard}
                className="text-[11px] font-mono text-[#095c7b] hover:underline cursor-pointer"
              >
                [Admin Bypass: Click here to preview live financial reporting]
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
