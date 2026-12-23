'use client';

import React, { Suspense } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { CustomerInvoicingClient } from '@/components/admin/customer-invoicing-client';
import { canAccessCustomerInvoicing, isExcludedAccountingUser, isFranchiseeRole } from '@/lib/lead-permissions';

export default function CustomerInvoicingPage() {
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
    return <AccessDenied customPageName="Customer Invoicing" />;
  }

  return (
    <div className="flex-1 space-y-4 p-4 md:p-8 pt-6">
      <Suspense
        fallback={<FullScreenLoader />}
      >
        <CustomerInvoicingClient />
      </Suspense>
    </div>
  );
}
