import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Account Manager Escalation Detail',
};

export default function Page() {
  return <PageClient />;
}
