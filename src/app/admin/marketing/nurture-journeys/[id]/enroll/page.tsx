import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Enroll in Nurture Journey',
};

export default function Page() {
  return <PageClient />;
}
