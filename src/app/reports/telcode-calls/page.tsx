import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Virtual Assistant Calls Report',
};

export default function TelcodeCallsRedirectPage() {
  redirect('/reports/virtual-assistant');
}
