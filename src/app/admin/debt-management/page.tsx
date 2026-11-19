'use client';

import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import DebtManagementDashboard from '@/components/debt-management/debt-management-dashboard';
import { isExcludedAccountingUser } from '@/lib/lead-permissions';

export default function DebtManagementPage() {
  const { user, loading, userProfile } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  const hasAccess = !isExcludedAccountingUser(userProfile, user?.uid) && canView('debtManagement');

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4 bg-[#d0dfcd]">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          Only Admins, SuperAdmins, Finance Managers, and Finance are authorized to access the Debt Management System.
        </p>
      </div>
    );
  }

  return <DebtManagementDashboard />;
}
