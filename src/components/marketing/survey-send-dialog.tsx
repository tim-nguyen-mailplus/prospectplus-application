'use client';

import React, { useState, useEffect, useMemo } from 'react';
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
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { MultiSelectCombobox, Option } from '@/components/ui/multi-select-combobox';
import { useToast } from '@/hooks/use-toast';
import { Send, Users, Loader2, Mail, TestTube, CheckCircle2, AlertCircle, Smartphone } from 'lucide-react';
import { SurveyDocument, SurveyRecipientPreview } from '@/lib/survey-types';

interface SurveySendDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  survey: SurveyDocument | null;
  getAuthHeaders: () => Promise<HeadersInit>;
  onSent: () => void;
}

const AU_STATES = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];

export function SurveySendDialog({
  open,
  onOpenChange,
  survey,
  getAuthHeaders,
  onSent,
}: SurveySendDialogProps) {
  const { toast } = useToast();
  const [channel, setChannel] = useState<'email' | 'sms'>('email');
  const [audience, setAudience] = useState<'customers' | 'leads' | 'franchisees'>('customers');
  const [smsMessage, setSmsMessage] = useState('');
  const [franchiseeFilter, setFranchiseeFilter] = useState('all');
  const [selectedFranchisees, setSelectedFranchisees] = useState<string[]>([]);
  const [stateFilter, setStateFilter] = useState('all');
  const [marketingListFilter, setMarketingListFilter] = useState('all');
  const [leadStatusFilter, setLeadStatusFilter] = useState('all');
  const [forceResend, setForceResend] = useState(false);

  const [subjectLine, setSubjectLine] = useState('');
  const [introMessage, setIntroMessage] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Take the Survey');
  const [senderName, setSenderName] = useState('MailPlus Marketing');
  const [senderEmail, setSenderEmail] = useState('');
  const [testEmail, setTestEmail] = useState('');

  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [recipientCount, setRecipientCount] = useState(0);
  const [sampleRecipients, setSampleRecipients] = useState<SurveyRecipientPreview[]>([]);
  const [franchisees, setFranchisees] = useState<Array<{ id: string; name: string; state?: string }>>([]);
  const [marketingLists, setMarketingLists] = useState<string[]>([]);

  const [sendingTest, setSendingTest] = useState(false);
  const [sendingBulk, setSendingBulk] = useState(false);

  useEffect(() => {
    if (!open || !survey) return;
    const defaultAudience =
      survey.targetAudience === 'leads'
        ? 'leads'
        : survey.targetAudience === 'franchisees'
          ? 'franchisees'
          : 'customers';
    setChannel('email');
    setAudience(defaultAudience);
    setSmsMessage(`Hi {{first_name}}, please take 2 mins to complete our MailPlus survey: {{survey_link}}`);
    setFranchiseeFilter('all');
    setSelectedFranchisees([]);
    setStateFilter('all');
    setMarketingListFilter('all');
    setLeadStatusFilter('all');
    setForceResend(false);
    setSubjectLine(`We'd love your feedback: ${survey.title}`);
    setIntroMessage(
      `Hi {{first_name}},\n\nWe'd really appreciate a moment of your time to complete our quick survey. Your feedback helps us serve you better.`
    );
    setCtaLabel('Take the Survey');
  }, [open, survey]);

  useEffect(() => {
    if (!open || !survey) return;
    let cancelled = false;
    const loadPreview = async () => {
      setLoadingRecipients(true);
      try {
        const headers = await getAuthHeaders();
        const params = new URLSearchParams({ audience });
        if (audience !== 'franchisees') {
          if (franchiseeFilter && franchiseeFilter !== 'all') params.set('franchisee', franchiseeFilter);
          if (marketingListFilter && marketingListFilter !== 'all') params.set('marketingList', marketingListFilter);
          if (audience === 'leads' && leadStatusFilter && leadStatusFilter !== 'all') {
            params.set('leadStatus', leadStatusFilter);
          }
        } else {
          if (stateFilter && stateFilter !== 'all') params.set('state', stateFilter);
          if (selectedFranchisees.length > 0) {
            params.set('selectedFranchisees', selectedFranchisees.join(','));
          }
        }

        const res = await fetch(`/api/marketing/surveys/recipients?${params.toString()}`, { headers });
        const data = await res.json();
        if (!cancelled && res.ok && data.success) {
          setRecipientCount(data.totalCount || 0);
          setSampleRecipients(data.sample || []);
          if (Array.isArray(data.franchisees)) setFranchisees(data.franchisees);
          if (Array.isArray(data.marketingLists)) setMarketingLists(data.marketingLists);
        }
      } catch (err) {
        console.error('Failed to preview survey recipients:', err);
      } finally {
        if (!cancelled) setLoadingRecipients(false);
      }
    };
    loadPreview();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    survey,
    audience,
    franchiseeFilter,
    selectedFranchisees,
    stateFilter,
    marketingListFilter,
    leadStatusFilter,
    getAuthHeaders,
  ]);

  const sortedFranchiseeOptions: Option[] = useMemo(() => {
    return [...franchisees]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
      .map((f) => ({ value: f.name, label: f.name, sublabel: f.state }));
  }, [franchisees]);

  const handleTestSend = async () => {
    if (!survey || !testEmail.trim()) {
      toast({ variant: 'destructive', title: 'Enter email', description: 'Please enter a test email address.' });
      return;
    }
    setSendingTest(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/marketing/surveys/${survey.id}/send`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testEmail: testEmail.trim(),
          subjectLine,
          introMessage,
          ctaLabel,
          senderName,
          senderEmail: senderEmail.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to send test email.');
      toast({ title: 'Test email sent', description: data.message });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Test failed', description: err.message });
    } finally {
      setSendingTest(false);
    }
  };

  const handleBulkSend = async () => {
    if (!survey) return;
    if (recipientCount === 0) {
      toast({
        variant: 'destructive',
        title: 'No recipients',
        description: 'Adjust your filters so at least one eligible recipient is matched.',
      });
      return;
    }
    setSendingBulk(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/marketing/surveys/${survey.id}/send`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience,
          channel,
          smsMessage,
          forceResend,
          subjectLine,
          introMessage,
          ctaLabel,
          senderName,
          senderEmail: senderEmail.trim() || undefined,
          filters: {
            franchisee: franchiseeFilter !== 'all' ? franchiseeFilter : undefined,
            selectedFranchisees,
            state: stateFilter !== 'all' ? stateFilter : undefined,
            marketingList: marketingListFilter !== 'all' ? marketingListFilter : undefined,
            leadStatus: leadStatusFilter !== 'all' ? leadStatusFilter : undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to send survey.');
      toast({ title: 'Survey dispatched!', description: data.message });
      onSent();
      onOpenChange(false);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Send failed', description: err.message });
    } finally {
      setSendingBulk(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col bg-white p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-200 shrink-0">
          <DialogTitle className="text-xl text-[#1A3D33] flex items-center gap-2">
            <Send className="h-5 w-5 text-[#095c7b]" />
            Send Survey: {survey?.title}
          </DialogTitle>
          <DialogDescription className="text-slate-600">
            Select your target audience (Customers, Leads, or Franchisees) and customize the invitation email.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Audience Selection */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              1. Target Audience
            </Label>
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  { id: 'customers', label: 'Customers', desc: 'Signed accounts' },
                  { id: 'leads', label: 'Leads', desc: 'Active prospects' },
                  { id: 'franchisees', label: 'Franchisees', desc: 'Network partners' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAudience(item.id)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    audience === item.id
                      ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-semibold text-sm text-slate-800">{item.label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{item.desc}</div>
                </button>
              ))}
            </div>

            {/* Audience Filters */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
              {audience === 'franchisees' ? (
                <>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700">State</Label>
                    <SearchableSelect
                      value={stateFilter}
                      onValueChange={setStateFilter}
                      sortAlphabetically={false}
                    >
                      <SearchableSelectItem value="all">All States</SearchableSelectItem>
                      {AU_STATES.map((st) => (
                        <SearchableSelectItem key={st} value={st}>
                          {st}
                        </SearchableSelectItem>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700">
                      Specific Franchisees (optional)
                    </Label>
                    <MultiSelectCombobox
                      options={sortedFranchiseeOptions}
                      selected={selectedFranchisees}
                      onSelectedChange={setSelectedFranchisees}
                      placeholder="All Franchisees..."
                      searchPlaceholder="Search franchisees..."
                      showBulkActions
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700">Franchisee Territory</Label>
                    <SearchableSelect
                      value={franchiseeFilter}
                      onValueChange={setFranchiseeFilter}
                      searchPlaceholder="Search franchisee..."
                    >
                      <SearchableSelectItem value="all">All Franchisees</SearchableSelectItem>
                      {sortedFranchiseeOptions.map((f) => (
                        <SearchableSelectItem key={f.value} value={f.value}>
                          {f.label}
                        </SearchableSelectItem>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700">Marketing List</Label>
                    <SearchableSelect
                      value={marketingListFilter}
                      onValueChange={setMarketingListFilter}
                      searchPlaceholder="Search marketing list..."
                    >
                      <SearchableSelectItem value="all">All Marketing Lists</SearchableSelectItem>
                      {marketingLists.map((list) => (
                        <SearchableSelectItem key={list} value={list}>
                          {list}
                        </SearchableSelectItem>
                      ))}
                    </SearchableSelect>
                  </div>
                  {audience === 'leads' && (
                    <div className="space-y-1.5 md:col-span-2">
                      <Label className="text-xs font-semibold text-slate-700">Lead Status</Label>
                      <SearchableSelect
                        value={leadStatusFilter}
                        onValueChange={setLeadStatusFilter}
                      >
                        <SearchableSelectItem value="all">All Active Leads (Excl. Signed/Lost)</SearchableSelectItem>
                        <SearchableSelectItem value="New">New</SearchableSelectItem>
                        <SearchableSelectItem value="Contacted">Contacted</SearchableSelectItem>
                        <SearchableSelectItem value="Qualified">Qualified</SearchableSelectItem>
                        <SearchableSelectItem value="In Progress">In Progress</SearchableSelectItem>
                        <SearchableSelectItem value="Quote Sent">Quote Sent</SearchableSelectItem>
                        <SearchableSelectItem value="Trial">Trial</SearchableSelectItem>
                        <SearchableSelectItem value="Nurture">Nurture</SearchableSelectItem>
                      </SearchableSelect>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Eligible Recipient Summary */}
            <div className="flex items-center justify-between p-3.5 rounded-xl border border-[#095c7b]/20 bg-[#095c7b]/5">
              <div className="flex items-center gap-2.5">
                <Users className="h-4 w-4 text-[#095c7b]" />
                <span className="text-sm font-medium text-slate-800">
                  {loadingRecipients ? (
                    'Calculating eligible recipients...'
                  ) : (
                    <>
                      <strong>{recipientCount}</strong> eligible recipient{recipientCount === 1 ? '' : 's'} matched
                    </>
                  )}
                </span>
              </div>
              {sampleRecipients.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {sampleRecipients.slice(0, 3).map((r) => (
                    <Badge key={r.entityId} variant="secondary" className="bg-white text-slate-600 text-[11px]">
                      {r.name}
                    </Badge>
                  ))}
                  {recipientCount > 3 && (
                    <span className="text-xs text-slate-500">+{recipientCount - 3} more</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Channel & Message Customization */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                2. Delivery Channel & Message
              </Label>
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setChannel('email')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                    channel === 'email' ? 'bg-white text-[#095c7b] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" /> Email
                </button>
                <button
                  type="button"
                  onClick={() => setChannel('sms')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                    channel === 'sms' ? 'bg-white text-[#095c7b] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" /> SMS
                </button>
              </div>
            </div>

            {channel === 'sms' ? (
              <div className="space-y-3 p-4 rounded-xl border border-slate-200 bg-white">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    SMS Message <span className="font-normal text-slate-400">(supports {'{{first_name}}'}, {'{{company_name}}'}, {'{{survey_link}}'})</span>
                  </Label>
                  <Textarea
                    value={smsMessage}
                    onChange={(e) => setSmsMessage(e.target.value)}
                    rows={3}
                  />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Switch
                    checked={forceResend}
                    onCheckedChange={setForceResend}
                    id="force-resend-sms"
                  />
                  <Label htmlFor="force-resend-sms" className="text-xs text-slate-600 cursor-pointer">
                    Allow re-sending to recipients who already received this survey
                  </Label>
                </div>
              </div>
            ) : (
            <div className="space-y-3 p-4 rounded-xl border border-slate-200 bg-white">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Email Subject *</Label>
                <Input value={subjectLine} onChange={(e) => setSubjectLine(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Intro Message <span className="font-normal text-slate-400">(supports {'{{first_name}}'}, {'{{company_name}}'})</span>
                </Label>
                <Textarea
                  value={introMessage}
                  onChange={(e) => setIntroMessage(e.target.value)}
                  rows={4}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Button Label</Label>
                  <Input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Sender Name</Label>
                  <Input value={senderName} onChange={(e) => setSenderName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Sender Email (optional)</Label>
                  <Input
                    value={senderEmail}
                    onChange={(e) => setSenderEmail(e.target.value)}
                    placeholder="Default MailPlus sender"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={forceResend}
                    onCheckedChange={setForceResend}
                    id="force-resend"
                  />
                  <Label htmlFor="force-resend" className="text-xs text-slate-600 cursor-pointer">
                    Allow re-sending to recipients who already received this survey
                  </Label>
                </div>
              </div>
            </div>
            )}
          </div>

          {/* Test Email */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <TestTube className="h-3.5 w-3.5 text-[#095c7b]" /> Send a Test Email First
              </Label>
              <Input
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="your.name@mailplus.com.au"
                className="bg-white"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={handleTestSend}
              disabled={sendingTest || !testEmail.trim()}
              className="bg-white"
            >
              {sendingTest ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Mail className="h-4 w-4 mr-2" />}
              Send Test
            </Button>
          </div>
        </div>

        <DialogFooter className="px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0 flex items-center justify-between">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            {survey?.status === 'draft' ? (
              <>
                <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                Sending will automatically publish this survey as Active.
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Suppressed/unsubscribed contacts are automatically excluded.
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleBulkSend}
              disabled={sendingBulk || loadingRecipients || recipientCount === 0}
              className="bg-[#095c7b] hover:bg-[#074860] text-white"
            >
              {sendingBulk ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Send className="h-4 w-4 mr-2" />
              )}
              Send to {recipientCount} Recipient{recipientCount === 1 ? '' : 's'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
