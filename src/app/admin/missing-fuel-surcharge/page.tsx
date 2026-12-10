'use client';

import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import { isExcludedAccountingUser } from '@/lib/lead-permissions';
import MissingFuelSurchargeClient from '@/components/invoices/missing-fuel-surcharge-client';

export default function MissingFuelSurchargePage() {
  const { user, loading, userProfile } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  const hasAccess =
    !isExcludedAccountingUser(userProfile, user?.uid) &&
    canView('missingFuelSurcharge');

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4 bg-[#d0dfcd]">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          Only Admins, SuperAdmins, and Finance Managers are authorized to access Missing Fuel Surcharge invoices.
        </p>
      </div>
    );
  }

  return <MissingFuelSurchargeClient />;
}
