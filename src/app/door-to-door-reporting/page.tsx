import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Door-to-Door Reporting',
};

export default function Page() {
  return <PageClient />;
}
