import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Top Scan Users Contact Report',
};

export default function Page() {
  return <PageClient />;
}
