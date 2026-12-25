'use client';

import LeadsMapClient from '@/components/leads-map-client';
import { useAuth } from '@/hooks/use-auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { PageHeader } from '@/components/ui/page-header';

export default function TerritoryMapPage() {
  const { userProfile, isSuperAdmin, loading } = useAuth();
  const router = useRouter();

  const isFranchisee = userProfile?.activeRole === 'Franchisee' || userProfile?.activeRole?.toLowerCase() === 'franchisee' || userProfile?.role === 'Franchisee' || userProfile?.role?.toLowerCase() === 'franchisee';
  const allowedRoles = ['admin', 'super user', 'superadmin', 'Lead Gen', 'Lead Gen Admin', 'Dashback', 'Marketing Specialist'];
  const hasAccess = !isFranchisee && (isSuperAdmin || (userProfile?.activeRole && allowedRoles.includes(userProfile.activeRole)));
  if (loading) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground">You do not have permission to view this page. Please contact Ankith Ravindran if you need access.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 h-full">
      <LeadsMapClient
        header={
          <PageHeader
            title="Route Planner Map"
            description="Plan sales routes and visualize leads and signed customers on the map."
          />
        }
      />
    </div>
  );
}
