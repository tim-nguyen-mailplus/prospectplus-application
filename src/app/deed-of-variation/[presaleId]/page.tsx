import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Deed of Variation',
};

export default function Page() {
  return <PageClient />;
}
