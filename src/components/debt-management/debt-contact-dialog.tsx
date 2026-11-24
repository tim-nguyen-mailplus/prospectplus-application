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
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import type { DebtContact } from '@/lib/debt-management-types';
import { sendContactToNetSuite } from '@/services/netsuite';
import { Loader2, UserPlus, Pencil } from 'lucide-react';

export interface DebtContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  companyName: string;
  initialContact?: DebtContact | null;
  promptSubtitle?: string;
  currentUser?: { name?: string; email?: string; uid?: string };
  onSaved: (contacts: DebtContact[], contactsLastVerifiedAt: string) => void;
}

export function DebtContactDialog({
  open,
  onOpenChange,
  companyId,
  companyName,
  initialContact,
  promptSubtitle,
  currentUser,
  onSaved,
}: DebtContactDialogProps) {
  const { toast } = useToast();
  const isEditing = Boolean(initialContact?.id);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [mobile, setMobile] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [isAccountsPayable, setIsAccountsPayable] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialContact) {
      const parts = (initialContact.name || '').trim().split(/\s+/);
      setFirstName(initialContact.firstName || parts[0] || '');
      setLastName(initialContact.lastName || parts.slice(1).join(' ') || '');
      setTitle(initialContact.title || '');
      setEmail(initialContact.email || '');
      setPhone(initialContact.phone || '');
      setMobile(initialContact.mobile || '');
      setIsPrimary(Boolean(initialContact.isPrimary));
      setIsAccountsPayable(Boolean(initialContact.isAccountsPayable));
    } else {
      setFirstName('');
      setLastName('');
      setTitle('Accounts Payable');
      setEmail('');
      setPhone('');
      setMobile('');
      setIsPrimary(false);
      setIsAccountsPayable(true);
    }
  }, [open, initialContact]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    if (!cleanFirst) {
      toast({
        title: 'First name required',
        description: 'Please enter at least a first name for the contact.',
        variant: 'destructive',
      });
      return;
    }

    if (!phone.trim() && !mobile.trim() && !email.trim()) {
      toast({
        title: 'Contact method required',
        description: 'Please enter a phone number, mobile, or email address.',
        variant: 'destructive',
      });
      return;
    }

    setIsSaving(true);
    try {
      const fullName = `${cleanFirst} ${cleanLast}`.trim();
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Debt Specialist',
          'x-user-email': currentUser?.email || '',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'upsert_debt_contact',
          companyId,
          contact: {
            id: initialContact?.id,
            firstName: cleanFirst,
            lastName: cleanLast,
            name: fullName,
            title: title.trim(),
            email: email.trim(),
            phone: phone.trim(),
            mobile: mobile.trim(),
            isPrimary,
            isAccountsPayable,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save contact details.');
      }

      // Best-effort NetSuite sync when email is present for new or updated contacts
      if (email.trim()) {
        sendContactToNetSuite({
          leadId: companyId,
          collectionName: 'companies',
          contact: {
            ...(isEditing && initialContact?.id ? { id: initialContact.id } : {}),
            firstName: cleanFirst,
            lastName: cleanLast || '-',
            name: fullName,
            title: title.trim() || 'Accounts Payable',
            email: email.trim(),
            phone: phone.trim() || mobile.trim(),
            isPrimary,
            isAccountsPayable,
            accessToLocalMile: 'no',
            accessToShipMate: 'no',
          } as any,
        }).catch((nsErr) => {
          console.warn('[DebtContactDialog] NetSuite contact sync skipped/failed:', nsErr);
        });
      }

      toast({
        title: isEditing ? 'Contact Updated' : 'Contact Added',
        description: `${fullName} saved for ${companyName} and contacts marked verified.`,
      });

      onSaved(data.contacts || [], data.contactsLastVerifiedAt || new Date().toISOString());
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: 'Save Failed',
        description: err?.message || 'Could not save contact details.',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-white text-slate-900">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            {isEditing ? (
              <Pencil className="w-4 h-4 text-[#095c7b]" />
            ) : (
              <UserPlus className="w-4 h-4 text-[#095c7b]" />
            )}
            <span>{isEditing ? 'Update Customer Contact' : 'Add Customer Contact'}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            {promptSubtitle || `Save updated contact details for ${companyName}. Saving automatically marks contacts verified.`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="debt-contact-first" className="text-xs font-semibold text-slate-700">
                First Name *
              </Label>
              <Input
                id="debt-contact-first"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="e.g. Sarah"
                className="h-9 text-xs bg-white"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="debt-contact-last" className="text-xs font-semibold text-slate-700">
                Last Name
              </Label>
              <Input
                id="debt-contact-last"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="e.g. Connor"
                className="h-9 text-xs bg-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="debt-contact-title" className="text-xs font-semibold text-slate-700">
              Role / Title
            </Label>
            <Input
              id="debt-contact-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Accounts Payable, Finance Manager"
              className="h-9 text-xs bg-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="debt-contact-phone" className="text-xs font-semibold text-slate-700">
                Direct Phone
              </Label>
              <Input
                id="debt-contact-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="02 9000 0000"
                className="h-9 text-xs bg-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="debt-contact-mobile" className="text-xs font-semibold text-slate-700">
                Mobile
              </Label>
              <Input
                id="debt-contact-mobile"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="0400 000 000"
                className="h-9 text-xs bg-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="debt-contact-email" className="text-xs font-semibold text-slate-700">
              Email Address
            </Label>
            <Input
              id="debt-contact-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="accounts@company.com.au"
              className="h-9 text-xs bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <Checkbox
                checked={isAccountsPayable}
                onCheckedChange={(checked) => setIsAccountsPayable(Boolean(checked))}
              />
              <span>Accounts Payable Contact</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <Checkbox
                checked={isPrimary}
                onCheckedChange={(checked) => setIsPrimary(Boolean(checked))}
              />
              <span>Primary Contact</span>
            </label>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSaving}
              className="h-9 text-xs bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  Saving...
                </>
              ) : isEditing ? (
                'Save Changes'
              ) : (
                'Add & Verify Contact'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
