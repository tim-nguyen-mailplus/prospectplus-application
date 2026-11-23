'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  CalendarOff,
  Loader2,
  MailOpen,
  Minus,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { cn } from '@/lib/utils';

export interface FranchiseeDirectoryItem {
  id: string;
  internalId?: string;
  prospectPlusId?: string;
  name: string;
  email?: string;
  state?: string;
  salesRepAssigned?: string;
  status?: string;
  isArchived?: boolean;
}

export interface PriorCampaignSummary {
  id: string;
  name: string;
  status?: string;
  sentAt?: string;
  createdAt?: string;
  campaignType?: string;
  targetAudience?: string;
  metrics?: {
    sent?: number;
    opened?: number;
    clicked?: number;
  };
}

export interface CampaignCohortData {
  campaignId: string;
  campaignName: string;
  cohorts: {
    allSent: string[];
    opened: string[];
    unopened: string[];
    clicked: string[];
  };
  counts: {
    allSent: number;
    opened: number;
    unopened: number;
    clicked: number;
  };
}

interface FranchiseeBulkSelectorProps {
  directory: FranchiseeDirectoryItem[];
  selectedFranchisees: string[];
  excludedFranchisees: string[];
  onSelectedChange: (next: string[]) => void;
  onExcludedChange: (next: string[]) => void;
  // Leave Register cohort (optional)
  leaveCycleName?: string;
  unactionedLeaveNames?: string[];
  actionedLeaveNames?: string[];
  loadingLeaveCohort?: boolean;
  // Prior campaigns for Opened/Unopened/Clicked cohorts
  priorCampaigns?: PriorCampaignSummary[];
  onFetchCampaignCohort?: (campaignId: string) => Promise<CampaignCohortData | null>;
  // Optional state/salesRep filters from parent
  stateFilter?: string;
  onStateFilterChange?: (state: string) => void;
  salesRepFilter?: string;
}

type CohortSourceTab = 'all' | 'campaign' | 'leave' | 'state' | 'paste';
type RosterViewTab = 'all' | 'included' | 'excluded';

const AUS_STATES = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'] as const;

export function FranchiseeBulkSelector({
  directory,
  selectedFranchisees,
  excludedFranchisees,
  onSelectedChange,
  onExcludedChange,
  leaveCycleName,
  unactionedLeaveNames = [],
  actionedLeaveNames = [],
  loadingLeaveCohort = false,
  priorCampaigns = [],
  onFetchCampaignCohort,
  stateFilter = 'all',
  onStateFilterChange,
  salesRepFilter = 'all',
}: FranchiseeBulkSelectorProps) {
  const [cohortTab, setCohortTab] = useState<CohortSourceTab>('all');
  const [rosterView, setRosterView] = useState<RosterViewTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [checkedNames, setCheckedNames] = useState<Set<string>>(new Set());
  const [activeCohortLabel, setActiveCohortLabel] = useState<string | null>(null);

  // Prior campaign cohort state
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
  const [loadingCohort, setLoadingCohort] = useState(false);
  const [campaignCohort, setCampaignCohort] = useState<CampaignCohortData | null>(null);

  // Paste list state
  const [pasteText, setPasteText] = useState('');

  // Active directory (exclude inactive/archived by default)
  const activeDirectory = useMemo(() => {
    return directory
      .filter((f) => {
        const st = String(f.status || '').toLowerCase().trim();
        if (st === 'inactive' || st === 'archived' || f.isArchived) return false;
        if (salesRepFilter !== 'all' && f.salesRepAssigned !== salesRepFilter) return false;
        if (stateFilter !== 'all' && (f.state || '').toUpperCase() !== stateFilter.toUpperCase()) return false;
        return Boolean(f.name);
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  }, [directory, salesRepFilter, stateFilter]);

  const selectedSet = useMemo(
    () => new Set(selectedFranchisees.map((s) => s.toLowerCase().trim())),
    [selectedFranchisees]
  );
  const excludedSet = useMemo(
    () => new Set(excludedFranchisees.map((s) => s.toLowerCase().trim())),
    [excludedFranchisees]
  );
  const unactionedSet = useMemo(
    () => new Set(unactionedLeaveNames.map((s) => s.toLowerCase().trim())),
    [unactionedLeaveNames]
  );

  // Campaign engagement lookup sets for row badges when a campaign cohort is loaded
  const campaignOpenedSet = useMemo(
    () => new Set((campaignCohort?.cohorts.opened || []).map((s) => s.toLowerCase().trim())),
    [campaignCohort]
  );
  const campaignUnopenedSet = useMemo(
    () => new Set((campaignCohort?.cohorts.unopened || []).map((s) => s.toLowerCase().trim())),
    [campaignCohort]
  );

  const isNameIncluded = (item: FranchiseeDirectoryItem) => {
    if (selectedFranchisees.length === 0) return true;
    return (
      selectedSet.has(item.name.toLowerCase().trim()) ||
      selectedSet.has(item.id.toLowerCase()) ||
      Boolean(item.internalId && selectedSet.has(item.internalId.toLowerCase()))
    );
  };

  const isNameExcluded = (item: FranchiseeDirectoryItem) => {
    return (
      excludedSet.has(item.name.toLowerCase().trim()) ||
      excludedSet.has(item.id.toLowerCase()) ||
      Boolean(item.internalId && excludedSet.has(item.internalId.toLowerCase()))
    );
  };

  const counts = useMemo(() => {
    let included = 0;
    let excluded = 0;
    let net = 0;
    activeDirectory.forEach((item) => {
      const inc = isNameIncluded(item);
      const exc = isNameExcluded(item);
      if (inc) included++;
      if (exc) excluded++;
      if (inc && !exc) net++;
    });
    return { total: activeDirectory.length, included, excluded, net };
  }, [activeDirectory, selectedSet, excludedSet, selectedFranchisees.length]);

  const visibleRoster = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return activeDirectory.filter((item) => {
      if (rosterView === 'included' && (!isNameIncluded(item) || isNameExcluded(item))) {
        return false;
      }
      if (rosterView === 'excluded' && !isNameExcluded(item)) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.internalId || ''} ${item.id} ${item.email || ''} ${item.state || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeDirectory, rosterView, searchQuery, selectedSet, excludedSet, selectedFranchisees.length]);

  const allVisibleChecked =
    visibleRoster.length > 0 && visibleRoster.every((item) => checkedNames.has(item.name));
  const someVisibleChecked =
    !allVisibleChecked && visibleRoster.some((item) => checkedNames.has(item.name));

  const toggleCheckAllVisible = () => {
    const next = new Set(checkedNames);
    if (allVisibleChecked) {
      visibleRoster.forEach((item) => next.delete(item.name));
    } else {
      visibleRoster.forEach((item) => next.add(item.name));
    }
    setCheckedNames(next);
  };

  const toggleCheckRow = (name: string) => {
    const next = new Set(checkedNames);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setCheckedNames(next);
  };

  // Apply a cohort of franchisee names as either Target (Include) or Exclude
  const applyCohort = (names: string[], mode: 'include' | 'exclude', label: string) => {
    const uniqueSorted = Array.from(new Set(names.filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
    );
    if (mode === 'include') {
      onSelectedChange(uniqueSorted);
      // Remove newly included names from exclusions if they were previously excluded?
      // Keep user's explicit exclusions untouched unless they click Reset, or let them refine in Included tab.
      setActiveCohortLabel(`Included: ${label} (${uniqueSorted.length})`);
      setRosterView('included');
    } else {
      const merged = Array.from(new Set([...excludedFranchisees, ...uniqueSorted])).sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
      );
      onExcludedChange(merged);
      setActiveCohortLabel(`Excluded: ${label} (+${uniqueSorted.length})`);
    }
    setCheckedNames(new Set());
  };

  const handleToggleRowExclude = (item: FranchiseeDirectoryItem) => {
    const isExc = isNameExcluded(item);
    if (isExc) {
      const lowerName = item.name.toLowerCase().trim();
      onExcludedChange(
        excludedFranchisees.filter(
          (e) =>
            e.toLowerCase().trim() !== lowerName &&
            e.toLowerCase() !== item.id.toLowerCase() &&
            (!item.internalId || e.toLowerCase() !== item.internalId.toLowerCase())
        )
      );
    } else {
      onExcludedChange([...excludedFranchisees, item.name]);
    }
  };

  const handleBulkAction = (action: 'include' | 'exclude' | 'include_only') => {
    const targets = Array.from(checkedNames);
    if (targets.length === 0) return;

    if (action === 'include_only') {
      onSelectedChange(targets);
      setActiveCohortLabel(`Custom selection (${targets.length})`);
      setRosterView('included');
    } else if (action === 'include') {
      // Ensure checked items are in selectedFranchisees (if scoped) and removed from excludedFranchisees
      const targetLower = new Set(targets.map((t) => t.toLowerCase().trim()));
      onExcludedChange(
        excludedFranchisees.filter((e) => !targetLower.has(e.toLowerCase().trim()))
      );
      if (selectedFranchisees.length > 0) {
        onSelectedChange(Array.from(new Set([...selectedFranchisees, ...targets])));
      }
    } else if (action === 'exclude') {
      onExcludedChange(Array.from(new Set([...excludedFranchisees, ...targets])));
    }
    setCheckedNames(new Set());
  };

  const handleSelectCampaign = async (campaignId: string) => {
    setSelectedCampaignId(campaignId);
    if (!campaignId || !onFetchCampaignCohort) {
      setCampaignCohort(null);
      return;
    }
    setLoadingCohort(true);
    try {
      const data = await onFetchCampaignCohort(campaignId);
      setCampaignCohort(data);
    } finally {
      setLoadingCohort(false);
    }
  };

  // Paste list matching
  const parsedPasteMatches = useMemo(() => {
    const tokens = pasteText
      .split(/[\n,;]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return [];
    const tokenSet = new Set(tokens);
    return activeDirectory
      .filter(
        (f) =>
          tokenSet.has(f.name.toLowerCase().trim()) ||
          tokenSet.has(f.id.toLowerCase()) ||
          Boolean(f.internalId && tokenSet.has(f.internalId.toLowerCase())) ||
          Boolean(f.email && tokenSet.has(f.email.toLowerCase().trim()))
      )
      .map((f) => f.name);
  }, [pasteText, activeDirectory]);

  const handleResetAll = () => {
    onSelectedChange([]);
    onExcludedChange([]);
    if (onStateFilterChange) onStateFilterChange('all');
    setActiveCohortLabel(null);
    setCheckedNames(new Set());
    setRosterView('all');
    setSearchQuery('');
  };

  // Sent/completed prior campaigns sorted newest first
  const eligiblePriorCampaigns = useMemo(() => {
    return priorCampaigns
      .filter((c) => c.id && c.campaignType !== 'container' && (c.status === 'sent' || c.status === 'active' || (c.metrics?.sent || 0) > 0))
      .sort((a, b) => (b.sentAt || b.createdAt || '').localeCompare(a.sentAt || a.createdAt || ''));
  }, [priorCampaigns]);

  const stateCounts = useMemo(() => {
    const map: Record<string, string[]> = {};
    AUS_STATES.forEach((s) => (map[s] = []));
    directory.forEach((f) => {
      const st = String(f.status || '').toLowerCase().trim();
      if (st === 'inactive' || st === 'archived' || f.isArchived) return;
      const code = (f.state || '').toUpperCase().trim();
      if (code && map[code]) map[code].push(f.name);
    });
    return map;
  }, [directory]);

  return (
    <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
      {/* Live Targeting Summary Header */}
      <div className="px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
            Franchisee Targeting
          </span>
          <Badge
            variant="secondary"
            className="text-[11px] font-semibold bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20"
          >
            {selectedFranchisees.length > 0
              ? `${counts.included} targeted − ${counts.excluded} excluded = ${counts.net} net`
              : counts.excluded > 0
              ? `All active (${counts.total}) − ${counts.excluded} excluded = ${counts.net} net`
              : `All active (${counts.total})`}
          </Badge>
          {activeCohortLabel && (
            <span className="text-[10px] font-medium text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
              {activeCohortLabel}
            </span>
          )}
        </div>
        {(selectedFranchisees.length > 0 || excludedFranchisees.length > 0 || stateFilter !== 'all') && (
          <button
            type="button"
            onClick={handleResetAll}
            className="text-[11px] font-semibold text-slate-600 hover:text-[#095c7b] flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded px-1.5 py-0.5"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        )}
      </div>

      {/* Cohort Source Tabs */}
      <div className="px-3.5 py-2 border-b border-slate-200/80 bg-white space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
            Load Cohort:
          </span>
          {[
            { id: 'all', label: `All Active (${counts.total})`, icon: Users },
            { id: 'campaign', label: 'Prior Campaign (Open/Unopened)', icon: MailOpen },
            {
              id: 'leave',
              label: `Leave Register${unactionedLeaveNames.length > 0 ? ` (${unactionedLeaveNames.length})` : ''}`,
              icon: CalendarOff,
            },
            { id: 'state', label: 'By State', icon: Sparkles },
            { id: 'paste', label: 'Paste List', icon: ClipboardPaste },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = cohortTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCohortTab(tab.id as CohortSourceTab);
                  if (tab.id === 'all') {
                    onSelectedChange([]);
                    setActiveCohortLabel(null);
                  }
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                  active
                    ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                )}
              >
                <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Prior Campaign Cohort Controls */}
        {cohortTab === 'campaign' && (
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/90 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
              <SearchableSelect
                value={selectedCampaignId}
                onValueChange={handleSelectCampaign}
                placeholder="Select a prior campaign..."
                searchPlaceholder="Search past campaigns..."
                triggerClassName="bg-white text-xs h-8"
              >
                {eligiblePriorCampaigns.map((c) => (
                  <SearchableSelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SearchableSelectItem>
                ))}
              </SearchableSelect>
              {loadingCohort && (
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" />
                  <span>Analyzing delivery &amp; open logs...</span>
                </div>
              )}
            </div>

            {campaignCohort && !loadingCohort && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { key: 'unopened' as const, label: 'Unopened', names: campaignCohort.cohorts.unopened, tone: 'amber' },
                  { key: 'opened' as const, label: 'Opened', names: campaignCohort.cohorts.opened, tone: 'emerald' },
                  { key: 'clicked' as const, label: 'Clicked', names: campaignCohort.cohorts.clicked, tone: 'sky' },
                  { key: 'allSent' as const, label: 'All Sent', names: campaignCohort.cohorts.allSent, tone: 'slate' },
                ].map((seg) => (
                  <div
                    key={seg.key}
                    className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden text-[11px]"
                  >
                    <span className="px-2 py-1 font-semibold text-slate-700 border-r border-slate-100">
                      {seg.label} ({seg.names.length})
                    </span>
                    <button
                      type="button"
                      disabled={seg.names.length === 0}
                      onClick={() =>
                        applyCohort(seg.names, 'include', `${campaignCohort.campaignName} · ${seg.label}`)
                      }
                      className="px-2 py-1 font-semibold text-[#095c7b] hover:bg-[#095c7b]/10 disabled:opacity-40 cursor-pointer border-r border-slate-100"
                    >
                      Include
                    </button>
                    <button
                      type="button"
                      disabled={seg.names.length === 0}
                      onClick={() =>
                        applyCohort(seg.names, 'exclude', `${campaignCohort.campaignName} · ${seg.label}`)
                      }
                      className="px-2 py-1 font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                    >
                      Exclude
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Leave Register Cohort Controls */}
        {cohortTab === 'leave' && (
          <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-200/80 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-slate-700">
              <span className="font-semibold text-slate-900">
                {leaveCycleName || 'Active Leave Cycle'}
              </span>
              {loadingLeaveCohort && (
                <span className="ml-2 text-slate-500 inline-flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" /> Loading...
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <div className="inline-flex items-center rounded-lg border border-amber-300 bg-white overflow-hidden text-[11px]">
                <span className="px-2 py-1 font-semibold text-amber-800 border-r border-amber-100">
                  Not Actioned ({unactionedLeaveNames.length})
                </span>
                <button
                  type="button"
                  disabled={unactionedLeaveNames.length === 0}
                  onClick={() => applyCohort(unactionedLeaveNames, 'include', 'Leave Register · Not Actioned')}
                  className="px-2 py-1 font-semibold text-[#095c7b] hover:bg-[#095c7b]/10 disabled:opacity-40 cursor-pointer border-r border-amber-100"
                >
                  Include
                </button>
                <button
                  type="button"
                  disabled={unactionedLeaveNames.length === 0}
                  onClick={() => applyCohort(unactionedLeaveNames, 'exclude', 'Leave Register · Not Actioned')}
                  className="px-2 py-1 font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                >
                  Exclude
                </button>
              </div>
              <div className="inline-flex items-center rounded-lg border border-emerald-200 bg-white overflow-hidden text-[11px]">
                <span className="px-2 py-1 font-semibold text-emerald-800 border-r border-emerald-100">
                  Actioned ({actionedLeaveNames.length})
                </span>
                <button
                  type="button"
                  disabled={actionedLeaveNames.length === 0}
                  onClick={() => applyCohort(actionedLeaveNames, 'include', 'Leave Register · Actioned')}
                  className="px-2 py-1 font-semibold text-[#095c7b] hover:bg-[#095c7b]/10 disabled:opacity-40 cursor-pointer border-r border-emerald-100"
                >
                  Include
                </button>
                <button
                  type="button"
                  disabled={actionedLeaveNames.length === 0}
                  onClick={() => applyCohort(actionedLeaveNames, 'exclude', 'Leave Register · Actioned')}
                  className="px-2 py-1 font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                >
                  Exclude
                </button>
              </div>
            </div>
          </div>
        )}

        {/* State Cohort Controls */}
        {cohortTab === 'state' && (
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/90 flex flex-wrap gap-1.5 items-center">
            {AUS_STATES.map((st) => {
              const names = stateCounts[st] || [];
              if (names.length === 0) return null;
              return (
                <div
                  key={st}
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden text-[11px]"
                >
                  <span className="px-2 py-1 font-semibold text-slate-700 border-r border-slate-100">
                    {st} ({names.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => applyCohort(names, 'include', `State: ${st}`)}
                    className="px-2 py-1 font-semibold text-[#095c7b] hover:bg-[#095c7b]/10 cursor-pointer border-r border-slate-100"
                  >
                    Include
                  </button>
                  <button
                    type="button"
                    onClick={() => applyCohort(names, 'exclude', `State: ${st}`)}
                    className="px-2 py-1 font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    Exclude
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Paste List Controls */}
        {cohortTab === 'paste' && (
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/90 space-y-2">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={2}
              placeholder="Paste franchisee names, IDs, or emails (comma or newline separated)..."
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#095c7b]"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-600">
                Matched: <strong className="text-slate-900">{parsedPasteMatches.length}</strong> franchisee(s)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={parsedPasteMatches.length === 0}
                  onClick={() => {
                    applyCohort(parsedPasteMatches, 'include', 'Pasted List');
                    setPasteText('');
                  }}
                  className="h-7 text-[11px] text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/10 cursor-pointer"
                >
                  Bulk Include ({parsedPasteMatches.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={parsedPasteMatches.length === 0}
                  onClick={() => {
                    applyCohort(parsedPasteMatches, 'exclude', 'Pasted List');
                    setPasteText('');
                  }}
                  className="h-7 text-[11px] text-rose-600 border-rose-200 hover:bg-rose-50 cursor-pointer"
                >
                  Bulk Exclude ({parsedPasteMatches.length})
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Roster Search & View Tabs */}
      <div className="px-3.5 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-white">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search territory name, ID, email, or state..."
            className="h-8 pl-8 pr-7 text-xs bg-slate-50/70 border-slate-200 focus-visible:ring-[#095c7b]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear franchisee search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[11px]">
          {[
            { id: 'all' as const, label: `All (${counts.total})` },
            { id: 'included' as const, label: `Included (${counts.net})` },
            { id: 'excluded' as const, label: `Excluded (${counts.excluded})` },
          ].map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setRosterView(v.id)}
              className={cn(
                'px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
                rosterView === v.id
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sticky Bulk Action Bar */}
      <div className="px-3.5 py-1.5 bg-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <button
          type="button"
          onClick={toggleCheckAllVisible}
          className="inline-flex items-center gap-2 font-medium text-slate-700 hover:text-slate-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
        >
          <span
            className={cn(
              'flex h-4 w-4 items-center justify-center rounded border transition-colors',
              allVisibleChecked || someVisibleChecked
                ? 'bg-[#095c7b] border-[#095c7b] text-white'
                : 'bg-white border-slate-300'
            )}
          >
            {allVisibleChecked && <Check className="h-3 w-3 stroke-[3]" />}
            {someVisibleChecked && <Minus className="h-3 w-3 stroke-[3]" />}
          </span>
          <span>
            {checkedNames.size > 0
              ? `${checkedNames.size} checked`
              : `Select all visible (${visibleRoster.length})`}
          </span>
        </button>

        {checkedNames.size > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleBulkAction('include')}
              className="px-2 py-0.5 rounded bg-[#095c7b] text-white font-semibold hover:bg-[#074b64] cursor-pointer"
            >
              Include ({checkedNames.size})
            </button>
            <button
              type="button"
              onClick={() => handleBulkAction('include_only')}
              className="px-2 py-0.5 rounded bg-white border border-[#095c7b]/40 text-[#095c7b] font-semibold hover:bg-[#095c7b]/10 cursor-pointer"
            >
              Target Only These
            </button>
            <button
              type="button"
              onClick={() => handleBulkAction('exclude')}
              className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer"
            >
              Exclude ({checkedNames.size})
            </button>
            <button
              type="button"
              onClick={() => setCheckedNames(new Set())}
              className="px-1.5 py-0.5 text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Franchisee Roster */}
      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
        {visibleRoster.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {directory.length === 0
              ? 'Loading franchisee directory...'
              : 'No franchisees match the current filter.'}
          </div>
        ) : (
          visibleRoster.map((item) => {
            const isChecked = checkedNames.has(item.name);
            const isInc = isNameIncluded(item);
            const isExc = isNameExcluded(item);
            const isUnactionedLeave = unactionedSet.has(item.name.toLowerCase().trim());
            const isCampUnopened = campaignUnopenedSet.has(item.name.toLowerCase().trim());
            const isCampOpened = campaignOpenedSet.has(item.name.toLowerCase().trim());

            return (
              <div
                key={item.id}
                className={cn(
                  'px-3.5 py-1.5 flex items-center justify-between gap-2 text-xs transition-colors hover:bg-slate-50',
                  isExc && 'bg-rose-50/40',
                  !isInc && !isExc && 'opacity-65'
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    aria-label={`Select ${item.name}`}
                    onClick={() => toggleCheckRow(item.name)}
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                      isChecked
                        ? 'bg-[#095c7b] border-[#095c7b] text-white'
                        : 'bg-white border-slate-300 hover:border-slate-400'
                    )}
                  >
                    {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={cn('font-medium text-slate-800 truncate', isExc && 'line-through text-slate-400')}>
                        {item.name}
                      </span>
                      {item.state && (
                        <span className="text-[10px] font-semibold px-1.5 py-0 rounded bg-slate-100 text-slate-600 shrink-0">
                          {item.state}
                        </span>
                      )}
                      {cohortTab === 'leave' && isUnactionedLeave && (
                        <span className="text-[10px] font-semibold px-1.5 py-0 rounded bg-amber-100 text-amber-800 shrink-0">
                          Not Actioned
                        </span>
                      )}
                      {cohortTab === 'campaign' && isCampUnopened && (
                        <span className="text-[10px] font-semibold px-1.5 py-0 rounded bg-amber-100 text-amber-800 shrink-0">
                          Unopened
                        </span>
                      )}
                      {cohortTab === 'campaign' && isCampOpened && (
                        <span className="text-[10px] font-semibold px-1.5 py-0 rounded bg-emerald-100 text-emerald-800 shrink-0">
                          Opened
                        </span>
                      )}
                    </div>
                    {item.email && (
                      <span className="text-[10px] text-slate-400 truncate block">{item.email}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isExc ? (
                    <button
                      type="button"
                      onClick={() => handleToggleRowExclude(item)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-100 text-rose-700 hover:bg-rose-200 cursor-pointer"
                      title="Remove exclusion"
                    >
                      <ShieldAlert className="h-2.5 w-2.5" /> Excluded
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleToggleRowExclude(item)}
                      className="px-2 py-0.5 rounded-md text-[10px] font-medium text-slate-500 border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer transition-colors"
                      title={`Exclude ${item.name}`}
                    >
                      Exclude
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
