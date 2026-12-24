import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'AI Shared Mailbox',
};

export default function Page() {
  return <PageClient />;
}
