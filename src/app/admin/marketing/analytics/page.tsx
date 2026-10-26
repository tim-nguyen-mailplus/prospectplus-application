'use client';

import { useAuth } from '@/hooks/use-auth';
import { Loader } from '@/components/ui/loader';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { CampaignAnalytics } from '@/components/marketing/campaign-analytics';

export default function RealTimeAnalyticsPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const isFullMarketingAdmin = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Dashback', 'super user'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';
  const isAmOrSalesManager = (userProfile?.activeRole && ['Sales Manager', 'Account Managers', 'Account Manager', 'account managers'].includes(userProfile.activeRole));
  const isCustomerService = userProfile?.activeRole === 'Customer Service';
  const isAllowed = isFullMarketingAdmin || isAmOrSalesManager || isCustomerService;

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [loading, isAllowed, router]);

  if (loading || !isAllowed) {
    return (
      <div className="flex h-[60vh] w-full items-center justify-center">
        <Loader />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 w-full max-w-[1600px] mx-auto min-h-screen">
      {/* Header Panel */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4 shrink-0">
        <div>
          <h1 className="text-3xl font-normal tracking-tight text-slate-800 flex items-center gap-2">
            Real-Time Analytics
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Track outbound email opens, action button clicks, delivery statuses, and engagement metrics in real time
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <CampaignAnalytics />
      </div>
    </div>
  );
}
