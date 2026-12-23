import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Select Check-In Services',
};

export default function Page() {
  return <PageClient />;
}
