"use client";

import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { AskClient } from './ask-client';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';

export default function AskPage() {
  const { user, loading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (loading || loadingPermissions) {
    return <FullScreenLoader message="Loading Ask Prospect+..." />;
  }

  if (!user || !canView('askProspectPlus')) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[calc(100vh-65px)] bg-[#d0dfcd] text-foreground p-6">
        <AccessDenied />
      </div>
    );
  }

  return <AskClient />;
}
