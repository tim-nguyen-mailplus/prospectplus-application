import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Field Check-In',
};

export default function Page() {
  return <PageClient />;
}
