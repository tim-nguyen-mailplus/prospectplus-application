import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Unassigned Calls',
};

export default function UnassignedCallsRedirectPage() {
  redirect('/unassigned-calls');
}
