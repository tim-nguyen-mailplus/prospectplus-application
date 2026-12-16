"use client";

import MyInboundCallsClient from '@/components/my-inbound-calls-client';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';

export default function MyInboundCallsPage() {
  const { user, userProfile, loading: authLoading } = useAuth();

  if (authLoading) {
    return <FullScreenLoader />;
  }

  if (!user && !userProfile) {
    return <AccessDenied />;
  }

  const isFranchisee = userProfile?.activeRole === 'Franchisee' || userProfile?.role === 'Franchisee';
  const hasLinkedTelephony = Boolean(
    (userProfile?.telcodePhoneNumber && userProfile.telcodePhoneNumber.trim().length > 0) ||
    (userProfile?.dialpadPhoneNumber && userProfile.dialpadPhoneNumber.trim().length > 0) ||
    (userProfile?.eightByEightPhoneNumber && userProfile.eightByEightPhoneNumber.trim().length > 0) ||
    userProfile?.telcodeUserId ||
    userProfile?.dialpadUserId ||
    userProfile?.eightByEightExtension
  );

  if (isFranchisee || !hasLinkedTelephony) {
    return <AccessDenied />;
  }

  return <MyInboundCallsClient />;
}
