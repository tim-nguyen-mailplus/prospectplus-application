import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'My Inbound Calls',
};

export default function Page() {
  return <PageClient />;
}
