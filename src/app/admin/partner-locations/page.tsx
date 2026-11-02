'use client';

import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { PartnerLocationsClient } from '@/components/admin/partner-locations-client';

export default function PartnerLocationsPage() {
  const { loading, isSuperAdmin } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  if (!isSuperAdmin) {
    return <AccessDenied customPageName="Partner Locations Management" />;
  }

  return <PartnerLocationsClient />;
}
