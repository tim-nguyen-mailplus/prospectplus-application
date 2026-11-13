import { redirect } from 'next/navigation';

export default function AccountingRedirectPage() {
  redirect('/admin/chart-of-accounts');
}
