'use client';

import React, { useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import {
  AccountsEnquiry,
  SarahFollowUpOutcome,
} from '@/lib/accounts-enquiry-types';
import {
  ENQUIRY_TYPE_LABELS,
  getStatusMetadata,
  STRAIGHT_TO_SARAH_LABELS,
} from '@/lib/accounts-enquiry-helper';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mail,
  Phone,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';

interface EnquiryDetailDrawerProps {
  enquiry: AccountsEnquiry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: (updated: AccountsEnquiry) => void;
}

export function EnquiryDetailDrawer({
  enquiry,
  open,
  onOpenChange,
  onUpdated,
}: EnquiryDetailDrawerProps) {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const [busy, setBusy] = useState(false);

  const [emailTo, setEmailTo] = useState('');
  const [offeredRateInput, setOfferedRateInput] = useState('22.8');
  const [acceptBtnLabel, setAcceptBtnLabel] = useState('');
  const [declineBtnLabel, setDeclineBtnLabel] = useState('Decline Offer');
  const [customMessage, setCustomMessage] = useState('');
  const [actionNotes, setActionNotes] = useState('');
  const [responseDate, setResponseDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [followUpMethod, setFollowUpMethod] = useState<'phone' | 'email'>('phone');
  const [csUsers, setCsUsers] = useState<Array<{ uid: string; displayName: string; email: string }>>([
    { uid: 'sarah-hart', displayName: 'Sarah Hart', email: 'sarah.hart@mailplus.com.au' },
  ]);
  const [selectedCsEmail, setSelectedCsEmail] = useState('sarah.hart@mailplus.com.au');

  React.useEffect(() => {
    if (!open) return;
    fetch('/api/accounts-enquiries/cs-users')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.users) && d.users.length > 0) {
          setCsUsers(d.users);
        }
      })
      .catch(() => {});
  }, [open]);

  React.useEffect(() => {
    if (enquiry) {
      setEmailTo(enquiry.contactEmail || '');
      const rateStr = String(enquiry.offeredFuelSurchargeRate ?? 22.8);
      setOfferedRateInput(rateStr);
      setAcceptBtnLabel(`Accept ${rateStr}% Rate`);
      setDeclineBtnLabel('Decline Offer');
      setCustomMessage('');
      setActionNotes('');
      setResponseDate(new Date().toISOString().slice(0, 10));
    }
  }, [enquiry]);

  if (!enquiry) return null;

  const buildRespondedAtIso = (dateStr: string) => {
    const now = new Date();
    if (!dateStr) return now.toISOString();
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return now.toISOString();
    const combined = new Date(
      y,
      m - 1,
      d,
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
      now.getMilliseconds()
    );
    return combined.toISOString();
  };

  const actor = userProfile?.displayName || user?.email || 'accounts@mailplus.com.au';
  const meta = getStatusMetadata(enquiry.status, enquiry.sarahFollowUpAttempts.length);

  const callEndpoint = async (
    url: string,
    body: Record<string, any>,
    successTitle: string
  ) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, actor }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Action failed');
      }
      toast({ title: successTitle });
      onUpdated(data.enquiry);
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Could not complete action',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const patchStatus = async (status: AccountsEnquiry['status'], label: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/accounts-enquiries/${enquiry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, notes: actionNotes, actor }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Update failed');
      }
      toast({ title: `Marked as ${label}` });
      onUpdated(data.enquiry);
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Update failed',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto bg-white">
        <SheetHeader className="border-b pb-4">
          <div className="flex items-center justify-between gap-2 pr-6">
            <SheetTitle className="text-lg">{enquiry.companyName}</SheetTitle>
            <Badge className={meta.badgeClass}>{meta.label}</Badge>
          </div>
          <SheetDescription>
            {ENQUIRY_TYPE_LABELS[enquiry.enquiryType]} • Logged via{' '}
            {enquiry.channel.toUpperCase()} • Owner: <strong>{meta.owner}</strong>
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-5 py-5">
          {/* Customer Summary */}
          <div className="grid grid-cols-2 gap-3 rounded-lg border bg-slate-50 p-3 text-xs">
            <div>
              <span className="text-slate-500">Franchisee:</span>{' '}
              <strong className="text-slate-900">{enquiry.franchisee}</strong>
            </div>
            <div>
              <span className="text-slate-500">Monthly Spend:</span>{' '}
              <strong className="text-slate-900">
                ${Number(enquiry.monthlySpend || 0).toFixed(2)}
              </strong>
              {enquiry.isHighValue500Plus && (
                <Badge variant="destructive" className="ml-1.5 text-[10px]">
                  $500+
                </Badge>
              )}
            </div>
            <div>
              <span className="text-slate-500">Current Rate:</span>{' '}
              <strong>{enquiry.currentFuelSurchargeRate}%</strong>
            </div>
            <div>
              <span className="text-slate-500">Offered Rate:</span>{' '}
              <strong className="text-emerald-700">
                {enquiry.offeredFuelSurchargeRate}%
              </strong>
            </div>
            <div className="col-span-2">
              <span className="text-slate-500">Contact:</span>{' '}
              <strong>{enquiry.contactName || 'N/A'}</strong> ({enquiry.contactEmail || 'No email'} •{' '}
              {enquiry.contactPhone || 'No phone'})
            </div>
            <div className="col-span-2 text-slate-700 bg-white rounded border p-2">
              {enquiry.summary}
            </div>
          </div>

          {enquiry.offerDecision && (
            <div className="flex items-center justify-between rounded-md border bg-slate-50 px-3 py-2 text-xs">
              <span>
                <strong>Customer Email Response:</strong>{' '}
                {enquiry.offerDecision === 'accepted' ? 'Accepted' : 'Declined'}
              </span>
              {enquiry.offerRespondedAt && (
                <span className="text-slate-500">
                  {new Date(enquiry.offerRespondedAt).toLocaleString('en-AU')}
                </span>
              )}
            </div>
          )}

          {enquiry.straightToSarahReasons?.length > 0 && (
            <div className="flex items-center gap-2 rounded-md bg-rose-50 border border-rose-200 p-2.5 text-xs text-rose-800">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>
                <strong>Triggers:</strong>{' '}
                {enquiry.straightToSarahReasons
                  .map((r) => STRAIGHT_TO_SARAH_LABELS[r])
                  .join(', ')}
              </span>
            </div>
          )}

          {/* Email Templates Section (Accounts Step) */}
          {(enquiry.status === 'logged_explaining' || enquiry.status === 'offer_sent') && (
            <div className="rounded-lg border p-4 space-y-3">
              <h4 className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                <Mail className="h-4 w-4 text-[#095c7b]" />
                Email Templates &amp; Accounts Actions
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Recipient Email</Label>
                  <Input
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    placeholder="customer@company.com"
                    className="mt-1 h-8 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Offered Rate (%)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={offeredRateInput}
                    onChange={(e) => setOfferedRateInput(e.target.value)}
                    disabled={Boolean(enquiry.offerSentAt)}
                    className="mt-1 h-8 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Accept Action Button Label</Label>
                  <Input
                    value={acceptBtnLabel}
                    onChange={(e) => setAcceptBtnLabel(e.target.value)}
                    disabled={Boolean(enquiry.offerSentAt)}
                    placeholder="e.g. Accept 22.8% Rate"
                    className="mt-1 h-8 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs">Decline Action Button Label</Label>
                  <Input
                    value={declineBtnLabel}
                    onChange={(e) => setDeclineBtnLabel(e.target.value)}
                    disabled={Boolean(enquiry.offerSentAt)}
                    placeholder="e.g. Decline Offer"
                    className="mt-1 h-8 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs">Optional Custom Note</Label>
                  <Textarea
                    value={customMessage}
                    onChange={(e) => setCustomMessage(e.target.value)}
                    placeholder="Optional personal note included in the email..."
                    rows={2}
                    className="mt-1 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !emailTo}
                  onClick={() =>
                    callEndpoint(
                      `/api/accounts-enquiries/${enquiry.id}/send-email`,
                      {
                        template: 'standard_explanation',
                        to: emailTo,
                        customMessage,
                      },
                      'Standard explanation email sent'
                    )
                  }
                >
                  <Send className="h-3.5 w-3.5 mr-1.5" />
                  Send Standard Explanation
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                  disabled={busy}
                  onClick={() => patchStatus('resolved_full_rate', 'Resolved at Full Rate')}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                  Resolved at Full Rate
                </Button>

                <Button
                  size="sm"
                  disabled={busy || !emailTo || Boolean(enquiry.offerSentAt)}
                  onClick={() =>
                    callEndpoint(
                      `/api/accounts-enquiries/${enquiry.id}/send-email`,
                      {
                        template: 'offer_22_8',
                        to: emailTo,
                        customMessage,
                        offeredRate:
                          offeredRateInput !== '' ? Number(offeredRateInput) : 22.8,
                        acceptButtonLabel: acceptBtnLabel,
                        declineButtonLabel: declineBtnLabel,
                      },
                      `Sent ${offeredRateInput || enquiry.offeredFuelSurchargeRate}% offer`
                    )
                  }
                >
                  <Send className="h-3.5 w-3.5 mr-1.5" />
                  {enquiry.offerSentAt
                    ? `${enquiry.offeredFuelSurchargeRate}% Offer Already Sent`
                    : `Send ${offeredRateInput || enquiry.offeredFuelSurchargeRate}% Offer (Once)`}
                </Button>
              </div>
            </div>
          )}

          {/* Offer Sent -> Record Yes / No Response / Declines */}
          {enquiry.status === 'offer_sent' && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
              <h4 className="font-semibold text-sm text-slate-900">
                Customer Response to {enquiry.offeredFuelSurchargeRate}% Offer
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Customer Response Date (time auto-filled)</Label>
                  <Input
                    type="date"
                    value={responseDate}
                    onChange={(e) => setResponseDate(e.target.value)}
                    className="mt-1 h-8 bg-white text-sm"
                  />
                </div>
              </div>
              <Textarea
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="Notes (e.g. Customer replied YES via email on...)"
                rows={2}
                className="bg-white text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  disabled={busy}
                  onClick={() =>
                    callEndpoint(
                      `/api/accounts-enquiries/${enquiry.id}/accept-offer`,
                      {
                        method: 'email_yes',
                        notes: actionNotes,
                        respondedAt: buildRespondedAtIso(responseDate),
                        offeredRate:
                          offeredRateInput !== ''
                            ? Number(offeredRateInput)
                            : enquiry.offeredFuelSurchargeRate,
                      },
                      'Offer accepted! Rate updated & staff notified.'
                    )
                  }
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                  Record &ldquo;Yes&rdquo; &amp; Apply {offeredRateInput || enquiry.offeredFuelSurchargeRate}%
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => patchStatus('sarah_followup', 'Sarah Follow-up')}
                >
                  No Response &rarr; Hand to Sarah
                </Button>

                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() =>
                    callEndpoint(
                      `/api/accounts-enquiries/${enquiry.id}/escalate-sarah`,
                      {
                        notes: actionNotes || 'Customer declined offer',
                        respondedAt: buildRespondedAtIso(responseDate),
                        isDeclinedOffer: true,
                      },
                      'Decline recorded & escalated to Customer Success'
                    )
                  }
                >
                  Customer Declined &rarr; Escalate to CS
                </Button>
              </div>
            </div>
          )}

          {/* Sarah 3 Follow-Up Attempts */}
          {enquiry.status === 'sarah_followup' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-sm text-slate-900">
                  Sarah Follow-up Tracker (3 Contact Attempts)
                </h4>
                <Badge variant="outline">
                  {enquiry.sarahFollowUpAttempts.length} / 3 Attempts
                </Badge>
              </div>

              {enquiry.sarahFollowUpAttempts.length > 0 && (
                <div className="space-y-1.5">
                  {enquiry.sarahFollowUpAttempts.map((att) => (
                    <div
                      key={att.attemptNumber}
                      className="text-xs bg-white border rounded px-2.5 py-1.5 flex justify-between"
                    >
                      <span>
                        <strong>Attempt {att.attemptNumber}:</strong> {att.method.toUpperCase()} —{' '}
                        {att.outcome.replace('_', ' ')}
                        {att.notes ? ` (${att.notes})` : ''}
                      </span>
                      <span className="text-slate-400">
                        {new Date(att.attemptedAt).toLocaleDateString('en-AU')}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={followUpMethod === 'phone' ? 'default' : 'outline'}
                  onClick={() => setFollowUpMethod('phone')}
                >
                  <Phone className="h-3.5 w-3.5 mr-1" /> Phone
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={followUpMethod === 'email' ? 'default' : 'outline'}
                  onClick={() => setFollowUpMethod('email')}
                >
                  <Mail className="h-3.5 w-3.5 mr-1" /> Email
                </Button>
              </div>

              <Textarea
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="Notes from this contact attempt..."
                rows={2}
                className="bg-white text-sm"
              />

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { outcome: 'no_answer', label: 'Log No Answer', variant: 'outline' },
                    { outcome: 'voicemail', label: 'Log Voicemail', variant: 'outline' },
                    { outcome: 'accepted', label: 'Customer Accepted (Apply 22.8%)', variant: 'default' },
                    { outcome: 'declined', label: 'Declined (Raise Cancellation)', variant: 'destructive' },
                  ] as Array<{ outcome: SarahFollowUpOutcome; label: string; variant: any }>
                ).map((btn) => (
                  <Button
                    key={btn.outcome}
                    size="sm"
                    variant={btn.variant}
                    disabled={busy}
                    onClick={() =>
                      callEndpoint(
                        `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                        {
                          stage: 'sarah',
                          method: followUpMethod,
                          outcome: btn.outcome,
                          notes: actionNotes,
                        },
                        `Recorded: ${btn.label}`
                      )
                    }
                  >
                    {btn.label}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Franchisee Step */}
          {enquiry.status === 'franchisee_followup' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 space-y-3">
              <h4 className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                <UserCheck className="h-4 w-4 text-amber-700" />
                Franchisee Asks at Next Service ({enquiry.franchisee})
              </h4>
              <p className="text-xs text-slate-600">
                Sarah completed 3 contact attempts with no response. The assigned franchisee
                should raise the {enquiry.offeredFuelSurchargeRate}% offer at the next service.
              </p>
              <Textarea
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="Franchisee feedback / outcome notes..."
                rows={2}
                className="bg-white text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  disabled={busy}
                  onClick={() =>
                    callEndpoint(
                      `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                      {
                        stage: 'franchisee',
                        outcome: 'offer_honoured',
                        notes: actionNotes,
                      },
                      'Offer honoured! Rate updated to 22.8%.'
                    )
                  }
                >
                  Offer Honoured (Apply {enquiry.offeredFuelSurchargeRate}%)
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() =>
                    callEndpoint(
                      `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                      {
                        stage: 'franchisee',
                        outcome: 'declined',
                        notes: actionNotes,
                      },
                      'Escalated to Sarah cancellation risk'
                    )
                  }
                >
                  Declined &rarr; Sarah Takes Over
                </Button>
              </div>
            </div>
          )}

          {/* Sarah Cancellation Risk (Red) -> Saved or Cancelled */}
          {enquiry.status === 'sarah_cancellation_risk' && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-4 space-y-3">
              <h4 className="font-semibold text-sm text-rose-900 flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 text-rose-600" />
                Sarah Owns Cancellation Risk
              </h4>
              {enquiry.cancellationDocId && (
                <p className="text-xs text-rose-800">
                  Linked Cancellation Ticket ID: <code>{enquiry.cancellationDocId}</code>
                </p>
              )}
              <Textarea
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="Resolution notes (Saved or Cancelled)..."
                rows={2}
                className="bg-white text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  disabled={busy}
                  onClick={() => patchStatus('saved', 'Saved (Green)')}
                >
                  Mark Saved
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => patchStatus('cancelled', 'Cancelled')}
                >
                  Mark Cancelled
                </Button>
              </div>
            </div>
          )}

          {/* Persistent Straight-to-Sarah Escalation on any open non-final state */}
          {enquiry.status !== 'sarah_cancellation_risk' &&
            enquiry.status !== 'resolved_full_rate' &&
            enquiry.status !== 'offer_applied' &&
            enquiry.status !== 'saved' &&
            enquiry.status !== 'cancelled' && (
              <div className="pt-2 space-y-2 border-t">
                <div>
                  <Label className="text-xs">Escalate to Customer Success User</Label>
                  <div className="mt-1">
                    <SearchableSelect
                      value={selectedCsEmail}
                      onValueChange={setSelectedCsEmail}
                      options={csUsers.map((u) => ({
                        value: u.email,
                        label: u.displayName,
                        sublabel: u.email,
                      }))}
                      placeholder="Select Customer Success user..."
                    />
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full border-rose-300 text-rose-700 hover:bg-rose-50"
                  disabled={busy}
                  onClick={() =>
                    callEndpoint(
                      `/api/accounts-enquiries/${enquiry.id}/escalate-sarah`,
                      {
                        notes: actionNotes || 'Escalated straight to Customer Success',
                        assignedCsUserEmail: selectedCsEmail,
                        assignedCsUserName:
                          csUsers.find((u) => u.email === selectedCsEmail)?.displayName ||
                          'Sarah Hart',
                      },
                      'Escalated straight to Customer Success'
                    )
                  }
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                  Escalate Straight to Customer Success
                </Button>
              </div>
            )}

          {/* Timeline */}
          <div className="border-t pt-4">
            <h4 className="font-semibold text-xs uppercase tracking-wide text-slate-500 mb-3">
              Activity Timeline
            </h4>
            <div className="space-y-2.5">
              {(enquiry.timeline || [])
                .slice()
                .reverse()
                .map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-md border bg-slate-50 p-2.5 text-xs space-y-0.5"
                  >
                    <div className="flex justify-between gap-2">
                      <strong className="text-slate-900">{entry.action}</strong>
                      <span className="text-slate-400 shrink-0">
                        {new Date(entry.timestamp).toLocaleString('en-AU')}
                      </span>
                    </div>
                    <div className="text-slate-500">By: {entry.actor}</div>
                    {entry.details && <div className="text-slate-700 pt-1">{entry.details}</div>}
                  </div>
                ))}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
