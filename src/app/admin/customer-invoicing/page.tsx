'use client';

import React, { Suspense } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { CustomerInvoicingClient } from '@/components/admin/customer-invoicing-client';
import { canAccessCustomerInvoicing } from '@/lib/lead-permissions';

export default function CustomerInvoicingPage() {
  const { userProfile, isSuperAdmin, loading } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess = canAccessCustomerInvoicing(userProfile, isSuperAdmin);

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
