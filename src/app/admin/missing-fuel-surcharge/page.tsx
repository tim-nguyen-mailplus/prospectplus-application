import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Missing Fuel Surcharge Audit',
};

export default function Page() {
  return <PageClient />;
}
