'use client';

import { useState, useEffect } from 'react';
import { Lead, Address } from '@/lib/types';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { logActivity } from '@/services/firebase';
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
  Send,
  Building2,
  MapPin,
  UserCog,
  UserPlus,
  MoreHorizontal,
  AlertCircle,
  Link as LinkIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { authFetch } from '@/lib/auth-fetch';

export type ProfileChangeSection =
  | 'Company Details'
  | 'Site Address'
  | 'Edit Contact Details'
  | 'Add New Contact'
  | 'Other';

interface NewContactDraft {
  name: string;
  title: string;
  email: string;
  phone: string;
  isPrimary: boolean;
  isAccountsPayable: boolean;
}

const EMPTY_NEW_CONTACT: NewContactDraft = {
  name: '',
  title: '',
  email: '',
  phone: '',
  isPrimary: false,
  isAccountsPayable: false,
};

interface RequestCompanyProfileChangeDialogProps {
  company: Lead | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  initialSection?: ProfileChangeSection;
  onRequestSubmitted?: (noteText: string) => void;
}

const formatAddressString = (address?: Address) => {
  if (!address) return 'N/A';
  const parts: string[] = [];
  if (address.address1 && address.address1 !== 'undefined') parts.push(address.address1);
  if (address.street) parts.push(address.street);
  if (address.city) parts.push(address.city);
  if (address.state) parts.push(address.state);
  if (address.zip) parts.push(address.zip);
  if (address.country) parts.push(address.country);
  return parts.filter(Boolean).join(', ') || 'N/A';
};

export function RequestCompanyProfileChangeDialog({
  company,
  isOpen,
  onOpenChange,
  initialSection,
  onRequestSubmitted,
}: RequestCompanyProfileChangeDialogProps) {
  const { userProfile } = useAuth();
  const { toast } = useToast();

  const [selectedSections, setSelectedSections] = useState<ProfileChangeSection[]>(
    initialSection ? [initialSection] : ['Company Details']
  );
  const [companyDetailsChanges, setCompanyDetailsChanges] = useState('');
  const [requestedSiteAddress, setRequestedSiteAddress] = useState('');
  const [editContactChanges, setEditContactChanges] = useState('');
  const [newContact, setNewContact] = useState<NewContactDraft>(EMPTY_NEW_CONTACT);
  const [otherDetails, setOtherDetails] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedSections(initialSection ? [initialSection] : ['Company Details']);
      setCompanyDetailsChanges('');
      setRequestedSiteAddress('');
      setEditContactChanges('');
      setNewContact(EMPTY_NEW_CONTACT);
      setOtherDetails('');
      setFormError(null);
    }
  }, [isOpen, initialSection]);

  if (!company) return null;

  const requesterName =
    userProfile?.displayName ||
    [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ') ||
    userProfile?.email ||
    'Franchisee';
  const requesterEmail = userProfile?.email || '';
  const currentAddressStr = formatAddressString(company.address);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://prospect.mailplus.com.au';
  const companyUrl = `${origin}/companies/${company.id}`;

  const contactsSummary = (company.contacts || [])
    .filter((c) => c?.name || c?.email || c?.phone)
    .slice(0, 4)
    .map((c) => [c.name, c.title, c.email, c.phone].filter(Boolean).join(' · '))
    .join('; ');

  const toggleSection = (section: ProfileChangeSection) => {
    setFormError(null);
    setSelectedSections((prev) =>
      prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section]
    );
  };

  const handleSendRequest = async () => {
    setFormError(null);

    if (selectedSections.length === 0) {
      setFormError('Please select at least one area to update.');
      return;
    }
    if (selectedSections.includes('Company Details') && !companyDetailsChanges.trim()) {
      setFormError('Please enter the Company Details that need to be updated.');
      return;
    }
    if (selectedSections.includes('Site Address') && !requestedSiteAddress.trim()) {
      setFormError('Please enter the requested new Site Address.');
      return;
    }
    if (selectedSections.includes('Edit Contact Details') && !editContactChanges.trim()) {
      setFormError('Please describe the existing contact details that need to be updated.');
      return;
    }
    if (
      selectedSections.includes('Add New Contact') &&
      (!newContact.name.trim() || (!newContact.email.trim() && !newContact.phone.trim()))
    ) {
      setFormError('Please enter the new contact’s name and at least an email or phone number.');
      return;
    }
    if (selectedSections.includes('Other') && !otherDetails.trim()) {
      setFormError('Please enter details for the Other / Additional updates.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authFetch('/api/notifications/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'franchisee_company_profile_change_request',
          payload: {
            companyId: company.id,
            companyName: company.companyName || 'Company',
            prospectPlusId: company.prospectPlusId || '',
            entityId: company.entityId || '',
            franchiseeName: company.franchisee || userProfile?.franchisee || '',
            currentAddress: currentAddressStr,
            sections: selectedSections,
            companyDetailsChanges: selectedSections.includes('Company Details')
              ? companyDetailsChanges.trim()
              : undefined,
            requestedSiteAddress: selectedSections.includes('Site Address')
              ? requestedSiteAddress.trim()
              : undefined,
            editContactChanges: selectedSections.includes('Edit Contact Details')
              ? editContactChanges.trim()
              : undefined,
            newContact: selectedSections.includes('Add New Contact')
              ? {
                  name: newContact.name.trim(),
                  title: newContact.title.trim(),
                  email: newContact.email.trim(),
                  phone: newContact.phone.trim(),
                  isPrimary: newContact.isPrimary,
                  isAccountsPayable: newContact.isAccountsPayable,
                }
              : undefined,
            changeDetails: otherDetails.trim(),
            requesterName,
            requesterEmail,
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.message || 'Failed to send company profile update request.');
      }

      const summaryParts: string[] = [];
      if (selectedSections.includes('Company Details') && companyDetailsChanges.trim()) {
        summaryParts.push(`Company Details: ${companyDetailsChanges.trim()}`);
      }
      if (selectedSections.includes('Site Address') && requestedSiteAddress.trim()) {
        summaryParts.push(`Site Address: "${currentAddressStr}" -> "${requestedSiteAddress.trim()}"`);
      }
      if (selectedSections.includes('Edit Contact Details') && editContactChanges.trim()) {
        summaryParts.push(`Edit Contact: ${editContactChanges.trim()}`);
      }
      if (selectedSections.includes('Add New Contact') && newContact.name.trim()) {
        summaryParts.push(
          `Add Contact: ${[newContact.name.trim(), newContact.title.trim(), newContact.email.trim(), newContact.phone.trim()]
            .filter(Boolean)
            .join(' · ')}`
        );
      }
      if (otherDetails.trim()) {
        summaryParts.push(`Notes: ${otherDetails.trim()}`);
      }

      const noteText = `Company profile update request emailed to mailplusit@mailplus.com.au (CC: ${
        requesterEmail || 'N/A'
      }) by ${requesterName} [${selectedSections.join(', ')}]: ${summaryParts.join(' | ')}`;

      await logActivity(
        company.id,
        {
          type: 'Update',
          notes: noteText,
          author: requesterName,
        },
        'companies'
      );

      onRequestSubmitted?.(noteText);

      toast({
        title: 'Update Request Sent to IT',
        description: requesterEmail
          ? `Your request has been emailed to mailplusit@mailplus.com.au and CC'd to ${requesterEmail}.`
          : 'Your request has been emailed to mailplusit@mailplus.com.au.',
      });

      onOpenChange(false);
    } catch (error: any) {
      console.error('Failed to send company profile update request:', error);
      setFormError(error?.message || 'Could not submit company profile update request.');
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error?.message || 'Could not submit company profile update request.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#095c7b]">
            <Mail className="h-5 w-5" />
            Request Company Profile Update
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Select the sections you need updated for <strong>{company.companyName}</strong>. Your
            request will be emailed to{' '}
            <code className="text-[#095c7b] font-semibold">mailplusit@mailplus.com.au</code>
            {requesterEmail ? (
              <>
                {' '}
                and CC&apos;d to <strong>{requesterEmail}</strong>.
              </>
            ) : (
              '.'
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1 text-sm">
          {/* Company & Link Summary */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center gap-2 text-xs text-slate-600">
            <LinkIcon className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
            <div className="truncate flex-1">
              <span className="font-semibold text-slate-700">Company Link: </span>
              <span className="font-mono text-[11px] text-[#095c7b]">{companyUrl}</span>
            </div>
          </div>

          {/* Section Selector Cards */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-600">
              What needs to be updated? (Select one or more)
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  { id: 'Company Details', icon: Building2, desc: 'Name, ABN, website, phone, email' },
                  { id: 'Site Address', icon: MapPin, desc: 'Street, suburb, state, postcode' },
                  { id: 'Edit Contact Details', icon: UserCog, desc: 'Update or remove existing contact' },
                  { id: 'Add New Contact', icon: UserPlus, desc: 'Add a new contact person' },
                  { id: 'Other', icon: MoreHorizontal, desc: 'Postal address, services, notes' },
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
                        : 'border-slate-200 bg-white hover:bg-slate-50',
                      item.id === 'Other' && 'sm:col-span-2'
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleSection(item.id)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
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

          {/* Company Details Section */}
          {selectedSections.includes('Company Details') && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <Label
                htmlFor="company-details-changes"
                className="text-xs font-bold text-slate-800 flex items-center gap-1.5"
              >
                <Building2 className="h-3.5 w-3.5 text-[#095c7b]" />
                Company Details Changes <span className="text-rose-500">*</span>
              </Label>
              <div className="text-[11px] text-slate-600 bg-white rounded-md border border-slate-200 px-2.5 py-1.5 space-y-0.5">
                <div>
                  <strong>Current:</strong> {company.companyName || 'N/A'}
                  {company.abn ? ` · ABN: ${company.abn}` : ''}
                </div>
                {(company.customerPhone || company.customerServiceEmail || company.customerEmail) && (
                  <div className="truncate text-slate-500">
                    {[
                      company.customerPhone && `Service Ph: ${company.customerPhone}`,
                      company.customerServiceEmail && `Service Email: ${company.customerServiceEmail}`,
                      company.customerEmail && `Accounts Email: ${company.customerEmail}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>
              <Textarea
                id="company-details-changes"
                placeholder="Specify the company details to update (e.g., Company Name, ABN, Website, Service/Accounts Phone or Email)..."
                value={companyDetailsChanges}
                onChange={(e) => {
                  setCompanyDetailsChanges(e.target.value);
                  setFormError(null);
                }}
                rows={3}
                className="bg-white text-sm"
              />
            </div>
          )}

          {/* Site Address Section */}
          {selectedSections.includes('Site Address') && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 space-y-2">
              <Label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-[#095c7b]" />
                Site Address Change
              </Label>
              <div className="text-[11px] text-slate-700 bg-white px-2.5 py-1.5 rounded-md border border-slate-200">
                <strong>Current Site Address:</strong> {currentAddressStr}
              </div>
              <div className="space-y-1">
                <Label htmlFor="req-company-site-address" className="text-xs font-semibold text-slate-800">
                  Requested New Site Address <span className="text-rose-500">*</span>
                </Label>
                <Input
                  id="req-company-site-address"
                  placeholder="Enter full new street address, suburb, state, postcode..."
                  value={requestedSiteAddress}
                  onChange={(e) => {
                    setRequestedSiteAddress(e.target.value);
                    setFormError(null);
                  }}
                  className="bg-white text-sm"
                />
              </div>
            </div>
          )}

          {/* Edit Contact Details Section */}
          {selectedSections.includes('Edit Contact Details') && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <Label
                htmlFor="edit-company-contact-changes"
                className="text-xs font-bold text-slate-800 flex items-center gap-1.5"
              >
                <UserCog className="h-3.5 w-3.5 text-[#095c7b]" />
                Edit Existing Contact Details <span className="text-rose-500">*</span>
              </Label>
              {contactsSummary && (
                <div className="text-[11px] text-slate-600 bg-white rounded-md border border-slate-200 px-2.5 py-1.5 truncate">
                  <strong>Current Contacts:</strong> {contactsSummary}
                </div>
              )}
              <Textarea
                id="edit-company-contact-changes"
                placeholder="Specify which contact(s) to update or remove, and their new name, title, email, or phone..."
                value={editContactChanges}
                onChange={(e) => {
                  setEditContactChanges(e.target.value);
                  setFormError(null);
                }}
                rows={3}
                className="bg-white text-sm"
              />
            </div>
          )}

          {/* Add New Contact Section */}
          {selectedSections.includes('Add New Contact') && (
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-3 space-y-3">
              <Label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5 text-[#095c7b]" />
                New Contact Details
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="new-contact-name" className="text-xs font-medium text-slate-700">
                    Full Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="new-contact-name"
                    placeholder="e.g., Jane Smith"
                    value={newContact.name}
                    onChange={(e) => {
                      setNewContact((p) => ({ ...p, name: e.target.value }));
                      setFormError(null);
                    }}
                    className="bg-white text-sm h-8"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="new-contact-title" className="text-xs font-medium text-slate-700">
                    Role / Title
                  </Label>
                  <Input
                    id="new-contact-title"
                    placeholder="e.g., Operations Manager"
                    value={newContact.title}
                    onChange={(e) => setNewContact((p) => ({ ...p, title: e.target.value }))}
                    className="bg-white text-sm h-8"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="new-contact-email" className="text-xs font-medium text-slate-700">
                    Email Address
                  </Label>
                  <Input
                    id="new-contact-email"
                    type="email"
                    placeholder="jane@company.com.au"
                    value={newContact.email}
                    onChange={(e) => {
                      setNewContact((p) => ({ ...p, email: e.target.value }));
                      setFormError(null);
                    }}
                    className="bg-white text-sm h-8"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="new-contact-phone" className="text-xs font-medium text-slate-700">
                    Phone Number
                  </Label>
                  <Input
                    id="new-contact-phone"
                    type="tel"
                    placeholder="0400 000 000"
                    value={newContact.phone}
                    onChange={(e) => {
                      setNewContact((p) => ({ ...p, phone: e.target.value }));
                      setFormError(null);
                    }}
                    className="bg-white text-sm h-8"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <Checkbox
                    checked={newContact.isPrimary}
                    onCheckedChange={(checked) =>
                      setNewContact((p) => ({ ...p, isPrimary: Boolean(checked) }))
                    }
                  />
                  <span>Primary Contact</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <Checkbox
                    checked={newContact.isAccountsPayable}
                    onCheckedChange={(checked) =>
                      setNewContact((p) => ({ ...p, isAccountsPayable: Boolean(checked) }))
                    }
                  />
                  <span>Accounts Payable</span>
                </label>
              </div>
            </div>
          )}

          {/* Other / Additional Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="profile-change-details" className="text-xs font-semibold text-slate-700">
              {selectedSections.includes('Other') ? (
                <>
                  Other / Additional Details <span className="text-rose-500">*</span>
                </>
              ) : (
                'Additional Notes / Context (Optional)'
              )}
            </Label>
            <Textarea
              id="profile-change-details"
              placeholder={
                selectedSections.includes('Other')
                  ? 'Describe any postal address, service, pricing, run schedule, or other updates needed...'
                  : 'Any additional context or instructions for the IT team...'
              }
              rows={selectedSections.includes('Other') ? 4 : 2}
              value={otherDetails}
              onChange={(e) => {
                setOtherDetails(e.target.value);
                setFormError(null);
              }}
              className="text-sm resize-y bg-white"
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
            onClick={handleSendRequest}
            disabled={isSubmitting}
            className="bg-[#095c7b] hover:bg-[#053647] text-white"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Send className="mr-2 h-4 w-4" />
                Send Update Request
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
