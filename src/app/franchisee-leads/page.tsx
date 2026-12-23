import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Franchisee Leads',
};

export default function Page() {
  return <PageClient />;
}
