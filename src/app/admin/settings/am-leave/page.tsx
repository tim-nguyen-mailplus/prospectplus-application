import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Account Manager Leave & Coverage',
};

export default function Page() {
  return <PageClient />;
}
