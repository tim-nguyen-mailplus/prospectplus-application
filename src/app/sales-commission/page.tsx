'use client';

import React, { Suspense } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { SalesCommissionClient } from '@/components/sales-commission/sales-commission-client';

const ALLOWED_ROLES = new Set([
  'admin',
  'superadmin',
  'sales manager',
  'finance manager',
  'finanace manager',
]);

function normalizeRole(role: unknown): string {
  return String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
}

export default function SalesCommissionPage() {
  const { userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (authLoading || loadingPermissions) {
    return <FullScreenLoader message="Checking permissions..." />;
  }

  const roleCandidates = [
    userProfile?.activeRole,
    userProfile?.role,
    ...(Array.isArray(userProfile?.assignedRoles) ? userProfile.assignedRoles : []),
  ];

  const hasRoleAccess =
    isSuperAdmin ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean((userProfile as any)?.superAdmin) ||
    roleCandidates.some((r) => ALLOWED_ROLES.has(normalizeRole(r)));

  const hasAccess = canView('salesCommissionSignups') || hasRoleAccess;

  if (!hasAccess) {
    return <AccessDenied customPageName="Sales Commission Signups" />;
  }

  return (
    <Suspense fallback={<FullScreenLoader message="Loading sales commissions..." />}>
      <SalesCommissionClient />
    </Suspense>
  );
}
