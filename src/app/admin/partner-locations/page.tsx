import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Partner Locations Directory',
};

export default function Page() {
  return <PageClient />;
}
