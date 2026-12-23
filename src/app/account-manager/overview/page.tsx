import AmOverviewDashboard from '@/components/account-manager/am-overview-dashboard';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Account Manager Overview',
  description: 'Personal overview dashboard for Account Managers',
};

export default function AccountManagerOverviewPage() {
  return <AmOverviewDashboard />;
}
