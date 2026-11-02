import React, { Suspense } from 'react';
import FranchiseeUpdateDetailsClient from '@/components/franchisee/franchisee-update-details-client';
import { FullScreenLoader } from '@/components/ui/loader';

export const metadata = {
  title: 'Update Contact & 2FA Settings | MailPlus',
  description: 'Update your registered mobile number, personal email, and two-factor authentication preferences.',
};

export default function FranchiseeUpdateDetailsPage() {
  return (
    <Suspense
      fallback={<FullScreenLoader message="Loading contact & 2FA preferences..." />}
    >
      <FranchiseeUpdateDetailsClient />
    </Suspense>
  );
}
