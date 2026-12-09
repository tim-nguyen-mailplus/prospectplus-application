'use client';

import { useState, useEffect } from 'react';
import { Lead } from '@/lib/types';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { createNotification, logActivity, getAllUsers } from '@/services/firebase';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Loader2,
  Mail,
  MapPin,
  Trash2,
  MessageSquare,
  Link as LinkIcon,
  Send,
  Building2,
  Users,
  ClipboardEdit,
  AlertCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { authFetch } from '@/lib/auth-fetch';

export type AleynaRequestType = 'general' | 'edit_lead' | 'edit_site' | 'delete_lead';
export type LeadEditSection = 'Lead Details' | 'Site Address' | 'Contacts';

interface EmailAleynaDialogProps {
  lead: Lead | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  initialRequestType?: AleynaRequestType;
  initialEditSections?: LeadEditSection[];
  currentAddress?: string;
  isCompanyProfile?: boolean;
  onRequestSubmitted?: (noteText: string) => void;
}

export function EmailAleynaDialog({
  lead,
  isOpen,
  onOpenChange,
  initialRequestType = 'general',
  initialEditSections,
  currentAddress = '',
  isCompanyProfile = false,
  onRequestSubmitted,
}: EmailAleynaDialogProps) {
  const { userProfile } = useAuth();
  const { toast } = useToast();

  const [requestType, setRequestType] = useState<AleynaRequestType>(initialRequestType);
  const [selectedSections, setSelectedSections] = useState<LeadEditSection[]>(
    initialEditSections || ['Lead Details']
  );
  const [leadDetailsChanges, setLeadDetailsChanges] = useState('');
  const [requestedAddress, setRequestedAddress] = useState('');
  const [contactChanges, setContactChanges] = useState('');
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRequestType(initialRequestType);
      setSelectedSections(
        initialEditSections && initialEditSections.length > 0
          ? initialEditSections
          : initialRequestType === 'edit_site'
          ? ['Site Address']
          : ['Lead Details']
      );
      setFormError(null);
    }
  }, [isOpen, initialRequestType, initialEditSections]);

  if (!lead) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://mailplus-crm.web.app';
  const leadPath = isCompanyProfile ? `/companies/${lead.id}` : `/leads/${lead.id}`;
  const leadUrl = `${origin}${leadPath}`;
  const requesterEmail = userProfile?.email || '';

  const toggleSection = (section: LeadEditSection) => {
    setFormError(null);
    setSelectedSections((prev) =>
      prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section]
    );
  };

  const handleSend = async () => {
    setFormError(null);

    if (requestType === 'edit_site' && !requestedAddress.trim()) {
      setFormError('Please enter the requested new site address.');
      return;
    }

    if (requestType === 'edit_lead') {
      if (selectedSections.length === 0) {
        setFormError('Please select at least one area to update (Lead Details, Site Address, or Contacts).');
        return;
      }
      if (selectedSections.includes('Lead Details') && !leadDetailsChanges.trim() && !message.trim()) {
        setFormError('Please describe the Lead Details that need to be updated.');
        return;
      }
      if (selectedSections.includes('Site Address') && !requestedAddress.trim()) {
        setFormError('Please enter the requested new Site Address.');
        return;
      }
      if (selectedSections.includes('Contacts') && !contactChanges.trim() && !message.trim()) {
        setFormError('Please describe the Contact changes needed.');
        return;
      }
    }

    if ((requestType === 'general' || requestType === 'delete_lead') && !message.trim()) {
      setFormError(
        requestType === 'delete_lead'
          ? 'Please provide a reason why this lead needs to be deleted.'
          : 'Please enter your message to Aleyna.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const requesterName =
        userProfile?.displayName ||
        [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
        userProfile?.email ||
        'User';

      const emailRes = await authFetch('/api/notifications/email', {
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
            editSections: requestType === 'edit_lead' ? selectedSections : undefined,
            leadDetailsChanges:
              requestType === 'edit_lead' && selectedSections.includes('Lead Details')
                ? leadDetailsChanges.trim()
                : undefined,
            contactChanges:
              requestType === 'edit_lead' && selectedSections.includes('Contacts')
                ? contactChanges.trim()
                : undefined,
            message: message.trim(),
            requesterName,
            requesterEmail,
            franchiseeName: lead.franchisee || userProfile?.franchisee || '',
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
          : requestType === 'edit_lead'
          ? `Lead Edit Request (${selectedSections.join(', ')})`
          : requestType === 'edit_site'
          ? 'Site Address Edit Request'
          : 'Email to Aleyna';

      const noteParts: string[] = [];
      if (requestType === 'edit_lead') {
        if (selectedSections.includes('Lead Details') && leadDetailsChanges.trim()) {
          noteParts.push(`Lead Details: ${leadDetailsChanges.trim()}`);
        }
        if (selectedSections.includes('Site Address') && requestedAddress.trim()) {
          noteParts.push(`Site Address: "${currentAddress || 'None'}" -> "${requestedAddress.trim()}"`);
        }
        if (selectedSections.includes('Contacts') && contactChanges.trim()) {
          noteParts.push(`Contacts: ${contactChanges.trim()}`);
        }
        if (message.trim()) {
          noteParts.push(`Notes: ${message.trim()}`);
        }
      } else if (requestType === 'edit_site') {
        noteParts.push(`Current Address: "${currentAddress || 'None'}" -> Requested New Address: "${requestedAddress.trim()}"`);
        if (message.trim()) noteParts.push(`Notes: ${message.trim()}`);
      } else {
        noteParts.push(message.trim());
      }

      const noteSummary = `[${requestTitle} sent to Aleyna] ${noteParts.join(' | ')}`;

      await logActivity(
        lead.id,
        {
          type: 'Update',
          notes: noteSummary,
          author: requesterName,
        },
        isCompanyProfile ? 'companies' : 'leads'
      );

      // Notify Aleyna in-app if user record exists
      try {
        const allUsers = await getAllUsers();
        const aleynaUser = allUsers.find(
          (u) => (u.email || '').toLowerCase().trim() === 'aleyna.harnett@mailplus.com.au'
        );
        if (aleynaUser?.uid) {
          await createNotification(aleynaUser.uid, {
            title: `${requestTitle}: ${lead.companyName}`,
            message: noteParts.join(' | ').slice(0, 280),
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
        title: 'Request Emailed to Aleyna',
        description: requesterEmail
          ? `Your ${requestTitle.toLowerCase()} for ${lead.companyName} has been sent to Aleyna and CC'd to ${requesterEmail}.`
          : `Your ${requestTitle.toLowerCase()} for ${lead.companyName} has been sent to Aleyna.`,
      });

      onRequestSubmitted?.(noteSummary);
      setLeadDetailsChanges('');
      setRequestedAddress('');
      setContactChanges('');
      setMessage('');
      setFormError(null);
      onOpenChange(false);
    } catch (error: any) {
      console.error('Error sending email to Aleyna:', error);
      setFormError(error?.message || 'Could not send the email to Aleyna. Please try again.');
      toast({
        variant: 'destructive',
        title: 'Error Sending Email',
        description: error?.message || 'Could not send the email to Aleyna. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const contactsSummary = (lead.contacts || [])
    .filter((c) => c?.name || c?.email || c?.phone)
    .slice(0, 3)
    .map((c) => [c.name, c.email, c.phone].filter(Boolean).join(' · '))
    .join('; ');

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[580px] max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <Mail className="h-5 w-5 text-[#095c7b]" />
            Email Aleyna — Lead Support &amp; Edit Requests
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Send a request directly to <strong>Aleyna Harnett</strong> regarding{' '}
            <strong className="text-slate-900">{lead.companyName}</strong>.
            {requesterEmail ? (
              <>
                {' '}
                A copy will be CC&apos;d to <strong>{requesterEmail}</strong>.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Request Category Selector */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Request Type
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Button
                type="button"
                variant={requestType === 'edit_lead' ? 'default' : 'outline'}
                size="sm"
                className={cn(
                  'h-9 text-xs px-2.5',
                  requestType === 'edit_lead'
                    ? 'bg-[#095c7b] hover:bg-[#084c66] text-white font-semibold'
                    : 'bg-white text-slate-700 font-medium'
                )}
                onClick={() => {
                  setRequestType('edit_lead');
                  setFormError(null);
                }}
              >
                <ClipboardEdit className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                Edit Lead
              </Button>
              <Button
                type="button"
                variant={requestType === 'edit_site' ? 'default' : 'outline'}
                size="sm"
                className={cn(
                  'h-9 text-xs px-2.5',
                  requestType === 'edit_site'
                    ? 'bg-[#095c7b] hover:bg-[#084c66] text-white font-semibold'
                    : 'bg-white text-slate-700 font-medium'
                )}
                onClick={() => {
                  setRequestType('edit_site');
                  setFormError(null);
                }}
              >
                <MapPin className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                Site Address
              </Button>
              <Button
                type="button"
                variant={requestType === 'general' ? 'default' : 'outline'}
                size="sm"
                className={cn(
                  'h-9 text-xs px-2.5',
                  requestType === 'general'
                    ? 'bg-[#095c7b] hover:bg-[#084c66] text-white font-semibold'
                    : 'bg-white text-slate-700 font-medium'
                )}
                onClick={() => {
                  setRequestType('general');
                  setFormError(null);
                }}
              >
                <MessageSquare className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                General
              </Button>
              <Button
                type="button"
                variant={requestType === 'delete_lead' ? 'default' : 'outline'}
                size="sm"
                className={cn(
                  'h-9 text-xs px-2.5',
                  requestType === 'delete_lead'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white font-semibold'
                    : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50 font-medium'
                )}
                onClick={() => {
                  setRequestType('delete_lead');
                  setFormError(null);
                }}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                Delete Lead
              </Button>
            </div>
          </div>

          {/* Lead Link Preview */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center gap-2 text-xs text-slate-600">
            <LinkIcon className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
            <div className="truncate flex-1">
              <span className="font-semibold text-slate-700">Included Lead Link: </span>
              <span className="font-mono text-[11px] text-[#095c7b]">{leadUrl}</span>
            </div>
          </div>

          {/* Structured Multi-Section Edit Workflow */}
          {requestType === 'edit_lead' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  What needs to be updated? (Select one or more)
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'Lead Details', icon: Building2, desc: 'Name, ABN, phone, email' },
                      { id: 'Site Address', icon: MapPin, desc: 'Street, suburb, postcode' },
                      { id: 'Contacts', icon: Users, desc: 'Add, update or remove' },
                    ] as const
                  ).map((item) => {
                    const checked = selectedSections.includes(item.id);
                    const Icon = item.icon;
                    return (
                      <label
                        key={item.id}
                        className={cn(
                          'flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-all',
                          checked
                            ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-2xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleSection(item.id)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-xs font-semibold text-slate-900">
                            <Icon className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                            <span>{item.id}</span>
                          </div>
                          <span className="text-[11px] text-slate-500 block leading-tight mt-0.5">
                            {item.desc}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {selectedSections.includes('Lead Details') && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="edit-lead-details-input" className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-[#095c7b]" />
                      Lead Details Changes <span className="text-destructive">*</span>
                    </Label>
                  </div>
                  <div className="text-[11px] text-slate-600 bg-white rounded-md border border-slate-200 px-2.5 py-1.5 space-y-0.5">
                    <div>
                      <strong>Current:</strong> {lead.companyName || 'N/A'}
                      {lead.abn ? ` · ABN: ${lead.abn}` : ''}
                    </div>
                    {(lead.customerPhone || lead.customerServiceEmail || lead.websiteUrl) && (
                      <div className="truncate text-slate-500">
                        {[lead.customerPhone, lead.customerServiceEmail, lead.websiteUrl].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  <Textarea
                    id="edit-lead-details-input"
                    placeholder="Specify which lead details need updating (e.g., Company Name, ABN, Website, Service/Accounts Phone or Email)..."
                    value={leadDetailsChanges}
                    onChange={(e) => {
                      setLeadDetailsChanges(e.target.value);
                      setFormError(null);
                    }}
                    rows={3}
                    className="bg-white text-sm"
                  />
                </div>
              )}

              {selectedSections.includes('Site Address') && (
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 space-y-2">
                  <Label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#095c7b]" />
                    Site Address Change
                  </Label>
                  <div className="text-[11px] text-slate-700 bg-white px-2.5 py-1.5 rounded-md border border-slate-200">
                    <strong>Current Address:</strong> {currentAddress || 'No site address configured'}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="edit-lead-site-address" className="text-xs font-semibold text-slate-800">
                      Requested New Site Address <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="edit-lead-site-address"
                      placeholder="Enter full new street address, suburb, state, postcode..."
                      value={requestedAddress}
                      onChange={(e) => {
                        setRequestedAddress(e.target.value);
                        setFormError(null);
                      }}
                      className="bg-white text-sm"
                    />
                  </div>
                </div>
              )}

              {selectedSections.includes('Contacts') && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <Label htmlFor="edit-lead-contacts-input" className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[#095c7b]" />
                    Contact Changes <span className="text-destructive">*</span>
                  </Label>
                  {contactsSummary && (
                    <div className="text-[11px] text-slate-600 bg-white rounded-md border border-slate-200 px-2.5 py-1.5 truncate">
                      <strong>Current Contacts:</strong> {contactsSummary}
                    </div>
                  )}
                  <Textarea
                    id="edit-lead-contacts-input"
                    placeholder="Enter contact(s) to add, update, or remove (Name, Role/Title, Email, Phone, Primary/Accounts flag)..."
                    value={contactChanges}
                    onChange={(e) => {
                      setContactChanges(e.target.value);
                      setFormError(null);
                    }}
                    rows={3}
                    className="bg-white text-sm"
                  />
                </div>
              )}
            </div>
          )}

          {/* Conditional Fields for Quick Edit Site Address */}
          {requestType === 'edit_site' && (
            <div className="space-y-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3">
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
                  onChange={(e) => {
                    setRequestedAddress(e.target.value);
                    setFormError(null);
                  }}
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
              ) : requestType === 'edit_site' || requestType === 'edit_lead' ? (
                'Additional Notes / Context (Optional)'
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
                  : requestType === 'edit_site' || requestType === 'edit_lead'
                  ? 'Any additional context or reason for this update...'
                  : 'Write your message or question for Aleyna regarding this lead...'
              }
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setFormError(null);
              }}
              rows={requestType === 'edit_lead' ? 2 : 4}
              className="bg-white text-sm"
            />
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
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
              : requestType === 'edit_lead'
              ? 'Send Edit Request to Aleyna'
              : requestType === 'edit_site'
              ? 'Send Address Edit Request to Aleyna'
              : 'Send Email to Aleyna'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
