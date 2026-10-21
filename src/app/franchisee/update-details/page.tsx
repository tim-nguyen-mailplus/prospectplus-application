import React, { Suspense } from 'react';
import FranchiseeUpdateDetailsClient from '@/components/franchisee/franchisee-update-details-client';
import { Loader } from '@/components/ui/loader';

export const metadata = {
  title: 'Update Contact & 2FA Settings | MailPlus',
  description: 'Update your registered mobile number, personal email, and two-factor authentication preferences.',
};

export default function FranchiseeUpdateDetailsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
          <div className="text-center space-y-3">
            <Loader className="mx-auto" />
            <p className="text-sm text-slate-500 font-medium">Loading contact & 2FA preferences...</p>
          </div>
        </div>
      }
    >
      <FranchiseeUpdateDetailsClient />
    </Suspense>
  );
}
