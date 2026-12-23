import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Sign Disclosure Document',
};

export default function Page(props: { params: Promise<{ token: string }> }) {
  return <PageClient {...props} />;
}
