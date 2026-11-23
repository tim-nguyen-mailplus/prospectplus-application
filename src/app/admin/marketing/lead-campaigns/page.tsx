'use client';

import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { LeadCampaignsClient } from '@/components/marketing/lead-campaigns-client';

export default function LeadCampaignsPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const isAllowed = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Marketing Specialist', 'Dashback', 'super user'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [loading, isAllowed, router]);

  if (loading || !isAllowed) {
    return <FullScreenLoader />;
  }

  return <LeadCampaignsClient />;
}
