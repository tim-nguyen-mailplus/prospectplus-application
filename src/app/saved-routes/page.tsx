import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Saved Routes',
};

export default function Page() {
  return <PageClient />;
}
