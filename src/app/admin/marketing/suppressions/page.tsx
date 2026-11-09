'use client';

import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { SuppressionList } from '@/components/marketing/suppression-list';

export default function OptOutsSuppressionsPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const activeRoleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isFullMarketingAdmin = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Dashback', 'super user'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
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
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4 shrink-0">
        <div>
          <h1 className="text-3xl font-normal tracking-tight text-slate-800 flex items-center gap-2">
            Opt-Outs & Suppressions
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Manage global opt-out registries, unsubscribe requests, and email suppression rules across campaigns
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <SuppressionList />
      </div>
    </div>
  );
}
