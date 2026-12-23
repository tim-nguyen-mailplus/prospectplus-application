import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'My Calls',
};

export default function MyCallsRedirectPage() {
  redirect('/my-inbound-calls');
}
