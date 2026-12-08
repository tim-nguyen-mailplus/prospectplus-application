'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CalendarClock,
  Copy,
  Database,
  Download,
  Filter,
  Highlighter,
  ListFilter,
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
  ReportRunResult,
  RuntimeFilterValue,
  SavedReportDefinition,
} from '@/lib/report-builder-types';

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
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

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

  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<ReportRunResult | null>(null);

  const getToken = useCallback(async () => {
    if (!user) return '';
    return user.getIdToken();
  }, [user]);

  // Initial load: accessible collections + existing report (if editing/viewing)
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

        if (isNew) {
          const draft = buildEmptyReport(
            loadedCols[0],
            userProfile?.email || user?.email || '',
            userProfile?.displayName || userProfile?.name || user?.email || 'User',
            user?.uid || ''
          );
          setDefinition(draft);
          setCanEdit(true);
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
  }, [user, isNew, reportId, getToken, userProfile]);

  // Load audience eligibility whenever collectionKey changes
  useEffect(() => {
    if (!user || !definition?.collectionKey) return;
    let cancelled = false;

    async function loadAudience() {
      setLoadingAudience(true);
      try {
        const token = await getToken();
        const res = await fetch(
          `/api/report-builder/audience?collectionKey=${encodeURIComponent(
            definition!.collectionKey
          )}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await res.json();
        if (!cancelled && res.ok && data.success) {
          setRoleOptions(data.roles || []);
          setUserOptions(data.users || []);
        }
      } catch {
        // non-fatal
      } finally {
        if (!cancelled) setLoadingAudience(false);
      }
    }

    loadAudience();
    return () => {
      cancelled = true;
    };
  }, [user, definition?.collectionKey, getToken]);

  const activeSchema = useMemo(
    () => collections.find((c) => c.key === definition?.collectionKey),
    [collections, definition?.collectionKey]
  );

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

  const handleExportCsv = async (runtimeFilters: RuntimeFilterValue[] = []) => {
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
      a.download = `${(definition.title || 'saved-report')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'CSV Export Failed',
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

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-[1440px] mx-auto space-y-6">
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
          title={isNew ? 'New Saved Report' : definition.title}
          description={
            activeSchema
              ? `Data Source: ${activeSchema.label} (${activeSchema.pathDisplay})`
              : 'Build criteria, columns, summaries, and audience sharing.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={running}
                onClick={() => handleRunReport([])}
                className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50"
              >
                <Play className="h-4 w-4 mr-1.5 text-[#095c7b]" />
                {running ? 'Running...' : 'Run Preview'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={running}
                onClick={() => handleExportCsv([])}
                className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50"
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
                  className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50"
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
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white"
                >
                  <Save className="h-4 w-4 mr-1.5" />
                  {saving ? 'Saving...' : 'Save Report'}
                </Button>
              )}
            </div>
          }
        />

        {/* Report Identity & Data Source Card */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-5">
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
              <Label htmlFor="rb-collection" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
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

        {/* NetSuite-Style 6-Tab Configuration Workbench */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <Tabs defaultValue="criteria" className="w-full">
            <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 overflow-x-auto">
              <TabsList className="bg-transparent h-auto p-0 gap-1.5">
                <TabsTrigger
                  value="criteria"
                  className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5"
                >
                  <Filter className="h-3.5 w-3.5" />
                  Criteria
                </TabsTrigger>
                <TabsTrigger
                  value="results"
                  className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5"
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Results ({definition.columns.length})
                </TabsTrigger>
                <TabsTrigger
                  value="highlighting"
                  className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5"
                >
                  <Highlighter className="h-3.5 w-3.5" />
                  Highlighting ({definition.highlighting.length})
                </TabsTrigger>
                <TabsTrigger
                  value="filters"
                  className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Available Filters ({definition.availableFilters.length})
                </TabsTrigger>
                <TabsTrigger
                  value="audience"
                  className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5"
                >
                  <Users className="h-3.5 w-3.5" />
                  Audience & Sharing
                </TabsTrigger>
                <TabsTrigger
                  value="schedule"
                  className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-md px-3.5 py-1.5 text-xs font-semibold gap-1.5"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  Email Schedule
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="p-5">
              <TabsContent value="criteria" className="mt-0">
                <CriteriaBuilderTab
                  schema={activeSchema}
                  criteria={definition.criteria}
                  onChange={(criteria) => setDefinition({ ...definition, criteria })}
                  disabled={!canEdit}
                />
              </TabsContent>

              <TabsContent value="results" className="mt-0">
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
            </div>
          </Tabs>
        </div>

        {/* Live Results Preview */}
        <ReportResultsTable
          schema={activeSchema}
          availableFilters={definition.availableFilters}
          result={result}
          loading={running}
          error={runError}
          onRunWithFilters={(rf) => handleRunReport(rf)}
          onExportCsv={(rf) => handleExportCsv(rf)}
        />
      </div>
    </div>
  );
}
