import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Invoicing Completion',
};

export default function Page() {
  return <PageClient />;
}
