'use client';

import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccountsEnquiriesDashboard } from '@/components/accounts-enquiries/accounts-enquiries-dashboard';
import { canAccessDebtManagement } from '@/lib/lead-permissions';

export default function AccountsEnquiriesPage() {
  const { user, loading, isSuperAdmin, userProfile } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess = canAccessDebtManagement(userProfile, isSuperAdmin, user?.uid);

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4 bg-[#d0dfcd]">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          Only Admins, SuperAdmins, Finance Managers, and Finance are authorized to access Accounts Enquiries.
        </p>
      </div>
    );
  }

  return <AccountsEnquiriesDashboard />;
}
