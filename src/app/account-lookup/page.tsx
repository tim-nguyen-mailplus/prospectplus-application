import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Account Lookup',
};

export default function Page() {
  return <PageClient />;
}
