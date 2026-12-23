import React, { Suspense } from 'react';
import FranchiseeZonePricingClient from '@/components/franchisee/zone-pricing-client';
import { FullScreenLoader } from '@/components/ui/loader';

export const metadata = {
  title: 'LocalMile H2H Zone Pricing | ProspectPlus',
  description:
    'Configure franchisee H2H zone pricing tiers, map suburbs and postcodes via Google Places, approve territory zones, and sync eligible customers to LocalMile.',
};

export default function FranchiseeZonePricingPage() {
  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <Suspense fallback={<FullScreenLoader message="Loading LocalMile Zone Pricing..." />}>
        <FranchiseeZonePricingClient />
      </Suspense>
    </div>
  );
}
