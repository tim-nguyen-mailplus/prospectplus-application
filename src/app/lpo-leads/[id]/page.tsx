import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'LPO Lead Profile',
};

export default function Page() {
  return <PageClient />;
}
