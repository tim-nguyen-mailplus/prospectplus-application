'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { invokeAiFlow } from '@/lib/ai-client';
import type { RetentionCoachResult } from '@/lib/churn-risk-types';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Sparkles,
} from 'lucide-react';

export interface RetentionCoachPanelProps {
  leadId: string;
  companyName: string;
  notes?: string;
  existingThemeId?: string;
  existingWhyId?: string;
  existingReasonId?: string;
  defaultExpanded?: boolean;
  onApplySuggestions?: (suggestions: {
    themeId: string;
    whyId: string;
    reasonId: string;
    saveStrategy: string;
  }) => void;
}

const INTENT_LABELS: Record<string, { label: string; className: string }> = {
  genuinely_closing: {
    label: 'Genuinely Closing / Non-Saveable',
    className: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  price_shopping: {
    label: 'Price-Shopping (Saveable)',
    className: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  service_issue: {
    label: 'Service Issue (Saveable)',
    className: 'bg-red-100 text-red-800 border-red-200',
  },
  temporarily_paused: {
    label: 'Temporarily Paused',
    className: 'bg-sky-100 text-sky-800 border-sky-200',
  },
  unclear: {
    label: 'Intent Unclear',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export function RetentionCoachPanel({
  leadId,
  companyName,
  notes,
  existingThemeId,
  existingWhyId,
  existingReasonId,
  defaultExpanded = false,
  onApplySuggestions,
}: RetentionCoachPanelProps) {
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [loading, setLoading] = useState(false);
  const [coach, setCoach] = useState<RetentionCoachResult | null>(null);

  const handleAnalyze = async () => {
    setExpanded(true);
    setLoading(true);
    try {
      const res = await invokeAiFlow<{ coach: RetentionCoachResult; error?: string }>(
        'runCancellationRetentionCoach',
        {
          leadId,
          companyName,
          notes: notes || '',
          existingThemeId: existingThemeId || '',
          existingWhyId: existingWhyId || '',
          existingReasonId: existingReasonId || '',
        }
      );
      setCoach(res.coach);
    } catch (err: any) {
      toast({
        title: 'Retention Coach failed',
        description: err?.message || 'Unable to analyze call and ticket history.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const intentMeta = coach
    ? INTENT_LABELS[coach.intentClassification] || INTENT_LABELS.unclear
    : null;

  return (
    <div className="rounded-xl border border-[#095c7b]/25 bg-[#eef6f8]/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-2 text-left text-xs font-semibold text-[#095c7b]"
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          <span>AI Retention Coach (Call Transcripts &amp; Ticket History)</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={handleAnalyze}
          className="h-7 text-xs bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-sky-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              Analyzing...
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5 mr-1.5" />
              {coach ? 'Re-Analyze History' : 'Analyze Call & Ticket History'}
            </>
          )}
        </Button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-3 text-xs">
          {!coach && !loading && (
            <p className="text-slate-600">
              Click <strong>Analyze Call &amp; Ticket History</strong> to summarize transcripts &amp; tickets,
              detect whether {companyName} is genuinely closing or price-shopping, auto-suggest reason codes,
              and draft a save script or win-back email.
            </p>
          )}

          {coach && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {intentMeta && (
                  <Badge className={intentMeta.className}>
                    {intentMeta.label} ({coach.intentConfidence} Confidence)
                  </Badge>
                )}
              </div>

              <div className="rounded-lg bg-white p-3 border border-slate-200 text-slate-700 space-y-2">
                <p className="font-medium text-slate-900">{coach.summary}</p>
                {coach.intentEvidence.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                    {coach.intentEvidence.map((ev, i) => (
                      <li key={i}>{ev}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg bg-white p-3 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-semibold uppercase text-slate-500">
                    Suggested Classification &amp; Strategy
                  </div>
                  <div className="text-slate-800 font-medium">
                    {[coach.suggestedThemeName, coach.suggestedWhyName, coach.suggestedReasonName]
                      .filter(Boolean)
                      .join(' → ') || 'No hierarchy match'}
                  </div>
                  <div className="text-slate-600">
                    Strategy: <span className="font-medium">{coach.suggestedSaveStrategy}</span>
                  </div>
                </div>

                {onApplySuggestions && coach.suggestedThemeId && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onApplySuggestions({
                        themeId: coach.suggestedThemeId,
                        whyId: coach.suggestedWhyId,
                        reasonId: coach.suggestedReasonId,
                        saveStrategy: coach.suggestedSaveStrategy,
                      });
                      toast({
                        title: 'Applied AI suggestions',
                        description: 'Cancellation reason codes and save strategy updated.',
                      });
                    }}
                    className="h-7 text-xs bg-[#1A3D33] hover:bg-[#2A4E43] text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                    Apply Reason &amp; Strategy
                  </Button>
                )}
              </div>

              <Tabs defaultValue="script" className="w-full">
                <TabsList className="grid w-full grid-cols-2 h-8">
                  <TabsTrigger value="script" className="text-xs">
                    Save Call Script
                  </TabsTrigger>
                  <TabsTrigger value="email" className="text-xs">
                    Win-Back Email
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="script" className="mt-2">
                  <div className="rounded-lg bg-white p-3 border border-slate-200 space-y-2">
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 text-[11px]"
                        onClick={() => {
                          navigator.clipboard.writeText(coach.saveScript);
                          toast({ title: 'Copied save script' });
                        }}
                      >
                        <Copy className="h-3 w-3 mr-1" />
                        Copy Script
                      </Button>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-700 leading-relaxed">
                      {coach.saveScript}
                    </p>
                  </div>
                </TabsContent>
                <TabsContent value="email" className="mt-2">
                  <div className="rounded-lg bg-white p-3 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        Subject: {coach.winBackEmailSubject}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 text-[11px]"
                        onClick={() => {
                          navigator.clipboard.writeText(
                            `Subject: ${coach.winBackEmailSubject}\n\n${coach.winBackEmailBody}`
                          );
                          toast({ title: 'Copied win-back email' });
                        }}
                      >
                        <Copy className="h-3 w-3 mr-1" />
                        Copy Email
                      </Button>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-700 leading-relaxed">
                      {coach.winBackEmailBody}
                    </p>
                  </div>
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
      )}
    </div>
  );
}
