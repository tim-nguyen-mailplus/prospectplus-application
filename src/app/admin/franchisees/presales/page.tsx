import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Franchisee Presales & Onboarding',
};

export default function Page() {
  return <PageClient />;
}
