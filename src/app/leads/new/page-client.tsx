
'use client';

import { NewLeadForm } from '@/components/new-lead-form';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/ui/page-header';

export default function NewLeadPage() {
  const { userProfile, loading } = useAuth();
  const router = useRouter();

  const { canView, loadingPermissions } = usePermissions();
  const hasAccess = canView('newLead');

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return <AccessDenied />;
  }

  return (
    <div className="flex flex-col gap-6">
      <NewLeadForm
        header={
          <PageHeader
            title="Create New Lead"
            description="Enter the details for the new lead."
          />
        }
      />
    </div>
  );
}
