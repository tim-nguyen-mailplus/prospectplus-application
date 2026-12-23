import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'LocalMile Registration',
};

export default function Page() {
  return <PageClient />;
}
