"use client";
import { authFetch } from '@/lib/auth-fetch';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { initiateOutboundCall } from '@/lib/telephony';
import { MobileCallQrButton } from '@/components/telephony/mobile-call-qr-button';
import type { CsOutreachEntry } from '@/lib/cs-request-comms-server';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  MessageSquarePlus,
  Phone,
  PhoneCall,
  Plus,
  QrCode,
  Send,
  StickyNote,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

interface CompanyContact {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role?: string;
  isPrimary?: boolean;
}

interface CsOutreachTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  campaignName: string;
}

export interface CsRequestCommsPanelProps {
  csRequestId: string;
  leadId?: string;
  sourceEnquiryId?: string;
  companyName: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  requestType: 'cancellation' | 'change_of_service';
  effectiveDate?: string;
  currentFuelSurchargeLabel?: string | null;
  newFuelSurchargeRate?: string;
  outreachHistory?: CsOutreachEntry[];
  user: any;
  userProfile: any;
  onOutreachRecorded?: (entry: CsOutreachEntry, linkedEnquiryIds: string[]) => void;
}

type CommsMode = 'email' | 'call' | 'note';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CALL_OUTCOMES = [
  'Connected — Discussed',
  'No Answer / Voicemail',
  'Callback Requested',
  'Customer Agreed',
  'Customer Declined',
] as const;

const NOTE_CATEGORIES = [
  'General Note',
  'Customer Update',
  'Franchisee Update',
  'Next Step / Follow-up',
] as const;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-AU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Australia/Sydney',
  });
}

export function CsRequestCommsPanel({
  csRequestId,
  leadId,
  sourceEnquiryId,
  companyName,
  contactName,
  contactEmail,
  contactPhone,
  requestType,
  effectiveDate,
  currentFuelSurchargeLabel,
  newFuelSurchargeRate,
  outreachHistory = [],
  user,
  userProfile,
  onOutreachRecorded,
}: CsRequestCommsPanelProps) {
  const { toast } = useToast();
  const [mode, setMode] = useState<CommsMode>('email');

  // Contacts & Templates
  const [contacts, setContacts] = useState<CompanyContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [templates, setTemplates] = useState<CsOutreachTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);

  // Email Composer State
  const [emailMode, setEmailMode] = useState<'template' | 'custom'>('template');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [toRecipients, setToRecipients] = useState<string[]>(() =>
    contactEmail && EMAIL_REGEX.test(contactEmail.trim()) ? [contactEmail.trim()] : []
  );
  const [ccRecipients, setCcRecipients] = useState<string[]>([]);
  const [newToEmail, setNewToEmail] = useState('');
  const [newCcEmail, setNewCcEmail] = useState('');
  const [emailInputError, setEmailInputError] = useState<{ to?: string; cc?: string }>({});
  const [emailSubject, setEmailSubject] = useState('');
  const [subjectEdited, setSubjectEdited] = useState(false);
  const [customBody, setCustomBody] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [sendingEmail, setSendingEmail] = useState(false);

  // Call & Log State
  const [selectedPhone, setSelectedPhone] = useState(contactPhone || '');
  const [callOutcome, setCallOutcome] = useState<string>(CALL_OUTCOMES[0]);
  const [callNotes, setCallNotes] = useState('');
  const [loggingCall, setLoggingCall] = useState(false);

  // Add Note State
  const [noteCategory, setNoteCategory] = useState<string>(NOTE_CATEGORIES[0]);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Load company contacts
  useEffect(() => {
    if (!leadId) return;
    let active = true;
    setLoadingContacts(true);
    const qs = new URLSearchParams({ leadId });
    authFetch(`/api/accounts-enquiries/customer-contacts?${qs.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const list: CompanyContact[] = Array.isArray(data?.contacts) ? data.contacts : [];
        setContacts(list);
        if (toRecipients.length === 0) {
          const primaryEmail = list.find((c) => c.isPrimary && c.email)?.email || list.find((c) => c.email)?.email;
          if (primaryEmail && EMAIL_REGEX.test(primaryEmail)) {
            setToRecipients([primaryEmail]);
          }
        }
        if (!selectedPhone) {
          const primaryPhone = list.find((c) => c.isPrimary && c.phone)?.phone || list.find((c) => c.phone)?.phone;
          if (primaryPhone) setSelectedPhone(primaryPhone);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingContacts(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  // Load templates
  useEffect(() => {
    let active = true;
    setLoadingTemplates(true);
    fetch('/api/cs-requests/templates')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const list: CsOutreachTemplate[] = Array.isArray(data?.templates) ? data.templates : [];
        setTemplates(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingTemplates(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId]
  );

  const compileDynamicFields = useCallback(
    (rawText: string) => {
      if (!rawText) return '';
      const resolvedContact = contactName?.trim() || 'there';
      const firstName = resolvedContact.split(/\s+/)[0] || resolvedContact;
      const currentRateStr = currentFuelSurchargeLabel ? currentFuelSurchargeLabel.replace(/%.*$/, '') : '25';
      const offeredRateStr = newFuelSurchargeRate?.trim() || currentRateStr;
      const reqLabel = requestType === 'change_of_service' ? 'Service Change Request' : 'Cancellation Request';
      const senderName = userProfile?.displayName || userProfile?.name || userProfile?.email || 'Customer Success';

      return rawText
        .replace(/\{\{\s*(CompanyName|companyName|Company\.Name)\s*\}\}/gi, companyName || 'your company')
        .replace(/\{\{\s*(ContactName|contactName|Contact\.Name)\s*\}\}/gi, resolvedContact)
        .replace(/\{\{\s*(FirstName|firstName|Contact\.FirstName)\s*\}\}/gi, firstName)
        .replace(
          /\{\{\s*(currentRate|CurrentRate|CurrentFuelSurchargeRate|FuelSurcharge\.CurrentRate)\s*\}\}/gi,
          currentRateStr
        )
        .replace(
          /\{\{\s*(offeredRate|OfferedRate|OfferedFuelSurchargeRate|NewFuelSurchargeRate|FuelSurcharge\.OfferedRate)\s*\}\}/gi,
          offeredRateStr
        )
        .replace(/\{\{\s*(EffectiveDate|effectiveDate)\s*\}\}/gi, effectiveDate || 'Immediate')
        .replace(/\{\{\s*(RequestType|requestType)\s*\}\}/gi, reqLabel)
        .replace(/\{\{\s*(SenderName|senderName)\s*\}\}/gi, senderName);
    },
    [companyName, contactName, currentFuelSurchargeLabel, newFuelSurchargeRate, requestType, effectiveDate, userProfile]
  );

  const compiledTemplate = useMemo(() => {
    if (!selectedTemplate) return { subject: '', html: '' };
    return {
      subject: compileDynamicFields(selectedTemplate.subject || ''),
      html: compileDynamicFields(selectedTemplate.body || ''),
    };
  }, [selectedTemplate, compileDynamicFields]);

  useEffect(() => {
    if (subjectEdited) return;
    if (emailMode === 'template' && selectedTemplate) {
      setEmailSubject(compiledTemplate.subject);
    } else if (emailMode === 'custom' && !emailSubject) {
      const reqLabel = requestType === 'change_of_service' ? 'Service Change' : 'Account';
      setEmailSubject(`MailPlus ${reqLabel} Update — ${companyName}`);
    }
  }, [emailMode, selectedTemplate, compiledTemplate.subject, subjectEdited, companyName, requestType, emailSubject]);

  const addEmailChip = (raw: string, target: 'to' | 'cc') => {
    const parts = raw
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    const invalid = parts.find((p) => !EMAIL_REGEX.test(p));
    if (invalid) {
      setEmailInputError((prev) => ({ ...prev, [target]: `Invalid email: ${invalid}` }));
      return;
    }

    setEmailInputError((prev) => ({ ...prev, [target]: undefined }));
    if (target === 'to') {
      setToRecipients((prev) => {
        const existing = new Set(prev.map((e) => e.toLowerCase()));
        const next = [...prev];
        for (const p of parts) {
          if (!existing.has(p.toLowerCase())) {
            next.push(p);
            existing.add(p.toLowerCase());
          }
        }
        return next;
      });
      setNewToEmail('');
    } else {
      setCcRecipients((prev) => {
        const existing = new Set(prev.map((e) => e.toLowerCase()));
        const next = [...prev];
        for (const p of parts) {
          if (!existing.has(p.toLowerCase())) {
            next.push(p);
            existing.add(p.toLowerCase());
          }
        }
        return next;
      });
      setNewCcEmail('');
    }
  };

  const handleSendEmail = async () => {
    if (toRecipients.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Recipient Required',
        description: 'Add at least one TO email recipient before sending.',
      });
      return;
    }
    const finalSubject = emailSubject.trim();
    const finalHtml =
      emailMode === 'template'
        ? compiledTemplate.html
        : `<div style="font-family: system-ui, -apple-system, sans-serif; font-size: 14px; line-height: 1.6; color: #1e293b;">${escapeHtml(customBody).replace(/\n/g, '<br />')}</div>`;

    if (!finalSubject || !finalHtml.trim() || (emailMode === 'custom' && !customBody.trim())) {
      toast({
        variant: 'destructive',
        title: 'Subject & Message Required',
        description: 'Please enter a subject and email content.',
      });
      return;
    }

    setSendingEmail(true);
    try {
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/cs-requests/communicate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          action: 'send_email',
          csRequestId,
          leadId,
          sourceEnquiryId,
          to: toRecipients,
          cc: ccRecipients,
          subject: finalSubject,
          html: finalHtml,
          templateId: emailMode === 'template' ? selectedTemplate?.id : undefined,
          templateName: emailMode === 'template' ? selectedTemplate?.name : 'Custom CS Email',
          campaignName: emailMode === 'template' ? selectedTemplate?.campaignName : 'Customer Success',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to send email');
      }

      toast({
        title: 'Email Sent & Tracked',
        description: `Sent to ${toRecipients.join(', ')}${data.linkedEnquiryIds?.length ? ' and synced to Account Enquiry timeline.' : '.'}`,
      });
      if (emailMode === 'custom') setCustomBody('');
      onOutreachRecorded?.(data.entry, data.linkedEnquiryIds || []);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Send Email',
        description: err?.message || 'Unexpected error sending email.',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  const handleLogCall = async () => {
    setLoggingCall(true);
    try {
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/cs-requests/communicate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          action: 'log_call',
          csRequestId,
          leadId,
          sourceEnquiryId,
          phoneNumber: selectedPhone || contactPhone || 'Phone Call',
          outcome: callOutcome,
          notes: callNotes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to log call');
      }

      toast({
        title: 'Call Logged',
        description: `${callOutcome} recorded${data.linkedEnquiryIds?.length ? ' and synced to Account Enquiry timeline.' : '.'}`,
      });
      setCallNotes('');
      onOutreachRecorded?.(data.entry, data.linkedEnquiryIds || []);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Log Call',
        description: err?.message || 'Unexpected error logging call.',
      });
    } finally {
      setLoggingCall(false);
    }
  };

  const handleAddNote = async () => {
    if (!noteText.trim()) {
      toast({
        variant: 'destructive',
        title: 'Note Required',
        description: 'Enter a note before saving.',
      });
      return;
    }

    setSavingNote(true);
    try {
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/cs-requests/communicate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          action: 'add_note',
          csRequestId,
          leadId,
          sourceEnquiryId,
          category: noteCategory,
          note: noteText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to save note');
      }

      toast({
        title: 'Note Saved',
        description: `Added to customer record${data.linkedEnquiryIds?.length ? ' and Account Enquiry timeline/reporting.' : '.'}`,
      });
      setNoteText('');
      onOutreachRecorded?.(data.entry, data.linkedEnquiryIds || []);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Save Note',
        description: err?.message || 'Unexpected error saving note.',
      });
    } finally {
      setSavingNote(false);
    }
  };

  const sortedHistory = useMemo(
    () =>
      [...outreachHistory].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      ),
    [outreachHistory]
  );

  const phoneOptions = useMemo(() => {
    const map = new Map<string, { label: string; phone: string }>();
    if (contactPhone?.trim()) {
      map.set(contactPhone.trim(), {
        label: `${contactName || 'Primary Contact'} (${contactPhone.trim()})`,
        phone: contactPhone.trim(),
      });
    }
    for (const c of contacts) {
      if (c.phone?.trim() && !map.has(c.phone.trim())) {
        map.set(c.phone.trim(), {
          label: `${c.name}${c.role ? ` · ${c.role}` : ''} (${c.phone.trim()})`,
          phone: c.phone.trim(),
        });
      }
    }
    return Array.from(map.values());
  }, [contactPhone, contactName, contacts]);

  return (
    <div className="space-y-5">
      {/* Main Outreach Workspace Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Customer Outreach &amp; Notes</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Synced to customer record{sourceEnquiryId ? ' and linked Account Enquiry reporting' : ' and any open Account Enquiry'}.
            </p>
          </div>
          {sortedHistory.length > 0 && (
            <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] font-semibold tabular-nums">
              {sortedHistory.length} logged
            </Badge>
          )}
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100" role="tablist" aria-label="Outreach mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'email'}
              onClick={() => setMode('email')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                mode === 'email'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Send Email</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'call'}
              onClick={() => setMode('call')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                mode === 'call'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Call &amp; Log</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'note'}
              onClick={() => setMode('note')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                mode === 'note'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <StickyNote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Add Note</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* ---------------- SEND EMAIL MODE ---------------- */}
          {mode === 'email' && (
            <>
              {/* Company Contacts Quick-Picker */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#095c7b]" aria-hidden="true" />
                    Company Contacts
                  </span>
                  {loadingContacts && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
                </div>
                {contacts.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                    {contacts
                      .filter((c) => c.email)
                      .map((c, idx) => {
                        const inTo = toRecipients.some((e) => e.toLowerCase() === c.email.toLowerCase());
                        const inCc = ccRecipients.some((e) => e.toLowerCase() === c.email.toLowerCase());
                        return (
                          <div
                            key={c.id ? `${c.id}-${idx}` : `${c.email}-${idx}`}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px]"
                          >
                            <span className="font-medium text-slate-800 truncate max-w-[140px]" title={`${c.name} (${c.email})`}>
                              {c.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => addEmailChip(c.email, 'to')}
                              disabled={inTo}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                                inTo
                                  ? 'bg-emerald-100 text-emerald-800 cursor-default'
                                  : 'bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b] hover:text-white'
                              }`}
                            >
                              {inTo ? 'In To' : '+ To'}
                            </button>
                            <button
                              type="button"
                              onClick={() => addEmailChip(c.email, 'cc')}
                              disabled={inCc}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                                inCc
                                  ? 'bg-emerald-100 text-emerald-800 cursor-default'
                                  : 'bg-slate-200/80 text-slate-700 hover:bg-slate-700 hover:text-white'
                              }`}
                            >
                              {inCc ? 'In CC' : '+ CC'}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  !loadingContacts && (
                    <p className="text-[11px] text-slate-500">
                      No additional contacts found on file. Add recipients manually below.
                    </p>
                  )
                )}
              </div>

              {/* TO Recipients */}
              <div className="space-y-1.5">
                <Label htmlFor="cs-comms-to-input" className="text-xs font-semibold text-slate-700">
                  To Recipients
                </Label>
                {toRecipients.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {toRecipients.map((email) => (
                      <span
                        key={email}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#095c7b]/10 text-[#095c7b] text-xs font-medium"
                      >
                        <span>{email}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${email} from To`}
                          onClick={() => setToRecipients((prev) => prev.filter((e) => e !== email))}
                          className="rounded-full p-0.5 hover:bg-[#095c7b]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5">
                  <Input
                    id="cs-comms-to-input"
                    type="email"
                    placeholder="Add recipient email and press Enter..."
                    value={newToEmail}
                    onChange={(e) => {
                      setNewToEmail(e.target.value);
                      if (emailInputError.to) setEmailInputError((p) => ({ ...p, to: undefined }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        addEmailChip(newToEmail, 'to');
                      }
                    }}
                    className="h-8 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => addEmailChip(newToEmail, 'to')}
                    className="h-8 px-2.5 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                    Add
                  </Button>
                </div>
                {emailInputError.to && <p className="text-xs text-rose-600">{emailInputError.to}</p>}
              </div>

              {/* CC Recipients */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Label htmlFor="cs-comms-cc-input" className="text-xs font-semibold text-slate-700">
                    CC Recipients <span className="text-slate-400 font-normal">(Optional)</span>
                  </Label>
                  <div className="flex items-center gap-1.5">
                    {['sarah.hart@mailplus.com.au', 'accounts@mailplus.com.au'].map((staffEmail) => (
                      <button
                        key={staffEmail}
                        type="button"
                        onClick={() => addEmailChip(staffEmail, 'cc')}
                        className="text-[10px] font-medium text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                      >
                        + {staffEmail.split('@')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                {ccRecipients.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {ccRecipients.map((email) => (
                      <span
                        key={email}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-medium"
                      >
                        <span>{email}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${email} from CC`}
                          onClick={() => setCcRecipients((prev) => prev.filter((e) => e !== email))}
                          className="rounded-full p-0.5 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5">
                  <Input
                    id="cs-comms-cc-input"
                    type="email"
                    placeholder="Add CC email and press Enter..."
                    value={newCcEmail}
                    onChange={(e) => {
                      setNewCcEmail(e.target.value);
                      if (emailInputError.cc) setEmailInputError((p) => ({ ...p, cc: undefined }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        addEmailChip(newCcEmail, 'cc');
                      }
                    }}
                    className="h-8 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => addEmailChip(newCcEmail, 'cc')}
                    className="h-8 px-2.5 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    <UserPlus className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                    Add
                  </Button>
                </div>
                {emailInputError.cc && <p className="text-xs text-rose-600">{emailInputError.cc}</p>}
              </div>

              {/* Template vs Custom Mode */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-md bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setEmailMode('template')}
                      className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        emailMode === 'template' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      Use Template
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmailMode('custom')}
                      className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        emailMode === 'custom' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      Custom Email
                    </button>
                  </div>

                  {emailMode === 'template' && selectedTemplate && (
                    <button
                      type="button"
                      onClick={() => setShowPreview((p) => !p)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                    >
                      {showPreview ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                      {showPreview ? 'Hide Preview' : 'Show Preview'}
                    </button>
                  )}
                </div>

                {emailMode === 'template' && (
                  <div className="space-y-1">
                    <Label htmlFor="cs-comms-template-select" className="text-xs font-semibold text-slate-700">
                      Email Template
                    </Label>
                    {loadingTemplates ? (
                      <div className="h-9 rounded-md border border-slate-200 px-3 flex items-center gap-2 text-xs text-slate-500">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Loading templates...
                      </div>
                    ) : (
                      <Select
                        value={selectedTemplateId}
                        onValueChange={(val) => {
                          setSelectedTemplateId(val);
                          setSubjectEdited(false);
                        }}
                      >
                        <SelectTrigger
                          id="cs-comms-template-select"
                          className="h-9 text-xs bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                        >
                          <SelectValue placeholder="Choose a template..." />
                        </SelectTrigger>
                        <SelectContent>
                          {templates.map((tpl) => (
                            <SelectItem key={tpl.id} value={tpl.id} className="text-xs">
                              {tpl.campaignName ? `[${tpl.campaignName}] ` : ''}
                              {tpl.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <Label htmlFor="cs-comms-subject" className="text-xs font-semibold text-slate-700">
                    Subject
                  </Label>
                  <Input
                    id="cs-comms-subject"
                    value={emailSubject}
                    onChange={(e) => {
                      setEmailSubject(e.target.value);
                      setSubjectEdited(true);
                    }}
                    placeholder="Email subject line..."
                    className="h-8 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  />
                </div>

                {emailMode === 'template' && showPreview && selectedTemplate && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 overflow-hidden">
                    <div className="px-3 py-1.5 border-b border-slate-200 bg-white flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-600">
                        Live Preview (Dynamic Fields Pre-filled)
                      </span>
                      <span className="text-[10px] text-slate-400">{selectedTemplate.campaignName}</span>
                    </div>
                    <div
                      className="p-3 max-h-64 overflow-y-auto text-xs bg-white prose prose-sm max-w-none"
                      dangerouslySetInnerHTML={{ __html: compiledTemplate.html }}
                    />
                  </div>
                )}

                {emailMode === 'custom' && (
                  <div className="space-y-1">
                    <Label htmlFor="cs-comms-custom-body" className="text-xs font-semibold text-slate-700">
                      Message
                    </Label>
                    <Textarea
                      id="cs-comms-custom-body"
                      rows={5}
                      value={customBody}
                      onChange={(e) => setCustomBody(e.target.value)}
                      placeholder={`Hi ${contactName || 'there'},\n\nFollowing up regarding your ${requestType === 'change_of_service' ? 'service change request' : 'account'}...`}
                      className="text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                    />
                  </div>
                )}
              </div>

              <Button
                type="button"
                onClick={handleSendEmail}
                disabled={sendingEmail || toRecipients.length === 0 || (emailMode === 'template' && !selectedTemplateId)}
                className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold h-9 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
              >
                {sendingEmail ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                )}
                {sendingEmail ? 'Sending & Tracking...' : 'Send Email & Log to Record'}
              </Button>
            </>
          )}

          {/* ---------------- CALL & LOG MODE ---------------- */}
          {mode === 'call' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="cs-comms-phone-input" className="text-xs font-semibold text-slate-700">
                  Customer Phone Number
                </Label>
                {phoneOptions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {phoneOptions.map((opt) => (
                      <button
                        key={opt.phone}
                        type="button"
                        onClick={() => setSelectedPhone(opt.phone)}
                        className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                          selectedPhone === opt.phone
                            ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b]'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    id="cs-comms-phone-input"
                    type="tel"
                    value={selectedPhone}
                    onChange={(e) => setSelectedPhone(e.target.value)}
                    placeholder="e.g. 0412 345 678"
                    className="h-9 text-xs tabular-nums focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!selectedPhone.trim()}
                    onClick={() =>
                      initiateOutboundCall(
                        selectedPhone.trim(),
                        userProfile,
                        undefined,
                        {
                          ...(contactName ? { contactName, contactType: 'contact' as const } : {}),
                          description: companyName || 'CS Comms',
                          ...(leadId ? { entityCollection: 'companies', entityId: leadId } : {}),
                          csRequestId,
                          sourceLabel: requestType === 'cancellation' ? 'CS Cancellation' : 'CS Change of Service',
                        }
                      )
                    }
                    className="h-9 px-3 text-xs border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10 shrink-0 focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    <PhoneCall className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                    Dial
                  </Button>
                  {selectedPhone.trim() && (
                    <MobileCallQrButton
                      phoneNumber={selectedPhone.trim()}
                      recipientName={contactName || companyName}
                      userProfile={userProfile}
                      entityCollection={leadId ? 'companies' : undefined}
                      entityId={leadId || undefined}
                      contactType="contact"
                      csRequestId={csRequestId}
                      sourceLabel={requestType === 'cancellation' ? 'CS Cancellation' : 'CS Change of Service'}
                      className="h-9 w-9 shrink-0"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">Call Outcome</span>
                <div className="flex flex-wrap gap-1.5">
                  {CALL_OUTCOMES.map((outcome) => (
                    <button
                      key={outcome}
                      type="button"
                      onClick={() => setCallOutcome(outcome)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        callOutcome === outcome
                          ? 'border-[#095c7b] bg-[#095c7b] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {outcome}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cs-comms-call-notes" className="text-xs font-semibold text-slate-700">
                  Call Notes <span className="text-slate-400 font-normal">(Optional)</span>
                </Label>
                <Textarea
                  id="cs-comms-call-notes"
                  rows={3}
                  value={callNotes}
                  onChange={(e) => setCallNotes(e.target.value)}
                  placeholder="Summary of conversation, agreed rate, or next steps..."
                  className="text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                />
              </div>

              <Button
                type="button"
                onClick={handleLogCall}
                disabled={loggingCall}
                className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold h-9 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
              >
                {loggingCall ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                )}
                {loggingCall ? 'Logging Call...' : 'Log Call & Update Timeline'}
              </Button>
            </div>
          )}

          {/* ---------------- ADD NOTE MODE ---------------- */}
          {mode === 'note' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="cs-comms-note-category" className="text-xs font-semibold text-slate-700">
                  Note Category
                </Label>
                <Select value={noteCategory} onValueChange={setNoteCategory}>
                  <SelectTrigger
                    id="cs-comms-note-category"
                    className="h-9 text-xs bg-white focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {NOTE_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat} className="text-xs">
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cs-comms-note-text" className="text-xs font-semibold text-slate-700">
                  CS Note
                </Label>
                <Textarea
                  id="cs-comms-note-text"
                  rows={4}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Capture customer feedback, retention discussion, or follow-up details..."
                  className="text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                />
              </div>

              <Button
                type="button"
                onClick={handleAddNote}
                disabled={savingNote || !noteText.trim()}
                className="w-full bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold h-9 text-xs focus-visible:ring-2 focus-visible:ring-[#095c7b]"
              >
                {savingNote ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                ) : (
                  <MessageSquarePlus className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                )}
                {savingNote ? 'Saving Note...' : 'Save Note to Record & Timeline'}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Unified Outreach & Activity Timeline Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Outreach &amp; Activity Timeline</h3>
          <span className="text-[11px] text-slate-500 tabular-nums">{sortedHistory.length} entries</span>
        </div>
        <div className="p-4">
          {sortedHistory.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="text-xs font-medium text-slate-600">No outreach logged on this request yet.</p>
              <p className="text-[11px] text-slate-400">
                Emails, calls, and notes captured above automatically sync to the customer record and Account Enquiries.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {sortedHistory.map((item, idx) => (
                <div
                  key={item.id ? `${item.id}-${idx}` : `${item.timestamp}-${idx}`}
                  className="flex items-start gap-2.5 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0"
                >
                  <div
                    className={`mt-0.5 p-1.5 rounded-lg shrink-0 ${
                      item.channel === 'email'
                        ? 'bg-sky-50 text-[#095c7b]'
                        : item.channel === 'call'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {item.channel === 'email' ? (
                      <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : item.channel === 'call' ? (
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <StickyNote className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">{item.summary}</span>
                      <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                        {formatTimestamp(item.timestamp)}
                      </span>
                    </div>
                    {item.details && (
                      <p className="text-[11.5px] text-slate-600 whitespace-pre-wrap break-words leading-relaxed">
                        {item.details}
                      </p>
                    )}
                    <p className="text-[10.5px] text-slate-400">by {item.actor}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
