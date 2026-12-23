import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Extract Service Desk Tickets',
};

export default function Page() {
  return <PageClient />;
}
