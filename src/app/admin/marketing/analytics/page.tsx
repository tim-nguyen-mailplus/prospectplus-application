import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Marketing Analytics',
};

export default function Page() {
  return <PageClient />;
}
