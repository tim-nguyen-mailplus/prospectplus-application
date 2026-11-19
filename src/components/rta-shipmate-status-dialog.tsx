'use client';

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Loader2,
  AlertTriangle,
  PowerOff,
  Power,
  CheckCircle2,
  Building2,
  Mail,
  Send,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

export interface RtaShipMateStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'deactivate' | 'activate';
  companyId: string;
  companyName?: string;
  nsId?: string;
  triggeredBy?: string;
  /** When provided, routes through /api/debt-management so an audit note is logged in debt_notes */
  debtManagementContext?: {
    userUid?: string;
    userEmail?: string;
    userName?: string;
  };
  /** When true, user cannot directly execute RTA status change and instead submits an email request to mailplusit@mailplus.com.au */
  requestOnly?: boolean;
  requesterInfo?: {
    uid?: string;
    name?: string;
    email?: string;
    role?: string;
  };
  onSuccess?: (isNowDeactivated: boolean) => void;
}

export function RtaShipMateStatusDialog({
  open,
  onOpenChange,
  mode,
  companyId,
  companyName,
  nsId,
  triggeredBy,
  debtManagementContext,
  requestOnly = false,
  requesterInfo,
  onSuccess,
}: RtaShipMateStatusDialogProps) {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reason, setReason] = useState('');

  const isDeactivate = mode === 'deactivate';
  const effectiveNsId = nsId || companyId;

  useEffect(() => {
    if (open) {
      if (requestOnly) {
        setReason('');
      } else {
        setReason(
          isDeactivate
            ? debtManagementContext
              ? 'Overdue debt / account suspended in RTA (ShipMate)'
              : 'Customer deactivated in RTA (ShipMate)'
            : debtManagementContext
              ? 'Payment resolved / account reactivated in RTA (ShipMate)'
              : 'Customer reactivated in RTA (ShipMate)'
        );
      }
    }
  }, [open, isDeactivate, debtManagementContext, requestOnly]);

  const handleConfirm = async () => {
    if (!companyId && !effectiveNsId) return;
    if (requestOnly && !reason.trim()) {
      toast({
        variant: 'destructive',
        title: 'Reason Required',
        description: 'Please enter a reason for your RTA status request.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (requestOnly) {
        const res = await fetch('/api/companies/request-rta-status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(requesterInfo?.uid ? { 'x-user-uid': requesterInfo.uid } : {}),
            ...(requesterInfo?.name ? { 'x-user-name': requesterInfo.name } : {}),
            ...(requesterInfo?.email ? { 'x-user-email': requesterInfo.email } : {}),
          },
          body: JSON.stringify({
            companyId,
            companyName,
            nsId: effectiveNsId,
            requestedAction: mode,
            reason: reason.trim(),
            requestedByName: requesterInfo?.name || triggeredBy || 'ProspectPlus Staff',
            requestedByEmail: requesterInfo?.email,
            requestedByUid: requesterInfo?.uid,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to send RTA status request email.');
        }

        toast({
          title: 'Request Sent to MailPlus IT',
          description: `Your RTA (ShipMate) ${isDeactivate ? 'deactivation' : 'reactivation'} request for ${companyName || effectiveNsId} has been emailed to mailplusit@mailplus.com.au.`,
        });

        onOpenChange(false);
        return;
      }

      if (debtManagementContext) {
        const res = await fetch('/api/debt-management', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-name': debtManagementContext.userName || triggeredBy || 'Debt Team Specialist',
            'x-user-email': debtManagementContext.userEmail || 'finance@mailplus.com.au',
            'x-user-uid': debtManagementContext.userUid || '',
          },
          body: JSON.stringify({
            action: 'set_rta_customer_status',
            companyId,
            rtaAction: mode,
            nsId: effectiveNsId,
            reason: reason.trim() || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.message || `Failed to ${mode} customer in RTA (ShipMate).`);
        }
      } else {
        const endpoint = isDeactivate
          ? '/api/companies/deactivate-mailplus'
          : '/api/companies/activate-mailplus';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(requesterInfo?.uid ? { 'x-user-uid': requesterInfo.uid } : {}),
            ...(requesterInfo?.role ? { 'x-user-role': requesterInfo.role } : {}),
          },
          body: JSON.stringify({
            leadId: companyId,
            nsId: effectiveNsId,
            triggeredBy: triggeredBy || requesterInfo?.name || 'ProspectPlus Staff',
            callerUid: requesterInfo?.uid,
            callerRole: requesterInfo?.role,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.message || data.error || `Failed to ${mode} customer in RTA (ShipMate).`);
        }
      }

      toast({
        title: isDeactivate
          ? 'Customer Deactivated in RTA (ShipMate)'
          : 'Customer Reactivated in RTA (ShipMate)',
        description: isDeactivate
          ? `${companyName || 'Customer'} (ns_id: ${effectiveNsId}) has been deactivated in RTA (ShipMate).`
          : `${companyName || 'Customer'} (ns_id: ${effectiveNsId}) has been reactivated in RTA (ShipMate).`,
      });

      onOpenChange(false);
      onSuccess?.(isDeactivate);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: requestOnly
          ? 'Request Failed'
          : isDeactivate
            ? 'RTA Deactivation Failed'
            : 'RTA Reactivation Failed',
        description: error?.message || 'An unexpected error occurred.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-white border border-slate-200 shadow-2xl rounded-xl">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div
              className={
                requestOnly
                  ? 'p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-[#095c7b]'
                  : isDeactivate
                    ? 'p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-600'
                    : 'p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600'
              }
            >
              {requestOnly ? (
                <Mail className="w-5 h-5" />
              ) : isDeactivate ? (
                <PowerOff className="w-5 h-5" />
              ) : (
                <Power className="w-5 h-5" />
              )}
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900">
                {requestOnly
                  ? isDeactivate
                    ? 'Request RTA (ShipMate) Deactivation'
                    : 'Request RTA (ShipMate) Reactivation'
                  : isDeactivate
                    ? 'Deactivate Customer in RTA (ShipMate)'
                    : 'Reactivate Customer in RTA (ShipMate)'}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                {requestOnly
                  ? 'Direct RTA changes are restricted to Admin, SuperAdmin, and Finance. Submit a request to MailPlus IT.'
                  : isDeactivate
                    ? 'Suspends this customer account in ShipMate / RTA.'
                    : 'Restores this customer account to active status in ShipMate / RTA.'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="font-semibold text-slate-800 truncate">
                {companyName || 'Customer'}
              </span>
            </div>
            <span className="font-mono text-[11px] bg-white border border-slate-200 px-2 py-0.5 rounded text-slate-600 shrink-0">
              ns_id: {effectiveNsId}
            </span>
          </div>

          {requestOnly ? (
            <>
              <Alert className="bg-sky-50/70 border-sky-200 text-sky-950">
                <Mail className="h-4 w-4 text-[#095c7b]" />
                <AlertTitle className="text-xs font-bold text-sky-950">
                  Email Request to mailplusit@mailplus.com.au
                </AlertTitle>
                <AlertDescription className="text-xs text-sky-900 mt-1">
                  This will send a formal {isDeactivate ? 'deactivation' : 'reactivation'} request
                  for <strong>{companyName || effectiveNsId}</strong> to{' '}
                  <strong>mailplusit@mailplus.com.au</strong> with your reason below.
                </AlertDescription>
              </Alert>

              <div className="space-y-1.5">
                <Label htmlFor="rta-request-reason" className="text-xs font-semibold text-slate-700">
                  Reason for Request <span className="text-rose-600">*</span>
                </Label>
                <Textarea
                  id="rta-request-reason"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={`Please explain why ${companyName || 'this customer'} needs to be ${isDeactivate ? 'deactivated' : 'reactivated'} in RTA (ShipMate)...`}
                  className="text-xs bg-white border-slate-200 resize-y"
                />
              </div>
            </>
          ) : isDeactivate ? (
            <Alert variant="destructive" className="bg-rose-50/70 border-rose-200 text-rose-900">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <AlertTitle className="text-xs font-bold text-rose-900">
                Confirm RTA (ShipMate) Deactivation
              </AlertTitle>
              <AlertDescription className="text-xs text-rose-800 mt-1">
                This will immediately call the RTA (ShipMate) API to deactivate{' '}
                <strong>{companyName || effectiveNsId}</strong>. The customer will not be able to
                use ShipMate until reactivated.
              </AlertDescription>
            </Alert>
          ) : (
            <Alert className="bg-emerald-50/70 border-emerald-200 text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <AlertTitle className="text-xs font-bold text-emerald-900">
                Confirm RTA (ShipMate) Reactivation
              </AlertTitle>
              <AlertDescription className="text-xs text-emerald-800 mt-1">
                This will immediately call the RTA (ShipMate) API to reactivate{' '}
                <strong>{companyName || effectiveNsId}</strong> so they can resume using ShipMate.
              </AlertDescription>
            </Alert>
          )}

          {!requestOnly && debtManagementContext && (
            <div className="space-y-1.5">
              <Label htmlFor="rta-status-reason" className="text-xs font-semibold text-slate-700">
                Audit Note (logged to Debt Management)
              </Label>
              <Input
                id="rta-status-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for RTA status change..."
                className="text-xs bg-white border-slate-200"
              />
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="text-xs h-9"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting || (requestOnly && !reason.trim())}
            className={
              requestOnly
                ? 'bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-semibold h-9 gap-1.5'
                : isDeactivate
                  ? 'bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold h-9 gap-1.5'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold h-9 gap-1.5'
            }
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {requestOnly
                  ? 'Sending Request...'
                  : isDeactivate
                    ? 'Deactivating...'
                    : 'Reactivating...'}
              </>
            ) : requestOnly ? (
              <>
                <Send className="w-3.5 h-3.5" />
                Send Request to IT
              </>
            ) : isDeactivate ? (
              <>
                <PowerOff className="w-3.5 h-3.5" />
                Deactivate in RTA
              </>
            ) : (
              <>
                <Power className="w-3.5 h-3.5" />
                Reactivate in RTA
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
