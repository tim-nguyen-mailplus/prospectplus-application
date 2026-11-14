import { redirect } from 'next/navigation';

export default async function LpoOpportunityRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/lpo-opportunities/${encodeURIComponent(id)}`);
}
