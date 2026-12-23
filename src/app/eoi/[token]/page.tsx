import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Franchise Expression of Interest',
};

export default function Page() {
  return <PageClient />;
}
