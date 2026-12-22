'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileDown,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  UserCheck,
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

type ApprovalTab = 'all' | 'invoice-pdf' | 'exports' | 'admin-access' | 'prospecting-areas';
type ApprovalViewMode = 'pending' | 'approved';

interface ApprovalBuckets {
  invoicePdf: any[];
  exports: any[];
  adminAccess: any[];
  prospectingAreas: any[];
}

interface ApprovalCounts {
  invoicePdf: number;
  exports: number;
  adminAccess: number;
  prospectingAreas: number;
}

interface PendingResponse {
  success: boolean;
  isManagerOrAdmin: boolean;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  totalPending: number;
  counts: ApprovalCounts;
  items?: ApprovalBuckets;
  totalApproved?: number;
  approvedCounts?: ApprovalCounts;
  approvedItems?: ApprovalBuckets;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ApprovalsCenterClient() {
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const initialTab = (searchParams.get('tab') as ApprovalTab) || 'all';
  const [activeTab, setActiveTab] = useState<ApprovalTab>(initialTab);
  const [viewMode, setViewMode] = useState<ApprovalViewMode>('pending');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PendingResponse | null>(null);
  const [actioningKey, setActioningKey] = useState<string | null>(null);

  const isManagerHint = isInvoicePdfManager(userProfile, isSuperAdmin);

  const fetchPending = useCallback(async () => {
    if (!user?.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `/api/approvals/pending?requestorUid=${encodeURIComponent(user.uid)}&includeItems=true`,
        { cache: 'no-store' }
      );
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || 'Failed to load pending approvals.');
      }
      setData(json);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Could not load approvals.',
      });
    } finally {
      setLoading(false);
    }
  }, [user?.uid, toast]);

  useEffect(() => {
    if (authLoading) return;
    fetchPending();
  }, [authLoading, fetchPending]);

  const handleInvoicePdfAction = async (
    requestId: string,
    action: 'approve_once' | 'approve_always' | 'reject'
  ) => {
    if (!user?.uid) return;
    setActioningKey(`pdf:${requestId}:${action}`);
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
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || 'Failed to update request.');
      }
      toast({
        title:
          action === 'approve_once'
            ? 'One-off PDF access granted'
            : action === 'approve_always'
            ? 'Always-allow PDF access granted'
            : 'PDF request rejected',
        description: 'The requester has been notified by email and in-app notification.',
      });
      await fetchPending();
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

  const handleExportAction = async (
    requestId: string,
    action: 'approve' | 'reject',
    approvalScope: 'one_time' | 'permanent' = 'one_time'
  ) => {
    if (!user?.uid) return;
    setActioningKey(`export:${requestId}:${action}:${approvalScope}`);
    try {
      const res = await fetch('/api/export-requests/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          action,
          approvalScope,
          actorUid: user.uid,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to update export request.');
      }
      toast({
        title:
          action === 'approve'
            ? approvalScope === 'permanent'
              ? 'Ongoing export access granted'
              : 'One-time export approved'
            : 'Export request rejected',
        description: 'The requester has been notified by email.',
      });
      await fetchPending();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Action failed',
        description: err?.message || 'Could not update export request.',
      });
    } finally {
      setActioningKey(null);
    }
  };

  const isAdmin = Boolean(data?.isAdmin || isSuperAdmin);
  const isSuperAdminEffective = Boolean(data?.isSuperAdmin || isSuperAdmin);
  const effectiveViewMode: ApprovalViewMode = isSuperAdminEffective ? viewMode : 'pending';

  const counts =
    effectiveViewMode === 'approved'
      ? data?.approvedCounts || {
          invoicePdf: 0,
          exports: 0,
          adminAccess: 0,
          prospectingAreas: 0,
        }
      : data?.counts || {
          invoicePdf: 0,
          exports: 0,
          adminAccess: 0,
          prospectingAreas: 0,
        };
  const totalPending = data?.totalPending || 0;
  const totalApproved = data?.totalApproved || 0;
  const activeBuckets =
    effectiveViewMode === 'approved' ? data?.approvedItems : data?.items;

  const visibleInvoicePdf = useMemo(
    () =>
      activeTab === 'all' || activeTab === 'invoice-pdf'
        ? activeBuckets?.invoicePdf || []
        : [],
    [activeTab, activeBuckets]
  );
  const visibleExports = useMemo(
    () =>
      activeTab === 'all' || activeTab === 'exports'
        ? activeBuckets?.exports || []
        : [],
    [activeTab, activeBuckets]
  );
  const visibleAdminAccess = useMemo(
    () =>
      isAdmin && (activeTab === 'all' || activeTab === 'admin-access')
        ? activeBuckets?.adminAccess || []
        : [],
    [isAdmin, activeTab, activeBuckets]
  );
  const visibleAreas = useMemo(
    () =>
      isAdmin && (activeTab === 'all' || activeTab === 'prospecting-areas')
        ? activeBuckets?.prospectingAreas || []
        : [],
    [isAdmin, activeTab, activeBuckets]
  );

  if (authLoading || (loading && !data)) {
    return <FullScreenLoader />;
  }

  if (data && !data.isManagerOrAdmin && !isManagerHint) {
    return <AccessDenied customPageName="Approvals Center" />;
  }

  const totalForCurrentView =
    effectiveViewMode === 'approved' ? totalApproved : totalPending;

  const tabs: Array<{ id: ApprovalTab; label: string; count: number; show: boolean }> = [
    {
      id: 'all',
      label: effectiveViewMode === 'approved' ? 'All Approved' : 'All Pending',
      count: totalForCurrentView,
      show: true,
    },
    { id: 'invoice-pdf', label: 'Invoice PDFs', count: counts.invoicePdf, show: true },
    { id: 'exports', label: 'Data Exports', count: counts.exports, show: true },
    { id: 'admin-access', label: 'Admin Access', count: counts.adminAccess, show: isAdmin },
    { id: 'prospecting-areas', label: 'Prospecting Areas', count: counts.prospectingAreas, show: isAdmin },
  ];

  const hasAnyVisible =
    visibleInvoicePdf.length > 0 ||
    visibleExports.length > 0 ||
    visibleAdminAccess.length > 0 ||
    visibleAreas.length > 0;

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <PageHeader
          title="Approvals Center"
          description={
            isAdmin
              ? 'Review and action all pending approval requests across teams.'
              : 'Review and action pending approval requests from your team members.'
          }
          actions={
            <Button
              size="sm"
              variant="outline"
              onClick={fetchPending}
              disabled={loading}
              className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          }
        />

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-6 space-y-5">
          {isSuperAdminEffective && (
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="inline-flex items-center rounded-lg bg-slate-100 p-1 border border-slate-200">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setViewMode('pending')}
                  className={
                    effectiveViewMode === 'pending'
                      ? 'bg-white text-[#095c7b] shadow-sm font-semibold hover:bg-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }
                >
                  Pending ({totalPending})
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setViewMode('approved')}
                  className={
                    effectiveViewMode === 'approved'
                      ? 'bg-white text-[#095c7b] shadow-sm font-semibold hover:bg-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }
                >
                  Approved ({totalApproved})
                </Button>
              </div>
              <p className="text-xs text-slate-500">
                {effectiveViewMode === 'approved'
                  ? 'Showing approved requests. One-time approvals can be upgraded to permanent.'
                  : 'Showing requests awaiting approval.'}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {tabs
                .filter((t) => t.show)
                .map((t) => (
                  <Button
                    key={t.id}
                    size="sm"
                    variant={activeTab === t.id ? 'default' : 'outline'}
                    onClick={() => setActiveTab(t.id)}
                    className={
                      activeTab === t.id
                        ? 'bg-[#095c7b] hover:bg-[#074a63] text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }
                  >
                    {t.label} ({t.count})
                  </Button>
                ))}
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <Link
                href="/admin/invoice-pdf-requests"
                className="text-[#095c7b] hover:underline font-medium"
              >
                PDF History &amp; Always-Allow List
              </Link>
              <span>·</span>
              <Link
                href="/export-requests"
                className="text-[#095c7b] hover:underline font-medium"
              >
                Export History
              </Link>
            </div>
          </div>

          {!hasAnyVisible ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 text-emerald-600 mx-auto opacity-75" />
              <p className="text-sm font-semibold text-slate-800">
                {effectiveViewMode === 'approved' ? 'No approved requests' : 'All caught up'}
              </p>
              <p className="text-xs text-slate-500">
                {effectiveViewMode === 'approved'
                  ? 'No approved requests found in this category.'
                  : 'No pending approvals in this view right now.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {visibleInvoicePdf.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <FileDown className="h-4 w-4 text-[#095c7b]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Invoice PDF Download Requests ({visibleInvoicePdf.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {visibleInvoicePdf.map((req: any) => {
                      const busy = actioningKey?.startsWith(`pdf:${req.id}:`);
                      return (
                        <div
                          key={req.id}
                          className="p-4 bg-white flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-slate-900">
                                {req.userName || req.userEmail}
                              </span>
                              <span className="text-xs text-slate-500">({req.userRole})</span>
                              {effectiveViewMode === 'approved' ? (
                                <>
                                  <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 gap-1">
                                    <CheckCircle2 className="h-3 w-3" />
                                    {req.status === 'approved_always'
                                      ? 'Approved (Always)'
                                      : 'Approved (One-off)'}
                                  </Badge>
                                </>
                              ) : (
                                <Badge className="bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-100 gap-1">
                                  <Clock className="h-3 w-3" />
                                  Pending
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span>
                                Customer:{' '}
                                <strong className="text-slate-800">{req.companyName}</strong>
                              </span>
                              <Link
                                href={`/leads/${encodeURIComponent(String(req.companyId || ''))}`}
                                className="inline-flex items-center gap-1 text-[#095c7b] hover:underline font-medium"
                              >
                                Invoice: {req.invoiceNumber}
                                <ExternalLink className="h-3 w-3" />
                              </Link>
                              <span>Requested: {formatDateTime(req.createdAt)}</span>
                              {effectiveViewMode === 'approved' && req.reviewedAt && (
                                <span>
                                  Approved: {formatDateTime(req.reviewedAt)}
                                  {req.reviewedByName ? ` by ${req.reviewedByName}` : ''}
                                </span>
                              )}
                            </div>
                            {req.reason && (
                              <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 mt-1">
                                Reason: {req.reason}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {effectiveViewMode === 'approved' ? (
                              req.status === 'approved_always' ? (
                                <Badge className="bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-50 gap-1">
                                  <ShieldCheck className="h-3 w-3" />
                                  Always Allowed
                                </Badge>
                              ) : (
                                <Button
                                  size="sm"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleInvoicePdfAction(req.id, 'approve_always')}
                                  className="bg-[#095c7b] hover:bg-[#074a63] text-white gap-1.5"
                                >
                                  {actioningKey === `pdf:${req.id}:approve_always` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                  )}
                                  Approve Permanent
                                </Button>
                              )
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleInvoicePdfAction(req.id, 'approve_once')}
                                  className="border-sky-300 text-sky-800 hover:bg-sky-50 gap-1.5"
                                >
                                  {actioningKey === `pdf:${req.id}:approve_once` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <FileDown className="h-3.5 w-3.5" />
                                  )}
                                  Approve One-off
                                </Button>
                                <Button
                                  size="sm"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleInvoicePdfAction(req.id, 'approve_always')}
                                  className="bg-[#095c7b] hover:bg-[#074a63] text-white gap-1.5"
                                >
                                  {actioningKey === `pdf:${req.id}:approve_always` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                  )}
                                  Approve Always
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleInvoicePdfAction(req.id, 'reject')}
                                  className="border-rose-300 text-rose-700 hover:bg-rose-50 gap-1.5"
                                >
                                  {actioningKey === `pdf:${req.id}:reject` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5" />
                                  )}
                                  Reject
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {visibleExports.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Download className="h-4 w-4 text-[#095c7b]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Data Export Requests ({visibleExports.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {visibleExports.map((req: any) => {
                      const busy = actioningKey?.startsWith(`export:${req.id}:`);
                      return (
                        <div
                          key={req.id}
                          className="p-4 bg-white flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-slate-900">
                                {req.requesterName || req.requesterEmail}
                              </span>
                              <span className="text-xs text-slate-500">
                                ({req.requesterRole || 'User'})
                              </span>
                              {effectiveViewMode === 'approved' ? (
                                <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 gap-1">
                                  <CheckCircle2 className="h-3 w-3" />
                                  {req.approvalScope === 'permanent'
                                    ? 'Approved (Permanent)'
                                    : req.status === 'consumed'
                                    ? 'Approved (Used)'
                                    : 'Approved (One-time)'}
                                </Badge>
                              ) : (
                                <Badge className="bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-100 gap-1">
                                  <Clock className="h-3 w-3" />
                                  Pending
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span>
                                Page:{' '}
                                <strong className="text-slate-800">
                                  {req.pageName || req.pagePath}
                                </strong>
                              </span>
                              <span>
                                Export: <strong className="text-slate-800">{req.exportType}</strong>
                              </span>
                              {typeof req.recordCount === 'number' && (
                                <span>{req.recordCount} records</span>
                              )}
                              <span>Requested: {formatDateTime(req.createdAt)}</span>
                              {effectiveViewMode === 'approved' && (req.approvedAt || req.updatedAt) && (
                                <span>
                                  Approved: {formatDateTime(req.approvedAt || req.updatedAt)}
                                  {req.actionedByName ? ` by ${req.actionedByName}` : ''}
                                </span>
                              )}
                            </div>
                            {(req.reason || req.notes) && (
                              <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 mt-1">
                                Reason: {req.reason || req.notes}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {effectiveViewMode === 'approved' ? (
                              req.approvalScope === 'permanent' ? (
                                <Badge className="bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-50 gap-1">
                                  <ShieldCheck className="h-3 w-3" />
                                  Permanent Access
                                </Badge>
                              ) : (
                                <Button
                                  size="sm"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleExportAction(req.id, 'approve', 'permanent')}
                                  className="bg-[#095c7b] hover:bg-[#074a63] text-white gap-1.5"
                                >
                                  {actioningKey === `export:${req.id}:approve:permanent` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                  )}
                                  Approve Permanent
                                </Button>
                              )
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleExportAction(req.id, 'approve', 'one_time')}
                                  className="border-sky-300 text-sky-800 hover:bg-sky-50 gap-1.5"
                                >
                                  {actioningKey === `export:${req.id}:approve:one_time` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Download className="h-3.5 w-3.5" />
                                  )}
                                  Approve One-time
                                </Button>
                                <Button
                                  size="sm"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleExportAction(req.id, 'approve', 'permanent')}
                                  className="bg-[#095c7b] hover:bg-[#074a63] text-white gap-1.5"
                                >
                                  {actioningKey === `export:${req.id}:approve:permanent` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                  )}
                                  Approve Permanent
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={Boolean(busy)}
                                  onClick={() => handleExportAction(req.id, 'reject')}
                                  className="border-rose-300 text-rose-700 hover:bg-rose-50 gap-1.5"
                                >
                                  {actioningKey === `export:${req.id}:reject:one_time` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5" />
                                  )}
                                  Reject
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {visibleAdminAccess.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-[#095c7b]" />
                      <h3 className="text-sm font-bold text-slate-900">
                        Admin Access Approvals ({visibleAdminAccess.length})
                      </h3>
                    </div>
                    <Button size="sm" variant="outline" asChild>
                      <Link href="/admin/settings">
                        Review in Admin Settings
                        <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
                      </Link>
                    </Button>
                  </div>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {visibleAdminAccess.map((req: any) => (
                      <div
                        key={req.id}
                        className="p-4 bg-white flex items-center justify-between gap-4"
                      >
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-slate-900">
                            {req.userName || req.targetUserName || req.userEmail || req.targetEmail || req.targetUid}
                          </p>
                          <p className="text-xs text-slate-600">
                            Requested by {req.requestedByName || req.requestedByEmail || 'Admin'} ·{' '}
                            {formatDateTime(req.createdAt)}
                            {effectiveViewMode === 'approved' && (req.reviewedAt || req.updatedAt)
                              ? ` · Approved ${formatDateTime(req.reviewedAt || req.updatedAt)}`
                              : ''}
                          </p>
                        </div>
                        {effectiveViewMode === 'approved' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300">
                            Approved
                          </Badge>
                        ) : (
                          <Badge className="bg-amber-100 text-amber-800 border border-amber-300">
                            Pending Admin Settings
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {visibleAreas.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-[#095c7b]" />
                      <h3 className="text-sm font-bold text-slate-900">
                        Prospecting Area Approvals ({visibleAreas.length})
                      </h3>
                    </div>
                    <Button size="sm" variant="outline" asChild>
                      <Link href="/prospecting-areas">
                        Review in Prospecting Areas
                        <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
                      </Link>
                    </Button>
                  </div>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {visibleAreas.map((area: any) => (
                      <div
                        key={area.id}
                        className="p-4 bg-white flex items-center justify-between gap-4"
                      >
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-slate-900">
                            {area.name || area.id}
                          </p>
                          <p className="text-xs text-slate-600">
                            Franchisee: {area.franchiseeName || area.createdByName || 'Unknown'} ·{' '}
                            {formatDateTime(area.createdAt)}
                            {effectiveViewMode === 'approved' && (area.reviewedAt || area.updatedAt)
                              ? ` · Approved ${formatDateTime(area.reviewedAt || area.updatedAt)}`
                              : ''}
                          </p>
                        </div>
                        {effectiveViewMode === 'approved' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300">
                            Approved
                          </Badge>
                        ) : (
                          <Badge className="bg-amber-100 text-amber-800 border border-amber-300">
                            Pending Approval
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
