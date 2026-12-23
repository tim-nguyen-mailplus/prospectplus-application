import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Debt Management & Collections',
};

export default function Page() {
  return <PageClient />;
}
