"use client";

import React from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { AmEscalationWorkspace } from '@/components/account-manager/am-escalation-workspace';

const ALLOWED_ROLES = [
  'Account Manager',
  'Account Managers',
  'admin',
  'superadmin',
  'super user',
  'Customer Success',
];

export default function AmEscalationDetailPage() {
  const params = useParams<{ requestId: string }>();
  const { userProfile, loading } = useAuth();
  const activeRole = userProfile?.activeRole || '';
  const hasAccess = ALLOWED_ROLES.some(
    (r) => r.toLowerCase() === activeRole.toLowerCase()
  );

  if (loading) return <FullScreenLoader />;

  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-8 max-w-md shadow-xs">
          <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
          <p className="text-sm text-slate-600 mt-2">
            You do not have permission to view this AM Escalation workspace.
          </p>
        </div>
      </div>
    );
  }

  return <AmEscalationWorkspace requestId={String(params?.requestId || '')} />;
}
