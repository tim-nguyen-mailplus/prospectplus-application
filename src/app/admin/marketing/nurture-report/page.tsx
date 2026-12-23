import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Nurture Journey Report',
};

export default function Page() {
  return <PageClient />;
}
