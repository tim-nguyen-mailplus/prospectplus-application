'use client';

import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { WeeklyReportPanel } from '@/components/accounts-enquiries/weekly-report-panel';
import { canAccessAccountsEnquiriesReporting } from '@/lib/lead-permissions';

export default function AccountsEnquiriesReportingPage() {
  const { loading, isSuperAdmin, userProfile } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess = canAccessAccountsEnquiriesReporting(userProfile, isSuperAdmin);

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4 bg-[#d0dfcd]">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          Only Admins, SuperAdmins, Finance Managers, Customer Success, Marketing Managers, and Sales Managers are authorized to view the Accounts Enquiries Report.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 md:p-6 space-y-5">
      <div className="bg-white rounded-xl border p-4 shadow-sm">
        <h1 className="text-xl md:text-2xl font-bold text-slate-900">
          Accounts Enquiries &amp; Fuel Surcharge Report
        </h1>
        <p className="text-xs md:text-sm text-slate-600 mt-0.5">
          Weekly breakdown of enquiries received, full-rate resolutions, reduced-rate concessions, and MRR at risk.
        </p>
      </div>

      <WeeklyReportPanel />
    </div>
  );
}
