'use client';

import * as React from 'react';
import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FranchiseeSelect } from '@/components/ui/franchisee-select';
import { Loader } from '@/components/ui/loader';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { getAllFranchisees } from '@/services/firebase';
import type { Franchisee } from '@/lib/types';
import { Building2, CheckCircle2, Info } from 'lucide-react';

export interface CreatedParentCompanyResult {
  companyId: string;
  leadId: string;
  netsuiteSignUpSynced: boolean;
  warnings: string[];
  company: Record<string, any>;
}

interface CreateParentCompanyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (result: CreatedParentCompanyResult) => void;
}

const DEFAULT_FRANCHISEE_ID = '435';
const DEFAULT_FRANCHISEE_NAME = 'MailPlus Pty Ltd';

export function CreateParentCompanyDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateParentCompanyDialogProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [companyName, setCompanyName] = useState('');
  const [abn, setAbn] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerServiceEmail, setCustomerServiceEmail] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [industryCategory, setIndustryCategory] = useState('');

  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [zip, setZip] = useState('');

  const [contactFirstName, setContactFirstName] = useState('');
  const [contactLastName, setContactLastName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactTitle, setContactTitle] = useState('');

  const [franchiseeId, setFranchiseeId] = useState(DEFAULT_FRANCHISEE_ID);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    getAllFranchisees()
      .then((list) => {
        if (active) setFranchisees(list || []);
      })
      .catch((err) => {
        console.warn('Failed to load franchisees for parent company dialog:', err);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const resetForm = () => {
    setCompanyName('');
    setAbn('');
    setCustomerPhone('');
    setCustomerServiceEmail('');
    setWebsiteUrl('');
    setIndustryCategory('');
    setStreet('');
    setCity('');
    setState('');
    setZip('');
    setContactFirstName('');
    setContactLastName('');
    setContactEmail('');
    setContactPhone('');
    setContactTitle('');
    setFranchiseeId(DEFAULT_FRANCHISEE_ID);
    setNotes('');
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !submitting) {
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!companyName.trim()) {
      toast({
        variant: 'destructive',
        title: 'Company Name Required',
        description: 'Please enter the parent company name.',
      });
      return;
    }

    if (!user) {
      toast({
        variant: 'destructive',
        title: 'Authentication Required',
        description: 'Please sign in again before creating a parent company.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const token = await user.getIdToken();
      const matchedFranchisee = franchisees.find(
        (f) => String(f.internalId || f.id) === String(franchiseeId)
      );
      const resolvedFranchiseeName =
        franchiseeId === DEFAULT_FRANCHISEE_ID
          ? DEFAULT_FRANCHISEE_NAME
          : matchedFranchisee?.name || DEFAULT_FRANCHISEE_NAME;

      const res = await fetch('/api/companies/create-parent-shell', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyName: companyName.trim(),
          abn: abn.trim(),
          customerPhone: customerPhone.trim(),
          customerServiceEmail: customerServiceEmail.trim(),
          websiteUrl: websiteUrl.trim(),
          industryCategory: industryCategory.trim(),
          address: {
            street: street.trim(),
            city: city.trim(),
            state: state.trim(),
            zip: zip.trim(),
            country: 'Australia',
          },
          contact: {
            firstName: contactFirstName.trim(),
            lastName: contactLastName.trim(),
            email: contactEmail.trim(),
            phone: contactPhone.trim(),
            title: contactTitle.trim(),
          },
          franchiseeInternalId: franchiseeId || DEFAULT_FRANCHISEE_ID,
          franchiseeName: resolvedFranchiseeName,
          notes: notes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || data.message || 'Failed to create parent shell company.');
      }

      const warnings: string[] = Array.isArray(data.warnings) ? data.warnings : [];
      toast({
        title: 'Parent Shell Company Created',
        description:
          warnings.length > 0
            ? `${companyName.trim()} (ID: ${data.companyId}) created as Signed, with NetSuite warning: ${warnings[0]}`
            : `${companyName.trim()} (ID: ${data.companyId}) synced to NetSuite and set directly to Signed status.`,
        variant: warnings.length > 0 ? 'default' : 'default',
      });

      onCreated?.(data as CreatedParentCompanyResult);
      resetForm();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Creation Failed',
        description: err?.message || 'Could not create parent shell company.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#1A3D33]">
            <Building2 className="h-5 w-5 text-emerald-700" />
            Create Parent Shell Company
          </DialogTitle>
          <DialogDescription>
            Create a parent corporate account without needing any services. It will sync to NetSuite and go directly into Signed status.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
          <div>
            <strong>Direct Signed Shell Account:</strong> No service setup is required. A NetSuite customer record is created and immediately transitioned to{' '}
            <span className="font-semibold">CUSTOMER - Signed</span> so child sites can be linked underneath it.
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Company Details
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="parent-company-name">
                  Company Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="parent-company-name"
                  placeholder="e.g. Acme Holdings Pty Ltd"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-abn">ABN</Label>
                <Input
                  id="parent-abn"
                  placeholder="e.g. 12 345 678 901"
                  value={abn}
                  onChange={(e) => setAbn(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-franchisee">Franchisee</Label>
                <FranchiseeSelect
                  id="parent-franchisee"
                  value={franchiseeId}
                  onValueChange={setFranchiseeId}
                  franchisees={franchisees}
                  includeUnassignedOption
                  unassignedOptionLabel="MailPlus Pty Ltd (Default)"
                  unassignedOptionValue={DEFAULT_FRANCHISEE_ID}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-phone">Phone</Label>
                <Input
                  id="parent-phone"
                  placeholder="e.g. 1300 656 595"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-email">Company / Billing Email</Label>
                <Input
                  id="parent-email"
                  type="email"
                  placeholder="accounts@company.com.au"
                  value={customerServiceEmail}
                  onChange={(e) => setCustomerServiceEmail(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-website">Website</Label>
                <Input
                  id="parent-website"
                  placeholder="https://example.com.au"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-industry">Industry Category</Label>
                <Input
                  id="parent-industry"
                  placeholder="e.g. Retail / Healthcare"
                  value={industryCategory}
                  onChange={(e) => setIndustryCategory(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Head Office / Billing Address
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="parent-street">Street Address</Label>
                <Input
                  id="parent-street"
                  placeholder="123 George Street"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-city">Suburb / City</Label>
                <Input
                  id="parent-city"
                  placeholder="Sydney"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="parent-state">State</Label>
                  <Input
                    id="parent-state"
                    placeholder="NSW"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    disabled={submitting}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="parent-zip">Postcode</Label>
                  <Input
                    id="parent-zip"
                    placeholder="2000"
                    value={zip}
                    onChange={(e) => setZip(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Primary Contact (Optional)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="parent-contact-first">First Name</Label>
                <Input
                  id="parent-contact-first"
                  value={contactFirstName}
                  onChange={(e) => setContactFirstName(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-contact-last">Last Name</Label>
                <Input
                  id="parent-contact-last"
                  value={contactLastName}
                  onChange={(e) => setContactLastName(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-contact-email">Contact Email</Label>
                <Input
                  id="parent-contact-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="parent-contact-phone">Contact Phone</Label>
                <Input
                  id="parent-contact-phone"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="parent-contact-title">Title / Role</Label>
                <Input
                  id="parent-contact-title"
                  placeholder="e.g. Accounts Payable Manager"
                  value={contactTitle}
                  onChange={(e) => setContactTitle(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="parent-notes">Notes (Optional)</Label>
            <Textarea
              id="parent-notes"
              placeholder="Internal notes for NetSuite & ProspectPlus activity log..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              rows={2}
            />
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || !companyName.trim()}
              className="bg-[#1A3D33] hover:bg-[#143028] text-white"
            >
              {submitting ? (
                <>
                  <Loader className="mr-2 h-4 w-4" />
                  Creating & Syncing...
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  Create Parent Company
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
