import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Sales Commission',
};

export default function Page() {
  return <PageClient />;
}
