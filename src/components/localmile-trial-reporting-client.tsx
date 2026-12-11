'use client';

import { TrialReportingClient } from '@/components/shared/trial-reporting-client';

export default function LocalMileTrialReportingClient() {
  return (
    <TrialReportingClient
      productName="LocalMile"
      apiEndpoint="/api/reporting/localmile-trials"
      reportTitle="LocalMile Free Trial Report"
      reportDescription="Track LocalMile Free Trial interest, trial starts, active trials, ended trials (with reasons), and final sign-ups across Website and Outbound channels."
      csvFilePrefix="localmile-free-trial-report"
      jobColumnLabel="Jobs"
    />
  );
}
