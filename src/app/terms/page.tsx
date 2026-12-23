import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Terms & Conditions',
};

export default function Page() {
  return <PageClient />;
}
