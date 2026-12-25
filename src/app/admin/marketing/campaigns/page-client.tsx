'use client';

import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { CampaignScheduler } from '@/components/marketing/campaign-scheduler';
import { PageHeader } from '@/components/ui/page-header';

export default function CampaignsPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const activeRoleNorm = (userProfile?.activeRole || '').toLowerCase().replace(/_/g, ' ').trim();
  const isAllowed =
    (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Marketing Specialist', 'Dashback', 'super user'].includes(userProfile.activeRole)) ||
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
        <CampaignScheduler
          header={
            <PageHeader
              eyebrow={
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b]">
                  Outbound Marketing Hub
                </span>
              }
              title="Campaigns & Queues"
              description="Design, segment, schedule, and dispatch targeted email and SMS campaigns to leads, signed customers, franchisees, and internal staff."
            />
          }
        />
      </div>
    </div>
  );
}
