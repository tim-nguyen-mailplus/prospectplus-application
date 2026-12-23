import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'My App Support Tickets',
};

export default function Page() {
  return <PageClient />;
}
