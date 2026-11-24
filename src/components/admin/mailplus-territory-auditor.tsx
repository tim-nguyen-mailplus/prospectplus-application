'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { 
  getLeadsFromFirebase, 
  getAllFranchisees, 
  updateLeadDetails, 
  updateLeadStatus,
  saveBulkLeadTerritoryAudits,
  logActivity 
} from '@/services/firebase';
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite';
import type { Lead, Franchisee, LeadStatus } from '@/lib/types';
import { 
  evaluateLeadTerritory, 
  isMailPlusCorporateLead, 
  exportTerritoryAuditToCSV,
  type TerritoryAuditResult,
  type TerritoryMatchType 
} from '@/lib/territory-distance-utils';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { useGoogleMapsScript } from '@/hooks/use-google-maps';
import { GoogleMap, MarkerF, PolylineF } from '@react-google-maps/api';

// UI Components
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader } from '@/components/ui/loader';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CustomBulkSelectControl } from '@/components/ui/custom-bulk-select-control';
import { Textarea } from '@/components/ui/textarea';
import { CompactMultiSelect, type MultiSelectOption } from '@/components/ui/compact-multi-select';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';

// Icons
import {
  Search,
  RefreshCw,
  Download,
  MapPin,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Users,
  Compass,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Check,
  Navigation,
  HelpCircle,
  Map as MapIcon,
  ShieldCheck,
  Play,
  XCircle,
  Ban,
  Layers,
  Sparkles,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Copy,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type SortField = 'id' | 'company' | 'address' | 'diagnostic' | 'distance' | 'nearestZee';
type SortDirection = 'asc' | 'desc';

const MAP_CONTAINER_STYLE = {
  width: '100%',
  height: '380px',
  borderRadius: '0.5rem',
};

const AUSTRALIA_CENTER = {
  lat: -25.2744,
  lng: 133.7751,
};

const COMMON_LOST_REASONS = [
  'Completely out of territory - no franchisee coverage',
  'Too far from nearest service border',
  'Remote location - unserviceable by courier',
  'No franchisee interest / capacity',
  'Customer using competitor service',
  'Business inactive / duplicate record',
];

function formatBucketDisplay(bucketKey?: string): string {
  if (!bucketKey) return 'Unassigned';
  const clean = bucketKey.trim().toLowerCase();
  switch (clean) {
    case 'account_manager':
      return 'Account Manager';
    case 'field_sales':
      return 'Field Sales';
    case 'outbound':
      return 'Outbound';
    case 'inbound':
      return 'Inbound';
    case 'customer_success':
      return 'Customer Success';
    case 'nurture':
      return 'Nurture';
    case 'lpo_plus':
    case 'lpo_network':
      return 'LPO Network';
    case 'corporate':
      return 'Corporate / Multisite';
    default:
      return bucketKey.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

export function MailPlusTerritoryAuditor() {
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('franchisee_operations_directory', 'Territory Auditor');
  const { isLoaded: isMapsLoaded } = useGoogleMapsScript();

  // Core Data
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [loading, setLoading] = useState(true);

  // On-Demand Analysis Results State: LeadId -> TerritoryAuditResult
  const [analyzedMap, setAnalyzedMap] = useState<Record<string, TerritoryAuditResult>>({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzingProgress, setAnalyzingProgress] = useState<{ current: number; total: number } | null>(null);

  // Filters State (Staged vs Applied)
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters: hasStagedAttributeFilters,
  } = useStagedFilters({
    searchTerm: '',
    scopeFilter: 'mailplus_only' as 'mailplus_only' | 'all_oot' | 'all_crm',
    diagnosticFilter: [] as string[],
    stateFilter: [] as string[],
    statusFilter: [] as string[],
    distanceFilter: [] as string[],
    sourceFilter: [] as string[],
    bucketFilter: [] as string[],
    dialerFilter: [] as string[],
    accountManagerFilter: [] as string[],
  });
  const [categoryTab, setCategoryTab] = useState<'all' | 'analyzed' | 'not_analyzed' | 'multiple_zees' | 'single_zee' | 'near_border' | 'out_of_territory' | 'lost'>('all');

  // Sorting State
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'all'>(50);
  const [jumpPageInput, setJumpPageInput] = useState('');

  // Bulk Operations State
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [bulkTargetFranchiseeId, setBulkTargetFranchiseeId] = useState<string>('');
  const [bulkTargetStatus, setBulkTargetStatus] = useState<string>('');
  const [isBulkAssignDialogOpen, setIsBulkAssignDialogOpen] = useState(false);
  const [isBulkSingleReassignDialogOpen, setIsBulkSingleReassignDialogOpen] = useState(false);
  const [isBulkStatusDialogOpen, setIsBulkStatusDialogOpen] = useState(false);
  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [actionProgress, setActionProgress] = useState<{ current: number; total: number } | null>(null);

  // Mark as Lost State
  const [markLostLead, setMarkLostLead] = useState<Lead | null>(null);
  const [isMarkLostDialogOpen, setIsMarkLostDialogOpen] = useState(false);
  const [lostReasonInput, setLostReasonInput] = useState(COMMON_LOST_REASONS[0]);
  const [isBulkLostDialogOpen, setIsBulkLostDialogOpen] = useState(false);
  const [bulkLostReasonInput, setBulkLostReasonInput] = useState(COMMON_LOST_REASONS[0]);

  // Map Inspection Modal State
  const [inspectedAudit, setInspectedAudit] = useState<TerritoryAuditResult | null>(null);
  const [isMapModalOpen, setIsMapModalOpen] = useState(false);

  // 1. Initial Data Fetching (Fast, no blocking analysis, loads existing audits from Firestore)
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [leadsData, franchiseesData] = await Promise.all([
        getLeadsFromFirebase({ summary: true }),
        getAllFranchisees(),
      ]);

      setAllLeads(leadsData);
      setFranchisees(franchiseesData);

      // Restore stored territory audits from the leads collection so analysis does not need to re-run!
      const existingAudits: Record<string, TerritoryAuditResult> = {};
      leadsData.forEach((l) => {
        if (l.territoryAudit) {
          const suburb = (l.address?.city || l.city || '').trim();
          const state = (l.address?.state || l.state || '').trim().toUpperCase();
          const postcode = (l.address?.zip || (l.address as any)?.postcode || l.zip || '').trim();
          const street = (l.address?.street || l.address?.address1 || l.street || '').trim();

          existingAudits[l.id] = {
            leadId: l.id,
            lead: l,
            companyName: l.companyName || 'Unknown Lead',
            suburb,
            state,
            postcode,
            street,
            hasAddress: Boolean(suburb || postcode),
            coordinates: l.territoryAudit.coordinates || { lat: 0, lng: 0 },
            matchedFranchisees: l.territoryAudit.matchedFranchisees || [],
            matchType: l.territoryAudit.matchType,
            distanceOutsideKm: l.territoryAudit.distanceOutsideKm,
            nearestFranchisee: l.territoryAudit.nearestFranchisee,
            nearestSuburb: l.territoryAudit.nearestSuburb,
            distanceTier: l.territoryAudit.distanceTier,
          };
        }
      });

      if (Object.keys(existingAudits).length > 0) {
        setAnalyzedMap((prev) => ({ ...existingAudits, ...prev }));
      }
    } catch (error) {
      console.error('Failed to load data for territory auditor:', error);
      toast({
        variant: 'destructive',
        title: 'Loading Error',
        description: 'Failed to fetch leads and franchisee territories from the database.',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Active franchisees (excluding MailPlus Pty Ltd corporate entry itself)
  const activeFranchisees = useMemo(() => {
    return franchisees.filter(
      (f) =>
        f.internalId !== '435' &&
        f.id !== '435' &&
        !f.name?.toLowerCase().includes('mailplus pty')
    );
  }, [franchisees]);

  // Scope leads based on corporate MailPlus holding pen or out-of-territory filter
  const scopedLeads = useMemo(() => {
    if (appliedFilters.scopeFilter === 'mailplus_only') {
      return allLeads.filter((l) => isMailPlusCorporateLead(l));
    }
    if (appliedFilters.scopeFilter === 'all_oot') {
      return allLeads.filter(
        (l) => isMailPlusCorporateLead(l) || l.status === 'Out of Territory'
      );
    }
    return allLeads;
  }, [allLeads, appliedFilters.scopeFilter]);

  // 2. On-Demand Analysis Runner (Saves to Firestore leads collection)
  const handleAnalyzeLeads = useCallback(
    async (targetLeadIds: string[]) => {
      if (targetLeadIds.length === 0) {
        toast({
          title: 'No Leads Selected',
          description: 'Please select one or more leads to run territory analysis.',
        });
        return;
      }

      setIsAnalyzing(true);
      setAnalyzingProgress({ current: 0, total: targetLeadIds.length });

      const targetLeads = scopedLeads.filter((l) => targetLeadIds.includes(l.id));
      const newResults: Record<string, TerritoryAuditResult> = {};

      const BATCH_CHUNK = 25;
      for (let i = 0; i < targetLeads.length; i += BATCH_CHUNK) {
        const chunk = targetLeads.slice(i, i + BATCH_CHUNK);
        chunk.forEach((lead) => {
          const res = evaluateLeadTerritory(lead, activeFranchisees);
          newResults[lead.id] = res;
        });

        setAnalyzingProgress({
          current: Math.min(i + BATCH_CHUNK, targetLeads.length),
          total: targetLeads.length,
        });

        // Yield slightly to prevent browser UI lock
        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      setAnalyzedMap((prev) => ({ ...prev, ...newResults }));

      // Save results to Firestore leads collection so analysis does not need to re-run
      const itemsToSave = Object.entries(newResults).map(([leadId, audit]) => ({
        leadId,
        audit: {
          matchType: audit.matchType,
          distanceOutsideKm: audit.distanceOutsideKm,
          distanceTier: audit.distanceTier,
          matchedFranchisees: audit.matchedFranchisees,
          nearestFranchisee: audit.nearestFranchisee,
          nearestSuburb: audit.nearestSuburb,
          coordinates: audit.coordinates,
          analyzedAt: new Date().toISOString(),
          analyzedBy: userProfile?.name || userProfile?.email || 'Territory Auditor',
        },
      }));

      try {
        await saveBulkLeadTerritoryAudits(itemsToSave, userProfile?.name || userProfile?.email);
      } catch (saveErr) {
        console.error('Failed to save territory audit results to Firestore:', saveErr);
      }

      // Update in-memory leads state
      setAllLeads((prevLeads) =>
        prevLeads.map((l) => {
          if (newResults[l.id]) {
            const audit = newResults[l.id];
            return {
              ...l,
              territoryAudit: {
                matchType: audit.matchType,
                distanceOutsideKm: audit.distanceOutsideKm,
                distanceTier: audit.distanceTier,
                matchedFranchisees: audit.matchedFranchisees,
                nearestFranchisee: audit.nearestFranchisee,
                nearestSuburb: audit.nearestSuburb,
                coordinates: audit.coordinates,
                analyzedAt: new Date().toISOString(),
                analyzedBy: userProfile?.name || userProfile?.email || 'Territory Auditor',
              },
            };
          }
          return l;
        })
      );

      setIsAnalyzing(false);
      setAnalyzingProgress(null);

      toast({
        title: 'Analysis Complete & Saved',
        description: `Successfully analyzed and saved territory coverage for ${targetLeads.length} lead(s) to Firestore.`,
      });
    },
    [scopedLeads, activeFranchisees, userProfile, toast]
  );

  // 3. Leads Matching All Attribute Filters (Search, Distance, Diagnostic, State, Status, Bucket, Source, Dialer, AM)
  const attributeFilteredLeads = useMemo(() => {
    return scopedLeads.filter((lead) => {
      const audit = analyzedMap[lead.id];

      // 1. Search term filter (searches Prospect+ ID, company, address, rep, source, bucket)
      if (appliedFilters.searchTerm) {
        const query = appliedFilters.searchTerm.toLowerCase().trim();
        const leadId = (lead.id || '').toLowerCase();
        const pPlusId = String((lead as any).prospectPlusId || '').toLowerCase();
        const internalId = String(lead.internalId || '').toLowerCase();
        const altId = String((lead as any).leadId || '').toLowerCase();

        const matchesId =
          leadId.includes(query) ||
          pPlusId.includes(query) ||
          internalId.includes(query) ||
          altId.includes(query);

        const matchesName = (lead.companyName || '').toLowerCase().includes(query);
        const matchesSuburb = (lead.address?.city || lead.city || '').toLowerCase().includes(query);
        const matchesPostcode = (lead.address?.zip || (lead.address as any)?.postcode || lead.zip || '').toLowerCase().includes(query);
        const matchesStreet = (lead.address?.street || lead.address?.address1 || lead.street || '').toLowerCase().includes(query);
        const matchesNearestZee = audit?.nearestFranchisee?.name.toLowerCase().includes(query) || false;
        const matchesDialer = (lead.dialerAssigned || '').toLowerCase().includes(query);
        const matchesAM = (lead.accountManagerAssigned || '').toLowerCase().includes(query);
        const matchesSource = (lead.customerSource || lead.source || lead.leadSource || '').toLowerCase().includes(query);
        const matchesBucket = (lead.bucket || '').toLowerCase().includes(query);

        if (
          !matchesId &&
          !matchesName &&
          !matchesSuburb &&
          !matchesPostcode &&
          !matchesStreet &&
          !matchesNearestZee &&
          !matchesDialer &&
          !matchesAM &&
          !matchesSource &&
          !matchesBucket
        ) {
          return false;
        }
      }

      // 2. Territory Diagnostic filter (Multi-Select)
      if (appliedFilters.diagnosticFilter.length > 0) {
        const matchesDiag = appliedFilters.diagnosticFilter.some((diag) => {
          if (diag === 'not_analyzed') return !audit;
          if (!audit) return false;
          return audit.matchType === diag;
        });
        if (!matchesDiag) return false;
      }

      // 3. Distance filter (Multi-Select)
      if (appliedFilters.distanceFilter.length > 0) {
        const matchesDist = appliedFilters.distanceFilter.some((tier) => {
          if (tier === 'not_analyzed') return !audit;
          if (!audit) return false;
          const d = audit.distanceOutsideKm;
          if (tier === 'inside') return d === 0;
          if (tier === 'le5') return d > 0 && d <= 5;
          if (tier === 'le15') return d > 0 && d <= 15;
          if (tier === '15to50') return d > 15 && d <= 50;
          if (tier === 'gt50') return d > 50;
          return false;
        });
        if (!matchesDist) return false;
      }

      // 4. State filter (Multi-Select)
      if (appliedFilters.stateFilter.length > 0) {
        const st = (lead.address?.state || lead.state || '').trim().toUpperCase();
        if (!appliedFilters.stateFilter.includes(st)) return false;
      }

      // 5. Status filter (Multi-Select)
      if (appliedFilters.statusFilter.length > 0) {
        const s = lead.status || '';
        if (!appliedFilters.statusFilter.includes(s)) return false;
      }

      // 6. Source filter (Multi-Select)
      if (appliedFilters.sourceFilter.length > 0) {
        const src = (lead.customerSource || lead.source || lead.leadSource || '').trim();
        const isUnassigned = !src;
        const matchesSrc = appliedFilters.sourceFilter.some((s) => {
          if (s === '__unassigned__') return isUnassigned;
          return src.toLowerCase() === s.toLowerCase();
        });
        if (!matchesSrc) return false;
      }

      // 7. Bucket filter (Multi-Select)
      if (appliedFilters.bucketFilter.length > 0) {
        const b = (lead.bucket || '').trim();
        const isUnassigned = !b;
        const matchesB = appliedFilters.bucketFilter.some((item) => {
          if (item === '__unassigned__') return isUnassigned;
          return b.toLowerCase() === item.toLowerCase();
        });
        if (!matchesB) return false;
      }

      // 8. Dialer filter (Multi-Select)
      if (appliedFilters.dialerFilter.length > 0) {
        const d = (lead.dialerAssigned || '').trim();
        const isUnassigned = !d || d.toLowerCase() === 'unassigned';
        const matchesD = appliedFilters.dialerFilter.some((item) => {
          if (item === '__unassigned__') return isUnassigned;
          return d.toLowerCase() === item.toLowerCase();
        });
        if (!matchesD) return false;
      }

      // 9. Account Manager filter (Multi-Select)
      if (appliedFilters.accountManagerFilter.length > 0) {
        const am = (lead.accountManagerAssigned || '').trim();
        const isUnassigned = !am || am.toLowerCase() === 'unassigned';
        const matchesAm = appliedFilters.accountManagerFilter.some((item) => {
          if (item === '__unassigned__') return isUnassigned;
          return am.toLowerCase() === item.toLowerCase();
        });
        if (!matchesAm) return false;
      }

      return true;
    });
  }, [
    scopedLeads,
    analyzedMap,
    appliedFilters,
  ]);

  // 4. Summary Statistics (Derived from attributeFilteredLeads so all cards adapt dynamically to filters!)
  const stats = useMemo(() => {
    const total = attributeFilteredLeads.length;
    let analyzedCount = 0;
    let multipleZees = 0;
    let singleZee = 0;
    let outOfTerritory = 0;
    let nearBorder = 0; // <= 15 km
    let lostCount = 0;

    for (const lead of attributeFilteredLeads) {
      if (lead.status === 'Lost') lostCount++;

      const audit = analyzedMap[lead.id];
      if (audit) {
        analyzedCount++;
        if (audit.matchType === 'multiple_zees') multipleZees++;
        else if (audit.matchType === 'single_zee') singleZee++;
        else if (audit.matchType === 'out_of_territory') {
          outOfTerritory++;
          if (audit.distanceOutsideKm <= 15) nearBorder++;
        }
      }
    }

    return { total, analyzedCount, multipleZees, singleZee, outOfTerritory, nearBorder, lostCount };
  }, [attributeFilteredLeads, analyzedMap]);

  // 5. Filtered Results for the Table (applies active category tab to the attribute-filtered cohort)
  const filteredLeads = useMemo(() => {
    if (categoryTab === 'all') return attributeFilteredLeads;

    return attributeFilteredLeads.filter((lead) => {
      const audit = analyzedMap[lead.id];
      if (categoryTab === 'analyzed') return Boolean(audit);
      if (categoryTab === 'not_analyzed') return !audit;
      if (categoryTab === 'multiple_zees') return Boolean(audit && audit.matchType === 'multiple_zees');
      if (categoryTab === 'single_zee') return Boolean(audit && audit.matchType === 'single_zee');
      if (categoryTab === 'near_border') return Boolean(audit && audit.matchType === 'out_of_territory' && audit.distanceOutsideKm <= 15);
      if (categoryTab === 'out_of_territory') return Boolean(audit && audit.matchType === 'out_of_territory');
      if (categoryTab === 'lost') return lead.status === 'Lost';
      return true;
    });
  }, [attributeFilteredLeads, analyzedMap, categoryTab]);

  // 6. Sorted Results for the Table (supports Distance Outside Territory, Diagnostic, ID, Company, Address, Zee)
  const sortedLeads = useMemo(() => {
    if (!sortField) return filteredLeads;

    return [...filteredLeads].sort((a, b) => {
      const auditA = analyzedMap[a.id];
      const auditB = analyzedMap[b.id];

      switch (sortField) {
        case 'id': {
          const idA = a.id || '';
          const idB = b.id || '';
          const comp = idA.localeCompare(idB, undefined, { numeric: true });
          return sortDirection === 'asc' ? comp : -comp;
        }
        case 'company': {
          const nameA = (a.companyName || '').toLowerCase();
          const nameB = (b.companyName || '').toLowerCase();
          const comp = nameA.localeCompare(nameB);
          return sortDirection === 'asc' ? comp : -comp;
        }
        case 'address': {
          const addrA = `${a.address?.city || a.city || ''} ${a.address?.state || a.state || ''} ${a.address?.zip || a.zip || ''}`.toLowerCase();
          const addrB = `${b.address?.city || b.city || ''} ${b.address?.state || b.state || ''} ${b.address?.zip || b.zip || ''}`.toLowerCase();
          const comp = addrA.localeCompare(addrB);
          return sortDirection === 'asc' ? comp : -comp;
        }
        case 'diagnostic': {
          const hasA = Boolean(auditA);
          const hasB = Boolean(auditB);
          if (!hasA && !hasB) return 0;
          if (!hasA) return 1;
          if (!hasB) return -1;
          const rankMap: Record<string, number> = {
            single_zee: 1,
            multiple_zees: 2,
            out_of_territory: 3,
          };
          const rankA = auditA ? rankMap[auditA.matchType] || 4 : 5;
          const rankB = auditB ? rankMap[auditB.matchType] || 4 : 5;
          if (rankA !== rankB) {
            return sortDirection === 'asc' ? rankA - rankB : rankB - rankA;
          }
          return sortDirection === 'asc'
            ? auditA.distanceOutsideKm - auditB.distanceOutsideKm
            : auditB.distanceOutsideKm - auditA.distanceOutsideKm;
        }
        case 'distance': {
          const hasA = auditA !== undefined;
          const hasB = auditB !== undefined;
          if (!hasA && !hasB) return 0;
          if (!hasA) return 1;
          if (!hasB) return -1;
          const distA = auditA.distanceOutsideKm;
          const distB = auditB.distanceOutsideKm;
          return sortDirection === 'asc' ? distA - distB : distB - distA;
        }
        case 'nearestZee': {
          const zeeA = (auditA?.nearestFranchisee?.name || auditA?.matchedFranchisees[0]?.name || '').toLowerCase();
          const zeeB = (auditB?.nearestFranchisee?.name || auditB?.matchedFranchisees[0]?.name || '').toLowerCase();
          const comp = zeeA.localeCompare(zeeB);
          return sortDirection === 'asc' ? comp : -comp;
        }
        default:
          return 0;
      }
    });
  }, [filteredLeads, sortField, sortDirection, analyzedMap]);

  // Handle column header click for sorting
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        setSortField(null);
        setSortDirection('asc');
      }
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Reset pagination when filters or sort change
  useEffect(() => {
    setCurrentPage(1);
    setJumpPageInput('');
  }, [
    categoryTab,
    appliedFilters,
    sortField,
    sortDirection,
    pageSize,
  ]);

  // Pagination logic
  const effectivePageSize = useMemo(() => {
    if (pageSize === 'all') return Math.max(1, sortedLeads.length);
    return typeof pageSize === 'number' ? pageSize : (parseInt(String(pageSize), 10) || 50);
  }, [pageSize, sortedLeads.length]);

  const totalPages = Math.ceil(sortedLeads.length / effectivePageSize) || 1;

  const paginatedLeads = useMemo(() => {
    if (pageSize === 'all') return sortedLeads;
    const startIndex = (currentPage - 1) * effectivePageSize;
    return sortedLeads.slice(startIndex, startIndex + effectivePageSize);
  }, [sortedLeads, currentPage, effectivePageSize, pageSize]);

  // Lead IDs available for custom bulk selection control
  const allAvailableIds = useMemo(() => sortedLeads.map((l) => l.id), [sortedLeads]);

  // Leads ready for 1-click single zee reassignment
  const singleMatchAudits = useMemo(() => {
    return sortedLeads
      .map((l) => analyzedMap[l.id])
      .filter((a): a is TerritoryAuditResult => Boolean(a && a.matchType === 'single_zee' && a.matchedFranchisees.length === 1));
  }, [sortedLeads, analyzedMap]);

  // Diagnostic Filter options with counts
  const diagnosticOptions: MultiSelectOption[] = useMemo(() => {
    let singleZeeCount = 0;
    let multipleZeesCount = 0;
    let outOfTerritoryCount = 0;
    let notAnalyzedCount = 0;

    for (const l of scopedLeads) {
      const a = analyzedMap[l.id];
      if (!a) {
        notAnalyzedCount++;
      } else if (a.matchType === 'single_zee') {
        singleZeeCount++;
      } else if (a.matchType === 'multiple_zees') {
        multipleZeesCount++;
      } else if (a.matchType === 'out_of_territory') {
        outOfTerritoryCount++;
      }
    }

    return [
      { value: 'single_zee', label: 'Single Zee Match', count: singleZeeCount },
      { value: 'multiple_zees', label: 'Multiple Zees (Overlapping)', count: multipleZeesCount },
      { value: 'out_of_territory', label: 'Out of Territory', count: outOfTerritoryCount },
      { value: 'not_analyzed', label: 'Not Analyzed / Pending', count: notAnalyzedCount },
    ];
  }, [scopedLeads, analyzedMap]);

  // Distance Filter options with counts
  const distanceOptions: MultiSelectOption[] = useMemo(() => {
    let insideCount = 0;
    let le5Count = 0;
    let le15Count = 0;
    let midCount = 0;
    let gt50Count = 0;
    let unanalyzedCount = 0;

    for (const l of scopedLeads) {
      const a = analyzedMap[l.id];
      if (!a) {
        unanalyzedCount++;
      } else {
        const d = a.distanceOutsideKm;
        if (d === 0) insideCount++;
        else if (d <= 5) le5Count++;
        else if (d <= 15) le15Count++;
        else if (d <= 50) midCount++;
        else gt50Count++;
      }
    }

    return [
      { value: 'inside', label: 'Inside (0 km)', count: insideCount },
      { value: 'le5', label: '≤ 5 km from border', count: le5Count },
      { value: 'le15', label: '≤ 15 km from border', count: le15Count },
      { value: '15to50', label: '15 km – 50 km', count: midCount },
      { value: 'gt50', label: '> 50 km (Remote)', count: gt50Count },
      { value: 'not_analyzed', label: 'Not Yet Analyzed', count: unanalyzedCount },
    ];
  }, [scopedLeads, analyzedMap]);

  const stateOptions: MultiSelectOption[] = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const l of scopedLeads) {
      const st = (l.address?.state || l.state || '').trim().toUpperCase();
      if (st) counts[st] = (counts[st] || 0) + 1;
    }
    return Object.keys(counts)
      .sort()
      .map((st) => ({
        value: st,
        label: st,
        count: counts[st],
      }));
  }, [scopedLeads]);

  const statusOptions: MultiSelectOption[] = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const l of scopedLeads) {
      const s = l.status || 'Unknown';
      counts[s] = (counts[s] || 0) + 1;
    }
    return Object.keys(counts)
      .sort((a, b) => a.localeCompare(b))
      .map((s) => ({
        value: s,
        label: s,
        count: counts[s],
      }));
  }, [scopedLeads]);

  const bucketOptions: MultiSelectOption[] = useMemo(() => {
    const counts: Record<string, number> = {};
    let unassignedCount = 0;

    for (const l of scopedLeads) {
      const b = (l.bucket || '').trim();
      if (!b) {
        unassignedCount++;
      } else {
        const key = b.toLowerCase();
        counts[key] = (counts[key] || 0) + 1;
      }
    }

    const items: MultiSelectOption[] = Object.keys(counts)
      .sort()
      .map((b) => ({
        value: b,
        label: formatBucketDisplay(b),
        count: counts[b],
      }));

    if (unassignedCount > 0) {
      items.unshift({
        value: '__unassigned__',
        label: 'Unassigned Bucket',
        count: unassignedCount,
      });
    }

    return items;
  }, [scopedLeads]);

  const sourceOptions: MultiSelectOption[] = useMemo(() => {
    const counts: Record<string, number> = {};
    let unassignedCount = 0;

    for (const l of scopedLeads) {
      const s = (l.customerSource || l.source || l.leadSource || '').trim();
      if (!s) {
        unassignedCount++;
      } else {
        counts[s] = (counts[s] || 0) + 1;
      }
    }

    const items: MultiSelectOption[] = Object.keys(counts)
      .sort((a, b) => a.localeCompare(b))
      .map((s) => ({
        value: s,
        label: s,
        count: counts[s],
      }));

    if (unassignedCount > 0) {
      items.unshift({
        value: '__unassigned__',
        label: 'No Source / Blank',
        count: unassignedCount,
      });
    }

    return items;
  }, [scopedLeads]);

  const dialerOptions: MultiSelectOption[] = useMemo(() => {
    const counts: Record<string, number> = {};
    let unassignedCount = 0;

    for (const l of scopedLeads) {
      const d = (l.dialerAssigned || '').trim();
      if (!d || d.toLowerCase() === 'unassigned') {
        unassignedCount++;
      } else {
        counts[d] = (counts[d] || 0) + 1;
      }
    }

    const items: MultiSelectOption[] = Object.keys(counts)
      .sort((a, b) => a.localeCompare(b))
      .map((d) => ({
        value: d,
        label: d,
        count: counts[d],
      }));

    if (unassignedCount > 0) {
      items.unshift({
        value: '__unassigned__',
        label: 'Unassigned Dialer',
        count: unassignedCount,
      });
    }

    return items;
  }, [scopedLeads]);

  const accountManagerOptions: MultiSelectOption[] = useMemo(() => {
    const counts: Record<string, number> = {};
    let unassignedCount = 0;

    for (const l of scopedLeads) {
      const am = (l.accountManagerAssigned || '').trim();
      if (!am || am.toLowerCase() === 'unassigned') {
        unassignedCount++;
      } else {
        counts[am] = (counts[am] || 0) + 1;
      }
    }

    const items: MultiSelectOption[] = Object.keys(counts)
      .sort((a, b) => a.localeCompare(b))
      .map((am) => ({
        value: am,
        label: am,
        count: counts[am],
      }));

    if (unassignedCount > 0) {
      items.unshift({
        value: '__unassigned__',
        label: 'Unassigned AM',
        count: unassignedCount,
      });
    }

    return items;
  }, [scopedLeads]);

  const hasAttributeFilters = hasStagedAttributeFilters;

  const hasActiveFilters = hasAttributeFilters || categoryTab !== 'all' || sortField !== null;

  const handleClearFilters = () => {
    resetFilters();
    setCategoryTab('all');
    setSortField(null);
    setSortDirection('asc');
  };

  // 5. Individual Reassignment Action
  const handleAssignLead = async (lead: Lead, targetFranchisee: Franchisee | { id: string; internalId: string; name: string }, newStatus?: LeadStatus) => {
    const oldFranchisee = lead.franchisee || 'MailPlus Pty Ltd';
    const franchiseeId = String(targetFranchisee.internalId || targetFranchisee.id);
    const franchiseeName = targetFranchisee.name;

    try {
      try {
        await logActivity(
          lead.id,
          {
            type: 'Update',
            notes: `Franchisee reassigned from "${oldFranchisee}" to "${franchiseeName}" (ID: ${franchiseeId}) via Data Management Territory Auditor.${newStatus ? ` Status updated to "${newStatus}".` : ''}`,
            author: userProfile?.displayName || userProfile?.email || 'Data Management Auditor',
          },
          'leads'
        );
      } catch (logErr) {
        console.warn('Activity logging non-critical error:', logErr);
      }

      const updateData: Partial<Lead> = {
        franchisee: franchiseeName,
        franchisee_id: franchiseeId,
      };

      if (newStatus) {
        updateData.status = newStatus;
        (updateData as any).customerStatus = newStatus;
      }

      await updateLeadDetails(lead.id, lead, updateData);

      sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: lead.customerServiceEmail || '',
        serviceEmail: lead.customerServiceEmail || '',
        accountsEmail: lead.customerEmail || '',
        phone: lead.customerPhone || '',
        website: lead.websiteUrl || '',
        industry: lead.industryCategory || '',
        franchiseeId: franchiseeId,
        prospectPlusId: lead.id,
        abn: lead.abn || '',
        userEmail: userProfile?.email || undefined,
      }).catch((nsErr) => {
        console.warn('NetSuite sync non-critical warning:', nsErr);
      });

      setAllLeads((prev) =>
        prev.map((l) => (l.id === lead.id ? { ...l, ...updateData } : l))
      );

      toast({
        title: 'Lead Reassigned',
        description: `Successfully assigned "${lead.companyName}" to ${franchiseeName}.`,
      });

      if (isMapModalOpen) {
        setIsMapModalOpen(false);
      }
    } catch (err: any) {
      console.error('Reassignment failed:', err);
      toast({
        variant: 'destructive',
        title: 'Reassignment Failed',
        description: err?.message || 'Failed to update lead franchisee.',
      });
    }
  };

  // 6. Individual Mark as Lost Action
  const handleMarkLeadLost = async () => {
    if (!markLostLead) return;

    setIsExecutingAction(true);
    try {
      await updateLeadStatus(
        markLostLead.id,
        'Lost',
        lostReasonInput || 'Marked as Lost via Data Management',
        {
          source: 'data_management',
          isDataManagement: true,
          author: userProfile?.displayName || userProfile?.email || 'Data Management Auditor',
        }
      );

      setAllLeads((prev) =>
        prev.map((l) => (l.id === markLostLead.id ? { ...l, status: 'Lost' as LeadStatus } : l))
      );

      toast({
        title: 'Lead Marked as Lost',
        description: `"${markLostLead.companyName}" has been marked as Lost.`,
      });

      setIsMarkLostDialogOpen(false);
      setMarkLostLead(null);
    } catch (err: any) {
      console.error('Failed to mark lead as lost:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Failed to mark lead as lost.',
      });
    } finally {
      setIsExecutingAction(false);
    }
  };

  // 7. Bulk Mark Selected as Lost Action
  const handleBulkMarkSelectedLost = async () => {
    if (selectedLeadIds.length === 0) return;

    setIsExecutingAction(true);
    setActionProgress({ current: 0, total: selectedLeadIds.length });

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < selectedLeadIds.length; i++) {
      const leadId = selectedLeadIds[i];

      try {
        await updateLeadStatus(
          leadId,
          'Lost',
          bulkLostReasonInput || 'Bulk Marked as Lost via Data Management Territory Auditor',
          {
            source: 'data_management',
            isDataManagement: true,
            author: userProfile?.displayName || userProfile?.email || 'Data Management Auditor',
          }
        );

        successCount++;
      } catch (err) {
        console.error(`Failed to mark lead ${leadId} as lost:`, err);
        failCount++;
      }

      setActionProgress({ current: i + 1, total: selectedLeadIds.length });
    }

    setAllLeads((prev) =>
      prev.map((l) => (selectedLeadIds.includes(l.id) ? { ...l, status: 'Lost' as LeadStatus } : l))
    );

    setIsExecutingAction(false);
    setActionProgress(null);
    setIsBulkLostDialogOpen(false);
    setSelectedLeadIds([]);

    toast({
      title: 'Bulk Lost Update Completed',
      description: `Marked ${successCount} lead(s) as Lost.${failCount > 0 ? ` (${failCount} failed)` : ''}`,
    });
  };

  // 8. Bulk Reassignment for Single Match Leads
  const handleBulkReassignSingleMatches = async () => {
    if (singleMatchAudits.length === 0) return;

    setIsExecutingAction(true);
    setActionProgress({ current: 0, total: singleMatchAudits.length });

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < singleMatchAudits.length; i++) {
      const audit = singleMatchAudits[i];
      const targetZee = audit.matchedFranchisees[0];
      const lead = audit.lead;

      try {
        await logActivity(
          lead.id,
          {
            type: 'Update',
            notes: `Batch reassigned from "${lead.franchisee || 'MailPlus Pty Ltd'}" to "${targetZee.name}" (ID: ${targetZee.internalId}) via Data Management Bulk Territory Auditor.`,
            author: userProfile?.displayName || userProfile?.email || 'Data Management Auditor',
          },
          'leads'
        );

        await updateLeadDetails(lead.id, lead, {
          franchisee: targetZee.name,
          franchisee_id: targetZee.internalId,
        });

        sendCompanyCustomerUpdateToNetSuite({
          internalId: lead.id,
          companyName: lead.companyName || '',
          email: lead.customerServiceEmail || '',
          serviceEmail: lead.customerServiceEmail || '',
          accountsEmail: lead.customerEmail || '',
          phone: lead.customerPhone || '',
          website: lead.websiteUrl || '',
          industry: lead.industryCategory || '',
          franchiseeId: targetZee.internalId,
          prospectPlusId: lead.id,
          abn: lead.abn || '',
          userEmail: userProfile?.email || undefined,
        }).catch(() => {});

        successCount++;
      } catch (err) {
        console.error(`Failed to reassign lead ${lead.id}:`, err);
        failCount++;
      }

      setActionProgress({ current: i + 1, total: singleMatchAudits.length });
    }

    setIsExecutingAction(false);
    setActionProgress(null);
    setIsBulkSingleReassignDialogOpen(false);

    toast({
      title: 'Bulk Reassignment Completed',
      description: `Reassigned ${successCount} leads to their matched franchisees.${failCount > 0 ? ` (${failCount} errors)` : ''}`,
    });

    fetchData();
  };

  // 9. Bulk Assign Selected Leads to Specific Franchisee
  const handleBulkAssignSelected = async () => {
    if (selectedLeadIds.length === 0 || !bulkTargetFranchiseeId) return;

    const targetZee = franchisees.find((f) => f.internalId === bulkTargetFranchiseeId || f.id === bulkTargetFranchiseeId);
    if (!targetZee) return;

    const leadsToUpdate = allLeads.filter((l) => selectedLeadIds.includes(l.id));

    setIsExecutingAction(true);
    setActionProgress({ current: 0, total: leadsToUpdate.length });

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < leadsToUpdate.length; i++) {
      const lead = leadsToUpdate[i];

      try {
        await logActivity(
          lead.id,
          {
            type: 'Update',
            notes: `Bulk reassigned to "${targetZee.name}" (ID: ${targetZee.internalId}) via Data Management Territory Auditor.`,
            author: userProfile?.displayName || userProfile?.email || 'Data Management Auditor',
          },
          'leads'
        );

        await updateLeadDetails(lead.id, lead, {
          franchisee: targetZee.name,
          franchisee_id: targetZee.internalId,
        });

        successCount++;
      } catch (err) {
        console.error(`Failed to assign lead ${lead.id}:`, err);
        failCount++;
      }

      setActionProgress({ current: i + 1, total: leadsToUpdate.length });
    }

    setIsExecutingAction(false);
    setActionProgress(null);
    setIsBulkAssignDialogOpen(false);
    setSelectedLeadIds([]);

    toast({
      title: 'Bulk Assignment Completed',
      description: `Assigned ${successCount} leads to ${targetZee.name}.${failCount > 0 ? ` (${failCount} failed)` : ''}`,
    });

    fetchData();
  };

  // 10. Bulk Update Status
  const handleBulkUpdateStatus = async () => {
    if (selectedLeadIds.length === 0 || !bulkTargetStatus) return;

    const leadsToUpdate = allLeads.filter((l) => selectedLeadIds.includes(l.id));

    setIsExecutingAction(true);
    setActionProgress({ current: 0, total: leadsToUpdate.length });

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < leadsToUpdate.length; i++) {
      const lead = leadsToUpdate[i];

      try {
        await updateLeadStatus(
          lead.id,
          bulkTargetStatus as LeadStatus,
          `Status changed to "${bulkTargetStatus}" via Data Management Territory Auditor`,
          {
            source: 'data_management',
            isDataManagement: true,
            author: userProfile?.displayName || userProfile?.email || 'Data Management Auditor',
          }
        );

        successCount++;
      } catch (err) {
        console.error(`Failed to update status for lead ${lead.id}:`, err);
        failCount++;
      }

      setActionProgress({ current: i + 1, total: leadsToUpdate.length });
    }

    setAllLeads((prev) =>
      prev.map((l) => (selectedLeadIds.includes(l.id) ? { ...l, status: bulkTargetStatus as LeadStatus } : l))
    );

    setIsExecutingAction(false);
    setActionProgress(null);
    setIsBulkStatusDialogOpen(false);
    setSelectedLeadIds([]);

    toast({
      title: 'Bulk Status Update Completed',
      description: `Updated status for ${successCount} leads to "${bulkTargetStatus}".`,
    });
  };

  // 11. Export CSV
  const handleExportCSV = () => {
    // Generate audit results for exported records if not already analyzed
    const leadsToExport = selectedLeadIds.length > 0
      ? sortedLeads.filter((l) => selectedLeadIds.includes(l.id))
      : sortedLeads;
    const grant = exportAccess.getApprovedGrant('Territory Auditor CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Territory Auditor CSV', `${leadsToExport.length} leads`);
      return;
    }

    if (leadsToExport.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Export Empty',
        description: 'No audit records match the current selection or filter.',
      });
      return;
    }

    const auditResultsToExport: TerritoryAuditResult[] = leadsToExport.map((lead) => {
      return analyzedMap[lead.id] || evaluateLeadTerritory(lead, activeFranchisees);
    });

    const csvContent = exportTerritoryAuditToCSV(auditResultsToExport);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `MailPlus_Territory_Coverage_Audit_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: 'Export Successful',
      description: `Exported ${auditResultsToExport.length} lead audit records to CSV.`,
    });
  };

  // Open Map Inspection Dialog
  const handleOpenMap = (audit: TerritoryAuditResult) => {
    setInspectedAudit(audit);
    setIsMapModalOpen(true);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 space-y-3">
        <Loader />
        <p className="text-sm font-medium text-slate-500">Loading MailPlus holding pen leads and franchisees...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Header Information & Refresh Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#095c7b]" />
            <h2 className="text-lg font-semibold text-slate-900 tracking-tight">
              MailPlus Holding Pen &amp; Territory Coverage Auditor
            </h2>
            <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 text-xs">
              Holding Pen ID: 435
            </Badge>
          </div>
          <p className="text-xs text-slate-600 max-w-3xl">
            Audit unassigned or fallback leads linked to <strong>MailPlus Pty Ltd</strong>. Select leads below to check if they can be serviced by multiple franchisees, detect newly resolved single matches, or calculate the exact distance in <strong>kilometers</strong> for leads completely outside territory boundaries.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={fetchData} 
            disabled={loading || isAnalyzing}
            className="h-9 text-xs bg-white text-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Refresh
          </Button>

          <Button 
            variant="outline" 
            size="sm" 
            onClick={handleExportCSV}
            className="h-9 text-xs bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV ({filteredLeads.length})
          </Button>
        </div>
      </div>

      {/* 2. Stat Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        {/* Total Holding Pen Leads */}
        <div 
          onClick={() => setCategoryTab('all')}
          className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
            categoryTab === 'all' 
              ? 'bg-[#095c7b]/10 border-[#095c7b] shadow-sm ring-1 ring-[#095c7b]' 
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>Total Leads</span>
            <Building2 className="h-4 w-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{stats.total}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {hasAttributeFilters ? 'Filtered cohort' : 'In holding pen'}
          </div>
        </div>

        {/* Analyzed Leads */}
        <div 
          onClick={() => setCategoryTab('analyzed')}
          className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
            categoryTab === 'analyzed' 
              ? 'bg-blue-50 border-blue-500 shadow-sm ring-1 ring-blue-500' 
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-blue-700 mb-1">
            <span className="font-medium">Analyzed</span>
            <Sparkles className="h-4 w-4 text-blue-500" />
          </div>
          <div className="text-2xl font-bold text-blue-900">{stats.analyzedCount}</div>
          <div className="text-[11px] text-blue-600 mt-0.5">Of {stats.total} leads</div>
        </div>

        {/* Multiple Zees Covered */}
        <div 
          onClick={() => setCategoryTab('multiple_zees')}
          className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
            categoryTab === 'multiple_zees' 
              ? 'bg-purple-50 border-purple-500 shadow-sm ring-1 ring-purple-500' 
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-purple-700 mb-1">
            <span className="font-medium">Multiple Zees</span>
            <Users className="h-4 w-4 text-purple-500" />
          </div>
          <div className="text-2xl font-bold text-purple-900">{stats.multipleZees}</div>
          <div className="text-[11px] text-purple-600 mt-0.5">2+ zees cover suburb</div>
        </div>

        {/* Single Zee Matched (Ready to Reassign) */}
        <div 
          onClick={() => setCategoryTab('single_zee')}
          className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
            categoryTab === 'single_zee' 
              ? 'bg-emerald-50 border-emerald-500 shadow-sm ring-1 ring-emerald-500' 
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-emerald-700 mb-1">
            <span className="font-medium">Single Zee Match</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold text-emerald-900">{stats.singleZee}</div>
          <div className="text-[11px] text-emerald-600 mt-0.5">Ready to reassign!</div>
        </div>

        {/* Near Border (< 15 km) */}
        <div 
          onClick={() => setCategoryTab('near_border')}
          className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
            categoryTab === 'near_border' 
              ? 'bg-amber-50 border-amber-500 shadow-sm ring-1 ring-amber-500' 
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-amber-700 mb-1">
            <span className="font-medium">Near Border (&le;15km)</span>
            <Compass className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold text-amber-900">{stats.nearBorder}</div>
          <div className="text-[11px] text-amber-600 mt-0.5">Exception candidate</div>
        </div>

        {/* Completely Out of Territory */}
        <div 
          onClick={() => setCategoryTab('out_of_territory')}
          className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
            categoryTab === 'out_of_territory' 
              ? 'bg-rose-50 border-rose-500 shadow-sm ring-1 ring-rose-500' 
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-rose-700 mb-1">
            <span className="font-medium">Out of Territory</span>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold text-rose-900">{stats.outOfTerritory}</div>
          <div className="text-[11px] text-rose-600 mt-0.5">0 zees cover address</div>
        </div>

        {/* Marked Lost */}
        <div 
          onClick={() => setCategoryTab('lost')}
          className={`cursor-pointer p-3.5 rounded-xl border transition-all ${
            categoryTab === 'lost' 
              ? 'bg-slate-200 border-slate-500 shadow-sm ring-1 ring-slate-500' 
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-700 mb-1">
            <span className="font-medium">Marked Lost</span>
            <XCircle className="h-4 w-4 text-slate-500" />
          </div>
          <div className="text-2xl font-bold text-slate-800">{stats.lostCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Status: Lost</div>
        </div>
      </div>

      {/* 3. Filter Controls, Search & Multi-Select Filters */}
      <div className="flex flex-col gap-3 p-4 rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
            <div className="w-full sm:w-[230px] shrink-0">
              <SearchableSelect
                value={draftFilters.scopeFilter}
                onValueChange={(val: any) => updateDraftFilter('scopeFilter', val)}
                placeholder="Lead Scope"
                searchPlaceholder="Search scope..."
                sortAlphabetically={false}
                triggerClassName="w-full h-9 text-xs bg-white border-slate-200"
              >
                <SearchableSelectItem value="mailplus_only">
                  MailPlus Pty Ltd Only ({allLeads.filter(isMailPlusCorporateLead).length})
                </SearchableSelectItem>
                <SearchableSelectItem value="all_oot">
                  MailPlus + All &apos;Out of Territory&apos;
                </SearchableSelectItem>
                <SearchableSelectItem value="all_crm">
                  All Active CRM Leads ({allLeads.length})
                </SearchableSelectItem>
              </SearchableSelect>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search Prospect+ ID, company, suburb, postcode, rep..."
                value={draftFilters.searchTerm}
                onChange={(e) => updateDraftFilter('searchTerm', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="pl-9 h-9 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
            {/* Distance Filter (Multi-Select) */}
            <CompactMultiSelect
              label="Distance"
              placeholder="Any Distance"
              options={distanceOptions}
              selected={draftFilters.distanceFilter}
              onChange={(val) => updateDraftFilter('distanceFilter', val)}
              popoverWidth="w-56"
              searchable={false}
            />

            {/* Territory Diagnostic Filter (Multi-Select) */}
            <CompactMultiSelect
              label="Diagnostic"
              placeholder="All Diagnostics"
              options={diagnosticOptions}
              selected={draftFilters.diagnosticFilter}
              onChange={(val) => updateDraftFilter('diagnosticFilter', val)}
              popoverWidth="w-64"
              searchable={false}
            />

            {/* State Filter (Multi-Select) */}
            <CompactMultiSelect
              label="State"
              placeholder="All States"
              options={stateOptions}
              selected={draftFilters.stateFilter}
              onChange={(val) => updateDraftFilter('stateFilter', val)}
              popoverWidth="w-48"
              searchable={true}
            />

            {/* Status Filter (Multi-Select) */}
            <CompactMultiSelect
              label="Status"
              placeholder="All Statuses"
              options={statusOptions}
              selected={draftFilters.statusFilter}
              onChange={(val) => updateDraftFilter('statusFilter', val)}
              popoverWidth="w-56"
              searchable={true}
            />
          </div>
        </div>

        {/* Secondary Filters Row: Bucket, Source, Dialer Assigned, Account Manager + Apply Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1 hidden sm:inline">Filters:</span>

            {/* Bucket Filter (Multi-Select) */}
            <CompactMultiSelect
              label="Bucket"
              placeholder="All Buckets"
              options={bucketOptions}
              selected={draftFilters.bucketFilter}
              onChange={(val) => updateDraftFilter('bucketFilter', val)}
              popoverWidth="w-60"
              searchable={true}
            />

            {/* Source Filter (Multi-Select) */}
            <CompactMultiSelect
              label="Source"
              placeholder="All Sources"
              options={sourceOptions}
              selected={draftFilters.sourceFilter}
              onChange={(val) => updateDraftFilter('sourceFilter', val)}
              popoverWidth="w-64"
              searchable={true}
            />

            {/* Dialer Assigned Filter (Multi-Select) */}
            <CompactMultiSelect
              label="Dialer"
              placeholder="All Dialers"
              options={dialerOptions}
              selected={draftFilters.dialerFilter}
              onChange={(val) => updateDraftFilter('dialerFilter', val)}
              popoverWidth="w-64"
              searchable={true}
            />

            {/* Account Manager Filter (Multi-Select) */}
            <CompactMultiSelect
              label="Account Manager"
              placeholder="All Account Managers"
              options={accountManagerOptions}
              selected={draftFilters.accountManagerFilter}
              onChange={(val) => updateDraftFilter('accountManagerFilter', val)}
              popoverWidth="w-64"
              searchable={true}
            />

            {hasActiveFilters && (
              <span className="text-[11px] text-slate-500 hidden md:inline ml-1">
                Showing {sortedLeads.length} of {scopedLeads.length} leads
              </span>
            )}
          </div>

          <ApplyFiltersButton
            onApply={() => applyFilters()}
            onReset={handleClearFilters}
            hasUnappliedFilters={hasUnappliedFilters}
            hasActiveFilters={hasActiveFilters}
            isLoading={loading || isAnalyzing}
            showPendingHint
          />
        </div>

        {/* 4. Action Toolbar & Bulk Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-2 flex-wrap">
            <CustomBulkSelectControl
              allAvailableIds={allAvailableIds}
              selectedIds={selectedLeadIds}
              onSelect={setSelectedLeadIds}
              onClear={() => setSelectedLeadIds([])}
              label="Leads"
              compact={true}
              requireAdmin={false}
            />

            {selectedLeadIds.length > 0 && (
              <span className="text-xs font-semibold text-[#095c7b] bg-[#095c7b]/10 px-2.5 py-1 rounded-md">
                {selectedLeadIds.length} lead(s) selected
              </span>
            )}

            {/* Prominent On-Demand Analysis Trigger Buttons */}
            {selectedLeadIds.length > 0 ? (
              <Button
                size="sm"
                onClick={() => handleAnalyzeLeads(selectedLeadIds)}
                disabled={isAnalyzing}
                className="h-8 text-xs bg-[#095c7b] hover:bg-[#074760] text-white font-medium shadow-sm transition-all"
              >
                {isAnalyzing ? (
                  <>
                    <Loader className="mr-1.5 h-3.5 w-3.5" />
                    Analyzing ({analyzingProgress?.current || 0}/{analyzingProgress?.total || 0})...
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 mr-1.5 fill-current" />
                    Run Territory Analysis ({selectedLeadIds.length} Selected)
                  </>
                )}
              </Button>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    toast({
                      title: 'Select Leads to Analyze',
                      description: 'Please select one or more leads below using the checkboxes or bulk selector, then click Run Territory Analysis.',
                    });
                  }}
                  disabled={isAnalyzing}
                  className="h-8 text-xs text-slate-500 border-slate-200 bg-slate-50 hover:bg-slate-100"
                >
                  <Play className="h-3.5 w-3.5 mr-1.5 text-slate-400" />
                  Run Territory Analysis (Select Leads)
                </Button>

                {paginatedLeads.length > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleAnalyzeLeads(paginatedLeads.map((l) => l.id))}
                    disabled={isAnalyzing}
                    className="h-8 text-xs text-slate-600 hover:text-[#095c7b] hover:bg-[#095c7b]/10"
                    title="Analyze all visible leads on this page"
                  >
                    Analyze Current Page ({paginatedLeads.length})
                  </Button>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mark Selected as Lost */}
            {selectedLeadIds.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsBulkLostDialogOpen(true)}
                disabled={isExecutingAction || isAnalyzing}
                className="h-8 text-xs bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100 font-medium"
              >
                <Ban className="h-3.5 w-3.5 mr-1.5 text-rose-600" />
                Mark Selected as Lost ({selectedLeadIds.length})
              </Button>
            )}

            {/* Quick 1-Click Reassign Single Matches */}
            {singleMatchAudits.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsBulkSingleReassignDialogOpen(true)}
                disabled={isExecutingAction || isAnalyzing}
                className="h-8 text-xs bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100 font-medium"
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                Bulk Reassign All Single Matches ({singleMatchAudits.length})
              </Button>
            )}

            {/* Bulk Assign Selected to Specific Franchisee */}
            {selectedLeadIds.length > 0 && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsBulkAssignDialogOpen(true)}
                  disabled={isExecutingAction || isAnalyzing}
                  className="h-8 text-xs bg-white text-[#095c7b] border-[#095c7b]/40 hover:bg-[#095c7b]/5"
                >
                  <Users className="h-3.5 w-3.5 mr-1.5" />
                  Assign to Franchisee
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsBulkStatusDialogOpen(true)}
                  disabled={isExecutingAction || isAnalyzing}
                  className="h-8 text-xs bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
                  Update Status
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Progress feedback for batch updates or analysis */}
      {(actionProgress || analyzingProgress) && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800 flex items-center justify-between animate-pulse">
          <div className="flex items-center gap-2">
            <Loader />
            <span>
              {actionProgress 
                ? `Processing batch action (${actionProgress.current} of ${actionProgress.total} completed)...`
                : `Analyzing lead territory coverage and calculating distances (${analyzingProgress?.current} of ${analyzingProgress?.total})...`}
            </span>
          </div>
          <span className="font-bold">
            {actionProgress 
              ? `${Math.round((actionProgress.current / actionProgress.total) * 100)}%`
              : `${Math.round(((analyzingProgress?.current || 0) / (analyzingProgress?.total || 1)) * 100)}%`}
          </span>
        </div>
      )}

      {/* 5. Results Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <Table>
          <TableHeader className="bg-slate-50/80">
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={
                    paginatedLeads.length > 0 &&
                    paginatedLeads.every((l) => selectedLeadIds.includes(l.id))
                  }
                  onCheckedChange={(checked) => {
                    if (checked) {
                      const newIds = new Set([...selectedLeadIds, ...paginatedLeads.map((l) => l.id)]);
                      setSelectedLeadIds(Array.from(newIds));
                    } else {
                      const pageIdSet = new Set(paginatedLeads.map((l) => l.id));
                      setSelectedLeadIds(selectedLeadIds.filter((id) => !pageIdSet.has(id)));
                    }
                  }}
                  aria-label="Select page"
                />
              </TableHead>
              {/* 1st Column: Prospect+ ID */}
              <TableHead
                className={cn(
                  'w-36 font-semibold text-slate-700 cursor-pointer select-none hover:text-[#095c7b] transition-colors py-3',
                  sortField === 'id' && 'text-[#095c7b]'
                )}
                onClick={() => handleSort('id')}
                title="Sort by Prospect+ ID"
              >
                <div className="flex items-center gap-1.5">
                  <span>Prospect+ ID</span>
                  {sortField === 'id' ? (
                    sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-50 hover:opacity-100 shrink-0" />
                  )}
                </div>
              </TableHead>

              {/* Company & Lead */}
              <TableHead
                className={cn(
                  'font-semibold text-slate-700 cursor-pointer select-none hover:text-[#095c7b] transition-colors py-3',
                  sortField === 'company' && 'text-[#095c7b]'
                )}
                onClick={() => handleSort('company')}
                title="Sort by Company Name"
              >
                <div className="flex items-center gap-1.5">
                  <span>Company &amp; Lead</span>
                  {sortField === 'company' ? (
                    sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-50 hover:opacity-100 shrink-0" />
                  )}
                </div>
              </TableHead>

              {/* Address */}
              <TableHead
                className={cn(
                  'font-semibold text-slate-700 cursor-pointer select-none hover:text-[#095c7b] transition-colors py-3',
                  sortField === 'address' && 'text-[#095c7b]'
                )}
                onClick={() => handleSort('address')}
                title="Sort by Address"
              >
                <div className="flex items-center gap-1.5">
                  <span>Address</span>
                  {sortField === 'address' ? (
                    sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-50 hover:opacity-100 shrink-0" />
                  )}
                </div>
              </TableHead>

              {/* Territory Diagnostic */}
              <TableHead
                className={cn(
                  'font-semibold text-slate-700 cursor-pointer select-none hover:text-[#095c7b] transition-colors py-3',
                  sortField === 'diagnostic' && 'text-[#095c7b]'
                )}
                onClick={() => handleSort('diagnostic')}
                title="Sort by Territory Diagnostic"
              >
                <div className="flex items-center gap-1.5">
                  <span>Territory Diagnostic</span>
                  {sortField === 'diagnostic' ? (
                    sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-50 hover:opacity-100 shrink-0" />
                  )}
                </div>
              </TableHead>

              {/* Distance Outside Territory */}
              <TableHead
                className={cn(
                  'font-semibold text-slate-700 cursor-pointer select-none hover:text-[#095c7b] transition-colors py-3',
                  sortField === 'distance' && 'text-[#095c7b]'
                )}
                onClick={() => handleSort('distance')}
                title="Sort by Distance Outside Territory"
              >
                <div className="flex items-center gap-1.5">
                  <span>Distance Outside Territory</span>
                  {sortField === 'distance' ? (
                    sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-50 hover:opacity-100 shrink-0" />
                  )}
                </div>
              </TableHead>

              {/* Servicing / Nearest Zee */}
              <TableHead
                className={cn(
                  'font-semibold text-slate-700 cursor-pointer select-none hover:text-[#095c7b] transition-colors py-3',
                  sortField === 'nearestZee' && 'text-[#095c7b]'
                )}
                onClick={() => handleSort('nearestZee')}
                title="Sort by Servicing / Nearest Franchisee"
              >
                <div className="flex items-center gap-1.5">
                  <span>Servicing / Nearest Zee</span>
                  {sortField === 'nearestZee' ? (
                    sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                    )
                  ) : (
                    <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-50 hover:opacity-100 shrink-0" />
                  )}
                </div>
              </TableHead>

              <TableHead className="font-semibold text-slate-700 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedLeads.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-40 text-center text-slate-500">
                  <div className="flex flex-col items-center justify-center space-y-1">
                    <CheckCircle2 className="h-6 w-6 text-slate-300" />
                    <p className="font-medium text-slate-700">No leads match the specified criteria</p>
                    <p className="text-xs text-slate-400">Try adjusting your category tab, search term, or filters.</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              paginatedLeads.map((lead) => {
                const isSelected = selectedLeadIds.includes(lead.id);
                const audit = analyzedMap[lead.id];
                const hasAddress = Boolean(lead.address?.city || lead.city || lead.address?.zip || lead.zip);
                const isLost = lead.status === 'Lost';

                return (
                  <TableRow 
                    key={lead.id} 
                    className={`hover:bg-slate-50/70 transition-colors ${isSelected ? 'bg-blue-50/40' : ''} ${isLost ? 'bg-slate-50/50' : ''}`}
                  >
                    {/* Checkbox */}
                    <TableCell>
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={(checked) => {
                          if (checked) {
                            setSelectedLeadIds([...selectedLeadIds, lead.id]);
                          } else {
                            setSelectedLeadIds(selectedLeadIds.filter((id) => id !== lead.id));
                          }
                        }}
                        aria-label={`Select ${lead.companyName}`}
                      />
                    </TableCell>

                    {/* 1st Column: Prospect+ ID */}
                    <TableCell className="font-mono text-xs">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/leads/${lead.id}`}
                          target="_blank"
                          className="font-semibold text-[#095c7b] hover:text-[#074760] hover:underline transition-colors"
                          title={`Open lead profile for ${lead.id}`}
                        >
                          {lead.id}
                        </Link>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigator.clipboard.writeText(lead.id);
                            toast({
                              title: 'ID Copied',
                              description: `Copied Prospect+ ID ${lead.id} to clipboard.`,
                            });
                          }}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                          title="Copy Prospect+ ID"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    </TableCell>

                    {/* Company & Lead Info */}
                    <TableCell>
                      <div className="space-y-1">
                        <Link
                          href={`/leads/${lead.id}`}
                          target="_blank"
                          className="font-medium text-slate-900 hover:text-[#095c7b] hover:underline flex items-center gap-1 group"
                        >
                          <span className="truncate max-w-[200px]">{lead.companyName}</span>
                          <ExternalLink className="h-3 w-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </Link>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge 
                            variant="outline" 
                            className={`text-[10px] py-0 px-1.5 h-4 ${
                              isLost 
                                ? 'text-rose-700 bg-rose-50 border-rose-200' 
                                : 'text-slate-600 bg-slate-50'
                            }`}
                          >
                            {lead.status || 'New'}
                          </Badge>
                          {lead.bucket && (
                            <Badge 
                              variant="outline" 
                              className="text-[10px] py-0 px-1.5 h-4 text-sky-700 bg-sky-50 border-sky-200"
                            >
                              {formatBucketDisplay(lead.bucket)}
                            </Badge>
                          )}
                          {(lead.customerSource || lead.source || lead.leadSource) && (
                            <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                              {lead.customerSource || lead.source || lead.leadSource}
                            </span>
                          )}
                        </div>
                        {(lead.dialerAssigned || lead.accountManagerAssigned) && (
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 pt-0.5">
                            {lead.dialerAssigned && (
                              <span>Dialer: <strong className="text-slate-700 font-medium">{lead.dialerAssigned}</strong></span>
                            )}
                            {lead.accountManagerAssigned && (
                              <span>AM: <strong className="text-slate-700 font-medium">{lead.accountManagerAssigned}</strong></span>
                            )}
                          </div>
                        )}
                      </div>
                    </TableCell>

                    {/* Address */}
                    <TableCell>
                      {hasAddress ? (
                        <div className="text-xs space-y-0.5">
                          {(lead.address?.street || lead.street) && (
                            <div className="text-slate-700 truncate max-w-[190px]">
                              {lead.address?.street || lead.street}
                            </div>
                          )}
                          <div className="font-medium text-slate-900">
                            {lead.address?.city || lead.city || 'Unknown'}, {lead.address?.state || lead.state} {lead.address?.zip || lead.zip}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-amber-600 italic flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3" />
                          Missing suburb &amp; zip
                        </span>
                      )}
                    </TableCell>

                    {/* Territory Diagnostic */}
                    <TableCell>
                      {!audit ? (
                        <div className="space-y-1">
                          <Badge variant="outline" className="text-slate-500 bg-slate-100 border-slate-300 text-xs">
                            Not Analyzed
                          </Badge>
                          <p className="text-[11px] text-slate-400">
                            Click Analyze to evaluate
                          </p>
                        </div>
                      ) : audit.matchType === 'multiple_zees' ? (
                        <div className="space-y-1">
                          <Badge className="bg-purple-100 text-purple-800 border-purple-200 text-xs font-semibold hover:bg-purple-100">
                            Multiple Zees ({audit.matchedFranchisees.length})
                          </Badge>
                          <p className="text-[11px] text-purple-700">
                            Overlapping territory coverage
                          </p>
                        </div>
                      ) : audit.matchType === 'single_zee' ? (
                        <div className="space-y-1">
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-xs font-semibold hover:bg-emerald-100">
                            Single Zee Match
                          </Badge>
                          <p className="text-[11px] text-emerald-700">
                            Ready to assign to {audit.matchedFranchisees[0]?.name}
                          </p>
                        </div>
                      ) : audit.matchType === 'out_of_territory' ? (
                        <div className="space-y-1">
                          <Badge className="bg-rose-100 text-rose-800 border-rose-200 text-xs font-semibold hover:bg-rose-100">
                            Out of Territory
                          </Badge>
                          <p className="text-[11px] text-slate-500">
                            0 active zees cover this address
                          </p>
                        </div>
                      ) : (
                        <Badge variant="outline" className="text-slate-500 border-slate-300 text-xs">
                          Incomplete Address
                        </Badge>
                      )}
                    </TableCell>

                    {/* Distance Outside Territory (km) */}
                    <TableCell>
                      {!audit ? (
                        <span className="text-xs text-slate-400 italic">&mdash;</span>
                      ) : audit.matchType === 'out_of_territory' ? (
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                                audit.distanceTier === 'near_border'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : audit.distanceTier === 'adjacent'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : audit.distanceTier === 'out_of_territory'
                                  ? 'bg-orange-100 text-orange-800 border border-orange-300'
                                  : 'bg-rose-100 text-rose-800 border border-rose-300'
                              }`}
                            >
                              <Navigation className="h-3 w-3" />
                              {audit.distanceOutsideKm} km outside
                            </span>
                            
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenMap(audit)}
                              className="h-6 w-6 p-0 text-slate-400 hover:text-slate-700"
                              title="Inspect on Google Map"
                            >
                              <MapIcon className="h-3.5 w-3.5" />
                            </Button>
                          </div>

                          <div className="text-[11px] text-slate-500">
                            {audit.distanceTier === 'near_border' && 'Near Border (&le;5 km exception)'}
                            {audit.distanceTier === 'adjacent' && 'Adjacent (&le;15 km border)'}
                            {audit.distanceTier === 'out_of_territory' && 'Outer Suburbs (15-50 km)'}
                            {audit.distanceTier === 'remote' && 'Remote / Regional (>50 km)'}
                          </div>
                        </div>
                      ) : audit.hasAddress ? (
                        <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 inline-flex items-center gap-1">
                          <Check className="h-3 w-3" />
                          0.0 km (Inside Territory)
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">&mdash;</span>
                      )}
                    </TableCell>

                    {/* Servicing / Nearest Zee */}
                    <TableCell>
                      {!audit ? (
                        <span className="text-xs text-slate-400 italic">Not evaluated</span>
                      ) : audit.matchType === 'multiple_zees' ? (
                        <div className="space-y-1 max-w-[220px]">
                          <div className="flex flex-wrap gap-1">
                            {audit.matchedFranchisees.map((f) => (
                              <Badge 
                                key={f.internalId} 
                                variant="outline" 
                                className="text-[10px] bg-purple-50 text-purple-700 border-purple-200"
                              >
                                {f.name} ({f.internalId})
                              </Badge>
                            ))}
                          </div>
                        </div>
                      ) : audit.matchType === 'single_zee' ? (
                        <div className="text-xs">
                          <span className="font-semibold text-slate-900">
                            {audit.matchedFranchisees[0]?.name}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-1 font-mono">
                            ({audit.matchedFranchisees[0]?.internalId})
                          </span>
                        </div>
                      ) : audit.matchType === 'out_of_territory' && audit.nearestFranchisee ? (
                        <div className="text-xs space-y-0.5">
                          <div className="font-medium text-slate-900">
                            {audit.nearestFranchisee.name}
                            <span className="text-[11px] text-slate-500 ml-1 font-mono">
                              ({audit.nearestFranchisee.internalId})
                            </span>
                          </div>
                          {audit.nearestSuburb && (
                            <div className="text-[11px] text-slate-500">
                              Closest Suburb: {audit.nearestSuburb.suburb} {audit.nearestSuburb.postcode}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">&mdash;</span>
                      )}
                    </TableCell>

                    {/* Actions */}
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* If not analyzed: quick single analyze button */}
                        {!audit && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleAnalyzeLeads([lead.id])}
                            disabled={isAnalyzing}
                            className="h-7 text-xs bg-white text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/5"
                          >
                            <Play className="h-3 w-3 mr-1 fill-current" />
                            Analyze
                          </Button>
                        )}

                        {/* If single match: quick 1-click assign button */}
                        {audit && audit.matchType === 'single_zee' && (
                          <Button
                            size="sm"
                            onClick={() => handleAssignLead(lead, audit.matchedFranchisees[0])}
                            className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <Check className="h-3 w-3 mr-1" />
                            Assign
                          </Button>
                        )}

                        {/* Assign Zee Dropdown */}
                        <Select
                          onValueChange={(val) => {
                            const found = franchisees.find((f) => f.internalId === val || f.id === val);
                            if (found) {
                              handleAssignLead(lead, found);
                            }
                          }}
                        >
                          <SelectTrigger className="h-7 w-[105px] text-xs">
                            <SelectValue placeholder="Assign..." />
                          </SelectTrigger>
                          <SelectContent className="max-h-60">
                            {audit && audit.matchedFranchisees.length > 0 ? (
                              audit.matchedFranchisees.map((f) => (
                                <SelectItem key={f.internalId} value={f.internalId} className="font-semibold text-purple-700">
                                  ★ {f.name} ({f.internalId})
                                </SelectItem>
                              ))
                            ) : audit?.nearestFranchisee ? (
                              <SelectItem value={audit.nearestFranchisee.internalId} className="font-semibold text-amber-700">
                                Nearest: {audit.nearestFranchisee.name} ({audit.distanceOutsideKm}km)
                              </SelectItem>
                            ) : null}

                            {activeFranchisees.map((f) => (
                              <SelectItem key={f.internalId} value={f.internalId}>
                                {f.name} ({f.internalId})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {/* Mark as Lost button */}
                        {!isLost && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setMarkLostLead(lead);
                              setIsMarkLostDialogOpen(true);
                            }}
                            className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            title="Mark this lead as Lost"
                          >
                            <Ban className="h-3.5 w-3.5 mr-1" />
                            Lost
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        {/* 6. Pagination Footer */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 border-t border-slate-100 bg-slate-50/50 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <Select
              value={String(pageSize)}
              onValueChange={(val) => setPageSize(val === 'all' ? 'all' : parseInt(val, 10))}
            >
              <SelectTrigger className="w-[75px] h-7 text-xs bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="25">25</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
                <SelectItem value="200">200</SelectItem>
                <SelectItem value="all">All</SelectItem>
              </SelectContent>
            </Select>

            <span className="text-slate-400">|</span>
            <span>
              Showing {filteredLeads.length === 0 ? 0 : (currentPage - 1) * effectivePageSize + 1} to{' '}
              {Math.min(currentPage * effectivePageSize, filteredLeads.length)} of {filteredLeads.length} entries
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-7 p-0 bg-white"
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-7 p-0 bg-white"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="px-2 font-medium text-slate-700">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-7 p-0 bg-white"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-7 p-0 bg-white"
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            {totalPages > 1 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const p = parseInt(jumpPageInput, 10);
                  if (!isNaN(p) && p >= 1 && p <= totalPages) {
                    setCurrentPage(p);
                    setJumpPageInput('');
                  }
                }}
                className="flex items-center gap-1 ml-2"
              >
                <Input
                  type="number"
                  placeholder="Go to"
                  value={jumpPageInput}
                  onChange={(e) => setJumpPageInput(e.target.value)}
                  className="w-14 h-7 text-xs bg-white"
                />
              </form>
            )}
          </div>
        </div>
      </div>

      {/* 7. Dialog: Mark Single Lead as Lost */}
      <Dialog open={isMarkLostDialogOpen} onOpenChange={setIsMarkLostDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <Ban className="h-5 w-5 text-rose-600" />
              Mark Lead as Lost
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to mark <strong>{markLostLead?.companyName}</strong> as Lost?
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3 text-xs">
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700">Select Common Reason</label>
              <Select 
                value={lostReasonInput} 
                onValueChange={setLostReasonInput}
              >
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Choose reason..." />
                </SelectTrigger>
                <SelectContent>
                  {COMMON_LOST_REASONS.map((reason) => (
                    <SelectItem key={reason} value={reason}>
                      {reason}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700">Or Custom Reason / Notes</label>
              <Textarea
                value={lostReasonInput}
                onChange={(e) => setLostReasonInput(e.target.value)}
                placeholder="Enter details about why this lead is lost..."
                className="text-xs h-20"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsMarkLostDialogOpen(false)}
              disabled={isExecutingAction}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleMarkLeadLost}
              disabled={isExecutingAction}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {isExecutingAction ? (
                <>
                  <Loader className="mr-2" />
                  Updating...
                </>
              ) : (
                'Confirm Mark as Lost'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 8. Dialog: Bulk Mark Selected as Lost */}
      <Dialog open={isBulkLostDialogOpen} onOpenChange={setIsBulkLostDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <Ban className="h-5 w-5 text-rose-600" />
              Bulk Mark Selected Leads as Lost
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to mark <strong>{selectedLeadIds.length}</strong> selected lead(s) as <strong>Lost</strong>?
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3 text-xs">
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700">Select Common Reason</label>
              <Select 
                value={bulkLostReasonInput} 
                onValueChange={setBulkLostReasonInput}
              >
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Choose reason..." />
                </SelectTrigger>
                <SelectContent>
                  {COMMON_LOST_REASONS.map((reason) => (
                    <SelectItem key={reason} value={reason}>
                      {reason}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700">Or Custom Reason / Notes</label>
              <Textarea
                value={bulkLostReasonInput}
                onChange={(e) => setBulkLostReasonInput(e.target.value)}
                placeholder="Enter details about why these leads are lost..."
                className="text-xs h-20"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsBulkLostDialogOpen(false)}
              disabled={isExecutingAction}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleBulkMarkSelectedLost}
              disabled={isExecutingAction}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {isExecutingAction ? (
                <>
                  <Loader className="mr-2" />
                  Updating...
                </>
              ) : (
                `Mark ${selectedLeadIds.length} Leads as Lost`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 9. Dialog: Bulk Reassign All Single Matches */}
      <Dialog open={isBulkSingleReassignDialogOpen} onOpenChange={setIsBulkSingleReassignDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Bulk Reassign Single-Match Leads
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to reassign all <strong>{singleMatchAudits.length}</strong> analyzed leads that match exactly one franchisee territory?
            </DialogDescription>
          </DialogHeader>

          <div className="py-3 text-xs text-slate-600 space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
            <p>• Each lead will be assigned directly to its matched franchisee.</p>
            <p>• An audit log entry will be saved in each lead&apos;s activity timeline.</p>
            <p>• The updated franchisee mapping will be synced with NetSuite.</p>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsBulkSingleReassignDialogOpen(false)}
              disabled={isExecutingAction}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleBulkReassignSingleMatches}
              disabled={isExecutingAction}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {isExecutingAction ? (
                <>
                  <Loader className="mr-2" />
                  Processing...
                </>
              ) : (
                `Reassign ${singleMatchAudits.length} Leads`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 10. Dialog: Bulk Assign Selected to Specific Franchisee */}
      <Dialog open={isBulkAssignDialogOpen} onOpenChange={setIsBulkAssignDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#095c7b]" />
              Assign Selected Leads to Franchisee
            </DialogTitle>
            <DialogDescription>
              Select the destination franchisee for the <strong>{selectedLeadIds.length}</strong> selected lead(s).
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Target Franchisee</label>
              <Select value={bulkTargetFranchiseeId} onValueChange={setBulkTargetFranchiseeId}>
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Choose franchisee..." />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {activeFranchisees.map((f) => (
                    <SelectItem key={f.internalId} value={f.internalId}>
                      {f.name} ({f.internalId})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsBulkAssignDialogOpen(false)}
              disabled={isExecutingAction}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleBulkAssignSelected}
              disabled={isExecutingAction || !bulkTargetFranchiseeId}
              className="bg-[#095c7b] hover:bg-[#074760] text-white"
            >
              {isExecutingAction ? (
                <>
                  <Loader className="mr-2" />
                  Assigning...
                </>
              ) : (
                `Assign ${selectedLeadIds.length} Leads`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 11. Dialog: Bulk Update Status */}
      <Dialog open={isBulkStatusDialogOpen} onOpenChange={setIsBulkStatusDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-slate-700" />
              Bulk Update Status
            </DialogTitle>
            <DialogDescription>
              Update the customer status for <strong>{selectedLeadIds.length}</strong> selected lead(s).
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Target Status</label>
              <Select value={bulkTargetStatus} onValueChange={setBulkTargetStatus}>
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Choose status..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Out of Territory">Out of Territory</SelectItem>
                  <SelectItem value="Disqualified">Disqualified</SelectItem>
                  <SelectItem value="Lost">Lost</SelectItem>
                  <SelectItem value="New">New</SelectItem>
                  <SelectItem value="Contacted">Contacted</SelectItem>
                  <SelectItem value="In Progress">In Progress</SelectItem>
                  <SelectItem value="Pre Qualified">Pre Qualified</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsBulkStatusDialogOpen(false)}
              disabled={isExecutingAction}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleBulkUpdateStatus}
              disabled={isExecutingAction || !bulkTargetStatus}
              className="bg-[#095c7b] hover:bg-[#074760] text-white"
            >
              {isExecutingAction ? (
                <>
                  <Loader className="mr-2" />
                  Updating...
                </>
              ) : (
                `Update Status (${selectedLeadIds.length})`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 12. Dialog: Map Inspection & Distance Details */}
      <Dialog open={isMapModalOpen} onOpenChange={setIsMapModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MapPin className="h-5 w-5 text-[#095c7b]" />
              Territory Inspection &amp; Distance Visualizer
            </DialogTitle>
            <DialogDescription className="text-xs">
              Visualizing address location and straight-line proximity to the nearest MailPlus franchise territory.
            </DialogDescription>
          </DialogHeader>

          {inspectedAudit && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500 font-medium">Lead Address:</span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {inspectedAudit.companyName}
                  </p>
                  <p className="text-slate-600">
                    {[inspectedAudit.street, inspectedAudit.suburb, inspectedAudit.state, inspectedAudit.postcode].filter(Boolean).join(', ')}
                  </p>
                </div>

                <div>
                  <span className="text-slate-500 font-medium">Nearest Servicing Territory:</span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {inspectedAudit.nearestFranchisee?.name || 'None identified'}
                  </p>
                  {inspectedAudit.nearestSuburb && (
                    <p className="text-slate-600">
                      Suburb: {inspectedAudit.nearestSuburb.suburb} {inspectedAudit.nearestSuburb.postcode}
                    </p>
                  )}
                  <p className="mt-1 font-bold text-[#095c7b]">
                    Distance: {inspectedAudit.distanceOutsideKm} km outside territory
                  </p>
                </div>
              </div>

              {/* Google Map */}
              {isMapsLoaded ? (
                <div className="relative border rounded-lg overflow-hidden">
                  <GoogleMap
                    mapContainerStyle={MAP_CONTAINER_STYLE}
                    center={
                      inspectedAudit.coordinates || AUSTRALIA_CENTER
                    }
                    zoom={inspectedAudit.distanceOutsideKm > 50 ? 8 : 12}
                    options={{
                      streetViewControl: false,
                      mapTypeControl: false,
                      fullscreenControl: false,
                    }}
                  >
                    <MarkerF
                      position={inspectedAudit.coordinates}
                      title={`Lead: ${inspectedAudit.companyName}`}
                      label={{
                        text: 'L',
                        color: 'white',
                        fontWeight: 'bold',
                      }}
                    />

                    {inspectedAudit.nearestSuburb?.lat && inspectedAudit.nearestSuburb?.lng && (
                      <MarkerF
                        position={{
                          lat: inspectedAudit.nearestSuburb.lat,
                          lng: inspectedAudit.nearestSuburb.lng,
                        }}
                        title={`Territory: ${inspectedAudit.nearestFranchisee?.name}`}
                        label={{
                          text: 'Z',
                          color: 'white',
                          fontWeight: 'bold',
                        }}
                      />
                    )}

                    {inspectedAudit.nearestSuburb?.lat && inspectedAudit.nearestSuburb?.lng && (
                      <PolylineF
                        path={[
                          inspectedAudit.coordinates,
                          {
                            lat: inspectedAudit.nearestSuburb.lat,
                            lng: inspectedAudit.nearestSuburb.lng,
                          },
                        ]}
                        options={{
                          strokeColor: '#095c7b',
                          strokeOpacity: 0.8,
                          strokeWeight: 3,
                          geodesic: true,
                        }}
                      />
                    )}
                  </GoogleMap>
                </div>
              ) : (
                <div className="h-64 flex items-center justify-center bg-slate-100 rounded-lg text-xs text-slate-500">
                  Google Maps is loading or API key not available...
                </div>
              )}
            </div>
          )}

          <DialogFooter className="flex items-center justify-between sm:justify-between w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsMapModalOpen(false)}
            >
              Close
            </Button>

            {inspectedAudit?.nearestFranchisee && (
              <Button
                size="sm"
                onClick={() => {
                  const target = inspectedAudit.nearestFranchisee;
                  if (target) {
                    handleAssignLead(inspectedAudit.lead, target);
                  }
                }}
                className="bg-[#095c7b] hover:bg-[#074760] text-white"
              >
                Assign to Nearest ({inspectedAudit.nearestFranchisee.name})
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
