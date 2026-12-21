
"use client";

import UnifiedCallsClient from '@/components/reports/unified-calls-client';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';

export default function AllCallsPage() {
  const { userProfile, loading } = useAuth();

  const hasAccess =
    userProfile?.activeRole &&
    [
      'admin',
      'Marketing Manager',
      'Field Sales',
      'Field Sales Admin',
      'user',
      'Dashback',
      'Sales Manager',
      'Account Manager',
      'Account Managers',
      'account managers',
      'Outbound Admin',
    ].includes(userProfile.activeRole);

  if (loading) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">
          You do not have permission to view this page. Please contact Ankith Ravindran if you need access.
        </p>
      </div>
    );
  }

  return (
    <UnifiedCallsClient
      defaultDirection="all"
      defaultStatus="all"
      defaultTab="analytics"
      defaultViewMode="reporting"
      defaultDatePreset="last_14_days"
      pageTitle="Call Intelligence & Reporting"
      pageDescription="Unified 8x8 Work and DialPad inbound, outbound, and missed call activity across users and phone lines."
    />
  );
}
