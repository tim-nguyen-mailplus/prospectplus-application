'use client';

import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { CampaignAnalytics } from '@/components/marketing/campaign-analytics';
import { Activity } from 'lucide-react';

export default function RealTimeAnalyticsPage() {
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
    <div className="min-h-screen bg-[#d0dfcd]">
      <div className="flex flex-col gap-5 p-4 sm:p-6 w-full max-w-[1600px] mx-auto">
        {/* Header Panel */}
        <div className="bg-white rounded-xl border border-slate-200/80 px-6 py-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b]">
                <Activity className="h-3 w-3" aria-hidden="true" />
                Outbound Telemetry &amp; Attribution
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                </span>
                Live Pixel &amp; CTA Tracking
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 mt-1.5">
              Real-Time Analytics
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Track outbound email opens, interactive CTA button clicks, delivery statuses, and recipient engagement timelines in real time.
            </p>
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <CampaignAnalytics />
        </div>
      </div>
    </div>
  );
}
