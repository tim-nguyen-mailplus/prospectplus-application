import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Debt Collections Overview',
};

export default function Page() {
  return <PageClient />;
}
