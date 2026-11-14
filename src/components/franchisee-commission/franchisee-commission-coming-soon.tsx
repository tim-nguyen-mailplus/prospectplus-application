'use client';

import React from 'react';
import Link from 'next/link';
import {
  Receipt,
  Sparkles,
  TrendingUp,
  Clock,
  Download,
  Building2,
  ArrowRight,
  ShieldCheck,
  Mail,
  Home,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FranchiseeCommissionComingSoonProps {
  franchiseeName?: string;
  franchiseeId?: string;
  userEmail?: string;
  onPreviewLiveDashboard?: () => void;
  canPreviewLive?: boolean;
}

export function FranchiseeCommissionComingSoon({
  franchiseeName,
  franchiseeId,
  userEmail,
  onPreviewLiveDashboard,
  canPreviewLive = false,
}: FranchiseeCommissionComingSoonProps) {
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
            <span>Franchise Partner Portal • Coming Soon</span>
          </div>

          <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-white mx-auto shadow-sm mb-4">
            <Receipt className="w-8 h-8" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Franchisee Commission Portal
          </h1>
          <p className="mt-2 text-sm sm:text-base text-white/80 max-w-lg mx-auto leading-relaxed">
            We&apos;re putting the finishing touches on your territory&apos;s commission dashboard.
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
                Almost Ready — Coming Soon
              </div>
              <p className="text-amber-800/90 leading-relaxed">
                We&apos;re currently rolling out monthly commission tracking across our franchise network. Your territory&apos;s commission view is being finalised with our Finance team and will be available here shortly.
              </p>
            </div>
          </div>

          {/* Features Preview Grid */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              What&apos;s Coming to Your Commission View:
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
                <div className="h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
                  <TrendingUp className="h-3.5 w-3.5" />
                </div>
                <div className="text-xs font-bold text-slate-900">Monthly Commissions</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Clear, up-to-date visibility into the commissions earned across your territory each month.
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
                <div className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/50 flex items-center justify-center">
                  <ShieldCheck className="h-3.5 w-3.5" />
                </div>
                <div className="text-xs font-bold text-slate-900">Commission Breakdown</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  See how your monthly commission is calculated across your territory&apos;s customer activity.
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70 space-y-1.5">
                <div className="h-7 w-7 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200/50 flex items-center justify-center">
                  <Download className="h-3.5 w-3.5" />
                </div>
                <div className="text-xs font-bold text-slate-900">Commission Statements</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Download monthly CSV and PDF commission statements in one click for your records and accountant.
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
              href="mailto:accounts@mailplus.com.au?subject=Franchisee%20Commission%20Inquiry"
              className="text-xs text-slate-500 hover:text-[#095c7b] flex items-center gap-1.5 transition-colors"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Questions about your commission? Contact Finance</span>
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
                [Admin Bypass: Click here to preview live commission workbench]
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

