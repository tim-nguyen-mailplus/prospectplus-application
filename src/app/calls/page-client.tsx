"use client";

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import UnifiedCallsClient from '@/components/reports/unified-calls-client';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { canViewAllCalls } from '@/lib/telephony';

function AllCallsContent() {
  const { user, userProfile, loading } = useAuth();
  const searchParams = useSearchParams();

  if (loading) {
    return <FullScreenLoader />;
  }

  const activeRole = String(userProfile?.activeRole || userProfile?.role || '').trim().toLowerCase();
  const isFranchisee = activeRole === 'franchisee';

  if ((!user && !userProfile) || isFranchisee) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">
          You do not have permission to view this page. Please contact Ankith Ravindran if you need access.
        </p>
      </div>
    );
  }

  const canSeeAll = canViewAllCalls(userProfile);
  const dirParam = searchParams.get('direction');
  const statusParam = searchParams.get('status');

  const defaultDirection =
    dirParam === 'inbound' || dirParam === 'outbound' ? dirParam : 'all';
  const defaultStatus =
    statusParam === 'answered' ||
    statusParam === 'missed' ||
    statusParam === 'outbound_unanswered' ||
    statusParam === 'unaddressed'
      ? statusParam
      : 'all';

  return (
    <UnifiedCallsClient
      defaultDirection={defaultDirection}
      defaultStatus={defaultStatus}
      defaultTab="analytics"
      defaultViewMode="reporting"
      defaultDatePreset="last_14_days"
      canViewAllCalls={canSeeAll}
      pageTitle={canSeeAll ? 'Call Intelligence & Reporting' : 'My Calls & Reporting'}
      pageDescription={
        canSeeAll
          ? 'Unified 8x8 Work and DialPad inbound, outbound, and missed call activity across users and phone lines.'
          : 'Your personal 8x8 Work inbound, outbound, and missed call activity, recordings, and transcripts.'
      }
    />
  );
}

export default function AllCallsPage() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <AllCallsContent />
    </Suspense>
  );
}
