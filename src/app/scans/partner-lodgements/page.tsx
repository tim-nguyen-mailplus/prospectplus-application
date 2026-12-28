import type { Metadata } from 'next';
import { PartnerLodgementsClient } from '@/components/scans/partner-lodgements-client';

export const metadata: Metadata = {
  title: 'Partner Location Lodgements',
};

export default function PartnerLodgementsPage() {
  return <PartnerLodgementsClient />;
}
