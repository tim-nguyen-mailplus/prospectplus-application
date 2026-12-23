import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Document Request Signature',
};

export default function Page(props: { params: Promise<{ token: string }> }) {
  return <PageClient {...props} />;
}
