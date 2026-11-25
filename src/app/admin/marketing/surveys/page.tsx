'use client';

import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { FullScreenLoader } from '@/components/ui/loader';
import { PageHeader } from '@/components/ui/page-header';
import { SurveysDashboard } from '@/components/marketing/surveys-dashboard';

export default function MarketingSurveysPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const isAllowed =
    (userProfile?.activeRole &&
      ['admin', 'Marketing Manager', 'Marketing Specialist', 'Dashback', 'super user'].includes(
        userProfile.activeRole
      )) ||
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
        <PageHeader
          eyebrow={
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b]">
              Outbound Marketing Hub
            </span>
          }
          title="Surveys & Feedback"
          description="Create custom surveys, send them to customers, leads, or franchisees, and track real-time responses."
        />

        <SurveysDashboard />
      </div>
    </div>
  );
}
