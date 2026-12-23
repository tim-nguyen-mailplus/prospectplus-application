import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Invoice Rate Change Requests',
};

export default function Page() {
  return <PageClient />;
}
