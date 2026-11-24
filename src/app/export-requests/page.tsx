'use client';

import React, { Suspense } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import ExportRequestsClient from '@/components/export-requests/export-requests-client';

export default function ExportRequestsPage() {
  const { loading } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  return (
    <div className="flex-1 w-full min-h-screen bg-[#d0dfcd]">
      <Suspense fallback={<FullScreenLoader />}>
        <ExportRequestsClient />
      </Suspense>
    </div>
  );
}
