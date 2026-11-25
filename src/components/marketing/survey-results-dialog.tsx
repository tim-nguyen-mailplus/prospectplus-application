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
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import {
  BarChart3,
  Download,
  Loader2,
  MessageSquare,
  Users,
  Star,
  Search,
  MailOpen,
  MousePointerClick,
  Sparkles,
  Bell,
} from 'lucide-react';
import { SurveyDocument, SurveyInvite, SurveyResponseDocument } from '@/lib/survey-types';

interface SurveyResultsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  survey: SurveyDocument | null;
  getAuthHeaders: () => Promise<HeadersInit>;
}

interface AiSummaryResult {
  overallSentiment: 'Positive' | 'Mixed' | 'Negative';
  executiveSummary: string;
  keyThemes: Array<{ theme: string; mentions: string; summary: string }>;
  topConcerns: string[];
  recommendedActions: string[];
}

export function SurveyResultsDialog({
  open,
  onOpenChange,
  survey,
  getAuthHeaders,
}: SurveyResultsDialogProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [responses, setResponses] = useState<SurveyResponseDocument[]>([]);
  const [invites, setInvites] = useState<SurveyInvite[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [trackingSearch, setTrackingSearch] = useState('');
  const [trackingStatusFilter, setTrackingStatusFilter] = useState('all');

  // Segment cross-tab filters
  const [segmentAudience, setSegmentAudience] = useState('all');
  const [segmentFranchisee, setSegmentFranchisee] = useState('all');

  // Remind non-responders
  const [reminding, setReminding] = useState(false);

  // AI Summary
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState<AiSummaryResult | null>(null);

  useEffect(() => {
    if (!open || !survey) return;
    let cancelled = false;
    setAiSummary(null);
    setSegmentAudience('all');
    setSegmentFranchisee('all');
    const loadResults = async () => {
      setLoading(true);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/marketing/surveys/${survey.id}`, { headers });
        const data = await res.json();
        if (!cancelled && res.ok && data.success) {
          setResponses(data.responses || []);
          setInvites(data.invites || []);
        }
      } catch (err) {
        console.error('Failed to load survey results:', err);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: 'Could not load survey responses.',
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadResults();
    return () => {
      cancelled = true;
    };
  }, [open, survey, getAuthHeaders, toast]);

  const totalSent = Math.max(survey?.stats?.totalSent || 0, invites.length);
  const emailOpenedCount = useMemo(
    () =>
      invites.filter(
        (i) => i.emailOpenedAt || i.status === 'email_opened' || i.status === 'opened' || i.status === 'completed'
      ).length,
    [invites]
  );
  const surveyOpenedCount = useMemo(
    () => invites.filter((i) => i.surveyOpenedAt || i.status === 'opened' || i.status === 'completed').length,
    [invites]
  );
  const totalResponses = responses.length;
  const incompleteInvitesCount = useMemo(
    () => invites.filter((i) => i.status !== 'completed' && i.recipientEmail).length,
    [invites]
  );

  const emailOpenRate = totalSent > 0 ? Math.round((emailOpenedCount / totalSent) * 100) : 0;
  const surveyOpenRate = totalSent > 0 ? Math.round((surveyOpenedCount / totalSent) * 100) : 0;
  const responseRate = totalSent > 0 ? Math.round((totalResponses / totalSent) * 100) : 0;

  const uniqueFranchisees = useMemo(() => {
    const set = new Set<string>();
    responses.forEach((r) => {
      if (r.franchiseeName) set.add(r.franchiseeName);
    });
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
    );
  }, [responses]);

  const segmentedResponses = useMemo(() => {
    return responses.filter((r) => {
      if (segmentAudience !== 'all' && r.recipientType !== segmentAudience) return false;
      if (segmentFranchisee !== 'all' && r.franchiseeName !== segmentFranchisee) return false;
      return true;
    });
  }, [responses, segmentAudience, segmentFranchisee]);

  const filteredResponses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return segmentedResponses;
    return segmentedResponses.filter((r) => {
      const hay = [
        r.recipientName,
        r.recipientEmail,
        r.companyName,
        r.franchiseeName,
        r.recipientType,
        JSON.stringify(r.answers),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [segmentedResponses, searchTerm]);

  const filteredInvites = useMemo(() => {
    return invites.filter((inv) => {
      if (trackingStatusFilter !== 'all') {
        if (trackingStatusFilter === 'not_opened' && inv.status !== 'sent') return false;
        if (trackingStatusFilter === 'email_opened' && !inv.emailOpenedAt && inv.status !== 'email_opened') {
          return false;
        }
        if (trackingStatusFilter === 'opened' && !inv.surveyOpenedAt && inv.status !== 'opened') {
          return false;
        }
        if (trackingStatusFilter === 'completed' && inv.status !== 'completed') return false;
      }
      if (trackingSearch.trim()) {
        const q = trackingSearch.trim().toLowerCase();
        const hay = `${inv.recipientName} ${inv.recipientEmail} ${inv.companyName || ''} ${inv.franchiseeName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [invites, trackingSearch, trackingStatusFilter]);

  const handleRemindNonResponders = async () => {
    if (!survey || incompleteInvitesCount === 0) return;
    setReminding(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/marketing/surveys/${survey.id}/remind`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'incomplete' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to send reminders');
      toast({ title: 'Reminders sent', description: data.message });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Reminder failed', description: err.message });
    } finally {
      setReminding(false);
    }
  };

  const handleGenerateAiSummary = async () => {
    if (!survey || responses.length === 0) return;
    setAiLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/marketing/surveys/${survey.id}/ai-summary`, {
        method: 'POST',
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to analyze responses');
      setAiSummary(data.summary);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'AI Analysis failed', description: err.message });
    } finally {
      setAiLoading(false);
    }
  };

  const escapeCsv = (val: unknown) => {
    const s =
      typeof val === 'object' && val !== null && !Array.isArray(val)
        ? JSON.stringify(val)
        : Array.isArray(val)
          ? val.join('; ')
          : String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const exportResponsesCsv = () => {
    if (!survey || segmentedResponses.length === 0) return;
    const headers = [
      'Submitted At',
      'Audience Type',
      'Name',
      'Email',
      'Company',
      'Franchisee',
      ...(survey.questions || []).map((q) => q.title),
    ];

    const rows = segmentedResponses.map((r) => [
      r.submittedAt ? new Date(r.submittedAt).toLocaleString() : '',
      r.recipientType || 'anonymous',
      r.recipientName || 'Anonymous',
      r.recipientEmail || '',
      r.companyName || '',
      r.franchiseeName || '',
      ...(survey.questions || []).map((q) => r.answers?.[q.id] ?? ''),
    ]);

    const csv = [headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${survey.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}_responses.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportTrackingCsv = () => {
    if (!survey || invites.length === 0) return;
    const headers = [
      'Recipient Name',
      'Email',
      'Audience Type',
      'Company / Franchisee',
      'Status',
      'Sent At',
      'Email Opened At',
      'Email Open Count',
      'Survey Link Opened At',
      'Completed At',
      'Reminders Sent',
    ];
    const rows = invites.map((inv) => [
      inv.recipientName,
      inv.recipientEmail,
      inv.recipientType,
      inv.companyName || inv.franchiseeName || '',
      inv.status,
      inv.sentAt ? new Date(inv.sentAt).toLocaleString() : '',
      inv.emailOpenedAt ? new Date(inv.emailOpenedAt).toLocaleString() : '',
      inv.emailOpenCount || 0,
      inv.surveyOpenedAt ? new Date(inv.surveyOpenedAt).toLocaleString() : '',
      inv.completedAt ? new Date(inv.completedAt).toLocaleString() : '',
      inv.reminderCount || 0,
    ]);
    const csv = [headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${survey.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}_tracking.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getInviteStatusBadge = (inv: SurveyInvite) => {
    if (inv.status === 'completed') {
      return <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Completed</Badge>;
    }
    if (inv.status === 'opened') {
      return <Badge className="bg-indigo-100 text-indigo-800 hover:bg-indigo-100">Survey Opened</Badge>;
    }
    if (inv.status === 'email_opened') {
      return <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">Email Opened</Badge>;
    }
    return <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100">Sent (Unopened)</Badge>;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col bg-white p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-200 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <DialogTitle className="text-xl text-[#1A3D33] flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#095c7b]" />
                {survey?.title} — Reporting & Tracking
              </DialogTitle>
              <DialogDescription className="text-slate-600 mt-1">
                Track email opens, survey link visits, completions, segment breakdowns, and AI insights.
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportTrackingCsv}
                disabled={invites.length === 0}
                className="gap-1.5"
              >
                <Download className="h-4 w-4" /> Tracking CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportResponsesCsv}
                disabled={segmentedResponses.length === 0}
                className="gap-1.5"
              >
                <Download className="h-4 w-4" /> Responses CSV
              </Button>
            </div>
          </div>
        </DialogHeader>

        {loading ? (
          <div className="flex-1 flex items-center justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" />
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* 4-Stage Funnel KPI Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 px-6 py-4 bg-slate-50/70 border-b border-slate-200 shrink-0">
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-[#095c7b]" /> Total Sent
                </div>
                <div className="text-2xl font-semibold text-slate-900 mt-1">{totalSent}</div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <MailOpen className="h-3.5 w-3.5 text-blue-600" /> Email Opened
                </div>
                <div className="text-2xl font-semibold text-slate-900 mt-1">
                  {emailOpenedCount}
                  <span className="text-xs font-normal text-slate-500 ml-1.5">({emailOpenRate}%)</span>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <MousePointerClick className="h-3.5 w-3.5 text-indigo-600" /> Survey Opened
                </div>
                <div className="text-2xl font-semibold text-slate-900 mt-1">
                  {surveyOpenedCount}
                  <span className="text-xs font-normal text-slate-500 ml-1.5">({surveyOpenRate}%)</span>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> Completed
                </div>
                <div className="text-2xl font-semibold text-slate-900 mt-1">
                  {totalResponses}
                  <span className="text-xs font-normal text-slate-500 ml-1.5">({responseRate}%)</span>
                </div>
              </div>
            </div>

            <Tabs defaultValue="summary" className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="px-6 pt-3 border-b border-slate-100 shrink-0 flex flex-wrap items-center justify-between gap-2">
                <TabsList className="bg-slate-100">
                  <TabsTrigger value="summary">Question Breakdown</TabsTrigger>
                  <TabsTrigger value="tracking">Recipient Tracking ({invites.length})</TabsTrigger>
                  <TabsTrigger value="individual">Individual Responses ({segmentedResponses.length})</TabsTrigger>
                  <TabsTrigger value="ai" className="gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#095c7b]" /> AI Insights
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="summary" className="flex-1 overflow-y-auto px-6 py-5 space-y-5 mt-0">
                {/* Cross-tab Segment Filters */}
                {responses.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600">Segment by Audience</label>
                      <SearchableSelect
                        value={segmentAudience}
                        onValueChange={setSegmentAudience}
                        sortAlphabetically={false}
                      >
                        <SearchableSelectItem value="all">All Audiences ({responses.length})</SearchableSelectItem>
                        <SearchableSelectItem value="customer">Customers</SearchableSelectItem>
                        <SearchableSelectItem value="lead">Leads</SearchableSelectItem>
                        <SearchableSelectItem value="franchisee">Franchisees</SearchableSelectItem>
                        <SearchableSelectItem value="anonymous">Anonymous / Public Link</SearchableSelectItem>
                      </SearchableSelect>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-600">Segment by Franchisee</label>
                      <SearchableSelect
                        value={segmentFranchisee}
                        onValueChange={setSegmentFranchisee}
                      >
                        <SearchableSelectItem value="all">All Franchisees</SearchableSelectItem>
                        {uniqueFranchisees.map((f) => (
                          <SearchableSelectItem key={f} value={f}>
                            {f}
                          </SearchableSelectItem>
                        ))}
                      </SearchableSelect>
                    </div>
                  </div>
                )}

                {segmentedResponses.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-sm">
                    No responses match the selected segment.
                  </div>
                ) : (
                  (survey?.questions || []).map((q, idx) => {
                    const qAnswers = segmentedResponses
                      .map((r) => r.answers?.[q.id])
                      .filter((v) => v !== undefined && v !== null && v !== '');

                    return (
                      <div key={q.id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold text-slate-800">
                              {idx + 1}. {q.title}
                            </h4>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {qAnswers.length} response{qAnswers.length === 1 ? '' : 's'}
                            </p>
                          </div>
                        </div>

                        {(q.type === 'rating' || q.type === 'nps') && (() => {
                          const nums = qAnswers
                            .map((v) => Number(v))
                            .filter((n) => !Number.isNaN(n));
                          const avg = nums.length
                            ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1)
                            : '—';

                          if (q.type === 'nps') {
                            const promoters = nums.filter((n) => n >= 9).length;
                            const passives = nums.filter((n) => n >= 7 && n <= 8).length;
                            const detractors = nums.filter((n) => n <= 6).length;
                            const npsScore = nums.length
                              ? Math.round(((promoters - detractors) / nums.length) * 100)
                              : 0;
                            return (
                              <div className="flex flex-wrap items-center gap-4 pt-1">
                                <div className="px-4 py-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                                  <div className="text-[11px] font-semibold uppercase">NPS Score</div>
                                  <div className="text-2xl font-bold">{npsScore}</div>
                                </div>
                                <div className="text-xs space-y-1 text-slate-600">
                                  <div>Average: <strong>{avg} / 10</strong></div>
                                  <div className="flex gap-3">
                                    <span className="text-emerald-700">Promoters (9–10): {promoters}</span>
                                    <span className="text-amber-700">Passives (7–8): {passives}</span>
                                    <span className="text-rose-700">Detractors (0–6): {detractors}</span>
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div className="flex items-center gap-3 pt-1">
                              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                                <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
                                <span className="text-lg font-bold">{avg}</span>
                                <span className="text-xs text-amber-700">/ 5</span>
                              </div>
                            </div>
                          );
                        })()}

                        {(q.type === 'multiple_choice' ||
                          q.type === 'checkboxes' ||
                          q.type === 'dropdown' ||
                          q.type === 'yes_no') && (() => {
                          const counts: Record<string, number> = {};
                          const opts = q.type === 'yes_no' ? ['Yes', 'No'] : q.options || [];
                          opts.forEach((o) => {
                            counts[o] = 0;
                          });
                          qAnswers.forEach((val) => {
                            if (Array.isArray(val)) {
                              val.forEach((v) => {
                                counts[v] = (counts[v] || 0) + 1;
                              });
                            } else {
                              const s = String(val);
                              counts[s] = (counts[s] || 0) + 1;
                            }
                          });
                          const denom = qAnswers.length || 1;
                          return (
                            <div className="space-y-2 pt-1">
                              {Object.entries(counts).map(([label, count]) => {
                                const pct = Math.round((count / denom) * 100);
                                return (
                                  <div key={label} className="space-y-1">
                                    <div className="flex justify-between text-xs text-slate-700">
                                      <span>{label}</span>
                                      <span className="font-semibold">
                                        {count} ({pct}%)
                                      </span>
                                    </div>
                                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                                      <div
                                        className="h-full bg-[#095c7b] rounded-full transition-all"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}

                        {q.type === 'ranking' && (() => {
                          const scoreTotals: Record<string, number> = {};
                          const rankCounts: Record<string, number> = {};
                          qAnswers.forEach((val) => {
                            if (Array.isArray(val)) {
                              val.forEach((item, pos) => {
                                const pts = val.length - pos;
                                scoreTotals[item] = (scoreTotals[item] || 0) + pts;
                                rankCounts[item] = (rankCounts[item] || 0) + 1;
                              });
                            }
                          });
                          const sorted = Object.entries(scoreTotals).sort((a, b) => b[1] - a[1]);
                          return (
                            <div className="space-y-1.5 pt-1">
                              {sorted.map(([item, score], rIdx) => (
                                <div key={item} className="flex items-center justify-between text-xs p-2 rounded bg-slate-50">
                                  <span className="font-medium text-slate-800">
                                    #{rIdx + 1} {item}
                                  </span>
                                  <span className="text-slate-500">
                                    Score: {score} ({rankCounts[item]} votes)
                                  </span>
                                </div>
                              ))}
                            </div>
                          );
                        })()}

                        {q.type === 'matrix' && (
                          <div className="overflow-x-auto pt-1">
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="border-b border-slate-200 text-slate-500">
                                  <th className="text-left py-1.5 pr-3 font-medium">Item</th>
                                  {(q.columns || []).map((col) => (
                                    <th key={col} className="text-center py-1.5 px-2 font-medium">
                                      {col}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {(q.rows || []).map((row) => (
                                  <tr key={row} className="border-b border-slate-100">
                                    <td className="py-2 pr-3 font-medium text-slate-700">{row}</td>
                                    {(q.columns || []).map((col) => {
                                      const cnt = qAnswers.filter(
                                        (v) => typeof v === 'object' && !Array.isArray(v) && (v as Record<string, string>)[row] === col
                                      ).length;
                                      return (
                                        <td key={col} className="text-center py-2 px-2 text-slate-700">
                                          {cnt}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {(q.type === 'short_text' || q.type === 'long_text' || q.type === 'date') && (
                          <div className="space-y-2 max-h-48 overflow-y-auto pt-1">
                            {qAnswers.length === 0 ? (
                              <p className="text-xs text-slate-400 italic">No responses yet.</p>
                            ) : (
                              segmentedResponses
                                .filter((r) => r.answers?.[q.id])
                                .map((r) => (
                                  <div
                                    key={r.id}
                                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs text-slate-700"
                                  >
                                    <p>&ldquo;{String(r.answers[q.id])}&rdquo;</p>
                                    <p className="text-[11px] text-slate-400 mt-1">
                                      — {r.recipientName || 'Anonymous'}
                                      {r.companyName ? ` (${r.companyName})` : ''}
                                    </p>
                                  </div>
                                ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </TabsContent>

              <TabsContent value="tracking" className="flex-1 flex flex-col min-h-0 px-6 py-4 space-y-3 mt-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
                    <div className="sm:col-span-2 relative">
                      <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
                      <Input
                        value={trackingSearch}
                        onChange={(e) => setTrackingSearch(e.target.value)}
                        placeholder="Search recipient by name, email, company, or franchisee..."
                        className="pl-9 h-9"
                      />
                    </div>
                    <SearchableSelect
                      value={trackingStatusFilter}
                      onValueChange={setTrackingStatusFilter}
                      sortAlphabetically={false}
                    >
                      <SearchableSelectItem value="all">All Statuses</SearchableSelectItem>
                      <SearchableSelectItem value="completed">Completed</SearchableSelectItem>
                      <SearchableSelectItem value="opened">Survey Opened</SearchableSelectItem>
                      <SearchableSelectItem value="email_opened">Email Opened</SearchableSelectItem>
                      <SearchableSelectItem value="not_opened">Sent (Unopened)</SearchableSelectItem>
                    </SearchableSelect>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    onClick={handleRemindNonResponders}
                    disabled={reminding || incompleteInvitesCount === 0}
                    className="bg-[#095c7b] hover:bg-[#074860] text-white shrink-0 h-9"
                  >
                    {reminding ? (
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    ) : (
                      <Bell className="h-4 w-4 mr-1.5" />
                    )}
                    Remind Non-Responders ({incompleteInvitesCount})
                  </Button>
                </div>

                <div className="flex-1 overflow-y-auto border border-slate-200 rounded-xl">
                  {filteredInvites.length === 0 ? (
                    <div className="text-center py-12 text-slate-500 text-sm">
                      No recipient tracking records match your filter.
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-slate-50">
                          <TableHead>Recipient</TableHead>
                          <TableHead>Audience</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Sent</TableHead>
                          <TableHead>Email Opened</TableHead>
                          <TableHead>Survey Opened</TableHead>
                          <TableHead>Completed</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredInvites.map((inv) => (
                          <TableRow key={inv.id}>
                            <TableCell>
                              <div className="font-medium text-sm text-slate-900">{inv.recipientName}</div>
                              <div className="text-xs text-slate-500">{inv.recipientEmail || inv.recipientPhone}</div>
                              {(inv.companyName || inv.franchiseeName) && (
                                <div className="text-[11px] text-slate-400">
                                  {inv.companyName || inv.franchiseeName}
                                </div>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="capitalize text-[11px]">
                                {inv.recipientType}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {getInviteStatusBadge(inv)}
                              {(inv.reminderCount || 0) > 0 && (
                                <div className="text-[10px] text-slate-400 mt-0.5">
                                  Reminded {inv.reminderCount}x
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-slate-500">
                              {inv.sentAt ? new Date(inv.sentAt).toLocaleString() : '—'}
                            </TableCell>
                            <TableCell className="text-xs text-slate-500">
                              {inv.emailOpenedAt ? (
                                <span>
                                  {new Date(inv.emailOpenedAt).toLocaleString()}
                                  {(inv.emailOpenCount || 0) > 1 && (
                                    <span className="ml-1 text-[10px] text-slate-400">
                                      ({inv.emailOpenCount}x)
                                    </span>
                                  )}
                                </span>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-slate-500">
                              {inv.surveyOpenedAt ? new Date(inv.surveyOpenedAt).toLocaleString() : '—'}
                            </TableCell>
                            <TableCell className="text-xs text-slate-500">
                              {inv.completedAt ? new Date(inv.completedAt).toLocaleString() : '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="individual" className="flex-1 flex flex-col min-h-0 px-6 py-4 space-y-3 mt-0">
                <div className="relative shrink-0">
                  <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search responses by name, email, company, or answer..."
                    className="pl-9"
                  />
                </div>
                <div className="flex-1 overflow-y-auto space-y-3">
                  {filteredResponses.map((r) => (
                    <div key={r.id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-800">
                            {r.recipientName || 'Anonymous Respondent'}
                          </span>
                          <Badge variant="outline" className="capitalize text-[11px]">
                            {r.recipientType}
                          </Badge>
                          {r.companyName && (
                            <span className="text-xs text-slate-500">• {r.companyName}</span>
                          )}
                        </div>
                        <span className="text-xs text-slate-400">
                          {r.submittedAt ? new Date(r.submittedAt).toLocaleString() : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        {(survey?.questions || []).map((q) => {
                          const val = r.answers?.[q.id];
                          const display =
                            typeof val === 'object' && val !== null && !Array.isArray(val)
                              ? Object.entries(val)
                                  .map(([k, v]) => `${k}: ${v}`)
                                  .join(' | ')
                              : Array.isArray(val)
                                ? val.join(', ')
                                : val !== undefined && val !== ''
                                  ? String(val)
                                  : '—';
                          return (
                            <div key={q.id} className="p-2 rounded bg-slate-50">
                              <div className="text-slate-500 font-medium">{q.title}</div>
                              <div className="text-slate-800 mt-0.5">{display}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="ai" className="flex-1 overflow-y-auto px-6 py-5 space-y-4 mt-0">
                {!aiSummary ? (
                  <div className="text-center py-12 space-y-3 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                    <Sparkles className="h-9 w-9 text-[#095c7b] mx-auto" />
                    <h4 className="text-base font-semibold text-slate-800">
                      AI Theme & Sentiment Analysis
                    </h4>
                    <p className="text-sm text-slate-500 max-w-md mx-auto">
                      Analyze all {responses.length} survey responses to automatically extract recurring themes, concerns, and recommended next steps.
                    </p>
                    <Button
                      type="button"
                      onClick={handleGenerateAiSummary}
                      disabled={aiLoading || responses.length === 0}
                      className="bg-[#095c7b] hover:bg-[#074860] text-white"
                    >
                      {aiLoading ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4 mr-2" />
                      )}
                      Generate AI Summary
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200">
                      <div>
                        <div className="text-xs font-semibold uppercase text-slate-500">
                          Overall Sentiment
                        </div>
                        <Badge
                          className={`mt-1 ${
                            aiSummary.overallSentiment === 'Positive'
                              ? 'bg-emerald-100 text-emerald-800'
                              : aiSummary.overallSentiment === 'Negative'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {aiSummary.overallSentiment}
                        </Badge>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleGenerateAiSummary}
                        disabled={aiLoading}
                      >
                        {aiLoading && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                        Refresh Analysis
                      </Button>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-200 bg-white">
                      <h4 className="text-xs font-semibold uppercase text-slate-500 mb-1.5">
                        Executive Summary
                      </h4>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {aiSummary.executiveSummary}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
                        <h4 className="text-xs font-semibold uppercase text-slate-500">
                          Key Themes
                        </h4>
                        {aiSummary.keyThemes.map((t, i) => (
                          <div key={i} className="p-2.5 rounded-lg bg-slate-50 text-xs">
                            <div className="flex justify-between font-semibold text-slate-800">
                              <span>{t.theme}</span>
                              <span className="text-[#095c7b]">{t.mentions}</span>
                            </div>
                            <p className="text-slate-600 mt-1">{t.summary}</p>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-4">
                        <div className="p-4 rounded-xl border border-rose-200/80 bg-rose-50/40 space-y-2">
                          <h4 className="text-xs font-semibold uppercase text-rose-700">
                            Top Concerns / Blockers
                          </h4>
                          <ul className="list-disc pl-4 text-xs text-slate-700 space-y-1">
                            {aiSummary.topConcerns.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40 space-y-2">
                          <h4 className="text-xs font-semibold uppercase text-emerald-700">
                            Recommended Actions
                          </h4>
                          <ul className="list-disc pl-4 text-xs text-slate-700 space-y-1">
                            {aiSummary.recommendedActions.map((a, i) => (
                              <li key={i}>{a}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}

        <DialogFooter className="px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
