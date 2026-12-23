import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Data Export Requests',
};

export default function Page() {
  return <PageClient />;
}
