'use client';

import { useState } from 'react';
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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, ExternalLink, Loader2, PhoneCall, PhoneMissed } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { initiateOutboundCall } from '@/lib/telephony';

export interface MissedCallAlertPayload {
  notificationId?: string;
  callId?: string;
  phoneNumber: string;
  recordId?: string;
  recordCollection?: string;
  recordName?: string;
  activityDocPath?: string;
  taskPath?: string;
  href?: string;
  createdAt?: string;
}

interface Resolve8x8MissedCallDialogProps {
  missedCall: MissedCallAlertPayload | null;
  isOpen: boolean;
  onClose: () => void;
  onResolved?: () => void;
}

const RESOLUTION_OPTIONS = [
  { value: 'called_back_spoke', label: 'Called Back – Spoke with Contact' },
  { value: 'left_voicemail', label: 'Called Back – Left Voicemail' },
  { value: 'sent_sms_email', label: 'Followed Up via SMS / Email' },
  { value: 'no_longer_needed', label: 'No Longer Needed / Duplicate' },
];

export function Resolve8x8MissedCallDialog({
  missedCall,
  isOpen,
  onClose,
  onResolved,
}: Resolve8x8MissedCallDialogProps) {
  const { toast } = useToast();
  const { userProfile } = useAuth();
  const [resolutionType, setResolutionType] = useState('called_back_spoke');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!missedCall) return null;

  const handleCallBackNow = () => {
    if (!missedCall.phoneNumber) return;
    initiateOutboundCall(missedCall.phoneNumber, userProfile, '8x8', {
      entityId: missedCall.recordId,
      entityCollection: missedCall.recordCollection,
      contactName: missedCall.recordName,
      sourceLabel: '8x8 Missed Call Callback',
    });
    toast({
      title: 'Dialing via 8x8',
      description: `Calling ${missedCall.recordName || missedCall.phoneNumber}...`,
    });
  };

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await authFetch('/api/8x8/missed-calls/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId: missedCall.callId,
          resolutionType,
          notes: notes.trim(),
          recordId: missedCall.recordId,
          recordCollection: missedCall.recordCollection,
          activityDocPath: missedCall.activityDocPath,
          taskPath: missedCall.taskPath,
          notificationId: missedCall.notificationId,
          phoneNumber: missedCall.phoneNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to resolve missed call');
      }
      toast({
        title: 'Missed Call Resolved',
        description: 'The callback task has been completed and logged.',
      });
      setNotes('');
      onResolved?.();
      onClose();
    } catch (error: any) {
      toast({
        title: 'Could Not Resolve',
        description: error?.message || 'An unexpected error occurred.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px] bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <PhoneMissed className="h-5 w-5 text-rose-600" />
            Call Back &amp; Resolve Missed Call
          </DialogTitle>
          <DialogDescription>
            Call the contact back via 8x8 and mark the automatic callback task as complete.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {missedCall.recordName || 'CRM Contact'}
              </p>
              <p className="text-xs font-mono text-slate-600">{missedCall.phoneNumber}</p>
            </div>
            <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200">
              Missed Call
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              className="bg-[#095c7b] hover:bg-[#074861] text-white gap-1.5"
              onClick={handleCallBackNow}
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Call Back Now
            </Button>
            {missedCall.href && (
              <Button type="button" size="sm" variant="outline" asChild>
                <Link href={missedCall.href} onClick={onClose} className="gap-1.5">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Profile
                </Link>
              </Button>
            )}
          </div>
        </div>

        <form onSubmit={handleResolve} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="missed-resolution-type">Resolution Outcome</Label>
            <Select value={resolutionType} onValueChange={setResolutionType}>
              <SelectTrigger id="missed-resolution-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RESOLUTION_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="missed-resolution-notes">Notes (optional)</Label>
            <Textarea
              id="missed-resolution-notes"
              placeholder="Summary of the callback or follow-up..."
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="gap-1.5">
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Complete &amp; Resolve
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
