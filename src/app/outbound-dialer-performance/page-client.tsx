"use client";

import ReportsClientPage from '@/components/reports-client';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
export default function OutboundDialerPerformancePage() {
  const { userProfile, loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  const loading = authLoading || loadingPermissions;
  const hasAccess = canView('reporting');

  if (loading) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return <AccessDenied />;
  }

  return (
    <ReportsClientPage 
      isDialerPerformanceOnly={true}
      visibleSections={['team-performance']}
    />
  );
}
