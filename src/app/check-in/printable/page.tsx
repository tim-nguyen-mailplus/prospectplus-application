import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Printable Check-In Form',
};

export default function Page() {
  return <PageClient />;
}
