import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Financial Dashboard',
};

export default function FinancialDashboardRedirectPage() {
  redirect('/admin/chart-of-accounts');
}
