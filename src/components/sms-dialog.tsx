'use client';

import { useState, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { Loader2, Send, AlertTriangle } from 'lucide-react';

import { replaceTemplatePlaceholders } from '@/lib/template-replacer';

interface SmsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  phoneNumber: string;
  recipientName?: string;
  lead?: any;
  leadId?: string;
}

export function SmsDialog({ isOpen, onClose, phoneNumber, recipientName, lead, leadId }: SmsDialogProps) {
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const isSubmittingRef = useRef(false);
  const { toast } = useToast();
  const { userProfile, user } = useAuth();

  const isUserRole = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user' || userProfile?.role === 'user';

  const handleSend = async () => {
    // Immediate synchronous check to prevent double-clicks / rapid fires
    if (isSubmittingRef.current || isSending) {
      return;
    }

    if (isUserRole) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Users with the "user" role are not allowed to send SMS.' });
      return;
    }

    if (!message.trim()) {
      toast({ variant: 'destructive', title: 'Error', description: 'Message cannot be empty.' });
      return;
    }

    isSubmittingRef.current = true;
    setIsSending(true);
    try {
      const activeLead = lead || (leadId ? { id: leadId } : undefined);
      const finalMessage = activeLead 
        ? replaceTemplatePlaceholders(message, {
            lead: activeLead,
            accountManager: {
              name: userProfile?.displayName || '',
              mobile: userProfile?.mobileNumber || userProfile?.phoneNumber || '',
              email: userProfile?.email || ''
            },
            salesRep: userProfile?.displayName || ''
          })
        : replaceTemplatePlaceholders(message, {});

      console.log(`\n%c[SMS Dialog] Outgoing SMS Dispatch:`, 'color: #095c7b; font-weight: bold; font-size: 13px;');
      console.log('Recipient Phone:', phoneNumber);
      console.log('Message Text:', finalMessage);

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/campaigns/send-custom-sms', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: phoneNumber,
          message: finalMessage,
          leadId: activeLead?.id,
          author: userProfile?.displayName || userProfile?.name || user?.email || 'System'
        })
      });

      const result = await res.json();

      console.log(`\n%c[SMS Dialog] MailPlus API Response:`, result.success ? 'color: #16a34a; font-weight: bold; font-size: 13px;' : 'color: #dc2626; font-weight: bold; font-size: 13px;');
      console.log('Status:', res.status, result);

      if (res.status === 429) {
        toast({ variant: 'destructive', title: 'Rate Limit Exceeded', description: result.message || 'Dispatch quota exceeded. Please wait before retrying.' });
      } else if (res.status === 403) {
        toast({ variant: 'destructive', title: 'Permission Denied', description: result.message || 'Your user role is not authorized to send SMS.' });
      } else if (res.status === 401) {
        toast({ variant: 'destructive', title: 'Authentication Expired', description: 'Your session has expired. Please refresh the page.' });
      } else if (result.success) {
        toast({ title: 'SMS Sent', description: 'Your message has been dispatched successfully.' });
        setMessage('');
        onClose();
      } else {
        toast({ variant: 'destructive', title: 'SMS Failed', description: result.message || 'Failed to send SMS.' });
      }
    } catch (error: any) {
      console.error('[SMS Dialog] Unexpected error sending SMS:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'An unexpected error occurred while sending SMS.' });
    } finally {
      isSubmittingRef.current = false;
      setIsSending(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send SMS</DialogTitle>
          <DialogDescription>
            Compose a message to {recipientName ? `${recipientName} (${phoneNumber})` : phoneNumber}.
          </DialogDescription>
        </DialogHeader>
        {isUserRole && (
          <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-md text-amber-800 text-xs font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>Users with the 'user' role are not permitted to send SMS messages.</span>
          </div>
        )}
        <div className="space-y-4 py-4">
          <Textarea
            placeholder="Enter your SMS text..."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="min-h-[100px] resize-none"
            disabled={isUserRole || isSending}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose} disabled={isSending}>
            Cancel
          </Button>
          <Button 
            type="button"
            onClick={handleSend} 
            disabled={isSending || !message.trim() || isUserRole} 
            className="gap-2"
          >
            {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {isSending ? 'Sending...' : 'Send Message'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
