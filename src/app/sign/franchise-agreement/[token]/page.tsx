import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Sign Franchise Agreement',
};

export default function Page(props: { params: Promise<{ token: string }> }) {
  return <PageClient {...props} />;
}
