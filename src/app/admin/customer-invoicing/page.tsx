import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Customer Invoicing',
};

export default function Page() {
  return <PageClient />;
}
