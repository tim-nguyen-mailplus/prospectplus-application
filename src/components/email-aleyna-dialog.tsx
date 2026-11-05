"use client"

import { useState, useEffect } from 'react';
import { Lead } from '@/lib/types';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { createNotification, logActivity, getAllUsers } from '@/services/firebase';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Loader2, Mail, MapPin, Trash2, MessageSquare, Link as LinkIcon, Send } from 'lucide-react';

export type AleynaRequestType = 'general' | 'edit_site' | 'delete_lead';

interface EmailAleynaDialogProps {
  lead: Lead | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  initialRequestType?: AleynaRequestType;
  currentAddress?: string;
  isCompanyProfile?: boolean;
  onRequestSubmitted?: (noteText: string) => void;
}

export function EmailAleynaDialog({
  lead,
  isOpen,
  onOpenChange,
  initialRequestType = 'general',
  currentAddress = '',
  isCompanyProfile = false,
  onRequestSubmitted,
}: EmailAleynaDialogProps) {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const [requestType, setRequestType] = useState<AleynaRequestType>(initialRequestType);
  const [requestedAddress, setRequestedAddress] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRequestType(initialRequestType);
    }
  }, [isOpen, initialRequestType]);

  if (!lead) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://mailplus-crm.web.app';
  const leadPath = isCompanyProfile ? `/companies/${lead.id}` : `/leads/${lead.id}`;
  const leadUrl = `${origin}${leadPath}`;

  const handleSend = async () => {
    if (requestType === 'edit_site' && !requestedAddress.trim()) {
      toast({
        variant: 'destructive',
        title: 'New Site Address Required',
        description: 'Please enter the new or updated site address you would like Aleyna to apply.',
      });
      return;
    }

    if ((requestType === 'general' || requestType === 'delete_lead') && !message.trim()) {
      toast({
        variant: 'destructive',
        title: 'Details Required',
        description:
          requestType === 'delete_lead'
            ? 'Please provide a reason why this lead needs to be deleted.'
            : 'Please enter your message to Aleyna.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const requesterName =
        userProfile?.displayName ||
        [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
        userProfile?.email ||
        'User';
      const requesterEmail = userProfile?.email || '';

      const emailRes = await fetch('/api/notifications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'email_aleyna_request',
          payload: {
            leadId: lead.id,
            companyName: lead.companyName,
            leadUrl,
            requestType,
            currentAddress,
            requestedAddress: requestedAddress.trim(),
            message: message.trim(),
            requesterName,
            requesterEmail,
            franchiseeName: lead.franchisee || '',
            isCompanyProfile,
          },
        }),
      });

      const emailData = await emailRes.json().catch(() => ({}));
      if (!emailRes.ok || emailData.success === false) {
        throw new Error(emailData.message || 'Failed to send email to Aleyna.');
      }

      const requestTitle =
        requestType === 'delete_lead'
          ? 'Lead Deletion Request'
          : requestType === 'edit_site'
          ? 'Site Address Edit Request'
          : 'Email to Aleyna';

      const noteSummary =
        requestType === 'edit_site'
          ? `[${requestTitle} sent to Aleyna] Current Address: "${currentAddress || 'None'}" -> Requested New Address: "${requestedAddress.trim()}". ${message.trim() ? `Notes: ${message.trim()}` : ''}`
          : `[${requestTitle} sent to Aleyna] ${message.trim()}`;

      await logActivity(lead.id, {
        type: 'Update',
        notes: noteSummary,
        author: requesterName,
      });

      // Notify Aleyna in-app if user record exists
      try {
        const allUsers = await getAllUsers();
        const aleynaUser = allUsers.find(
          (u) => (u.email || '').toLowerCase().trim() === 'aleyna.harnett@mailplus.com.au'
        );
        if (aleynaUser?.uid) {
          await createNotification(aleynaUser.uid, {
            title: `${requestTitle}: ${lead.companyName}`,
            message:
              requestType === 'edit_site'
                ? `${requesterName} requested a site address update to "${requestedAddress.trim()}". ${message.trim()}`
                : `${requesterName}: "${message.trim()}"`,
            type: 'email_aleyna_request',
            leadId: lead.id,
            companyName: lead.companyName,
            senderName: requesterName,
            link: leadPath,
          });
        }
      } catch (notifErr) {
        console.warn('Could not create in-app notification for Aleyna:', notifErr);
      }

      toast({
        title: 'Email Sent to Aleyna',
        description: `Your ${requestTitle.toLowerCase()} (with the link to ${lead.companyName}) has been emailed to Aleyna.`,
      });

      onRequestSubmitted?.(noteSummary);
      setRequestedAddress('');
      setMessage('');
      onOpenChange(false);
    } catch (error: any) {
      console.error('Error sending email to Aleyna:', error);
      toast({
        variant: 'destructive',
        title: 'Error Sending Email',
        description: error?.message || 'Could not send the email to Aleyna. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <Mail className="h-5 w-5 text-[#095c7b]" />
            Email Aleyna — Lead Support &amp; Requests
          </DialogTitle>
          <DialogDescription>
            Send an email directly to <strong>Aleyna Harnett</strong> regarding{' '}
            <strong className="text-slate-900">{lead.companyName}</strong>. A direct link to this lead will be included automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Request Category Selector */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
              What do you need help with?
            </Label>
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant={requestType === 'general' ? 'default' : 'outline'}
                size="sm"
                className={
                  requestType === 'general'
                    ? 'bg-[#095c7b] hover:bg-[#084c66] text-white font-semibold h-9 text-xs'
                    : 'bg-white text-slate-700 h-9 text-xs font-medium'
                }
                onClick={() => setRequestType('general')}
              >
                <MessageSquare className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                General Email
              </Button>
              <Button
                type="button"
                variant={requestType === 'edit_site' ? 'default' : 'outline'}
                size="sm"
                className={
                  requestType === 'edit_site'
                    ? 'bg-[#095c7b] hover:bg-[#084c66] text-white font-semibold h-9 text-xs'
                    : 'bg-white text-slate-700 h-9 text-xs font-medium'
                }
                onClick={() => setRequestType('edit_site')}
              >
                <MapPin className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                Edit Site Address
              </Button>
              <Button
                type="button"
                variant={requestType === 'delete_lead' ? 'default' : 'outline'}
                size="sm"
                className={
                  requestType === 'delete_lead'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white font-semibold h-9 text-xs'
                    : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50 h-9 text-xs font-medium'
                }
                onClick={() => setRequestType('delete_lead')}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                Delete Lead
              </Button>
            </div>
          </div>

          {/* Lead Link Preview */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 flex items-center gap-2 text-xs text-slate-600">
            <LinkIcon className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
            <div className="truncate flex-1">
              <span className="font-semibold text-slate-700">Included Lead Link: </span>
              <span className="font-mono text-[11px] text-[#095c7b]">{leadUrl}</span>
            </div>
          </div>

          {/* Conditional Fields for Edit Site Address */}
          {requestType === 'edit_site' && (
            <div className="space-y-3 rounded-lg border border-amber-200/80 bg-amber-50/40 p-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-500 font-semibold">Current Site Address</Label>
                <p className="text-xs font-medium text-slate-800 bg-white px-2.5 py-1.5 rounded border border-slate-200">
                  {currentAddress || 'No site address configured'}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="requested-site-address" className="text-xs font-semibold text-slate-800">
                  Requested New Site Address <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="requested-site-address"
                  placeholder="Enter full new street address, suburb, state, postcode..."
                  value={requestedAddress}
                  onChange={(e) => setRequestedAddress(e.target.value)}
                  className="bg-white text-sm"
                />
              </div>
            </div>
          )}

          {/* Message / Reason Field */}
          <div className="space-y-1.5">
            <Label htmlFor="aleyna-message" className="text-xs font-semibold text-slate-800">
              {requestType === 'delete_lead' ? (
                <>
                  Reason for Deleting Lead <span className="text-destructive">*</span>
                </>
              ) : requestType === 'edit_site' ? (
                'Additional Notes / Reason for Address Change (Optional)'
              ) : (
                <>
                  Message to Aleyna <span className="text-destructive">*</span>
                </>
              )}
            </Label>
            <Textarea
              id="aleyna-message"
              placeholder={
                requestType === 'delete_lead'
                  ? 'Explain why this lead needs to be deleted (e.g., duplicate record, business closed, invalid lead)...'
                  : requestType === 'edit_site'
                  ? 'Any additional context for Aleyna about the site address change...'
                  : 'Write your message or question for Aleyna regarding this lead...'
              }
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              className="bg-white"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={isSubmitting}
            className={
              requestType === 'delete_lead'
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-[#095c7b] hover:bg-[#084c66] text-white'
            }
          >
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            {requestType === 'delete_lead'
              ? 'Send Delete Request to Aleyna'
              : requestType === 'edit_site'
              ? 'Send Address Edit Request to Aleyna'
              : 'Send Email to Aleyna'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
