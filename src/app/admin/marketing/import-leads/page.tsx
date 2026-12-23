import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Import Marketing Leads',
};

export default function Page() {
  return <PageClient />;
}
