import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Verify Email Address',
};

export default function Page() {
  return <PageClient />;
}
