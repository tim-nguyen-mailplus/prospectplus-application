'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { firestore } from '@/lib/firebase';
import { collection, doc, getDocs, updateDoc } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Loader } from '@/components/ui/loader';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Award,
  Briefcase,
  Calendar as CalendarIcon,
  DollarSign,
  Download,
  ExternalLink,
  Filter,
  GitBranch,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { format, isWithinInterval, parseISO, startOfDay, endOfDay } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { cn } from '@/lib/utils';

export interface CsResellRecord {
  id: string;
  sourceCollection: 'cs_requests' | 'cancellations';
  leadId: string;
  companyName: string;
  franchiseeName: string;
  origin: 'direct_resell' | 'cs_request';
  processedBy: string;
  processedByEmail: string;
  processedAt: string;
  previousMRR: number;
  newMRR: number;
  mrrDelta: number;
  processCommission: boolean;
  scfId?: string | null;
  notes?: string;
}

interface ResellFilters {
  searchQuery: string;
  origin: 'all' | 'direct_resell' | 'cs_request';
  processor: string;
  commission: 'all' | 'yes' | 'no';
  dateRange: DateRange | undefined;
}

const INITIAL_FILTERS: ResellFilters = {
  searchQuery: '',
  origin: 'all',
  processor: 'all',
  commission: 'all',
  dateRange: undefined,
};

interface CsResellsReportTabProps {
  canExport: boolean;
  onRequestExport?: () => void;
}

export function CsResellsReportTab({ canExport, onRequestExport }: CsResellsReportTabProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [records, setRecords] = useState<CsResellRecord[]>([]);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const {
    draftFilters,
    appliedFilters,
    hasUnappliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
  } = useStagedFilters<ResellFilters>(INITIAL_FILTERS);

  const fetchResells = async () => {
    setRefreshing(true);
    try {
      const [csSnap, cancelSnap] = await Promise.all([
        getDocs(collection(firestore, 'cs_requests')),
        getDocs(collection(firestore, 'cancellations')),
      ]);

      const isResellDoc = (d: any) => {
        const notes = String(d.notes || '').toLowerCase();
        const saveStrategy = String(d.saveStrategy || '').toLowerCase();
        const reqType = String(d.requestType || '').toLowerCase();
        return (
          d.status === 'Saved' &&
          (d.isResell === true ||
            d.origin === 'direct_resell' ||
            reqType === 'resell' ||
            saveStrategy.includes('resell') ||
            notes.includes('resell workflow') ||
            notes.includes('direct resell'))
        );
      };

      const mapDoc = (
        docSnap: any,
        sourceCollection: 'cs_requests' | 'cancellations'
      ): CsResellRecord => {
        const d = docSnap.data();
        const prev = Number(d.previousMRR ?? d.originalMRR ?? 0);
        const next = Number(d.newMRR ?? d.savedMRR ?? 0);
        const delta = d.mrrDelta !== undefined ? Number(d.mrrDelta) : Math.round((next - prev) * 100) / 100;
        return {
          id: docSnap.id,
          sourceCollection,
          leadId: String(d.leadId || ''),
          companyName: d.companyName || 'Unknown Company',
          franchiseeName: d.franchiseeName || d.franchisee || 'Unassigned',
          origin: d.origin === 'direct_resell' ? 'direct_resell' : 'cs_request',
          processedBy: d.processedBy || d.requestedBy || 'Unknown',
          processedByEmail: d.processedByEmail || '',
          processedAt: d.processedAt || d.updatedAt || d.createdAt || '',
          previousMRR: Number.isFinite(prev) ? prev : 0,
          newMRR: Number.isFinite(next) ? next : 0,
          mrrDelta: Number.isFinite(delta) ? delta : 0,
          processCommission: Boolean(d.processCommission || d.isEligibleForCommission),
          scfId: d.scfId || null,
          notes: d.notes || '',
        };
      };

      const combined: CsResellRecord[] = [
        ...csSnap.docs.filter((docSnap) => isResellDoc(docSnap.data())).map((docSnap) => mapDoc(docSnap, 'cs_requests')),
        ...cancelSnap.docs.filter((docSnap) => isResellDoc(docSnap.data())).map((docSnap) => mapDoc(docSnap, 'cancellations')),
      ];

      combined.sort((a, b) => new Date(b.processedAt || 0).getTime() - new Date(a.processedAt || 0).getTime());
      setRecords(combined);
    } catch (err) {
      console.error('Error fetching CS resell records:', err);
      toast({
        variant: 'destructive',
        title: 'Failed to load CS Resells',
        description: 'Could not retrieve resell records from Firestore.',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchResells();
  }, []);

  const processorOptions = useMemo(() => {
    const names = Array.from(new Set(records.map((r) => r.processedBy).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'all', label: 'All Processors' },
      ...names.map((name) => ({ value: name, label: name })),
    ];
  }, [records]);

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (appliedFilters.origin !== 'all' && r.origin !== appliedFilters.origin) return false;
      if (appliedFilters.processor !== 'all' && r.processedBy !== appliedFilters.processor) return false;
      if (appliedFilters.commission === 'yes' && !r.processCommission) return false;
      if (appliedFilters.commission === 'no' && r.processCommission) return false;

      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const hay = `${r.companyName} ${r.franchiseeName} ${r.processedBy} ${r.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (appliedFilters.dateRange?.from && r.processedAt) {
        try {
          const dt = parseISO(r.processedAt);
          const from = startOfDay(appliedFilters.dateRange.from);
          const to = endOfDay(appliedFilters.dateRange.to || appliedFilters.dateRange.from);
          if (!isWithinInterval(dt, { start: from, end: to })) return false;
        } catch {
          // ignore unparseable dates
        }
      }
      return true;
    });
  }, [records, appliedFilters]);

  const metrics = useMemo(() => {
    const total = filteredRecords.length;
    const directCount = filteredRecords.filter((r) => r.origin === 'direct_resell').length;
    const csReqCount = filteredRecords.filter((r) => r.origin === 'cs_request').length;
    const commissionCount = filteredRecords.filter((r) => r.processCommission).length;
    const netMrrDelta = filteredRecords.reduce((sum, r) => sum + (r.mrrDelta || 0), 0);
    return {
      total,
      directCount,
      csReqCount,
      commissionCount,
      commissionShare: total > 0 ? Math.round((commissionCount / total) * 100) : 0,
      netMrrDelta: Math.round(netMrrDelta * 100) / 100,
    };
  }, [filteredRecords]);

  const handleToggleCommission = async (rec: CsResellRecord, nextVal: boolean) => {
    setTogglingId(rec.id);
    try {
      await updateDoc(doc(firestore, rec.sourceCollection, rec.id), {
        processCommission: nextVal,
        isEligibleForCommission: nextVal,
        updatedAt: new Date().toISOString(),
      });
      setRecords((prev) =>
        prev.map((item) => (item.id === rec.id && item.sourceCollection === rec.sourceCollection ? { ...item, processCommission: nextVal } : item))
      );
      toast({
        title: nextVal ? 'Commission Enabled' : 'Commission Removed',
        description: `${rec.companyName} marked as ${nextVal ? 'commission-eligible' : 'non-commission'}.`,
      });
    } catch (err) {
      console.error('Failed to update resell commission flag:', err);
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: 'Could not update commission status.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleExportCsv = () => {
    if (!canExport) {
      onRequestExport?.();
      return;
    }
    const headers = [
      'Processed Date',
      'Company Name',
      'Franchisee',
      'Origin',
      'Processed By',
      'Previous MRR',
      'New MRR',
      'MRR Delta',
      'Commission Eligible',
      'SCF ID',
    ];
    const rows = filteredRecords.map((r) => [
      r.processedAt ? format(new Date(r.processedAt), 'yyyy-MM-dd HH:mm') : '',
      `"${(r.companyName || '').replace(/"/g, '""')}"`,
      `"${(r.franchiseeName || '').replace(/"/g, '""')}"`,
      r.origin === 'direct_resell' ? 'Reinstated Account (No CS Request)' : 'From CS Request',
      `"${(r.processedBy || '').replace(/"/g, '""')}"`,
      r.previousMRR.toFixed(2),
      r.newMRR.toFixed(2),
      r.mrrDelta.toFixed(2),
      r.processCommission ? 'Yes' : 'No',
      r.scfId || '',
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cs-resells-report-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="bg-white border-l-4 border-l-[#095c7b] shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Total CS Resells</span>
              <Briefcase className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-2">{metrics.total}</div>
            <p className="text-[11px] text-slate-500 mt-1">All completed resell saves</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-indigo-500 shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Reinstated Accounts (No CS Req)</span>
              <Sparkles className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            </div>
            <div className="text-2xl font-bold text-indigo-900 mt-2">{metrics.directCount}</div>
            <p className="text-[11px] text-slate-500 mt-1">Started outside CS Requests</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-sky-500 shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>From CS Request</span>
              <GitBranch className="h-4 w-4 text-sky-600" aria-hidden="true" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-2">{metrics.csReqCount}</div>
            <p className="text-[11px] text-slate-500 mt-1">Linked to CS / Cancellation</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-amber-500 shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Commission-Eligible</span>
              <Award className="h-4 w-4 text-amber-600" aria-hidden="true" />
            </div>
            <div className="text-2xl font-bold text-amber-900 mt-2">{metrics.commissionCount}</div>
            <p className="text-[11px] text-slate-500 mt-1">{metrics.commissionShare}% of filtered resells</p>
          </CardContent>
        </Card>

        <Card className="bg-white border-l-4 border-l-emerald-500 shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Net MRR Impact</span>
              <DollarSign className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            </div>
            <div className={cn('text-2xl font-bold mt-2', metrics.netMrrDelta >= 0 ? 'text-emerald-700' : 'text-rose-700')}>
              {metrics.netMrrDelta >= 0 ? `+$${metrics.netMrrDelta.toFixed(0)}` : `-$${Math.abs(metrics.netMrrDelta).toFixed(0)}`}/mo
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Projected recurring delta</p>
          </CardContent>
        </Card>
      </div>

      {/* Staged Filter Bar */}
      <Card className="bg-white shadow-xs border">
        <CardContent className="p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="space-y-1.5">
              <Label htmlFor="resell-search" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                Search
              </Label>
              <Input
                id="resell-search"
                placeholder="Company, franchisee, processor..."
                value={draftFilters.searchQuery}
                onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <GitBranch className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                Resell Origin
              </Label>
              <SearchableSelect
                value={draftFilters.origin}
                onValueChange={(val) => updateDraftFilter('origin', val as ResellFilters['origin'])}
                options={[
                  { value: 'all', label: 'All Origins' },
                  { value: 'direct_resell', label: 'Reinstated Accounts (No CS Request)' },
                  { value: 'cs_request', label: 'From CS Request' },
                ]}
                placeholder="All Origins"
                searchPlaceholder="Filter origin..."
                triggerClassName="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                Processed By
              </Label>
              <SearchableSelect
                value={draftFilters.processor}
                onValueChange={(val) => updateDraftFilter('processor', val)}
                options={processorOptions}
                placeholder="All Processors"
                searchPlaceholder="Search processor..."
                triggerClassName="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                Commission Status
              </Label>
              <SearchableSelect
                value={draftFilters.commission}
                onValueChange={(val) => updateDraftFilter('commission', val as ResellFilters['commission'])}
                options={[
                  { value: 'all', label: 'All Commission Modes' },
                  { value: 'yes', label: 'Commission Tracked Only' },
                  { value: 'no', label: 'Non-Commission Only' },
                ]}
                placeholder="All Commission Modes"
                searchPlaceholder="Filter commission..."
                triggerClassName="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <CalendarIcon className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                Processed Date Range
              </Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-full h-9 justify-start text-left text-xs font-normal bg-white">
                    <CalendarIcon className="mr-2 h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    {draftFilters.dateRange?.from
                      ? draftFilters.dateRange.to
                        ? `${format(draftFilters.dateRange.from, 'MMM d')} – ${format(draftFilters.dateRange.to, 'MMM d, yyyy')}`
                        : format(draftFilters.dateRange.from, 'MMM d, yyyy')
                      : 'All Dates'}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="end">
                  <Calendar
                    mode="range"
                    selected={draftFilters.dateRange}
                    onSelect={(range) => updateDraftFilter('dateRange', range)}
                    numberOfMonths={2}
                  />
                </PopoverContent>
              </Popover>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <ApplyFiltersButton
                hasUnappliedFilters={hasUnappliedFilters}
                onApply={() => applyFilters()}
              />
              <Button type="button" variant="ghost" size="sm" onClick={() => resetFilters()} className="h-8 text-xs text-slate-600">
                <Filter className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                Reset
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={fetchResells} disabled={refreshing} className="h-8 text-xs bg-white">
                <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} aria-hidden="true" />
                Refresh
              </Button>
              <Button type="button" size="sm" onClick={handleExportCsv} className="h-8 text-xs bg-[#095c7b] hover:bg-[#074760] text-white">
                <Download className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                Export Resells CSV
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Results Table */}
      <Card className="bg-white shadow-xs border">
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-base font-semibold text-slate-900">
            Customer Success Resells ({filteredRecords.length})
          </CardTitle>
          <CardDescription className="text-xs">
            Tracks all Resells processed by Customer Success, including Reinstated Accounts initiated without a prior CS Request.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80">
                  <TableHead className="text-xs">Processed Date</TableHead>
                  <TableHead className="text-xs">Company</TableHead>
                  <TableHead className="text-xs">Franchisee</TableHead>
                  <TableHead className="text-xs">Origin</TableHead>
                  <TableHead className="text-xs">Processed By</TableHead>
                  <TableHead className="text-xs text-right">MRR Impact</TableHead>
                  <TableHead className="text-xs text-center">Commission</TableHead>
                  <TableHead className="text-xs text-right">SCF</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-10 text-xs text-slate-500">
                      No CS resell records match your current filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRecords.map((rec) => (
                    <TableRow key={`${rec.sourceCollection}-${rec.id}`} className="hover:bg-slate-50/70">
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                        {rec.processedAt ? format(new Date(rec.processedAt), 'dd MMM yyyy, HH:mm') : '—'}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">
                        {rec.leadId ? (
                          <Link href={`/companies/${rec.leadId}`} className="text-[#095c7b] hover:underline">
                            {rec.companyName}
                          </Link>
                        ) : (
                          rec.companyName
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">{rec.franchiseeName}</TableCell>
                      <TableCell className="text-xs">
                        {rec.origin === 'direct_resell' ? (
                          <Badge variant="outline" className="bg-indigo-50 text-indigo-800 border-indigo-200 text-[11px] font-semibold">
                            Reinstated Account (No CS Req)
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-200 text-[11px] font-semibold">
                            From CS Request
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700 font-medium">{rec.processedBy}</TableCell>
                      <TableCell className="text-xs text-right whitespace-nowrap">
                        <span className="text-slate-500">${rec.previousMRR.toFixed(0)}</span>
                        <span className="mx-1 text-slate-400">&rarr;</span>
                        <span className="font-semibold text-slate-900">${rec.newMRR.toFixed(0)}</span>
                        <span
                          className={cn(
                            'ml-1.5 text-[11px] font-bold',
                            rec.mrrDelta > 0 ? 'text-emerald-700' : rec.mrrDelta < 0 ? 'text-rose-700' : 'text-slate-500'
                          )}
                        >
                          ({rec.mrrDelta >= 0 ? `+$${rec.mrrDelta.toFixed(0)}` : `-$${Math.abs(rec.mrrDelta).toFixed(0)}`})
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="inline-flex items-center gap-2">
                          <Switch
                            checked={rec.processCommission}
                            disabled={togglingId === rec.id}
                            onCheckedChange={(checked) => handleToggleCommission(rec, checked)}
                            aria-label={`Toggle commission for ${rec.companyName}`}
                            className="focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                          />
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        {rec.scfId ? (
                          <Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs text-[#095c7b]">
                            <a href={`/scf/${rec.scfId}`} target="_blank" rel="noopener noreferrer">
                              View <ExternalLink className="h-3 w-3 ml-1" aria-hidden="true" />
                            </a>
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
