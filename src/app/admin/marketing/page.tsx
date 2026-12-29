import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Templates & Library Manager',
};

export default function Page() {
  return <PageClient />;
}
