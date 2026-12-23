import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Service Desk Reporting',
};

export default function Page() {
  return <PageClient />;
}
