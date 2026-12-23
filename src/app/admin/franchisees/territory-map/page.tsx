import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Franchisee Territory Map',
};

export default function Page() {
  return <PageClient />;
}
