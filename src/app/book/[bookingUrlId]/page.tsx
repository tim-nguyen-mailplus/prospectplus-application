import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Book an Appointment',
};

export default function Page() {
  return <PageClient />;
}
