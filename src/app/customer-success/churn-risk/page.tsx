import type { Metadata } from 'next';
import { ChurnRiskDashboard } from '@/components/customer-success/churn-risk-dashboard';

export const metadata: Metadata = {
  title: 'Churn-Risk Early Warning & Save Playbooks',
  description:
    'Proactive churn-risk detection combining parcel scan drop-offs, ticket friction, and overdue invoices with AI save playbooks.',
};

export default function ChurnRiskPage() {
  return <ChurnRiskDashboard />;
}
