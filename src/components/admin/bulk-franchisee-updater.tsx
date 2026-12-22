'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Loader } from '@/components/ui/loader';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { CustomBulkSelectControl } from '@/components/ui/custom-bulk-select-control';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { isAdminUser } from '@/lib/lead-permissions';
import { buildAssignableFranchisees } from '@/lib/franchisee-resolver';
import {
  getLeadsFromFirebase,
  getCompaniesFromFirebase,
  getAllFranchisees,
  updateLeadDetails,
} from '@/services/firebase';
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite';
import type { Franchisee, Lead } from '@/lib/types';
import { buildFranchiseeLookup, buildFranchiseeFilterOptions } from '@/lib/franchisee-resolver';
import { formatBucketLabel } from '@/lib/lead-stage-analytics';
import { cn, parseDateString } from '@/lib/utils';
import { format, startOfDay, endOfDay } from 'date-fns';
import type { DateRange as DayPickerDateRange } from 'react-day-picker';
import {
  Search,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Building2,
  Briefcase,
  Users,
  RefreshCw,
  ArrowRightLeft,
  CheckSquare,
  X,
  ExternalLink,
  MapPin,
  Layers,
  Tag,
} from 'lucide-react';

type RecordTypeFilter = 'all' | 'lead' | 'company';

interface UnifiedRecord extends Lead {
  recordType: 'lead' | 'company';
}

interface FilterState {
  searchTerm: string;
  recordType: RecordTypeFilter;
  franchisee: string[];
  status: string[];
  bucket: string[];
  state: string[];
  dateRange: DayPickerDateRange | undefined;
}

const INITIAL_FILTERS: FilterState = {
  searchTerm: '',
  recordType: 'all',
  franchisee: [],
  status: [],
  bucket: [],
  state: [],
  dateRange: undefined,
};

const RECORD_TYPE_OPTIONS: SearchableSelectOption[] = [
  { value: 'all', label: 'All Records (Leads & Companies)' },
  { value: 'lead', label: 'Leads Only' },
  { value: 'company', label: 'Companies Only' },
];

export function BulkFranchiseeUpdater() {
  const { userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const [items, setItems] = useState<UnifiedRecord[]>([]);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [loading, setLoading] = useState(true);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<FilterState>(INITIAL_FILTERS);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'all'>(100);
  const [jumpPageInput, setJumpPageInput] = useState('');

  // Selection & bulk update state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetFranchiseeId, setTargetFranchiseeId] = useState<string>('');
  const [syncToNetSuite, setSyncToNetSuite] = useState<boolean>(true);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<{ current: number; total: number } | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [leadsData, companiesData, franchiseesData] = await Promise.all([
        getLeadsFromFirebase({ summary: true }),
        getCompaniesFromFirebase({ skipCoordinateCheck: true }),
        getAllFranchisees(),
      ]);

      const leadRecords: UnifiedRecord[] = leadsData.map((l) => ({
        ...l,
        isCompany: false,
        recordType: 'lead',
      }));

      const companyRecords: UnifiedRecord[] = companiesData.map((c) => ({
        ...c,
        isCompany: true,
        recordType: 'company',
      }));

      setItems([...leadRecords, ...companyRecords]);
      setFranchisees(franchiseesData);
    } catch (error) {
      console.error('Failed to fetch leads, companies, and franchisees:', error);
      toast({
        variant: 'destructive',
        title: 'Loading Error',
        description: 'Could not load leads, companies, or franchisee directory.',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Reset pagination when applied filters or page size change
  useEffect(() => {
    setCurrentPage(1);
    setJumpPageInput('');
  }, [appliedFilters, pageSize]);

  // Franchisee lookup & options (alphabetically sorted)
  const franchiseeLookup = useMemo(
    () => buildFranchiseeLookup(franchisees, items),
    [franchisees, items]
  );

  const franchiseeFilterOptions: Option[] = useMemo(
    () => buildFranchiseeFilterOptions(franchisees, items),
    [franchisees, items]
  );

  const assignableFranchisees = useMemo(
    () => buildAssignableFranchisees(franchisees, isAdminUser(userProfile, isSuperAdmin)),
    [franchisees, userProfile, isSuperAdmin]
  );

  const targetFranchiseeOptions: SearchableSelectOption[] = useMemo(() => {
    const seen = new Set<string>();
    const opts: SearchableSelectOption[] = [];

    for (const f of assignableFranchisees) {
      const id = String(f.internalId || f.id || '').trim();
      const name = String(f.name || '').trim();
      if (!id || !name || seen.has(id)) continue;
      seen.add(id);
      opts.push({
        value: id,
        label: name,
        sublabel: `ID: ${id}`,
      });
    }

    return opts.sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [assignableFranchisees]);

  const statusOptions: Option[] = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      const s = item.customerStatus || item.status;
      if (s) set.add(String(s));
    });
    const list = Array.from(set)
      .sort((a, b) => a.localeCompare(b))
      .map((s) => ({ value: s, label: s }));
    return [{ value: 'none', label: 'None / No Status' }, ...list];
  }, [items]);

  const bucketOptions: Option[] = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.bucket) set.add(String(item.bucket));
    });
    const list = Array.from(set)
      .map((b) => ({ value: b, label: formatBucketLabel(b) }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return [{ value: 'none', label: 'Unassigned / None' }, ...list];
  }, [items]);

  const stateOptions: Option[] = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      const st = (item.address?.state || item.state || '').trim().toUpperCase();
      if (st) set.add(st);
    });
    const list = Array.from(set)
      .sort((a, b) => a.localeCompare(b))
      .map((st) => ({ value: st, label: st }));
    return [{ value: 'none', label: 'No State' }, ...list];
  }, [items]);

  // Apply filters
  const filteredItems = useMemo(() => {
    const search = appliedFilters.searchTerm.trim().toLowerCase();

    return items.filter((item) => {
      if (appliedFilters.recordType !== 'all' && item.recordType !== appliedFilters.recordType) {
        return false;
      }

      if (search) {
        const companyName = (item.companyName || '').toLowerCase();
        const id = (item.id || '').toLowerCase();
        const entityId = (item.entityId || '').toLowerCase();
        const email = (item.customerEmail || item.customerServiceEmail || '').toLowerCase();
        const suburb = (item.address?.city || item.city || '').toLowerCase();
        const zip = (item.address?.zip || item.zip || '').toLowerCase();
        const matchesSearch =
          companyName.includes(search) ||
          id.includes(search) ||
          entityId.includes(search) ||
          email.includes(search) ||
          suburb.includes(search) ||
          zip.includes(search);
        if (!matchesSearch) return false;
      }

      if (appliedFilters.franchisee.length > 0) {
        if (!franchiseeLookup.matchesFilter(item, appliedFilters.franchisee)) {
          return false;
        }
      }

      if (appliedFilters.status.length > 0) {
        const statusVal = String(item.customerStatus || item.status || 'none');
        if (!appliedFilters.status.includes(statusVal)) return false;
      }

      if (appliedFilters.bucket.length > 0) {
        const bucketVal = String(item.bucket || 'none');
        if (!appliedFilters.bucket.includes(bucketVal)) return false;
      }

      if (appliedFilters.state.length > 0) {
        const stateVal = (item.address?.state || item.state || '').trim().toUpperCase() || 'none';
        if (!appliedFilters.state.includes(stateVal)) return false;
      }

      if (appliedFilters.dateRange?.from) {
        const created = parseDateString((item as any).createdAt || item.dateLeadEntered);
        if (!created) return false;
        const from = startOfDay(appliedFilters.dateRange.from);
        const to = appliedFilters.dateRange.to
          ? endOfDay(appliedFilters.dateRange.to)
          : endOfDay(appliedFilters.dateRange.from);
        if (created < from || created > to) return false;
      }

      return true;
    });
  }, [items, appliedFilters, franchiseeLookup]);

  // Pagination
  const totalPages = useMemo(() => {
    if (pageSize === 'all') return 1;
    return Math.max(1, Math.ceil(filteredItems.length / pageSize));
  }, [filteredItems.length, pageSize]);

  const paginatedItems = useMemo(() => {
    if (pageSize === 'all') return filteredItems;
    const start = (currentPage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, currentPage, pageSize]);

  // Selection helpers
  const allOnPageSelected =
    paginatedItems.length > 0 && paginatedItems.every((i) => selectedIds.includes(i.id));

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      const pageIds = new Set(paginatedItems.map((i) => i.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      const next = new Set(selectedIds);
      paginatedItems.forEach((i) => next.add(i.id));
      setSelectedIds(Array.from(next));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectedRecords = useMemo(() => {
    const idSet = new Set(selectedIds);
    return items.filter((i) => idSet.has(i.id));
  }, [items, selectedIds]);

  const selectedBreakdown = useMemo(() => {
    let leadsCount = 0;
    let companiesCount = 0;
    selectedRecords.forEach((r) => {
      if (r.recordType === 'company') companiesCount++;
      else leadsCount++;
    });
    return { leadsCount, companiesCount };
  }, [selectedRecords]);

  const targetFranchisee = useMemo(
    () =>
      assignableFranchisees.find(
        (f) =>
          String(f.internalId || '') === targetFranchiseeId ||
          String(f.id || '') === targetFranchiseeId
      ) || null,
    [assignableFranchisees, targetFranchiseeId]
  );

  const handleBulkReassignFranchisee = async () => {
    if (selectedRecords.length === 0 || !targetFranchisee) return;

    const franchiseeId = String(targetFranchisee.internalId || targetFranchisee.id);
    const franchiseeName = targetFranchisee.name;

    setUpdating(true);
    setUpdateProgress({ current: 0, total: selectedRecords.length });

    let successCount = 0;
    let failCount = 0;
    const updatedIds = new Set<string>();

    for (let i = 0; i < selectedRecords.length; i++) {
      const record = selectedRecords[i];
      try {
        await updateLeadDetails(record.id, record, {
          franchisee: franchiseeName,
          franchisee_id: franchiseeId,
        });

        if (syncToNetSuite) {
          sendCompanyCustomerUpdateToNetSuite({
            internalId: record.internalId || record.internalid || record.id,
            companyName: record.companyName || '',
            email: record.customerServiceEmail || record.customerEmail || '',
            serviceEmail: record.customerServiceEmail || '',
            accountsEmail: record.customerEmail || '',
            phone: record.customerPhone || '',
            website: record.websiteUrl || '',
            industry: record.industryCategory || '',
            franchiseeId,
            prospectPlusId: record.id,
            abn: record.abn || '',
            userEmail: userProfile?.email || undefined,
          }).catch((nsErr) => {
            console.warn(`NetSuite sync warning for ${record.id}:`, nsErr);
          });
        }

        updatedIds.add(record.id);
        successCount++;
      } catch (err) {
        console.error(`Failed to update franchisee for ${record.recordType} ${record.id}:`, err);
        failCount++;
      }

      setUpdateProgress({ current: i + 1, total: selectedRecords.length });
    }

    // Update local state for succeeded records
    setItems((prev) =>
      prev.map((item) =>
        updatedIds.has(item.id)
          ? { ...item, franchisee: franchiseeName, franchisee_id: franchiseeId }
          : item
      )
    );

    setUpdating(false);
    setUpdateProgress(null);
    setIsConfirmOpen(false);
    setSelectedIds([]);

    toast({
      title: 'Bulk Franchisee Update Complete',
      description: `Reassigned ${successCount} record(s) to ${franchiseeName}.${
        failCount > 0 ? ` (${failCount} failed)` : ''
      }`,
      variant: failCount > 0 && successCount === 0 ? 'destructive' : 'default',
    });
  };

  const handleJumpPage = () => {
    const parsed = parseInt(jumpPageInput, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= totalPages) {
      setCurrentPage(parsed);
      setJumpPageInput('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Filters Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200">
              {items.filter((i) => i.recordType === 'lead').length.toLocaleString()} Leads
            </Badge>
            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
              {items.filter((i) => i.recordType === 'company').length.toLocaleString()} Companies
            </Badge>
            <Badge variant="secondary" className="font-medium">
              {filteredItems.length.toLocaleString()} Matching
            </Badge>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            Refresh Data
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-slate-500" />
              Search Name, ID, Suburb
            </label>
            <Input
              placeholder="Company name, ID, email, suburb..."
              value={draftFilters.searchTerm}
              onChange={(e) => updateDraftFilter('searchTerm', e.target.value)}
              onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
              className="h-9 text-sm bg-white"
            />
          </div>

          {/* Record Type */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-slate-500" />
              Record Type
            </label>
            <SearchableSelect
              value={draftFilters.recordType}
              onValueChange={(val) =>
                updateDraftFilter('recordType', (val as RecordTypeFilter) || 'all')
              }
              options={RECORD_TYPE_OPTIONS}
              placeholder="All Records"
              searchPlaceholder="Filter record type..."
              sortAlphabetically={false}
              triggerClassName="h-9 text-sm bg-white"
            />
          </div>

          {/* Current Franchisee */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-slate-500" />
              Current Franchisee
            </label>
            <MultiSelectCombobox
              options={franchiseeFilterOptions}
              selected={draftFilters.franchisee}
              onSelectedChange={(val) => updateDraftFilter('franchisee', val)}
              placeholder="All franchisees..."
              searchPlaceholder="Search franchisee..."
            />
          </div>

          {/* Status */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-slate-500" />
              Status
            </label>
            <MultiSelectCombobox
              options={statusOptions}
              selected={draftFilters.status}
              onSelectedChange={(val) => updateDraftFilter('status', val)}
              placeholder="All statuses..."
              searchPlaceholder="Search status..."
            />
          </div>

          {/* Bucket */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Briefcase className="h-3.5 w-3.5 text-slate-500" />
              Bucket
            </label>
            <MultiSelectCombobox
              options={bucketOptions}
              selected={draftFilters.bucket}
              onSelectedChange={(val) => updateDraftFilter('bucket', val)}
              placeholder="All buckets..."
              searchPlaceholder="Search bucket..."
            />
          </div>

          {/* State */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-slate-500" />
              State
            </label>
            <MultiSelectCombobox
              options={stateOptions}
              selected={draftFilters.state}
              onSelectedChange={(val) => updateDraftFilter('state', val)}
              placeholder="All states..."
              searchPlaceholder="Search state..."
            />
          </div>

          {/* Date Created */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <CalendarIcon className="h-3.5 w-3.5 text-slate-500" />
              Date Created
            </label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className={cn(
                    'w-full h-9 justify-start text-left font-normal text-sm bg-white',
                    !draftFilters.dateRange?.from && 'text-muted-foreground'
                  )}
                >
                  <CalendarIcon className="mr-2 h-3.5 w-3.5" />
                  {draftFilters.dateRange?.from ? (
                    draftFilters.dateRange.to ? (
                      <>
                        {format(draftFilters.dateRange.from, 'dd MMM yy')} –{' '}
                        {format(draftFilters.dateRange.to, 'dd MMM yy')}
                      </>
                    ) : (
                      format(draftFilters.dateRange.from, 'dd MMM yy')
                    )
                  ) : (
                    'Any date'
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="range"
                  selected={draftFilters.dateRange}
                  onSelect={(range) => updateDraftFilter('dateRange', range)}
                  numberOfMonths={2}
                />
              </PopoverContent>
            </Popover>
          </div>

          {/* Apply / Reset Filters */}
          <div className="flex items-end pb-0.5">
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              onReset={() => resetFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              showPendingHint
            />
          </div>
        </div>
      </div>

      {/* Bulk Selection & Target Franchisee Action Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CustomBulkSelectControl
              allAvailableIds={filteredItems.map((i) => i.id)}
              selectedIds={selectedIds}
              onSelect={setSelectedIds}
              onClear={() => setSelectedIds([])}
              label="Records"
              scopeLeads={filteredItems}
              requireAdmin={false}
            />

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2">
                <Badge className="bg-[#095c7b] text-white">
                  <CheckSquare className="h-3 w-3 mr-1" />
                  {selectedIds.length.toLocaleString()} Selected
                  {selectedBreakdown.leadsCount > 0 && selectedBreakdown.companiesCount > 0
                    ? ` (${selectedBreakdown.leadsCount} Leads, ${selectedBreakdown.companiesCount} Companies)`
                    : selectedBreakdown.companiesCount > 0
                    ? ` (${selectedBreakdown.companiesCount} Companies)`
                    : ` (${selectedBreakdown.leadsCount} Leads)`}
                </Badge>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedIds([])}
                  className="h-7 px-2 text-xs text-slate-600"
                >
                  <X className="h-3.5 w-3.5 mr-1" />
                  Clear
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="w-72">
              <SearchableSelect
                value={targetFranchiseeId}
                onValueChange={setTargetFranchiseeId}
                options={targetFranchiseeOptions}
                placeholder="Select destination franchisee..."
                searchPlaceholder="Search franchisee by name or ID..."
                emptyMessage="No matching franchisees."
                sortAlphabetically={false}
                triggerClassName="h-9 text-sm bg-white"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <Checkbox
                checked={syncToNetSuite}
                onCheckedChange={(checked) => setSyncToNetSuite(Boolean(checked))}
              />
              Sync to NetSuite
            </label>

            <Button
              type="button"
              size="sm"
              disabled={selectedIds.length === 0 || !targetFranchisee || updating}
              onClick={() => setIsConfirmOpen(true)}
              className="bg-[#095c7b] hover:bg-[#074760] text-white gap-1.5"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Reassign Franchisee ({selectedIds.length})
            </Button>
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Loader />
            <p className="text-sm text-slate-500">Loading leads and companies...</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/80">
                    <TableHead className="w-10">
                      <Checkbox
                        checked={allOnPageSelected}
                        onCheckedChange={toggleSelectAllOnPage}
                        aria-label="Select all on page"
                      />
                    </TableHead>
                    <TableHead className="w-24">Type</TableHead>
                    <TableHead>Company / Lead</TableHead>
                    <TableHead>Current Franchisee</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Bucket</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead className="text-right">Created</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedItems.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-12 text-slate-500">
                        No leads or companies match your current filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedItems.map((item) => {
                      const isSelected = selectedIds.includes(item.id);
                      const resolvedFranchisee =
                        franchiseeLookup.resolveName(item.franchisee, item) ||
                        franchiseeLookup.resolveName(item.franchisee_id, item) ||
                        'Unassigned';
                      const statusLabel = item.customerStatus || item.status || '—';
                      const suburb = item.address?.city || item.city || '';
                      const state = item.address?.state || item.state || '';
                      const postcode = item.address?.zip || item.zip || '';
                      const locationStr = [suburb, state, postcode].filter(Boolean).join(', ') || '—';
                      const createdDate = parseDateString((item as any).createdAt || item.dateLeadEntered);
                      const detailHref =
                        item.recordType === 'company'
                          ? `/companies/${item.id}`
                          : `/leads/${item.id}`;

                      return (
                        <TableRow
                          key={`${item.recordType}-${item.id}`}
                          data-state={isSelected ? 'selected' : undefined}
                          className={cn(isSelected && 'bg-[#095c7b]/5')}
                        >
                          <TableCell>
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleSelectOne(item.id)}
                              aria-label={`Select ${item.companyName || item.id}`}
                            />
                          </TableCell>
                          <TableCell>
                            {item.recordType === 'company' ? (
                              <Badge
                                variant="outline"
                                className="bg-emerald-50 text-emerald-700 border-emerald-200 gap-1"
                              >
                                <Building2 className="h-3 w-3" />
                                Company
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="bg-sky-50 text-sky-700 border-sky-200 gap-1"
                              >
                                <Briefcase className="h-3 w-3" />
                                Lead
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col">
                              <Link
                                href={detailHref}
                                target="_blank"
                                className="font-medium text-slate-900 hover:text-[#095c7b] inline-flex items-center gap-1"
                              >
                                {item.companyName || 'Unnamed Record'}
                                <ExternalLink className="h-3 w-3 opacity-50" />
                              </Link>
                              <span className="text-[11px] text-slate-500">
                                {item.entityId ? `${item.entityId} • ` : ''}
                                {item.id}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-sm font-medium text-slate-800">
                            {resolvedFranchisee}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="text-xs font-normal">
                              {statusLabel}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {item.bucket ? formatBucketLabel(item.bucket) : '—'}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">{locationStr}</TableCell>
                          <TableCell className="text-right text-xs text-slate-500">
                            {createdDate ? format(createdDate, 'dd MMM yyyy') : '—'}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>Rows per page:</span>
                {([50, 100, 250, 'all'] as const).map((size) => (
                  <Button
                    key={String(size)}
                    type="button"
                    variant={pageSize === size ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setPageSize(size)}
                    className={cn(
                      'h-7 px-2.5 text-xs',
                      pageSize === size && 'bg-[#095c7b] text-white'
                    )}
                  >
                    {size === 'all' ? 'All' : size}
                  </Button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span>
                  Page {currentPage} of {totalPages} ({filteredItems.length.toLocaleString()} total)
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage(1)}
                  >
                    <ChevronsLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage(totalPages)}
                  >
                    <ChevronsRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center gap-1 ml-2">
                    <Input
                      value={jumpPageInput}
                      onChange={(e) => setJumpPageInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleJumpPage();
                      }}
                      placeholder="Go to"
                      className="h-7 w-16 text-xs bg-white"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleJumpPage}
                      className="h-7 px-2 text-xs"
                    >
                      Go
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Confirmation Dialog */}
      <Dialog open={isConfirmOpen} onOpenChange={(open) => !updating && setIsConfirmOpen(open)}>
        <DialogContent className="max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5 text-[#095c7b]" />
              Confirm Bulk Franchisee Reassignment
            </DialogTitle>
            <DialogDescription>
              You are about to reassign{' '}
              <strong>{selectedIds.length.toLocaleString()}</strong> selected record(s) (
              {selectedBreakdown.leadsCount} Lead(s), {selectedBreakdown.companiesCount} Company/Companies)
              to <strong>{targetFranchisee?.name}</strong> (ID:{' '}
              {targetFranchisee?.internalId || targetFranchisee?.id}).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs text-slate-600">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
              <div>
                <strong>Destination Franchisee:</strong> {targetFranchisee?.name}
              </div>
              <div>
                <strong>Franchisee ID:</strong>{' '}
                {targetFranchisee?.internalId || targetFranchisee?.id}
              </div>
              <div>
                <strong>NetSuite Sync:</strong>{' '}
                {syncToNetSuite ? 'Enabled (updates pushed to NetSuite)' : 'Disabled (CRM only)'}
              </div>
            </div>

            {updating && updateProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-medium text-slate-700">
                  <span>Updating records...</span>
                  <span>
                    {updateProgress.current} / {updateProgress.total}
                  </span>
                </div>
                <Progress
                  value={(updateProgress.current / Math.max(1, updateProgress.total)) * 100}
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={updating}
              onClick={() => setIsConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={updating}
              onClick={handleBulkReassignFranchisee}
              className="bg-[#095c7b] hover:bg-[#074760] text-white"
            >
              {updating ? 'Reassigning...' : `Confirm Reassign (${selectedIds.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
