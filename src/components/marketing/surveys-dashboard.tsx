'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import {
  Plus,
  Send,
  BarChart3,
  Edit3,
  Trash2,
  Link2,
  ClipboardCheck,
  Users,
  MessageSquare,
  TrendingUp,
  Search,
  Loader2,
  ExternalLink,
  Copy,
  QrCode,
  Download,
  Upload,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  SurveyDocument,
  SURVEY_AUDIENCE_LABELS,
} from '@/lib/survey-types';
import { SurveyBuilderDialog } from '@/components/marketing/survey-builder-dialog';
import { SurveySendDialog } from '@/components/marketing/survey-send-dialog';
import { SurveyResultsDialog } from '@/components/marketing/survey-results-dialog';
import { SurveyImportDialog } from '@/components/marketing/survey-import-dialog';
import type { ParsedSurveyDraft } from '@/lib/survey-import-parser';

interface SurveyFilterState {
  search: string;
  status: string;
  audience: string;
}

const INITIAL_FILTERS: SurveyFilterState = {
  search: '',
  status: 'all',
  audience: 'all',
};

export function SurveysDashboard() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [surveys, setSurveys] = useState<SurveyDocument[]>([]);
  const [loading, setLoading] = useState(true);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingSurvey, setEditingSurvey] = useState<SurveyDocument | null>(null);
  const [importedDraft, setImportedDraft] = useState<ParsedSurveyDraft | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [sendOpen, setSendOpen] = useState(false);
  const [sendingSurvey, setSendingSurvey] = useState<SurveyDocument | null>(null);

  const [resultsOpen, setResultsOpen] = useState(false);
  const [resultsSurvey, setResultsSurvey] = useState<SurveyDocument | null>(null);

  const [qrSurvey, setQrSurvey] = useState<SurveyDocument | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<SurveyFilterState>(INITIAL_FILTERS);

  const getAuthHeaders = useCallback(async (): Promise<HeadersInit> => {
    const token = user ? await user.getIdToken() : '';
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [user]);

  const fetchSurveys = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/marketing/surveys', { headers });
      const data = await res.json();
      if (res.ok && data.success) {
        setSurveys(data.surveys || []);
      } else {
        throw new Error(data.message || 'Failed to load surveys');
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error loading surveys',
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, [user, getAuthHeaders, toast]);

  useEffect(() => {
    fetchSurveys();
  }, [fetchSurveys]);

  const filteredSurveys = useMemo(() => {
    return surveys.filter((s) => {
      if (appliedFilters.status !== 'all' && s.status !== appliedFilters.status) {
        return false;
      }
      if (appliedFilters.audience !== 'all' && s.targetAudience !== appliedFilters.audience) {
        return false;
      }
      if (appliedFilters.search.trim()) {
        const q = appliedFilters.search.trim().toLowerCase();
        const hay = `${s.title} ${s.description || ''} ${s.createdByName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [surveys, appliedFilters]);

  const kpis = useMemo(() => {
    const total = surveys.length;
    const active = surveys.filter((s) => s.status === 'active').length;
    const totalSent = surveys.reduce((acc, s) => acc + (s.stats?.totalSent || 0), 0);
    const totalResponses = surveys.reduce((acc, s) => acc + (s.stats?.totalResponses || 0), 0);
    const avgRate = totalSent > 0 ? Math.round((totalResponses / totalSent) * 100) : 0;
    return { total, active, totalSent, totalResponses, avgRate };
  }, [surveys]);

  const handleCopyPublicLink = (surveyId: string) => {
    const url = `${window.location.origin}/survey/${surveyId}`;
    navigator.clipboard.writeText(url);
    toast({
      title: 'Survey link copied',
      description: 'Public survey URL copied to your clipboard.',
    });
  };

  const handleOpenQrCode = async (survey: SurveyDocument) => {
    try {
      const url = `${window.location.origin}/survey/${survey.id}`;
      const dataUrl = await QRCode.toDataURL(url, { width: 320, margin: 2 });
      setQrDataUrl(dataUrl);
      setQrSurvey(survey);
    } catch {
      toast({ variant: 'destructive', title: 'QR Error', description: 'Could not generate QR code.' });
    }
  };

  const handleDuplicateSurvey = async (survey: SurveyDocument) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/marketing/surveys/${survey.id}/duplicate`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ asTemplate: false }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Duplicate failed');
      toast({ title: 'Survey duplicated', description: `Created "${data.survey.title}".` });
      fetchSurveys();
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  const customTemplates = useMemo(() => surveys.filter((s) => s.isTemplate), [surveys]);

  const handleDeleteSurvey = async (survey: SurveyDocument) => {
    if (!window.confirm(`Delete "${survey.title}"? This cannot be undone.`)) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/marketing/surveys/${survey.id}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Delete failed');
      setSurveys((prev) => prev.filter((s) => s.id !== survey.id));
      toast({ title: 'Survey deleted' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    }
  };

  const getStatusBadge = (status: SurveyDocument['status']) => {
    if (status === 'active') {
      return <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Active</Badge>;
    }
    if (status === 'closed') {
      return <Badge className="bg-slate-200 text-slate-700 hover:bg-slate-200">Closed</Badge>;
    }
    return <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Draft</Badge>;
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Surveys</p>
              <p className="text-2xl font-semibold text-[#1A3D33] mt-1">{kpis.total}</p>
              <p className="text-xs text-slate-500 mt-0.5">{kpis.active} active</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
              <ClipboardCheck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Invites Sent</p>
              <p className="text-2xl font-semibold text-[#1A3D33] mt-1">{kpis.totalSent}</p>
              <p className="text-xs text-slate-500 mt-0.5">Across all audiences</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-blue-50 flex items-center justify-center text-blue-700">
              <Users className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Responses</p>
              <p className="text-2xl font-semibold text-[#1A3D33] mt-1">{kpis.totalResponses}</p>
              <p className="text-xs text-slate-500 mt-0.5">Recorded submissions</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700">
              <MessageSquare className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200/80 shadow-sm">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Avg Response Rate</p>
              <p className="text-2xl font-semibold text-[#1A3D33] mt-1">{kpis.avgRate}%</p>
              <p className="text-xs text-slate-500 mt-0.5">Completed / sent</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-700">
              <TrendingUp className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter Bar + Create Action */}
      <Card className="bg-white border-slate-200/80 shadow-sm">
        <CardContent className="p-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" /> Search Surveys
                </label>
                <Input
                  value={draftFilters.search}
                  onChange={(e) => updateDraftFilter('search', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  placeholder="Title, description, creator..."
                  className="h-9"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  Status
                </label>
                <SearchableSelect
                  value={draftFilters.status}
                  onValueChange={(v) => updateDraftFilter('status', v)}
                  sortAlphabetically={false}
                >
                  <SearchableSelectItem value="all">All Statuses</SearchableSelectItem>
                  <SearchableSelectItem value="active">Active</SearchableSelectItem>
                  <SearchableSelectItem value="draft">Draft</SearchableSelectItem>
                  <SearchableSelectItem value="closed">Closed</SearchableSelectItem>
                </SearchableSelect>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  Target Audience
                </label>
                <SearchableSelect
                  value={draftFilters.audience}
                  onValueChange={(v) => updateDraftFilter('audience', v)}
                  sortAlphabetically={false}
                >
                  <SearchableSelectItem value="all">All Audiences</SearchableSelectItem>
                  <SearchableSelectItem value="customers">Customers</SearchableSelectItem>
                  <SearchableSelectItem value="leads">Leads</SearchableSelectItem>
                  <SearchableSelectItem value="franchisees">Franchisees</SearchableSelectItem>
                </SearchableSelect>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setImportOpen(true)}
                className="h-9 border-slate-200 bg-white hover:bg-slate-50"
              >
                <Upload className="h-4 w-4 mr-1.5" aria-hidden="true" /> Import Word / Excel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setEditingSurvey(null);
                  setImportedDraft(null);
                  setBuilderOpen(true);
                }}
                className="bg-[#095c7b] hover:bg-[#074860] text-white h-9"
              >
                <Plus className="h-4 w-4 mr-1.5" /> Create Survey
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Surveys Table */}
      <Card className="bg-white border-slate-200/80 shadow-sm overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" />
            </div>
          ) : filteredSurveys.length === 0 ? (
            <div className="text-center py-16 px-4 space-y-3">
              <ClipboardCheck className="h-10 w-10 text-slate-300 mx-auto" />
              <div className="text-base font-medium text-slate-700">No surveys found</div>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Create your first survey to collect feedback from customers, leads, or franchisees.
              </p>
              <Button
                type="button"
                onClick={() => {
                  setEditingSurvey(null);
                  setBuilderOpen(true);
                }}
                className="bg-[#095c7b] hover:bg-[#074860] text-white mt-2"
              >
                <Plus className="h-4 w-4 mr-1.5" /> Create Survey
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80">
                  <TableHead>Survey</TableHead>
                  <TableHead>Audience</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-center">Questions</TableHead>
                  <TableHead className="text-center">Sent</TableHead>
                  <TableHead className="text-center">Responses</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSurveys.map((survey) => {
                  const sent = survey.stats?.totalSent || 0;
                  const resp = survey.stats?.totalResponses || 0;
                  const rate = sent > 0 ? Math.round((resp / sent) * 100) : 0;
                  return (
                    <TableRow key={survey.id} className="hover:bg-slate-50/70">
                      <TableCell>
                        <div className="font-semibold text-slate-900">{survey.title}</div>
                        {survey.description && (
                          <div className="text-xs text-slate-500 line-clamp-1 max-w-md">
                            {survey.description}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          By {survey.createdByName || 'Marketing'} • Updated{' '}
                          {new Date(survey.updatedAt).toLocaleDateString()}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="capitalize">
                          {SURVEY_AUDIENCE_LABELS[survey.targetAudience] || survey.targetAudience}
                        </Badge>
                      </TableCell>
                      <TableCell>{getStatusBadge(survey.status)}</TableCell>
                      <TableCell className="text-center text-sm text-slate-700">
                        {survey.questions?.length || 0}
                      </TableCell>
                      <TableCell className="text-center text-sm text-slate-700">{sent}</TableCell>
                      <TableCell className="text-center">
                        <span className="font-semibold text-slate-800">{resp}</span>
                        {sent > 0 && (
                          <span className="text-xs text-slate-500 ml-1">({rate}%)</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="h-8 bg-[#095c7b] hover:bg-[#074860] text-white"
                            onClick={() => {
                              setSendingSurvey(survey);
                              setSendOpen(true);
                            }}
                          >
                            <Send className="h-3.5 w-3.5 mr-1" /> Send
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8"
                            onClick={() => {
                              setResultsSurvey(survey);
                              setResultsOpen(true);
                            }}
                          >
                            <BarChart3 className="h-3.5 w-3.5 mr-1" /> Results
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Copy Public Link"
                            onClick={() => handleCopyPublicLink(survey.id)}
                          >
                            <Link2 className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="QR Code"
                            onClick={() => handleOpenQrCode(survey)}
                          >
                            <QrCode className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Duplicate Survey"
                            onClick={() => handleDuplicateSurvey(survey)}
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Open Public Survey"
                            onClick={() => window.open(`/survey/${survey.id}`, '_blank')}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Edit Survey"
                            onClick={() => {
                              setEditingSurvey(survey);
                              setBuilderOpen(true);
                            }}
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                            title="Delete Survey"
                            onClick={() => handleDeleteSurvey(survey)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Dialogs */}
      <SurveyBuilderDialog
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        editingSurvey={editingSurvey}
        initialDraft={importedDraft}
        customTemplates={customTemplates}
        getAuthHeaders={getAuthHeaders}
        onSaved={() => fetchSurveys()}
      />

      <SurveyImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        getAuthHeaders={getAuthHeaders}
        onCreated={() => fetchSurveys()}
        onOpenInBuilder={(draft) => {
          setEditingSurvey(null);
          setImportedDraft(draft);
          setBuilderOpen(true);
        }}
      />

      <Dialog open={Boolean(qrSurvey)} onOpenChange={(v) => !v && setQrSurvey(null)}>
        <DialogContent className="max-w-sm bg-white">
          <DialogHeader>
            <DialogTitle className="text-[#1A3D33]">Survey QR Code</DialogTitle>
            <DialogDescription>{qrSurvey?.title}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center py-4 space-y-3">
            {qrDataUrl && (
              <img src={qrDataUrl} alt="Survey QR Code" className="w-56 h-56 border rounded-xl p-2" />
            )}
            <p className="text-xs text-slate-500 text-center">
              Scan to open the survey directly on mobile.
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                if (!qrDataUrl || !qrSurvey) return;
                const a = document.createElement('a');
                a.href = qrDataUrl;
                a.download = `${qrSurvey.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}_qr.png`;
                a.click();
              }}
              className="bg-[#095c7b] hover:bg-[#074860] text-white w-full"
            >
              <Download className="h-4 w-4 mr-2" /> Download QR PNG
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SurveySendDialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        survey={sendingSurvey}
        getAuthHeaders={getAuthHeaders}
        onSent={() => fetchSurveys()}
      />

      <SurveyResultsDialog
        open={resultsOpen}
        onOpenChange={setResultsOpen}
        survey={resultsSurvey}
        getAuthHeaders={getAuthHeaders}
      />
    </div>
  );
}
