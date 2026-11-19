'use client';

import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import { isExcludedAccountingUser } from '@/lib/lead-permissions';
import DebtReportingClient from '@/components/debt-reporting/debt-reporting-client';

export default function DebtReportingPage() {
  const { user, loading, userProfile } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  const hasAccess = !isExcludedAccountingUser(userProfile, user?.uid) && canView('debtReporting');

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4 bg-[#d0dfcd]">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          Only Admins, SuperAdmins, and Finance Managers are authorized to access Debt &amp; Collections Reporting.
        </p>
      </div>
    );
  }

  return <DebtReportingClient />;
}
