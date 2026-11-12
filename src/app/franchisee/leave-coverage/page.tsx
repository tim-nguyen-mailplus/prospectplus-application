import React, { Suspense } from 'react';
import FranchiseeLeaveCoverageClient from '@/components/franchisee/franchisee-leave-coverage-client';
import { FullScreenLoader } from '@/components/ui/loader';

export const metadata = {
  title: 'Leave & Coverage Tracker | MailPlus',
  description:
    'Franchisee and operator leave tracker, relief driver coverage matrix, and dispatch timeline for MailPlus Australia.',
};

export default function FranchiseeLeaveCoveragePage() {
  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <Suspense
        fallback={
          <FullScreenLoader message="Loading Leave & Coverage Tracker..." />
        }
      >
        <FranchiseeLeaveCoverageClient />
      </Suspense>
    </div>
  );
}
