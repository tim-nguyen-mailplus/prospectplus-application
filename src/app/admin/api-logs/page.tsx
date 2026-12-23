import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Integration & API Activity Logs',
};

export default function Page() {
  return <PageClient />;
}
