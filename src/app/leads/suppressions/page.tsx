import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Lead Suppressions',
};

export default function Page() {
  return <PageClient />;
}
