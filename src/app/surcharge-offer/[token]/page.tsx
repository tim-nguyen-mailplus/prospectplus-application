import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Fuel Surcharge Offer',
};

export default function Page() {
  return <PageClient />;
}
