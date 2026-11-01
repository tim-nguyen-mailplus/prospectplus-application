'use client';

import React, { Suspense } from 'react';
import { RunScheduleWorkbench } from '@/components/operations/run-schedule-workbench';
import { FullScreenLoader } from '@/components/ui/loader';

export default function CustomerRunSchedulesPage() {
  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <Suspense fallback={<FullScreenLoader message="Loading Customer Run Schedules..." />}>
        <RunScheduleWorkbench />
      </Suspense>
    </div>
  );
}
