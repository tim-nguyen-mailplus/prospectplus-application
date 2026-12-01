'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import type { Lead } from '@/lib/types';
import { resolveCancellationHierarchy } from '@/lib/cancellation-reasons-mapper';
import {
  sendFieldSalesOutcomeToNetSuite,
  type FieldSalesOutcomePayload,
} from '@/services/netsuite-field-sales-proxy';
import { logActivity } from '@/services/firebase';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';

export interface ReprocessNetSuiteCancellationDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Lead;
  isCompanyProfile?: boolean;
  onSuccess?: () => void;
}

/**
 * Admin dialog to reprocess/resend a customer or lead cancellation to NetSuite (Script 2514).
 * Pre-fills all cancellation fields from the record and allows verification before calling the API.
 */
export function ReprocessNetSuiteCancellationDialog({
  isOpen,
  onOpenChange,
  lead,
  isCompanyProfile = false,
  onSuccess,
}: ReprocessNetSuiteCancellationDialogProps) {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();

  const [leadId, setLeadId] = useState('');
  const [outcome, setOutcome] = useState<'Customer - Lost' | 'Lead - Lost'>('Customer - Lost');
  const [linkedSalesRep, setLinkedSalesRep] = useState('');
  const [processedBy, setProcessedBy] = useState('');
  const [cancellationTheme, setCancellationTheme] = useState('');
  const [cancellationThemeId, setCancellationThemeId] = useState('');
  const [cancellationWhy, setCancellationWhy] = useState('');
  const [cancellationWhyId, setCancellationWhyId] = useState('');
  const [cancellationReason, setCancellationReason] = useState('');
  const [cancellationReasonId, setCancellationReasonId] = useState('');
  const [cancellationDate, setCancellationDate] = useState('');
  const [cancellationNotes, setCancellationNotes] = useState('');

  const [updateFirestoreSyncStatus, setUpdateFirestoreSyncStatus] = useState(true);
  const [logTimelineActivity, setLogTimelineActivity] = useState(true);
  const [showPayloadPreview, setShowPayloadPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const raw = lead as any;
    const status = String(lead.status || '').toLowerCase();
    const custStatus = String(lead.customerStatus || '').toLowerCase();
    const isCustomer =
      isCompanyProfile ||
      custStatus.includes('customer') ||
      status.includes('customer') ||
      ['signed', 'won'].includes(status) ||
      ['signed', 'won'].includes(custStatus);

    const rawDate = String(
      raw.cancellationDate ||
        raw.cancellationdate ||
        raw.scheduledCancellation?.cancellationDate ||
        raw.serviceCancelledOnDate ||
        ''
    ).trim();
    const formattedDate = rawDate ? rawDate.slice(0, 10) : '';

    const themeName = String(raw.cancellationTheme || '').trim();
    const themeId = String(raw.cancellationThemeId || '').trim();
    const whyName = String(raw.cancellationWhy || raw.cancellationCategory || '').trim();
    const whyId = String(raw.cancellationWhyId || '').trim();
    const reasonName = String(raw.cancellationReason || raw.statusReason || '').trim();
    const reasonId = String(raw.cancellationReasonId || '').trim();

    const resolved = resolveCancellationHierarchy({
      theme: themeName,
      themeId,
      why: whyName,
      whyId,
      reason: reasonName,
      reasonId,
    });

    setLeadId(String(lead.id || raw.netsuiteId || raw.internalid || '').trim());
    setOutcome(isCustomer ? 'Customer - Lost' : 'Lead - Lost');
    setLinkedSalesRep(
      String(lead.salesRepAssigned || raw.accountManagerAssigned || 'Unassigned').trim()
    );
    setProcessedBy(
      String(
        raw.cancellationProcessedBy ||
          userProfile?.displayName ||
          user?.displayName ||
          user?.email ||
          'Admin'
      ).trim()
    );
    setCancellationTheme(resolved.theme || themeName);
    setCancellationThemeId(resolved.themeId || themeId);
    setCancellationWhy(resolved.why || whyName);
    setCancellationWhyId(resolved.whyId || whyId);
    setCancellationReason(resolved.reason || reasonName);
    setCancellationReasonId(resolved.reasonId || reasonId);
    setCancellationDate(formattedDate);
    setCancellationNotes(String(raw.cancellationNotes || '').trim());
    setResult(null);
  }, [isOpen, lead, isCompanyProfile, user, userProfile]);

  const resolvedPreview = useMemo(() => {
    return resolveCancellationHierarchy({
      theme: cancellationTheme,
      themeId: cancellationThemeId,
      why: cancellationWhy,
      whyId: cancellationWhyId,
      reason: cancellationReason,
      reasonId: cancellationReasonId,
    });
  }, [
    cancellationTheme,
    cancellationThemeId,
    cancellationWhy,
    cancellationWhyId,
    cancellationReason,
    cancellationReasonId,
  ]);

  const payloadPreview: FieldSalesOutcomePayload = useMemo(
    () => ({
      leadId: leadId.trim(),
      outcome,
      linkedSalesRep: linkedSalesRep.trim() || 'Unassigned',
      processedBy: processedBy.trim() || undefined,
      cancellationTheme: cancellationTheme.trim() || undefined,
      cancellationThemeId: cancellationThemeId.trim() || resolvedPreview.themeId || undefined,
      cancellationWhy: cancellationWhy.trim() || undefined,
      cancellationWhyId: cancellationWhyId.trim() || resolvedPreview.whyId || undefined,
      cancellationReason: cancellationReason.trim() || undefined,
      cancellationReasonId: cancellationReasonId.trim() || resolvedPreview.reasonId || undefined,
      cancellationDate: cancellationDate.trim() || undefined,
      cancellationNotes: cancellationNotes.trim() || undefined,
    }),
    [
      leadId,
      outcome,
      linkedSalesRep,
      processedBy,
      cancellationTheme,
      cancellationThemeId,
      cancellationWhy,
      cancellationWhyId,
      cancellationReason,
      cancellationReasonId,
      cancellationDate,
      cancellationNotes,
      resolvedPreview,
    ]
  );

  const handleSubmit = async () => {
    if (!payloadPreview.leadId) {
      toast({
        variant: 'destructive',
        title: 'Missing Lead / Customer ID',
        description: 'Lead ID is required to send the cancellation outcome to NetSuite.',
      });
      return;
    }

    setIsSubmitting(true);
    setResult(null);

    try {
      const nsRes = await sendFieldSalesOutcomeToNetSuite(payloadPreview);
      setResult(nsRes);

      if (!nsRes.success) {
        toast({
          variant: 'destructive',
          title: 'NetSuite Cancellation Sync Failed',
          description: nsRes.message,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const targetDocId = lead.id || payloadPreview.leadId;

      if (updateFirestoreSyncStatus && targetDocId) {
        const syncUpdates = {
          netsuiteLeadStatus: outcome,
          syncedWithNetSuite: true,
          lastSyncedWithNetSuite: nowIso,
        };
        const compRef = doc(firestore, 'companies', targetDocId);
        const leadRef = doc(firestore, 'leads', targetDocId);
        const [compSnap, leadSnap] = await Promise.all([
          getDoc(compRef).catch(() => null),
          getDoc(leadRef).catch(() => null),
        ]);
        const updates: Promise<void>[] = [];
        if (compSnap?.exists()) {
          updates.push(updateDoc(compRef, syncUpdates));
        }
        if (leadSnap?.exists()) {
          updates.push(updateDoc(leadRef, syncUpdates));
        }
        await Promise.all(updates);
      }

      if (logTimelineActivity && targetDocId) {
        const actor =
          userProfile?.displayName || user?.displayName || user?.email || 'Admin';
        const activityPayload = {
          type: 'Update' as const,
          notes: `Reprocessed NetSuite Cancellation (API 2514) with outcome '${outcome}'. Reason: ${payloadPreview.cancellationReason || 'N/A'}. Date: ${payloadPreview.cancellationDate || 'N/A'}.`,
          author: actor,
        };
        const primaryCollection = isCompanyProfile ? 'companies' : 'leads';
        await logActivity(targetDocId, activityPayload, primaryCollection).catch(() => {});
      }

      toast({
        title: 'NetSuite Cancellation Synced',
        description: `Successfully sent "${outcome}" to NetSuite API 2514 for ${lead.companyName || targetDocId}.`,
      });
      onSuccess?.();
    } catch (error: any) {
      const message = error?.message || 'Unexpected error calling NetSuite API 2514.';
      setResult({ success: false, message });
      toast({
        variant: 'destructive',
        title: 'NetSuite Cancellation Sync Error',
        description: message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <RefreshCw className="h-5 w-5 text-rose-600" />
            Reprocess Cancellation (NetSuite API 2514)
          </DialogTitle>
          <DialogDescription>
            Resend the cancellation / lost outcome for{' '}
            <span className="font-semibold text-slate-800">{lead.companyName || lead.id}</span> to
            NetSuite Script 2514 using the account&apos;s recorded cancellation details.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ns2514-lead-id" className="text-xs font-semibold text-slate-700">
                Lead / NetSuite ID
              </Label>
              <Input
                id="ns2514-lead-id"
                value={leadId}
                onChange={(e) => setLeadId(e.target.value)}
                placeholder="e.g. 2008259"
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ns2514-outcome" className="text-xs font-semibold text-slate-700">
                NetSuite Outcome
              </Label>
              <Select
                value={outcome}
                onValueChange={(v) => setOutcome(v as 'Customer - Lost' | 'Lead - Lost')}
              >
                <SelectTrigger id="ns2514-outcome" className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Customer - Lost">Customer - Lost</SelectItem>
                  <SelectItem value="Lead - Lost">Lead - Lost</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ns2514-sales-rep" className="text-xs font-semibold text-slate-700">
                Linked Sales Rep / AM
              </Label>
              <Input
                id="ns2514-sales-rep"
                value={linkedSalesRep}
                onChange={(e) => setLinkedSalesRep(e.target.value)}
                placeholder="Unassigned"
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ns2514-processed-by" className="text-xs font-semibold text-slate-700">
                Processed By
              </Label>
              <Input
                id="ns2514-processed-by"
                value={processedBy}
                onChange={(e) => setProcessedBy(e.target.value)}
                placeholder="Staff name"
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ns2514-cancel-date" className="text-xs font-semibold text-slate-700">
                Cancellation Date (YYYY-MM-DD)
              </Label>
              <Input
                id="ns2514-cancel-date"
                type="date"
                value={cancellationDate}
                onChange={(e) => setCancellationDate(e.target.value)}
                className="h-9 text-sm"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Cancellation Hierarchy (Auto-resolves NetSuite IDs)
              </span>
              {(resolvedPreview.themeId || resolvedPreview.whyId || resolvedPreview.reasonId) && (
                <div className="flex flex-wrap gap-1">
                  {resolvedPreview.themeId && (
                    <Badge variant="outline" className="text-[10px] bg-white">
                      Theme ID: {resolvedPreview.themeId}
                    </Badge>
                  )}
                  {resolvedPreview.whyId && (
                    <Badge variant="outline" className="text-[10px] bg-white">
                      Why ID: {resolvedPreview.whyId}
                    </Badge>
                  )}
                  {resolvedPreview.reasonId && (
                    <Badge variant="outline" className="text-[10px] bg-white">
                      Reason ID: {resolvedPreview.reasonId}
                    </Badge>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="ns2514-theme" className="text-[11px] text-slate-600">
                  Theme
                </Label>
                <Input
                  id="ns2514-theme"
                  value={cancellationTheme}
                  onChange={(e) => {
                    setCancellationTheme(e.target.value);
                    setCancellationThemeId('');
                  }}
                  placeholder="e.g. Cost & Financial"
                  className="h-8 text-xs bg-white"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="ns2514-why" className="text-[11px] text-slate-600">
                  Why / Category
                </Label>
                <Input
                  id="ns2514-why"
                  value={cancellationWhy}
                  onChange={(e) => {
                    setCancellationWhy(e.target.value);
                    setCancellationWhyId('');
                  }}
                  placeholder="e.g. Taking the service in-house"
                  className="h-8 text-xs bg-white"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="ns2514-reason" className="text-[11px] text-slate-600">
                  Reason
                </Label>
                <Input
                  id="ns2514-reason"
                  value={cancellationReason}
                  onChange={(e) => {
                    setCancellationReason(e.target.value);
                    setCancellationReasonId('');
                  }}
                  placeholder="e.g. Cutting costs"
                  className="h-8 text-xs bg-white"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ns2514-notes" className="text-xs font-semibold text-slate-700">
              Cancellation Notes
            </Label>
            <Textarea
              id="ns2514-notes"
              value={cancellationNotes}
              onChange={(e) => setCancellationNotes(e.target.value)}
              placeholder="Optional cancellation notes..."
              rows={2}
              className="text-sm"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-4 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <Checkbox
                checked={updateFirestoreSyncStatus}
                onCheckedChange={(checked) => setUpdateFirestoreSyncStatus(Boolean(checked))}
              />
              Update Firestore `syncedWithNetSuite` &amp; `netsuiteLeadStatus`
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <Checkbox
                checked={logTimelineActivity}
                onCheckedChange={(checked) => setLogTimelineActivity(Boolean(checked))}
              />
              Log activity entry on timeline
            </label>
          </div>

          <Collapsible open={showPayloadPreview} onOpenChange={setShowPayloadPreview}>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900"
              >
                <Code2 className="mr-1.5 h-3.5 w-3.5" />
                {showPayloadPreview ? 'Hide' : 'Preview'} Script 2514 Payload
                {showPayloadPreview ? (
                  <ChevronUp className="ml-1 h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="ml-1 h-3.5 w-3.5" />
                )}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-1.5">
              <pre className="rounded-md bg-slate-900 text-slate-100 p-3 text-[11px] overflow-x-auto">
                {JSON.stringify(payloadPreview, null, 2)}
              </pre>
            </CollapsibleContent>
          </Collapsible>

          {result && (
            <div
              className={`flex items-start gap-2 rounded-md border p-3 text-xs ${
                result.success
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {result.success ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              )}
              <span>{result.message}</span>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || !leadId.trim()}
            className="bg-rose-600 hover:bg-rose-700 text-white"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Sending to NetSuite...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-4 w-4" />
                Send Cancellation to NetSuite
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
