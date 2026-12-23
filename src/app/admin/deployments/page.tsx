import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Deployments & Release History',
};

export default function Page() {
  return <PageClient />;
}
