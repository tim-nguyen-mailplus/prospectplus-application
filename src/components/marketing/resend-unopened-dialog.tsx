'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { 
  Loader2, 
  Send, 
  RefreshCw, 
  Search, 
  Users, 
  Mail, 
  EyeOff, 
  AlertCircle, 
  CheckCircle2, 
  ShieldAlert,
  Sparkles,
  ArrowRight,
  Paperclip
} from 'lucide-react';

interface EligibleRecipient {
  deliveryId: string;
  leadId?: string | null;
  franchiseeId?: string | null;
  contactId?: string | null;
  leadEmail: string;
  leadName: string;
  companyName: string;
  salesRepName?: string;
  sentAt?: string;
  waveNumber?: number;
}

interface ResendPreviewData {
  campaignId: string;
  campaignName: string;
  targetAudience: 'leads' | 'companies' | 'leads_and_companies' | 'franchisees' | 'users';
  originalSubject: string;
  currentWave: number;
  nextWave: number;
  attachments?: Array<{ name: string; url: string; size?: number }>;
  summary: {
    totalInitialDispatched: number;
    alreadyOpened: number;
    bouncedExcluded: number;
    optedOutExcluded: number;
    suppressedExcluded: number;
    eligibleUnopenedCount: number;
  };
  eligibleRecipients: EligibleRecipient[];
}

interface ResendUnopenedDialogProps {
  isOpen: boolean;
  onClose: () => void;
  campaignId: string;
  onResendSuccess?: () => void;
}

export function ResendUnopenedDialog({
  isOpen,
  onClose,
  campaignId,
  onResendSuccess
}: ResendUnopenedDialogProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState<ResendPreviewData | null>(null);
  const [customSubject, setCustomSubject] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (isOpen && campaignId) {
      fetchPreview();
    } else {
      setData(null);
      setCustomSubject('');
      setSearchQuery('');
      setExcludedIds(new Set());
    }
  }, [isOpen, campaignId]);

  const fetchPreview = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/campaigns/resend-unopened?campaignId=${encodeURIComponent(campaignId)}`);
      const result = await res.json();

      if (result.success) {
        setData(result);
        const origSub = result.originalSubject || '';
        // Pre-fill with smart default subject
        if (origSub && !origSub.toLowerCase().startsWith('reminder:')) {
          setCustomSubject(`Reminder: ${origSub}`);
        } else {
          setCustomSubject(origSub || 'Follow-up regarding your MailPlus service');
        }
      } else {
        toast({
          variant: 'destructive',
          title: 'Unable to Load Resend Preview',
          description: result.message || 'Could not verify unopened recipient pool.'
        });
        onClose();
      }
    } catch (err: any) {
      console.error('Error fetching resend preview:', err);
      toast({
        variant: 'destructive',
        title: 'Network Error',
        description: err.message || 'Failed to connect to resend preview engine.'
      });
      onClose();
    } finally {
      setLoading(false);
    }
  };

  // Filter recipients by search query
  const filteredRecipients = useMemo(() => {
    if (!data?.eligibleRecipients) return [];
    if (!searchQuery.trim()) return data.eligibleRecipients;

    const query = searchQuery.toLowerCase().trim();
    return data.eligibleRecipients.filter(r => 
      (r.leadName && r.leadName.toLowerCase().includes(query)) ||
      (r.leadEmail && r.leadEmail.toLowerCase().includes(query)) ||
      (r.companyName && r.companyName.toLowerCase().includes(query)) ||
      (r.salesRepName && r.salesRepName.toLowerCase().includes(query))
    );
  }, [data, searchQuery]);

  const toggleSelectRecipient = (deliveryId: string) => {
    setExcludedIds(prev => {
      const updated = new Set(prev);
      if (updated.has(deliveryId)) {
        updated.delete(deliveryId);
      } else {
        updated.add(deliveryId);
      }
      return updated;
    });
  };

  const handleSelectAll = (select: boolean) => {
    if (select) {
      setExcludedIds(new Set());
    } else {
      if (data?.eligibleRecipients) {
        setExcludedIds(new Set(data.eligibleRecipients.map(r => r.deliveryId)));
      }
    }
  };

  const totalEligible = data?.eligibleRecipients?.length || 0;
  const netSelectedCount = Math.max(0, totalEligible - excludedIds.size);

  const applySubjectPreset = (preset: 'reminder' | 'followup' | 'original') => {
    if (!data?.originalSubject) return;
    const cleanOrig = data.originalSubject.replace(/^(reminder:\s*|\[follow-up\]\s*)/i, '').trim();
    if (preset === 'reminder') {
      setCustomSubject(`Reminder: ${cleanOrig}`);
    } else if (preset === 'followup') {
      setCustomSubject(`[Follow-Up] ${cleanOrig}`);
    } else {
      setCustomSubject(cleanOrig);
    }
  };

  const handleExecuteResend = async () => {
    if (!campaignId) return;

    if (!customSubject.trim()) {
      toast({
        variant: 'destructive',
        title: 'Subject Line Required',
        description: 'Please specify an email subject line for the resend wave.'
      });
      return;
    }

    if (netSelectedCount === 0) {
      toast({
        variant: 'destructive',
        title: 'No Recipients Selected',
        description: 'You must select at least one recipient to receive the resend.'
      });
      return;
    }

    setSubmitting(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const idToken = await user.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      }
      const res = await fetch('/api/campaigns/resend-unopened', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          campaignId,
          customSubject: customSubject.trim(),
          excludedParentDeliveryIds: Array.from(excludedIds)
        })
      });

      const result = await res.json();

      if (result.success) {
        toast({
          title: 'Resend Dispatched Successfully',
          description: `Wave ${result.waveNumber || 2} dispatched to ${result.metrics?.delivered ?? netSelectedCount} unopened recipient(s).`
        });
        if (onResendSuccess) onResendSuccess();
        onClose();
      } else {
        toast({
          variant: 'destructive',
          title: 'Resend Failed',
          description: result.message || 'System encountered an error during dispatch.'
        });
      }
    } catch (err: any) {
      console.error('Error dispatching resend:', err);
      toast({
        variant: 'destructive',
        title: 'Dispatch Error',
        description: err.message || 'Unexpected network error during dispatch.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open && !submitting) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
        {/* Header */}
        <DialogHeader className="p-6 pb-4 bg-gradient-to-r from-slate-900 to-[#095c7b] text-white">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-white/10 rounded-lg text-white">
              <RefreshCw className="h-5 w-5" />
            </span>
            <div>
              <DialogTitle className="text-lg font-bold text-white flex items-center gap-2">
                Resend Campaign to Unopened Recipients
                {data && (
                  <Badge variant="outline" className="border-white/30 text-white bg-white/10 text-xs">
                    Wave {data.nextWave}
                  </Badge>
                )}
              </DialogTitle>
              <DialogDescription className="text-slate-200 text-xs mt-0.5">
                Target recipients who did not open the previous email wave with independent open &amp; button click tracking.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-[#095c7b]" />
            <p className="text-sm font-medium text-slate-600">Analyzing campaign deliveries and unopened pool...</p>
          </div>
        ) : !data ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No campaign data available.
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {/* Audience Summary Metrics */}
            <div className="grid grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border rounded-lg flex flex-col">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Initial Sent</span>
                <span className="text-lg font-bold text-slate-800 mt-0.5">{data.summary.totalInitialDispatched}</span>
                <span className="text-[10px] text-muted-foreground mt-0.5">Total contacts</span>
              </div>

              <div className="p-3 bg-emerald-50/60 border border-emerald-100 rounded-lg flex flex-col">
                <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">Opened</span>
                <span className="text-lg font-bold text-emerald-800 mt-0.5">{data.summary.alreadyOpened}</span>
                <span className="text-[10px] text-emerald-600 mt-0.5">Excluded (Already read)</span>
              </div>

              <div className="p-3 bg-slate-50 border rounded-lg flex flex-col">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Excluded</span>
                <span className="text-lg font-bold text-slate-700 mt-0.5">
                  {data.summary.bouncedExcluded + data.summary.optedOutExcluded + data.summary.suppressedExcluded}
                </span>
                <span className="text-[10px] text-muted-foreground mt-0.5">Bounces &amp; Opt-outs</span>
              </div>

              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex flex-col">
                <span className="text-[11px] font-semibold text-blue-700 uppercase tracking-wider">Net to Resend</span>
                <span className="text-lg font-bold text-blue-900 mt-0.5">{netSelectedCount}</span>
                <span className="text-[10px] text-blue-600 mt-0.5 font-medium">Of {totalEligible} eligible</span>
              </div>
            </div>

            {/* Subject Line Customization */}
            <div className="space-y-2 bg-slate-50/70 p-4 border rounded-lg">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-[#095c7b]" />
                  Resend Subject Line
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 mr-1">Quick Presets:</span>
                  <button
                    type="button"
                    onClick={() => applySubjectPreset('reminder')}
                    className="text-[10px] font-semibold px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    Reminder: ...
                  </button>
                  <button
                    type="button"
                    onClick={() => applySubjectPreset('followup')}
                    className="text-[10px] font-semibold px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    [Follow-Up] ...
                  </button>
                  <button
                    type="button"
                    onClick={() => applySubjectPreset('original')}
                    className="text-[10px] font-semibold px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    Original
                  </button>
                </div>
              </div>

              <Input
                value={customSubject}
                onChange={e => setCustomSubject(e.target.value)}
                placeholder="Enter email subject line for follow-up wave..."
                className="bg-white font-medium text-sm"
              />
              <p className="text-[11px] text-slate-500 italic">
                Tip: Adding &quot;Reminder:&quot; or a fresh subject angle significantly increases re-open rates.
              </p>

              {data.attachments && data.attachments.length > 0 && (
                <div className="bg-emerald-50/90 border border-emerald-200 rounded-lg p-2.5 text-xs text-emerald-900 flex items-center justify-between mt-2">
                  <div className="flex items-center gap-2 truncate">
                    <Paperclip className="h-4 w-4 text-emerald-700 shrink-0" />
                    <div className="truncate">
                      <span className="font-semibold">
                        Campaign Attachments Preserved ({data.attachments.length}):
                      </span>{' '}
                      <span className="text-emerald-800">
                        {data.attachments.map(a => a.name).join(', ')}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold bg-emerald-200/70 text-emerald-900 px-2 py-0.5 rounded-full shrink-0">
                    Included in Resend
                  </span>
                </div>
              )}
            </div>

            {/* Recipient Review & Filter Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Eligible Unopened Recipients ({filteredRecipients.length})
                  </span>
                  <span className="text-xs text-muted-foreground">
                    ({netSelectedCount} selected)
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative w-56">
                    <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      placeholder="Search recipient or company..."
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      className="h-8 pl-8 text-xs bg-white"
                    />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleSelectAll(excludedIds.size > 0)}
                    className="h-8 text-xs px-2.5"
                  >
                    {excludedIds.size === 0 ? 'Deselect All' : 'Select All'}
                  </Button>
                </div>
              </div>

              {/* Table */}
              <div className="border rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                {filteredRecipients.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground italic">
                    {searchQuery ? 'No recipients match your search filter.' : 'No eligible recipients found.'}
                  </div>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 border-b sticky top-0 text-[10px] uppercase font-bold text-slate-500">
                      <tr>
                        <th className="p-2.5 pl-3 w-8">
                          <Checkbox
                            checked={excludedIds.size === 0 && totalEligible > 0}
                            onCheckedChange={checked => handleSelectAll(!!checked)}
                            aria-label="Select all"
                          />
                        </th>
                        <th className="p-2.5">Recipient</th>
                        <th className="p-2.5">Company</th>
                        <th className="p-2.5">Sales Rep / AM</th>
                        <th className="p-2.5 text-right pr-3">Previous Wave</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {filteredRecipients.map(r => {
                        const isExcluded = excludedIds.has(r.deliveryId);
                        const isSelected = !isExcluded;

                        return (
                          <tr 
                            key={r.deliveryId} 
                            onClick={() => toggleSelectRecipient(r.deliveryId)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'hover:bg-slate-50' : 'bg-slate-50/50 opacity-60'
                            }`}
                          >
                            <td className="p-2.5 pl-3" onClick={e => e.stopPropagation()}>
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => toggleSelectRecipient(r.deliveryId)}
                              />
                            </td>
                            <td className="p-2.5 font-medium text-slate-800">
                              <div className="flex flex-col">
                                <span>{r.leadName}</span>
                                <span className="text-[10px] text-muted-foreground font-mono">{r.leadEmail}</span>
                              </div>
                            </td>
                            <td className="p-2.5 text-slate-700">{r.companyName || '-'}</td>
                            <td className="p-2.5 text-slate-600">{r.salesRepName || '-'}</td>
                            <td className="p-2.5 text-right pr-3 font-mono text-[10px] text-muted-foreground">
                              Wave {r.waveNumber || 1}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {/* Tracking Assurance Note */}
            <div className="p-3 bg-blue-50/60 border border-blue-200/70 rounded-lg flex items-start gap-2 text-xs text-blue-900">
              <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold">Independent Signal Tracking:</strong> Each resend email will be assigned a distinct delivery tracking ID with dedicated open pixel and button click links. You will be able to monitor Wave {data.nextWave} opens and button engagements separately in Campaign Analytics.
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <DialogFooter className="p-4 bg-slate-50 border-t flex items-center justify-between sm:justify-between w-full">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={submitting}
            className="text-xs text-slate-600"
          >
            Cancel
          </Button>

          <Button
            type="button"
            onClick={handleExecuteResend}
            disabled={submitting || loading || netSelectedCount === 0 || !data}
            className="bg-[#095c7b] hover:bg-[#074b64] text-white text-xs gap-1.5 px-4 h-9"
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Dispatching Wave {data?.nextWave || 2}...
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                Confirm &amp; Resend ({netSelectedCount} Recipient{netSelectedCount === 1 ? '' : 's'})
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
