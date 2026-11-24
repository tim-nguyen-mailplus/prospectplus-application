'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import type { ExportRequest, UserProfile } from '@/lib/types';
import type { ExportDomain } from '@/lib/lead-permissions';
import { AlertTriangle, CheckCircle2, Lock, Loader2, Send } from 'lucide-react';

export interface ExportRestrictedBannerProps {
  canExport: boolean;
  allowedRolesLabel: string;
  managerName?: string | null;
  hasManager: boolean;
  approvedGrants?: ExportRequest[];
  className?: string;
}

export function ExportRestrictedBanner({
  canExport,
  allowedRolesLabel,
  managerName,
  hasManager,
  approvedGrants = [],
  className = '',
}: ExportRestrictedBannerProps) {
  if (canExport) return null;

  if (approvedGrants.length > 0) {
    const latest = approvedGrants[0];
    return (
      <div
        role="status"
        aria-atomic="true"
        className={`rounded-xl border border-emerald-200 bg-emerald-50/95 px-4 py-3 text-xs sm:text-sm text-emerald-950 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${className}`}
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          <div className="min-w-0">
            <strong>Export Approved:</strong> Your request for <strong>{latest.exportType}</strong> was
            approved by <strong>{latest.actionedByName || latest.managerName}</strong>. Click the
            approved export button to download once.
          </div>
        </div>
        <Link
          href="/export-requests"
          className="text-xs font-semibold text-emerald-800 underline underline-offset-2 hover:text-emerald-950 whitespace-nowrap shrink-0"
        >
          View My Requests
        </Link>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-atomic="true"
      className={`rounded-xl border border-amber-200/90 bg-amber-50/95 px-4 py-3 text-xs sm:text-sm text-amber-950 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${className}`}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <Lock className="h-4 w-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
        <div className="min-w-0">
          <strong>Export Restricted:</strong> Direct exports on this page are limited to{' '}
          <span>{allowedRolesLabel}</span>.{' '}
          {hasManager ? (
            <>
              Please click an export button to request a one-time export from your manager (
              <strong>{managerName || 'Assigned Manager'}</strong>).
            </>
          ) : (
            <>
              No manager is currently assigned to your user profile — please contact your system
              administrator to assign a manager before requesting an export.
            </>
          )}
        </div>
      </div>
      <Link
        href="/export-requests"
        className="text-xs font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950 whitespace-nowrap shrink-0"
      >
        My Export Requests
      </Link>
    </div>
  );
}

export interface ExportRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  domain: ExportDomain;
  pageName: string;
  pagePath: string;
  exportType: string;
  filtersSummary?: string;
  userProfile?: UserProfile | Partial<UserProfile> | null;
  requesterUid?: string | null;
  onSubmitted?: () => void;
}

export function ExportRequestDialog({
  open,
  onOpenChange,
  domain,
  pageName,
  pagePath,
  exportType,
  filtersSummary = '',
  userProfile,
  requesterUid,
  onSubmitted,
}: ExportRequestDialogProps) {
  const { toast } = useToast();
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const managerId = String(userProfile?.managerId || '').trim();
  const managerName = String(userProfile?.managerName || '').trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requesterUid || !managerId) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/export-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requesterUid,
          domain,
          pageName,
          pagePath,
          exportType,
          filtersSummary,
          notes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to submit export request.');
      }

      toast({
        title: 'Export Request Sent',
        description: `Your request for ${exportType} has been sent to ${json.managerName || managerName || 'your manager'} for approval.`,
      });
      setNotes('');
      onOpenChange(false);
      onSubmitted?.();
    } catch (err: any) {
      toast({
        title: 'Could Not Send Request',
        description: err?.message || 'Please try again or contact an administrator.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Request Export Approval</DialogTitle>
          <DialogDescription>
            Your current role requires manager approval for this export. Once approved, you can
            download it once within 24 hours.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-1.5 text-xs sm:text-sm text-slate-700">
            <div>
              <span className="font-semibold text-slate-900">Page:</span> {pageName}
            </div>
            <div>
              <span className="font-semibold text-slate-900">Export Type:</span> {exportType}
            </div>
            {filtersSummary && (
              <div>
                <span className="font-semibold text-slate-900">Filters:</span> {filtersSummary}
              </div>
            )}
            <div>
              <span className="font-semibold text-slate-900">Manager:</span>{' '}
              {managerId ? (
                <span>{managerName || 'Assigned Manager'}</span>
              ) : (
                <span className="text-rose-700 font-medium">Not assigned on profile</span>
              )}
            </div>
          </div>

          {!managerId && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                No manager is configured on your user profile. Please ask an administrator to assign
                your manager in Settings before requesting an export.
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="export-request-notes">Reason / Notes (optional)</Label>
            <Textarea
              id="export-request-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Briefly explain why you need this export..."
              disabled={!managerId || submitting}
              className="focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="focus-visible:ring-2 focus-visible:ring-[#095c7b]"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!managerId || !requesterUid || submitting}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-2"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4 mr-1.5" aria-hidden="true" />
              )}
              Send Request to Manager
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
