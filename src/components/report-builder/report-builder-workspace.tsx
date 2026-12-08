'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  Copy,
  Database,
  Download,
  Filter,
  Highlighter,
  Play,
  Save,
  SlidersHorizontal,
  Table2,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { REPORT_STARTER_TEMPLATES } from '@/lib/report-builder-templates';
import { AudienceSharingTab } from './audience-sharing-tab';
import { AvailableFiltersTab } from './available-filters-tab';
import { CriteriaBuilderTab } from './criteria-builder-tab';
import { HighlightingTab } from './highlighting-tab';
import { ReportResultsTable } from './report-results-table';
import { ResultsColumnsTab } from './results-columns-tab';
import { ScheduleEmailTab } from './schedule-email-tab';
import type {
  AudienceRoleOption,
  AudienceUserOption,
  ReportCollectionSchema,
  ReportExportMode,
  ReportRunResult,
  RuntimeFilterValue,
  SavedReportDefinition,
} from '@/lib/report-builder-types';

type StudioStep = 1 | 2 | 3;

interface ReportBuilderWorkspaceProps {
  reportId: string; // 'new' or saved report ID
}

function buildEmptyReport(
  defaultCollection: ReportCollectionSchema | undefined,
  userEmail: string,
  userName: string,
  uid: string
): SavedReportDefinition {
  const defaultCols = (defaultCollection?.fields.slice(0, 5) || []).map((f, idx) => ({
    id: `col_init_${idx}`,
    field: f.key,
    summaryType: 'none' as const,
    sortDirection: null,
  }));

  return {
    title: 'Untitled Saved Report',
    description: '',
    collectionKey: defaultCollection?.key || 'companies',
    criteria: {
      id: 'root',
      kind: 'group',
      logic: 'AND',
      items: [],
    },
    columns: defaultCols,
    highlighting: [],
    availableFilters: [],
    audience: {
      visibility: 'private',
      roles: [],
      userIds: [],
    },
    schedule: {
      enabled: false,
      frequency: 'weekly',
      dayOfWeek: 1,
      timeAest: '08:00',
      recipientUserIds: [],
      recipientEmails: [],
      format: 'html_and_csv',
      subject: '',
      introNote: '',
    },
    ownerUid: uid,
    ownerName: userName,
    ownerEmail: userEmail,
  };
}

export function ReportBuilderWorkspace({ reportId }: ReportBuilderWorkspaceProps) {
  const isNew = reportId === 'new';
  const router = useRouter();
  const searchParams = useSearchParams();
  const templateKey = searchParams?.get('template') || null;
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [step, setStep] = useState<StudioStep>(isNew ? 1 : 3);
  const [collections, setCollections] = useState<ReportCollectionSchema[]>([]);
  const [isFranchiseeScoped, setIsFranchiseeScoped] = useState(false);
  const [franchiseeName, setFranchiseeName] = useState<string | null>(null);
  const [definition, setDefinition] = useState<SavedReportDefinition | null>(null);
  const [canEdit, setCanEdit] = useState(true);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [roleOptions, setRoleOptions] = useState<AudienceRoleOption[]>([]);
  const [userOptions, setUserOptions] = useState<AudienceUserOption[]>([]);
  const [loadingAudience, setLoadingAudience] = useState(false);
  const [discoveredSchema, setDiscoveredSchema] = useState<ReportCollectionSchema | null>(null);

  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<ReportRunResult | null>(null);

  const getToken = useCallback(async () => {
    if (!user) return '';
    return user.getIdToken();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function load() {
      setLoadingInit(true);
      setInitError(null);
      try {
        const token = await getToken();
        const colRes = await fetch('/api/report-builder/collections', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const colData = await colRes.json();
        if (!colRes.ok || !colData.success) {
          throw new Error(colData.error || 'Failed to load accessible collections');
        }
        if (cancelled) return;

        const loadedCols: ReportCollectionSchema[] = colData.collections || [];
        setCollections(loadedCols);
        setIsFranchiseeScoped(Boolean(colData.isFranchiseeScoped));
        setFranchiseeName(colData.franchiseeName || null);

        const ownerInfo = {
          uid: user?.uid || '',
          name: userProfile?.displayName || userProfile?.name || user?.email || 'User',
          email: userProfile?.email || user?.email || '',
        };

        if (isNew) {
          const matchedTemplate = templateKey
            ? REPORT_STARTER_TEMPLATES.find(
                (t) =>
                  t.key === templateKey &&
                  loadedCols.some((c) => c.key === t.collectionKey)
              )
            : undefined;

          const draft = matchedTemplate
            ? matchedTemplate.buildDraft(ownerInfo)
            : buildEmptyReport(
                loadedCols[0],
                ownerInfo.email,
                ownerInfo.name,
                ownerInfo.uid
              );
          setDefinition(draft);
          setCanEdit(true);
          setStep(matchedTemplate ? 3 : 1);
        } else {
          const repRes = await fetch(`/api/report-builder/reports/${reportId}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const repData = await repRes.json();
          if (!repRes.ok || !repData.success) {
            throw new Error(repData.error || 'Failed to load saved report');
          }
          if (cancelled) return;
          setDefinition(repData.report);
          setCanEdit(Boolean(repData.canEdit));
          setStep(3);
        }
      } catch (err: any) {
        if (!cancelled) {
          setInitError(err?.message || 'Failed to initialize Report Builder');
        }
      } finally {
        if (!cancelled) setLoadingInit(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [user, isNew, reportId, templateKey, getToken, userProfile]);

  useEffect(() => {
    if (!user || !definition?.collectionKey) return;
    let cancelled = false;

    async function loadCollectionContext() {
      setLoadingAudience(true);
      try {
        const token = await getToken();
        const [audRes, schemaRes] = await Promise.all([
          fetch(
            `/api/report-builder/audience?collectionKey=${encodeURIComponent(
              definition!.collectionKey
            )}`,
            { headers: { Authorization: `Bearer ${token}` } }
          ),
          fetch(
            `/api/report-builder/schema?collectionKey=${encodeURIComponent(
              definition!.collectionKey
            )}`,
            { headers: { Authorization: `Bearer ${token}` } }
          ),
        ]);
        const [audData, schemaData] = await Promise.all([audRes.json(), schemaRes.json()]);
        if (!cancelled && audRes.ok && audData.success) {
          setRoleOptions(audData.roles || []);
          setUserOptions(audData.users || []);
        }
        if (!cancelled && schemaRes.ok && schemaData.success && schemaData.schema) {
          setDiscoveredSchema(schemaData.schema);
        }
      } catch {
        // non-fatal
      } finally {
        if (!cancelled) setLoadingAudience(false);
      }
    }

    loadCollectionContext();
    return () => {
      cancelled = true;
    };
  }, [user, definition?.collectionKey, getToken]);

  const activeSchema = useMemo(() => {
    if (discoveredSchema && discoveredSchema.key === definition?.collectionKey) {
      return discoveredSchema;
    }
    return collections.find((c) => c.key === definition?.collectionKey);
  }, [discoveredSchema, collections, definition?.collectionKey]);

  const handleCollectionChange = (nextKey: string) => {
    if (!definition || !canEdit) return;
    const nextSchema = collections.find((c) => c.key === nextKey);
    const nextCols = (nextSchema?.fields.slice(0, 5) || []).map((f, idx) => ({
      id: `col_${Date.now()}_${idx}`,
      field: f.key,
      summaryType: 'none' as const,
      sortDirection: null,
    }));
    setDefinition({
      ...definition,
      collectionKey: nextKey,
      criteria: { id: 'root', kind: 'group', logic: 'AND', items: [] },
      columns: nextCols,
      highlighting: [],
      availableFilters: [],
      audience: { visibility: 'private', roles: [], userIds: [] },
      schedule: { ...definition.schedule, recipientUserIds: [], recipientEmails: [] },
    });
    setResult(null);
  };

  const handleRunReport = async (runtimeFilters: RuntimeFilterValue[] = []) => {
    if (!definition || !user) return;
    setRunning(true);
    setRunError(null);
    setStep(3);
    try {
      const token = await getToken();
      const res = await fetch('/api/report-builder/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reportId: isNew ? undefined : reportId,
          definition,
          runtimeFilters,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to run report');
      }
      setResult(data.result);
    } catch (err: any) {
      setRunError(err?.message || 'Failed to run report');
    } finally {
      setRunning(false);
    }
  };

  const handleExport = async (
    runtimeFilters: RuntimeFilterValue[] = [],
    exportMode: ReportExportMode = 'csv_compact'
  ) => {
    if (!definition || !user) return;
    try {
      const token = await getToken();
      const res = await fetch('/api/report-builder/export', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reportId: isNew ? undefined : reportId,
          definition,
          runtimeFilters,
          exportMode,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug =
        (definition.title || 'saved-report')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'saved-report';
      a.download =
        exportMode === 'xlsx_multisheet'
          ? `${slug}.xlsx`
          : exportMode === 'csv_exploded'
            ? `${slug}-line-items.csv`
            : `${slug}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Export Failed',
        description: err?.message || 'Unable to export report.',
      });
    }
  };

  const handleSave = async (asNewCopy = false) => {
    if (!definition || !user) return;
    if (!definition.title.trim()) {
      toast({
        variant: 'destructive',
        title: 'Title Required',
        description: 'Please enter a report title before saving.',
      });
      return;
    }

    setSaving(true);
    try {
      const token = await getToken();
      const payload = asNewCopy
        ? { ...definition, title: `${definition.title} (Copy)` }
        : definition;

      const endpoint =
        isNew || asNewCopy
          ? '/api/report-builder/reports'
          : `/api/report-builder/reports/${reportId}`;
      const method = isNew || asNewCopy ? 'POST' : 'PATCH';

      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save report');
      }

      toast({
        title: asNewCopy ? 'Report Duplicated' : 'Report Saved',
        description: `"${data.report.title}" has been saved.`,
      });

      if (isNew || asNewCopy) {
        router.push(`/report-builder/${data.report.id}`);
      } else {
        setDefinition(data.report);
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save report.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loadingInit) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
        <div className="max-w-[1440px] mx-auto space-y-5">
          <Skeleton className="h-16 w-full bg-white/70" />
          <Skeleton className="h-24 w-full bg-white/70" />
          <Skeleton className="h-96 w-full bg-white/70" />
        </div>
      </div>
    );
  }

  if (initError || !definition) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
        <div className="max-w-[1440px] mx-auto space-y-4">
          <Link
            href="/report-builder"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#1A3D33] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Saved Reports
          </Link>
          <div className="rounded-xl border border-rose-200 bg-white p-6 text-rose-800">
            <h2 className="font-semibold text-base">Unable to open report</h2>
            <p className="text-sm mt-1">{initError || 'Report definition could not be loaded.'}</p>
          </div>
        </div>
      </div>
    );
  }

  const steps = [
    {
      num: 1 as const,
      title: 'Scope & Criteria',
      subtitle: `${activeSchema?.label || definition.collectionKey} · ${definition.criteria.items.length} rule(s)`,
      icon: Filter,
    },
    {
      num: 2 as const,
      title: 'Columns & Formatting',
      subtitle: `${definition.columns.length} column(s) · ${definition.highlighting.length} highlight(s)`,
      icon: Table2,
    },
    {
      num: 3 as const,
      title: 'Share, Schedule & Results',
      subtitle:
        definition.audience.visibility === 'private'
          ? 'Private · Run & Export'
          : `${definition.audience.visibility} · Run & Export`,
      icon: Users,
    },
  ];

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-[1440px] mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/report-builder"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#1A3D33] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Saved Reports
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {isFranchiseeScoped && (
              <Badge className="bg-amber-100 text-amber-900 border border-amber-200">
                Franchisee Scoped{franchiseeName ? `: ${franchiseeName}` : ''}
              </Badge>
            )}
            {!canEdit && (
              <Badge className="bg-slate-100 text-slate-700 border border-slate-200">
                View & Run Only (Shared)
              </Badge>
            )}
          </div>
        </div>

        <PageHeader
          title={isNew ? definition.title || 'New Saved Report' : definition.title}
          description={
            activeSchema
              ? `${activeSchema.label} (${activeSchema.pathDisplay}) · ${activeSchema.fields.length} available fields`
              : 'Configure criteria, columns, summaries, and audience sharing.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={running}
                onClick={() => handleRunReport([])}
                className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Play className="h-4 w-4 mr-1.5 text-[#095c7b]" />
                {running ? 'Running...' : 'Run Preview'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={running}
                onClick={() => handleExport([], 'csv_compact')}
                className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-4 w-4 mr-1.5" />
                Export CSV
              </Button>
              {!isNew && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="h-4 w-4 mr-1.5" />
                  Save As Copy
                </Button>
              )}
              {canEdit && (
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(false)}
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white cursor-pointer"
                >
                  <Save className="h-4 w-4 mr-1.5" />
                  {saving ? 'Saving...' : 'Save Report'}
                </Button>
              )}
            </div>
          }
        />

        {/* Guided 3-Step Studio Navigation */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {steps.map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            const completed = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`text-left rounded-xl border p-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                  active
                    ? 'bg-white border-[#095c7b] shadow-sm ring-1 ring-[#095c7b]'
                    : 'bg-white/85 border-slate-200 hover:bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-7 w-7 rounded-full text-xs font-bold inline-flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-[#095c7b] text-white'
                          : completed
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {completed ? <Check className="h-3.5 w-3.5" /> : s.num}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{s.title}</span>
                  </div>
                  <Icon className={`h-4 w-4 ${active ? 'text-[#095c7b]' : 'text-slate-400'}`} />
                </div>
                <p className="text-xs text-slate-500 mt-1.5 pl-9 truncate">{s.subtitle}</p>
              </button>
            );
          })}
        </div>

        {/* Step 1: Data Source & Criteria */}
        {step === 1 && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Report Identity & Data Source</h2>
                  <p className="text-xs text-slate-500">
                    Choose any collection or subcollection you have access to.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-5 space-y-1.5">
                  <Label htmlFor="rb-title" className="text-xs font-semibold text-slate-700">
                    Report Title
                  </Label>
                  <Input
                    id="rb-title"
                    disabled={!canEdit}
                    value={definition.title}
                    onChange={(e) => setDefinition({ ...definition, title: e.target.value })}
                    placeholder="e.g. Active NSW Accounts Over $1,000 MRR"
                    className="h-9 text-sm focus-visible:ring-[#095c7b]"
                  />
                </div>

                <div className="md:col-span-4 space-y-1.5">
                  <Label
                    htmlFor="rb-collection"
                    className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                  >
                    <Database className="h-3.5 w-3.5 text-[#095c7b]" />
                    Collection / Subcollection
                  </Label>
                  <SearchableSelect
                    id="rb-collection"
                    disabled={!canEdit}
                    value={definition.collectionKey}
                    options={collections.map((c) => ({
                      value: c.key,
                      label: c.label,
                      sublabel: c.pathDisplay,
                    }))}
                    onValueChange={handleCollectionChange}
                  />
                </div>

                <div className="md:col-span-3 space-y-1.5">
                  <Label htmlFor="rb-desc" className="text-xs font-semibold text-slate-700">
                    Description (Optional)
                  </Label>
                  <Input
                    id="rb-desc"
                    disabled={!canEdit}
                    value={definition.description || ''}
                    onChange={(e) => setDefinition({ ...definition, description: e.target.value })}
                    placeholder="Short purpose note..."
                    className="h-9 text-sm focus-visible:ring-[#095c7b]"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">Search Criteria (AND / OR)</h2>
                <p className="text-xs text-slate-500">
                  Filter records before columns and summaries are computed.
                </p>
              </div>
              <CriteriaBuilderTab
                schema={activeSchema}
                criteria={definition.criteria}
                onChange={(criteria) => setDefinition({ ...definition, criteria })}
                disabled={!canEdit}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                onClick={() => setStep(2)}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white cursor-pointer"
              >
                Next: Columns & Formatting
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 2: Columns, Summaries, Highlighting & Available Filters */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-5">
              <Tabs defaultValue="columns" className="w-full space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <TabsList className="bg-slate-100 p-1 rounded-lg h-auto">
                    <TabsTrigger
                      value="columns"
                      className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <Table2 className="h-3.5 w-3.5" />
                      Columns & Formulas ({definition.columns.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="highlighting"
                      className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <Highlighter className="h-3.5 w-3.5" />
                      Row Highlighting ({definition.highlighting.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="filters"
                      className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Runtime Filters ({definition.availableFilters.length})
                    </TabsTrigger>
                  </TabsList>
                </div>

                <TabsContent value="columns" className="mt-0">
                  <ResultsColumnsTab
                    schema={activeSchema}
                    columns={definition.columns}
                    onChange={(columns) => setDefinition({ ...definition, columns })}
                    disabled={!canEdit}
                  />
                </TabsContent>

                <TabsContent value="highlighting" className="mt-0">
                  <HighlightingTab
                    schema={activeSchema}
                    rules={definition.highlighting}
                    onChange={(highlighting) => setDefinition({ ...definition, highlighting })}
                    disabled={!canEdit}
                  />
                </TabsContent>

                <TabsContent value="filters" className="mt-0">
                  <AvailableFiltersTab
                    schema={activeSchema}
                    filters={definition.availableFilters}
                    onChange={(availableFilters) =>
                      setDefinition({ ...definition, availableFilters })
                    }
                    disabled={!canEdit}
                  />
                </TabsContent>
              </Tabs>
            </div>

            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep(1)}
                className="bg-white border-slate-300 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4 mr-1.5" />
                Back: Scope & Criteria
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setStep(3);
                  handleRunReport([]);
                }}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white cursor-pointer"
              >
                Next: Run & Share
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Share, Schedule & Results Studio */}
        {step === 3 && (
          <div className="space-y-5">
            <ReportResultsTable
              schema={activeSchema}
              availableFilters={definition.availableFilters}
              result={result}
              loading={running}
              error={runError}
              onRunWithFilters={(rf) => handleRunReport(rf)}
              onExport={(rf, mode) => handleExport(rf, mode)}
            />

            <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-5">
              <Tabs defaultValue="audience" className="w-full space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <TabsList className="bg-slate-100 p-1 rounded-lg h-auto">
                    <TabsTrigger
                      value="audience"
                      className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <Users className="h-3.5 w-3.5" />
                      Audience & Sharing
                    </TabsTrigger>
                    <TabsTrigger
                      value="schedule"
                      className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Email Schedule
                    </TabsTrigger>
                  </TabsList>
                </div>

                <TabsContent value="audience" className="mt-0">
                  <AudienceSharingTab
                    collectionLabel={activeSchema?.label || definition.collectionKey}
                    audience={definition.audience}
                    onChange={(audience) => setDefinition({ ...definition, audience })}
                    roleOptions={roleOptions}
                    userOptions={userOptions}
                    loadingAudience={loadingAudience}
                    disabled={!canEdit}
                  />
                </TabsContent>

                <TabsContent value="schedule" className="mt-0">
                  <ScheduleEmailTab
                    schedule={definition.schedule}
                    onChange={(schedule) => setDefinition({ ...definition, schedule })}
                    userOptions={userOptions}
                    disabled={!canEdit}
                  />
                </TabsContent>
              </Tabs>
            </div>

            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep(2)}
                className="bg-white border-slate-300 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4 mr-1.5" />
                Back: Columns & Formatting
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
