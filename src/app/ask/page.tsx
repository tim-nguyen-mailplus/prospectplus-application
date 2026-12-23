import type { Metadata } from 'next';
import PageClient from './page-client';

export const metadata: Metadata = {
  title: 'Ask ProspectPlus AI',
};

export default function Page() {
  return <PageClient />;
}
