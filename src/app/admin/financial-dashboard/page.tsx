import { redirect } from 'next/navigation';

export default function FinancialDashboardRedirectPage() {
  redirect('/admin/chart-of-accounts');
}
