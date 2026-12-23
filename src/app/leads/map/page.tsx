import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Leads Territory Map',
};

export default function Page() {
  return <PageClient />;
}
