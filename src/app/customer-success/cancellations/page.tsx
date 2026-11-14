import { redirect } from 'next/navigation';

export default function CSCancellationsRedirectPage() {
  redirect('/customer-success/requests');
}
