

"use client";

import ArchivedLeadsClientPage from '@/components/archived-leads-client';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader, FullScreenLoader } from '@/components/ui/loader';


export default function ArchivedLeadsPage() {
  const { userProfile, loading } = useAuth();
  const router = useRouter();

  const { canView, loadingPermissions } = usePermissions();

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  if (!canView('archivedLeads')) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">You do not have permission to view the Archived Leads page.</p>
      </div>
    );
  }

  return (
    <ArchivedLeadsClientPage />
  );
}
