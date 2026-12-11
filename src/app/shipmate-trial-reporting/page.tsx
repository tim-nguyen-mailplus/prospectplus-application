import { TrialReportingClient } from '@/components/shared/trial-reporting-client';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'ShipMate Free Trial Report | ProspectPlus',
  description:
    'Management report showing ShipMate Free Trial interest, started trials, ended trials with reasons, and sign-ups across Website and Outbound channels.',
};

export default function ShipMateTrialReportingPage() {
  return (
    <TrialReportingClient
      productName="ShipMate"
      apiEndpoint="/api/reporting/shipmate-trials"
      reportTitle="ShipMate Free Trial Report"
      reportDescription="Track ShipMate Free Trial interest, trial starts, active trials, ended trials (with reasons), and final sign-ups across Website and Outbound channels."
      csvFilePrefix="shipmate-free-trial-report"
      jobColumnLabel="ShipMate Jobs"
    />
  );
}
