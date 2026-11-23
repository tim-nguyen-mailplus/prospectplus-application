'use client';

import React, { useEffect, useState } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Edit, ExternalLink, Globe, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { normalizePortalUrl } from '@/lib/utils';

interface InvoicePortalEditorProps {
  companyId: string;
  companyName: string;
  requiresPortalInvoiceSubmission?: boolean;
  invoicePortalUrl?: string;
  currentUser?: {
    uid?: string;
    name?: string;
    email?: string;
  };
  variant?: 'compact' | 'banner' | 'dark-banner';
  onUpdated?: (next: {
    companyId: string;
    requiresPortalInvoiceSubmission: boolean;
    invoicePortalUrl: string;
  }) => void;
}

export function InvoicePortalEditor({
  companyId,
  companyName,
  requiresPortalInvoiceSubmission = false,
  invoicePortalUrl = '',
  currentUser,
  variant = 'banner',
  onUpdated,
}: InvoicePortalEditorProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [requiresDraft, setRequiresDraft] = useState(Boolean(requiresPortalInvoiceSubmission));
  const [urlDraft, setUrlDraft] = useState(invoicePortalUrl || '');

  useEffect(() => {
    setRequiresDraft(Boolean(requiresPortalInvoiceSubmission));
    setUrlDraft(invoicePortalUrl || '');
  }, [requiresPortalInvoiceSubmission, invoicePortalUrl, companyId]);

  const safeHref = normalizePortalUrl(invoicePortalUrl);

  const handleOpen = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setRequiresDraft(Boolean(requiresPortalInvoiceSubmission));
    setUrlDraft(invoicePortalUrl || '');
    setOpen(true);
  };

  const handleSave = async () => {
    if (!companyId) return;
    setSaving(true);
    try {
      const trimmedUrl = urlDraft.trim();
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Debt Specialist',
          'x-user-email': currentUser?.email || 'debt@mailplus.com.au',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'update_invoice_portal',
          companyId,
          requiresPortalInvoiceSubmission: requiresDraft,
          invoicePortalUrl: trimmedUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || 'Failed to update portal settings.');
      }

      toast({
        title: 'Invoice Portal Updated',
        description: 'Saved to Debt Management and the Company/Lead database.',
      });

      onUpdated?.({
        companyId,
        requiresPortalInvoiceSubmission: Boolean(data.requiresPortalInvoiceSubmission),
        invoicePortalUrl: data.invoicePortalUrl || '',
      });
      setOpen(false);
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err?.message || 'Could not update invoice portal settings.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {variant === 'compact' ? (
        <div
          className="inline-flex items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          {requiresPortalInvoiceSubmission ? (
            safeHref ? (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-[#095c7b] border border-teal-200 hover:bg-teal-100 text-[11px] font-semibold transition-colors"
                title={`Open invoice portal: ${safeHref}`}
              >
                <Globe className="w-3 h-3 shrink-0" />
                <span>Portal</span>
                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              </a>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                <Globe className="w-3 h-3 shrink-0" />
                <span>Portal (No URL)</span>
              </span>
            )
          ) : (
            <span className="text-[11px] text-slate-400">No</span>
          )}
          <button
            type="button"
            onClick={handleOpen}
            className="p-1 rounded text-slate-400 hover:text-[#095c7b] hover:bg-slate-100 transition-colors cursor-pointer"
            title="Edit portal invoice submission setting"
          >
            <Edit className="w-3 h-3" />
          </button>
        </div>
      ) : variant === 'dark-banner' ? (
        <div className="inline-flex flex-wrap items-center gap-2 rounded-xl bg-white/10 border border-white/20 px-3 py-1.5 text-xs text-white">
          <Globe className="w-3.5 h-3.5 text-teal-200 shrink-0" />
          <span className="text-white/80 font-medium">Invoice Portal:</span>
          {requiresPortalInvoiceSubmission ? (
            safeHref ? (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-teal-200 hover:text-white hover:underline"
              >
                <span>Required — Open Portal</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <span className="font-semibold text-amber-200">Required (No URL)</span>
            )
          ) : (
            <span className="text-white/70">Not Required</span>
          )}
          <button
            type="button"
            onClick={handleOpen}
            className="inline-flex items-center gap-1 ml-1 px-2 py-0.5 rounded-md bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white transition-colors cursor-pointer"
          >
            <Edit className="w-2.5 h-2.5" />
            <span>{requiresPortalInvoiceSubmission ? 'Edit' : 'Add'}</span>
          </button>
        </div>
      ) : (
        <div className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs">
          <Globe className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
          <span className="text-slate-600 font-medium">Portal Invoice Submission:</span>
          {requiresPortalInvoiceSubmission ? (
            safeHref ? (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#095c7b] hover:underline"
              >
                <span>Required — Open Portal</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <span className="font-semibold text-amber-700">Required (No link added)</span>
            )
          ) : (
            <span className="text-slate-500">Not Required</span>
          )}
          <button
            type="button"
            onClick={handleOpen}
            className="inline-flex items-center gap-1 ml-1 px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            <Edit className="w-2.5 h-2.5" />
            <span>{requiresPortalInvoiceSubmission ? 'Edit' : 'Add'}</span>
          </button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-md bg-white"
          onClick={(e) => e.stopPropagation()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Globe className="w-4 h-4 text-[#095c7b]" />
              Portal Invoice Submission
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Update whether <strong>{companyName}</strong> requires invoices to be submitted through a specific portal. Changes sync directly to the Company/Lead database.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs font-semibold text-slate-700">
                Requires Portal Invoice Submission
              </Label>
              <Select
                value={requiresDraft ? 'Yes' : 'No'}
                onValueChange={(v) => setRequiresDraft(v === 'Yes')}
              >
                <SelectTrigger className="h-8 text-xs mt-1 bg-white border-slate-300">
                  <SelectValue placeholder="Select portal requirement" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="No">No — Standard Email Submission</SelectItem>
                  <SelectItem value="Yes">Yes — Requires Portal Submission</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {requiresDraft && (
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Invoice Portal Link (URL)
                </Label>
                <Input
                  type="url"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="https://portal.customer.com/invoices"
                  className="h-8 text-xs mt-1 bg-white border-slate-300"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Used by the accounts team to submit invoices for this customer.
                </p>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={handleSave}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs font-semibold gap-1.5"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Portal Settings'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
