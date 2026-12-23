import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Parcel Scan Insights',
};

export default function Page() {
  return <PageClient />;
}
