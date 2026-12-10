'use client';

import React, { useState, useEffect } from 'react';
import type { Lead } from '@/lib/types';
import { resolveCustomerPartnerChannel } from '@/lib/financial-reporting-helper';
import { resolveSpecialCustomerInfo } from '@/lib/special-customer-utils';
import { authFetch } from '@/lib/auth-fetch';
import { useToast } from '@/hooks/use-toast';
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
import { Badge } from '@/components/ui/badge';
import { Loader2, Mail, ShieldAlert } from 'lucide-react';

interface RequestPartnerQuoteItDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Partial<Lead> & { id: string };
  collectionName?: 'companies' | 'leads';
  onSuccess?: () => void;
}

export function RequestPartnerQuoteItDialog({
  isOpen,
  onOpenChange,
  lead,
  collectionName = 'companies',
  onSuccess,
}: RequestPartnerQuoteItDialogProps) {
  const { toast } = useToast();
  const [requestedServices, setRequestedServices] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const partnerProgram = resolveCustomerPartnerChannel(lead, {});
  const specialInfo = resolveSpecialCustomerInfo(lead);
  const billingRole = lead.specialBillingRole || specialInfo.role || 'Partner Account';

  useEffect(() => {
    if (isOpen) {
      const primaryContact = Array.isArray(lead.contacts) ? lead.contacts[0] : undefined;
      setContactName(primaryContact?.name || '');
      setContactEmail(primaryContact?.email || lead.customerServiceEmail || '');
      setRequestedServices('');
      setNotes('');
    }
  }, [isOpen, lead]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notes.trim()) {
      toast({
        variant: 'destructive',
        title: 'Details Required',
        description: 'Please enter the quote requirements or notes for MailPlus IT.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authFetch('/api/leads/request-partner-quote-it', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: lead.id,
          collectionName,
          requestedServices: requestedServices.trim(),
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim(),
          notes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to send request to MailPlus IT.');
      }

      toast({
        title: 'Quote Request Sent to MailPlus IT',
        description: `Your quote request for ${lead.companyName || 'this account'} has been emailed to mailplusit@mailplus.com.au.`,
      });
      onSuccess?.();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Request Failed',
        description: err?.message || 'Could not submit quote request to MailPlus IT.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-32px)] sm:max-w-lg bg-white rounded-2xl border-slate-200 p-6 shadow-2xl">
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-semibold text-[#095c7b]">
                Request Quote from MailPlus IT
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Partner Program accounts are managed by Head Office. Submit your quote request to MailPlus IT.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 font-semibold">
              <span>{lead.companyName || 'Account'}</span>
              <Badge variant="outline" className="bg-white text-[#095c7b] border-[#095c7b]/30 text-[10px]">
                {partnerProgram}
              </Badge>
              <Badge variant="outline" className="bg-white text-slate-700 border-slate-300 text-[10px]">
                {billingRole}
              </Badge>
            </div>
            {lead.linkedSpecialAccountName && (
              <p className="text-[11px] text-amber-800">
                Linked counterpart: <strong>{lead.linkedSpecialAccountName}</strong>
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="it-quote-contact-name" className="text-xs font-semibold text-slate-700">
                Contact Name (optional)
              </Label>
              <Input
                id="it-quote-contact-name"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Customer contact name"
                className="h-9 text-xs bg-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="it-quote-contact-email" className="text-xs font-semibold text-slate-700">
                Contact Email (optional)
              </Label>
              <Input
                id="it-quote-contact-email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="contact@company.com.au"
                className="h-9 text-xs bg-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="it-quote-services" className="text-xs font-semibold text-slate-700">
              Requested Services / Rates (optional)
            </Label>
            <Input
              id="it-quote-services"
              value={requestedServices}
              onChange={(e) => setRequestedServices(e.target.value)}
              placeholder="e.g. Daily Mail Collection, Express Parcels, Counter Banking..."
              className="h-9 text-xs bg-white"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="it-quote-notes" className="text-xs font-semibold text-slate-700">
              Quote Request Details for MailPlus IT <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="it-quote-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe what needs to be quoted, frequency, special instructions, or billing notes..."
              rows={4}
              className="text-xs bg-white"
              required
            />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="bg-[#095c7b] hover:bg-[#064258] text-white"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sending Request...
                </>
              ) : (
                <>
                  <Mail className="mr-2 h-4 w-4" />
                  Send Request to MailPlus IT
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
