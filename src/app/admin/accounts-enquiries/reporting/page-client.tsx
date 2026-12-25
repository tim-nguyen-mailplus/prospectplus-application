'use client';

import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { PageHeader } from '@/components/ui/page-header';
import { WeeklyReportPanel } from '@/components/accounts-enquiries/weekly-report-panel';
import { canAccessAccountsEnquiriesReporting } from '@/lib/lead-permissions';
import { ArrowLeft, FileSpreadsheet } from 'lucide-react';

export default function AccountsEnquiriesReportingPage() {
  const { loading, isSuperAdmin, userProfile } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess = canAccessAccountsEnquiriesReporting(userProfile, isSuperAdmin);

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4 bg-[#d0dfcd] px-4">
        <div className="bg-white rounded-xl border border-slate-200 p-8 max-w-md shadow-sm space-y-2">
          <h2 className="text-xl font-bold text-rose-700">Access Denied</h2>
          <p className="text-sm text-slate-600">
            Only Admins, SuperAdmins, Finance Managers, Customer Success, Marketing Managers, and Sales Managers are authorized to view the Accounts Enquiries Report.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 md:p-6">
      <div className="max-w-[1600px] mx-auto space-y-5">
        <WeeklyReportPanel
          header={
            <PageHeader
              eyebrow={
                <Link
                  href="/admin/accounts-enquiries"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#095c7b] hover:text-[#07475f] transition-colors rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Back to Enquiries Queue</span>
                </Link>
              }
              title="Accounts Enquiries & Fuel Surcharge Report"
              description="Review enquiry outcomes, response times, concessions, and resolved invoice issues."
              actions={
                <div className="inline-flex items-center gap-2 rounded-lg border border-[#1A3D33]/10 bg-white px-3 py-2 text-xs text-[#1A3D33] shadow-xs">
                  <FileSpreadsheet className="h-4 w-4 text-[#095c7b] shrink-0" aria-hidden="true" />
                  <span>CSV export outputs the full 30-column Excel Master format</span>
                </div>
              }
            />
          }
        />
      </div>
    </div>
  );
}
