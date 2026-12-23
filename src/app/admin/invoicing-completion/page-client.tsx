'use client';

import React, { Suspense } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import {
  canAccessInvoicingCompletion,
  isExcludedAccountingUser,
} from '@/lib/lead-permissions';
import { InvoicingCompletionClient } from '@/components/invoices/invoicing-completion-client';

export default function AdminInvoicingCompletionPage() {
  const { user, userProfile, isSuperAdmin, loading } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess =
    !isExcludedAccountingUser(userProfile, user?.uid) &&
    canAccessInvoicingCompletion(userProfile, isSuperAdmin, user?.uid);

  if (!hasAccess) {
    return <AccessDenied customPageName="Monthly Invoicing Completion" />;
  }

  return (
    <Suspense fallback={<FullScreenLoader />}>
      <InvoicingCompletionClient />
    </Suspense>
  );
}
