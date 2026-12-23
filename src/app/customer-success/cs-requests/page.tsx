import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Customer Success Requests Queue',
};

export default function CSRequestsRedirectPage() {
  redirect('/customer-success/requests');
}
