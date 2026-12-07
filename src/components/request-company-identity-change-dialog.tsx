'use client';

import { useEffect, useState } from 'react';
import type { Lead } from '@/lib/types';
import type { AccountsEnquiryProofAttachment } from '@/lib/accounts-enquiry-types';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { validateABN } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ProofAttachmentsInput } from '@/components/accounts-enquiries/proof-attachments-input';
import { AlertCircle, Building2, Hash, Loader2, Mail, Send, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

export type IdentityChangeFocus = 'companyName' | 'abn' | 'both';

interface RequestCompanyIdentityChangeDialogProps {
  company: Lead | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  initialFocus?: IdentityChangeFocus;
  onRequestSubmitted?: (summaryNote?: string) => void;
}

export function RequestCompanyIdentityChangeDialog({
  company,
  isOpen,
  onOpenChange,
  initialFocus = 'both',
  onRequestSubmitted,
}: RequestCompanyIdentityChangeDialogProps) {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [changeCompanyName, setChangeCompanyName] = useState(true);
  const [changeAbn, setChangeAbn] = useState(false);
  const [requestedCompanyName, setRequestedCompanyName] = useState('');
  const [requestedAbn, setRequestedAbn] = useState('');
  const [reason, setReason] = useState('');
  const [attachments, setAttachments] = useState<AccountsEnquiryProofAttachment[]>([]);
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setChangeCompanyName(initialFocus === 'companyName' || initialFocus === 'both');
    setChangeAbn(initialFocus === 'abn' || initialFocus === 'both');
    setRequestedCompanyName('');
    setRequestedAbn('');
    setReason('');
    setAttachments([]);
    setIsUploadingProof(false);
    setFormError(null);
  }, [isOpen, initialFocus, company?.id]);

  if (!company) return null;

  const requesterName =
    userProfile?.displayName ||
    [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
    user?.displayName ||
    userProfile?.email ||
    user?.email ||
    'ProspectPlus User';
  const requesterEmail = userProfile?.email || user?.email || '';
  const requesterRole =
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || '';

  const currentName = (company.companyName || '').trim();
  const currentAbn = (company.abn || '').trim();

  const handleSubmit = async () => {
    setFormError(null);

    if (!changeCompanyName && !changeAbn) {
      setFormError('Select at least one field to update (Company Name and/or ABN).');
      return;
    }

    const cleanNewName = changeCompanyName ? requestedCompanyName.trim() : '';
    const cleanNewAbn = changeAbn
      ? requestedAbn.replace(/\s+/g, '').replace(/-/g, '').trim()
      : '';

    if (changeCompanyName) {
      if (!cleanNewName) {
        setFormError('Please enter the requested new Company Name.');
        return;
      }
      if (cleanNewName.toLowerCase() === currentName.toLowerCase()) {
        setFormError('The requested Company Name is the same as the current Company Name.');
        return;
      }
    }

    if (changeAbn) {
      if (!cleanNewAbn) {
        setFormError('Please enter the requested new 11-digit ABN.');
        return;
      }
      if (!validateABN(cleanNewAbn)) {
        setFormError('Please enter a valid 11-digit Australian Business Number (ABN).');
        return;
      }
      const cleanCurrentAbn = currentAbn.replace(/\s+/g, '').replace(/-/g, '').trim();
      if (cleanCurrentAbn && cleanNewAbn === cleanCurrentAbn) {
        setFormError('The requested ABN is the same as the current ABN.');
        return;
      }
    }

    if (!reason.trim()) {
      setFormError('Please explain the reason for this Company Name / ABN change.');
      return;
    }

    if (isUploadingProof) {
      setFormError('Please wait for proof files to finish uploading.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/companies/request-identity-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: company.id,
          requestedCompanyName: cleanNewName || undefined,
          requestedAbn: cleanNewAbn || undefined,
          reason: reason.trim(),
          attachments,
          requestedByName: requesterName,
          requestedByEmail: requesterEmail,
          requestedByUid: user?.uid || userProfile?.uid || '',
          requestedByRole: requesterRole,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.message || 'Failed to submit Company Name / ABN change request.');
      }

      toast({
        title: 'Request Sent to MailPlus IT',
        description:
          data.message ||
          (requesterEmail
            ? `Your request has been emailed to mailplusit@mailplus.com.au and CC'd to ${requesterEmail}.`
            : 'Your request has been emailed to mailplusit@mailplus.com.au.'),
      });

      onRequestSubmitted?.(
        `Requested ${[cleanNewName ? 'Company Name' : '', cleanNewAbn ? 'ABN' : ''].filter(Boolean).join(' & ')} change to mailplusit@mailplus.com.au`
      );
      onOpenChange(false);
    } catch (error: any) {
      console.error('[RequestCompanyIdentityChangeDialog] Submit error:', error);
      const msg = error?.message || 'Could not submit Company Name / ABN change request.';
      setFormError(msg);
      toast({
        variant: 'destructive',
        title: 'Request Failed',
        description: msg,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#095c7b]">
            <Mail className="h-5 w-5 shrink-0" aria-hidden="true" />
            Request Company Name / ABN Change
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600 leading-relaxed">
            Company Name and ABN on signed customers can only be updated by{' '}
            <strong>Admins</strong> and <strong>SuperAdmins</strong>. Submit a request below to{' '}
            <code className="text-[#095c7b] font-semibold">mailplusit@mailplus.com.au</code>
            {requesterEmail ? (
              <>
                {' '}
                (CC&apos;d to <strong>{requesterEmail}</strong>)
              </>
            ) : null}{' '}
            with supporting proof.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1 text-sm">
          {/* Current Identity Summary */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
              Current Signed Customer Record
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-slate-500 block">Current Company Name</span>
                <span className="font-semibold text-slate-900">{currentName || 'N/A'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Current ABN</span>
                <span className="font-mono font-semibold text-slate-900">
                  {currentAbn || 'Not set'}
                </span>
              </div>
              {company.entityId ? (
                <div>
                  <span className="text-slate-500 block">Customer ID</span>
                  <span className="font-mono text-slate-800">{company.entityId}</span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Toggle Fields */}
          <div className="space-y-3">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
              What needs to be updated?
            </Label>

            {/* Company Name Option */}
            <div
              className={cn(
                'rounded-xl border p-3.5 space-y-2.5 transition-colors',
                changeCompanyName ? 'border-[#095c7b]/50 bg-[#095c7b]/[0.03]' : 'border-slate-200 bg-white'
              )}
            >
              <label className="flex items-center gap-2.5 cursor-pointer">
                <Checkbox
                  checked={changeCompanyName}
                  onCheckedChange={(checked) => {
                    setFormError(null);
                    setChangeCompanyName(Boolean(checked));
                  }}
                />
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Building2 className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                  Update Company Name
                </span>
              </label>
              {changeCompanyName && (
                <div className="pl-6 space-y-1">
                  <Label htmlFor="req-new-company-name" className="text-xs text-slate-600">
                    Requested New Company Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="req-new-company-name"
                    value={requestedCompanyName}
                    onChange={(e) => {
                      setFormError(null);
                      setRequestedCompanyName(e.target.value);
                    }}
                    placeholder="Enter new legal / trading company name"
                    className="h-9 text-xs bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                    disabled={isSubmitting}
                  />
                </div>
              )}
            </div>

            {/* ABN Option */}
            <div
              className={cn(
                'rounded-xl border p-3.5 space-y-2.5 transition-colors',
                changeAbn ? 'border-[#095c7b]/50 bg-[#095c7b]/[0.03]' : 'border-slate-200 bg-white'
              )}
            >
              <label className="flex items-center gap-2.5 cursor-pointer">
                <Checkbox
                  checked={changeAbn}
                  onCheckedChange={(checked) => {
                    setFormError(null);
                    setChangeAbn(Boolean(checked));
                  }}
                />
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Hash className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                  Update ABN
                </span>
              </label>
              {changeAbn && (
                <div className="pl-6 space-y-1">
                  <Label htmlFor="req-new-abn" className="text-xs text-slate-600">
                    Requested New ABN (11 digits) <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="req-new-abn"
                    value={requestedAbn}
                    onChange={(e) => {
                      setFormError(null);
                      setRequestedAbn(e.target.value);
                    }}
                    placeholder="e.g. 51 824 753 556"
                    className="h-9 text-xs font-mono bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                    disabled={isSubmitting}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Reason / Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="req-identity-reason" className="text-xs font-semibold text-slate-700">
              Reason for Change <span className="text-rose-500">*</span>
            </Label>
            <Textarea
              id="req-identity-reason"
              value={reason}
              onChange={(e) => {
                setFormError(null);
                setReason(e.target.value);
              }}
              placeholder="Explain why the Company Name or ABN needs to be updated (e.g. entity restructure, ASIC name change, typo at signup)..."
              rows={3}
              className="text-xs bg-white resize-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
              disabled={isSubmitting}
            />
          </div>

          {/* Multiple Proof Attachments */}
          <ProofAttachmentsInput
            attachments={attachments}
            onChange={setAttachments}
            customerKey={company.id}
            uploadedBy={requesterName}
            storagePathPrefix="company-identity-change-requests/proofs"
            toastSuccessNoun="supporting proof"
            label="Supporting Proof Documents (Multiple Allowed)"
            helperText="Upload ASIC extracts, ABR lookups, signed Deeds of Variation, or customer emails (.pdf, .png, .jpg, .eml, .msg). You can attach multiple files."
            disabled={isSubmitting}
            onUploadingChange={setIsUploadingProof}
          />

          {formError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2 pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || isUploadingProof}
            className="bg-[#095c7b] hover:bg-[#074a63] text-white text-xs font-semibold"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                Sending to MailPlus IT...
              </>
            ) : isUploadingProof ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                Uploading Proof...
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                Send Request to IT
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
