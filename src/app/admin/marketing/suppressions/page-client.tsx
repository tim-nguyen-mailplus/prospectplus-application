'use client';

import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { SuppressionList } from '@/components/marketing/suppression-list';
import { PageHeader } from '@/components/ui/page-header';

export default function OptOutsSuppressionsPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const activeRoleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isFullMarketingAdmin = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Marketing Specialist', 'Dashback', 'super user'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
  const isAmOrSalesManager = (userProfile?.activeRole && ['Sales Manager', 'Account Managers', 'Account Manager', 'account managers'].includes(userProfile.activeRole));
  const isCsOrSuccess = activeRoleNorm === 'customer service' || activeRoleNorm === 'customer success';
  const isAllowed = isFullMarketingAdmin || isAmOrSalesManager || isCsOrSuccess;

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [loading, isAllowed, router]);

  if (loading || !isAllowed) {
    return <FullScreenLoader />;
  }

  return (
    <div className="flex flex-col gap-6 p-6 max-w-7xl mx-auto min-h-screen">
      <div className="flex-1 min-h-0">
        <SuppressionList
          header={
            <PageHeader
              title="Opt-Outs & Suppressions"
              description="Manage unsubscribes, opt-outs, and email suppression rules across campaigns."
            />
          }
        />
      </div>
    </div>
  );
}
