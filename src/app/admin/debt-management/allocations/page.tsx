'use client';

import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { canManageDebtAllocations } from '@/lib/lead-permissions';
import { DebtAllocationsClient } from '@/components/debt-management/debt-allocations-client';

export default function DebtAllocationsPage() {
  const { user, loading, userProfile, isSuperAdmin } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const authorized = canManageDebtAllocations(userProfile, Boolean(isSuperAdmin), user?.uid);

  if (!authorized) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen text-center space-y-4 bg-[#d0dfcd] px-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-slate-700 max-w-md text-sm">
          Only Admins, SuperAdmins, and Finance Managers are authorized to manage debt team allocations and quotas.
        </p>
      </div>
    );
  }

  return <DebtAllocationsClient />;
}
