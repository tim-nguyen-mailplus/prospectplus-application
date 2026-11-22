import CsDeskOverviewDashboard from '@/components/customer-service/cs-desk-overview-dashboard';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Service Desk Overview | ProspectPlus',
  description: 'Overview dashboard for Customer Service & Service Desk',
};

export default function ServiceDeskOverviewPage() {
  return <CsDeskOverviewDashboard />;
}
