"use client";

import LoginActivityReport from '@/components/admin/login-report';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { canAccessLoginActivity } from '@/lib/constants';

export default function LoginReportPage() {
  const { user, userProfile, loading, isSuperAdmin } = useAuth();

  const isAuthorized = canAccessLoginActivity(userProfile?.uid || user?.uid, isSuperAdmin);

  if (loading) {
    return <FullScreenLoader />;
  }

  if (!isAuthorized) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">You do not have permission to view this page. Please contact Ankith Ravindran if you need access.</p>
      </div>
    );
  }

  return <LoginActivityReport />;
}
