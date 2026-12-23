import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Marketing Analytics Overview',
};

export default function MarketingAnalyticsRedirectPage() {
  redirect('/posthog-analytics');
}
