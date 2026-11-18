'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { ImportLocationsClient } from '@/components/admin/import-locations-client';
import { canAccessLocationsImport } from '@/lib/lead-permissions';

export default function ImportLocationsPage() {
  const { user, userProfile, loading, isSuperAdmin } = useAuth();
  const router = useRouter();

  // Based on user request, this is only visible to authorized admins/super admins
  const isAllowed = canAccessLocationsImport(userProfile, isSuperAdmin, user?.uid);

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [userProfile, loading, router, isAllowed]);

  if (loading || !isAllowed) {
    return <FullScreenLoader />;
  }

  return <ImportLocationsClient />;
}
