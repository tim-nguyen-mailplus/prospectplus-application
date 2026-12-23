import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Financial Management Report',
};

export default function Page() {
  return <PageClient />;
}
