'use client';

import { AccessDenied } from '@/components/access-denied';
import { ReportLibraryClient } from '@/components/report-builder/report-library-client';
import { FullScreenLoader } from '@/components/ui/loader';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';

export default function ReportBuilderLibraryPage() {
  const { loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (authLoading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  if (!canView('reportBuilder')) {
    return <AccessDenied />;
  }

  return <ReportLibraryClient />;
}
