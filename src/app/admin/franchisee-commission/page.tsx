'use client';

import React from 'react';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import FranchiseeCommissionClient from '@/components/franchisee-commission/franchisee-commission-client';
import { canAccessFranchiseeCommission } from '@/lib/lead-permissions';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export default function FranchiseeCommissionPage() {
  const { user, loading, isSuperAdmin, userProfile } = useAuth();

  if (loading) {
    return <FullScreenLoader />;
  }

  const hasAccess = canAccessFranchiseeCommission(userProfile, isSuperAdmin, user?.uid);

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] text-center p-6 bg-[#d0dfcd]">
        <div className="bg-white p-8 rounded-2xl border border-slate-200/80 shadow-md max-w-md space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Access Restricted</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Franchisee Commission reporting is available to authorized Franchisees, Finance Managers, and System Administrators.
          </p>
          <div className="pt-2">
            <Button asChild className="bg-[#095c7b] hover:bg-[#07475f] text-white">
              <Link href="/">Return to Dashboard</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 w-full bg-[#d0dfcd]">
      <FranchiseeCommissionClient />
    </div>
  );
}

