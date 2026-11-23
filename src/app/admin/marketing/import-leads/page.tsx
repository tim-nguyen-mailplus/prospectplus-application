'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { ImportLeadsClient } from '@/components/marketing/import-leads-client';

import { isMarketingSpecialistRole } from '@/lib/lead-permissions';

export default function ImportLeadsPage() {
  const { userProfile, loading, isSuperAdmin } = useAuth();
  const router = useRouter();

  const isAllowed = Boolean(isSuperAdmin || isMarketingSpecialistRole(userProfile));

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [userProfile, loading, router, isAllowed]);

  if (loading || !isAllowed) {
    return <FullScreenLoader />;
  }

  return <ImportLeadsClient />;
}

