'use client';

import { useParams } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { ReportBuilderWorkspace } from '@/components/report-builder/report-builder-workspace';
import { FullScreenLoader } from '@/components/ui/loader';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';

export default function ReportBuilderDetailPage() {
  const params = useParams<{ reportId: string }>();
  const { loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (authLoading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  if (!canView('reportBuilder')) {
    return <AccessDenied />;
  }

  const reportId = String(params?.reportId || 'new');
  return <ReportBuilderWorkspace reportId={reportId} />;
}
