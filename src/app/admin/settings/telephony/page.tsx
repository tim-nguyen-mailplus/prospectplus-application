import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Telephony & Phone System Switch',
};

export default function Page() {
  return <PageClient />;
}
