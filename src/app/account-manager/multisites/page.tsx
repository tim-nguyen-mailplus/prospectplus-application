import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Account Manager Multi-Sites',
};

export default function AccountManagerMultiSitesRedirectPage() {
  redirect('/multisites');
}
