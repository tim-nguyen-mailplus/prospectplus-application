import CsOverviewDashboard from '@/components/customer-success/cs-overview-dashboard';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Customer Success Overview',
  description: 'Overview dashboard for Customer Success',
};

export default function CustomerSuccessOverviewPage() {
  return <CsOverviewDashboard />;
}
