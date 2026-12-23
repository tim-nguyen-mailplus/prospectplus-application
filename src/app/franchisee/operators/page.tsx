import React, { Suspense } from 'react';
import FranchiseeOperatorsDirectoryClient from '@/components/franchisee/franchisee-operators-directory-client';
import { FullScreenLoader } from '@/components/ui/loader';

export const metadata = {
  title: 'My Territory Operators Directory',
  description: 'View and manage operators and drivers across your franchisee territory.',
};

export default function FranchiseeOperatorsPage() {
  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <Suspense
        fallback={
          <FullScreenLoader message="Loading Operators Directory..." />
        }
      >
        <FranchiseeOperatorsDirectoryClient />
      </Suspense>
    </div>
  );
}

