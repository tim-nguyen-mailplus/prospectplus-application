'use client';

import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import FinancialDashboardClient from '@/components/admin/financial-dashboard-client';
import { canAccessAccountingAndFinance } from '@/lib/lead-permissions';

export default function AccountingSystemPage() {
  const { user, loading, isSuperAdmin, userProfile } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess = canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid);

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4 bg-[#d0dfcd]">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          Only Admins, SuperAdmins, and Finance Managers are authorized to access the Accounting &amp; Franchisee Billing System.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-4 bg-[#d0dfcd]">
      <FinancialDashboardClient />
    </div>
  );
}

