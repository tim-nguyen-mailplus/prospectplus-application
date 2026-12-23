import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Create New Lead',
};

export default function Page() {
  return <PageClient />;
}
