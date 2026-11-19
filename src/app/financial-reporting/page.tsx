'use client';

import React, { useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import FinancialReportingClient from '@/components/financial-reporting/financial-reporting-client';
import { FinancialReportingComingSoon } from '@/components/financial-reporting/financial-reporting-coming-soon';
import {
  canAccessAccountingAndFinance,
  canAccessFinancialReporting,
  hasFranchiseeCustomerInvoicingAccess,
  isExcludedAccountingUser,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import { ShieldAlert, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export default function FinancialReportingPage() {
  const { user, loading, isSuperAdmin, userProfile } = useAuth();
  const { canView, loadingPermissions } = usePermissions();
  const [adminPreviewComingSoon, setAdminPreviewComingSoon] = useState(false);

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  const isFranchiseeUser =
    isFranchiseeRole(userProfile) ||
    String(userProfile?.activeRole || userProfile?.role || '').toLowerCase() === 'franchisee';

  const hasAccess =
    !isExcludedAccountingUser(userProfile, user?.uid) &&
    (canView('financialReporting') ||
      (isFranchiseeUser && canAccessFinancialReporting(userProfile, isSuperAdmin, user?.uid)));

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] text-center p-6 bg-[#d0dfcd]">
        <div className="bg-white p-8 rounded-2xl border border-slate-200/80 shadow-md max-w-md space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Access Restricted</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Financial Management Reporting is available to authorized Franchisees, Managers, Finance, and System Administrators.
          </p>
          <div className="pt-2">
            <Button asChild className="bg-[#095c7b] hover:bg-[#07475f] text-white">
              <Link href="/">Return to Dashboard</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const isFinance = canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid);
  const isFranchisee =
    isFranchiseeRole(userProfile) ||
    String(userProfile?.activeRole || userProfile?.role || '').toLowerCase() === 'franchisee' ||
    Boolean(userProfile?.franchiseeId);
  const isInvoicingActive = hasFranchiseeCustomerInvoicingAccess(userProfile);

  // Franchisees without active Customer Invoicing see the Coming Soon view
  const shouldShowComingSoon = (isFranchisee && !isFinance && !isInvoicingActive) || adminPreviewComingSoon;

  if (shouldShowComingSoon) {
    return (
      <div className="flex-1 w-full bg-[#d0dfcd]">
        <FinancialReportingComingSoon
          franchiseeName={(userProfile as any)?.franchiseeName || (userProfile as any)?.territoryName}
          franchiseeId={userProfile?.franchiseeId || (userProfile as any)?.franchiseeInternalId}
          canPreviewLive={isSuperAdmin || isFinance}
          onPreviewLiveDashboard={() => setAdminPreviewComingSoon(false)}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 w-full bg-[#d0dfcd]">
      {(isSuperAdmin || isFinance) && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 flex justify-end">
          <button
            type="button"
            onClick={() => setAdminPreviewComingSoon(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/90 text-slate-700 hover:text-[#095c7b] border border-slate-200/80 shadow-xs transition-colors cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5 text-[#095c7b]" />
            <span>Preview Franchisee Coming Soon View</span>
          </button>
        </div>
      )}
      <FinancialReportingClient />
    </div>
  );
}
