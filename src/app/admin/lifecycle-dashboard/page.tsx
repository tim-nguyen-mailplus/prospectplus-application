import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Customer Lifecycle Dashboard',
};

export default function AdminLifecycleDashboardPage() {
  redirect('/localmile-trial-reporting');
}
