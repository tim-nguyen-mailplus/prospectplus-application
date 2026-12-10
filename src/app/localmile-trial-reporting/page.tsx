import LocalMileTrialReportingClient from '@/components/localmile-trial-reporting-client';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'LocalMile Free Trial Report | ProspectPlus',
  description:
    'Management report showing LocalMile Free Trial interest, started trials, ended trials with reasons, and sign-ups across Website and Outbound channels.',
};

export default function LocalMileTrialReportingPage() {
  return <LocalMileTrialReportingClient />;
}
