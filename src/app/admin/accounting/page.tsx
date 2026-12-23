import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Accounting & General Ledger',
};

export default function AccountingRedirectPage() {
  redirect('/admin/chart-of-accounts');
}
