import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'LPO Opportunity Detail',
};

export default async function LpoOpportunityRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/lpo-opportunities/${encodeURIComponent(id)}`);
}
