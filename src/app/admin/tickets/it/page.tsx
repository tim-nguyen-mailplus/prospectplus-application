import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'IT Support Tickets',
};

export default function Page() {
  return <PageClient />;
}
