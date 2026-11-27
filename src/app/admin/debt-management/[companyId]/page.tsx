'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { useToast } from '@/hooks/use-toast';
import { FullScreenLoader } from '@/components/ui/loader';
import { Button } from '@/components/ui/button';
import { DebtActionWorkbench } from '@/components/debt-management/debt-action-workbench';
import { DebtAccount, DebtAssignedUser } from '@/lib/debt-management-types';
import { isExcludedAccountingUser } from '@/lib/lead-permissions';
import { ArrowLeft, AlertTriangle, RefreshCw } from 'lucide-react';

export default function WorkAccountPage() {
  const params = useParams();
  const router = useRouter();
  const { toast } = useToast();
  const { user, loading, userProfile } = useAuth();
  const { canView, loadingPermissions } = usePermissions();

  const companyId = typeof params?.companyId === 'string' ? decodeURIComponent(params.companyId) : '';

  const [account, setAccount] = useState<DebtAccount | null>(null);
  const [teamMembers, setTeamMembers] = useState<DebtAssignedUser[]>([]);
  const [canManageAllocations, setCanManageAllocations] = useState(false);
  const [prevCompanyId, setPrevCompanyId] = useState<string | null>(null);
  const [nextCompanyId, setNextCompanyId] = useState<string | null>(null);
  const [isLoadingAccount, setIsLoadingAccount] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hasAccess = !isExcludedAccountingUser(userProfile, user?.uid) && canView('debtManagement');

  const fetchAccount = useCallback(
    async (showLoader = true) => {
      if (!companyId || !user?.uid) return;
      if (showLoader) setIsLoadingAccount(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/debt-management?companyId=${encodeURIComponent(companyId)}`,
          {
            headers: {
              'x-user-uid': user.uid,
              'x-user-role': userProfile?.activeRole || userProfile?.role || '',
              'x-user-email': userProfile?.email || user?.email || '',
            },
          }
        );
        const data = await res.json();
        if (!res.ok || !data.success || !data.account) {
          throw new Error(data.message || 'Unable to load account details.');
        }
        setAccount(data.account);
        setTeamMembers(data.teamMembers || []);
        setCanManageAllocations(Boolean(data.canManageAllocations));
        setPrevCompanyId(data.prevCompanyId || null);
        setNextCompanyId(data.nextCompanyId || null);
      } catch (err: any) {
        console.error('[WorkAccountPage] Error:', err);
        setErrorMsg(err?.message || 'Failed to load account.');
      } finally {
        if (showLoader) setIsLoadingAccount(false);
      }
    },
    [companyId, user?.uid, user?.email, userProfile?.activeRole, userProfile?.role, userProfile?.email]
  );

  useEffect(() => {
    if (!loading && !loadingPermissions && hasAccess && companyId && user?.uid) {
      fetchAccount(true);
    }
  }, [loading, loadingPermissions, hasAccess, companyId, user?.uid, fetchAccount]);

  const handleToggleWatch = async (
    targetCompanyId: string,
    invoiceId: string,
    invoiceDocumentID?: string,
    watch?: boolean
  ) => {
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': user?.uid || '',
          'x-user-name': userProfile?.displayName || user?.displayName || 'Staff',
          'x-user-email': userProfile?.email || user?.email || '',
        },
        body: JSON.stringify({
          action: 'toggle_invoice_payment_watch',
          companyId: targetCompanyId,
          invoiceId,
          invoiceDocumentID,
          watch,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to toggle payment alert.');
      }
      toast({
        title: data.isWatching ? 'Payment Alert Enabled' : 'Payment Alert Removed',
        description: data.message,
      });
      await fetchAccount(false);
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Failed to update payment watch.',
        variant: 'destructive',
      });
    }
  };

  if (loading || loadingPermissions) {
    return <FullScreenLoader />;
  }

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen text-center space-y-4 bg-[#d0dfcd] p-6">
        <h2 className="text-2xl font-bold text-destructive">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          Only Admins, SuperAdmins, Finance Managers, and Finance are authorized to access the Debt Management System.
        </p>
      </div>
    );
  }

  if (isLoadingAccount) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-6">
        <FullScreenLoader message="Loading customer debt workbench..." />
      </div>
    );
  }

  if (errorMsg || !account) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-6 lg:p-8 flex items-center justify-center">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-slate-900">Account Unavailable</h1>
            <p className="text-xs text-slate-500">
              {errorMsg || 'We could not find this customer account.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-2">
            <Button asChild variant="outline" size="sm" className="rounded-xl text-xs">
              <Link href="/admin/debt-management">
                <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                Back to Queue
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => fetchAccount(true)}
              className="rounded-xl text-xs bg-[#095c7b] hover:bg-[#074760] text-white"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <DebtActionWorkbench
        account={account}
        onClose={() => router.push('/admin/debt-management')}
        onUpdated={() => fetchAccount(false)}
        currentUser={{
          name: userProfile?.displayName || user?.displayName || userProfile?.firstName || 'Staff',
          email: userProfile?.email || user?.email || '',
          uid: user?.uid,
        }}
        teamMembers={teamMembers}
        canManageAllocations={canManageAllocations}
        onToggleWatch={handleToggleWatch}
        onNavigatePrev={
          prevCompanyId
            ? () => router.push(`/admin/debt-management/${encodeURIComponent(prevCompanyId)}`)
            : undefined
        }
        onNavigateNext={
          nextCompanyId
            ? () => router.push(`/admin/debt-management/${encodeURIComponent(nextCompanyId)}`)
            : undefined
        }
      />
    </div>
  );
}
