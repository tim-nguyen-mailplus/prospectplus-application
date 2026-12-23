import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Voice Field Check-In',
};

export default function Page() {
  return <PageClient />;
}
