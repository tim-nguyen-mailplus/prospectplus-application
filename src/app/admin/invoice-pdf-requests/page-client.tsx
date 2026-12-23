'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileDown,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { isInvoicePdfManager } from '@/lib/lead-permissions';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';

interface PdfPermissionRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  companyId: string;
  companyName: string;
  invoiceId: string;
  invoiceNumber: string;
  reason?: string;
  status: 'pending' | 'approved_once' | 'approved_always' | 'rejected';
  grantType?: 'once' | 'always' | null;
  reviewedByName?: string;
  reviewedAt?: string;
  createdAt?: string;
}

interface AlwaysAllowedUser {
  uid: string;
  displayName: string;
  email: string;
  role: string;
  grantedAt?: string | null;
  grantedByName?: string | null;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusBadge(status: PdfPermissionRequest['status']) {
  switch (status) {
    case 'pending':
      return (
        <Badge className="bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-100 gap-1">
          <Clock className="h-3 w-3" />
          Pending
        </Badge>
      );
    case 'approved_once':
      return (
        <Badge className="bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-100 gap-1">
          <CheckCircle2 className="h-3 w-3" />
          Approved (One-off)
        </Badge>
      );
    case 'approved_always':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 gap-1">
          <ShieldCheck className="h-3 w-3" />
          Approved (Always)
        </Badge>
      );
    case 'rejected':
      return (
        <Badge className="bg-rose-100 text-rose-800 border border-rose-300 hover:bg-rose-100 gap-1">
          <XCircle className="h-3 w-3" />
          Rejected
        </Badge>
      );
  }
}

export default function InvoicePdfRequestsPage() {
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<PdfPermissionRequest[]>([]);
  const [alwaysAllowedUsers, setAlwaysAllowedUsers] = useState<AlwaysAllowedUser[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'resolved'>('pending');
  const [actioningKey, setActioningKey] = useState<string | null>(null);

  const isManager = isInvoicePdfManager(userProfile, isSuperAdmin);

  const fetchRequests = useCallback(async () => {
    if (!user?.uid || !isManager) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `/api/invoices/pdf-permission?mode=list&requestorUid=${encodeURIComponent(user.uid)}`
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.message || 'Failed to load PDF requests.');
      }
      setRequests(Array.isArray(data.requests) ? data.requests : []);
      setAlwaysAllowedUsers(
        Array.isArray(data.alwaysAllowedUsers) ? data.alwaysAllowedUsers : []
      );
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Failed to load invoice PDF requests.',
      });
    } finally {
      setLoading(false);
    }
  }, [user?.uid, isManager, toast]);

  useEffect(() => {
    if (authLoading) return;
    fetchRequests();
  }, [authLoading, fetchRequests]);

  const handleAction = async (
    requestId: string,
    action: 'approve_once' | 'approve_always' | 'reject'
  ) => {
    if (!user?.uid) return;
    setActioningKey(`${requestId}:${action}`);
    try {
      const res = await fetch('/api/invoices/pdf-permission', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestorUid: user.uid,
          requestId,
          action,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.message || 'Failed to update request.');
      }
      toast({
        title:
          action === 'approve_once'
            ? 'One-off permission granted'
            : action === 'approve_always'
            ? 'Always-allow permission granted'
            : 'Request rejected',
      });
      await fetchRequests();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Action failed',
        description: err?.message || 'Could not update request.',
      });
    } finally {
      setActioningKey(null);
    }
  };

  const handleRevokeAlways = async (targetUserId: string, displayName: string) => {
    if (!user?.uid) return;
    setActioningKey(`revoke:${targetUserId}`);
    try {
      const res = await fetch('/api/invoices/pdf-permission', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestorUid: user.uid,
          targetUserId,
          action: 'revoke_always',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.message || 'Failed to revoke permission.');
      }
      toast({
        title: 'Permission revoked',
        description: `Removed always-allow invoice PDF access for ${displayName}.`,
      });
      await fetchRequests();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Revoke failed',
        description: err?.message || 'Could not revoke permission.',
      });
    } finally {
      setActioningKey(null);
    }
  };

  if (authLoading) {
    return <FullScreenLoader />;
  }

  if (!isManager) {
    return <AccessDenied customPageName="Invoice PDF Approvals" />;
  }

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const filteredRequests = requests.filter((r) => {
    if (statusFilter === 'pending') return r.status === 'pending';
    if (statusFilter === 'resolved') return r.status !== 'pending';
    return true;
  });

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <PageHeader
          title="Invoice PDF Download Approvals"
          description="Review requests from team members to download or print customer invoices as PDF. Grant one-off access for a single invoice or permanent access for all invoices."
          actions={
            <Button
              size="sm"
              variant="outline"
              onClick={fetchRequests}
              disabled={loading}
              className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          }
        />

        {/* Filter Tabs */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant={statusFilter === 'pending' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('pending')}
                className={
                  statusFilter === 'pending'
                    ? 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                    : 'bg-white border-slate-300 text-slate-700'
                }
              >
                Pending ({pendingCount})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === 'resolved' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('resolved')}
                className={
                  statusFilter === 'resolved'
                    ? 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                    : 'bg-white border-slate-300 text-slate-700'
                }
              >
                History ({requests.length - pendingCount})
              </Button>
              <Button
                size="sm"
                variant={statusFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('all')}
                className={
                  statusFilter === 'all'
                    ? 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                    : 'bg-white border-slate-300 text-slate-700'
                }
              >
                All ({requests.length})
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center text-slate-500 gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading requests...
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {statusFilter === 'pending'
                ? 'No pending invoice PDF download requests.'
                : 'No requests found for this filter.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredRequests.map((req) => (
                <div
                  key={req.id}
                  className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 text-sm">
                        {req.userName}
                      </span>
                      <span className="text-xs text-slate-500">({req.userRole})</span>
                      {getStatusBadge(req.status)}
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Customer:{' '}
                        <strong className="text-slate-800">{req.companyName || req.companyId}</strong>
                      </span>
                      <span>
                        Invoice:{' '}
                        <Link
                          href={`/companies/${encodeURIComponent(req.companyId)}/invoices/${encodeURIComponent(req.invoiceId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#095c7b] hover:underline font-medium inline-flex items-center gap-1"
                        >
                          {req.invoiceNumber || req.invoiceId}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </span>
                      <span>Requested: {formatDateTime(req.createdAt)}</span>
                    </div>
                    {req.reason && (
                      <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5 mt-1">
                        Reason: {req.reason}
                      </div>
                    )}
                    {req.reviewedByName && (
                      <div className="text-[11px] text-slate-500">
                        Actioned by {req.reviewedByName} on {formatDateTime(req.reviewedAt)}
                      </div>
                    )}
                  </div>

                  {req.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actioningKey !== null}
                        onClick={() => handleAction(req.id, 'approve_once')}
                        className="bg-white border-sky-300 text-sky-800 hover:bg-sky-50 gap-1.5 text-xs"
                      >
                        {actioningKey === `${req.id}:approve_once` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FileDown className="h-3.5 w-3.5" />
                        )}
                        Approve One-off
                      </Button>
                      <Button
                        size="sm"
                        disabled={actioningKey !== null}
                        onClick={() => handleAction(req.id, 'approve_always')}
                        className="bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5 text-xs"
                      >
                        {actioningKey === `${req.id}:approve_always` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        )}
                        Approve Always
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={actioningKey !== null}
                        onClick={() => handleAction(req.id, 'reject')}
                        className="bg-white border-rose-300 text-rose-700 hover:bg-rose-50 gap-1.5 text-xs"
                      >
                        {actioningKey === `${req.id}:reject` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Always-Allowed Users List */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Users with Always-Allow PDF Permission ({alwaysAllowedUsers.length})
            </h2>
            <p className="text-xs text-slate-500">
              Admins, Super Admins, and Finance Managers always have PDF download access by role. Users listed below were explicitly granted permanent access by a manager.
            </p>
          </div>

          {alwaysAllowedUsers.length === 0 ? (
            <div className="text-xs text-slate-500 py-4">
              No non-exempt users currently have permanent PDF download access.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {alwaysAllowedUsers.map((u) => (
                <div
                  key={u.uid}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">
                      {u.displayName}{' '}
                      <span className="font-normal text-slate-500">({u.role})</span>
                    </div>
                    <div className="text-slate-500">
                      {u.email}
                      {u.grantedByName ? ` • Granted by ${u.grantedByName}` : ''}
                      {u.grantedAt ? ` on ${formatDateTime(u.grantedAt)}` : ''}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actioningKey !== null}
                    onClick={() => handleRevokeAlways(u.uid, u.displayName)}
                    className="bg-white border-slate-300 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 gap-1.5 text-xs self-start sm:self-auto"
                  >
                    {actioningKey === `revoke:${u.uid}` ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldOff className="h-3.5 w-3.5" />
                    )}
                    Revoke Always Access
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
