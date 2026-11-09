'use client';

import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { CampaignScheduler } from '@/components/marketing/campaign-scheduler';

export default function CampaignsPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const activeRoleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isAllowed =
    (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Dashback', 'super user'].includes(userProfile.activeRole)) ||
    activeRoleNorm === 'customer service' ||
    activeRoleNorm === 'customer success' ||
    user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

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
      <div className="flex flex-col gap-6 p-6 max-w-7xl mx-auto">
        <div className="bg-white rounded-xl border border-slate-200/80 px-6 py-5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b]">
                Outbound Marketing Hub
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 mt-1">
              Campaigns &amp; Queues
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Design, segment, schedule, and dispatch targeted email and SMS campaigns to leads, signed customers, and franchisees.
            </p>
          </div>
        </div>

        <CampaignScheduler />
      </div>
    </div>
  );
}
