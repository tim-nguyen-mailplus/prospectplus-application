import React, { Suspense } from 'react';
import FranchiseeLeaveRegisterClient from '@/components/franchisee/franchisee-leave-register-client';
import { FullScreenLoader } from '@/components/ui/loader';

export const metadata = {
  title: 'Franchisee Leave Register | MailPlus',
  description:
    'Register planned franchisee leave dates, covering operator/driver contact details, and customer notification status.',
};

export default function FranchiseeLeaveRegisterPage() {
  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <Suspense
        fallback={
          <FullScreenLoader message="Loading Franchisee Leave Register..." />
        }
      >
        <FranchiseeLeaveRegisterClient />
      </Suspense>
    </div>
  );
}
