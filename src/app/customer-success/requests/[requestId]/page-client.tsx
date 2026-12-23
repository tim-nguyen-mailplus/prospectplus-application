"use client";

import React from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { CsRequestDetailWorkspace } from '@/components/customer-success/cs-request-detail-workspace';

export default function CSRequestDetailPage() {
  const params = useParams<{ requestId: string }>();
  const { userProfile, loading } = useAuth();

  const hasAccess =
    userProfile?.activeRole &&
    ['admin', 'Customer Success', 'Marketing Manager'].includes(userProfile.activeRole);

  if (loading) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-8 max-w-md shadow-xs">
          <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
          <p className="text-sm text-slate-600 mt-2">
            You do not have permission to view this page. Please contact Ankith Ravindran if you need access.
          </p>
        </div>
      </div>
    );
  }

  return <CsRequestDetailWorkspace requestId={String(params?.requestId || '')} />;
}
