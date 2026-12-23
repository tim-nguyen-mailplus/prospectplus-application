import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Create Service Desk Ticket',
};

export default function Page() {
  return <PageClient />;
}
