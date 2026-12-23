import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Reset Password',
};

export default function Page() {
  return <PageClient />;
}
