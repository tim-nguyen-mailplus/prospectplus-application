import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'LPO Opportunities',
};

export default function Page() {
  return <PageClient />;
}
