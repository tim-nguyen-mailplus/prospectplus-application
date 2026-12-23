import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Accounts Enquiries Report',
};

export default function Page() {
  return <PageClient />;
}
