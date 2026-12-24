'use client';

import { useEffect, useState } from 'react';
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
import { Loader2, UserPlus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/auth-fetch';

export interface CreateLeadCallInput {
  callId: string;
  phoneNumber: string;
  notes?: string;
  aiSuggestedCompanyName?: string;
  aiSuggestedContactName?: string;
  transcriptAnalysis?: { summary?: string };
  [key: string]: any;
}

interface CreateLeadFromCallDialogProps {
  call: CreateLeadCallInput | null;
  isOpen: boolean;
  onClose: () => void;
  onCreated?: (leadId: string, companyName: string) => void;
}

export function CreateLeadFromCallDialog({
  call,
  isOpen,
  onClose,
  onCreated,
}: CreateLeadFromCallDialogProps) {
  const { toast } = useToast();
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!call) return;
    setCompanyName(call.aiSuggestedCompanyName || '');
    setContactName(call.aiSuggestedContactName || '');
    setContactEmail('');
    setNotes(call.transcriptAnalysis?.summary || call.notes || '');
  }, [call]);

  if (!call) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) {
      toast({
        title: 'Company Name Required',
        description: 'Please enter a business or lead name.',
        variant: 'destructive',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await authFetch('/api/calls/create-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId: call.callId,
          companyName: companyName.trim(),
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim(),
          phoneNumber: call.phoneNumber,
          notes: notes.trim(),
          callData: call,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create lead');
      }

      toast({
        title: 'Lead Created & Call Attached',
        description: `Created "${data.companyName}" and linked this call.`,
      });
      onCreated?.(data.leadId, data.companyName);
      onClose();
    } catch (error: any) {
      toast({
        title: 'Could Not Create Lead',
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
            <UserPlus className="h-5 w-5 text-[#095c7b]" />
            Create Lead from Call
          </DialogTitle>
          <DialogDescription>
            Create a new Lead for <span className="font-mono font-medium">{call.phoneNumber}</span> and attach this call&apos;s recording and transcript.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="create-lead-company">Business / Lead Name *</Label>
            <Input
              id="create-lead-company"
              placeholder="e.g. Acme Logistics Pty Ltd"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="create-lead-contact">Contact Name</Label>
              <Input
                id="create-lead-contact"
                placeholder="e.g. Sarah Chen"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="create-lead-email">Contact Email</Label>
              <Input
                id="create-lead-email"
                type="email"
                placeholder="sarah@example.com.au"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-lead-notes">Call Notes</Label>
            <Textarea
              id="create-lead-notes"
              rows={3}
              placeholder="Notes from the call..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="bg-[#095c7b] hover:bg-[#074861] text-white gap-1.5">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Create Lead &amp; Attach Call
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
