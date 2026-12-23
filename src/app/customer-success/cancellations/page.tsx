import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Customer Cancellations',
};

export default function CSCancellationsRedirectPage() {
  redirect('/customer-success/requests');
}
