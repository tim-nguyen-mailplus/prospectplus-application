import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Chart of Accounts & General Ledger',
};

export default function Page() {
  return <PageClient />;
}
