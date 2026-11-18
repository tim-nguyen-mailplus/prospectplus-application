'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import {
  AccountsEnquiry,
  SarahFollowUpOutcome,
} from '@/lib/accounts-enquiry-types';
import {
  DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
  ENQUIRY_TYPE_LABELS,
  estimateMonthlyConcessionDollars,
  FINAL_CLOSED_STATUSES,
  getStatusMetadata,
  STRAIGHT_TO_SARAH_LABELS,
} from '@/lib/accounts-enquiry-helper';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Mail,
  Phone,
  Send,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';

export interface EnquiryDetailPanelProps {
  enquiry: AccountsEnquiry | null;
  onUpdated: (updated: AccountsEnquiry) => void;
  onClose?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string;
  /** Used when rendered inside an always-mounted drawer; defaults to true for inline panel */
  active?: boolean;
}

interface EnquiryDetailDrawerProps {
  enquiry: AccountsEnquiry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: (updated: AccountsEnquiry) => void;
}

type ActionTab = 'resolve' | 'email' | 'escalate';
type ResolutionMode = 'current_rate' | 'offered_rate' | 'custom_rate';
type ResolutionMethod = 'phone' | 'email_yes' | 'franchisee_honoured';

export function EnquiryDetailPanel({
  enquiry,
  onUpdated,
  onClose,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  positionLabel,
  active = true,
}: EnquiryDetailPanelProps) {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const [busy, setBusy] = useState(false);

  const customRateInputRef = React.useRef<HTMLInputElement>(null);

  // Tab & resolution state
  const [activeTab, setActiveTab] = useState<ActionTab>('resolve');
  const [resolutionMode, setResolutionMode] = useState<ResolutionMode>('current_rate');
  const [newRateInput, setNewRateInput] = useState('22.8');
  const [newRateTouched, setNewRateTouched] = useState(false);
  const [resolutionMethod, setResolutionMethod] = useState<ResolutionMethod>('phone');
  const [sendConfirmEmail, setSendConfirmEmail] = useState(true);
  const [responseDate, setResponseDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [actionNotes, setActionNotes] = useState('');

  // Email & offer state
  const [emailTo, setEmailTo] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [offeredRateInput, setOfferedRateInput] = useState('22.8');
  const [acceptBtnLabel, setAcceptBtnLabel] = useState('');
  const [declineBtnLabel, setDeclineBtnLabel] = useState('Decline Offer');
  const [customMessage, setCustomMessage] = useState('');
  const [campaignTemplates, setCampaignTemplates] = useState<
    Array<{ id: string; name: string; subject: string; body: string }>
  >([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedCampaignTemplateId, setSelectedCampaignTemplateId] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [isEmailSubjectEdited, setIsEmailSubjectEdited] = useState(false);

  // Follow-up & escalation state
  const [followUpMethod, setFollowUpMethod] = useState<'phone' | 'email'>('phone');
  const [csUsers, setCsUsers] = useState<
    Array<{ uid: string; displayName: string; email: string }>
  >([
    {
      uid: 'sarah-hart',
      displayName: 'Sarah Hart',
      email: 'sarah.hart@mailplus.com.au',
    },
  ]);
  const [selectedCsEmail, setSelectedCsEmail] = useState('sarah.hart@mailplus.com.au');

  useEffect(() => {
    if (!active) return;
    fetch('/api/accounts-enquiries/cs-users')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.users) && d.users.length > 0) {
          setCsUsers(d.users);
        }
      })
      .catch(() => {});

    setLoadingTemplates(true);
    fetch('/api/accounts-enquiries/templates')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.templates)) {
          setCampaignTemplates(d.templates);
          if (d.templates.length > 0) {
            setSelectedCampaignTemplateId((prev) =>
              prev && d.templates.some((t: any) => t.id === prev)
                ? prev
                : d.templates[0].id
            );
          }
        }
      })
      .catch(() => {})
      .finally(() => setLoadingTemplates(false));
  }, [active]);

  useEffect(() => {
    if (!enquiry) return;
    const defaultOffered =
      enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;
    const rateStr = String(defaultOffered);

    setEmailTo(enquiry.contactEmail || '');
    setEmailTouched(false);
    setOfferedRateInput(rateStr);
    setNewRateInput(rateStr);
    setNewRateTouched(false);
    setAcceptBtnLabel(`Accept ${rateStr}% Rate`);
    setDeclineBtnLabel('Decline Offer');
    setCustomMessage('');
    setIsEmailSubjectEdited(false);
    setActionNotes('');
    setResponseDate(new Date().toISOString().slice(0, 10));
    setSendConfirmEmail(Boolean(enquiry.contactEmail));
    setResolutionMethod(enquiry.channel === 'email' ? 'email_yes' : 'phone');
    setResolutionMode(enquiry.status === 'offer_sent' ? 'offered_rate' : 'current_rate');

    const isStageFollowup =
      enquiry.status === 'sarah_followup' ||
      enquiry.status === 'franchisee_followup' ||
      enquiry.status === 'sarah_cancellation_risk';
    setActiveTab(isStageFollowup ? 'escalate' : 'resolve');
  }, [enquiry]);

  useEffect(() => {
    if (isEmailSubjectEdited || !selectedCampaignTemplateId) return;
    const tpl = campaignTemplates.find((t) => t.id === selectedCampaignTemplateId);
    if (tpl) {
      setEmailSubject(tpl.subject || '');
    }
  }, [selectedCampaignTemplateId, campaignTemplates, isEmailSubjectEdited]);

  const parsedNewRate = useMemo(() => {
    if (newRateInput.trim() === '') return NaN;
    return Number(newRateInput);
  }, [newRateInput]);

  const newRateError = useMemo(() => {
    if (resolutionMode !== 'custom_rate') return null;
    if (newRateInput.trim() === '' || Number.isNaN(parsedNewRate)) {
      return 'Enter a valid percentage rate between 0 and 100.';
    }
    if (parsedNewRate < 0 || parsedNewRate > 100) {
      return 'Rate must be between 0% and 100%.';
    }
    return null;
  }, [resolutionMode, newRateInput, parsedNewRate]);

  const emailError = useMemo(() => {
    const trimmed = emailTo.trim();
    if (!trimmed) return 'Enter a recipient email address.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return 'Enter a valid email address.';
    }
    return null;
  }, [emailTo]);

  if (!enquiry) return null;

  const isClosed = FINAL_CLOSED_STATUSES.includes(enquiry.status);
  const currentRate = Number(enquiry.currentFuelSurchargeRate ?? 0);
  const offeredRate = Number(
    enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE
  );
  const monthlySpend = Number(enquiry.monthlySpend || 0);
  const effectiveNewRate =
    resolutionMode === 'offered_rate' ? offeredRate : parsedNewRate;
  const estimatedConcession =
    !Number.isNaN(effectiveNewRate) && effectiveNewRate >= 0
      ? estimateMonthlyConcessionDollars(monthlySpend, currentRate, effectiveNewRate)
      : 0;

  const buildRespondedAtIso = (dateStr: string) => {
    const now = new Date();
    if (!dateStr) return now.toISOString();
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return now.toISOString();
    const combined = new Date(
      y,
      m - 1,
      d,
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
      now.getMilliseconds()
    );
    return combined.toISOString();
  };

  const actor =
    userProfile?.displayName || user?.email || 'accounts@mailplus.com.au';
  const meta = getStatusMetadata(
    enquiry.status,
    enquiry.sarahFollowUpAttempts.length
  );

  const callEndpoint = async (
    url: string,
    body: Record<string, any>,
    successTitle: string
  ) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, actor }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Action failed');
      }
      toast({ title: successTitle });
      onUpdated(data.enquiry);
    } catch (err: any) {
      toast({
        title: 'Action could not be completed',
        description: err?.message || 'Please try again or check your connection.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const patchStatus = async (
    status: AccountsEnquiry['status'],
    label: string,
    notesOverride?: string
  ) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/accounts-enquiries/${enquiry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          notes: notesOverride ?? actionNotes,
          actor,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Update failed');
      }
      toast({ title: `Enquiry updated: ${label}` });
      onUpdated(data.enquiry);
    } catch (err: any) {
      toast({
        title: 'Update failed',
        description: err?.message || 'Could not update enquiry status.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveSubmit = () => {
    if (resolutionMode === 'current_rate') {
      const defaultNote = `Resolved at current rate (${currentRate}%)`;
      patchStatus(
        'resolved_full_rate',
        `Resolved at ${currentRate}%`,
        actionNotes.trim() || defaultNote
      );
      return;
    }

    if (resolutionMode === 'custom_rate') {
      setNewRateTouched(true);
      if (newRateError) return;
    }

    const rateToApply =
      resolutionMode === 'offered_rate' ? offeredRate : parsedNewRate;

    callEndpoint(
      `/api/accounts-enquiries/${enquiry.id}/accept-offer`,
      {
        method: resolutionMethod,
        notes:
          actionNotes.trim() ||
          `Resolved at ${
            resolutionMode === 'custom_rate' ? 'custom' : 'offered'
          } fuel surcharge rate (${rateToApply}%)`,
        respondedAt: buildRespondedAtIso(responseDate),
        offeredRate: rateToApply,
        sendConfirmationToCustomer:
          sendConfirmEmail && Boolean(enquiry.contactEmail),
      },
      `Resolved at ${rateToApply}% & rate synced`
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            {onClose && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
                className="lg:hidden h-7 px-2 text-xs text-slate-700"
              >
                <ArrowLeft className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                Queue
              </Button>
            )}
            {positionLabel && (
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                {positionLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {(onPrev || onNext) && (
              <div className="flex items-center border border-slate-200 rounded-md overflow-hidden mr-1">
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={!hasPrev}
                  aria-label="Previous enquiry"
                  className="p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                >
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!hasNext}
                  aria-label="Next enquiry"
                  className="p-1.5 text-slate-700 hover:bg-slate-100 border-l border-slate-200 disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close detail view"
                className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-start justify-between gap-3">
          <h2 className="font-sans text-lg font-bold tracking-tight text-slate-900 leading-snug">
            {enquiry.companyName}
          </h2>
          <Badge className={`${meta.badgeClass} shrink-0 font-medium`}>
            {meta.label}
          </Badge>
        </div>
        <p className="text-xs text-slate-600 mt-1">
          {ENQUIRY_TYPE_LABELS[enquiry.enquiryType]} &bull; Logged via{' '}
          {enquiry.channel.toUpperCase()} &bull; Owner:{' '}
          <span className="font-semibold text-slate-800">{meta.owner}</span>
        </p>
      </div>

      <div className="px-5 py-5 space-y-5">
          {/* Account & Rate Snapshot (single tonal container, no nested cards) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 divide-y divide-slate-200">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3">
              <div>
                <div className="text-[11px] font-medium text-slate-600">
                  Monthly Spend
                </div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span className="text-sm font-bold text-slate-900 tabular-nums">
                    ${monthlySpend.toFixed(2)}
                  </span>
                  {enquiry.isHighValue500Plus && (
                    <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                      $500+
                    </Badge>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-600">
                  Current Rate
                </div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                  {currentRate}%
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-600">
                  Offered Rate
                </div>
                <div className="mt-0.5 text-sm font-bold text-emerald-700 tabular-nums">
                  {offeredRate}%
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-600">
                  Franchisee
                </div>
                <div
                  className="mt-0.5 text-sm font-semibold text-slate-900 truncate"
                  title={enquiry.franchisee}
                >
                  {enquiry.franchisee || 'N/A'}
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">
                {enquiry.contactName || 'No contact name'}
              </span>
              {enquiry.contactEmail ? (
                <a
                  href={`mailto:${enquiry.contactEmail}`}
                  className="inline-flex items-center gap-1 text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{enquiry.contactEmail}</span>
                </a>
              ) : (
                <span className="text-slate-500">No email</span>
              )}
              {enquiry.contactPhone ? (
                <a
                  href={`tel:${enquiry.contactPhone}`}
                  className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 hover:underline tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{enquiry.contactPhone}</span>
                </a>
              ) : (
                <span className="text-slate-500">No phone</span>
              )}
            </div>

            {enquiry.summary && (
              <div className="px-4 py-3 text-sm text-slate-800 leading-relaxed">
                {enquiry.summary}
              </div>
            )}
          </div>

          {/* Contextual Alerts */}
          {enquiry.offerDecision && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
              <span className="text-slate-800">
                <strong className="font-semibold">Customer Email Response:</strong>{' '}
                {enquiry.offerDecision === 'accepted' ? 'Accepted' : 'Declined'}
              </span>
              {enquiry.offerRespondedAt && (
                <span className="text-slate-600 tabular-nums">
                  {new Date(enquiry.offerRespondedAt).toLocaleString('en-AU')}
                </span>
              )}
            </div>
          )}

          {enquiry.straightToSarahReasons?.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-900">
              <AlertTriangle
                className="h-4 w-4 text-rose-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                <strong className="font-semibold">Escalation Triggers:</strong>{' '}
                {enquiry.straightToSarahReasons
                  .map((r) => STRAIGHT_TO_SARAH_LABELS[r])
                  .join(', ')}
              </span>
            </div>
          )}

          {/* Closed Banner OR Action Workspace */}
          {isClosed ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 flex items-start gap-3">
              <CheckCircle2
                className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="text-xs space-y-1">
                <div className="font-semibold text-sm text-slate-900">
                  Enquiry Closed — {meta.label}
                </div>
                <p className="text-slate-700">
                  {enquiry.closedBy ? `Closed by ${enquiry.closedBy}` : 'Resolved'}
                  {(enquiry.closedAt || enquiry.resolvedAt) && (
                    <span className="tabular-nums">
                      {' '}
                      on{' '}
                      {new Date(
                        enquiry.closedAt || enquiry.resolvedAt || ''
                      ).toLocaleString('en-AU')}
                    </span>
                  )}
                  .
                </p>
              </div>
            </div>
          ) : (
            <Tabs
              value={activeTab}
              onValueChange={(v) => setActiveTab(v as ActionTab)}
              className="w-full"
            >
              <TabsList className="grid w-full grid-cols-3 h-10">
                <TabsTrigger value="resolve" className="text-xs sm:text-sm">
                  Resolve
                </TabsTrigger>
                <TabsTrigger value="email" className="text-xs sm:text-sm">
                  Email &amp; Offer
                </TabsTrigger>
                <TabsTrigger value="escalate" className="text-xs sm:text-sm">
                  Follow-up &amp; CS
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: RESOLVE (Current Rate or New Rate) */}
              <TabsContent value="resolve" className="mt-4 space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Resolve Enquiry
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Close this enquiry by keeping the current rate or applying a new
                      agreed rate.
                    </p>
                  </div>

                  {/* Mode Selector */}
                  <div
                    role="radiogroup"
                    aria-label="Resolution rate option"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'current_rate'}
                      onClick={() => setResolutionMode('current_rate')}
                      className={`text-left rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        resolutionMode === 'current_rate'
                          ? 'border-[#095c7b] bg-[#095c7b]/5'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        Current Rate
                      </div>
                      <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                        {currentRate}%
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Keep existing rate
                      </p>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'offered_rate'}
                      onClick={() => setResolutionMode('offered_rate')}
                      className={`text-left rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        resolutionMode === 'offered_rate'
                          ? 'border-emerald-600 bg-emerald-50/60'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        Offered Rate
                      </div>
                      <div className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                        {offeredRate}%
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Apply standard offer
                      </p>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'custom_rate'}
                      onClick={() => {
                        setResolutionMode('custom_rate');
                        setTimeout(() => customRateInputRef.current?.focus(), 0);
                      }}
                      className={`text-left rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                        resolutionMode === 'custom_rate'
                          ? 'border-[#095c7b] bg-[#095c7b]/5'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        Custom Rate
                      </div>
                      <div className="text-base font-bold text-[#095c7b] tabular-nums mt-0.5">
                        {resolutionMode === 'custom_rate' && !newRateError
                          ? `${parsedNewRate}%`
                          : 'Enter %'}
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Any agreed rate
                      </p>
                    </button>
                  </div>

                  {resolutionMode === 'current_rate' ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5 flex items-center justify-between text-xs">
                      <span className="text-emerald-900 font-medium">
                        Revenue retained at current {currentRate}% rate
                      </span>
                      <span className="font-bold text-emerald-800 tabular-nums">
                        ${monthlySpend.toFixed(2)}/mo
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-3.5 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {resolutionMode === 'custom_rate' && (
                          <div>
                            <Label
                              htmlFor="resolve-new-rate"
                              className="text-xs font-medium text-slate-700"
                            >
                              Custom Fuel Surcharge Rate (%)
                            </Label>
                            <Input
                              ref={customRateInputRef}
                              id="resolve-new-rate"
                              type="number"
                              step="0.1"
                              min="0"
                              max="100"
                              placeholder="e.g. 25.0"
                              value={newRateInput}
                              onChange={(e) => setNewRateInput(e.target.value)}
                              onBlur={() => setNewRateTouched(true)}
                              aria-invalid={Boolean(newRateTouched && newRateError)}
                              aria-describedby={
                                newRateTouched && newRateError
                                  ? 'resolve-new-rate-error'
                                  : undefined
                              }
                              className="mt-1 h-9 text-sm tabular-nums"
                            />
                            {newRateTouched && newRateError && (
                              <p
                                id="resolve-new-rate-error"
                                className="mt-1 text-xs text-rose-600"
                              >
                                {newRateError}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setNewRateInput(String(offeredRate));
                                  setNewRateTouched(true);
                                }}
                                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 tabular-nums"
                              >
                                {offeredRate}%
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setNewRateInput('0');
                                  setNewRateTouched(true);
                                }}
                                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 tabular-nums"
                              >
                                0% (Waive)
                              </button>
                            </div>
                          </div>
                        )}

                        <div
                          className={
                            resolutionMode === 'offered_rate' ? 'sm:col-span-2' : ''
                          }
                        >
                          <Label
                            htmlFor="resolve-response-date"
                            className="text-xs font-medium text-slate-700"
                          >
                            Agreement Date
                          </Label>
                          <Input
                            id="resolve-response-date"
                            type="date"
                            value={responseDate}
                            onChange={(e) => setResponseDate(e.target.value)}
                            className="mt-1 h-9 text-sm tabular-nums"
                          />
                        </div>
                      </div>

                      {/* Impact preview */}
                      {!(resolutionMode === 'custom_rate' && newRateError) && (
                        <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 tabular-nums">
                            <span>{currentRate}%</span>
                            <ArrowRight
                              className="h-3.5 w-3.5 text-slate-500"
                              aria-hidden="true"
                            />
                            <span className="font-bold text-emerald-700">
                              {effectiveNewRate}%
                            </span>
                          </span>
                          <span className="text-slate-700 tabular-nums">
                            Est. monthly concession:{' '}
                            <strong className="text-slate-900">
                              ${estimatedConcession.toFixed(2)}/mo
                            </strong>
                          </span>
                        </div>
                      )}

                      {/* Resolution Channel */}
                      <div>
                        <Label className="text-xs font-medium text-slate-700">
                          Agreed Via
                        </Label>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          {(
                            [
                              { id: 'phone', label: 'Phone' },
                              { id: 'email_yes', label: 'Email' },
                              { id: 'franchisee_honoured', label: 'Franchisee' },
                            ] as const
                          ).map((opt) => (
                            <Button
                              key={opt.id}
                              type="button"
                              size="sm"
                              variant={
                                resolutionMethod === opt.id ? 'default' : 'outline'
                              }
                              className={
                                resolutionMethod === opt.id
                                  ? 'bg-[#095c7b] hover:bg-[#07475f] text-white h-8 text-xs'
                                  : 'h-8 text-xs'
                              }
                              onClick={() => setResolutionMethod(opt.id)}
                            >
                              {opt.label}
                            </Button>
                          ))}
                        </div>
                      </div>

                      {/* Confirmation email switch */}
                      <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5">
                        <div className="pr-3">
                          <Label
                            htmlFor="send-confirm-switch"
                            className="text-xs font-medium text-slate-900 cursor-pointer"
                          >
                            Email rate confirmation to customer
                          </Label>
                          <p className="text-[11px] text-slate-600">
                            {enquiry.contactEmail
                              ? `Sends confirmation to ${enquiry.contactEmail}`
                              : 'No customer email on file'}
                          </p>
                        </div>
                        <Switch
                          id="send-confirm-switch"
                          checked={sendConfirmEmail && Boolean(enquiry.contactEmail)}
                          disabled={!enquiry.contactEmail}
                          onCheckedChange={setSendConfirmEmail}
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <Label
                      htmlFor="resolve-notes"
                      className="text-xs font-medium text-slate-700"
                    >
                      Resolution Notes
                    </Label>
                    <Textarea
                      id="resolve-notes"
                      value={actionNotes}
                      onChange={(e) => setActionNotes(e.target.value)}
                      placeholder={
                        resolutionMode === 'current_rate'
                          ? 'e.g. Explained surcharge calculation on phone; customer happy to continue.'
                          : 'e.g. Customer agreed to revised rate via phone/email.'
                      }
                      rows={2}
                      className="mt-1 text-sm"
                    />
                  </div>

                  <Button
                    type="button"
                    disabled={
                      busy ||
                      (resolutionMode === 'custom_rate' && Boolean(newRateError))
                    }
                    onClick={handleResolveSubmit}
                    className={`w-full text-white ${
                      resolutionMode === 'current_rate'
                        ? 'bg-[#095c7b] hover:bg-[#07475f]'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {busy ? (
                      <Loader2
                        className="h-4 w-4 mr-2 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 mr-2" aria-hidden="true" />
                    )}
                    {resolutionMode === 'current_rate'
                      ? `Resolve at ${currentRate}% (Current Rate)`
                      : resolutionMode === 'offered_rate'
                        ? `Apply ${offeredRate}% & Resolve`
                        : `Apply ${
                            newRateError ? '...' : `${parsedNewRate}%`
                          } Custom Rate & Resolve`}
                  </Button>
                </div>
              </TabsContent>

              {/* TAB 2: EMAIL & OFFER */}
              <TabsContent value="email" className="mt-4 space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <Mail
                        className="h-4 w-4 text-[#095c7b]"
                        aria-hidden="true"
                      />
                      Fuel Surcharge Templates
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Select an email template from the{' '}
                      <strong className="font-semibold">
                        Fuel Surcharge Templates
                      </strong>{' '}
                      campaign bucket or send a one-time interactive rate offer.
                    </p>
                  </div>

                  {/* Campaign Bucket Template Selector */}
                  <div>
                    <Label className="text-xs font-medium text-slate-700">
                      Email Template (Fuel Surcharge Templates)
                    </Label>
                    <div className="mt-1">
                      {loadingTemplates ? (
                        <div className="h-9 rounded-md border border-slate-200 px-3 flex items-center gap-2 text-xs text-slate-600">
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          Loading Fuel Surcharge Templates...
                        </div>
                      ) : campaignTemplates.length === 0 ? (
                        <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                          No templates found in the{' '}
                          <strong>Fuel Surcharge Templates</strong> campaign bucket.
                        </div>
                      ) : (
                        <SearchableSelect
                          value={selectedCampaignTemplateId}
                          onValueChange={(val) => {
                            setSelectedCampaignTemplateId(val);
                            setIsEmailSubjectEdited(false);
                          }}
                          options={campaignTemplates.map((t) => ({
                            value: t.id,
                            label: t.name,
                            sublabel: t.subject || 'No subject',
                          }))}
                          placeholder="Select a template from Fuel Surcharge Templates..."
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label
                        htmlFor="email-recipient"
                        className="text-xs font-medium text-slate-700"
                      >
                        Recipient Email
                      </Label>
                      <Input
                        id="email-recipient"
                        type="email"
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                        onBlur={() => setEmailTouched(true)}
                        placeholder="customer@company.com"
                        aria-invalid={Boolean(emailTouched && emailError)}
                        aria-describedby={
                          emailTouched && emailError
                            ? 'email-recipient-error'
                            : undefined
                        }
                        className="mt-1 h-9 text-sm"
                      />
                      {emailTouched && emailError && (
                        <p
                          id="email-recipient-error"
                          className="mt-1 text-xs text-rose-600"
                        >
                          {emailError}
                        </p>
                      )}
                    </div>

                    <div>
                      <Label
                        htmlFor="offer-rate-input"
                        className="text-xs font-medium text-slate-700"
                      >
                        Offered Rate (%)
                      </Label>
                      <Input
                        id="offer-rate-input"
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={offeredRateInput}
                        onChange={(e) => setOfferedRateInput(e.target.value)}
                        disabled={Boolean(enquiry.offerSentAt)}
                        className="mt-1 h-9 text-sm tabular-nums"
                      />
                    </div>

                    {campaignTemplates.length > 0 && (
                      <div className="sm:col-span-2">
                        <Label
                          htmlFor="campaign-email-subject"
                          className="text-xs font-medium text-slate-700"
                        >
                          Email Subject
                        </Label>
                        <Input
                          id="campaign-email-subject"
                          value={emailSubject}
                          onChange={(e) => {
                            setEmailSubject(e.target.value);
                            setIsEmailSubjectEdited(true);
                          }}
                          placeholder="Email subject line..."
                          className="mt-1 h-9 text-sm"
                        />
                      </div>
                    )}

                    <div>
                      <Label
                        htmlFor="accept-btn-label"
                        className="text-xs font-medium text-slate-700"
                      >
                        Accept Button Label
                      </Label>
                      <Input
                        id="accept-btn-label"
                        value={acceptBtnLabel}
                        onChange={(e) => setAcceptBtnLabel(e.target.value)}
                        disabled={Boolean(enquiry.offerSentAt)}
                        placeholder="e.g. Accept 22.8% Rate"
                        className="mt-1 h-9 text-sm"
                      />
                    </div>

                    <div>
                      <Label
                        htmlFor="decline-btn-label"
                        className="text-xs font-medium text-slate-700"
                      >
                        Decline Button Label
                      </Label>
                      <Input
                        id="decline-btn-label"
                        value={declineBtnLabel}
                        onChange={(e) => setDeclineBtnLabel(e.target.value)}
                        disabled={Boolean(enquiry.offerSentAt)}
                        placeholder="e.g. Decline Offer"
                        className="mt-1 h-9 text-sm"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <Label
                        htmlFor="custom-email-note"
                        className="text-xs font-medium text-slate-700"
                      >
                        Optional Custom Note
                      </Label>
                      <Textarea
                        id="custom-email-note"
                        value={customMessage}
                        onChange={(e) => setCustomMessage(e.target.value)}
                        placeholder="Personal note included in the email..."
                        rows={2}
                        className="mt-1 text-sm"
                      />
                    </div>
                  </div>

                  {enquiry.offerSentAt && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                      A {offeredRate}% offer was already sent on{' '}
                      <span className="tabular-nums">
                        {new Date(enquiry.offerSentAt).toLocaleDateString('en-AU')}
                      </span>
                      . Use the <strong>Resolve</strong> tab to record their
                      acceptance or apply a new rate.
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      className="bg-[#095c7b] hover:bg-[#07475f] text-white"
                      disabled={
                        busy ||
                        Boolean(emailError) ||
                        !selectedCampaignTemplateId
                      }
                      onClick={() => {
                        setEmailTouched(true);
                        if (emailError || !selectedCampaignTemplateId) return;
                        const tpl = campaignTemplates.find(
                          (t) => t.id === selectedCampaignTemplateId
                        );
                        callEndpoint(
                          `/api/accounts-enquiries/${enquiry.id}/send-email`,
                          {
                            template: selectedCampaignTemplateId,
                            marketingTemplateId: selectedCampaignTemplateId,
                            to: emailTo.trim(),
                            subject: emailSubject.trim() || undefined,
                            customMessage,
                            offeredRate:
                              offeredRateInput !== ''
                                ? Number(offeredRateInput)
                                : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
                          },
                          `Sent "${tpl?.name || 'Template'}"`
                        );
                      }}
                    >
                      <Send className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                      Send Selected Template
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        busy || Boolean(emailError) || Boolean(enquiry.offerSentAt)
                      }
                      onClick={() => {
                        setEmailTouched(true);
                        if (emailError) return;
                        callEndpoint(
                          `/api/accounts-enquiries/${enquiry.id}/send-email`,
                          {
                            template: 'offer_22_8',
                            to: emailTo.trim(),
                            customMessage,
                            offeredRate:
                              offeredRateInput !== ''
                                ? Number(offeredRateInput)
                                : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
                            acceptButtonLabel: acceptBtnLabel,
                            declineButtonLabel: declineBtnLabel,
                          },
                          `Sent ${offeredRateInput || offeredRate}% offer`
                        );
                      }}
                    >
                      <Send className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                      {enquiry.offerSentAt
                        ? `${offeredRate}% Offer Sent`
                        : `Send ${offeredRateInput || offeredRate}% Offer (Once)`}
                    </Button>
                  </div>
                </div>
              </TabsContent>

              {/* TAB 3: FOLLOW-UP & ESCALATE */}
              <TabsContent value="escalate" className="mt-4 space-y-4">
                {/* Offer Sent -> No response handoff */}
                {enquiry.status === 'offer_sent' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Clock
                        className="h-4 w-4 text-amber-700"
                        aria-hidden="true"
                      />
                      Awaiting Customer Response
                    </div>
                    <p className="text-xs text-slate-700">
                      If the customer has not responded to the {offeredRate}% offer,
                      hand off to Customer Success for 3-attempt follow-up.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        patchStatus('sarah_followup', 'CS Follow-up')
                      }
                    >
                      No Response &rarr; Hand to CS Follow-up
                    </Button>
                  </div>
                )}

                {/* Sarah 3 Follow-Up Attempts */}
                {enquiry.status === 'sarah_followup' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-sm text-slate-900">
                        CS Follow-up Tracker (3 Attempts)
                      </h3>
                      <Badge variant="outline" className="tabular-nums">
                        {enquiry.sarahFollowUpAttempts.length} / 3 Attempts
                      </Badge>
                    </div>

                    {enquiry.sarahFollowUpAttempts.length > 0 && (
                      <div className="space-y-1.5">
                        {enquiry.sarahFollowUpAttempts.map((att) => (
                          <div
                            key={att.attemptNumber}
                            className="text-xs bg-white border border-slate-200 rounded-md px-3 py-2 flex justify-between gap-2"
                          >
                            <span className="text-slate-800">
                              <strong>Attempt {att.attemptNumber}:</strong>{' '}
                              {att.method.toUpperCase()} &mdash;{' '}
                              {att.outcome.replace('_', ' ')}
                              {att.notes ? ` (${att.notes})` : ''}
                            </span>
                            <span className="text-slate-600 tabular-nums shrink-0">
                              {new Date(att.attemptedAt).toLocaleDateString('en-AU')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={followUpMethod === 'phone' ? 'default' : 'outline'}
                        className={
                          followUpMethod === 'phone'
                            ? 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                            : ''
                        }
                        onClick={() => setFollowUpMethod('phone')}
                      >
                        <Phone className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                        Phone
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={followUpMethod === 'email' ? 'default' : 'outline'}
                        className={
                          followUpMethod === 'email'
                            ? 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                            : ''
                        }
                        onClick={() => setFollowUpMethod('email')}
                      >
                        <Mail className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                        Email
                      </Button>
                    </div>

                    <Textarea
                      value={actionNotes}
                      onChange={(e) => setActionNotes(e.target.value)}
                      placeholder="Notes from this contact attempt..."
                      rows={2}
                      className="bg-white text-sm"
                    />

                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          {
                            outcome: 'no_answer',
                            label: 'Log No Answer',
                            variant: 'outline',
                          },
                          {
                            outcome: 'voicemail',
                            label: 'Log Voicemail',
                            variant: 'outline',
                          },
                          {
                            outcome: 'accepted',
                            label: `Customer Accepted (${offeredRate}%)`,
                            variant: 'default',
                          },
                          {
                            outcome: 'declined',
                            label: 'Declined (Cancellation Risk)',
                            variant: 'destructive',
                          },
                        ] as Array<{
                          outcome: SarahFollowUpOutcome;
                          label: string;
                          variant: any;
                        }>
                      ).map((btn) => (
                        <Button
                          key={btn.outcome}
                          type="button"
                          size="sm"
                          variant={btn.variant}
                          disabled={busy}
                          onClick={() =>
                            callEndpoint(
                              `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                              {
                                stage: 'sarah',
                                method: followUpMethod,
                                outcome: btn.outcome,
                                notes: actionNotes,
                              },
                              `Recorded: ${btn.label}`
                            )
                          }
                        >
                          {btn.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Franchisee Step */}
                {enquiry.status === 'franchisee_followup' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                    <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                      <UserCheck
                        className="h-4 w-4 text-amber-700"
                        aria-hidden="true"
                      />
                      Franchisee Asks at Next Service ({enquiry.franchisee})
                    </h3>
                    <p className="text-xs text-slate-700">
                      3 CS contact attempts had no response. The assigned franchisee
                      should raise the {offeredRate}% offer at the next service.
                    </p>
                    <Textarea
                      value={actionNotes}
                      onChange={(e) => setActionNotes(e.target.value)}
                      placeholder="Franchisee feedback / outcome notes..."
                      rows={2}
                      className="bg-white text-sm"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        disabled={busy}
                        onClick={() =>
                          callEndpoint(
                            `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                            {
                              stage: 'franchisee',
                              outcome: 'offer_honoured',
                              notes: actionNotes,
                            },
                            `Offer honoured! Rate updated to ${offeredRate}%.`
                          )
                        }
                      >
                        Offer Honoured (Apply {offeredRate}%)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() =>
                          callEndpoint(
                            `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                            {
                              stage: 'franchisee',
                              outcome: 'declined',
                              notes: actionNotes,
                            },
                            'Escalated to CS cancellation risk'
                          )
                        }
                      >
                        Declined &rarr; CS Takes Over
                      </Button>
                    </div>
                  </div>
                )}

                {/* Sarah Cancellation Risk (Red) -> Saved or Cancelled */}
                {enquiry.status === 'sarah_cancellation_risk' && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 space-y-3">
                    <h3 className="font-semibold text-sm text-rose-900 flex items-center gap-1.5">
                      <ShieldAlert
                        className="h-4 w-4 text-rose-600"
                        aria-hidden="true"
                      />
                      Customer Success Owns Cancellation Risk
                    </h3>
                    {enquiry.cancellationDocId && (
                      <p className="text-xs text-rose-800">
                        Linked Cancellation Ticket:{' '}
                        <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded border border-rose-200">
                          {enquiry.cancellationDocId}
                        </code>
                      </p>
                    )}
                    <Textarea
                      value={actionNotes}
                      onChange={(e) => setActionNotes(e.target.value)}
                      placeholder="Resolution notes (Saved or Cancelled)..."
                      rows={2}
                      className="bg-white text-sm"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        disabled={busy}
                        onClick={() => patchStatus('saved', 'Saved (Same Rate)')}
                      >
                        Mark Saved
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() =>
                          patchStatus('cancelled', 'Processed for Cancellation')
                        }
                      >
                        Mark Cancelled
                      </Button>
                    </div>
                  </div>
                )}

                {/* Escalate to Customer Success */}
                {enquiry.status !== 'sarah_cancellation_risk' && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Escalate to Customer Success
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Hand this enquiry over if the customer requests
                        cancellation, mentions a competitor, or declines an offer.
                      </p>
                    </div>

                    <div>
                      <Label className="text-xs font-medium text-slate-700">
                        Customer Success Assignee
                      </Label>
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

                    <div>
                      <Label
                        htmlFor="escalate-notes"
                        className="text-xs font-medium text-slate-700"
                      >
                        Escalation Notes
                      </Label>
                      <Textarea
                        id="escalate-notes"
                        value={actionNotes}
                        onChange={(e) => setActionNotes(e.target.value)}
                        placeholder="Context for Customer Success (reason, customer feedback)..."
                        rows={2}
                        className="mt-1 text-sm"
                      />
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-full border-rose-300 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                      disabled={busy}
                      onClick={() =>
                        callEndpoint(
                          `/api/accounts-enquiries/${enquiry.id}/escalate-sarah`,
                          {
                            notes:
                              actionNotes.trim() ||
                              'Escalated to Customer Success',
                            assignedCsUserEmail: selectedCsEmail,
                            assignedCsUserName:
                              csUsers.find((u) => u.email === selectedCsEmail)
                                ?.displayName || 'Sarah Hart',
                          },
                          'Escalated to Customer Success'
                        )
                      }
                    >
                      {busy && (
                        <Loader2
                          className="h-3.5 w-3.5 mr-1.5 animate-spin"
                          aria-hidden="true"
                        />
                      )}
                      Escalate to Customer Success
                    </Button>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          )}

          {/* Activity Timeline */}
          <div className="border-t border-slate-200 pt-5">
            <h3 className="font-semibold text-xs uppercase tracking-wider text-slate-600 mb-3">
              Activity Timeline
            </h3>
            <div className="border-l border-slate-200 ml-1.5 pl-4 space-y-3">
              {(enquiry.timeline || [])
                .slice()
                .reverse()
                .map((entry) => (
                  <div key={entry.id} className="relative text-xs">
                    <span
                      className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-slate-400 ring-2 ring-white"
                      aria-hidden="true"
                    />
                    <div className="flex items-baseline justify-between gap-2">
                      <strong className="text-slate-900 font-semibold">
                        {entry.action}
                      </strong>
                      <span className="text-slate-600 tabular-nums shrink-0 text-[11px]">
                        {new Date(entry.timestamp).toLocaleString('en-AU')}
                      </span>
                    </div>
                    <div className="text-slate-600 mt-0.5">By: {entry.actor}</div>
                    {entry.details && (
                      <div className="text-slate-700 mt-1 leading-relaxed">
                        {entry.details}
                      </div>
                    )}
                  </div>
                ))}
            </div>
          </div>
      </div>
    </div>
  );
}

export function EnquiryDetailDrawer({
  enquiry,
  open,
  onOpenChange,
  onUpdated,
}: EnquiryDetailDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto bg-white p-0">
        <SheetHeader className="sr-only">
          <SheetTitle>{enquiry?.companyName || 'Enquiry Details'}</SheetTitle>
          <SheetDescription>Manage accounts enquiry</SheetDescription>
        </SheetHeader>
        <EnquiryDetailPanel
          enquiry={enquiry}
          active={open}
          onUpdated={onUpdated}
        />
      </SheetContent>
    </Sheet>
  );
}
