import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Email Verification Pending',
};

export default function Page() {
  return <PageClient />;
}
