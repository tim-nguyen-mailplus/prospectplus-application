'use client';

import React, { Suspense } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import {
  canAccessInvoicesAndCredits,
  isExcludedAccountingUser,
} from '@/lib/lead-permissions';
import { InvoicesWorkbenchClient } from '@/components/invoices/invoices-workbench-client';

export default function AdminInvoicesPage() {
  const { user, userProfile, isSuperAdmin, loading } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess =
    !isExcludedAccountingUser(userProfile, user?.uid) &&
    canAccessInvoicesAndCredits(userProfile, isSuperAdmin, user?.uid);

  if (!hasAccess) {
    return <AccessDenied customPageName="Invoices & Credits" />;
  }

  return (
    <Suspense fallback={<FullScreenLoader />}>
      <InvoicesWorkbenchClient />
    </Suspense>
  );
}
