'use client';

import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader } from '@/components/ui/loader';
import { NurtureJourneys } from '@/components/marketing/nurture-journeys';
import { GitBranch, Clock } from 'lucide-react';

export default function NurtureJourneysPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();

  const isAllowed = (userProfile?.activeRole && ['admin', 'Marketing Manager', 'Dashback'].includes(userProfile.activeRole)) || user?.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

  useEffect(() => {
    if (!loading && !isAllowed) {
      router.replace('/leads');
    }
  }, [loading, isAllowed, router]);

  if (loading || !isAllowed) {
    return (
      <div className="flex h-[60vh] w-full items-center justify-center bg-[#d0dfcd]">
        <Loader />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <div className="flex flex-col gap-5 p-4 sm:p-6 max-w-[1600px] mx-auto">
        {/* Page Header Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white rounded-xl border border-slate-200/80 px-6 py-5 shadow-sm">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20">
                <GitBranch className="h-3 w-3" aria-hidden="true" />
                Automated Drip Engine
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                Engine Active &bull; Hourly Cron
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1.5">
              Nurture Journeys
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Design automated triggers, wait durations, conditional branches, and lead auto-reassignment sequences
            </p>
          </div>
          <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 bg-slate-50 px-3.5 py-2 rounded-lg border border-slate-200/80">
            <Clock className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
            <span>Executes automatically at the top of every hour (AEST/AEDT)</span>
          </div>
        </div>

        <NurtureJourneys />
      </div>
    </div>
  );
}
