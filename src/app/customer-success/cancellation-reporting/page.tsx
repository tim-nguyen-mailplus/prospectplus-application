import CancellationReportingClient from '@/components/customer-success/cancellation-reporting-client';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Customer Cancellation & Retention Report',
  description: 'Analytics and financial impact reporting for customer cancellations, retentions, themes, whys, and reasons.',
};

export default function CancellationReportingPage() {
  return <CancellationReportingClient />;
}
