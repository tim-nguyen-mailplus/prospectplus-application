import React, { Suspense } from 'react';
import ApprovalsCenterClient from '@/components/approvals/approvals-center-client';
import { FullScreenLoader } from '@/components/ui/loader';

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <ApprovalsCenterClient />
    </Suspense>
  );
}
