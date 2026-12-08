'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CalendarClock,
  Database,
  ExternalLink,
  Globe,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { REPORT_STARTER_TEMPLATES } from '@/lib/report-builder-templates';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/use-auth';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { useToast } from '@/hooks/use-toast';
import type {
  ReportCollectionSchema,
  SavedReportDefinition,
} from '@/lib/report-builder-types';

type LibraryTab = 'all' | 'mine' | 'shared' | 'scheduled';

interface LibraryFilterState {
  search: string;
  collectionKey: string;
}

export function ReportLibraryClient() {
  const router = useRouter();
  const { user } = useAuth();
  const { toast } = useToast();

  const [reports, setReports] = useState<SavedReportDefinition[]>([]);
  const [collections, setCollections] = useState<ReportCollectionSchema[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<LibraryTab>('all');

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<LibraryFilterState>({ search: '', collectionKey: 'all' });

  const loadLibrary = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const [repRes, colRes] = await Promise.all([
        fetch('/api/report-builder/reports', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/report-builder/collections', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const [repData, colData] = await Promise.all([repRes.json(), colRes.json()]);
      if (repRes.ok && repData.success) {
        setReports(repData.reports || []);
      }
      if (colRes.ok && colData.success) {
        setCollections(colData.collections || []);
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to load reports',
        description: err?.message || 'Unable to fetch saved reports.',
      });
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  const handleDelete = async (report: SavedReportDefinition) => {
    if (!user || !report.id) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/report-builder/reports/${report.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete report');
      }
      setReports((prev) => prev.filter((r) => r.id !== report.id));
      toast({ title: 'Report Deleted', description: `"${report.title}" was deleted.` });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not delete report.',
      });
    }
  };

  const collectionMap = useMemo(
    () => new Map(collections.map((c) => [c.key, c])),
    [collections]
  );

  const accessibleTemplates = useMemo(
    () => REPORT_STARTER_TEMPLATES.filter((t) => collectionMap.has(t.collectionKey)),
    [collectionMap]
  );

  const filteredReports = useMemo(() => {
    const q = appliedFilters.search.trim().toLowerCase();
    return reports.filter((r) => {
      if (activeTab === 'mine' && r.ownerUid !== user?.uid) return false;
      if (activeTab === 'shared' && r.ownerUid === user?.uid) return false;
      if (activeTab === 'scheduled' && !r.schedule?.enabled) return false;

      if (appliedFilters.collectionKey !== 'all' && r.collectionKey !== appliedFilters.collectionKey) {
        return false;
      }

      if (q) {
        const colLabel = collectionMap.get(r.collectionKey)?.label || r.collectionKey;
        const hay = `${r.title} ${r.description || ''} ${r.ownerName} ${colLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, activeTab, appliedFilters, user?.uid, collectionMap]);

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8">
      <div className="max-w-[1440px] mx-auto space-y-6">
        <PageHeader
          title="Report Builder"
          description="Create NetSuite-style saved searches across collections you have access to, with custom criteria, summary columns, and role-verified sharing."
          actions={
            <Button
              type="button"
              onClick={() => router.push('/report-builder/new')}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
            >
              <Plus className="h-4 w-4 mr-1.5" />
              New Saved Report
            </Button>
          }
        />

        {/* Quick-Start Templates Strip */}
        {accessibleTemplates.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#095c7b]" />
                <h2 className="text-sm font-semibold text-slate-900">Quick-Start Templates</h2>
              </div>
              <span className="text-xs text-slate-500">
                Filtered to collections you have access to
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {accessibleTemplates.map((tpl) => (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => router.push(`/report-builder/new?template=${tpl.key}`)}
                  className="text-left rounded-lg border border-slate-200 bg-slate-50/60 hover:bg-white hover:border-[#095c7b] p-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {tpl.title}
                    </span>
                    <Badge variant="secondary" className="text-[10px] bg-white border border-slate-200 text-slate-600 shrink-0">
                      {tpl.badge}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">
                    {tpl.description}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Segmented Library Tabs + Staged Filter Bar */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1 gap-1">
              {(
                [
                  { id: 'all', label: 'All Accessible' },
                  { id: 'mine', label: 'My Reports' },
                  { id: 'shared', label: 'Shared With Me' },
                  { id: 'scheduled', label: 'Scheduled' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    activeTab === tab.id
                      ? 'bg-[#095c7b] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <span className="text-xs text-slate-500 tabular-nums">
              Showing {filteredReports.length} of {reports.length} reports
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5 space-y-1">
              <Label
                htmlFor="lib-search"
                className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Search Reports
              </Label>
              <Input
                id="lib-search"
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                placeholder="Search by title, owner, or description..."
                className="h-9 text-sm focus-visible:ring-[#095c7b]"
              />
            </div>

            <div className="md:col-span-4 space-y-1">
              <Label
                htmlFor="lib-col"
                className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <Database className="h-3.5 w-3.5 text-slate-500" />
                Data Source Collection
              </Label>
              <SearchableSelect
                id="lib-col"
                value={draftFilters.collectionKey}
                options={[
                  { value: 'all', label: 'All Accessible Collections' },
                  ...collections.map((c) => ({
                    value: c.key,
                    label: c.label,
                    sublabel: c.pathDisplay,
                  })),
                ]}
                onValueChange={(v) => updateDraftFilter('collectionKey', v)}
              />
            </div>

            <div className="md:col-span-3 flex items-center gap-2">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={loading}
                onReset={() => resetFilters()}
              />
            </div>
          </div>
        </div>

        {/* Reports Table */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-5 space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : filteredReports.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-3">
              <p className="text-sm font-medium text-slate-800">No saved reports found</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Create a new saved report to filter, group, highlight, and schedule exports from any collection you have access to.
              </p>
              <Button
                type="button"
                onClick={() => router.push('/report-builder/new')}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                <Plus className="h-4 w-4 mr-1.5" />
                Create Your First Report
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left">
                    <th className="px-4 py-3 text-xs font-semibold text-slate-700">Report Title</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-700">Collection</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-700">Owner</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-700">Audience</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-700">Schedule</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-700 text-right">Last Count</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-700 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredReports.map((r) => {
                    const col = collectionMap.get(r.collectionKey);
                    const isOwner = r.ownerUid === user?.uid;
                    const vis = r.audience?.visibility || 'private';

                    return (
                      <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-4 py-3">
                          <Link
                            href={`/report-builder/${r.id}`}
                            className="font-semibold text-[#095c7b] hover:underline"
                          >
                            {r.title}
                          </Link>
                          {r.description && (
                            <p className="text-xs text-slate-500 truncate max-w-xs">{r.description}</p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="secondary" className="bg-slate-100 text-slate-700 font-medium">
                            {col?.label || r.collectionKey}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{r.ownerName}</td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                            {vis === 'private' && <Lock className="h-3.5 w-3.5 text-slate-400" />}
                            {vis === 'shared' && <Users className="h-3.5 w-3.5 text-[#095c7b]" />}
                            {vis === 'public' && <Globe className="h-3.5 w-3.5 text-emerald-600" />}
                            {vis === 'private'
                              ? 'Private'
                              : vis === 'public'
                                ? 'All Eligible'
                                : `${(r.audience?.roles?.length || 0) + (r.audience?.userIds?.length || 0)} target(s)`}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {r.schedule?.enabled ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                              <CalendarClock className="h-3.5 w-3.5" />
                              {r.schedule.frequency}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Off</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                          {r.lastRunCount != null ? r.lastRunCount.toLocaleString() : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => router.push(`/report-builder/${r.id}`)}
                              className="h-7 px-2.5 text-xs border-slate-200"
                            >
                              <ExternalLink className="h-3 w-3 mr-1" />
                              Open
                            </Button>
                            {isOwner && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDelete(r)}
                                aria-label={`Delete ${r.title}`}
                                className="h-7 px-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
