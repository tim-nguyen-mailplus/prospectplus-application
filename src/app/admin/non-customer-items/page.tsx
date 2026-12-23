import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Non-Customer Items Catalog',
};

export default function Page() {
  return <PageClient />;
}
