'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import {
  AccountsEnquiry,
  AccountsEnquiryChannel,
  AccountsEnquiryType,
  StraightToSarahReason,
} from '@/lib/accounts-enquiry-types';
import {
  DEFAULT_CURRENT_FUEL_SURCHARGE_RATE,
  DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
  ENQUIRY_TYPE_LABELS,
  evaluateStraightToSarah,
  STRAIGHT_TO_SARAH_LABELS,
} from '@/lib/accounts-enquiry-helper';
import { AlertTriangle, Mail, Phone, Search, Loader2 } from 'lucide-react';

export interface PreselectedEnquiryCustomer {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
  franchisee?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  monthlySpend?: number;
  currentFuelSurchargeRate?: number;
}

interface LogEnquiryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedCustomer?: PreselectedEnquiryCustomer | null;
  onCreated?: (enquiry: AccountsEnquiry) => void;
}

const EXPLICIT_SARAH_REASONS: Array<{ id: StraightToSarahReason; label: string }> = [
  { id: 'request_cancellation', label: STRAIGHT_TO_SARAH_LABELS.request_cancellation },
  { id: 'request_service_change', label: STRAIGHT_TO_SARAH_LABELS.request_service_change },
];

export function LogEnquiryDialog({
  open,
  onOpenChange,
  preselectedCustomer,
  onCreated,
}: LogEnquiryDialogProps) {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  const [leadId, setLeadId] = useState<string | undefined>();
  const [netsuiteId, setNetsuiteId] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [franchisee, setFranchisee] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [monthlySpend, setMonthlySpend] = useState<string>('0');
  const [currentRate, setCurrentRate] = useState<string>(
    String(DEFAULT_CURRENT_FUEL_SURCHARGE_RATE)
  );
  const [offeredRate, setOfferedRate] = useState<string>(
    String(DEFAULT_OFFERED_FUEL_SURCHARGE_RATE)
  );

  const [channel, setChannel] = useState<AccountsEnquiryChannel>('phone');
  const [enquiryType, setEnquiryType] = useState<AccountsEnquiryType>('fuel_surcharge');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [summary, setSummary] = useState('');
  const [explicitReasons, setExplicitReasons] = useState<StraightToSarahReason[]>([]);
  const [csUsers, setCsUsers] = useState<Array<{ uid: string; displayName: string; email: string }>>([
    { uid: 'sarah-hart', displayName: 'Sarah Hart', email: 'sarah.hart@mailplus.com.au' },
  ]);
  const [selectedCsEmail, setSelectedCsEmail] = useState('sarah.hart@mailplus.com.au');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch('/api/accounts-enquiries/cs-users')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.users) && d.users.length > 0) {
          setCsUsers(d.users);
          const sarah = d.users.find((u: any) => u.email === 'sarah.hart@mailplus.com.au');
          setSelectedCsEmail(sarah ? sarah.email : d.users[0].email);
        }
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (preselectedCustomer) {
      setLeadId(preselectedCustomer.leadId);
      setNetsuiteId(preselectedCustomer.netsuiteId || '');
      setCompanyName(preselectedCustomer.companyName || '');
      setFranchisee(preselectedCustomer.franchisee || '');
      setContactName(preselectedCustomer.contactName || '');
      setContactEmail(preselectedCustomer.contactEmail || '');
      setContactPhone(preselectedCustomer.contactPhone || '');
      setMonthlySpend(String(preselectedCustomer.monthlySpend ?? 0));
    setCurrentRate(
      String(
        preselectedCustomer?.currentFuelSurchargeRate ?? DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
      )
    );
    setOfferedRate(String(DEFAULT_OFFERED_FUEL_SURCHARGE_RATE));
    } else {
      setLeadId(undefined);
      setNetsuiteId('');
      setCompanyName('');
      setFranchisee('');
      setContactName('');
      setContactEmail('');
      setContactPhone('');
      setMonthlySpend('0');
      setCurrentRate(String(DEFAULT_CURRENT_FUEL_SURCHARGE_RATE));
    }
    setSearchQuery('');
    setSearchResults([]);
    setChannel('phone');
    setEnquiryType('fuel_surcharge');
    setInvoiceNumber('');
    setSummary('');
    setExplicitReasons([]);
  }, [open, preselectedCustomer]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults((data.results || []).slice(0, 8));
        }
      } catch {
        // Ignore transient search errors
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const sarahEval = useMemo(
    () =>
      evaluateStraightToSarah({
        monthlySpend: Number(monthlySpend || 0),
        enquiryType,
        explicitReasons,
      }),
    [monthlySpend, enquiryType, explicitReasons]
  );

  const handleSelectSearchResult = (item: any) => {
    setLeadId(item.id);
    setNetsuiteId(item.netsuiteId || '');
    setCompanyName(item.companyName || '');
    setFranchisee(item.franchisee || item.franchiseeName || '');
    setContactName(item.contactName || item.contacts?.[0]?.name || '');
    setContactEmail(item.customerServiceEmail || item.contacts?.[0]?.email || '');
    setContactPhone(item.customerPhone || item.contacts?.[0]?.phone || '');
    setMonthlySpend(String(item.monthlySpend ?? item.mrr ?? 0));
    if (item.serviceFuelSurchargeValue) {
      setCurrentRate(String(item.serviceFuelSurchargeValue));
    }
    setSearchQuery('');
    setSearchResults([]);
  };

  const toggleReason = (reason: StraightToSarahReason) => {
    setExplicitReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]
    );
  };

  const handleSubmit = async (
    immediateAction:
      | 'log_only'
      | 'send_standard'
      | 'resolved_full_rate'
      | 'send_offer'
      | 'escalate_sarah'
  ) => {
    if (!companyName.trim()) {
      toast({
        title: 'Customer required',
        description: 'Please search for a customer or enter the company name.',
        variant: 'destructive',
      });
      return;
    }
    if (!summary.trim()) {
      toast({
        title: 'Summary required',
        description: 'Please enter a brief summary of the enquiry.',
        variant: 'destructive',
      });
      return;
    }
    if (
      (immediateAction === 'send_standard' || immediateAction === 'send_offer') &&
      !contactEmail.trim()
    ) {
      toast({
        title: 'Email address required',
        description: 'Enter a contact email address to send the template.',
        variant: 'destructive',
      });
      return;
    }

    setSubmitting(true);
    try {
      const actor =
        userProfile?.displayName || user?.email || 'accounts@mailplus.com.au';
      const res = await fetch('/api/accounts-enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId,
          netsuiteId: netsuiteId || undefined,
          companyName: companyName.trim(),
          franchisee: franchisee.trim() || 'Unassigned',
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim(),
          contactPhone: contactPhone.trim(),
          enquiryType,
          channel,
          invoiceNumber: invoiceNumber.trim() || undefined,
          summary: summary.trim(),
          monthlySpend: Number(monthlySpend || 0),
          currentFuelSurchargeRate: Number(
            currentRate || DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
          ),
          offeredFuelSurchargeRate:
            offeredRate !== ''
              ? Number(offeredRate)
              : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
          explicitStraightToSarahReasons: explicitReasons,
          assignedCsUserEmail: selectedCsEmail,
          assignedCsUserName:
            csUsers.find((u) => u.email === selectedCsEmail)?.displayName || 'Sarah Hart',
          loggedBy: actor,
          immediateAction,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to log enquiry');
      }

      toast({
        title: sarahEval.isStraightToSarah || immediateAction === 'escalate_sarah'
          ? 'Logged & Escalated to Sarah'
          : 'Enquiry Logged',
        description: `${companyName} has been logged on the P+ Accounts Enquiries dashboard.`,
      });
      onCreated?.(data.enquiry);
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err?.message || 'Could not log enquiry',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle>Log Accounts Enquiry</DialogTitle>
          <DialogDescription>
            Log a Fuel Surcharge or invoicing enquiry received by phone or email.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {!preselectedCustomer && (
            <div className="relative">
              <Label>Find Customer (Company, NetSuite ID, Email, or Phone)</Label>
              <div className="relative mt-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Type at least 2 characters to search..."
                  className="pl-9"
                />
                {searching && (
                  <Loader2 className="absolute right-3 top-2.5 h-4 w-4 animate-spin text-slate-400" />
                )}
              </div>
              {searchResults.length > 0 && (
                <div className="absolute z-50 mt-1 w-full rounded-md border bg-white shadow-lg max-h-48 overflow-y-auto">
                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectSearchResult(item)}
                      className="w-full px-3 py-2 text-left text-sm hover:bg-slate-100 flex items-center justify-between border-b last:border-b-0"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{item.companyName}</div>
                        <div className="text-xs text-slate-500">
                          {item.franchisee || 'Unassigned'}{' '}
                          {item.netsuiteId ? `• NS: ${item.netsuiteId}` : ''}
                        </div>
                      </div>
                      {item.monthlySpend ? (
                        <Badge variant="outline">${Number(item.monthlySpend).toFixed(0)}/mo</Badge>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Label>Company Name *</Label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Customer company name"
                className="mt-1"
              />
            </div>
            <div>
              <Label>Franchisee</Label>
              <Input
                value={franchisee}
                onChange={(e) => setFranchisee(e.target.value)}
                placeholder="e.g. Sydney CBD"
                className="mt-1"
              />
            </div>
            <div>
              <Label>Contact Name</Label>
              <Input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contact name"
                className="mt-1"
              />
            </div>
            <div>
              <Label>Contact Email</Label>
              <Input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="accounts@customer.com"
                className="mt-1"
              />
            </div>
            <div>
              <Label>Monthly Spend ($)</Label>
              <Input
                type="number"
                value={monthlySpend}
                onChange={(e) => setMonthlySpend(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Current Fuel Surcharge (%)</Label>
              <Input
                type="number"
                step="0.1"
                value={currentRate}
                onChange={(e) => setCurrentRate(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Offered Fuel Surcharge (%)</Label>
              <Input
                type="number"
                step="0.1"
                value={offeredRate}
                onChange={(e) => setOfferedRate(e.target.value)}
                placeholder="22.8"
                className="mt-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <Label>Channel *</Label>
              <div className="flex gap-2 mt-1">
                <Button
                  type="button"
                  variant={channel === 'phone' ? 'default' : 'outline'}
                  size="sm"
                  className="flex-1"
                  onClick={() => setChannel('phone')}
                >
                  <Phone className="h-3.5 w-3.5 mr-1.5" /> Phone
                </Button>
                <Button
                  type="button"
                  variant={channel === 'email' ? 'default' : 'outline'}
                  size="sm"
                  className="flex-1"
                  onClick={() => setChannel('email')}
                >
                  <Mail className="h-3.5 w-3.5 mr-1.5" /> Email
                </Button>
              </div>
            </div>

            <div>
              <Label>Enquiry Type *</Label>
              <div className="mt-1">
                <SearchableSelect
                  value={enquiryType}
                  onValueChange={(v) => setEnquiryType(v as AccountsEnquiryType)}
                  options={Object.entries(ENQUIRY_TYPE_LABELS).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                  placeholder="Select type..."
                />
              </div>
            </div>

            <div>
              <Label>Invoice # (Optional)</Label>
              <Input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-12345"
                className="mt-1"
              />
            </div>
          </div>

          <div>
            <Label>Enquiry Summary / Notes *</Label>
            <Textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="What did the customer ask or push back on?"
              rows={3}
              className="mt-1"
            />
          </div>

          <div className="rounded-lg border p-3 bg-slate-50 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Straight-to-Customer Success Escalation Triggers
            </div>
            <div className="grid grid-cols-2 gap-2">
              {EXPLICIT_SARAH_REASONS.map((r) => (
                <label
                  key={r.id}
                  className="flex items-center space-x-2 text-sm cursor-pointer"
                >
                  <Checkbox
                    checked={explicitReasons.includes(r.id)}
                    onCheckedChange={() => toggleReason(r.id)}
                  />
                  <span>{r.label}</span>
                </label>
              ))}
            </div>
            {sarahEval.isStraightToSarah && (
              <div className="mt-2 space-y-2.5">
                <div className="flex items-start gap-2 rounded-md bg-rose-50 border border-rose-200 p-2.5 text-xs text-rose-800">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>Straight to Customer Success triggered:</strong>{' '}
                    {sarahEval.reasons.map((r) => STRAIGHT_TO_SARAH_LABELS[r]).join(', ')}.
                    Submitting will automatically escalate this request to Customer Success.
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Assign to Customer Success User</Label>
                  <div className="mt-1">
                    <SearchableSelect
                      value={selectedCsEmail}
                      onValueChange={setSelectedCsEmail}
                      options={csUsers.map((u) => ({
                        value: u.email,
                        label: u.displayName,
                        sublabel: u.email,
                      }))}
                      placeholder="Select Customer Success user..."
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="flex flex-wrap gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <div className="flex flex-wrap gap-2">
            {sarahEval.isStraightToSarah ? (
              <Button
                type="button"
                variant="destructive"
                disabled={submitting}
                onClick={() => handleSubmit('escalate_sarah')}
              >
                {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                Log &amp; Escalate to Customer Success
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => handleSubmit('resolved_full_rate')}
                >
                  Resolved at Full Rate
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => handleSubmit('log_only')}
                >
                  Log Only
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit('send_standard')}
                >
                  {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                  Log &amp; Send Explanation
                </Button>
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
