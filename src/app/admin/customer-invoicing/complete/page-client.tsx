'use client';

import React, { Suspense } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { CompleteMonthlyInvoicingPageClient } from '@/components/admin/complete-monthly-invoicing-page-client';
import {
  canAccessCustomerInvoicing,
  isExcludedAccountingUser,
  isFranchiseeRole,
} from '@/lib/lead-permissions';

export default function CompleteCustomerInvoicingPage() {
  const { user, userProfile, isSuperAdmin, loading } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  const isFranchiseeUser =
    isFranchiseeRole(userProfile) ||
    String(userProfile?.activeRole || userProfile?.role || '').toLowerCase() === 'franchisee';

  const hasAccess =
    !isExcludedAccountingUser(userProfile, user?.uid) &&
    (canView('customerInvoicing') ||
      (isFranchiseeUser && canAccessCustomerInvoicing(userProfile, isSuperAdmin, user?.uid)));

  if (!hasAccess) {
    return <AccessDenied customPageName="Complete Monthly Invoicing" />;
  }

  return (
    <Suspense fallback={<FullScreenLoader />}>
      <CompleteMonthlyInvoicingPageClient />
    </Suspense>
  );
}
