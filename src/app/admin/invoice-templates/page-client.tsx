'use client';

import React from 'react';
import { useAuth } from '@/hooks/use-auth';
import { canManageInvoiceTemplates } from '@/lib/lead-permissions';
import { InvoiceTemplatesPageClient } from '@/components/invoices/invoice-templates-page-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ShieldAlert, Loader2 } from 'lucide-react';

export default function InvoiceTemplatesPage() {
  const { user, userProfile, loading, isSuperAdmin } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-[#1A3D33] font-medium text-sm bg-white px-5 py-3 rounded-lg shadow-sm">
          <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
          Loading Customer Invoice Templates...
        </div>
      </div>
    );
  }

  const isAuthorized = canManageInvoiceTemplates(
    userProfile,
    isSuperAdmin,
    user?.uid
  );

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-6 sm:p-8 flex items-center justify-center">
        <Card className="max-w-md w-full bg-white border-red-200 shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-700 text-lg">
              <ShieldAlert className="h-5 w-5" />
              Access Restricted
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600">
            This page is restricted to Finance, Finance Manager, Admin, and SuperAdmin roles.
          </CardContent>
        </Card>
      </div>
    );
  }

  return <InvoiceTemplatesPageClient />;
}
