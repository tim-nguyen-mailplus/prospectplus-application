'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import type { ExportApprovalScope, ExportRequest, ExportRequestStatus } from '@/lib/types';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileDown,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

const STATUS_BADGE_MAP: Record<
  ExportRequestStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'Pending Approval',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  approved: {
    label: 'Approved (Ready)',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  consumed: {
    label: 'Completed',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  rejected: {
    label: 'Declined',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  expired: {
    label: 'Expired',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-AU', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function ExportRequestsClient() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [inboxRequests, setInboxRequests] = useState<ExportRequest[]>([]);
  const [myRequests, setMyRequests] = useState<ExportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<ExportRequest | null>(null);
  const [declineReason, setDeclineReason] = useState('');

  const actionResult = searchParams.get('actionResult');
  const actionScope = searchParams.get('scope');
  const actionError = searchParams.get('actionError');

  const fetchAll = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const [inboxRes, mineRes] = await Promise.all([
        fetch(`/api/export-requests?uid=${encodeURIComponent(user.uid)}&mode=inbox`),
        fetch(`/api/export-requests?uid=${encodeURIComponent(user.uid)}&mode=mine`),
      ]);
      const [inboxJson, mineJson] = await Promise.all([inboxRes.json(), mineRes.json()]);
      if (inboxJson?.success) setInboxRequests(inboxJson.requests || []);
      if (mineJson?.success) setMyRequests(mineJson.requests || []);
    } catch (err) {
      console.error('Failed to load export requests:', err);
      toast({
        title: 'Failed to load export requests',
        description: 'Please refresh and try again.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [user?.uid, toast]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const pendingInbox = useMemo(
    () => inboxRequests.filter((r) => r.status === 'pending'),
    [inboxRequests]
  );

  const historyInbox = useMemo(
    () => inboxRequests.filter((r) => r.status !== 'pending'),
    [inboxRequests]
  );

  const handleDecision = async (
    request: ExportRequest,
    action: 'approve' | 'reject',
    rejectionReason?: string,
    approvalScope: ExportApprovalScope = 'one_time'
  ) => {
    if (!user?.uid) return;
    setActioningId(request.id);
    try {
      const res = await fetch('/api/export-requests/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: request.id,
          action,
          approvalScope,
          actorUid: user.uid,
          rejectionReason,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not update request.');
      }

      const isPermanent = action === 'approve' && approvalScope === 'permanent';
      toast({
        title:
          action === 'approve'
            ? isPermanent
              ? 'Ongoing Export Access Granted'
              : 'Export Request Approved'
            : 'Export Request Declined',
        description:
          action === 'approve'
            ? isPermanent
              ? `${request.requesterName} can now export ${request.pageName} and related reports at any time.`
              : `${request.requesterName} can now download ${request.exportType} once within 24 hours.`
            : `${request.requesterName} has been notified.`,
      });
      setDeclineTarget(null);
      setDeclineReason('');
      await fetchAll();
    } catch (err: any) {
      toast({
        title: 'Action Failed',
        description: err?.message || 'Unable to process request.',
        variant: 'destructive',
      });
    } finally {
      setActioningId(null);
    }
  };

  const defaultTab =
    pendingInbox.length > 0 || inboxRequests.length > 0 ? 'approvals' : 'my-requests';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <PageHeader
        title="Export Requests"
        description="Review and approve single-use export requests from team members, or track your own pending export approvals."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchAll}
            disabled={loading}
            className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {actionResult && (
        <div
          role="status"
          aria-atomic="true"
          className="rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm text-emerald-900 shadow-xs flex items-center gap-2.5"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
          <span>
            Export request was <strong>{actionResult}</strong>
            {actionResult === 'approved' && actionScope === 'permanent'
              ? ' (ongoing export access granted)'
              : actionResult === 'approved'
                ? ' (single-use, valid 24 hours)'
                : ''}
            . The requester has been notified by email.
          </span>
        </div>
      )}

      {actionError && (
        <div
          role="status"
          aria-atomic="true"
          className="rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm text-rose-900 shadow-xs flex items-center gap-2.5"
        >
          <XCircle className="h-4 w-4 text-rose-600 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      <Tabs defaultValue={defaultTab} className="space-y-4">
        <TabsList className="bg-white border border-slate-200/80 p-1 rounded-xl shadow-xs">
          <TabsTrigger
            value="approvals"
            className="rounded-lg text-xs sm:text-sm data-[state=active]:bg-[#095c7b] data-[state=active]:text-white focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            <span>Pending Approvals</span>
            {pendingInbox.length > 0 && (
              <span
                role="status"
                aria-atomic="true"
                className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 whitespace-nowrap"
              >
                {pendingInbox.length} pending
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="my-requests"
            className="rounded-lg text-xs sm:text-sm data-[state=active]:bg-[#095c7b] data-[state=active]:text-white focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            My Requests ({myRequests.length})
          </TabsTrigger>
          <TabsTrigger
            value="history"
            className="rounded-lg text-xs sm:text-sm data-[state=active]:bg-[#095c7b] data-[state=active]:text-white focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
          >
            Approval History ({historyInbox.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="approvals">
          <Card className="bg-white border-slate-200/90 shadow-sm rounded-2xl">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                Requests Awaiting Your Approval
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {loading ? (
                <div className="p-8 text-center text-sm text-slate-500">Loading export requests...</div>
              ) : pendingInbox.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No pending export requests require your approval.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {pendingInbox.map((req) => {
                    const isBusy = actioningId === req.id;
                    return (
                      <div
                        key={req.id}
                        className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-semibold text-slate-900 text-sm">
                              {req.requesterName}
                            </span>
                            <span className="text-xs text-slate-500">({req.requesterRole})</span>
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
                              Pending Approval
                            </span>
                          </div>
                          <div className="text-xs sm:text-sm text-slate-700">
                            <strong>{req.pageName}</strong> — {req.exportType}
                          </div>
                          {req.filtersSummary && (
                            <div className="text-xs text-slate-500">
                              Filters: {req.filtersSummary}
                            </div>
                          )}
                          {req.notes && (
                            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-1.5">
                              “{req.notes}”
                            </div>
                          )}
                          <div className="text-[11px] text-slate-400">
                            Requested {formatDateTime(req.createdAt)} • Manager: {req.managerName}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleDecision(req, 'approve', undefined, 'one_time')}
                            className="bg-[#095c7b] hover:bg-[#07475f] text-white focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                            )}
                            Approve (1x)
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleDecision(req, 'approve', undefined, 'permanent')}
                            className="bg-emerald-700 hover:bg-emerald-800 text-white focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                            )}
                            Always Allow
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => setDeclineTarget(req)}
                            className="border-rose-200 text-rose-700 hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
                          >
                            <XCircle className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                            Decline
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="my-requests">
          <Card className="bg-white border-slate-200/90 shadow-sm rounded-2xl">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <FileDown className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                My Export Requests
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {loading ? (
                <div className="p-8 text-center text-sm text-slate-500">Loading your requests...</div>
              ) : myRequests.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  You have not submitted any export requests yet.
                  {userProfile?.managerName && (
                    <span className="block mt-1 text-xs text-slate-400">
                      Assigned manager: {userProfile.managerName}
                    </span>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {myRequests.map((req) => {
                    const badge = STATUS_BADGE_MAP[req.status] || STATUS_BADGE_MAP.pending;
                    return (
                      <div
                        key={req.id}
                        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-semibold text-slate-900 text-sm">
                              {req.pageName} — {req.exportType}
                            </span>
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${badge.className}`}
                            >
                              {req.status === 'approved' && req.approvalScope === 'permanent'
                                ? 'Ongoing Access'
                                : badge.label}
                            </span>
                          </div>
                          {req.filtersSummary && (
                            <div className="text-xs text-slate-500">Filters: {req.filtersSummary}</div>
                          )}
                          {req.rejectionReason && (
                            <div className="text-xs text-rose-700">Reason: {req.rejectionReason}</div>
                          )}
                          <div className="text-[11px] text-slate-400">
                            Manager: {req.managerName} • Requested {formatDateTime(req.createdAt)}
                            {req.status === 'approved' && req.approvalScope !== 'permanent' && req.expiresAt
                              ? ` • Expires ${formatDateTime(req.expiresAt)}`
                              : ''}
                          </div>
                        </div>

                        {req.status === 'approved' && req.pagePath && (
                          <Button
                            asChild
                            size="sm"
                            className="bg-emerald-700 hover:bg-emerald-800 text-white shrink-0 focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                          >
                            <Link href={req.pagePath}>
                              <ExternalLink className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                              Go to Page &amp; Export
                            </Link>
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="history">
          <Card className="bg-white border-slate-200/90 shadow-sm rounded-2xl">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                Completed &amp; Past Decisions
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {historyInbox.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No past decisions yet.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {historyInbox.map((req) => {
                    const badge = STATUS_BADGE_MAP[req.status] || STATUS_BADGE_MAP.expired;
                    return (
                      <div key={req.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-semibold text-slate-900 text-sm">{req.requesterName}</span>
                            <span className="text-xs text-slate-600">
                              {req.pageName} — {req.exportType}
                            </span>
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${badge.className}`}
                            >
                              {req.status === 'approved' && req.approvalScope === 'permanent'
                                ? 'Ongoing Access'
                                : badge.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Actioned by {req.actionedByName || req.managerName} • Updated{' '}
                            {formatDateTime(req.updatedAt || req.createdAt)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(declineTarget)} onOpenChange={(open) => !open && setDeclineTarget(null)}>
        <DialogContent className="bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Decline Export Request</DialogTitle>
            <DialogDescription>
              Optionally provide a reason for {declineTarget?.requesterName} so they know why the export was declined.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="decline-reason">Reason (optional)</Label>
            <Textarea
              id="decline-reason"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="e.g., Please use the summary view or narrow the date range..."
              className="focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeclineTarget(null)}
              className="focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!declineTarget || actioningId === declineTarget.id}
              onClick={() => declineTarget && handleDecision(declineTarget, 'reject', declineReason)}
              className="focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              {actioningId === declineTarget?.id ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" aria-hidden="true" />
              ) : null}
              Confirm Decline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
