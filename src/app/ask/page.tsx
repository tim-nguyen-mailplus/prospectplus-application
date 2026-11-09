"use client";

import { useAuth } from '@/hooks/use-auth';
import { AskClient } from './ask-client';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';

export default function AskPage() {
  const { user, userProfile, loading, isSuperAdmin } = useAuth();

  if (loading) {
    return <FullScreenLoader message="Loading Ask Prospect+..." />;
  }

  if (!user || !canAccessAskProspectPlus(userProfile, isSuperAdmin)) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[calc(100vh-65px)] bg-[#d0dfcd] text-foreground p-6">
        <AccessDenied />
      </div>
    );
  }

  return <AskClient />;
}
